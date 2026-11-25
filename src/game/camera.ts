import type {Fighter} from './model';
import type {StageBounds} from './stage';

const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b));
const fitAxis=(v:number,half:number,lo:number,hi:number)=>half*2>=hi-lo?(lo+hi)/2:clamp(v,lo+half,hi-half);
export class ComfortableCamera {
 readonly view={x:0,y:0,width:620,height:620/1.5};
 readonly camera={x:0,y:0,z:600/620};
 private initialized=false;
 private quietMs=0;
 private aspect=1.5;
 private viewportWidth=600;
 reset(){this.initialized=false;this.quietMs=0;}
 update(fighters:readonly Readonly<Fighter>[],bounds:StageBounds,deltaMs:number,viewport={width:600,height:400,minimumWidth:620}){
  const aspect=viewport.width/viewport.height,minimumWidth=viewport.minimumWidth;
  if(Math.abs(aspect-this.aspect)>.002||viewport.width!==this.viewportWidth){this.reset();this.aspect=aspect;this.viewportWidth=viewport.width;}
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  const active=fighters.some(f=>f.state!=='spawn'&&f.state!=='eliminated');
  for(const f of fighters){
   if(f.state==='eliminated'||active&&f.state==='spawn')continue;
   const x=clamp(f.x,bounds.left,bounds.right),y=clamp(f.y-23,bounds.top,bounds.bottom);
   left=Math.min(left,x-22);right=Math.max(right,x+22);top=Math.min(top,y-25);bottom=Math.max(bottom,y+25);
  }
  if(!Number.isFinite(left))return this.camera;
  const dt=clamp(deltaMs,0,50),view=this.view;
  const maximum=Math.max(bounds.right-bounds.left,(bounds.bottom-bounds.top)*aspect);
  // A broad view and quantized zoom keep punches and small jumps from moving the whole screen.
  const needed=clamp(Math.ceil(Math.max(minimumWidth,right-left+160,(bottom-top+160)*aspect)/80)*80,Math.min(minimumWidth,maximum),maximum);
  const snap=!this.initialized;
  if(snap){view.width=needed;this.initialized=true;}
  else if(needed>view.width){view.width+=(needed-view.width)*(1-Math.exp(-dt/150));this.quietMs=0;}
  else if(needed<view.width-65){this.quietMs+=dt;if(this.quietMs>1000)view.width+=(needed-view.width)*(1-Math.exp(-dt/1400));}
  else this.quietMs=0;
  view.width=Math.max(view.width,Math.min(maximum,Math.max(right-left+80,(bottom-top+100)*aspect)));
  view.height=view.width/aspect;
  const halfX=view.width/2,halfY=view.height/2,cam=this.camera;
  const targetX=fitAxis((left+right)/2,halfX,bounds.left,bounds.right);
  const targetY=fitAxis((top+bottom)/2+32,halfY,bounds.top,bounds.bottom);
  if(snap){cam.x=targetX;cam.y=targetY;}
  const move=(current:number,target:number,dead:number)=>{const distance=target-current;return current+Math.sign(distance)*Math.max(0,Math.abs(distance)-dead)*(1-Math.exp(-dt/240));};
  cam.x=fitAxis(move(cam.x,targetX,42),halfX,bounds.left,bounds.right);
  cam.y=fitAxis(move(cam.y,targetY,30),halfY,bounds.top,bounds.bottom);
  // Visibility can override the dead zone, while extreme offstage motion stays bounded.
  if(right-left+80<=view.width)cam.x=fitAxis(clamp(cam.x,right-halfX+40,left+halfX-40),halfX,bounds.left,bounds.right);
  if(bottom-top+100<=view.height)cam.y=fitAxis(clamp(cam.y,bottom-halfY+70,top+halfY-30),halfY,bounds.top,bounds.bottom);
  cam.z=viewport.width/view.width;view.x=cam.x-halfX;view.y=cam.y-halfY;
  return cam;
 }
}
