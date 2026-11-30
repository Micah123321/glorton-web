import {CHARACTER, STEP_MS, idleInput, type ControlInput, type Fighter, type FormEntity, type Platform} from './model';
import {MOVEMENT_SPEED_SCALE, SUPER_SPECIALS, UPPER_ATTACKS, UPPER_MOTION} from './combat-rules';
import {B1_TUNING} from './batch-b1-tuning';
import type {StageBounds} from './stage';

export interface CpuCeilingContext {
 bounds:StageBounds;
 gravity:number;
 platforms:readonly Platform[];
 stepMs?:number;
 formEntities?:readonly FormEntity[];
}

const HALF=14, HEIGHT=40, MARGIN=12, EPS=1e-7;
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const gravity=(c:CpuCeilingContext)=>Math.max(.01,c.gravity);
// The engine integrates legacy explicit Euler motion, including fractional steps.
const rise=(v:number,g:number)=>v<0?v*v/(2*g)-v/2:0;
const locked=(f:Fighter)=>f.stocks<=0||f.spawnMs>0||f.hitstopMs>0||f.stunMs>0||!!f.formState?.root||['spawn','eliminated','grabbed','down'].includes(f.state);
const steerable=(f:Fighter)=>f.action==='none'||f.action==='airPunch'||f.action==='special';
const headroom=(f:Fighter,c:CpuCeilingContext)=>f.y-c.bounds.top-MARGIN;

function upperRise(f:Fighter,c:CpuCeilingContext):number {
 const g=gravity(c),dt=(c.stepMs??STEP_MS)/25,m=UPPER_MOTION[f.character];
 const frames=f.character==='strawberry'?UPPER_ATTACKS.strawberry.frames:CHARACTER[f.character].upFrames;
 const duration=(frames-1)*1000/30;
 let vy=f.vy,y=0,highest=0,fired=f.action==='upSpecial'&&f.fired;
 const start=f.action==='upSpecial'?f.actionMs:0;
 for(let ms=start;ms<duration-EPS;){
  ms+=dt*25;const frame=Math.min(frames,Math.floor((ms+EPS)/(1000/30))+1);
  let dy:number;
  if(frame<=m.dampingUntil){
   const decay=Math.pow(m.damping,dt),fixed=g/(1-m.damping);
   dy=m.damping*fixed*dt+m.damping*(vy-fixed)*(1-decay)/(1-m.damping);
   vy=fixed+(vy-fixed)*decay;
  }else{
   if(m.liftUntil===undefined||frame<=m.liftUntil)vy=m.speed;
   dy=vy*dt+g*.5*dt*(dt-1);vy=Math.min(6,vy+g*dt);
  }
  y+=dy;highest=Math.max(highest,-y);
  if(f.character==='peach'&&frame>14&&!fired){vy=-5;fired=true;}
 }
 return Math.max(highest,-y+rise(vy,g));
}

function rocketRise(angle:number,c:CpuCeilingContext):number {
 const r=B1_TUNING.rocket,vy=-r.launchSpeed*Math.sin(angle*Math.PI/180),g=gravity(c)*1600;
 const t=Math.min(-vy/g,r.rideMs/1000);
 return -(vy*t+g*t*t/2)+rise(r.exitVy,gravity(c));
}

function inputRise(f:Fighter,input:ControlInput,c:CpuCeilingContext):number {
 const g=gravity(c),ballistic=f.grounded?0:rise(f.vy,g);
 const special=input.special||input.specialPressed;
 const down=input.superDirection!==undefined?!!(input.downModifier??input.down):!!(input.downModifier||input.down);
 const direction=input.superDirection??Number(input.right)-Number(input.left);
 if(special){
  const ultimate=!!input.superPressed||!input.upModifier&&down&&direction!==0;
  if(ultimate&&(f.superSpecialCooldownMs??0)<=0){
   if(f.form==='rocket_rider')return rocketRise(input.aimUp?B1_TUNING.rocket.maxAngle:B1_TUNING.rocket.defaultAngle,c);
   if((!f.form||f.form==='classic')&&f.character==='coffee')return 100;
   return ballistic;
  }
  if(input.upModifier&&f.upSpecialReady)return upperRise(f,c);
  if(!input.upModifier&&down&&f.downSpecialCooldownMs<=0&&f.form==='rocket_rider'){
   return (f.grounded||!f.formState?.rocketLiftSpent?B1_TUNING.rocket.recoilY:0)+ballistic;
  }
  // A ready beacon can transport the body; its actual anchor is supplied by the engine.
  if(!input.upModifier&&down&&f.form==='storm_core'&&f.formState?.down?.phase==='ready'){
   const anchor=c.formEntities?.find(e=>e.id===f.formState?.down?.anchorId&&e.owner===f.id);
   return anchor?Math.max(ballistic,f.y-(anchor.y+20)):Infinity;
  }
  return ballistic;
 }
 let vy=f.vy;
 const jumping=(input.jump||input.jumpPressed)&&(!input.upModifier||input.punch)&&
  (f.grounded||f.jumpCount===1&&f.vy+EPS>=-3);
 // A ground uppercut does not jump. Air punches add lift even when carrying an item.
 if(jumping&&!(f.grounded&&input.punch))vy=-9;
 if(input.punch&&!f.grounded&&vy>-5)vy-=5;
 return f.grounded&&!jumping?0:rise(vy,g);
}

