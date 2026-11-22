import type {StageId} from './model';
interface Matrix {sx:number;sy:number;r0:number;r1:number;tx:number;ty:number;}
interface Placement {frame:number;depth:number;id?:number;matrix?:Matrix;move:boolean;}
interface SceneFrame {file:string;width:number;height:number;ox:number;oy:number;}
interface StageData {frames:number;background:number;thumb:number;placements:Placement[];}
interface SceneData {symbols:Record<string,SceneFrame[]>;stages:Record<StageId,StageData>;}
interface Layer {id:number;matrix:Matrix;next?:Matrix;}
interface View {x:number;y:number;width:number;height:number;}
let data:SceneData|null=null,loading:Promise<void>|null=null;
const images=new Map<string,HTMLImageElement>(),imageLoads=new Map<string,Promise<void>>();
const compiled=new Map<StageId,readonly (readonly Layer[])[]>();
const stageLoads=new Map<StageId,Promise<void>>();
function loadImage(f:SceneFrame):Promise<void>{
 if(images.has(f.file))return Promise.resolve();const running=imageLoads.get(f.file);if(running)return running;
 const task=new Promise<void>((resolve,reject)=>{const image=new Image();image.onload=async()=>{try{await image.decode();images.set(f.file,image);resolve();}catch(e){reject(e);}};image.onerror=()=>reject(Error('Scene image '+f.file));image.src='/original/scenes/'+f.file;});
 imageLoads.set(f.file,task);return task;
}
// Resolve display-list updates once instead of replaying every tag on every render.
function compile(stage:StageId){
 if(compiled.has(stage))return;const s=data!.stages[stage],tracks=new Map<number,Placement[]>();
 for(const p of s.placements){let track=tracks.get(p.depth);if(!track){track=[];tracks.set(p.depth,track);}track.push(p);}
 const states=[...tracks].sort((a,b)=>a[0]-b[0]).map(([,track])=>({track,index:0,id:undefined as number|undefined,matrix:undefined as Matrix|undefined,frame:0}));
 const frames:Layer[][]=[];
 for(let frame=1;frame<=s.frames;frame++){
  const layers:Layer[]=[];
  for(const state of states){while(state.index<state.track.length&&state.track[state.index].frame<=frame){const p=state.track[state.index++];state.id=p.id??state.id;state.matrix=p.matrix??state.matrix;if(p.matrix)state.frame=p.frame;}
   if(!state.id||!state.matrix)continue;
   const next=state.track[state.index];layers.push({id:state.id,matrix:state.matrix,...(next?.matrix&&next.frame===frame+1&&state.frame===frame?{next:next.matrix}:{})});
  }frames.push(layers);
 }compiled.set(stage,frames);
}
async function loadData(){if(!loading)loading=(async()=>{const r=await fetch('/original/scenes.json');if(!r.ok)throw Error('Scene assets '+r.status);data=await r.json();})();return loading;}
export function loadOriginalScenes(stage:StageId='rooftop'):Promise<void>{
 const existing=stageLoads.get(stage);if(existing)return existing;
 const task=(async()=>{await loadData();compile(stage);const s=data!.stages[stage],ids=new Set([s.background,...s.placements.flatMap(p=>p.id?[p.id]:[])]);await Promise.all([...ids].flatMap(id=>(data!.symbols[id]??[]).map(loadImage)));})();stageLoads.set(stage,task);return task;
}
export function drawOriginalBackground(c:CanvasRenderingContext2D,stage:StageId,cam:{x:number;y:number;z:number},w:number,h:number){
 const s=data?.stages[stage],f=s&&data?.symbols[s.background]?.[0];if(!f)return false;const image=images.get(f.file);if(!image)return false;
 const left=cam.x-w/(2*cam.z),top=cam.y-h/(2*cam.z),scale=1+1/cam.z;
 c.save();c.translate(w/2,h/2);c.scale(cam.z,cam.z);c.translate(-cam.x,-cam.y);c.drawImage(image,left/2-f.ox*scale,top/2-f.oy*scale,f.width*scale,f.height*scale);c.restore();return true;
}
export function drawOriginalScene(c:CanvasRenderingContext2D,stage:StageId,time:number,view?:View){
 const s=data?.stages[stage],timeline=compiled.get(stage);if(!s||!timeline)return false;
 const progress=((time*30/1000)%s.frames+s.frames)%s.frames,index=Math.floor(progress),alpha=progress-index;
 for(const layer of timeline[index]){
  const frames=data!.symbols[layer.id];if(!frames?.length)continue;const f=frames[Math.floor(time*30/1000)%frames.length],image=images.get(f.file);if(!image)continue;
  const m=layer.matrix,n=layer.next,sx=n?m.sx+(n.sx-m.sx)*alpha:m.sx,sy=n?m.sy+(n.sy-m.sy)*alpha:m.sy,r0=n?m.r0+(n.r0-m.r0)*alpha:m.r0,r1=n?m.r1+(n.r1-m.r1)*alpha:m.r1,tx=n?m.tx+(n.tx-m.tx)*alpha:m.tx,ty=n?m.ty+(n.ty-m.ty)*alpha:m.ty;
  if(view){const cx=tx+(.5*f.width-f.ox)*sx+(.5*f.height-f.oy)*r0,cy=ty+(.5*f.width-f.ox)*r1+(.5*f.height-f.oy)*sy,rx=(Math.abs(sx)*f.width+Math.abs(r0)*f.height)/2,ry=(Math.abs(r1)*f.width+Math.abs(sy)*f.height)/2;
   if(cx+rx<view.x-8||cx-rx>view.x+view.width+8||cy+ry<view.y-8||cy-ry>view.y+view.height+8)continue;}
  c.save();c.transform(sx,r1,r0,sy,tx,ty);c.drawImage(image,-f.ox,-f.oy,f.width,f.height);c.restore();
 }return true;
}
