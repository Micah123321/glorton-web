import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {ArenaPresentation,fighterIdentity,fighterResources,fitHudLabel,starBlinkAlpha,matchStatusText} from './presentation';
import {STEP_MS,idleInput} from './model';
import {platformsAt} from './stage';
const match=()=>{const e=new ArenaEngine({mode:'versus',characters:['trash','peach'],stocks:3,seed:1});for(const f of e.fighters)f.state='idle';return e;};
for(const rate of [60,120,144])test('uniform movement has no duplicate / uneven positions at '+rate+'Hz',()=>{
 const e=match(),p=new ArenaPresentation(),xs:number[]=[];let accumulated=0;
 for(let i=0;i<rate;i++){
  accumulated+=1000/rate;
  while(accumulated+1e-8>=STEP_MS){p.capture(e);e.fighters[0].x+=3;e.timeMs+=STEP_MS;accumulated=Math.max(0,accumulated-STEP_MS);}
  xs.push(p.frame(e,accumulated/STEP_MS).fighters[0].x);
 }
 const steps=xs.slice(3).map((x,i)=>x-xs[i+2]);assert.ok(steps.every(v=>v>0));assert.ok(Math.max(...steps)-Math.min(...steps)<1e-7);
});
test('moving platform and standing fighter share the same presentation time',()=>{
 const e=match(),p=new ArenaPresentation();e.config.stage='b52';e.timeMs=1100;const before=platformsAt(e.timeMs,'b52').find(v=>v.id==='moving2')!;
 const f=e.fighters[0];Object.assign(f,{x:before.x+20,y:before.y});p.capture(e);e.timeMs+=STEP_MS;const after=platformsAt(e.timeMs,'b52').find(v=>v.id===before.id)!;Object.assign(f,{x:after.x+20,y:after.y});
 for(const alpha of [.1,.4,.7]){const frame=p.frame(e,alpha),platform=platformsAt(frame.timeMs,'b52').find(v=>v.id===before.id)!;assert.ok(Math.abs(frame.fighters[0].x-platform.x-20)<1e-7);assert.ok(Math.abs(frame.fighters[0].y-platform.y)<1e-7);}
});
test('render copies preserve animation identity and never mutate simulation',()=>{
 const e=match(),p=new ArenaPresentation();p.capture(e);const f=e.fighters[0];f.x+=10;e.timeMs+=STEP_MS;const x=f.x,copy=p.frame(e,.25).fighters[0];assert.equal(f.x,x);assert.equal(copy.x,x-7.5);assert.equal(p.frame(e,.75).fighters[0],copy);
});
test('rebirths / teleports snap, pause renders current state, removed objects disappear',()=>{
 const e=match(),p=new ArenaPresentation();p.capture(e);e.fighters[0].x+=1000;e.fighters[0].deaths++;e.timeMs+=STEP_MS;assert.equal(p.frame(e,.2).fighters[0].x,e.fighters[0].x);
 p.capture(e);e.fighters[0].x+=10;e.timeMs+=STEP_MS;e.paused=true;assert.equal(p.frame(e,.1).fighters[0].x,e.fighters[0].x);assert.equal(p.timeMs,e.timeMs);
 e.paused=false;assert.equal(p.frame(e,.1).fighters[0].x,e.fighters[0].x);assert.equal(p.timeMs,e.timeMs);
 e.projectiles=[];assert.equal(p.frame(e,.1).projectiles.length,0);
});

test('network corrections preserve interpolated position then converge without changing physics',()=>{
 const e=match(),p=new ArenaPresentation();p.capture(e);e.fighters[0].x+=6;e.timeMs+=STEP_MS;const renderCopy=p.frame(e,.5).fighters[0],displayed=renderCopy.x;
 let before=e.fighters.slice();let state=e.exportState();state.fighters[0].x-=20;e.importState(state);p.reconcile(e,before);
 assert.ok(Math.abs(p.frame(e,.5).fighters[0].x-displayed)<1e-7);assert.strictEqual(p.fighters[0],renderCopy);
 before=e.fighters.slice();state=e.exportState();state.fighters[0].x-=10;e.importState(state);p.reconcile(e,before);
 assert.ok(Math.abs(p.frame(e,.5).fighters[0].x-displayed)<1e-7);assert.strictEqual(p.fighters[0],renderCopy);
 const hash=e.stateHash();let previous=displayed;
 for(let i=0;i<30;i++){const x=p.frame(e,.5,16).fighters[0].x;assert.ok(x<=previous+1e-7);previous=x;}
 assert.equal(e.stateHash(),hash);assert.ok(Math.abs(previous-(e.fighters[0].x-3))<.1);
 before=e.fighters.slice();state=e.exportState();state.fighters[0].deaths++;state.fighters[0].x+=500;e.importState(state);p.reconcile(e,before);assert.equal(p.frame(e,.5).fighters[0].x,e.fighters[0].x);
});
test('an in-place teleport discards residual network correction',()=>{
 const e=match(),p=new ArenaPresentation();p.capture(e);const old=e.fighters.slice(),state=e.exportState();state.fighters[0].x-=20;e.importState(state);p.reconcile(e,old);p.frame(e,1,16);p.capture(e);e.fighters[0].x+=130;e.timeMs+=STEP_MS;assert.equal(p.frame(e,.5,16).fighters[0].x,e.fighters[0].x);
});