interface Landing {platform:Platform;direction:-1|0|1;time:number;}
function traceLanding(f:Fighter,c:CpuCeilingContext,target:Platform,fast:boolean,drop=false):Landing|null {
 const dt=(c.stepMs??STEP_MS)/25,g=gravity(c),speed=8*CHARACTER[f.character].speed*MOVEMENT_SPEED_SCALE;
 let x=f.x,y=f.y+(drop?2:0),vx=drop?0:f.vx,vy=drop?5:fast?8:f.vy;
 const inset=Math.min(HALF+8,target.width/2),lo=Math.max(target.x+inset,c.bounds.left+HALF),hi=Math.min(target.x+target.width-inset,c.bounds.right-HALF);
 if(lo>hi)return null;
 let firstDirection:-1|0|1=0;
 for(let ms=0;ms<3000;ms+=dt*25){
  const projected=x+vx*.7/.3;
  let dir:-1|0|1=projected<lo?1:projected>hi?-1:0;
  if(dir===-1&&vx>0&&x<hi||dir===1&&vx<0&&x>lo)dir=0;
  if(ms===0&&drop)dir=0;
  if(ms===0)firstDirection=dir;
  if(dir)vx=dir*speed;
  else {vx*=Math.pow(.7,dt);if(Math.abs(vx)<.5)vx=0;}
  const oldX=x,oldY=y;
  x+=vx*dt;
  if(fast&&!drop)vy=8;
  const fallingTime=vy<6?Math.min(dt,(6-vy)/g):0;
  y+=fallingTime?vy*fallingTime+g*.5*fallingTime*(fallingTime-1)+6*(dt-fallingTime):vy*dt;
  for(const p of c.platforms){
   if(!p.oneWay&&oldY>p.y+.01&&oldY-HEIGHT<p.y+p.height){
    if(x>oldX&&oldX+HALF<=p.x+.01&&x+HALF>p.x){x=p.x-HALF;vx=0;}
    if(x<oldX&&oldX-HALF>=p.x+p.width-.01&&x-HALF<p.x+p.width){x=p.x+p.width+HALF;vx=0;}
   }
  }
  let floor:Platform|undefined;
  for(const p of c.platforms){
   if(x+HALF<=p.x||x-HALF>=p.x+p.width)continue;
   if(p.oneWay&&ms<Math.max(drop?250:0,f.dropMs))continue;
   if(vy>=0&&oldY<=p.y+.15&&y>=p.y&&(!floor||p.y<floor.y))floor=p;
   if(!p.oneWay&&vy<0&&oldY-HEIGHT>=p.y+p.height-.01&&y-HEIGHT<p.y+p.height){y=p.y+p.height+HEIGHT;vy=0;}
  }
  if(floor)return floor.id===target.id&&x>=lo-HALF/2&&x<=hi+HALF/2?{platform:floor,direction:firstDirection,time:ms+dt*25}:null;
  if(x<c.bounds.left+HALF||x>c.bounds.right-HALF||y>c.bounds.bottom-HALF)return null;
  if(vy!==8)vy=Math.min(6,vy+g*dt);
 }
 return null;
}

function landing(f:Fighter,c:CpuCeilingContext,fast:boolean,drop=false):Landing|null {
 let best:Landing|null=null;
 for(const p of c.platforms){
  if(p.width<2*HALF||p.y>=c.bounds.bottom-HALF||p.y<c.bounds.top+MARGIN||drop&&p.id===f.platformId||p.y<f.y-rise(f.vy,gravity(c))-.15)continue;
  const result=traceLanding(f,c,p,fast,drop);
  if(result&&(!best||result.time<best.time))best=result;
 }
 return best;
}

function steer(input:ControlInput,direction:-1|0|1):ControlInput {
 return {...input,left:direction===-1,right:direction===1};
}

