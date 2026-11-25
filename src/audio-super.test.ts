import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AudioBus} from './audio';
import type {CharacterId} from './game/model';

class FakeParam {
 value=1;
 events:{kind:string;value:number;time:number}[]=[];
 setValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'set',value,time});}
 linearRampToValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'linear',value,time});}
 exponentialRampToValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'exponential',value,time});}
 setTargetAtTime(value:number,time:number){this.value=value;this.events.push({kind:'target',value,time});}
}
class FakeGain {
 gain=new FakeParam();
 disconnected=false;
 connect(_target:unknown){}
 disconnect(){this.disconnected=true;}
}
class FakeSource {
 buffer:AudioBuffer|null=null;
 playbackRate=new FakeParam();
 frequency=new FakeParam();
 type:OscillatorType='sine';
 onended:(()=>void)|null=null;
 connected:FakeGain|null=null;
 disconnected=false;
 ended=false;
 started:number[]|null=null;
 stops:number[]=[];
 readonly context:FakeContext;
 readonly kind:'buffer'|'oscillator';
 constructor(context:FakeContext,kind:'buffer'|'oscillator'){this.context=context;this.kind=kind;}
 connect(target:FakeGain){this.connected=target;}
 disconnect(){this.disconnected=true;}
 start(...args:number[]){this.started=args;}
 stop(time=this.context.currentTime){this.stops.push(time);}
 advance(time:number){
  const stop=this.stops.at(-1);
  if(!this.ended&&stop!==undefined&&time>=stop){this.ended=true;this.onended?.();}
 }
}
class FakeContext {
 currentTime=10;
 state:AudioContextState='running';
 sources:FakeSource[]=[];
 createGain(){return new FakeGain();}
 createBufferSource(){const node=new FakeSource(this,'buffer');this.sources.push(node);return node;}
 createOscillator(){const node=new FakeSource(this,'oscillator');this.sources.push(node);return node;}
 advanceTo(time:number){this.currentTime=time;for(const source of this.sources)source.advance(time);}
}
const mapping:Record<CharacterId,string>={
 strawberry:'Kamehameha.mp3',peach:'PeachRocket.wav',trash:'JetEngine.mp3',
 coffee:'Boom2.mp3',default:'Thunder.mp3',aubergine:'Woosh.mp3',
};
const characters=Object.keys(mapping) as CharacterId[];
function fixture(samples=true){
 const bus=new AudioBus(),ctx=new FakeContext();
 const buffers=new Map<string,AudioBuffer>();
 if(samples)for(const file of Object.values(mapping))buffers.set(file,{duration:2} as AudioBuffer);
 // Inject only the WebAudio boundary; no browser, network, decoder, or audio device.
 const state=bus as unknown as {
  context:AudioContext;effectsGain:GainNode;master:GainNode;musicGain:GainNode;
  buffers:Map<string,AudioBuffer>;metadata:Map<string,{file:string;rate:number;samples:number;seekSamples:number}>;
 };
 state.context=ctx as unknown as AudioContext;
 state.effectsGain=ctx.createGain() as unknown as GainNode;
 state.master=ctx.createGain() as unknown as GainNode;
 state.musicGain=ctx.createGain() as unknown as GainNode;
 state.buffers=buffers;
 return {bus,ctx,buffers,state};
}

test('late rollback cues play once per cast and reset with a new match',()=>{
 const {bus}=fixture(),scope={};const effect={id:1,kind:'superCast' as const,character:'peach' as const,owner:0,castAtMs:10,x:0,y:0,color:0,ageMs:100,lifeMs:500};
 bus.playSuperCues(scope,[effect]);bus.playSuperCues(scope,[{...effect,id:99,ageMs:50}]);assert.equal(bus.diagnostics().superPlayed,1);
 bus.playSuperCues(scope,[{...effect,owner:1}]);assert.equal(bus.diagnostics().superPlayed,2);bus.playSuperCues({},[effect]);assert.equal(bus.diagnostics().superPlayed,3);
});
test('abbreviated chained cut-ins release sampled and synthesized audio at 100ms',()=>{
 for(const samples of [true,false]){
  const {bus,ctx}=fixture(samples);
  bus.playSuperCues({},[{id:1,kind:'superCast',character:'peach',owner:0,castAtMs:10,x:0,y:0,color:0,ageMs:0,lifeMs:100}]);
  assert.deepEqual(ctx.sources[0].stops,[10.1]);assert.equal(bus.diagnostics().lastSuper?.durationMs,100);
  ctx.advanceTo(10.1);assert.equal(bus.diagnostics().activeEffects,0);
 }
});

test('six super casts use distinct original samples and end at exactly 500ms with fades',()=>{
 const files=new Set<string>();
 for(const character of characters){
  const {bus,ctx,state}=fixture();
  const file=mapping[character];
  state.metadata.set(file,{file,rate:1000,samples:1500,seekSamples:100});
  bus.play('superCast',character);
  const source=ctx.sources[0];
  assert.equal(ctx.sources.length,1);
  assert.equal(source.kind,'buffer');
  assert.deepEqual(source.started,[10,.1]);
  assert.deepEqual(source.stops,[10.5]);
  assert.equal(source.playbackRate.events[0].time,10);
  const envelope=source.connected!.gain.events;
  assert.deepEqual(envelope[0],{kind:'set',value:0,time:10});
  assert.equal(envelope[1].kind,'linear');
  assert.equal(envelope[1].time,10.006);
  assert.ok(envelope[1].value>0);
  assert.equal(envelope[2].value,envelope[1].value);
  assert.equal(envelope[2].time,10.5-.012);
  assert.deepEqual(envelope[3],{kind:'linear',value:0,time:10.5});
  assert.deepEqual(bus.diagnostics().lastSuper,{character,durationMs:500,file});
  files.add(bus.diagnostics().lastSuper!.file);
  ctx.advanceTo(10.499);
  assert.equal(bus.diagnostics().activeEffects,1);
  ctx.advanceTo(10.5);
  assert.equal(bus.diagnostics().activeEffects,0);
  assert.equal(source.disconnected,true);
  assert.equal(source.connected!.disconnected,true);
  assert.equal(bus.diagnostics().superPlayed,1);
  assert.equal(bus.diagnostics().played,1);
 }
 assert.equal(files.size,6);
});

