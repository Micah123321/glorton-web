import type {BatchHooks} from './batch-b-api';
import type {Fighter} from './model';
import type {FormEntity, SkillRuntime} from './skill-definitions';
import {anchor, bodySweep, damageEntity, EPS, inCircle, segmentBox, supportBelow, terrainContact, visible} from './deployables';
import {FORM_TUNING as T,hitMeta} from './skill-definitions';

type Ctx = Parameters<NonNullable<BatchHooks['tick']>>[0];
type Frost = {untilMs:number; hits:number; castId?:number; lastKey?:string};
declare module './skill-definitions' {
 interface FormState {b2Chill?:Record<string,Frost>; b2IceRootCast?:number;}
 interface FormCast {b2FanHits?:Record<string,number>;}
 interface SkillRuntime {b2IcePoint?:{x:number;y:number}; b2Absorbed?:boolean;}
 interface FormEntity {
  b2Mode?:'relay'|'shatter'|'fan'|'main'|'wave'|'zone'|'mist';
  b2Angle?:number; b2Resolved?:boolean; b2Overheated?:boolean; b2BeamKey?:string;
  b2MirrorId?:number; b2Shovel?:Record<string,{at:number;count:number}>;
 }
}
const handles = (s:SkillRuntime) => s.skillId==='aurora'||s.skillId==='cold_brew'||s.skillId==='recycler';
const owned = (ctx:Ctx,f:Fighter,kind:FormEntity['kind']) => ctx.h.formEntities.filter(e=>e.owner===f.id&&e.kind===kind&&e.phase!=='spent'&&e.ageMs+EPS<e.lifeMs);
const liveAnchor = (ctx:Ctx,s:SkillRuntime) => s.anchorId===null?undefined:ctx.entity(s.anchorId);
const enemies = (ctx:Ctx,f:Fighter) => ctx.h.fighters.filter(v=>ctx.h.eligible(f,v));
const sourceState = (e:FormEntity):SkillRuntime => ({skillId:e.form,channel:e.meta.source==='ultimate'?'ultimate':'down',castId:e.castId,phase:'ready',phaseElapsedMs:0,remainingUses:0,lockedFacing:e.facing,targetId:null,anchorId:e.id,stage:0,durationMs:0,recoveryMs:0,distance:0,hitTargets:[],platformId:e.platformId,x:e.x,y:e.y});
const spawnFrom = (ctx:Ctx,f:Fighter,e:FormEntity,kind:FormEntity['kind'],extra:Partial<FormEntity>) => ctx.spawn(f,sourceState(e),kind,extra);
const faceAngle = (facing:1|-1,degrees:number) => facing===1?degrees:180-degrees;
const radians = (degrees:number) => degrees*Math.PI/180;
function frost(ctx:Ctx,f:Fighter,v:Fighter,castId:number):void {
 const records=(v.formState??={}).b2Chill??={};
 const previous=records[f.id];
 records[f.id]={castId,untilMs:ctx.h.timeMs+T.ice.frostMs,hits:previous&&previous.untilMs>ctx.h.timeMs?previous.hits:0,...(previous?.lastKey?{lastKey:previous.lastKey}:{})};
}
export const chillMoveScale = (f:Fighter,timeMs:number):number => Object.values(f.formState?.b2Chill??{}).some(s=>s.untilMs>timeMs+EPS)?T.ice.moveScale:1;
const chilled = (ctx:Ctx,v:Fighter) => chillMoveScale(v,ctx.h.timeMs)<1;
const insideZone = (e:FormEntity,v:Fighter) => Math.abs(v.x-e.x)<=e.range/2+14&&v.y>=e.y-50&&v.y-40<=e.y+10;
function controlProtected(v:Fighter):boolean {
 const state=v.formState,s=state?.ultimate;
 return v.action==='superSpecial'&&(!v.form||v.form==='classic'||!!s&&s.phase!=='ready'&&s.phase!=='recover')||
  v.form==='scrap_fortress'&&[state?.down,s].some(a=>a&&['windup','stance','push','grab','hold'].includes(a.phase));
}
function root(ctx:Ctx,f:Fighter,castId:number,v:Fighter):void {
 const state=v.formState??={};
 if(ctx.h.timeMs+EPS<(state.rootImmuneUntilMs??0)||controlProtected(v))return;
 state.root={untilMs:ctx.h.timeMs+T.ice.rootMs,x:v.x,y:v.y,owner:f.id,castId,kind:'flower'};
 state.b2IceRootCast=castId;
 state.rootImmuneUntilMs=ctx.h.timeMs+T.ice.rootMs+T.ice.rootImmunityMs;
 v.vx=v.vy=0;
}
function captureStart(ctx:Ctx,f:Fighter,s:SkillRuntime):void {
 if(s.skillId!=='cold_brew'||s.channel!=='ultimate')return;
 const live=ctx.h.fighters.filter(v=>{
  const r=v.formState?.root;
  return v.stocks>0&&v.spawnMs<=0&&v.state!=='eliminated'&&v.state!=='spawn'&&ctx.h.opponent(f,v)&&
   r?.owner===f.id&&r.castId===v.formState?.b2IceRootCast&&r.untilMs>ctx.h.timeMs+EPS;
 });
 const distance=(v:Fighter)=>Math.hypot(v.x-f.x,v.y-f.y);
 const target=live.sort((a,b)=>distance(a)-distance(b)||a.id-b.id)[0];
 if(target){s.targetId=target.id;s.b2IcePoint={x:target.x,y:target.y};}
}
function detonate(ctx:Ctx,f:Fighter,e:FormEntity):void {
 if(e.phase==='spent'||e.b2Mode==='wave')return;
 ctx.impact(f,'iceDetonate',e.x,e.y-12,e.range/2);
 for(const v of enemies(ctx,f))if(insideZone(e,v)&&visible(ctx.h.platforms,e.x,e.y-12,v.x,v.y-20)){
  if(ctx.hit(f,e,'iceDetonate:'+e.id,v,T.ice.detonateDamage,0,{soft:true,tag:'area',origin:{x:e.x,y:e.y-12}})){
   root(ctx,f,e.castId,v);if(v.formState?.b2Chill)delete v.formState.b2Chill[f.id];
  }
 }
 e.phase='spent';
}
/** Bridge after an actual basic J/K damage hit; counters belong to the caster. */
export function chillHit(ctx:Ctx,f:Fighter,v:Fighter):boolean {
 const mark=v.formState?.b2Chill?.[f.id];
 if(f.form!=='cold_brew'||!mark||mark.untilMs<=ctx.h.timeMs+EPS)return false;
 const key=f.action+':'+(ctx.h.timeMs-f.actionMs).toFixed(5);
 if(mark.lastKey===key)return false;
 mark.lastKey=key;mark.hits++;
 if(mark.hits<T.ice.comboHits)return false;
 const castId=mark.castId,cast=ctx.h.formCasts.find(c=>c.id===castId);
 delete v.formState!.b2Chill![f.id];
 ctx.impact(f,'iceShatter',v.x,v.y-20,20);
 if(ctx.h.hit({attacker:f,victim:v,damage:T.ice.detonateDamage,power:0,soft:true,tag:'area',meta:hitMeta('downSpecial',castId),volley:cast?.volley,angle:45*f.facing,origin:{x:v.x,y:v.y-20}}))root(ctx,f,castId??0,v);
 return true;
}
function rayHit(ctx:Ctx,f:Fighter,e:FormEntity):void {
 if(e.b2Resolved)return;e.b2Resolved=true;
 const a=radians(e.b2Angle??0),dx=Math.cos(a)*e.range,dy=Math.sin(a)*e.range;
 const through=e.b2Mode==='main';
 const part=through?'auroraMain:'+e.castId:'aurora:'+e.id;
 const fraction=through?1:Math.min(1,terrainContact(ctx.h.platforms,e.x,e.y,dx,dy,0,0,false).t);
 e.range*=fraction;
 const cast=ctx.h.formCasts.find(c=>c.id===e.castId);
 for(const v of enemies(ctx,f)){
  if(segmentBox(e.x,e.y,dx*fraction,dy*fraction,v.x-14-e.radius,v.y-40-e.radius,v.x+14+e.radius,v.y+e.radius)===null)continue;
  if(e.b2Mode==='fan'&&(cast?.b2FanHits?.[v.id]??0)>=T.aurora.fanMaxHits)continue;
  const hit=ctx.hit(f,e,part,v,e.damage??0,e.power??0,{final:e.final,soft:e.b2Mode==='fan',tag:'beam',angle:45*(Math.cos(a)<0?-1:1),origin:{x:e.x,y:e.y}});
  if(hit&&e.b2Mode==='fan'&&cast)(cast.b2FanHits??={})[v.id]=(cast.b2FanHits?.[v.id]??0)+1;
 }
 for(const device of ctx.h.formEntities){
  const owner=ctx.h.fighters.find(v=>v.id===device.owner);
  if(!owner||!ctx.h.opponent(f,owner)||device.hp<=0||device.phase==='spent')continue;
  if(segmentBox(e.x,e.y,dx*fraction,dy*fraction,device.x-device.radius-e.radius,device.y-device.radius-e.radius,device.x+device.radius+e.radius,device.y+device.radius+e.radius)!==null)damageEntity(device,part,e.damage??0);
 }
 ctx.impact(f,'auroraRay',e.x,e.y,e.radius);
}
function ray(ctx:Ctx,f:Fighter,s:SkillRuntime,x:number,y:number,mode:NonNullable<FormEntity['b2Mode']>,angle:number,range:number,radius:number,damage:number,power:number,final=false):FormEntity {
 const e=ctx.spawn(f,s,'auroraRay',{x,y,range,radius,damage,power,final,phase:'active',lifeMs:T.aurora.rayLifeMs,b2Mode:mode,b2Angle:angle});
 rayHit(ctx,f,e);return e;
}
/** Called by the ordinary K beam when its forward segment crosses this mirror. */
export function mirrorBeam(ctx:Ctx,f:Fighter,e:FormEntity):boolean {
 if(f.form!=='aurora'||e.owner!==f.id||e.kind!=='mirror'||e.phase==='spent'||e.hp<=0||e.ageMs+EPS>=e.lifeMs)return false;
 const key=f.action+':'+(ctx.h.timeMs-f.actionMs).toFixed(5);
 if(e.b2BeamKey===key)return true;
 e.b2BeamKey=key;
 const rule=T.aurora;
 const candidates=enemies(ctx,f).map(v=>({v,dx:(v.x-e.x)*f.facing,dy:v.y-20-e.y})).filter(t=>t.dx>=0&&Math.abs(Math.atan2(t.dy,t.dx)*180/Math.PI)<=rule.relayCone+EPS).sort((a,b)=>Math.hypot(a.dx,a.dy)-Math.hypot(b.dx,b.dy)||a.v.id-b.v.id);
 const nearest=candidates[0],angle=nearest?Math.atan2(nearest.dy,nearest.dx)*180/Math.PI:-45;
 ray(ctx,f,sourceState(e),e.x,e.y,'relay',faceAngle(f.facing,angle),rule.relayRange,8,rule.relayDamage,rule.relayPower);
 return true;
}
function fireShot(ctx:Ctx,f:Fighter,e:FormEntity,angle:number):void {
 const a=radians(angle),r=T.recycler;
 spawnFrom(ctx,f,e,'scrapShot',{x:e.x+Math.cos(a)*18,y:e.y-16+Math.sin(a)*18,vx:Math.cos(a)*r.shotSpeed/40,vy:Math.sin(a)*r.shotSpeed/40,radius:r.shotRadius,range:r.turretRange,damage:r.shotDamage,power:r.shotPower,phase:'flying',lifeMs:1000,b2Angle:angle});
}
function burst(ctx:Ctx,f:Fighter,e:FormEntity):void {
 if(e.b2Overheated||e.phase!=='ready')return;
 for(const spread of [-T.recycler.spread,0,T.recycler.spread])fireShot(ctx,f,e,faceAngle(e.facing,spread));
 e.b2Overheated=true;e.phase='active';e.phaseMs=0;e.lifeMs=Math.min(e.lifeMs,e.ageMs+T.recycler.overheatMs);
 ctx.impact(f,'turretOverheat',e.x,e.y,26);
}
function hammer(ctx:Ctx,f:Fighter,e:FormEntity):void {
 if(e.phase==='spent'||e.hp<=0)return;
 ctx.impact(f,'mechHammer',e.x,e.y-10,T.recycler.hammerRadius);
 for(const v of enemies(ctx,f))if(inCircle(e.x,e.y-10,T.recycler.hammerRadius,v)&&visible(ctx.h.platforms,e.x,e.y-15,v.x,v.y-20))ctx.hit(f,e,'mechHammer',v,T.recycler.hammerDamage,T.recycler.hammerPower,{final:true,tag:'area',origin:{x:e.x,y:e.y-10}});
 for(const d of ctx.h.formEntities){const owner=ctx.h.fighters.find(v=>v.id===d.owner);if(owner&&ctx.h.opponent(f,owner)&&Math.hypot(d.x-e.x,d.y-(e.y-10))<=T.recycler.hammerRadius+d.radius&&visible(ctx.h.platforms,e.x,e.y-15,d.x,d.y))damageEntity(d,'mechHammer:'+e.id,T.recycler.hammerDamage);}
 e.phase='spent';const s=f.formState?.ultimate;if(s?.anchorId===e.id)ctx.remove(f,s);
}
function tick(ctx:Ctx,f:Fighter,s:SkillRuntime):boolean {
 if(!handles(s)||s.phase==='ready'||s.phase==='recover')return false;
 s.phaseElapsedMs+=ctx.h.stepMs;
 if(s.phase==='hold'&&s.skillId==='cold_brew'){if(!liveAnchor(ctx,s))ctx.remove(f,s);return true;}
 if(s.phase==='release'&&s.skillId==='aurora'){
  while(s.stage<7&&s.phaseElapsedMs+EPS>=s.stage*T.aurora.fanIntervalMs){
   const main=s.stage===6;
   const r=T.aurora;
   if(main){
    ray(ctx,f,s,f.x+16*s.lockedFacing,f.y-22,'main',faceAngle(s.lockedFacing,0),r.mainRange,r.mainRadius,r.mainDamage,r.mainPower,true);
    for(const mirror of owned(ctx,f,'mirror'))if(mirror.hp>0){
     ray(ctx,f,s,mirror.x,mirror.y,'main',faceAngle(s.lockedFacing,r.refractAngle),r.mainRange,r.absorbedRadius,r.mainDamage,r.mainPower,true).b2MirrorId=mirror.id;
    }
   }else ray(ctx,f,s,f.x+16*s.lockedFacing,f.y-22,'fan',faceAngle(s.lockedFacing,r.fanAngles[s.stage]),r.fanRange,9,r.fanDamage,r.fanPower);
   s.stage++;
  }
  if(s.stage>=7)ctx.recover(f,s,250);
  return true;
 }
 if(s.phase!=='windup'||s.phaseElapsedMs+EPS<s.durationMs)return true;
 if(s.skillId==='aurora'){
  if(s.channel==='down'){
   for(const old of owned(ctx,f,'mirror'))old.phase='spent';
   const e=ctx.spawn(f,s,'mirror',{x:f.x+T.aurora.mirrorOffset*s.lockedFacing,y:f.y-24,hp:T.aurora.mirrorHp,radius:22,lifeMs:T.aurora.mirrorLifeMs,phase:'ready'});
   s.anchorId=e.id;ctx.ready(f,s);
  }else{
   s.stage=0;ctx.phase(s,'release',7*T.aurora.fanIntervalMs);
  }
 }else if(s.skillId==='cold_brew'){
  if(s.channel==='down'){
   const e=ctx.spawn(f,s,'iceZone',{x:f.x,y:f.y-16,vx:T.ice.waveSpeed/40*s.lockedFacing,radius:18,range:T.ice.waveRange,damage:T.ice.waveDamage,power:T.ice.wavePower,phase:'flying',lifeMs:1000,b2Mode:'wave',distance:0});
   s.anchorId=e.id;ctx.ready(f,s);
  }else{
   const mountain=ctx.spawn(f,s,'iceberg',{x:s.b2IcePoint?.x??f.x+T.ice.mountainOffset*s.lockedFacing,y:s.b2IcePoint?.y??f.y,range:T.ice.mountainWidth,radius:T.ice.mountainWidth/2,phase:'warning',lifeMs:T.ice.warningMs+T.ice.riseMs});
   s.anchorId=mountain.id;ctx.phase(s,'hold',T.ice.warningMs);
  }
 }else if(s.channel==='down'){
  for(const old of owned(ctx,f,'turret'))old.phase='spent';
  const e=ctx.spawn(f,s,'turret',{x:f.x+12*s.lockedFacing,y:f.y-14,vx:T.recycler.tossVx*s.lockedFacing,vy:T.recycler.tossVy,hp:T.recycler.turretHp,radius:14,phase:'flying',lifeMs:T.recycler.turretLifeMs});
  s.anchorId=e.id;ctx.ready(f,s);
 }else{
  const e=ctx.spawn(f,s,'mech',{x:f.x+26*s.lockedFacing,y:f.y-22,vx:T.recycler.mechSpeed/40*s.lockedFacing,hp:T.recycler.mechHp,radius:22,range:T.recycler.mechRange,distance:0,phase:'active',lifeMs:T.recycler.mechLifeMs});
  s.anchorId=e.id;ctx.ready(f,s);
 }
 return true;
}
function reinput(ctx:Ctx,f:Fighter,s:SkillRuntime):boolean {
 if(!handles(s))return false;
 if(s.phase!=='ready'||f.action!=='none'||f.state==='shield')return true;
 const e=liveAnchor(ctx,s);
 if(!e||e.phase==='spent'||e.ageMs+EPS>=e.lifeMs){ctx.remove(f,s);return true;}
 if(s.skillId==='aurora'&&s.channel==='down'){
  e.phase='spent';ray(ctx,f,s,e.x,e.y,'shatter',faceAngle(f.facing,0),T.aurora.shatterRange,T.aurora.shatterRadius,T.aurora.shatterDamage,T.aurora.shatterPower);ctx.remove(f,s);
 }else if(s.skillId==='cold_brew'&&s.channel==='down'){
  if(e.b2Mode==='wave')return true;detonate(ctx,f,e);ctx.remove(f,s);
 }else if(s.skillId==='recycler'){
  if(s.channel==='ultimate')hammer(ctx,f,e);
  else if(e.phase==='ready'){burst(ctx,f,e);ctx.remove(f,s);}
 }
 return true;
}
function landZone(ctx:Ctx,e:FormEntity):void {
 const p=supportBelow(ctx.h.platforms,e.x,e.y,160);
 e.vx=e.vy=0;e.ageMs=e.phaseMs=0;e.lifeMs=T.ice.zoneLifeMs;e.range=T.ice.zoneWidth;e.radius=T.ice.zoneWidth/2;e.phase='ready';
 e.b2Mode=p?'zone':'mist';if(p){e.y=p.y;anchor(e,p);}else{e.y+=16;e.platformId=null;e.vx=.3*e.facing;}
}
function wave(ctx:Ctx,f:Fighter,e:FormEntity):void {
 const distance=Math.min(T.ice.waveRange-(e.distance??0),Math.abs(e.vx)*ctx.h.stepMs/25),dx=distance*e.facing;
 const collision=terrainContact(ctx.h.platforms,e.x,e.y,dx,0,3,3,false),fraction=Math.min(1,collision.t);
 for(const v of enemies(ctx,f))if(segmentBox(e.x,e.y,dx*fraction,0,v.x-14-e.radius,v.y-40-e.radius,v.x+14+e.radius,v.y+e.radius)!==null){
  if(ctx.hit(f,e,'iceWave',v,T.ice.waveDamage,T.ice.wavePower,{soft:true,tag:'area',origin:{x:e.x,y:e.y}}))frost(ctx,f,v,e.castId);
 }
 e.x+=dx*fraction;e.distance=(e.distance??0)+distance*fraction;
 if(fraction<1-EPS||(e.distance??0)+EPS>=T.ice.waveRange)landZone(ctx,e);
}
function turret(ctx:Ctx,f:Fighter,e:FormEntity):void {
 if(e.phase==='flying'){
  const dt=ctx.h.stepMs/25,dx=e.vx*dt,dy=e.vy*dt+ctx.h.gravity*.5*dt*(dt+1);e.vy+=ctx.h.gravity*dt;
  const contact=terrainContact(ctx.h.platforms,e.x,e.y,dx,dy,10,10,true),fraction=Math.min(1,contact.t);e.x+=dx*fraction;e.y+=dy*fraction;
  if(contact.platform){
   if(contact.top){e.y=contact.platform.y;e.vx=e.vy=0;e.phase='ready';e.phaseMs=e.ageMs=0;anchor(e,contact.platform);}
   else {e.vx=0;e.vy=Math.max(0,e.vy);}
  }
  return;
 }
 if(e.b2Overheated)return;
 while(e.phaseMs+EPS>=T.recycler.turretIntervalMs){
  e.phaseMs-=T.recycler.turretIntervalMs;
  const target=enemies(ctx,f).filter(v=>Math.hypot(v.x-e.x,v.y-20-(e.y-16))<=T.recycler.turretRange&&visible(ctx.h.platforms,e.x,e.y-16,v.x,v.y-20)).sort((a,b)=>Math.hypot(a.x-e.x,a.y-e.y)-Math.hypot(b.x-e.x,b.y-e.y)||a.id-b.id)[0];
  if(target){e.facing=target.x<e.x?-1:1;fireShot(ctx,f,e,Math.atan2(target.y-20-(e.y-16),target.x-e.x)*180/Math.PI);}
 }
}
function shot(ctx:Ctx,f:Fighter,e:FormEntity):void {
 const dx=e.vx*ctx.h.stepMs/25,dy=e.vy*ctx.h.stepMs/25;
 const remaining=Math.max(0,e.range-(e.distance??0)),length=Math.hypot(dx,dy),limit=length>EPS?Math.min(1,remaining/length):1;
 let fraction=Math.min(limit,terrainContact(ctx.h.platforms,e.x,e.y,dx,dy,e.radius,e.radius,false).t),contact=fraction<limit;
 for(const v of enemies(ctx,f)){const t=segmentBox(e.x,e.y,dx,dy,v.x-14-e.radius,v.y-40-e.radius,v.x+14+e.radius,v.y+e.radius);if(t!==null&&t<=fraction){fraction=t;contact=true;}}
 for(const d of ctx.h.formEntities){const owner=ctx.h.fighters.find(v=>v.id===d.owner);if(d.hp<=0||d.phase==='spent'||!owner||!ctx.h.opponent(f,owner))continue;const t=segmentBox(e.x,e.y,dx,dy,d.x-d.radius-e.radius,d.y-d.radius-e.radius,d.x+d.radius+e.radius,d.y+d.radius+e.radius);if(t!==null&&t<=fraction){fraction=t;contact=true;}}
 e.x+=dx*fraction;e.y+=dy*fraction;e.distance=(e.distance??0)+length*fraction;
 if(contact){
  ctx.impact(f,'scrapSplash',e.x,e.y,T.recycler.shotSplash);
  for(const v of enemies(ctx,f))if(inCircle(e.x,e.y,T.recycler.shotSplash,v)&&visible(ctx.h.platforms,e.x,e.y,v.x,v.y-20))ctx.hit(f,e,'scrapShot:'+e.id,v,e.damage??T.recycler.shotDamage,e.power??T.recycler.shotPower,{tag:'projectile',origin:{x:e.x,y:e.y}});
  for(const d of ctx.h.formEntities){const owner=ctx.h.fighters.find(v=>v.id===d.owner);if(owner&&ctx.h.opponent(f,owner)&&Math.hypot(d.x-e.x,d.y-e.y)<=T.recycler.shotSplash+d.radius&&visible(ctx.h.platforms,e.x,e.y,d.x,d.y))damageEntity(d,'scrapShot:'+e.id,e.damage??T.recycler.shotDamage);}
 }
 if(contact||(e.distance??0)+EPS>=e.range)e.phase='spent';
}
function mech(ctx:Ctx,f:Fighter,e:FormEntity):void {
 if(e.ageMs+EPS>=e.lifeMs||(e.distance??0)+EPS>=e.range){hammer(ctx,f,e);return;}
 const amount=Math.min(e.range-(e.distance??0),T.recycler.mechSpeed*ctx.h.stepMs/1000),dx=amount*e.facing;
 const fraction=Math.min(1,terrainContact(ctx.h.platforms,e.x,e.y,dx,0,e.radius,e.radius,false).t);
 const before=e.x;e.x+=dx*fraction;e.distance=(e.distance??0)+amount*fraction;
 if(fraction<1-EPS||(e.distance??0)+EPS>=e.range){hammer(ctx,f,e);return;}
 for(const v of enemies(ctx,f)){
  const touches=segmentBox(before,e.y,dx*fraction,0,v.x-14-e.radius,v.y-40-e.radius,v.x+14+e.radius,v.y+e.radius)!==null;
  const last=e.b2Shovel?.[v.id],r=T.recycler;
  if(!touches||last&&ctx.h.timeMs+EPS<last.at+r.shovelIntervalMs||!visible(ctx.h.platforms,e.x,e.y,v.x,v.y-20))continue;
  const count=(last?.count??0)+1,canPush=!controlProtected(v)&&!v.formState?.root&&v.state!=='shield'&&v.state!=='dodge';
  (e.b2Shovel??={})[v.id]={at:ctx.h.timeMs,count};
  ctx.impact(f,'mechShovel',v.x,v.y-20,e.radius);
  if(ctx.hit(f,e,'mechShovel:'+count,v,last?r.shovelRepeatDamage:r.shovelDamage,0,{soft:true,tag:'area',origin:{x:e.x,y:e.y}})&&canPush){
   const push=r.shovelPush*e.facing;v.x+=push*bodySweep(ctx.h.platforms,v,push,0);
  }
 }
}
function iceberg(ctx:Ctx,f:Fighter,e:FormEntity):void {
 if(e.phase!=='warning'||e.phaseMs+EPS<T.ice.warningMs)return;
 e.phase='active';e.phaseMs=0;
 ctx.impact(f,'iceberg',e.x,e.y,e.range/2);
 for(const v of enemies(ctx,f)){
  const dx=Math.abs(v.x-e.x);
  if(dx>e.range/2+14||v.y<e.y-120||v.y-40>e.y+10)continue;
  const center=dx<=e.range/6+14,damage=(center?T.ice.centerDamage:T.ice.wingDamage)+(chilled(ctx,v)?T.ice.frostBonus:0);
  ctx.hit(f,e,'iceberg',v,damage,center?T.ice.centerPower:T.ice.wingPower,{final:true,tag:'area',angle:center?90:45*(v.x<e.x?-1:1),origin:{x:e.x,y:e.y-30}});
 }
 const s=f.formState?.ultimate;if(s?.anchorId===e.id)ctx.recover(f,s,T.ice.riseMs);
}
function entity(ctx:Ctx,f:Fighter,e:FormEntity):boolean {
 if(!['mirror','auroraRay','iceZone','iceberg','turret','mech','scrapShot'].includes(e.kind))return false;
 if(e.phase==='spent')return true;
 if(['mirror','turret','mech'].includes(e.kind)&&e.hp<=0){e.phase='spent';return true;}
 const b=ctx.h.bounds;
 if(e.x<b.left||e.x>b.right||e.y<b.top||e.y>b.bottom){e.phase='spent';return true;}
 // A living mech gets its terminal hammer before expiration; dismantling never does.
 if(e.kind==='mech'){mech(ctx,f,e);return true;}
 if(e.ageMs+EPS>=e.lifeMs){e.phase='spent';return true;}
 switch(e.kind){
  case 'auroraRay':{
   if(e.b2MirrorId!==undefined){const m=ctx.entity(e.b2MirrorId);if(!m||m.hp<=0||m.ageMs+EPS>=m.lifeMs){e.phase='spent';break;}}
   rayHit(ctx,f,e);break;
  }
  case 'iceZone':
   if(e.b2Mode==='wave')wave(ctx,f,e);
   else {
    if(e.b2Mode==='mist')e.x+=e.vx*ctx.h.stepMs/25;
    for(const v of enemies(ctx,f))if(insideZone(e,v)&&visible(ctx.h.platforms,e.x,e.y-12,v.x,v.y-20))frost(ctx,f,v,e.castId);
   }
   break;
  case 'iceberg':iceberg(ctx,f,e);break;
  case 'turret':turret(ctx,f,e);break;
  case 'scrapShot':shot(ctx,f,e);break;
 }
 return true;
}
export const b2 = {tick,reinput,entity,captureStart} satisfies BatchHooks & {captureStart:typeof captureStart};
