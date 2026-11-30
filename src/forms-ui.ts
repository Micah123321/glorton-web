import {getForm, formsFor, type FormDefinition, type FormId} from './game/forms';
import {FORM_TUNING} from './game/skill-definitions';
import {B1_TUNING} from './game/batch-b1-tuning';
import type {CharacterId,Fighter,FormEntity} from './game/model';

// Small loadout emblems mirror the silhouette of each equipped accessory.
const emblems: Record<FormId,string> = {
  aurora:'m3 11 3-6 4 5 2-8 4 6 4-3 1 8-8 7Z M3 11l10 2 8-4m-11 1 3 10 3-12',
  rocket_rider:'M5 15C6 9 13 3 21 3c0 8-6 15-12 16Z M8 11l-5 1-1 5 4-2m7 2-1 5 5-2 1-5 M7 18l-4 3 M14 9a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  recycler:'M3 20V9l6-6 10 4v6m-4-1v3a4 4 0 0 0 8 0v-3 M3 20h9l-2-4H5m1-6 4-4 8 3',
  cold_brew:'M4 8h15l-2 13H7Z M5 12h13M7 3l4-1 1 4-4 1Zm7 3 2-4 4 2-2 4Z',
  storm_core:'M5 13a4 4 0 0 1 0-8 6 6 0 0 1 11-1 5 5 0 0 1 2 9h-3l-5 8 1-6H7l4-7',
  shadow_ronin:'M2 11 12 3l10 8q-10 4-20 0Z M7 20l10-6 3-1-2 3-10 6m-3-5 4 5',
  classic: 'M12 3 21 12 12 21 3 12Z M8 12h8',
  thorn_queen:'m2 7 5 4 5-8 5 8 5-4-4 12H6Z M6 16h12',
  demolition:'M2 9h20l-2 7h-6l-2-4-2 4H4Z M5 7h14',
  scrap_fortress:'M3 6q9-6 18 0v6q-3 6-9 9-6-3-9-9Z M7 8v5m5-7v11m5-9v5',
  double_espresso:'M3 9h13v5q0 5-6 5H9q-6 0-6-5Z M16 10h3q4 2 0 5h-3 M6 6l2-3m3 3 2-3',
  magnetic_core:'M4 5v8a8 8 0 0 0 16 0V5h-5v8a3 3 0 0 1-6 0V5Z M4 9h5m6 0h5',
  sword_master:'m4 20 4-4m-3-3 6 6m-4-5L17 4l4-1-1 4L10 17Z',
};
export function formMark(form:FormDefinition):string {
  return '<svg class="form-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+emblems[form.id]+'"/></svg>';
}
export function formPicker(character:CharacterId,selected:FormId,seat:number,context:'local'|'online'='local',disabled=false):string {
  const attribute=context==='online'?'data-online-seat-form':'data-form';
  return '<div class="form-pick" role="group" aria-label="P'+(seat+1)+' 形态">'+formsFor(character).map(form=>'<button type="button" id="'+context+'-form-'+seat+'-'+form.id+'" '+attribute+'="'+form.id+'" data-player="'+seat+'"'+(disabled?' disabled':'')+' aria-label="P'+(seat+1)+' '+form.name+'" aria-pressed="'+(form.id===selected)+'">'+formMark(form)+'<span>'+(form.id==='classic'?'经典':form.name)+'</span></button>').join('')+'</div>';
}
export function formDetails(form:FormDefinition,key?:string):string {
  const row=(label:string,name:string,ms:number,hint:string)=>'<div><dt>'+label+'</dt><dd><b>'+name+'</b> <small>'+ms/1000+' 秒</small><span>'+hint+'</span></dd></div>';
  return '<details class="form-details"'+(key?' id="'+key+'"':'')+'><summary>招式说明</summary><div class="form-sheet"><strong>'+formMark(form)+form.name+'</strong><p>'+form.playstyle+'</p><dl>'+row('下招',form.downName,form.downCooldownMs,form.downHint)+row('终极',form.ultimateName,form.ultimateCooldownMs,form.ultimateHint)+'</dl><p class="form-counter"><b>应对</b> '+form.weakness+'</p></div></details>';
}
export function skillInfo(form:FormDefinition,kind:'down'|'super') {
  return kind==='down'?{name:form.downName,description:form.downHint,cooldownMs:form.downCooldownMs}:{name:form.ultimateName,description:form.ultimateHint,cooldownMs:form.ultimateCooldownMs};
}
export function formSkill(character:CharacterId,form:FormId|undefined,kind:'down'|'super'){return skillInfo(getForm(character,form),kind);}

