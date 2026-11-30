import test from 'node:test';
import assert from 'node:assert/strict';
import {FormAudioObserver, type SkillAudioCue, type SkillAudioFrame} from './form-audio-cues';
import {ArenaEngine} from './game/engine';
import {FORMS,type FormId} from './game/forms';
import {idleInput,type CharacterId,type ControlInput,type Effect} from './game/model';

const down={...idleInput(),special:true,specialPressed:true,downModifier:true,superDirection:0} as const;
const ultimate={...idleInput(),special:true,specialPressed:true,superPressed:true,superHeld:true};
function match(character:CharacterId, form:FormId) {
  const e=new ArenaEngine({mode:'versus',characters:[character,'trash'],forms:[form,'classic'],stocks:5,seed:17,itemFrequency:0},25);
  e.phase='playing';
  e.platforms=[{id:'floor',x:-500,y:250,width:2200,height:30,oneWay:false,dx:0,dy:0}];
  (e as unknown as {updatePlatforms():void}).updatePlatforms=()=>{};
  e.fighters.forEach((f,i)=>Object.assign(f,{x:400+i*500,y:250,grounded:true,platformId:'floor',action:'none',state:'idle',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0}));
  const observer=new FormAudioObserver(), cues:SkillAudioCue[]=[];
  observer.collect(e,e);
  function tick(input:ControlInput=idleInput()) {
    e.step([input,idleInput()]);
    const events=observer.collect(e,e);
    assert.deepEqual(observer.collect(e,e),[]);
    cues.push(...events);
    return events;
  }
  function wait(n:number,input=idleInput()){while(n--) tick(input);}
  return {e,tick,wait,cues,phases:()=>cues.map(c=>c.phase)};
}

for(const {character,id} of FORMS) for(const channel of ['down','ultimate'] as const) {
  test(character+' '+id+' '+channel+' produces a post-windup cue',()=>{
    const m=match(character,id);
    const start=m.tick(channel==='down'?down:ultimate);
    if(channel==='ultimate') assert.deepEqual(start,[]);
    m.wait(150);
    assert.ok(m.cues.some(c=>c.character===character && c.form===id && c.channel===channel && c.phase!=='cast'),JSON.stringify(m.cues));
    assert.equal(new Set(m.cues.map(c=>c.key)).size,m.cues.length);
  });
}

test('remote beacon: steer silently, settle once, warp only on actual recall',()=>{
  const m=match('default','storm_core');m.tick(down);m.wait(10);
  m.wait(8,{...idleInput(),right:true});m.tick(down);m.wait(2);m.tick(down);
  assert.deepEqual(m.phases(),['cast','deploy','ready','recall']);
});

test('rocket aim and launch sound once, independent of changing angle',()=>{
  const m=match('peach','rocket_rider');m.tick(ultimate);
  m.wait(130,{...idleInput(),superHeld:true,aimUp:true});m.wait(40);
  assert.equal(m.phases().filter(x=>x==='charge').length,1);
  assert.equal(m.phases().filter(x=>x==='release').length,1);
});

test('storm warning precedes each strike, including final echo',()=>{
  const m=match('default','storm_core');m.tick(down);m.wait(10);m.tick(down);m.wait(5);
  m.tick(ultimate);m.wait(220);
  assert.deepEqual(m.cues.filter(c=>c.channel==='ultimate').map(c=>c.phase),['deploy','warning','hit','warning','hit','warning','finish']);
});

test('three ronin sweeps, no duplicate final visual slashes',()=>{
  const m=match('aubergine','shadow_ronin');m.tick(ultimate);
  for(let i=0;i<200&&!m.phases().includes('step1');i++) m.tick();
  m.tick(ultimate);m.tick();m.tick(ultimate);m.wait(25);
  assert.deepEqual(m.phases(),['step1','step2','step3']);
});

const empty:SkillAudioFrame={timeMs:0,fighters:[],effects:[],formEntities:[]};
test('point-blank rocket emits one launch before its blast',()=>{
  const m=match('peach','rocket_rider');
  m.e.platforms.push({id:'wall',x:415,y:110,width:20,height:140,oneWay:false,dx:0,dy:0});
  m.tick(ultimate);m.wait(140);
  assert.deepEqual(m.phases().filter(p=>p==='release'||p==='finish'),['release','finish']);
});

test('a mirror adds a real main ray, not a second finish cue',()=>{
  const m=match('strawberry','aurora');m.tick(down);m.wait(20);m.tick(ultimate);
  let reflected=false;
  for(let i=0;i<140;i++) {m.tick();reflected ||= m.e.formEntities.some(e=>e.kind==='auroraRay' && e.b2MirrorId!==undefined);}
  assert.equal(reflected,true);
  assert.deepEqual(m.cues.filter(c=>c.channel==='ultimate').map(c=>c.phase),['release','finish']);
});

test('manual ice detonation and mech hammer report actual finishes',()=>{
  const ice=match('coffee','cold_brew');ice.tick(down);ice.wait(45);ice.tick(down);
  assert.deepEqual(ice.phases(),['cast','deploy','ready','finish']);
  const mech=match('trash','recycler');mech.tick(ultimate);
  for(let i=0;i<180 && !mech.phases().includes('deploy');i++) mech.tick();
  mech.tick();mech.tick(ultimate);mech.wait(20);
  assert.deepEqual(mech.phases(),['deploy','finish']);
});

function impact(id:number,effectTag:string,ageMs=0):Effect {
  return {id,kind:'formImpact',effectTag,owner:1,character:'coffee',form:'cold_brew',ageMs,lifeMs:260,x:0,y:0,color:0};
}
test('old snapshots, rollback, simultaneous victims and independent scopes',()=>{
  const o=new FormAudioObserver(),a={},b={};
  const frame=(t:number,...effects:Effect[])=>({...empty,timeMs:t,effects});
  o.collect(a,empty);const live=frame(25,impact(2,'iceShatter'),impact(3,'iceShatter'));
  assert.equal(o.collect(a,live).length,1);
  assert.deepEqual(o.collect(a,empty),[]);assert.deepEqual(o.collect(a,live),[]);
  assert.deepEqual(o.collect(a,{...live,timeMs:50}),[]);
  assert.deepEqual(o.collect(b,live),[]);
  assert.deepEqual(o.collect(a,frame(800,impact(4,'iceDetonate'))),[]);
  assert.deepEqual(o.collect(a,frame(825,impact(4,'iceDetonate',25),impact(5,'iceShatter',200))),[]);
  assert.deepEqual(o.collect(a,frame(850,impact(6,'iceDetonate'))).map(c=>c.phase),['finish']);
});
