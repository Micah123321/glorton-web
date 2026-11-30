import {FORMS, type FormId} from './game/forms';
import {CHARACTER, type CharacterId, type StageId} from './game/model';
import type {CupReplay} from './tournament-replay';
import type {CombatStatsRow} from './game/combat-stats';

export type CupFormat='solo'|'duos'|'ffa';
export interface Entrant {id:string;character:CharacterId;form:FormId;name:string;skin?:string;templateId?:string;}
export const ENTRANTS:Entrant[]=FORMS.filter(form=>form.availability==='enabled').map(form=>({
  id:form.character+':'+form.id, character:form.character, form:form.id,
  name:form.id==='classic'?CHARACTER[form.character].name:form.name,
}));
export interface CupMatch {
  id:number;round:number;seats:(string|null)[];winner:string|null;qualified?:string[];
  games:{winner:string;runnerUp?:string;stage:StageId;replay?:CupReplay;replayKey?:string;stats?:(CombatStatsRow[]|null)[]}[];stages:StageId[];
}
export interface Cup {
  seed:number;level:number;player:string|null;matches:CupMatch[];
  format?:CupFormat;teams?:{id:string;name:string;members:[string,string]}[];
  roster?:Entrant[];rosterSize?:32;teammate?:string|null;nameVersion?:2;
}
const STAGES:StageId[]=['rooftop','mogadishu','b52','space'];
const SKINS=['red','blue','green','orange'];
const NICKNAMES=['追风','逐月','听雨','踏雪','拾光','晚星','流云','远山'].flatMap(prefix=>
  ['小狐','夜猫','飞鱼','白鹭','松鼠','游侠','旅人','海鸥'].map(suffix=>prefix+suffix));
const TEAM_NAMES=['星河','长风','月影','破晓','苍穹','霜原','烈阳','潮汐'].flatMap(prefix=>
  ['远征','守望','回响','漫游','前锋','幻旅','锋芒','追猎'].map(suffix=>prefix+suffix));

// Keep the legacy pools above unchanged: their shuffle calls are part of saved draws.
const NICKNAMES_V2=[
  '追风','逐月','听雨','踏雪','拾光','寻星','揽月','望海',
  '沐风','迎春','听潮','枕云','乘风','踏浪','观星','采茶',
  '寻梅','拾贝','望山','听泉','临溪','渡江','看云','探花',
  '赏雪','寻竹','漫步','远游','问晴','听松','追光','寻梦',
].flatMap(prefix=>[
  '小狐','夜猫','飞鱼','白鹭','松鼠','游侠','旅人','海鸥',
  '小鹿','白兔','熊猫','青鸟','水獭','海豚','云雀','雪豹',
  '锦鲤','银狐','玄猫','白鲸','雨燕','松鸦','花狸','团雀',
  '灰兔','山雀','赤狐','海獭','灵猫','蓝鲸','小熊','喜鹊',
].map(suffix=>prefix+suffix));
const TEAM_NAMES_V2=[
  '星河','长风','月影','破晓','苍穹','霜原','烈阳','潮汐',
  '云海','青山','碧空','晨曦','晚霞','流光','极光','林海',
  '竹林','雪原','银河','沧海','春雨','秋风','夏夜','冬阳',
  '清泉','远帆','晴空','山岚','星火','虹桥','金桂','银杏',
].flatMap(prefix=>[
  '远征队','守望队','漫游队','先锋队','逐梦队','探险队','旅行团','同盟',
  '小分队','伙伴团','俱乐部','少年团','巡游队','领航队','追光队','探索团',
  '合奏团','乐游团','登山队','远行团','飞行队','寻宝队','接力队','竞速队',
  '应援团','观星团','踏浪队','登峰队','筑梦团','同行者','冒险家','梦想家',
].map(suffix=>prefix+suffix));

