import {ArenaEngine} from './game/engine';
import {idleInput,type ControlInput} from './game/model';
import {RollbackSession} from './netcode';
import {OnlineClient} from './online-client';
import {renderOnline} from './online-view';
import {ONLINE_VERSION,DEFAULT_CPU_LEVEL,validCpuLevel,type RoomMember,type RoomState,type RoomTicket,type ClientMessage} from './online-protocol';
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanInput,cleanName,predictInput,validRoomRules,defaultRoomRules} from './online-protocol';
test('room identity validates visible names without treating names as credentials',()=>{assert.equal(cleanName('  玩家  '),'玩家');assert.equal(cleanName('a\nb'),null);assert.equal(cleanName('a'.repeat(17)),null);assert.equal(cleanName('<Player>'),'<Player>');});
test('room rules strictly constrain all public fields',()=>{assert.equal(validRoomRules(defaultRoomRules()),true);for(const patch of [{capacity:5},{stocks:0},{timeLimitMs:0},{stage:'other'},{teams:1},{itemFrequency:6}])assert.equal(validRoomRules({...defaultRoomRules(),...patch}),false);});
test('network input rejects coercion and preserves current super skill direction',()=>{assert.equal(cleanInput({left:1}),null);assert.equal(cleanInput({superDirection:2}),null);const v=cleanInput({left:true,special:true,specialPressed:true,superDirection:-1})!;assert.equal(v.superDirection,-1);assert.equal(v.specialPressed,true);const p=predictInput(v);assert.equal(p.left,true);assert.equal(p.special,false);assert.equal(p.specialPressed,false);assert.equal(p.superDirection,0);});

test('held ultimate and physical aim survive JSON transport and prediction without repeating attack edges',()=>{
 const input={...idleInput(),superHeld:true,aimUp:true,aimDown:false,superPressed:true,special:true,specialPressed:true};
 const wire=cleanInput(JSON.parse(JSON.stringify(input)))!;assert.deepEqual(wire,input);const predicted=predictInput(wire);
 assert.equal(predicted.superHeld,true);assert.equal(predicted.aimUp,true);assert.equal(predicted.aimDown,false);assert.equal(predicted.superPressed,false);assert.equal(predicted.special,false);assert.equal(predicted.specialPressed,false);
 for(const key of ['superHeld','aimUp','aimDown'] as const){for(const bad of [0,1,'true',null,{},[]])assert.equal(cleanInput({...input,[key]:bad}),null);assert.equal(cleanInput({...idleInput(),[key]:false})![key],false);}
 assert.deepEqual(cleanInput(idleInput()),idleInput());assert.deepEqual(predictInput(idleInput()),idleInput());
});

test('prediction window accounts for processing delay but remains bounded',async()=>{
 const {predictionWindow}=await import('./online-protocol');assert.equal(predictionWindow(60),12);assert.equal(predictionWindow(300),18);assert.equal(predictionWindow(10000),30);assert.equal(predictionWindow(NaN),12);assert.equal(predictionWindow(-20),12);assert.equal(predictionWindow(60,250),24);
});
test('input lead protects slow senders without exceeding server future-frame allowance',async()=>{
 const {inputLeadFrames,MAX_PREDICTION}=await import('./online-protocol');assert.equal(inputLeadFrames(60),0);assert.equal(inputLeadFrames(60,180),6);assert.equal(inputLeadFrames(300),6);assert.equal(inputLeadFrames(NaN),0);
 for(let rtt=0;rtt<2000;rtt+=10)assert.ok(inputLeadFrames(rtt,rtt)<MAX_PREDICTION);
});

