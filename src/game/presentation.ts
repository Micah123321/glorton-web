import type {ArenaEngine} from './engine';
import type {Fighter,Projectile,Item,Effect,SpecialField} from './model';

type Moving={x:number;y:number;ageMs?:number};
type Previous=Moving&{actionMs?:number;action?:string;deaths?:number;character?:string;state?:string};
export class ArenaPresentation {
 private previous=new WeakMap<object,Previous>();
 private copies=new WeakMap<object,Moving>();
 private beforeTime=0;
 private captured=false;
 readonly fighters:Fighter[]=[];
 readonly projectiles:Projectile[]=[];
 readonly items:Item[]=[];
 readonly effects:Effect[]=[];
 readonly specialFields:SpecialField[]=[];
 timeMs=0;
 capture(engine:ArenaEngine){
  this.beforeTime=engine.timeMs;this.captured=true;
  for(const group of [engine.fighters,engine.projectiles,engine.items,engine.effects,engine.specialFields])for(const obj of group){
   let prior=this.previous.get(obj);if(!prior){prior={x:0,y:0};this.previous.set(obj,prior);}
   prior.x=obj.x;prior.y=obj.y;prior.ageMs='ageMs' in obj?obj.ageMs:undefined;
   if('actionMs' in obj){prior.actionMs=obj.actionMs;prior.action=obj.action;prior.deaths=obj.deaths;prior.character=obj.character;prior.state=obj.state;}
  }
 }
 frame(engine:ArenaEngine,blend:number){
  if(engine.paused)this.capture(engine);
  const alpha=engine.paused?1:Math.max(0,Math.min(1,blend));
  this.timeMs=this.captured?this.beforeTime+(engine.timeMs-this.beforeTime)*alpha:engine.timeMs;
  const fill=<T extends Moving>(source:readonly T[],target:T[])=>{
   target.length=source.length;
   for(let i=0;i<source.length;i++){
    const obj=source[i],p=this.previous.get(obj);let copy=this.copies.get(obj) as T|undefined;
    if(!copy){copy={...obj};this.copies.set(obj,copy);}else Object.assign(copy,obj);
    // Rebirths, endurance character swaps and teleports must appear at their destination.
    const fighter=obj as unknown as Fighter;
    const continuous=p&&Math.hypot(obj.x-p.x,obj.y-p.y)<120&&(!('deaths' in obj)||p.deaths===fighter.deaths&&p.character===fighter.character&&(p.state==='spawn')===(fighter.state==='spawn'));
    if(continuous){copy.x=p.x+(obj.x-p.x)*alpha;copy.y=p.y+(obj.y-p.y)*alpha;
     if(obj.ageMs!==undefined&&p.ageMs!==undefined)copy.ageMs=p.ageMs+(obj.ageMs-p.ageMs)*alpha;
     if('actionMs' in obj&&p.action===fighter.action)(copy as unknown as Fighter).actionMs=(p.actionMs??fighter.actionMs)+(fighter.actionMs-(p.actionMs??fighter.actionMs))*alpha;
    }
    target[i]=copy;
   }
  };
  fill(engine.fighters,this.fighters);fill(engine.projectiles,this.projectiles);fill(engine.items,this.items);fill(engine.effects,this.effects);fill(engine.specialFields,this.specialFields);
  return this;
 }
}
