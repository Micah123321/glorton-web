import Phaser from 'phaser';
import type { ArenaEngine } from './engine';
import {ComfortableCamera} from './camera';
import {ArenaPresentation} from './presentation';
import type { Effect, Platform, Projectile, SpecialField } from './model';
import { drawFighter } from './art';
import {loadOriginalAssets,warmOriginalAssets,drawOriginal,drawOriginalAtWidth,assetId,originalFighterBounds} from './original-assets';
import {loadOriginalScenes,drawOriginalBackground,drawOriginalScene} from './original-scenes';
import {getStage} from './stage';
import {COFFEE_SPECIAL,DOWN_SPECIALS} from './combat-rules';

type Ctx=CanvasRenderingContext2D;
export interface DisplayOptions {cameraMode:'comfortable'|'classic';quality:'balanced'|'performance'|'sharp';}
const PROJECTILE_NAMES:Record<string,string>={bullet:'Bullet',rocket:'Rocket',energy:'EnergyBall',poop:'Poop',pencil:'Pencil',garbage:'Garbage'};
const W=600,H=400,DPR=2,TAU=Math.PI*2, INK='#343d41';
let serial=0;
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b));
const hex=(n:number)=>'#'+(n&0xffffff).toString(16).padStart(6,'0');
function rect(c:Ctx,x:number,y:number,w:number,h:number,color:string){c.fillStyle=color;c.fillRect(x,y,w,h);}
function poly(c:Ctx,xy:number[],fill:string,stroke?:string,width=1){
  c.beginPath();c.moveTo(xy[0],xy[1]);for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);c.closePath();c.fillStyle=fill;c.fill();if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
}
function line(c:Ctx,xy:number[],color:string,width=1){c.beginPath();c.moveTo(xy[0],xy[1]);for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);c.strokeStyle=color;c.lineWidth=width;c.stroke();}
function ellipse(c:Ctx,x:number,y:number,rx:number,ry:number,fill:string){c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.fillStyle=fill;c.fill();}
function curve(c:Ctx,d:string,color:string,width=1){c.strokeStyle=color;c.lineWidth=width;c.stroke(new Path2D(d));}
function rng(seed:number){return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};}
function paper(w:number,h:number,paint:(c:Ctx)=>void,scale=DPR){const el=document.createElement('canvas');el.width=Math.ceil(w*scale);el.height=Math.ceil(h*scale);const c=el.getContext('2d')!;c.scale(scale,scale);c.lineJoin='round';c.lineCap='round';paint(c);return el;}

