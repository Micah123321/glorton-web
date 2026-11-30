import type {ControlInput} from './game/model';
import type {CombatStatsRow} from './game/combat-stats';

export type ReplayRound = {hash:string; frames:number; inputs:[number,ControlInput][]; pauses:number[]; stats?:CombatStatsRow[]};
export type CupReplay = {v:1; rounds:ReplayRound[]};

const required = ['left','right','down','shield','jump','punch','special','upModifier'] as const;
const optional = ['downModifier','superPressed','superHeld','aimUp','aimDown','punchPressed','specialPressed','jumpPressed'] as const;
const keys = [...required,...optional,'superDirection'] as const;
const maxFrames = 60_000; // Includes countdown and cut-ins that freeze the match clock.
const maxRounds = 32;

export function newReplayRound():ReplayRound { return {hash:'',frames:0,inputs:[],pauses:[]}; }

export function recordReplayInput(round:ReplayRound,input:ControlInput):void {
  const last=round.inputs.at(-1);
  if(last && keys.every(key=>last[1][key]===input[key]))return;
  round.inputs.push([round.frames,{...input}]);
}

function object(value:unknown):value is Record<string,unknown> {
  return typeof value==='object' && value!==null && !Array.isArray(value);
}
function control(value:unknown):value is ControlInput {
  return object(value) && required.every(k=>typeof value[k]==='boolean') &&
    optional.every(k=>value[k]===undefined || typeof value[k]==='boolean') &&
    (value.superDirection===undefined || value.superDirection===-1 || value.superDirection===0 || value.superDirection===1) &&
    Object.keys(value).every(k=>keys.some(key=>key===k));
}

export function readRoundStats(value:unknown):CombatStatsRow[]|undefined {
  if(!Array.isArray(value)||(value.length!==2&&value.length!==4))return;
  const rows:CombatStatsRow[]=[];
  for(const row of value){
    if(!object(row)||!['kills','deaths','assists'].every(key=>typeof row[key]==='number'&&Number.isSafeInteger(row[key])&&Number(row[key])>=0&&Number(row[key])<=1e6)||
      typeof row.damage!=='number'||!Number.isFinite(row.damage)||row.damage<0||row.damage>1e9)return;
    rows.push({kills:row.kills as number,deaths:row.deaths as number,damage:row.damage,assists:row.assists as number});
  }
  return rows;
}

// Validate one game at a time. An invalid recording is never a bracket error.
export function readCupReplay(value:unknown):CupReplay|undefined {
  if(!object(value) || value.v!==1 || !Array.isArray(value.rounds) || !value.rounds.length || value.rounds.length>maxRounds)return;
  const rounds:ReplayRound[]=[];
  for(const r of value.rounds){
    if(!object(r) || typeof r.hash!=='string' || !/^[0-9a-f]{8}$/.test(r.hash) ||
      typeof r.frames!=='number' || !Number.isInteger(r.frames) || r.frames<1 || r.frames>maxFrames ||
      !Array.isArray(r.inputs) || r.inputs.length>r.frames || !Array.isArray(r.pauses) || r.pauses.length>r.frames)return;
    const inputs:ReplayRound['inputs']=[], pauses:number[]=[];
    let previous=-1;
    for(const entry of r.inputs){
      if(!Array.isArray(entry) || entry.length!==2)return;
      const [frame,input]=entry;
      if(!Number.isInteger(frame) || frame<=previous || frame>=r.frames || !control(input))return;
      inputs.push([frame,{...input}]); previous=frame;
    }
    previous=-1;
    for(const frame of r.pauses){
      if(!Number.isInteger(frame) || frame<=previous || frame>=r.frames)return;
      pauses.push(frame); previous=frame;
    }
    const stats=readRoundStats(r.stats);
    rounds.push({hash:r.hash,frames:r.frames,inputs,pauses,...(stats?{stats}:{})});
  }
  return {v:1,rounds};
}
