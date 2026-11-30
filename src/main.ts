import {CupFlow, preferredRound, roundNames} from './tournament-flow';
import {cupView} from './tournament-view';
import {cupStatsTable,cupStatsNote,cupGameStats} from './tournament-stats-view';
import {attachCombatStats,readCombatStats} from './game/combat-stats';
import {ENTRANTS, cupMembers, cupSideName, playerSide, type CupMatch} from './tournament';
import {judgeCupGame, makeCupConfig, cupRunnerUp, type CupResult} from './tournament-battle';
import {newReplayRound,recordReplayInput,type ReplayRound} from './tournament-replay';
import {CanvasHost,type FrameLimit} from './game/canvas-host';
import './styles.css';
import './super-skills.css';
import './online.css';
import {OnlineClient} from './online-client';
import {renderOnline} from './online-view';
import {RollbackSession} from './netcode';
import {reconcileOnlineEliminations,confirmedRankingHistory,stockRankingOrder,type ConfirmedRankingSnapshot} from './online-ranking';
import {defaultRoomRules,cleanName,predictionWindow,inputLeadFrames,HISTORY_FRAMES,type MatchStart,type RoomRules,type ServerMessage} from './online-protocol';
import type {EngineSnapshot} from './game/engine';
import {loadOriginalScenes,suspendOriginalScenes,originalSceneCacheStats} from './game/original-scenes';
import {TouchControls} from './touch-controls';
import {GameFullscreen} from './fullscreen';
import {renderResolution} from './render-resolution';
import './fullscreen.css';
import {touchControlsView} from './touch-view';
import {mergeControls} from './touch-input';
import {ArenaEngine} from './game/engine';
import {CPU_DIFFICULTIES,cpuDifficulty} from './game/difficulty';
import {ArenaScene,type DisplayOptions} from './game/scene';
import {portraitSvg} from './game/art';
import {originalAssetStatus,loadOriginalAssets,suspendOriginalAssets} from './game/original-assets';
import {STEP_MS,CHARACTER,idleInput,type CharacterId,type ControlInput,type MatchConfig,type Fighter,type CombatEvent} from './game/model';
import {LeaderboardApiError,startRun,finishRun,savePlayerName,loadGlobalLeaderboard,escapeHtml,type BoardRules} from './leaderboard';
import {getForm, formsFor, isEnabledForm, normalizeForm, type FormId} from './game/forms';
import {formDetails, formPicker, formSkill,activeFormSkill} from './forms-ui';
import './forms.css';
import {boardKey,rankedRules,compositeScore,scoreBreakdown,validScore} from './leaderboard-rules';
import {globalBoardShell,renderGlobalBoard} from './leaderboard-view';
import './leaderboard-global.css';
import {AudioBus} from './audio';
import {FormAudioObserver} from './form-audio-cues';
import {InputBuffer,DEFAULT_BINDINGS,LAPTOP_BINDINGS,ACTIONS,ACTION_NAMES,keyLabel,loadBindings,loadInputMode,validateBindings,type InputMode,type FourBindings,type BindingAction} from './input';

const roster=['strawberry','peach','trash','coffee','default','aubergine'] as const;
type Character=typeof roster[number];
const names=Object.fromEntries(roster.map(c=>[c,CHARACTER[c].name])) as Record<Character,string>;
const ranges:Record<Character,string>={strawberry:'中距牵制',peach:'远程射击',trash:'近身控场',coffee:'近身突袭',default:'近远均衡',aubergine:'远程压制'};
function fighterTags(c:Character){const {speed,weight}=CHARACTER[c];return '<span class="fighter-tags" id="tags-'+c+'"><span>'+ranges[c]+'</span><small>'+({0.4:'慢速',0.5:'中速',0.6:'快速',0.625:'极速'}[speed])+' · '+({0.4:'轻量',0.5:'中量',0.6:'重量'}[weight])+'</small></span>';}
function randomChoice<T>(pool:readonly T[],previous?:T){const options=pool.filter(value=>value!==previous);return options[Math.floor(Math.random()*options.length)];}
const colors=['red','blue','green','orange'] as const;
type Color=typeof colors[number];
const colorNames=['红','蓝','绿','橙'];
const stages=['rooftop','mogadishu','b52','space'] as const;
type Stage=typeof stages[number];
const stageNames:Record<Stage,string>={rooftop:'城市屋顶',mogadishu:'摩加迪沙',b52:'B-52 轰炸机',space:'太空'};
const stageEN=['Rooftop','Mogadishu','B-52','Space'];
const modeNames={solo:'单人对战',versus:'多人对战',tutorial:'实战教程',endurance:'耐力挑战'};
type Mode=keyof typeof modeNames;
type Route='home'|'select'|'map'|'battle'|'online'|'cup';
type Modal='controls'|'options'|'pause'|'result'|'lesson'|'leaderboard'|'cup-stats'|null;
type Slot={id:number;role:'human'|'cpu'|'off';level:number;character:Character;form:FormId;picked:boolean;ready:boolean;skin:Color;team:number};
type Settings=DisplayOptions&{displayMode:'default'|'large'|'fullscreen';bindings:FourBindings;inputMode:InputMode;volume:number;musicVolume:number;muted:boolean;bestEndurance:number;enduranceRecords:Record<string,number>;itemFrequency:number;starItems:boolean};
const STORAGE='glorton-rooftop-v1';
const settings:Settings={displayMode:'default',bindings:loadBindings(null),inputMode:'modern',volume:.55,musicVolume:.28,muted:false,bestEndurance:0,enduranceRecords:{},itemFrequency:3,starItems:false,cameraMode:'comfortable',quality:'balanced',frameLimit:0};
function bounded(v:unknown,lo:number,hi:number,otherwise:number){return typeof v==='number'&&Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):otherwise;}
try{const s=JSON.parse(localStorage.getItem(STORAGE)??'null');if(s){if(s.displayMode==='fullscreen'||s.displayMode==='large')settings.displayMode=s.displayMode;if(s.cameraMode==='classic')settings.cameraMode='classic';if(['balanced','performance','sharp'].includes(s.quality))settings.quality=s.quality;if([0,30,60,120].includes(s.frameLimit))settings.frameLimit=s.frameLimit;settings.bindings=loadBindings(s.bindings);settings.inputMode=loadInputMode(s.inputMode);settings.volume=bounded(s.volume,0,1,settings.volume);settings.musicVolume=bounded(s.musicVolume,0,1,settings.musicVolume);settings.muted=s.muted===true;settings.starItems=s.starItems===true;settings.bestEndurance=Math.floor(bounded(s.bestEndurance,0,Number.MAX_SAFE_INTEGER,0));settings.itemFrequency=Math.round(bounded(s.itemFrequency,0,5,3));
 if(s.enduranceRecords&&typeof s.enduranceRecords==='object'&&!Array.isArray(s.enduranceRecords))for(const [key,score] of Object.entries(s.enduranceRecords)){if(/^endurance-v[23]:[1-3]:(rooftop|mogadishu|b52|space):[1-9][0-9]?:[0-5]:[01]$/.test(key)&&typeof score==='number'&&Number.isSafeInteger(score)&&score>=0)settings.enduranceRecords[key]=score;}}}catch{}
const GLOBAL_LOCAL_STORAGE='glorton-global-best-v2';
let localBestPoints=0,pointsBefore=0,rankedChallenge=true;
try{localBestPoints=Math.floor(bounded(Number(localStorage.getItem(GLOBAL_LOCAL_STORAGE)),0,100000000,0));}catch{}
const app=document.querySelector<HTMLDivElement>('#app')!;
const audio=new AudioBus(),input=new InputBuffer(settings.bindings);
const skillAudio=new FormAudioObserver();
function playSkillFrame(e:ArenaEngine){if(e.phase==='playing')audio.playSkillCues(skillAudio.collect(e,e));}
audio.set(settings.volume,settings.muted,settings.musicVolume);
function save(){try{localStorage.setItem(STORAGE,JSON.stringify(settings));}catch{}audio.set(settings.volume,settings.muted,settings.musicVolume);input.bindings=settings.bindings;}
let route:Route='home',mode:Mode='solo',stage:Stage='rooftop',rule:'stock'|'time'='stock',stocks=3,timeLimitMs=300000;
let formTrial=false,trialPage:0|1=0,trialNoCooldown=true;
let editing=0,slots:Slot[]=[],playing:Slot[]=[],modal:Modal=null,capture:{player:number;action:BindingAction}|null=null;
let engine:ArenaEngine|null=null,game:CanvasHost|null=null;
const online=new OnlineClient();
const cupFlow=new CupFlow(()=>{if(route==='cup')draw();},id=>openCupMatch(id),true);
let cupAuto=false,cupTimer:ReturnType<typeof setTimeout>|null=null;
function stopCupTimer(){if(cupTimer!==null)clearTimeout(cupTimer);cupTimer=null;}
function autoCupNext(){
 stopCupTimer();const live=cupLive,cup=cupFlow.cup;
 if(!live||live.playback||!cup||!cupAuto||document.hidden||modal!=='result'||live.outcome===null)return;
 cupTimer=setTimeout(()=>{cupTimer=null;if(!cupAuto||cupLive!==live||document.hidden)return;
  if(live.outcome==='tie'){openCupMatch(live.match.id,live.extra+1);return;}
  const m=cup.matches.find(m=>!m.winner&&m.seats.every(Boolean));if(m)openCupMatch(m.id);else navigate('cup');
 },10000);
}
type CupPlayback={frame:number;inputAt:number;pauseAt:number;input:ControlInput;speed:1|2|4;expected?:ReplayRound;error:boolean};
let cupLive:{match:CupMatch,config:MatchConfig,extra:number,gameNo:number,outcome:CupResult|null,
 rounds:ReplayRound[];playback?:CupPlayback}|null=null;
