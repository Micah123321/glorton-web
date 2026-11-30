import {CHARACTER, type StageId} from './game/model';
import {getForm} from './game/forms';
import {escapeHtml} from './leaderboard';
import type {GlobalLeaderboard, GlobalScoreEntry} from './leaderboard-rules';

const stageNames:Record<StageId,string> = {rooftop:'城市屋顶',mogadishu:'摩加迪沙',b52:'B-52 轰炸机',space:'太空'};
const numbers = new Intl.NumberFormat('zh-CN');
const dates = new Intl.DateTimeFormat('zh-CN', {year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const percent = new Intl.NumberFormat('zh-CN', {style:'percent',maximumFractionDigits:2});
export const formatScore = (value:number) => numbers.format(value);

export function globalBoardShell():string {
 return `<div class="global-board">
  <header class="gb-intro"><small>GLOBAL RANKING</small><h2>综合战力总榜</h2>
   <p>每位玩家只展示最高综合积分。</p></header>
  <div class="gb-tools"><button type="button" class="gb-challenge" data-action="ranked-challenge">开始计分挑战</button>
   <details class="gb-help"><summary><span aria-hidden="true">?</span> 怎么计分</summary>
    <p>每次击落得 100 基础分。挑战 1、2、3 位对手，分别乘以 1、1.35、1.65；再乘以命数倍率 min（1.25，3 ÷ 起始命数），最后加上 0–10% 的效率奖励。</p>
    <p>计分挑战固定道具频率为 3，关闭无敌星。新版耐力成绩单独排名，旧版纪录保留存档。客户端提交战绩，服务端计算综合积分。</p>
    <p>当前按同一浏览器和同一网络识别玩家，更换网络可能显示不同的个人排名。</p>
   </details></div>
  <div id="board-results" aria-live="polite"></div>
  <footer class="gb-footer"><button type="button" class="board-link" data-action="retry-board">刷新排行</button></footer>
 </div>`;
}

function personalSummary({personalBest:best,gapToPrevious:gap}:GlobalLeaderboard):string {
 let target = '暂无目标', note = '';
 if (best?.rank === 1) { target = '已是榜首'; note = '下一场，挑战自己的纪录。'; }
 else if (best && gap !== null) {
  // The API returns points to strictly overtake, including one point for a tie.
  target = gap === 1 ? '已同分' : formatScore(gap) + ' 分';
  note = gap === 1 ? '还需 ' + formatScore(gap) + ' 分稳超' : '单局最高分再提高这些即可稳超';
 }
 return `<section class="gb-personal" aria-label="个人排行摘要"><dl>
  <div><dt>我的最高分</dt><dd>${best ? formatScore(best.score) : '暂无成绩'}</dd></div>
  <div><dt>我的排名</dt><dd>${best ? '第 ' + formatScore(best.rank) + ' 名' : '未上榜'}</dd></div>
  <div><dt>距上一名</dt><dd>${target}</dd>${note ? '<small>' + note + '</small>' : ''}</div>
 </dl>${best ? '' : '<p class="gb-unranked">你还没有上榜。完成计分挑战并提交成绩，即可获得个人排名。</p>'}</section>`;
}

function elapsed(ms:number):string {
 return Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2,'0') + '.' + String(ms % 1000).padStart(3,'0');
}

function row(entry:GlobalScoreEntry):string {
 const {rank,score,kills,rules,breakdown:b} = entry;
 const name = escapeHtml(entry.name), character = CHARACTER[entry.character].name+(entry.form&&entry.form!=='classic'?' · '+getForm(entry.character,entry.form).name:'');
 const place = rank === 1 ? ' gb-gold' : rank === 2 ? ' gb-silver' : rank === 3 ? ' gb-bronze' : '';
 const date = new Date(entry.createdAt),dateValid=Number.isFinite(date.getTime());
 return `<li><details class="gb-row${place}${entry.isMine ? ' gb-mine' : ''}"><summary class="gb-grid">
  <span class="gb-rank"><span class="gb-sr">排名 </span>${formatScore(rank)}</span>
  <span class="gb-player"><span class="gb-byline"><b title="${name}"><bdi>${name}</bdi></b>${entry.isMine ? '<small class="gb-self">我</small>' : ''}</span><small>${character}</small></span>
  <strong class="gb-score"><span class="gb-sr">综合积分 </span>${formatScore(score)}</strong>
  <span class="gb-record"><span>${formatScore(kills)} 击落</span><small>1 打 ${formatScore(rules.opponents)}</small></span>
 </summary><div class="gb-detail">
  <p class="gb-fullname"><bdi>${name}</bdi> · ${character}</p><dl class="gb-facts">
  <div><dt>地图</dt><dd>${stageNames[rules.stage]}</dd></div><div><dt>起始命数</dt><dd>${formatScore(rules.stocks)}</dd></div>
  <div><dt>用时</dt><dd>${elapsed(entry.durationMs)}</dd></div><div><dt>达成时间</dt><dd><time${dateValid?' datetime="'+date.toISOString()+'"':''}>${dateValid?dates.format(date):'时间未记录'}</time></dd></div>
  </dl><p class="gb-formula"><b>积分分解</b> 基础 ${formatScore(b.base)} × 对手倍率 ${formatScore(b.opponentMultiplier)} × 命数倍率 ${formatScore(b.stockMultiplier)}（上限 1.25）×（1 + 效率奖励 ${percent.format(b.efficiencyMultiplier - 1)}）→ <strong>${formatScore(b.total)} 分</strong></p>
 </div></details></li>`;
}

export function renderGlobalBoard(data:GlobalLeaderboard):string {
 const {entries,totalPlayers} = data;
 const list = entries.length ? `<div class="gb-columnheads gb-grid" aria-hidden="true"><span>排名</span><span>玩家</span><span>综合积分</span><span>最佳战绩</span></div>
  <ol class="gb-list" aria-label="综合积分排名">${entries.map(row).join('')}</ol>` : '<p class="gb-empty">总榜暂无成绩，榜首虚位以待。</p>';
 return personalSummary(data) + `<section class="gb-standings"><div class="gb-list-title"><h3>总榜排名</h3><small>${totalPlayers > entries.length ? '前 ' + formatScore(entries.length) + ' 名 / ' : ''}共 ${formatScore(totalPlayers)} 人</small></div>${list}</section>`;
}
