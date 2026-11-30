import test from 'node:test';
import assert from 'node:assert/strict';
import {FORMS,formsFor,getForm,normalizeForm,isEnabledForm} from './forms';
import {CHARACTER} from './model';
import {ArenaEngine} from './engine';
const expected={strawberry:['classic','thorn_queen','aurora'],peach:['classic','demolition','rocket_rider'],trash:['classic','scrap_fortress','recycler'],coffee:['classic','double_espresso','cold_brew'],default:['classic','magnetic_core','storm_core'],aubergine:['classic','sword_master','shadow_ronin']};
for(const character of Object.keys(CHARACTER) as (keyof typeof CHARACTER)[])test(character+' form registry and opening cooldown',()=>{
 const forms=formsFor(character);assert.equal(forms.length,3);assert.deepEqual(forms.map(form=>form.id),expected[character]);assert.deepEqual(formsFor(character,true),forms);
 assert.equal(normalizeForm(character,'invalid'),'classic');assert.equal(isEnabledForm(character,'invalid'),false);
 for(const form of forms){
  assert.equal(form.availability,'enabled');assert.equal(isEnabledForm(character,form.id),true);assert.equal(normalizeForm(character,form.id),form.id);
  const e=new ArenaEngine({mode:'versus',characters:[character,'peach'],forms:[form.id,'classic'],stocks:3,seed:7});
  assert.equal(e.fighters[0].form,form.id);assert.equal(e.fighters[0].superSpecialCooldownMs,getForm(character,form.id).ultimateCooldownMs/2);
  assert.equal(e.exportState().version,5);
 }
});
test('form identifiers never cross character ownership',()=>{
 for(const form of FORMS)for(const character of Object.keys(CHARACTER) as (keyof typeof CHARACTER)[])if(form.id!=='classic'&&character!==form.character){assert.equal(isEnabledForm(character,form.id),false);assert.equal(normalizeForm(character,form.id),'classic');}
});