for(const [from,to,middle] of [[350,10,360],[10,350,0],[715,725,720],[-175,175,-180],[0,10,5]])test('degree rotation follows shortest arc '+from+' -> '+to,()=>{
 const e=match(),p=new ArenaPresentation();
 e.projectiles.push({id:100,kind:'pencil',owner:1,x:200,y:100,vx:0,vy:0,ageMs:20,lifeMs:500,rotation:from});
 const item=e.spawnItem('grenade',300,100);item.rotation=from;item.state='flying';
 p.capture(e);e.projectiles[0].rotation=to;e.projectiles[0].ageMs+=STEP_MS;item.rotation=to;item.ageMs+=STEP_MS;
 const hash=e.stateHash();
 assert.equal(p.frame(e,0).projectiles[0].rotation,from);
 const frame=p.frame(e,.5);assert.equal(frame.projectiles[0].rotation,middle);assert.equal(frame.items[0].rotation,middle);
 assert.equal(p.frame(e,1).projectiles[0].rotation,to);assert.equal(e.stateHash(),hash);
});
test('spawn and void countdowns interpolate while resets, replacements and teleports snap',()=>{
 const e=match(),p=new ArenaPresentation(),spawn=e.fighters[0],voided=e.fighters[1];
 Object.assign(spawn,{state:'spawn',spawnMs:500});Object.assign(voided,{spawnMs:0,voidMs:100});
 p.capture(e);spawn.spawnMs=400;voided.voidMs=80;spawn.x+=10;voided.x+=10;
 const frame=p.frame(e,.25);assert.equal(frame.fighters[0].spawnMs,475);assert.equal(frame.fighters[1].voidMs,95);
 assert.equal(spawn.spawnMs,400);assert.equal(voided.voidMs,80);
 p.capture(e);spawn.spawnMs=600;spawn.x+=10;voided.voidMs=1000;voided.x+=10;
 assert.equal(p.frame(e,.25).fighters[0].x,spawn.x);assert.equal(p.fighters[0].spawnMs,600);assert.equal(p.fighters[1].voidMs,1000);assert.equal(p.fighters[1].x,voided.x);
 p.capture(e);spawn.state='air';spawn.spawnMs=0;spawn.x+=10;delete voided.voidMs;
 assert.equal(p.frame(e,.25).fighters[0].x,spawn.x);assert.equal(Object.hasOwn(p.fighters[1],'voidMs'),false);
 p.capture(e);spawn.x+=120;assert.equal(p.frame(e,.25).fighters[0].x,spawn.x);
});
test('reused projectile and item objects snap on phase reset and clear removed rotation',()=>{
 const e=match(),p=new ArenaPresentation();
 const shot={id:100,kind:'pencil' as const,owner:1,x:200,y:100,vx:0,vy:0,ageMs:100,lifeMs:500,rotation:350};e.projectiles.push(shot);
 const item=e.spawnItem('mine',300,100);item.ageMs=100;item.rotation=350;
 p.capture(e);shot.x+=10;shot.ageMs=0;shot.rotation=10;item.x+=10;item.rotation=10;item.state='held';item.owner=1;item.heldBy=1;
 assert.equal(p.frame(e,.5).projectiles[0].x,shot.x);assert.equal(p.projectiles[0].rotation,10);assert.equal(p.items[0].rotation,10);
 delete (shot as {rotation?:number}).rotation;assert.equal(Object.hasOwn(p.frame(e,.5).projectiles[0],'rotation'),false);
});

