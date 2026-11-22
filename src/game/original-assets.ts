import type {CharacterId,Fighter} from './model';
interface Frame {file:string;x:number;y:number;w:number;h:number;width:number;height:number;ox:number;oy:number;}
interface Matrix {sx:number;sy:number;r0:number;r1:number;tx:number;ty:number;}
interface Clip {id:number;matrix:Matrix;frames:number;hands?:({mine:Matrix;grenade:Matrix}|null)[]; }
interface Atlas {sprites:Record<string,Frame[]>;characters:Record<string,{pose:number;actions:Record<string,Clip>}>;exports:Record<string,number>;}
let atlas:Atlas|null=null;
let pending:Promise<void>|null=null;
const images=new Map<string,HTMLImageElement>();
const textureLoads=new Map<string,Promise<void>>();
let pinnedTextures=new Set<string>();
let textureMisses=0;
let textureDecodes=0;
const commonSymbols=['Garbage','Bullet','Rocket','EnergyBall','Poop','Pencil','BoomStar','BoomWave','BoomMatter','PunchDamage','PlayerDeath','Spawn1','Spawn2','Shield','Star','Puff'];
const animationClock=new WeakMap<Readonly<Fighter>,{state:string;started:number}>();
const lastFrame=new WeakMap<Readonly<Fighter>,{frame:Frame;image:HTMLImageElement;matrix:Matrix}>();

