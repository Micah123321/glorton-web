import type {Effect,Fighter,Platform} from './model';
import {terrainContact} from './deployables';
import {B1_TUNING} from './batch-b1-tuning';
import {B2_TUNING} from './batch-b2-tuning';
import type {FormId} from './forms';
import type {FormVisualEntity} from './form-art';

type Ctx=CanvasRenderingContext2D;
const TAU=2*Math.PI;
const spectra=['#ff758e','#ffad68','#ffe180','#8de6ae','#88edee','#88afff','#cda3ff'];
const metal='#304046', frost='#9fe7f4', gold='#ffdf95', violet='#c9a0ff';
export function path(c:Ctx,points:number[],fill:string,stroke='#233238',width=1.5){c.beginPath();c.moveTo(points[0],points[1]);for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);c.closePath();c.fillStyle=fill;c.fill();c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
export function line(c:Ctx,points:number[],ink:string,width=2){c.beginPath();c.moveTo(points[0],points[1]);for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);c.strokeStyle=ink;c.lineWidth=width;c.stroke();}
export function circle(c:Ctx,x:number,y:number,r:number,fill:string,stroke='#233238'){c.beginPath();c.arc(x,y,r,0,TAU);c.fillStyle=fill;c.fill();c.strokeStyle=stroke;c.lineWidth=1.3;c.stroke();}
function ring(c:Ctx,x:number,y:number,rx:number,ry:number,ink:string,width=1.5){c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.strokeStyle=ink;c.lineWidth=width;c.stroke();}
function gem(c:Ctx,x:number,y:number,w:number,h:number,ink:string){path(c,[x,y-h,x+w,y-h*.15,x+w*.55,y+h*.55,x,y+h,x-w,y+h*.15,x-w*.65,y-h*.45],ink,'#486272',1.3);line(c,[x-w*.65,y-h*.45,x,y-h*.15,x+w,y-h*.15],'#fff8e1',1);line(c,[x,y-h*.15,x,y+h],'#fff8e1',1);}
function cloud(c:Ctx,x:number,y:number,s:number){c.save();c.translate(x,y);c.scale(s,s);c.beginPath();c.moveTo(-12,3);c.bezierCurveTo(-20,1,-17,-9,-10,-8);c.bezierCurveTo(-8,-20,7,-20,10,-9);c.bezierCurveTo(20,-11,23,3,13,5);c.bezierCurveTo(4,8,-6,7,-12,3);c.fillStyle='#8da6cb';c.fill();c.strokeStyle='#334a65';c.lineWidth=1.8;c.stroke();line(c,[-7,-9,-3,-12,1,-12],'#e4faff',1.5);c.restore();}
function bolt(c:Ctx,x:number,y:number,s:number){c.save();c.translate(x,y);c.scale(s,s);path(c,[0,-11,-7,1,-1,1,-4,12,7,-3,1,-2,5,-11],gold,'#7e6960',1);c.restore();}
function siren(c:Ctx,x:number,y:number,t:number){path(c,[x-5,y,x-4,y-7,x-1,y-9,x+3,y-8,x+5,y],Math.sin(t*.011)>.1?'#ffcc76':'#f47b5a',metal);line(c,[x-6,y+1,x+6,y+1],metal,2.5);}
export function batchAccessory(c:Ctx,id:FormId,time:number){
 const sway=Math.sin(time*.004);
 switch(id){
 case 'aurora':
  line(c,[-16,-16,-8,-21,0,-18,9,-22,17,-16],'#516782',3);
  for(let i=0;i<3;i++)gem(c,(i-1)*9,-22-Math.abs(i%2)*4,4.5,6+i%2*2,spectra[3+ i]);
  for(const d of [-1,1]){c.save();c.translate(d*21,2+sway*2*d);c.rotate(d*.35);gem(c,0,0,3.8,8,d===1?spectra[6]:spectra[1]);c.restore();}break;
 case 'rocket_rider':
  for(const d of [-1,1]){path(c,[d*9,6,d*24,-2,d*20,7,d*25,5,d*19,14,d*10,16],'#b8d4d9',metal);path(c,[d*12,12,d*18,12,d*19,20,d*12,19],'#9b6354',metal);line(c,[d*14,15,d*17,15],gold,1.4);}
  path(c,[-15,6,-4,10,0,16,5,10,14,5,12,13,2,19,-5,16,-13,13],'#f7ead4','#835b46');break;
 case 'recycler':
  siren(c,0,-20,time);line(c,[-15,9,-20,-16,-33,-10,-33,-3],metal,5);line(c,[-15,9,-20,-16,-33,-10],'#e7c169',2.5);circle(c,-20,-16,3,'#c3d3ce');line(c,[-37,-3,-37,2,-34,5,-30,5,-27,1,-27,-3],'#d98462',3);path(c,[13,8,20,5,19,16,12,19],'#eabe69');break;
 case 'cold_brew':
  path(c,[-17,2,17,2,14,16,-13,16],'#397e9b','#26495c');line(c,[-14,6,15,6],frost,2);line(c,[-11,13,12,13],'#ccf7ff',1.5);
  for(const [x,y,a] of [[-8,-20,-.27],[4,-22,.23]]){c.save();c.translate(x,y);c.rotate(a);path(c,[-4,-4,4,-4,5,4,-4,5],frost,'#497e97',1.3);line(c,[-2,2,-2,-2,1,-2],'#fff',1.3);c.restore();}break;
 case 'storm_core':
  c.save();c.rotate(-.25);ring(c,0,2,23,8,'#5487ac',2.8);for(const d of [-1,1])line(c,[d*12,9,d*14,4,d*19,7,d*22,3],gold,2);c.restore();cloud(c,-11,-21+sway*1.6,.55);bolt(c,-14,-12+sway,.46);break;
 case 'shadow_ronin':
  path(c,[-12,4,-21,18,-11,15,-13,20,-2,14,6,15,11,8],'#60546c','#392f45');path(c,[-21,-14,-5,-24,3,-28,20,-15,11,-12,-9,-11],'#b4a07b','#493b36');line(c,[-16,-14,15,-15],'#f2d9a0',1.5);line(c,[10,9,-12,20],metal,5);line(c,[10,9,-12,20],gold,1);line(c,[10,6,13,12],'#f5c668',2.5);line(c,[13,8,18,5],metal,3);break;
 }
}
function marker(c:Ctx,x:number,y:number,r:number,strong=false){
 c.save();c.fillStyle=strong?'rgba(255,191,76,.13)':'rgba(142,200,255,.14)';c.beginPath();c.arc(x,y,r,0,TAU);c.fill();c.setLineDash([7,4]);ring(c,x,y,r,r,strong?gold:'#9ee1ff',2);c.setLineDash([]);for(let i=0;i<4;i++){const d=i*Math.PI/2;line(c,[x+Math.cos(d)*(r-6),y+Math.sin(d)*(r-6),x+Math.cos(d)*(r+2),y+Math.sin(d)*(r+2)],strong?gold:'#f0fcff',2);}c.restore();
}
function lightning(c:Ctx,x1:number,y1:number,x2:number,y2:number,age:number,ink:string,weight:number){
 const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)||1,pts=[x1,y1],frame=Math.floor(age/42);
 for(let i=1;i<6;i++){const k=i/6,bend=Math.sin(i*17+frame*2.6)*Math.min(8,len*.095);pts.push(x1+dx*k-dy/len*bend,y1+dy*k+dx/len*bend);}
 pts.push(x2,y2);line(c,pts,'#435b80',weight+2);line(c,pts,ink,weight);
}
function exhaust(c:Ctx,age:number,length:number,width:number){
 const k=length*(.78+.22*Math.sin(age*.075)),w=width*(.85+.15*Math.cos(age*.097));
 path(c,[0,-w,-k*.64,-w*.65,-k*.46,-w*.22,-k,0,-k*.52,w*.37,-k*.7,w*.65,0,w],'#ff9855','#ad6044',1.2);
 path(c,[0,-w*.55,-k*.67,0,0,w*.55],'#fff1b7','#ffd074',1);
}
// Preview the mounted hull against the same terrain sweep and range limit as flight.
export function rocketAimPath(f:Pick<Fighter,'x'|'y'>,degrees:number,dir:number,gravity:number,platforms:Platform[],stepMs:number){
 const r=B1_TUNING.rocket,a=degrees*Math.PI/180,vx=dir*r.launchSpeed*Math.cos(a),g=gravity*1600;
 let vy=-r.launchSpeed*Math.sin(a),x=0,y=-20,distance=0;const points=[x,y];
 for(let ms=0;ms<r.rideMs;ms+=stepMs){
  const dt=Math.min(stepMs,r.rideMs-ms)/1000,dx=vx*dt,dy=vy*dt+g*dt*dt/2,len=Math.hypot(dx,dy);
  const k=Math.min(1,(r.rideRange-distance)/(len||1)),hit=Math.min(1,terrainContact(platforms,f.x+x,f.y+y,dx*k,dy*k,14,20,true).t);
  x+=dx*k*hit;y+=dy*k*hit;points.push(x,y);distance+=len*k*hit;vy+=g*dt*k*hit;
  if(hit<1||distance>=r.rideRange-1e-7)break;
 }
 return points;
}
function ownerPlate(c:Ctx,e:FormVisualEntity,y:number,identity:string,max:number){
 c.font='bold 9px sans-serif';c.textAlign='center';c.lineWidth=2.5;c.strokeStyle='#26313b';c.strokeText('P'+(e.owner+1),0,y);c.fillStyle=identity;c.fillText('P'+(e.owner+1),0,y);
 if(e.hp!==undefined){c.fillStyle=metal;c.fillRect(-12,y+3,24,3);c.fillStyle=identity;c.fillRect(-11,y+3.5,22*Math.min(1,Math.max(0,e.hp/max)),2);}
}
function rocket(c:Ctx,age:number){
 const tail=4*Math.sin(age*.034);path(c,[-17,-5,-33+tail,-10,-29,-2,-43+tail,2,-25,5,-29,9,-16,5],'#ff9656','#91604a');path(c,[-17,-3,-34+tail,1,-16,4],gold,'#f7bb6c',1);
 path(c,[-21,-5,-22,-15,-9,-11,-4,-6,10,-8,23,-5,34,0,23,6,9,8,-7,7,-21,14,-17,5],'#d5e5df',metal,1.8);path(c,[18,-6,25,-5,34,0,25,5,18,6],'#ec8b68',metal);line(c,[-12,-5,-12,6],metal,2);circle(c,6,-1,3.3,'#83c9dc');line(c,[-5,-8,8,-8],'#925a42',3);
}
function machine(c:Ctx,big:boolean,age:number,hammer:boolean){
 c.save();c.scale(big?1.5:1,big?1.5:1);
 path(c,[-17,-6,-11,-12,11,-12,18,-7,16,-1,-13,1],'#4b5957',metal);for(const x of [-10,0,10])circle(c,x,-5,2.2,'#b7bb9c');
 path(c,[-13,-11,-9,-23,5,-25,14,-17,13,-10],'#d9a858',metal);path(c,[-5,-22,4,-23,9,-18,-6,-18],'#a7d6d6',metal);siren(c,-5,-25,age);
 if(big){line(c,[5,-12,19,-10,25,-16],metal,4);path(c,[18,-7,23,-18,26,-19,23,-4,13,-3],'#c4c6ab',metal);const y=hammer?-32:-23;line(c,[-9,-15,-18,-24,-5,y,11,y],metal,3);path(c,[8,y-6,22,y-6,24,y+3,9,y+4],'#8b9e95',metal);}
 else {path(c,[4,-19,21,-21,22,-16,5,-14],'#889f99',metal);line(c,[19,-21,20,-15],'#d9c691',2);}c.restore();
}
export function batchStance(c:Ctx,f:Fighter,time:number,gravity=.5,platforms:Platform[]=[],stepMs=1000/60){
 const marks=f.formState?.b2Chill;if(marks&&Object.values(marks).some(v=>v.untilMs>time)){
  for(const side of [-1,1]){line(c,[side*11,-3,side*16,-11,side*14,-16],'#78d7f4',2);gem(c,side*15,-7,2.5,4,frost);}
 }
 const s=f.formState?.down,u=f.formState?.ultimate;
 if(u?.skillId==='rocket_rider'&&u.phase==='stance'){
  const pts=rocketAimPath(f,u.aimAngle??B1_TUNING.rocket.defaultAngle,u.lockedFacing,gravity,platforms,stepMs);
  c.save();c.setLineDash([5,7]);c.lineDashOffset=-time*.025;line(c,pts,'#784f44',3.2);line(c,pts,'#ffe29a',1.6);c.setLineDash([]);
  const x=pts[pts.length-2],y=pts[pts.length-1];ring(c,x,y,5,5,'#ffdf95',2);c.restore();
 }
 if(s?.skillId==='rocket_rider'&&s.phase==='push'){
  c.save();c.translate(14*s.lockedFacing,-8);c.scale(-s.lockedFacing,1);c.rotate(s.recoilLift?-.46:0);exhaust(c,s.phaseElapsedMs,43,7);c.restore();
 }
 if(s?.skillId==='shadow_ronin'&&s.phase==='stance'){
 c.save();c.translate(0,-20);c.scale(s.lockedFacing,1);const angle=B1_TUNING.shadow.frontDegrees*Math.PI/360;c.beginPath();c.arc(0,0,29,-angle,angle);c.strokeStyle=gold;c.lineWidth=2;c.stroke();const flash=2+Math.sin(time*.022);line(c,[6,7,13,7,16,7-flash],'#fff2bd',2);c.restore();}
}
const {storm,shadow}=B1_TUNING;
const {aurora,ice,recycler}=B2_TUNING;
export function batchEntity(c:Ctx,e:FormVisualEntity,time:number,identity:string):boolean {
 const d=e.facing??1,r=e.radius??1,w=e.range??0,age=e.ageMs;
 switch(e.kind){
 case 'beacon':{
  if(e.phase==='flying'&&e.beaconControlled){
   const pulse=16+2*Math.sin(age*.014);ring(c,0,0,pulse,pulse,'#a6e6ff',1.6);
   for(let i=0;i<4;i++){c.save();c.rotate(i*TAU/4);line(c,[pulse-3,0,pulse+5,0],gold,2.4);c.restore();}
   if(e.vx||e.vy){c.save();c.rotate(Math.atan2(e.vy??0,e.vx??0));line(c,[-10,0,-22,0],'#98dcff',2);c.restore();}
   circle(c,0,0,8,'#5878a9','#def5ff');bolt(c,0,0,.48);ownerPlate(c,e,-27,identity,storm.beaconHp);
  }else{path(c,[-11,9,-7,3,-4,2,-3,-6,3,-6,4,2,8,3,11,9],'#698ca1',metal);ring(c,0,8,14,4,'#9ccae4');ring(c,0,-5,9,3,'#a4e8ff');bolt(c,0,-7,.6);ownerPlate(c,e,-21,identity,storm.beaconHp);}break;}
 case 'stormCloud':{
  cloud(c,0,0,1.15);bolt(c,-5,10,.65);bolt(c,10,9,.4);
  if(e.phase==='warning'&&e.lockX!==undefined&&e.lockY!==undefined){const x=e.lockX-e.x,y=e.lockY-e.y;
   const final=e.stage===2;lightning(c,0,8,x,y,age,final?gold:'#c2efff',1.3);marker(c,x,y,r,final);
   if(e.echoX!==undefined&&e.echoY!==undefined){const ex=e.echoX-e.x,ey=e.echoY-e.y;
    c.setLineDash([2,7]);line(c,[x,y,ex,ey],'#b9d9ff',1.4);c.setLineDash([]);marker(c,ex,ey,r);ring(c,ex,ey,9,9,'#a4dbff',2);bolt(c,ex,ey,.55);
   }
  }break;}
 case 'waveSlash':
  if(e.b1VisualOnly)break;
  c.scale(d,1);path(c,[-10,-r*1.8,-2,-r,3,0,-2,r,-10,r*1.8,-3,0],'#f6d995','#9272a7');line(c,[-16,0,-6,0],violet,1.5);break;
 case 'rideRocket':
  c.scale(Math.sign(e.vx??0)||d,1);c.rotate(Math.atan2(e.vy??0,Math.abs(e.vx??1)));c.translate(0,e.phase==='active'?12:0);rocket(c,age);break;
 case 'mirror':
  c.save();c.rotate(d*.2);gem(c,0,0,r*.57,r*.91,'#a8f4e5');for(const side of [-1,1])gem(c,side*r*.65,0,3.2,r*.52,side>0?spectra[5]:spectra[0]);c.restore();ownerPlate(c,e,-r-9,identity,aurora.mirrorHp);break;
 case 'auroraRay':{
  const a=e.b2Angle??0,main=e.b2Mode==='main',fan=e.b2Mode==='fan';c.rotate(a*Math.PI/180);c.globalAlpha*=Math.max(.08,1-age/Math.max(1,e.lifeMs));
  const index=Math.max(0,aurora.fanAngles.findIndex(deg=>Math.abs(Math.sin(deg*Math.PI/180)-Math.sin(a*Math.PI/180))<.01));
  c.fillStyle=fan?spectra[index]+'5c':'#a9e9fa66';c.fillRect(0,-r,w,r*2);
  if(main||e.b2Mode==='relay'||e.b2Mode==='shatter'){for(let i=0;i<7;i++){const y=r*((i+.5)/7*2-1);line(c,[0,y,w,y],spectra[i],Math.max(1,r*2/7));}}
  else line(c,[0,0,w,0],spectra[index],Math.max(2,r*.85));line(c,[0,0,w,0],'#fffee9',main?3:1.4);
  if(e.b2MirrorId!==undefined){ring(c,0,0,6,r,'#dbfff7',2);for(const x of [w*.27,w*.59])line(c,[x-5,-4,x,0,x-5,4],'#fffde9',1.8);}break;}
 case 'turret':case 'mech':{
  const big=e.kind==='mech';c.save();c.scale(d,1);if(big)c.translate(0,r*.83);if(e.phase==='flying')c.rotate(Math.sin(age*.006)*.2);
  if(big){const hot=Object.values(e.b2Shovel??{}).some(hit=>time>=hit.at&&time-hit.at<150);c.save();c.translate(-20,-13);exhaust(c,age,hot?32:14,hot?6:3);c.restore();}
  machine(c,big,time,big&&(e.lifeMs-age<300||w-(e.distance??0)<40));if(e.b2Overheated)for(let i=0;i<3;i++)line(c,[-8+i*6,-32,-5+i*6,-37-(age*.018+i*4)%7],'#f6b06e',2);c.restore();ownerPlate(c,e,big?-36:-42,identity,big?recycler.mechHp:recycler.turretHp);break;}
 case 'scrapShot':c.rotate(Math.atan2(e.vy??0,e.vx??1));line(c,[-r*3,0,-r,0],'#e7c87d',2);path(c,[-r,-r*.5,0,-r,r,-r*.3,r*.8,r,-r*.7,r*.7],'#a2ada6',metal);break;
 case 'iceZone':{
  if(e.b2Mode==='wave'){c.scale(d,1);path(c,[-r,7,-r*.3,2,0,-r*.8,r*.8,-r,r*.4,-r*.4,r,0,r*.8,8,0,r*.6],'#8bd4e9','#427e96');line(c,[-r,10,0,8,r*.6,4],'#ebfcff',2);break;}
  const mist=e.b2Mode==='mist';c.fillStyle=mist?'rgba(150,226,250,.11)':'rgba(117,209,239,.15)';c.fillRect(-w/2,-50,w,60);line(c,[-w/2,0,w/2,0],identity,3);for(let i=0;i<6;i++){const x=w*((i+.4)/6-.5);line(c,[x-5,-5,x+2,-10,x-1,-14,x+5,-19],frost,1.5);}c.setLineDash([4,5]);c.strokeStyle=frost;c.lineWidth=1;c.strokeRect(-w/2,-50,w,60);c.setLineDash([]);break;}
 case 'iceberg':{
  const warn=e.phase==='warning';c.fillStyle=warn?'rgba(125,206,242,.12)':'rgba(139,230,250,.17)';c.fillRect(-w/2,-120,w,130);c.strokeStyle=warn?frost:'#d6fcff';c.lineWidth=1.5;c.setLineDash(warn?[6,4]:[]);c.strokeRect(-w/2,-120,w,130);c.setLineDash([]);line(c,[-w/2,0,w/2,0],identity,2);
  if(warn){const charge=Math.min(1,(e.phaseMs??age)/ice.warningMs);c.fillStyle='rgba(214,250,255,.36)';c.fillRect(-w/6,-4,w/3,6);line(c,[-w/2,-1,-w/2+w*.5*charge,-1],'#d9faff',3);line(c,[w/2,-1,w/2-w*.5*charge,-1],'#d9faff',3);}
  for(let i=-1;i<=1;i++){const x=i*w/3,b=w/6,h=warn?6+10*Math.min(1,(e.phaseMs??age)/ice.warningMs):(i===0?120:104)*(.82+.18*Math.min(1,(e.phaseMs??0)/60));path(c,[x-b,0,x-b*.7,-h*.31,x-b*.45,-h*.36,x+b*.08,-h,x+b*.68,-h*.53,x+b,0],i===0?'#92e4ef':'#79bbde','#4f829f');path(c,[x+b*.08,-h,x+b*.68,-h*.53,x+b,0,x+b*.12,-h*.12],'#c7f4ff','#79b0c5',1);if(warn){line(c,[x-6,-20,x,-26,x+6,-20],'#d7faff',2);}}
  break;}
 default:return false;
 }return true;
}
export function batchImpact(c:Ctx,fx:Effect,t:number,effects:readonly Effect[]=[]):boolean {
 const r=Math.max(2,fx.size??16),tag=fx.effectTag??'',d=fx.facing??1;
 switch(fx.form){
 case 'rocket_rider':{
  if(tag==='rocketRecoilTrail'){if(fx.ageMs<130){c.scale(-d,1);c.rotate(-.32);c.globalAlpha*=1-fx.ageMs/130;exhaust(c,fx.ageMs+fx.id,22+10*t,4);}break;}
  const k=r*(.32+.68*Math.min(1,t*2));ring(c,0,0,r,r,'#ffcd87',2.4);for(let i=0;i<9;i++){c.save();c.rotate(i*TAU/9);path(c,[0,-k*.15,k*.17,-k*.43,0,-k*(.76+.09*(i%3)),-k*.12,-k*.44],'#ffa960','#dd7753',1);c.restore();}circle(c,0,0,k*.24,'#ffedb9','#ffbd77');break;}
 case 'storm_core':{
  const echo=tag==='stormStrike2'&&effects.some(other=>other.owner===fx.owner&&other.effectTag===tag&&other.id<fx.id&&Math.abs(other.ageMs-fx.ageMs)<1);
  const ink=echo?'#9deeff':tag==='stormStrike2'?gold:'#c2e6ff';ring(c,0,0,r,r,ink,2.5);ring(c,0,0,r*(.2+.76*t),r*(.2+.76*t),ink,1.6);
  if(tag.startsWith('stormStrike')){if(echo){for(let i=0;i<5;i++){const a=i*TAU/5;lightning(c,0,0,Math.cos(a)*r*.7,Math.sin(a)*r*.7,fx.ageMs,ink,2);}}
   else lightning(c,0,-storm.cloudHeight,0,0,fx.ageMs,ink,4.4);}
  else for(let i=0;i<5;i++){c.save();c.rotate(i*TAU/5);line(c,[0,-r*.38,5,-r*.59,0,-r*.63,6,-r*.9],gold,1.7);c.restore();}break;}
 case 'shadow_ronin':{
  if(tag==='moonSlash2'){
   if(fx.ageMs>=shadow.finalVisualMs+22)break;
   const beat=Math.min(2,effects.filter(other=>other.owner===fx.owner&&other.effectTag===tag&&other.id<fx.id&&other.x===fx.x&&other.y===fx.y&&other.ageMs-fx.ageMs<shadow.finalVisualMs*2+45).length);
   const k=Math.min(1,fx.ageMs/shadow.finalVisualMs),reach=Math.max(3,r),tip=reach*(-.42+1.42*Math.min(1,k*2.5+.12));
   c.scale(d,1);c.rotate([-.19,.21,-.06][beat]);c.globalAlpha*=Math.min(1,(1.28-k)*1.6);
   path(c,[-reach,4,-reach*.48,-2,tip,-5,tip-6,0,-reach*.34,5],beat===2?gold:violet,'#684f81',1);line(c,[-reach*.8,2,tip,-4],'#fff8e3',2);break;
  }
  const moon=tag.startsWith('moonSlash'),stage=moon?Number(tag.slice(-1)):0;c.scale(d,1);const a=moon?[.47,-.54,.08][stage]??0:0;c.rotate(a);const size=moon?Math.min(r*.62,48):r;
  path(c,[-size,2,-size*.2,-2,size,-7,size*.6,-1,-size*.25,4],moon?violet:gold,moon?'#704781':'#957044',1);line(c,[-size*.65,0,size*.9,-6],moon?'#f5e5ff':'#fff5d4',1.4);
  break;}
 case 'aurora':for(let i=0;i<7;i++){c.save();c.rotate(i*TAU/7);path(c,[0,-3,2,-r*.55,0,-r,-2,-r*.55],spectra[i],spectra[i],1);c.restore();}break;
 case 'recycler':{
  if(tag==='mechShovel'){const reach=r*(.55+t);c.scale(d,1);line(c,[0,-reach*.75,reach*.32,-reach*.36,reach*.47,0,reach*.32,reach*.36,0,reach*.75],gold,3.2);
   for(const side of [-1,1]){line(c,[3,side*4,reach*.72,side*reach*.46],'#fff2bc',2);line(c,[0,side*6,-reach*.42,side*reach*.62],'#ebad6a',2);}break;}
  const hammer=tag==='mechHammer',k=r*(.3+.7*t);ring(c,0,0,k,k,hammer?gold:'#e5b177',hammer?3:1.5);
  for(let i=0;i<(hammer?10:5);i++){const a=i*TAU/(hammer?10:5);c.save();c.rotate(a);path(c,[0,-k,4,-k*.88,2,-k*.79,-3,-k*.88],i%2?'#9aa9a0':gold,metal,1);c.restore();}break;}
 case 'cold_brew':{
  const mountain=tag==='iceberg';for(let i=-3;i<=3;i++){const x=i*r*.28,y=-r*(mountain?.18:.09)-(r*.22+5)*(1-Math.abs(i)/5)*t;gem(c,x,y,2.5,5,frost);}break;}
 default:return false;
 }return true;
}
export function batchMotif(c:Ctx,id:FormId,w:number,h:number,t:number,accent:string){
 switch(id){
 case 'aurora':for(let i=0;i<7;i++){const y=h*(.25+i*.07);line(c,[0,y,w*.37,y,w*.59,-h*.5+y],spectra[i],2);}gem(c,w*.37,h*.47,h*.13,h*.30,'#9edbd8');break;
 case 'rocket_rider':for(let i=0;i<4;i++){const y=h*(.12+i*.24),x=w*(.64+i*.06+t*.05);path(c,[0,y+8,x-40,y+2,x,y,x-34,y+9],i%2?'#ffce76':accent,accent,1);}break;
 case 'recycler':for(let i=0;i<10;i++){const x=i*w*.13;line(c,[x,h*.85,x+h*.12,h*.67],gold,5);}line(c,[0,h*.20,w*.64,h*.20,w*.74,h*.48,w,h*.48],accent,3);break;
 case 'cold_brew':for(let i=0;i<3;i++){const x=w*(.54+i*.16),base=h*1.2;gem(c,x,base,h*.24,h*(i===1?1.12:.8),frost);}break;
 case 'storm_core':for(let i=0;i<3;i++){const x=w*(.1+i*.38);line(c,[x,-5,x-h*.13,h*.36,x+h*.11,h*.45,x-h*.12,h],gold,3);ring(c,x,h*.78,h*.43,h*.11,accent,2);}break;
 case 'shadow_ronin':for(let i=0;i<3;i++){const x=w*(.1+i*.33);path(c,[x-h*.65,h+5,x+h*.12,h*.24,x+h*.65,-2,x+h*.2,h*.41],i===2?gold:violet,accent,1);}break;
 }
}
