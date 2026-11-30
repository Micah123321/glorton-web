import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {ArenaEngine} from '../src/game/engine';
import {FORMS} from '../src/game/forms';
import type {Action, CombatEvent, ControlInput, Fighter, MatchConfig, StageId} from '../src/game/model';

const STAGES:StageId[]=['rooftop','mogadishu','b52','space'], LEVELS=[1,7,13,20], SEEDS=[0x13579bdf,0x2468ace1];
const FORMS18=FORMS.filter(f=>f.availability==='enabled'), NATURAL_MS=60000, INDUCED_MS=6000, EPS=1e-6;
type Scenario='natural'|'near-top-chase'|'near-top-skill-bait';
type Key='Q'|'R';
type Cast={atMs:number;player:number;key:Key;castId:number|null;x:number;y:number};
type Hit={atMs:number;attacker:number;source:string;vy:number;launch:boolean};
type Hooks={start(f:Fighter,a:Action):void;move(f:Fighter):void;think(f:Fighter,t:Fighter):ControlInput;hit(h:{attacker:Fighter;victim:Fighter;meta?:{source?:string};tag?:string}):void;emit(e:CombatEvent):void};
const round=(n:number)=>Math.round(n*1e6)/1e6;
const rate=(n:number,ms:number)=>ms?round(n*60000/ms):null;
const label=(f:{character:string;form?:string;id?:string})=>f.character+'/'+(f.form??f.id??'classic');
function state(f:Fighter){return {id:f.id,character:f.character,form:f.form??'classic',x:round(f.x),y:round(f.y),vx:round(f.vx),vy:round(f.vy),state:f.state,action:f.action,grounded:f.grounded,stocks:f.stocks,damage:f.damage,deaths:f.deaths,stunMs:round(f.stunMs),hitstopMs:round(f.hitstopMs),spawnMs:round(f.spawnMs),lastAttacker:f.lastAttacker,hitAtMs:f.hitAtMs??null,formState:structuredClone(f.formState??{})};}
function config(stage:StageId,level:number,seed:number,roster:number):MatchConfig{
 const forms=Array.from({length:4},(_,slot)=>FORMS18[(roster*4+slot)%FORMS18.length]);
 return {mode:'versus',stage,seed,characters:forms.map(f=>f.character),forms:forms.map(f=>f.id),ai:forms.map(()=>true),aiLevels:forms.map(()=>level),...(roster%2?{teams:[0,1,0,1]}:{}),stocks:3,rule:'time',timeLimitMs:0,itemFrequency:0,starItems:false};
}
function prepare(e:ArenaEngine,scenario:Scenario){
 if(scenario==='natural')return;
 // Only this synthetic group changes initial state; subsequent controls remain native CPU.
 while(e.phase==='countdown')e.step();
 const x=(e.bounds.left+e.bounds.right)/2;
 for(const [slot,f]of e.fighters.entries()){
  Object.assign(f,{x:x+(slot?80:0),y:e.bounds.top+(slot?42:95),vx:0,vy:0,state:'air',action:'none',actionMs:0,actionFrame:0,grounded:false,platformId:null,jumpCount:1,spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,aiCooldownMs:0});
  if(scenario==='near-top-skill-bait'){f.downSpecialCooldownMs=0;f.superSpecialCooldownMs=0;}
 }
}
function simulate(cfg:MatchConfig,scenario:Scenario,instrument=true){
 const e=new ArenaEngine(cfg);prepare(e,scenario);
 const initial=e.fighters.map(state),limit=scenario==='natural'?NATURAL_MS:INDUCED_MS;
 const players=e.fighters.map(f=>({player:f.id,character:f.character,form:f.form??'classic',effectiveMs:0,Q:0,R:0}));
 const accepted:Cast[]=[],topRingouts:Record<string,unknown>[]=[],deaths={top:0,left:0,right:0,bottom:0},seen=new Set<string>();
 const inputs:(ControlInput|null)[]=players.map(()=>null),lastHit:(Hit|null)[]=players.map(()=>null);
 const lastUp:({atMs:number;action:string}|null)[]=players.map(()=>null),history:Record<string,unknown>[][]=players.map(()=>[]);
 let activeMs=0,steps=0;
 const accept=(f:Fighter,key:Key,castId:number|null)=>{
  if(castId!==null){const id=f.id+':'+key+':'+castId;if(seen.has(id))return;seen.add(id);}
  players[f.id][key]++;accepted.push({atMs:round(e.timeMs),player:f.id,key,castId,x:round(f.x),y:round(f.y)});
 };
 if(instrument){
  const h=e as unknown as Hooks;
  for(const k of ['start','move','think','hit','emit']as const)assert.equal(typeof h[k],'function','Observation interface: '+k);
  const o={start:h.start,move:h.move,think:h.think,hit:h.hit,emit:h.emit};
  h.start=function(f,a){o.start.call(this,f,a);if(a==='downSpecial'&&(!f.form||f.form==='classic'))accept(f,'Q',null);};
  // Runtime input returns true for consumed reinputs too; only a new cast ID is acceptance.
  const runtime=(e as unknown as {formRuntime:{input(f:Fighter,c:'down'|'ultimate',d:-1|0|1):boolean}}).formRuntime;
  const originalInput=runtime.input;
  runtime.input=function(f,c,d){const before=f.formState?.[c]?.castId,result=originalInput.call(this,f,c,d),cast=f.formState?.[c];if(c==='down'&&cast&&cast.castId!==before)accept(f,'Q',cast.castId);return result;};
  h.move=function(f){
   if(f.vy<0&&f.stunMs<=0&&f.state!=='thrown'&&!f.formState?.displacement&&['upSpecial','downSpecial','superSpecial'].includes(f.action)&&lastHit[f.id]?.atMs!==e.timeMs)lastUp[f.id]={atMs:e.timeMs,action:f.action};
   o.move.call(this,f);
  };
  h.think=function(f,t){const i=o.think.call(this,f,t);inputs[f.id]={...i};return i;};
  h.hit=function(hit){const v=hit.victim,b={damage:v.damage,at:v.hitAtMs,vx:v.vx,vy:v.vy};o.hit.call(this,hit);
   if(v.damage!==b.damage||v.hitAtMs!==b.at||v.vx!==b.vx||v.vy!==b.vy)lastHit[v.id]={atMs:e.timeMs,attacker:hit.attacker.id,source:hit.meta?.source??hit.tag??'engine-default',vy:round(v.vy),launch:v.state==='thrown'&&v.stunMs>0};
  };
  h.emit=function(event){if(event.player!==undefined){const f=e.fighters[event.player];
   if(event.kind==='superCast')accept(f,'R',f.formState?.ultimate?.castId??null);
   if(event.kind==='jump')lastUp[f.id]={atMs:e.timeMs,action:'jump'};
   if(event.kind==='death'){
    const b=e.bounds;if(f.x<b.left)deaths.left++;if(f.x>b.right)deaths.right++;if(f.y>b.bottom)deaths.bottom++;
    if(f.y<b.top){deaths.top++;const hit=lastHit[f.id],up=lastUp[f.id],recent=hit&&e.timeMs-hit.atMs<=2500,displaced=!!f.formState?.displacement;
     const linked=displaced||!!(hit?.launch&&(f.state==='thrown'||f.stunMs>0||recent&&(!up||hit.atMs>=up.atMs)));
     const own=!recent&&!displaced&&!!up&&e.timeMs-up.atMs<=1500&&f.vy<0;
     topRingouts.push({atMs:round(e.timeMs),player:f.id,classification:linked?'hit-linked':own?'suspicious-self-ascent':'undetermined',lastAcceptedHit:hit,lastUpwardAction:up,bounds:{...b},atExit:state(f),lastInput:inputs[f.id],precedingStates:[...history[f.id]]});
    }
    lastHit[f.id]=null;lastUp[f.id]=null;history[f.id]=[];
   }
  }o.emit.call(this,event);};
 }
 while(activeMs+e.stepMs<=limit+EPS){
  assert.notEqual(e.phase,'finished','Early termination');assert.ok(++steps<=20000,'No clock progress');
  const before=e.timeMs,alive=e.fighters.map(f=>f.stocks>0);e.step();const elapsed=e.timeMs-before;
  if(elapsed<=0)continue;activeMs+=elapsed;if(!instrument)continue;
  for(const f of e.fighters){if(alive[f.id])players[f.id].effectiveMs+=elapsed;const h=history[f.id];
   if(f.y<e.bounds.top+260){h.push({atMs:round(e.timeMs),x:round(f.x),y:round(f.y),vy:round(f.vy),state:f.state,action:f.action,input:inputs[f.id],hitAtMs:f.hitAtMs??null});if(h.length>20)h.shift();}else h.length=0;
   if(f.grounded)lastUp[f.id]=null;
  }
 }
 assert.ok(Math.abs(activeMs-limit)<=EPS,'Unequal effective clock');
 if(instrument)assert.equal(players.reduce((n,p)=>n+p.Q+p.R,0),accepted.length);
 return {scenario,config:cfg,activeMs:round(activeMs),steps,initial,players:players.map(p=>({...p,effectiveMs:round(p.effectiveMs),QPerCpuMinute:rate(p.Q,p.effectiveMs),RPerCpuMinute:rate(p.R,p.effectiveMs)})),accepted,deaths,topRingouts,final:{phase:e.phase,timeMs:round(e.timeMs),stateHash:e.stateHash(),fighters:e.fighters.map(state)}};
}
type Result=ReturnType<typeof simulate>;
function summary(r:Result[]){const p=r.flatMap(r=>r.players),ms=p.reduce((n,p)=>n+p.effectiveMs,0),Q=p.reduce((n,p)=>n+p.Q,0),R=p.reduce((n,p)=>n+p.R,0),top=r.flatMap(r=>r.topRingouts);
 return {matches:r.length,effectiveCpuMinutes:round(ms/60000),Q,R,QPerCpuMinute:rate(Q,ms),RPerCpuMinute:rate(R,ms),topRingouts:top.length,hitLinked:top.filter(e=>e.classification==='hit-linked').length,suspiciousSelfAscent:top.filter(e=>e.classification==='suspicious-self-ascent').length,undetermined:top.filter(e=>e.classification==='undetermined').length,topEvidence:top.length?'Observed; inspect per-run evidence':'No sample; no absence-of-bug claim'};
}
function groups(r:Result[],key:(r:Result)=>string){return Object.fromEntries([...new Set(r.map(key))].map(k=>[k,summary(r.filter(r=>key(r)===k))]));}
const variant=process.argv[2];assert.ok(variant==='baseline'||variant==='new','Usage: baseline|new');
assert.equal(process.env.ARENA_CPU_TEMPO_ISOLATED,'1','Use isolated runner');assert.equal(process.cwd(),'/work');
for(const p of ['/mnt','/home','/etc/resolv.conf','/work/.env','/work/.local','/work/.wrangler'])assert.ok(!existsSync(p),'Host/state mount: '+p);
assert.ok(Object.keys(networkInterfaces()).every(n=>n==='lo'));assert.equal(FORMS18.length,18);
const natural:Result[]=[],induced:Result[]=[],verification:Record<string,unknown>[]=[];
function verify(cfg:MatchConfig,scenario:Scenario,measured:Result){const clean=simulate(cfg,scenario,false),replay=simulate(cfg,scenario);assert.equal(measured.final.stateHash,clean.final.stateHash,'Observation altered state');assert.deepEqual(measured,replay,'Nondeterminism');verification.push({scenario,stateHash:measured.final.stateHash,cleanStateHash:clean.final.stateHash,replayIdentical:true});}
for(const stage of STAGES)for(const level of LEVELS)for(const seed of SEEDS)for(let roster=0;roster<5;roster++){
 const cfg=config(stage,level,seed,roster),r=simulate(cfg,'natural');natural.push(r);
 if(stage===STAGES[0]&&level===LEVELS[0]&&seed===SEEDS[0]&&roster<2)verify(cfg,'natural',r);
}
for(const stage of STAGES)for(const level of LEVELS)for(let f=0;f<18;f++)for(const scenario of ['near-top-chase','near-top-skill-bait']as const){
 const a=FORMS18[f],b=FORMS18[(f+7)%18],cfg:MatchConfig={...config(stage,level,SEEDS[0],0),characters:[a.character,b.character],forms:[a.id,b.id],ai:[true,true],aiLevels:[level,level]},r=simulate(cfg,scenario);induced.push(r);
 if(stage===STAGES[0]&&level===LEVELS[0]&&f===0)verify(cfg,scenario,r);
}
for(const stage of STAGES)for(const level of LEVELS)for(const seed of SEEDS)assert.equal(new Set(natural.filter(r=>r.config.stage===stage&&r.config.aiLevels![0]===level&&r.config.seed===seed).flatMap(r=>r.players.map(label))).size,18);
const byForm=Object.fromEntries(FORMS18.map(f=>[label(f),summary(natural.map(r=>({...r,players:r.players.filter(p=>label(p)===label(f)),topRingouts:r.topRingouts.filter(e=>label(r.players[e.player as number])===label(f))})).filter(r=>r.players.length))]));
console.log(JSON.stringify({schema:1,variant,protocol:{stages:STAGES,levels:LEVELS,seeds:SEEDS,seedHex:SEEDS.map(s=>'0x'+s.toString(16)),naturalMs:NATURAL_MS,inducedMs:INDUCED_MS,enabledForms:FORMS18.map(label),
 natural:'Native CPU spawn/countdown/respawn, 4 mixed seats, FFA and 2v2. Every stage/level/seed covers all 18 forms. Items off, native hazards on. Endless time rule externally capped to equal engine.timeMs deltas.',
 denominator:'Positive engine.timeMs deltas per living CPU, including respawn protection/hitstop/stun/cooldown; excludes countdown and global cinematic freeze. Q/R reported separately with exposure weighting.',
 acceptance:'Q: classic downSpecial start or newly allocated nonclassic down castId after runtime.input. R: accepted superCast event, deduplicated by ultimate castId. No reinput/release/continuation or think intent counts.',
 induced:'Separate synthetic two-CPU near-top group: subject top+95, enemy top+42, dx=80, jumpCount=1. Skill-bait also clears Q/R cooldowns. Chase retains opening cooldowns. Native CPU controls throughout; never pooled with natural.',
 attribution:'Evidence heuristic, not causal proof. Hit-linked: observed launch/reaction or external displacement. Suspicious self-ascent: own action within 1500ms, negative vy, no hit within 2500ms. Others undetermined. Exact pre-respawn state and history retained. Empty samples remain zero.'},
 isolation:JSON.parse(readFileSync('artifacts/isolation.json','utf8')),verification,
 natural:{summary:summary(natural),byStage:groups(natural,r=>r.config.stage!),byLevel:groups(natural,r=>String(r.config.aiLevels![0])),byForm,runs:natural},induced:{summary:summary(induced),byScenario:groups(induced,r=>r.scenario),runs:induced}},null,2));
