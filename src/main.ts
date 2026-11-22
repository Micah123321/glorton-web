import Phaser from 'phaser';
import './styles.css';
import {TouchControls} from './touch-controls';
import {touchControlsView} from './touch-view';
import {mergeControls} from './touch-input';
import {ArenaEngine} from './game/engine';
import {ArenaScene,type DisplayOptions} from './game/scene';
import {portraitSvg} from './game/art';
import {originalAssetStatus} from './game/original-assets';
import {STEP_MS,CHARACTER,idleInput,type CharacterId,type ControlInput,type MatchConfig,type Fighter,type CombatEvent} from './game/model';
import {startRun,finishRun,savePlayerName,loadLeaderboard,escapeHtml,type BoardRules,type ScoreEntry} from './leaderboard';
import {DOWN_SPECIALS} from './game/combat-rules';
import {boardKey,validRules} from './leaderboard-rules';
import {AudioBus} from './audio';
import {InputBuffer,DEFAULT_BINDINGS,LAPTOP_BINDINGS,ACTIONS,ACTION_NAMES,keyLabel,loadBindings,validateBindings,type FourBindings,type BindingAction} from './input';

const roster=['strawberry','peach','trash','coffee','default','aubergine'] as const;
type Character=typeof roster[number];
const names=Object.fromEntries(roster.map(c=>[c,CHARACTER[c].name])) as Record<Character,string>;
const colors=['red','blue','green','orange'] as const;
type Color=typeof colors[number];
const colorNames=['红','蓝','绿','橙'];
const stages=['rooftop','mogadishu','b52','space'] as const;
type Stage=typeof stages[number];
const stageNames:Record<Stage,string>={rooftop:'城市屋顶',mogadishu:'摩加迪沙',b52:'B-52 轰炸机',space:'太空'};
const stageEN=['Rooftop','Mogadishu','B-52','Space'];
const modeNames={solo:'单人对战',versus:'多人对战',tutorial:'实战教程',endurance:'耐力挑战'};
type Mode=keyof typeof modeNames;
type Route='home'|'select'|'map'|'battle';
type Modal='controls'|'options'|'pause'|'result'|'lesson'|'leaderboard'|null;
type Slot={id:number;role:'human'|'cpu'|'off';level:number;character:Character;ready:boolean;skin:Color;team:number};
type Settings=DisplayOptions&{bindings:FourBindings;volume:number;musicVolume:number;muted:boolean;bestEndurance:number;enduranceRecords:Record<string,number>;itemFrequency:number;starItems:boolean};
const STORAGE='glorton-rooftop-v1';
const settings:Settings={bindings:loadBindings(null),volume:.55,musicVolume:.28,muted:false,bestEndurance:0,enduranceRecords:{},itemFrequency:3,starItems:false,cameraMode:'comfortable',quality:'balanced'};
function bounded(v:unknown,lo:number,hi:number,otherwise:number){return typeof v==='number'&&Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):otherwise;}
try{const s=JSON.parse(localStorage.getItem(STORAGE)??'null');if(s){if(s.cameraMode==='classic')settings.cameraMode='classic';if(['balanced','performance','sharp'].includes(s.quality))settings.quality=s.quality;settings.bindings=loadBindings(s.bindings);settings.volume=bounded(s.volume,0,1,settings.volume);settings.musicVolume=bounded(s.musicVolume,0,1,settings.musicVolume);settings.muted=s.muted===true;settings.starItems=s.starItems===true;settings.bestEndurance=Math.floor(bounded(s.bestEndurance,0,Number.MAX_SAFE_INTEGER,0));settings.itemFrequency=Math.round(bounded(s.itemFrequency,0,5,3));
 if(s.enduranceRecords&&typeof s.enduranceRecords==='object'&&!Array.isArray(s.enduranceRecords))for(const [key,score] of Object.entries(s.enduranceRecords)){if(/^endurance-v2:[1-3]:(rooftop|mogadishu|b52|space):[1-9][0-9]?:[0-5]:[01]$/.test(key)&&typeof score==='number'&&Number.isSafeInteger(score)&&score>=0)settings.enduranceRecords[key]=score;}}}catch{}