test('missing samples synthesize six distinct 500ms sounds with managed cleanup',()=>{
 const signatures=new Set<string>();
 for(const character of characters){
  const {bus,ctx}=fixture(false);
  bus.play('superCast',character);
  const source=ctx.sources[0];
  assert.equal(source.kind,'oscillator');
  assert.deepEqual(source.started,[10]);
  assert.deepEqual(source.stops,[10.5]);
  signatures.add(JSON.stringify([source.type,source.frequency.events]));
  assert.equal(bus.diagnostics().lastSuper!.file,'synth:'+character);
  assert.equal(source.connected!.gain.events[0].value,0);
  assert.equal(source.connected!.gain.events.at(-1)!.value,0);
  ctx.advanceTo(10.5);
  assert.equal(bus.diagnostics().activeEffects,0);
  assert.equal(source.disconnected,true);
  assert.equal(source.connected!.disconnected,true);
 }
 assert.equal(signatures.size,6);
});

test('mute, pause, and scene changes stop both sampled and synthesized super voices',()=>{
 for(const samples of [true,false])for(const action of ['mute','pause','scene'] as const){
  const {bus,ctx}=fixture(samples);
  bus.play('superCast','peach');
  const source=ctx.sources[0];
  ctx.advanceTo(10.05);
  if(action==='mute')bus.set(.55,true);
  if(action==='pause')bus.setPaused(true);
  if(action==='scene')bus.setScene('space');
  assert.equal(source.stops.at(-1),10.05);
  assert.equal(source.disconnected,true);
  assert.equal(source.connected!.disconnected,true);
  assert.equal(bus.diagnostics().activeEffects,0);
  if(action!=='scene'){
   bus.play('superCast','strawberry');
   assert.equal(ctx.sources.length,1);
   assert.equal(bus.diagnostics().superPlayed,1);
  }
  if(action==='mute')bus.set(.55,false);
  if(action==='pause')bus.setPaused(false);
  ctx.advanceTo(11);
  assert.equal(ctx.sources.length,1);
  assert.equal(bus.diagnostics().activeEffects,0);
 }
});

test('locked and suspended contexts do not count or defer a super cast',()=>{
 const locked=new AudioBus();
 locked.play('superCast','coffee');
 assert.equal(locked.diagnostics().superPlayed,0);
 assert.equal(locked.diagnostics().lastSuper,null);
 const {bus,ctx}=fixture();
 ctx.state='suspended';
 bus.play('superCast','coffee');
 ctx.state='running';
 ctx.advanceTo(11);
 assert.equal(ctx.sources.length,0);
 assert.equal(bus.diagnostics().superPlayed,0);
});

test('late samples never replay a fallback and short samples use the full-duration fallback',()=>{
 const {bus,ctx,buffers}=fixture(false);
 bus.play('superCast','strawberry');
 buffers.set(mapping.strawberry,{duration:2} as AudioBuffer);
 ctx.advanceTo(11);
 assert.equal(ctx.sources.length,1);
 assert.equal(bus.diagnostics().superPlayed,1);
 bus.play('superCast','strawberry');
 assert.equal(ctx.sources[1].kind,'buffer');
 // 210ms of source audio is shorter than 500ms at the beam's faster rate.
 buffers.set(mapping.strawberry,{duration:.21} as AudioBuffer);
 bus.play('superCast','strawberry');
 assert.equal(ctx.sources[2].kind,'oscillator');
 assert.deepEqual(ctx.sources[2].stops,[11.5]);
});

test('super voices share the existing 16-voice limit',()=>{
 const {bus,ctx}=fixture(false);
 for(let i=0;i<17;i++)bus.play('superCast',characters[i%6]);
 assert.equal(bus.diagnostics().activeEffects,16);
 assert.equal(ctx.sources[0].stops.at(-1),10);
 assert.equal(ctx.sources[0].disconnected,true);
 assert.equal(ctx.sources[0].connected!.disconnected,true);
 bus.setPaused(true);
 assert.equal(bus.diagnostics().activeEffects,0);
 assert.ok(ctx.sources.every(source=>source.disconnected&&source.connected!.disconnected));
});

test('normal shooting keeps its sample duration and does not increment super diagnostics',()=>{
 const {bus,ctx}=fixture();
 bus.play('shoot','strawberry');
 const source=ctx.sources[0];
 assert.deepEqual(source.started,[0,0,2]);
 assert.deepEqual(source.stops,[]);
 assert.equal(source.connected!.gain.value,.8);
 assert.equal(bus.diagnostics().superPlayed,0);
 assert.equal(bus.diagnostics().lastSuper,null);
});
