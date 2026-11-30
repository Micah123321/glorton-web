import {roninFollowTarget} from './batch-b1';
import {idleInput,type ControlInput,type Fighter} from './model';
import {FORM_TUNING as T} from './skill-definitions';
import type {FormHost} from './skill-runtime';
import {bodySweep,EPS,inCircle,supportBelow,visible} from './deployables';

const forms=new Set(['shadow_ronin','rocket_rider','storm_core','aurora','cold_brew','recycler']);
const command=(key:'down'|'ultimate'|'special'|'punch',dir:1|-1):ControlInput=>({
 ...idleInput(),left:dir<0,right:dir>0,punch:key==='punch',punchPressed:key==='punch',special:key!=='punch',specialPressed:key!=='punch',
 downModifier:key==='down',superPressed:key==='ultimate',superDirection:key==='ultimate'?dir:0,
});
const available=(h:FormHost,f:Fighter)=>!!f.form&&forms.has(f.form)&&f.stocks>0&&f.spawnMs<=0&&f.hitstopMs<=0&&f.stunMs<=0&&!f.formState?.root&&!h.frozen(f)&&!['down','grabbed','dodge','shield','spawn','eliminated'].includes(f.state);
const device=(h:FormHost,f:Fighter,id:number|null|undefined)=>h.formEntities.find(e=>e.owner===f.id&&e.id===id&&e.phase!=='spent'&&e.ageMs+EPS<e.lifeMs);
const sight=(h:FormHost,x:number,y:number,t:Fighter)=>visible(h.platforms,x,y,t.x,t.y-20);

export function batchBusyAI(h:FormHost,f:Fighter,target:Fighter):ControlInput|null {
 if(!available(h,f))return null;
 const down=f.formState?.down,ult=f.formState?.ultimate;
 if(f.form==='shadow_ronin'&&down?.phase==='stance'&&f.action==='downSpecial'&&h.eligible(f,target)){
  const dx=(target.x-f.x)*down.lockedFacing;
  if(dx>=0&&dx<=T.shadow.thrustRange&&Math.abs(target.y-f.y)<=35&&target.action==='none'&&sight(h,f.x,f.y-20,target))return command('down',down.lockedFacing);
 }
 if(f.form==='storm_core'&&down?.phase==='stance'){
  const e=device(h,f,down.anchorId);if(e?.kind==='beacon'&&e.beaconControlled){
   const dx=target.x-e.x,dy=target.y-20-e.y,margin=T.storm.beaconSpeed*h.stepMs/1000+2;
   if(Math.hypot(dx,dy)<=margin*2||e.ageMs>900)return command('down',target.x<f.x?-1:1);
   return {...idleInput(),left:dx< -margin,right:dx>margin,aimUp:dy< -margin,aimDown:dy>margin};
  }
 }
 if(f.form==='rocket_rider'&&(ult?.phase==='windup'||ult?.phase==='stance')){
  const distance=Math.max(1,Math.abs(target.x-f.x)), rise=f.y-target.y, speed=T.rocket.launchSpeed, g=h.gravity*1600;
  const disc=speed**4-g*(g*distance**2+2*rise*speed**2);
  const desired=Math.min(T.rocket.maxAngle,Math.max(T.rocket.minAngle,disc>=0?Math.atan2(g*distance**2+2*rise*speed**2,distance*(speed**2+Math.sqrt(disc)))*180/Math.PI:45));
  const diff=desired-(ult.aimAngle??T.rocket.defaultAngle),adjust=Math.abs(diff)>T.rocket.aimSpeed*h.stepMs/1000;
  return {...idleInput(),superHeld:adjust||ult.phase==='windup',aimUp:adjust&&diff>0,aimDown:adjust&&diff<0};
 }
 if(f.form==='rocket_rider'&&ult?.phase==='hold'&&f.action==='superSpecial'){
  const e=device(h,f,ult.anchorId);if(!e)return null;
  const ahead=70*e.facing;
  if(bodySweep(h.platforms,f,ahead,0)<1||e.x+ahead<h.bounds.left||e.x+ahead>h.bounds.right)return {...idleInput(),jump:true,jumpPressed:true};
  return idleInput();
 }
 return null;
}

