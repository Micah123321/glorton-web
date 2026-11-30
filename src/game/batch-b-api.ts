import type {ControlInput,Fighter} from './model';
import type {AttackTag,FormEntity,HitMeta,SkillRuntime} from './skill-definitions';
import type {FormHost} from './skill-runtime';

export interface BatchContext {
 h:FormHost;
 spawn(f:Fighter,s:SkillRuntime,kind:FormEntity['kind'],extra?:Partial<FormEntity>):FormEntity;
 entity(id:number|null):FormEntity|undefined;
 phase(s:SkillRuntime,phase:SkillRuntime['phase'],ms?:number):void;
 recover(f:Fighter,s:SkillRuntime,ms:number,end?:boolean):void;
 remove(f:Fighter,s:SkillRuntime):void;
 ready(f:Fighter,s:SkillRuntime):void;
 hit(f:Fighter,source:SkillRuntime|FormEntity,part:string,v:Fighter,damage:number,power:number,options?:{final?:boolean;soft?:boolean;angle?:number;tag?:AttackTag;origin?:{x:number;y:number}}):boolean;
 impact(f:Fighter,part:string,x:number,y:number,radius:number):void;
}
export interface BatchHooks {
 tick?(ctx:BatchContext,f:Fighter,s:SkillRuntime):boolean;
 reinput?(ctx:BatchContext,f:Fighter,s:SkillRuntime):boolean;
 entity?(ctx:BatchContext,f:Fighter,e:FormEntity):boolean;
 control?(ctx:BatchContext,f:Fighter,input:ControlInput,jumpEdge:boolean,superEdge:boolean):boolean;
 parry?(ctx:BatchContext,f:Fighter,attacker:Fighter,tag:AttackTag,source:HitMeta['source'],origin:{x:number;y:number}):boolean;
}