function localInputSeat(seat:number){return cupLive?0:seat;}
function openCupMatch(id:number,extra=0){
 const cup=cupFlow.cup,m=cup?.matches[id];if(!cup||!m||m.winner||!m.seats.every(Boolean))return;
 const config=makeCupConfig(cup,m,extra);
 const rounds=extra>0&&cupLive?.match===m&&cupLive.outcome==='tie'?cupLive.rounds:[];
 rounds.push(newReplayRound());
 cupLive={match:m,config,extra,gameNo:m.games.length+1,outcome:null,rounds};
 mountCup(config);
}
function openCupReplay(id:number,index:number,extra=0,speed:1|2|4=1){
 const cup=cupFlow.cup,m=cup?.matches[id],g=m?.games[index];if(!cup||!m||!g)return;
 const expected=g.replay?.rounds[extra];if(g.replay&&!expected)return;
 const config=makeCupConfig(cup,m,extra,index);if(!expected&&!config.ai?.every(Boolean))return;
 cupAuto=false;cupFlow.round=m.round;
 cupLive={match:m,config,extra,gameNo:index+1,outcome:null,rounds:[],playback:{frame:0,inputAt:0,pauseAt:0,input:idleInput(),speed,expected,error:false}};
 mountCup(config);
}
function mountCup(config:MatchConfig){
 const cup=cupFlow.cup!;
 mode='versus';formTrial=false;stage=config.stage!;rule='stock';stocks=config.stocks;timeLimitMs=config.timeLimitMs??300000;
 slots=config.characters.map((character,i)=>({id:i,role:config.ai?.[i]?'cpu':'human',level:cup.level,character,form:config.forms![i],picked:true,ready:true,skin:(config.skins?.[i]??colors[i]) as Color,team:config.teams?.[i]??i}));
 navigate('battle');
}
function cupPage(){return cupView(cupFlow.cup,cupFlow.setup,cupFlow.round,cupFlow.busy)+(cupFlow.error?'<p role="alert">'+cupFlow.error+'</p>':'');}
let cupStatsSelection:{match:number;game:number}|null=null;
function cupAction(action:string,value?:string){
 const cup=cupFlow.cup,live=cupLive;
 if(action==='stats-close'){closeModal();return;}
 if(action==='stop-auto'){cupAuto=false;stopCupTimer();drawModal();return;}
 if(action==='stats'&&route==='cup'&&!cupFlow.busy&&value&&/^[0-9]+:[0-9]+$/.test(value)){
   const [match,game]=value.split(':').map(Number);
   if(cup?.matches[match]?.games[game]){cupStatsSelection={match,game};openModal('cup-stats');}return;
 }
 if(action==='home'){navigate('home');return;}
 if(action==='replay'&&route==='cup'&&!cupFlow.busy&&value&&/^[0-9]+:[0-9]+$/.test(value)){
   const [id,index]=value.split(':').map(Number);void cupFlow.replay(id,index).then(ok=>{if(ok&&route==='cup'&&cupFlow.cup===cup)openCupReplay(id,index);});return;
 }
 if(route==='battle'&&live?.playback){
   const p=live.playback;
   if(action==='board')navigate('cup');
   if(action==='replay-again')openCupReplay(live.match.id,live.gameNo-1,0,p.speed);
   if(action==='replay-next'&&live.outcome==='tie'&&!p.error)openCupReplay(live.match.id,live.gameNo-1,live.extra+1,p.speed);
   if(action==='replay-speed'&&!modal){p.speed=p.speed===1?2:p.speed===2?4:1;setText(byId('replay-speed'),p.speed+'×');}
   return;
 }
 if(action==='auto'&&route==='cup'&&!cupFlow.busy&&cup){
   const side=playerSide(cup);if(side&&!cup.matches.some(m=>m.winner&&m.seats.includes(side)&&!(m.qualified??[m.winner]).includes(side)))return;
   const match=cup.matches.find(m=>!m.winner&&m.seats.every(Boolean));if(match){cupAuto=true;openCupMatch(match.id);}return;
 }
 if(action==='board'){navigate('cup');return;}
 if(action==='next'&&live&&cup&&live.outcome!==null){
   if(live.outcome==='tie'){openCupMatch(live.match.id,live.extra+1);return;}
   if(!live.match.winner){openCupMatch(live.match.id);return;}
   navigate('cup');return;
 }
 if(route!=='cup'||cupFlow.busy)return;
 if(action==='new'){if(!cup?.matches.at(-1)?.winner&&!window.confirm('重新抽签会结束本届赛事。开始新一届？'))return;cupFlow.reset();return;}
 if(action==='round'){const n=Number(value);if(Number.isInteger(n)&&cup?.matches.some(match=>match.round===n)){cupFlow.round=n;draw();}return;}
 if(!cup){
   if(action==='format'&&(value==='solo'||value==='duos'||value==='ffa'))cupFlow.setup.format=value;
   else if(action==='watch')cupFlow.setup.player=null;
   else if(action==='join')cupFlow.setup.player??=ENTRANTS[0].id;
   else if(action==='pick'&&ENTRANTS.some(e=>e.id===value))cupFlow.setup.player=value!;
   else if(action==='level'&&CPU_DIFFICULTIES.some(d=>d.level===Number(value)))cupFlow.setup.level=Number(value);
   else if(action==='draw'){cupFlow.draw();return;}else return;
   draw();return;
 }
 if(action==='quick'){
   const id=Number(value),game=cup.matches[id]?.games.length;
   void cupFlow.go(action,id).then(()=>{if(route==='cup'&&cupFlow.cup===cup&&game!==undefined&&cup.matches[id]?.games[game]){cupStatsSelection={match:id,game};openModal('cup-stats');}});return;
 }
 if(action==='mine'||action==='final'||action==='match')void cupFlow.go(action,Number(value));
}
function cupResult(){
 const cup=cupFlow.cup!,name=(id:string|null)=>cupSideName(cup,id);
 const live=cupLive!,m=live.match,tie=live.outcome==='tie',win=tie?null:m.seats[live.outcome as 0|1|2|3];
 const saved=m.games[live.gameNo-1],failed=live.playback?.error;
 const stats=failed?(saved?.stats?.[live.extra]??saved?.replay?.rounds[live.extra]?.stats??undefined):engine?readCombatStats(engine):undefined;
 const data=cupStatsTable(cup,m,stats,failed?'原记录数据':live.extra?'加赛 '+live.extra+' 数据':'本局数据')+cupStatsNote;
 if(live.playback){
   const p=live.playback,g=m.games[live.gameNo-1],legacy=!g.replay;
   const caption=p.error?'回放校验未通过':legacy?'重演结束':'回放结束';
   const detail=p.error?'当前版本与记录不一致，原赛果未改变。':tie?'本轮平局':(name(win)+' 胜')+(legacy&&win!==g.winner?' · 与历史赛果不同':'');
   return '<small>'+roundNames[m.round]+' · 第 '+live.gameNo+' 局'+(live.extra?' · 加赛 '+live.extra:'')+'</small><h2>'+caption+'</h2><p>'+detail+'</p>'+data+'<div class="modal-actions">'+(tie&&!p.error?'<button class="primary" data-cup="replay-next">观看加赛</button>':'')+'<button data-cup="replay-again">从头重播</button><button data-cup="board">返回签表</button></div>';
 }
 const more=tie||!m.winner,champion=m.round===3&&!!m.winner;
 const score=m.seats.map(s=>m.games.filter(g=>g.winner===s).length).join(' : ');
 const qualifiers=!tie&&cup.format==='ffa'&&m.round!==3?m.qualified?.map(name).join('、'):undefined;
 return '<small>'+roundNames[m.round]+' · 第 '+live.gameNo+' 局</small><h2>'+(tie?'平局 · 一命加赛':qualifiers?qualifiers+' 晋级！':name(win)+(champion?' 夺冠！':m.winner?' 晋级！':' 拿下一局'))+'</h2><p>'+m.seats.map(name).join(' 对 ')+(m.round===3?' · '+score:'')+'</p>'+data+'<div class="modal-actions"><button class="primary" data-cup="next">'+(tie?'进入加赛':more?'决赛下一局':champion?'查看冠军':'查看晋级签表')+'</button>'+(more||cupAuto?'<button data-cup="board">返回签表</button>':'')+(cupAuto?'<button data-cup="stop-auto">停留查看数据</button>':'')+'</div>';
}
const onlineConfirmations:{frame:number;inputs:ControlInput[]}[]=[];
const onlineRelays:{frame:number;seat:number;input:ControlInput}[]=[];
let onlineRelayEnabled=true,onlineRelayBadSince=0,onlineRelayGoodSince=0;
let onlineMatch:MatchStart|null=null,net:RollbackSession|null=null,onlineName='',onlineCode='',onlineBusy=false,onlineMessage='',loadingMatch='';
let onlineFinished=false,lastSyncRequest=0,loadedMatch='',onlineRequest=0;
try{onlineName=localStorage.getItem('glorton-online-name')??'';}catch{}
let viewportObserver:ResizeObserver|null=null;
function renderSize(){
 const mount=byId('game-mount');
 return renderResolution(mount?.clientWidth??900,mount?.clientHeight??600,window.devicePixelRatio,settings.quality);
}
function resizeGame(){if(!game)return;const {width,height}=renderSize();game.resize(width,height);}
let densityQuery:MediaQueryList|null=null,pixelDensity=window.devicePixelRatio;
function watchPixelDensity(){densityQuery?.removeEventListener('change',pixelDensityChanged);densityQuery=window.matchMedia('(resolution: '+window.devicePixelRatio+'dppx)');densityQuery.addEventListener('change',pixelDensityChanged);}
function pixelDensityChanged(){pixelDensity=window.devicePixelRatio;resizeGame();watchPixelDensity();}
let touch!:TouchControls;
let fullscreen!:GameFullscreen;
function resetInputs(){input.reset();touch?.reset();}
let clock=0,accumulator=0,lastHud=0,tutorialStep=0,travel=0,lastKills=0,recordBefore=0;
let elimination:(number|undefined)[]=[],onlineRankingSnapshotFrame=0,previousFocus:HTMLElement|null=null;
let opponents=1,boardRequest=0;
let boardBack:'result'|null=null;
type EnduranceRun={rules:BoardRules;key:string;token:string|null;state:'opening'|'ready'|'offline'|'sending'|'failed'|'sent';name:string;nameSaving:boolean;nameMessage:string;message:string;kills:number;durationMs:number};
let run:EnduranceRun|null=null;
const currentRules=():BoardRules=>{const rules={opponents,stage,stocks,itemFrequency:settings.itemFrequency,starItems:settings.starItems};return mode==='endurance'&&rankedChallenge?rankedRules(rules):rules;};
const formatSize=(n:number)=>'1 打 '+n;
const matchTitle=()=>cupLive?.playback?(cupLive.playback.expected?'回放':'重演')+' · '+roundNames[cupLive.match.round]+' · 第 '+cupLive.gameNo+' 局'+(cupLive.extra?' · 加赛 '+cupLive.extra:''):cupLive?(cupFlow.cup?.format==='duos'?'2v2 · ':cupFlow.cup?.format==='ffa'?'大混战 · ':'')+roundNames[cupLive.match.round]+' · '+(cupLive.extra?'一命加赛':cupLive.match.round===3?'第 '+cupLive.gameNo+' 局 · '+cupLive.match.seats.map(s=>cupLive!.match.games.filter(g=>g.winner===s).length).join(':'):'形态锦标赛'):(onlineMatch?'远程对战':formTrial?'形态试用':mode==='endurance'?(rankedChallenge?'计分挑战':'自由练习'):modeNames[mode])+(mode==='endurance'?' · '+formatSize(opponents):'');
const raceTime=(ms:number)=>{const n=Math.max(0,Math.round(ms));return Math.floor(n/60000)+':'+String(Math.floor(n/1000)%60).padStart(2,'0')+'.'+String(n%1000).padStart(3,'0');};
const numNames=['一','二','三','四'];
const byId=(id:string)=>document.getElementById(id);
const fmt=(ms:number)=>{const sec=Math.ceil(Math.max(0,ms)/1000);return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');};
const portrait=(c:Character,skin:Color='red')=>portraitSvg(c as CharacterId,skin);
const active=()=>slots.filter(s=>s.role!=='off');
const nameOf=(s:Slot)=>cupLive?escapeHtml((s.role==='human'?'我 · ':'')+(cupMembers(cupFlow.cup!,cupLive.match.seats[cupFlow.cup?.format==='duos'?Math.floor(s.id/2):s.id])[cupFlow.cup?.format==='duos'?s.id%2:0]?.name??'CPU')):onlineMatch?escapeHtml(onlineMatch.players[s.id]?.name??('P'+(s.id+1))):s.role==='cpu'?'CPU '+(s.id+1):'P'+(s.id+1);
const opt=(value:string|number,label:string,current:unknown)=>`<option value="${value}" ${value===current?'selected':''}>${label}</option>`;
const btn=(action:string,text:string,cls='')=>`<button type="button" data-action="${action}" class="${cls}">${text}</button>`;
const tool=(action:string,label:string,icon:string)=>`<button type="button" class="icon-button" data-action="${action}" aria-label="${label}" title="${label}">${icon}</button>`;
function soundButton(){return tool('sound',settings.muted?'开启声音':'关闭声音',settings.muted?'♪ ×':'♫');}
function newSlots(m:Mode):Slot[]{return roster.slice(0,4).map((c,id)=>({id,character:c,form:'classic',picked:false,role:id===0?'human':id===1?(m==='versus'?'human':'cpu'):'off',level:7,skin:'red',team:id,ready:false}));}
function setOpponents(n:number){opponents=n;for(const s of slots.slice(1)){s.role=s.id<=n?'cpu':'off';s.ready=s.role==='cpu';s.team=1;s.level=1;}editing=0;}
function randomizeChallengers(){const skins=colors.filter(c=>c!==playing[0].skin);for(const s of playing.slice(1)){s.character=roster[Math.floor(Math.random()*roster.length)];s.skin=skins.splice(Math.floor(Math.random()*skins.length),1)[0];}}
function startMode(m:Mode,trial=false){mode=m;formTrial=trial;trialPage=0;trialNoCooldown=true;rankedChallenge=true;stage='rooftop';rule='stock';stocks=3;timeLimitMs=300000;slots=newSlots(m);editing=0;
 if(m==='tutorial'){Object.assign(slots[0],{character:'default',picked:true,form:trial?'magnetic_core':'classic',ready:true});Object.assign(slots[1],{character:'coffee',role:'human',picked:true,ready:true});navigate(trial?'select':'battle');}
 else {preloadStageArt();if(m==='endurance')setOpponents(1);navigate('select');}}
function randomizeAllSlots(){
 if(route!=='select'||formTrial||(mode!=='solo'&&mode!=='versus'))return;
 for(const s of slots)s.ready=false;
 for(const s of slots){
  s.role=mode==='solo'&&s.id>0?'cpu':'human';s.team=s.id;
  s.character=randomChoice(roster);s.form=randomChoice(formsFor(s.character)).id;
  s.skin=availableSkin(s,randomChoice(colors));s.picked=true;s.ready=true;
 }
 editing=0;draw();app.querySelector<HTMLButtonElement>('[data-action="random-all"]')?.focus({preventScroll:true});
}
function eligible(){const players=active();return players.length>=2&&players.every(s=>s.ready)&&new Set(players.map(s=>s.team)).size>=2;}
function availableSkin(s:Slot,preferred:Color){if(mode==='endurance'&&s.id===0)return preferred;const taken=slots.filter(t=>t!==s&&t.ready&&t.role!=='off'&&t.character===s.character).map(t=>t.skin);const start=colors.indexOf(preferred);return colors.map((_,i)=>colors[(start+i)%4]).find(c=>!taken.includes(c))!;}
function selectFighter(i:number,c:Character){const s=slots[i];if(!s||s.role==='off'||(mode==='endurance'&&i!==0))return;if(!s.picked||s.character!==c){s.form='classic';s.skin='red';}s.character=c;s.picked=true;s.skin=availableSkin(s,s.skin);s.ready=true;editing=i;draw();app.querySelector<HTMLButtonElement>('[data-form][data-player="'+i+'"][aria-pressed=true]')?.focus({preventScroll:true});}
function header(kicker:string,title:string,back='home',label='返回'){return `<header class="screen-head"><div><button data-action="${back}" aria-label="${label}" class="back">‹ ${label}</button><small>${kicker}</small></div><h1>${title}</h1></header>`;}
const homeRows=[['online','Online Battle','远程对战','创建房间，邀请朋友一起开打。'],['tutorial','How to Play','实战教程','移动、二段跳、出招、闪避与击飞训练'],['form-trial','Form Lab','形态试用','自由练习下招、再按与终极技。'],['solo','Single Player Mode','单人对战 挑战电脑','与电脑较量，选好你的角色与对手。'],['versus','Multi Player Mode','多人对战','一块键盘，最多四位玩家。'],['tournament','Form Cup','形态锦标赛','单人淘汰赛或 2v2 团队混战，观战或亲自参赛。'],['endurance','Endurance','耐力挑战','从简单开始，每 5 次 KO 升一档，最高噩梦。'],['leaderboard','Leaderboard','综合战力总榜','综合击落、对手人数、命数与效率，每人只取最高分。'],['controls','Controls','操作指南','设置四位玩家的按键与音量。'],['options','Options','游戏选项','设置显示模式、镜头、画质和道具频率。']] as const;
function home(){return `<section class="home ink"><h1 class="logo" aria-label="The Fight for Glorton"><small>THE</small><strong>FIGHT</strong><small>FOR</small><strong>GLORTON</strong></h1><nav class="main-menu" aria-label="主菜单">${homeRows.map(([id,en,zh,hint])=>`<button data-action="${id}" data-hint="${hint}" aria-label="${zh}" class="${id==='solo'?'initial':''}">${en}<span>${zh.split(' ')[0]}</span></button>`).join('')}</nav><footer class="home-foot"><span id="menu-hint">${homeRows[1][3]}</span><div class="home-tools"><button type="button" class="icon-button" data-action="fullscreen" aria-label="当前默认，切换到大屏" aria-pressed="false">默认</button>${soundButton()}</div></footer></section>`;}
function slotView(s:Slot){const off=s.role==='off',fixed=mode==='endurance'||formTrial;return `<section class="slot ${off?'off':''} ${editing===s.id?'editing':''}" data-slot="${s.id}" data-team="${s.team}"><div class="slot-top"><button data-edit-player="${s.id}" draggable="${!off&&!fixed}" data-drag-player="${s.id}" ${off||fixed&&s.id>0?'disabled':''}>P${s.id+1} ${s.ready&&!off?'✓':''}</button>${fixed?`<b>${s.id===0?'玩家':'挑战对手'}</b>`:`<select aria-label="P${s.id+1} 槽位" data-field="role" data-slot="${s.id}">${opt('off','关闭',s.role)}${opt('human','玩家',s.role)}${opt('cpu','CPU',s.role)}</select>`}</div>${off?'<div class="empty-slot">OFF</div>':`<button class="slot-fighter" data-edit-player="${s.id}" ${fixed&&s.id>0?'disabled':''}><span class="slot-portrait">${s.picked&&!(fixed&&s.id>0)?portrait(s.character,s.skin):'?'}</span><b>${fixed&&s.id>0?'连续挑战':s.picked?names[s.character]:'选择角色'}</b></button>${s.picked&&!(fixed&&s.id>0)?formPicker(s.character,s.form,s.id)+formDetails(getForm(s.character,s.form),'local-form-detail-'+s.id): ''}<div class="slot-fields">${fixed&&s.id>0?(formTrial?'<span>练习对手</span>':'<span>简单起步 · 每 5 次 KO 升一档，最高噩梦</span>'):`<div class="swatches" aria-label="P${s.id+1} 皮肤">${colors.map((c,n)=>`<button data-skin="${c}" data-player="${s.id}" class="swatch ${c}" aria-label="P${s.id+1} ${colorNames[n]}色皮肤" title="${colorNames[n]}色皮肤" aria-pressed="${s.skin===c}" ${!s.picked||!fixed&&slots.some(t=>t!==s&&t.role!=='off'&&t.ready&&t.character===s.character&&t.skin===c)?'disabled':''}></button>`).join('')}</div>${fixed?'':`<label>队伍<select data-field="team" data-slot="${s.id}">${colors.map((_,i)=>opt(i,colorNames[i]+'队',s.team)).join('')}</select></label>`}${s.role==='cpu'?`<label>难度<select data-field="level" data-slot="${s.id}">${CPU_DIFFICULTIES.map(d=>opt(d.level,d.label,cpuDifficulty(s.level).level)).join('')}</select></label>`:''}`}</div>`}</section>`;}
type SkillDirection='up'|'down'|'super';
function skillKeys(dir:SkillDirection,k:(a:BindingAction)=>string,or:string){
 const direct=dir==='up'?'upSpecial':dir==='down'?'downSpecial':'superSpecial';
 const chord=dir==='super'?k('down')+' + ('+k('left')+' / '+k('right')+')':k(dir);
 return k(direct)+or+chord+' + '+k('special');
}
function combo(seat:number,dir:SkillDirection){return skillKeys(dir,a=>'<kbd>'+keyLabel(settings.bindings[seat][a])+'</kbd>',' / <wbr>');}
function battleCombos(){if(cupLive?.playback)return '<button id="replay-speed" data-cup="replay-speed" title="切换播放速度" aria-label="切换播放速度">'+cupLive.playback.speed+'×</button><button data-cup="board">返回签表</button>';if(cupLive&&playing.every(s=>s.role==='cpu'))return '<span>人机对决 · '+cpuDifficulty(cupFlow.cup!.level).label+'</span>';if(onlineMatch&&!touch?.available)return '<span style="white-space:normal">我的操作：<kbd>'+keyLabel(settings.bindings[0].left)+' / '+keyLabel(settings.bindings[0].right)+'</kbd> 移动 · <kbd>'+keyLabel(settings.bindings[0].punch)+'</kbd> 普攻 · <kbd>'+keyLabel(settings.bindings[0].special)+'</kbd> 远程 · 上招 '+combo(0,'up')+' · 下招 '+combo(0,'down')+' · 终极 '+combo(0,'super')+'</span>';if(touch?.available)return '<span>终极技可直接点 · 方向键选方向，未按方向则朝当前方向 · 上招／下招可直接点</span>';return playing.filter(s=>s.role==='human'&&(mode!=='tutorial'||s.id===0)).map(s=>
  `<span style="white-space:normal"><b>${nameOf(s)}</b> 下招 ${combo(localInputSeat(s.id),'down')} · 上招 ${combo(localInputSeat(s.id),'up')} · <em>超级</em> ${combo(localInputSeat(s.id),'super')}</span>`).join('');}
function enduranceSetup(){return `<div class="endurance-setup"><fieldset class="rule-toggle"><legend>挑战方式</legend><button data-action="endurance-ranked" aria-pressed="${rankedChallenge}">计分挑战</button><button data-action="endurance-practice" aria-pressed="${!rankedChallenge}">自由练习</button></fieldset><fieldset class="rule-toggle size-toggle"><legend>挑战人数</legend>${[1,2,3].map(n=>`<button data-opponents="${n}" aria-pressed="${opponents===n}">${formatSize(n)}</button>`).join('')}</fieldset><p class="endurance-best">${rankedChallenge?'本机最高综合积分 <b>'+localBestPoints.toLocaleString('zh-CN')+'</b> · 完整挑战结束后提交总榜':'自由练习 · 自定义道具，本局不提交总榜'}</p>${btn('leaderboard','综合战力总榜 ›','board-link')}</div>`;}

function selection(){const seat=slots[editing];return `<section class="setup ink">${header('01 / FIGHTER SELECT',formTrial?'形态试用':modeNames[mode])}${mode==='endurance'?enduranceSetup():''}<div class="roster-title"><h2>选择角色</h2><button type="button" class="practice-button" data-action="random-character" ${seat.role==='off'?'disabled':''}><span aria-hidden="true">⤨</span> 随机角色</button>${!formTrial&&(mode==='solo'||mode==='versus')?'<button type="button" class="practice-button random-all" data-action="random-all" title="随机4人角色、形态和皮肤，可直接前往竞技场">⤨ 一键全随机 · 4P</button>':''}<b>${active().length?'P'+(editing+1)+' 选人':'请开启玩家槽位'}</b></div><div class="fighter-options">${roster.map(c=>{const selected=seat.picked&&seat.character===c,form=getForm(c,selected?seat.form:'classic');return `<button class="fighter-card" aria-label="${names[c]}" aria-describedby="tags-${c}" title="${form.name} · ${form.playstyle}" data-character="${c}" data-player="${editing}" ${seat.role==='off'?'disabled':''} aria-pressed="${selected}"><span class="fighter-art">${portrait(c,selected?seat.skin:'red')}</span><span class="fighter-name">${names[c]}</span>${fighterTags(c)}</button>`;}).join('')}</div><div class="slot-grid${formTrial?' trial-grid':''}">${(formTrial?[slots[0]]:mode==='endurance'?active():slots).map(slotView).join('')}</div><footer class="step-foot"><span>${formTrial?'屋顶 · 练习对手':eligible()?'全员就位':active().length<2?'至少开启两个槽位':active().some(s=>!s.ready)?'为开启的槽位选择角色':'请分为至少两队'}</span>${formTrial?btn('trial-start','进入试用 ›','primary'):`<button class="primary" data-action="map" ${eligible()?'':'disabled'}>前往竞技场 ›</button>`}</footer></section>`;}
function starOption(){return `<label class="star-option"><input type="checkbox" id="star-items" ${settings.starItems?'checked':''}> 无敌星</label>`;}
const thumbs:Record<Stage,number>={rooftop:901,mogadishu:897,b52:894,space:905};
const thumbUrl=(id:Stage)=>'/original/scenes/'+thumbs[id]+'-0.webp';
let stageImages:HTMLImageElement[]=[];
function preloadStageArt(){if(!stageImages.length)stageImages=stages.map(id=>{const img=new Image();img.src=thumbUrl(id);return img;});}
function stagePreview(id:Stage){return '<img class="stage-geometry" src="'+thumbUrl(id)+'" decoding="sync" alt="'+stageNames[id]+'">';}
function rules(){return `<div class="rule-fields">${mode==='endurance'?`<strong>${formatSize(opponents)} · 挑战者命数</strong>`:`<fieldset class="rule-toggle"><legend>比赛规则</legend>${(['stock','time'] as const).map(r=>`<button data-rule="${r}" aria-pressed="${rule===r}">${r==='stock'?'命数制':'计时制'}</button>`).join('')}</fieldset>`}${rule==='stock'?`<label>起始命数<input type="number" id="stocks" min="1" max="99" step="1" value="${stocks}"></label>`:`<label>时限（秒）<input type="number" id="time-limit" min="30" max="3600" step="30" value="${timeLimitMs/1000}"></label>`}${mode==='endurance'&&rankedChallenge?'<p class="ranked-rule-note">计分挑战 · 道具频率 3 · 无敌星关闭<br><small>1–2命封顶，3命起递减；地图和角色不影响系数。</small></p>':'<label>道具频率<select id="item-frequency">'+Array.from({length:6},(_,i)=>opt(i,i===0?'0 · 关闭':i+' · 约 '+[0,20,15,11,8,5][i]+' 秒',settings.itemFrequency)).join('')+'</select></label>'+starOption()}</div>`;}
function mapScreen(){return `<section class="setup ink">${header('02 / STAGE SELECT','选择战场','select','返回选人')}<div class="stage-tools"><span>当前战场 · <b>${stageNames[stage]}</b></span>${btn('random-stage','<span aria-hidden="true">⤨</span> 随机地图','practice-button')}</div><div class="stage-grid">${stages.map((s,i)=>`<button class="stage-card stage-${s}" data-stage="${s}" aria-pressed="${s===stage}"><div class="stage-thumb">${stagePreview(s)}<small>0${i+1}</small></div><b>${stageEN[i]}</b><span>${stageNames[s]}</span></button>`).join('')}</div>${rules()}<footer class="step-foot"><span>${active().map(s=>nameOf(s)).join(' / ')} · ${matchTitle()}</span>${btn('start','开打！ ›','primary')}</footer></section>`;}

function hudSeat(id:number){const s=playing.find(p=>p.id===id),form=s?getForm(s.character,s.form):null;return `<div class="fighter-hud ${s?'':'vacant'}" data-seat="${id}" data-team="${s?.team??id}"><div class="hud-disc"><span class="hud-portrait" id="portrait-${id}">${s?portrait(s.character,s.skin):''}</span><strong class="hud-damage" id="damage-${id}">${s?'0%':'–'}</strong></div><span class="hud-name" id="name-${id}">${s?nameOf(s):'OFF'}</span><span class="stock-row" id="stocks-${id}"></span>${s&&form?`<div class="hud-skill" id="down-special-${id}" data-ready="true"><div><b>${form.downName}</b><span>就绪</span></div><progress max="100" value="100" aria-label="${nameOf(s)} 下招充能"></progress></div><div class="hud-skill hud-super" id="super-special-${id}" data-ready="true" title="${form.ultimateHint}"><div><b>${form.ultimateName}</b><span>就绪</span></div><progress max="100" value="100" aria-label="${nameOf(s)} 超级技充能"></progress></div>`:'<div class="hud-skill vacant-skill" aria-hidden="true"></div><div class="hud-skill vacant-skill" aria-hidden="true"></div>'}</div>`;}
function virtualPad(){if(cupLive?.playback)return '';const player=onlineMatch?playing[onlineMatch.players.findIndex(p=>p.id===online.ticket?.memberId)]:playing.find(s=>s.role==='human');return player?touchControlsView(onlineMatch?0:localInputSeat(player.id),onlineMatch?'我的角色':nameOf(player),getForm(player.character,player.form)):'';}
function battle(){return `<section class="battle${cupLive?.playback?' cup-playback':''}${cupLive&&playing.length===4?' team-cup':''}"><header class="battle-bar"><span><b>${stageEN[stages.indexOf(stage)]}</b> / ${matchTitle()}</span><span id="match-clock"></span>${onlineMatch?'<span id="online-network" class="online-network" role="status">正在同步</span>':''}<button type="button" class="icon-button" data-action="fullscreen" aria-label="当前默认，切换到大屏" aria-pressed="false" title="当前默认，点击切换到大屏">默认</button>${tool('pause','暂停','Ⅱ')}</header><div class="arena-frame"><div id="game-mount" role="application" tabindex="0" aria-label="疯狂小人战斗竞技场"></div><div class="battle-hud">${(cupLive?playing.map(s=>s.id):[0,1,2,3]).map(hudSeat).join('')}</div><div id="countdown" class="countdown" aria-live="polite"></div></div>${mode==='tutorial'?'<aside id="tutorial" class="lesson-strip" aria-live="polite"></aside>':''}<footer class="battle-foot"><span>${stageNames[stage]}</span><div class="battle-combos" id="battle-combos">${battleCombos()}</div><span>${mode==='tutorial'?(formTrial?'FORM LAB':'TRAINING'):mode==='endurance'?'ENDURANCE':rule==='time'?'TIME MATCH':'STOCK MATCH'}</span></footer>${virtualPad()}</section>`;}
function draw(){const expanded=Array.from(app.querySelectorAll<HTMLDetailsElement>('details.form-details[open][id]'),el=>el.id);app.innerHTML=`<main>${route==='home'?home():route==='select'?selection():route==='map'?mapScreen():route==='online'?onlineScreen():route==='cup'?cupPage():battle()}</main><div id="modal-root"></div>`;for(const id of expanded){const el=byId(id);if(el instanceof HTMLDetailsElement)el.open=true;}}
function navigate(next:Route){if(next==='cup')cupFlow.load();stopCupTimer();if(next!=='battle'){cupAuto=false;cupLive=null;}if(next!=='cup')cupFlow.cancel();if(next!=='battle'&&next!=='online'){onlineRequest++;if(online.ticket||onlineBusy)online.leave();onlineBusy=false;onlineMatch=null;net=null;}if(next!=='battle')fullscreen?.leave();viewportObserver?.disconnect();viewportObserver=null;if(game){game.destroy(true);game=null;}if(next!=='battle'){suspendOriginalAssets();suspendOriginalScenes();loadedMatch='';loadingMatch='';}hud=null;engine=null;resetInputs();capture=null;modal=null;route=next;run=null;
 if(next==='battle'){playing=active().map(s=>({...s}));if(mode==='endurance')randomizeChallengers();}
 audio.setScene(next==='battle'?stage:'menu');draw();syncDisplayMode();if(next==='battle'){mountGame();}window.scrollTo(0,0);}
function mountGame(){const config:MatchConfig=cupLive?.config??onlineMatch?.config??{mode,stage,characters:playing.map(s=>s.character),forms:playing.map(s=>s.form),ai:playing.map(s=>s.role==='cpu'),aiLevels:playing.map(s=>s.level),skins:playing.map(s=>s.skin),teams:playing.map(s=>s.team),rule:mode==='tutorial'?'time':rule,stocks,timeLimitMs:mode==='tutorial'?0:timeLimitMs,itemFrequency:mode==='tutorial'?0:currentRules().itemFrequency,starItems:currentRules().starItems,seed:Math.floor(Math.random()*0x7fffffff)};
 engine=new ArenaEngine(config);if(cupLive)attachCombatStats(engine);net=onlineMatch?new RollbackSession(engine,onlineMatch.players.findIndex(p=>p.id===online.ticket?.memberId)):null;elimination=[];onlineRankingSnapshotFrame=0;clock=performance.now();accumulator=0;lastHud=0;tutorialStep=0;lessonPart=false;travel=0;lastKills=0;recordBefore=0;if(mode==='endurance'){const rules=currentRules(),key=boardKey(rules);pointsBefore=localBestPoints;recordBefore=settings.enduranceRecords[key]??0;run={rules,key,token:null,state:'opening',name:'',nameSaving:false,nameMessage:'',message:'',kills:0,durationMs:0};if(rankedChallenge)void registerRun(run,playing[0].character);else run.state='offline';}
 const {width,height}=renderSize();const scene=new ArenaScene(engine,advance,onlineMatch?onlineMatch.players.map(p=>p.name):playing.map(nameOf),settings,()=>touch.available);game=new CanvasHost(scene,byId('game-mount')!,width,height,()=>settings.frameLimit??0);viewportObserver=new ResizeObserver(()=>resizeGame());viewportObserver.observe(byId('game-mount')!);cacheHud();updateHud();drawLesson();}
const lessons=[['move','移动'],['jump','跳跃'],['double','二段跳'],['punch','普通攻击'],['ranged','远程攻击'],['down','下招'],['super','终极技'],['shield','举盾'],['dodge','闪避'],['recover','上特殊回场'],['drop','平台下穿'],['item','拾取与投掷'],['backThrow','背摔'],['ko','击飞对手']] as const;
type Lesson=typeof lessons[number][0];
let lessonPart=false,recoveryFromLowPlatform=false;
function drawLesson(){
 const el=byId('tutorial');if(!el)return;
 if(formTrial){const s=playing[0],form=getForm(s.character,s.form),kind=trialPage===0?'down':'super',skill=formSkill(s.character,s.form,kind);el.dataset.lesson='form-trial';el.innerHTML='<strong>'+form.name+' · '+(trialPage===0?'下招':'终极')+'</strong><span class="lesson-copy"><b>'+skill.name+'</b> · '+(touch?.available?'点按'+(trialPage===0?'下招':'终极技'):combo(0,kind))+'。'+skill.description+'。</span><div class="trial-actions"><button type="button" class="practice-button" data-action="trial-cooldown" aria-pressed="'+trialNoCooldown+'">无冷却：'+(trialNoCooldown?'开':'关')+'</button>'+btn('trial-step',trialPage===0?'练习终极 ›':'‹ 练习下招','practice-button')+btn('select','换形态','practice-button')+'</div>';return;}
 const current=lessons[tutorialStep];el.dataset.step=String(tutorialStep);
 if(!current){el.dataset.lesson='complete';el.innerHTML='<strong>训练完成！</strong><span>所有动作均已掌握。</span>';return;}
 const [id,title]=current,b=settings.bindings[0],labels:Record<BindingAction,string>={left:'←',right:'→',up:'↑ 跳跃',down:'↓',punch:'普攻',special:'远程',shield:'护盾',upSpecial:'上招',downSpecial:'下招',superSpecial:'终极技'},k=(a:BindingAction)=>'<kbd>'+keyLabel(b[a])+'</kbd>';
 const actor=engine?.fighters[0],form=getForm(actor?.character??'default',actor?.form);
 const cast=(dir:SkillDirection)=>skillKeys(dir,k,' 或 ');
 const upCast=cast('up');
 const hints:Record<Lesson,string>={move:'按 '+k('left')+' 或 '+k('right')+' 移动一段距离。',jump:'按 '+k('up')+' 跳离地面。',double:'松开 '+k('up')+'，接近最高点时再按一次。',punch:'按 '+k('punch')+' 出拳。',ranged:'按 '+k('special')+' 施放普通远程攻击。',down:'按 '+cast('down')+' 施放'+form.downName+'。',super:'按 '+cast('super')+' 施放'+form.ultimateName+'。',shield:'站稳后按住 '+k('shield')+' 举盾。',dodge:'按住 '+k('shield')+' 举盾，再按 '+k('left')+' 或 '+k('right')+' 闪避。',
  recover:lessonPart?'已升空！按住 '+k('right')+'，落回中央屋顶。':'从左侧低台用 '+upCast+' 向上腾空，再按住 '+k('right')+' 回到屋顶。',drop:'站在中央薄平台上，按 '+k('down')+' 穿到下方。',
  item:lessonPart?'道具在手！收拳后再按 '+k('punch')+' 把它投出去。':'旁边有手雷。按 '+k('punch')+' 捡起；跑动或空中出拳也能拾取。',backThrow:'让对手紧贴在你背后，松开方向键，按 '+k('punch')+' 把他摔向前方。',ko:'对手已在屋顶边缘。朝他按 '+k('punch')+' 出拳，把他打出场外。'};
 const touchHints:Record<Lesson,string>={move:'← / →',jump:labels.up,double:labels.up,punch:labels.punch,ranged:labels.special,down:labels.downSpecial,super:labels.superSpecial,shield:labels.shield,dodge:'护盾 + ← / →',recover:'上招 + →',drop:'↓',item:labels.punch,backThrow:labels.punch,ko:labels.punch};
 if(touch.available)hints[id]+=' <span class="lesson-touch-hint">触屏：'+touchHints[id]+'。</span>';
 el.dataset.lesson=id;el.dataset.part=lessonPart?'2':'1';el.innerHTML='<strong>'+String(tutorialStep+1).padStart(2,'0')+'/'+lessons.length+' · '+title+'</strong><span class="lesson-copy">'+hints[id]+'</span>'+btn('retry-lesson','↺ 重试本关','practice-button');
}
function prepareLesson(){
 const e=engine,id=lessons[tutorialStep]?.[0];if(!e||e.config.mode!=='tutorial'||!id)return;
 e.resetTutorial();e.tutorialStep=tutorialStep;travel=0;lessonPart=false;recoveryFromLowPlatform=id==='recover';resetInputs();
 const [f,target]=e.fighters,platform=(name:string)=>e.platforms.find(p=>p.id===name)!;
 const roof=platform('roof'),middle=roof.x+roof.width/2;
 function place(who:Fighter,p:typeof roof,x:number,facing:1|-1){Object.assign(who,{x,y:p.y,facing,platformId:p.id,grounded:true,state:'idle',spawnMs:0,invulnerableMs:0});}
 place(f,roof,middle-60,1);place(target,roof,middle+120,-1);
 if(id==='recover'){const left=platform('left');place(f,left,left.x+left.width/2,1);}
 if(id==='drop'){const upper=platform('upper');place(f,upper,upper.x+upper.width/2,1);}
 if(id==='item')e.spawnItem('grenade',f.x+26,roof.y-2).lifeMs=Number.MAX_SAFE_INTEGER;
 if(id==='backThrow')place(target,roof,f.x-14,1);
 if(id==='ko'){const edge=roof.x+roof.width;place(f,roof,edge-33,1);place(target,roof,edge-7,-1);target.damage=180;}
 lastKills=f.kills;
}
function checkLesson(f:Fighter,ctrl:ControlInput,events:CombatEvent[],oldX:number,oldDownCooldown:number,oldPlatform:string|null,wasThrowing:boolean){
 const e=engine,id=lessons[tutorialStep]?.[0];if(!e||!id)return;
 const event=(kind:CombatEvent['kind'])=>events.some(ev=>ev.player===f.id&&ev.kind===kind);
 const staged=id==='recover'||id==='drop'||id==='item'||id==='backThrow'||id==='ko';
 if(staged&&event('death')){prepareLesson();drawLesson();return;}
 let ok=false;
 switch(id){
  case 'move':if(ctrl.left!==ctrl.right&&f.state==='run')travel+=Math.abs(f.x-oldX);ok=travel>=12;break;
  case 'jump':case 'double':ok=event('jump')&&f.jumpCount===(id==='jump'?1:2);break;
  case 'punch':ok=event('punch');break;case 'ranged':ok=f.action==='special';break;
  case 'down':ok=f.action==='downSpecial'&&f.downSpecialCooldownMs>oldDownCooldown;break;case 'super':ok=event('superCast');break;
  case 'shield':ok=f.state==='shield';break;case 'dodge':ok=f.state==='dodge';break;
  case 'recover':{
   if(!lessonPart&&f.grounded&&f.platformId!=='left')recoveryFromLowPlatform=false;
   if(!lessonPart&&recoveryFromLowPlatform&&f.action==='upSpecial'){lessonPart=true;drawLesson();}
   ok=lessonPart&&f.grounded&&f.platformId==='roof';
   if(f.grounded&&f.platformId==='left'&&f.action==='none'){recoveryFromLowPlatform=true;if(lessonPart){lessonPart=false;drawLesson();}}break;
  }
  case 'drop':ok=oldPlatform==='upper'&&ctrl.down&&f.dropMs>0&&!f.grounded;break;
  case 'item':if(!lessonPart&&event('pickup')&&f.heldItem==='grenade'){lessonPart=true;drawLesson();}ok=lessonPart&&event('throw')&&!f.heldItem;break;
  case 'backThrow':ok=wasThrowing&&event('hit')&&e.fighters[1].state==='thrown'&&e.fighters[1].lastAttacker===f.id;break;
  case 'ko':ok=f.kills>lastKills;break;
 }
 lastKills=f.kills;if(!ok)return;
 tutorialStep++;e.tutorialStep=tutorialStep;lessonPart=false;
 const next=lessons[tutorialStep]?.[0];if(next==='down')f.downSpecialCooldownMs=0;if(next==='super')f.superSpecialCooldownMs=0;
 if(next==='recover'||next==='drop'||next==='item'||next==='backThrow'||next==='ko')prepareLesson();
 drawLesson();if(!next)openModal('lesson');
}
const currentScene=()=>game?.scene as ArenaScene|undefined;
function applyDisplay(reframe=false){resizeGame();currentScene()?.setDisplay(reframe);}
function syncDisplayMode(){document.documentElement.classList.toggle('game-large',settings.displayMode==='large');fullscreen.set((route==='home'||route==='battle')&&settings.displayMode==='fullscreen');}
function setDisplayMode(mode:Settings['displayMode']){settings.displayMode=mode;syncDisplayMode();save();}
function displayOptions(){return `<div class="rule-fields display-options"><label>显示模式<select id="display-mode">${opt('default','默认',settings.displayMode)}${opt('large','大屏',settings.displayMode)}${opt('fullscreen','全屏',settings.displayMode)}</select></label><label>镜头<select id="camera-mode">${opt('comfortable','舒适 · 稳定无震屏',settings.cameraMode)}${opt('classic','经典 · 动态追踪',settings.cameraMode)}</select></label><label>画质<select id="render-quality">${opt('balanced','均衡 · 自动清晰',settings.quality)}${opt('performance','流畅优先',settings.quality)}${opt('sharp','高清',settings.quality)}</select></label><label>画面帧率<select id="frame-limit">${opt(0,'跟随屏幕',settings.frameLimit??0)}${opt(30,'30 FPS · 省电',settings.frameLimit)}${opt(60,'60 FPS',settings.frameLimit)}${opt(120,'120 FPS',settings.frameLimit)}</select></label></div>`;}
function sampleControls(now:number):ControlInput[]{
 const virtual=touch.input.sample(now);
 return input.sample(now,settings.inputMode).map((keys,seat)=>{
  const merged=mergeControls(keys,virtual[seat]),attack=keys.specialPressed?keys:virtual[seat];
  if(attack.superPressed)merged.superPressed=true;
  return merged;
 });
}
function refreshTrialSkills(){if(!formTrial||!trialNoCooldown||!engine||onlineMatch)return;const f=engine.fighters[0];f.downSpecialCooldownMs=0;if(f.form==='thorn_queen'&&f.formState)f.formState.seedRechargeAtMs=[];f.superSpecialCooldownMs=0;f.upSpecialReady=true;}
function cupFrameControls(e:ArenaEngine,now:number){
 const p=cupLive?.playback;
 if(p){
   const r=p.expected;
   if(r?.pauses[p.pauseAt]===p.frame){e.paused=true;e.paused=false;p.pauseAt++;}
   if(r?.inputs[p.inputAt]?.[0]===p.frame)p.input=r.inputs[p.inputAt++][1];
   p.frame++;return playing.map(s=>s.role==='cpu'?idleInput():{...p.input});
 }
 const sample=sampleControls(now),controls=playing.map(s=>s.role==='cpu'||mode==='tutorial'&&s.id!==0?idleInput():sample[localInputSeat(s.id)]);
 if(cupLive){const r=cupLive.rounds[cupLive.extra],seat=playing.findIndex(s=>s.role==='human');if(seat>=0)recordReplayInput(r,controls[seat]);r.frames++;}
 return controls;
}
function advance(delta:number){if(onlineMatch){advanceOnline();return;}if(pixelDensity!==window.devicePixelRatio)pixelDensityChanged();if(!engine||modal||engine.paused){accumulator=0;clock=performance.now();return;}
 const e=engine,wall=performance.now();accumulator+=Math.min(delta,125)*(cupLive?.playback?.speed??1);clock=wall-accumulator;
 while(accumulator>=STEP_MS&&!modal){clock+=STEP_MS;const controls=cupFrameControls(e,clock);const oldX=e.fighters[0].x,oldDownCooldown=e.fighters[0].downSpecialCooldownMs,oldPlatform=e.fighters[0].platformId,wasThrowing=e.fighters[0].action==='backThrow';
 refreshTrialSkills();currentScene()?.captureStep();e.step(controls);refreshTrialSkills();const events=e.events.splice(0);for(const event of events){if(event.kind==='superCast')continue;const f=event.player===undefined?undefined:e.fighters[event.player];audio.play(event.kind,event.character??f?.character,event.kind==='pickup'&&(f?.starMs??0)>0?'star':f?.action);}audio.playSuperCues(e,e.phase==='playing'?e.effects:[]);playSkillFrame(e);
 e.fighters.forEach((f,i)=>{if(f.stocks<=0&&elimination[i]===undefined)elimination[i]=e.timeMs;});
 if(run&&e.enduranceKills>(settings.enduranceRecords[run.key]??0)){settings.enduranceRecords[run.key]=e.enduranceKills;save();}
 if(mode==='tutorial'&&!formTrial&&e.phase!=='countdown')checkLesson(e.fighters[0],controls[0],events,oldX,oldDownCooldown,oldPlatform,wasThrowing);
 accumulator-=STEP_MS;
 if(cupLive&&cupLive.outcome===null){
   const live=cupLive,outcome=judgeCupGame(e,live.extra,cupFlow.cup?.format==='ffa'&&live.match.round!==3),p=live.playback;
   if(p){
     const expected=p.expected,g=live.match.games[live.gameNo-1];
     if(outcome!==null||expected&&p.frame>=expected.frames){
       p.error=!!expected&&(p.frame!==expected.frames||e.stateHash()!==expected.hash||
         (live.extra+1<g.replay!.rounds.length?outcome!=='tie':outcome===null||outcome==='tie'||live.match.seats[outcome]!==g.winner||!!g.runnerUp&&live.match.seats[cupRunnerUp(e)??-1]!==g.runnerUp));
       live.outcome=outcome;updateHud();openModal('result');break;
     }
   }else if(outcome!==null){
     live.outcome=outcome;live.rounds[live.extra].hash=e.stateHash();live.rounds[live.extra].stats=readCombatStats(e);
     if(outcome!=='tie')cupFlow.record(live.match.id,outcome,{v:1,rounds:live.rounds},cupFlow.cup?.format==='ffa'&&live.match.round!==3?cupRunnerUp(e)??undefined:undefined);
     updateHud();openModal('result');autoCupNext();break;
   }
 }
 if(!cupLive&&e.phase==='finished'&&!modal){if(run){run.kills=e.enduranceKills;run.durationMs=Math.max(1,Math.round(e.timeMs));if(rankedChallenge&&validScore(run.kills,run.durationMs)){localBestPoints=Math.max(localBestPoints,compositeScore(run.kills,run.durationMs,run.rules));try{localStorage.setItem(GLOBAL_LOCAL_STORAGE,String(localBestPoints));}catch{}}}updateHud();openModal('result');break;}}
 currentScene()?.setBlend(accumulator/STEP_MS);
 if(wall-lastHud>45){updateHud();lastHud=wall;}}
function setText(el:HTMLElement|null,value:string){if(el&&el.textContent!==value)el.textContent=value;}
type SkillHud={root:HTMLElement;name:HTMLElement|null;status:HTMLElement|null;bar:HTMLProgressElement|null};
type SeatHud={damage:HTMLElement|null;portrait:HTMLElement|null;name:HTMLElement|null;stocks:HTMLElement|null;down:SkillHud|null;super:SkillHud|null};
let hud:{seats:SeatHud[];countdown:HTMLElement|null;clock:HTMLElement|null;network:HTMLElement|null}|null=null;
function cacheHud(){
 const skill=(id:string):SkillHud|null=>{const root=byId(id);return root?{root,name:root.querySelector('b'),status:root.querySelector('span'),bar:root.querySelector('progress')}:null;};
 hud={seats:[0,1,2,3].map(id=>({damage:byId('damage-'+id),portrait:byId('portrait-'+id),name:byId('name-'+id),stocks:byId('stocks-'+id),down:skill('down-special-'+id),super:skill('super-special-'+id)})),countdown:byId('countdown'),clock:byId('match-clock'),network:byId('online-network')};
}
function updateSkillHud(f:Fighter,seat:SeatHud){
 for(const kind of ['down','super'] as const){
  const cached=seat[kind];if(!cached)continue;const el=cached.root,rule=formSkill(f.character,f.form,kind),ms=Math.max(0,kind==='down'?f.downSpecialCooldownMs:f.superSpecialCooldownMs??0),out=f.state==='eliminated';
  const ready=String(!out&&ms===0);if(el.dataset.ready!==ready)el.dataset.ready=ready;
  if(el.dataset.character!==f.character||el.dataset.form!==(f.form??'classic')){el.dataset.character=f.character;el.dataset.form=f.form??'classic';setText(cached.name,rule.name);el.title=rule.name+' · '+rule.cooldownMs/1000+' 秒 · '+rule.description;}
  const active=!out&&engine?activeFormSkill(f,kind,engine.formEntities,engine.timeMs):null;
  el.dataset.active=String(!!active);
  setText(cached.status,out?'出局':active?active.label:ms===0?'就绪':(Math.ceil(ms/100)/10).toFixed(1)+'s');
  let phaseBar=el.querySelector<HTMLProgressElement>('.form-phase');if(active&&!phaseBar){phaseBar=document.createElement('progress');phaseBar.className='form-phase';phaseBar.max=100;phaseBar.setAttribute('aria-label','技能阶段剩余');el.append(phaseBar);}if(phaseBar){phaseBar.hidden=!active;if(active)phaseBar.value=active.progress;}
  const bar=cached.bar,value=out?0:Math.max(0,100-Math.ceil(100*ms/rule.cooldownMs));if(bar&&bar.value!==value)bar.value=value;
 }
}
function updateHud(){if(!engine||!hud)return;const e=engine;
 for(let i=0;i<e.fighters.length;i++){const f=e.fighters[i],s=playing[i],cached=s&&hud.seats[s.id];if(!s||!cached)continue;updateSkillHud(f,cached);
  setText(cached.damage,Math.floor(f.damage)+'%');const danger=f.damage>=100;if(cached.damage?.classList.contains('danger')!==danger)cached.damage?.classList.toggle('danger',danger);
  const fig=f as Fighter&{skin?:Color;score?:number},img=cached.portrait,key=f.character+':'+(fig.skin??s.skin);if(img&&img.dataset.key!==key){img.dataset.key=key;img.innerHTML=portrait(f.character,fig.skin??s.skin);}
  setText(cached.name,(onlineMatch?.players[s.id]?.name??nameOf(s))+' · '+(f.form&&f.form!=='classic'?getForm(f.character,f.form).name:names[f.character]));setText(cached.stocks,mode==='tutorial'?'':rule==='time'?'积分 '+(fig.score??f.kills-f.deaths):f.stocks>0?'× '+f.stocks:'OUT');
 }
 setText(hud.countdown,e.phase==='countdown'?String(Math.max(1,Math.ceil(e.countdownMs/1000))):e.phase==='playing'&&e.timeMs<500?'GO!':'');
 setText(hud.clock,cupLive?(cupLive.extra?'加赛':fmt(timeLimitMs-e.timeMs)):mode==='endurance'?cpuDifficulty(e.enduranceLevel).label+' · '+e.enduranceKills+' KO':mode==='tutorial'?(formTrial?'FORM LAB':'TRAINING'):rule==='time'?fmt(e.remainingMs??(timeLimitMs-e.timeMs)):stocks+' STOCK');
}
function controls(){return `<small>CONTROLS / SOUND</small><h2>操作设置</h2><label class="volume-row">输入方式<select id="input-mode" aria-describedby="input-mode-help">${opt('modern','现代即时输入',settings.inputMode)}${opt('classic','经典组合输入',settings.inputMode)}</select></label><p id="input-mode-help"><small>${settings.inputMode==='modern'?'跳跃、快落按下即响应；地面同时按上方向＋拳可出上勾拳，单按上方向立即跳跃；从地面起跳后 80ms 内按住上方向接拳也可出上勾拳，其他空中情况出空中拳；按住上＋特殊出上招，下＋特殊出下招，下＋左/右＋特殊出终极技；独立快捷键仍可用。':'保留方向＋攻击组合键；上方向预留 50ms、下方向预留 100ms，独立招式键同样可用。'} 终极技按左右选方向，未按方向则朝当前方向。</small></p><div class="presets">${btn('preset-classic','恢复默认键位')}${btn('preset-laptop','双人 · 无小键盘')}</div><table class="controls-table"><thead><tr><th>动作</th>${[1,2,3,4].map(i=>`<th>P${i}</th>`).join('')}</tr></thead><tbody>${ACTIONS.map(a=>`<tr><th scope="row">${ACTION_NAMES[a]}</th>${settings.bindings.map((b,i)=>`<td><button class="key-edit" data-bind-player="${i}" data-bind-action="${a}" aria-label="P${i+1} ${ACTION_NAMES[a]}" aria-pressed="${capture?.player===i&&capture.action===a}">${capture?.player===i&&capture.action===a?'按键…':keyLabel(b[a])}</button></td>`).join('')}</tr>`).join('')}${(['down','up'] as const).map(dir=>`<tr class="combo-row"><th scope="row">${dir==='down'?'下招组合':'上招组合'}</th>${settings.bindings.map(b=>`<td>${keyLabel(b[dir])} + ${keyLabel(b.special)}</td>`).join('')}</tr>`).join('')+`<tr class="combo-row"><th scope="row">终极技组合</th>${settings.bindings.map(b=>`<td>${keyLabel(b.down)} + (${keyLabel(b.left)} / ${keyLabel(b.right)}) + ${keyLabel(b.special)}</td>`).join('')}</tr>`}</tbody></table><p id="binding-message" role="status">${capture?'按 Esc 取消。':'点击键位修改；四位玩家的全部按键均须互不重复。'}</p>${(['volume','music-volume'] as const).map((id,i)=>{const value=Math.round((i?settings.musicVolume:settings.volume)*100);return `<label class="volume-row">${i?'背景音乐':'音效音量'}<input id="${id}" type="range" min="0" max="100" value="${value}"><output id="${id}-value">${value}%</output></label>`;}).join('')}`;}
function result(){if(cupLive)return cupResult();if(!engine)return '';const e=engine,w=e.winner,winner=w==null?null:playing[w];const endurance=mode==='endurance',kills=e.enduranceKills??e.fighters[0].kills;
 const teamWin=winner&&playing.filter(s=>s.team===winner.team).length>1;
 const headline=onlineMatch?(winner?nameOf(winner)+' 获胜！':'平局！'):endurance?(rankedChallenge?(validScore(kills,Math.max(1,Math.round(e.timeMs)))?`${compositeScore(kills,Math.max(1,Math.round(e.timeMs)),run?.rules??currentRules()).toLocaleString('zh-CN')} 分`:'挑战完成'):`${kills} 击落！`):!winner?'平局！':teamWin?`${colorNames[winner.team]}队获胜！`:stage==='rooftop'&&winner.role==='human'?`玩家${numNames[winner.id]}，拿下屋顶！`:`${nameOf(winner)} 获胜！`;
 const rows=e.fighters.map((f,i)=>({f,s:playing[i],points:(f as Fighter&{score?:number}).score??f.kills-f.deaths,order:stockRankingOrder(f.stocks,elimination[i])}));
 const ranking=(r:typeof rows[number])=>rule==='time'?r.points:r.order;rows.sort((a,b)=>ranking(a)===ranking(b)?a.s.id-b.s.id:ranking(a)>ranking(b)?-1:1);let rank=0;
 return `<small>GAME SET!</small><h2>${headline}</h2>${endurance?enduranceResultDetails(e,kills):`<table class="result-table"><thead><tr><th>排名</th><th>选手</th><th>击落</th><th>出界</th><th>${rule==='time'?'积分':'余命'}</th></tr></thead><tbody>${rows.map((r,i)=>{if(i===0||ranking(r)!==ranking(rows[i-1]))rank=i+1;return `<tr data-rank="${rank}" data-player="${r.s.id}"><th>${rank}</th><td>${nameOf(r.s)} · ${names[r.f.character]}</td><td>${r.f.kills}</td><td>${r.f.deaths}</td><td>${rule==='time'?r.points:r.f.stocks}</td></tr>`;}).join('')}</tbody></table>`}<div class="modal-actions">${onlineMatch?btn('online-lobby',online.room?.hostId===online.ticket?.memberId?'返回房间 · 再来一局':'返回房间','primary')+btn('home','退出房间'):btn('restart',endurance?'再来一局 · '+formatSize(opponents):'再来一局','primary')+(endurance?btn('leaderboard','排行榜'):'')+btn('select','返回选人')+btn('home','主菜单')}</div>`;}
function enduranceResultDetails(e:ArenaEngine,kills:number){
 const lead=`<p id="endurance-result">${formatSize(opponents)} · 击落 ${kills} 人 · 用时 ${raceTime(e.timeMs)} · 起始 ${run?.rules.stocks??stocks} 条命</p>`;
 if(!rankedChallenge)return lead+'<p class="board-notice">自由练习仅保留本机战绩。参加计分挑战可提交综合总榜。</p>'+btn('ranked-challenge','开始计分挑战','primary');
 if(!validScore(kills,Math.max(1,Math.round(e.timeMs))))return lead+'<p class="board-notice">本局超出计分限制（12小时或10万击落），战绩已在本机保留。</p>';
 const details=scoreBreakdown(kills,Math.max(1,Math.round(e.timeMs)),run?.rules??currentRules());
 return lead+`<p class="global-result-score">${details.total>pointsBefore?'本机新高！ · ':''}本机最高 ${localBestPoints.toLocaleString('zh-CN')} 分</p><details class="global-result-breakdown"><summary>本局积分明细</summary><p>击落基础 ${details.base} × 对手 ${details.opponentMultiplier.toFixed(2)} × 命数 ${details.stockMultiplier.toFixed(3)} × 效率 ${details.efficiencyMultiplier.toFixed(3)} = <b>${details.total.toLocaleString('zh-CN')} 分</b></p><small>显示系数已简化，最终积分按完整精度计算；服务器确认提交后才更新总榜。</small></details>`+submissionForm();
}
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
 try{const {runToken,playerName}=await startRun(attempt.rules,character,playing[0]?.form??'classic');if(run!==attempt)return;attempt.token=runToken;attempt.name=playerName??'';attempt.state='ready';}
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
 try{const {entry}=await finishRun(attempt.token,name,attempt.kills,attempt.durationMs);if(run!==attempt)return;attempt.name=entry.name;attempt.state='sent';attempt.message=entry.kills===0?'本局已保存；至少击落 1 人后参与排名。':'本局已保存，总榜仅展示你的最高积分。';if(boardIsOpen())void refreshBoard();}
 catch(error){if(run!==attempt)return;const permanent=error instanceof LeaderboardApiError&&[400,403,404,410].includes(error.status);attempt.state=permanent?'offline':'failed';attempt.message=(error instanceof Error?error.message:'提交未确认。')+(permanent?' 本局仅保留本机战绩，请开始新的计分挑战。':' 请重试本次提交。');}syncSubmission();
});
function boardIsOpen(){return modal==='leaderboard';}
function openBoard(){boardBack=modal==='result'?'result':null;openModal('leaderboard');void refreshBoard();}
function boardView(){return globalBoardShell();}
async function refreshBoard(){
 const target=byId('board-results');if(!boardIsOpen()||!target)return;const request=++boardRequest;target.dataset.state='loading';target.setAttribute('aria-busy','true');target.innerHTML='<p class="board-notice">正在加载排行…</p>';
 try{const data=await loadGlobalLeaderboard();if(request!==boardRequest||!target.isConnected)return;target.dataset.state=data.entries.length?'ready':'empty';target.innerHTML=renderGlobalBoard(data);}
 catch{if(request!==boardRequest||!target.isConnected)return;target.dataset.state='error';target.innerHTML='<div class="board-notice">排行加载失败。 '+btn('retry-board','重试','board-link')+'</div>';}
 if(request===boardRequest)target.setAttribute('aria-busy','false');
}
function modalBody(){if(modal==='cup-stats'){const cup=cupFlow.cup,selected=cupStatsSelection;return cup&&selected?cupGameStats(cup,cup.matches[selected.match],selected.game):'';}if(cupLive?.playback&&modal==='pause')return '<small>REPLAY</small><h2>播放已暂停</h2><div class="modal-actions">'+btn('resume','继续播放','primary')+'<button data-cup="replay-again">从头重播</button><button data-cup="board">返回签表</button></div>';if(cupLive&&modal==='pause')return '<small>'+roundNames[cupLive.match.round]+'</small><h2>比赛暂停</h2><div class="modal-actions">'+btn('resume','继续比赛','primary')+btn('controls','操作设置')+'<button data-cup="board">返回签表 · 本局重开</button></div>';if(onlineMatch&&modal==='pause')return '<small>ONLINE MATCH</small><h2>对战仍在继续</h2><p>菜单打开期间，你的角色停止接收操作。</p><div class="modal-actions">'+btn('resume','返回战斗','primary')+btn('controls','操作设置')+btn('options','画面设置')+btn('home','退出房间')+'</div>';if(modal==='leaderboard')return boardView();if(modal==='options')return `<small>OPTIONS</small><h2>游戏选项</h2><div class="rule-fields"><label>道具频率<select id="item-frequency">${Array.from({length:6},(_,i)=>opt(i,i===0?'0 · 关闭':i+' · 约 '+[0,20,15,11,8,5][i]+' 秒',settings.itemFrequency)).join('')}</select></label>${starOption()}</div>${displayOptions()}<p>${settings.bestEndurance>0?'旧版耐力纪录：'+settings.bestEndurance+' 击落':''}</p>`;if(modal==='controls')return controls();if(modal==='result')return result();if(modal==='lesson')return `<small>TRAINING COMPLETE</small><h2>训练完成！</h2><p>${lessons.length} 项实战任务全部达成。</p><div class="modal-actions">${btn('solo','进入单人对战','primary')}${btn('restart','重新训练')}${btn('home','主菜单')}</div>`;return `<small>PAUSE</small><h2>游戏暂停</h2><div class="modal-actions">${btn('resume','继续战斗','primary')}${btn('restart',mode==='endurance'?'重新开始 · '+formatSize(opponents):'重新开始')}${btn('controls','操作设置')}${btn('options','画面设置')}${mode==='tutorial'?'':btn('select','返回选人')}${btn('home','返回主菜单')}</div>`;}
function drawModal(){const root=byId('modal-root');if(!root)return;app.querySelector('main')!.inert=!!modal;const labels={options:'游戏选项',controls:'操作设置',pause:'游戏暂停',result:'对局结果',lesson:'教程完成',leaderboard:'综合战力总榜','cup-stats':'对局数据'};root.innerHTML=modal?`<div class="modal-backdrop"><section class="modal-panel ${modal==='leaderboard'?'wide board-panel':modal==='controls'?'wide':modal==='cup-stats'||modal==='result'&&cupLive?'wide cup-stats-panel':''}" role="dialog" aria-label="${labels[modal]}" aria-modal="true">${modal==='controls'||modal==='options'||modal==='pause'||modal==='leaderboard'?tool('close-modal','关闭','×'):''}${modalBody()}</section></div>`:'';if(modal){const focus=capture?root.querySelector<HTMLButtonElement>(`[data-bind-player="${capture.player}"][data-bind-action="${capture.action}"]`):root.querySelector<HTMLElement>('#score-name,button:not(:disabled)');focus?.focus();}if(modal==='result')syncSubmission();}
function openModal(next:Exclude<Modal,null>){if(!modal)previousFocus=document.activeElement as HTMLElement;modal=next;capture=null;if(engine){if(!cupLive?.playback){
 const r=cupLive?.rounds[cupLive.extra];if(r&&cupLive?.outcome===null&&r.pauses.at(-1)!==r.frames)r.pauses.push(r.frames);
 engine.paused=!onlineMatch||onlineFinished;
 }resetInputs();audio.setPaused(cupLive?.playback?true:engine.paused);}drawModal();}
