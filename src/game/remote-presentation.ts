import type {EngineSnapshot} from './engine';
import {interpolateRotation,updateRenderCopy,type ArenaPresentation} from './presentation';
import {STEP_MS,type Fighter,type StageId} from './model';
import {getStage,type StageDefinition} from './stage';
import stageData from './stage-data.json';

export interface RemoteHistory {
 readonly localSeat:number;
 readonly visualFrame:number;
 visualState(frame:number):EngineSnapshot|undefined;
}
const BUFFER_FRAMES=1;
const sameLife=(a:Fighter,b:Fighter)=>a.id===b.id&&a.deaths===b.deaths&&a.character===b.character&&a.form===b.form&&!(a.formState?.down?.phase==='return'&&b.formState?.down?.phase!=='return')&&(a.state==='spawn')===(b.state==='spawn')&&(a.state==='eliminated')===(b.state==='eliminated');
const continuousFighter=(a:Fighter,b:Fighter)=>sameLife(a,b)&&b.spawnMs<=a.spawnMs&&(b.voidMs??0)<=(a.voidMs??0)&&Math.hypot(b.x-a.x,b.y-a.y)<120;
type RemoteObject={id:number;owner?:number|null;x:number;y:number;ageMs:number;kind:string;rotation?:number;state?:string;phase?:string;heldBy?:number|null;charging?:boolean;exploded?:boolean;resolved?:boolean;platformId?:string|null};

function platformPoint(platform:StageDefinition['platforms'][number],frame:number,point:{x:number;y:number}){
 point.x=platform.x;point.y=platform.y;
 if(!platform.track)return;
 let sample=platform.track[0],next:readonly number[]|undefined;
 for(const candidate of platform.track){if(candidate[0]>frame){next=candidate;break;}sample=candidate;}
 point.x=sample[1];point.y=sample[2];
 if(next&&next[0]===sample[0]+1){const alpha=frame-sample[0];point.x+=(next[1]-sample[1])*alpha;point.y+=(next[2]-sample[2])*alpha;}
}