const BOARD_STORAGE='glorton-leaderboard-rules-v1';
let lastBoardRules:BoardRules|null=null;
try{const stored=JSON.parse(localStorage.getItem(BOARD_STORAGE)??'null');if(validRules(stored))lastBoardRules=stored;}catch{}
if(!lastBoardRules){
 const previous=Object.keys(settings.enduranceRecords).at(-1)?.split(':');
 if(previous){const [,opponents,stage,stocks,itemFrequency,starItems]=previous;const rules={opponents:Number(opponents),stage,stocks:Number(stocks),itemFrequency:Number(itemFrequency),starItems:starItems==='1'};if(validRules(rules))lastBoardRules=rules;}
}
function rememberBoardRules(rules:BoardRules){lastBoardRules={...rules};try{localStorage.setItem(BOARD_STORAGE,JSON.stringify(lastBoardRules));}catch{}}
const app=document.querySelector<HTMLDivElement>('#app')!;
const audio=new AudioBus(),input=new InputBuffer(settings.bindings);
audio.set(settings.volume,settings.muted,settings.musicVolume);
function save(){try{localStorage.setItem(STORAGE,JSON.stringify(settings));}catch{}audio.set(settings.volume,settings.muted,settings.musicVolume);input.bindings=settings.bindings;}
let route:Route='home',mode:Mode='solo',stage:Stage='rooftop',rule:'stock'|'time'='stock',stocks=3,timeLimitMs=300000;
let editing=0,slots:Slot[]=[],playing:Slot[]=[],modal:Modal=null,capture:{player:number;action:BindingAction}|null=null;
let engine:ArenaEngine|null=null,game:Phaser.Game|null=null;
let touch:TouchControls;
function resetInputs(){input.reset();touch?.reset();}
let clock=0,accumulator=0,lastHud=0,tutorialStep=0,travel=0,lastKills=0,recordBefore=0;
let elimination:number[]=[],previousFocus:HTMLElement|null=null;
let opponents=1,boardRequest=0;
let boardRules:BoardRules,boardBack:'result'|null=null;
type EnduranceRun={rules:BoardRules;key:string;token:string|null;state:'opening'|'ready'|'offline'|'sending'|'failed'|'sent';name:string;nameSaving:boolean;nameMessage:string;message:string;kills:number;durationMs:number};
let run:EnduranceRun|null=null;
const currentRules=():BoardRules=>({opponents,stage,stocks,itemFrequency:settings.itemFrequency,starItems:settings.starItems});
const formatSize=(n:number)=>'1 打 '+n;
const matchTitle=()=>modeNames[mode]+(mode==='endurance'?' · '+formatSize(opponents):'');
const raceTime=(ms:number)=>{const n=Math.max(0,Math.round(ms));return Math.floor(n/60000)+':'+String(Math.floor(n/1000)%60).padStart(2,'0')+'.'+String(n%1000).padStart(3,'0');};
const numNames=['一','二','三','四'];
const byId=(id:string)=>document.getElementById(id);
const fmt=(ms:number)=>{const sec=Math.ceil(Math.max(0,ms)/1000);return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');};
const portrait=(c:Character,skin:Color='red')=>portraitSvg(c as CharacterId,skin);
const active=()=>slots.filter(s=>s.role!=='off');
const nameOf=(s:Slot)=>s.role==='cpu'?'CPU '+(s.id+1):'P'+(s.id+1);
const opt=(value:string|number,label:string,current:unknown)=>`<option value="${value}" ${value===current?'selected':''}>${label}</option>`;
const btn=(action:string,text:string,cls='')=>`<button type="button" data-action="${action}" class="${cls}">${text}</button>`;
const tool=(action:string,label:string,icon:string)=>`<button type="button" class="icon-button" data-action="${action}" aria-label="${label}" title="${label}">${icon}</button>`;
function soundButton(){return tool('sound',settings.muted?'开启声音':'关闭声音',settings.muted?'♪ ×':'♫');}
function newSlots(m:Mode):Slot[]{return roster.slice(0,4).map((c,id)=>({id,character:c,role:id===0?'human':id===1?(m==='versus'?'human':'cpu'):'off',level:7,skin:'red',team:id,ready:false}));}
function setOpponents(n:number){opponents=n;for(const s of slots.slice(1)){s.role=s.id<=n?'cpu':'off';s.ready=s.role==='cpu';s.team=1;s.level=1;}editing=0;}
function randomizeChallengers(){const skins=colors.filter(c=>c!==playing[0].skin);for(const s of playing.slice(1)){s.character=roster[Math.floor(Math.random()*roster.length)];s.skin=skins.splice(Math.floor(Math.random()*skins.length),1)[0];}}
function startMode(m:Mode){mode=m;stage='rooftop';rule='stock';stocks=3;timeLimitMs=300000;slots=newSlots(m);editing=0;
 if(m==='tutorial'){Object.assign(slots[0],{character:'default',ready:true});Object.assign(slots[1],{character:'coffee',role:'human',ready:true});navigate('battle');}
 else {preloadStageArt();if(m==='endurance')setOpponents(1);navigate('select');}}
function eligible(){const players=active();return players.length>=2&&players.every(s=>s.ready)&&new Set(players.map(s=>s.team)).size>=2;}
function availableSkin(s:Slot,preferred:Color){if(mode==='endurance'&&s.id===0)return preferred;const taken=slots.filter(t=>t!==s&&t.ready&&t.role!=='off'&&t.character===s.character).map(t=>t.skin);const start=colors.indexOf(preferred);return colors.map((_,i)=>colors[(start+i)%4]).find(c=>!taken.includes(c))!;}
function selectFighter(i:number,c:Character){const s=slots[i];if(!s||s.role==='off'||(mode==='endurance'&&i!==0))return;s.character=c;s.skin=availableSkin(s,'red');s.ready=true;editing=active().find(t=>!t.ready)?.id??i;draw();}
function header(kicker:string,title:string,back='home',label='返回'){return `<header class="screen-head"><div><button data-action="${back}" aria-label="${label}" class="back">‹ ${label}</button><small>${kicker}</small></div><h1>${title}</h1></header>`;}
const homeRows=[['tutorial','How to Play','实战教程','移动、二段跳、出招、闪避与击飞训练'],['solo','Single Player Mode','单人对战 挑战电脑','与电脑较量，选好你的角色与对手。'],['versus','Multi Player Mode','多人对战','一块键盘，最多四位玩家。'],['endurance','Endurance','耐力挑战','挑战不断升级的对手。'],['leaderboard','Leaderboard','耐力排行榜','按相同规则比较击落数与用时。'],['controls','Controls','操作指南','设置四位玩家的按键与音量。'],['options','Options','游戏选项','设置道具出现的频率。']] as const;
function home(){return `<section class="home ink"><h1 class="logo" aria-label="The Fight for Glorton"><small>THE</small><strong>FIGHT</strong><small>FOR</small><strong>GLORTON</strong></h1><nav class="main-menu" aria-label="主菜单">${homeRows.map(([id,en,zh,hint])=>`<button data-action="${id}" data-hint="${hint}" aria-label="${zh}" class="${id==='solo'?'initial':''}">${en}<span>${zh.split(' ')[0]}</span></button>`).join('')}</nav><footer class="home-foot"><span id="menu-hint">${homeRows[1][3]}</span>${soundButton()}</footer></section>`;}
function slotView(s:Slot){const off=s.role==='off',fixed=mode==='endurance';return `<section class="slot ${off?'off':''} ${editing===s.id?'editing':''}" data-slot="${s.id}" data-team="${s.team}"><div class="slot-top"><button data-edit-player="${s.id}" draggable="${!off&&!fixed}" data-drag-player="${s.id}" ${off||fixed&&s.id>0?'disabled':''}>P${s.id+1} ${s.ready&&!off?'✓':''}</button>${fixed?`<b>${s.id===0?'玩家':'挑战对手'}</b>`:`<select aria-label="P${s.id+1} 槽位" data-field="role" data-slot="${s.id}">${opt('off','关闭',s.role)}${opt('human','玩家',s.role)}${opt('cpu','CPU',s.role)}</select>`}</div>${off?'<div class="empty-slot">OFF</div>':`<button class="slot-fighter" data-edit-player="${s.id}" ${fixed&&s.id>0?'disabled':''}><span class="slot-portrait">${s.ready&&!(fixed&&s.id>0)?portrait(s.character,s.skin):'?'}</span><b>${fixed&&s.id>0?'连续挑战':s.ready?names[s.character]:'选择角色'}</b></button><div class="slot-fields">${fixed&&s.id>0?'<span>Lv. 1 起 · 击落后升级</span>':`<div class="swatches" aria-label="P${s.id+1} 皮肤">${colors.map((c,n)=>`<button data-skin="${c}" data-player="${s.id}" class="swatch ${c}" aria-label="P${s.id+1} ${colorNames[n]}色皮肤" title="${colorNames[n]}色皮肤" aria-pressed="${s.skin===c}" ${!s.ready||!fixed&&slots.some(t=>t!==s&&t.role!=='off'&&t.ready&&t.character===s.character&&t.skin===c)?'disabled':''}></button>`).join('')}</div>${fixed?'':`<label>队伍<select data-field="team" data-slot="${s.id}">${colors.map((_,i)=>opt(i,colorNames[i]+'队',s.team)).join('')}</select></label>`}${s.role==='cpu'?`<label>难度<select data-field="level" data-slot="${s.id}">${Array.from({length:20},(_,i)=>opt(i+1,'Lv. '+(i+1),s.level)).join('')}</select></label>`:''}`}</div>`}</section>`;}
function combo(seat:number,dir:'up'|'down'){const keys=settings.bindings[seat];return keyLabel(keys[dir])+' + '+keyLabel(keys.special);}
function battleCombos(){if(touch?.available)return '<span>移动与攻击可同时按 · 护盾＋方向闪避 · 上招／下招可直接点</span>';return playing.filter(s=>s.role==='human'&&(mode!=='tutorial'||s.id===0)).map(s=>
  `<span><b>${nameOf(s)}</b> 下招 <kbd>${combo(s.id,'down')}</kbd> · 上招 <kbd>${combo(s.id,'up')}</kbd></span>`).join('');}
function enduranceSetup(){return `<div class="endurance-setup"><fieldset class="rule-toggle size-toggle"><legend>挑战人数</legend>${[1,2,3].map(n=>`<button data-opponents="${n}" aria-pressed="${opponents===n}">${formatSize(n)}</button>`).join('')}</fieldset><p class="endurance-best">本规则最高纪录 <b>${settings.enduranceRecords[boardKey(currentRules())]??0}</b> 击落</p>${btn('leaderboard','排行榜 ›','board-link')}</div>`;}
function selection(){return `<section class="setup ink">${header('01 / FIGHTER SELECT',modeNames[mode])}${mode==='endurance'?enduranceSetup():''}<div class="roster-title"><h2>选择角色</h2><b>${active().length?'P'+(editing+1)+' 选人':'请开启玩家槽位'}</b></div><div class="fighter-options">${roster.map(c=>`<button class="fighter-card" aria-label="${names[c]}" title="${DOWN_SPECIALS[c].name}：${DOWN_SPECIALS[c].description}" data-character="${c}" data-player="${editing}" ${slots[editing].role==='off'?'disabled':''} aria-pressed="${slots[editing].ready&&slots[editing].character===c}"><span class="fighter-art">${portrait(c)}</span><span class="fighter-name">${names[c]}</span><small class="fighter-skill">${DOWN_SPECIALS[c].name}</small></button>`).join('')}</div><div class="slot-grid">${(mode==='endurance'?active():slots).map(slotView).join('')}</div><footer class="step-foot"><span>${eligible()?'全员就位':active().length<2?'至少开启两个槽位':active().some(s=>!s.ready)?'选好每个已开启槽位的角色':'请分为至少两队'}</span><button class="primary" data-action="map" ${eligible()?'':'disabled'}>前往竞技场 ›</button></footer></section>`;}
function starOption(){return `<label class="star-option"><input type="checkbox" id="star-items" ${settings.starItems?'checked':''}> 无敌星</label>`;}
const thumbs:Record<Stage,number>={rooftop:901,mogadishu:897,b52:894,space:905};
const thumbUrl=(id:Stage)=>'/original/scenes/'+thumbs[id]+'-0.png';
let stageImages:HTMLImageElement[]=[];
function preloadStageArt(){if(!stageImages.length)stageImages=stages.map(id=>{const img=new Image();img.src=thumbUrl(id);return img;});}
function stagePreview(id:Stage){return '<img class="stage-geometry" src="'+thumbUrl(id)+'" decoding="sync" alt="'+stageNames[id]+'">';}
function rules(){return `<div class="rule-fields">${mode==='endurance'?`<strong>${formatSize(opponents)} · 挑战者命数</strong>`:`<fieldset class="rule-toggle"><legend>比赛规则</legend>${(['stock','time'] as const).map(r=>`<button data-rule="${r}" aria-pressed="${rule===r}">${r==='stock'?'命数制':'计时制'}</button>`).join('')}</fieldset>`}${rule==='stock'?`<label>起始命数<input type="number" id="stocks" min="1" max="99" step="1" value="${stocks}"></label>`:`<label>时限（秒）<input type="number" id="time-limit" min="30" max="3600" step="30" value="${timeLimitMs/1000}"></label>`}<label>道具频率<select id="item-frequency">${Array.from({length:6},(_,i)=>opt(i,i===0?'0 · 关闭':String(i),settings.itemFrequency)).join('')}</select></label>${starOption()}</div>`;}
function mapScreen(){return `<section class="setup ink">${header('02 / STAGE SELECT','选择战场','select','返回选人')}<div class="stage-grid">${stages.map((s,i)=>`<button class="stage-card stage-${s}" data-stage="${s}" aria-pressed="${s===stage}"><div class="stage-thumb">${stagePreview(s)}<small>0${i+1}</small></div><b>${stageEN[i]}</b><span>${stageNames[s]}</span></button>`).join('')}</div>${rules()}<footer class="step-foot"><span>${active().map(s=>nameOf(s)).join(' / ')} · ${matchTitle()}</span>${btn('start','开打！ ›','primary')}</footer></section>`;}

function hudSeat(id:number){const s=playing.find(p=>p.id===id);return `<div class="fighter-hud ${s?'':'vacant'}" data-seat="${id}" data-team="${s?.team??id}"><div class="hud-disc"><span class="hud-portrait" id="portrait-${id}">${s?portrait(s.character,s.skin):''}</span><strong class="hud-damage" id="damage-${id}">${s?'0%':'–'}</strong></div><span class="hud-name" id="name-${id}">${s?nameOf(s):'OFF'}</span><span class="stock-row" id="stocks-${id}"></span>${s?`<div class="hud-skill" id="down-special-${id}" data-ready="true"><div><b>${DOWN_SPECIALS[s.character].name}</b><span>就绪</span></div><progress max="100" value="100" aria-label="${nameOf(s)} 下招充能"></progress></div>`:'<div class="hud-skill vacant-skill" aria-hidden="true"></div>'}</div>`;}
function virtualPad(){const player=playing.find(s=>s.role==='human');return player?touchControlsView(player.id,nameOf(player)):'';}
function battle(){return `<section class="battle"><header class="battle-bar"><span><b>${stageEN[stages.indexOf(stage)]}</b> / ${matchTitle()}</span><span id="match-clock"></span>${tool('pause','暂停','Ⅱ')}</header><div class="arena-frame"><div id="game-mount" role="application" tabindex="0" aria-label="疯狂小人战斗竞技场"></div><div class="battle-hud">${[0,1,2,3].map(hudSeat).join('')}</div><div id="countdown" class="countdown" aria-live="polite"></div></div>${mode==='tutorial'?'<aside id="tutorial" class="lesson-strip" aria-live="polite"></aside>':''}<footer class="battle-foot"><span>${stageNames[stage]}</span><div class="battle-combos" id="battle-combos">${battleCombos()}</div><span>${mode==='tutorial'?'TRAINING':mode==='endurance'?'ENDURANCE':rule==='time'?'TIME MATCH':'STOCK MATCH'}</span></footer>${virtualPad()}</section>`;}
function draw(){app.innerHTML=`<main>${route==='home'?home():route==='select'?selection():route==='map'?mapScreen():battle()}</main><div id="modal-root"></div>`;}
function navigate(next:Route){if(game){game.destroy(true);game=null;}engine=null;resetInputs();capture=null;modal=null;route=next;run=null;
 if(next==='battle'){playing=active().map(s=>({...s}));if(mode==='endurance')randomizeChallengers();}
 audio.setScene(next==='battle'?stage:'menu');draw();if(next==='battle')mountGame();window.scrollTo(0,0);}
function mountGame(){const config:MatchConfig={mode,stage,characters:playing.map(s=>s.character),ai:playing.map(s=>s.role==='cpu'),aiLevels:playing.map(s=>s.level),skins:playing.map(s=>s.skin),teams:playing.map(s=>s.team),rule:mode==='tutorial'?'time':rule,stocks,timeLimitMs:mode==='tutorial'?0:timeLimitMs,itemFrequency:mode==='tutorial'?0:settings.itemFrequency,starItems:settings.starItems,seed:Math.floor(Math.random()*0x7fffffff)};
 engine=new ArenaEngine(config);elimination=[];clock=performance.now();accumulator=0;lastHud=0;tutorialStep=0;travel=0;lastKills=0;recordBefore=0;if(mode==='endurance'){const rules=currentRules(),key=boardKey(rules);rememberBoardRules(rules);recordBefore=settings.enduranceRecords[key]??0;run={rules,key,token:null,state:'opening',name:'',nameSaving:false,nameMessage:'',message:'',kills:0,durationMs:0};void registerRun(run,playing[0].character);}
 const size=settings.quality==='performance'?600:settings.quality==='sharp'?1200:900;const scene=new ArenaScene(engine,advance,playing.map(nameOf),settings);game=new Phaser.Game({type:Phaser.CANVAS,parent:'game-mount',width:size,height:size*2/3,backgroundColor:'#151515',scene:[scene],scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true,clearBeforeRender:false},fps:{target:60,smoothStep:false},audio:{noAudio:true},banner:false});updateHud();drawLesson();}
