import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ArenaEngine} from '../src/game/engine';
import {idleInput, STEP_MS, type ControlInput, type Fighter, type StageId} from '../src/game/model';
import type {FormId} from '../src/game/forms';

export interface LandingCase {
  id: string;
  character: 'coffee' | 'default';
  form: FormId;
  stage: StageId;
  stepMs: number;
  seed: number;
  location: 'center' | 'left-edge' | 'right-edge' | 'outside-right';
  launch: 'uppercut' | 'oblique-hit';
  skillsReady: boolean;
  attackerFacing?: -1 | 1;
}
type ReactionHit = {attacker:Fighter; victim:Fighter; damage:number; power:number; angle:number; melee?:boolean};
type Hooks = {
  hit(hit:ReactionHit):void;
  think(f:Fighter, opponent:Fighter):ControlInput;
  control(f:Fighter, input:ControlInput):void;
};
export type LandingPolicy = 'native' | 'neutral-descent';
const EPS = 1e-6;
const round = (value:number) => Math.round(value * 1e6) / 1e6;
const clone = <T>(value:T):T => JSON.parse(JSON.stringify(value));
export function fighterEvidence(f:Fighter) {
  return {x:round(f.x), y:round(f.y), vx:round(f.vx), vy:round(f.vy), facing:f.facing,
    grounded:f.grounded, platformId:f.platformId, state:f.state, action:f.action,
    damage:f.damage, stocks:f.stocks, deaths:f.deaths, stunMs:round(f.stunMs),
    hitstopMs:round(f.hitstopMs), hitAtMs:f.hitAtMs ?? null,
    downCooldownMs:round(f.downSpecialCooldownMs), superCooldownMs:round(f.superSpecialCooldownMs ?? 0)};
}
function controllableDescent(f:Fighter) {
  return !f.grounded && f.vy >= 0 && f.stunMs <= 0 && f.hitstopMs <= 0 && f.spawnMs <= 0 &&
    f.stocks > 0 && !['down','grabbed','spawn','eliminated'].includes(f.state) && !f.formState?.root;
}
export function landingCases():LandingCase[] {
  const cases:LandingCase[] = [];
  for (const [character,form] of [['coffee','double_espresso'],['default','classic']] as const) {
    for (const stepMs of [STEP_MS,25]) {
      const add = (location:LandingCase['location'], launch:LandingCase['launch'], skillsReady=false, stage:StageId='space', seed=11) => {
        cases.push({id:[stage,character,form,stepMs===25?'40hz':'60hz',seed,location,launch,skillsReady?'ready':'cooling'].join('/'),
          character,form,stage,stepMs,seed,location,launch,skillsReady});
      };
      for (const seed of [11,29]) {
        add('center','uppercut',false,'space',seed);
        add('center','uppercut',true,'space',seed);
        add('center','oblique-hit',false,'space',seed);
      }
      add('left-edge','uppercut');
      add('right-edge','uppercut');
      add('outside-right','oblique-hit');
      add('center','uppercut',false,'rooftop');
    }
  }
  return cases;
}
export function launchCase(c:LandingCase) {
  const engine = new ArenaEngine({mode:'versus', stage:c.stage, characters:['default',c.character],
    forms:['classic',c.form], ai:[false,false], aiLevels:[1,20], stocks:3, seed:c.seed,
    itemFrequency:0, starItems:false},c.stepMs);
  engine.phase = 'playing';
  const floor = engine.platforms.find(p => p.id === (c.stage==='space'?'fixed1':'main')) ??
    engine.platforms.filter(p => !p.oneWay).sort((a,b) => b.width-a.width)[0];
  assert.ok(floor,'Authored solid landing platform');
  const x = c.location==='left-edge'?floor.x+20:c.location==='right-edge'?floor.x+floor.width-20:
    c.location==='outside-right'?floor.x+floor.width+38:floor.x+floor.width/2;
  for (const f of engine.fighters) Object.assign(f,{x, y:floor.y, vx:0, vy:0, grounded:true,
    platformId:floor.id, jumpCount:0, state:'idle', action:'none', actionMs:0, actionFrame:0,
    spawnMs:0, invulnerableMs:0, hitstopMs:0, stunMs:0, aiCooldownMs:0,
    downSpecialCooldownMs:c.skillsReady?0:60000, superSpecialCooldownMs:c.skillsReady?0:60000});
  if (c.location==='outside-right') {
    Object.assign(engine.fighters[0],{x:floor.x+floor.width-30});
    Object.assign(engine.fighters[1],{y:floor.y-84, grounded:false, platformId:null, jumpCount:1});
  }
  if(c.attackerFacing)engine.fighters[0].facing=c.attackerFacing;
  const initial = engine.fighters.map(fighterEvidence);
  const victim=engine.fighters[1];
  const initialLandingSupport=engine.platforms.filter(p=>p.y>=victim.y && victim.x+14>p.x && victim.x-14<p.x+p.width).map(p=>p.id);
  if(c.location==='outside-right')assert.equal(initialLandingSupport.length,0,'Recovery fixture must start without a landing beneath the body');
  const h = engine as unknown as Hooks, originalHit = h.hit;
  // Use an actual CPU seat for the contact. Hold it stationary only until the first hit.
  engine.config.ai![1]=true;
  const originalThink=h.think;h.think=function(f,opponent){return f.id===1?idleInput():originalThink.call(this,f,opponent);};
  const contacts:{atMs:number; attackerAction:string; damageBefore:number; after:ReturnType<typeof fighterEvidence>; angle:number}[]=[];
  h.hit = function(hit) {
    const before = hit.victim.damage, action = hit.attacker.action;
    originalHit.call(this,hit);
    if (hit.victim.id===1 && hit.victim.damage>before) contacts.push({atMs:round(engine.timeMs),
      attackerAction:action, damageBefore:before, after:fighterEvidence(hit.victim), angle:hit.angle});
  };
  if (c.launch==='oblique-hit') {
    // Exercise the real damage/reaction pipeline; never seed a launch velocity.
    h.hit({attacker:engine.fighters[0],victim:engine.fighters[1],damage:10,power:6,angle:75,melee:true});
  } else {
    for (let i=0;i<40 && contacts.length===0;i++) {
      engine.step([{...idleInput(),punch:true,punchPressed:i===0,upModifier:true},idleInput()]);
    }
  }
  h.hit = originalHit;
  h.think=originalThink;
  assert.equal(contacts.length,1,c.id+': initial damaging contact');
  const hit = contacts[0];
  assert.equal(hit.after.state,'thrown',c.id+': actual launch reaction');
  assert.ok(hit.after.damage>hit.damageBefore && hit.after.stunMs>0 && hit.after.hitstopMs>0,c.id+': damage, stun and hitstop');
  assert.ok(hit.after.vy<0,c.id+': upward launch');
  if (c.launch==='uppercut') {
    assert.equal(hit.attackerAction,'uppercut');
    assert.ok(Math.abs(hit.after.vx)<EPS,c.id+': vertical strike has no horizontal launch impulse');
  } else assert.ok(hit.after.vx>1,c.id+': oblique hook keeps its real horizontal impulse');
  engine.config.ai![1] = true;
  return {engine, floor:{...floor}, initial, initialLandingSupport, hit, snapshot:engine.exportState()};
}
export function runLanding(c:LandingCase, policy:LandingPolicy='native', repeatUppercut=false, observe=true, captured?:ReturnType<typeof launchCase>, pursuit:'none'|'jump'|'track-jump'|'shadow'='none') {
  const launch = captured ?? launchCase(c), e=new ArenaEngine(launch.snapshot.config,c.stepMs);
  e.importState(launch.snapshot);
  const launchStateHash=e.stateHash(), h=e as unknown as Hooks;
  const originalThink=h.think, originalControl=h.control, originalHit=h.hit;
  const descent:{atMs:number;before:ReturnType<typeof fighterEvidence>;after:ReturnType<typeof fighterEvidence>;dx:number;input:ControlInput}[]=[];
  const acceptedSkills:{atMs:number;channel:string;cooldownBefore:number;upReadyBefore:boolean}[]=[];
  const hits:{atMs:number;axisDistance:number;forward:number;vertical:number;damageBefore:number;after:ReturnType<typeof fighterEvidence>;attackerAction:string}[]=[];
  const opponentHits:{atMs:number;attackerAction:string;after:ReturnType<typeof fighterEvidence>}[]=[];
  let pending:{atMs:number;before:ReturnType<typeof fighterEvidence>;input:ControlInput}|undefined;
  let firstLanding:({atMs:number;axisDistance:number;signedAxisDistance:number;fighter:ReturnType<typeof fighterEvidence>}|null)=null;
  let path=0, signedTravel=0, descentFrames=0;
  let jumped=false,aerialSwing=false;
  const originX=e.fighters[0].x;
  let swingTravel=0;
  h.think=function(f,opponent) {
    const neutral=policy==='neutral-descent' && f.id===1 && controllableDescent(f);
    const result=originalThink.call(this,f,opponent);
    return neutral?idleInput():result;
  };
  if (observe) h.control=function(f,input) {
    if (f.id!==1) {originalControl.call(this,f,input);return;}
    if (controllableDescent(f)) {
      pending={atMs:round(e.timeMs),before:fighterEvidence(f),input:{...input}};
    }
    const before={action:f.action, down:f.downSpecialCooldownMs, ultimate:f.superSpecialCooldownMs??0,
      upReady:f.upSpecialReady, downId:f.formState?.down?.castId, ultimateId:f.formState?.ultimate?.castId};
    originalControl.call(this,f,input);
    if (f.formState?.down?.castId!==undefined && f.formState.down.castId!==before.downId ||
        f.action==='downSpecial' && before.action!=='downSpecial')
      acceptedSkills.push({atMs:round(e.timeMs),channel:'down',cooldownBefore:before.down,upReadyBefore:before.upReady});
    if (f.formState?.ultimate?.castId!==undefined && f.formState.ultimate.castId!==before.ultimateId ||
        f.action==='superSpecial' && before.action!=='superSpecial')
      acceptedSkills.push({atMs:round(e.timeMs),channel:'ultimate',cooldownBefore:before.ultimate,upReadyBefore:before.upReady});
    if (f.action==='upSpecial' && before.action!=='upSpecial')
      acceptedSkills.push({atMs:round(e.timeMs),channel:'up',cooldownBefore:0,upReadyBefore:before.upReady});
  };
  h.hit=function(hit) {
    const before=hit.victim.damage, axisDistance=Math.abs(hit.victim.x-hit.attacker.x), action=hit.attacker.action;
    const forward=(hit.victim.x-hit.attacker.x)*hit.attacker.facing,vertical=hit.victim.y-hit.attacker.y;
    originalHit.call(this,hit);
    if (hit.victim.id===1 && hit.victim.damage>before) hits.push({atMs:round(e.timeMs),
      axisDistance:round(axisDistance),forward:round(forward),vertical:round(vertical),damageBefore:before,after:fighterEvidence(hit.victim),attackerAction:action});
    if (hit.victim.id===0 && hit.victim.damage>before) opponentHits.push({atMs:round(e.timeMs),attackerAction:action,after:fighterEvidence(hit.victim)});
  };
  for (let frame=0;frame<Math.ceil(8000/c.stepMs);frame++) {
    const f=e.fighters[1];
    // A stationary opponent repeats the same real move, with no tracking or teleport.
    const attack=repeatUppercut && f.vy>=0 && f.y>=launch.floor.y-72;
    const jumpChase=pursuit==='jump'||pursuit==='track-jump';
    const pursuer=e.fighters[0],hop=jumpChase&&!jumped&&pursuer.grounded&&pursuer.action==='none'&&f.vy>=-2;
    const upper=jumpChase?jumped&&!pursuer.grounded&&!aerialSwing:attack;
    const attacker={...idleInput(),jump:hop,jumpPressed:hop,punch:upper,punchPressed:upper,upModifier:upper};
    if(pursuit==='track-jump'||pursuit==='shadow'){
      attacker.left=f.x<pursuer.x-2;attacker.right=f.x>pursuer.x+2;
    }
    pending=undefined;
    e.step([attacker,idleInput()]);
    if(hop&&!pursuer.grounded&&pursuer.vy<0)jumped=true;
    if(!aerialSwing&&jumped&&!pursuer.grounded&&['uppercut','airPunch'].includes(pursuer.action)){
      aerialSwing=true;swingTravel=round(pursuer.x-originX);
    }
    if (pending) {
      const sample=pending as {atMs:number;before:ReturnType<typeof fighterEvidence>;input:ControlInput};
      const dx=f.x-sample.before.x;
      path+=Math.abs(dx);signedTravel+=dx;descentFrames++;
      descent.push({...sample,after:fighterEvidence(f),dx:round(dx)});
    }
    if (f.grounded) {
      firstLanding={atMs:round(e.timeMs),axisDistance:round(Math.abs(f.x-e.fighters[0].x)),
        signedAxisDistance:round(f.x-e.fighters[0].x),fighter:fighterEvidence(f)};
      break;
    }
    if (f.stocks!==3 || hits.length>0 || e.phase==='finished') break;
  }
  return {case:c,policy,pursuit,repeatUppercut,jumped,aerialSwing,swingTravel,initial:launch.initial,initialLandingSupport:launch.initialLandingSupport,launch:launch.hit,launchStateHash,landingPlatform:launch.floor,
    firstDescent:descent.length?descent[0].before:null,descentFrames,controllableDescentPath:round(path),controllableDescentSignedTravel:round(signedTravel),
    firstLanding,rehits:hits,axisRehit:hits.some(hit=>hit.attackerAction==='uppercut'&&hit.axisDistance<=42+EPS),
    acceptedSkills,descent,opponentHits,final:{atMs:round(e.timeMs),fighter:fighterEvidence(e.fighters[1]),opponent:fighterEvidence(e.fighters[0]),stateHash:e.stateHash()}};
}
export function replayLanding(c:LandingCase) {
  const {engine:e}=launchCase(c);
  for(let i=0;i<Math.ceil(4000/c.stepMs)&&!controllableDescent(e.fighters[1]);i++)e.step();
  assert.ok(controllableDescent(e.fighters[1]),c.id+': snapshot before controllable descent');
  const snapshot=clone(e.exportState()), restored=new ArenaEngine(snapshot.config,c.stepMs);
  restored.importState(snapshot);
  for(let i=0;i<120;i++) {
    e.step();restored.step();assert.equal(restored.stateHash(),e.stateHash(),c.id+': JSON replay frame '+i);
  }
  return {caseId:c.id,frames:120,checkpoint:round(snapshot.timeMs),hash:e.stateHash(),identical:true};
}
// Observe untouched CPU inputs; resolve each real uppercut at first contact, landing or stock loss.
function observeCpuMatch(stage:StageId,seed:number){
  const e=new ArenaEngine({mode:'versus',stage,seed,characters:['default','coffee'],forms:['classic','double_espresso'],
    ai:[true,true],aiLevels:[20,20],stocks:3,itemFrequency:0,starItems:false},STEP_MS);
  const h=e as unknown as Hooks,hit=h.hit;
  const episodes:{victim:number;attacker:number;atMs:number;originX:number;landingOffset?:number;outcome:string}[]=[];
  const pending=new Map<number,(typeof episodes)[number]>();
  h.hit=function(contact){
    const {victim,attacker}=contact,action=attacker.action,damage=victim.damage,wasGrounded=victim.grounded;
    hit.call(this,contact);
    if(victim.damage<=damage)return;
    const prior=pending.get(victim.id);
    if(prior){prior.outcome=!wasGrounded&&contact.melee&&prior.attacker===attacker.id&&action==='uppercut'?'second-uppercut':'other-contact';pending.delete(victim.id);}
    if(contact.melee&&action==='uppercut'&&victim.state==='thrown'){
      const episode={victim:victim.id,attacker:attacker.id,atMs:round(e.timeMs),originX:victim.x,outcome:'unresolved'};
      episodes.push(episode);pending.set(victim.id,episode);
    }
  };
  for(let frame=0;frame<60*90&&e.phase!=='finished';frame++){
    e.step();
    for(const [id,episode] of pending){
      const f=e.fighters[id];
      if(f.spawnMs>0||f.stocks<=0){episode.outcome='stock-loss';pending.delete(id);}
      else if(f.grounded){episode.outcome='landed';episode.landingOffset=round(f.x-episode.originX);pending.delete(id);}
    }
  }
  return {stage,seed,timeMs:round(e.timeMs),episodes};
}
export function measureLanding(variant:'baseline'|'new') {
  assert.equal(process.env.ARENA_LANDING_EVASION_ISOLATED,'1','Use run-landing-evasion-isolated.sh');
  assert.equal(process.cwd(),'/work');
  for(const path of ['/mnt','/home','/etc/resolv.conf','/work/.env','/work/.local','/work/.wrangler'])
    assert.ok(!existsSync(path),'Unexpected host/state path: '+path);
  assert.ok(Object.keys(networkInterfaces()).every(name=>name==='lo'));
  const runs=landingCases().map(c=>{
    const captured=launchCase(c);
    const native=runLanding(c,'native',false,true,captured), neutral=runLanding(c,'neutral-descent',false,true,captured), repeat=runLanding(c,'native',true,true,captured);
    const passiveX=neutral.firstLanding?.fighter.x??neutral.final.fighter.x;
    const activeX=native.firstLanding?.fighter.x??native.final.fighter.x;
    const center=c.stage==='space'&&c.location==='center'&&c.launch==='uppercut';
    const jump=center&&!c.skillsReady?runLanding(c,'native',false,true,captured,'jump'):undefined;
    const tracking=jump?runLanding(c,'native',false,true,captured,'track-jump'):undefined;
    const shadow=center&&c.form==='double_espresso'?runLanding(c,'native',false,true,captured,'shadow'):undefined;
    return {case:c,native,neutral,repeat,jump,tracking,shadow,causal:{sameInitialHit:native.launchStateHash===neutral.launchStateHash&&JSON.stringify(native.launch)===JSON.stringify(neutral.launch),
      landingDeltaFromNeutral:round(activeX-passiveX),
      descentTravelDeltaFromNeutral:round(native.controllableDescentSignedTravel-neutral.controllableDescentSignedTravel),
      measuredAtLanding:!!native.firstLanding&&!!neutral.firstLanding}};
  });
  const verification=landingCases().filter(c=>c.stage==='space'&&c.location==='center'&&c.seed===11&&
    c.launch==='uppercut'&&!c.skillsReady).map(c=>{
      const observed=runLanding(c),clean=runLanding(c,'native',false,false),repeated=runLanding(c);
      assert.equal(observed.final.stateHash,clean.final.stateHash,'Observation changed engine behavior');
      assert.deepEqual(observed,repeated,'Nondeterministic measurement');
      return {...replayLanding(c),observationNeutral:true};
    });
  return {schema:1,variant,protocol:{
    initial:'Authored platform; zero initial velocities; CPU seat is present at contact; ordinary decisions resume immediately after confirmed damage/stun/launch.',
    launches:'uppercut: real player input and melee collision. oblique-hit: original engine.hit, damage=10, power=6, angle=75; never assign launch velocities.',
    control:'Native CPU; neutral fork discards CPU output only while airborne, descending and out of hitstop/stun. Both begin at the identical deterministic post-hit state.',
    movement:'Actual position deltas in engine.control -> engine.move frames, recorded separately from initial vx and neutral inertia; input bits alone are never success.',
    repeat:'Stationary player repeatedly requests real uppercuts only as the victim descends near the platform. Accepted damaging hits, not requests, define axisRehit.',
    scope:'Synthetic two-fighter controlled regression; current shared dependencies and one captured historical engine. No claim about unmeasured natural matches.',
    baselineReality:'A baseline may already drift via existing recovery/skills; every outcome and neutral result is retained without forcing the historical bug.'},
    isolation:JSON.parse(readFileSync('artifacts/isolation.json','utf8')),verification,runs,
    cpuMatches:(['space','rooftop'] as const).flatMap(stage=>[11,29].map(seed=>observeCpuMatch(stage,seed)))};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const variant=process.argv[2];assert.ok(variant==='baseline'||variant==='new','Expected baseline|new');
  console.log(JSON.stringify(measureLanding(variant),null,2));
}
