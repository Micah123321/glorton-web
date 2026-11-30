import type {FrameLimit} from './canvas-host';
import type { ArenaEngine } from './engine';
import {ComfortableCamera} from './camera';
import {ArenaPresentation,fighterIdentity,fitHudLabel,starBlinkAlpha,matchStatusText} from './presentation';
import {RemotePresentation,type RemoteHistory} from './remote-presentation';
import type { Effect, Fighter, Projectile, SpecialField } from './model';
import { drawFighter } from './art';
import {drawFormAccessory,drawFormEntity,drawFormStance,drawFormImpact} from './form-art';
import {drawSuperAttack,drawVoidPortal} from './super-art';
import {drawSuperCinematics,activeSuperCinematics,hasActiveSuperCinematics,releaseSuperCinematics} from './super-cinematic';
import {loadOriginalAssets,drawOriginal,drawOriginalAtWidth,assetId,originalFighterBounds,originalFrameCount} from './original-assets';
import {loadOriginalScenes,drawOriginalBackground,drawOriginalScene,ensureOriginalSceneResolution} from './original-scenes';
import {getStage} from './stage';
import {COFFEE_SPECIAL,DOWN_SPECIALS,SWORD_RAIN} from './combat-rules';

type Ctx=CanvasRenderingContext2D;
export interface DisplayOptions {cameraMode:'comfortable'|'classic';quality:'balanced'|'performance'|'sharp';frameLimit?:FrameLimit;}
const PROJECTILE_NAMES:Record<string,string>={bullet:'Bullet',rocket:'Rocket',energy:'EnergyBall',poop:'Poop',pencil:'Pencil',garbage:'Garbage'};
const W=600,H=400,TAU=Math.PI*2, INK='#343d41';
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b));
const hex=(n:number)=>'#'+(n&0xffffff).toString(16).padStart(6,'0');
function rect(c:Ctx,x:number,y:number,w:number,h:number,color:string){c.fillStyle=color;c.fillRect(x,y,w,h);}
function poly(c:Ctx,xy:number[],fill:string,stroke?:string,width=1){
  c.beginPath();c.moveTo(xy[0],xy[1]);for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);c.closePath();c.fillStyle=fill;c.fill();if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
}
function line(c:Ctx,xy:number[],color:string,width=1){c.beginPath();c.moveTo(xy[0],xy[1]);for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);c.strokeStyle=color;c.lineWidth=width;c.stroke();}
function ellipse(c:Ctx,x:number,y:number,rx:number,ry:number,fill:string){c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.fillStyle=fill;c.fill();}
function projectile(c:Ctx,b:Projectile){
  c.save();c.translate(b.x,b.y);c.rotate(Math.atan2(b.vy,b.vx));
  if(b.kind==='bullet'){poly(c,[-13,0,-2,-2,5,-1,7,0,5,1,-2,2],'#ffce73',INK,1);line(c,[-7,0,4,0],'#fff0b2',1.35);}
  else{const k=2*Math.sin(b.ageMs*.06);poly(c,[-6,-3,-15-k,-5,-12,0,-20-k,1,-12,4,-6,3],'#f39459',INK,1);poly(c,[-5,-4,5,-4,11,0,5,4,-5,4,-8,6,-8,-6],'#a8b9aa',INK,1.5);poly(c,[5,-4,11,0,5,4],'#ed735f',INK,1);rect(c,-4,-3,2,6,'#626e69');line(c,[-1,-2,3,-2],'#f4e9bd',1);}
  c.restore();
}
function burst(c:Ctx,r:number,n:number,seed:number,color:string,stroke?:string){c.beginPath();for(let i=0;i<n*2;i++){const a=i*Math.PI/n+seed*.43,k=r*(i%2?.36+.13*Math.sin(i+seed):.78+.20*Math.cos(i*4+seed)),x=Math.cos(a)*k,y=Math.sin(a)*k;if(i)c.lineTo(x,y);else c.moveTo(x,y);}c.closePath();c.fillStyle=color;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=1.4;c.stroke();}}
function ring(c:Ctx,r:number,ink:string,width:number,from=0,to=TAU){c.beginPath();c.arc(0,0,r,from,to);c.strokeStyle=ink;c.lineWidth=width;c.stroke();}
function specialField(c:Ctx,f:SpecialField){
  const age=f.ageMs,left=Math.max(0,f.lifeMs-age);c.save();c.translate(f.x,f.y);
  if(f.kind==='thorns'){
    const r=DOWN_SPECIALS.strawberry.radius*(.2+.8*Math.min(1,age/350));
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
    c.beginPath();for(let i=0;i<6;i++){c.save();c.rotate((i+1)*TAU/6);const k=(phase+i)%3*2;c.moveTo(r*.85,-r*.39);c.lineTo(r-k,-r*.22);c.lineTo(r*.88,-r*.17);c.lineTo(r,0);c.lineTo(r*.93,r*.13);c.restore();}
    c.strokeStyle='#34809b';c.lineWidth=3;c.stroke();c.strokeStyle='#c8f7ff';c.lineWidth=1.45;c.stroke();
  }
  c.restore();
}
function specialPencil(c:Ctx,b:Projectile){
  c.save();c.translate(b.x,b.y);c.rotate(Math.atan2(b.vy,b.vx));
  poly(c,[-42,0,-12,-5,22,0,-12,5],'rgba(191,122,245,.38)');
  poly(c,[-8,-3,12,-3,23,0,12,3,-8,3],'#d9dcff','#72529a',1.2);
  line(c,[-6,0,21,0],'#ffffff',1);line(c,[-9,-7,-9,7],'#d7a6ff',2.5);
  line(c,[-19,0,-10,0],'#614083',3);ellipse(c,-20,0,2.5,2.5,'#e6caff');c.restore();
}
let glowSheet:HTMLCanvasElement|undefined;
function coffeeGlow(){
 if(!glowSheet){const sheet=document.createElement('canvas');sheet.width=sheet.height=256;const c=sheet.getContext('2d')!,g=c.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,'rgba(255,225,154,.72)');g.addColorStop(.48,'rgba(177,106,42,.34)');g.addColorStop(1,'rgba(95,49,22,0)');c.fillStyle=g;c.fillRect(0,0,256,256);glowSheet=sheet;}
 return glowSheet;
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
    c.scale(1,.32);
    for(let i=0;i<SWORD_RAIN.count;i++){c.save();c.translate((i-(SWORD_RAIN.count-1)/2)*SWORD_RAIN.spacing,0);ring(c,10+3*t,color,2*(1-t)+.5);ring(c,6+2*t,'#eee1ff',1);line(c,[0,-10,0,14+30*t],'#c594ed',1.5*(1-t));c.restore();}
  }else if(e.kind==='coffeeBurst'){
    const r=(e.size??COFFEE_SPECIAL.splashRadius)*(.7+.3*Math.min(1,t*4));
    c.drawImage(coffeeGlow(),-r,-r,r*2,r*2);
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
export class ArenaScene {
  private canvas!:HTMLCanvasElement;
  private mount!:HTMLElement;
  private disposed=false;
  private paintDurations=new Float64Array(240);
  private paintCount=0;
  private paintIndex=0;
  private paintedFrames=0;
  private garbageDraws=0;
  private actors:Fighter[]=[];
  private readonly hudLabels=new Map<string,{text:string;width:number}>();
  private readonly overheadTags:{left:number;right:number;y:number}[]=[];
  private loadError='';
  private readonly comfortable=new ComfortableCamera();
  private readonly presentation=new ArenaPresentation();
  private readonly remote=new RemotePresentation();
  setOnlineHistory(source:RemoteHistory){this.remote.use(source);}
  private blend=1;
  private cam={x:560,y:144,z:1.36};
  private view={x:340,y:-3,width:W/1.36,height:H/1.36};
  private originalReady=false;
  private lastTime=NaN;
  private wasPaused=false;
  private aspect=1.5;
  private canvasClientWidth=0;
  private statusLabel={text:'',width:0};
  constructor(private readonly engine:ArenaEngine, private readonly advance:(deltaMs:number)=>void,private readonly labels:readonly string[]=[],private readonly display:DisplayOptions={cameraMode:'comfortable',quality:'balanced'},private readonly mobile:()=>boolean=()=>false){}
  create(canvas:HTMLCanvasElement,mount:HTMLElement){
    this.canvas=canvas;this.mount=mount;this.resize();
    void Promise.all([loadOriginalAssets(this.engine.fighters,this.engine.config.mode==='endurance',!!this.engine.config.starItems),loadOriginalScenes(this.engine.config.stage,this.canvas.width/600)]).then(()=>{
      if(this.disposed)return;this.originalReady=true;this.wasPaused=false;this.resize();
    }).catch(error=>{if(!this.disposed){this.loadError='资源加载失败，请返回后重试';this.wasPaused=false;console.error(error);}});
  }
  resize(){const width=this.mount.clientWidth,height=this.mount.clientHeight;this.canvasClientWidth=this.canvas.clientWidth;const aspect=width>0&&height>0?width/height:this.canvas.width/this.canvas.height;if(Math.abs(aspect-this.aspect)>.002){this.lastTime=NaN;this.comfortable.reset();}this.aspect=aspect;this.wasPaused=false;if(this.originalReady)void ensureOriginalSceneResolution(this.engine.config.stage??'rooftop',this.canvas.width/600).then(()=>{if(!this.disposed)this.wasPaused=false;}).catch(error=>{if(!this.disposed&&error?.name!=='AbortError')console.error(error);});}
  update(_time:number,delta:number){if(this.originalReady)this.advance(delta);}
  render(delta:number,c:Ctx){
    if(this.disposed)return false;
    const started=performance.now(),painted=this.paint(delta,c);
    if(painted){this.paintedFrames++;this.paintDurations[this.paintIndex]=performance.now()-started;this.paintIndex=(this.paintIndex+1)%this.paintDurations.length;this.paintCount=Math.min(this.paintCount+1,this.paintDurations.length);}
    return painted;
  }
  captureStep(){this.presentation.capture(this.engine);}
  setBlend(value:number){this.blend=value;}
  reconcileOnline(update:()=>void){const before=this.engine.fighters.slice();update();this.presentation.reconcile(this.engine,before);}
  setDisplay(reframe=false){if(reframe){this.comfortable.reset();this.lastTime=NaN;}this.wasPaused=false;}
  diagnostics(){const sorted=Array.from(this.paintDurations.subarray(0,this.paintCount)).sort((a,b)=>a-b);return {paintedFrames:this.paintedFrames,paintP95:sorted[Math.floor(sorted.length*.95)]??0,paintMax:sorted.at(-1)??0,superCinematics:this.engine.phase==='playing'?activeSuperCinematics(this.engine.effects).map(e=>({character:e.character,owner:e.owner,ageMs:e.ageMs,durationMs:e.lifeMs})):[],renderer:'direct-canvas',garbageDraws:this.garbageDraws,camera:{...this.cam},view:{...this.view},viewport:{width:600,height:600/this.aspect},cameraMode:this.display.cameraMode,resolution:this.canvas.width+'x'+this.canvas.height,blend:this.blend,remote:this.remote.diagnostics,renderTime:this.presentation.timeMs,presented:this.presentation.fighters.map(f=>({id:f.id,x:f.x,y:f.y,action:f.action,actionMs:f.actionMs,facing:f.facing}))};}
  private paint(delta:number,c:Ctx){
    const e=this.engine,W=600,H=600/this.aspect,frozen=e.paused;
    if(frozen && this.wasPaused && e.timeMs===this.lastTime)return false;
    const snap=!Number.isFinite(this.lastTime)||e.timeMs<this.lastTime,cam=this.cam;
    const frame=this.presentation.frame(e,this.blend,delta),time=frame.timeMs;
    this.remote.apply(frame,delta,frozen);
    const actors=this.actors;actors.length=0;for(const actor of frame.fighters)if(actor.state!=='eliminated')actors.push(actor);
    if(actors.length && (!frozen||snap) && !hasActiveSuperCinematics(frame.effects)){
     if(this.display.cameraMode==='comfortable'){
      if(snap)this.comfortable.reset();
      Object.assign(cam,this.comfortable.update(actors,getStage(e.config.stage).cameraBounds,delta,{width:W,height:H,minimumWidth:this.mobile()?(H>W?320:440):620}));Object.assign(this.view,this.comfortable.view);
     }else{
      // Original VCamera: actor rectangles + 50 each side; 1/5 view-rectangle smoothing per 25ms.
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
      for(const actor of actors){const b=originalFighterBounds(actor,time);left=Math.min(left,b.left);right=Math.max(right,b.right);top=Math.min(top,b.top);bottom=Math.max(bottom,b.bottom);}
      left-=50;right+=50;top-=50;let width=right-left,height=bottom+50-top;
      if(width/height>W/H){height=width/(W/H);top-=height/4;}else width=height*(W/H);
      const k=snap?1:1-Math.pow(.8,clamp(delta,0,90)/25),view=this.view,b=getStage(e.config.stage??'rooftop').cameraBounds;
      view.x+=(left-view.x)*k;view.y+=(top-view.y)*k;view.width+=(width-view.width)*k;view.height+=(height-view.height)*k;
      if(view.y+view.height>b.bottom)view.y=b.bottom-view.height;if(view.y<b.top)view.y=b.top;
      if(view.x<b.left)view.x=b.left;if(view.x+view.width>b.right)view.x=b.right-view.width;
      cam.z=W/view.width;cam.x=view.x+view.width/2;cam.y=view.y+view.height/2;
     }
    }
    this.lastTime=e.timeMs;this.wasPaused=frozen;
    c.imageSmoothingEnabled=true;c.imageSmoothingQuality=this.display.quality==='performance'?'low':this.display.quality==='sharp'?'high':'medium';
    const scale=c.canvas.width/W;c.setTransform(scale,0,0,c.canvas.height/H,0,0);c.globalAlpha=1;c.lineJoin='round';c.lineCap='round';

    if(!this.originalReady){c.fillStyle='#151515';c.fillRect(0,0,W,H);c.fillStyle='#ffd000';c.font='bold 16px sans-serif';c.textAlign='center';c.fillText(this.loadError||'加载角色与场景…',W/2,H/2);return true;}
    if(!drawOriginalBackground(c,e.config.stage??'rooftop',cam,W,H)){c.fillStyle='#c9faff';c.fillRect(0,0,W,H);}
    let impact=0;if(this.display.cameraMode==='classic')for(const fx of frame.effects)if((fx.kind==='hit'||fx.kind==='burst')&&fx.ageMs<160)impact=Math.max(impact,(fx.kind==='burst'?3:1.3)*(1-fx.ageMs/160));
    const shakeX=Math.sin(time*.17)*impact,shakeY=Math.cos(time*.21)*impact;
    c.save();c.translate(W/2+shakeX,H/2+shakeY);c.scale(cam.z,cam.z);c.translate(-cam.x,-cam.y);
    drawOriginalScene(c,e.config.stage??'rooftop',time,this.view,this.canvas.width/W*cam.z);
    const visible=(x:number,y:number,rx:number,ry=rx)=>x+rx>=this.view.x-8&&x-rx<=this.view.x+this.view.width+8&&y+ry>=this.view.y-8&&y-ry<=this.view.y+this.view.height+8;
    for(const field of frame.specialFields)if(visible(field.x,field.y,field.kind==='peachBomb'?DOWN_SPECIALS.peach.radius:field.kind==='vortex'?DOWN_SPECIALS.trash.radius:field.kind==='thorns'?DOWN_SPECIALS.strawberry.radius:DOWN_SPECIALS.default.radius))specialField(c,field);
    for(const a of frame.superAttacks)if(visible(a.x,a.y,Math.max(a.radius,a.range,180)))drawSuperAttack(c,a,true);
    for(const entity of frame.formEntities){
     const inView=visible(entity.x,entity.y,Math.max(entity.radius,entity.range,80));
     // A cloud can drift off-camera after locking a visible target or beacon.
     if(inView||(entity.kind==='stormCloud'&&((entity.lockX!==undefined&&entity.lockY!==undefined&&visible(entity.lockX,entity.lockY,entity.radius))||(entity.echoX!==undefined&&entity.echoY!==undefined&&visible(entity.echoX,entity.echoY,entity.radius)))))drawFormEntity(c,entity,actors,time);
    }
    for(const f of actors){const left=f.voidMs??0;if(left>0)drawVoidPortal(c,f.x,f.y,f.facing,f.actionMs,left);}
    for(const fx of frame.effects)if(fx.kind==='coffeeDash'&&visible(fx.x,fx.y,80))effect(c,fx);
    for(const f of actors){
     if(f.voidMs)continue;
     const u=f.formState?.ultimate,ride=u?.skillId==='rocket_rider'&&u.phase==='hold'?frame.formEntities.find(r=>r.kind==='rideRocket'&&r.id===u.anchorId&&r.owner===f.id&&r.phase==='active'):undefined;
     if(f.grounded&&!ride)ellipse(c,f.x,f.y-.3,14,1.9,'rgba(52,55,54,.30)');
     const alpha=starBlinkAlpha(f.starMs??0);if(ride||alpha!==1){c.save();c.globalAlpha*=alpha;
      if(ride){c.translate(ride.x,ride.y);c.rotate(Math.atan2(ride.vy,Math.abs(ride.vx))*(Math.sign(ride.vx)||ride.facing));c.translate(-f.x,18-f.y);}
     }
     drawFighter(c,f,time);drawFormAccessory(c,f,time);if(ride||alpha!==1)c.restore();
    }
    for(const f of actors)drawFormStance(c,f,time,frame.fighters,getStage(e.config.stage).gravity??.5,e.platforms,e.stepMs);
    for(const item of frame.items){if(item.heldBy!==null||!visible(item.x,item.y,55))continue;c.save();c.translate(item.x,item.y);c.rotate((item.rotation??0)*Math.PI/180);const frame=item.kind==='star'?time/(1000/30)%Math.max(1,originalFrameCount(assetId('Star'))):item.kind==='mine'?(item.state==='attached'?8:item.state==='flying'?7:1):item.state==='flying'?9:1;if(!drawOriginal(c,assetId(item.kind==='mine'?'MineVisible':item.kind==='grenade'?'GrenadeVisible':'Star'),'red',frame)){c.fillStyle='#ffc928';c.fillRect(-4,-4,8,8);}c.restore();if(item.state==='waiting'){c.save();c.translate(item.x,item.y-30+Math.sin(time*.01)*2);drawOriginal(c,assetId('ItemIndicator'));c.restore();}}
    for(const item of frame.items){
     if(item.kind!=='mine'||item.state!=='attached'||item.owner===null||!visible(item.x,item.y,24))continue;
     const owner=frame.fighters.find(f=>f.id===item.owner);if(!owner)continue;const identity=fighterIdentity(owner);
     c.save();c.globalAlpha=.6;ellipse(c,item.x,item.y+2,10,2,identity.color);c.restore();
    }
    for(const b of frame.projectiles){if(!visible(b.x,b.y,b.kind==='poop'?COFFEE_SPECIAL.visualWidth:100))continue;if(b.downSpecial&&b.kind==='pencil'){specialPencil(c,b);continue;}c.save();c.translate(b.x,b.y);if(b.kind==='rocket')c.rotate(Math.atan2(b.vy,b.vx)+Math.PI/2);else if(b.kind==='garbage'||b.kind==='pencil')c.rotate((b.rotation??0)*Math.PI/180);else c.scale(b.vx<0?-1:1,1);const id=assetId(PROJECTILE_NAMES[b.kind]??'Bullet'),count=Math.max(1,originalFrameCount(id)),frame=b.kind==='garbage'?b.id%count:b.ageMs/(1000/30)%count;const ok=b.kind==='poop'?drawOriginalAtWidth(c,assetId('Poop'),COFFEE_SPECIAL.visualWidth,frame):drawOriginal(c,assetId(PROJECTILE_NAMES[b.kind]??'Bullet'),'red',frame);c.restore();if(ok&&b.kind==='garbage')this.garbageDraws++;if(!ok)projectile(c,b);}
    for(const a of frame.superAttacks)if(visible(a.x,a.y,Math.max(a.radius,a.range,180)))drawSuperAttack(c,a,false);
    for(const fx of frame.effects){if(fx.kind==='coffeeDash'||fx.kind==='superCast'||!visible(fx.x,fx.y,Math.max(150,(fx.size??1)*8)))continue;if(fx.kind==='formImpact')drawFormImpact(c,fx,frame.effects);else if(fx.kind==='downCast'||fx.kind==='pencilRain'||!this.originalReady||!originalEffect(c,fx))effect(c,fx);}
    c.restore();
    c.save();c.font='bold 7px sans-serif';c.textAlign='center';c.lineWidth=2;c.strokeStyle='#172128';c.globalAlpha=.6;
    for(const item of frame.items){
     if(item.kind!=='mine'||item.state!=='attached'||item.owner===null||!visible(item.x,item.y,24))continue;
     const owner=frame.fighters.find(f=>f.id===item.owner);if(!owner)continue;const identity=fighterIdentity(owner),x=(item.x-cam.x)*cam.z+W/2+shakeX,y=(item.y-cam.y)*cam.z+H/2+shakeY-9;
     c.strokeText(identity.label,x,y);c.fillStyle=identity.color;c.fillText(identity.label,x,y);
    }c.restore();
    c.font=this.mobile()?'bold 11px sans-serif':'bold 9px sans-serif';c.textAlign='center';let tagCount=0;
    for(const f of actors){
     const x=(f.x-cam.x)*cam.z+W/2+shakeX,y=(f.y-51-cam.y)*cam.z+H/2+shakeY;if(x<-60||x>W+60||y<-20||y>H+20)continue;
     const identity=fighterIdentity(f),name=this.seatName(f),caption=name===identity.label||name==='CPU '+(f.id+1)?name:identity.label+' · '+name;
     const label=this.fitLabel(c,caption,90),left=x-label.width/2,right=x+label.width/2;let tagY=y;
     // Stack touching captions; seat markers stay at the fighters' actual positions.
     for(let i=0;i<tagCount;i++){const other=this.overheadTags[i];if(left<other.right+2&&right>other.left-2&&tagY>other.y-14&&tagY<other.y+14){tagY=other.y-14;i=-1;}}
     const tag=this.overheadTags[tagCount]??={left,right,y:tagY};tag.left=left;tag.right=right;tag.y=tagY;tagCount++;
     c.lineWidth=2;c.strokeStyle='#172128';c.strokeText(label.text,x,tagY);c.fillStyle=identity.teamColor;c.fillText(label.text,x,tagY);
     c.beginPath();c.moveTo(x-2,y+3);c.lineTo(x+2,y+3);c.lineTo(x,y+6);c.closePath();c.fillStyle=identity.color;c.fill();
    }
    for(const f of actors){
     const identity=fighterIdentity(f),x=(f.x-cam.x)*cam.z+W/2+shakeX,y=(f.y-cam.y)*cam.z+H/2+shakeY;
     const sx=x,sy=y-25*cam.z;
     if(sx>=10&&sx<=W-10&&sy>=10&&sy<=H-10)continue;
     const px=clamp(sx,20,W-20),py=clamp(sy,72,H-28);
     c.save();c.translate(px,py);c.rotate(Math.atan2(sy-H/2,sx-W/2));poly(c,[7,0,-5,-6,-5,6],identity.color,'#f4edcc',3);poly(c,[7,0,-5,-6,-5,6],identity.color,identity.teamColor,1.4);c.restore();
     c.save();c.font='bold 9px sans-serif';c.textAlign='center';c.lineWidth=3;c.strokeStyle='#172128';c.strokeText(identity.label,px,py+17);c.fillStyle='#fff9e6';c.fillText(identity.label,px,py+17);c.restore();
    }
    const compactHud=this.canvasClientWidth<(this.mobile()?700:600),hudWidth=compactHud?(W-24)/4:118,labelRight=compactHud?72:48,baseline=compactHud?21:18,barX=compactHud?64:43,barWidth=hudWidth-barX-12;
    c.save();
    for(const f of e.fighters){
     const identity=fighterIdentity(f),shield=clamp(f.shield,0,100),x=12+f.id*hudWidth;
     c.globalAlpha=f.state==='eliminated'?.45:1;rect(c,x,8,hudWidth-6,compactHud?28:24,'rgba(19,28,35,.82)');rect(c,x,8,3,compactHud?28:24,identity.teamColor);
     rect(c,x+barX,compactHud?28:25,barWidth,4,'#45515c');rect(c,x+barX,compactHud?28:25,barWidth*shield/100,4,shield<20?'#f68b70':'#a6d5eb');
    }
    c.font=compactHud?'bold 12px sans-serif':'bold 8px sans-serif';
    for(const f of e.fighters){
     const x=12+f.id*hudWidth;c.globalAlpha=f.state==='eliminated'?.45:1;c.textAlign='left';c.fillStyle=fighterIdentity(f).teamColor;
     c.fillText(this.fitLabel(c,this.seatName(f),labelRight-8).text,x+8,baseline);
     c.textAlign='right';c.fillStyle='#f4f1dc';c.fillText((compactHud?'×':'受击连段 ×')+(f.combo/2).toFixed(1),x+hudWidth-12,baseline);
    }
    c.font=compactHud?'11px sans-serif':'7px sans-serif';c.textAlign='left';c.fillStyle='#dbe5ec';
    for(const f of e.fighters){c.globalAlpha=f.state==='eliminated'?.45:1;c.fillText('盾 '+Math.floor(clamp(f.shield,0,100))+'%',20+f.id*hudWidth,compactHud?32:29);}
    c.restore();
    const status=matchStatusText(e);
    if(status){c.save();c.font='bold 10px sans-serif';c.textAlign='center';if(status!==this.statusLabel.text){this.statusLabel.text=status;this.statusLabel.width=c.measureText(status).width+20;}const width=this.statusLabel.width,top=compactHud?48:43;rect(c,(W-width)/2,top,width,18,'rgba(19,28,35,.85)');c.fillStyle='#ffe49b';c.fillText(status,W/2,top+13);c.restore();}
    if(e.phase==='playing')drawSuperCinematics(c,frame.effects,frame.fighters,W,H,time);
    c.setTransform(1,0,0,1,0,0);return true;
  }
  private seatName(f:Fighter){return this.labels[f.id]||(this.engine.config.ai?.[f.id]?'CPU ':'P')+(f.id+1);}
  private fitLabel(c:Ctx,name:string,width:number){
    const key=c.font+':'+width+':'+name;let label=this.hudLabels.get(key);
    if(label===undefined){const text=fitHudLabel(name,width,value=>c.measureText(value).width);label={text,width:c.measureText(text).width};this.hudLabels.set(key,label);}return label;
  }
  destroy(){
    if(this.disposed)return;this.disposed=true;this.actors.length=0;
    releaseSuperCinematics();if(glowSheet){glowSheet.width=glowSheet.height=1;glowSheet=undefined;}
  }
}