test('identity follows seat even with duplicate skins and keeps team outlines',()=>{
 assert.deepEqual(fighterIdentity({id:3,skin:'blue',team:0}),{label:'P4',color:'#efb300',teamColor:'#ed2222'});
 for(let id=0;id<4;id++)assert.equal(fighterIdentity({id}).label,'P'+(id+1));
 assert.equal(new Set([0,1,2,3].map(id=>fighterIdentity({id,skin:'red'}).color)).size,4);
 assert.equal(fighterIdentity({id:2}).color,'#58b900');
 assert.equal(fighterIdentity({id:2,skin:'missing'}).color,'#58b900');
});
test('resource labels preserve short names and ellipsize wide nicknames within the measured budget',()=>{
 const measure=(text:string)=>Array.from(text).reduce((n,char)=>n+(/^[A-Za-z0-9 ]$/.test(char)?1:2),0);
 assert.equal(fitHudLabel('CPU 4',5,measure),'CPU 4');
 assert.equal(fitHudLabel('蓝队🙂Ace玩家',9,measure),'蓝队🙂A…');
 assert.equal(fitHudLabel('超长昵称',2,measure),'…');
 assert.equal(fitHudLabel('超长昵称',1,measure),'');
});
test('resource indicators follow real jump and up-special consumption',()=>{
 const e=match(),f=e.fighters[0];e.phase='playing';
 Object.assign(f,{x:500,y:152.65,grounded:true,platformId:'upper',spawnMs:0,invulnerableMs:0});
 const step=(input={})=>e.step([{...idleInput(),...input},idleInput()]);
 assert.equal(fighterResources(f).airJumps,1);
 step({jump:true});assert.equal(f.jumpCount,1);assert.equal(fighterResources(f).airJumps,1);
 step({jump:true});assert.equal(fighterResources(f).airJumps,1);
 for(let i=0;i<40&&f.vy<-3;i++)step();
 step({jump:true});assert.equal(f.jumpCount,2);assert.equal(fighterResources(f).airJumps,0);
 step({special:true,upModifier:true});assert.equal(f.action,'upSpecial');assert.equal(fighterResources(f).upSpecialReady,false);
 assert.equal(fighterResources({...f,grounded:false,jumpCount:0}).airJumps,0);
 const p=new ArenaPresentation();p.capture(e);f.upSpecialReady=true;f.combo=5;f.shield=17.5;
 const hash=e.stateHash(),resources=fighterResources(p.frame(e,.1).fighters[0]);
 assert.equal(resources.upSpecialReady,true);assert.equal(resources.comboMultiplier,2.5);assert.equal(resources.shield,17.5);assert.equal(e.stateHash(),hash);
});
test('star expiry blinks faster in its final second and stops at expiration',()=>{
 const transitions=(from:number,to:number)=>{let count=0,previous=starBlinkAlpha(from);for(let ms=from-1;ms>to;ms--){const alpha=starBlinkAlpha(ms);if(alpha!==previous)count++;previous=alpha;}return count;};
 assert.equal(starBlinkAlpha(2001),1);assert.equal(starBlinkAlpha(0),1);assert.equal(starBlinkAlpha(-1),1);
 assert.ok(transitions(1000,0)>transitions(2000,1000));
 assert.ok(transitions(2000,1000)>0);
});
test('match notices use explicit sudden-death state and respect unlimited time',()=>{
 const e=match();e.phase='playing';e.config.rule='time';e.remainingMs=9001;
 assert.equal(matchStatusText(e),'最后 10 秒');e.remainingMs=0;assert.equal(matchStatusText(e),'');
 assert.equal(matchStatusText({...e,remainingMs:30000,suddenDeath:{participants:[0,1],remainingMs:30000,startedAtMs:0}}),'突然死亡 · 30 秒 · 最后一命');
 e.config.timeLimitMs=0;e.remainingMs=9000;assert.equal(matchStatusText(e),'');
 e.config.mode='endurance';
 for(const [kills,label] of [[0,'简单'],[4,'简单'],[5,'普通'],[9,'普通'],[10,'困难'],[14,'困难'],[15,'噩梦'],[20,'噩梦']] as const){
  e.enduranceKills=kills;e.enduranceLevel=Math.min(20,1+kills);
  assert.equal(matchStatusText(e),`耐力 · ${label} · ${kills} KO · 阶段进度 ${kills%5}/5`);
 }
 e.enduranceStage=4;e.enduranceStageNoticeMs=3000;e.enduranceStageHeal=10;assert.equal(matchStatusText(e),'阶段 4 达成 · 噩梦 · 伤害恢复 10%');
 e.phase='finished';assert.equal(matchStatusText(e),'');
});

