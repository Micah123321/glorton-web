import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {OnlineClient} from './online-client';
import {ONLINE_VERSION,type RoomTicket} from './online-protocol';

function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
const ticket=(code='ABCDEFG2'):RoomTicket=>({code,memberId:code,token:'fixture-token',version:ONLINE_VERSION});
function fixture(t:TestContext){
 const stored=new Map<string,string>(),sockets:unknown[]=[],requests:{signal:AbortSignal;reply:ReturnType<typeof deferred<Response>>}[]=[];
 const stub=(key:string,value:unknown)=>{const descriptor=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});t.after(()=>{if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);});};
 class Socket {static OPEN=1;readyState=0;constructor(){sockets.push(this);}close(){this.readyState=3;}send(){}}
 stub('WebSocket',Socket);stub('location',{href:'https://game.test/',protocol:'https:'});
 stub('sessionStorage',{getItem:(key:string)=>stored.get(key)??null,setItem:(key:string,value:string)=>stored.set(key,value),removeItem:(key:string)=>stored.delete(key)});
 t.mock.method(globalThis,'fetch',(_url:unknown,options:RequestInit)=>{const reply=deferred<Response>();requests.push({signal:options.signal as AbortSignal,reply});return reply.promise;});
 const client=new OnlineClient();t.after(()=>client.leave());return {client,stored,sockets,requests};
}
test('leave aborts entry before headers and ignores a late successful ticket',async t=>{
 const f=fixture(t),entry=f.client.enter('A');f.client.leave();assert.equal(f.requests[0].signal.aborted,true);
 f.requests[0].reply.resolve(Response.json(ticket()));await entry;
 assert.equal(f.client.ticket,null);assert.equal(f.client.room,null);assert.equal(f.client.saved(),null);assert.equal(f.sockets.length,0);
});
test('leave during response parsing ignores both late bodies and parsing failures',async t=>{
 const f=fixture(t);
 for(const fail of [false,true]){
  const body=deferred<RoomTicket>(),parsing=deferred<void>(),entry=f.client.enter('A'),request=f.requests.at(-1)!;
  request.reply.resolve({ok:true,json:()=>{parsing.resolve();return body.promise;}} as unknown as Response);await parsing.promise;f.client.leave();
  if(fail)body.reject(Error('stale body'));else body.resolve(ticket());await entry;
  assert.equal(request.signal.aborted,true);assert.equal(f.client.saved(),null);assert.equal(f.sockets.length,0);
 }
});
test('a newer entry owns the connection when responses arrive out of order',async t=>{
 const f=fixture(t),first=f.client.enter('A'),second=f.client.enter('B','BCDEFG23');assert.equal(f.requests[0].signal.aborted,true);
 f.requests[1].reply.resolve(Response.json(ticket('BCDEFG23')));await second;
 f.requests[0].reply.resolve(Response.json(ticket()));await first;
 assert.equal(f.client.ticket?.code,'BCDEFG23');assert.equal(f.client.saved()?.code,'BCDEFG23');assert.equal(f.sockets.length,1);
});
test('a stale fetch rejection does not reject or cancel the newer request',async t=>{
 const f=fixture(t),first=f.client.enter('A'),second=f.client.enter('B');f.requests[0].reply.reject(Error('old failure'));await first;
 assert.equal(f.requests[1].signal.aborted,false);f.requests[1].reply.resolve(Response.json(ticket('BCDEFG23')));await second;
 assert.equal(f.client.ticket?.code,'BCDEFG23');assert.equal(f.sockets.length,1);
});
test('explicit resume and close cancel pending entry without replacing the retained seat',async t=>{
 const f=fixture(t),entry=f.client.enter('A');f.client.resume(ticket('BCDEFG23'));assert.equal(f.requests[0].signal.aborted,true);
 f.requests[0].reply.resolve(Response.json(ticket()));await entry;assert.equal(f.client.ticket?.code,'BCDEFG23');assert.equal(f.sockets.length,1);
 const next=f.client.enter('B');f.client.close(false);f.requests[1].reply.resolve(Response.json(ticket()));await next;
 assert.equal(f.requests[1].signal.aborted,true);assert.equal(f.client.ticket?.code,'BCDEFG23');assert.equal(f.sockets.length,1);
});
test('current HTTP errors and timeouts still reject and allow retry',async t=>{
 const f=fixture(t),entry=f.client.enter('A');f.requests[0].reply.resolve(Response.json({error:'room full'},{status:409}));await assert.rejects(entry,/room full/);
 const timeout=f.client.enter('A');f.requests[1].reply.reject(new DOMException('timed out','TimeoutError'));await assert.rejects(timeout,{name:'TimeoutError'});
 const invalid=f.client.enter('A');f.requests[2].reply.resolve(Response.json({...ticket(),version:'old'}));await assert.rejects(invalid,/版本/);
 const retry=f.client.enter('A');f.requests[3].reply.resolve(Response.json(ticket()));await retry;assert.equal(f.sockets.length,1);
});

test('entry uses AbortController without requiring AbortSignal combinators',async t=>{
 const f=fixture(t);t.mock.method(AbortSignal,'any',()=>{throw Error('unsupported any');});t.mock.method(AbortSignal,'timeout',()=>{throw Error('unsupported timeout');});
 const entry=f.client.enter('A');assert.equal(f.requests.length,1);f.requests[0].reply.resolve(Response.json(ticket()));await entry;assert.equal(f.sockets.length,1);
});
test('the real entry deadline aborts fetch, rejects and clears its timer',async t=>{
 const f=fixture(t);t.mock.timers.enable({apis:['setTimeout']});
 const entry=f.client.enter('A');const rejected=assert.rejects(entry,{name:'TimeoutError'});t.mock.timers.tick(12000);assert.equal(f.requests[0].signal.aborted,true);f.requests[0].reply.reject(new DOMException('aborted','AbortError'));await rejected;
 const retry=f.client.enter('B');f.requests[1].reply.resolve(Response.json(ticket()));await retry;t.mock.timers.tick(12000);assert.equal(f.requests[1].signal.aborted,false);assert.equal(f.sockets.length,1);
});
