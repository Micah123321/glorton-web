import type {Platform, StageId} from './model';
import data from './stage-data.json';

export interface StageBounds {
 readonly left:number; readonly right:number; readonly top:number; readonly bottom:number;
}
export interface StageSpawn {readonly x:number;readonly y:number;}
interface StagePlatform {
 readonly id:string;readonly x:number;readonly y:number;readonly width:number;readonly height:number;
 readonly oneWay:boolean;readonly track?:readonly (readonly number[])[];
}
export interface StageDefinition {
 readonly name:string;
 readonly description:string;
 readonly symbolId:number;
 readonly frameCount:number;
 readonly gravity?:number;
 readonly bounds:StageBounds;
 readonly cameraBounds:StageBounds;
 readonly spawns:readonly StageSpawn[];
 readonly platforms:readonly StagePlatform[];
 readonly hazards:readonly {id:string;kind:'boom'|'wind';x:number;y:number;width:number;height:number}[];
}

// Static SWF evidence and exact authored samples live alongside the reproducible extractor.
export const STAGES:Readonly<Record<StageId,StageDefinition>> = data.stages as Readonly<Record<StageId,StageDefinition>>;
export function getStage(stage:StageId = 'rooftop'):StageDefinition {return STAGES[stage];}

export function platformsAt(timeMs:number,stage:StageId = 'rooftop'):Platform[] {
 const definition = getStage(stage);
 const frame = ((timeMs*data.fps/1000)%definition.frameCount+definition.frameCount)%definition.frameCount+1;
 return definition.platforms.map(platform=>{
  let {x,y} = platform;
  if(platform.track){
   let point = platform.track[0],next:readonly number[]|undefined;
   for(const sample of platform.track){
    if(sample[0]>frame){next=sample;break;}
    point=sample;
   }
   x=point[1];y=point[2];
   // A gap holds its last frame: do not interpolate the rooftop's offstage teleport.
   if(next&&next[0]===point[0]+1){
    const t=frame-point[0];
    x+=(next[1]-point[1])*t;y+=(next[2]-point[2])*t;
   }
  }
  return {id:platform.id,x,y,width:platform.width,height:platform.height,oneWay:platform.oneWay,dx:0,dy:0};
 });
}

// Preserve the original two-player rooftop entry point. All four slots are in STAGES.
export const SPAWNS=[{x:528.65,y:152.5},{x:585.3,y:152.5}] as const;