function riderEscape(f:Fighter,c:CpuCeilingContext):ControlInput|null {
 if(f.form!=='rocket_rider')return null;
 const s=f.formState?.ultimate;
 if(!s)return null;
 if(s.phase==='windup'||s.phase==='stance'){
  if(rocketRise(s.aimAngle??B1_TUNING.rocket.defaultAngle,c)<=headroom(f,c))return null;
  return {...idleInput(),superHeld:true,aimDown:true,aimUp:false};
 }
 if(s.phase!=='hold')return null;
 const e=c.formEntities?.find(e=>e.id===s.anchorId&&e.kind==='rideRocket'&&e.owner===f.id);
 if(!e)return null;
 const exit=rise(B1_TUNING.rocket.exitVy,gravity(c));
 if(rise(e.vy/40,gravity(c))+exit<=headroom(f,c))return null;
 // Jump is a real mount exit, with its authored -4 velocity; it is not a clamp.
 if(exit>headroom(f,c))return null;
 return {...idleInput(),jump:true,jumpPressed:true};
}

/** Optional before pursuit/items/form AI. No state, velocity, stun or armor is changed. */
export function cpuCeilingEscape(f:Fighter,c:CpuCeilingContext):ControlInput|null {
 if(locked(f))return null;
 const ride=riderEscape(f,c);if(ride)return ride;
 if(!steerable(f))return null;
 const space=headroom(f,c),g=gravity(c);
 if(space>Math.max(rise(-9,g),rise(f.vy,g)+36))return null;
 if(!f.grounded){
  const quick=landing(f,c,true),normal=landing(f,c,false),goal=quick??normal;
  if(!goal)return null;
  return {...steer(idleInput(),goal.direction),down:!!quick};
 }
 const support=c.platforms.find(p=>p.id===f.platformId);
 if(!support)return null;
 if(support.oneWay){
  const below=landing(f,c,false,true);
  if(below)return {...idleInput(),down:true};
 }
 // Solids need an actual walk-off with a lower reachable floor, not down-through.
 const speed=8*CHARACTER[f.character].speed*MOVEMENT_SPEED_SCALE;
 for(const direction of [-1,1] as const){
  const x=direction===-1?support.x-HALF-1:support.x+support.width+HALF+1;
  const edge={...f,x,y:support.y,grounded:false,vx:direction*speed,vy:0,platformId:null};
  if(c.platforms.some(p=>p.id!==support.id&&p.y>support.y+20&&traceLanding(edge,c,p,false)))return steer(idleInput(),direction);
 }
 return null;
}

/** Apply to every CPU result and again after bufferedControl, immediately before control. */
export function filterCpuCeilingInput(f:Fighter,input:ControlInput,c:CpuCeilingContext):ControlInput {
 if(locked(f))return input;
 const escape=cpuCeilingEscape(f,c);
 if(f.form==='rocket_rider'&&f.formState?.ultimate&&['windup','stance','hold'].includes(f.formState.ultimate.phase))return escape??input;
 let result={...input};
 if(escape){
  if(result.special||result.specialPressed){
   result.downModifier=input.superDirection!==undefined?!!(input.downModifier??input.down):!!(input.downModifier||input.down);
   result.superDirection=input.superDirection??(Number(input.right)-Number(input.left)) as -1|0|1;
  }
  result={...result,left:escape.left,right:escape.right,down:escape.down,jump:false,jumpPressed:false};
  // Dropping through a one-way floor and casting share a button priority in control().
  if(f.grounded&&escape.down)return escape;
 }
 if(f.action==='none'&&inputRise(f,result,c)>headroom(f,c)){
  if(result.jump||result.jumpPressed){result.jump=false;result.jumpPressed=false;}
  if((result.special||result.specialPressed)&&inputRise(f,result,c)>headroom(f,c)){
   result.special=false;result.specialPressed=false;result.superPressed=false;result.superHeld=false;
   result.upModifier=false;result.downModifier=false;result.superDirection=0;result.aimUp=false;
  }
  if((result.punch||result.punchPressed)&&inputRise(f,result,c)>headroom(f,c)){
   result.punch=false;result.punchPressed=false;result.upModifier=false;
  }
 }
 // Down has no landing guarantee in open air; on one-way ground it skips all ledges for 250ms.
 if(result.down&&!result.special&&!result.specialPressed){
  if(!f.grounded&&!landing(f,c,true))result.down=false;
  else if(f.grounded&&c.platforms.find(p=>p.id===f.platformId)?.oneWay&&!landing(f,c,false,true))result.down=false;
 }
 return result;
}
