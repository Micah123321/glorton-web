import type {StageId} from './model';
interface Matrix {sx:number;sy:number;r0:number;r1:number;tx:number;ty:number;}
interface Placement {frame:number;depth:number;id?:number;matrix?:Matrix;move:boolean;}
interface SceneFrame {file:string;width:number;height:number;ox:number;oy:number;pixelWidth?:number;pixelHeight?:number;opaque?:boolean;}
interface StageData {frames:number;background:number;thumb:number;placements:Placement[];}
interface ScrollLayer {id:number;matrix:Matrix;period:number;velocity:number;}
interface Composite {clip:View;layers:ScrollLayer[];}
interface SceneData {composites?:Record<string,Composite>;symbols:Record<string,SceneFrame[]>;stages:Record<StageId,StageData>;}
interface Layer {id:number;matrix:Matrix;next?:Matrix;}
interface View {x:number;y:number;width:number;height:number;}
type Surface=HTMLCanvasElement|OffscreenCanvas;
type ImageSource=HTMLImageElement|Surface;
interface Bake extends View {image:Surface;count:number;scale:number;}
interface ViewBake extends View {image:Surface|null;count:number;scale:number;stableSince:number;}
const staticCounts=new Map<StageId,number>(),viewBakes=new Map<StageId,ViewBake>();
let idleTimer:ReturnType<typeof setTimeout>|undefined;
let data:SceneData|null=null,loading:Promise<void>|null=null,generation=0,activeStage:StageId|undefined;
let controller:AbortController|null=null;
let backgroundScale=1,backgroundRequest=0,backgroundLoad:Promise<void>|null=null;
const imageLimits=new Map<string,number>(),sourceDimensions=new Map<string,number>(),scrollTextures=new Set<string>();
let patterns=new WeakMap<CanvasRenderingContext2D,Map<ImageSource,CanvasPattern>>();
const images=new Map<string,ImageSource>(),imageLoads=new Map<string,Promise<void>>(),pending=new Set<()=>void>();
const compiled=new Map<StageId,readonly (readonly Layer[])[]>(),stageLoads=new Map<StageId,Promise<void>>(),bakes=new Map<StageId,Bake>();
const cancelled=()=>new DOMException('Scene load released','AbortError');
const mod=(n:number,d:number)=>(n%d+d)%d;
function surface(w:number,h:number):Surface{
 const canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas');canvas.width=w;canvas.height=h;return canvas;
}
function dispose(image:ImageSource){if('src' in image){image.onload=null;image.onerror=null;image.src='';}else{image.width=0;image.height=0;}}
/** Invalidates in-flight decodes as well as all decoded and baked surfaces. */
export function releaseOriginalScenes(keepMetadata=false){
 clearTimeout(idleTimer);idleTimer=undefined;
 generation++;controller?.abort();controller=null;for(const cancel of [...pending])cancel();pending.clear();
 for(const image of images.values())dispose(image);for(const bake of bakes.values())dispose(bake.image);for(const bake of viewBakes.values())if(bake.image)dispose(bake.image);viewBakes.clear();staticCounts.clear();
 images.clear();patterns=new WeakMap();imageLimits.clear();sourceDimensions.clear();scrollTextures.clear();backgroundRequest++;backgroundLoad=null;imageLoads.clear();compiled.clear();stageLoads.clear();bakes.clear();if(!keepMetadata)data=null;loading=null;activeStage=undefined;
}
/** A single decoded scene may survive a short menu visit within a 32 MiB limit. */
export function suspendOriginalScenes(){
 if(pending.size||loading||backgroundLoad||originalSceneCacheStats().decodedBytes>32*1024*1024)releaseOriginalScenes(true);
 clearTimeout(idleTimer);idleTimer=setTimeout(()=>releaseOriginalScenes(),60000);
}
export function originalSceneCacheStats(){
 let imagePixels=0,bakedPixels=0;for(const image of images.values())imagePixels+=image.width*image.height;for(const bake of bakes.values())bakedPixels+=bake.image.width*bake.image.height;let viewportBakes=0;for(const bake of viewBakes.values())if(bake.image){bakedPixels+=bake.image.width*bake.image.height;viewportBakes++;}
 return {images:images.size,imageLoads:imageLoads.size,stages:compiled.size,stageLoads:stageLoads.size,bakes:bakes.size+viewportBakes,imagePixels,bakedPixels,decodedBytes:(imagePixels+bakedPixels)*4};
}
const imageLimit=(f:SceneFrame,limit:number)=>Math.min(limit,sourceDimensions.get(f.file)??Math.max(f.pixelWidth??Infinity,f.pixelHeight??Infinity));
function loadImage(f:SceneFrame,epoch:number,maxDimension=Infinity,current:()=>boolean=()=>true,request=0):Promise<void>{
 maxDimension=imageLimit(f,maxDimension);
 if(images.has(f.file)&&imageLimits.get(f.file)===maxDimension)return Promise.resolve();const key=f.file+':'+maxDimension+':'+request;const running=imageLoads.get(key);if(running)return running;
 const task=new Promise<void>((resolve,reject)=>{
  const image=new Image();let settled=false;
  const finish=(error?:unknown)=>{if(settled)return;settled=true;pending.delete(cancel);image.onload=null;image.onerror=null;if(error){image.src='';reject(error);}else resolve();};
  const cancel=()=>finish(cancelled());pending.add(cancel);
  image.onload=async()=>{try{
   await image.decode();if(epoch!==generation||settled)return finish(cancelled());
   if(!current()){dispose(image);finish();return;}
   sourceDimensions.set(f.file,Math.max(image.naturalWidth,image.naturalHeight));
   maxDimension=Math.min(maxDimension,sourceDimensions.get(f.file)!);
   const previous=images.get(f.file);
   const ratio=Math.min(1,maxDimension/Math.max(image.naturalWidth,image.naturalHeight));
   if(ratio<1){const resized=surface(Math.max(1,Math.ceil(image.naturalWidth*ratio)),Math.max(1,Math.ceil(image.naturalHeight*ratio)));const c=resized.getContext('2d') as CanvasRenderingContext2D|null;if(!c)throw Error('Scene resize context');c.imageSmoothingQuality='high';c.drawImage(image,0,0,resized.width,resized.height);images.set(f.file,resized);image.src='';}
   else images.set(f.file,image);imageLimits.set(f.file,maxDimension);if(previous)dispose(previous);finish();
  }catch(error){finish(error);}};
  image.onerror=()=>finish(Error('Scene image '+f.file));image.src='/original/scenes/'+f.file;
 });
 imageLoads.set(key,task);void task.then(()=>{if(imageLoads.get(key)===task)imageLoads.delete(key);},()=>{if(imageLoads.get(key)===task)imageLoads.delete(key);});return task;
}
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
function bounds(f:SceneFrame,m:Matrix):View{
 const cx=f.width/2-f.ox,cy=f.height/2-f.oy,hx=(Math.abs(m.sx)*f.width+Math.abs(m.r0)*f.height)/2,hy=(Math.abs(m.r1)*f.width+Math.abs(m.sy)*f.height)/2;
 return {x:m.tx+cx*m.sx+cy*m.r0-hx,y:m.ty+cx*m.r1+cy*m.sy-hy,width:hx*2,height:hy*2};
}
function bakeStatic(stage:StageId){
 const timeline=compiled.get(stage)!;let count=0;
 for(const layer of timeline[0]){
  const frames=data!.symbols[layer.id];
  if(data!.composites?.[layer.id]||(frames?.length??0)>1||timeline.some(frame=>{const other=frame[count];return !other||other.id!==layer.id||other.next||JSON.stringify(other.matrix)!==JSON.stringify(layer.matrix);}))break;
  count++;
 }
 staticCounts.set(stage,count);if(count<2)return;
 const layers=timeline[0].slice(0,count).filter(layer=>data!.symbols[layer.id]?.length);if(layers.length<2)return;let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity,scale=1;
 for(const layer of layers){const f=data!.symbols[layer.id][0],image=images.get(f.file)!;const b=bounds(f,layer.matrix),m=layer.matrix;
  x=Math.min(x,b.x);y=Math.min(y,b.y);right=Math.max(right,b.x+b.width);bottom=Math.max(bottom,b.y+b.height);
  // Smallest singular value preserves both source axes even for skewed transforms.
  const sum=m.sx*m.sx+m.sy*m.sy+m.r0*m.r0+m.r1*m.r1,det=m.sx*m.sy-m.r0*m.r1;
  const min=Math.sqrt(Math.max(0,(sum-Math.sqrt(Math.max(0,sum*sum-4*det*det)))/2));if(min<1e-6)return;
  scale=Math.max(scale,Math.max(image.width/f.width,image.height/f.height)/min);
 }
 // Rooftop buildings use density 2; tiny scaled vents must not inflate the whole bake.
 if(stage==='rooftop')scale=Math.min(scale,2);
 x=Math.floor(x*scale)/scale;y=Math.floor(y*scale)/scale;const width=Math.ceil((right-x)*scale),height=Math.ceil((bottom-y)*scale);
 // A bake may add at most 16 MiB and never more pixels than the sources it replaces.
 const sources=new Set(layers.map(layer=>images.get(data!.symbols[layer.id][0].file)!));
 const sourcePixels=[...sources].reduce((n,image)=>n+image.width*image.height,0);
 if(width*height>Math.min(4*1024*1024,sourcePixels)||width>8192||height>8192)return;
 const image=surface(width,height),c=image.getContext('2d') as CanvasRenderingContext2D|null;if(!c){dispose(image);return;}
 c.scale(scale,scale);c.translate(-x,-y);
 for(const layer of layers){const f=data!.symbols[layer.id][0],m=layer.matrix;c.save();c.transform(m.sx,m.r1,m.r0,m.sy,m.tx,m.ty);c.drawImage(images.get(f.file)!,-f.ox,-f.oy,f.width,f.height);c.restore();}
 bakes.set(stage,{image,x,y,width:width/scale,height:height/scale,count,scale});
 const retained=new Set([...(data!.symbols[data!.stages[stage].background]??[]).map(f=>f.file),...timeline.flatMap(frame=>frame.slice(count).flatMap(layer=>(data!.symbols[layer.id]??[]).map(f=>f.file)))]);
 for(const layer of layers){const file=data!.symbols[layer.id][0].file;if(!retained.has(file)){const old=images.get(file);if(old)dispose(old);images.delete(file);}}
}
function loadData(epoch:number):Promise<void>{
 if(loading)return loading;controller=new AbortController();
 const task=(async()=>{const response=await fetch('/original/scenes.json',{signal:controller!.signal});if(!response.ok)throw Error('Scene assets '+response.status);const value=await response.json() as SceneData;if(epoch!==generation)throw cancelled();data=value;})();
 loading=task;void task.then(()=>{if(loading===task)loading=null;},()=>{if(loading===task)loading=null;});return task;
}
function prepareScrollTextures(stage:StageId){
 const seen=new Set<string>();
 for(const placement of data!.stages[stage].placements)for(const layer of data!.composites?.[placement.id??0]?.layers??[]){
  if(!layer.period)continue;const f=data!.symbols[layer.id][0],image=images.get(f.file);if(!image||seen.has(f.file)||scrollTextures.has(f.file))continue;seen.add(f.file);
  const tile=surface(Math.ceil(layer.period*image.width/f.width),image.height),c=tile.getContext('2d') as CanvasRenderingContext2D|null;
  if(!c){dispose(tile);throw Error('Scene tile context');}
  // Cut across the middle of the duplicated contour, avoiding the finite SVG's antialiased outer edges.
  c.imageSmoothingQuality='high';c.drawImage(image,(f.ox+layer.period/2)/f.width*image.width,0,layer.period/f.width*image.width,image.height,0,0,tile.width,tile.height);
  images.set(f.file,tile);scrollTextures.add(f.file);dispose(image);
 }
}
const normalizeScale=(value:number)=>2**Math.ceil(Math.log2(Math.max(.5,Math.min(4,Number.isFinite(value)?value:1))));
function backgroundLimit(stage:StageId){return stage==='space'?1024*backgroundScale:Infinity;}
/** Reloads only background pixels. The visible image survives until a replacement decodes. */
export function ensureOriginalSceneResolution(stage:StageId,backingScale:number):Promise<void>{
 const scale=normalizeScale(backingScale);
 if(activeStage!==stage||!stageLoads.has(stage))return loadOriginalScenes(stage,scale);
 if(stage!=='space')return stageLoads.get(stage)!;
 const backgrounds=data?.symbols[data.stages[stage].background];
 if(scale===backgroundScale||backgrounds?.every(f=>imageLimit(f,1024*scale)===imageLimit(f,1024*backgroundScale)))return backgroundLoad??stageLoads.get(stage)!;
 backgroundScale=scale;const request=++backgroundRequest,epoch=generation;
 const task=(async()=>{await stageLoads.get(stage);if(epoch!==generation)throw cancelled();
  if(request!==backgroundRequest)return;
  const frames=data!.symbols[data!.stages[stage].background]??[];
  await Promise.all(frames.map(f=>loadImage(f,epoch,backgroundLimit(stage),()=>request===backgroundRequest,request)));
 })();backgroundLoad=task;void task.then(()=>{if(backgroundLoad===task)backgroundLoad=null;},()=>{if(backgroundLoad===task){backgroundLoad=null;backgroundScale=NaN;}});return task;
}
/** Preload defaults to 1; the scene passes canvas.width / 600 when a backing store exists. */
export function loadOriginalScenes(stage:StageId='rooftop',resolution=1):Promise<void>{
 clearTimeout(idleTimer);idleTimer=undefined;
 if(activeStage&&activeStage!==stage)releaseOriginalScenes(true);activeStage=stage;
 const existing=stageLoads.get(stage);if(existing){const epoch=generation;return ensureOriginalSceneResolution(stage,resolution).catch(async error=>{await existing;if(epoch!==generation||!data?.symbols[data.stages[stage].background]?.every(f=>images.has(f.file)))throw error;});}
 backgroundScale=normalizeScale(resolution);const epoch=generation;
 const task=(async()=>{if(!data)await loadData(epoch);if(epoch!==generation)throw cancelled();compile(stage);
  const s=data!.stages[stage],ids=new Set([s.background,...s.placements.flatMap(p=>p.id?[p.id]:[])]);
  for(const id of ids)for(const layer of data!.composites?.[id]?.layers??[])ids.add(layer.id);
  await Promise.all([...ids].flatMap(id=>(data!.symbols[id]??[]).map(f=>loadImage(f,epoch,id===s.background?backgroundLimit(stage):Infinity))));
  if(epoch!==generation)throw cancelled();prepareScrollTextures(stage);bakeStatic(stage);
 })();stageLoads.set(stage,task);void task.catch(()=>{if(stageLoads.get(stage)===task)stageLoads.delete(stage);});return task;
}
export function drawOriginalBackground(c:CanvasRenderingContext2D,stage:StageId,cam:{x:number;y:number;z:number},w:number,h:number){
 const s=data?.stages[stage],f=s&&data?.symbols[s.background]?.[0],image=f&&images.get(f.file);
 c.save();c.fillStyle='#c9faff';
 if(!f||!image||cam.z<=0){c.fillRect(0,0,w,h);c.restore();return false;}
 const scale=cam.z+1,dx=w/4-cam.x*cam.z/2-f.ox*scale,dy=h/4-cam.y*cam.z/2-f.oy*scale,dw=f.width*scale,dh=f.height*scale;
 const left=Math.max(0,dx),top=Math.max(0,dy),right=Math.min(w,dx+dw),bottom=Math.min(h,dy+dh);
 if(right<=left||bottom<=top){c.fillRect(0,0,w,h);c.restore();return true;}
 if(!f.opaque)c.fillRect(0,0,w,h);
 else {if(top>0)c.fillRect(0,0,w,top);if(bottom<h)c.fillRect(0,bottom,w,h-bottom);if(left>0)c.fillRect(0,top,left,bottom-top);if(right<w)c.fillRect(right,top,w-right,bottom-top);}
 c.drawImage(image,(left-dx)/dw*image.width,(top-dy)/dh*image.height,(right-left)/dw*image.width,(bottom-top)/dh*image.height,left,top,right-left,bottom-top);c.restore();return true;
}
function outside(f:SceneFrame,sx:number,sy:number,r0:number,r1:number,tx:number,ty:number,view:View){
 const cx=f.width/2-f.ox,cy=f.height/2-f.oy,x=tx+cx*sx+cy*r0,y=ty+cx*r1+cy*sy;
 const hx=(Math.abs(sx)*f.width+Math.abs(r0)*f.height)/2,hy=(Math.abs(r1)*f.width+Math.abs(sy)*f.height)/2;
 return x+hx<view.x-8||x-hx>view.x+view.width+8||y+hy<view.y-8||y-hy>view.y+view.height+8;
}
function drawComposite(c:CanvasRenderingContext2D,composite:Composite,time:number){
 const clip=composite.clip;c.save();c.beginPath();c.rect(clip.x,clip.y,clip.width,clip.height);c.clip();
 for(let i=0;i<composite.layers.length;i++){
  const layer=composite.layers[i],f=data!.symbols[layer.id]?.[0],image=f&&images.get(f.file);if(!f||!image)continue;
  const m=layer.matrix;
  if(!layer.period){c.drawImage(image,m.tx-f.ox,m.ty-f.oy,f.width,f.height);continue;}
  // A repeating pattern samples across fractional tile edges without drawImage gaps.
  let cache=patterns.get(c);if(!cache){cache=new Map();patterns.set(c,cache);}
  let pattern=cache.get(image);if(!pattern){const value=c.createPattern(image,'repeat-x');if(!value)continue;pattern=value;cache.set(image,pattern);}
  const period=layer.period,phase=mod(m.tx+period/2+time*30/1000*layer.velocity,period),scaleX=period/image.width,scaleY=f.height/image.height;
  c.save();c.translate(phase,m.ty-f.oy);c.scale(scaleX,scaleY);c.fillStyle=pattern;
  c.fillRect((clip.x-phase)/scaleX,0,clip.width/scaleX,image.height);c.restore();
 }c.restore();
}
// Large sparse scenes cache only the stationary viewport, at its actual display density.
// Moving cameras draw sources directly; the cache never exceeds 16 MiB.
function viewportBake(stage:StageId,view:View|undefined,scale:number):Bake|undefined {
 const count=staticCounts.get(stage)??0;if(!view||count<8||!Number.isFinite(scale)||scale<=0)return;
 const width=Math.ceil(view.width*scale),height=Math.ceil(view.height*scale);
 let cache=viewBakes.get(stage);
 if(width*height>4*1024*1024||width<1||height<1||width>8192||height>8192){if(cache?.image)dispose(cache.image);viewBakes.delete(stage);return;}
 const now=performance.now();
 if(!cache){viewBakes.set(stage,{...view,scale,count,image:null,stableSince:now});return;}
 if(cache.x!==view.x||cache.y!==view.y||cache.width!==view.width||cache.height!==view.height||cache.scale!==scale){if(cache.image)dispose(cache.image);cache.image=null;cache.x=view.x;cache.y=view.y;cache.width=view.width;cache.height=view.height;cache.scale=scale;cache.stableSince=now;return;}
 if(!cache.image){
  if(now-cache.stableSince<120)return;
  const image=surface(width,height),context=image.getContext('2d') as CanvasRenderingContext2D|null;if(!context){dispose(image);return;}
  context.imageSmoothingQuality='high';context.scale(scale,scale);context.translate(-view.x,-view.y);
  const layers=compiled.get(stage)![0];
  for(let i=0;i<count;i++){const layer=layers[i],f=data!.symbols[layer.id]?.[0],source=f&&images.get(f.file);if(!source)continue;const m=layer.matrix;
   if(outside(f,m.sx,m.sy,m.r0,m.r1,m.tx,m.ty,view))continue;
   context.save();context.transform(m.sx,m.r1,m.r0,m.sy,m.tx,m.ty);context.drawImage(source,-f.ox,-f.oy,f.width,f.height);context.restore();
  }cache.image=image;
 }
 return cache as Bake;
}
export function drawOriginalScene(c:CanvasRenderingContext2D,stage:StageId,time:number,view?:View,backingScale=1){
 const s=data?.stages[stage],timeline=compiled.get(stage);if(!s||!timeline)return false;
 const progress=mod(time*30/1000,s.frames),index=Math.floor(progress),alpha=progress-index,bake=bakes.get(stage)??viewportBake(stage,view,backingScale),layers=timeline[index];
 if(bake)c.drawImage(bake.image,bake.x,bake.y,bake.image.width/bake.scale,bake.image.height/bake.scale);
 for(let i=bake?.count??0;i<layers.length;i++){
  const layer=layers[i],m=layer.matrix,n=layer.next,sx=n?m.sx+(n.sx-m.sx)*alpha:m.sx,sy=n?m.sy+(n.sy-m.sy)*alpha:m.sy,r0=n?m.r0+(n.r0-m.r0)*alpha:m.r0,r1=n?m.r1+(n.r1-m.r1)*alpha:m.r1,tx=n?m.tx+(n.tx-m.tx)*alpha:m.tx,ty=n?m.ty+(n.ty-m.ty)*alpha:m.ty;
  const composite=data!.composites?.[layer.id];
  if(composite){c.save();c.transform(sx,r1,r0,sy,tx,ty);drawComposite(c,composite,time);c.restore();continue;}
  const frames=data!.symbols[layer.id];if(!frames?.length)continue;const f=frames[mod(Math.floor(time*30/1000),frames.length)],image=images.get(f.file);if(!image)continue;
  if(view&&outside(f,sx,sy,r0,r1,tx,ty,view))continue;
  c.save();c.transform(sx,r1,r0,sy,tx,ty);c.drawImage(image,-f.ox,-f.oy,f.width,f.height);c.restore();
 }return true;
}