export function batchAI(h:FormHost,f:Fighter,target:Fighter,defenseOnly:boolean,allowNewUltimate=true):ControlInput|null {
 if(!available(h,f)||f.action!=='none'||target.spawnMs>0||target.state==='grabbed'||!h.eligible(f,target))return null;
 const dx=target.x-f.x,dir=dx<0?-1:1,dist=Math.abs(dx),height=Math.abs(target.y-f.y),clear=sight(h,f.x,f.y-20,target);
 const down=f.formState?.down,ult=f.formState?.ultimate,d=device(h,f,down?.anchorId),u=device(h,f,ult?.anchorId);
 const canQ=!down&&f.downSpecialCooldownMs<=EPS,canR=allowNewUltimate&&!ult&&(f.superSpecialCooldownMs??0)<=EPS;
 const visibleQ=down?.phase==='ready'&&d&&sight(h,d.x,d.y-12,target);
 const q=()=>command('down',dir),r=()=>command('ultimate',dir);
 const melee=clear&&dist<=92&&height<=42&&['punch','runPunch','airPunch','uppercut'].includes(target.action);
 const shot=h.projectiles.find(p=>!p.downSpecial&&!p.rainSuper&&h.fighters.some(v=>v.id===p.owner&&h.opponent(f,v))&&Math.abs(p.y-f.y+20)<=36&&Math.abs(p.x-f.x)<=150&&(p.x-f.x)*p.vx<0&&visible(h.platforms,p.x,p.y,f.x,f.y-20));
 if(f.aiCooldownMs<=0&&(melee||shot)){
  if(f.form==='shadow_ronin'&&canQ)return command('down',shot?(shot.x<f.x?-1:1):dir);
  if(f.form==='rocket_rider'&&canQ&&supportBelow(h.platforms,f.x-dir*T.rocket.recoilX,f.y,140))return q();
  if(f.form==='storm_core'&&down?.phase==='ready'&&d&&Math.abs(d.x-target.x)>dist+50&&bodySweep(h.platforms,f,d.x-f.x,d.y-f.y+20)>=1-EPS)return q();
  if(f.form==='cold_brew'&&visibleQ&&d&&d.b2Mode!=='wave'&&Math.abs(target.x-d.x)<=d.range/2&&Math.abs(target.y-d.y)<=40)return q();
 }
 if(defenseOnly)return null;
 switch(f.form){
 case 'shadow_ronin':
  if(ult?.phase==='ready'&&ult.remainingUses>0&&(ult.windowEndMs??0)>h.timeMs){const v=roninFollowTarget(h,f);if(v&&v.state!=='shield')return command('ultimate',v.x<f.x?-1:1);}
  if(canR&&clear&&target.state!=='shield'&&dist<=T.shadow.firstRange&&height<=T.shadow.slashHalfHeight)return r();
  if(canQ&&clear&&dist<=T.shadow.thrustRange&&height<=35)return q();break;
 case 'rocket_rider':
  if(canR&&clear&&dist<=T.rocket.rideRange&&height<=T.rocket.verticalLimit&&bodySweep(h.platforms,f,dir*Math.min(75,dist),0)>=1-EPS)return {...r(),superHeld:true};
  if(canQ&&clear&&dist<=T.rocket.downRadius&&height<=45&&supportBelow(h.platforms,f.x-dir*T.rocket.recoilX,f.y,140))return q();
  break;
 case 'storm_core':
  if(visibleQ&&d&&inCircle(d.x,d.y,T.storm.warpRadius,target)&&dist>T.storm.warpRadius&&Math.hypot(d.x-f.x,d.y-f.y+20)<=T.storm.warpRange&&bodySweep(h.platforms,f,d.x-f.x,d.y-f.y+20)>=1-EPS)return q();
  if(canR&&dist<500&&height<160)return r();
  if(canQ&&clear&&height<=90&&dist<=T.storm.warpRange)return q();
  if(f.aiCooldownMs<=0&&visibleQ&&d&&(d.x-f.x)*dir>0&&Math.abs(d.y-f.y+20)<24&&inCircle(d.x,d.y,T.storm.pulseRadius,target))return command('special',dir);break;
 case 'aurora':
  if(visibleQ&&d&&(target.x-d.x)*dir>=0&&Math.abs(target.x-d.x)<=T.aurora.shatterRange&&Math.abs(target.y-20-d.y)<=T.aurora.shatterRadius&&!canR)return q();
  if(canQ&&clear&&height<95&&dist>T.aurora.mirrorOffset&&dist<T.aurora.fanRange)return q();
  if(canR&&clear&&dist<=T.aurora.mainRange&&height<=(d?T.aurora.absorbedRadius:T.aurora.mainRadius)+20)return r();
  if(f.aiCooldownMs<=0&&visibleQ&&d&&(d.x-f.x)*dir>0&&Math.abs(d.y-f.y+24)<24&&Math.hypot(target.x-d.x,target.y-20-d.y)<=T.aurora.relayRange)return command('special',dir);break;
 case 'cold_brew':
  if(canR&&h.fighters.some(v=>h.eligible(f,v)&&v.spawnMs<=0&&v.formState?.root?.owner===f.id&&v.formState.root.castId===v.formState.b2IceRootCast&&v.formState.root.untilMs>h.timeMs+EPS))return r();
  if(visibleQ&&d&&d.b2Mode!=='wave'&&Math.abs(target.x-d.x)<=d.range/2&&Math.abs(target.y-d.y)<=45)return q();
  if(f.aiCooldownMs<=0&&clear&&(target.formState?.b2Chill?.[f.id]?.untilMs??0)>h.timeMs&&dist<130&&height<=35)return command(dist<50?'punch':'special',dir);
  if(canQ&&clear&&dist<=T.ice.waveRange+T.ice.zoneWidth/2&&height<50)return q();
  // Preserve a reachable freeze setup; other attacks and movement may still use this frame.
  if(d?.b2Mode==='wave'&&clear&&Math.abs(target.x-(d.x+d.facing*(T.ice.waveRange-(d.distance??0))))<=T.ice.zoneWidth/2&&height<=45)break;
  if(canR&&Math.abs(dist-T.ice.mountainOffset)<=T.ice.mountainWidth/2&&target.y>=f.y-110&&target.y<=f.y+40)return r();break;
 case 'recycler':
  if(ult?.phase==='ready'&&u&&(u.ageMs>1000||u.hp<20)&&inCircle(u.x,u.y-10,T.recycler.hammerRadius,target)&&sight(h,u.x,u.y-10,target))return r();
  if(visibleQ&&d&&d.phase==='ready'&&(target.x-d.x)*d.facing>0&&Math.abs(target.x-d.x)<T.recycler.turretRange&&Math.abs(target.y-d.y)<35&&(d.lifeMs-d.ageMs<1800||Math.abs(target.x-d.x)<140))return q();
  if(canQ&&clear&&height<60&&dist<=T.recycler.turretRange+45&&supportBelow(h.platforms,f.x+dir*45,f.y,140))return q();
  if(canR&&clear&&dist<T.recycler.mechRange&&height<60)return r();break;
 }
 return null;
}