function closeModal(){capture=null;if(modal==='leaderboard'){boardRequest++;if(boardBack==='result'){boardBack=null;openModal('result');byId('modal-root')?.querySelector<HTMLButtonElement>('[data-action=leaderboard]')?.focus();return;}} if((modal==='controls'||modal==='options')&&engine){const hints=byId('battle-combos');if(hints)hints.innerHTML=battleCombos();drawLesson();openModal('pause');return;}modal=null;if(engine){engine.paused=false;resetInputs();clock=performance.now();accumulator=0;audio.setPaused(false);}drawModal();if(previousFocus?.isConnected)previousFocus.focus();}
app.addEventListener('click',event=>{const t=(event.target as Element).closest<HTMLButtonElement>('button');if(!t||t.disabled)return;audio.unlock();audio.play('ui');const d=t.dataset;
 if(d.cup){cupAction(d.cup,d.value);return;}
 if(d.opponents&&mode==='endurance'&&route==='select'&&['1','2','3'].includes(d.opponents)){setOpponents(Number(d.opponents));draw();app.querySelector<HTMLButtonElement>('[data-opponents="'+d.opponents+'"]')?.focus();return;}
 if(d.onlineSeatForm&&route==='online'){const member=online.room?.members.find(m=>m.seat===Number(d.player));if(member&&isEnabledForm(member.character,d.onlineSeatForm)){if(member.cpu)online.cpu(member.seat,{form:d.onlineSeatForm});else if(member.id===online.ticket?.memberId)online.member(member.character,member.team,d.onlineSeatForm);}return;}
 if(d.character){selectFighter(Number(d.player),d.character as Character);return;}
 if(d.editPlayer!==undefined){editing=Number(d.editPlayer);draw();return;}
 if(d.form&&route==='select'){const s=slots[Number(d.player)];if(s?.picked&&isEnabledForm(s.character,d.form)){s.form=d.form;editing=s.id;draw();app.querySelector<HTMLButtonElement>('[data-form="'+d.form+'"][data-player="'+s.id+'"]')?.focus({preventScroll:true});}return;}
 if(d.skin){const s=slots[Number(d.player)];if(!s?.picked)return;const skin=availableSkin(s,d.skin as Color);s.skin=skin;editing=s.id;draw();app.querySelector<HTMLButtonElement>('[data-skin="'+skin+'"][data-player="'+s.id+'"]')?.focus({preventScroll:true});return;}
 if(d.stage){stage=d.stage as Stage;draw();return;}if(d.rule){rule=d.rule as typeof rule;draw();return;}
 if(d.bindAction){capture={player:Number(d.bindPlayer),action:d.bindAction as BindingAction};drawModal();return;}
 switch(d.action){case 'tournament':if(cupFlow.cup)cupFlow.round=preferredRound(cupFlow.cup);navigate('cup');break;case 'form-trial':startMode('tutorial',true);break;case 'trial-cooldown':if(formTrial&&route==='battle'){trialNoCooldown=!trialNoCooldown;refreshTrialSkills();drawLesson();updateHud();}break;case 'trial-step':if(formTrial&&route==='battle'){trialPage=trialPage===0?1:0;drawLesson();}break;case 'trial-start':if(formTrial&&route==='select'){trialPage=0;navigate('battle');}break;case 'ranked-challenge':boardRequest++;boardBack=null;startMode('endurance');break;case 'endurance-ranked':case 'endurance-practice':if(mode==='endurance'&&route==='select'){rankedChallenge=d.action==='endurance-ranked';draw();}break;case 'online':enterOnline();break;case 'online-lobby':if(online.room?.hostId===online.ticket?.memberId)online.send({type:'rematch'});onlineMatch=null;net=null;navigate('online');break;case 'fullscreen':setDisplayMode(settings.displayMode==='default'?'large':settings.displayMode==='large'?'fullscreen':'default');break;case 'save-player-name':void saveResultName();break;case 'leaderboard':openBoard();break;case 'retry-board':void refreshBoard();break;case 'solo':case 'versus':case 'tutorial':case 'endurance':startMode(d.action);break;case 'home':navigate('home');break;case 'select':navigate('select');break;
 case 'random-all':randomizeAllSlots();break;
 case 'random-character':if(route==='select'){const s=slots[editing];selectFighter(editing,randomChoice(roster,s.picked?s.character:undefined));app.querySelector<HTMLButtonElement>('[data-action="random-character"]')?.focus({preventScroll:true});}break;
 case 'random-stage':if(route==='map'){stage=randomChoice(stages,stage);draw();app.querySelector<HTMLButtonElement>('[data-action="random-stage"]')?.focus({preventScroll:true});}break;
 case 'retry-lesson':if(route==='battle'&&mode==='tutorial'&&engine?.phase==='playing'&&!modal){prepareLesson();drawLesson();byId('game-mount')?.focus({preventScroll:true});}break;
 case 'map':if(eligible())navigate('map');break;case 'start':case 'restart':navigate('battle');break;case 'pause':if(engine&&engine.phase!=='finished')openModal('pause');break;case 'controls':openModal('controls');break;case 'options':openModal('options');break;case 'close-modal':case 'resume':closeModal();break;
 case 'sound':settings.muted=!settings.muted;save();t.outerHTML=soundButton();break;
 case 'preset-classic':case 'preset-laptop':settings.bindings=structuredClone(DEFAULT_BINDINGS);if(d.action==='preset-laptop')settings.bindings[1]=structuredClone(LAPTOP_BINDINGS);capture=null;resetInputs();save();drawModal();break;}});
