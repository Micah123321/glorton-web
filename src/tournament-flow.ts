import {CPU_DIFFICULTIES} from './game/difficulty';
import {createCup, cupParents, cupSideName, ENTRANTS, playerSide, recordGame, type Cup, type CupMatch, type CupFormat} from './tournament';
import {makeCupConfig, simulateCupGame, type CupResult, type CupSeat} from './tournament-battle';
import {readCupReplay, readRoundStats, type CupReplay} from './tournament-replay';
import {hasReplayStorage,largeReplay,saveReplay,loadReplay,deleteReplay,isReplayKey} from './tournament-replay-store';

const SAVE = 'glorton-form-cup-v1';
const pendingReplays=new WeakSet<object>();
export {roundNames} from './tournament';
import {roundNames} from './tournament';
export const entrantName = (id:string|null) => ENTRANTS.find(entry=>entry.id===id)?.name ?? '待定';
const ready = (m:CupMatch) => !m.winner && m.seats.every(Boolean);
const owns = (cup:Cup,m:CupMatch) => {const side=playerSide(cup);return side!==null&&m.seats.includes(side);};

// Only validated match results are persisted. Rebuild the bracket rather than trusting stored slots.
function restore():Cup|null {
  try {
    const data=JSON.parse(localStorage.getItem(SAVE) ?? 'null');
    if (!data || !Number.isSafeInteger(data.seed) || !CPU_DIFFICULTIES.some(d=>d.level===data.level) ||
      !(data.player===null || ENTRANTS.some(e=>e.id===data.player)) ||
      !(data.format===undefined || data.format==='solo' || data.format==='duos' || data.format==='ffa') || !Array.isArray(data.games)) return null;
    if(data.rosterSize!==undefined&&data.rosterSize!==32)return null;
    if(data.nameVersion!==undefined&&(data.nameVersion!==2||data.rosterSize!==32))return null;
    if(data.teammate!==undefined&&data.teammate!==null&&!ENTRANTS.some(e=>e.id===data.teammate))return null;
    const format=data.format??'solo',legacy=data.rosterSize===undefined&&data.games.length===(format==='duos'?5:11);
    const cup=createCup(data.seed,data.level,data.player,format,legacy,data.rosterSize===32?{size:32,teammate:data.teammate??null,nameVersion:data.nameVersion}:undefined);
    if(data.games.length!==cup.matches.length || (data.teammate!=null && (format!=='duos'||data.rosterSize!==32)))return null;
    if(data.runnerUps!==undefined && (!Array.isArray(data.runnerUps)||data.runnerUps.length!==data.games.length))return null;
    data.games.forEach((games:unknown,id:number)=>{
      if (!Array.isArray(games) || games.length>(id===cup.matches.length-1?(format==='ffa'?5:3):1)) throw Error('invalid results');
      const replays=Array.isArray(data.replays) && data.replays[id];
      if(data.runnerUps!==undefined && (!Array.isArray(data.runnerUps[id]) || data.runnerUps[id].length!==games.length))throw Error('invalid placements');
      games.forEach((winner,index)=>{
        const runnerUp=data.runnerUps?.[id]?.[index];
        if(runnerUp!==undefined&&runnerUp!==null&&(format!=='ffa'||typeof runnerUp!=='string'))throw Error('invalid runner-up');
        recordGame(cup,id,winner,runnerUp??undefined);
        const replay=Array.isArray(replays)?readCupReplay(replays[index]):undefined;
        const game=cup.matches[id].games[index];
        if(replay)game.replay=replay;
        const replayKey=data.replayKeys?.[id]?.[index];if(isReplayKey(replayKey))game.replayKey=replayKey;
        const savedStats=data.stats?.[id]?.[index],count=format==='solo'?2:4;
        const stats=Array.isArray(savedStats)&&savedStats.length>0&&savedStats.length<=32?savedStats.map(value=>{const row=readRoundStats(value);return row?.length===count?row:null;}):replay?.rounds.map(round=>round.stats?.length===count?round.stats:null);
        if(stats?.some(Boolean))game.stats=stats;
      });
    });
    return cup;
  } catch { return null; }
}
function persist(cup:Cup|null){
  try {
    if(!cup){localStorage.removeItem(SAVE);return;}
    const summaries=cup.matches.map(m=>m.games.map(g=>g.stats));
    const summaryFields=summaries.some(games=>games.some(Boolean))?{stats:summaries}:{};
    const replayKeys=cup.matches.map(m=>m.games.map(g=>g.replayKey??null));
    const keyFields=replayKeys.some(row=>row.some(Boolean))?{replayKeys}:{};
    const base={...keyFields,...summaryFields,...(cup.nameVersion?{nameVersion:cup.nameVersion}:{}),seed:cup.seed,level:cup.level,player:cup.player,format:cup.format??'solo',...(cup.rosterSize===32?{rosterSize:32,teammate:cup.teammate??null,runnerUps:cup.matches.map(m=>m.games.map(g=>g.runnerUp??null))}:{}),games:cup.matches.map(m=>m.games.map(g=>g.winner))};
    const replays=cup.matches.map(m=>m.games.map(g=>g.replayKey||pendingReplays.has(g)?undefined:g.replay));
    try { localStorage.setItem(SAVE,JSON.stringify(replays.some(row=>row.some(Boolean))?{...base,replays}:base)); }
    catch {
      // Retry without the new recording, keeping previously persisted recordings and results.
      const old=JSON.parse(localStorage.getItem(SAVE)??'null');
      const same=old && old.seed===base.seed && old.level===base.level && old.player===base.player && (old.format??'solo')===base.format && old.rosterSize===base.rosterSize && old.nameVersion===base.nameVersion && (old.teammate??null)===(base.teammate??null) &&
        Array.isArray(old.games) && old.games.length===base.games.length && old.games.every((row:unknown,i:number)=>Array.isArray(row) && row.every((winner,j)=>winner===base.games[i][j] && (old.runnerUps?.[i]?.[j]??null)===(base.runnerUps?.[i]?.[j]??null)));
      try { localStorage.setItem(SAVE,JSON.stringify(same && Array.isArray(old.replays)?{...base,replays:old.replays}:base)); }
      catch {
        try { localStorage.setItem(SAVE,JSON.stringify(base)); }
        catch { const {stats:_stats,...results}=base;localStorage.setItem(SAVE,JSON.stringify(results)); }
      }
    }
  } catch { /* The current cup remains playable without browser storage. */ }
}
export function preferredRound(cup:Cup){
  return cup.matches.find(m=>!m.winner && owns(cup,m))?.round ?? cup.matches.find(ready)?.round ?? 3;
}
// Trace only the unfinished feeders of the requested match; unrelated regions can wait.
function nextFeeder(cup:Cup,id:number):CupMatch|null {
  const m=cup.matches[id];
  if (!m || m.winner) return null;
  if (ready(m)) return m;
  for(const parent of cupParents(cup,id)){const next=nextFeeder(cup,parent);if(next)return next;}
  return null;
}