async function loadTexture(file:string):Promise<void>{
 if(images.has(file))return;
 const running=textureLoads.get(file);if(running)return running;
 const task=new Promise<void>((resolve,reject)=>{
  const image=new Image();
  image.onload=async()=>{try{await image.decode();textureDecodes++;for(const key of images.keys()){if(images.size<24)break;if(!pinnedTextures.has(key))images.delete(key);}images.set(file,image);textureLoads.delete(file);resolve();}catch(error){textureLoads.delete(file);reject(error);}};
  image.onerror=()=>{textureLoads.delete(file);reject(Error('Original texture '+file));};
  image.src='/original/'+file;
 });
 textureLoads.set(file,task);return task;
}
async function loadMetadata():Promise<void>{
 if(!pending)pending=(async()=>{const response=await fetch('/original/atlas.json');if(!response.ok)throw Error('Original atlas '+response.status);atlas=await response.json();})();
 return pending;
}
export async function loadOriginalAssets(fighters:readonly Pick<Fighter,'character'|'skin'>[]=[],allCharacters=false):Promise<void>{
 await loadMetadata();
 const files=new Set<string>(['item-visuals.png']);
 const include=(id:number,skin='red')=>{for(const frame of atlas!.sprites[skin+':'+id]??atlas!.sprites['red:'+id]??[])files.add(frame.file);};
 for(const name of commonSymbols)include(atlas!.exports[name]);
 for(const fighter of fighters){const skin=fighter.skin??'red';for(const clip of Object.values(atlas!.characters[fighter.character].actions))include(clip.id,skin);include(atlas!.exports.Shield,skin);include(atlas!.exports.Spawn1,skin);include(atlas!.exports.Spawn2,skin);}
 if(allCharacters)for(const skin of new Set(fighters.map(f=>f.skin??'red')))for(const character of Object.values(atlas!.characters))for(const clip of Object.values(character.actions))include(clip.id,skin);
 for(const skin of new Set(fighters.filter(f=>allCharacters||f.character==='peach').map(f=>f.skin??'red')))if(atlas!.exports.PeachUpperFired)include(atlas!.exports.PeachUpperFired,skin);
 pinnedTextures=files;
 // Decode before the countdown advances; never start loading a new action mid-combat.
 const queue=[...files];let next=0;
 await Promise.all(Array.from({length:Math.min(3,queue.length)},async()=>{while(next<queue.length)await loadTexture(queue[next++]);}));
}
const warmedContexts=new WeakMap<CanvasRenderingContext2D,Set<string>>();
export function warmOriginalAssets(context:CanvasRenderingContext2D):boolean {
 let warmed=warmedContexts.get(context);if(!warmed){warmed=new Set();warmedContexts.set(context,warmed);}
 let count=0;for(const file of pinnedTextures){if(warmed.has(file))continue;const image=images.get(file);if(!image)return false;context.drawImage(image,0,0,1,1);warmed.add(file);if(++count===3)return false;}return true;
}
function selectedFrame(id:number,skin:string,frame:number):Frame|undefined {
 const frames=atlas?.sprites[skin+':'+id]??atlas?.sprites['red:'+id];
 return frames?.[Math.max(0,Math.min(frames.length-1,Math.floor(frame)))];
}
function paintFrame(c:CanvasRenderingContext2D,f:Frame,image:HTMLImageElement){c.drawImage(image,f.x,f.y,f.w,f.h,-f.ox,-f.oy,f.width,f.height);}
export function drawOriginal(c:CanvasRenderingContext2D,id:number,skin='red',frame=0):boolean {
 const f=selectedFrame(id,skin,frame);if(!f)return false;
 const image=images.get(f.file);
 if(!image){textureMisses++;void loadTexture(f.file).catch(console.error);return false;}
 images.delete(f.file);images.set(f.file,image);paintFrame(c,f,image);return true;
}
export function drawOriginalAtWidth(c:CanvasRenderingContext2D,id:number,width:number,frame=0,skin='red'):boolean {
 const first=selectedFrame(id,skin,0);if(!first||first.width<=0)return false;
 c.save();const scale=width/first.width;c.scale(scale,scale);const ok=drawOriginal(c,id,skin,frame);c.restore();return ok;
}
const loops=new Set(['stil','run','falling','ko']);
function animationOf(f:Readonly<Fighter>):string {
 if((f.electricMs??0)>0)return 'electrocuted';
 if(f.action!=='none')return ({punch:'punchGround',runPunch:'punchRun',airPunch:'punchAir',uppercut:'punchUp',special:f.grounded?'specialGround':'specialAir',upSpecial:'specialUp',downSpecial:'crouch',backThrow:'specialBackThrow',getup:'koAttack',dodge:'dodge'} as Record<string,string>)[f.action]??'stil';
 return ({idle:'stil',run:'run',crouch:'crouch',air:f.vy<0?(f.jumpCount>1?'jump2':'jump1'):'falling',hurt:'takingHit',thrown:'thrown',down:'ko',spawn:'stil',grabbed:'grab',shield:'stil',dodge:'dodge'} as Record<string,string>)[f.state]??'stil';
}
export function drawOriginalFighter(c:CanvasRenderingContext2D,f:Readonly<Fighter>,timeMs:number):boolean {
 const char=atlas?.characters[f.character];if(!char)return false;
 const state=animationOf(f),clip=char.actions[state]??char.actions.stil;
 let clock=animationClock.get(f);
 if(!clock||clock.state!==state||clock.started>timeMs){clock={state,started:timeMs};animationClock.set(f,clock);}
 let frame=(f.action!=='none'?f.actionMs:timeMs-clock.started)/(1000/30);
 if(loops.has(state))frame%=clip.frames;
 const skin=f.skin??['red','blue','green','orange'][f.id%4];
 const sprite=f.character==='peach'&&f.action==='upSpecial'&&f.fired?(atlas?.exports.PeachUpperFired??clip.id):clip.id;
 const selected=selectedFrame(sprite,skin,frame);
 let image=selected&&images.get(selected.file),matrix=clip.matrix,ready=selected;
 if(selected&&!image){textureMisses++;void loadTexture(selected.file).catch(console.error);const prior=lastFrame.get(f);if(prior){ready=prior.frame;image=prior.image;matrix=prior.matrix;}}
 if(ready&&image){
  lastFrame.set(f,{frame:ready,image,matrix});
  c.save();c.translate(f.x,f.y);c.scale(f.facing,1);
  if(f.invulnerableMs>0&&Math.floor(timeMs/80)%2)c.globalAlpha=.4;
  if((f.starMs??0)>0){c.shadowColor=['#ffde19','#00f5ff','#ff5ec5'][Math.floor(timeMs/100)%3];c.shadowBlur=8;}
  c.transform(matrix.sx,matrix.r1,matrix.r0,matrix.sy,matrix.tx,matrix.ty);
  const hand=clip.hands?.[Math.max(0,Math.min(clip.frames-1,Math.floor(frame)))];
  if(f.heldItem&&f.heldItem!=='star'&&hand){const m=hand[f.heldItem];c.save();c.transform(m.sx,m.r1,m.r0,m.sy,m.tx,m.ty);drawOriginal(c,atlas!.exports[f.heldItem==='mine'?'MineVisible':'GrenadeVisible']);c.restore();}
  paintFrame(c,ready,image);c.restore();
 }
 if(f.state==='shield'){
  c.save();c.translate(f.x,f.y-20);const size=Math.max(.01,f.shield/100);c.scale(size,size);drawOriginal(c,atlas!.exports.Shield,skin,0);c.restore();
 }
 if(f.state==='spawn'){
  c.save();c.translate(f.x,f.y);drawOriginal(c,atlas!.exports.Spawn1,skin,(600-f.spawnMs)/(1000/30));c.restore();
 }
 return !!(ready&&image);
}
export function originalPortrait(character:CharacterId,skin='red'):string {
 return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+character+'" viewBox="0 0 120 120"><image href="/original/portraits/'+character+'-'+skin+'.png" x="5" y="5" width="110" height="110" preserveAspectRatio="xMidYMid meet"/></svg>';
}
export function originalFighterBounds(f:Readonly<Fighter>,timeMs:number){
 const char=atlas?.characters[f.character],state=animationOf(f),clip=char?.actions[state]??char?.actions.stil;
 if(!clip)return {left:f.x-20,right:f.x+20,top:f.y-42,bottom:f.y};
 let fr=(f.action!=='none'?f.actionMs:timeMs-(animationClock.get(f)?.started??timeMs))/(1000/30);if(loops.has(state))fr%=clip.frames;
 const sprite=f.character==='peach'&&f.action==='upSpecial'&&f.fired?(atlas?.exports.PeachUpperFired??clip.id):clip.id;
 const frame=selectedFrame(sprite,f.skin??'red',fr);if(!frame)return {left:f.x-20,right:f.x+20,top:f.y-42,bottom:f.y};
 const m=clip.matrix,points=[[-frame.ox,-frame.oy],[frame.width-frame.ox,-frame.oy],[-frame.ox,frame.height-frame.oy],[frame.width-frame.ox,frame.height-frame.oy]].map(([x,y])=>({x:f.x+(x*m.sx+y*m.r0+m.tx)*f.facing,y:f.y+x*m.r1+y*m.sy+m.ty}));
 return {left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y))};
}
export function assetId(name:string):number{return atlas?.exports[name]??0;}
export function originalAssetStatus(){return {loaded:!!atlas,textures:images.size,pending:textureLoads.size,misses:textureMisses,decodes:textureDecodes,pinned:pinnedTextures.size,sprites:atlas?Object.keys(atlas.sprites).length:0};}
