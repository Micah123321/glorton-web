import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaEngine} from './engine';
import {CHARACTER,STEP_MS,type CharacterId,type StageId} from './model';
import {planPlatformRoute} from './ai-navigation';
import {getStage} from './stage';
function match(stage:StageId,character:CharacterId='trash',rate=STEP_MS){
 const e=new ArenaEngine({mode:'versus',stage,characters:['peach',character],ai:[false,true],stocks:99,seed:41,itemFrequency:0},rate);e.phase='playing';
 for(const f of e.fighters)Object.assign(f,{vx:0,vy:0,state:'idle',action:'none',spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,grounded:true,downSpecialCooldownMs:0,aiCooldownMs:0});return e;
}
function place(e:ArenaEngine,cpu:string,cpuX:number,target:string,targetX:number){
 const a=e.fighters[1],b=e.fighters[0],p=e.platforms.find(p=>p.id===cpu)!,q=e.platforms.find(p=>p.id===target)!;
 Object.assign(a,{x:cpuX,y:p.y,platformId:p.id});Object.assign(b,{x:targetX,y:q.y,platformId:q.id});
}
for(const rate of [STEP_MS,25])for(const c of Object.keys(CHARACTER) as CharacterId[])test(c+' walks off Mogadishu high roof and crosses the gap toward the lower player at '+rate,()=>{
 const e=match('mogadishu',c,rate);place(e,'fixed4',146,'fixed6',390);const a=e.fighters[1],stock=a.stocks;const platforms=new Set<string>();let descended=false,reached=false;
 for(let i=0;i<Math.ceil(7000/rate);i++){e.step();if(a.y>130)descended=true;if(a.platformId)platforms.add(a.platformId);if(a.platformId==='fixed6'){reached=true;break;}}
 assert.ok(descended,'never descended '+JSON.stringify(a));assert.ok(platforms.has('fixed5')||platforms.has('fixed6'),'missing safe landing '+[...platforms]);assert.ok(reached,'did not reach player '+JSON.stringify(a));assert.equal(a.stocks,stock);
});
for(const step of [STEP_MS,25])test('edge pursuit waits steadily when the target is airborne, step '+step,()=>{
 const e=match('mogadishu','strawberry',step);place(e,'fixed4',8,'fixed3',-120);const a=e.fighters[1],b=e.fighters[0];let last=0,turns=0;
 for(let i=0;i<Math.ceil(1500/step);i++){Object.assign(b,{x:-120,y:98,vx:0,vy:0,grounded:false,platformId:null,invulnerableMs:1000});a.aiCooldownMs=1000;e.step();const sign=Math.sign(a.vx);if(sign&&last&&sign!==last)turns++;if(sign)last=sign;}
 assert.ok(turns<=1,'edge direction flipped '+turns+' times');assert.equal(a.platformId,'fixed4');
});
test('route graph takes the reachable lower roof at the faster speed',()=>{
 const e=match('mogadishu');place(e,'fixed4',146,'fixed6',390);let leg=planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,getStage('mogadishu'));assert.equal(leg?.to,'fixed6');assert.equal(leg?.kind,'jump');
 place(e,'fixed5',230,'fixed6',390);leg=planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,getStage('mogadishu'));assert.equal(leg?.to,'fixed6');assert.equal(leg?.kind,'jump');
});
test('CPU drops through a rooftop one-way platform to a player directly below',()=>{
 const e=match('rooftop');place(e,'upper',600,'roof',600);const a=e.fighters[1];let reached=false;
 for(let i=0;i<180;i++){e.step();if(a.platformId==='roof'){reached=true;break;}}assert.ok(reached);assert.equal(a.stocks,99);
});
test('solid rooftops descend from either edge without pressing down and stopping',()=>{
 for(const [from,x,to,tx]of [['fixed4',40,'fixed3',-120],['fixed7',610,'fixed8',710]] as const){const e=match('mogadishu');place(e,from,x,to,tx);let reached=false;for(let i=0;i<420;i++){e.step();if(e.fighters[1].platformId===to){reached=true;break;}}assert.ok(reached,from+' -> '+to+JSON.stringify(e.fighters[1]));}
});
test('routes never deliberately fall toward blast zones or out of the map',()=>{
 const e=match('mogadishu');place(e,'fixed2',-380,'fixed1',-700);const stage=getStage('mogadishu');const leg=planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,stage);if(leg){const p=e.platforms.find(p=>p.id===leg.to)!;assert.ok(!stage.hazards.some(h=>leg.landingX>h.x&&leg.landingX<h.x+h.width&&p.y>h.y&&p.y<h.y+h.height));}
});

