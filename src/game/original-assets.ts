import type {CharacterId,Fighter} from './model';
import {actionSpeed,SUPER_SPECIALS} from './combat-rules';
interface Frame {file:string;x:number;y:number;w:number;h:number;width:number;height:number;ox:number;oy:number;}
interface Matrix {sx:number;sy:number;r0:number;r1:number;tx:number;ty:number;}
interface Hand {mine:Matrix;grenade:Matrix;}
interface Clip {id:number;matrix:Matrix;frames:number;hands?:(Hand|null)[];}
interface Atlas {sprites:Record<string,Frame[]>;characters:Record<string,{pose:number;actions:Record<string,Clip>}>;exports:Record<string,number>;}
interface Texture {source:HTMLImageElement|ImageBitmap;used:number;}
interface PreviousFrame {frame:Frame;texture:Texture;matrix:Matrix;hand:Hand|null|undefined;character:CharacterId;skin:string;}
let atlas:Atlas|null=null,pending:Promise<void>|null=null,metadataController:AbortController|null=null;
let generation=0,selection=0,decoded=false,tick=0;
let activeLoad:{key:string;task:Promise<void>}|null=null;
const images=new Map<string,Texture>(),textureLoads=new Map<string,Promise<void>>(),textureCancels=new Map<string,()=>void>();
let pinnedTextures=new Set<string>();
let textureMisses=0,textureDecodes=0;
let idleBudget=0,idleTimer:ReturnType<typeof setTimeout>|undefined;
const textureBytes=(texture:Texture)=>texture.source.width*texture.source.height*4;
const skinNames=['red','blue','green','orange'];
const starColors=['#ffde19','#00f5ff','#ff5ec5'];
const commonSymbols=['BoomStar','BoomWave','BoomMatter','PunchDamage','PlayerDeath','Spawn1','Shield','Puff','MineVisible','GrenadeVisible','ItemIndicator'];
const projectileSymbols:Partial<Record<CharacterId,string[]>>={peach:['Bullet','Rocket'],trash:['Garbage'],default:['EnergyBall'],coffee:['Poop'],aubergine:['Pencil']};
let animationClock=new WeakMap<Readonly<Fighter>,{state:string;started:number;hitAtMs?:number}>();
let lastFrame=new WeakMap<Readonly<Fighter>,PreviousFrame>();
const cancelled=()=>new DOMException('Original asset request superseded','AbortError');
function closeTexture(texture:Texture){if('close' in texture.source)texture.source.close();else texture.source.src='';}
function trimTextures(){
 const spare=[...images].filter(([file])=>!pinnedTextures.has(file)).sort((a,b)=>a[1].used-b[1].used);
 let bytes=spare.reduce((n,[,texture])=>n+textureBytes(texture),0);
 for(const [file,texture] of spare){if(bytes<=idleBudget)break;bytes-=textureBytes(texture);closeTexture(texture);images.delete(file);}
}
async function loadTexture(file:string,epoch=generation):Promise<void>{
 if(images.has(file))return;
 const running=textureLoads.get(file);if(running)return running;
 let cancel:()=>void=()=>{};
 const task=new Promise<void>((resolve,reject)=>{
  const image=new Image();let settled=false;
  const fail=(error:unknown)=>{if(settled)return;settled=true;image.onload=null;image.onerror=null;reject(error);};
  cancel=()=>{fail(cancelled());image.src='';};
  image.onload=async()=>{let source:HTMLImageElement|ImageBitmap=image;try{
   await image.decode();if(settled||epoch!==generation)throw cancelled();
   if(typeof createImageBitmap==='function')try{source=await createImageBitmap(image);}catch{if(settled||epoch!==generation)throw cancelled();}
   if(source!==image)image.src='';
   if(settled||epoch!==generation||!pinnedTextures.has(file)){closeTexture({source,used:0});throw cancelled();}
   images.set(file,{source,used:++tick});textureDecodes++;trimTextures();settled=true;image.onload=null;image.onerror=null;resolve();
  }catch(error){fail(error);}};
  image.onerror=()=>fail(Error('Original texture '+file));
  image.src='/original/'+file;
 });
 textureLoads.set(file,task);textureCancels.set(file,cancel);
 try{await task;}finally{if(textureLoads.get(file)===task){textureLoads.delete(file);textureCancels.delete(file);}}
}
async function loadMetadata():Promise<void>{
 if(atlas)return;
 if(!pending){const epoch=generation,controller=new AbortController();metadataController=controller;
  const task=(async()=>{const response=await fetch('/original/atlas.json',{signal:controller.signal});if(!response.ok)throw Error('Original atlas '+response.status);const data:Atlas=await response.json();if(epoch!==generation)throw cancelled();atlas=data;})();
  pending=task;try{await task;}finally{if(pending===task){pending=null;metadataController=null;}}
 }else await pending;
}
export function loadOriginalAssets(fighters:readonly Pick<Fighter,'character'|'skin'>[]=[],allCharacters=false,starItems=false):Promise<void>{
 clearTimeout(idleTimer);idleTimer=undefined;
 const roster=fighters.map((f,index)=>({character:f.character,skin:f.skin??skinNames[('id' in f&&typeof f.id==='number'?f.id:index)%4]}));
 const key=JSON.stringify([allCharacters,starItems,roster.map(f=>[f.character,f.skin]).sort()]);
 if(activeLoad?.key===key)return activeLoad.task;
 const task=prepareOriginalAssets(roster,allCharacters,starItems);activeLoad={key,task};
 void task.catch(()=>{if(activeLoad?.task===task)activeLoad=null;});return task;
}
async function prepareOriginalAssets(fighters:readonly Pick<Fighter,'character'|'skin'>[],allCharacters:boolean,starItems:boolean):Promise<void>{
 const request=++selection,epoch=generation;decoded=false;
 await loadMetadata();if(epoch!==generation||request!==selection)throw cancelled();
 const files=new Set<string>(),data=atlas!;
 const include=(id:number,skin='red')=>{for(const frame of data.sprites[skin+':'+id]??data.sprites['red:'+id]??[])files.add(frame.file);};
 for(const name of commonSymbols)include(data.exports[name]);
 if(starItems)include(data.exports.Star);
 const characters=allCharacters?Object.keys(data.characters) as CharacterId[]:[...new Set(fighters.map(f=>f.character))];
 for(const character of characters){
  for(const name of projectileSymbols[character]??[])include(data.exports[name]);
  const skins=allCharacters?new Set(fighters.length?fighters.map(f=>f.skin??'red'):['red']):new Set(fighters.filter(f=>f.character===character).map(f=>f.skin??'red'));
  for(const skin of skins){for(const clip of Object.values(data.characters[character].actions))include(clip.id,skin);for(const name of ['Shield','Spawn1'])include(data.exports[name],skin);if(character==='peach')include(data.exports.PeachUpperFired,skin);}
 }
 pinnedTextures=files;for(const file of files){const texture=images.get(file);if(texture)texture.used=++tick;}for(const [file,cancel] of textureCancels)if(!files.has(file)){cancel();textureCancels.delete(file);textureLoads.delete(file);}trimTextures();
 const queue=[...files];let next=0;
 await Promise.all(Array.from({length:Math.min(3,queue.length)},async()=>{while(next<queue.length){if(epoch!==generation||request!==selection)throw cancelled();await loadTexture(queue[next++],epoch);}}));
 if(epoch!==generation||request!==selection)throw cancelled();decoded=true;
}
/** Retain a bounded recent set while menus are open; active match textures stay pinned. */
export function suspendOriginalAssets():void {
 generation++;selection++;decoded=false;activeLoad=null;metadataController?.abort();metadataController=null;pending=null;
 for(const cancel of textureCancels.values())cancel();textureCancels.clear();textureLoads.clear();
 pinnedTextures.clear();idleBudget=32*1024*1024;trimTextures();
 lastFrame=new WeakMap();animationClock=new WeakMap();animationResults=new WeakMap();fighterBounds=new WeakMap();fighterBodyBounds=new WeakMap();
 clearTimeout(idleTimer);idleTimer=setTimeout(()=>releaseOriginalAssets(),60000);
}
export function releaseOriginalAssets():void {
 clearTimeout(idleTimer);idleTimer=undefined;idleBudget=0;
 generation++;selection++;decoded=false;activeLoad=null;metadataController?.abort();metadataController=null;pending=null;atlas=null;
 for(const cancel of textureCancels.values())cancel();textureCancels.clear();textureLoads.clear();
 for(const texture of images.values())closeTexture(texture);images.clear();pinnedTextures.clear();
 lastFrame=new WeakMap();animationClock=new WeakMap();animationResults=new WeakMap();fighterBounds=new WeakMap();fighterBodyBounds=new WeakMap();
}
// Compatibility query: decode readiness belongs to the resource set, not a drawing context.
export function warmOriginalAssets(_context?:CanvasRenderingContext2D):boolean {return decoded;}
function selectedFrame(id:number,skin:string,frame:number):Frame|undefined {
 const frames=atlas?.sprites[skin+':'+id]??atlas?.sprites['red:'+id];
 return frames?.[Math.max(0,Math.min(frames.length-1,Math.floor(frame)))];
}
export function originalFrameCount(id:number,skin='red'):number{return (atlas?.sprites[skin+':'+id]??atlas?.sprites['red:'+id])?.length??0;}
function paintFrame(c:CanvasRenderingContext2D,f:Frame,image:HTMLImageElement|ImageBitmap){c.drawImage(image,f.x,f.y,f.w,f.h,-f.ox,-f.oy,f.width,f.height);}
function requestTexture(file:string){if(!pinnedTextures.has(file))return;void loadTexture(file).catch(error=>{if(error?.name!=='AbortError')console.error(error);});}
export function drawOriginal(c:CanvasRenderingContext2D,id:number,skin='red',frame=0):boolean {
 const f=selectedFrame(id,skin,frame);if(!f)return false;
 const texture=images.get(f.file);
 if(!texture){textureMisses++;requestTexture(f.file);return false;}
 if(!pinnedTextures.has(f.file))texture.used=++tick;paintFrame(c,f,texture.source);return true;
}
export function drawOriginalAtWidth(c:CanvasRenderingContext2D,id:number,width:number,frame=0,skin='red'):boolean {
 const first=selectedFrame(id,skin,0);if(!first||first.width<=0)return false;
 c.save();const scale=width/first.width;c.scale(scale,scale);const ok=drawOriginal(c,id,skin,frame);c.restore();return ok;
}
const loops=new Set(['stil','run','falling','ko']);
// Some original special clips bake in their own projectile. Hold the release pose
// before that projectile appears, and let the world-space effect own its trajectory.
function superPose(f:Readonly<Fighter>){
 const ms=Math.max(0,f.actionMs);
 switch(f.character){
  case 'strawberry':return ms<150?'specialGround':'punchUp';
  case 'default':return 'punchRun';
  case 'coffee':return ms>=SUPER_SPECIALS.coffee.windupMs?'specialAir':'specialUp';
  default:return 'specialGround';
 }
}
function superPoseFrame(f:Readonly<Fighter>){
 const ms=Math.max(0,f.actionMs);
 switch(f.character){
  case 'strawberry':return ms<150?Math.min(6,2+ms/32):Math.min(7,(ms-150)/32);
  case 'peach':return Math.min(7,1+ms/32);
  case 'default':return Math.min(6,2+ms/30);
  case 'trash':return Math.min(8,2+Math.max(0,ms-SUPER_SPECIALS.trash.windupMs)/35);
  case 'coffee':return ms>=SUPER_SPECIALS.coffee.windupMs?6:Math.min(7,ms/30);
  case 'aubergine':return Math.min(8,1+ms/30);
 }
}
const actionAnimations:Record<string,string>={punch:'punchGround',runPunch:'punchRun',airPunch:'punchAir',uppercut:'punchUp',upSpecial:'specialUp',downSpecial:'crouch',backThrow:'specialBackThrow',getup:'koAttack',dodge:'dodge'};
const stateAnimations:Record<string,string>={idle:'stil',run:'run',crouch:'crouch',hurt:'takingHit',thrown:'thrown',down:'ko',spawn:'stil',grabbed:'grab',shield:'stil',dodge:'dodge'};
function animationOf(f:Readonly<Fighter>):string {
 if((f.electricMs??0)>0)return 'electrocuted';
 if(f.action==='none'&&f.hitstopMs>0&&(f.state==='thrown'||f.state==='hurt'))return 'takingHit';
 if(f.action==='superSpecial')return superPose(f);
 if(f.action!=='none')return f.action==='special'?(f.grounded?'specialGround':'specialAir'):actionAnimations[f.action]??'stil';
 return f.state==='air'?(f.vy<0?(f.jumpCount>1?'jump2':'jump1'):'falling'):stateAnimations[f.state]??'stil';
}
let animationResults=new WeakMap<Readonly<Fighter>,{state:string;frame:number;facing:number}>();
export function originalFighterAnimation(f:Readonly<Fighter>,timeMs:number){
 const state=animationOf(f),reaction=state==='takingHit'||state==='electrocuted';
 let clock=animationClock.get(f);
 if(!clock||clock.state!==state||clock.started>timeMs||(reaction&&clock.hitAtMs!==f.hitAtMs)){
  clock={state,started:reaction&&f.hitAtMs!==undefined?Math.min(f.hitAtMs,timeMs):timeMs,hitAtMs:f.hitAtMs};animationClock.set(f,clock);
 }
 // Hit poses use the impact clock; an interrupted attack must not drive their timeline.
 const elapsedMs=reaction?timeMs-clock.started:f.action!=='none'?f.actionMs*actionSpeed(f.action):timeMs-clock.started;
 const facing=f.state==='thrown'&&Math.abs(f.vx)>1e-7?(f.vx>0?-1:1):f.facing;
 const rawFrame=f.action==='superSpecial'&&!reaction?superPoseFrame(f):Math.max(0,elapsedMs)/(1000/30),nearest=Math.round(rawFrame);
 // Subtracting fractional simulation times can leave a frame boundary just below its integer.
 const frame=Math.abs(rawFrame-nearest)<1e-7?nearest:rawFrame;
 let result=animationResults.get(f);if(!result){result={state,frame,facing};animationResults.set(f,result);}else{result.state=state;result.frame=frame;result.facing=facing;}return result;
}
export function drawOriginalFighter(c:CanvasRenderingContext2D,f:Readonly<Fighter>,timeMs:number):boolean {
 const char=atlas?.characters[f.character];if(!char)return false;
 const animation=originalFighterAnimation(f,timeMs),state=animation.state,clip=char.actions[state]??char.actions.stil;
 let frame=animation.frame;
 if(loops.has(state))frame%=clip.frames;
 const skin=f.skin??skinNames[f.id%4];
 const sprite=f.character==='peach'&&f.action==='upSpecial'&&f.fired?(atlas?.exports.PeachUpperFired??clip.id):clip.id;
 const selected=selectedFrame(sprite,skin,frame);
 let texture=selected&&images.get(selected.file),matrix=clip.matrix,ready=selected,hand=clip.hands?.[Math.max(0,Math.min(clip.frames-1,Math.floor(frame)))];
 if(selected&&!texture){textureMisses++;requestTexture(selected.file);const prior=lastFrame.get(f);if(prior&&prior.character===f.character&&prior.skin===skin&&images.get(prior.frame.file)===prior.texture){ready=prior.frame;texture=prior.texture;matrix=prior.matrix;hand=prior.hand;}}
 if(ready&&texture){
  let prior=lastFrame.get(f);if(!prior){prior={frame:ready,texture,matrix,hand,character:f.character,skin};lastFrame.set(f,prior);}else{prior.frame=ready;prior.texture=texture;prior.matrix=matrix;prior.hand=hand;prior.character=f.character;prior.skin=skin;}
  if(!pinnedTextures.has(ready.file))texture.used=++tick;
  c.save();c.translate(f.x,f.y);c.scale(animation.facing,1);
  if(f.invulnerableMs>0&&Math.floor(timeMs/80)%2)c.globalAlpha*=.4;
  // A few vector sparkles keep the star cue without a per-fighter blurred layer.
  if((f.starMs??0)>0){c.save();c.fillStyle=starColors[Math.floor(timeMs/100)%3];const phase=timeMs*.008;for(let i=0;i<3;i++){const angle=phase+i*Math.PI*2/3;c.fillRect(Math.cos(angle)*24-2,-23+Math.sin(angle)*23-2,4,4);}c.restore();}
  c.transform(matrix.sx,matrix.r1,matrix.r0,matrix.sy,matrix.tx,matrix.ty);
  if(f.heldItem&&f.heldItem!=='star'&&hand){const m=hand[f.heldItem];c.save();c.transform(m.sx,m.r1,m.r0,m.sy,m.tx,m.ty);drawOriginal(c,atlas!.exports[f.heldItem==='mine'?'MineVisible':'GrenadeVisible']);c.restore();}
  paintFrame(c,ready,texture.source);c.restore();
 }
 if(f.state==='shield'){
  c.save();c.translate(f.x,f.y-20);const size=Math.max(.01,f.shield/100);c.scale(size,size);drawOriginal(c,atlas!.exports.Shield,skin,0);c.restore();
 }
 if(f.state==='spawn'){
  c.save();c.translate(f.x,f.y);drawOriginal(c,atlas!.exports.Spawn1,skin,(600-f.spawnMs)/(1000/30));c.restore();
 }
 return !!(ready&&texture);
}
export function originalPortrait(character:CharacterId,skin='red'):string {
 return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+character+'" viewBox="0 0 120 120"><image href="/original/portraits/'+character+'-'+skin+'.png" x="5" y="5" width="110" height="110" preserveAspectRatio="xMidYMid meet"/></svg>';
}
let fighterBounds=new WeakMap<Readonly<Fighter>,{left:number;right:number;top:number;bottom:number}>();
let fighterBodyBounds=new WeakMap<Readonly<Fighter>,{left:number;right:number;top:number;bottom:number}>();
export function originalFighterBounds(f:Readonly<Fighter>,timeMs:number){return fighterVisualBounds(f,timeMs,false);}
export function originalFighterBodyBounds(f:Readonly<Fighter>,timeMs:number){return fighterVisualBounds(f,timeMs,true);}
function fighterVisualBounds(f:Readonly<Fighter>,timeMs:number,bodyOnly:boolean){
 const cache=bodyOnly?fighterBodyBounds:fighterBounds;
 let bounds=cache.get(f);if(!bounds){bounds={left:0,right:0,top:0,bottom:0};cache.set(f,bounds);}
 const animation=originalFighterAnimation(f,timeMs),char=atlas?.characters[f.character],clip=char?.actions[animation.state]??char?.actions.stil;
 let fr=animation.frame;if(clip&&loops.has(animation.state))fr%=clip.frames;
 const sprite=f.character==='peach'&&f.action==='upSpecial'&&f.fired?(atlas?.exports.PeachUpperFired??clip?.id):clip?.id;
 // Attack and electric clips bake effects into their raster bounds. Accessories use
 // the neutral body registration under the action matrix, never the effect extents.
 const bodyReference=bodyOnly&&(f.action!=='none'||animation.state==='electrocuted');
 const frameId=bodyReference?char?.actions.stil.id:sprite;
 const frame=frameId===undefined?undefined:selectedFrame(frameId,f.skin??skinNames[f.id%4],bodyReference?0:fr);
 if(!clip||!frame){bounds.left=f.x-20;bounds.right=f.x+20;bounds.top=f.y-42;bounds.bottom=f.y;return bounds;}
 const m=clip.matrix,x0=-frame.ox,y0=-frame.oy,x1=x0+frame.width,y1=y0+frame.height;
 const ax=f.x+(x0*m.sx+y0*m.r0+m.tx)*animation.facing,bx=f.x+(x1*m.sx+y0*m.r0+m.tx)*animation.facing,cx=f.x+(x0*m.sx+y1*m.r0+m.tx)*animation.facing,dx=f.x+(x1*m.sx+y1*m.r0+m.tx)*animation.facing;
 const ay=f.y+x0*m.r1+y0*m.sy+m.ty,by=f.y+x1*m.r1+y0*m.sy+m.ty,cy=f.y+x0*m.r1+y1*m.sy+m.ty,dy=f.y+x1*m.r1+y1*m.sy+m.ty;
 bounds.left=Math.min(ax,bx,cx,dx);bounds.right=Math.max(ax,bx,cx,dx);bounds.top=Math.min(ay,by,cy,dy);bounds.bottom=Math.max(ay,by,cy,dy);return bounds;
}
export function assetId(name:string):number{return atlas?.exports[name]??0;}
export function originalAssetStatus(){let decodedBytes=0;for(const texture of images.values())decodedBytes+=texture.source.width*texture.source.height*4;return {loaded:!!atlas,decoded,textures:images.size,pending:textureLoads.size,misses:textureMisses,decodes:textureDecodes,pinned:pinnedTextures.size,decodedBytes,sprites:atlas?Object.keys(atlas.sprites).length:0};}