test('CPU difficulty is an integer from 1 to 20 and the new protocol drops old tickets',()=>{
 assert.equal(DEFAULT_CPU_LEVEL,5);for(const level of [1,5,20])assert.equal(validCpuLevel(level),true);for(const level of [0,21,1.1,'5',NaN,null,true])assert.equal(validCpuLevel(level),false);
 assert.equal(ONLINE_VERSION,'glorton-online-15');assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-14'}));assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-13'}));assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-12'}));assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-11'}));assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-10'}));assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-9'}));assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-8'}));assert.throws(()=>new OnlineClient().resume({code:'ABCDEFG2',memberId:'human',token:'test-token',version:'glorton-online-5'}));
});
const human:RoomMember={id:'human',name:'Host',character:'peach',team:0,seat:0,ready:true,connected:true};
const bot:RoomMember={id:'cpu',name:'CPU 2',character:'coffee',team:1,seat:1,ready:true,connected:false,cpu:true,aiLevel:12};
const ticket:RoomTicket={code:'ABCDEFG2',memberId:'human',token:'fixture',version:ONLINE_VERSION};
const cpuRoom=():RoomState=>({code:ticket.code,hostId:human.id,revision:10,phase:'lobby',members:[{...human},{...bot}],rules:defaultRoomRules(),match:null});
test('CPU controls preserve host, revision, occupied seats and loading locks before sending',()=>{
 const client=new OnlineClient(),messages:ClientMessage[]=[];client.room=cpuRoom();client.ticket=ticket;client.connected=true;client.send=message=>{messages.push(message);return true;};
 assert.equal(client.setCpu('update',1,{aiLevel:20,character:'trash',team:2}),true);assert.deepEqual(messages[0],{type:'cpu',action:'update',seat:1,revision:10,aiLevel:20,character:'trash',team:2});
 assert.equal(client.setCpu('add',3),true);assert.equal(client.setCpu('remove',1),true);const sent=messages.length;
 for(const level of [0,21,1.2])assert.equal(client.setCpu('update',1,{aiLevel:level}),false);
 assert.equal(client.setCpu('add',0),false);assert.equal(client.setCpu('add',4),false);assert.equal(client.setCpu('remove',0),false);assert.equal(client.setCpu('update',1,{team:4}),false);
 client.room.phase='loading';assert.equal(client.setCpu('remove',1),false);client.room.phase='lobby';client.room.hostId='someone-else';assert.equal(client.setCpu('add',2),false);assert.equal(messages.length,sent);
});
test('forms: client member and CPU APIs validate enabled pairs and preserve existing setCpu calls',()=>{
 const client=new OnlineClient(),messages:ClientMessage[]=[];client.room=cpuRoom();client.ticket=ticket;client.connected=true;client.send=message=>{messages.push(message);return true;};
 assert.equal(client.member('peach',0,'demolition'),true);assert.deepEqual(messages.at(-1),{type:'member',character:'peach',team:0,form:'demolition'});
 assert.equal(client.member('coffee',1),true);assert.deepEqual(messages.at(-1),{type:'member',character:'coffee',team:1});
 assert.equal(client.cpu(1,{form:'double_espresso'}),true);assert.deepEqual(messages.at(-1),{type:'cpu',action:'update',seat:1,revision:10,form:'double_espresso'});
 assert.equal(client.cpu(3,{character:'trash',form:'scrap_fortress'}),true);assert.deepEqual(messages.at(-1),{type:'cpu',action:'add',seat:3,revision:10,character:'trash',form:'scrap_fortress'});
 assert.equal(client.cpu(1,{action:'remove'}),true);
 assert.equal(client.member('peach',0,'rocket_rider'),true);assert.deepEqual(messages.at(-1),{type:'member',character:'peach',team:0,form:'rocket_rider'});assert.equal(client.cpu(1,{character:'peach',form:'rocket_rider'}),true);const sent=messages.length;
 for(const form of ['unknown','thorn_queen','aurora',null] as any[]){assert.equal(client.member('peach',0,form),false);assert.equal(client.cpu(1,{character:'peach',form}),false);}
 assert.equal(client.member('peach',4,'demolition'),false);client.room.phase='loading';assert.equal(client.member('peach',0,'demolition'),false);assert.equal(client.cpu(1,{form:'double_espresso'}),false);assert.equal(messages.length,sent);
 client.room.phase='lobby';client.connected=false;assert.equal(client.member('peach',0,'demolition'),false);
});