test('space one-way deck descends to its lower solid island',()=>{
 const e=match('space');place(e,'moving1',-520,'fixed5',-500);let reached=false;for(let i=0;i<420;i++){e.step();if(e.fighters[1].platformId==='fixed5'){reached=true;break;}}assert.ok(reached,JSON.stringify(e.fighters[1]));assert.equal(e.fighters[1].stocks,99);
});
test('B52 high wing descends onto its moving lower platform',()=>{
 const e=match('b52');place(e,'fixed2',305,'moving1',120);let reached=false;for(let i=0;i<420;i++){e.step();if(e.fighters[1].platformId==='moving1'){reached=true;break;}}assert.ok(reached,JSON.stringify(e.fighters[1]));assert.equal(e.fighters[1].stocks,99);
});

test('CPU cancels an unlaunched descent when the same target returns to its roof',()=>{
 const e=match('mogadishu');place(e,'fixed4',40,'fixed3',-120);e.step();const a=e.fighters[1],b=e.fighters[0];Object.assign(b,{x:a.x+60,y:98,platformId:'fixed4',grounded:true});e.step();assert.equal(a.action,'downSpecial');assert.equal(a.platformId,'fixed4');
});
test('route planner rejects walking through a low solid obstacle to reach a takeoff point',()=>{
 const e=match('rooftop');e.platforms=[{id:'top',x:0,y:100,width:300,height:30,oneWay:false,dx:0,dy:0},{id:'low',x:300,y:200,width:300,height:30,oneWay:false,dx:0,dy:0},{id:'block',x:100,y:80,width:30,height:20,oneWay:false,dx:0,dy:0}];Object.assign(e.fighters[1],{x:50,y:100,platformId:'top'});Object.assign(e.fighters[0],{x:450,y:200,platformId:'low'});assert.equal(planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,getStage('rooftop')),null);
});

for(const c of Object.keys(CHARACTER) as CharacterId[])for(const from of ['fixed4','moving1'])test(c+' endurance descends the exact left seam from '+from,()=>{
 const e=new ArenaEngine({mode:'endurance',stage:'mogadishu',characters:['aubergine',c],stocks:3,seed:7,itemFrequency:0});e.phase='playing';
 for(const f of e.fighters)Object.assign(f,{vx:0,vy:0,grounded:true,state:'idle',action:'none',spawnMs:0,invulnerableMs:0,hitstopMs:0,stunMs:0,aiCooldownMs:0});
 Object.assign(e.fighters[0],{x:-160,y:149.1,platformId:'fixed3'});Object.assign(e.fighters[1],{x:from==='fixed4'?0:-5,y:98,platformId:from,damage:85});
 const trace:unknown[]=[];let reached=false;for(let i=0;i<480;i++){e.step();const f=e.fighters[1];if(i<30||i%30===0)trace.push({x:f.x,y:f.y,p:f.platformId,action:f.action,vx:f.vx,cooldown:f.aiCooldownMs,nav:(e as unknown as {memory:{navigation:unknown}[]}).memory[1].navigation});if(f.platformId==='fixed3'){reached=true;break;}}assert.ok(reached,JSON.stringify(trace));assert.equal(e.fighters[1].deaths,0);
});

test('a multi-opponent match keeps a living route target until landing and retargets a defeated one',()=>{
 const e=new ArenaEngine({mode:'versus',stage:'mogadishu',characters:['peach','trash','coffee'],ai:[false,true,false],teams:[0,1,2],stocks:3,seed:11});e.phase='playing';e.fighters.forEach(f=>Object.assign(f,{state:'idle',action:'none',spawnMs:0,invulnerableMs:0,grounded:true,aiCooldownMs:0,vx:0,vy:0}));Object.assign(e.fighters[0],{x:390,y:180.25,platformId:'fixed6'});Object.assign(e.fighters[1],{x:146,y:98,platformId:'fixed4'});Object.assign(e.fighters[2],{x:400,y:180.25,platformId:'fixed6'});e.fighters[1].aiTargetId=0;e.fighters[1].aiCooldownMs=STEP_MS;e.step();for(let i=0;i<30;i++)assert.equal(e.selectTarget(e.fighters[1])?.id,0);e.fighters[0].stocks=0;assert.equal(e.selectTarget(e.fighters[1])?.id,2);
});

for(const rate of [STEP_MS,25])for(const c of Object.keys(CHARACTER) as CharacterId[])test(c+' crosses the canopy seam and rising B52 landing without rapid reversals at '+rate,()=>{
 for(const [stage,from,x,to,tx,limit]of [['mogadishu','fixed4',40,'fixed3',-120,1800],['b52','fixed2',305,'moving1',120,1800]] as const){
  const e=match(stage,c,rate);place(e,from,x,to,tx);const a=e.fighters[1];let last=0,lastTurn=-Infinity,rapid=0;const landed:string[]=[];
  while(e.timeMs<limit){e.step();const d=Math.sign(a.vx);if(d&&last&&d!==last){if(e.timeMs-lastTurn<200)rapid++;lastTurn=e.timeMs;}if(d)last=d;if(a.platformId&&landed.at(-1)!==a.platformId)landed.push(a.platformId);if(a.platformId===to)break;}
  assert.equal(a.platformId,to,stage+' '+JSON.stringify({x:a.x,y:a.y,landed}));assert.equal(a.deaths,0);assert.equal(rapid,0,stage+' rapid reversals');
  if(stage==='mogadishu')assert.equal(landed.filter(p=>p==='fixed4').length,1,'returned to departure roof');
 }
});