app.addEventListener('change',event=>{const t=event.target as HTMLInputElement|HTMLSelectElement;if(t.hasAttribute('data-cup-teammate')&&route==='cup'&&!cupFlow.cup&&!cupFlow.busy){if(t.value===''||ENTRANTS.some(e=>e.id===t.value)){cupFlow.setup.teammate=t.value||null;draw();}return;}const n=Number(t.value),s=slots[Number(t.dataset.slot)];switch(t.dataset.field){
 case 'role':s.role=t.value as Slot['role'];s.ready=s.role!=='off'&&s.picked;if(s.role==='off'){if(editing===s.id)editing=active().find(v=>!v.picked)?.id??active()[0]?.id??0;}else{s.skin=availableSkin(s,s.skin);if(!s.picked)editing=s.id;}draw();return;
 case 'level':s.level=n;draw();return;case 'team':s.team=n;draw();return;}
 if(t.id==='input-mode'){settings.inputMode=loadInputMode(t.value);capture=null;resetInputs();save();drawModal();byId('input-mode')?.focus();return;}
 if(t.id==='display-mode'){setDisplayMode(t.value==='fullscreen'?'fullscreen':t.value==='large'?'large':'default');return;}
 if(t.id==='frame-limit'){const value=Number(t.value);if([0,30,60,120].includes(value)){settings.frameLimit=value as FrameLimit;save();applyDisplay();}return;}
 if(t.id==='camera-mode'||t.id==='render-quality'){if(t.id==='camera-mode')settings.cameraMode=t.value as DisplayOptions['cameraMode'];else settings.quality=t.value as DisplayOptions['quality'];save();applyDisplay(t.id==='camera-mode');return;}
 if(t.id==='star-items'){settings.starItems=(t as HTMLInputElement).checked;save();}else if(t.id==='stocks'){stocks=Math.round(bounded(n,1,99,3));t.value=String(stocks);}else if(t.id==='time-limit'){timeLimitMs=30000*Math.round(bounded(n,30,3600,300)/30);t.value=String(timeLimitMs/1000);}else if(t.id==='item-frequency'){settings.itemFrequency=Math.round(bounded(n,0,5,3));save();}});
