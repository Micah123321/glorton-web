import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

// The caller supplies OS isolation and the existing server. This script starts neither.
const url='http://127.0.0.1:5173/', origin=new URL(url).origin;
const viewport={width:1440,height:1000};
const output=path.resolve('artifacts/cpu-fights');
const runId=new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid;
const directory=path.join(output,runId);
const scenarios=[{name:'1v1',format:'solo',seed:42,level:13},{name:'2v2',format:'duos',seed:92,level:13}];
const report={url,viewport,runId,startedAt:new Date().toISOString(),status:'running',
  method:'One live application engine per match; original parameterless 60 Hz step; native CPU decisions and cup adjudication. No fighter/config/input mutation or pause setter during play.',
  timing:'effectiveDurationMs is engine time, excluding countdown and cinematic freeze. simulationDurationMs includes cinematic steps. wallDurationMs includes capture overhead. Accelerated matches, not real-time recordings.',
  isolation:'Fresh nonpersistent contexts; no service workers; same-origin static GET/HEAD only; API and external requests blocked; only local Vite HMR WebSocket permitted.',
  scenarios:[],errors:[]};
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function replayHTML(result){
  const data={scenario:result.scenario,status:result.status,outcome:result.outcome,timing:result.timing,stats:result.stats,markers:result.markers,frames:result.frames};
  return [
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src \'none\'">',
    '<title>CPU fight evidence '+esc(result.scenario.name)+'</title>',
    '<style>body{margin:0;background:#121820;color:#eef2f8;font:16px system-ui}main{max-width:1100px;margin:24px auto;padding:0 18px}h1{font-size:24px}img{display:block;max-width:100%;max-height:70vh;margin:16px auto;background:#000}button,select{font:inherit;margin:4px;padding:7px}input{width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#202a36;padding:12px}a{color:#9dd4ff}p{line-height:1.5}</style>',
    '<main><h1>'+esc(result.scenario.name)+' / natural CPU match / '+esc(result.status)+'</h1>',
    '<p>Images from the live application canvas, not reconstructed graphics. Capture gaps are visible in the timestamps. This viewer uses no network, game runtime or third-party libraries.</p>',
    '<p><a href="report.json">Full report</a> / <a href="timeline.json">State and event timeline</a> / <a href="settlement.png">Native settlement screenshot</a></p>',
    '<div id="markers"></div><img id="frame" alt="Live arena evidence"><input id="seek" aria-label="Evidence frame" type="range" min="0" step="1">',
    '<button id="play">Play</button><select id="speed" aria-label="Replay speed"><option value="1">1x</option><option value="4">4x</option><option value="16" selected>16x</option><option value="64">64x</option></select>',
    '<p id="caption"></p><pre id="state"></pre><details><summary>Outcome, timing and movement/damage statistics</summary><pre id="summary"></pre></details>',
    '<script id="evidence" type="application/json">'+JSON.stringify(data).replaceAll('<',String.fromCharCode(92)+'u003c')+'</script>',
    '<script>const d=JSON.parse(document.getElementById("evidence").textContent),frames=d.frames,seek=document.getElementById("seek"),image=document.getElementById("frame"),play=document.getElementById("play");let index=0,timer=null;',
    'function stop(){clearTimeout(timer);timer=null;play.textContent="Play";}function show(i){index=Math.max(0,Math.min(frames.length-1,Number(i)));const f=frames[index];if(!f)return;seek.value=index;image.src=f.file;document.getElementById("caption").textContent=(index+1)+" / "+frames.length+" | simulation "+(f.elapsedMs/1000).toFixed(2)+"s | engine "+(f.timeMs/1000).toFixed(2)+"s | "+f.reason;document.getElementById("state").textContent=JSON.stringify(f.state,null,2);}',
    'function tick(){if(index>=frames.length-1){stop();return;}const wait=Math.max(20,(frames[index+1].elapsedMs-frames[index].elapsedMs)/Number(document.getElementById("speed").value));timer=setTimeout(()=>{show(index+1);tick();},wait);}',
    'seek.max=Math.max(0,frames.length-1);seek.oninput=()=>{stop();show(seek.value);};play.onclick=()=>{if(timer){stop();return;}if(index>=frames.length-1)show(0);play.textContent="Pause";tick();};document.getElementById("speed").onchange=()=>{if(timer){stop();play.textContent="Pause";tick();}};',
    'for(const [name,i] of Object.entries(d.markers||{})){const b=document.createElement("button");b.textContent=name;b.onclick=()=>{stop();show(i);};document.getElementById("markers").append(b);}document.getElementById("summary").textContent=JSON.stringify({scenario:d.scenario,status:d.status,outcome:d.outcome,timing:d.timing,stats:d.stats},null,2);show(0);</script></main></html>',
  ].join('\n');
}

