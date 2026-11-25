import {InputBuffer,DEFAULT_BINDINGS,type BindingAction} from './input';
import type {ControlInput} from './game/model';

export const TOUCH_ACTIONS=['left','right','up','down','punch','special','shield','upSpecial','downSpecial','superSpecial'] as const;
export type TouchAction=typeof TOUCH_ACTIONS[number];
interface TouchPoint {seat:number;action:TouchAction}
interface SkillPress {pointer:number;seat:number;action:'upSpecial'|'downSpecial'|'superSpecial';time:number;direction?:1|-1}
export function detectsTouchDevice(coarsePointer:boolean,maxTouchPoints:number,userAgent:string,platform:string){
 return coarsePointer||/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)||(platform==='MacIntel'&&maxTouchPoints>1);
}
export function mergeControls(keyboard:ControlInput,touch:ControlInput):ControlInput {
 const attack=keyboard.specialPressed?keyboard:touch.specialPressed?touch:keyboard.punchPressed?keyboard:touch.punchPressed?touch:keyboard.special?keyboard:touch.special?touch:keyboard.punch?keyboard:touch;
 return {...(attack.superPressed?{superPressed:true}:{}),...(attack.superDirection!==undefined?{superDirection:attack.superDirection}:{}),left:keyboard.left||touch.left,right:keyboard.right||touch.right,down:keyboard.down||touch.down,shield:keyboard.shield||touch.shield,jump:keyboard.jump||touch.jump,punch:keyboard.punch||touch.punch,special:keyboard.special||touch.special,upModifier:attack.upModifier,downModifier:attack.special?(attack.downModifier??attack.down):attack.downModifier,...(keyboard.punchPressed||touch.punchPressed?{punchPressed:true}:{}),...(keyboard.specialPressed||touch.specialPressed?{specialPressed:true}:{}),...(keyboard.jumpPressed||touch.jumpPressed?{jumpPressed:true}:{})};
}
export class TouchInput {
 private buffer=new InputBuffer();
 private points=new Map<number,TouchPoint>();
 private skills:SkillPress[]=[];
 private taps:{pointer:number;seat:number;action:'left'|'right'|'shield';time:number}[]=[];
 press(pointer:number,seat:number,action:TouchAction,time:number,facing:1|-1=1){
  if(!Number.isInteger(seat)||seat<0||seat>3||!TOUCH_ACTIONS.includes(action)||this.points.has(pointer))return;
  const alreadyHeld=this.isHeld(seat,action);this.points.set(pointer,{seat,action});
  if(alreadyHeld)return;
  if(action==='upSpecial'||action==='downSpecial'||action==='superSpecial'){
   const left=this.isHeld(seat,'left'),right=this.isHeld(seat,'right');
   this.skills.push({pointer,seat,action,time,direction:left!==right?(left?-1:1):facing});
  }
  else {this.buffer.feed(DEFAULT_BINDINGS[seat][action],true,time);if(action==='left'||action==='right'||action==='shield')this.taps.push({pointer,seat,action,time});}
 }
 release(pointer:number,time:number){
  const point=this.points.get(pointer);if(!point)return;this.points.delete(pointer);
  if(!this.isHeld(point.seat,point.action)&&point.action!=='upSpecial'&&point.action!=='downSpecial'&&point.action!=='superSpecial')this.buffer.feed(DEFAULT_BINDINGS[point.seat][point.action as BindingAction],false,time);
 }
 cancel(pointer:number){
  const point=this.points.get(pointer);if(!point)return;this.points.delete(pointer);
  this.skills=this.skills.filter(press=>press.pointer!==pointer);this.taps=this.taps.filter(press=>press.pointer!==pointer);
  if(!this.isHeld(point.seat,point.action)&&point.action!=='upSpecial'&&point.action!=='downSpecial'&&point.action!=='superSpecial')this.buffer.cancel(DEFAULT_BINDINGS[point.seat][point.action as BindingAction]);
 }
 isHeld(seat:number,action:TouchAction){return [...this.points.values()].some(point=>point.seat===seat&&point.action===action);}
 sample(time:number):ControlInput[]{
  const out=this.buffer.sample(time,'modern');
  while(this.taps.length&&this.taps[0].time<=time){const tap=this.taps.shift()!;out[tap.seat][tap.action]=true;}
  while(this.skills.length&&this.skills[0].time<=time){
   const press=this.skills.shift()!,control=out[press.seat];
   control.special=true;control.specialPressed=true;control.superPressed=press.action==='superSpecial';control.upModifier=press.action==='upSpecial';control.downModifier=press.action!=='upSpecial';control.superDirection=press.action==='superSpecial'?press.direction!:0;
  }
  return out;
 }
 reset(){this.buffer.reset();this.points.clear();this.skills=[];this.taps=[];}
}
