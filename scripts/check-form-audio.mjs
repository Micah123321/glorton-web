import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

assert.equal(process.env.ARENA_FORM_AUDIO_ISOLATED,'1','Use the isolated shell runner');
assert.equal(process.cwd(),'/work');
assert.equal(process.env.HOME,'/tmp/home');
assert.notEqual(await fs.readlink('/proc/self/ns/net'),process.env.HOST_NET_NS);
const mode=process.argv[2]; assert.ok(['all','b'].includes(mode));
const roster=[['strawberry','aurora','thorn_queen'],['peach','rocket_rider','demolition'],['trash','recycler','scrap_fortress'],['coffee','cold_brew','double_espresso'],['default','storm_core','magnetic_core'],['aubergine','shadow_ronin','sword_master']];
const cases=[1,...(mode==='all'?[2,0]:[])].flatMap(i=>roster.map(row=>[row[0],i?row[i]:'classic']));
const origin='http://127.0.0.1:5173';
const report={mode,origin,cases:[],errors:[],status:'failed',humanListening:false,method:'Trusted keys, live engine, synthetic placement, skill-branch and post-master analyser PCM peaks. Looping sources disconnected after unlock. No speaker or listening test.'};
let browser,server;

// Disconnect only looping sources, including loops started by resume or scene changes.
function initProbe(){
  const loops=new Set(),start=AudioBufferSourceNode.prototype.start;
  const p=window.probe={quiet:false,loops:0,keys:[],controls:[],samples:[],quietLoops(){this.quiet=true;for(const node of loops)node.disconnect();loops.clear();}};
  AudioBufferSourceNode.prototype.start=function(...args){const result=start.apply(this,args);if(this.loop){p.loops++;if(p.quiet)this.disconnect();else loops.add(this);}return result;};
  window.addEventListener('keydown',e=>{if(e.isTrusted)p.keys.push(e.code);},true);
}
async function armProbe(){
  const {AudioBus}=await import('/src/audio.ts');
  const p=window.probe,play=AudioBus.prototype.playSkillCues,connect=GainNode.prototype.connect;
  p.quietLoops();
  // Tap real voice envelopes into an analyser with no output. Never inject a cue or call a synth.
  GainNode.prototype.connect=function(...args){const result=connect.apply(this,args);if(p.inSkill){if(!p.tap){p.tap=this.context.createAnalyser();p.tap.fftSize=4096;p.pcm=new Float32Array(p.tap.fftSize);}connect.call(this,p.tap);}return result;};
  AudioBus.prototype.playSkillCues=function(cues){const target=p.target;
    p.inSkill=target && cues.length>0 && cues.every(c=>c.character===target.character&&c.form===target.form&&c.channel===target.channel&&c.owner===target.owner);
    try{return play.call(this,cues);}finally{p.inSkill=false;}
  };
  setInterval(()=>{if(!p.recording)return;const d=window.__ARENA__.audio();let branch=0;if(p.tap){p.tap.getFloatTimeDomainData(p.pcm);for(const v of p.pcm)branch=Math.max(branch,Math.abs(v));}p.samples.push({ms:performance.now(),master:d.peak,branch});},12);
}
async function enter(page,character,form){
  const click=s=>page.locator(s).click();
  await click('[data-action="form-trial"]');await click('[data-character="'+character+'"]');
  await click('[data-form="'+form+'"]');await click('[data-action="trial-start"]');
  await ready(page,form);
}
async function ready(page,form){
  await page.waitForFunction(f=>{const e=window.__ARENA__?.engine;return e&&e!==window.probe.old&&e.phase==='playing'&&e.fighters[0].form===f&&!e.paused;},form);
  await page.evaluate(()=>{const e=window.__ARENA__.engine,p=window.probe,step=e.step;
    // Only position the actors. The real game clock, keyboard sampling, and resolver keep running.
    const platform=e.platforms.find(x=>x.id==='upper');if(!platform)throw Error('Missing upper platform');
    e.fighters.forEach((f,i)=>Object.assign(f,{x:platform.x+60+i*60,y:platform.y,vx:0,vy:0,facing:i?-1:1,grounded:true,platformId:platform.id,spawnMs:0,invulnerableMs:0}));
    e.step=function(controls){const c=controls[0],ret=step.apply(this,arguments);if(c.specialPressed||c.punchPressed){const f=e.fighters[0];p.controls.push({ms:e.timeMs,q:!!c.downModifier,r:!!c.superPressed,j:!!c.punchPressed,action:f.action,down:f.formState?.down?.phase});}return ret;};
  });
}
async function begin(page,character,form,channel){return page.evaluate(({character,form,channel})=>{const p=window.probe;p.target={character,form,channel,owner:window.__ARENA__.engine.fighters[0].id};p.controls=[];p.keys=[];p.samples=[];p.recording=true;return window.__ARENA__.audio();},{character,form,channel});}
async function collect(page){return page.evaluate(()=>{const p=window.probe;p.recording=false;return {audio:window.__ARENA__.audio(),keys:p.keys,controls:p.controls,samples:p.samples,loopsDisconnected:p.loops};});}
async function skill(page,row,key){
  const channel=key==='KeyQ'?'down':'ultimate',before=await begin(page,row.character,row.form,channel);
  const evidence=row[key]={before};
  await page.keyboard.press(key,{delay:55});
  try{await page.waitForFunction(({count,key})=>{const p=window.probe,d=window.__ARENA__.audio(),t=p.target;
    return p.keys.includes(key)&&p.controls.some(c=>key==='KeyQ'?c.q&&!c.r:c.r)&&d.skillPlayed>count&&d.recentSkills.some(c=>c.character===t.character&&c.form===t.form&&c.channel===t.channel&&c.owner===t.owner&&c.voices>0)&&p.samples.some(x=>x.branch>.0005&&x.master>.0005);
  },{count:before.skillPlayed,key},{timeout:10000});}finally{Object.assign(evidence,await collect(page));}
  assert.equal(evidence.audio.state,'running');assert.equal(evidence.audio.muted,false);assert.deepEqual(evidence.audio.errors,[]);assert.ok(evidence.loopsDisconnected>0);
}
async function silence(page,row,key,kind){
  const before=await begin(page,row.character,row.form,'down');await page.keyboard.press(key,{delay:55});
  await page.waitForFunction(()=>window.probe.samples.length>=18);
  const after=await collect(page);row[kind]={before,...after};
  assert.ok(after.keys.includes(key));assert.equal(after.audio.skillPlayed,before.skillPlayed);assert.equal(after.audio.activeEffects,0);assert.equal(after.audio.played,before.played);assert.ok(after.samples.every(s=>s.master<.0001&&s.branch<.0001));
  if(kind==='muted')assert.ok(after.audio.muted&&after.controls.some(c=>c.q&&(c.action==='downSpecial'||c.down==='windup')),'Muted Q must actually cast');
  else assert.ok(after.audio.paused&&!after.controls.length);
}
async function restart(page,form){
  await page.evaluate(()=>{window.probe.old=window.__ARENA__.engine;});
  await page.locator('[data-action="restart"]').click();await ready(page,form);
}
async function controls(page,row){
  for(const [name,key] of [['click',null],['punch','KeyJ']]){
    const before=await begin(page,row.character,row.form,'down');
    if(key)await page.keyboard.press(key,{delay:50});else await page.locator('[data-action="trial-cooldown"]').click();
    await page.waitForFunction(()=>window.probe.samples.length>=18);
    const after=await collect(page);row[name]={before,...after};
    assert.ok(after.audio.played>before.played && after.samples.some(s=>s.master>.0005),name+' control was silent');assert.equal(after.audio.skillPlayed,before.skillPlayed);assert.ok(after.samples.every(s=>s.branch<.0001));if(key)assert.ok(after.controls.some(c=>c.j));
  }
  await page.waitForFunction(()=>window.__ARENA__.engine.fighters[0].action==='none');
}
async function scenario(character,form,index){
  const row={character,form,status:'failed',errors:[]};report.cases.push(row);
  const ctx=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',storageState:{cookies:[],origins:[]}});
  try{
    await ctx.addInitScript(initProbe);
    await ctx.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===origin&&['GET','HEAD'].includes(route.request().method())){if(u.pathname.startsWith('/api/'))return route.fulfill({json:{entries:[],total:0}});return route.continue();}row.errors.push('Blocked request '+u.href);return route.abort();});
    await ctx.routeWebSocket('**/*',ws=>{const u=new URL(ws.url());if(u.origin==='ws://127.0.0.1:5173'&&u.pathname==='/'){ws.connectToServer();return;}row.errors.push('Unexpected WebSocket '+ws.url());ws.close();});
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    page.on('pageerror',e=>row.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')row.errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)row.errors.push(r.status()+' '+r.url());});
    await page.goto(origin);await enter(page,character,form);
    await page.waitForFunction(()=>{const d=window.__ARENA__.audio();return d.state==='running'&&d.musicPlaying&&d.ambiencePlaying;});
    await page.evaluate(armProbe);await page.waitForFunction(()=>{const d=window.__ARENA__.audio();return !d.activeEffects&&d.peak<.0001;});
    if(!index)await controls(page,row);
    await skill(page,row,'KeyQ');await page.keyboard.press('KeyP');
    await page.waitForFunction(()=>{const d=window.__ARENA__.audio();return d.paused&&!d.activeEffects&&d.peak<.0001;});
    if(!index){await page.waitForFunction(()=>{const p=window.probe;if(!p.tap)return true;p.tap.getFloatTimeDomainData(p.pcm);return p.pcm.every(v=>Math.abs(v)<.0001);});await silence(page,row,'KeyQ','paused');}
    const count=await page.evaluate(()=>window.__ARENA__.audio().skillPlayed);await restart(page,form);
    assert.equal(await page.evaluate(()=>window.__ARENA__.audio().skillPlayed),count,'Old skill replayed on restart');
    await skill(page,row,'KeyR');
    if(!index){await page.keyboard.press('KeyP');await page.locator('[data-action="home"]').click();await page.locator('[data-action="sound"]').click();await enter(page,character,form);
      await page.waitForFunction(()=>{const d=window.__ARENA__.audio();return d.muted&&d.peak<.0001&&!d.activeEffects;});await silence(page,row,'KeyQ','muted');}
    assert.deepEqual(row.errors,[]);row.status='passed';
  }catch(e){row.failure=String(e.stack??e);}finally{await ctx.close();console.log(character,form,row.status,row.failure?.split('\n')[0]??'');}
}
try{
  const {createServer}=await import('vite'),{chromium}=await import('@playwright/test');
  server=await createServer({configFile:false,cacheDir:'/work/.vite-cache',envFile:false,server:{host:'127.0.0.1',port:5173,strictPort:true,watch:null}});await server.listen();
  browser=await chromium.launch({executablePath:process.env.ARENA_BROWSER,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync']});
  for(const [i,[character,form]] of cases.entries())await scenario(character,form,i);
  assert.equal(report.cases.filter(r=>r.status==='passed').length,cases.length);report.status='passed';
}catch(e){report.errors.push(String(e.stack??e));}finally{await browser?.close();await server?.close();await fs.writeFile('artifacts/report.json',JSON.stringify(report,null,2));}
assert.equal(report.status,'passed','See artifacts/report.json');
