export type FrameLimit=0|30|60|120;
export interface CanvasScene {
 create(canvas:HTMLCanvasElement,mount:HTMLElement):void;
 update(time:number,delta:number):void;
 render(delta:number,context:CanvasRenderingContext2D):boolean|void;
 resize():void;
 destroy():void;
}
// Absolute deadlines preserve the requested cadence on displays that are not multiples of it.
export class PaintClock {
 private next=0;
 private limit=0;
 due(now:number,limit:FrameLimit){
  if(limit!==this.limit){this.limit=limit;this.next=0;}
  if(!limit)return true;
  const interval=1000/limit;
  if(now+.01<this.next)return false;
  this.next=this.next?this.next+(Math.floor(Math.max(0,now-this.next)/interval)+1)*interval:now+interval;
  return true;
 }
 reset(){this.next=0;}
}
export class CanvasHost {
 readonly canvas=document.createElement('canvas');
 readonly loop={actualFps:0};
 private readonly context:CanvasRenderingContext2D;
 private readonly paintClock=new PaintClock();
 private request=0;
 private previous=0;
 private paintDelta=0;
 private fpsStart:number|null=null;
 private fpsFrames=0;
 private stopped=false;
 constructor(readonly scene:CanvasScene,readonly mount:HTMLElement,width:number,height:number,private readonly frameLimit:()=>FrameLimit){
  this.canvas.width=width;this.canvas.height=height;
  this.canvas.style.width='100%';this.canvas.style.height='100%';
  const context=this.canvas.getContext('2d',{alpha:false});if(!context)throw Error('Canvas 2D unavailable');this.context=context;
  mount.append(this.canvas);scene.create(this.canvas,mount);
  document.addEventListener('visibilitychange',this.visibility);
  this.request=requestAnimationFrame(this.tick);
 }
 private visibility=()=>{this.previous=0;this.paintDelta=0;this.fpsStart=null;this.fpsFrames=0;this.loop.actualFps=0;this.paintClock.reset();};
 private tick=(now:number)=>{
  if(this.stopped)return;
  const delta=this.previous?Math.min(125,Math.max(0,now-this.previous)):0;this.previous=now;
  if(this.fpsStart===null)this.fpsStart=now;
  this.scene.update(now,delta);
  if(this.stopped)return;
  this.paintDelta+=delta;
  if(this.paintClock.due(now,this.frameLimit())){if(this.scene.render(this.paintDelta,this.context)!==false)this.fpsFrames++;this.paintDelta=0;}
  if(now-this.fpsStart>=500){this.loop.actualFps=this.fpsFrames*1000/(now-this.fpsStart);this.fpsFrames=0;this.fpsStart=now;}
  if(!this.stopped)this.request=requestAnimationFrame(this.tick);
 };
 resize(width:number,height:number){
  const changed=this.canvas.width!==width||this.canvas.height!==height;
  if(this.canvas.width!==width)this.canvas.width=width;
  if(this.canvas.height!==height)this.canvas.height=height;
  this.scene.resize();
  if(changed){this.paintClock.reset();if(this.scene.render(0,this.context)!==false)this.fpsFrames++;}
 }
 destroy(_remove=true){
  if(this.stopped)return;this.stopped=true;cancelAnimationFrame(this.request);
  document.removeEventListener('visibilitychange',this.visibility);this.scene.destroy();
  this.canvas.remove();this.canvas.width=this.canvas.height=1;
 }
}
