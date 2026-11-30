import assert from 'node:assert/strict';
import test from 'node:test';
import {formsFor,getForm} from './game/forms';
import {formDetails,formMark,formPicker,formSkill,activeFormSkill} from './forms-ui';
import type {Fighter,FormEntity,SkillRuntime} from './game/model';
import {renderOnline,type OnlineViewState} from './online-view';
import {ROOM_CHARACTERS,defaultRoomRules} from './online-protocol';

test('each seat exposes three distinct selectable form emblems, with independent HUD channels',()=>{
  for(const character of ROOM_CHARACTERS){
    const [classic,alternate,third]=formsFor(character);
    const html=formPicker(character,alternate.id,2);
    assert.equal((html.match(/data-form=/g)??[]).length,3);
    assert.ok(html.includes('data-form="classic"'));assert.ok(html.includes('data-form="'+alternate.id+'"'));assert.ok(html.includes(third.id));
    assert.ok(html.includes('aria-label="P3 '+alternate.name+'" aria-pressed="true"'));
    assert.equal(new Set([classic,alternate,third].map(formMark)).size,3);
    for(const f of [classic,alternate,third]){
      assert.deepEqual(formSkill(character,f.id,'down'),{name:f.downName,description:f.downHint,cooldownMs:f.downCooldownMs});
      assert.deepEqual(formSkill(character,f.id,'super'),{name:f.ultimateName,description:f.ultimateHint,cooldownMs:f.ultimateCooldownMs});
      const detail=formDetails(f);for(const text of [f.playstyle,f.downName,f.downHint,f.ultimateName,f.ultimateHint,f.weakness])assert.ok(detail.includes(text));
      assert.ok(detail.startsWith('<details '));assert.ok(!detail.startsWith('<details open'));
    }
    assert.equal(formPicker(character,third.id,2).match(/aria-pressed="true"/g)?.length,1);
  }
});
const view:OnlineViewState={name:'',code:'',busy:false,connected:true,message:'',ticket:{code:'TESTROOM',memberId:'host',version:'fixture',token:'fixture'},room:{code:'TESTROOM',revision:1,hostId:'host',phase:'lobby',match:null,rules:defaultRoomRules(),members:[
  {id:'host',seat:0,name:'A',character:'coffee',form:'double_espresso',team:0,ready:false,connected:true},
  {id:'cpu',seat:1,name:'CPU',character:'peach',form:'demolition',cpu:true,team:1,ready:true,connected:true},
  {id:'guest',seat:2,name:'B',character:'default',form:'magnetic_core',team:2,ready:true,connected:true},
]}};
test('host edits their own and CPU forms, but not another player',()=>{
  const lobby=renderOnline(view);assert.equal((lobby.match(/data-online-seat-form=/g)??[]).length,6);
  assert.ok(lobby.includes('data-online-seat-form="demolition"'));assert.ok(!lobby.includes('data-online-seat-form="magnetic_core"'));
  assert.ok(lobby.includes(getForm('default','magnetic_core').name));
});
test('guest has no CPU form control and locked rooms disable selectors',()=>{
  const guest=renderOnline({...view,ticket:{...view.ticket!,memberId:'guest'}});
  assert.equal((guest.match(/data-online-seat-form=/g)??[]).length,3);assert.ok(!guest.includes('data-online-seat-form="demolition"'));
  const locked=renderOnline({...view,room:{...view.room!,phase:'loading'}});
  const buttons=locked.match(/<button [^>]*data-online-seat-form="[^>]+>/g)??[];
  assert.equal(buttons.length,6);assert.ok(buttons.every(b=>b.includes(' disabled')));
});
test('device HUD follows its owner and phase, without suggesting early reactivation',()=>{
 const down={skillId:'cold_brew',channel:'down',phase:'ready',anchorId:7,phaseElapsedMs:0,durationMs:0} as SkillRuntime;
 const f={id:2,form:'cold_brew',formState:{down}} as Fighter;
 const wave={id:7,owner:2,kind:'iceZone',phase:'flying',b2Mode:'wave',ageMs:100,lifeMs:1000} as FormEntity;
 assert.equal(activeFormSkill(f,'down',[wave],50)?.label,'冰浪推进');wave.phase='ready';wave.b2Mode='zone';
 assert.deepEqual(activeFormSkill(f,'down',[wave],50),{label:'再按碎冰',progress:90});assert.equal(activeFormSkill(f,'super',[wave],50),null);
});
test('combat HUD distinguishes remote placement, launch aiming, mounted flight and real mirror refraction',()=>{
 const f={id:0,form:'storm_core',formState:{}} as Fighter;
 const down={skillId:'storm_core',channel:'down',phase:'stance',anchorId:2,phaseElapsedMs:0,durationMs:1000} as SkillRuntime;
 f.formState!.down=down;
 const b={id:2,owner:0,kind:'beacon',phase:'flying',ageMs:10,lifeMs:500} as FormEntity;
 assert.match(activeFormSkill(f,'down',[b],10)!.label,/遥控.*放置/);b.phase='ready';down.phase='ready';assert.match(activeFormSkill(f,'down',[b],10)!.label,/已放置.*传送/);
 f.form='rocket_rider';const u={...down,channel:'ultimate',skillId:'rocket_rider',phase:'stance',aimAngle:58} as SkillRuntime;f.formState!.ultimate=u;
 assert.match(activeFormSkill(f,'super',[],10)!.label,/58°.*松开发射/);u.phase='hold';assert.equal(activeFormSkill(f,'super',[],10)!.label,'骑乘飞行');
 f.form='aurora';u.skillId='aurora';u.phase='recover';const ray={...b,kind:'auroraRay',b2Mode:'main'} as FormEntity;
 assert.equal(activeFormSkill(f,'super',[ray],10)!.label,'主束发射');ray.b2MirrorId=6;assert.match(activeFormSkill(f,'super',[ray],10)!.label,/镜面折射/);
});