// Play validated relay inputs early; authoritative revisions repair the same history.
export class RemotePresentation {
 private source:RemoteHistory|null=null;
 private cursor:number|null=null;
 private bufferFrames=BUFFER_FRAMES;
 private readonly actors=new Map<number,Fighter>();
 private readonly projectileCopies=new Map<number,EngineSnapshot['projectiles'][number]>();
 private readonly fieldCopies=new Map<number,EngineSnapshot['specialFields'][number]>();
 private readonly attackCopies=new Map<number,EngineSnapshot['superAttacks'][number]>();
 private readonly effectCopies=new Map<number,EngineSnapshot['effects'][number]>();
 private readonly itemCopies=new Map<number,EngineSnapshot['items'][number]>();
 private readonly formCopies=new Map<number,EngineSnapshot['formEntities'][number]>();
 private readonly nextObjects=new Map<number,RemoteObject>();
 private readonly localIds=new Set<number>();
 private readonly activeIds=new Set<number>();
 private stage:StageId|undefined;
 private readonly platformOffsets=new Map<string,{x:number;y:number}>();
 private readonly oldPoint={x:0,y:0};
 private readonly newPoint={x:0,y:0};
 private readonly previousPose=new Map<number,{frame:number;fighter:Fighter}>();
 private readonly offsets=new Map<number,{x:number;y:number}>();
 public stalls=0;
 public resets=0;
 get diagnostics(){return {frame:this.cursor,latest:this.source?.visualFrame??0,bufferFrames:this.bufferFrames,stalls:this.stalls,resets:this.resets};}
 use(source:RemoteHistory){if(source!==this.source){this.source=source;this.cursor=null;this.bufferFrames=BUFFER_FRAMES;this.actors.clear();this.projectileCopies.clear();this.fieldCopies.clear();this.attackCopies.clear();this.effectCopies.clear();this.itemCopies.clear();this.formCopies.clear();this.previousPose.clear();this.offsets.clear();this.stalls=this.resets=0;}}
 private visualState(frame:number){const state=this.source?.visualState(frame);return state?.version===5?state:undefined;}
 private updatePlatforms(timeMs:number,localTimeMs:number,stage:StageId='rooftop'){
  const definition=getStage(stage);
  if(stage!==this.stage){this.stage=stage;this.platformOffsets.clear();for(const platform of definition.platforms)this.platformOffsets.set(platform.id,{x:0,y:0});}
  const frame=((timeMs*stageData.fps/1000)%definition.frameCount+definition.frameCount)%definition.frameCount+1;
  const localFrame=((localTimeMs*stageData.fps/1000)%definition.frameCount+definition.frameCount)%definition.frameCount+1;
  for(const platform of definition.platforms){
   const offset=this.platformOffsets.get(platform.id)!;
   if(!platform.track){offset.x=offset.y=0;continue;}
   platformPoint(platform,frame,this.oldPoint);platformPoint(platform,localFrame,this.newPoint);
   offset.x=this.newPoint.x-this.oldPoint.x;offset.y=this.newPoint.y-this.oldPoint.y;
  }
 }
 private owned<T extends RemoteObject>(target:T[],from:readonly T[],to:readonly T[],copies:Map<number,T>,alpha:number,localSeat:number,unowned=false){
  const remote=(obj:RemoteObject)=>obj.owner!==localSeat&&obj.heldBy!==localSeat&&(unowned||obj.owner!==undefined&&obj.owner!==null);
  this.nextObjects.clear();this.localIds.clear();this.activeIds.clear();
  for(const obj of to)this.nextObjects.set(obj.id,obj);
  let length=0;
  for(const obj of target)if(!remote(obj)){target[length++]=obj;this.localIds.add(obj.id);}
  for(const old of from){
   if(!remote(old)||this.localIds.has(old.id))continue;
   const next=this.nextObjects.get(old.id),existing=copies.get(old.id);
   const copy=existing?updateRenderCopy(existing,old):{...old};
   if(!existing)copies.set(old.id,copy);
   this.activeIds.add(old.id);
   const continuous=next&&next.owner===old.owner&&next.kind===old.kind&&next.phase===old.phase&&next.state===old.state&&next.heldBy===old.heldBy&&next.charging===old.charging&&next.exploded===old.exploded&&next.resolved===old.resolved&&next.ageMs>=old.ageMs&&Math.hypot(next.x-old.x,next.y-old.y)<120;
   if(continuous){
    copy.x+=(next.x-old.x)*alpha;copy.y+=(next.y-old.y)*alpha;copy.ageMs+=(next.ageMs-old.ageMs)*alpha;
    if(old.rotation!==undefined&&next.rotation!==undefined)copy.rotation=interpolateRotation(old.rotation,next.rotation,alpha);
   }
   if(copy.platformId&&(copy.heldBy===undefined||copy.state==='waiting'||copy.state==='attached')){
    const offset=this.platformOffsets.get(copy.platformId);if(offset){copy.x+=offset.x;copy.y+=offset.y;}
   }
   target[length++]=copy;
  }
  target.length=length;
  for(const id of copies.keys())if(!this.activeIds.has(id))copies.delete(id);
 }
 apply(view:ArenaPresentation,deltaMs:number,paused=false){
  const source=this.source;if(!source)return;
  // Establish actor identity before history buffering, including paused frames.
  for(let seat=0;seat<view.fighters.length;seat++){
   if(seat===source.localSeat)continue;
   const fighter=view.fighters[seat],existing=this.actors.get(fighter.id);
   if(existing){if(existing!==fighter)updateRenderCopy(existing,fighter);view.fighters[seat]=existing;}
   else{const copy={...fighter};this.actors.set(fighter.id,copy);view.fighters[seat]=copy;}
  }
  if(paused)return;
  const latest=source.visualFrame,target=Math.max(0,latest-this.bufferFrames);
  if(this.cursor===null){if(latest<BUFFER_FRAMES)return;this.cursor=this.visualState(target)?target:latest;}
  else {
   if(latest-this.cursor>12&&this.visualState(target)){this.cursor=target;this.previousPose.clear();this.offsets.clear();this.resets++;}
   const gap=latest-this.cursor;
   // A broad dead band prevents packet cadence from modulating walking speed.
   const rate=gap>this.bufferFrames+1?1.1:gap<this.bufferFrames?.95:1;
   const next=this.cursor+Math.max(0,Math.min(100,deltaMs))/STEP_MS*rate;
   if(next>latest+1e-6){this.stalls++;this.bufferFrames=2;}
   this.cursor=Math.min(latest,next);
  }
  let at=Math.floor(this.cursor),a=this.visualState(at);
  if(!a){at=this.visualState(target)?target:latest;this.cursor=at;a=this.visualState(at);this.resets++;}
  if(!a){this.cursor=null;this.previousPose.clear();this.offsets.clear();return;}
  const b=this.visualState(at+1)??a,alpha=this.cursor-at;
  this.updatePlatforms(a.timeMs+(b.timeMs-a.timeMs)*alpha,view.timeMs,a.config.stage);
  for(let seat=0;seat<view.fighters.length;seat++){
   if(seat===source.localSeat)continue;
   const old=a.fighters[seat],next=b.fighters[seat];if(!old||!next)continue;
   let copy=this.actors.get(old.id);if(!copy){copy={...old};this.actors.set(old.id,copy);}else updateRenderCopy(copy,old);
   view.fighters[seat]=copy;
   if(continuousFighter(old,next)){
    copy.x=old.x+(next.x-old.x)*alpha;copy.y=old.y+(next.y-old.y)*alpha;
    copy.spawnMs=old.spawnMs+(next.spawnMs-old.spawnMs)*alpha;
    if(old.voidMs!==undefined&&next.voidMs!==undefined)copy.voidMs=old.voidMs+(next.voidMs-old.voidMs)*alpha;
    if(old.action===next.action&&next.actionMs>=old.actionMs){copy.actionMs=old.actionMs+(next.actionMs-old.actionMs)*alpha;copy.actionFrame=old.actionFrame+(next.actionFrame-old.actionFrame)*alpha;}
   }
   const prior=this.previousPose.get(old.id);
   if(prior){
    const frame=Math.floor(prior.frame),first=this.visualState(frame)?.fighters[seat],last=this.visualState(frame+1)?.fighters[seat]??first,t=prior.frame-frame;
    if(first&&last&&sameLife(prior.fighter,first)&&sameLife(old,prior.fighter)&&Math.hypot(old.x-prior.fighter.x,old.y-prior.fighter.y)<120){
     const continuous=continuousFighter(first,last);
     const x=first.x+(continuous?(last.x-first.x)*t:0),y=first.y+(continuous?(last.y-first.y)*t:0),dx=prior.fighter.x-x,dy=prior.fighter.y-y;
     if(Math.hypot(dx,dy)>=120)this.offsets.delete(old.id);else if(dx||dy){const offset=this.offsets.get(old.id)??{x:0,y:0};offset.x+=dx;offset.y+=dy;this.offsets.set(old.id,offset);}
    }else this.offsets.delete(old.id);
   }
   if(prior){prior.frame=this.cursor;updateRenderCopy(prior.fighter,copy);}else this.previousPose.set(old.id,{frame:this.cursor,fighter:{...copy}});
   const offset=this.offsets.get(old.id);if(offset){const decay=Math.exp(-Math.max(0,deltaMs)/40);offset.x*=decay;offset.y*=decay;copy.x+=offset.x;copy.y+=offset.y;if(Math.hypot(offset.x,offset.y)<.05)this.offsets.delete(old.id);}
   // Keep a delayed grounded actor attached to the platform drawn at local time.
   if(copy.grounded&&copy.platformId){const offset=this.platformOffsets.get(copy.platformId);if(offset){copy.x+=offset.x;copy.y+=offset.y;}}
  }
  // Remote-owned missiles and casts share their owner's playback time.
  this.owned(view.projectiles,a.projectiles,b.projectiles,this.projectileCopies,alpha,source.localSeat);
  this.owned(view.formEntities,a.formEntities??[],b.formEntities??[],this.formCopies,alpha,source.localSeat);
  this.owned(view.specialFields,a.specialFields,b.specialFields,this.fieldCopies,alpha,source.localSeat);
  this.owned(view.superAttacks,a.superAttacks,b.superAttacks,this.attackCopies,alpha,source.localSeat);
  this.owned(view.effects,a.effects,b.effects,this.effectCopies,alpha,source.localSeat);
  this.owned(view.items,a.items,b.items,this.itemCopies,alpha,source.localSeat,true);
 }
}
