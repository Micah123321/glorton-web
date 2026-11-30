import type {SuperAttack} from './model';
import {SWORD_RAIN} from './combat-rules';

type Ctx = CanvasRenderingContext2D;
type Attack = Readonly<SuperAttack>;
const TAU=Math.PI*2;
const unit=(v:number)=>Math.max(0,Math.min(1,v));
const paths=new Map<string,Path2D>();

// Only literal silhouettes enter this cache; moving detail uses the simulation clock.
function shape(c:Ctx,d:string,color:string,ink?:string,width=1.5){
 let path=paths.get(d);if(!path){path=new Path2D(d);paths.set(d,path);}
 c.fillStyle=color;c.fill(path);if(ink){c.strokeStyle=ink;c.lineWidth=width;c.stroke(path);}
}
function stroke(c:Ctx,color:string,width:number){c.strokeStyle=color;c.lineWidth=width;c.stroke();}
function oval(c:Ctx,x:number,y:number,rx:number,ry:number,color:string,tilt=0){
 c.beginPath();c.ellipse(x,y,rx,ry,tilt,0,TAU);c.fillStyle=color;c.fill();
}
function arc(c:Ctx,x:number,y:number,r:number,start:number,end:number,color:string,width:number){
 c.beginPath();c.arc(x,y,r,start,end);stroke(c,color,width);
}
function sector(c:Ctx,r:number,from:number,to:number,color:string){
 c.beginPath();c.moveTo(0,0);c.arc(0,0,r,-to,-from);c.closePath();c.fillStyle=color;c.fill();
}
function beam(c:Ctx,a:Attack,t:number,back:boolean){
 const angle=t*Math.PI/2,r=a.range,phase=a.ageMs*.034;
 c.globalAlpha*=.48+.52*unit((1-t)*12);
 if(back){
  sector(c,r,Math.max(0,angle-.48),angle,'rgba(236,65,143,.085)');
  sector(c,r,Math.max(0,angle-.30),angle,'rgba(255,117,185,.19)');
  const batch=r*.30>3;c.beginPath();
  for(let i=0;i<3;i++){const radius=r*(.23+i*.30);if(!batch)c.beginPath();c.moveTo(radius*Math.cos(-angle),radius*Math.sin(-angle));c.arc(0,0,radius,-angle,-Math.max(0,angle-.48+i*.055));if(!batch)stroke(c,'rgba(255,186,225,.78)',1.8);}
  if(batch)stroke(c,'rgba(255,186,225,.78)',1.8);
  return;
 }
 c.rotate(-angle);const w=a.radius*(1+.06*Math.sin(phase));
 c.save();c.scale(r/100,w/10);
 shape(c,'M0 0 Q3 -8 12 -9 L93 -7 Q99 -6 100 0 Q99 6 93 7 L12 9 Q3 8 0 0Z','rgba(237,47,130,.60)');
 shape(c,'M0 0 Q4 -6 13 -6.3 L95 -4.8 L100 0 L95 4.8 L13 6.3 Q4 6 0 0Z','#ff94c5');
 shape(c,'M0 0 L10 -3.5 L90 -2.4 L100 0 L90 2.4 L10 3.5Z','#fff8fc');c.restore();
 for(let i=0;i<4;i++){const x=(a.ageMs/240+i*.25)%1*r;c.beginPath();c.moveTo(x,-w*(.58+.12*Math.sin(phase+i)));c.lineTo(Math.min(r,x+24),-w*.58);stroke(c,'#ffe4f5',1.5);}
 oval(c,4,0,13,10,'#ff68ac');oval(c,5,0,9,6,'#fff7fd');
}
function rocket(c:Ctx,a:Attack){
 c.save();c.translate(-25,0);c.scale(1+.14*Math.sin(a.ageMs*.037),1);
 shape(c,'M4 -7 Q-8 -14 -26 -10 L-19 -5 L-50 -2 L-37 1 L-57 7 L-20 5 L-26 11 Q-9 10 4 7Z','rgba(241,93,53,.82)');
 shape(c,'M1 -4 Q-11 -7 -22 -4 L-16 -2 L-41 2 L-16 2 L-22 5 Q-7 6 1 3Z','#ffcf63');
 shape(c,'M2 -2 L-15 -1 L-24 1 L2 2Z','#fff8da');c.restore();
 shape(c,'M-25 -5 L-36 -15 Q-29 -17 -23 -15 L-8 -8 L-8 8 L-23 15 Q-29 17 -36 15 L-25 5Z','#e4775e','#593942',2);
 shape(c,'M-30 -6 L-22 -9 Q-4 -13 13 -9 Q25 -6 34 0 Q24 7 13 9 Q-4 12 -22 9 L-30 6Z','#f4cd93','#573740',2);
 shape(c,'M12 -9 Q25 -6 34 0 Q24 7 13 9 Q18 0 12 -9Z','#fb886d','#753e42',1.3);
 shape(c,'M-28 -6 L-21 -8 L-21 8 L-28 6Z','#69706d','#493f41');
 shape(c,'M-17 -6 Q-1 -10 9 -7 L12 -4 Q-3 -6 -17 -3Z','#fff2cf');
 shape(c,'M-6 3 Q-10 -3 -4 -4 Q1 -4 1 -1 Q3 -5 7 -4 Q11 -1 7 3 L1 7Z','#d86a67');
 shape(c,'M0 -3 Q0 -8 7 -8 Q5 -4 0 -3Z','#4f8167');
}
function dash(c:Ctx,a:Attack,t:number){
 const len=Math.min(190,25+a.range*t),phase=a.ageMs*.035;
 c.save();c.scale(len/100,1);
 shape(c,'M5 -4 L-24 -15 L-14 -6 L-79 -11 L-47 -2 L-100 2 L-44 5 L-65 13 L-18 7 L-28 13 L3 5Z','rgba(58,155,246,.37)');c.restore();
 for(let k=0;k<3;k++){
  c.beginPath();c.moveTo(5,0);
  for(let i=1;i<=9;i++){const u=i/9,dy=Math.sin(phase+k*2+i*5)*11*(1-u*.44)+(k-1)*6;c.lineTo(-len*u,dy);}
  stroke(c,'#387db7',k===1?6:3);stroke(c,k===1?'#f7ffff':'#90f4ff',k===1?2.8:1.3);
 }
 arc(c,0,0,12,-1.25,1.23,'#d3fcff',3);
}
function shock(c:Ctx,a:Attack,t:number){
 const r=a.radius*(.18+.82*Math.sin(t*Math.PI*.5)),phase=a.ageMs*.025;
 c.globalAlpha*=unit((1-t)*4);oval(c,0,0,r,r,'rgba(55,156,255,.12)');arc(c,0,0,r,0,TAU,'rgba(87,210,255,.74)',1.8);
 // Small spokes can overlap: preserve their original per-spoke compositing there.
 const batch=r>=80;c.beginPath();
 for(let i=0;i<9;i++){
  c.save();c.rotate(i*TAU/9+a.id*.17);const h=4+3*Math.sin(phase+i);
  if(!batch)c.beginPath();c.moveTo(r*.18,0);c.lineTo(r*.53,-h);c.lineTo(r*.46,h);c.lineTo(r*.77,-h*.6);c.lineTo(r*.72,h*.2);c.lineTo(r,0);
  if(!batch){stroke(c,'#397bb9',4.6);stroke(c,'#d5ffff',2);}c.restore();
 }
 if(batch){stroke(c,'#397bb9',4.6);stroke(c,'#d5ffff',2);}
 oval(c,0,0,r*.19,r*.19,'#ddfbff');
}
function peachBlast(c:Ctx,a:Attack,t:number){
 const r=a.radius*(.20+.8*Math.sin(t*Math.PI*.5));c.globalAlpha*=unit((1-t)*3.2);
 oval(c,0,0,r,r,'rgba(248,132,69,.13)');arc(c,0,0,r,0,TAU,'#ef9765',2);
 for(let i=0;i<10;i++){
  c.save();c.rotate(i*TAU/10+a.id*.27);const d=r*(.38+(i%3)*.055),s=r*(.19+(i%2)*.04);
  oval(c,d,0,s,s*.85,'#b85a57');oval(c,d-1,-1,s*.85,s*.68,'#ff9b59');
  c.beginPath();c.moveTo(r*.74,1);c.lineTo(r*(.87+(i%3)*.04),-3);stroke(c,'#ffe49a',2);c.restore();
 }
 c.scale(r/100,r/100);
 shape(c,'M-74 -19 L-30 -21 L-39 -54 L-9 -33 L8 -70 L19 -33 L56 -48 L40 -13 L78 -3 L43 12 L55 44 L20 32 L4 63 L-9 37 L-45 52 L-32 17 L-69 20 L-43 1Z','#ffc663');
 shape(c,'M-44 -13 L-17 -12 L-15 -35 L2 -19 L22 -36 L20 -12 L48 -4 L22 6 L30 28 L7 18 L-7 37 L-12 14 L-35 21 L-23 3Z','#fff1b3');
}
export function drawVoidPortal(c:Ctx,x:number,y:number,facing:number,age:number,remaining:number){
 const open=.66+.34*unit(Math.min(age,remaining)/110),phase=age*.006;
 c.save();c.translate(x,y-2);c.scale(facing*open,open);
 oval(c,0,1,34,7,'rgba(85,35,117,.24)');oval(c,0,0,29,8,'#513267');oval(c,0,-1,26,6.5,'#b06be5');oval(c,0,-1,22,5,'#211728');
 for(let i=0;i<3;i++){
  const p=(age/520+i/3)%1;c.save();c.translate(0,-2-21*p);c.scale(1,.28);c.rotate(phase+i*2);
  arc(c,0,0,25-13*p,0,Math.PI*1.28,'rgba(185,115,236,.82)',2.7);c.restore();
 }
 for(let i=0;i<6;i++){
  const p=(age/640+i*.167)%1;c.save();c.translate((i%2?1:-1)*(30-20*p),-29*(1-p)-2);c.rotate(phase+i);
  shape(c,'M0 -3 L2 0 L0 4 L-2 0Z',i%2?'#c891ef':'#56306b');c.restore();
 }
 c.beginPath();c.moveTo(30,-3);c.lineTo(37,0);c.lineTo(30,2);stroke(c,'#c885f3',1.8);c.restore();
}
function flame(c:Ctx,a:Attack,t:number){
 const phase=a.ageMs*.026,length=a.range*(.77+.23*unit(a.ageMs/75));
 c.globalAlpha*=.48+.52*unit((1-t)*6);c.scale(length/100,a.radius/34*(.94+.06*Math.sin(phase)));
 shape(c,'M0 0 Q9 -5 18 -4 Q28 -6 36 -17 L34 -10 Q44 -9 54 -24 Q56 -17 49 -11 Q69 -19 71 -33 Q77 -24 65 -13 Q80 -12 92 -25 Q93 -16 83 -8 Q94 -8 100 -16 Q98 -2 86 3 L96 4 Q85 14 72 11 Q80 16 91 13 Q79 26 60 19 Q65 25 73 27 Q57 29 46 18 L48 24 Q36 21 27 11 Q31 17 35 18 Q19 15 13 7 Q6 4 0 3Z','rgba(217,66,48,.83)');
 shape(c,'M0 1 Q14 -3 22 -2 Q33 -4 41 -12 L38 -6 Q50 -6 60 -18 Q60 -12 56 -7 Q73 -12 79 -21 Q77 -10 70 -4 Q85 -7 91 -12 Q89 -2 78 3 L85 4 Q77 9 62 8 Q67 15 73 16 Q57 18 46 11 L51 16 Q36 14 27 7 Q13 6 0 2Z','#ffad49');
 shape(c,'M0 1 Q20 -3 30 -1 L44 -7 L39 -2 Q56 -3 68 -10 Q63 -2 55 1 L66 2 Q55 7 42 4 L47 8 Q32 7 25 4 Q12 3 0 2Z','#fff0a1');
 for(let i=0;i<7;i++){const u=(a.ageMs/260+i*.145)%1;oval(c,35+63*u,(i%2?1:-1)*(8+u*16+4*Math.sin(i+phase)),1.1+.6*(1-u),1.4,i%2?'#ffc666':'#ef7847');}
}
function coffeeCharge(c:Ctx,a:Attack){
 const phase=a.ageMs*.012;
 c.save();c.translate(0,18);c.scale(1,.40);
 c.beginPath();for(let i=0;i<3;i++){const angle=phase+i*TAU/3;c.moveTo(21*Math.cos(angle),21*Math.sin(angle));c.arc(0,0,21,angle,angle+1.3);}stroke(c,'#edb971',2.6);
 c.restore();
 for(let i=0;i<5;i++){const u=(a.ageMs/220+i*.2)%1;oval(c,Math.sin(phase+i*2.4)*(14+6*u),18+19*u,2.4-u,4-2*u,i%2?'#ac7049':'#efc28c');}
}
function coffeeBomb(c:Ctx,a:Attack){
 c.rotate(Math.atan2(a.vy,a.facing*a.vx));
 for(let i=0;i<6;i++){const u=(a.ageMs/240+i/6)%1;oval(c,-14-u*46,Math.sin(i*2.3+u*2)*(4+8*u),4.4-u*2.9,2.5-u*1.4,i%2?'#b17245':'#eab779');}
 shape(c,'M-38 -5 Q-23 -1 -22 -9 L-13 -6 Q-5 -22 11 -17 Q23 -14 23 -2 Q25 11 12 16 Q1 21 -12 13 Q-19 8 -28 13 L-24 7 L-36 8 Q-25 3 -22 1Z','#945331','#59382e',2);
 shape(c,'M-14 -4 Q-8 -17 6 -15 Q17 -14 20 -5 Q8 -12 1 -6 Q-4 -2 -14 -4Z','#edbf7f');
 oval(c,4,1,10,6,'#633928',-.58);c.beginPath();c.moveTo(-3,5);c.bezierCurveTo(5,5,1,-3,11,-3);stroke(c,'#e4ae70',1.7);
}
function coffeeSplash(c:Ctx,a:Attack,t:number){
 const r=a.radius*(.26+.74*Math.sin(t*Math.PI*.5));c.globalAlpha*=unit((1-t)*3.8);oval(c,0,0,r,r,'rgba(187,132,60,.10)');
 for(let i=0;i<10;i++){
  c.save();c.rotate(i*TAU/10+a.id*.16);const d=r*(.45+(i%3)*.055),tip=r*(.68+.09*(i%3));
  c.beginPath();c.moveTo(r*.15,-5);c.bezierCurveTo(d,-r*.19,d*.8,r*.16,tip,-r*.04);stroke(c,'#76442f',Math.max(2,r*(.13-.065*t)));stroke(c,'#cb9257',Math.max(1,r*.046));
  oval(c,tip,-r*.04,4.5,3.4,'#835036');oval(c,r*.95,-r*.08,3.4,2.3,'#d8a263');arc(c,0,0,r,-.25,.02,'#dca76c',2);c.restore();
 }
 oval(c,0,0,r*.24,r*.22,'#9a613f');arc(c,0,0,r*.17,2.9,5.9,'#f6d79b',2.5);
}
function sword(c:Ctx,a:Attack){
 c.scale(1,.51);
 c.rotate(Math.atan2(a.vy,a.facing*a.vx));
 shape(c,'M-86 0 L-35 -5 L-45 -7 L-8 -4 L13 0 L-12 4 L-56 6 L-43 3Z','rgba(150,79,221,.48)');
 shape(c,'M-66 0 L-28 -2 L-9 -1 L-9 1 L-34 2Z','#cea1ff');
 shape(c,'M-12 -3 L16 -4.1 L29 -2.8 L40 0 L27 3.5 L-12 3Z','#dce8ff','#513453',1.6);
 shape(c,'M-10 0 L40 0 L27 3.3 L-10 2.8Z','#9990c3');shape(c,'M-10 -2 L17 -3.2 L28 -2.1 L20 -1 L-10 -.4Z','#fcf8ff');
 shape(c,'M-27 -2 L-13 -2 L-13 2 L-27 2Z','#554060','#392a45',1);
 c.beginPath();for(let i=0;i<3;i++){c.moveTo(-25+i*4,1.6);c.lineTo(-22+i*4,-1.6);}stroke(c,'#cd97db',1);
 shape(c,'M-17 -8 L-14 -6 L-11 -3 L-10 0 L-11 3 L-14 6 L-17 8 L-16 3 L-14 0 L-16 -3Z','#f4c982','#614256',1.2);
 shape(c,'M-31 0 L-28 -3 L-25 0 L-28 3Z','#edc2ff','#5d3c6e',1);
}