export function cupEntrants(cup:Cup):Entrant[] {return cup.roster??ENTRANTS;}
export function cupMembers(cup:Cup,id:string|null):Entrant[] {
  const ids=cup.format==='duos'?cup.teams?.find(team=>team.id===id)?.members??[]:id===null?[]:[id];
  return ids.flatMap(member=>{const entrant=cupEntrants(cup).find(entry=>entry.id===member);return entrant?[entrant]:[];});
}
export function cupSideName(cup:Cup,id:string|null):string {
  return (cup.format==='duos'?cup.teams?.find(team=>team.id===id)?.name:cupMembers(cup,id)[0]?.name)??'待定';
}
export function playerSide(cup:Cup):string|null {
  const player=cup.player;
  if(player===null)return null;
  return cup.format==='duos'?cup.teams?.find(team=>team.members.includes(player))?.id??null:cupMembers(cup,player)[0]?.id??null;
}
// Keep historical round IDs for the UI and saved cups.
export const roundNames=['入围赛','八强赛','半决赛','决赛','十六强赛','三十二强赛'];
const LEGACY_IDS=['strawberry:classic','strawberry:thorn_queen','peach:classic','peach:demolition','trash:classic','trash:scrap_fortress','coffee:classic','coffee:double_espresso','default:classic','default:magnetic_core','aubergine:classic','aubergine:sword_master'];

type Feeds=(number|null)[];
function layout(sides:number){
  const field=2**Math.floor(Math.log2(sides)), qualifiers=sides-field;
  const rounds:number[]=[], feeds:Feeds[]=[];
  for(let q=0;q<qualifiers;q++){ rounds.push(0);feeds.push([null,null]); }
  let previous=qualifiers;
  for(let size=field;size>=2;size/=2){
    const start=rounds.length;
    for(let i=0;i<size/2;i++){
      rounds.push(size===32?5:size===16?4:size===8?1:size===4?2:3);
      if(size===field){
        // Space qualifiers across the bracket: the two solo winners are in opposite halves.
        const q=Math.floor(i*qualifiers/(size/2));
        feeds.push(qualifiers&&Math.floor(q*(size/2)/qualifiers)===i?[q,null]:[null,null]);
      }else feeds.push([previous+2*i,previous+2*i+1]);
    }
    previous=start;
  }
  return {rounds,feeds};
}
const layouts=new Map([6,9,12,16,18,32].map(n=>[n,layout(n)] as const));
const ffaLayout={
  rounds:[...Array<number>(8).fill(5),...Array<number>(4).fill(4),1,1,3],
  feeds:Array.from({length:15},(_,id):Feeds=>id<8?[null,null,null,null]:
    id<12?[(id-8)*2,(id-8)*2,(id-8)*2+1,(id-8)*2+1]:
    id<14?[(id-12)*2+8,(id-12)*2+8,(id-12)*2+9,(id-12)*2+9]:[12,12,13,13]),
};
function cupLayout(cup:Cup){
  if(cup.rosterSize===32)return cup.format==='ffa'?ffaLayout:layouts.get(cup.format==='duos'?16:32);
  return cup.format==='ffa'?undefined:layouts.get(cup.matches.length+1);
}
export function cupParents(cup:Cup,id:number):number[] {
  return [...new Set(cupLayout(cup)?.feeds[id]?.filter((v):v is number=>v!==null)??[])];
}