const lessonTitles=['移动','跳跃','二段跳','普通攻击','特殊攻击','举盾','闪避','击飞对手'];
function drawLesson(){const el=byId('tutorial');if(!el)return;const b=settings.bindings[0],labels:Record<BindingAction,string>={left:'←',right:'→',up:'↑ 跳跃',down:'↓',punch:'普攻',special:'远程',shield:'护盾'},k=(a:BindingAction)=>`<kbd>${touch.available?labels[a]:keyLabel(b[a])}</kbd>`;
 const hints=[`按 ${k('left')} 或 ${k('right')} 移动一段距离。`,`按 ${k('up')} 跳离地面。`,`起跳后松开 ${k('up')}，接近最高点时再按一次。`,`按 ${k('punch')} 出拳。`,`按 ${k('special')} 施放绝招，或按 ${k('down')} + ${k('special')} 使出${DOWN_SPECIALS['default'].name}。`,`站稳后按住 ${k('shield')} 举盾。`,`举盾时按 ${k('left')} 或 ${k('right')} 闪避。`,'连续命中会积累伤害；把对手打出场外。'];el.dataset.step=String(tutorialStep);el.innerHTML=tutorialStep<lessonTitles.length?`<strong>${tutorialStep+1}/${lessonTitles.length} · ${lessonTitles[tutorialStep]}</strong><span>${hints[tutorialStep]}</span>`:'<strong>训练完成！</strong><span>所有动作均已掌握。</span>';}
