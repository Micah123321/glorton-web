import {ONLINE_VERSION,ROOM_CHARACTERS,validCpuLevel,defaultRoomRules,type RoomMember,type RoomRules,type RoomTicket,type RoomState,type ClientMessage,type ServerMessage} from './online-protocol';
import {isEnabledForm,type FormId} from './game/forms';
const STORAGE='glorton-online-seat-v1';
export class OnlineClient {
 ticket:RoomTicket|null=null;
 room:RoomState|null=null;
 connected=false;
 rtt=0;
 receiveDelayMs=0;
 offset=0;
 private socket:WebSocket|null=null;
 private entering:AbortController|null=null;
 private retry:ReturnType<typeof setTimeout>|undefined;
 private heartbeat:ReturnType<typeof setInterval>|undefined;
 private stopped=true;
 private retries=0;
 private bestRtt=Infinity;
 private lastReceived=0;
 private controlsDocument:Document|null=null;
 private cpuClick=(event:Event)=>{
  const button=event.target instanceof Element?event.target.closest<HTMLButtonElement>('.online-view [data-online-cpu-action]'):null;
  if(!button||button.disabled)return;
  const action=button.dataset.onlineCpuAction;if(action!=='add'&&action!=='remove')return;
  event.preventDefault();this.setCpu(action,Number(button.dataset.onlineCpuSeat));
 };
 private cpuChange=(event:Event)=>{
  const field=event.target instanceof Element?event.target.closest<HTMLSelectElement>('.online-view [data-online-cpu-field]'):null;
  if(!field||field.disabled)return;
  const seat=Number(field.dataset.onlineCpuSeat),key=field.dataset.onlineCpuField;
  if(key==='character')this.setCpu('update',seat,{character:field.value as RoomMember['character']});
  if(key==='form')this.setCpu('update',seat,{form:field.value as FormId});
  if(key==='aiLevel')this.setCpu('update',seat,{aiLevel:Number(field.value)});
  if(key==='team')this.setCpu('update',seat,{team:Number(field.value)});
 };
 member(character:RoomMember['character'],team:number,form?:FormId){
  const room=this.room,me=room?.members.find(m=>m.id===this.ticket?.memberId);
  if(!room||room.phase!=='lobby'||!this.connected||!me?.connected||me.cpu||!ROOM_CHARACTERS.includes(character)||!Number.isInteger(team)||team<0||team>3||form!==undefined&&!isEnabledForm(character,form))return false;
  return this.send({type:'member',character,team,...(form===undefined?{}:{form})});
 }
 cpu(seat:number,options:Partial<Pick<RoomMember,'character'|'form'|'aiLevel'|'team'>>&{action?:'add'|'update'|'remove'}={}){
  const {action,...patch}=options;return this.setCpu(action??(this.room?.members.some(m=>m.seat===seat)?'update':'add'),seat,patch);
 }
 setCpu(action:'add'|'update'|'remove',seat:number,patch:Partial<Pick<RoomMember,'character'|'form'|'aiLevel'|'team'>>={}){
  const room=this.room,me=room?.members.find(m=>m.id===this.ticket?.memberId);
  if(!room||room.phase!=='lobby'||!this.connected||!me?.connected||me.cpu||room.hostId!==me.id||!Number.isInteger(seat)||seat<0||seat>=room.rules.capacity)return false;
  const member=room.members.find(m=>m.seat===seat);
  if(action==='add'?!!member||room.members.length>=room.rules.capacity:!member?.cpu)return false;
  if(patch.character!==undefined&&!ROOM_CHARACTERS.includes(patch.character)||patch.aiLevel!==undefined&&!validCpuLevel(patch.aiLevel)||patch.team!==undefined&&(!Number.isInteger(patch.team)||patch.team<0||patch.team>3))return false;
  if(patch.form!==undefined&&!isEnabledForm(patch.character??member?.character??ROOM_CHARACTERS[seat],patch.form))return false;
  return this.send({type:'cpu',action,seat,revision:room.revision,...patch});
 }
 private bindControls(){if(typeof document==='undefined')return;this.controlsDocument=document;document.addEventListener('click',this.cpuClick);document.addEventListener('change',this.cpuChange);}
 private unbindControls(){this.controlsDocument?.removeEventListener('click',this.cpuClick);this.controlsDocument?.removeEventListener('change',this.cpuChange);this.controlsDocument=null;}
 onMessage:(message:ServerMessage)=>void=()=>{};
 onStatus:(message:string)=>void=()=>{};
 serverNow(){return Date.now()+this.offset;}
 saved():RoomTicket|null {try{const t=JSON.parse(sessionStorage.getItem(STORAGE)??'null');return t?.version===ONLINE_VERSION&&/^[A-Z2-7]{8}$/.test(t.code)&&typeof t.token==='string'&&typeof t.memberId==='string'?t:null;}catch{return null;}}
 async enter(name:string,code?:string,rules:RoomRules=defaultRoomRules()) {
  this.cancelEntry();const request=new AbortController();this.entering=request;let ticket:RoomTicket,timedOut=false;
  const timeout=setTimeout(()=>{timedOut=true;request.abort();},12000);
  try{
   const response=await fetch(code?'/api/rooms/'+encodeURIComponent(code)+'/join':'/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,version:ONLINE_VERSION,rules}),signal:request.signal});
   const result=await response.json();if(this.entering!==request)return;if(timedOut)throw new DOMException('房间连接超时，请稍后重试。','TimeoutError');if(request.signal.aborted)return;
   if(!response.ok)throw Error(result.error??'房间连接失败，请稍后重试。');
   ticket=result as RoomTicket;
  }catch(error){if(this.entering===request){if(timedOut)throw new DOMException('房间连接超时，请稍后重试。','TimeoutError');if(!request.signal.aborted)throw error;}return;}
  finally{clearTimeout(timeout);if(this.entering===request)this.entering=null;}
  this.resume(ticket);
 }
 private cancelEntry(){this.entering?.abort();this.entering=null;}
 resume(ticket:RoomTicket){if(ticket.version!==ONLINE_VERSION)throw Error('游戏版本不同，请刷新后重试。');this.close(false);this.ticket=ticket;this.room=null;this.stopped=false;this.retries=0;this.bestRtt=Infinity;this.receiveDelayMs=0;try{sessionStorage.setItem(STORAGE,JSON.stringify(ticket));}catch{}this.bindControls();this.connect();}
 private connect(){
  if(this.stopped||!this.ticket)return;
  this.onStatus(this.retries?'连接中断，正在重连…':'正在连接房间…');
  const url=new URL('/api/rooms/'+this.ticket.code+'/socket',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';
  const socket=new WebSocket(url);this.socket=socket;
  socket.onopen=()=>{if(this.socket!==socket)return;this.lastReceived=Date.now();this.send({type:'hello',token:this.ticket!.token,version:ONLINE_VERSION});this.send({type:'ping',sent:Date.now()});this.heartbeat=setInterval(()=>{if(Date.now()-this.lastReceived>8000){socket.close();return;}this.send({type:'ping',sent:Date.now()});},2000);};
  socket.onmessage=event=>{
   if(this.socket!==socket)return;this.lastReceived=Date.now();let message:ServerMessage;
   try{message=JSON.parse(event.data);}catch{this.onStatus('收到无效房间消息。');socket.close();return;}
   if(message.type==='pong'){const elapsed=Date.now()-message.sent;this.rtt=Math.round(elapsed);if(elapsed<this.bestRtt){this.bestRtt=elapsed;this.offset=message.serverTime-(message.sent+elapsed/2);}}
   if(message.type==='room'){if(!this.connected&&this.bestRtt===Infinity)this.offset=message.serverTime-Date.now();this.room=message.room;this.connected=true;this.retries=0;this.onStatus(message.room.message??'');}
   if(message.type==='frame'||message.type==='snapshot')this.receiveDelayMs=Math.max(this.receiveDelayMs*.98,Math.max(0,this.serverNow()-message.serverTime));
   if(message.type==='error'){this.onStatus(message.message);if(message.fatal)this.close(true);}
   this.onMessage(message);
  };
  socket.onerror=()=>{};
  socket.onclose=event=>{if(this.socket!==socket)return;clearInterval(this.heartbeat);this.heartbeat=undefined;this.connected=false;this.socket=null;if(this.stopped)return;if(event.code===4001){this.close(true);this.onStatus('此席位已在另一个页面连接。');return;}if(++this.retries>10){this.onStatus('重连超时，请返回大厅重新加入。');this.stopped=true;return;}this.onStatus('连接中断，正在重连…');this.retry=setTimeout(()=>this.connect(),Math.min(2000,250*this.retries));};
 }
 send(message:ClientMessage){if(this.socket?.readyState===WebSocket.OPEN){this.socket.send(JSON.stringify(message));return true;}return false;}
 leave(){this.send({type:'leave'});this.close(true);this.room=null;}
 close(forget=false){this.cancelEntry();this.unbindControls();this.stopped=true;clearTimeout(this.retry);clearInterval(this.heartbeat);this.retry=undefined;this.heartbeat=undefined;const socket=this.socket;this.socket=null;socket?.close();this.connected=false;if(forget){this.ticket=null;this.room=null;try{sessionStorage.removeItem(STORAGE);}catch{}}}
}