// Draw broad volumes behind fighters; keep the narrow beam and projectiles in front.
export function drawSuperAttack(c:Ctx,a:Attack,back:boolean){
 if(a.kind==='void')return; // The scene anchors the portal at the owner's feet.
 const behind=a.kind==='electricDash'||a.kind==='electricBurst'||a.kind==='coffeeBurst'||a.kind==='flame'||!!a.exploded||!!a.charging;
 if(a.kind!=='beam'&&back!==behind)return;
 const t=unit(a.ageMs/Math.max(1,a.lifeMs));
 c.save();c.translate(a.x,a.y);c.scale(a.facing,1);c.lineJoin='round';c.lineCap='round';
 switch(a.kind){
  case 'beam':beam(c,a,t,back);break;
  case 'rocket':if(a.exploded)peachBlast(c,a,t);else rocket(c,a);break;
  case 'electricDash':dash(c,a,t);break;
  case 'electricBurst':if(a.character==='peach')peachBlast(c,a,t);else shock(c,a,t);break;
  case 'flame':flame(c,a,t);break;
  case 'coffeeBomb':if(a.charging)coffeeCharge(c,a);else coffeeBomb(c,a);break;
  case 'coffeeBurst':if(a.character==='peach')peachBlast(c,a,t);else coffeeSplash(c,a,t);break;
  case 'swordRain':{
   const color=a.rainSuper?'#ffe1a3':'#d4a5ff',pulse=.85+.15*Math.sin(a.ageMs*.025);
   if(a.rainSuper)c.rotate(-Math.PI/2);
   // Match the emitter lanes for both vertical rain and horizontal volleys.
   const spacing=a.rainSuper?SWORD_RAIN.superSpacing:SWORD_RAIN.spacing;
   c.scale(1,.3);c.beginPath();
   for(let i=0;i<SWORD_RAIN.count;i++){const x=(i-(SWORD_RAIN.count-1)/2)*spacing;c.moveTo(x+12*pulse,0);c.ellipse(x,0,12*pulse,12*pulse,0,0,TAU);}
   c.fillStyle=a.rainSuper?'rgba(255,203,110,.12)':'rgba(174,111,240,.12)';c.fill();
   c.beginPath();for(let i=0;i<SWORD_RAIN.count;i++){const x=(i-(SWORD_RAIN.count-1)/2)*spacing;c.moveTo(x+11*pulse,0);c.arc(x,0,11*pulse,0,TAU);}stroke(c,color,2);
   c.beginPath();for(let i=0;i<SWORD_RAIN.count;i++){const x=(i-(SWORD_RAIN.count-1)/2)*spacing;c.moveTo(x+6,0);c.arc(x,0,6,0,TAU);}stroke(c,'#fcf1ff',1);
   break;
  }
  case 'sword':sword(c,a);break;
 }
 c.restore();
}