app.addEventListener('input',event=>{const t=event.target as HTMLInputElement;if(t.id==='score-name'&&run){run.name=t.value;t.setCustomValidity('');if(run.nameMessage){run.nameMessage='';syncSubmission();}return;}if(t.id==='volume'||t.id==='music-volume'){if(t.id==='volume')settings.volume=Number(t.value)/100;else settings.musicVolume=Number(t.value)/100;save();setText(byId(t.id+'-value'),t.value+'%');}});
for(const event of ['focusin','pointerover'])app.addEventListener(event,e=>{const t=(e.target as Element).closest<HTMLElement>('[data-hint]');if(t){setText(byId('menu-hint'),t.dataset.hint!);app.querySelector('.main-menu .initial')?.classList.remove('initial');}});
app.addEventListener('dragstart',e=>{const p=(e.target as Element).closest<HTMLElement>('[data-drag-player]')?.dataset.dragPlayer;if(p!==undefined)e.dataTransfer?.setData('text/plain',p);});
app.addEventListener('dragover',e=>{if((e.target as Element).closest('[data-character]'))e.preventDefault();});
app.addEventListener('drop',e=>{const c=(e.target as Element).closest<HTMLElement>('[data-character]')?.dataset.character,p=e.dataTransfer?.getData('text/plain');if(c&&p&&/^[0-3]$/.test(p)){e.preventDefault();selectFighter(Number(p),c as Character);}});
function onlineScreen(){return renderOnline({ticket:online.ticket,room:online.room,name:onlineName,code:onlineCode,busy:onlineBusy,message:onlineMessage,connected:online.connected});}
function redrawOnline(){if(route!=='online')return;const focused=document.activeElement as HTMLInputElement|null;const id=focused?.id,start=focused?.selectionStart,end=focused?.selectionEnd;draw();if(id){const next=byId(id) as HTMLInputElement|null;next?.focus();if(next&&(next.type==='text'||next.tagName==='TEXTAREA')&&start!=null)next.setSelectionRange(start,end??start);}}
function enterOnline(){onlineMatch=null;net=null;onlineMessage='';navigate('online');const saved=online.saved();if(!online.ticket&&saved&&(!onlineCode||onlineCode===saved.code))online.resume(saved);}
async function joinOnline(create:boolean){if(onlineBusy)return;const name=cleanName((byId('online-name') as HTMLInputElement|null)?.value??onlineName);onlineCode=((byId('online-code') as HTMLInputElement|null)?.value??onlineCode).trim().toUpperCase();if(!name){onlineMessage='请输入 1 至 16 个可见字符作为昵称。';redrawOnline();return;}if(!create&&!/^[A-Z2-9]{8}$/.test(onlineCode)){onlineMessage='请输入 8 位房间码。';redrawOnline();return;}onlineName=name;try{localStorage.setItem('glorton-online-name',name);}catch{}const request=++onlineRequest;onlineBusy=true;onlineMessage='正在进入房间…';redrawOnline();try{await online.enter(name,create?undefined:onlineCode);}catch(error){if(request===onlineRequest&&route==='online')onlineMessage=error instanceof Error?error.message:'连接失败，请重试。';}finally{if(request===onlineRequest){onlineBusy=false;redrawOnline();}}}
async function prepareOnline(match:MatchStart){if(loadedMatch===match.id){online.send({type:'loaded',matchId:match.id});return;}if(loadingMatch===match.id)return;loadingMatch=match.id;try{
 await Promise.all([loadOriginalAssets(match.config.characters.map((character,i)=>({character,skin:match.config.skins?.[i]})),false,!!match.config.starItems),loadOriginalScenes(match.config.stage,renderSize().width/600)]);
 if(loadingMatch!==match.id)return;loadedMatch=match.id;loadingMatch='';if(online.room?.phase==='loading'&&online.room.match?.id===match.id)online.send({type:'loaded',matchId:match.id});
 }catch(error){if(loadingMatch!==match.id)return;loadingMatch='';onlineMessage='资源加载失败，请返回房间重试。';redrawOnline();}}
