import type {ArenaEngine} from './engine';
import {cpuDifficulty} from './difficulty';
import type {Fighter,Projectile,Item,Effect,SpecialField,SuperAttack,FormEntity} from './model';

type Moving={x:number;y:number;ageMs?:number;rotation?:number};
type Previous=Moving&{kind?:string;owner?:number|null;heldBy?:number|null;charging?:boolean;exploded?:boolean;resolved?:boolean;actionMs?:number;action?:string;deaths?:number;character?:string;state?:string;phase?:string;form?:string;formDownPhase?:string;spawnMs?:number;voidMs?:number};

// Engine rotations are degrees, including unwrapped values above 360.
export function interpolateRotation(from:number,to:number,alpha:number):number {
 if(alpha===0)return from;if(alpha===1)return to;
 const delta=((to-from+180)%360+360)%360-180;
 return from+delta*alpha;
}
export function updateRenderCopy<T extends object>(copy:T,source:T):T {
 for(const key in copy)if(!Object.hasOwn(source,key))delete copy[key];
 return Object.assign(copy,source);
}
const SEAT_COLORS=['#ed2222','#245eff','#58b900','#efb300'];
export function fighterIdentity(f:Pick<Fighter,'id'|'skin'|'team'>){
 const seatColor=SEAT_COLORS[f.id%4]??SEAT_COLORS[0];
 // Seat colors stay distinct even when several fighters choose the same skin.
 return {label:'P'+(f.id+1),color:seatColor,teamColor:f.team===undefined?seatColor:SEAT_COLORS[f.team%4]??seatColor};
}
export function fighterResources(f:Pick<Fighter,'grounded'|'jumpCount'|'upSpecialReady'|'combo'|'shield'>){
 // Only one air jump exists. An airborne zero count (e.g. respawn) is not jumpable.
 return {airJumps:f.grounded||f.jumpCount===1?1:0,upSpecialReady:f.upSpecialReady,comboMultiplier:f.combo/2,shield:Math.max(0,Math.min(100,f.shield))};
}
export function fitHudLabel(label:string,maxWidth:number,measure:(text:string)=>number):string {
 if(measure(label)<=maxWidth)return label;
 if(measure('…')>maxWidth)return '';
 let prefix='';
 for(const char of label){if(measure(prefix+char+'…')>maxWidth)break;prefix+=char;}
 return prefix+'…';
}
export function starBlinkAlpha(remainingMs:number):number {
 if(remainingMs<=0||remainingMs>2000)return 1;
 const elapsed=(2000-remainingMs)/1000,cycles=2*elapsed+2*elapsed*elapsed;
 return Math.floor(cycles*2)%2===0?1:.4;
}
export type MatchStatusSource=Pick<ArenaEngine,'config'|'phase'|'enduranceLevel'|'enduranceKills'|'remainingMs'|'suddenDeath'|'enduranceStage'|'enduranceStageNoticeMs'|'enduranceStageHeal'>;
export function matchStatusText(e:MatchStatusSource):string {
 if(e.phase!=='playing')return '';
 if(e.suddenDeath)return '突然死亡 · '+Math.ceil(e.remainingMs/1000)+' 秒 · 最后一命';
 if(e.config.mode==='endurance'){
  const difficulty=cpuDifficulty(e.enduranceLevel).label;
  if(e.enduranceStageNoticeMs>0)return '阶段 '+e.enduranceStage+' 达成 · '+difficulty+' · 伤害恢复 '+Math.round(e.enduranceStageHeal)+'%';
  return '耐力 · '+difficulty+' · '+e.enduranceKills+' KO · 阶段进度 '+e.enduranceKills%5+'/5';
 }
 if(e.config.rule==='time'&&(e.config.timeLimitMs??120000)>0&&e.remainingMs>0&&e.remainingMs<=10000)return '最后 '+Math.ceil(e.remainingMs/1000)+' 秒';
 return '';
}
export class ArenaPresentation {
 private previous=new WeakMap<object,Previous>();
 private copies=new WeakMap<object,Moving>();
 private beforeTime=0;
 private captured=false;
 private corrections=new Map<number,{x:number;y:number;deaths:number;character:string;spawn:boolean}>();
 reconcile(engine:ArenaEngine,before:readonly Fighter[]){
  for(const f of engine.fighters){
   const old=before.find(p=>p.id===f.id);if(!old||old===f)continue;
   const renderCopy=this.copies.get(old);if(renderCopy)this.copies.set(f,renderCopy);
   const deltaX=old.x-f.x,deltaY=old.y-f.y;
   if(old.deaths!==f.deaths||old.character!==f.character||(old.state==='spawn')!==(f.state==='spawn')||Math.hypot(deltaX,deltaY)>=120){this.corrections.delete(f.id);continue;}
   // Move the interpolation history with the correction, keeping its motion slope.
   const prior=this.previous.get(old);if(prior)this.previous.set(f,{...prior,x:prior.x-deltaX,y:prior.y-deltaY});
   const pending=this.corrections.get(f.id);
   this.corrections.set(f.id,{x:deltaX+(pending?.x??0),y:deltaY+(pending?.y??0),deaths:f.deaths,character:f.character,spawn:f.state==='spawn'});
  }
 }