async function installDriver(page){
  await page.evaluate(async()=>{
    const {ArenaEngine}=await import('/src/game/engine.ts');
    const {judgeCupGame}=await import('/src/tournament-battle.ts');
    const original=ArenaEngine.prototype.step;
    const d=window.__CPU_FIGHTS__={automaticStepsBlocked:0,steps:0,countdownSteps:0,playingSteps:0,
      timeline:[],lastImageMs:-Infinity,lastSampleMs:-Infinity,done:false};
    // Pausing clears buffered actions. Gate application calls instead of toggling paused.
    ArenaEngine.prototype.step=function(...args){
      if(this===window.__ARENA__?.engine){d.automaticStepsBlocked++;return;}
      return original.apply(this,args);
    };
    d.attach=expected=>{
      const e=window.__ARENA__.engine;
      if(!e||e.phase!=='countdown'||e.timeMs!==0||e.countdownMs!==3000||e.paused)throw Error('Expected pristine live countdown');
      if(JSON.stringify(e.config)!==JSON.stringify(expected))throw Error('Live configuration differs from makeCupConfig');
      if(e.stepMs!==window.__ARENA__.stepMs||e.stepMs!==1000/60||!e.config.ai.every(Boolean))throw Error('Expected native all-CPU fixed step');
      d.engine=e;d.config=structuredClone(e.config);d.initialHash=e.stateHash();d.initialState=e.exportState();
      d.sample=()=>({step:d.steps,elapsedMs:d.playingSteps*e.stepMs,timeMs:e.timeMs,phase:e.phase,
        countdownMs:e.countdownMs,winner:e.winner,winners:[...e.winners],winningTeam:e.winningTeam,
        fighters:e.fighters.map(f=>({id:f.id,character:f.character,form:f.form,team:f.team,
          x:f.x,y:f.y,vx:f.vx,vy:f.vy,grounded:f.grounded,platformId:f.platformId,
          damage:f.damage,stocks:f.stocks,kills:f.kills,deaths:f.deaths,state:f.state,action:f.action,aiTargetId:f.aiTargetId}))});
      d.initial=d.sample();d.startedWall=null;
      d.stats=e.fighters.map(f=>({id:f.id,character:f.character,form:f.form,team:f.team,
        observedDamageIncrease:0,peakDamage:0,minX:f.x,maxX:f.x,minY:f.y,maxY:f.y,
        travelExcludingRespawns:0,platformChanges:0}));
      d.timeline.push({...d.initial,events:[]});
    };
    d.advance=()=>{
      const e=d.engine;
      if(e!==window.__ARENA__.engine||e.paused||JSON.stringify(e.config)!==JSON.stringify(d.config))throw Error('Live engine/config changed or was paused');
      if(d.done)throw Error('Attempted step after settlement');
      const started=performance.now();let reason=null;
      for(let batch=0;batch<120&&performance.now()-started<32;batch++){
        const previous=d.sample();
        if(e.phase==='countdown')d.countdownSteps++;
        else if(e.phase==='playing')d.playingSteps++;
        else throw Error('Unexpected phase before native adjudication');
        // No controls are passed: the original engine chooses every action itself.
        original.call(e);d.steps++;
        const current=d.sample(),events=e.events.splice(0).map(event=>({...event}));
        for(const [i,f] of current.fighters.entries()){
          const old=previous.fighters[i],s=d.stats[i];
          if(![f.x,f.y,f.vx,f.vy,f.damage].every(Number.isFinite)||f.damage<0||!Number.isInteger(f.stocks)||f.stocks<0||f.stocks>old.stocks||f.deaths<old.deaths)throw Error('Invalid fighter progression');
          s.observedDamageIncrease+=Math.max(0,f.damage-old.damage);s.peakDamage=Math.max(s.peakDamage,f.damage);
          s.minX=Math.min(s.minX,f.x);s.maxX=Math.max(s.maxX,f.x);s.minY=Math.min(s.minY,f.y);s.maxY=Math.max(s.maxY,f.y);
          if(f.deaths===old.deaths&&f.stocks>0&&old.stocks>0)s.travelExcludingRespawns+=Math.hypot(f.x-old.x,f.y-old.y);
          if(f.platformId!==old.platformId)s.platformChanges++;
        }
        if(d.startedWall===null&&e.phase==='playing'){d.startedWall=performance.now();d.start=current;reason='start';}
        const outcome=judgeCupGame(e,0);
        if(outcome!==null){
          d.done=true;d.outcome=outcome;d.final=current;d.finalHash=e.stateHash();d.endedWall=performance.now();
          const sides=[0,1].map(side=>e.fighters.filter(f=>f.team===side));
          const stocks=sides.map(side=>side.reduce((sum,f)=>sum+Math.max(0,f.stocks),0));
          const damage=sides.map(side=>side.reduce((sum,f)=>sum+(f.stocks>0?f.damage:0),0));
          d.decision={outcome,stocks,survivingDamage:damage,enginePhase:e.phase,engineWinner:e.winner,
            engineWinners:[...e.winners],winningTeam:e.winningTeam,
            basis:stocks.every(n=>n===0)?'double-ko-tie':stocks.some(n=>n===0)?'stock-elimination':stocks[0]!==stocks[1]?'cup-time-limit-stocks':damage[0]!==damage[1]?'cup-time-limit-damage':'cup-time-limit-tie'};
          reason='end';
        }
        const elapsed=current.elapsedMs,keyEvent=events.find(event=>['death','superCast','hit'].includes(event.kind));
        if(!reason&&keyEvent&&elapsed-d.lastImageMs>=500)reason=keyEvent.kind;
        if(!reason&&elapsed-d.lastImageMs>=1000&&d.start)reason='progress';
        if(events.length||current.fighters.some((f,i)=>f.damage!==previous.fighters[i].damage||f.stocks!==previous.fighters[i].stocks)||elapsed-d.lastSampleMs>=250||reason){
          d.timeline.push({...current,events});d.lastSampleMs=elapsed;
        }
        if(d.steps*e.stepMs>600000)throw Error('Natural match exceeded ten minutes of simulated steps');
        if(reason){d.lastImageMs=elapsed;break;}
      }
      return {done:d.done,reason,state:d.sample()};
    };
  });
}