function sky(c:Ctx){
  const wash=c.createLinearGradient(0,0,0,H);wash.addColorStop(0,'#8cb5ad');wash.addColorStop(.36,'#c3d3be');wash.addColorStop(.63,'#f5d5ab');wash.addColorStop(1,'#b89c99');c.fillStyle=wash;c.fillRect(0,0,W,H);
  ellipse(c,474,103,26,26,'#ffe1a6');
  const cloud=(x:number,y:number,s:number,t:string)=>{c.save();c.translate(x,y);c.scale(s,s);const d='M0 9 Q14 5 24 6 Q32 -2 43 2 Q48 -7 59 -5 Q67 -15 79 -8 Q87 -9 94 -4 Q107 -4 116 2 L143 4 Q123 9 99 8 L77 10 49 9 21 12Z';c.fillStyle=t;c.fill(new Path2D(d));curve(c,'M22 12 L55 10 M94 9 L122 7','#d1c9b3',.85);c.restore();};
  cloud(-48,47,.95,'#dbe2cc');cloud(108,26,.68,'#e2e5cf');cloud(257,96,.64,'#efdfbf');cloud(390,113,.97,'#f4e2bf');cloud(516,42,.90,'#d8dfc9');
  const r=rng(607);for(let i=0;i<1350;i++){const x=r()*W,y=r()*H;rect(c,x,y,.5+r()*.8,.5,i%3?'rgba(61,76,71,.045)':'rgba(255,246,216,.25)');}
  for(const [x,y] of [[158,75],[168,71],[175,78],[351,57]]){line(c,[x-3,y-1,x,y+.6,x+2.8,y-1.2],'#8eaaa0',.8);}
}
const SKY_W=910, SKY_H=460;
function skyline(c:Ctx,near:boolean){
  const r=rng(near?456:756);const wall=near?'#8e9e98':'#b0b8a9',shadow=near?'#788e89':'#9eaca1',edge=near?'#849791':'#a8b4a6';
  let x=-12;
  while(x<SKY_W){const w=20+r()*(near?58:34),y=(near?231:186)+r()*(near?72:66);const k=Math.floor(r()*6);
    rect(c,x,y,w,SKY_H-y,wall);rect(c,x+w*.74,y+.5,w*.26,SKY_H-y,shadow);rect(c,x-1,y-.5,w+2,2.2,edge);
    if(k===0||k===3){rect(c,x+w*.14,y-7,w*.58,7,wall);rect(c,x+w*.31,y-14,w*.27,7,edge);line(c,[x+w*.45,y-14,x+w*.45,y-28],shadow,1);}
    if(k===2&&near){line(c,[x+w*.4-6,y,x+w*.4-4,y-8,x+w*.4+3,y-8,x+w*.4+6,y],shadow,1.8);rect(c,x+w*.4-7,y-20,14,12,shadow);poly(c,[x+w*.4-9,y-20,x+w*.4,y-24,x+w*.4+9,y-20],shadow);}
    if(k===4){rect(c,x+w*.15,y-12,4,12,shadow);rect(c,x+w*.15-1,y-13,6,2,edge);}
    for(let a=x+4;a<x+w-4;a+=near?10:8){for(let b=y+5;b<Math.min(SKY_H,y+65);b+=near?11:8){if(r()<.43)rect(c,a,b,near?3:2,near?4:2,r()<.22?'#d0c5a7':edge);}}
    x+=w+2+r()*6;
  }
  if(!near){ // Crane, with a broken industrial skyline behind the warm horizon.
    const v='#a1afa3';line(c,[591,204,591,144,603,144,603,207],v,2);line(c,[555,151,577,148,606,140,668,154,555,154],v,1.8);line(c,[591,159,602,171,592,182,602,194,593,203],v,1);line(c,[637,153,637,171,634,174],v,1);rect(c,581,149,10,9,v);
  }
}
function caution(c:Ctx,x:number,y:number,w:number,h:number){
  c.save();c.beginPath();c.rect(x,y,w,h);c.clip();rect(c,x,y,w,h,'#dfb25b');for(let k=-h;k<w+h;k+=12)poly(c,[x+k,y+h,x+k+h,y,x+k+h+5,y,x+k+5,y+h],INK);c.restore();
}
function windowBay(c:Ctx,x:number,y:number){
  rect(c,x-2,y-2,36,46,'#736f69');rect(c,x,y,32,42,'#beb09b');rect(c,x+2,y+2,28,37,'#526a6c');poly(c,[x+3,y+3,x+23,y+3,x+4,y+23],'#809596');poly(c,[x+14,y+37,x+29,y+21,x+29,y+34,x+25,y+37],'#688182');rect(c,x+14,y+2,2,37,'#b8aa94');rect(c,x+2,y+16,28,2,'#b8aa94');rect(c,x-4,y+40,40,4,'#b6a690');line(c,[x-4,y+44,x+36,y+44],'#716e67',1);
}
function rails(c:Ctx,x:number,y:number,n:number){
  line(c,[x,y-15,x+n,y-15],'#657972',2);line(c,[x,y-12,x+n,y-12],'#b6b7a2',.9);line(c,[x,y-6,x+n,y-6],'#7f8d7f',1);
  for(let i=0;i<=n;i+=24){line(c,[x+i,y-15,x+i,y],'#63736c',1.9);line(c,[x+i-2,y-1,x+i+2,y-1],'#6c776b',2);}
}
function roof(c:Ctx,w:number,h:number){
  const r=rng(842);rect(c,0,0,w,h,'#ab9283');
  const shade=c.createLinearGradient(0,0,0,150);shade.addColorStop(0,'#817d73');shade.addColorStop(.33,'#b29685');shade.addColorStop(1,'#a88478');c.fillStyle=shade;c.fillRect(0,0,w,h);
  c.save();c.beginPath();c.rect(0,0,w,h);c.clip();
  for(let row=0;row<h/10;row++){const y=30+row*10;for(let x=(row%2?-12:0);x<w;x+=26){const tone=r();if(tone<.21)rect(c,x+1,y+1,24,8,tone<.10?'#ba9c88':'#a88a7d');if(r()<.50){line(c,[x,y+2,x,y+9,x+10+r()*12,y+9],'rgba(99,83,77,.26)',.85);}}}
  for(let x=27;x<w-36;x+=68){windowBay(c,x,50);windowBay(c,x,130);}
  for(let x=50;x<w;x+=180){rect(c,x,18,12,5,'#8f897b');line(c,[x+4,23,x+5,36,x+1,41,x+3,46],'#928577',1);}
  c.restore();
  rails(c,14,0,Math.min(120,w*.18));rails(c,w*.30,0,Math.min(96,w*.18));rails(c,w*.61,0,Math.min(120,w*.18));
  // Equipment on the far parapet stays low-contrast; only the inked ledge is a floor.
  const vent=w*.52;poly(c,[vent,-1,vent,-12,vent+6,-16,vent+36,-16,vent+40,-13,vent+40,-1],'#92a299','#687e76',1.2);for(let i=0;i<6;i++)line(c,[vent+6+i*5,-11,vent+6+i*5,-5],'#71857b',1.35);
  rect(c,0,0,w,17,'#d2c4a8');rect(c,0,11,w,5,'#a89e88');rect(c,0,17,w,5,'#706f65');line(c,[0,0,w,0],INK,2.1);line(c,[0,2,w,2],'#eee0bc',1.4);line(c,[0,16,w,16],'#766f66',1);
  for(let i=0;i<w;i+=72){const y=4+r()*6;line(c,[i+29,y,i+34,y+.6,i+39,y],'#a89e87',1);line(c,[i,3,i+2,6,i+1,12],'#a69c85',.8);}
  for(const x of [0,w-30])caution(c,x,4,30,6);
  for(const x of [8,w-13]){rect(c,x,24,5,h-24,'#6f7774');line(c,[x+1,24,x+1,h],'#b8aa90');for(let y=35;y<h;y+=42)rect(c,x-1,y,7,3,'#7c7269');}
  line(c,[0,0,0,h,w,h,w,0],INK,1.7);
}
function deck(c:Ctx,p:Platform){
  const w=p.width,h=p.height,small=p.id==='moving',long=p.id==='upper';
  poly(c,[0,0,w,0,w,h*.68,w-3,h,3,h,0,h*.65],small?'#a38c5e':'#617a75',INK,1.45);
  rect(c,1,.8,w-2,2.3,'#ecd9a8');
  if(long){rect(c,2,4,w-4,h-5,'#506662');for(let x=3;x<w-18;x+=19){line(c,[x,5,x+8,h-2,x+16,5],'#a1aa91',1.5);}}
  else{rect(c,2,4,w-4,Math.max(1,h-5),'#819487');}
  const end=small?9:Math.min(21,w*.21);caution(c,1,2,end,Math.min(4,h-3));caution(c,w-end-1,2,end,Math.min(4,h-3));
  for(let x=small?5:8;x<w;x+=long?64:24){ellipse(c,x,h-2,1,1,'#d1c8a8');}
  if(small){rect(c,w*.34,h,w*.32,1.7,'#545e5b');rect(c,w*.4,h+1,w*.20,1.2,'#eac683');}
}
function compressor(c:Ctx,w:number,h:number){
  poly(c,[0,1,2,0,w-1,0,w,2,w,h,0,h],'#a3aaa0',INK,1.4);rect(c,2,2,w-4,h-5,'#c2c5b4');rect(c,1,h-3,w-2,2,'#7d8980');line(c,[2,2,w-2,2],'#e4e0c9',1);
  const x=w*.29,y=h*.51,rad=Math.min(h*.38,w*.21);ellipse(c,x,y,rad,rad,'#61766e');ellipse(c,x,y,rad-1.6,rad-1.6,'#91a59a');
  for(let i=0;i<5;i++){c.save();c.translate(x,y);c.rotate(i*TAU/5);poly(c,[0,-1,rad*.3,-rad*.85,rad*.68,-rad*.46,rad*.46,0],'#60766f');c.restore();}ellipse(c,x,y,2,2,'#c5c5a9');
  for(let i=0;i<4;i++)line(c,[w*.57,6+i*2.4,w-4,6+i*2.4],'#78897f',1.1);rect(c,w*.57,h-6,w*.22,2.6,'#c7a35e');
}
const PAD=22;
function platformSheet(p:Platform){return paper(p.width+PAD*2,p.height+PAD*2,(c)=>{c.translate(PAD,PAD);if(p.id==='roof')roof(c,p.width,p.height);else if(p.oneWay)deck(c,p);else compressor(c,p.width,p.height);});}
function projectile(c:Ctx,b:Projectile){
  c.save();c.translate(b.x,b.y);c.rotate(Math.atan2(b.vy,b.vx));
  if(b.kind==='bullet'){poly(c,[-13,0,-2,-2,5,-1,7,0,5,1,-2,2],'#ffce73',INK,1);line(c,[-7,0,4,0],'#fff0b2',1.35);}
  else{const k=2*Math.sin(b.ageMs*.06);poly(c,[-6,-3,-15-k,-5,-12,0,-20-k,1,-12,4,-6,3],'#f39459',INK,1);poly(c,[-5,-4,5,-4,11,0,5,4,-5,4,-8,6,-8,-6],'#a8b9aa',INK,1.5);poly(c,[5,-4,11,0,5,4],'#ed735f',INK,1);rect(c,-4,-3,2,6,'#626e69');line(c,[-1,-2,3,-2],'#f4e9bd',1);}
  c.restore();
}
function burst(c:Ctx,r:number,n:number,seed:number,color:string,stroke?:string){const xy:number[]=[];for(let i=0;i<n*2;i++){const a=i*Math.PI/n+seed*.43,k=r*(i%2?.36+.13*Math.sin(i+seed):.78+.20*Math.cos(i*4+seed));xy.push(Math.cos(a)*k,Math.sin(a)*k);}poly(c,xy,color,stroke,1.4);}
function ring(c:Ctx,r:number,ink:string,width:number,from=0,to=TAU){c.beginPath();c.arc(0,0,r,from,to);c.strokeStyle=ink;c.lineWidth=width;c.stroke();}
function specialField(c:Ctx,f:SpecialField){
  const age=f.ageMs,left=Math.max(0,f.lifeMs-age);c.save();c.translate(f.x,f.y);
  if(f.kind==='thorns'){
    const r=20+(DOWN_SPECIALS.strawberry.radius-20)*Math.min(1,age/350);
    c.globalAlpha=Math.min(1,left/85);ellipse(c,0,0,r,3.5,'#75283d');
    for(const sign of [-1,1]){c.save();c.scale(sign,1);
      for(let x=6,i=0;x<r;x+=16,i++){const h=Math.min(1,(r-x)/13)*(i%2?30:40),lean=i%2?-3:6;
        poly(c,[x-7,0,x-3,-h*.48,x+lean,-h,x+7,-h*.45,x+7,0],'#ba354e','#4e2636',1.6);
        line(c,[x-3,-2,x,-h*.47,x+lean,-h*.83],'#ff9ba3',1.6);
      }c.restore();}
  }else if(f.kind==='peachBomb'){
    if(age<1200){
      const blink=Math.sin(age*.012+age*age*.000009)>.65;
      ellipse(c,0,6,10,2,'#71423e66');c.scale(blink?1.07:1,1);
      ellipse(c,0,0,9,8,'#4a3337');ellipse(c,-.2,-.4,7.7,6.6,blink?'#ffefb6':'#ffae72');
      line(c,[0,5,2,1,2,-3],'#cb7555',1.3);line(c,[0,-6,-1,-10,3,-12],'#523435',1.8);
      poly(c,[0,-7,-6,-8,-8,-12,-3,-11],'#79aa6c','#42543f',1);ellipse(c,3,-12,blink?2.5:1.4,blink?2.5:1.4,'#ffde59');
    }else{
      const p=clamp((age-1200)/350,0,1),r=DOWN_SPECIALS.peach.radius;c.globalAlpha=1-p;
      ellipse(c,0,0,r,r,'rgba(255,165,96,.16)');ring(c,r,'#f7a35a',2.2);
      const wave=r*(.32+.68*Math.min(1,p*3));burst(c,wave,13,f.id,'#ffb36b','#774253');burst(c,wave*.67,10,f.id,'#fff2b7');
    }
  }else if(f.kind==='vortex'){
    const r=DOWN_SPECIALS.trash.radius,release=age>=750,p=clamp((age-750)/250,0,1);
    c.globalAlpha=Math.min(1,left/75);ellipse(c,0,0,r,r,'rgba(66,116,103,.09)');
    if(release){const wave=r*(.22+.78*Math.min(1,p*2));ring(c,wave,'#465d57',4);ring(c,wave,'#cbecd0',2);}
    c.rotate(f.facing*age*.005);for(let i=0;i<5;i++){
      const q=(age/650+i*.23)%1,d=release?r*(30+82*p)/115:r*(16+91*(1-q))/115;c.rotate(TAU/5);
      ring(c,d,'#465e57',3.1,-.74,-.06);ring(c,d,'#acd0b9',1.5,-.7,-.08);
      c.save();c.translate(d,0);c.rotate(i+age*.008);poly(c,[-4,-2,0,-4,4,-2,3,2,-2,3],'#adb7ab','#394d4b',1);
      rect(c,-1,-1,2,2,'#55645f');c.restore();
    }
  }else{
    const r=35+(DOWN_SPECIALS.default.radius-35)*Math.min(1,age/400),phase=Math.floor(age/60);
    c.globalAlpha=Math.min(1,left/110);ellipse(c,0,0,r,r,'rgba(66,185,220,.11)');
    ring(c,r,'rgba(81,170,201,.66)',1);c.rotate(phase*.11);
    for(let i=0;i<6;i++){c.rotate(TAU/6);const k=(phase+i)%3*2;
      const bolt=[r*.85,-r*.39,r-k,-r*.22,r*.88,-r*.17,r,0,r*.93,r*.13];
      line(c,bolt,'#34809b',3);line(c,bolt,'#c8f7ff',1.45);
    }
  }
  c.restore();
}
function specialPencil(c:Ctx,b:Projectile){
  c.save();c.translate(b.x,b.y);c.rotate(Math.atan2(b.vy,b.vx));
  poly(c,[-27,0,-9,-4,10,-3,16,0,10,3,-9,4],'rgba(191,122,245,.42)');
  poly(c,[-10,-2.5,6,-2.5,13,0,6,2.5,-10,2.5],'#9b65c8','#483251',1.2);
  poly(c,[6,-2.4,13,0,6,2.4],'#f3cfa3');poly(c,[10,-1.1,13,0,10,1.1],'#382b3f');
  rect(c,-10,-2,2.8,4,'#dda4ba');line(c,[-6,-1,5,-1],'#ead4ff',1);c.restore();
}
function effect(c:Ctx,e:Effect){
  const t=clamp(e.ageMs/Math.max(1,e.lifeMs),0,1),color=hex(e.color),s=e.size??1;c.save();c.translate(e.x,e.y);c.globalAlpha=Math.min(1,(1-t)*2.6);c.lineJoin='round';
  // size may express a radius or a multiplier depending on the emitter.
  const radius=(base:number)=>(s>4?Math.min(85,s):base*clamp(s,.65,2.8))*(.72+.5*Math.sin(t*Math.PI*.83));
  if(e.kind==='downCast'){
    const prep=e.character?DOWN_SPECIALS[e.character].windupMs:180,q=clamp(e.ageMs/prep,0,1);
    const r=8+12*(1-q)+7*Math.max(0,t-.55);c.scale(e.facing??1,.68);c.rotate(-.2+t*.28);
    for(let i=0;i<4;i++){c.rotate(TAU/4);line(c,[r+4,-3,r,0,r+3,1],INK,2.8);line(c,[r+4,-3,r,0,r+3,1],color,1.45);}
  }else if(e.kind==='coffeeDash'){
    c.scale(e.facing??1,1);c.globalAlpha*=.64*(1-t);const d=5+15*t;
    poly(c,[-d-13,4,-d+2,-2,4,-3,9,0,2,4,-d,3],'#915834','#553c34',.9);
    line(c,[-d-8,2,-d,-.5,1,-1],'#f3c580',1.4);ellipse(c,-d-11,6+4*t,2.5,1.3,'#a97547');
  }else if(e.kind==='pencilRain'){
    c.scale(e.facing??1,1);for(let i=0;i<5;i++){c.save();c.rotate((10+i*15)*Math.PI/180);
      const y=-6-13*t,len=(1-t)*(6+i%2*4);line(c,[0,y,0,y-len],color,2.4);c.restore();}
  }else if(e.kind==='coffeeBurst'){
    const r=(e.size??COFFEE_SPECIAL.splashRadius)*(.7+.3*Math.min(1,t*4));
    const glow=c.createRadialGradient(0,0,0,0,0,r);glow.addColorStop(0,'rgba(255,225,154,.72)');glow.addColorStop(.48,'rgba(177,106,42,.34)');glow.addColorStop(1,'rgba(95,49,22,0)');
    c.fillStyle=glow;c.beginPath();c.arc(0,0,r,0,TAU);c.fill();
    c.strokeStyle='#f4c379';c.lineWidth=2.5*(1-t)+.5;c.beginPath();c.arc(0,0,r,0,TAU);c.stroke();
    for(let i=0;i<9;i++){const a=i*TAU/9+e.id*.2,d=r*(.4+.5*t),x=Math.cos(a)*d,y=Math.sin(a)*d;ellipse(c,x,y,(3+i%3)*(1-t),2.5*(1-t),i%2?'#8d522d':'#edb36b');}
  }
  else if(e.kind==='jump'){c.scale(1,.48);for(let i=0;i<4;i++){const d=(i-1.5)*(5+9*t);ellipse(c,d,-3-7*t,Math.max(.5,(4-i*.35)*(1-t)),Math.max(.4,3*(1-t)),'#d6d5b9');}line(c,[-12*t-2,0,-18*t-3,-2],'#899b8b',1.1);}
  else if(e.kind==='beam'){c.scale(e.facing===-1?-1:1,1);const l=e.size??184;poly(c,[0,-2,l*.34,-3,l*.54,-1.5,l*.70,-4,l,0,l*.68,2.8,l*.42,1.6,0,2],color,INK,1);line(c,[0,0,l*.85,0],'#fffae5',2);}
  else if(e.kind==='shot'){c.scale(e.facing===-1?-1:1,1);const l=radius(14);poly(c,[-2,0,l*.26,-l*.38,l*.40,-l*.12,l,-l*.22,l*.62,0,l*.88,l*.34,l*.35,l*.13,l*.15,l*.4],'#ffcf72',INK,1.15);}
  else if(e.kind==='ringout'){const r=radius(44)*(1+t);c.beginPath();c.arc(0,0,r,0,TAU);c.strokeStyle=color;c.lineWidth=Math.max(1,4*(1-t));c.stroke();for(let i=0;i<9;i++){const a=i*TAU/9;line(c,[Math.cos(a)*(r+3),Math.sin(a)*(r+3),Math.cos(a)*(r+10),Math.sin(a)*(r+10)],color,2);}}
  else {const r=radius(e.kind==='burst'?34:20);burst(c,r,e.kind==='burst'?10:7,e.id,color,INK);burst(c,r*.60,6,e.id+.62,'#fff4ba');for(let i=0;i<4;i++){const a=e.id+i*1.7;line(c,[Math.cos(a)*(r+1),Math.sin(a)*(r+1),Math.cos(a)*(r+5+t*5),Math.sin(a)*(r+5+t*5)],INK,1.15);}}
  c.restore();
}
function originalEffect(c:Ctx,fx:Effect):boolean {
 const frame=fx.ageMs/(1000/30);c.save();c.translate(fx.x,fx.y);let drawn=false;
 if(fx.kind==='burst'){
  const size=Math.sqrt(Math.max(1,(fx.size??45)**2-400))/10;
  if(frame<4)drawn=drawOriginalAtWidth(c,assetId('BoomStar'),size*50,frame)||drawn;
  if(frame<21)drawn=drawOriginalAtWidth(c,assetId('BoomWave'),size*2,frame)||drawn;
  if(frame<8)for(let i=0;i<Math.ceil(size);i++){c.save();c.translate(Math.sin(fx.id+i*3.1)*size*5,Math.cos(fx.id+i*2.7)*size*5);drawn=drawOriginalAtWidth(c,assetId('BoomMatter'),size,frame)||drawn;c.restore();}
 }else if(fx.kind==='hit'){
  drawn=drawOriginal(c,assetId('PunchDamage'),'red',frame);
  if(fx.ageMs<80){
   const t=fx.ageMs/80,r=5+13*t;c.globalAlpha=1-t;c.rotate((fx.facing??1)*.2);
   for(let i=0;i<6;i++){c.rotate(TAU/6);line(c,[r,0,r+6*(1-t),0],'#fff5c2',2.3);}
   ellipse(c,0,0,4*(1-t),4*(1-t),'#fffdf3');drawn=true;
  }
 }
 else if(fx.kind==='jump')drawn=drawOriginalAtWidth(c,assetId('Puff'),10,frame);
 else if(fx.kind==='ringout'&&fx.lifeMs>400)drawn=drawOriginal(c,assetId('PlayerDeath'),'red',frame);
 c.restore();return drawn;
}
function axis(value:number,extent:number,lo:number,hi:number){return extent*2>=hi-lo?(lo+hi)/2:clamp(value,lo+extent,hi-extent);}