function checkLesson(f:Fighter,ctrl:ControlInput,events:CombatEvent[],oldX:number){if(!engine||tutorialStep>=lessonTitles.length)return;
 if(tutorialStep===0&&(ctrl.left!==ctrl.right)&&f.state==='run')travel+=Math.abs(f.x-oldX);
 const jump=events.some(e=>e.kind==='jump'&&e.player===f.id);
 const ok=[travel>=12,jump&&f.jumpCount===1,jump&&f.jumpCount===2,['punch','runPunch','airPunch','uppercut','backThrow'].includes(f.action),f.action==='special'||f.action==='upSpecial'||f.action==='downSpecial',f.state==='shield',f.state==='dodge',f.kills>lastKills][tutorialStep];
 lastKills=f.kills;if(ok){tutorialStep++;engine.tutorialStep=tutorialStep;drawLesson();if(tutorialStep===lessonTitles.length)openModal('lesson');}}
const currentScene=()=>game?.scene.getScene('ArenaScene') as ArenaScene|undefined;
function applyDisplay(reframe=false){const size=settings.quality==='performance'?600:settings.quality==='sharp'?1200:900;game?.scale.resize(size,size*2/3);currentScene()?.setDisplay(reframe);}
function displayOptions(){return `<div class="rule-fields display-options"><label>镜头<select id="camera-mode">${opt('comfortable','舒适 · 稳定无震屏',settings.cameraMode)}${opt('classic','经典 · 动态追踪',settings.cameraMode)}</select></label><label>画质<select id="render-quality">${opt('balanced','均衡',settings.quality)}${opt('performance','流畅优先',settings.quality)}${opt('sharp','高清',settings.quality)}</select></label></div>`;}
function advance(delta:number){if(!engine||modal||engine.paused){accumulator=0;clock=performance.now();return;}
 const e=engine,wall=performance.now();accumulator+=Math.min(delta,125);clock=wall-accumulator;
 while(accumulator>=STEP_MS&&!modal){clock+=STEP_MS;const virtual=touch.input.sample(clock),sample=input.sample(clock).map((keys,seat)=>mergeControls(keys,virtual[seat])),controls=playing.map(s=>s.role==='cpu'||mode==='tutorial'&&s.id!==0?idleInput():sample[s.id]);const oldX=e.fighters[0].x;
 currentScene()?.captureStep();e.step(controls);const events=e.events.splice(0);for(const event of events){const f=event.player===undefined?undefined:e.fighters[event.player];audio.play(event.kind,f?.character,event.kind==='pickup'&&(f?.starMs??0)>0?'star':f?.action);}
 e.fighters.forEach((f,i)=>{if(f.stocks<=0&&elimination[i]===undefined)elimination[i]=e.timeMs;});
 if(run&&e.enduranceKills>(settings.enduranceRecords[run.key]??0)){settings.enduranceRecords[run.key]=e.enduranceKills;save();}
 if(mode==='tutorial'&&e.phase!=='countdown')checkLesson(e.fighters[0],controls[0],events,oldX);
 accumulator-=STEP_MS;if(e.phase==='finished'&&!modal){if(run){run.kills=e.enduranceKills;run.durationMs=Math.round(e.timeMs);}updateHud();openModal('result');break;}}
 currentScene()?.setBlend(accumulator/STEP_MS);
 if(wall-lastHud>45){updateHud();lastHud=wall;}}
