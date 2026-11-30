import type {Fighter,Effect,FormEntity,Platform} from './model';
import {path,line,circle,batchAccessory,batchMotif,batchEntity,batchImpact,batchStance} from './batch-b-art';
import {getForm,type FormId} from './forms';
import {originalFighterBodyBounds} from './original-assets';
import {FORM_TUNING} from './skill-definitions';
import {B2_TUNING} from './batch-b2-tuning';

type Ctx=CanvasRenderingContext2D;
const TAU=Math.PI*2;
const color=(value:number)=>'#'+value.toString(16).padStart(6,'0');
function blade(c:Ctx,x:number,y:number,angle:number,size=1){c.save();c.translate(x,y);c.rotate(angle);c.scale(size,size);path(c,[0,-19,3,-9,2,7,-2,7,-3,-9],'#f1f1ff','#796095');line(c,[-6,7,6,7],'#d5b666',2);line(c,[0,8,0,14],'#63506e',3);c.restore();}

export function drawFormAccessory(c:Ctx,f:Fighter&{form?:FormId},time:number){
 const form=getForm(f.character,f.form);if(form.id==='classic'||f.state==='eliminated'||(f.voidMs??0)>0)return;
 const b=originalFighterBodyBounds(f,time),w=Math.max(26,b.right-b.left),h=Math.max(30,b.bottom-b.top),cx=(b.left+b.right)/2,cy=(b.top+b.bottom)/2;
 c.save();c.translate(cx,cy);c.scale(f.facing*Math.min(1.4,w/40),Math.min(1.3,h/44));c.lineJoin='round';c.lineCap='round';
 const accent=color(form.color);
 if(form.id==='thorn_queen'){
  path(c,[-18,-16,-15,-28,-7,-22,0,-32,7,-22,15,-28,18,-16],accent);
  line(c,[-17,-6,-22,1,-18,9,-21,17],'#3a6b43',3);line(c,[17,-6,22,1,18,9,21,17],'#3a6b43',3);
  for(const side of [-1,1]){path(c,[side*19,2,side*28,-1,side*21,8],'#86ad64');path(c,[side*19,12,side*26,18,side*17,18],'#557e44');}
  circle(c,0,-22,2.5,'#ffeab3');
 }else if(form.id==='demolition'){
  line(c,[-21,-12,21,-12],'#503d2b',5);for(const x of [-10,10]){path(c,[x-8,-17,x+8,-17,x+8,-6,x-8,-6],'#e7b24e');path(c,[x-5,-14,x+5,-14,x+5,-9,x-5,-9],'#a8e0df');}
  line(c,[-18,12,18,12],'#69513b',6);for(const x of [-13,0,13])path(c,[x-4,10,x+4,10,x+4,19,x-4,19],'#e2ad43');
 }else if(form.id==='scrap_fortress'){
  path(c,[-22,-16,-15,-21,-10,-10,-15,10,-22,8],'#91a393');path(c,[17,-18,25,-13,26,13,17,19,12,8,12,-9],'#b9c7b5');
  for(const y of [-10,2,13])circle(c,20,y,1.8,'#455b54');line(c,[-14,18,15,18],'#455b54',4);
 }else if(form.id==='double_espresso'){
  path(c,[-18,-7,18,-7,16,7,-16,7],'#342e2c');line(c,[-16,-5,16,-5],accent,2);line(c,[-16,5,16,5],accent,2);
  circle(c,0,-1,7,'#f4e0a9');line(c,[0,-1,3,-5],'#6f4830',1.7);
  for(let i=0;i<3;i++){c.strokeStyle='#f3debc';c.lineWidth=1.5;c.beginPath();const x=-9+i*9;c.moveTo(x,-21);c.bezierCurveTo(x-4,-25,x+4,-29,x+Math.sin(time*.004+i)*2,-33);c.stroke();}
 }else if(form.id==='magnetic_core'){
  c.save();c.rotate(-.35);c.beginPath();c.ellipse(0,0,27,10,0,0,TAU);c.strokeStyle='#e2ebdf';c.lineWidth=3;c.stroke();c.restore();
  path(c,[-22,-12,-12,-12,-12,10,-22,10],'#dd716b');path(c,[12,-12,22,-12,22,10,12,10],'#699fc8');
  line(c,[-20,-1,-14,-1],'#fff8de',1.8);line(c,[-17,-4,-17,2],'#fff8de',1.8);line(c,[14,-1,20,-1],'#fff8de',1.8);
 }else if(form.id==='sword_master'){
  path(c,[-16,7,0,15,16,7,12,24,0,19,-12,24],'#eee8f6','#856d9b');
  for(let i=-1;i<=1;i++)blade(c,i*19,-13+Math.sin(time*.003+i)*2,i*.22,.75);
 }else batchAccessory(c,form.id,time);
 c.restore();
}