async function capture(page,result,reason){
  // The application's own scene paints the unchanged, gated live state.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const shot=await page.evaluate(reason=>{
    const api=window.__ARENA__,d=window.__CPU_FIGHTS__,e=api.engine;
    if(e!==d.engine)throw Error('Different live engine during capture');
    const canvas=document.querySelector('#game-mount canvas'),r=canvas?.getBoundingClientRect();
    if(!canvas||!r)throw Error('Missing live arena canvas');
    const style=getComputedStyle(canvas),diagnostics=api.performance();
    const visible=style.display!=='none'&&style.visibility==='visible'&&Number(style.opacity)>0&&r.width>400&&r.height>200;
    const fits=r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&document.documentElement.scrollWidth<=innerWidth+1;
    const unobstructed=[0.2,0.8].every(x=>[0.25,0.5].every(y=>document.elementFromPoint(r.left+r.width*x,r.top+r.height*y)===canvas));
    const copy=document.createElement('canvas');copy.width=Math.min(960,canvas.width);copy.height=Math.round(canvas.height*copy.width/canvas.width);
    copy.getContext('2d').drawImage(canvas,0,0,copy.width,copy.height);
    const probe=document.createElement('canvas');probe.width=32;probe.height=18;
    const context=probe.getContext('2d');context.drawImage(canvas,0,0,32,18);
    const pixels=context.getImageData(0,0,32,18).data,colors=new Set();
    for(let i=0;i<pixels.length;i+=4)colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4));
    return {state:d.sample(),reason,timeMs:e.timeMs,elapsedMs:d.playingSteps*e.stepMs,visible,fits,unobstructed,
      colorBins:colors.size,assets:api.assets(),diagnostics,
      canvas:{x:r.x,y:r.y,width:r.width,height:r.height,pixelWidth:canvas.width,pixelHeight:canvas.height},image:copy.toDataURL('image/jpeg',0.78)};
  },reason);
  const name=String(result.frames.length).padStart(4,'0')+'-'+Math.round(shot.elapsedMs)+'ms-'+reason+'.jpg';
  const bytes=Buffer.from(shot.image.split(',')[1],'base64');delete shot.image;
  const frame={file:name,sha256:sha256(bytes),bytes:bytes.length,capturedAt:new Date().toISOString(),...shot};
  await fs.writeFile(path.join(result.directory,name),bytes);result.frames.push(frame);
  assert.ok(shot.visible&&shot.fits,'Live canvas is hidden or clipped');
  assert.ok(reason==='end'||shot.unobstructed,'Live canvas is obscured before settlement');
  assert.ok(shot.colorBins>16,'Canvas is blank or still loading');
  assert.equal(shot.assets.pending,0,'Fighter assets still pending');
  assert.equal(shot.diagnostics.renderer,'direct-canvas');
  assert.equal(shot.diagnostics.cameraMode,'comfortable','Expected stable arena camera');
  assert.ok(Math.abs(shot.diagnostics.renderTime-shot.timeMs)<=1000/60+1,'Visible canvas is stale');
  assert.ok(shot.diagnostics.view.width>0&&shot.diagnostics.view.height>0,'Invalid arena camera');
  if(result.frames.length>1){
    const first=result.frames[0].canvas;
    for(const key of ['x','y','width','height','pixelWidth','pixelHeight'])assert.ok(Math.abs(first[key]-shot.canvas[key])<=1,'Arena geometry changed: '+key);
  }
  return frame;
}