test('room markup exposes CPU controls only to the host and CPU does not block start readiness',()=>{
 const room=cpuRoom(),view={ticket,room,name:'Host',code:'',busy:false,message:'',connected:true};
 const host=renderOnline(view);assert.match(host,/data-online-cpu-action="add" data-online-cpu-seat="2"/);assert.match(host,/data-online-cpu-action="remove" data-online-cpu-seat="1"/);assert.match(host,/data-online-cpu-field="character"/);assert.match(host,/data-online-cpu-field="aiLevel"/);const options=host.match(/data-online-cpu-field="aiLevel"[^>]*>([^]*?)<\/select>/)?.[1];
 assert.equal(options,'<option value="1">简单</option><option value="7">普通</option><option value="13" selected>困难</option><option value="20">噩梦</option>');assert.equal(room.members[1].aiLevel,12);assert.match(host,/自动准备/);assert.match(host,/data-online-action="start"[^>]*class="on-btn on-primary" aria-describedby=/);assert.doesNotMatch(host,/等待离线玩家/);
 room.rules.teams=true;assert.match(renderOnline(view),/data-online-cpu-field="team"/);
 room.phase='loading';assert.match(renderOnline(view),/data-online-cpu-action="remove"[^>]* disabled/);
 room.phase='lobby';room.hostId='someone-else';const guest=renderOnline(view);assert.doesNotMatch(guest,/data-online-cpu-(action|field)=/);assert.match(guest,/电脑 · 困难/);assert.match(guest,/<span>难度<\/span><b>困难<\/b>/);
 room.rules.capacity=2;room.hostId=human.id;assert.doesNotMatch(renderOnline(view),/data-online-cpu-action="add"/);
});
function cpuArena(){const engine=new ArenaEngine({mode:'versus',characters:['coffee','peach','trash'],ai:[true,false,true],aiLevels:[20,5,1],stocks:9,seed:44,rule:'time',timeLimitMs:0,itemFrequency:2});engine.phase='playing';return engine;}
test('deterministic CPU prediction advances visual history without CPU relay and matches snapshots',()=>{
 const server=cpuArena(),session=new RollbackSession(cpuArena(),1),batch:{frame:number;inputs:ControlInput[]}[]=[];
 assert.throws(()=>new RollbackSession(cpuArena(),0),RangeError);
 for(let frame=1;frame<=180;frame++){
  const controls=[idleInput(),{...idleInput(),right:frame%40<15,left:frame%40>=30,punch:frame%19===0,punchPressed:frame%19===0},idleInput()];server.step(controls);session.advance(controls[1]);batch.push({frame,inputs:controls});
  session.confirmBatch([],[{frame,seat:0,input:{...idleInput(),special:true}},{frame,seat:2,input:{...idleInput(),right:true}}]);
  assert.equal(session.visualFrame,frame);assert.equal(session.engine.stateHash(),server.stateHash(),'predicted CPU frame '+frame);
  if(frame%6===0){session.confirmBatch(batch.splice(0).reverse());session.applySnapshot(frame,JSON.parse(JSON.stringify(server.exportState())));assert.equal(session.confirmedFrame,frame);}
 }
 assert.equal(session.relayedFrames,0);assert.equal(session.rollbackCount,0);assert.equal(session.snapshotCorrections,0);assert.equal(session.snapshotsMatched,30);assert.equal(session.needsSync,false);
 const corrected=server.exportState();corrected.fighters[0].damage+=7;session.applySnapshot(180,corrected);assert.equal(session.visualState(180)!.fighters[0].damage,corrected.fighters[0].damage);
 const repaired=new ArenaEngine(corrected.config);repaired.importState(corrected);repaired.step([idleInput(),idleInput(),idleInput()]);session.advance(idleInput());assert.equal(session.engine.stateHash(),repaired.stateHash());assert.equal(session.visualFrame,181);
});
test('CPU seats are skipped while missing remote human input still waits for relay or authority',()=>{
 const config={mode:'versus' as const,characters:['coffee','peach','trash'] as const,ai:[true,false,false],aiLevels:[20,5,5],stocks:9,seed:44};
 const session=new RollbackSession(new ArenaEngine({...config,characters:[...config.characters]}),1);for(let frame=1;frame<=4;frame++)session.advance(idleInput());assert.equal(session.visualFrame,0);
 session.confirmBatch([],[{frame:1,seat:2,input:idleInput()},{frame:3,seat:2,input:idleInput()}]);assert.equal(session.visualFrame,1);
 session.confirmBatch([{frame:1,inputs:[idleInput(),idleInput(),idleInput()]},{frame:2,inputs:[idleInput(),idleInput(),idleInput()]}]);assert.equal(session.visualFrame,3);
});

