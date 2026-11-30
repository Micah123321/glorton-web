import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './game/engine';
import {idleInput,type CharacterId,type ControlInput} from './game/model';
import type {FormId} from './game/forms';
import {RollbackSession} from './netcode';
const pairs:[CharacterId,FormId][]=[['strawberry','thorn_queen'],['peach','demolition'],['trash','scrap_fortress'],['coffee','double_espresso'],['default','magnetic_core'],['aubergine','sword_master']];
function arena(character:CharacterId,form:FormId){
 const e=new ArenaEngine({mode:'versus',characters:[character,character,character,character],forms:[form,form,form,form],stocks:9,seed:77,teams:[0,1,0,1],rule:'time',timeLimitMs:0,itemFrequency:0,ai:[false,false,false,false]});e.phase='playing';
 e.fighters.forEach((f,i)=>Object.assign(f,{x:350+i*75,y:254.05,grounded:true,platformId:'roof',state:'idle',action:'none',spawnMs:0,invulnerableMs:0,superSpecialCooldownMs:0,facing:i%2?-1:1}));return e;
}
function controls(frame:number):ControlInput[]{return Array.from({length:4},(_,seat)=>{const cycle=(frame-seat*3)%180,down=[1,6,80,105].includes(cycle),ultimate=[35,100,135,165].includes(cycle);return {...idleInput(),special:down||ultimate,specialPressed:down||ultimate,downModifier:down,superPressed:ultimate,superDirection:ultimate?(seat%2?-1:1):0,jump:cycle===20,jumpPressed:cycle===20};});}
for(const [character,form] of pairs)test('four '+form+' teammates converge through jitter, JSON reconnect and live correction',()=>{
 const server=arena(character,form),client=arena(character,form),session=new RollbackSession(client,0),frames=new Map<number,ControlInput[]>();let observed=false;
 for(let frame=1;frame<=360;frame++){
  const input=controls(frame);frames.set(frame,input);server.step(input);session.advance(input[0]);observed ||= server.formEntities.length>0||server.fighters.some(f=>!!f.formState?.down||!!f.formState?.ultimate);
  if(frame%6===0){for(const n of [frame-2,frame,frame-4,frame-1,frame-3,frame-5])session.confirm(n,frames.get(n)!);assert.equal(client.stateHash(),server.stateHash(),form+' frame '+frame);}
  if(frame===120){const copy=arena(character,form);copy.importState(JSON.parse(JSON.stringify(server.exportState())));assert.equal(copy.stateHash(),server.stateHash());for(let n=121;n<150;n++){const input=controls(n);const reference=arena(character,form);reference.importState(JSON.parse(JSON.stringify(copy.exportState())));copy.step(input);reference.step(input);assert.equal(reference.stateHash(),copy.stateHash());}session.applySnapshot(frame,JSON.parse(JSON.stringify(server.exportState())));}
 }
 assert.ok(observed);assert.ok(session.rollbackCount>0);assert.equal(session.needsSync,false);
});
const batchBPairs:[CharacterId,FormId][]=[['strawberry','aurora'],['peach','rocket_rider'],['trash','recycler'],['coffee','cold_brew'],['default','storm_core'],['aubergine','shadow_ronin']];
for(const [character,form] of batchBPairs)test('batch B '+form+' converges after reordered authority and JSON snapshot',()=>{
 const server=arena(character,form),client=arena(character,form),session=new RollbackSession(client,0),batch:{frame:number;inputs:ControlInput[]}[]=[];let observed=false;
 for(let frame=1;frame<=240;frame++){
  const inputs=controls(frame);for(const [seat,input] of inputs.entries()){const n=(frame-seat*3)%180;if(n>=35&&n<66)input.superHeld=true;if(n>=48&&n<55)input.aimUp=true;if(n>=55&&n<62)input.aimDown=true;}server.step(inputs);session.advance(inputs[0]);batch.push({frame,inputs});observed ||= server.formEntities.some(entity=>entity.form===form)||server.effects.some(effect=>effect.form===form&&effect.kind==='formImpact');
  if(frame%6===0){session.confirmBatch(batch.splice(0).reverse());assert.equal(client.stateHash(),server.stateHash(),form+' frame '+frame);}
  if(frame===120){const state=JSON.parse(JSON.stringify(server.exportState()));session.applySnapshot(frame,state);const reconnected=arena(character,form);reconnected.importState(state);assert.equal(reconnected.stateHash(),server.stateHash());const inputs=controls(frame+1);reconnected.step(inputs);const reference=arena(character,form);reference.importState(state);reference.step(inputs);assert.equal(reconnected.stateHash(),reference.stateHash());}
 }
 assert.ok(observed,'No real form runtime observed');assert.ok(session.rollbackCount>0);assert.equal(session.needsSync,false);
});



for(const [character,form] of [...pairs,...batchBPairs])test(form+' rejects the previous snapshot atomically and recovers with current authority',()=>{
 const server=arena(character,form),client=arena(character,form),session=new RollbackSession(client,0),version=server.exportState().version;
 for(let frame=1;frame<=30;frame++){const inputs=controls(frame);server.step(inputs);session.advance(inputs[0]);session.confirm(frame,inputs);}
 const authority=JSON.parse(JSON.stringify(server.exportState())),legacy=JSON.parse(JSON.stringify(authority));legacy.version=version-1;legacy.fighters[1].x+=70;
 const before={hash:client.stateHash(),frame:session.frame,confirmed:session.confirmedFrame,visual:session.visualFrame,corrections:session.snapshotCorrections,matched:session.snapshotsMatched,history:JSON.stringify(session.visualState(session.visualFrame))};
 for(const frame of [0,30,31])assert.throws(()=>session.applySnapshot(frame,legacy),/Incompatible engine snapshot/);
 assert.deepEqual({hash:client.stateHash(),frame:session.frame,confirmed:session.confirmedFrame,visual:session.visualFrame,corrections:session.snapshotCorrections,matched:session.snapshotsMatched,history:JSON.stringify(session.visualState(session.visualFrame))},before);
 authority.fighters[1].damage+=3;server.importState(authority);session.applySnapshot(30,authority);assert.equal(session.snapshotCorrections,before.corrections+1);assert.equal(client.stateHash(),server.stateHash());assert.equal(session.visualState(30)!.version,version);
 const inputs=controls(31);server.step(inputs);session.advance(inputs[0]);session.confirm(31,inputs);assert.equal(client.stateHash(),server.stateHash());assert.equal(session.needsSync,false);
});
