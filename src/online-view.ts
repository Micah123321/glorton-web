import {portraitSvg} from './game/art';
import {CHARACTER, type StageId} from './game/model';
import {getForm} from './game/forms';
import {CPU_DIFFICULTIES,cpuDifficulty} from './game/difficulty';
import {formDetails,formMark,formPicker} from './forms-ui';
import {escapeHtml} from './leaderboard';
import {DEFAULT_CPU_LEVEL, ROOM_CHARACTERS, ROOM_STAGES, type RoomMember, type RoomRules, type RoomState, type RoomTicket} from './online-protocol';

export interface OnlineViewState {
  ticket: RoomTicket | null;
  room: RoomState | null;
  name: string;
  code: string;
  busy: boolean;
  message: string;
  connected: boolean;
}

type Action = 'create' | 'join' | 'copy' | 'ready' | 'start' | 'leave' | 'home' | 'rematch';
const stages: Record<StageId, string> = {rooftop:'城市屋顶', mogadishu:'摩加迪沙', b52:'B-52 轰炸机', space:'太空'};
const seats = [0, 1, 2, 3] as const;
const teams = ['红队', '蓝队', '绿队', '橙队'];
const skins = ['red', 'blue', 'green', 'orange'] as const;
const phases = {lobby:'集结中', loading:'正在预加载', playing:'对战进行中', finished:'对战已结束'};
const disabled = (v:boolean) => v ? ' disabled' : '';
function button(action:Action, label:string, inactive=false, style='', attrs=''):string {
  const submit = action === 'create' || action === 'join';
  return `<button type="${submit ? 'submit' : 'button'}" data-online-action="${action}" class="on-btn ${style}"${disabled(inactive)}${attrs}>${label}</button>`;
}
function option(value:string|number, label:string, current:string|number, inactive=false):string {
  return `<option value="${escapeHtml(String(value))}"${value === current ? ' selected' : ''}${disabled(inactive)}>${escapeHtml(label)}</option>`;
}
function feedback(primary:string, message:string):string {
  return `<div class="on-status" id="online-status" role="status" aria-live="polite" aria-atomic="true"><strong>${escapeHtml(primary)}</strong>${message && message !== primary ? `<span>${escapeHtml(message)}</span>` : ''}</div>`;
}
function heading(title:string, inRoom:boolean):string {
  return `<header class="on-heading"><div><span class="on-kicker" lang="en">GLORTON / NETPLAY</span><h1 id="online-title">${title}</h1></div>${inRoom ? '<span class="on-headmark" aria-hidden="true">VS</span>' : button('home','‹ 主菜单',false,'on-quiet')}</header>`;
}
function entry(view:OnlineViewState):string {
  return `${heading('远程对战',false)}<div class="on-entry">
    <label class="on-name" for="online-name"><strong>玩家昵称</strong><input id="online-name" data-online-field="name" name="nickname" autocomplete="nickname" maxlength="16" placeholder="输入你的昵称" value="${escapeHtml(view.name)}" required${disabled(view.busy)}></label>
    <div class="on-forms"><form id="online-create-form" data-online-form="create" class="on-form" aria-labelledby="online-create-title"><div><span class="on-index" aria-hidden="true">01</span><h2 id="online-create-title">创建房间</h2></div><p>默认 4 人 · 城市屋顶 · 3 条命</p>${button('create','创建房间 ›',view.busy,'on-primary')}</form>
    <form id="online-join-form" data-online-form="join" class="on-form" aria-labelledby="online-join-title"><div><span class="on-index" aria-hidden="true">02</span><h2 id="online-join-title">加入房间</h2></div><label class="on-code-label" for="online-code">房间码<input id="online-code" data-online-field="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" minlength="8" maxlength="8" placeholder="8 位房间码" value="${escapeHtml(view.code)}" required${disabled(view.busy)}></label>${button('join','加入房间 ›',view.busy,'on-secondary')}</form></div>
    ${feedback(view.busy ? '正在连接房间…' : '准备入场',view.message)}</div>`;
}
function seatCard(index:number, member:RoomMember|undefined, room:RoomState, me:RoomMember|undefined, interactive:boolean):string {
  const tag = `<b class="on-seat-number" lang="en">P${index + 1}</b>`;
  const host = !!me && !me.cpu && me.id === room.hostId;
  const cpuButton = (action:'add'|'remove',label:string) => `<button type="button" class="on-btn on-quiet" data-online-cpu-action="${action}" data-online-cpu-seat="${index}" aria-label="P${index+1} ${label}"${disabled(!interactive)}>${label}</button>`;
  if (!member) {
    const open = index < room.rules.capacity;
    return `<article class="on-seat on-empty" data-online-seat="${index}" aria-label="P${index + 1} ${open?'等待玩家':'未开放'}"><div class="on-seat-head">${tag}</div><span aria-hidden="true" class="on-placeholder">${open?'+':'–'}</span><h3>${open?'等待玩家':'未开放'}</h3>${open&&host?'<div class="on-loadout">'+cpuButton('add','添加 CPU')+'</div>':''}</article>`;
  }
  const mine = member.id === me?.id;
  const cpu = member.cpu === true;
  const editable = mine || cpu && host;
  const name = escapeHtml(member.name);
  const character = ROOM_CHARACTERS.includes(member.character) ? member.character : 'default';
  const form = getForm(character,member.form);
  const team = seats.find(n=>n === member.team) ?? index;
  const teamLabel = teams[team];
  const difficulty = cpuDifficulty(member.aiLevel ?? DEFAULT_CPU_LEVEL);
  const selector = (field:'character'|'team'|'aiLevel', label:string, options:string) => `<label><span>${label}</span><select id="online-seat-${index}-${field}" ${cpu?'data-online-cpu-field':'data-online-field'}="${field}"${cpu?' data-online-cpu-seat="'+index+'"':''} aria-label="${cpu?'P'+(index+1)+' CPU ':'我的'}${label}"${disabled(!interactive)}>${options}</select></label>`;
  return `<article class="on-seat${mine?' on-mine':''}" data-online-seat="${index}"${cpu?' data-online-cpu="true"':''} aria-label="P${index + 1} ${name}">
    <div class="on-seat-head">${tag}<span>${cpu?'CPU':member.id === room.hostId?'房主':''}${mine ? (member.id === room.hostId?' · 我':'我') : ''}</span></div>
    <div class="on-art" aria-hidden="true">${portraitSvg(character,skins[room.rules.teams?team:index])}</div><h3 title="${name}">${name}</h3>
    <div class="on-badges">${cpu?'<span>电脑 · '+difficulty.label+'</span><span data-ready="true">自动准备</span>':'<span data-online="'+member.connected+'">'+(member.connected?'在线':'离线')+'</span><span data-ready="'+member.ready+'">'+(member.ready?'已准备':'未准备')+'</span>'}</div>
    <div class="on-loadout">${editable ? selector('character','角色', ROOM_CHARACTERS.map(c=>option(c,CHARACTER[c].name,character)).join('')) : `<div><span>角色</span><b>${CHARACTER[character].name}</b></div>`}
    ${editable ? formPicker(character,form.id,index,'online',!interactive) : `<div><span>形态</span><b>${formMark(form)}${form.name}</b></div>`}
    ${!cpu?'':host?selector('aiLevel','难度',CPU_DIFFICULTIES.map(d=>option(d.level,d.label,difficulty.level)).join('')):`<div><span>难度</span><b>${difficulty.label}</b></div>`}
    ${!room.rules.teams ? '' : editable ? selector('team','队伍',seats.map(n=>option(n,teams[n],team)).join('')) : `<div><span>队伍</span><b>${teamLabel}</b></div>`}</div>${formDetails(form,'online-form-detail-'+index)}${cpu&&host?cpuButton('remove','移除 CPU'):''}</article>`;
}
function rulesView(room:RoomState, host:boolean, interactive:boolean):string {
  const r = room.rules, lock = !host || !interactive;
  const select = (key:keyof RoomRules, label:string, options:string) => `<label>${label}<select data-online-rule="${key}"${disabled(lock)}>${options}</select></label>`;
  const toggle = (key:'starItems'|'teams', label:string) => `<label class="on-check"><input type="checkbox" data-online-rule="${key}"${r[key]?' checked':''}${disabled(lock)}>${label}</label>`;
  const times = [...new Set([30000,60000,120000,180000,300000,600000,r.timeLimitMs])].sort((a,b)=>a-b);
  return `<section class="on-rules" aria-labelledby="online-rules-title"><div class="on-section-head"><h2 id="online-rules-title">对战规则</h2><small>${room.phase !== 'lobby'?'规则已锁定':host?'房主设置':'由房主设置'}</small></div><div class="on-rule-grid">
    ${select('stage','地图',ROOM_STAGES.map(s=>option(s,stages[s],r.stage)).join(''))}
    ${select('capacity','人数上限',[2,3,4].map(n=>option(n,n+' 人',r.capacity,n<room.members.length||room.members.some(m=>m.seat>=n))).join(''))}
    ${select('rule','赛制',option('stock','命数制',r.rule)+option('time','计时制',r.rule))}
    ${r.rule==='stock' ? select('stocks','起始命数',Array.from({length:9},(_,i)=>option(i+1,(i+1)+' 条命',r.stocks)).join('')) : select('timeLimitMs','时限',times.map(ms=>option(ms,ms%60000===0 ? ms/60000+' 分钟' : ms/1000+' 秒',r.timeLimitMs)).join(''))}
    ${select('itemFrequency','道具频率',Array.from({length:6},(_,n)=>option(n,n===0?'关闭':n+' · 约 '+[0,20,15,11,8,5][n]+' 秒',r.itemFrequency)).join(''))}
    <div class="on-checks">${toggle('starItems','无敌星')}${toggle('teams','组队战')}</div></div></section>`;
}
function startBlock(room:RoomState):string {
  if (room.members.length<2) return '至少需要两位玩家';
  if (room.members.some(p=>!p.cpu&&!p.connected)) return '等待离线玩家重新连接';
  if (room.rules.teams && new Set(room.members.map(p=>p.team)).size<2) return '组队战至少需要两支队伍';
  if (room.members.some(p=>!p.cpu&&!p.ready)) return '等待全员准备';
  return '';
}
function roomView(view:OnlineViewState, room:RoomState):string {
  const me = view.ticket?.code === room.code ? room.members.find(m=>m.id===view.ticket?.memberId) : undefined;
  const host = !!me && !me.cpu && me.id === room.hostId;
  const active = !view.busy && view.connected && !!me?.connected;
  const interactive = active && room.phase==='lobby';
  const block = startBlock(room);
  const status = !view.connected ? '连接中断，等待重连' : room.phase!=='lobby' ? phases[room.phase] : view.busy ? '正在更新房间…' : !me ? '正在同步席位…' : block || (host?'全员就位，可以开赛':'全员就位，等待房主开赛');
  const canStart = host && interactive && !block;
  return `${heading('对战房间',true)}<div class="on-room"><div class="on-ticket"><div><span>房间码</span><strong>${escapeHtml(room.code)}</strong></div>${button('copy','复制邀请链接',false,'on-secondary')}</div>
    <section aria-labelledby="online-seats-title"><div class="on-section-head"><h2 id="online-seats-title">参战席位</h2><small>${room.members.length} / ${Number(room.rules.capacity)} 人 · ${phases[room.phase]}</small></div>
    <div class="on-seats">${seats.map(i=>seatCard(i,room.members.find(m=>m.seat===i),room,me,interactive)).join('')}</div></section>
    ${rulesView(room,host,interactive)}${feedback(status,view.message || room.message || '')}
    <footer class="on-actions">${button('leave','退出房间',view.busy,'on-quiet')}<div>${room.phase==='finished' ? (host ? button('rematch','再来一局',!active,'on-primary') : '<span>等待房主再开一局</span>') : room.phase==='lobby' ? button('ready',me?.ready?'取消准备':'准备',!interactive,host?'on-secondary':'on-primary',` aria-pressed="${!!me?.ready}"`)+(host ? button('start','开始对战 ›',!canStart,'on-primary',' aria-describedby="online-status"') : '') : ''}</div></footer></div>`;
}
export function renderOnline(view:OnlineViewState):string {
  const waiting = !view.room && !!view.ticket;
  const contents = view.room ? roomView(view,view.room) : waiting ? heading('对战房间',true)+`<div class="on-room">${feedback('正在同步房间…',view.message)}${button('leave','退出房间',view.busy,'on-quiet')}</div>` : entry(view);
  return `<section class="online-view" aria-labelledby="online-title">${contents}</section>`;
}