test('CPU click and change listeners bind once per session and detach when closed',()=>{
 const descriptors=new Map(['document','Element'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const listeners=new Map<string,Set<(event:unknown)=>void>>();
 const documentFixture={addEventListener(type:string,listener:(event:unknown)=>void){let set=listeners.get(type);if(!set){set=new Set();listeners.set(type,set);}set.add(listener);},removeEventListener(type:string,listener:(event:unknown)=>void){listeners.get(type)?.delete(listener);}};
 class Control {disabled=false;constructor(public dataset:Record<string,string>,public value=''){}closest(){return this;}}
 const client=new OnlineClient(),messages:ClientMessage[]=[];(client as any).connect=()=>{};client.send=message=>{messages.push(message);return true;};
 try{
  Object.defineProperty(globalThis,'document',{configurable:true,value:documentFixture});Object.defineProperty(globalThis,'Element',{configurable:true,value:Control});
  client.resume(ticket);client.resume(ticket);client.room=cpuRoom();client.connected=true;assert.equal(listeners.get('click')?.size,1);assert.equal(listeners.get('change')?.size,1);
  const click={target:new Control({onlineCpuAction:'add',onlineCpuSeat:'2'}),preventDefault(){}};for(const listener of listeners.get('click')!)listener(click);
  const change={target:new Control({onlineCpuField:'aiLevel',onlineCpuSeat:'1'},'19')};for(const listener of listeners.get('change')!)listener(change);
  for(const listener of listeners.get('change')!)listener({target:new Control({onlineCpuField:'form',onlineCpuSeat:'1'},'double_espresso')});
  assert.deepEqual(messages,[{type:'cpu',action:'add',seat:2,revision:10},{type:'cpu',action:'update',seat:1,revision:10,aiLevel:19},{type:'cpu',action:'update',seat:1,revision:10,form:'double_espresso'}]);
  click.target.disabled=true;for(const listener of listeners.get('click')!)listener(click);assert.equal(messages.length,3);
  client.close();assert.equal(listeners.get('click')?.size,0);assert.equal(listeners.get('change')?.size,0);
 }finally{client.close();for(const [key,descriptor]of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete(globalThis as any)[key];}}
});

test('CPU random decisions replay deterministically after delayed and reordered human corrections',()=>{
 const server=cpuArena(),client=cpuArena();server.config.ai![2]=false;client.config.ai![2]=false;const session=new RollbackSession(client,1),batch:{frame:number;inputs:ControlInput[]}[]=[];
 for(let frame=1;frame<=180;frame++){
  const local={...idleInput(),right:frame%30<15,jump:frame%37===0},remote={...idleInput(),left:frame%24<12,punch:frame%19===0,punchPressed:frame%19===0};
  const controls=[idleInput(),frame%7===0?idleInput():local,remote];server.step(controls);session.advance(local);batch.push({frame,inputs:controls});
  if(frame%6===0){session.confirmBatch(batch.splice(0).reverse());assert.equal(client.stateHash(),server.stateHash(),'corrected CPU frame '+frame);session.applySnapshot(frame,JSON.parse(JSON.stringify(server.exportState())));}
 }
 assert.ok(session.rollbackCount>0);assert.equal(session.snapshotCorrections,0);assert.equal(session.needsSync,false);assert.equal(session.confirmedFrame,180);
});

test('snapshot compatibility rejects mixed versions and step rates before any rollback fast path mutates state',()=>{
 const engine=cpuArena(),session=new RollbackSession(engine,1),state=engine.exportState();
 session.advance(idleInput());session.applySnapshot(1,JSON.parse(JSON.stringify(engine.exportState())));
 for(const frame of [0,1,2])for(const patch of [{version:0},{version:state.version-1},{version:state.version+1},{stepMs:state.stepMs+1}]){
  const before={hash:engine.stateHash(),frame:session.frame,confirmed:session.confirmedFrame,corrections:session.snapshotCorrections,matched:session.snapshotsMatched,visual:session.visualFrame};
  assert.throws(()=>session.applySnapshot(frame,{...state,...patch} as typeof state),/Incompatible engine snapshot/);
  assert.deepEqual({hash:engine.stateHash(),frame:session.frame,confirmed:session.confirmedFrame,corrections:session.snapshotCorrections,matched:session.snapshotsMatched,visual:session.visualFrame},before);
 }
 assert.throws(()=>session.applySnapshot(1,null as unknown as typeof state),/Incompatible engine snapshot/);
});