export type FormVisualEntity=Pick<FormEntity,'id'|'kind'|'owner'|'x'|'y'|'ageMs'|'lifeMs'> & Partial<Omit<FormEntity,'kind'>>&{maxHp?:number;state?:string};
export function drawFormEntity(c:Ctx,e:FormVisualEntity,fighters:readonly Fighter[],time:number){
 const owner=fighters.find(f=>f.id===e.owner);if(!owner)return;const form=getForm(owner.character,(owner as Fighter&{form?:FormId}).form),accent=color(form.color),identity=['#ed5555','#5484ed','#72b747','#e3b341'][owner.id%4];
 const kind=e.kind.toLowerCase(),warning=String(e.phase??e.state??'').match(/warn|arm|cast|grow|charge/),r=e.radius??35;if(e.phase==='spent')return;
 c.save();c.translate(e.x,e.y);c.lineJoin='round';c.lineCap='round';
 if(batchEntity(c,e,time,identity)){c.restore();return;}
 if(kind==='garden'){
  const width=e.range||280;c.fillStyle=warning?'rgba(185,54,100,.12)':'rgba(185,54,100,.22)';c.fillRect(-width/2,-65,width,65);
  c.strokeStyle=accent;c.lineWidth=2;c.setLineDash(warning?[5,4]:[]);c.strokeRect(-width/2,-65,width,65);c.setLineDash([]);
  for(let x=-width/2+8;x<width/2;x+=20){const height=warning?6:18+12*Math.sin(time*.012+x);path(c,[x-7,0,x,-height,x+7,0],accent);}
  if((e.stage??0)>=2){for(let x=-width/2+18;x<width/2;x+=36){for(let i=0;i<6;i++){c.save();c.translate(x,-28);c.rotate(i*TAU/6);path(c,[-5,0,0,-22,5,0],accent,'#f4b1ca');c.restore();}circle(c,x,-28,4,'#ffeab3');}}
 }else if(kind==='blastpoint'){
  const final=(e.stage??0)===2,ink=final?'#ffb35e':'#ffe1a4';
  c.fillStyle=final?'rgba(255,130,45,.13)':'rgba(255,206,110,.08)';c.fillRect(-r,-90,r*2,100);
  c.strokeStyle=ink;c.lineWidth=final?2.5:1.5;c.setLineDash([6,4]);c.strokeRect(-r,-90,r*2,100);c.setLineDash([]);
  line(c,[-r,0,r,0],ink,3);for(let x=-r+8;x<r;x+=20)line(c,[x,-1,x+7,-9],ink,2);
  c.font='bold 13px sans-serif';c.textAlign='center';circle(c,0,-62,11,'#33291d',ink);c.fillStyle=ink;c.fillText(String((e.stage??0)+1),0,-57);
  if(e.phase==='active'){c.fillStyle='#fff0ac';c.beginPath();c.ellipse(0,-30,r*.8,48,0,0,TAU);c.fill();}
 }else if(kind.includes('seed')||kind.includes('thorn')||kind.includes('flower')){
  if(kind.includes('seed')){circle(c,0,-5,5,'#ac7844');path(c,[0,-8,7,-15,9,-8],'#77a34b');}
  else {line(c,[-10,0,0,-13,10,0],'#557d43',3);for(let i=0;i<5;i++){const a=i*TAU/5;c.save();c.translate(Math.cos(a)*7,-14+Math.sin(a)*7);c.rotate(a);path(c,[-5,0,0,-8,5,0,0,5],accent);c.restore();}circle(c,0,-14,3,'#ffe49b');}
 }else if(kind.includes('bomb')||kind.includes('mine')||kind.includes('peach')){
  circle(c,0,-7,9,'#e6a354');path(c,[-7,-10,0,-15,7,-10,4,-3,-4,-3],'#efc375');line(c,[2,-16,5,-23,10,-21],'#423b31',2);circle(c,10,-21,2.5,warning?'#ffedb2':'#ed5d44');
 }else if(kind==='guardsword'){const count=e.count??1,orbit=FORM_TUNING.sword.orbitRadius;c.fillStyle='rgba(183,155,223,.06)';c.beginPath();c.arc(0,0,orbit,0,TAU);c.fill();c.strokeStyle='rgba(218,198,251,.45)';c.lineWidth=1;c.stroke();for(let i=0;i<count;i++){const a=time*.004+i*TAU/count;c.strokeStyle='#e0c9ff';c.lineWidth=2;c.beginPath();c.arc(0,0,orbit,a-.45,a);c.stroke();blade(c,Math.cos(a)*orbit,Math.sin(a)*orbit,a+Math.PI/2,.72);}}
 else if(kind.includes('sword')||kind.includes('blade')){blade(c,0,0,Math.atan2(e.vy??0,e.vx??1)+Math.PI/2,1);}
 else if(kind.includes('anchor')||kind.includes('afterimage')||kind.includes('echo')){c.globalAlpha=.55;path(c,[-15,-32,15,-32,12,-5,-12,-5],'#dfbd82');line(c,[16,-26,24,-24,24,-13,14,-10],'#ead4a6',3);circle(c,0,-19,5,'#806247');}
 else if(kind.includes('pole')||kind.includes('magnet')){if(e.stage===1){const distance=e.range??180,d=e.facing??1;c.fillStyle='rgba(105,170,222,.12)';c.fillRect(Math.min(0,-distance*d),-40,distance,80);c.setLineDash([5,4]);line(c,[-distance*d,0,0,0],accent,2);c.setLineDash([]);for(let i=1;i<4;i++){const x=-distance*d*i/4;line(c,[x-d*7,-7,x+d*4,0,x-d*7,7],'#b5e9f5',2);}}path(c,[-8,-28,8,-28,11,-3,-11,-3],accent);line(c,[-5,-18,5,-18],'#fff',2);if((e.facing??1)>0)line(c,[0,-23,0,-13],'#fff',2);circle(c,0,-30,4,'#e8f2ff');}
 else {c.globalAlpha=.6;circle(c,0,-3,Math.min(18,r),accent);}
 if(warning&&kind!=='blastpoint'){c.globalAlpha=.25+.1*Math.sin(time*.018);c.strokeStyle=accent;c.lineWidth=2;c.setLineDash([5,4]);c.beginPath();c.ellipse(0,0,r,Math.min(20,r*.22),0,0,TAU);c.stroke();c.setLineDash([]);}
 c.globalAlpha=1;const labelY=kind.includes('sword')?-24:-37;c.font='bold 9px sans-serif';c.textAlign='center';c.lineWidth=3;c.strokeStyle='#202c35';if(kind!=='guardsword'){c.strokeText('P'+(e.owner+1),0,labelY);c.fillStyle=identity;c.fillText('P'+(e.owner+1),0,labelY);}
 if(e.hp!==undefined&&e.hp>0){c.fillStyle='#28343d';c.fillRect(-12,6,24,3);c.fillStyle=identity;c.fillRect(-12,6,24*Math.max(0,Math.min(1,e.hp/(e.maxHp??({flower:12,seed:12,mine:15,pole:20}[kind]??e.hp)))),3);}
 c.restore();
}