function setText(el:HTMLElement|null,value:string){if(el&&el.textContent!==value)el.textContent=value;}
function updateSkillHud(f:Fighter,seat:number){
 const el=byId('down-special-'+seat);if(!el)return;const rule=DOWN_SPECIALS[f.character],ms=Math.max(0,f.downSpecialCooldownMs),out=f.state==='eliminated';
 const ready=String(!out&&ms===0);if(el.dataset.ready!==ready)el.dataset.ready=ready;
 if(el.dataset.character!==f.character){el.dataset.character=f.character;setText(el.querySelector('b'),rule.name);el.title=rule.description;}
 setText(el.querySelector('span'),out?'出局':ms===0?'就绪':(Math.ceil(ms/100)/10).toFixed(1)+'s');
 const bar=el.querySelector('progress')!,value=out?0:Math.max(0,100-Math.ceil(100*ms/rule.cooldownMs));if(bar.value!==value)bar.value=value;
}
function updateHud(){if(!engine)return;const e=engine;e.fighters.forEach((f,i)=>{const s=playing[i];if(!s)return;updateSkillHud(f,s.id);const damage=byId('damage-'+s.id);setText(damage,Math.floor(f.damage)+'%');damage?.classList.toggle('danger',f.damage>=100);
 const fig=f as Fighter&{skin?:Color;score?:number},img=byId('portrait-'+s.id),key=f.character+':'+(fig.skin??s.skin);if(img&&img.dataset.key!==key){img.dataset.key=key;img.innerHTML=portrait(f.character,fig.skin??s.skin);}
 setText(byId('name-'+s.id),nameOf(s)+' · '+names[f.character]);setText(byId('stocks-'+s.id),mode==='tutorial'?'':rule==='time'?'积分 '+(fig.score??f.kills-f.deaths):f.stocks>0?'× '+f.stocks:'OUT');});
 setText(byId('countdown'),e.phase==='countdown'?String(Math.max(1,Math.ceil(e.countdownMs/1000))):e.phase==='playing'&&e.timeMs<500?'GO!':'');
 setText(byId('match-clock'),mode==='endurance'?`Lv. ${e.enduranceLevel??1} · ${e.enduranceKills??e.fighters[0].kills} KO`:mode==='tutorial'?'TRAINING':rule==='time'?fmt(e.remainingMs??(timeLimitMs-e.timeMs)):stocks+' STOCK');}
function controls(){return `<small>CONTROLS / SOUND</small><h2>操作设置</h2><div class="presets">${btn('preset-classic','经典按键')}${btn('preset-laptop','双人 · 无小键盘')}</div><table class="controls-table"><thead><tr><th>动作</th>${[1,2,3,4].map(i=>`<th>P${i}</th>`).join('')}</tr></thead><tbody>${ACTIONS.map(a=>`<tr><th scope="row">${ACTION_NAMES[a]}</th>${settings.bindings.map((b,i)=>`<td><button class="key-edit" data-bind-player="${i}" data-bind-action="${a}" aria-label="P${i+1} ${ACTION_NAMES[a]}" aria-pressed="${capture?.player===i&&capture.action===a}">${capture?.player===i&&capture.action===a?'按键…':keyLabel(b[a])}</button></td>`).join('')}</tr>`).join('')}${(['down','up'] as const).map(dir=>`<tr class="combo-row"><th scope="row">${dir==='down'?'下招':'上招'}</th>${settings.bindings.map((_,i)=>`<td>${combo(i,dir)}</td>`).join('')}</tr>`).join('')}</tbody></table><p id="binding-message" role="status">${capture?'按 Esc 取消。':'点击一个键位进行修改。'}</p>${(['volume','music-volume'] as const).map((id,i)=>{const value=Math.round((i?settings.musicVolume:settings.volume)*100);return `<label class="volume-row">${i?'背景音乐':'音效音量'}<input id="${id}" type="range" min="0" max="100" value="${value}"><output id="${id}-value">${value}%</output></label>`;}).join('')}`;}
function result(){if(!engine)return '';const e=engine,w=e.winner,winner=w==null?null:playing[w];const endurance=mode==='endurance',kills=e.enduranceKills??e.fighters[0].kills;
 const teamWin=winner&&playing.filter(s=>s.team===winner.team).length>1;
 const headline=endurance?`${kills} 击落！`:!winner?'平局！':teamWin?`${colorNames[winner.team]}队获胜！`:stage==='rooftop'&&winner.role==='human'?`玩家${numNames[winner.id]}，拿下屋顶！`:`${nameOf(winner)} 获胜！`;
 const rows=e.fighters.map((f,i)=>({f,s:playing[i],points:(f as Fighter&{score?:number}).score??f.kills-f.deaths,order:elimination[i]??Infinity}));
 const ranking=(r:typeof rows[number])=>rule==='time'?r.points:r.order;rows.sort((a,b)=>ranking(a)===ranking(b)?a.s.id-b.s.id:ranking(a)>ranking(b)?-1:1);let rank=0;
 return `<small>GAME SET!</small><h2>${headline}</h2>${endurance?`<p id="endurance-result">${formatSize(opponents)} · ${kills>recordBefore?'新纪录！ · ':''}最高纪录 ${run?settings.enduranceRecords[run.key]??0:0} · 用时 ${raceTime(e.timeMs)} · 出界 ${e.fighters[0].deaths}</p>${submissionForm()}`:`<table class="result-table"><thead><tr><th>排名</th><th>选手</th><th>击落</th><th>出界</th><th>${rule==='time'?'积分':'余命'}</th></tr></thead><tbody>${rows.map((r,i)=>{if(i===0||ranking(r)!==ranking(rows[i-1]))rank=i+1;return `<tr data-rank="${rank}" data-player="${r.s.id}"><th>${rank}</th><td>${nameOf(r.s)} · ${names[r.f.character]}</td><td>${r.f.kills}</td><td>${r.f.deaths}</td><td>${rule==='time'?r.points:r.f.stocks}</td></tr>`;}).join('')}</tbody></table>`}<div class="modal-actions">${btn('restart',endurance?'再来一局 · '+formatSize(opponents):'再来一局','primary')}${endurance?btn('leaderboard','排行榜'):''}${btn('select','返回选人')}${btn('home','主菜单')}</div>`;}
