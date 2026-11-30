import './tournament.css';
import {portraitSvg} from './game/art';
import {CPU_DIFFICULTIES,cpuDifficulty} from './game/difficulty';
import {getForm} from './game/forms';
import {CHARACTER} from './game/model';
import {ENTRANTS,cupEntrants,cupMembers,cupSideName,playerSide,cupParents,roundNames,type Cup,type CupMatch,type Entrant,type CupFormat} from './tournament';

type Setup = {level:number,player:string|null,format?:CupFormat,teammate?:string|null};
type Action = 'format'|'watch'|'join'|'level'|'pick'|'draw'|'match'|'mine'|'final'|'round'|'new'|'home'|'quick'|'auto'|'replay'|'stats';
const roundIds = (cup:Cup)=>[...new Set(cup.matches.map(m=>m.round))];
const roundName = (_cup:Cup,r:number)=>roundNames[r];
const afterBye = (cup:Cup)=>roundIds(cup)[1];
const skinNames:Record<string,string>={red:'红',blue:'蓝',green:'绿',orange:'橙'};
const maps = {rooftop:'城市屋顶',mogadishu:'摩加迪沙',b52:'B-52 轰炸机',space:'太空'};
const entrants = new Map(ENTRANTS.map(e=>[e.id,e]));
const esc = (s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const tally = (m:CupMatch,id:string|null)=>m.games.filter(g=>g.winner===id).length;
const fullName = (e:Entrant)=>(e.templateId?e.name+' · ':'')+CHARACTER[e.character].name+' · '+getForm(e.character,e.form).name+(e.skin?' · '+(skinNames[e.skin]??e.skin)+'色':'');
const byId = (id:string|null)=>id===null?undefined:entrants.get(id);
const indexLabel = (n:number)=>String(n+1).padStart(2,'0');

function cmd(action:Action,label:string,opt:{value?:number|string,selected?:boolean,locked?:boolean,cls?:string,title?:string}={}):string {
  const {value,selected,locked,cls='',title}=opt;
  return '<button type="button" class="cup-btn '+cls+'" data-cup="'+action+'"'+(value===undefined?'':' data-value="'+esc(String(value))+'"')+(selected===undefined?'':' aria-pressed="'+selected+'"')+(locked?' disabled':'')+(title?' title="'+esc(title)+'" aria-label="'+esc(title)+'"':'')+'>'+label+'</button>';
}
function head(title:string,kicker:string,locked:boolean):string {
  return '<header class="screen-head cup-head"><div>'+cmd('home','‹ 主菜单',{cls:'cup-back'})+'<small>GLORTON CUP / '+kicker+'</small></div><h1>'+title+'</h1></header>';
}
function portrait(e:Entrant):string {
  const special=e.form!=='classic';
  return '<span aria-hidden="true" class="cup-portrait'+(special?' cup-special':'')+'" style="--cup-tint:#'+getForm(e.character,e.form).color.toString(16).padStart(6,'0')+'">'+portraitSvg(e.character,e.skin??(special?'blue':'red'))+'<i></i></span>';
}
function identity(e:Entrant):string {
  return portrait(e)+'<span class="cup-name"><strong>'+esc(e.templateId?e.name:CHARACTER[e.character].name)+'</strong><small>'+esc((e.templateId?CHARACTER[e.character].name+' · ':'')+getForm(e.character,e.form).name)+(e.skin?' · '+(skinNames[e.skin]??e.skin):'')+'</small></span>';
}
function sideName(cup:Cup,id:string):string {
  const solo=cup.format!=='duos'&&cupMembers(cup,id)[0];
  return esc(solo?(solo.templateId?solo.name:fullName(solo)):cupSideName(cup,id));
}
function pairPortraits(members:Entrant[]):string {
  return '<span class="cup-pair-art">'+members.map(portrait).join('')+'</span>';
}
function sideIdentity(cup:Cup,id:string,members:Entrant[]):string {
  if(cup.format!=='duos')return identity(members[0]);
  return pairPortraits(members)+'<span class="cup-name" title="'+esc(members.map(fullName).join(' / '))+'"><strong>'+sideName(cup,id)+'</strong></span>';
}
function busyNote(busy:string):string {return busy?'<p class="cup-busy" role="status">'+esc(busy)+'</p>':'';}
function setupPage(setup:Setup,busy:string):string {
  const joined=setup.player!==null, locked=!!busy, active=cpuDifficulty(setup.level);
  const roster=ENTRANTS.map((e,i)=>{
    const body='<span class="cup-number" aria-hidden="true">'+indexLabel(i)+'</span>'+identity(e);
    return joined?cmd('pick',body,{cls:'cup-entry',value:e.id,selected:e.id===setup.player,locked,title:'选择'+fullName(e)}):'<div class="cup-entry">'+body+'</div>';
  }).join('');
  const duos=setup.format==='duos', ffa=setup.format==='ffa';
  const format='<fieldset><legend>赛制</legend><div class="cup-segment">'+cmd('format','单人淘汰赛',{value:'solo',selected:!duos&&!ffa,locked})+cmd('format','2v2 团队混战',{value:'duos',selected:duos,locked})+cmd('format','1v1v1v1 大混战',{value:'ffa',selected:ffa,locked})+'</div></fieldset>';
  const rules='32 名选手'+(duos?' · 16 支固定队伍 · 决赛三局两胜':ffa?' · 每场前二晋级 · 四人决赛先赢两局':' · 32 强淘汰赛 · 决赛三局两胜');
  const teammate=duos&&joined?'<fieldset class="cup-teammate"><legend>队友职业 · 电脑控制</legend><select data-cup-teammate aria-label="队友职业"'+(locked?' disabled':'')+'><option value="">随机队友</option>'+ENTRANTS.map(e=>'<option value="'+esc(e.id)+'"'+(setup.teammate===e.id?' selected':'')+'>'+esc(fullName(e))+'</option>').join('')+'</select></fieldset>':'';
  return '<section class="ink cup">'+head('锦标赛设置','报名处',locked)+'<div class="cup-config">'+format+teammate+'<fieldset><legend>参赛方式</legend><div class="cup-segment">'+cmd('watch','全程观战',{selected:!joined,locked})+cmd('join','亲自参赛',{selected:joined,locked})+'</div></fieldset><fieldset><legend>电脑难度</legend><div class="cup-segment">'+CPU_DIFFICULTIES.map(d=>cmd('level',d.label,{value:d.level,selected:d.level===active.level,locked})).join('')+'</div></fieldset></div><div class="cup-section-title"><h2>'+(joined?'选择你的职业':'可用职业')+'</h2><span>'+rules+'</span></div><p class="cup-rules">'+(ffa?'32 → 16 → 8 → 4；每场四人各自为战，前两名晋级。决赛先赢两局，最多五局。':duos?'32 人组成 16 队，队友固定。可选队友职业，也可选择相同职业。':'32 人单败淘汰，决赛三局两胜。')+' 重复职业配以随机皮肤与独立昵称，队名随机生成。</p><div class="cup-roster">'+roster+'</div>'+busyNote(busy)+'<footer class="cup-toolbar cup-setup-foot"><span>'+(joined&&byId(setup.player)?'出战：'+esc(fullName(byId(setup.player)!))+(duos?' · 队友：'+(setup.teammate?esc(fullName(byId(setup.teammate)!)):'随机'):''):'身份：观众')+'</span>'+cmd('draw','抽签开赛 →',{cls:'cup-primary',locked})+'</footer></section>';
}
function gameLog(cup:Cup,m:CupMatch,locked:boolean):string {
  if(!m.games.length)return '';
  const side=playerSide(cup), mine=side!==null&&m.seats.includes(side), single=m.games.length===1;
  const entry=(i:number)=>{
    const g=m.games[i], recorded=!!(g.replay||g.replayKey);
    if(!recorded&&mine)return '<span class="cup-log-buttons">'+cmd('stats','数据',{value:m.id+':'+i,cls:'cup-replay',locked,title:'查看第 '+(i+1)+' 局数据'})+'<span class="cup-no-replay" title="这局玩家比赛没有保存回放">回放未记录</span></span>';
    const label=recorded?'回放':'重演', title=(recorded?'回放':'按原种子重演')+'第 '+(m.id+1)+' 场第 '+(i+1)+' 局';
    return '<span class="cup-log-buttons">'+cmd('stats','数据',{value:m.id+':'+i,cls:'cup-replay',locked,title:'查看第 '+(i+1)+' 局数据'})+cmd('replay',label,{value:m.id+':'+i,cls:'cup-replay',locked,title})+'</span>';
  };
  const rows=m.games.map((g,i)=>'<li><div class="cup-log-result"><span>第 '+(i+1)+' 局 · '+maps[g.stage]+'</span><strong>'+sideName(cup,g.winner)+' 胜'+(g.runnerUp?' · '+sideName(cup,g.runnerUp)+' 第二名晋级':'')+'</strong></div>'+(single?'':entry(i))+'</li>').join('');
  return '<div class="cup-log-bar"><details class="cup-log"'+(single?'':' open')+'><summary>逐局战报 <b>'+m.games.length+'</b></summary><ol>'+rows+'</ol></details>'+(single?entry(0):'')+'</div>';
}
function seat(cup:Cup,m:CupMatch,id:string|null):string {
  const members=cupMembers(cup,id);
  if(id===null||!members.length)return '<div class="cup-seat cup-empty"><span aria-hidden="true">?</span>等待晋级</div>';
  const won=(m.qualified??[m.winner]).includes(id), mine=playerSide(cup)===id, duos=cup.format==='duos';
  const seeded=cup.matches.some(x=>x.round===0)&&m.round===afterBye(cup)&&!cup.matches.some(x=>x.round===0&&x.seats.includes(id));
  return '<div class="cup-seat'+(won?' cup-win':m.winner?' cup-out':'')+'">'+sideIdentity(cup,id,members)+'<span class="cup-seat-end">'+(mine?'<small>'+(duos?'我队':'我')+'</small>':'')+(seeded?'<small title="首轮轮空，直接进入'+roundName(cup,afterBye(cup))+'">轮空</small>':'')+(m.games.length?'<b aria-label="胜局 '+tally(m,id)+'">'+tally(m,id)+'</b>':'')+(won?'<i aria-label="晋级">✓</i>':'')+'</span></div>';
}
// Only unplayed descendants belong to the projected player route.
function projectedRoute(cup:Cup):Set<number> {
  const route=new Set<number>(), mine=playerSide(cup);
  if(mine===null)return route;
  const matches=cup.matches.filter(m=>m.seats.includes(mine));
  if(matches.some(m=>m.winner&&!(m.qualified??[m.winner]).includes(mine)))return route;
  const current=matches.at(-1);
  if(current)for(const m of cup.matches){
    if(!m.winner&&cupParents(cup,m.id).some(id=>id===current.id||route.has(id)))route.add(m.id);
  }
  return route;
}
function matchCard(cup:Cup,m:CupMatch,locked:boolean,projected:boolean):string {
  const side=playerSide(cup),mine=side!==null&&m.seats.includes(side),ready=m.seats.every(id=>id!==null),final=m.round===3;
  const state=m.winner?(final?'冠军已定':'已晋级'):ready?(final?'第 '+(m.games.length+1)+' 局':'待开赛'):'待定';
  const next=final?'第 '+(m.games.length+1)+' 局':'比赛';
  const venue=!m.winner&&ready?maps[m.stages[m.games.length]]:'';
  const action=ready&&!m.winner?'<div class="cup-match-actions">'+cmd('match',(mine?'出战':'观战')+(final?' · '+next:''),{value:m.id,cls:mine?'cup-primary':'',locked,title:(mine?'出战':'观战')+'：'+roundName(cup,m.round)+'第 '+(m.id+1)+' 场，'+next})+(!mine?cmd('quick','快速结算',{value:m.id,locked,title:'快速结算第 '+(m.id+1)+' 场的一局'}):'')+'</div>':'';
  const parents=cupParents(cup,m.id), feed=parents.length?'<p class="cup-feed">来自 '+parents.map(id=>'#'+indexLabel(id)).join('、')+(cup.format==='ffa'?' 各前二名':' 胜者')+'</p>':'';
  return '<article class="cup-match'+(mine?' cup-mine':projected?' cup-projected':'')+'" aria-label="'+roundName(cup,m.round)+'，第 '+(m.id+1)+' 场"><div class="cup-match-head"><b>#'+indexLabel(m.id)+'</b><span>'+(venue?esc(venue)+' · ':'')+state+'</span></div>'+feed+m.seats.map(id=>seat(cup,m,id)).join('')+action+gameLog(cup,m,locked)+'</article>';
}
function bracket(cup:Cup,round:number,locked:boolean):string {
  const projected=projectedRoute(cup), ids=roundIds(cup), active=ids.includes(round)?round:0;
  const tabs=ids.map(i=>cmd('round',roundName(cup,i),{value:i,selected:i===active,locked})).join('');
  const columns='style="grid-template-columns:repeat('+ids.length+',minmax(0,1fr))"';
  return '<nav '+columns+' class="cup-tabs" aria-label="签表轮次">'+tabs+'</nav><div '+columns+' class="cup-bracket">'+ids.map((i,index)=>{
    const matches=cup.matches.filter(m=>m.round===i), r=roundName(cup,i);
    // Fill empty qualifier rows on desktop so each line meets its actual feeder.
    const slots=index===0&&i===0?cup.matches.filter(m=>m.round===ids[1]).map(m=>cup.matches[cupParents(cup,m.id)[0]]):matches;
    return '<section class="cup-round" data-current="'+(active===i)+'" aria-label="'+r+'"><h3><small>R'+indexLabel(index)+'</small>'+r+'<span>'+matches.length+' 场</span></h3><div class="cup-round-list">'+slots.map(m=>m?'<div class="cup-slot">'+matchCard(cup,m,locked,projected.has(m.id))+'</div>':'<div aria-hidden="true"></div>').join('')+'</div></section>';
  }).join('')+'</div>';
}
function teamList(cup:Cup):string {
  if(cup.format!=='duos'||!cup.teams?.length)return '';
  const mine=playerSide(cup);
  return '<details class="cup-team-list"><summary>参赛队伍名单 <b>'+cup.teams.length+' 队</b></summary><ul>'+cup.teams.map(t=>{
    const members=cupMembers(cup,t.id);
    return '<li><strong>'+esc(t.name)+(mine===t.id?' <em>我的队伍</em>':'')+'</strong>'+members.map(e=>'<span>'+portrait(e)+esc(fullName(e))+'</span>').join('')+'</li>';
  }).join('')+'</ul></details>';
}
function champion(cup:Cup,id:string,locked:boolean):string {
  const duos=cup.format==='duos', members=cupMembers(cup,id), mine=playerSide(cup)===id;
  const route=roundIds(cup).map((r,i)=>{
    const m=cup.matches.find(x=>x.round===r&&x.seats.includes(id));
    const opponents=m?.seats.filter((other):other is string=>other!==null&&other!==id)??[];
    const opponent=opponents[0]??null;
    return '<li><span class="cup-leg">'+indexLabel(i)+'</span><span><small>'+roundName(cup,r)+'</small><strong>'+(opponent?'对阵 '+opponents.map(other=>sideName(cup,other)).join('、'):'轮空')+'</strong></span><b>'+(m&&opponent?cup.format==='ffa'?(m.round===3?'夺冠 · '+tally(m,id)+' 胜':m.winner===id?'第一名晋级':'第二名晋级'):tally(m,id)+' : '+tally(m,opponent):'直通'+roundName(cup,afterBye(cup)))+'</b></li>';
  }).join('');
  const [e]=members;
  const badge=duos?(mine?'我的冠军队伍':'冠军队伍'):!cup.player?'本届最强人机':mine?'玩家冠军':'人机冠军';
  const heading=duos?sideName(cup,id):esc(e.templateId?e.name:CHARACTER[e.character].name);
  const names=duos?members.map(p=>'<span>'+esc(fullName(p))+'</span>').join(''):esc(getForm(e.character,e.form).name);
  return '<div class="cup-podium">'+(duos?pairPortraits(members):portrait(e))+'<div><small>'+badge+'</small><h2>'+heading+'</h2><strong class="cup-podium-members">'+names+'</strong><p>操控者：'+(mine?(duos?'玩家 + 电脑':'玩家'):'电脑')+' · 难度：'+cpuDifficulty(cup.level).label+'</p></div></div><div class="cup-section-title"><h2>冠军路线</h2>'+cmd('new','重新开赛',{locked,cls:'cup-primary'})+'</div><ol class="cup-route">'+route+'</ol>';
}
export function cupView(cup:Cup|null,setup:Setup,round:number,busy:string):string {
  if(!cup)return setupPage(setup,busy);
  const locked=!!busy, champ=cup.matches.at(-1)?.winner, me=cupEntrants(cup).find(e=>e.id===cup.player), mine=playerSide(cup), duos=cup.format==='duos';
  const lost=mine&&cup.matches.find(m=>m.seats.includes(mine)&&m.winner!==null&&!(m.qualified??[m.winner]).includes(mine));
  const bye=cup.matches.some(m=>m.round===0)&&mine&&!cup.matches.some(m=>m.round===0&&m.seats.includes(mine));
  const progress=cup.matches.filter(m=>m.winner!==null).length+' / '+cup.matches.length+' 场完赛';
  const teammate=duos&&mine?cupMembers(cup,mine).find(e=>e.id!==cup.player):undefined;
  const info=me&&mine?(duos?'我的队伍：'+sideName(cup,mine):'我的选手：'+esc(fullName(me)))+(lost?' · '+roundName(cup,lost.round)+'已淘汰，转为观战':bye?' · 首轮轮空':''):'全程观战';
  const lineup=teammate&&me?'<span>我：'+esc(fullName(me))+'　队友：'+esc(fullName(teammate))+'</span>':'';
  return '<section class="ink cup'+(duos?' cup-duos':'')+(cup.format==='ffa'?' cup-ffa':'')+(cup.rosterSize===32?' cup-full':'')+'">'+head(champ?'锦标赛冠军':'锦标赛签表',duos?'2v2 团队混战':cup.format==='ffa'?'1v1v1v1 大混战':champ?'冠军榜':'淘汰赛',locked)+(champ?champion(cup,champ,locked):'')+'<div class="cup-toolbar cup-overview"><div><strong>'+info+'</strong>'+lineup+'<span>电脑难度：'+cpuDifficulty(cup.level).label+' · '+progress+'</span></div>'+(!champ?'<div class="cup-controls">'+(me&&!lost?cmd('mine','到我的比赛',{locked,cls:'cup-primary'}):cmd('auto','连续观战',{locked,cls:'cup-primary'}))+cmd('final','直达决赛',{locked})+'</div>':'')+'</div>'+busyNote(busy)+teamList(cup)+bracket(cup,round,locked)+(!champ?'<footer class="cup-toolbar"><span>'+(duos?'2v2 团队单败淘汰赛':cup.format==='ffa'?'四人混战 · 每场前二晋级 · 决赛先赢两局':'单败淘汰赛')+'</span>'+cmd('new','重新抽签',{locked})+'</footer>':'')+'</section>';
}
