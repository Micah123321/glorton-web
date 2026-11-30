import {readCupReplay,type CupReplay} from './tournament-replay';

const DATABASE='glorton-cup-replays-v1',STORE='rounds';
export function hasReplayStorage():boolean {return typeof indexedDB!=='undefined';}
export function largeReplay(replay:CupReplay):boolean {
  return replay.rounds.reduce((n,round)=>n+round.inputs.length+round.pauses.length,0)>128;
}
function open():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DATABASE,1);let blocked=false;
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
    request.onsuccess=()=>{const db=request.result;if(blocked){db.close();return;}db.onversionchange=()=>db.close();resolve(db);};
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>{blocked=true;reject(Error('Replay storage is busy'));};
  });
}
async function transaction<T>(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db=await open();
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(STORE,mode),request=action(tx.objectStore(STORE));
    tx.oncomplete=()=>resolve(request.result);
    tx.onerror=()=>reject(tx.error??request.error);tx.onabort=()=>reject(tx.error??Error('Replay transaction aborted'));
  });}finally{db.close();}
}
export async function saveReplay(replay:CupReplay):Promise<string> {
  const key=crypto.randomUUID();
  await transaction('readwrite',store=>store.put(replay,key));return key;
}
export async function loadReplay(key:string):Promise<CupReplay|undefined> {
  const value=await transaction('readonly',store=>store.get(key));return readCupReplay(value);
}
export async function deleteReplay(key:string):Promise<void> {await transaction('readwrite',store=>store.delete(key));}
export function isReplayKey(value:unknown):value is string {return typeof value==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);}
