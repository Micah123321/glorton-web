import type {BatchContext as C, BatchHooks} from './batch-b-api';
import type {Fighter} from './model';
import type {FormEntity as E, SkillRuntime as S} from './skill-definitions';
import {anchor, bodySweep, clamp, damageEntity, EPS, inCircle, segmentBox, supportBelow, terrainContact, visible} from './deployables';
import {FORM_TUNING} from './skill-definitions';
export {B1_TUNING} from './batch-b1-tuning';

declare module './skill-definitions' {
 interface FormState { rocketLiftSpent?:boolean }
 interface SkillRuntime {
  /** Degrees above the locked facing direction; positive points upward. */
  aimAngle?:number;
  rocketReleasePending?:boolean;
  recoilLift?:boolean;
 }
 interface FormEntity {
  lockX?:number; lockY?:number; echoX?:number; echoY?:number; echoBeaconId?:number; rideStartY?:number;
  beaconControlled?:boolean; beaconConfirmHeld?:boolean;
  b1VisualOnly?:boolean;
 }
}
const {shadow:a,rocket:r,storm:t}=FORM_TUNING;
const cy=(f:Fighter)=>f.y-20;
const canSee=(c:C,x:number,y:number,v:Fighter)=>visible(c.h.platforms,x,y,v.x,cy(v));
function move(c:C,f:Fighter,dx:number,dy:number){
 const b=c.h.bounds;
 dx=clamp(f.x+dx,b.left+14,b.right-14)-f.x;dy=clamp(f.y+dy,b.top+40,b.bottom)-f.y;
 const fraction=bodySweep(c.h.platforms,f,dx,dy);f.x+=dx*fraction;f.y+=dy*fraction;
 if(Math.abs(dy*fraction)>EPS){f.grounded=false;f.platformId=null;}
 return fraction;
}
function nearest(c:Pick<C,'h'>,f:Fighter,x:number,y:number,test:(v:Fighter)=>boolean){
 let found:Fighter|undefined,best=Infinity;
 for(const v of c.h.fighters){if(!c.h.eligible(f,v)||!test(v))continue;
  const d=Math.hypot(v.x-x,cy(v)-y);if(d<best||d===best&&v.id<(found?.id??Infinity)){found=v;best=d;}}
 return found;
}
function area(c:C,f:Fighter,src:S|E,part:string,x:number,y:number,radius:number,damage:number,power:number,final=false,shock=0,seen?:Set<number>){
 c.impact(f,part,x,y,radius);
 for(const v of c.h.fighters){if(seen?.has(v.id)||!c.h.eligible(f,v)||!inCircle(x,y,radius,v)||!canSee(c,x,y,v))continue;seen?.add(v.id);
  if(c.hit(f,src,part,v,damage,power,{final,soft:shock>0,tag:'area',origin:{x,y},angle:45*(v.x<x?-1:1)})&&shock>0&&v.action!=='superSpecial'){
   v.hitstopMs=Math.max(v.hitstopMs,shock);v.electricMs=Math.max(v.electricMs??0,shock);
  }
 }
}
function slash(c:C,f:Fighter,s:S,part:string,range:number,damage:number,power:number){
 const x=f.x,y=cy(f),dir=s.lockedFacing;c.impact(f,part,x+dir*range/2,y,range/2);
 for(const v of c.h.fighters){const dx=(v.x-x)*dir;if(dx>=-EPS&&dx<=range&&Math.abs(v.y-f.y)<=45&&c.h.eligible(f,v)&&canSee(c,x,y,v))
  c.hit(f,s,part,v,damage,power,{tag:'melee',angle:40*dir,origin:{x,y}});}
}
function thrust(c:C,f:Fighter,s:S){
 const x=f.x,dx=a.thrustRange*s.lockedFacing,range=Math.abs(dx)*bodySweep(c.h.platforms,f,dx,0);
 slash(c,f,s,'roninThrust',range,a.thrustDamage,a.thrustPower);move(c,f,range*s.lockedFacing,0);c.recover(f,s,a.recoverMs);
}
function moonContact(x:number,y:number,dx:number,v:Fighter):boolean {
 return segmentBox(x,y,dx,0,v.x-14,v.y-40-a.slashHalfHeight,v.x+14,v.y+a.slashHalfHeight)!==null;
}
export function roninFollowTarget(h:C['h'],f:Fighter):Fighter|undefined {
 return nearest({h},f,f.x,cy(f),v=>{
  const dx=(v.x<f.x?-1:1)*a.followRange;
  return !['down','grabbed'].includes(v.state)&&moonContact(f.x,cy(f),dx*bodySweep(h.platforms,f,dx,0),v)&&visible(h.platforms,f.x,cy(f),v.x,cy(v));
 });
}
function chain(c:C,f:Fighter,s:S){
 const first=s.stage===0,final=s.stage===2,x=f.x,y=cy(f),dir=s.lockedFacing;
 move(c,f,a.firstRange*dir,0);const range=Math.abs(f.x-x),part='moonSlash'+s.stage;
 c.impact(f,part,(x+f.x)/2,y,range/2);s.targetId=null;
 for(const v of c.h.fighters){
  if(!moonContact(x,y,f.x-x,v)||!c.h.eligible(f,v)||['down','grabbed'].includes(v.state)||!canSee(c,x,y,v))continue;
  s.targetId??=v.id;c.hit(f,s,part,v,first?a.firstDamage:final?a.finalDamage:a.secondDamage,final?a.finalPower:2.5,{tag:'melee',final,angle:45*dir,origin:{x,y}});
 }
 s.windowEndMs=c.h.timeMs+a.chainMs;
 if(final){
  c.spawn(f,s,'waveSlash',{x:(x+f.x)/2,y,facing:dir,phase:'active',radius:range/2,lifeMs:a.finalVisualMs*2+1,b1VisualOnly:true});
  s.remainingUses=0;c.recover(f,s,a.endMs);return;
 }
 s.stage++;s.remainingUses=3-s.stage;c.ready(f,s);
}
function beacon(c:C,f:Fighter){return c.h.formEntities.find(e=>e.kind==='beacon'&&e.owner===f.id&&e.phase==='ready'&&!e.beaconControlled&&e.hp>0&&e.ageMs+EPS<e.lifeMs);}
export function beaconPulse(c:C,f:Fighter,e:E):boolean {
 if(e.kind!=='beacon'||e.owner!==f.id||e.phase!=='ready'||e.beaconControlled||e.hp<=0||e.ageMs+EPS>=e.lifeMs||c.h.timeMs-(e.lastInterceptMs??-Infinity)+EPS<t.pulseMs)return false;
 e.lastInterceptMs=c.h.timeMs;area(c,f,e,'beaconPulse'+(++e.stage),e.x,e.y,t.pulseRadius,t.pulseDamage,2.5);return true;
}
function settle(c:C,f:Fighter,s:S,e:E){
 e.phase='ready';e.phaseMs=0;e.beaconControlled=false;e.vx=e.vy=0;e.lifeMs=e.ageMs+t.beaconMs;
 const p=supportBelow(c.h.platforms,e.x,e.y+e.radius,2);if(p)anchor(e,p);
 c.ready(f,s);
}
function cancelBeacon(c:C,f:Fighter,s:S|undefined,e:E){
 e.phase='spent';e.beaconControlled=false;
 if(s?.anchorId===e.id)c.remove(f,s);
}
function steerBeacon(c:C,f:Fighter,e:E,x:number,y:number){
 const length=Math.hypot(x,y)||1,step=t.beaconSpeed*c.h.stepMs/1000,b=c.h.bounds;
 let tx=clamp(e.x+x/length*step,b.left+e.radius,b.right-e.radius),ty=clamp(e.y+y/length*step,b.top+e.radius,b.bottom-e.radius);
 const dx=tx-f.x,dy=ty-cy(f),k=Math.min(1,t.beaconRange/(Math.hypot(dx,dy)||1));tx=f.x+dx*k;ty=cy(f)+dy*k;
 const mx=tx-e.x,my=ty-e.y,fraction=Math.min(1,terrainContact(c.h.platforms,e.x,e.y,mx,my,e.radius,e.radius,true).t);
 e.vx=mx*fraction*1000/c.h.stepMs;e.vy=my*fraction*1000/c.h.stepMs;e.x+=mx*fraction;e.y+=my*fraction;
}
function warp(c:C,f:Fighter,s:S){
 const e=c.entity(s.anchorId);if(!e||e.phase!=='ready'||e.beaconControlled||e.hp<=0||e.ageMs+EPS>=e.lifeMs){c.remove(f,s);return;}
 c.h.start(f,'downSpecial');const dx=e.x-f.x,dy=e.y-cy(f),k=Math.min(1,t.warpRange/(Math.hypot(dx,dy)||1));
 move(c,f,dx*k,dy*k);f.vx=f.vy=0;f.invulnerableMs=Math.max(f.invulnerableMs,t.protectMs);e.phase='spent';
 area(c,f,s,'beaconWarp',f.x,cy(f),t.warpRadius,t.warpDamage,t.warpPower,false,t.stunMs);c.recover(f,s,120);
}
function detach(c:C,f:Fighter,s:S,e:E,jump:boolean){
 s.anchorId=null;e.phase=jump?'flying':'spent';e.phaseMs=0;
 if(jump)e.lifeMs=e.ageMs+r.coastMs;
 f.grounded=false;f.platformId=null;c.recover(f,s,r.exitMs);f.vx=-e.facing*r.exitVx;f.vy=r.exitVy;
}
function launch(c:C,f:Fighter,s:S){
 const angle=(s.aimAngle??r.defaultAngle)*Math.PI/180;
 const e=c.spawn(f,s,'rideRocket',{x:f.x,y:cy(f),vx:s.lockedFacing*r.launchSpeed*Math.cos(angle),vy:-r.launchSpeed*Math.sin(angle),rideStartY:cy(f),phase:'active',radius:10,range:r.rideRange,lifeMs:r.rideMs,distance:0});
 s.anchorId=e.id;c.phase(s,'hold',r.rideMs);f.vx=f.vy=0;f.grounded=false;f.platformId=null;
}
function flight(c:C,f:Fighter,e:E){
 const rocket=e.kind==='rideRocket',s=f.formState?.ultimate;
 const mounted=rocket&&e.phase==='active'&&s?.anchorId===e.id&&s.phase==='hold';
 if(rocket&&e.phase==='active'&&!mounted){e.phase='spent';return;}
 const dt=Math.min(c.h.stepMs,Math.max(0,e.lifeMs-(e.ageMs-c.h.stepMs)))/1000,g=rocket?c.h.gravity*1600:0;
 let dx=rocket?e.vx*dt:e.facing*Math.min(a.waveSpeed*dt,Math.max(0,a.waveRange-(e.distance??0))),dy=e.vy*dt+g*dt*dt/2;
 const remaining=mounted?r.rideRange-(e.distance??0):Infinity,scale=Math.min(1,Math.max(0,remaining)/(Math.hypot(dx,dy)||1));dx*=scale;dy*=scale;
 const wall=terrainContact(c.h.platforms,e.x,e.y,dx,dy,mounted?14:e.radius,mounted?20:e.radius,rocket);
 let time=wall.t,victim:Fighter|undefined,device:E|undefined;
 for(const v of c.h.fighters){if(!c.h.eligible(f,v))continue;
  const k=segmentBox(e.x,e.y,dx,dy,v.x-14-e.radius,v.y-40-e.radius,v.x+14+e.radius,v.y+e.radius);
  if(k!==null&&(k<time||k===time&&victim&&v.id<victim.id)){victim=v;time=k;}}
 // Deployables are solid targets too; keep terrain priority at equal contact times.
 if(rocket)for(const target of c.h.formEntities){
  const owner=c.h.fighters[target.owner];
  if(target.hp<=0||target.phase==='spent'||!owner||!c.h.opponent(f,owner))continue;
  const reach=target.radius+e.radius;
  const k=segmentBox(e.x,e.y,dx,dy,target.x-reach,target.y-reach,target.x+reach,target.y+reach);
  if(k!==null&&(k<time||k===time&&device&&target.id<device.id)){device=target;victim=undefined;time=k;}
 }
 const k=Math.min(time,1);e.x+=dx*k;e.y+=dy*k;e.distance=(e.distance??0)+Math.hypot(dx*k,dy*k);e.vy+=g*dt*scale*k;
 if(mounted){f.x=e.x;f.y=e.y+20;f.vx=f.vy=0;f.grounded=false;f.platformId=null;}
 if(time<=1){
  if(mounted)detach(c,f,s,e,false);
  if(rocket){
   if(device)damageEntity(device,'cast:'+e.castId+':rocketBlast',r.damage);
   area(c,f,e,'rocketBlast',e.x,e.y,r.radius,r.damage,r.power,true);
  }
  else if(victim)c.hit(f,e,'waveSlash',victim,a.waveDamage,a.wavePower,{tag:'projectile',origin:{x:e.x,y:e.y},angle:40*e.facing});
  e.phase='spent';return;
 }
 if(mounted&&(e.ageMs+EPS>=r.rideMs||(e.distance??0)+EPS>=r.rideRange)){detach(c,f,s,e,false);return;}
 if(e.ageMs+EPS>=e.lifeMs||!rocket&&(e.distance??0)+EPS>=a.waveRange)e.phase='spent';
}
function cloud(c:C,f:Fighter,e:E){
 const v=nearest(c,f,e.x,e.y+t.cloudHeight,()=>true);
 if(e.lockX===undefined){
  const tx=v?.x??e.x,ty=v?cy(v)-t.cloudHeight:e.y,dx=tx-e.x,dy=ty-e.y,k=Math.min(1,t.cloudSpeed*c.h.stepMs/1000/(Math.hypot(dx,dy)||1));e.x+=dx*k;e.y+=dy*k;
 }
 const due=t.strikes[e.stage];if(due!==undefined&&e.ageMs+EPS>=due-t.warningMs){
  const final=e.stage===2;
  if(e.lockX===undefined){
   const near=v&&Math.hypot(v.x-e.x,cy(v)-e.y-t.cloudHeight)<=t.cloudLockRange;
   e.phase='warning';e.phaseMs=0;e.lockX=near?v.x:e.x;e.lockY=near?cy(v):e.y+t.cloudHeight;e.radius=final?t.finalRadius:t.radius;e.triggerAtMs=c.h.timeMs+due-e.ageMs;
   const b=final?beacon(c,f):undefined;if(b){e.echoX=b.x;e.echoY=b.y;e.echoBeaconId=b.id;}
  }
  // The cloud stays over the exact warning point until the strike resolves.
  e.x=e.lockX;e.y=e.lockY!-t.cloudHeight;
  if(e.ageMs+EPS>=due){const part='stormStrike'+e.stage,seen=new Set<number>();
   area(c,f,e,part,e.lockX,e.lockY!,e.radius,final?t.finalDamage:t.damage,final?t.finalPower:2.5,final,final?0:t.stunMs,seen);
   if(e.echoX!==undefined&&beacon(c,f)?.id===e.echoBeaconId)area(c,f,e,part,e.echoX,e.echoY!,e.radius,final?t.finalDamage:t.damage,final?t.finalPower:2.5,final,final?0:t.stunMs,seen);
   e.stage++;e.phase='active';e.phaseMs=0;delete e.lockX;delete e.lockY;delete e.echoX;delete e.echoY;delete e.echoBeaconId;delete e.triggerAtMs;
  }
 }
 if(e.ageMs+EPS>=e.lifeMs)e.phase='spent';
}