 readonly fighters:Fighter[]=[];
 readonly projectiles:Projectile[]=[];
 readonly items:Item[]=[];
 readonly effects:Effect[]=[];
 readonly specialFields:SpecialField[]=[];
 readonly superAttacks:SuperAttack[]=[];
 readonly formEntities:FormEntity[]=[];
 timeMs=0;
 capture(engine:ArenaEngine){
  this.beforeTime=engine.timeMs;this.captured=true;
  for(const group of [engine.fighters,engine.projectiles,engine.items,engine.effects,engine.specialFields,engine.superAttacks,...(engine.formEntities?[engine.formEntities]:[])])for(const obj of group){
   let prior=this.previous.get(obj);if(!prior){prior={x:0,y:0};this.previous.set(obj,prior);}
   prior.x=obj.x;prior.y=obj.y;prior.ageMs='ageMs' in obj?obj.ageMs:undefined;
   prior.rotation='rotation' in obj?obj.rotation:undefined;
   if('kind' in obj)prior.kind=obj.kind;
   if('owner' in obj)prior.owner=obj.owner;
   if('state' in obj)prior.state=obj.state;
   if('phase' in obj)prior.phase=obj.phase;
   if('heldBy' in obj)prior.heldBy=obj.heldBy;
   if('charging' in obj||'exploded' in obj||'resolved' in obj){const attack=obj as SuperAttack;prior.charging=attack.charging;prior.exploded=attack.exploded;prior.resolved=attack.resolved;}
   if('actionMs' in obj){prior.actionMs=obj.actionMs;prior.action=obj.action;prior.deaths=obj.deaths;prior.character=obj.character;prior.form=obj.form;prior.formDownPhase=obj.formState?.down?.phase;prior.spawnMs=obj.spawnMs;prior.voidMs=obj.voidMs;}
  }
 }
 frame(engine:ArenaEngine,blend:number,deltaMs=0){
  if(engine.paused)this.capture(engine);
  const alpha=engine.paused?1:Math.max(0,Math.min(1,blend));
  this.timeMs=this.captured?this.beforeTime+(engine.timeMs-this.beforeTime)*alpha:engine.timeMs;
  const fill=<T extends Moving>(source:readonly T[],target:T[])=>{
   target.length=source.length;
   for(let i=0;i<source.length;i++){
    const obj=source[i],p=this.previous.get(obj);let copy=this.copies.get(obj) as T|undefined;
    if(!copy){copy={...obj};this.copies.set(obj,copy);}else updateRenderCopy(copy,obj);
    // Rebirths, endurance character swaps and teleports must appear at their destination.
    const fighter=obj as unknown as Fighter;
    const a=obj as unknown as SuperAttack;
    // An impact mutates the same object and resets its clock in place.
    const samePhase=!p?.kind||(p.kind===a.kind&&p.charging===a.charging&&p.exploded===a.exploded&&p.resolved===a.resolved);
    const continuous=p&&samePhase&&Math.hypot(obj.x-p.x,obj.y-p.y)<120
     &&(obj.ageMs===undefined||p.ageMs===undefined||obj.ageMs>=p.ageMs)
     &&(!('phase' in obj)||p.phase===obj.phase)
     &&(!('owner' in obj)||p.owner===obj.owner)
     &&(!('heldBy' in obj)||p.heldBy===obj.heldBy&&p.state===(obj as unknown as Item).state)
     &&(!('deaths' in obj)||p.deaths===fighter.deaths&&p.character===fighter.character&&p.form===fighter.form&&!(p.formDownPhase==='return'&&fighter.formState?.down?.phase!=='return')&&(p.state==='spawn')===(fighter.state==='spawn')&&(p.state==='eliminated')===(fighter.state==='eliminated')&&fighter.spawnMs<=(p.spawnMs??fighter.spawnMs)&&(fighter.voidMs??0)<=(p.voidMs??0));
    if('deaths' in obj&&p&&!continuous)this.corrections.delete(fighter.id);
    if(continuous){copy.x=p.x+(obj.x-p.x)*alpha;copy.y=p.y+(obj.y-p.y)*alpha;
     if(obj.ageMs!==undefined&&p.ageMs!==undefined)copy.ageMs=p.ageMs+(obj.ageMs-p.ageMs)*alpha;
     if(obj.rotation!==undefined&&p.rotation!==undefined)copy.rotation=interpolateRotation(p.rotation,obj.rotation,alpha);
     if('actionMs' in obj){
      const actor=copy as unknown as Fighter;
      if(p.action===fighter.action&&fighter.actionMs>=(p.actionMs??fighter.actionMs))actor.actionMs=(p.actionMs??fighter.actionMs)+(fighter.actionMs-(p.actionMs??fighter.actionMs))*alpha;
      if(p.spawnMs!==undefined)actor.spawnMs=p.spawnMs+(fighter.spawnMs-p.spawnMs)*alpha;
      if(fighter.voidMs!==undefined&&p.voidMs!==undefined)actor.voidMs=p.voidMs+(fighter.voidMs-p.voidMs)*alpha;
     }
    }
    target[i]=copy;
   }
  };
  fill(engine.fighters,this.fighters);fill(engine.projectiles,this.projectiles);fill(engine.items,this.items);fill(engine.effects,this.effects);fill(engine.specialFields,this.specialFields);fill(engine.superAttacks,this.superAttacks);fill(engine.formEntities??[],this.formEntities);
  for(const f of this.fighters){
   const correction=this.corrections.get(f.id);if(!correction)continue;
   if(engine.paused||correction.deaths!==f.deaths||correction.character!==f.character||correction.spawn!==(f.state==='spawn')){this.corrections.delete(f.id);continue;}
   const decay=Math.exp(-Math.max(0,deltaMs)/40);correction.x*=decay;correction.y*=decay;
   f.x+=correction.x;f.y+=correction.y;
   if(Math.hypot(correction.x,correction.y)<.05)this.corrections.delete(f.id);
  }
  return this;
 }
}
