import { CHARACTER, idleInput, STEP_MS, type ControlInput, type Fighter, type FormEntity, type Platform } from './model';
import { HIT_REACTION, MOVEMENT_SPEED_SCALE } from './combat-rules';
import { FORM_SKILLS } from './skill-definitions';
import type { StageBounds, StageDefinition } from './stage';

type Side = -1 | 1;
export interface LandingPlan {
  launchedAtMs:number; threatId:number; side:Side; targetX:number; platformId:string;
}
export interface LandingContext {
  platforms:readonly Platform[]; bounds:StageBounds; hazards:StageDefinition['hazards'];
  gravity:number; timeMs:number; entities:readonly FormEntity[];
  // A real launch, not a jump or an arbitrary hit. Clear on touchdown/stock loss.
  launchedAtMs:number|undefined; stepMs?:number; launchSpeed?:number; diOffset?:number;
  moveScale?:number; controlLocked?:boolean;
}
interface Result {input:ControlInput|null; plan:LandingPlan|undefined;}
const HALF=14, HEIGHT=40, MARGIN=22;
type Rect={x:number;y:number;width:number;height:number};
const overlaps=(left:number,right:number,top:number,bottom:number,p:Rect)=>
  right>p.x && left<p.x+p.width && bottom>p.y && top<p.y+p.height;
const inside=(left:number,right:number,top:number,bottom:number,b:StageBounds)=>
  left>=b.left && right<=b.right && top>=b.top && bottom<=b.bottom;
const buttons=(dir:number):ControlInput=>({...idleInput(),left:dir<0,right:dir>0});
const airSpeed=(f:Fighter,c:LandingContext)=>8*CHARACTER[f.character].speed*MOVEMENT_SPEED_SCALE*(c.moveScale??1);

// Run the same one-sided controller in the forecast and on the actual tick.
// Releasing the direction brakes without steering back across the attacker.
function steer(x:number,vx:number,goal:number,side:Side){
  return (goal-x)*side>Math.max(1,vx*side*.7/.3)?side:0;
}
function trace(f:Fighter,c:LandingContext,side:Side,goal:number){
  const tick=c.stepMs??STEP_MS,dt=tick/25,g=c.gravity;
  const speed=airSpeed(f,c);
  const limit=Math.min(HIT_REACTION.diMaxSpeed,(c.launchSpeed??Math.abs(f.vx))*HIT_REACTION.diFraction);
  const drag=.7**dt,diEase=1-.8**dt,airDecay=HIT_REACTION.airDecay**dt;
  let x=f.x,y=f.y,vx=f.vx,vy=f.vy,offset=c.diOffset??0,first=0;
  for(let i=0;i<150;i++){
    const oldX=x,oldY=y,elapsed=(i+1)*tick;
    const dir=steer(x,vx,goal,side);if(!i)first=dir;
    if(f.stunMs>elapsed){
      const next=offset+(dir*limit-offset)*diEase;
      vx=(vx-offset)*airDecay+next;offset=next;x+=vx*dt;
    }else if(dir){vx=dir*speed;x+=vx*dt;}
    else {const prev=vx;vx*=drag;if(Math.abs(vx)<.5)vx=0;else x+=prev*.7*(1-drag)/.3;}
    const accel=dt!==1&&vy<6?Math.min(dt,(6-vy)/g):0;
    y+=accel?vy*accel+.5*g*accel*(accel-1)+6*(dt-accel):vy*dt;
    let floor:Platform|undefined;
    for(const p of c.platforms){
      if(!p.oneWay && oldY>p.y+.01 && oldY-HEIGHT<p.y+p.height &&
        (oldX+HALF<=p.x+.01 && x+HALF>p.x || oldX-HALF>=p.x+p.width-.01 && x-HALF<p.x+p.width))return null;
      if(x+HALF<=p.x || x-HALF>=p.x+p.width)continue;
      if(!p.oneWay && vy<0 && oldY-HEIGHT>=p.y+p.height-.01 && y-HEIGHT<p.y+p.height)return null;
      if(vy>=0 && (!p.oneWay || f.dropMs<=elapsed) && oldY<=p.y+.15 && y>=p.y && (!floor||p.y<floor.y))floor=p;
    }
    if(floor)y=floor.y;
    const l=Math.min(oldX,x)-HALF,r=Math.max(oldX,x)+HALF,t=Math.min(oldY,y)-HEIGHT,b=Math.max(oldY,y);
    if(!inside(l,r,t,b,c.bounds)||c.hazards.some(h=>overlaps(l,r,t,b+1,h)))return null;
    if(floor){
      if(floor.dx||floor.dy||x<floor.x+MARGIN||x>floor.x+floor.width-MARGIN)return null;
      return {x,floor,first};
    }
    if(vy!==8)vy=Math.min(6,vy+g*dt);
  }
  return null;
}