function submissionForm(){return '<form id="score-form" class="score-form"><label>排行榜昵称<input id="score-name" name="nickname" maxlength="16" required autocomplete="nickname" aria-describedby="score-help" placeholder="最多 16 个字符"></label>'+btn('save-player-name','保存名称','board-link')+'<button class="board-link" type="submit" id="submit-score">提交成绩</button><p id="score-help">同一浏览器和同一 IP 视为同一位玩家，改名对所有榜单生效。</p><p id="score-status" role="status"></p></form>';}
function syncSubmission(){
 const form=byId('score-form');if(modal!=='result'||!run||!form)return;
 const field=byId('score-name') as HTMLInputElement,button=byId('submit-score') as HTMLButtonElement,saveButton=form.querySelector<HTMLButtonElement>('[data-action=save-player-name]')!;
 const state=run.state,busy=run.nameSaving||state==='sending';field.readOnly=busy||state==='opening';if(field.value!==run.name)field.value=run.name;
 saveButton.disabled=busy||state==='opening';saveButton.textContent=run.nameSaving?'保存中…':'保存名称';
 button.disabled=busy||(state!=='ready'&&state!=='failed');button.textContent=state==='sending'?'提交中…':state==='sent'?'已提交':state==='failed'?'重试提交':'提交成绩';
 const messages={opening:'正在连接排行榜…',ready:'提交后昵称将公开显示。',offline:'开局时未连上排行榜，本局仅保留本地纪录。',sending:'正在提交本局成绩…',failed:'提交未确认，请重试。',sent:'本局成绩已提交。'};
 form.dataset.state=state;setText(byId('score-status'),[run.nameSaving?'正在保存名称…':run.nameMessage,run.message||messages[state]].filter(Boolean).join(' '));
}
async function registerRun(attempt:EnduranceRun,character:Character){
 try{const {runToken,playerName}=await startRun(attempt.rules,character);if(run!==attempt)return;attempt.token=runToken;attempt.name=playerName??'';attempt.state='ready';}
 catch(error){if(run!==attempt)return;attempt.state='offline';attempt.message=(error instanceof Error?error.message:'排行榜连接失败。')+' 本局仅保留本地纪录。';}syncSubmission();
}
function readScoreName(){
 const field=byId('score-name') as HTMLInputElement,name=field.value.trim();
 if(!name||name.length>16||/[\u0000-\u001f\u007f]/u.test(name)){field.setCustomValidity('请输入 1 至 16 个可显示的字符。');field.reportValidity();return;}
 field.focus({preventScroll:true});return name;
}
async function saveResultName(){
 const attempt=run;if(!attempt||modal!=='result'||engine?.phase!=='finished'||attempt.nameSaving||attempt.state==='sending'||attempt.state==='opening')return;
 const name=readScoreName();if(!name)return;attempt.name=name;attempt.nameSaving=true;syncSubmission();
 try{const profile=await savePlayerName(name);if(run!==attempt)return;attempt.name=profile.name;attempt.nameMessage='名称已保存。';if(boardIsOpen())void refreshBoard();}
 catch(error){if(run!==attempt)return;attempt.nameMessage='名称保存失败：'+(error instanceof Error?error.message:'请稍后重试。');}
 if(run===attempt){attempt.nameSaving=false;syncSubmission();}
}
app.addEventListener('submit',async event=>{
 if((event.target as Element).id!=='score-form')return;event.preventDefault();const attempt=run;
 if(!attempt||modal!=='result'||engine?.phase!=='finished'||!attempt.token||attempt.nameSaving||!['ready','failed'].includes(attempt.state))return;
 const name=readScoreName();if(!name)return;attempt.name=name;attempt.message='';attempt.nameMessage='';attempt.state='sending';syncSubmission();
 try{const {entry}=await finishRun(attempt.token,name,attempt.kills,attempt.durationMs);if(run!==attempt)return;attempt.name=entry.name;attempt.state='sent';rememberBoardRules(attempt.rules);if(boardIsOpen()&&boardKey(boardRules)===attempt.key)void refreshBoard();}
 catch(error){if(run!==attempt)return;attempt.state='failed';attempt.message=(error instanceof Error?error.message:'提交未确认。')+' 请重试本次提交。';}syncSubmission();
});
function boardIsOpen(){return modal==='leaderboard';}
function openBoard(){boardBack=modal==='result'?'result':null;boardRules=run?{...run.rules}:route==='select'?currentRules():lastBoardRules?{...lastBoardRules}:{opponents:1,stage:'rooftop',stocks:3,itemFrequency:settings.itemFrequency,starItems:settings.starItems};rememberBoardRules(boardRules);openModal('leaderboard');void refreshBoard();}
function boardView(){
 const r=boardRules;const select=(key:string,label:string,options:string)=>'<label>'+label+'<select data-filter="'+key+'">'+options+'</select></label>';
 const filters=[select('opponents','人数',[1,2,3].map(n=>opt(n,formatSize(n),r.opponents)).join('')),select('stage','地图',stages.map(s=>opt(s,stageNames[s],r.stage)).join('')),select('stocks','命数',Array.from({length:99},(_,i)=>opt(i+1,String(i+1),r.stocks)).join('')),select('itemFrequency','道具频率',Array.from({length:6},(_,n)=>opt(n,n===0?'关闭':String(n),r.itemFrequency)).join('')),'<label class="board-star"><input type="checkbox" data-filter="starItems" '+(r.starItems?'checked':'')+'> 无敌星</label>'];
 return '<small>ENDURANCE / LEADERBOARD</small><h2>耐力排行榜</h2><p class="board-order">每位玩家仅展示本规则最佳成绩。击落多者优先，同分用时少者在前。<br><small>同一浏览器和同一 IP 视为同一位玩家。成绩由玩家客户端提交。</small></p><div class="board-filters">'+filters.join('')+'</div><div id="board-results" aria-live="polite"></div>';
}
function changeFilter(field:HTMLInputElement|HTMLSelectElement){
 const key=field.dataset.filter,n=Number(field.value);
 if(key==='stage'&&stages.includes(field.value as Stage))boardRules={...boardRules,stage:field.value as Stage};
 else if(key==='starItems')boardRules={...boardRules,starItems:(field as HTMLInputElement).checked};
 else if((key==='opponents'&&n>=1&&n<=3||key==='stocks'&&n>=1&&n<=99||key==='itemFrequency'&&n>=0&&n<=5)&&Number.isInteger(n))boardRules={...boardRules,[key!]:n};else return;
 rememberBoardRules(boardRules);void refreshBoard();
}
function boardRows(entries:ScoreEntry[]){const rows=entries.map((e,i)=>'<tr><th scope="row">'+(i+1)+'</th><td><b>'+escapeHtml(e.name)+'</b><small>'+escapeHtml(names[e.character]??'')+'</small></td><td>'+Number(e.kills)+'</td><td>'+raceTime(Number(e.durationMs))+'</td></tr>');return '<table class="result-table board-table"><thead><tr><th>排名</th><th>挑战者</th><th>KO</th><th>用时</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>';}
async function refreshBoard(){
 const target=byId('board-results');if(!boardIsOpen()||!target)return;const request=++boardRequest;target.dataset.state='loading';target.setAttribute('aria-busy','true');target.innerHTML='<p class="board-notice">正在加载排行…</p>';
 try{const {entries}=await loadLeaderboard({...boardRules});if(request!==boardRequest||!target.isConnected)return;target.dataset.state=entries.length?'ready':'empty';target.innerHTML=entries.length?boardRows(entries):'<p class="board-notice">本规则暂无成绩。</p>';}
 catch{if(request!==boardRequest||!target.isConnected)return;target.dataset.state='error';target.innerHTML='<div class="board-notice">排行加载失败。 '+btn('retry-board','重试','board-link')+'</div>';}
 if(request===boardRequest)target.setAttribute('aria-busy','false');
}
function modalBody(){if(modal==='leaderboard')return boardView();if(modal==='options')return `<small>OPTIONS</small><h2>游戏选项</h2><div class="rule-fields"><label>道具频率<select id="item-frequency">${Array.from({length:6},(_,i)=>opt(i,i===0?'0 · 关闭':String(i),settings.itemFrequency)).join('')}</select></label>${starOption()}</div>${displayOptions()}<p>${settings.bestEndurance>0?'旧版耐力纪录：'+settings.bestEndurance+' 击落':''}</p>`;if(modal==='controls')return controls();if(modal==='result')return result();if(modal==='lesson')return `<small>TRAINING COMPLETE</small><h2>训练完成！</h2><p>八项实战任务全部达成。</p><div class="modal-actions">${btn('solo','进入单人对战','primary')}${btn('restart','重新训练')}${btn('home','主菜单')}</div>`;return `<small>PAUSE</small><h2>游戏暂停</h2><div class="modal-actions">${btn('resume','继续战斗','primary')}${btn('restart',mode==='endurance'?'重新开始 · '+formatSize(opponents):'重新开始')}${btn('controls','操作设置')}${btn('options','画面设置')}${mode==='tutorial'?'':btn('select','返回选人')}${btn('home','返回主菜单')}</div>`;}
function drawModal(){const root=byId('modal-root');if(!root)return;app.querySelector('main')!.inert=!!modal;const labels={options:'游戏选项',controls:'操作设置',pause:'游戏暂停',result:'对局结果',lesson:'教程完成',leaderboard:'耐力排行榜'};root.innerHTML=modal?`<div class="modal-backdrop"><section class="modal-panel ${modal==='leaderboard'?'wide board-panel':modal==='controls'?'wide':''}" role="dialog" aria-label="${labels[modal]}" aria-modal="true">${modal==='controls'||modal==='options'||modal==='pause'||modal==='leaderboard'?tool('close-modal','关闭','×'):''}${modalBody()}</section></div>`:'';if(modal){const focus=capture?root.querySelector<HTMLButtonElement>(`[data-bind-player="${capture.player}"][data-bind-action="${capture.action}"]`):root.querySelector<HTMLElement>('#score-name,button:not(:disabled)');focus?.focus();}if(modal==='result')syncSubmission();}
function openModal(next:Exclude<Modal,null>){if(!modal)previousFocus=document.activeElement as HTMLElement;modal=next;capture=null;if(engine){engine.paused=true;resetInputs();audio.setPaused(true);}drawModal();}
function closeModal(){capture=null;if(modal==='leaderboard'){boardRequest++;if(boardBack==='result'){boardBack=null;openModal('result');byId('modal-root')?.querySelector<HTMLButtonElement>('[data-action=leaderboard]')?.focus();return;}} if((modal==='controls'||modal==='options')&&engine){const hints=byId('battle-combos');if(hints)hints.innerHTML=battleCombos();drawLesson();openModal('pause');return;}modal=null;if(engine){engine.paused=false;resetInputs();clock=performance.now();accumulator=0;audio.setPaused(false);}drawModal();if(previousFocus?.isConnected)previousFocus.focus();}
app.addEventListener('click',event=>{const t=(event.target as Element).closest<HTMLButtonElement>('button');if(!t||t.disabled)return;audio.unlock();audio.play('ui');const d=t.dataset;
 if(d.opponents&&mode==='endurance'&&route==='select'&&['1','2','3'].includes(d.opponents)){setOpponents(Number(d.opponents));draw();app.querySelector<HTMLButtonElement>('[data-opponents="'+d.opponents+'"]')?.focus();return;}
 if(d.character){selectFighter(Number(d.player),d.character as Character);return;}
 if(d.editPlayer!==undefined){editing=Number(d.editPlayer);draw();return;}
 if(d.skin){const s=slots[Number(d.player)];s.skin=availableSkin(s,d.skin as Color);draw();return;}
 if(d.stage){stage=d.stage as Stage;draw();return;}if(d.rule){rule=d.rule as typeof rule;draw();return;}
 if(d.bindAction){capture={player:Number(d.bindPlayer),action:d.bindAction as BindingAction};drawModal();return;}
 switch(d.action){case 'save-player-name':void saveResultName();break;case 'leaderboard':openBoard();break;case 'retry-board':void refreshBoard();break;case 'solo':case 'versus':case 'tutorial':case 'endurance':startMode(d.action);break;case 'home':navigate('home');break;case 'select':navigate('select');break;
 case 'map':if(eligible())navigate('map');break;case 'start':case 'restart':navigate('battle');break;case 'pause':if(engine&&engine.phase!=='finished')openModal('pause');break;case 'controls':openModal('controls');break;case 'options':openModal('options');break;case 'close-modal':case 'resume':closeModal();break;
 case 'sound':settings.muted=!settings.muted;save();t.outerHTML=soundButton();break;
 case 'preset-classic':case 'preset-laptop':settings.bindings=structuredClone(DEFAULT_BINDINGS);if(d.action==='preset-laptop')settings.bindings[1]=structuredClone(LAPTOP_BINDINGS);capture=null;resetInputs();save();drawModal();break;}});
