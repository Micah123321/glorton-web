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
 const startX=x;let y=source.y,vy=kind==='jump'||kind==='doubleJump'?-9:kind==='drop'?5:0,vx=direction*speed,airborne=kind!=='walk',secondJumpUsed=false;
 if(kind==='drop')y+=2;
 for(let time=0;time<2500;time+=25){
  const oldX=x,oldY=y;
  if(kind==='doubleJump'&&!secondJumpUsed&&time>0&&vy>=-3){vy=-9;secondJumpUsed=true;}
  let steering:number=direction;
  if(landingTarget&&time>0){
   const margin=Math.min(HALF+8,landingTarget.width/2),left=landingTarget.x+margin,right=landingTarget.x+landingTarget.width-margin;
   const projected=x+vx*.7/.3;
   steering=projected>right?-1:projected<left?1:0;
   if(steering===-1&&vx>0&&x<right||steering===1&&vx<0&&x>left)steering=0;
  }
  vx=steering?steering*speed:landingTarget&&Math.abs(vx*.7)>=.5?vx*.7:0;
  x+=vx;y+=vy;
  for(const p of platforms){
   if(p.oneWay||oldY<=p.y+.01||oldY-HEIGHT>=p.y+p.height)continue;
   if(x>oldX&&oldX+HALF<=p.x+.01&&x+HALF>p.x){x=Math.min(x,p.x-HALF);vx=0;}
   else if(x<oldX&&oldX-HALF>=p.x+p.width-.01&&x-HALF<p.x+p.width){x=Math.max(x,p.x+p.width+HALF);vx=0;}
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
    if(x<stage.bounds.left+HALF||x>stage.bounds.right-HALF||y>stage.bounds.bottom-HEIGHT)return null;
    const left=Math.max(floor.x+MARGIN,stage.bounds.left+HALF),right=Math.min(floor.x+floor.width-MARGIN,stage.bounds.right-HALF);
    if(left>right)return null;
    const landingX=clamp(x,left,right);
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
 let left=source.x+MARGIN,right=source.x+source.width-MARGIN;
 // Clip the walkable interval instead of rejecting a retreat from wall contact.
 for(const p of platforms){
  if(p.oneWay||p.id===source.id||p.y>=source.y-.15||p.y+p.height<=source.y-HEIGHT)continue;
  if(fromX<=p.x+.01)right=Math.min(right,p.x-MARGIN);
  else if(fromX>=p.x+p.width-.01)left=Math.max(left,p.x+p.width+MARGIN);
  else return legs;
 }
 if(left>right)return legs;
 for(const direction of [-1,1] as const)for(const kind of ['walk','jump'] as const){
  const leg=traceLeg(source,direction===1?right:left,kind,direction,speed,platforms,stage);if(leg)legs.push(leg);
 }
 // A free-flight envelope bounds both height and range before collision traces.
 const arc=[0];let vy=-9,secondJumpUsed=false;
 for(let step=0;step<100;step++){
  if(step>0&&!secondJumpUsed&&vy>=-3){vy=-9;secondJumpUsed=true;}
  arc.push(arc[step]+vy);vy=Math.min(6,vy+(stage.gravity??.5));
 }
 for(const destination of platforms){
  if(destination.id===source.id||destination.width<2*MARGIN||legs.some(leg=>leg.to===destination.id))continue;
  const openGap=Math.max(destination.x-source.x-source.width,source.x-destination.x-destination.width);
  if(destination.y>=source.y-80&&openGap<=0)continue;
  const height=destination.y-source.y;let landingStep=0;
  for(let step=1;step<arc.length;step++)if(arc[step]>=arc[step-1]&&arc[step-1]<=height+.15&&arc[step]>=height)landingStep=step;
  const gap=Math.max(destination.x+MARGIN-right,left-(destination.x+destination.width-MARGIN),0);
  if(!landingStep||gap>speed*landingStep)continue;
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
 return legs.filter(leg=>!stage.hazards.some(h=>Math.max(fromX,leg.takeoffX)+HALF>h.x&&Math.min(fromX,leg.takeoffX)-HALF<h.x+h.width&&source.y>h.y&&source.y-HEIGHT<h.y+h.height));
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
