import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AudioBus} from './audio';
import {FORM_AUDIO_PALETTE} from './form-audio-palette';
import type {SkillAudioCue} from './form-audio-cues';
import type {CharacterId} from './game/model';
import type {FormId} from './game/forms';

class FakeParam {
 value=1;events:{kind:string;value:number;time:number}[]=[];
 setValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'set',value,time});}
 linearRampToValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'linear',value,time});}
 exponentialRampToValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'exponential',value,time});}
 setTargetAtTime(value:number,time:number){this.value=value;this.events.push({kind:'target',value,time});}
}
class FakeGain {
 gain=new FakeParam();target:unknown;disconnected=false;
 connect(target:unknown){this.target=target;}
 disconnect(){this.disconnected=true;}
}
class FakeSource {
 buffer:(AudioBuffer&{name?:string})|null=null;playbackRate=new FakeParam();frequency=new FakeParam();
 type:OscillatorType='sine';onended:(()=>void)|null=null;target:FakeGain|null=null;
 started:number[]=[];stops:number[]=[];disconnected=false;ended=false;heard=false;
 constructor(readonly ctx:FakeContext,readonly kind:'buffer'|'oscillator'){}
 connect(target:FakeGain){this.target=target;}
 disconnect(){this.disconnected=true;}
 start(...args:number[]){this.started=args;}
 stop(time=this.ctx.currentTime){this.stops.push(time);}
 advance(time:number){
  const start=Math.max(this.started[0]??0,10),duration=this.started[2];
  const automatic=this.kind==='buffer'&&duration!==undefined?start+duration/this.playbackRate.value:Infinity;
  const end=Math.min(this.stops.at(-1)??Infinity,automatic);
  if(!this.ended&&start<end&&time>=start)this.heard=true;
  if(!this.ended&&time>=end){this.ended=true;this.onended?.();}
 }
}
class FakeContext {
 currentTime=10;state:AudioContextState='running';sources:FakeSource[]=[];
 createGain(){return new FakeGain();}
 createBufferSource(){const source=new FakeSource(this,'buffer');this.sources.push(source);return source;}
 createOscillator(){const source=new FakeSource(this,'oscillator');this.sources.push(source);return source;}
 advanceTo(time:number){this.currentTime=time;for(const source of this.sources)source.advance(time);}
}
const identities=(Object.keys(FORM_AUDIO_PALETTE) as CharacterId[]).flatMap(character=>(Object.keys(FORM_AUDIO_PALETTE[character]) as FormId[]).map(form=>({character,form})));
const phases:SkillAudioCue['phase'][]=['cast','deploy','ready','release','hit','warning','finish','recall','counter','charge','step1','step2','step3'];
function cue(overrides:Partial<SkillAudioCue>={}):SkillAudioCue {return {character:'strawberry',form:'aurora',channel:'down',phase:'cast',key:'owner0:cast1',...overrides};}
function fixture(samples=true){
 const bus=new AudioBus(),ctx=new FakeContext();
 const state=bus as unknown as {context:AudioContext;effectsGain:GainNode;master:GainNode;musicGain:GainNode;buffers:Map<string,AudioBuffer>;voices:Set<{priority:number}>;skillCueHistory:Set<string>};
 const effects=ctx.createGain();
 state.context=ctx as unknown as AudioContext;state.effectsGain=effects as unknown as GainNode;
 state.master=ctx.createGain() as unknown as GainNode;state.musicGain=ctx.createGain() as unknown as GainNode;
 if(samples)for(const forms of Object.values(FORM_AUDIO_PALETTE))for(const sound of Object.values(forms))for(const file of [sound.down,sound.ultimate,sound.impact])state.buffers.set(file,{duration:2,name:file} as unknown as AudioBuffer);
 return {bus,ctx,state,effects};
}
function signature(ctx:FakeContext){return JSON.stringify(ctx.sources.map(s=>({kind:s.kind,file:s.buffer?.name,type:s.type,frequency:s.frequency.events,rate:s.playbackRate.events,start:s.started,stop:s.stops,gain:s.target?.gain.events})));}

