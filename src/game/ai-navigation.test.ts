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
 assert.ok(descended,'never descended '+JSON.stringify(a));if(c==='trash')assert.ok(platforms.has('fixed5'),'missing lower roof '+[...platforms]);assert.ok(reached,'did not reach player '+JSON.stringify(a));assert.equal(a.stocks,stock);
});
test('route graph chooses lower roof then a jump over the fence gap',()=>{
 const e=match('mogadishu');place(e,'fixed4',146,'fixed6',390);let leg=planPlatformRoute(e.fighters[1],e.fighters[0],e.platforms,getStage('mogadishu'));assert.equal(leg?.to,'fixed5');assert.equal(leg?.kind,'walk');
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
