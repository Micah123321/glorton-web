import {idleInput,type ControlInput} from './game/model';
const BASE_ACTIONS=['left','right','up','down','punch','special','shield'] as const;
const SKILL_ACTIONS=['upSpecial','downSpecial','superSpecial'] as const;
export const ACTIONS=[...BASE_ACTIONS,...SKILL_ACTIONS] as const;
export type BindingAction=typeof ACTIONS[number];
export type Bindings=Record<BindingAction,string>;
export type FourBindings=[Bindings,Bindings,Bindings,Bindings];
export type InputMode='modern'|'classic';
export function loadInputMode(value:unknown):InputMode{return value==='classic'?'classic':'modern';}
export const DEFAULT_BINDINGS:FourBindings=[
 {left:'KeyA',right:'KeyD',up:'KeyW',down:'KeyS',punch:'KeyJ',special:'KeyK',shield:'ShiftLeft',upSpecial:'KeyE',downSpecial:'KeyQ',superSpecial:'KeyR'},
 {left:'ArrowLeft',right:'ArrowRight',up:'ArrowUp',down:'ArrowDown',punch:'Numpad0',special:'Numpad1',shield:'Numpad2',upSpecial:'Numpad4',downSpecial:'Numpad5',superSpecial:'Numpad6'},
 {left:'KeyV',right:'KeyN',up:'KeyG',down:'KeyB',punch:'KeyT',special:'KeyY',shield:'KeyU',upSpecial:'KeyC',downSpecial:'KeyF',superSpecial:'KeyH'},
 {left:'Digit4',right:'Digit6',up:'Digit8',down:'Digit5',punch:'Digit7',special:'Digit9',shield:'Digit0',upSpecial:'Digit1',downSpecial:'Digit2',superSpecial:'Digit3'},
];
export const LAPTOP_BINDINGS:Bindings={...DEFAULT_BINDINGS[1],punch:'KeyI',special:'KeyO',shield:'KeyL',upSpecial:'KeyX',downSpecial:'KeyZ',superSpecial:'KeyM'};
export const ACTION_NAMES:Record<BindingAction,string>={left:'向左',right:'向右',up:'跳跃 / 向上',down:'下蹲 / 快落',punch:'普通攻击',special:'特殊攻击',shield:'防御 / 闪避',upSpecial:'上招快捷键',downSpecial:'下招快捷键',superSpecial:'终极技快捷键'};
export function keyLabel(code:string){return ({ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',ShiftLeft:'左 Shift',ShiftRight:'右 Shift',Space:'空格',Escape:'Esc',Enter:'回车',NumpadEnter:'小键盘回车',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',BracketLeft:'[',BracketRight:']',Minus:'-',Equal:'=',Backquote:'~',Backslash:'\\',NumpadAdd:'小键盘 +',NumpadSubtract:'小键盘 -',NumpadMultiply:'小键盘 *',NumpadDivide:'小键盘 /',NumpadDecimal:'小键盘 .'} as Record<string,string>)[code]??code.replace('Numpad','小键盘 ').replace('Key','').replace('Digit','');}
const allowed=/^(Key[A-Z]|Digit[0-9]|Numpad([0-9]|Enter|Add|Subtract|Multiply|Divide|Decimal)|Arrow(Left|Right|Up|Down)|Shift(Left|Right)|Space|Enter|Semicolon|Quote|Comma|Period|Slash|BracketLeft|BracketRight|Backslash|Backquote|Minus|Equal)$/;
type LegacyBindings=Pick<Bindings,typeof BASE_ACTIONS[number]>;
function validProfiles(value:unknown,actions:readonly BindingAction[]):value is (Bindings|LegacyBindings)[]{
 if(!Array.isArray(value)||(value.length!==2&&value.length!==4))return false;
 const used=new Set<string>();
 return Array.from(value).every(b=>b&&actions.every(a=>{const c=b[a];if(typeof c!=='string'||!allowed.test(c)||c==='KeyP'||used.has(c))return false;used.add(c);return true;}));
}
export function validateBindings(value:unknown):value is [Bindings,Bindings]|FourBindings{return validProfiles(value,ACTIONS);}
export function loadBindings(value:unknown):FourBindings{
 const result=structuredClone(DEFAULT_BINDINGS);
 const legacy=validProfiles(value,BASE_ACTIONS)&&value.every(b=>SKILL_ACTIONS.every(a=>!(a in b)));
 if(!validateBindings(value)&&!legacy)return result;
 const profiles=value as Partial<Bindings>[];
 // Reserve stored keys before allocating shortcuts and missing seats.
 const used=new Set(profiles.flatMap(b=>ACTIONS.flatMap(a=>b[a]?[b[a]!]:[])));
 const spare=[...DEFAULT_BINDINGS.flatMap(Object.values),...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.replace('P','').split('').map(c=>'Key'+c),...'0123456789'.split('').flatMap(c=>['Digit'+c,'Numpad'+c]),'ShiftRight','Space','Enter','Semicolon','Quote','Comma','Period','Slash','BracketLeft','BracketRight','Backslash','Backquote','Minus','Equal'];
 for(let i=0;i<4;i++)for(const a of ACTIONS){
  const stored=profiles[i]?.[a];if(stored){result[i][a]=stored;continue;}
  const preferred=result[i][a],key=used.has(preferred)?spare.find(k=>!used.has(k))!:preferred;
  result[i][a]=key;used.add(key);
 }
 return result;
}
// Classic mode reserves time for direction + attack chords.
export const DOWN_COMBO_WINDOW_MS=100;
interface KeyEvent {code:string;down:boolean;time:number;}
export class InputBuffer {
 private events:KeyEvent[]=[];
 private held=new Set<string>();
 private hardware=new Set<string>();
 private upStart:(number|null)[]=[null,null,null,null];
 private upUsed=[false,false,false,false];
 private downStart:(number|null)[]=[null,null,null,null];
 private downUsed=[false,false,false,false];
 // Once selected, the ultimate follows K until release so direction keys can aim.
 private superChord=[false,false,false,false];
 constructor(public bindings:FourBindings=structuredClone(DEFAULT_BINDINGS)){}
 feed(code:string,down:boolean,time:number){
  if(down===this.hardware.has(code))return;
  if(down)this.hardware.add(code);else this.hardware.delete(code);
  this.events.push({code,down,time});
 }
 sample(now:number,mode:InputMode='classic'):ControlInput[]{
  const classic=mode==='classic',out=this.bindings.map(()=>idleInput());
  while(this.events.length&&this.events[0].time<=now){
   const event=this.events.shift()!;
   if(event.down)this.held.add(event.code);else this.held.delete(event.code);
   this.bindings.forEach((b,i)=>{
    if(event.code===b.special&&!event.down)this.superChord[i]=false;
    if(event.code===b.down){
     if(event.down){this.downStart[i]=event.time;this.downUsed[i]=false;if(!classic)out[i].down=true;}
     else {if(classic&&this.downStart[i]!==null&&!this.downUsed[i])out[i].down=true;this.downStart[i]=null;this.downUsed[i]=false;}
    }
    if(event.code===b.up){
     if(event.down){this.upStart[i]=event.time;this.upUsed[i]=false;if(!classic){out[i].jump=true;out[i].jumpPressed=true;}}
     else {if(classic&&this.upStart[i]!==null&&!this.upUsed[i]){out[i].jump=true;out[i].jumpPressed=true;}this.upStart[i]=null;this.upUsed[i]=false;}
    }
    if(event.down&&(event.code===b.punch||event.code===b.special)){
     const combo=classic?this.upStart[i]!==null&&!this.upUsed[i]&&event.time-this.upStart[i]!<=50:this.held.has(b.up)&&!this.held.has(b.down);
     if(combo){out[i].upModifier=true;this.upUsed[i]=true;if(event.code===b.punch){out[i].jump=true;out[i].jumpPressed=true;}}
     if(event.code===b.punch){out[i].punch=true;out[i].punchPressed=true;}else {out[i].special=true;out[i].specialPressed=true;out[i].superPressed=false;out[i].downModifier=this.held.has(b.down);out[i].upModifier=combo&&!out[i].downModifier;out[i].superDirection=(Number(this.held.has(b.right))-Number(this.held.has(b.left))) as -1|0|1;this.superChord[i]=!!out[i].downModifier&&out[i].superDirection!==0;if(out[i].downModifier)this.downUsed[i]=true;}
    }
    if(event.down&&SKILL_ACTIONS.some(a=>event.code===b[a])){
     out[i].special=true;out[i].specialPressed=true;out[i].superPressed=event.code===b.superSpecial;
     out[i].upModifier=event.code===b.upSpecial;out[i].downModifier=event.code===b.downSpecial;
     out[i].superDirection=event.code===b.superSpecial?(Number(this.held.has(b.right))-Number(this.held.has(b.left))) as -1|0|1:0;
     if(out[i].upModifier)this.upUsed[i]=true;if(out[i].downModifier||out[i].superPressed)this.downUsed[i]=true;
    }
   });
  }
  this.bindings.forEach((b,i)=>{
   Object.assign(out[i],{left:this.held.has(b.left),right:this.held.has(b.right),down:out[i].down||(this.held.has(b.down)&&(!classic||this.downStart[i]!==null&&now-this.downStart[i]!>=DOWN_COMBO_WINDOW_MS)),shield:this.held.has(b.shield)});
   // Physical holds are independent of attack pulses and the classic chord window.
   if(this.held.has(b.up))out[i].aimUp=true;
   if(this.held.has(b.down))out[i].aimDown=true;
   const superHeld=this.held.has(b.superSpecial)||this.held.has(b.special)&&this.superChord[i];
   if(superHeld||out[i].superPressed||out[i].special&&out[i].downModifier&&out[i].superDirection!==0)out[i].superHeld=superHeld;
   // PlayerControl calls Jump on every held tick after the combination window.
   if(this.upStart[i]!==null&&(!classic||now-this.upStart[i]!>50)&&!out[i].upModifier)out[i].jump=true;
   // An up-special owns this sample even if jump was pressed earlier or later in it.
   if(!classic&&out[i].special&&out[i].upModifier){out[i].jump=false;out[i].jumpPressed=false;}
  });
  return out;
 }
 cancel(code:string){
  this.events=this.events.filter(event=>event.code!==code);this.held.delete(code);this.hardware.delete(code);
  this.bindings.forEach((binding,seat)=>{if(binding.up===code){this.upStart[seat]=null;this.upUsed[seat]=false;}if(binding.down===code){this.downStart[seat]=null;this.downUsed[seat]=false;}if(binding.special===code)this.superChord[seat]=false;});
 }
 reset(){this.events=[];this.held.clear();this.hardware.clear();this.upStart.fill(null);this.upUsed.fill(false);this.downStart.fill(null);this.downUsed.fill(false);this.superChord.fill(false);}
}