app.addEventListener('change',event=>{const t=event.target as HTMLInputElement|HTMLSelectElement;if(modal==='leaderboard'&&t.dataset.filter){changeFilter(t);return;}const n=Number(t.value),s=slots[Number(t.dataset.slot)];switch(t.dataset.field){
 case 'role':s.role=t.value as Slot['role'];if(s.role==='off'){s.ready=false;if(editing===s.id)editing=active().find(v=>!v.ready)?.id??active()[0]?.id??0;}else if(!s.ready)editing=s.id;draw();return;
 case 'level':s.level=n;draw();return;case 'team':s.team=n;draw();return;}
 if(t.id==='camera-mode'||t.id==='render-quality'){if(t.id==='camera-mode')settings.cameraMode=t.value as DisplayOptions['cameraMode'];else settings.quality=t.value as DisplayOptions['quality'];save();applyDisplay(t.id==='camera-mode');return;}
 if(t.id==='star-items'){settings.starItems=(t as HTMLInputElement).checked;save();}else if(t.id==='stocks'){stocks=Math.round(bounded(n,1,99,3));t.value=String(stocks);}else if(t.id==='time-limit'){timeLimitMs=30000*Math.round(bounded(n,30,3600,300)/30);t.value=String(timeLimitMs/1000);}else if(t.id==='item-frequency'){settings.itemFrequency=Math.round(bounded(n,0,5,3));save();}});