export function activeFormSkill(f:Fighter,kind:'down'|'super',entities:readonly FormEntity[],now:number):{label:string;progress:number}|null {
 if(kind==='down'&&f.form==='thorn_queen'){
  const pending=(f.formState?.seedRechargeAtMs??[]).filter(at=>at>now+1e-7).sort((a,b)=>a-b),cooldown=getForm(f.character,f.form).downCooldownMs;
  return {label:'种子 '+(2-pending.length)+'/2'+(pending.length?' · '+Math.max(.1,(pending[0]-now)/1000).toFixed(1)+'s':''),progress:pending.length?100*(1-(pending[0]-now)/cooldown):100};
 }
 const s=kind==='down'?f.formState?.down:f.formState?.ultimate;
 const meter=(label:string,fraction:number)=>({label,progress:100*Math.max(0,Math.min(1,fraction))});
 const live=(k:FormEntity['kind'])=>entities.find(e=>e.owner===f.id&&e.kind===k&&e.phase!=='spent'&&e.ageMs<e.lifeMs);
 if(kind==='super'&&f.form==='storm_core'){const cloud=live('stormCloud');if(cloud)return meter(cloud.phase==='warning'?(cloud.echoX!==undefined?'双点落雷 ':'落雷锁定 ')+(cloud.stage+1)+'/3':cloud.stage>=3?'雷云消散':'雷云追踪 '+(cloud.stage+1)+'/3',1-cloud.ageMs/cloud.lifeMs);}
 if(kind==='super'&&f.form==='cold_brew'){const mountain=live('iceberg');if(mountain)return meter(mountain.phase==='warning'?'冰山预警':'三峰升起',1-mountain.ageMs/mountain.lifeMs);}
 if(kind==='super'&&f.form==='aurora'){const rays=entities.filter(e=>e.owner===f.id&&e.kind==='auroraRay'&&e.b2Mode==='main'&&e.phase!=='spent'&&e.ageMs<e.lifeMs);
  if(rays.length)return meter(rays.some(e=>e.b2MirrorId!==undefined)?'主束 · 镜面折射':'主束发射',1-rays[0].ageMs/rays[0].lifeMs);}
 if(!s){
  if(kind==='down'&&f.form==='rocket_rider'&&f.formState?.rocketLiftSpent&&!f.grounded)return meter('落地恢复反冲',0);
  if(kind==='down'&&f.form==='recycler'&&live('turret')?.b2Overheated)return meter('炮台过热',0);
  return null;
 }
 const entity=entities.find(e=>e.id===s.anchorId&&e.owner===f.id&&e.phase!=='spent');
 const fraction=1-s.phaseElapsedMs/Math.max(1,s.durationMs),life=entity?1-entity.ageMs/entity.lifeMs:fraction;
 if(s.skillId==='shadow_ronin'&&s.phase==='stance')return meter('居合 · 再按拔刀',fraction);
 if(s.skillId==='shadow_ronin'&&kind==='super'&&s.phase==='ready')return meter('再按追斩 · 余 '+s.remainingUses+' 刀',((s.windowEndMs??now)-now)/B1_TUNING.shadow.chainMs);
 if(s.skillId==='rocket_rider'){
  if(kind==='down'&&s.phase==='push')return meter('喷焰反冲',fraction);
  if(kind==='super'&&s.phase==='stance')return meter(Math.round(s.aimAngle??B1_TUNING.rocket.defaultAngle)+'° 松开发射',fraction);
  if(kind==='super'&&s.phase==='hold')return meter('骑乘飞行',entity?life:fraction);
 }
 if(s.skillId==='storm_core'&&kind==='down'&&s.phase==='stance'&&entity?.phase==='flying')return meter('遥控 · 再按放置',life);
 if(s.skillId==='aurora'&&s.phase==='release')return meter(s.stage>=6?'主束蓄势':'虹束 '+Math.min(6,s.stage+1)+'/6',fraction);
 if(s.phase==='ready'&&entity){switch(entity.kind){
  case 'beacon':return meter('已放置 · 再按传送',life);
  case 'mirror':return meter('再按碎镜',life);
  case 'turret':return meter(entity.phase==='flying'?'炮台投送':'再按扇射',life);
  case 'mech':return meter('推进 · 再按落锤',life);
  case 'iceZone':return meter(entity.b2Mode==='wave'?'冰浪推进':'再按碎冰',life);
 }}
 const remaining=s.windowEndMs===undefined?null:Math.max(0,s.windowEndMs-now);
 const progress=remaining!==null?Math.min(100,remaining/(s.skillId==='sword_master'?FORM_TUNING.sword.ultimateLifeMs:s.channel==='down'?FORM_TUNING.coffee.returnWindowMs:2400)*100):entity?100*(1-entity.ageMs/entity.lifeMs):100*(1-s.phaseElapsedMs/Math.max(1,s.durationMs));
 let label=s.phase==='recover'?'收招':s.phase==='windup'?'起手':s.phase==='ready'?'再按':s.phase==='dash'?'突进':s.phase==='hold'?'压缩':s.phase==='grab'?'抓取':'施放';
 if(s.skillId==='demolition'&&kind==='down')label=entity?.phase==='ready'?'再按引爆':entity?.phase==='warning'?'即将爆破':'装填中';
 if(s.skillId==='double_espresso'&&kind==='down'&&s.phase==='ready')label='再按返回';
 if(s.skillId==='double_espresso'&&kind==='super')label='剩余 '+s.remainingUses+' 段';
 if(s.skillId==='sword_master'&&entity)label='护剑 '+(entity.count??0)+' · 普攻放剑';
 if(s.skillId==='scrap_fortress'&&kind==='down'&&s.phase==='stance')label='蓄能 '+Math.round(s.absorbedDamage??0)+' · 再按反击';
 if(s.skillId==='magnetic_core')label=kind==='down'?(s.phase==='windup'?'磁锁蓄势':'磁锁释放'):(s.phase==='dash'?'冲撞击退':s.phase==='windup'?'锁向蓄势':s.phase==='recover'?'爆发收招':label);
 return {label,progress:Math.max(0,Math.min(100,progress))};
}
