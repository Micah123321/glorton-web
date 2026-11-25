import {STEP_MS} from './game/model';

export interface ConfirmedRankingSnapshot {
  frame:number;
  fighters:readonly {stocks:number;eliminatedAtMs?:number}[];
}

/** Replay confirmed states oldest first; an alive fighter clears a corrected elimination. */
export function reconcileOnlineEliminations(previous:readonly (number|undefined)[],states:readonly ConfirmedRankingSnapshot[]):(number|undefined)[]{
  let elimination=[...previous];
  for(const {frame,fighters} of states){
    elimination=fighters.map((fighter,seat)=>{
      if(fighter.stocks>0)return undefined;
      const authoritativeAtMs=fighter.eliminatedAtMs;
      if(authoritativeAtMs!==undefined&&Number.isFinite(authoritativeAtMs)&&authoritativeAtMs>=0)return authoritativeAtMs;
      // Legacy snapshots only expose an observation frame; keep the fallback in milliseconds.
      const observedAtMs=frame*STEP_MS,known=elimination[seat];
      return known!==undefined&&known<=observedAtMs?known:observedAtMs;
    });
  }
  return elimination;
}

export function confirmedRankingHistory(session:{confirmedFrame:number;visualFrame:number;needsSync:boolean;visualState:(frame:number)=>{fighters:ConfirmedRankingSnapshot['fighters']}|undefined},snapshotFrame:number,historyFrames:number):ConfirmedRankingSnapshot[]{
  if(session.needsSync)return [];
  const states:ConfirmedRankingSnapshot[]=[];
  for(let frame=Math.max(snapshotFrame,session.confirmedFrame-historyFrames);frame<=Math.min(session.confirmedFrame,session.visualFrame);frame++){
    const state=session.visualState(frame);if(state)states.push({frame,fighters:state.fighters});
  }
  return states;
}

export function stockRankingOrder(stocks:number,eliminatedAt:number|undefined):number {
  // A reconnect may begin after a knockout; missing history must still rank below survivors.
  return stocks>0?Infinity:eliminatedAt??-1;
}