test('stable edge parking still closes to melee on either side of a shared one-way platform',()=>{
 for(const side of [-1,1]){
  const e=match('rooftop','trash');const p=e.platforms.find(p=>p.id==='upper')!;const target=side<0?p.x-10:p.x+p.width+10;place(e,'upper',target-side*95,'upper',target);const a=e.fighters[1],b=e.fighters[0];let close=false;
  for(let i=0;i<90;i++){a.downSpecialCooldownMs=9999;a.superSpecialCooldownMs=9999;a.aiCooldownMs=999;e.step();if(Math.abs(a.x-b.x)<52){close=true;break;}}
  assert.ok(close,'did not approach '+side);assert.equal(a.platformId,'upper');
 }
});
for(const rate of [STEP_MS,25])for(const c of Object.keys(CHARACTER) as CharacterId[])test(c+' executes both jumps to a high platform at '+rate,()=>{
 const e=match('rooftop',c,rate);
 e.platforms=[{id:'low',x:250,y:250,width:300,height:20,oneWay:false,dx:0,dy:0},{id:'high',x:400,y:110,width:400,height:12,oneWay:true,dx:0,dy:0}];
 const internals=e as unknown as {updatePlatforms:()=>void};internals.updatePlatforms=()=>{};
 place(e,'low',450,'high',700);e.fighters[0].invulnerableMs=10000;
 assert.equal(planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,getStage('rooftop'))?.kind,'doubleJump');
 let jumpedTwice=false;for(let i=0;i<180;i++){e.step();if(e.fighters[1].jumpCount===2)jumpedTwice=true;if(e.fighters[1].platformId==='high')break;}
 assert.ok(jumpedTwice);assert.equal(e.fighters[1].platformId,'high');assert.equal(e.fighters[1].deaths,0);
});

test('JSON restore preserves an in-flight double-jump route before its second jump',()=>{
 const e=match('rooftop','trash'),restored=match('rooftop','trash');
 e.platforms=[{id:'low',x:250,y:250,width:300,height:20,oneWay:false,dx:0,dy:0},{id:'high',x:400,y:110,width:400,height:12,oneWay:true,dx:0,dy:0}];
 const freeze=(arena:ArenaEngine)=>{(arena as unknown as {updatePlatforms:()=>void}).updatePlatforms=()=>{};};freeze(e);freeze(restored);
 place(e,'low',450,'high',700);for(let i=0;i<8;i++)e.step();
 assert.equal(e.fighters[1].jumpCount,1);restored.importState(JSON.parse(JSON.stringify(e.exportState())));
 for(let i=0;i<75;i++){e.step();restored.step();assert.equal(restored.stateHash(),e.stateHash());}
 assert.equal(e.fighters[1].deaths,0);
});

test('a rising platform catches feet crossing between frames and clears old recovery support',()=>{
 const e=match('b52');const f=e.fighters[1];Object.assign(f,{x:100,y:101,vy:1,vx:0,grounded:false,platformId:null});
 e.platforms=[{id:'rising',x:0,y:100,width:200,height:10,oneWay:true,dx:0,dy:-3}];
 const internal=e as unknown as {move:(fighter:typeof f)=>void;memory:{recoveryPlatformId?:string}[]};internal.memory[1].recoveryPlatformId='fixed2';internal.move(f);
 assert.equal(f.platformId,'rising');assert.equal(f.y,100);assert.equal(internal.memory[1].recoveryPlatformId,undefined);
});
test('low gravity permits a double-jump route over the normal-gravity climb limit',()=>{
 const e=match('space');e.platforms=[{id:'low',x:0,y:200,width:300,height:20,oneWay:true,dx:0,dy:0},{id:'high',x:100,y:0,width:300,height:20,oneWay:true,dx:0,dy:0}];
 Object.assign(e.fighters[1],{x:100,y:200,platformId:'low'});Object.assign(e.fighters[0],{x:200,y:0,platformId:'high'});
 const lowGravity={...getStage('space'),bounds:{left:-500,right:1000,top:-1000,bottom:1000},hazards:[]};
 const leg=planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,lowGravity);assert.equal(leg?.kind,'doubleJump');assert.equal(leg?.to,'high');
 assert.equal(planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,{...lowGravity,gravity:.5}),null);
});