export class CupFlow {
  cup:Cup|null=null;
  setup:{level:number,player:string|null,format:CupFormat,teammate?:string|null}={level:7,player:null,format:'solo',teammate:null};
  round=0;
  busy='';
  error='';
  private controller:AbortController|null=null;

  private loaded=false;
  private readonly writes=new Map<object,Promise<void>>();
  constructor(private redraw:()=>void,private launch:(id:number)=>void,lazy=false){if(!lazy)this.load();}
  load(){
    if(this.loaded)return;this.loaded=true;this.cup=restore();
    this.setup={level:this.cup?.level??7,player:this.cup?.player??null,format:this.cup?.format??'solo',...(this.cup&&!this.cup.rosterSize?{}:{teammate:this.cup?.teammate??null})};
    this.round=this.cup?preferredRound(this.cup):0;
    if(this.cup){const cup=this.cup;for(const match of cup.matches)for(const game of match.games)this.archive(cup,game);}
  }
  async flushReplays(){await Promise.all(this.writes.values());}
  async replay(id:number,index:number):Promise<boolean>{
    const cup=this.cup,game=cup?.matches[id]?.games[index];if(!cup||!game)return false;
    if(game.replay)return true;if(!game.replayKey)return true;
    this.busy='正在读取回放…';this.redraw();
    try {
      const replay=await loadReplay(game.replayKey);
      if(this.cup!==cup)return false;
      if(!replay)throw Error('Missing replay');game.replay=replay;this.error='';return true;
    }catch{if(this.cup===cup)this.error='回放读取失败，请重试。';return false;}
    finally{if(this.cup===cup){this.busy='';this.redraw();}}
  }
  private archive(cup:Cup,game:CupMatch['games'][number]){
    if(!hasReplayStorage()||!game.replay||game.replayKey||!largeReplay(game.replay)||this.writes.has(game))return;
    const task=saveReplay(game.replay).then(async key=>{
      if(this.cup!==cup){await deleteReplay(key);return;}
      game.replayKey=key;persist(cup);
    }).catch(()=>{if(this.cup===cup)this.error='录像保存失败，本次仍可回放；赛果和战绩已保留。';}).finally(()=>{this.writes.delete(game);if(this.cup===cup)this.redraw();});
    this.writes.set(game,task);
  }
  cancel(){this.controller?.abort();this.controller=null;this.busy='';this.error='';}
  reset(){this.cancel();if(hasReplayStorage()&&this.cup)for(const match of this.cup.matches)for(const game of match.games)if(game.replayKey)void deleteReplay(game.replayKey).catch(()=>{});if(this.cup)this.setup={level:this.cup.level,player:this.cup.player,format:this.cup.format??'solo',...(this.cup.rosterSize ? {teammate:this.cup.teammate??null} : {})};this.cup=null;persist(null);this.round=0;this.redraw();}
  draw(){this.cancel();this.cup=createCup(crypto.getRandomValues(new Uint32Array(1))[0],this.setup.level,this.setup.player,this.setup.format,false,{size:32,teammate:this.setup.teammate??null,nameVersion:2});this.round=preferredRound(this.cup);persist(this.cup);this.redraw();}
  record(id:number,index:CupSeat,replay?:CupReplay,runnerUpIndex?:CupSeat){
    const cup=this.cup,m=cup?.matches[id];if(!cup||!m||!m.seats[index])throw Error('无有效比赛');
    recordGame(cup,id,m.seats[index]!,runnerUpIndex===undefined?undefined:m.seats[runnerUpIndex]??undefined);
    const validated=readCupReplay(replay);
    if(validated){
      const game=m.games.at(-1)!;game.replay=validated;
      const count=cup.format==='solo'||cup.format===undefined?2:4;
      const stats=validated.rounds.map(round=>round.stats?.length===count?round.stats:null);
      if(stats.some(Boolean))game.stats=stats;
    }
    const game=m.games.at(-1)!;if(hasReplayStorage()&&game.replay&&largeReplay(game.replay))pendingReplays.add(game);
    persist(cup);this.round=preferredRound(cup);
    this.archive(cup,m.games.at(-1)!);
  }
  async go(action:'mine'|'final'|'match'|'quick',id?:number){
    const cup=this.cup;if (!cup||this.controller)return;
    const target=action==='mine'?cup.matches.find(m=>!m.winner&&owns(cup,m))?.id:action==='final'?cup.matches.at(-1)?.id:id;
    if(target===undefined||!Number.isInteger(target)||!cup.matches[target]||cup.matches[target].winner)return;
    const token=new AbortController();this.controller=token;this.error='';let live:number|null=null;
    try {
      for(let m=nextFeeder(cup,target);m;m=nextFeeder(cup,target)){
        if(owns(cup,m)||(m.id===target&&action!=='quick')){live=m.id;break;}
        this.round=m.round;this.busy=roundNames[m.round]+' · '+m.seats.map(id=>cupSideName(cup,id)).join(' 对 ');this.redraw();
        let index:CupResult='tie',runnerUp:CupSeat|undefined;
        const replay:CupReplay={v:1,rounds:[]};
        for(let extra=0;index==='tie';extra++){
          index=await simulateCupGame(makeCupConfig(cup,m,extra),extra,token.signal,undefined,round=>replay.rounds.push(round),cup.format==='ffa'&&m.round!==3,seat=>{runnerUp=seat;});
          if(token.signal.aborted||this.cup!==cup)return;
        }
        this.record(m.id,index,replay,runnerUp);
        if(m.id===target)break;
      }
    } catch(e){if(!token.signal.aborted){this.error='演算中断，已完成的比赛已保留。';console.error('Tournament simulation:',e);}}
    finally{if(this.controller===token){this.controller=null;this.busy='';if(live!==null)this.launch(live);else this.redraw();}}
  }
}