export function drawFormStance(c:Ctx,f:Fighter,time:number,fighters:readonly Fighter[]=[],gravity=.5,platforms:Platform[]=[],stepMs=1000/60){
 const state=f.formState;if(!state||f.state==='eliminated')return;const down=state.down,ultimate=state.ultimate,accent=color(getForm(f.character,f.form).color);
 c.save();c.translate(f.x,f.y);c.lineCap='round';
 if(down?.skillId==='scrap_fortress'&&['stance','push','windup'].includes(down.phase)){
  const {reach,halfHeight,cap}=FORM_TUNING.lid,fill=Math.min(1,(down.absorbedDamage??0)/cap);
  c.save();c.scale(down.lockedFacing,1);c.translate(0,-20);
  const glow=c.createLinearGradient(0,0,reach,0);glow.addColorStop(0,'rgba(139,210,181,.18)');glow.addColorStop(1,'rgba(242,210,119,.04)');c.fillStyle=glow;c.fillRect(0,-halfHeight,reach,halfHeight*2);
  c.strokeStyle='rgba(191,229,203,.65)';c.lineWidth=1.5;c.setLineDash([6,4]);c.strokeRect(0,-halfHeight,reach,halfHeight*2);c.setLineDash([]);
  path(c,[15,-39,39,-32,44,15,29,38,13,24],'#476861','#d5ead5',2.5);path(c,[20,-31,34,-26,38,12,28,27,20,17],'#8daf99','#e7f2d5',1.5);
  for(const y of [-23,-8,7,22])circle(c,25,y,2,'#f3d485','#536d62');
  line(c,[51,-30,62,-18,51,-6],'#d7e9ba',2);line(c,[51,6,62,18,51,30],'#d7e9ba',2);
  c.fillStyle='#233c35';c.fillRect(8,-halfHeight-10,48,5);c.fillStyle=fill>.75?'#fff1a2':'#e6c76e';c.fillRect(8,-halfHeight-10,48*fill,5);
  if(fill>0){c.strokeStyle='#ffe6a1';c.lineWidth=2+fill*2;c.beginPath();c.arc(28,0,40,-1.2,1.2);c.stroke();}
  c.restore();
 }
 if(down?.skillId==='magnetic_core'&&down.phase==='windup'){
  const {controlRange:w,controlHalfHeight:h}=FORM_TUNING.magnetic;c.save();c.scale(down.lockedFacing,1);c.translate(0,-20);
  c.fillStyle='rgba(92,189,224,.1)';c.fillRect(0,-h,w,h*2);c.strokeStyle='#81d8ee';c.lineWidth=1.5;c.setLineDash([4,5]);c.strokeRect(0,-h,w,h*2);c.setLineDash([]);
  for(let x=35;x<w;x+=45){line(c,[x-10,-18,x-16,-18,x-16,18,x-10,18],'#c1f0fa',2);line(c,[x+10,-18,x+16,-18,x+16,18,x+10,18],'#c1f0fa',2);}c.restore();
 }
 if(ultimate?.skillId==='magnetic_core'&&['windup','dash'].includes(ultimate.phase)){
  c.save();c.scale(ultimate.lockedFacing,1);c.translate(0,-20);const charging=ultimate.phase==='windup';
  c.strokeStyle=charging?'#8fdcf1':'#e5fcff';c.lineWidth=charging?2:4;c.beginPath();c.arc(0,0,36,-1.25,1.25);c.stroke();
  for(let i=0;i<4;i++){const x=charging?45+i*30:-25-i*20;line(c,[x-10,-11,x,0,x-10,11],charging?'rgba(135,214,237,.55)':'#84d8ee',2);}
  if(!charging){line(c,[-70,-25,-18,-25],'#8cdaef',3);line(c,[-90,20,-15,20],'#8cdaef',3);}c.restore();
 }
 if(f.form==='scrap_fortress'&&[down,ultimate].some(s=>s&&['windup','stance','push','grab','hold'].includes(s.phase))){c.save();c.strokeStyle='#ffe4a0';c.lineWidth=2;c.strokeRect(-20,-46,40,48);c.restore();}
 if(ultimate?.skillId==='scrap_fortress'&&['windup','grab'].includes(ultimate.phase)){
  c.save();c.scale(ultimate.lockedFacing,1);c.strokeStyle='rgba(218,208,158,.42)';c.lineWidth=1.5;c.beginPath();c.ellipse(0,-20,FORM_TUNING.fortress.pullRadius,FORM_TUNING.fortress.pullHalfHeight,0,-Math.PI/2,Math.PI/2);c.stroke();
  const pulse=(ultimate.phaseElapsedMs%350)/350,x=200-140*pulse;line(c,[x+9,-30,x,-20,x+9,-10],'#e8d99f',2);c.restore();
 }
 if(ultimate?.skillId==='scrap_fortress'&&['windup','grab','hold'].includes(ultimate.phase)){
  c.save();c.scale(ultimate.lockedFacing,1);const reach=ultimate.phase==='hold'?40:FORM_TUNING.fortress.grabRange;line(c,[10,-25,reach-12,-35,reach,-48],accent,5);line(c,[10,-16,reach-12,-8,reach,4],accent,5);c.restore();
 }
 if(ultimate?.skillId==='double_espresso'){for(let i=0;i<3;i++){c.fillStyle=i<(ultimate.remainingUses??0)?'#f0cd79':'#50463a';c.fillRect(-12+i*9,-56,6,5);}}
 batchStance(c,f,time,gravity,platforms,stepMs);
 if(state.root){
  const frost=fighters.find(v=>v.id===state.root!.owner)?.form==='cold_brew',magnetic=state.root.kind==='magnetic',ink=frost?'#bcf3ff':magnetic?'#9be9ff':'#a9cf75';
  c.strokeStyle=ink;c.lineWidth=2;c.fillStyle=(magnetic||frost)?'rgba(100,209,249,.12)':'rgba(150,199,90,.13)';c.fillRect(-18,-44,36,46);
  if(frost){for(const x of [-14,0,14])path(c,[x-7,1,x-4,-10,x+2,-17,x+6,-6,x+7,1],'#95d8ef',ink,1);}
  else if(magnetic){for(const side of [-1,1]){line(c,[side*10,-46,side*21,-46,side*21,-1,side*10,-1],ink,3);}line(c,[-15,-29,15,-29],ink,1);line(c,[-15,-15,15,-15],ink,1);}
  else{for(let i=0;i<3;i++){const y=-8-i*13;line(c,[-19,y,-7,y-6,7,y+1,19,y-6],ink,3);}for(const side of [-1,1])path(c,[side*17,-20,side*25,-28,side*18,-31],ink);}
  const duration=frost?B2_TUNING.ice.rootMs:magnetic?FORM_TUNING.magnetic.rootMs:FORM_TUNING.flower.rootMs,progress=Math.max(0,Math.min(1,(state.root.untilMs-time)/duration));
  c.fillStyle='#20343d';c.fillRect(-18,-53,36,3);c.fillStyle=ink;c.fillRect(-18,-53,36*progress,3);
 }
 c.restore();
}

