import type {Effect,Fighter,CharacterId} from './model';
import {getForm} from './forms';
import {drawFormAccessory,drawFormMotif} from './form-art';
import {drawFighter} from './art';
import {originalFighterBodyBounds} from './original-assets';

type Ctx=CanvasRenderingContext2D;
const TAU=Math.PI*2;
export const SUPER_THEMES:Record<CharacterId,{accent:string;dark:string;label:string}>={
 strawberry:{accent:'#ff639f',dark:'#410e32',label:'光束觉醒'},
 peach:{accent:'#ffbc65',dark:'#492714',label:'火箭点火'},
 default:{accent:'#79eeff',dark:'#10384b',label:'雷霆超载'},
 trash:{accent:'#bc94ff',dark:'#251343',label:'虚空开启'},
 coffee:{accent:'#f4cf91',dark:'#402516',label:'蒸汽升压'},
 aubergine:{accent:'#d1b5ff',dark:'#311747',label:'剑阵降临'},
};
function isActive(e:Effect){return e.kind==='superCast'&&!!e.character&&e.ageMs<e.lifeMs;}
export function activeSuperCinematics(effects:readonly Effect[]){return effects.filter(isActive);}
export function hasActiveSuperCinematics(effects:readonly Effect[]){for(const e of effects)if(isActive(e))return true;return false;}
const active:Effect[]=[];
let actors=new WeakMap<Effect,Fighter>();
type Background=HTMLCanvasElement|OffscreenCanvas;
interface Layout {w:number;h:number;scale:number;labelFont:string;nameFont:string;backgrounds:Map<string,Background>;}
let layouts=new WeakMap<Ctx,Layout>();
export function releaseSuperCinematics(){active.length=0;actors=new WeakMap();layouts=new WeakMap();}
function layoutFor(c:Ctx,w:number,h:number):Layout {
 const transform=c.getTransform(),scale=Math.max(1,Math.hypot(transform.a,transform.b),Math.hypot(transform.c,transform.d));
 let layout=layouts.get(c);
 if(!layout||layout.w!==w||layout.h!==h||layout.scale!==scale){
  layout={w,h,scale,labelFont:'bold '+Math.min(12,h*.12)+'px sans-serif',nameFont:'900 '+Math.min(28,h*.25)+'px sans-serif',backgrounds:new Map()};layouts.set(c,layout);
 }
 return layout;
}
function background(c:Ctx,layout:Layout,dark:string){
 let image=layout.backgrounds.get(dark);
 if(!image){
  const width=Math.max(1,Math.ceil(layout.w*layout.scale)),height=Math.max(1,Math.ceil(layout.h*layout.scale));
  image=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');
  image.width=width;image.height=height;
  const ink=image.getContext('2d') as CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D|null;
  if(!ink)return;
  // Bake in local coordinates: entry translation must never be captured by a cached gradient.
  ink.scale(width/layout.w,height/layout.h);
  const wash=ink.createLinearGradient(0,0,layout.w,layout.h);wash.addColorStop(0,dark);wash.addColorStop(.46,'#10101b');wash.addColorStop(1,dark);
  ink.fillStyle=wash;ink.fillRect(0,0,layout.w,layout.h);layout.backgrounds.set(dark,image);
 }
 c.drawImage(image,0,0,layout.w,layout.h);
}
function stroke(c:Ctx,color:string,width:number){c.strokeStyle=color;c.lineWidth=width;c.stroke();}
function line(c:Ctx,x1:number,y1:number,x2:number,y2:number,color:string,width:number){c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);stroke(c,color,width);}
function ring(c:Ctx,x:number,y:number,r:number,color:string,width:number){c.beginPath();c.arc(x,y,r,0,TAU);c.strokeStyle=color;c.lineWidth=width;c.stroke();}
function motif(c:Ctx,character:CharacterId,w:number,h:number,t:number,accent:string){
 c.save();c.globalAlpha*=.5;
 if(character==='strawberry'){
  // These rays overlap at the origin; keep separate strokes for translucent accumulation.
  for(let i=0;i<7;i++)line(c,w*.22,h*.8,w*(.52+i*.11),-h*.35+i*12,accent,i%2?2:5);
 }else if(character==='peach'){
  for(let i=0;i<7;i++){const x=(i*.18+t*.22)%1.3*w;c.beginPath();c.moveTo(x-70,h*.72);c.lineTo(x,h*.3);c.lineTo(x+40,h*.3);stroke(c,accent,3);}
  ring(c,w*.72,h*.5,h*.32,accent,2);line(c,w*.72-h*.4,h*.5,w*.72+h*.4,h*.5,accent,1);
 }else if(character==='default'){
  const batch=w*.24>90;c.beginPath();
  for(let i=0;i<4;i++){const x=w*(.15+i*.24);if(!batch)c.beginPath();c.moveTo(x,-10);c.lineTo(x-30,h*.3);c.lineTo(x+12,h*.38);c.lineTo(x-20,h*.67);c.lineTo(x+28,h+10);if(!batch)stroke(c,accent,3);}
  if(batch)stroke(c,accent,3);
 }else if(character==='trash'){
  c.translate(w*.24,h*.5);c.scale(1,.62);const batch=h*.2>3;c.beginPath();
  for(let i=0;i<5;i++){const r=h*(.3+i*.2+t*.16);if(!batch)c.beginPath();c.moveTo(r,0);c.arc(0,0,r,0,TAU);if(!batch)stroke(c,accent,2);}
  if(batch)stroke(c,accent,2);
 }else if(character==='coffee'){
  for(let i=0;i<7;i++){const x=w*(.08+i*.16);c.beginPath();c.moveTo(x,h+12);c.bezierCurveTo(x+65,h*.65,x-45,h*.4,x+15,-20);c.strokeStyle=accent;c.lineWidth=3+i%2*3;c.stroke();}
 }else{
  for(let i=0;i<7;i++){const x=w*(.08+i*.15);line(c,x-30,-10,x+30,h+10,accent,4);line(c,x-9,h*.38,x+20,h*.25,accent,2);}
 }
 c.restore();
}
// Screen-space cut-ins leave camera tracking and combat simulation untouched.
export function drawSuperCinematics(c:Ctx,effects:readonly Effect[],fighters:readonly Fighter[],w:number,h:number,time:number){
 active.length=0;
 for(let i=effects.length-1;i>=0&&active.length<4;i--)if(isActive(effects[i]))active.push(effects[i]);
 if(!active.length||w<=0||h<=0){active.length=0;return;}
 const band=Math.min(144,h*.22, h*.62/active.length),gap=9,total=active.length*band+(active.length-1)*gap;
 // Wide touch layouts place the roster HUD at the top of the canvas.
 const center=w/h>2?.57:.35;
 const top=Math.max(12,h*center-total/2),layout=layoutFor(c,w,band);
 c.save();c.fillStyle='rgba(4,6,16,.25)';c.fillRect(0,0,w,h);
 for(let index=0;index<active.length;index++){
  const fx=active[active.length-1-index],character=fx.character!;let source:Fighter|undefined;
  for(const fighter of fighters)if(fighter.id===fx.owner){source=fighter;break;}
  if(!source)continue;
  const form=getForm(character,(source as Fighter&{form?:string}).form),t=Math.max(0,fx.ageMs/fx.lifeMs),theme=SUPER_THEMES[character];
  const entrance=Math.min(1,(fx.ageMs+16)/38),alpha=Math.min(1,(fx.lifeMs-fx.ageMs)/Math.min(36,fx.lifeMs*.3)),direction=fx.facing===-1?-1:1;
  const y=top+index*(band+gap),slant=14;
  c.save();c.globalAlpha=alpha;c.translate((1-entrance)*w*.18*-direction,y);
  c.beginPath();c.moveTo(0,slant);c.lineTo(w,0);c.lineTo(w,band-slant);c.lineTo(0,band);c.closePath();c.clip();
  background(c,layout,theme.dark);
  if(form.id==='classic')motif(c,character,w,band,t,theme.accent);else drawFormMotif(c,form.id,w,band,t,theme.accent);
  line(c,0,slant,w,0,theme.accent,4);line(c,0,band,w,band-slant,theme.accent,4);
  let actor=actors.get(fx);
  if(!actor){actor={...source};actors.set(fx,actor);}else Object.assign(actor,source);
  actor.x=0;actor.y=0;actor.character=character;actor.skin=fx.skin;actor.facing=direction;actor.state='attack';actor.action=character==='coffee'?'uppercut':'superSpecial';actor.actionMs=85;
  actor.voidMs=0;actor.electricMs=0;actor.starMs=0;actor.spawnMs=0;actor.invulnerableMs=0;actor.hitstopMs=0;actor.heldItem=null;
  const b=originalFighterBodyBounds(actor,time),zoom=Math.min(band*(form.id==='classic'?.94:.58)/Math.max(1,b.bottom-b.top),w*.37/Math.max(1,b.right-b.left))*(1+.08*t);
  const centerX=direction===1?w*.24:w*.76;
  c.save();c.translate(centerX,band*(form.id==='classic'?.52:.58));c.scale(zoom,zoom);c.translate(-(b.left+b.right)/2,-(b.top+b.bottom)/2);drawFighter(c,actor,time);drawFormAccessory(c,actor,time);c.restore();
  const textX=direction===1?w*.47:w*.06;c.textAlign='left';c.textBaseline='middle';
  c.fillStyle=theme.accent;c.font=layout.labelFont;c.fillText(form.id==='classic'?theme.label:form.name,textX,band*.3);
  c.fillStyle='#fff8ed';c.font=layout.nameFont;c.fillText(form.ultimateName,textX,band*.57,w*.46);
  c.restore();
 }c.restore();active.length=0;
}