async function runScenario(browser,scenario){
  const result={scenario,directory:path.join(directory,scenario.name),status:'running',startedAt:new Date().toISOString(),frames:[],errors:[],blockedRequests:[],networkFailures:[]};
  report.scenarios.push(result);await fs.mkdir(result.directory,{recursive:true});
  const context=await browser.newContext({viewport,deviceScaleFactor:1,serviceWorkers:'block',storageState:{cookies:[],origins:[]}});
  let page;
  try{
    await context.route('**/*',route=>{
      const request=route.request(),u=new URL(request.url());let pathname;
      try{pathname=decodeURIComponent(u.pathname);}catch{pathname='/api/invalid';}
      if(u.origin===origin&&!/^\/api(?:\/|$)/i.test(pathname)&&['GET','HEAD'].includes(request.method()))return route.continue();
      result.blockedRequests.push({url:u.href,method:request.method()});return route.abort('blockedbyclient');
    });
    await context.routeWebSocket('**/*',socket=>{
      const u=new URL(socket.url());
      if(u.protocol!=='ws:'||u.host!=='127.0.0.1:5173'||u.pathname!=='/'){
        result.blockedRequests.push({url:u.href,method:'WebSocket'});socket.close();return;
      }
      const server=socket.connectToServer();
      server.onMessage(message=>{
        let type;try{type=JSON.parse(String(message)).type;}catch{}
        if(type==='update'||type==='full-reload')result.errors.push({kind:'source-changed',message:'Vite source changed during capture'});
        else socket.send(message);
      });
    });
    page=await context.newPage();
    page.on('pageerror',error=>result.errors.push({kind:'pageerror',message:error.message}));
    page.on('console',message=>{if(message.type()==='error')result.errors.push({kind:'console',message:message.text()});});
    page.on('requestfailed',request=>result.networkFailures.push({url:request.url(),error:request.failure()?.errorText}));
    page.on('response',response=>{if(response.status()>=400)result.errors.push({kind:'http',url:response.url(),status:response.status()});});
    await page.goto(url,{waitUntil:'domcontentloaded'});await page.locator('[data-action="tournament"]').click();
    const command=(name,value)=>page.locator('[data-cup="'+name+'"]'+(value===undefined?'':'[data-value="'+value+'"]')+':visible').first();
    await command('format',scenario.format).click();await command('watch').click();await command('level',scenario.level).click();
    result.fixture=await page.evaluate(async scenario=>{
      const {createCup,cupSideName}=await import('/src/tournament.ts');
      const {makeCupConfig}=await import('/src/tournament-battle.ts');
      const cup=createCup(scenario.seed,scenario.level,null,scenario.format),match=cup.matches[0],original=crypto.getRandomValues;
      crypto.getRandomValues=function(array){
        if(array instanceof Uint32Array&&array.length===1){array[0]=scenario.seed;crypto.getRandomValues=original;return array;}
        return original.call(crypto,array);
      };
      return {config:makeCupConfig(cup,match,0),seats:match.seats,sideNames:match.seats.map(id=>cupSideName(cup,id))};
    },scenario);
    await command('draw').click();
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('glorton-form-cup-v1')));
    assert.equal(saved.seed,scenario.seed);assert.equal(saved.level,scenario.level);assert.equal(saved.player,null);
    assert.equal(saved.format,scenario.format);assert.ok(saved.games.every(games=>games.length===0));
    await installDriver(page);await command('match',0).click();await page.waitForFunction(()=>!!window.__ARENA__?.engine);
    result.initial=await page.evaluate(expected=>{
      const d=window.__CPU_FIGHTS__;d.attach(expected);return {config:d.config,state:d.initial,hash:d.initialHash};
    },result.fixture.config);
    assert.deepEqual(result.initial.config.ai,scenario.format==='solo'?[true,true]:[true,true,true,true]);
    assert.deepEqual(result.initial.config.teams,scenario.format==='solo'?[0,1]:[0,0,1,1]);
    assert.equal(await page.locator('.fighter-hud:not(.vacant)').count(),result.initial.config.characters.length);
    await page.waitForFunction(()=>{
      const api=window.__ARENA__,canvas=document.querySelector('#game-mount canvas');
      if(!canvas||api.assets().pending!==0||api.performance()?.paintedFrames<3)return false;
      const probe=document.createElement('canvas');probe.width=32;probe.height=18;
      const c=probe.getContext('2d');c.drawImage(canvas,0,0,32,18);
      const pixels=c.getImageData(0,0,32,18).data,colors=new Set();
      for(let i=0;i<pixels.length;i+=4)colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4));
      return colors.size>16;
    },null,{timeout:30000});
    await capture(page,result,'countdown');
    const deadline=Date.now()+240000;
    while(true){
      assert.ok(Date.now()<deadline,'Wall-clock match deadline exceeded');assert.deepEqual(result.errors,[],'Browser/runtime error during fight');
      const update=await page.evaluate(()=>window.__CPU_FIGHTS__.advance());
      if(update.reason){
        await capture(page,result,update.reason);
        if(update.reason==='start')await page.screenshot({path:path.join(result.directory,'opening.png'),fullPage:true});
      }
      if(update.done)break;
    }
    await page.locator('[data-cup="next"]:visible').waitFor({timeout:10000});
    await page.screenshot({path:path.join(result.directory,'settlement.png'),fullPage:true});
    const final=await page.evaluate(()=>{
      const d=window.__CPU_FIGHTS__,e=window.__ARENA__.engine;
      return {sameEngine:e===d.engine,config:e.config,decision:d.decision,state:d.final,finalHash:d.finalHash,
        stats:d.stats,steps:d.steps,automaticStepsBlocked:d.automaticStepsBlocked,countdownSteps:d.countdownSteps,
        playingSteps:d.playingSteps,initialState:d.initialState,wallDurationMs:d.endedWall-d.startedWall,timeline:d.timeline,
        saved:JSON.parse(localStorage.getItem('glorton-form-cup-v1')),settlementText:document.querySelector('#modal-root')?.innerText};
    });
    const timeline=final.timeline;delete final.timeline;
    result.outcome=final.decision;result.final=final;result.stats=final.stats;
    result.timing={startEngineMs:result.initial.state.timeMs,endEngineMs:final.state.timeMs,effectiveDurationMs:final.state.timeMs,
      simulationDurationMs:final.playingSteps*1000/60,cinematicFreezeMs:Math.max(0,final.playingSteps*1000/60-final.state.timeMs),
      countdownDurationMs:final.countdownSteps*1000/60,wallDurationMs:final.wallDurationMs};
    await fs.writeFile(path.join(result.directory,'timeline.json'),JSON.stringify(timeline));
    assert.ok(final.sameEngine,'Application replaced the live engine');assert.deepEqual(final.config,result.initial.config,'Match configuration changed');
    assert.ok(final.automaticStepsBlocked>0,'Application step gate was not exercised');assert.ok(result.timing.effectiveDurationMs>0,'No effective fight time recorded');
    assert.ok(final.stats.some(f=>f.observedDamageIncrease>0),'No natural damage observed');assert.ok(final.stats.every(f=>f.travelExcludingRespawns>0),'A CPU never moved');
    const outcome=final.decision.outcome;
    if(outcome==='tie')assert.equal(final.saved.games[0].length,0);
    else{
      assert.deepEqual(final.saved.games[0],[result.fixture.seats[outcome]],'Native settlement disagrees with observed winner');
      assert.ok(final.settlementText.includes(result.fixture.sideNames[outcome]),'Native result does not name the winning side');
    }
    assert.ok(final.saved.games.slice(1).every(games=>games.length===0),'An unrelated match ran');
    const start=result.frames.findIndex(frame=>frame.reason==='start'),end=result.frames.length-1;
    const candidates=result.frames.map((frame,index)=>({frame,index})).filter(x=>x.index>start&&x.index<end);
    const middle=candidates.sort((a,b)=>Math.abs(a.frame.elapsedMs-result.frames[end].elapsedMs/2)-Math.abs(b.frame.elapsedMs-result.frames[end].elapsedMs/2))[0];
    assert.ok(start>=0&&middle&&result.frames[end].reason==='end','Missing start, middle or end evidence');
    result.markers={start,middle:middle.index,end};
    for(const [label,index] of Object.entries(result.markers))await fs.copyFile(path.join(result.directory,result.frames[index].file),path.join(result.directory,label+'.jpg'));
    result.damageMeasurement='observedDamageIncrease sums positive per-step damage deltas; same-step respawn can hide lethal damage. peakDamage and timeline show observed percentages, not an invented exact damage total.';
    assert.deepEqual(result.errors,[],'Browser errors');assert.deepEqual(result.networkFailures,[],'Unexpected failed network requests');result.status='passed';
  }catch(error){
    result.status='failed';result.failure={message:error.message,stack:error.stack};
    if(page){
      await page.screenshot({path:path.join(result.directory,'failure.png'),fullPage:true,timeout:5000}).catch(()=>{});
      const partial=await page.evaluate(()=>{const d=window.__CPU_FIGHTS__;return d?.sample?{state:d.sample(),timeline:d.timeline,stats:d.stats}:null;}).catch(()=>null);
      if(partial){result.partial={state:partial.state,stats:partial.stats};await fs.writeFile(path.join(result.directory,'timeline.json'),JSON.stringify(partial.timeline));}
    }
  }finally{
    await context.close();result.finishedAt=new Date().toISOString();
    await fs.writeFile(path.join(result.directory,'report.json'),JSON.stringify(result,null,2));await fs.writeFile(path.join(result.directory,'replay.html'),replayHTML(result));
    console.log(JSON.stringify({scenario:scenario.name,status:result.status,outcome:result.outcome,timing:result.timing,frames:result.frames.length,directory:result.directory,failure:result.failure?.message}));
  }
}