export function drawFormMotif(c:Ctx,id:FormId,w:number,h:number,t:number,accent:string){
 c.save();c.globalAlpha*=.45;c.strokeStyle=accent;c.lineWidth=2;
 if(id==='thorn_queen'){for(let row=0;row<2;row++){const y=h*(.18+row*.65);line(c,[0,y,w*.25,y-15,w*.5,y+10,w*.75,y-12,w,y],accent,3);for(let x=20;x<w;x+=40)path(c,[x,y,x+8,y-15,x+14,y],accent,accent,1);}}
 else if(id==='demolition'){for(let i=0;i<10;i++){const x=i*w/8-t*30;path(c,[x,0,x+24,0,x-15,h,x-39,h],accent,accent,1);}c.globalAlpha=.7;for(let i=0;i<3;i++)circle(c,w*(.57+i*.14),h*.5,13,accent);}
 else if(id==='scrap_fortress'){for(let i=0;i<5;i++){const x=i*w/4;path(c,[x,0,x+45,0,x+65,h*.5,x+45,h,x,h,x+20,h*.5],accent,accent,1);circle(c,x+28,h*.18,3,'#e7e1c1');circle(c,x+28,h*.82,3,'#e7e1c1');}}
 else if(id==='double_espresso'){for(let i=0;i<3;i++){const x=w*(.45+i*.17);c.beginPath();c.arc(x,h*.52,h*.38,Math.PI*.7,Math.PI*2.3);c.stroke();line(c,[x,h*.52,x+Math.cos(-1+t*2+i*.5)*h*.28,h*.52+Math.sin(-1+t*2+i*.5)*h*.28],accent,3);}}
 else if(id==='magnetic_core'){for(let i=0;i<5;i++){const x=w*(.1+i*.21);line(c,[x-18,h*.3,x,h*.5,x-18,h*.7],accent,4);}for(const x of [w*.12,w*.86]){circle(c,x,h*.5,h*.27,'#172934',accent);line(c,[x-9,h*.5,x+9,h*.5],accent,3);}line(c,[w*.12,h*.5-9,w*.12,h*.5+9],accent,3);}
 else if(id==='sword_master'){for(let i=0;i<6;i++)blade(c,w*(.08+i*.18),h*.5,-.5,Math.max(1,h/45));}
 else batchMotif(c,id,w,h,t,accent);
 c.restore();
}
export function drawFormImpact(c:Ctx,fx:Effect,effects:readonly Effect[]=[]){
 const t=Math.min(1,fx.ageMs/fx.lifeMs),r=Math.max(12,fx.size??35),accent=color(fx.color),tag=fx.effectTag??'';c.save();c.translate(fx.x,fx.y);c.globalAlpha=1-t;c.strokeStyle=accent;c.lineWidth=3*(1-t)+1;
 if(batchImpact(c,fx,t,effects)){c.restore();return;}
 if(fx.form==='thorn_queen') {
  if(tag==='center'){c.fillStyle='rgba(245,133,179,.2)';c.fillRect(-r,-40,r*2,65);for(let x=-r+12;x<r;x+=24){line(c,[x,23,x-5,-10,x,-38],accent,3);for(let i=0;i<5;i++){c.save();c.translate(x,-22);c.rotate(i*TAU/5);path(c,[-4,0,0,-16,4,0],accent,'#ffcfdd');c.restore();}}}
  else if(tag==='flower'){const ring=26+12*t;c.strokeStyle='rgba(217,137,168,.8)';c.lineWidth=2;c.beginPath();c.ellipse(0,-12,ring,ring*.8,0,0,TAU);c.stroke();for(let i=0;i<6;i++){const a=i*TAU/6;c.save();c.translate(Math.cos(a)*ring,-12+Math.sin(a)*ring*.8);c.rotate(a);path(c,[0,-4,8,0,0,4],accent,'#f6c5d9',1);c.restore();}}
  else for(let i=0;i<9;i++){const a=i*TAU/9;c.save();c.rotate(a);path(c,[0,0,7,-r*.35,0,-r*(.6+.4*t),-7,-r*.35],accent,accent);c.restore();}
 }else if(fx.form==='demolition'){
  const radius=r*(.45+.55*t),glow=c.createRadialGradient(0,0,0,0,0,radius);glow.addColorStop(0,'rgba(255,255,213,.95)');glow.addColorStop(.36,'rgba(255,214,95,.8)');glow.addColorStop(.7,'rgba(245,123,42,.45)');glow.addColorStop(1,'rgba(221,63,27,0)');c.fillStyle=glow;c.fillRect(-radius,-radius,radius*2,radius*2);
  c.strokeStyle='#ffeab0';c.lineWidth=3;c.beginPath();c.ellipse(0,0,radius,radius*.8,0,0,TAU);c.stroke();
  for(let i=0;i<10;i++){const a=i*TAU/10,reach=radius*(.85+(i%3)*.06);line(c,[Math.cos(a)*reach*.55,Math.sin(a)*reach*.55,Math.cos(a)*reach,Math.sin(a)*reach],i%2?'#fff9cc':'#ffbc57',3*(1-t)+1);}
 }else if(fx.form==='magnetic_core'&&tag==='magnetBind'){
  c.scale(fx.facing??1,1);const h=FORM_TUNING.magnetic.controlHalfHeight,w=FORM_TUNING.magnetic.controlRange;
  c.fillStyle='rgba(114,221,250,.12)';c.fillRect(0,-h,w,2*h);c.strokeStyle='#b2f0ff';c.lineWidth=2;c.strokeRect(0,-h,w,2*h);
  for(let i=0;i<4;i++){const x=w*(i+.5)/4;line(c,[x-9,-28,x-15,-28,x-15,28,x-9,28],'#d7f8ff',2);line(c,[x+9,-28,x+15,-28,x+15,28,x+9,28],'#d7f8ff',2);}
 }else if(fx.form==='magnetic_core'){
  const radius=r*(.25+.75*t);c.strokeStyle='#b2f0ff';c.lineWidth=4*(1-t)+1;c.beginPath();c.arc(0,0,radius,0,TAU);c.stroke();c.strokeStyle=accent;c.lineWidth=2;c.beginPath();c.arc(0,0,radius*.72,0,TAU);c.stroke();
  for(let i=0;i<8;i++){c.save();c.rotate(i*TAU/8);line(c,[radius-10,-6,radius,0,radius-10,6],'#d8faff',2);c.restore();}
 }else if(fx.form==='sword_master'&&tag==='parrySlash'){
  const reach=9+9*t;c.rotate(-.72);path(c,[-reach,0,-2,-2,reach*1.2,0,2,2],'#fff7df',accent,1);
  line(c,[-3,-4,-7,-9-3*t],'#edceff',2);line(c,[4,4,8,8+3*t],'#edceff',2);
 }else if(fx.form==='double_espresso'){if(tag==='return'){circle(c,0,0,r*(.3+.7*t),'rgba(218,180,107,.12)',accent);}else for(let i=0;i<5;i++)line(c,[-(fx.facing??1)*(15+35*t),-20+i*10,(fx.facing??1)*22,-20+i*10],accent,3);
 }else if(fx.form==='scrap_fortress'){
  c.scale(fx.facing??1,1);const reach=FORM_TUNING.lid.reach,h=FORM_TUNING.lid.halfHeight,x=reach*(.3+.7*t);
  c.fillStyle='rgba(241,220,149,.12)';c.fillRect(0,-h,reach,h*2);c.strokeStyle='#f4e2a4';c.lineWidth=5*(1-t)+2;line(c,[x-14,-h,x,-h*.72,x+8,0,x,h*.72,x-14,h],'#f4e2a4',5*(1-t)+2);
  for(let i=0;i<7;i++){const y=-h+12+i*(h*2-24)/6;line(c,[Math.max(10,x-60),y,x-16,y],'#c3e4cf',2);}
 }else {c.rotate(-.6);line(c,[-20-r*t,0,20+r*t,0],'#f1e9ff',4);line(c,[0,-15-r*t,0,15+r*t],accent,2);}
 c.restore();
}