function startOnline(match:MatchStart){if(match.startAt<=0){void prepareOnline(match);return;}if(onlineMatch?.id===match.id&&net){onlineMatch=match;online.send({type:'relayMode',enabled:onlineRelayEnabled});return;}if(!match.players.some(p=>p.id===online.ticket?.memberId))return;onlineConfirmations.length=0;onlineRelays.length=0;onlineRelayEnabled=true;onlineRelayBadSince=onlineRelayGoodSince=0;online.send({type:'relayMode',enabled:true});onlineMatch=match;onlineFinished=false;mode='versus';formTrial=false;stage=match.config.stage??'rooftop';rule=match.config.rule??'stock';stocks=match.config.stocks;timeLimitMs=match.config.timeLimitMs??180000;slots=match.players.map((p,i)=>({id:i,role:match.config.ai?.[i]?'cpu':'human',level:match.config.aiLevels?.[i]??0,character:p.character,form:normalizeForm(p.character,match.config.forms?.[i]??p.form),picked:true,ready:true,skin:(match.config.skins?.[i]??colors[i]) as Color,team:match.config.teams?.[i]??i}));navigate('battle');}
function requestOnlineSync(){if(onlineMatch&&!onlineFinished&&Date.now()-lastSyncRequest>500){lastSyncRequest=Date.now();online.send({type:'sync',matchId:onlineMatch.id});}}
function handleOnline(message:ServerMessage){
 if(message.type==='room'){
  const room=message.room;if(room.phase==='loading'&&room.match)void prepareOnline(room.match);
  if(room.phase==='lobby'){loadingMatch='';if(onlineMatch){onlineMatch=null;net=null;onlineFinished=false;navigate('online');}}
  redrawOnline();return;
 }
 if(message.type==='start'){startOnline(message.match);return;}
 if(message.type==='error'){if(message.fatal&&onlineMatch){onlineMatch=null;net=null;navigate('online');}redrawOnline();return;}
 if(!onlineMatch||!net||onlineFinished||message.type==='pong'||message.matchId!==onlineMatch.id)return;
 if(message.type==='relay'&&onlineRelayEnabled){for(const frame of message.frames)onlineRelays.push({...frame,seat:message.seat});if(onlineRelays.length>=HISTORY_FRAMES)flushOnlineConfirmations();}
 if(message.type==='frame'){onlineConfirmations.push({frame:message.frame,inputs:message.inputs});if(onlineConfirmations.length>=HISTORY_FRAMES)flushOnlineConfirmations();}
 if(message.type==='snapshot'){
  flushOnlineConfirmations();
  const scene=currentScene();if(scene)scene.reconcileOnline(()=>net!.applySnapshot(message.frame,message.state as EngineSnapshot));else net.applySnapshot(message.frame,message.state as EngineSnapshot);
  refreshOnlineRanking({frame:message.frame,fighters:(message.state as EngineSnapshot).fighters});
  if(message.finished){onlineFinished=true;onlineConfirmations.length=0;onlineRelays.length=0;scene?.setBlend(1);scene?.setDisplay();updateHud();setText(hud?.network??null,'对局已结束');hud?.network?.classList.remove('unstable');if(modal!=='result')openModal('result');}
 }
}
online.onMessage=handleOnline;online.onStatus=message=>{onlineMessage=message;if(onlineMatch&&!online.ticket){onlineMatch=null;net=null;navigate('online');}redrawOnline();};
function refreshOnlineRanking(snapshot?:ConfirmedRankingSnapshot){
 if(!net||rule!=='stock')return;
 const states:ConfirmedRankingSnapshot[]=[];
 if(snapshot&&snapshot.frame>=onlineRankingSnapshotFrame){onlineRankingSnapshotFrame=snapshot.frame;states.push(snapshot);}
 // Visual history may include peer relays; only the server-confirmed frontier counts.
 states.push(...confirmedRankingHistory(net,onlineRankingSnapshotFrame,HISTORY_FRAMES));
 elimination=reconcileOnlineEliminations(elimination,states);
}
function flushOnlineConfirmations(){
 if(!net||(!onlineConfirmations.length&&!onlineRelays.length))return;
 const batch=onlineConfirmations.splice(0),pendingRelays=onlineRelays.splice(0),scene=currentScene();
 // Under heavy scheduling delay, spend the frame budget on local input rather than speculative replay.
 const relays=onlineRelayEnabled?pendingRelays:[];
 if(scene)scene.reconcileOnline(()=>net!.confirmBatch(batch,relays));else net.confirmBatch(batch,relays);
 refreshOnlineRanking();if(net.needsSync)requestOnlineSync();
}
function advanceOnline(){
 if(pixelDensity!==window.devicePixelRatio)pixelDensityChanged();if(!engine||!net||!onlineMatch||onlineFinished)return;
 currentScene()?.setOnlineHistory(net);
 const relayNow=performance.now(),relayBusy=online.rtt>=180||online.receiveDelayMs>=150;
 if(relayBusy){onlineRelayGoodSince=0;if(!onlineRelayBadSince)onlineRelayBadSince=relayNow;if(onlineRelayEnabled){onlineRelayEnabled=false;online.send({type:'relayMode',enabled:false});}}
 else {onlineRelayBadSince=0;if(!onlineRelayGoodSince)onlineRelayGoodSince=relayNow;if(!onlineRelayEnabled&&relayNow-onlineRelayGoodSince>3000){onlineRelayEnabled=true;online.send({type:'relayMode',enabled:true});}}
 flushOnlineConfirmations();if(net.needsSync)requestOnlineSync();
 const lead=net.inputLead=Math.max(net.inputLead,inputLeadFrames(online.rtt,online.receiveDelayMs));net.predictionLimit=predictionWindow(online.rtt,online.receiveDelayMs)+lead;
 const elapsed=online.serverNow()-onlineMatch.startAt,target=elapsed<0?0:Math.max(0,Math.floor(elapsed/STEP_MS)+lead);
 if(target-net.frame>HISTORY_FRAMES){currentScene()?.setBlend(1);setText(hud?.network??null,online.connected?'网络波动 · 同步中':'正在重连…');hud?.network?.classList.add('unstable');requestOnlineSync();return;}
 let count=0;
 while(online.connected&&!onlineFinished&&net.frame<target&&net.frame-net.confirmedFrame<net.predictionLimit&&count++<8){
  const now=performance.now(),control=modal||document.hidden?idleInput():net.frame+1===target?sampleControls(now)[0]:net.heldLocalInput();
  if(net.needsSync){requestOnlineSync();break;}
  online.send({type:'input',matchId:onlineMatch.id,frames:[{frame:net.frame+1,input:control}]});
  currentScene()?.captureStep();const before=net.frame,events=net.advance(control);if(net.frame===before)break;
  playSkillFrame(engine);
  for(const event of events){if(event.kind==='win'||event.kind==='superCast')continue;const f=event.player===undefined?undefined:engine.fighters[event.player];audio.play(event.kind,event.character??f?.character,event.kind==='pickup'&&(f?.starMs??0)>0?'star':f?.action);}
 }
 // Inputs are sent before simulation and rendering can consume the server grace period.
 audio.playSuperCues(engine,engine.phase==='playing'?engine.effects:[]);
 currentScene()?.setBlend(Math.max(0,Math.min(1,elapsed/STEP_MS+lead-net.frame)));
 const wall=performance.now();if(wall-lastHud<=45)return;lastHud=wall;updateHud();
 const waiting=net.needsSync||net.frame-net.confirmedFrame>=net.predictionLimit;
 setText(hud?.network??null,!online.connected?'正在重连…':elapsed<0?'全员就绪':waiting?'网络波动 · 同步中':online.rtt+' ms · 已连接');
 hud?.network?.classList.toggle('unstable',waiting||!online.connected);
 if(elapsed<0)setText(hud?.countdown??null,'准备开始');
}
app.addEventListener('click',event=>{const button=(event.target as Element).closest<HTMLButtonElement>('[data-online-action]');if(!button||button.disabled)return;event.preventDefault();const action=button.dataset.onlineAction;void audio.unlock();
 if(action==='create'||action==='join'){void joinOnline(action==='create');return;}
 if(action==='home'){navigate('home');return;}
 if(action==='leave'){online.leave();onlineMatch=null;net=null;onlineMessage='已退出房间。';navigate('online');return;}
 if(action==='copy'&&online.ticket){const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('room',online.ticket.code);void navigator.clipboard.writeText(url.href).then(()=>{onlineMessage='邀请链接已复制。';redrawOnline();},()=>{onlineMessage='房间码：'+online.ticket!.code+'，可直接发送给朋友。';redrawOnline();});return;}
 if(action==='ready'){const member=online.room?.members.find(p=>p.id===online.ticket?.memberId);if(member)online.send({type:'ready',ready:!member.ready});}
 if(action==='start')online.send({type:'start'});if(action==='rematch')online.send({type:'rematch'});
});
app.addEventListener('submit',event=>{const form=event.target as HTMLFormElement;if(form.dataset.onlineForm){event.preventDefault();void joinOnline(form.dataset.onlineForm==='create');}});
app.addEventListener('input',event=>{const field=event.target as HTMLInputElement;if(field.id==='online-name')onlineName=field.value;if(field.id==='online-code'){onlineCode=field.value.toUpperCase().replace(/[^A-Z2-9]/g,'').slice(0,8);field.value=onlineCode;}});
app.addEventListener('change',event=>{const field=event.target as HTMLInputElement|HTMLSelectElement;
 const me=online.room?.members.find(m=>m.id===online.ticket?.memberId),key=field.dataset.onlineField;
 if(me&&key==='character'&&roster.includes(field.value as Character))online.member(field.value as Character,me.team,'classic');
 if(me&&key==='form'&&isEnabledForm(me.character,field.value))online.member(me.character,me.team,field.value);
 if(me&&key==='team')online.member(me.character,Number(field.value),me.form);
 if(field.dataset.onlineRule&&online.room){const key=field.dataset.onlineRule as keyof RoomRules,value=field instanceof HTMLInputElement&&field.type==='checkbox'?field.checked:['stage','rule'].includes(key)?field.value:Number(field.value);online.send({type:'rules',rules:{...online.room.rules,[key]:value},revision:online.room.revision});}
});