test('18 character/form voices and Q/R remain distinct in scheduled WebAudio, including full synthesis',()=>{
 assert.equal(identities.length,18);
 for(const samples of [true,false]){
  const signatures=new Set<string>();
  for(const identity of identities){
   const q=fixture(samples),r=fixture(samples);
   q.bus.playSkillCues([cue({...identity})]);r.bus.playSkillCues([cue({...identity,channel:'ultimate'})]);
   assert.notEqual(signature(q.ctx),signature(r.ctx),identity.character+':'+identity.form);
   signatures.add(signature(q.ctx));
   assert.equal(q.bus.diagnostics().skillPlayed,1);
   assert.equal(q.bus.diagnostics().lastSkill?.form,identity.form);
   q.ctx.advanceTo(11);r.ctx.advanceTo(11);
   assert.equal(q.bus.diagnostics().activeEffects,0);assert.equal(r.bus.diagnostics().activeEffects,0);
  }
  assert.equal(signatures.size,18);
 }
});

test('all 13 phases differ and short envelopes respect actual start and end scheduling',()=>{
 for(const identity of identities){
  const signatures=new Set<string>();
  for(const phase of phases){
   const {bus,ctx,effects}=fixture();bus.playSkillCues([cue({...identity,phase})]);signatures.add(signature(ctx));
   assert.ok(ctx.sources.length>=2&&ctx.sources.length<=4);
   for(const source of ctx.sources){
    assert.equal(source.target?.target,effects);
    assert.ok(source.started[0]>=10);assert.ok(source.stops[0]>source.started[0]);assert.ok(source.stops[0]<=10.5);
    const envelope=source.target!.gain.events;
    assert.equal(envelope[0].value,0);assert.equal(envelope.at(-1)!.value,0);
    assert.ok(envelope.every(event=>event.value>=0&&event.value<=.45));
    assert.ok(envelope.every((event,index)=>index===0||event.time>=envelope[index-1].time));
   }
   ctx.advanceTo(11);assert.equal(bus.diagnostics().activeEffects,0);
   assert.ok(ctx.sources.every(source=>source.disconnected&&source.target!.disconnected));
  }
  assert.equal(signatures.size,phases.length,identity.character+':'+identity.form);
 }
});

test('crystal shimmer, motor charge/ignition, metal rhythm, ice cracks, beacon stages and three slashes have distinct timing',()=>{
 const {bus,ctx}=fixture(false);bus.playSkillCues([cue({character:'peach',form:'rocket_rider',phase:'charge'})]);
 const motor=ctx.sources[0].frequency.events;assert.ok(motor.at(-1)!.value>motor[0].value);
 const ignition=fixture();ignition.bus.playSkillCues([cue({character:'peach',form:'rocket_rider',phase:'release'})]);
 assert.ok(ignition.ctx.sources.some(source=>source.buffer?.name==='Boom2.mp3'&&source.started[0]>10.08));
 const ice=fixture(false);ice.bus.playSkillCues([cue({character:'coffee',form:'cold_brew',phase:'release'})]);
 assert.ok(ice.ctx.sources.slice(1).every(source=>source.stops[0]-source.started[0]<.046));
 for(const [character,form,stages] of [
  ['default','storm_core',['cast','deploy','recall']],
  ['aubergine','shadow_ronin',['step1','step2','step3']],
 ] as const){
  const signatures=new Set<string>(),counts:number[]=[];
  for(const phase of stages){const f=fixture(false);f.bus.playSkillCues([cue({character,form,phase})]);signatures.add(signature(f.ctx));counts.push(f.ctx.sources.length);}
  assert.equal(signatures.size,3);if(form==='shadow_ronin')assert.deepEqual(counts,[2,3,4]);
 }
});