// The down skill zeroes vx, caps fall speed during windup/dash, then recovers.
// Require a single supporting deck under the entire swept body, not just the endpoint.
function espresso(f:Fighter,threat:Fighter,c:LandingContext,side:Side){
  if(f.form!=='double_espresso'||f.stunMs>0||f.downSpecialCooldownMs>0||f.formState?.down||f.formState?.ultimate||f.vy<0)return null;
  const end=f.x+side*FORM_SKILLS.double_espresso.dashRange;
  if((end-threat.x)*side<85 || Math.abs(f.x-threat.x)>45)return null;
  const l=Math.min(f.x,end)-MARGIN,r=Math.max(f.x,end)+MARGIN,t=f.y-HEIGHT;
  const floor=c.platforms.find(p=>!p.dx&&!p.dy&&(!p.oneWay||f.dropMs<=0)&&p.x<=l&&p.x+p.width>=r&&p.y>=f.y&&p.y-f.y<=125);
  if(!floor||!inside(l,r,t,floor.y,c.bounds)||c.platforms.some(p=>p!==floor&&overlaps(l,r,t,floor.y,p))||
     c.hazards.some(h=>overlaps(l,r,t,floor.y+1,h)))return null;
  // Decline non-steerable travel around hostile deployables, even on a clear deck.
  if(c.entities.some(e=>e.owner!==f.id&&e.phase!=='spent'))return null;
  const input=buttons(side);input.special=input.specialPressed=input.downModifier=true;input.superDirection=0;
  return {input,goal:end,floor};
}

export function cpuLandingEvasion(f:Fighter,threat:Fighter,c:LandingContext,plan?:LandingPlan):Result {
  const launched=c.launchedAtMs,none:Result={input:null,plan:undefined};
  if(launched===undefined||!Number.isFinite(launched)||launched>c.timeMs||f.grounded||f.stocks<=0||f.spawnMs>0||
     threat.stocks<=0||threat.spawnMs>0||threat.id===f.id||c.gravity<=0||!(c.stepMs===undefined||c.stepMs>0))return none;
  if(plan&&(plan.launchedAtMs!==launched||plan.threatId!==threat.id))plan=undefined;
  if(f.hitstopMs>0||c.controlLocked||f.action!=='none'||f.formState?.root||f.formState?.displacement||
     !['air','hurt','thrown'].includes(f.state)||f.stunMs>0&&f.state!=='thrown')return {input:null,plan};
  const dy=threat.y-f.y,dx=f.x-threat.x;
  const jumpChase=dy>=-16&&(threat.vy<0||threat.action==='uppercut'||threat.action==='airPunch');
  // Once a safe landing is chosen, the pursuer jumping past it is no reason to reverse.
  // The trajectory below still has to reach the same platform on every tick.
  if(!plan&&((!threat.grounded&&!jumpChase)||dy< -16||dy>340||Math.abs(dx)>85))return none;
  // Start steering early enough to clear the uppercut column by the apex at this form's air speed.
  const leadVy=c.gravity*(42+HALF)/Math.max(1,airSpeed(f,c));
  if(f.stunMs<=0&&f.vy< -leadVy)return none;
  // At equal horizontal positions, the uppercut reaches less far behind its owner.
  const preferred:Side=plan?.side??(Math.abs(dx)>12?(dx>0?1:-1):Math.abs(f.vx)>1?(f.vx>0?1:-1):threat.facing===1?-1:1);
  // At most two directions and three target distances. Keep the side and target
  // across ticks; if that side loses support, hand control back to recovery.
  let best=none, clearance=0;
  for(const side of (plan?[preferred]:[preferred,-preferred as Side])){
    const dash=espresso(f,threat,c,side);
    if(dash)return {input:dash.input,plan:{launchedAtMs:launched,threatId:threat.id,side,targetX:dash.goal,platformId:dash.floor.id}};
    for(const distance of [112,68,34]){
      const goal=plan?.targetX??(threat.x+distance*side),landing=trace(f,c,side,goal);
      if(landing&&(landing.x-threat.x)*side>Math.max(0,Math.min(24,dx*side-2))&&(!plan||landing.floor.id===plan.platformId)){
        const gap=(landing.x-threat.x)*side;
        if(gap>clearance+.01){
          clearance=gap;
          best={input:buttons(landing.first),plan:{launchedAtMs:launched,threatId:threat.id,side,targetX:goal,platformId:landing.floor.id}};
          if(plan||gap>=85)return best;
        }
      }
      if(plan)break;
    }
  }
  return best;
}