const timestamp=(e:KeyboardEvent)=>e.timeStamp>1e12?e.timeStamp-performance.timeOrigin:e.timeStamp;
window.addEventListener('keydown',e=>{if(!e.repeat)void audio.unlock();if(route==='home'&&!modal&&(e.code==='ArrowUp'||e.code==='ArrowDown')){e.preventDefault();const buttons=Array.from(app.querySelectorAll<HTMLButtonElement>('.main-menu button'));const i=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(i<0?1:(i+(e.code==='ArrowDown'?1:-1)+buttons.length)%buttons.length)].focus();return;}
 if(capture){e.preventDefault();if(e.repeat)return;if(e.code==='Escape'){capture=null;drawModal();return;}const next=structuredClone(settings.bindings);next[capture.player][capture.action]=e.code;if(!validateBindings(next)){setText(byId('binding-message'),'这个按键已被使用或不适合游戏，请换一个键。');return;}settings.bindings=next;resetInputs();save();capture=null;drawModal();return;}
 if(modal&&e.code==='Tab'){const all=Array.from(document.querySelectorAll<HTMLElement>('.modal-panel button:not(:disabled),.modal-panel input:not(:disabled),.modal-panel select:not(:disabled)'));const first=all[0],last=all.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}return;}
 if(e.code==='Escape'&&fullscreen.active&&!modal){e.preventDefault();if(!e.repeat)setDisplayMode('default');return;}
 if(e.code==='Escape'||e.code==='KeyP'){if(e.repeat)return;if(((modal==='leaderboard'||modal==='cup-stats')&&e.code==='Escape')||modal==='controls'||modal==='options'||modal==='pause'){e.preventDefault();closeModal();}else if(!modal&&engine&&engine.phase!=='finished'){e.preventDefault();openModal('pause');}return;}
 if(engine&&!modal&&settings.bindings.some(b=>Object.values(b).includes(e.code))){e.preventDefault();if(!e.repeat)input.feed(e.code,true,timestamp(e));}});