test('duplicates and continuous contacts are suppressed without losing simultaneous 2v2 heavy attacks',()=>{
 const {bus,ctx}=fixture();
 const hit=cue({phase:'hit'});bus.playSkillCues(Array.from({length:30},(_,index)=>({...hit,key:'contact:'+index})));
 assert.equal(bus.diagnostics().skillPlayed,2);assert.equal(bus.diagnostics().skillSuppressed,28);
 bus.playSkillCues([hit,hit]);assert.equal(bus.diagnostics().skillPlayed,2);
 ctx.advanceTo(10.1);bus.playSkillCues([cue({phase:'hit',key:'later-contact'})]);assert.equal(bus.diagnostics().skillPlayed,3);
 const fight=fixture();
 const heavy=[cue({key:'p0',phase:'finish'}),cue({key:'p1',phase:'finish'}),cue({character:'peach',form:'rocket_rider',key:'p2',phase:'release'}),cue({character:'trash',form:'recycler',key:'p3',phase:'counter'})];
 fight.bus.playSkillCues(heavy);assert.equal(fight.bus.diagnostics().skillPlayed,4);
 assert.equal(fight.ctx.sources.filter(source=>source.kind==='buffer'&&!source.disconnected&&source.started[0]===10).length,4);
 assert.ok(fight.bus.diagnostics().activeEffects<=16);
 fight.bus.playSkillCues(heavy);assert.equal(fight.bus.diagnostics().skillPlayed,4);
 const cores=fight.ctx.sources.filter(source=>source.kind==='buffer'&&source.started[0]===10);
 for(let i=0;i<30;i++)fight.bus.play('ui');
 assert.ok(cores.every(source=>!source.disconnected));assert.ok(fight.bus.diagnostics().activeEffects<=16);
 const mirror=fixture(false);
 mirror.bus.playSkillCues(Array.from({length:4},(_,owner)=>cue({owner,phase:'hit',key:'same-contact'})));
 assert.equal(mirror.bus.diagnostics().skillPlayed,4);
 mirror.bus.playSkillCues(Array.from({length:4},(_,owner)=>cue({owner,phase:'hit',key:'next-frame'})));
 assert.equal(mirror.bus.diagnostics().skillPlayed,4);
 for(const phase of ['charge','warning','ready'] as const){
  const throttled=fixture(false);throttled.bus.playSkillCues(Array.from({length:10},(_,i)=>cue({phase,key:String(i)})));
  assert.equal(throttled.bus.diagnostics().skillPlayed,2);throttled.ctx.advanceTo(10.2);
  throttled.bus.playSkillCues([cue({phase,key:'new-window'})]);assert.equal(throttled.bus.diagnostics().skillPlayed,3);
 }
});

test('mute, pause and scene transitions cancel already scheduled future voices and never replay them',()=>{
 for(const samples of [true,false])for(const action of ['mute','pause','scene'] as const){
  const {bus,ctx}=fixture(samples);bus.playSkillCues([cue({character:'aubergine',form:'shadow_ronin',phase:'step3'})]);
  const scheduled=ctx.sources.filter(source=>source.started[0]>10.01);assert.ok(scheduled.length>0);
  ctx.advanceTo(10.005);
  if(action==='mute')bus.set(.55,true);if(action==='pause')bus.setPaused(true);if(action==='scene')bus.setScene('space');
  assert.equal(bus.diagnostics().activeEffects,0);
  assert.ok(ctx.sources.every(source=>source.disconnected&&source.target!.disconnected&&source.stops.at(-1)===10.005));
  if(action==='mute')bus.set(.55,false);if(action==='pause')bus.setPaused(false);
  ctx.advanceTo(11);assert.ok(scheduled.every(source=>!source.heard));assert.equal(ctx.sources.length,4);
 }
});

test('all samples and fallback tones use the single priority voice pool and effects volume',()=>{
 for(const samples of [true,false]){
  const {bus,ctx,effects}=fixture(samples);bus.set(.21,false,.37);
  assert.equal(effects.gain.events.at(-1)!.value,.21);assert.equal(bus.diagnostics().musicVolume,.37);
  for(let i=0;i<20;i++)bus.play('ui');
  assert.equal(bus.diagnostics().activeEffects,16);assert.ok(ctx.sources.slice(0,4).every(source=>source.disconnected));
  assert.ok(ctx.sources.every(source=>source.target!.target===effects));
  for(let i=0;i<16;i++)bus.play('superCast','peach');
  assert.equal(bus.diagnostics().activeEffects,16);
  const count=ctx.sources.length;bus.play('ui');bus.playSkillCues([cue()]);assert.equal(ctx.sources.length,count);
  bus.set(.21,true);assert.equal(bus.diagnostics().activeEffects,0);
  assert.ok(ctx.sources.every(source=>source.disconnected&&source.target!.disconnected));
  bus.play('ui');bus.playSkillCues([cue({key:'muted'})]);assert.equal(ctx.sources.length,count);
  bus.set(.21,false);bus.playSkillCues([cue({key:'muted'})]);assert.equal(ctx.sources.length,count);
 }
});

