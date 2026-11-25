import {CHARACTER,type Fighter,type Platform} from './model';
import {MOVEMENT_SPEED_SCALE} from './combat-rules';
import type {StageDefinition} from './stage';

const HALF=14,HEIGHT=40,MARGIN=17;
export interface PlatformLeg {
 from:string;to:string;kind:'walk'|'jump'|'doubleJump'|'drop';takeoffX:number;landingX:number;direction:-1|0|1;durationMs:number;
}
export interface NavigationRoute {leg:PlatformLeg;startedMs:number;launched:boolean;secondJumpUsed?:boolean;departing?:boolean;targetId:number;targetPlatformId:string|null;takeoffOffset:number;landingOffset:number;}
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));

// Use the same body, capped fall speed and axis-separated solid collision as the engine.
function traceLeg(source:Platform,x:number,kind:PlatformLeg['kind'],direction:-1|0|1,speed:number,platforms:readonly Platform[],stage:StageDefinition,landingTarget?:Platform):PlatformLeg|null {
 const startX=x;let y=source.y,vy=kind==='jump'||kind==='doubleJump'?-9:kind==='drop'?5:0,airborne=kind!=='walk',secondJumpUsed=false;
 if(kind==='drop')y+=2;
 for(let time=0;time<2500;time+=25){
  const oldX=x,oldY=y;
  if(kind==='doubleJump'&&!secondJumpUsed&&time>0&&vy>=-3){vy=-9;secondJumpUsed=true;}
  const steering=landingTarget?(x<landingTarget.x+MARGIN?1:x>landingTarget.x+landingTarget.width-MARGIN?-1:0):direction;
  x+=steering*speed;y+=vy;
  for(const p of platforms){
   if(p.oneWay||oldY<=p.y+.01||oldY-HEIGHT>=p.y+p.height)continue;
   if(x>oldX&&oldX+HALF<=p.x+.01&&x+HALF>p.x)x=Math.min(x,p.x-HALF);
   else if(x<oldX&&oldX-HALF>=p.x+p.width-.01&&x-HALF<p.x+p.width)x=Math.max(x,p.x+p.width+HALF);
  }
  let floor:Platform|undefined;
  for(const p of platforms){
   if(x+HALF<=p.x||x-HALF>=p.x+p.width||kind==='drop'&&p.oneWay&&time<250)continue;
   if(vy>=0&&oldY<=p.y+.15&&y>=p.y&&(!floor||p.y<floor.y))floor=p;
   if(!p.oneWay&&vy<0&&oldY-HEIGHT>=p.y+p.height-.01&&y-HEIGHT<p.y+p.height){y=Math.max(y,p.y+p.height+HEIGHT);vy=0;}
  }
  if(floor){
   y=floor.y;
   if(floor.id!==source.id){
    if(floor.width<2*MARGIN)return null;
    const landingX=clamp(x,floor.x+MARGIN,floor.x+floor.width-MARGIN);
    if(stage.hazards.some(h=>x+HALF>h.x&&x-HALF<h.x+h.width&&y>h.y&&y-HEIGHT<h.y+h.height))return null;
    return {from:source.id,to:floor.id,kind,takeoffX:startX,landingX,direction,durationMs:time+25};
   }
   if(airborne)return null;
   vy=0;
  }else{airborne=true;vy=Math.min(6,vy+(stage.gravity??.5));}
  if(x<stage.bounds.left+HALF||x>stage.bounds.right-HALF||y>stage.bounds.bottom-HEIGHT)return null;
  if(stage.hazards.some(h=>x+HALF>h.x&&x-HALF<h.x+h.width&&y>h.y&&y-HEIGHT<h.y+h.height))return null;
 }
 return null;
}

function outgoing(source:Platform,fromX:number,targetX:number,speed:number,platforms:readonly Platform[],stage:StageDefinition):PlatformLeg[]{
 const legs:PlatformLeg[]=[];
 if(source.width<2*MARGIN)return legs;
 const left=source.x+MARGIN,right=source.x+source.width-MARGIN;
 for(const direction of [-1,1] as const)for(const kind of ['walk','jump'] as const){
  const leg=traceLeg(source,direction===1?right:left,kind,direction,speed,platforms,stage);if(leg)legs.push(leg);
 }
 const maxClimb=175*.5/(stage.gravity??.5);
 for(const destination of platforms)if(destination.y<source.y-80&&destination.y>=source.y-maxClimb){
  const positions=new Set([clamp(fromX,left,right),clamp(targetX,left,right),left,right]);
  for(const x of positions){
   const direction=destination.x+destination.width/2<x?-1:1;
   const leg=traceLeg(source,x,'doubleJump',direction,speed,platforms,stage,destination);
   if(leg&&leg.to===destination.id)legs.push(leg);
  }
 }
 if(source.oneWay){
  const positions=new Set([clamp(fromX,left,right),clamp(targetX,left,right),(left+right)/2]);
  for(const p of platforms)if(p.y>source.y+10){const lo=Math.max(left,p.x+MARGIN),hi=Math.min(right,p.x+p.width-MARGIN);if(lo<=hi)positions.add(clamp(targetX,lo,hi));}
  for(const x of positions){const leg=traceLeg(source,x,'drop',0,speed,platforms,stage);if(leg)legs.push(leg);}
 }
 // The launch point is useful only when the fighter can walk there from its arrival.
 return legs.filter(leg=>!platforms.some(p=>!p.oneWay&&p.id!==source.id&&p.y<source.y-.15&&p.y+p.height>source.y-HEIGHT&&Math.max(fromX,leg.takeoffX)+HALF>p.x&&Math.min(fromX,leg.takeoffX)-HALF<p.x+p.width));
}

export function planPlatformRoute(fighter:Readonly<Fighter>,target:Readonly<Fighter>,platforms:readonly Platform[],stage:StageDefinition):PlatformLeg|null {
 const source=platforms.find(p=>p.id===fighter.platformId),destination=platforms.find(p=>p.id===target.platformId);
 if(!source||!destination||source.id===destination.id||!fighter.grounded||!target.grounded)return null;
 const speed=8*CHARACTER[fighter.character].speed*MOVEMENT_SPEED_SCALE;
 const costs=new Map<string,number>([[source.id,0]]),positions=new Map<string,number>([[source.id,fighter.x]]),first=new Map<string,PlatformLeg>();
 const remaining=new Set(platforms.filter(p=>p.width>=2*MARGIN).map(p=>p.id));
 while(remaining.size){
  let id:string|undefined,best=Infinity;
  for(const candidate of remaining){const cost=costs.get(candidate)??Infinity;if(cost<best){best=cost;id=candidate;}}
  if(!id)break;
  if(id===destination.id)return first.get(id)??null;
  remaining.delete(id);
  const p=platforms.find(p=>p.id===id)!,x=positions.get(id)!;
  for(const leg of outgoing(p,x,target.x,speed,platforms,stage)){
   if(!remaining.has(leg.to))continue;
   const cost=best+Math.abs(leg.takeoffX-x)/speed*25+leg.durationMs+(leg.kind==='doubleJump'?140:leg.kind==='jump'?80:0);
   if(cost>=(costs.get(leg.to)??Infinity))continue;
   costs.set(leg.to,cost);positions.set(leg.to,leg.landingX);first.set(leg.to,first.get(id)??leg);
  }
 }
 return null;
}
