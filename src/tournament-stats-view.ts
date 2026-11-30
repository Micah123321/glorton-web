import {cupMembers, cupSideName, type Cup, type CupMatch} from './tournament';
import {getForm} from './game/forms';
import {portraitSvg} from './game/art';
import type {CombatStatsRow} from './game/combat-stats';

const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const damageText=(value:number)=>value.toLocaleString('zh-CN',{maximumFractionDigits:1,minimumFractionDigits:1});
export function cupStatsTable(cup:Cup,match:CupMatch,stats:CombatStatsRow[]|undefined,caption='本局数据'):string {
  const entrants=match.seats.flatMap(id=>cupMembers(cup,id));
  if(!stats||stats.length!==entrants.length)return '<p class="cup-stats-missing">本局尚未记录数据，可观看回放或重演查看统计。</p>';
  const rows=entrants.map((entrant,slot)=>{
    const row=stats[slot],side=cup.format==='duos'?Math.floor(slot/2):slot,mine=entrant.id===cup.player;
    const team=cup.format==='duos'?cupSideName(cup,match.seats[side])+' · ':'';
    return '<tr data-stats-seat="'+slot+'" data-team="'+side+'"'+(mine?' class="cup-stats-mine"':'')+'><th scope="row"><span class="cup-stats-person"><span class="cup-stats-avatar" aria-hidden="true">'+portraitSvg(entrant.character,entrant.skin??(side===0?'red':'blue'))+'</span><span><strong>'+escape(entrant.name)+(mine?' <em>我</em>':'')+'</strong><small>'+escape(team+getForm(entrant.character,entrant.form).name)+'</small></span></span></th><td data-stat="kills">'+row.kills+'</td><td data-stat="deaths">'+row.deaths+'</td><td data-stat="damage">'+damageText(row.damage)+'</td><td data-stat="assists">'+row.assists+'</td></tr>';
  }).join('');
  return '<table class="cup-stats"><caption>'+escape(caption)+'</caption><colgroup><col class="cup-stats-name-col"><col><col><col class="cup-stats-damage-col"><col></colgroup><thead><tr><th scope="col">选手</th><th scope="col">击杀</th><th scope="col">死亡</th><th scope="col">伤害</th><th scope="col">助攻</th></tr></thead><tbody>'+rows+'</tbody></table>';
}
export const cupStatsNote='<p class="cup-stats-note">伤害为实际造成的累计伤害；助攻计入对手阵亡前 10 秒内造成伤害的其他选手，每次阵亡每人最多一次。</p>';
export function cupGameStats(cup:Cup,match:CupMatch,gameIndex:number):string {
  const game=match.games[gameIndex],rounds=game?.stats??game?.replay?.rounds.map(round=>round.stats??null);
  const tables=rounds?.map((round,index)=>cupStatsTable(cup,match,round??undefined,index?'加赛 '+index+' 数据':'本局数据')).join('')??cupStatsTable(cup,match,undefined);
  return '<small>'+escape(cupSideName(cup,game?.winner??null))+' 胜 · 第 '+(gameIndex+1)+' 局</small><h2>对局数据</h2>'+tables+cupStatsNote+'<div class="modal-actions"><button class="primary" data-cup="stats-close">返回签表</button></div>';
}