test('locked, suspended, paused and muted cues are consumed without deferred playback',()=>{
 const locked=new AudioBus();locked.playSkillCues([cue()]);assert.equal(locked.diagnostics().skillPlayed,0);
 for(const condition of ['suspended','paused','muted'] as const){
  const {bus,ctx}=fixture(false);
  if(condition==='suspended')ctx.state='suspended';if(condition==='paused')bus.setPaused(true);if(condition==='muted')bus.set(.4,true);
  bus.playSkillCues([cue()]);ctx.state='running';bus.setPaused(false);bus.set(.4,false);bus.playSkillCues([cue()]);
  assert.equal(ctx.sources.length,0);assert.equal(bus.diagnostics().skillPlayed,0);
 }
});

test('missing or unusably short files synthesize once; later decoded samples are used only for new cues',()=>{
 const {bus,ctx,state}=fixture(false);bus.playSkillCues([cue()]);
 assert.ok(ctx.sources.every(source=>source.kind==='oscillator'));
 const before=ctx.sources.length;state.buffers.set('Star.mp3',{duration:2,name:'Star.mp3'} as unknown as AudioBuffer);
 ctx.advanceTo(11);assert.equal(ctx.sources.length,before);assert.equal(bus.diagnostics().activeEffects,0);
 bus.playSkillCues([cue()]);assert.equal(ctx.sources.length,before);
 bus.playSkillCues([cue({key:'new'})]);assert.equal(ctx.sources[before].kind,'buffer');
 state.buffers.set('Star.mp3',{duration:.001} as AudioBuffer);
 const short=ctx.sources.length;bus.playSkillCues([cue({key:'short'})]);assert.equal(ctx.sources[short].kind,'oscillator');
 ctx.advanceTo(12);assert.equal(bus.diagnostics().activeEffects,0);
});

test('six B super openings are distinct, keep the public super API, and release at the cut-in boundary',()=>{
 const bForms:Partial<Record<CharacterId,FormId>>={strawberry:'aurora',peach:'rocket_rider',trash:'recycler',coffee:'cold_brew',default:'storm_core',aubergine:'shadow_ronin'};
 for(const samples of [true,false]){
  const signatures=new Set<string>();
  for(const [character,form] of Object.entries(bForms) as [CharacterId,FormId][]){
   const {bus,ctx}=fixture(samples);
   bus.playSuperCues({fighters:[{id:0,form}]},[{id:1,kind:'superCast',character,owner:0,castAtMs:10,x:0,y:0,color:0,ageMs:0,lifeMs:500}]);
   assert.equal(bus.diagnostics().superPlayed,1);assert.equal(bus.diagnostics().lastSuper?.durationMs,500);
   signatures.add(signature(ctx));assert.equal(ctx.sources.length,1);assert.deepEqual(ctx.sources[0].stops,[10.5]);
   ctx.advanceTo(10.5);assert.equal(bus.diagnostics().activeEffects,0);
  }
  assert.equal(signatures.size,6);
 }
});

test('diagnostics keep only eight recent cues and a bounded replay history, with copied records',()=>{
 const {bus,ctx,state}=fixture(false);
 for(let i=0;i<1030;i++){bus.playSkillCues([cue({key:String(i)})]);ctx.advanceTo(ctx.currentTime+.5);}
 const diagnostics=bus.diagnostics();assert.equal(diagnostics.skillPlayed,1030);assert.equal(diagnostics.recentSkills.length,8);
 assert.equal(diagnostics.lastSkill?.key,'1029');assert.equal(state.skillCueHistory.size,1024);
 diagnostics.recentSkills[0].phase='finish';assert.equal(bus.diagnostics().recentSkills[0].phase,'cast');
 assert.equal(bus.diagnostics().activeEffects,0);
});