function randomFor(seed:number):()=>number {
  let state=seed>>>0;
  return ()=>{
    state=(state+0x6d2b79f5)>>>0;
    let value=Math.imul(state^(state>>>15),state|1);
    value^=value+Math.imul(value^(value>>>7),value|61);
    return ((value^(value>>>14))>>>0)/4294967296;
  };
}
function shuffle<T>(values:readonly T[],random:()=>number):T[] {
  const result=[...values];
  for(let i=result.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}
function stageBag(random:()=>number,previous?:StageId):StageId[] {
  const bag=shuffle(STAGES,random);
  if(bag[0]===previous)[bag[0],bag[1]]=[bag[1],bag[0]];
  return bag;
}
function roster32(random:()=>number,repeat?:string):Entrant[] {
  const copies=shuffle(ENTRANTS,random).slice(0,32-ENTRANTS.length);
  if(repeat&&!copies.some(entrant=>entrant.id===repeat))copies[copies.length-1]=ENTRANTS.find(entrant=>entrant.id===repeat)!;
  const templates=[...ENTRANTS,...copies],names=shuffle(NICKNAMES,random);
  const skins=new Map(ENTRANTS.map(entrant=>[entrant.id,shuffle(SKINS,random)]));
  const counts=new Map<string,number>();
  return templates.map((template,index)=>{
    const count=counts.get(template.id)??0;
    counts.set(template.id,count+1);
    return {...template,id:index<ENTRANTS.length?template.id:'copy-'+(index-ENTRANTS.length+1)+':'+template.id,
      templateId:template.id,name:names[index],skin:skins.get(template.id)![count%SKINS.length]};
  });
}
function create32(seed:number,level:number,player:string|null,format:CupFormat,teammate:string|null):Cup {
  const random=randomFor(seed),roster=roster32(random,format==='duos'&&player===teammate?player??undefined:undefined);
  const entrants=shuffle(roster.map(entrant=>entrant.id),random);
  if(format==='duos'&&player!==null&&teammate!==null){
    const partner=roster.find(entrant=>entrant.id!==player&&entrant.templateId===teammate)!;
    const playerIndex=entrants.indexOf(player),partnerIndex=entrants.indexOf(partner.id),target=playerIndex^1;
    [entrants[target],entrants[partnerIndex]]=[entrants[partnerIndex],entrants[target]];
  }
  const teamNames=shuffle(TEAM_NAMES,random);
  const teams=format==='duos'?Array.from({length:16},(_,i)=>({
    id:'team-'+(i+1),name:teamNames[i],members:[entrants[2*i],entrants[2*i+1]] as [string,string],
  })):undefined;
  const sides=teams?shuffle(teams.map(team=>team.id),random):entrants;
  const {rounds,feeds}=format==='ffa'?ffaLayout:layouts.get(sides.length)!;
  const stages:StageId[]=[];
  while(stages.length<rounds.length-1)stages.push(...stageBag(random,stages.at(-1)));
  const finalStages=stageBag(random,stages[rounds.length-2]);
  if(format==='ffa')finalStages.push(...stageBag(random,finalStages.at(-1)));
  let cursor=0;
  const matches=rounds.map((round,id):CupMatch=>({id,round,
    seats:feeds[id].map(parent=>parent===null?sides[cursor++]:null),winner:null,games:[],
    stages:id===rounds.length-1?finalStages.slice(0,format==='ffa'?5:3):[stages[id]],
  }));
  return {seed,level,player,format,matches,roster,rosterSize:32,teammate:format==='duos'?teammate:null,...(teams?{teams}:{})};
}

export function createCup(seed:number,level:number,player:string|null,format:CupFormat='solo',legacy=false,options?:{size?:32;teammate?:string|null;nameVersion?:2}):Cup {
  if(!Number.isSafeInteger(seed))throw new RangeError('Seed must be a safe integer');
  if(!Number.isInteger(level)||level<1||level>20)throw new RangeError('Level must be an integer from 1 to 20');
  if(format!=='solo'&&format!=='duos'&&format!=='ffa')throw new RangeError('Unknown cup format');
  if(options?.size!==undefined&&options.size!==32)throw new RangeError('Unknown roster size');
  if(options?.teammate!==undefined&&options.teammate!==null&&!ENTRANTS.some(entrant=>entrant.id===options.teammate))throw new RangeError('Unknown teammate');
  const ids=legacy&&options?.size!==32?LEGACY_IDS:ENTRANTS.map(e=>e.id);
  if(player!==null&&!ids.includes(player))throw new RangeError('Unknown player');
  if(![12,18].includes(ids.length)||new Set(ids).size!==ids.length)throw new Error('Unexpected tournament roster');
  if(options?.size===32){
    const cup=create32(seed,level,player,format,options.teammate??null);
    if(options.nameVersion===2){
      // Rename only after the legacy draw is complete, using independent random streams.
      const names=shuffle(NICKNAMES_V2,randomFor(seed^0x4e49434b));
      const teamNames=shuffle(TEAM_NAMES_V2,randomFor(seed^0x5445414d));
      cup.roster!.forEach((entrant,index)=>{entrant.name=names[index];});
      cup.teams?.forEach((team,index)=>{team.name=teamNames[index];});
      cup.nameVersion=2;
    }
    return cup;
  }
  if(format==='ffa')throw new RangeError('FFA requires a 32 entrant roster');
  // Preserve the old random-call order, metadata and seed layout for existing saves.
  const random=randomFor(seed),entrants=shuffle(ids,random);
  const teams=format==='duos'?Array.from({length:ids.length/2},(_,i)=>{
    const members:[string,string]=[entrants[2*i],entrants[2*i+1]];
    return {id:'team-'+(i+1),name:members.map(id=>ENTRANTS.find(e=>e.id===id)!.name).join(' + '),members};
  }):undefined;
  const teamIds=teams?.map(t=>t.id);
  const sides=teamIds?(ids.length===12?teamIds:shuffle(teamIds,random)):entrants;
  const {rounds,feeds}=layouts.get(sides.length)!;
  const stages:StageId[]=[];
  while(stages.length<rounds.length-1)stages.push(...stageBag(random,stages.at(-1)));
  const matches=rounds.map((round,id):CupMatch=>({id,round,seats:[null,null],winner:null,games:[],
    stages:id===rounds.length-1?stageBag(random,stages[id-1]).slice(0,3):[stages[id]],
  }));
  // Visit regions in historical draw order (qualifier seats, then the direct seed).
  let cursor=0;
  const mainRound=rounds.find(r=>r!==0)!;
  for(const match of matches.filter(m=>m.round===mainRound)){
    for(const seat of [0,1] as const){
      const parent=feeds[match.id][seat];
      if(parent===null)match.seats[seat]=sides[cursor++];
      else matches[parent].seats=[sides[cursor++],sides[cursor++]];
    }
  }
  return teams?{seed,level,player,matches,format,teams}:{seed,level,player,matches};
}

export function recordGame(cup:Cup,id:number,winner:string,runnerUp?:string):void {
  if(!Number.isInteger(id)||id<0||id>=cup.matches.length)throw new RangeError('Unknown match');
  const match=cup.matches[id];
  if(!match||match.id!==id)throw new RangeError('Unknown match');
  if(match.winner!==null)throw new Error('Match is already finished');
  if(match.seats.some(seat=>seat===null))throw new Error('Match is not ready');
  if(typeof winner!=='string'||!match.seats.includes(winner))throw new RangeError('Winner must occupy a match seat');
  const ffa=cup.format==='ffa',final=id===cup.matches.length-1;
  if((ffa&&!final||runnerUp!==undefined)&&(typeof runnerUp!=='string'||runnerUp===winner||!match.seats.includes(runnerUp)))throw new RangeError('Runner-up must occupy a different match seat');
  const required=final?2:1;
  if(match.games.length>=match.stages.length||match.seats.some(seat=>match.games.filter(game=>game.winner===seat).length>=required))throw new Error('Match is already finished');
  const stage=match.stages[match.games.length];
  if(!STAGES.includes(stage))throw new Error('Missing or invalid stage');
  const clinches=match.games.filter(game=>game.winner===winner).length+1===required;
  const feeds=cupLayout(cup)?.feeds;
  if(!feeds||feeds.length!==cup.matches.length)throw new Error('Unknown cup layout');
  const nextId=feeds.findIndex(pair=>pair.includes(id));
  const next=cup.matches[nextId],nextSeats=nextId<0?[]:feeds[nextId].flatMap((parent,seat)=>parent===id?[seat]:[]);
  if(clinches&&nextId>=0&&(!next||next.winner!==null||next.games.length>0||nextSeats.some(seat=>next.seats[seat]!==null)))throw new Error('Next match seat is unavailable');
  const qualified=ffa&&!final?[winner,runnerUp!]:[winner];
  match.games.push({winner,stage,...(runnerUp!==undefined?{runnerUp}:{})});
  if(clinches){
    match.winner=winner;
    if(ffa)match.qualified=qualified;
    if(next)for(const [index,seat] of nextSeats.entries())next.seats[seat]=qualified[index];
  }
}
