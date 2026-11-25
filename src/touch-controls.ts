import {TouchInput,TOUCH_ACTIONS,detectsTouchDevice,type TouchAction} from './touch-input';

interface PointerHold {origin:HTMLButtonElement;button:HTMLButtonElement|null;seat:number;action:TouchAction}
const directions=new Set<TouchAction>(['left','right','up','down']);
export class TouchControls {
 readonly input=new TouchInput();
 private pointers=new Map<number,PointerHold>();
 private coarse=window.matchMedia('(any-pointer: coarse)');
 available=false;
 constructor(private root:HTMLElement,private enabled:()=>boolean,private unlock:()=>void,private changed:()=>void,private facing:(seat:number)=>1|-1=()=>1){
  this.refreshDevice();this.coarse.addEventListener('change',()=>this.refreshDevice());
  root.addEventListener('pointerdown',event=>this.down(event));
  root.addEventListener('pointermove',event=>this.move(event));
  for(const name of ['pointerup','pointercancel','lostpointercapture'] as const)root.addEventListener(name,event=>this.up(event));
  root.addEventListener('contextmenu',event=>{if((event.target as Element).closest('.touch-controls'))event.preventDefault();});
  root.addEventListener('click',event=>{if((event.target as Element).closest('[data-touch-action]')){event.preventDefault();event.stopImmediatePropagation();}},true);
  window.addEventListener('blur',()=>this.reset());window.addEventListener('pagehide',()=>this.reset());
  window.addEventListener('resize',()=>this.reset());document.addEventListener('visibilitychange',()=>{if(document.hidden)this.reset();});
 }
 private refreshDevice(){
  const value=detectsTouchDevice(this.coarse.matches,navigator.maxTouchPoints??0,navigator.userAgent,navigator.platform);
  if(value===this.available)return;this.available=value;document.documentElement.classList.toggle('touch-device',value);this.reset();this.changed();
 }
 private time(event:PointerEvent){return event.timeStamp>1e12?event.timeStamp-performance.timeOrigin:event.timeStamp;}
 private button(target:EventTarget|null){return target instanceof Element?target.closest<HTMLButtonElement>('[data-touch-action]'):null;}
 private paint(button:HTMLButtonElement,seat:number){const action=button.dataset.touchAction as TouchAction,held=this.input.isHeld(seat,action);button.classList.toggle('pressed',held);button.setAttribute('aria-pressed',String(held));}
 private down(event:PointerEvent){
  const button=this.button(event.target);if(!button||!this.enabled()||!this.available||button.disabled||event.button!==0)return;
  const seat=Number(button.closest<HTMLElement>('[data-touch-seat]')?.dataset.touchSeat),action=button.dataset.touchAction as TouchAction;
  if(!Number.isInteger(seat)||!TOUCH_ACTIONS.includes(action))return;
  event.preventDefault();this.unlock();
  this.input.press(event.pointerId,seat,action,this.time(event),this.facing(seat));this.pointers.set(event.pointerId,{origin:button,button,seat,action});this.paint(button,seat);
  try{button.setPointerCapture(event.pointerId);}catch{}
 }
 private move(event:PointerEvent){
  const hold=this.pointers.get(event.pointerId);if(!hold)return;event.preventDefault();
  if(!this.enabled()){this.reset();return;}
  if(!directions.has(hold.action))return;
  const candidate=this.button(document.elementFromPoint(event.clientX,event.clientY));
  const next=candidate&&directions.has(candidate.dataset.touchAction as TouchAction)&&Number(candidate.closest<HTMLElement>('[data-touch-seat]')?.dataset.touchSeat)===hold.seat?candidate:null;
  if(next===hold.button)return;
  this.input.cancel(event.pointerId);if(hold.button)this.paint(hold.button,hold.seat);hold.button=next;
  if(next){hold.action=next.dataset.touchAction as TouchAction;this.input.press(event.pointerId,hold.seat,hold.action,this.time(event));this.paint(next,hold.seat);}
 }
 private up(event:PointerEvent){
  const hold=this.pointers.get(event.pointerId);if(!hold)return;event.preventDefault();
  this.pointers.delete(event.pointerId);if(event.type==='pointerup')this.input.release(event.pointerId,this.time(event));else this.input.cancel(event.pointerId);if(hold.button)this.paint(hold.button,hold.seat);
  try{if(hold.origin.hasPointerCapture(event.pointerId))hold.origin.releasePointerCapture(event.pointerId);}catch{}
 }
 reset(){
  this.input.reset();const old=[...this.pointers.entries()];this.pointers.clear();
  this.root.querySelectorAll<HTMLButtonElement>('[data-touch-action]').forEach(button=>{button.classList.remove('pressed');button.setAttribute('aria-pressed','false');});
  for(const [id,hold]of old)try{if(hold.origin.hasPointerCapture(id))hold.origin.releasePointerCapture(id);}catch{}
 }
}