window.addEventListener('keyup',e=>{if(engine&&!modal)input.feed(e.code,false,timestamp(e));});
function autoPause(){resetInputs();if(onlineMatch)return;if(engine&&engine.phase!=='finished'&&!modal)openModal('pause');}
window.addEventListener('blur',autoPause);document.addEventListener('visibilitychange',()=>{if(document.hidden){stopCupTimer();autoPause();}else autoCupNext();});
if(import.meta.env.DEV)Object.defineProperty(window,'__ARENA__',{configurable:true,value:{get online(){return {client:online,session:net,match:onlineMatch,finished:onlineFinished};},get engine(){return engine;},get route(){return route;},get input(){return input;},get tutorialStep(){return tutorialStep;},get fps(){return game?.loop.actualFps??0;},get stepMs(){return STEP_MS;},audio(){return audio.diagnostics();},assets(){return originalAssetStatus();},sceneAssets(){return originalSceneCacheStats();},performance(){return (game?.scene as ArenaScene|undefined)?.diagnostics();},snapshot(){return engine?{phase:engine.phase,paused:engine.paused,timeMs:engine.timeMs,winner:engine.winner,fighters:structuredClone(engine.fighters),projectiles:structuredClone(engine.projectiles)}:null;}}});
touch=new TouchControls(app,()=>route==='battle'&&!!engine&&!modal&&engine.phase!=='finished',()=>{void audio.unlock();},()=>{const hints=byId('battle-combos');if(hints)hints.innerHTML=battleCombos();drawLesson();},(seat)=>engine?.fighters[onlineMatch&&net?net.localSeat:cupLive?playing.findIndex(s=>s.role==='human'):seat]?.facing??1);
fullscreen=new GameFullscreen(document.documentElement,()=>{resetInputs();requestAnimationFrame(()=>resizeGame());});
watchPixelDensity();
const invitedRoom=new URL(location.href).searchParams.get('room');if(invitedRoom&&/^[A-Z2-9]{8}$/.test(invitedRoom.toUpperCase())){onlineCode=invitedRoom.toUpperCase();enterOnline();}else navigate('home');