await fs.mkdir(directory,{recursive:true});let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER||undefined,
    args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
  for(const scenario of scenarios)await runScenario(browser,scenario);
  report.status=report.scenarios.length===scenarios.length&&report.scenarios.every(s=>s.status==='passed')?'passed':'failed';
}catch(error){report.status='failed';report.errors.push({message:error.message,stack:error.stack});}
finally{
  if(browser)await browser.close();report.finishedAt=new Date().toISOString();
  await fs.writeFile(path.join(directory,'report.json'),JSON.stringify(report,null,2));
  const links=report.scenarios.map(result=>'<li><a href="'+esc(runId+'/'+result.scenario.name+'/replay.html')+'">'+esc(result.scenario.name)+' - '+esc(result.status)+'</a></li>').join('');
  await fs.writeFile(path.join(output,'index.html'),'<!doctype html><meta charset="utf-8"><title>CPU fight evidence</title><h1>CPU fight evidence / '+esc(report.status)+'</h1><p>'+esc(runId)+'</p><ul>'+links+'</ul><a href="'+esc(runId)+'/report.json">Complete report</a>');
  await fs.writeFile(path.join(output,'latest.json'),JSON.stringify({runId,status:report.status,report:runId+'/report.json'},null,2));
}
assert.equal(report.status,'passed','CPU fight verification failed; see '+path.join(directory,'report.json'));
