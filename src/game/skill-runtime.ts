import type {Action,ControlInput,Fighter,Platform,Projectile,ProjectileVolley} from './model';
import type {BatchContext} from './batch-b-api';
import {batchAI,batchBusyAI} from './batch-b-ai';
import {b1,beaconPulse} from './batch-b1';
import {b2,mirrorBeam,chillHit,chillMoveScale} from './batch-b2';
import {idleInput} from './model';
import {getForm} from './forms';
import {FORM_SKILLS,FORM_TUNING,hitMeta,type EnabledForm,type FormCast,type FormEntity,type HitMeta,type SkillChannel,type SkillRuntime,type AttackTag} from './skill-definitions';
import {EPS,clamp,platformInterval,segmentBox,supportBelow,anchor,followAnchor,terrainContact,bodySweep,visible,inCircle,damageEntity} from './deployables';

export interface FormHit {
 attacker:Fighter;victim:Fighter;damage:number;power:number;angle:number;meta:HitMeta;
 volley?:ProjectileVolley;tag?:AttackTag;origin?:{x:number;y:number};soft?:boolean;
}
export interface FormHost {
 readonly fighters:Fighter[];readonly projectiles:Projectile[];readonly platforms:Platform[];readonly timeMs:number;readonly stepMs:number;
 readonly bounds:{left:number;right:number;top:number;bottom:number};readonly gravity:number;
 formEntities:FormEntity[];formCasts:FormCast[];
 nextId():number;opponent(a:Fighter,b:Fighter):boolean;eligible(a:Fighter,b:Fighter):boolean;
 hit(hit:FormHit):boolean;start(f:Fighter,action:Action):void;finish(f:Fighter):void;
 cinematic(f:Fighter):void;frozen(f:Fighter):boolean;impact(f:Fighter,part:string,x:number,y:number,radius:number):void;
}
interface AreaAttack {
 owner:Fighter;castId:number;part:string;x:number;y:number;radius:number;damage:number;power:number;
 ignoreTerrain?:boolean;final?:boolean;soft?:boolean;root?:'flower'|'magnetic';orbit?:boolean;devices?:boolean;push?:number;pushMs?:number;maxHits?:number;
 test?:(f:Fighter)=>boolean;entity?:FormEntity;angle?:number;
}
const activeForm=(f:Fighter):f is Fighter&{form:EnabledForm}=>!!f.form&&f.form in FORM_SKILLS;
export class FormRuntime {
 private readonly b:BatchContext;
 constructor(private readonly h:FormHost){
  this.b={h,spawn:(...args)=>this.spawn(...args),entity:id=>this.entity(id),phase:(...a)=>this.setPhase(...a),recover:(...a)=>this.recover(...a),remove:(...a)=>this.remove(...a),ready:(f,s)=>{this.setPhase(s,'ready');this.h.finish(f);},impact:(...a)=>h.impact(...a),
   hit:(f,src,part,v,damage,power,opt={})=>{const cast=this.cast(src.castId);if(!cast||!h.eligible(f,v))return false;const ids=cast.parts[part]??=[];if(ids.includes(v.id))return false;ids.push(v.id);return h.hit({attacker:f,victim:v,damage,power,volley:cast.volley,meta:hitMeta(cast.source,cast.id,opt.final),angle:opt.angle??45*f.facing,...opt});}};
 }
 batchBusyAI(f:Fighter,target:Fighter){return batchBusyAI(this.h,f,target);}
 batchControl(f:Fighter,input:ControlInput,jump:boolean,superEdge:boolean){return b1.control(this.b,f,input,jump,superEdge);}
 batchParry(f:Fighter,a:Fighter,tag:AttackTag,src:HitMeta['source'],origin:{x:number;y:number}){return b1.parry(this.b,f,a,tag,src,origin);}
 frostHit(f:Fighter,v:Fighter){chillHit(this.b,f,v);}
 moveScale(f:Fighter){return chillMoveScale(f,this.h.timeMs);}
 mirror(f:Fighter,range:number){if(f.form!=='aurora')return;const e=this.entities(f,'mirror').find(e=>{const dx=(e.x-f.x)*f.facing;return dx>=0&&dx<=range&&Math.abs(e.y-f.y+24)<=e.radius+10&&visible(this.h.platforms,f.x,f.y-24,e.x,e.y);});if(e&&mirrorBeam(this.b,f,e))return e;}
 private cast(id:number){return this.h.formCasts.find(c=>c.id===id);}
 private entities(f:Fighter,kind?:FormEntity['kind']){return this.h.formEntities.filter(e=>e.owner===f.id&&e.phase!=='spent'&&(!kind||e.kind===kind));}
 private entity(id:number|null){return this.h.formEntities.find(e=>e.id===id&&e.phase!=='spent');}
 private setPhase(s:SkillRuntime,phase:SkillRuntime['phase'],durationMs=0){s.phase=phase;s.phaseElapsedMs=0;s.durationMs=durationMs;}
 private lock(f:Fighter,s:SkillRuntime){this.h.start(f,s.channel==='down'?'downSpecial':'superSpecial');f.vx=0;}
 private recover(f:Fighter,s:SkillRuntime,ms:number,end=true){this.setPhase(s,'recover',ms);s.endAfterRecovery=end;f.vx=0;}
 private remove(f:Fighter,s:SkillRuntime){if(f.formState?.[s.channel]===s)delete f.formState[s.channel];if(f.action===(s.channel==='down'?'downSpecial':'superSpecial'))this.h.finish(f);}
 private spawn(f:Fighter,s:SkillRuntime,kind:FormEntity['kind'],extra:Partial<FormEntity>={}):FormEntity {
  const e:FormEntity={id:this.h.nextId(),kind,owner:f.id,team:f.team,form:f.form??'classic',castId:s.castId,meta:hitMeta(s.channel==='ultimate'?'ultimate':'downSpecial',s.castId),x:f.x,y:f.y-20,vx:0,vy:0,facing:s.lockedFacing,ageMs:0,lifeMs:1200,radius:8,range:0,hp:0,phase:'ready',phaseMs:0,platformId:null,offsetX:0,offsetY:0,hitKeys:[],stage:0,...extra};
  this.h.formEntities.push(e);return e;
 }
 private refreshSeedCharges(f:Fighter):void {
  if(f.form!=='thorn_queen')return;
  const state=f.formState??={};
  state.seedRechargeAtMs=(state.seedRechargeAtMs??[]).filter(at=>at>this.h.timeMs+EPS).sort((a,b)=>a-b);
  f.downSpecialCooldownMs=state.seedRechargeAtMs.length>=2?Math.max(0,state.seedRechargeAtMs[0]-this.h.timeMs):0;
 }
 private free(f:Fighter){return !f.formState?.root&&f.action==='none'&&f.stunMs<=0&&f.hitstopMs<=0&&f.spawnMs<=0&&!['down','grabbed','dodge','shield','eliminated'].includes(f.state)&&f.stocks>0;}
 // Cast state is snapshotted, so protection needs no separate timer.
 ultimateProtected(f:Fighter):boolean {
  const chain=f.formState?.ultimate;
  if(f.form==='shadow_ronin'&&chain?.skillId==='shadow_ronin'&&chain.phase==='ready'&&chain.remainingUses>0&&
    this.h.timeMs+EPS<(chain.windowEndMs??0)&&f.stocks>0&&f.spawnMs<=0&&!['spawn','eliminated'].includes(f.state))return true;
  if(f.action!=='superSpecial')return false;
  if(!f.form||f.form==='classic')return true;
  const s=f.formState?.ultimate;return !!s&&s.phase!=='ready'&&s.phase!=='recover';
 }
 armored(f:Fighter):boolean {return f.form==='scrap_fortress'&&[f.formState?.down,f.formState?.ultimate].some(s=>s&&['windup','stance','push','grab','hold'].includes(s.phase));}
 locked(f:Fighter):boolean {return [f.formState?.down,f.formState?.ultimate].some(s=>s&&s.phase!=='ready');}
 // Controlled recalls bypass recovery, but never hitstop, cut-ins or stock loss.
 escapeReturn(f:Fighter):false|'returned'|'spent' {
  const s=f.formState?.down;
  if(f.form!=='double_espresso'||s?.skillId!=='double_espresso'||s.phase!=='ready'||f.hitstopMs>0||this.h.frozen(f)||f.spawnMs>0||f.stocks<=0||['spawn','eliminated'].includes(f.state)||!this.inBounds(f.x,f.y))return false;
  if(!f.formState?.root&&f.stunMs<=0&&!['down','grabbed'].includes(f.state))return false;
  const e=this.returnAnchor(f,s);
  if(!e){const stale=this.entity(s.anchorId);if(stale)stale.phase='spent';delete f.formState!.down;return 'spent';}
  // Detach both participants before start() clears the returning fighter's target.
  for(const captor of this.h.fighters)if(captor.targetId===f.id){this.interrupt(captor);this.h.finish(captor);captor.targetId=null;}
  this.h.finish(f);
  this.interrupt(f);
  f.stunMs=f.hitstopMs=f.electricMs=0;
  f.x=e.x;f.y=e.y;f.vx=f.vy=0;f.grounded=false;f.platformId=null;
  e.phase='spent';this.lock(f,s);this.recover(f,s,200);
  this.resolve([{owner:f,castId:s.castId,part:'return',x:f.x,y:f.y-20,radius:FORM_TUNING.coffee.returnRadius,damage:FORM_TUNING.coffee.returnDamage,power:2.5}]);
  return 'returned';
 }
 private returnAnchor(f:Fighter,s:SkillRuntime):FormEntity|undefined {
  const e=this.entity(s.anchorId);
  return e&&s.windowEndMs!==undefined&&this.h.timeMs+EPS<s.windowEndMs&&this.inBounds(e.x,e.y)&&bodySweep(this.h.platforms,f,e.x-f.x,e.y-f.y)>=1-EPS?e:undefined;
 }
 input(f:Fighter,channel:SkillChannel,direction:-1|0|1):boolean {
  if(!activeForm(f))return false;
  if(channel==='down'&&this.escapeReturn(f))return true;
  if(f.formState?.root)return true;
  const state=f.formState??={};let s=state[channel];
  if(s){
   if(f.stunMs>0||f.hitstopMs>0||f.spawnMs>0||f.stocks<=0||['grabbed','down','dodge','eliminated'].includes(f.state))return true;
   if(b1.reinput(this.b,f,s)||b2.reinput(this.b,f,s))return true;
   if(channel==='down'&&s.skillId==='scrap_fortress'&&s.phase==='stance'){this.setPhase(s,'push',100);return true;}
   if(!this.free(f)||s.phase!=='ready')return true;
   if(s.windowEndMs!==undefined&&this.h.timeMs+EPS>=s.windowEndMs){this.remove(f,s);return true;}
   if(s.skillId==='demolition'&&channel==='down'){
    const mine=this.entity(s.anchorId);if(mine?.phase!=='ready')return true;
    this.lock(f,s);this.setPhase(s,'confirm',FORM_SKILLS.demolition.confirmMs);return true;
   }
   if(s.skillId==='double_espresso'){
    this.lock(f,s);
    if(channel==='down')this.setPhase(s,'return',FORM_TUNING.coffee.returnWindupMs);
    else {s.lockedFacing=direction||f.facing;f.facing=s.lockedFacing;s.stage++;s.remainingUses--;s.distance=0;s.hitTargets=[];this.setPhase(s,'dash',145);}
    return true;
   }
   if(s.skillId==='sword_master'){
    if(channel==='ultimate'&&this.h.timeMs+120-(s.lastReleaseMs??-Infinity)<250-EPS)return true;
    const sword=this.entity(s.anchorId);if(!sword)return true;
    this.lock(f,s);s.lockedFacing=direction||f.facing;this.setPhase(s,'release',channel==='ultimate'?120:0);return true;
   }
   return true;
  }
  if(!this.free(f))return true;
  if(channel==='down'&&f.form==='sword_master'&&state.ultimate)return true;
  if(channel==='down')this.refreshSeedCharges(f);
  if((channel==='down'?f.downSpecialCooldownMs:f.superSpecialCooldownMs??0)>EPS)return true;
  if(direction)f.facing=direction;
  const rule=FORM_SKILLS[f.form],platform=supportBelow(this.h.platforms,f.x,f.y);
  s={skillId:f.form,channel,castId:this.h.nextId(),phase:'windup',phaseElapsedMs:0,remainingUses:channel==='ultimate'&&f.form==='double_espresso'?2:0,lockedFacing:f.facing,targetId:null,anchorId:null,stage:0,durationMs:channel==='down'?rule.downWindup:rule.ultimateWindup,recoveryMs:0,distance:0,hitTargets:[],platformId:platform?.id??null,x:f.x,y:f.y};
  if(channel==='ultimate'&&(f.form==='thorn_queen'||f.form==='demolition'))s.platformId=null;
  state[channel]=s;this.h.formCasts.push({id:s.castId,owner:f.id,source:channel==='down'?'downSpecial':'ultimate',volley:{maxHits:32,targets:[]},parts:{},damageHits:{}});
  b2.captureStart(this.b,f,s);
  const definition=getForm(f.character,f.form);
  if(channel==='down'){
   if(f.form==='thorn_queen'){(state.seedRechargeAtMs??=[]).push(this.h.timeMs+definition.downCooldownMs);this.refreshSeedCharges(f);}
   else f.downSpecialCooldownMs=definition.downCooldownMs;
   this.lock(f,s);
  }
  else{
   f.superSpecialCooldownMs=definition.ultimateCooldownMs;
   if(f.form==='sword_master'){for(const e of this.entities(f,'guardSword'))e.phase='spent';delete state.down;}
   this.lock(f,s);this.h.cinematic(f);
  }
  if(f.form==='scrap_fortress'&&channel==='down'){s.absorbedDamage=0;s.reflectedCount=0;}
  return true;
 }
 // Platform anchors advance once before any input, hit or teleport can inspect them.
 beginFrame():void {
  for(const e of this.h.formEntities)if(!followAnchor(e,this.h.platforms))e.phase='spent';
  for(const f of this.h.fighters){
   this.refreshSeedCharges(f);
   const state=f.formState;if(!state)continue;
   if(f.state==='down'&&state.ultimate?.skillId==='double_espresso')delete state.ultimate;
   for(const s of [state.down,state.ultimate])if(s?.phase==='windup'&&s.platformId){const p=this.h.platforms.find(p=>p.id===s.platformId);if(p&&Math.abs(p.dx)<=50&&Math.abs(p.dy)<=50){s.x+=p.dx;s.y+=p.dy;}}
   if(f.state==='grabbed')this.interrupt(f,true);
   const root=state.root;
   if(root&&this.h.timeMs+EPS>=root.untilMs){delete state.root;state.rootImmuneUntilMs=this.h.timeMs+FORM_TUNING.flower.immunityMs;}
  }
 }
 motion(f:Fighter):void {
  const state=f.formState;if(!state)return;
  if(state.root){f.vx=f.vy=0;return;}
  const d=state.displacement;
  if(d&&f.stunMs<=0){const amount=d.distance*Math.min(1,this.h.stepMs/d.remainingMs),fraction=bodySweep(this.h.platforms,f,amount,0);f.x+=amount*fraction;d.distance-=amount;d.remainingMs-=this.h.stepMs;if(d.remainingMs<=EPS||fraction<1)delete state.displacement;}
  for(const s of [state.down,state.ultimate]){
   if(!s||s.phase!=='dash')continue;
   const magnetic=s.skillId==='magnetic_core',range=magnetic?FORM_TUNING.magnetic.dashRange:s.channel==='down'?140:125,ms=magnetic?FORM_TUNING.magnetic.dashMs:s.channel==='down'?180:145;
   s.x=f.x;s.y=f.y;
   const amount=Math.min(range-s.distance,range*this.h.stepMs/ms)*s.lockedFacing;
   const fraction=bodySweep(this.h.platforms,f,amount,0);f.x+=amount*fraction;s.distance+=Math.abs(amount*fraction);f.vx=0;if(magnetic)f.vy=0;
   if(fraction<1)s.durationMs=s.phaseElapsedMs;
  }
 }
 private garden(f:Fighter,s:SkillRuntime):FormEntity {
  const width=FORM_TUNING.garden.width;
  return this.spawn(f,s,'garden',{x:s.x+120*s.lockedFacing,y:s.y,range:width,radius:width/2,lifeMs:950,phase:'active'});
 }
 private toss(f:Fighter,s:SkillRuntime,kind:FormEntity['kind'],range:number,hp=0):FormEntity {
  // A fixed ballistic launch, with speed expressed in the engine's legacy 25ms units.
  const e=this.spawn(f,s,kind,{x:f.x+12*s.lockedFacing,y:f.y-12,vx:range/16*s.lockedFacing,vy:-3,phase:'flying',hp,lifeMs:kind==='seed'?2000:kind==='mine'?8000:1200});return e;
 }
 onBasicAttack(f:Fighter):void {
  if(f.form!=='sword_master')return;
  const s=f.formState?.ultimate??f.formState?.down;
  if(!s||s.skillId!=='sword_master'||s.phase!=='ready')return;
  const guard=this.entity(s.anchorId);
  if(!guard||(guard.count??0)<=0||guard.ageMs+EPS>=guard.lifeMs)return;
  this.releaseSwords(f,s,1);
  if(!this.entity(s.anchorId))this.remove(f,s);
 }
 private releaseSwords(f:Fighter,s:SkillRuntime,requestedCount=s.channel==='down'?1:2):void {
  const guard=this.entity(s.anchorId);if(!guard)return;
  const count=Math.min(requestedCount,guard.count??1),remaining=(guard.count??1)-count,final=s.channel==='ultimate'&&remaining===0;
  guard.count=remaining;s.remainingUses=remaining;s.stage++;s.lastReleaseMs=this.h.timeMs;
  for(let i=0;i<count;i++)this.spawn(f,s,'flyingSword',{x:f.x,y:f.y-20+(count===2?(i*24-12):0),vx:12*f.facing,phase:'flying',range:FORM_TUNING.sword.flightRange,radius:5,lifeMs:FORM_TUNING.sword.flightLifeMs,damage:s.channel==='down'?14:final?24:10,power:s.channel==='down'?3.5:final?5:3,final,group:s.stage,meta:hitMeta(s.channel==='down'?'downSpecial':'ultimate',s.castId,final)});
  if(remaining===0)guard.phase='spent';
 }
 private dashAttack(f:Fighter,s:SkillRuntime,attacks:AreaAttack[]):void {
  const ultimate=s.channel==='ultimate',final=ultimate&&s.stage===2;
  attacks.push({owner:f,castId:s.castId,part:ultimate?'dash'+s.stage:'dash',x:f.x,y:f.y-20,radius:28,damage:ultimate?(final?26:8):12,power:final?6:ultimate?2.5:3,final,angle:35*s.lockedFacing,test:v=>Math.abs(v.y-f.y)<=45&&Math.abs(v.x-f.x)<=42});
 }
 private tickSkill(f:Fighter,s:SkillRuntime,attacks:AreaAttack[],returns:{f:Fighter;s:SkillRuntime}[]):void {
  if(this.h.frozen(f))return;
  if(s.windowEndMs!==undefined&&this.h.timeMs+EPS>=s.windowEndMs&&s.phase==='ready'){
   const e=this.entity(s.anchorId);if(e)e.phase='spent';this.remove(f,s);return;
  }
  if(s.phase==='ready'){
   if(s.anchorId!==null&&!this.entity(s.anchorId))this.remove(f,s);
   return;
  }
  if(f.hitstopMs>0)return;
  if(b1.tick(this.b,f,s)||b2.tick(this.b,f,s))return;
  s.phaseElapsedMs+=this.h.stepMs;
  if(s.skillId==='scrap_fortress'&&s.channel==='ultimate'&&['windup','grab'].includes(s.phase)){
   const rule=FORM_TUNING.fortress;
   for(const v of this.h.fighters){
    if(!this.h.eligible(f,v)||['down','grabbed'].includes(v.state)||v.formState?.root||this.ultimateProtected(v)||this.armored(v)||(v.x-f.x)*s.lockedFacing<0||Math.abs(v.y-f.y)>rule.pullHalfHeight||Math.hypot(v.x-f.x,v.y-f.y)>rule.pullRadius||!visible(this.h.platforms,f.x,f.y-20,v.x,v.y-20))continue;
    const distance=v.x-f.x,dx=-Math.sign(distance)*Math.min(Math.max(0,Math.abs(distance)-40),rule.pullSpeed*this.h.stepMs/1000);
    v.x+=dx*bodySweep(this.h.platforms,v,dx,0);
   }
  }
  if(s.phase==='dash'&&s.skillId==='magnetic_core'){
   const rule=FORM_TUNING.magnetic;
   attacks.push({owner:f,castId:s.castId,part:'magnetDash',x:f.x,y:f.y-20,radius:42,damage:rule.dashDamage,power:2.5,soft:true,push:Math.max(0,rule.dashRange-s.distance)+25,pushMs:Math.max(this.h.stepMs,s.durationMs-s.phaseElapsedMs),test:v=>v.x>=Math.min(s.x,f.x)-28&&v.x<=Math.max(s.x,f.x)+28&&Math.abs(v.y-f.y)<=rule.dashHalfHeight});
   if(s.phaseElapsedMs+EPS>=s.durationMs){attacks.push({owner:f,castId:s.castId,part:'magnetBurst',x:f.x,y:f.y-20,radius:rule.burstRadius,damage:rule.burstDamage,power:6,final:true});this.recover(f,s,300);}
   return;
  }
  if(s.phase==='dash'){
   this.dashAttack(f,s,attacks);
   if(s.phaseElapsedMs+EPS<s.durationMs)return;
   if(s.channel==='down'){
    s.windowEndMs=this.h.timeMs+FORM_TUNING.coffee.returnWindowMs;const e=this.entity(s.anchorId);if(e){e.lifeMs=e.ageMs+FORM_TUNING.coffee.returnWindowMs;e.triggerAtMs=s.windowEndMs;}
    this.recover(f,s,180,false);
   }else{
    s.windowPendingMs=this.h.timeMs;s.windowPendingStage=s.stage;
    this.recover(f,s,s.stage===2?450:180,s.stage===2);
   }
   return;
  }
  if(s.phase==='hold'){
   const victim=this.h.fighters[s.targetId??-1];
   if(!victim||victim.state!=='grabbed'||victim.stocks<=0){this.recover(f,s,350);return;}
   if(s.phaseElapsedMs+EPS<s.durationMs)return;
   victim.state='air';f.targetId=null;s.targetId=null;
   attacks.push({owner:f,castId:s.castId,part:'throw',x:victim.x,y:victim.y-20,radius:1,damage:34,power:6,final:true,angle:40*s.lockedFacing,test:v=>v.id===victim.id});
   this.recover(f,s,350);return;
  }
  if(s.phase==='grab'){
   const target=this.h.fighters.find(v=>this.h.eligible(f,v)&&!this.ultimateProtected(v)&&!['down','grabbed'].includes(v.state)&&(v.x-f.x)*s.lockedFacing>=0&&(v.x-f.x)*s.lockedFacing<=FORM_TUNING.fortress.grabRange&&Math.abs(v.y-f.y)<=FORM_TUNING.fortress.grabHalfHeight&&visible(this.h.platforms,f.x,f.y-20,v.x,v.y-20));
   if(target){this.interrupt(target,true);target.action='none';target.state='grabbed';target.stunMs=target.hitstopMs=0;target.vx=target.vy=0;target.grounded=false;target.platformId=null;s.targetId=f.targetId=target.id;this.setPhase(s,'hold',450);return;}
   if(s.phaseElapsedMs+EPS>=s.durationMs)this.recover(f,s,550);return;
  }
  if(s.phaseElapsedMs+EPS<s.durationMs)return;
  if(s.phase==='recover'){if(s.endAfterRecovery)this.remove(f,s);else{this.setPhase(s,'ready');this.h.finish(f);}return;}
  if(s.phase==='stance'){this.setPhase(s,'push',100);return;}
  if(s.phase==='push'){
   const absorbed=s.absorbedDamage??0;
   attacks.push({owner:f,castId:s.castId,part:'push',x:f.x,y:f.y-20,radius:FORM_TUNING.lid.reach,damage:10+absorbed*.4,power:3.5+absorbed/FORM_TUNING.lid.cap*2,angle:35*s.lockedFacing,test:v=>(v.x-f.x)*s.lockedFacing>=0&&(v.x-f.x)*s.lockedFacing<=FORM_TUNING.lid.reach&&Math.abs(v.y-f.y)<=FORM_TUNING.lid.halfHeight});this.recover(f,s,240);return;
  }
  if(s.phase==='confirm'){
   const mine=this.entity(s.anchorId);if(mine?.phase==='ready'){mine.phase='warning';mine.phaseMs=0;mine.triggerAtMs=this.h.timeMs+FORM_SKILLS.demolition.flashMs;}
   this.recover(f,s,120,false);return;
  }
  if(s.phase==='return'){returns.push({f,s});return;}
  if(s.phase==='release'){this.releaseSwords(f,s);this.recover(f,s,120,!this.entity(s.anchorId));return;}
  if(s.phase!=='windup')return;
  if(s.channel==='down'){
   switch(s.skillId){
    case 'thorn_queen':{
     const flowers=this.entities(f).filter(e=>e.kind==='seed'||e.kind==='flower').sort((a,b)=>a.id-b.id);if(flowers.length>=3)flowers[0].phase='spent';this.toss(f,s,'seed',100,12);this.recover(f,s,200);break;
    }
    case 'demolition':{s.anchorId=this.toss(f,s,'mine',120,15).id;this.recover(f,s,220,false);break;}
    case 'scrap_fortress':this.setPhase(s,'stance',FORM_TUNING.lid.stanceMs);break;
    case 'double_espresso':{
     const e=this.spawn(f,s,'afterimage',{x:f.x,y:f.y,lifeMs:2200,radius:20});const p=this.h.platforms.find(p=>p.id===f.platformId);if(p)anchor(e,p);s.anchorId=e.id;this.setPhase(s,'dash',180);break;
    }
    case 'magnetic_core':{
     const rule=FORM_TUNING.magnetic;attacks.push({owner:f,castId:s.castId,part:'magnetBind',x:f.x,y:f.y-20,radius:rule.controlRange,damage:rule.controlDamage,power:2.5,soft:true,root:'magnetic',test:v=>{const dx=(v.x-f.x)*s.lockedFacing;return dx>=0&&dx<=rule.controlRange&&Math.abs(v.y-f.y)<=rule.controlHalfHeight;}});this.recover(f,s,200);break;
    }
    case 'sword_master':{const e=this.spawn(f,s,'guardSword',{radius:FORM_TUNING.sword.orbitRadius,count:FORM_TUNING.sword.downSwords,lifeMs:FORM_TUNING.sword.orbitMs});s.anchorId=e.id;s.remainingUses=FORM_TUNING.sword.downSwords;this.recover(f,s,200,false);break;}
   }
  }else{
   switch(s.skillId){
    case 'thorn_queen':{
     this.garden(f,s);this.recover(f,s,300);break;
    }
    case 'demolition':{
     for(let i=0;i<FORM_TUNING.demolition.stages;i++)this.spawn(f,s,'blastPoint',{x:s.x+(60+90*i)*s.lockedFacing,y:s.y,radius:FORM_TUNING.demolition.radius,lifeMs:1200,phase:'warning',triggerAtMs:this.h.timeMs+FORM_TUNING.demolition.intervalMs*(i+1),stage:i});
     this.recover(f,s,300);break;
    }
    case 'scrap_fortress':this.setPhase(s,'grab',FORM_TUNING.fortress.grabMs);break;
    case 'double_espresso':this.setPhase(s,'dash',145);break;
    case 'magnetic_core':{
     s.x=f.x;s.y=f.y;this.setPhase(s,'dash',FORM_TUNING.magnetic.dashMs);break;
    }
    case 'sword_master':{const e=this.spawn(f,s,'guardSword',{radius:FORM_TUNING.sword.orbitRadius,count:6,lifeMs:FORM_TUNING.sword.ultimateLifeMs});s.anchorId=e.id;s.remainingUses=6;s.windowEndMs=this.h.timeMs+FORM_TUNING.sword.ultimateLifeMs;this.recover(f,s,300,false);break;}
   }
  }
 }
 private inBounds(x:number,y:number){const b=this.h.bounds;return x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom;}
 private flying(e:FormEntity):void {
  const dt=this.h.stepMs/25,x=e.x,y=e.y,dy=e.vy*dt+this.h.gravity*.5*dt*(dt+1),dx=e.vx*dt;e.vy+=this.h.gravity*dt;
  const contact=terrainContact(this.h.platforms,x,y,dx,dy,6,6,true),fraction=Math.min(1,contact.t);e.x+=dx*fraction;e.y+=dy*fraction;
  if(!contact.platform)return;
  const p=contact.platform;
  if(e.kind==='mine'){e.vx=e.vy=0;e.phase='growing';e.phaseMs=0;anchor(e,p);return;}
  if(!contact.top){
   if(e.kind==='seed'||e.kind==='rootSeed'){
    // Wall and ceiling contact drops the seed on this side instead of deleting it.
    if(y>=p.y+p.height+6-EPS)e.y=p.y+p.height+6+.1;
    else e.x=x<=p.x+p.width/2?p.x-6-.1:p.x+p.width+6+.1;
    e.vx=0;e.vy=Math.max(0,e.vy);return;
   }
   e.phase='spent';return;
  }
  e.y=p.y;e.vx=e.vy=0;anchor(e,p);e.phaseMs=0;
  if(e.kind==='seed'){e.kind='flower';e.radius=70;e.phase='growing';e.ageMs=0;e.lifeMs=10350;}
  else if(e.kind==='rootSeed'){
   const {left,right}=platformInterval(this.h.platforms,p,e.x,e.x,FORM_TUNING.garden.halfHeight),width=Math.min(FORM_TUNING.garden.width,right-left);e.kind='garden';e.x=clamp(e.x,left+width/2,right-width/2);e.radius=width/2;e.range=width;e.phase=width>0?'warning':'spent';e.ageMs=0;e.lifeMs=1400;anchor(e,p);
  }else if(e.kind==='demolitionBomb'){e.kind='blastPoint';e.radius=65;e.phase='warning';e.ageMs=0;e.lifeMs=600;e.triggerAtMs=this.h.timeMs+250;}
 }
 private projectile(e:FormEntity,attacks:AreaAttack[]):void {
  const owner=this.h.fighters[e.owner],dx=e.vx*this.h.stepMs/25,dy=e.vy*this.h.stepMs/25;
  let first=terrainContact(this.h.platforms,e.x,e.y,dx,dy,e.radius,e.radius,false).t,target:Fighter|undefined,device:FormEntity|undefined;
  for(const v of this.h.fighters){if(!this.h.eligible(owner,v))continue;const t=segmentBox(e.x,e.y,dx,dy,v.x-14-e.radius,v.y-40-e.radius,v.x+14+e.radius,v.y+e.radius);if(t!==null&&t<first){first=t;target=v;}}
  for(const d of this.h.formEntities){if(!this.canDamage(owner,d))continue;const t=segmentBox(e.x,e.y,dx,dy,d.x-d.radius-e.radius,d.y-d.radius-e.radius,d.x+d.radius+e.radius,d.y+d.radius+e.radius);if(t!==null&&(t<first||t===first&&target&&d.id<target.id)){first=t;device=d;target=undefined;}}
  const shot:Projectile={id:e.id,kind:'bullet',owner:e.owner,x:e.x,y:e.y,vx:e.vx,vy:e.vy,ageMs:e.ageMs,lifeMs:e.lifeMs,meta:e.meta};
  const contact=this.projectileContact(owner,shot,dx,dy,e.radius);
  if(contact?.guard&&contact.t<=first){
   e.x+=dx*contact.t;e.y+=dy*contact.t;shot.x=e.x;shot.y=e.y;
   this.consumeProjectile(contact,shot,e.damage??10);e.phase='spent';return;
  }
  const distance=Math.hypot(dx,dy)*Math.min(1,first);e.x+=dx*Math.min(1,first);e.y+=dy*Math.min(1,first);e.distance=(e.distance??0)+distance;
  if(device)damageEntity(device,'cast:'+e.castId+':group:'+e.group,e.damage??10);
  if(target)attacks.push({owner,castId:e.castId,part:'sword'+e.group,x:e.x,y:e.y,radius:0,damage:e.damage??10,power:e.power??3,final:e.final,devices:false,test:v=>v.id===target!.id});
  if(first<=1||(e.distance??0)+EPS>=e.range)e.phase='spent';
 }
 private tickEntity(e:FormEntity,attacks:AreaAttack[]):void {
  if(e.phase==='spent')return;
  const f=this.h.fighters[e.owner];if(!f||f.stocks<=0||f.state==='spawn'||f.state==='eliminated'){e.phase='spent';return;}
  if(this.h.frozen(f))return;
  e.ageMs+=this.h.stepMs;e.phaseMs+=this.h.stepMs;
  if(b1.entity(this.b,f,e)||b2.entity(this.b,f,e))return;
  if(e.kind==='guardSword'){
   e.x=f.x;e.y=f.y-20;
   if(e.ageMs+EPS>=e.lifeMs){
    const s=f.formState?.down;
    if(e.meta.source==='downSpecial'&&s?.castId===e.castId)this.remove(f,s);
    e.phase='spent';return;
   }
   if((e.count??0)>0)attacks.push({owner:f,castId:e.castId,part:'orbit',x:e.x,y:e.y,radius:FORM_TUNING.sword.orbitRadius,damage:FORM_TUNING.sword.orbitDamage,power:2,soft:true,orbit:true,entity:e});
   return;
  }
  const expired=e.kind==='afterimage'&&e.triggerAtMs!==undefined?this.h.timeMs+EPS>=e.triggerAtMs:e.ageMs+EPS>=e.lifeMs;
  if(expired||!this.inBounds(e.x,e.y)){e.phase='spent';return;}
  if(e.kind==='flyingSword'||e.kind==='scrap'){this.projectile(e,attacks);return;}
  if(e.phase==='flying'){if(e.kind==='mine'&&e.phaseMs>=1200){e.phase='spent';return;}this.flying(e);return;}
  if(e.kind==='flower'){
   if(e.phase==='growing'&&e.phaseMs+EPS>=350){e.phase='ready';e.phaseMs=0;}
   const inside=(v:Fighter)=>Math.abs(v.x-e.x)<=70&&Math.abs(v.y-e.y)<=45;
   if(e.phase==='ready'){const v=this.h.fighters.find(v=>this.h.eligible(f,v)&&inside(v)&&visible(this.h.platforms,e.x,e.y-10,v.x,v.y-20));if(v){e.phase='warning';e.phaseMs=0;e.targetId=v.id;}}
   else if(e.phase==='warning'&&e.phaseMs+EPS>=150){attacks.push({owner:f,castId:e.castId,part:'flower',x:e.x,y:e.y-10,radius:80,damage:FORM_TUNING.flower.damage,power:3,soft:true,root:'flower',test:v=>v.id===e.targetId&&inside(v),entity:e});e.phase='active';}
  }else if(e.kind==='mine'){
   if(e.phase==='growing'&&e.phaseMs+EPS>=FORM_SKILLS.demolition.armMs){e.phase='ready';e.phaseMs=0;}
   if(e.phase==='warning'&&this.h.timeMs+EPS>=(e.triggerAtMs??Infinity)){attacks.push({owner:f,castId:e.castId,part:'mine',x:e.x,y:e.y,radius:FORM_SKILLS.demolition.mineRadius,damage:28,power:7,entity:e});e.phase='active';}
  }else if(e.kind==='garden'){
   if(e.phase==='warning'&&e.phaseMs+EPS>=450){e.phase='active';e.phaseMs=0;}
   if(e.phase==='active'){
    const thresholds=FORM_TUNING.garden.stagesMs;
    if(e.stage<3&&e.phaseMs+EPS>=thresholds[e.stage]){
     const final=e.stage===2,x=final?e.x:e.x+(e.stage===0?-1:1)*e.range/4;
     attacks.push({owner:f,castId:e.castId,part:final?'center':'wing',ignoreTerrain:true,x,y:e.y-25,radius:final?e.range/2:e.range/4,damage:final?FORM_TUNING.garden.finalDamage:FORM_TUNING.garden.wingDamage,power:final?6:3,final,entity:e,test:v=>Math.abs(v.y-e.y)<=FORM_TUNING.garden.halfHeight&&Math.abs(v.x-x)<= (final?e.range/2:e.range/4)});e.stage++;
    }
   }
  }else if(e.kind==='blastPoint'){
   if(e.phase==='warning'&&this.h.timeMs+EPS>=(e.triggerAtMs??Infinity)){attacks.push({owner:f,castId:e.castId,part:'blast'+e.id,ignoreTerrain:true,x:e.x,y:e.y-20,radius:FORM_TUNING.demolition.radius,damage:e.stage===2?FORM_TUNING.demolition.finalDamage:FORM_TUNING.demolition.damage,power:e.stage===2?6:3,final:e.stage===2,soft:e.stage!==2,push:e.stage!==2?90:undefined,pushMs:200,maxHits:3,entity:e,test:v=>Math.abs(v.x-e.x)<=65&&v.y>=e.y-90&&v.y-40<=e.y+10});e.phase='active';}
  }else if(e.kind==='pole'){
   e.phase='spent';
  }
 }
 private canDamage(owner:Fighter,e:FormEntity){const other=this.h.fighters[e.owner];return e.hp>0&&e.phase!=='spent'&&!!other&&this.h.opponent(owner,other);}
 strikeDevices(owner:Fighter,key:string,damage:number|((e:FormEntity)=>number),test:(e:FormEntity)=>boolean):void {
  for(const e of this.h.formEntities)if(this.canDamage(owner,e)&&test(e))damageEntity(e,key,typeof damage==='number'?damage:damage(e));
 }
 areaDevices(owner:Fighter,key:string,x:number,y:number,radius:number,damage:number):void {this.strikeDevices(owner,key,damage,e=>Math.hypot(e.x-x,e.y-y)<=radius+e.radius&&visible(this.h.platforms,x,y,e.x,e.y));}
 projectileContact(owner:Fighter,p:Projectile,dx:number,dy:number,radius=3,allowGuard=true):{t:number;entity:FormEntity;guard:boolean}|undefined {
  let result:{t:number;entity:FormEntity;guard:boolean}|undefined;
  for(const e of this.h.formEntities){
   const friendlyBeacon=e.owner===owner.id&&e.kind==='beacon'&&e.phase==='ready'&&!e.beaconControlled&&p.kind==='energy'&&!p.downSpecial&&!p.rainSuper;
   const f=this.h.fighters[e.owner];if(!f||!friendlyBeacon&&!this.h.opponent(owner,f)||e.phase==='spent')continue;
   const guard=e.kind==='guardSword';
   if(guard){if(!allowGuard||!this.h.eligible(owner,f)||(e.count??0)<=0||e.ageMs+EPS>=e.lifeMs)continue;}
   else if(!friendlyBeacon&&!this.canDamage(owner,e))continue;
   const x=guard?f.x:e.x,y=guard?f.y-20:e.y;
   const t=segmentBox(p.x,p.y,dx,dy,x-e.radius-radius,y-e.radius-radius,x+e.radius+radius,y+e.radius+radius);
   if(t!==null&&(!result||t<result.t||t===result.t&&e.id<result.entity.id))result={t,entity:e,guard};
  }
  return result;
 }
 consumeProjectile(contact:{entity:FormEntity;guard:boolean},p:Projectile,damage:number):void {
  const e=contact.entity;
  if(e.kind==='beacon'&&e.owner===p.owner){beaconPulse(this.b,this.h.fighters[e.owner],e);return;}
  if(contact.guard){const f=this.h.fighters[e.owner];if(f)this.h.impact(f,'parrySlash',p.x,p.y,e.radius);}
  else damageEntity(e,'projectile:'+p.id,damage);
 }
 lidCovers(f:Fighter,origin:{x:number;y:number}):boolean {
  const s=f.formState?.down;if(s?.skillId!=='scrap_fortress'||s.phase!=='stance')return false;
  const dx=(origin.x-f.x)*s.lockedFacing,dy=origin.y-(f.y-20);
  return dx>=-EPS&&Math.abs(dy)<=FORM_TUNING.lid.halfHeight+Math.sqrt(3)*dx+EPS;
 }
 lid(f:Fighter,damage:number,tag:AttackTag,origin:{x:number;y:number},source:HitMeta['source']):{damage:number;soft:boolean}|undefined {
  const s=f.formState?.down;
  if(!s||!this.lidCovers(f,origin)||tag==='grab'||tag==='hazard'||source==='hazard')return;
  const remaining=Math.max(0,FORM_TUNING.lid.cap-(s.absorbedDamage??0)),need=damage*FORM_TUNING.lid.absorbFraction,absorbed=Math.min(remaining,need);s.absorbedDamage=(s.absorbedDamage??0)+absorbed;
  if(need+EPS>=remaining){this.setPhase(s,'push',100);return {damage:damage-absorbed,soft:true};}
  if(tag==='projectile'&&(source==='special'||source==='basic')&&(s.reflectedCount??0)<2){s.reflectedCount=(s.reflectedCount??0)+1;this.spawn(f,s,'scrap',{x:f.x+20*s.lockedFacing,y:f.y-20,vx:6*s.lockedFacing,range:180,damage:10,power:3,group:10+s.reflectedCount,phase:'flying',radius:4});}
  return {damage:damage-absorbed,soft:true};
 }
 interrupt(f:Fighter,grabbed=false):void {
  const state=f.formState;if(!state)return;
  delete state.displacement;
  if(state.root){delete state.root;state.rootImmuneUntilMs=this.h.timeMs+FORM_TUNING.flower.immunityMs;}
  for(const s of [state.down,state.ultimate]){
   if(!s)continue;
   if(s.skillId==='scrap_fortress'&&s.channel==='ultimate'){
    const v=this.h.fighters[s.targetId??-1];if(v?.state==='grabbed'){v.state='air';v.stunMs=0;}f.targetId=null;
   }
   if(s.skillId==='double_espresso'&&s.channel==='ultimate'&&s.remainingUses>0){
    if(s.windowEndMs===undefined){
     const near=this.h.fighters.some(v=>v.stocks>0&&v.state!=='eliminated'&&this.h.opponent(f,v)&&Math.hypot(v.x-f.x,v.y-f.y)<=220);
     s.windowEndMs=(s.windowPendingMs??this.h.timeMs)+(s.hitTargets.length>0||near?2400:1200);
    }
    delete s.windowPendingMs;delete s.windowPendingStage;
    if(this.h.timeMs+EPS<s.windowEndMs){this.setPhase(s,'ready');continue;}
   }
   const anchorEntity=this.entity(s.anchorId);
   const keep=!!anchorEntity&&['mirror','iceZone','turret','mech','beacon'].includes(anchorEntity.kind)||(s.skillId==='demolition'&&s.channel==='down'&&!!anchorEntity)||(s.skillId==='double_espresso'&&s.channel==='down'&&!!anchorEntity&&s.phase!=='windup')||(s.skillId==='sword_master'&&!grabbed&&!!anchorEntity);
   if(keep){this.setPhase(s,'ready');if(s.skillId==='double_espresso'&&s.windowEndMs===undefined){s.windowEndMs=this.h.timeMs+FORM_TUNING.coffee.returnWindowMs;anchorEntity!.lifeMs=anchorEntity!.ageMs+FORM_TUNING.coffee.returnWindowMs;anchorEntity!.triggerAtMs=s.windowEndMs;}}
   else{if(anchorEntity)anchorEntity.phase='spent';delete state[s.channel];}
  }
  if(grabbed)for(const e of this.entities(f,'guardSword'))e.phase='spent';
 }
 clear(f:Fighter):void {
  this.interrupt(f,true);delete f.formState;
  this.h.formEntities=this.h.formEntities.filter(e=>e.owner!==f.id);
  for(const other of this.h.fighters){if(other.formState?.b2Chill)delete other.formState.b2Chill[f.id];}
  this.h.formCasts=this.h.formCasts.filter(c=>c.owner!==f.id);
  for(const other of this.h.fighters){const state=other.formState;if(!state)continue;if(state.root?.owner===f.id){delete state.root;state.rootImmuneUntilMs=this.h.timeMs+FORM_TUNING.flower.immunityMs;}if(state.displacement?.owner===f.id)delete state.displacement;}
 }
 private resolve(attacks:AreaAttack[]):void {
  // Direct demolition precedes device output; stable ordering also resolves device chains.
  attacks.sort((a,b)=>Number(!!a.entity)-Number(!!b.entity)||a.castId-b.castId||a.owner.id-b.owner.id||Number(a.part==='magnetBurst')-Number(b.part==='magnetBurst')||a.part.localeCompare(b.part));
  const live=(a:AreaAttack)=>a.entity?.phase!=='spent'&&!(a.entity?.kind==='pole'&&this.h.formEntities.some(e=>e.castId===a.castId&&e.kind==='pole'&&e.phase==='spent'));
  for(const a of attacks)if(live(a)&&a.devices!==false)this.strikeDevices(a.owner,'cast:'+a.castId+':'+a.part,a.damage,e=>Math.hypot(e.x-a.x,e.y-a.y)<=a.radius+e.radius&&(a.ignoreTerrain||visible(this.h.platforms,a.x,a.y,e.x,e.y)));
  for(const a of attacks){
   if(!live(a))continue;
   const cast=this.cast(a.castId);if(!cast)continue;
   const visualParts=cast.visualParts??=[];if(!visualParts.includes(a.part)){visualParts.push(a.part);this.h.impact(a.owner,a.part,a.x,a.y,a.radius);}
   const ids=cast.parts[a.part]??=[];
   for(const v of this.h.fighters){
    if(!a.orbit&&ids.includes(v.id)||!this.h.eligible(a.owner,v)||a.test&&!a.test(v)||!a.test&&!inCircle(a.x,a.y,a.radius,v)||!a.ignoreTerrain&&!visible(this.h.platforms,a.x,a.y,v.x,v.y-20))continue;
    const orbit=a.orbit?a.entity?.orbitHits?.[v.id]:undefined;
    if(a.orbit&&orbit&&(orbit.hits>=FORM_TUNING.sword.maxHits||this.h.timeMs-orbit.lastMs<FORM_TUNING.sword.orbitInterval-EPS))continue;
    if(a.maxHits!==undefined&&(cast.damageHits[v.id]??0)>=a.maxHits)continue;
    if(!a.orbit)ids.push(v.id);const final=a.final;
    const priorDisplacement=v.formState?.displacement;
    const hit=this.h.hit({attacker:a.owner,victim:v,damage:a.damage,power:a.power,angle:a.angle??45*(v.x<a.x?-1:1),meta:hitMeta(cast.source,cast.id,!!final),volley:cast.volley,soft:a.soft,tag:'area',origin:{x:a.x,y:a.y}});
    if(!hit)continue;
    if(a.orbit&&a.entity)(a.entity.orbitHits??={})[v.id]={lastMs:this.h.timeMs,hits:(orbit?.hits??0)+1};
    else cast.damageHits[v.id]=(cast.damageHits[v.id]??0)+1;
    const dash=a.owner.formState?.ultimate;if(dash?.castId===a.castId&&a.part==='dash'+dash.stage&&!dash.hitTargets.includes(v.id))dash.hitTargets.push(v.id);
    if(this.ultimateProtected(v)||this.armored(v)||v.formState?.down?.phase==='stance')continue;
    if(a.root&&v.stunMs<=0&&this.h.timeMs+EPS>=(v.formState?.rootImmuneUntilMs??0)){(v.formState??={}).root={untilMs:this.h.timeMs+(a.root==='magnetic'?FORM_TUNING.magnetic.rootMs:FORM_TUNING.flower.rootMs),x:v.x,y:v.y,owner:a.owner.id,castId:a.castId,kind:a.root};v.vx=v.vy=0;}
    if(a.push!==undefined&&v.state!=='thrown'&&v.stunMs<=0){
     const facing=a.entity?.facing??(cast.source==='ultimate'?a.owner.formState?.ultimate:a.owner.formState?.down)?.lockedFacing??a.owner.facing;
     const distance=a.push<0?-Math.min(-a.push,Math.max(0,(v.x-a.owner.x)*facing-45))*facing:a.push*facing;
     const state=v.formState??={};const previous=priorDisplacement;
     if(previous)state.displacement=previous;
     if(!previous||previous.startedMs===this.h.timeMs&&(a.castId<previous.castId||a.castId===previous.castId&&a.owner.id<previous.owner))state.displacement={castId:a.castId,owner:a.owner.id,startedMs:this.h.timeMs,remainingMs:a.pushMs??150,distance};
    }
   }
  }
  for(const a of attacks)if(a.entity&&['flower','mine','blastPoint'].includes(a.entity.kind))a.entity.phase='spent';
 }
 tick():void {
  const attacks:AreaAttack[]=[],returns:{f:Fighter;s:SkillRuntime}[]=[];
  for(const f of this.h.fighters)for(const s of [f.formState?.down,f.formState?.ultimate])if(s)this.tickSkill(f,s,attacks,returns);
  for(const e of [...this.h.formEntities])this.tickEntity(e,attacks);
  this.resolve(attacks);
  const returnAttacks:AreaAttack[]=[];
  for(const {f,s} of returns){
   // A same-frame hit may have interrupted the return while leaving its anchor available.
   if(f.formState?.[s.channel]!==s||s.phase!=='return'||f.stunMs>0||f.hitstopMs>0||this.h.frozen(f)||f.stocks<=0||f.spawnMs>0||['spawn','eliminated'].includes(f.state)||!this.inBounds(f.x,f.y))continue;
   const e=this.entity(s.anchorId);
   if(e&&this.returnAnchor(f,s)){
    f.x=e.x;f.y=e.y;f.vx=f.vy=0;f.grounded=false;f.platformId=null;
    returnAttacks.push({owner:f,castId:s.castId,part:'return',x:f.x,y:f.y-20,radius:FORM_TUNING.coffee.returnRadius,damage:FORM_TUNING.coffee.returnDamage,power:2.5});
   }
   if(e)e.phase='spent';this.recover(f,s,200);
  }
  this.resolve(returnAttacks);
  for(const f of this.h.fighters){
   const s=f.formState?.ultimate;if(!s||s.windowPendingMs===undefined)continue;
   const hit=s.hitTargets.some(id=>this.h.fighters.some(v=>v.id===id&&v.stocks>0&&v.state!=='eliminated'&&this.h.opponent(f,v)));
   const distance=Math.min(...this.h.fighters.filter(v=>v.stocks>0&&v.state!=='eliminated'&&this.h.opponent(f,v)).map(v=>Math.hypot(v.x-f.x,v.y-f.y)));
   if(s.windowPendingStage===0)s.windowEndMs=s.windowPendingMs+(hit||distance<=220?2400:1200);
   else if(s.windowPendingStage===1&&!hit&&distance>220)s.windowEndMs=Math.min(s.windowEndMs!,s.windowPendingMs+600);
   if(s.windowPendingStage===2)s.durationMs=hit?300:450;
   delete s.windowPendingMs;delete s.windowPendingStage;
  }
  this.h.formEntities=this.h.formEntities.filter(e=>e.phase!=='spent');
  const active=new Set(this.h.formEntities.map(e=>e.castId));for(const f of this.h.fighters){if(f.formState?.down)active.add(f.formState.down.castId);if(f.formState?.ultimate)active.add(f.formState.ultimate.castId);}
  this.h.formCasts=this.h.formCasts.filter(c=>active.has(c.id));
 }
 aiRecall(f:Fighter):ControlInput|null {
  const s=f.formState?.down;
  if(f.form!=='double_espresso'||s?.phase!=='ready'||f.aiCooldownMs>0||f.hitstopMs>0||f.spawnMs>0||f.stocks<=0)return null;
  const controlled=!!f.formState?.root||f.stunMs>0||f.state==='down'||f.state==='grabbed';
  if(!controlled&&(!this.free(f)||supportBelow(this.h.platforms,f.x,f.y,180)))return null;
  const anchor=this.returnAnchor(f,s);
  if(!anchor||!supportBelow(this.h.platforms,anchor.x,anchor.y,120))return null;
  return {...idleInput(),special:true,specialPressed:true,downModifier:true,superDirection:0};
 }
 private aiEnemy(f:Fighter,v:Fighter):boolean {
  return v.spawnMs<=0&&v.state!=='grabbed'&&this.h.eligible(f,v);
 }
 aiMine(f:Fighter):ControlInput|null {
  const down=f.formState?.down;
  if(f.form!=='demolition'||down?.phase!=='ready'||!this.free(f)||f.aiCooldownMs>0)return null;
  const mine=this.entity(down.anchorId),rule=FORM_SKILLS.demolition;
  if(mine?.kind!=='mine'||!['flying','growing','ready'].includes(mine.phase))return null;
  // Forecast only the final stretch of the toss, using the same collision code on a copy.
  const landing=mine.phase==='flying'?{...mine}:mine;
  let flight=0;
  while(landing.phase==='flying'&&flight<300){this.flying(landing);flight+=this.h.stepMs;}
  if(landing.phase==='flying')return null;
  const delay=flight+rule.confirmMs+rule.flashMs+(landing.phase==='growing'?Math.max(0,rule.armMs-landing.phaseMs):0);
  if(mine.ageMs+delay>=mine.lifeMs)return null;
  const opportunity=this.h.fighters.some(v=>{
   if(!this.aiEnemy(f,v)||!visible(this.h.platforms,landing.x,landing.y,v.x,v.y-20))return false;
   const dx=v.vx*delay/25;
   const x=v.x+(dx?dx*bodySweep(this.h.platforms,v,dx,0):0);
   let y=v.y,vy=v.vy;
   if(!v.grounded){
    for(let ms=0;ms<delay;ms+=25){const dt=Math.min(1,(delay-ms)/25),dy=vy*dt;
     const fraction=bodySweep(this.h.platforms,{x,y},0,dy);y+=dy*fraction;
     if(fraction<1&&dy>0)break;
     vy=Math.min(6,(fraction<1?0:vy)+this.h.gravity*dt);
    }
   }
   return inCircle(landing.x,landing.y,rule.mineRadius,{x,y})&&visible(this.h.platforms,landing.x,landing.y,x,y-20);
  });
  if(!opportunity)return null;
  // Don't start a long attack during arming; waiting must not consume a decision or a Q edge.
  return mine.phase!=='ready'?idleInput():{...idleInput(),special:true,specialPressed:true,downModifier:true,superDirection:0};
 }
 aiLidPush(f:Fighter):ControlInput|null {
  const s=f.formState?.down,rule=FORM_TUNING.lid;
  if(f.form!=='scrap_fortress'||s?.phase!=='stance'||f.action!=='downSpecial'||f.state!=='attack'||
   f.aiCooldownMs>0||f.hitstopMs>0||f.stunMs>0||f.formState?.root||this.h.frozen(f))return null;
  if(!(s.absorbedDamage||s.reflectedCount)&&s.phaseElapsedMs<300)return null;
  const inFront=this.h.fighters.some(v=>this.aiEnemy(f,v)&&(v.x-f.x)*s.lockedFacing>=0&&
   (v.x-f.x)*s.lockedFacing<=rule.reach&&Math.abs(v.y-f.y)<=rule.halfHeight&&visible(this.h.platforms,f.x,f.y-20,v.x,v.y-20));
  return inFront?{...idleInput(),special:true,specialPressed:true,downModifier:true,superDirection:0}:null;
 }
 ai(f:Fighter,target:Fighter,level:number,defenseOnly=false,allowNewUltimate=true):ControlInput|null {
  if(!activeForm(f)||!this.free(f)||this.h.frozen(f))return null;
  if(['aurora','rocket_rider','recycler','cold_brew','storm_core','shadow_ronin'].includes(f.form))return batchAI(this.h,f,target,defenseOnly,allowNewUltimate);
  const input={...idleInput(),superDirection:0 as -1|0|1},dx=target.x-f.x,dy=target.y-f.y,dist=Math.hypot(dx,dy),facing:1|-1=dx<0?-1:1;
  const press=(channel:SkillChannel)=>{f.facing=facing;input.special=input.specialPressed=true;input.downModifier=channel==='down';input.superPressed=channel==='ultimate';input.superDirection=channel==='ultimate'?facing:0;return input;};
  const down=f.formState?.down,ultimate=f.formState?.ultimate;
  const guard=f.form==='sword_master'||f.form==='scrap_fortress';
  const shot=guard&&this.h.projectiles.find(p=>{const owner=this.h.fighters[p.owner];return owner&&this.h.opponent(f,owner)&&!p.downSpecial&&!p.rainSuper&&Math.abs(p.y-(f.y-20))<40&&Math.abs(p.x-f.x)<180&&(p.x-f.x)*p.vx<0&&visible(this.h.platforms,p.x,p.y,f.x,f.y-20);});
  if(shot&&f.aiCooldownMs<=0&&!down&&f.downSpecialCooldownMs<=EPS&&!(f.form==='sword_master'&&ultimate)){const command=press('down');f.facing=shot.x<f.x?-1:1;return command;}
  if(defenseOnly)return null;
  if(down?.phase==='ready'&&f.form==='double_espresso'){
   const anchor=this.returnAnchor(f,down);
   if(anchor&&supportBelow(this.h.platforms,anchor.x,anchor.y,120)&&(f.damage>80&&dist<100&&this.aiEnemy(f,target)||this.h.fighters.some(v=>this.aiEnemy(f,v)&&inCircle(anchor.x,anchor.y-20,FORM_TUNING.coffee.returnRadius,v)&&visible(this.h.platforms,anchor.x,anchor.y-20,v.x,v.y-20))))return press('down');
  }
  if(!this.aiEnemy(f,target))return null;
  const clear=visible(this.h.platforms,f.x,f.y-20,target.x,target.y-20);
  const lands=(range:number,depth=120)=>!!supportBelow(this.h.platforms,f.x+range*facing*bodySweep(this.h.platforms,f,range*facing,0),f.y,depth);
  if(allowNewUltimate&&!ultimate&&(f.superSpecialCooldownMs??0)<=EPS){
   const reach=Math.abs(dx),height=Math.abs(dy);
   switch(f.form){
   case 'sword_master':if(!down&&!shot&&clear&&reach<=FORM_TUNING.sword.flightRange&&height<35)return press('ultimate');break;
   case 'double_espresso':if(clear&&reach<=FORM_SKILLS.double_espresso.ultimateDashRange+42&&height<=45&&lands(FORM_SKILLS.double_espresso.ultimateDashRange))return press('ultimate');break;
   case 'magnetic_core':if(clear&&reach<=FORM_TUNING.magnetic.dashRange+28&&height<=FORM_TUNING.magnetic.dashHalfHeight&&lands(FORM_TUNING.magnetic.dashRange))return press('ultimate');break;
   case 'scrap_fortress':if(clear&&dist<=FORM_TUNING.fortress.pullRadius&&height<=FORM_TUNING.fortress.grabHalfHeight&&!this.ultimateProtected(target)&&target.state!=='down')return press('ultimate');break;
   case 'thorn_queen':if(Math.abs(reach-120)<=FORM_TUNING.garden.width/2&&height<=FORM_TUNING.garden.halfHeight)return press('ultimate');break;
   case 'demolition':if(reach<=60+90*(FORM_TUNING.demolition.stages-1)+FORM_TUNING.demolition.radius&&dy>=-90&&dy<=50)return press('ultimate');break;
   }
  }
  if(f.form==='sword_master'&&(ultimate??down)?.phase==='ready'&&!shot&&Math.abs(dy)<35&&Math.abs(dx)<FORM_TUNING.sword.flightRange&&clear){
   if(ultimate?.phase==='ready'&&ultimate.remainingUses>=2&&Math.abs(dx)<280&&this.h.timeMs+120-(ultimate.lastReleaseMs??-Infinity)>=250-EPS)return press('ultimate');
   if(down?.phase==='ready'&&Math.abs(dx)>52&&Math.abs(dx)<220)return press('down');
   if(f.aiCooldownMs<=0){f.facing=facing;input.punch=input.punchPressed=true;return input;}
  }
  if(f.form==='double_espresso'&&ultimate?.phase==='ready'&&ultimate.remainingUses>0&&clear&&Math.abs(dy)<=45){
   const travel=FORM_SKILLS.double_espresso.ultimateDashRange*facing;
   const end=f.x+travel*bodySweep(this.h.platforms,f,travel,0);
   if(Math.abs(dx)<=Math.abs(end-f.x)+42&&supportBelow(this.h.platforms,end,f.y,120))return press('ultimate');
  }
  if(clear&&!down&&f.downSpecialCooldownMs<=EPS&&!(f.form==='sword_master'&&ultimate)&&!(f.form==='double_espresso'&&ultimate?.phase==='ready')){
   if(f.form==='magnetic_core'&&Math.abs(dx)<=FORM_TUNING.magnetic.controlRange&&Math.abs(dy)<=FORM_TUNING.magnetic.controlHalfHeight)return press('down');
   if(f.form==='sword_master'&&!shot&&Math.abs(dy)<35&&Math.abs(dx)<=FORM_TUNING.sword.flightRange)return press('down');
   if(f.form==='double_espresso'&&Math.abs(dy)<=45&&Math.abs(dx)<=FORM_SKILLS.double_espresso.dashRange+42&&lands(FORM_SKILLS.double_espresso.dashRange,80))return press('down');
   if(f.form==='scrap_fortress'&&Math.abs(dx)<=FORM_TUNING.lid.reach&&Math.abs(dy)<=FORM_TUNING.lid.halfHeight)return press('down');
   if(f.form==='demolition'&&Math.abs(dy)<65&&Math.abs(dx)<=120+FORM_SKILLS.demolition.mineRadius&&supportBelow(this.h.platforms,f.x+facing*120,f.y,120))return press('down');
   if(f.form==='thorn_queen'&&Math.abs(dy)<65&&dist<180&&supportBelow(this.h.platforms,f.x+facing*100,f.y,120))return press('down');
  }
  return null;
 }
}
