import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {formsFor} from './forms';
import type {CharacterId} from './model';
for(const character of ['strawberry','peach','trash','coffee','default','aubergine'] as CharacterId[])for(const {id:form} of formsFor(character).filter(form=>form.id!=='classic'))test('four CPU '+form+' keep finite state and bounded objects through a minute',()=>{
 const e=new ArenaEngine({mode:'versus',characters:[character,character,character,character],forms:[form,form,form,form],ai:[true,true,true,true],aiLevels:[5,10,15,20],stocks:99,seed:71,rule:'time',timeLimitMs:0,itemFrequency:0});e.phase='playing';let entities=0,casts=0,bytes=0;const start=performance.now();
 for(let i=0;i<3600;i++){e.step();entities=Math.max(entities,e.formEntities.length);casts=Math.max(casts,e.formCasts.length);for(const f of e.fighters)assert.ok(Number.isFinite(f.x)&&Number.isFinite(f.y)&&Number.isFinite(f.damage));if(i%60===0)bytes=Math.max(bytes,JSON.stringify(e.exportState()).length);}
 assert.ok(entities<80,'bounded deployables');assert.ok(casts<40,'expired cast budgets are collected');assert.ok(bytes<150000,'snapshot does not accumulate dead objects');console.log(JSON.stringify({form,frames:3600,elapsedMs:Math.round(performance.now()-start),maxEntities:entities,maxCasts:casts,maxSnapshotBytes:bytes}));
});