export const b1={
 tick(c,f,s){
  if(!['shadow_ronin','rocket_rider','storm_core'].includes(s.skillId)||s.phase==='ready'||s.phase==='recover')return false;
  s.phaseElapsedMs+=c.h.stepMs;
  if(s.skillId==='storm_core'&&s.channel==='down'&&s.phase==='stance'){
   const e=c.entity(s.anchorId);if(!e)c.remove(f,s);return true;
  }
  if(s.skillId==='rocket_rider'&&s.channel==='ultimate'&&s.phase==='stance'){
   if(s.rocketReleasePending||s.phaseElapsedMs+EPS>=r.aimMs)launch(c,f,s);return true;
  }
  if(s.skillId==='rocket_rider'&&s.channel==='down'&&s.phase==='push'){
   const elapsed=Math.min(s.phaseElapsedMs,r.recoilMs),delta=(elapsed-s.distance)/r.recoilMs;s.distance=elapsed;
   move(c,f,-s.lockedFacing*r.recoilX*delta,s.recoilLift?-r.recoilY*delta:0);f.vx=f.vy=0;
   c.impact(f,'rocketRecoilTrail',f.x+s.lockedFacing*18,cy(f)+12,12);
   if(elapsed+EPS>=r.recoilMs)c.recover(f,s,r.downRecoverMs);return true;
  }
  if(s.phaseElapsedMs+EPS<s.durationMs)return true;
  if(s.skillId==='shadow_ronin'){
   if(s.channel==='ultimate')chain(c,f,s);else if(s.phase==='windup')c.phase(s,'stance',a.stanceMs);else thrust(c,f,s);
  }else if(s.skillId==='rocket_rider'){
   if(s.channel==='down'){
    const state=f.formState??={};s.recoilLift=f.grounded||!state.rocketLiftSpent;state.rocketLiftSpent=true;
    area(c,f,s,'rocketRecoil',f.x+s.lockedFacing*28,f.y-3,r.downRadius,r.downDamage,r.downPower);s.distance=0;c.phase(s,'push',r.recoilMs);
   }else if(s.phase==='windup'){
    s.aimAngle??=r.defaultAngle;c.phase(s,'stance',r.aimMs);if(s.rocketReleasePending)launch(c,f,s);
   }
  }else if(s.channel==='down'){
   for(const old of c.h.formEntities)if(old.owner===f.id&&old.kind==='beacon')old.phase='spent';
   const dx=s.lockedFacing*t.beaconOffset,x=f.x+dx*bodySweep(c.h.platforms,f,dx,0);
   const e=c.spawn(f,s,'beacon',{x,y:cy(f),hp:t.beaconHp,lifeMs:t.beaconControlMs,phase:'flying',radius:12,beaconControlled:true,beaconConfirmHeld:true,range:t.beaconRange});
   s.anchorId=e.id;c.phase(s,'stance',t.beaconControlMs);f.vx=f.vy=0;
  }else{c.spawn(f,s,'stormCloud',{x:f.x,y:cy(f)-t.cloudHeight,lifeMs:t.cloudMs,phase:'active',radius:t.radius});c.recover(f,s,300);}
  return true;
 },
 reinput(c,f,s){
  if(s.skillId==='shadow_ronin'&&s.channel==='down'&&s.phase==='stance'){thrust(c,f,s);return true;}
  if(s.skillId==='storm_core'&&s.channel==='down'&&s.phase==='stance'){
   const e=c.entity(s.anchorId);if(e?.phase==='flying'&&e.beaconControlled)settle(c,f,s,e);return true;
  }
  if(s.phase!=='ready'||f.action!=='none'||f.stunMs>0||f.hitstopMs>0||s.windowEndMs!==undefined&&c.h.timeMs+EPS>=s.windowEndMs)return false;
  if(s.skillId==='shadow_ronin'&&s.channel==='ultimate'&&s.remainingUses>0){s.lockedFacing=f.facing;c.h.start(f,'superSpecial');chain(c,f,s);return true;}
  if(s.skillId==='storm_core'&&s.channel==='down'){warp(c,f,s);return true;}return false;
 },
 control(c,f,input,jumpEdge,superEdge){
  if(f.form==='shadow_ronin'&&f.formState?.ultimate?.phase==='ready'){
   const dir=input.superDirection||Number(input.right)-Number(input.left);if(dir)f.facing=dir<0?-1:1;
  }
  if(f.form==='storm_core'){
   const s=f.formState?.down,e=s&&c.entity(s.anchorId);
   if(s?.phase!=='stance'||e?.kind!=='beacon'||e.phase!=='flying'||!e.beaconControlled)return false;
   if(f.stocks<=0||f.spawnMs>0||f.stunMs>0||f.formState?.root||['grabbed','down','spawn','eliminated'].includes(f.state)){cancelBeacon(c,f,s,e);return false;}
   if(c.h.frozen(f)||f.hitstopMs>0)return true;
   f.vx=0;
   const q=!!input.special&&!!input.downModifier&&!input.superPressed;
   const confirm=!!input.specialPressed&&q||q&&!e.beaconConfirmHeld;e.beaconConfirmHeld=q;
   if(confirm)settle(c,f,s,e);
   else steerBeacon(c,f,e,Number(input.right)-Number(input.left),Number(input.aimDown??input.down)-Number(input.aimUp??input.upModifier));
   return true;
  }
  if(f.form!=='rocket_rider')return false;
  if(f.grounded&&f.formState?.rocketLiftSpent)delete f.formState.rocketLiftSpent;
  const s=f.formState?.ultimate;
  if(s&&(s.phase==='windup'||s.phase==='stance')){
   s.aimAngle??=r.defaultAngle;
   if(input.superHeld!==true)s.rocketReleasePending=true;
   if(!c.h.frozen(f)&&f.stunMs<=0&&f.hitstopMs<=0&&!s.rocketReleasePending){
    const delta=Number(input.aimUp??input.upModifier)-Number(input.aimDown??input.down);
    s.aimAngle=clamp(s.aimAngle+delta*r.aimSpeed*c.h.stepMs/1000,r.minAngle,r.maxAngle);
   }
   if(s.phase==='stance'&&s.rocketReleasePending&&!c.h.frozen(f))launch(c,f,s);
   return true;
  }
  const e=s&&c.entity(s.anchorId);if(s?.phase!=='hold'||e?.kind!=='rideRocket')return false;
  if(jumpEdge||superEdge)detach(c,f,s,e,true);return true;
 },
 parry(c,f,attacker,tag,source,origin){
  const s=f.formState?.down;if(s?.skillId!=='shadow_ronin'||s.phase!=='stance'||!['melee','projectile'].includes(tag)||source==='ultimate'||source==='hazard'||tag==='projectile'&&source!=='basic'&&source!=='special')return false;
  const dx=(origin.x-f.x)*s.lockedFacing,dy=origin.y-cy(f);if(dx+EPS<Math.hypot(dx,dy)*Math.cos(a.frontDegrees*Math.PI/360))return false;
  // Leave stance before striking to prevent recursive counters.
  c.recover(f,s,a.recoverMs);
  if(tag==='melee'){
   const back=attacker.x-attacker.facing*24;move(c,f,back-f.x,attacker.y-f.y);s.lockedFacing=f.facing=attacker.x<f.x?-1:1;
   slash(c,f,s,'roninCounter',a.counterWidth,a.counterDamage,a.counterPower);
  }else c.spawn(f,s,'waveSlash',{x:f.x,y:cy(f),facing:s.lockedFacing,vx:s.lockedFacing*a.waveSpeed,phase:'flying',range:a.waveRange,radius:5,lifeMs:Math.ceil(a.waveRange*1000/a.waveSpeed)});
  return true;
 },
 entity(c,f,e){
  if(!['beacon','stormCloud','waveSlash','rideRocket'].includes(e.kind))return false;
  const b=c.h.bounds;if(e.x<b.left||e.x>b.right||e.y<b.top||e.y>b.bottom){
   e.phase='spent';const s=f.formState?.ultimate;if(s?.anchorId===e.id)c.recover(f,s,r.exitMs);
   if(e.kind==='beacon')cancelBeacon(c,f,f.formState?.down,e);return true;
  }
  if(e.b1VisualOnly){
   if(e.ageMs+EPS>=a.finalVisualMs*(e.stage+1)&&e.stage<2){c.impact(f,'moonSlash2',e.x,e.y,e.radius);e.stage++;}
   if(e.ageMs+EPS>=e.lifeMs)e.phase='spent';return true;
  }
  if(e.kind==='beacon'){
   const s=f.formState?.down;
   if(e.ageMs+EPS>=e.lifeMs||e.hp<=0||e.beaconControlled&&(s?.anchorId!==e.id||s.phase!=='stance'||f.action!=='downSpecial'||f.stunMs>0||f.formState?.root||Math.hypot(e.x-f.x,e.y-cy(f))>t.beaconRange+EPS))cancelBeacon(c,f,s,e);
  }else if(e.kind==='stormCloud')cloud(c,f,e);else flight(c,f,e);return true;
 },
} satisfies BatchHooks;