class ArenaCanvas extends Phaser.GameObjects.GameObject {
 constructor(scene:Phaser.Scene,private readonly paint:(context:Ctx)=>void){super(scene,'ArenaCanvas');}
 renderCanvas(renderer:Phaser.Renderer.Canvas.CanvasRenderer){this.paint(renderer.currentContext);}
}
export class ArenaScene extends Phaser.Scene {
  private readonly keyName='arena-paper-'+serial++;
  private surface?:ArenaCanvas;
  private renderDelta=0;
  private paintDurations:number[]=[];
  private paintedFrames=0;
  private garbageDraws=0;
  private sky?:HTMLCanvasElement;
  private distant?:HTMLCanvasElement;
  private towers?:HTMLCanvasElement;
  private tiles=new Map<string,HTMLCanvasElement>();
  private readonly comfortable=new ComfortableCamera();
  private readonly presentation=new ArenaPresentation();
  private blend=1;
  private cam={x:560,y:144,z:1.36};
  private view={x:340,y:-3,width:W/1.36,height:H/1.36};
  private originalReady=false;
  private resourcesReady=false;
  private lastTime=NaN;
  private wasPaused=false;
  constructor(private readonly engine:ArenaEngine, private readonly advance:(deltaMs:number)=>void,private readonly labels:readonly string[]=[],private readonly display:DisplayOptions={cameraMode:'comfortable',quality:'balanced'}){super({key:'ArenaScene'});}
  create(){
    this.surface=new ArenaCanvas(this,c=>{const started=performance.now();this.paint(this.renderDelta,c);this.paintedFrames++;this.paintDurations.push(performance.now()-started);if(this.paintDurations.length>240)this.paintDurations.shift();});
    this.add.existing(this.surface);
    this.scale.on(Phaser.Scale.Events.RESIZE,this.layout,this);this.events.once(Phaser.Scenes.Events.SHUTDOWN,this.dispose,this);this.events.once(Phaser.Scenes.Events.DESTROY,this.dispose,this);
    this.lastTime=NaN;this.wasPaused=false;
    void Promise.all([loadOriginalAssets(this.engine.fighters,this.engine.config.mode==='endurance'),loadOriginalScenes(this.engine.config.stage)]).then(()=>{this.resourcesReady=true;this.wasPaused=false;}).catch(console.error);
  }
  private layout(){this.wasPaused=false;}
  update(_time:number,delta:number){if(this.originalReady)this.advance(delta);this.renderDelta=delta;}
  captureStep(){this.presentation.capture(this.engine);}
  setBlend(value:number){this.blend=value;}
  setDisplay(reframe=false){if(reframe)this.comfortable.reset();this.wasPaused=false;}
  diagnostics(){const sorted=[...this.paintDurations].sort((a,b)=>a-b);return {paintedFrames:this.paintedFrames,paintP95:sorted[Math.floor(sorted.length*.95)]??0,paintMax:sorted.at(-1)??0,renderer:'direct-canvas',garbageDraws:this.garbageDraws,camera:{...this.cam},cameraMode:this.display.cameraMode,resolution:this.game.canvas.width+'x'+this.game.canvas.height,blend:this.blend,renderTime:this.presentation.timeMs,presented:this.presentation.fighters.map(f=>({id:f.id,x:f.x,y:f.y}))};}
  private paint(delta:number,c:Ctx){
    const e=this.engine;
    if(e.paused && this.wasPaused && e.timeMs===this.lastTime)return;
    const snap=!Number.isFinite(this.lastTime)||e.timeMs<this.lastTime,cam=this.cam;
    const frame=this.presentation.frame(e,this.blend),time=frame.timeMs;
    const actors=frame.fighters.filter(f=>f.state!=='eliminated');
    if(actors.length && (!e.paused||snap)){
     if(this.display.cameraMode==='comfortable'){
      if(snap)this.comfortable.reset();
      Object.assign(cam,this.comfortable.update(actors,getStage(e.config.stage).cameraBounds,delta));Object.assign(this.view,this.comfortable.view);
     }else{
      // Original VCamera: actor rectangles + 50 each side; 1/5 view-rectangle smoothing per 25ms.
      const bounds=actors.map(f=>originalFighterBounds(f,e.timeMs));
      const left=Math.min(...bounds.map(b=>b.left))-50,right=Math.max(...bounds.map(b=>b.right))+50;
      let top=Math.min(...bounds.map(b=>b.top))-50,width=right-left,height=Math.max(...bounds.map(b=>b.bottom))+50-top;
      if(width/height>W/H){height=width/(W/H);top-=height/4;}else width=height*(W/H);
      const k=snap?1:1-Math.pow(.8,clamp(delta,0,90)/25),view=this.view,b=getStage(e.config.stage??'rooftop').cameraBounds;
      view.x+=(left-view.x)*k;view.y+=(top-view.y)*k;view.width+=(width-view.width)*k;view.height+=(height-view.height)*k;
      if(view.y+view.height>b.bottom)view.y=b.bottom-view.height;if(view.y<b.top)view.y=b.top;
      if(view.x<b.left)view.x=b.left;if(view.x+view.width>b.right)view.x=b.right-view.width;
      cam.z=W/view.width;cam.x=view.x+view.width/2;cam.y=view.y+view.height/2;
     }
    }
    this.lastTime=e.timeMs;this.wasPaused=e.paused;
    const scale=c.canvas.width/W;c.setTransform(scale,0,0,scale,0,0);c.globalAlpha=1;c.lineJoin='round';c.lineCap='round';
    if(!this.originalReady&&this.resourcesReady)this.originalReady=warmOriginalAssets(c);
    if(!this.originalReady){c.fillStyle='#151515';c.fillRect(0,0,W,H);c.fillStyle='#ffd000';c.font='bold 16px sans-serif';c.textAlign='center';c.fillText('加载角色与场景…',W/2,H/2);return;}
    if(this.originalReady){c.fillStyle='#c9faff';c.fillRect(0,0,W,H);drawOriginalBackground(c,e.config.stage??'rooftop',cam,W,H);}
    const impact=this.display.cameraMode==='comfortable'?0:e.effects.filter(f=>['hit','burst'].includes(f.kind)&&f.ageMs<160).reduce((n,f)=>Math.max(n,(f.kind==='burst'?3:1.3)*(1-f.ageMs/160)),0);
    c.save();c.translate(W/2+Math.sin(e.timeMs*.17)*impact,H/2+Math.cos(e.timeMs*.21)*impact);c.scale(cam.z,cam.z);c.translate(-cam.x,-cam.y);
    const drawTile=(p:Platform)=>{if(p.x>cam.x+W/(2*cam.z)+PAD||p.x+p.width<cam.x-W/(2*cam.z)-PAD)return;const k=p.id+':'+p.width+':'+p.height;let sheet=this.tiles.get(k);if(!sheet){sheet=platformSheet(p);this.tiles.set(k,sheet);}c.drawImage(sheet,p.x-PAD,p.y-PAD,sheet.width/DPR,sheet.height/DPR);};
    if(this.originalReady)drawOriginalScene(c,e.config.stage??'rooftop',time,this.view);
    else for(const p of e.platforms)drawTile(p);
    for(const field of frame.specialFields)specialField(c,field);
    for(const fx of frame.effects)if(fx.kind==='coffeeDash')effect(c,fx);
    for(const f of actors){if(f.grounded)ellipse(c,f.x,f.y-.3,14,1.9,'rgba(52,55,54,.30)');drawFighter(c,f,time);c.fillStyle=['#ed2222','#245eff','#58b900','#efb300'][(f.team??f.id)%4];c.font='bold 7px sans-serif';c.textAlign='center';c.fillText(this.labels[f.id]??(e.config.ai?.[f.id]?'CPU':'P'+(f.id+1)),f.x,f.y-51);poly(c,[f.x-2,f.y-48,f.x+2,f.y-48,f.x,f.y-45],c.fillStyle as string);}
    for(const item of frame.items){if(item.heldBy!==null)continue;c.save();c.translate(item.x,item.y);c.rotate((item.rotation??0)*Math.PI/180);const frame=item.kind==='star'?e.timeMs/33.333%17:item.kind==='mine'?(item.state==='attached'?8:item.state==='flying'?7:1):item.state==='flying'?9:1;if(!drawOriginal(c,assetId(item.kind==='mine'?'MineVisible':item.kind==='grenade'?'GrenadeVisible':'Star'),'red',frame)){c.fillStyle='#ffc928';c.fillRect(-4,-4,8,8);}c.restore();if(item.state==='waiting'){c.save();c.translate(item.x,item.y-30+Math.sin(e.timeMs*.01)*2);drawOriginal(c,assetId('ItemIndicator'));c.restore();}}
    for(const b of frame.projectiles){if(b.downSpecial&&b.kind==='pencil'){specialPencil(c,b);continue;}c.save();c.translate(b.x,b.y);if(b.kind==='rocket')c.rotate(Math.atan2(b.vy,b.vx)+Math.PI/2);else if(b.kind==='garbage'||b.kind==='pencil')c.rotate((b.rotation??0)*Math.PI/180);else c.scale(b.vx<0?-1:1,1);const frame=b.kind==='garbage'?b.id%6:e.timeMs/33.333%8;const ok=b.kind==='poop'?drawOriginalAtWidth(c,assetId('Poop'),COFFEE_SPECIAL.visualWidth,frame):drawOriginal(c,assetId(PROJECTILE_NAMES[b.kind]??'Bullet'),'red',frame);c.restore();if(ok&&b.kind==='garbage')this.garbageDraws++;if(!ok)projectile(c,b);}
    for(const fx of frame.effects){if(fx.kind==='coffeeDash')continue;if(fx.kind==='downCast'||fx.kind==='pencilRain'||!this.originalReady||!originalEffect(c,fx))effect(c,fx);}
    c.restore();
    for(const f of actors){const sx=(f.x-cam.x)*cam.z+W/2,sy=(f.y-25-cam.y)*cam.z+H/2;if(sx>=10&&sx<=W-10&&sy>=10&&sy<=H-10)continue;const px=clamp(sx,14,W-14),py=clamp(sy,18,H-18);c.save();c.translate(px,py);c.rotate(Math.atan2(sy-H/2,sx-W/2));poly(c,[6,0,-4,-5,-4,5],f.id===0?'#df5d48':'#517f9c','#f4edcc',1);c.restore();}
    c.setTransform(1,0,0,1,0,0);
  }
  private dispose(){
    this.scale.off(Phaser.Scale.Events.RESIZE,this.layout,this);this.events.off(Phaser.Scenes.Events.SHUTDOWN,this.dispose,this);this.events.off(Phaser.Scenes.Events.DESTROY,this.dispose,this);
    this.surface?.destroy();this.surface=undefined;this.tiles.clear();
  }
}