app.addEventListener('input',event=>{const t=event.target as HTMLInputElement;if(t.id==='score-name'&&run){run.name=t.value;t.setCustomValidity('');if(run.nameMessage){run.nameMessage='';syncSubmission();}return;}if(t.id==='volume'||t.id==='music-volume'){if(t.id==='volume')settings.volume=Number(t.value)/100;else settings.musicVolume=Number(t.value)/100;save();setText(byId(t.id+'-value'),t.value+'%');}});
for(const event of ['focusin','pointerover'])app.addEventListener(event,e=>{const t=(e.target as Element).closest<HTMLElement>('[data-hint]');if(t){setText(byId('menu-hint'),t.dataset.hint!);app.querySelector('.main-menu .initial')?.classList.remove('initial');}});
app.addEventListener('dragstart',e=>{const p=(e.target as Element).closest<HTMLElement>('[data-drag-player]')?.dataset.dragPlayer;if(p!==undefined)e.dataTransfer?.setData('text/plain',p);});
app.addEventListener('dragover',e=>{if((e.target as Element).closest('[data-character]'))e.preventDefault();});
app.addEventListener('drop',e=>{const c=(e.target as Element).closest<HTMLElement>('[data-character]')?.dataset.character,p=e.dataTransfer?.getData('text/plain');if(c&&p&&/^[0-3]$/.test(p)){e.preventDefault();selectFighter(Number(p),c as Character);}});
const timestamp=(e:KeyboardEvent)=>e.timeStamp>1e12?e.timeStamp-performance.timeOrigin:e.timeStamp;
window.addEventListener('keydown',e=>{if(!e.repeat)void audio.unlock();if(route==='home'&&!modal&&(e.code==='ArrowUp'||e.code==='ArrowDown')){e.preventDefault();const buttons=Array.from(app.querySelectorAll<HTMLButtonElement>('.main-menu button'));const i=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(i<0?1:(i+(e.code==='ArrowDown'?1:-1)+buttons.length)%buttons.length)].focus();return;}
 if(capture){e.preventDefault();if(e.repeat)return;if(e.code==='Escape'){capture=null;drawModal();return;}const next=structuredClone(settings.bindings);next[capture.player][capture.action]=e.code;if(!validateBindings(next)){setText(byId('binding-message'),'这个按键已被使用或不适合游戏，请换一个键。');return;}settings.bindings=next;resetInputs();save();capture=null;drawModal();return;}
 if(modal&&e.code==='Tab'){const all=Array.from(document.querySelectorAll<HTMLElement>('.modal-panel button:not(:disabled),.modal-panel input:not(:disabled),.modal-panel select:not(:disabled)'));const first=all[0],last=all.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}return;}
 if(e.code==='Escape'||e.code==='KeyP'){if(e.repeat)return;if((modal==='leaderboard'&&e.code==='Escape')||modal==='controls'||modal==='options'||modal==='pause'){e.preventDefault();closeModal();}else if(!modal&&engine&&engine.phase!=='finished'){e.preventDefault();openModal('pause');}return;}
 if(engine&&!modal&&settings.bindings.some(b=>Object.values(b).includes(e.code))){e.preventDefault();if(!e.repeat)input.feed(e.code,true,timestamp(e));}});
window.addEventListener('keyup',e=>{if(engine&&!modal)input.feed(e.code,false,timestamp(e));});
function autoPause(){resetInputs();if(engine&&engine.phase!=='finished'&&!modal)openModal('pause');}
window.addEventListener('blur',autoPause);document.addEventListener('visibilitychange',()=>{if(document.hidden)autoPause();});
if(import.meta.env.DEV)Object.defineProperty(window,'__ARENA__',{configurable:true,value:{get engine(){return engine;},get route(){return route;},get input(){return input;},get tutorialStep(){return tutorialStep;},get fps(){return game?.loop.actualFps??0;},get stepMs(){return STEP_MS;},audio(){return audio.diagnostics();},assets(){return originalAssetStatus();},performance(){return (game?.scene.getScene('ArenaScene') as ArenaScene|undefined)?.diagnostics();},snapshot(){return engine?{phase:engine.phase,paused:engine.paused,timeMs:engine.timeMs,winner:engine.winner,fighters:structuredClone(engine.fighters),projectiles:structuredClone(engine.projectiles)}:null;}}});
touch=new TouchControls(app,()=>route==='battle'&&!!engine&&!modal&&engine.phase!=='finished',()=>{void audio.unlock();},()=>{const hints=byId('battle-combos');if(hints)hints.innerHTML=battleCombos();drawLesson();});
navigate('home');
