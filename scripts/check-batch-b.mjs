import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

// Local UI checks use fresh synthetic contexts; logic/build stay behind OS isolation.
const local=process.argv[2]==='--local-ronin';
if(!local){assert.equal(process.env.ARENA_BATCH_B_ISOLATED,'1','Use scripts/run-batch-b-isolated.sh');assert.equal(process.cwd(),'/work');}
const mode=local?undefined:process.argv[2],out=path.resolve(local?'artifacts/ronin-local/'+new Date().toISOString().replaceAll(':','-'):'artifacts/batch-b');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function filesIn(root){
  const entries=await fs.readdir(root,{withFileTypes:true});
  return (await Promise.all(entries.map(async e=>{
    assert.ok(!e.isSymbolicLink(),'No input symlinks: '+path.join(root,e.name));
    return e.isDirectory()?filesIn(path.join(root,e.name)):[path.join(root,e.name)];
  }))).flat().sort();
}
if(mode==='--logic'){
  const files=(await Promise.all(['src','worker','scripts'].map(filesIn))).flat().filter(f=>/\.test\.(?:ts|mjs)$/.test(f));
  assert.ok(files.length>0);await fs.writeFile('artifacts/logic-files.json',JSON.stringify(files,null,2));
  const result=spawnSync(process.execPath,['--import','tsx','--test',...files],{stdio:'inherit',env:process.env});
  if(result.error)throw result.error;process.exit(result.status??1);
}
if(mode==='--manifest'){
  const roots=['src','worker','scripts','public','migrations','tests'];
  const inputs=[...(await Promise.all(roots.map(filesIn))).flat(),'index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','wrangler.jsonc'];
  const files={};for(const file of inputs.sort())files[file]=sha256(await fs.readFile(file));
  await fs.writeFile('artifacts/source-manifest.json',JSON.stringify({schemaVersion:1,files},null,2));process.exit(0);
}
if(mode==='--receipt'){
  const stages={};for(const file of await fs.readdir('artifacts/stages'))stages[file.replace(/\.status$/,'')]=Number((await fs.readFile(path.join('artifacts/stages',file),'utf8')).trim());
  const full=process.env.ARENA_BATCH_B_MODE==='all',logicOnly=process.env.ARENA_BATCH_B_MODE==='logic';
  const required=full?['manifest','logic','typecheck','build','readiness','browser']:logicOnly?['manifest','logic','typecheck']:['manifest','focus'];
  const status=required.every(name=>stages[name]===0)?'passed':'failed';
  let browser=null;try{browser=JSON.parse(await fs.readFile(path.join(out,'report.json'),'utf8'));}catch{}
  const receipt={schemaVersion:1,mode:full?'all':logicOnly?'logic':'focus',status,fullAcceptance:full&&status==='passed',stages,browserStatus:browser?.status??'not-run',finishedAt:new Date().toISOString(),
    isolation:{cwd:'/work',network:'bwrap --unshare-all; only private loopback',source:'one copied workspace; runtime/dependencies read-only',storage:'temporary workspace and HOME; synthetic browser state and API GET responses only',desktop:false,production:false},
    boundaries:['Browser skill captures use synthetic placement and explicit native engine steps, not natural fight recordings.','Build and browser-dev rendering are separate stages; browser imports real source from the same immutable input copy.','Worker logic tests use in-memory/synthetic stores; this check does not claim deployed Worker or production WebSocket verification.','Visual screenshots require human review; automated checks cover dimensions, overflow, canvas pixels, renderer identity and errors.']};
  await fs.writeFile('artifacts/receipt.json',JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));process.exit(status==='passed'?0:1);
}
assert.equal(mode,undefined,'Unexpected argument');
const {chromium}=await import('@playwright/test');
const url='http://127.0.0.1:5173/',origin=new URL(url).origin;
const allCases=[['strawberry','aurora'],['peach','rocket_rider'],['trash','recycler'],['coffee','cold_brew'],['default','storm_core'],['aubergine','shadow_ronin']];
const cases=local?allCases.filter(([,form])=>form==='shadow_ronin'):allCases;
const viewports=[{name:'desktop',width:1440,height:1000,mobile:false},{name:'phone',width:390,height:844,mobile:true},{name:'phone-landscape',width:844,height:390,mobile:true}];
const report={schemaVersion:1,url,startedAt:new Date().toISOString(),status:'running',protocol:null,snapshot:null,scenarios:[],errors:[],
  method:'All 18 original viewport/form cases retained. Trusted Playwright keyboard Q/R or touch taps pass through the application InputBuffer/TouchControls and sampleControls. Gated native engine steps replay the sampled controls from synthetic placements on the authored upper platform. Form-specific damage, displacement, entity state and final followups are required; screenshots use the unchanged application ArenaScene.',
  network:'Fresh contexts; service workers blocked; same-origin GET/HEAD static files and Vite HMR only; GET API requests fulfilled with synthetic empty rows. All other requests fail the check.'};
await fs.mkdir(out,{recursive:true});
let browser;
async function capture(page,result,label){
  if(label.startsWith('ronin-hit-'))await page.waitForFunction(()=>window.__ARENA__.engine.fighters.every(f=>document.getElementById('damage-'+f.id)?.textContent===Math.floor(f.damage)+'%'));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const metrics=await page.evaluate(label=>{
    const canvas=document.querySelector('#game-mount canvas'),r=canvas?.getBoundingClientRect(),api=window.__ARENA__;
    const base={overflow:document.documentElement.scrollWidth>innerWidth+2,bodyText:document.body.innerText.length,viewport:{width:innerWidth,height:innerHeight}};
    if(label==='selection')return base;
    if(!canvas||!r)throw Error('Missing application arena canvas');
    const p=document.createElement('canvas');p.width=64;p.height=36;const c=p.getContext('2d');c.drawImage(canvas,0,0,64,36);
    const pixels=c.getImageData(0,0,64,36).data,colors=new Set();let opaque=0;
    for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]>0)opaque++;colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4));}
    const style=getComputedStyle(canvas),driver=window.__BATCH_B__;
    return {...base,canvas:{x:r.x,y:r.y,width:r.width,height:r.height,pixelWidth:canvas.width,pixelHeight:canvas.height},
      visible:style.display!=='none'&&style.visibility==='visible'&&Number(style.opacity)>0&&r.width>=200&&r.height>=100,
      inside:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,
      centerVisible:document.elementFromPoint(r.left+r.width*.5,r.top+r.height*.5)===canvas,
      colorBins:colors.size,opaque,diagnostics:api.performance(),sameEngine:driver.engine===api.engine,blockedSteps:driver.blockedSteps,
      snapshotHash:driver.hash(),snapshotVersion:api.engine.exportState().version};
  },label);
  const file=label+'.png',bytes=await page.screenshot({path:path.join(result.directory,file),fullPage:true,animations:'disabled'});
  const frame={label,file,sha256:sha256(bytes),bytes:bytes.length,metrics,active:label==='selection'?undefined:result.active};result.frames.push(frame);
  assert.ok(metrics.bodyText>20,'Empty screen');assert.equal(metrics.overflow,false,'Horizontal overflow');
  if(label!=='selection'){
    assert.ok(metrics.visible&&metrics.inside&&metrics.centerVisible,'Canvas hidden, clipped or covered');
    assert.ok(metrics.colorBins>18&&metrics.opaque===64*36,'Blank arena pixels');assert.equal(metrics.sameEngine,true);
    assert.equal(metrics.snapshotVersion,result.snapshotVersion);assert.equal(metrics.diagnostics.renderer,'direct-canvas');assert.ok(metrics.diagnostics.paintedFrames>0);
    assert.ok(metrics.blockedSteps>0,'Automatic engine gate was never exercised');
    assert.equal(metrics.snapshotHash,result.active.hash,'Capture advanced the active skill state');
  }
}
async function installDriver(page,form){
  return page.evaluate(async form=>{
    const {idleInput}=await import('/src/game/model.ts');
    const {ONLINE_VERSION}=await import('/src/online-protocol.ts');
    const {B1_TUNING}=await import('/src/game/batch-b1-tuning.ts');
    const {B2_TUNING}=await import('/src/game/batch-b2-tuning.ts');
    const {platformsAt}=await import('/src/game/stage.ts');
    const {bodySweep,visible}=await import('/src/game/deployables.ts');
    if(!ONLINE_VERSION)throw Error('Missing runtime protocol');
    const e=window.__ARENA__.engine,nativeStep=e.step.bind(e),d=window.__BATCH_B__={engine:e,blockedSteps:0,casts:new Map(),timeline:[],inputs:[],events:[],pending:[],checkpoints:[],hash:()=>e.stateHash()};
    // The application still samples its own InputBuffer / TouchControls. Only its engine clock is gated.
    e.step=controls=>{d.blockedSteps++;d.latest=structuredClone(controls);if(controls[0]?.specialPressed)d.pending.push(d.latest);};
    for(const type of ['keydown','keyup','pointerdown','pointerup'])document.addEventListener(type,event=>{const button=event.target instanceof Element?event.target.closest('[data-touch-action]'):null;if(type.startsWith('key')||button)d.events.push({type,trusted:event.isTrusted,code:event.code,action:button?.getAttribute('data-touch-action'),pointerType:event.pointerType});},true);
    d.sample=()=>({timeMs:e.timeMs,hash:e.stateHash(),down:structuredClone(e.fighters[0].formState?.down??null),ultimate:structuredClone(e.fighters[0].formState?.ultimate??null),casts:structuredClone([...d.casts.values()]),entities:structuredClone(e.formEntities),effects:structuredClone(e.effects),fighters:e.fighters.map(f=>({id:f.id,x:f.x,y:f.y,vx:f.vx,vy:f.vy,damage:f.damage,hitstopMs:f.hitstopMs,state:f.state,action:f.action,form:f.form,formState:structuredClone(f.formState)}))});
    // Retain real cast objects: terminal hits mutate them before runtime cleanup removes them.
    d.step=(controls=e.fighters.map(()=>idleInput()))=>{for(const c of e.formCasts)d.casts.set(c.id,c);nativeStep(controls);for(const c of e.formCasts)d.casts.set(c.id,c);d.timeline.push(d.sample());};
    d.setup=channel=>{
      window.__ARENA__.input.reset();d.pending=[];d.casts.clear();e.resetTutorial();e.phase='playing';e.countdownMs=0;e.timeMs=1000;e.config.ai=e.fighters.map(()=>false);e.platforms=platformsAt(e.timeMs,e.config.stage);
      const p=e.platforms.find(p=>p.id==='upper');if(!p)throw Error('No upper platform in form lab');
      const distance=channel==='far'?0:channel==='down'?({rocket_rider:45,shadow_ronin:155,cold_brew:125}[form]??180):({rocket_rider:265,shadow_ronin:0,recycler:95}[form]??115);
      e.fighters.forEach((f,i)=>Object.assign(f,{x:p.x+70+i*distance,y:p.y,vx:0,vy:0,grounded:true,platformId:p.id,action:'none',state:'idle',spawnMs:0,invulnerableMs:0,stunMs:0,hitstopMs:0,downSpecialCooldownMs:0,superSpecialCooldownMs:0,facing:i?-1:1,damage:0}));
      if(channel==='far'||channel==='ultimate'&&form==='shadow_ronin'){
        const roof=e.platforms.find(p=>p.id==='roof');Object.assign(e.fighters[1],{x:roof.x+roof.width-12,y:roof.y,platformId:roof.id});
      }
      if(e.fighters[0].form!==form)throw Error('UI selected a different form');
      const [f,v]=e.fighters;d.placement={channel,platform:structuredClone(p),distance,bodySweep:bodySweep(e.platforms,f,200,0),lineOfSight:visible(e.platforms,f.x,f.y-20,v.x,v.y-20),fighters:d.sample().fighters};
      if(d.placement.bodySweep<.999||(!['far','ultimate'].includes(channel)&&!d.placement.lineOfSight))throw Error('Invalid skill placement: '+JSON.stringify(d.placement));
      d.start=d.timeline.length;d.initial=e.exportState();d.timeline.push({...d.sample(),placement:d.placement});return {initial:d.initial,protocol:ONLINE_VERSION,placement:d.placement,tuning:{B1_TUNING,B2_TUNING}};
    };
    d.consume=channel=>{
      const controls=d.pending.shift();if(!controls)throw Error('No application-sampled real input');
      const c=controls[0];if(!c.specialPressed||!!c.superPressed!==(channel==='ultimate')||channel==='down'&&!c.downModifier)throw Error('Wrong application input: '+JSON.stringify(c));
      const key=channel==='ultimate'?'KeyR':'KeyQ',action=channel==='ultimate'?'superSpecial':'downSpecial';
      const event=d.events.findLast(x=>x.type==='keydown'&&x.code===key||x.type==='pointerdown'&&x.action===action);if(!event?.trusted)throw Error('No matching trusted skill press');
      d.inputs.push({channel,controls:structuredClone(controls),event,atMs:e.timeMs});d.step(controls);return d.sample();
    };
    d.live=kind=>e.formEntities.find(x=>x.owner===e.fighters[0].id&&x.kind===kind&&x.phase!=='spent');
    d.hit=(part,source)=>[...d.casts.values(),...e.formCasts].some(c=>c.owner===e.fighters[0].id&&(!source||c.source===source)&&(c.parts[part]??[]).includes(e.fighters[1].id))&&e.fighters[1].damage>0;
    d.until=(name,limit=220)=>{
      const [f,v]=e.fighters,base=d.placement.fighters[0],recent=()=>d.timeline.slice(d.start);
      const check=()=>{
        const u=f.formState?.ultimate,s=f.formState?.down,b=d.live('beacon'),ice=d.live('iceberg'),mirror=d.live('mirror');
        switch(name){
          case 'down':
            if(form==='aurora')return mirror?.hp>0&&s?.phase==='ready';
            if(form==='rocket_rider'){
              if(!d.hit('rocketRecoil','downSpecial'))return false;
              const frames=recent().map(t=>t.fighters[0]);let motion=0;
              for(let n=1;n<frames.length;n++)if(frames[n].x<frames[n-1].x-.1&&frames[n].y<frames[n-1].y-.1)motion++;
              return motion>=2&&f.x<base.x-50&&f.y<base.y-30;
            }
            if(form==='recycler')return d.live('turret')?.phase==='ready'&&v.damage>=B2_TUNING.recycler.shotDamage;
            if(form==='cold_brew')return v.damage>0&&d.live('iceZone')?.b2Mode==='zone'&&!!v.formState?.b2Chill?.[f.id];
            if(form==='storm_core')return b?.beaconControlled&&s?.phase==='stance'&&f.action==='downSpecial';
            return s?.phase==='stance'&&f.action==='downSpecial';
          case 'ronin-thrust':return d.hit('roninThrust','downSpecial')&&Math.abs(Math.abs(f.x-base.x)-B1_TUNING.shadow.thrustRange)<1;
          case 'turret-burst':return d.live('turret')?.b2Overheated;
          case 'free':return f.action==='none'&&f.hitstopMs<=0&&f.stunMs<=0;
          case 'warp':return !b&&Math.hypot(f.x-d.fixed.x,f.y-20-d.fixed.y)<25&&Math.abs(f.x-base.x)>15;
          case 'cloud-spawn':return !!d.live('stormCloud');
          case 'cloud-far':return d.live('stormCloud')?.stage>=3&&v.damage===0&&recent().every(t=>t.fighters[1].damage===0);
          case 'cloud-near':return v.damage>0&&d.live('stormCloud')?.stage>=1;
          case 'fan-complete':return u?.stage===6&&u.phase==='release';
          case 'refraction':return mirror?.id===d.mirrorId&&e.formEntities.some(ray=>ray.kind==='auroraRay'&&ray.meta.source==='ultimate'&&ray.b2Resolved&&ray.b2MirrorId===mirror.id&&ray.b2Angle===B2_TUNING.aurora.refractAngle&&Math.hypot(ray.x-mirror.x,ray.y-mirror.y)<1&&v.damage>=d.offAxis.damage+B2_TUNING.aurora.mainDamage&&d.hit('auroraMain:'+ray.castId,'ultimate'));
          case 'ice-freeze':{const root=v.formState?.root;return root?.owner===f.id&&Math.abs(root.untilMs-e.timeMs-1400)<.01;}
          case 'ice-lock':return ice?.phase==='warning'&&Math.abs(ice.x-d.iceTarget.x)<1&&Math.abs(ice.y-d.iceTarget.y)<1;
          case 'ice-hit':return ice?.phase==='active'&&d.hit('iceberg','ultimate');
          case 'mech-active':return d.live('mech')?.distance>0;
          case 'mech-repeat':{
            const frames=recent(),hits=frames.flatMap((t,n)=>n&&t.fighters[1].damage>frames[n-1].fighters[1].damage?[{time:t.timeMs,push:t.fighters[1].x-frames[n-1].fighters[1].x}]:[]);
            return d.live('mech')&&hits.length>=2&&hits[1].time-hits[0].time>=B2_TUNING.recycler.shovelIntervalMs-.01&&d.hit('mechShovel:1','ultimate')&&d.hit('mechShovel:2','ultimate')&&hits.every(h=>Math.abs(h.push-B2_TUNING.recycler.shovelPush)<.01);
          }
          case 'hammer':return !d.live('mech')&&d.hit('mechHammer','ultimate')&&v.damage===d.hammerBase+B2_TUNING.recycler.hammerDamage&&e.effects.some(x=>x.owner===f.id&&x.effectTag==='mechHammer');
          case 'aim':return u?.phase==='stance'&&Number.isFinite(u.aimAngle)&&!d.live('rideRocket');
          case 'rocket-arc':{
            const points=recent().map(t=>t.entities.find(x=>x.kind==='rideRocket')).filter(Boolean);
            if(points.length<4)return false;
            const a=points[0],b=points[Math.floor(points.length/2)],c=points.at(-1);
            return Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))>8;
          }

          case 'ronin-hit-first':return u?.phase==='ready'&&u.remainingUses===2&&d.hit('moonSlash0','ultimate')&&v.state==='thrown'&&v.vx>0&&v.vy<0;
          case 'ronin-hit-second':return u?.phase==='ready'&&u.remainingUses===1&&d.hit('moonSlash1','ultimate')&&v.damage>d.firstMoonDamage&&v.state==='thrown'&&v.vx<0&&v.vy<0;
          case 'ronin-first':case 'ronin-second':return u?.phase==='ready'&&u.remainingUses===(name==='ronin-first'?2:1)&&v.damage===0;
          case 'ronin-final':return v.damage===0&&new Set(recent().flatMap(t=>t.effects.filter(x=>x.owner===f.id&&x.effectTag==='moonSlash2').map(x=>x.id))).size>=3&&u?.remainingUses===0;
          default:throw Error('Unknown checkpoint '+name);
        }
      };
      for(let n=0;n<=limit;n++){if(check()){const state=d.sample();d.checkpoints.push({name,...state});return {active:state,snapshot:e.exportState()};}if(n<limit)d.step(d.held);}
      throw Error('Missing '+name+' for '+form+'; inspect native timeline');
    };
    return d.setup('down');
  },form);
}
async function realSkill(page,viewport,channel){
  await page.evaluate(()=>{window.__BATCH_B__.pending=[];});
  if(viewport.mobile)await page.locator('[data-touch-seat="0"] [data-touch-action="'+(channel==='down'?'downSpecial':'superSpecial')+'"]').tap();
  else await page.keyboard.press(channel==='down'?'KeyQ':'KeyR');
  await page.waitForFunction(()=>window.__BATCH_B__.pending.length>0);
  return page.evaluate(channel=>window.__BATCH_B__.consume(channel),channel);
}
// Keep the actual hardware gesture down across multiple gated native frames.
async function gestures(page,viewport){
  const cdp=viewport.mobile?await page.context().newCDPSession(page):null,points=new Map();
  const keys={left:'KeyA',right:'KeyD',up:'KeyW',down:'KeyS',superSpecial:'KeyR'};
  return async(action,pressed)=>{
    const before=await page.evaluate(()=>window.__BATCH_B__.events.length);
    if(cdp){
      if(pressed){const box=await page.locator('[data-touch-seat="0"] [data-touch-action="'+action+'"]').boundingBox();assert.ok(box);points.set(action,{id:Object.keys(keys).indexOf(action)+1,x:box.x+box.width/2,y:box.y+box.height/2});}
      else points.clear(); // Chromium touchEnd releases all active contacts.
      await cdp.send('Input.dispatchTouchEvent',{type:pressed?'touchStart':'touchEnd',touchPoints:[...points.values()]});
    }else await page.keyboard[pressed?'down':'up'](keys[action]);
    await page.waitForFunction(({before,type})=>window.__BATCH_B__.events.slice(before).some(x=>x.type===type&&x.trusted),{before,type:cdp?(pressed?'pointerdown':'pointerup'):(pressed?'keydown':'keyup')});
    const serial=await page.evaluate(()=>window.__BATCH_B__.blockedSteps);
    await page.waitForFunction(n=>window.__BATCH_B__.blockedSteps>=n+3,serial);
    if(pressed&&action!=='superSpecial')await page.waitForFunction(a=>{const c=window.__BATCH_B__.latest[0];return a==='up'?c.aimUp:a==='down'?c.aimDown:c[a];},action);
    await page.evaluate(({action,pressed})=>{const d=window.__BATCH_B__;d.held=structuredClone(d.latest);if(action==='superSpecial'&&!!d.held[0].superHeld!==pressed)throw Error('R held/release sample mismatch');d.inputs.push({action,pressed,controls:d.held,event:d.events.at(-1),atMs:d.engine.timeMs});},{action,pressed});
  };
}
async function checkpoint(page,result,label,name=label){
  const state=await page.evaluate(name=>window.__BATCH_B__.until(name),name);result.active=state.active;
  await fs.writeFile(path.join(result.directory,label+'-snapshot.json'),JSON.stringify(state.snapshot));
  await capture(page,result,label);return state.active;
}
function replayHTML(result){
  const data={scenario:result.scenario,status:result.status,failure:result.failure,active:result.active,frames:result.frames};
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src \'none\'">'+
    '<title>Batch B evidence</title><style>body{background:#17242c;color:#f8f1dc;font:16px system-ui;margin:24px}main{max-width:1100px;margin:auto}img{display:block;max-width:100%;max-height:72vh;margin:16px auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}button,input{font:inherit;margin:8px}input{width:90%}a{color:#96dff4}</style><main><h1>'+esc(result.scenario.form+' / '+result.scenario.viewport.name+' / '+result.status)+'</h1><p>Real application screenshots. Native skill steps use synthetic placement. This viewer performs no network requests.</p><p><a href="report.json">Report</a> / <a href="timeline.json">Native step timeline</a> / <a href="active-snapshot.json">Active engine snapshot</a></p><img id="image" alt="Application evidence"><input id="seek" type="range" min="0" step="1" aria-label="Evidence frame"><button id="play">Replay</button><pre id="caption"></pre><script id="data" type="application/json">'+JSON.stringify(data).replaceAll('<','\\u003c')+'</script><script>const d=JSON.parse(document.getElementById("data").textContent),s=document.getElementById("seek"),img=document.getElementById("image"),caption=document.getElementById("caption");s.max=Math.max(0,d.frames.length-1);function show(n){s.value=n;const f=d.frames[n];if(!f){caption.textContent="No captured frames; inspect report.json";return}img.src=f.file;caption.textContent=JSON.stringify({label:f.label,metrics:f.metrics,active:f.active??d.active,failure:d.failure},null,2)}s.oninput=()=>show(Number(s.value));let timer;document.getElementById("play").onclick=()=>{if(timer){clearInterval(timer);timer=null}else timer=setInterval(()=>show((Number(s.value)+1)%Math.max(1,d.frames.length)),1000)};show(0)</script></main></html>';
}
async function scenario(viewport,character,form){
  const result={scenario:{viewport,character,form},status:'running',directory:path.join(out,viewport.name+'-'+form),frames:[],errors:[],networkFailures:[],apiFixtures:[]};
  report.scenarios.push(result);await fs.mkdir(result.directory,{recursive:true});
  const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},isMobile:viewport.mobile,hasTouch:viewport.mobile,deviceScaleFactor:1,serviceWorkers:'block',storageState:{cookies:[],origins:[]}});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>result.errors.push({kind:'pageerror',message:e.message}));
  page.on('console',m=>{if(m.type()==='error')result.errors.push({kind:'console',message:m.text()});});
  page.on('requestfailed',r=>result.networkFailures.push({url:r.url(),error:r.failure()?.errorText}));
  page.on('response',r=>{if(r.status()>=400)result.errors.push({kind:'http',url:r.url(),status:r.status()});});
  try{
    await context.route('**/*',route=>{
      const request=route.request(),u=new URL(request.url()),safe=['GET','HEAD'].includes(request.method());
      if(u.origin===origin&&safe){
        if(/^\/api(?:\/|$)/i.test(decodeURIComponent(u.pathname))){result.apiFixtures.push({url:u.href});return route.fulfill({status:200,contentType:'application/json',body:'{"entries":[],"total":0}'});}
        return route.continue();
      }
      result.errors.push({kind:'network-boundary',url:u.href,method:request.method()});return route.abort('blockedbyclient');
    });
    await context.routeWebSocket('**/*',socket=>{
      const u=new URL(socket.url());if(u.protocol!=='ws:'||u.host!=='127.0.0.1:5173'||u.pathname!=='/'){result.errors.push({kind:'websocket-boundary',url:u.href});socket.close();return;}
      const server=socket.connectToServer();server.onMessage(message=>{let type;try{type=JSON.parse(String(message)).type;}catch{}if(type==='update'||type==='full-reload')result.errors.push({kind:'source-changed'});else socket.send(message);});
    });
    await page.goto(url,{waitUntil:'networkidle'});
    const press=selector=>viewport.mobile?page.locator(selector).tap():page.locator(selector).click();
    await press('[data-action="form-trial"]');await press('[data-character="'+character+'"]');
    const cards=page.locator('[data-form]');assert.equal(await cards.count(),3,'Expected three forms for this character');
    assert.equal(await cards.nth(2).getAttribute('data-form'),form,'Third form order changed');
    await press('[data-form="'+form+'"]');
    result.selection=await page.locator('[data-form="'+form+'"]').evaluate(el=>({pressed:el.getAttribute('aria-pressed'),selected:el.classList.contains('selected'),text:el.textContent}));
    assert.equal(result.selection.pressed,'true','Third form selection was not committed');
    await capture(page,result,'selection');await press('[data-action="trial-start"]');
    await page.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing');
    const cooldown=page.locator('[data-action="trial-cooldown"][aria-pressed="true"]');if(await cooldown.count())await cooldown.click();
    const driven=await installDriver(page,form);result.placement=driven.placement;result.tuning=driven.tuning;
    await fs.writeFile(path.join(result.directory,'initial-snapshot.json'),JSON.stringify(driven.initial));
    result.snapshotVersion=driven.initial.version;
    if(report.protocol===null){report.protocol=driven.protocol;report.snapshot=result.snapshotVersion;}
    assert.equal(driven.protocol,report.protocol);assert.equal(result.snapshotVersion,report.snapshot);
    const gesture=await gestures(page,viewport),step=n=>page.evaluate(n=>{const d=window.__BATCH_B__;for(let i=0;i<n;i++)d.step(d.held);},n);
    const skill=channel=>realSkill(page,viewport,channel),shot=(label,name=label)=>checkpoint(page,result,label,name);
    const setup=channel=>page.evaluate(channel=>{const d=window.__BATCH_B__;d.held=undefined;return d.setup(channel);},channel);
    await skill('down');await shot('down-active','down');
    if(form==='aurora'){
      await page.evaluate(()=>{const d=window.__BATCH_B__;d.mirrorId=d.live('mirror').id;});await skill('ultimate');
      result.offAxis=await page.evaluate(()=>{const d=window.__BATCH_B__;d.until('fan-complete');const m=d.live('mirror'),v=d.engine.fighters[1];
        // During the final windup put a stationary airborne target beyond the straight beam's hitbox.
        Object.assign(v,{x:m.x+240,y:m.y-55,vx:0,vy:0,grounded:false,platformId:null,hitstopMs:200});return d.offAxis={x:v.x,y:v.y,damage:v.damage};
      });await shot('refraction');
    }else if(form==='cold_brew'){
      await skill('down');await shot('ice-freeze');
      await page.evaluate(()=>{const d=window.__BATCH_B__,v=d.engine.fighters[1];d.iceTarget={x:v.x,y:v.y};});await skill('ultimate');await shot('ice-lock');await shot('ice-hit');
    }else if(form==='rocket_rider'){
      await setup('ultimate');await gesture('superSpecial',true);await page.evaluate(()=>window.__BATCH_B__.consume('ultimate'));
      const aimed=await shot('aim');await gesture('up',true);await step(8);
      const angled=await shot('aim-adjusted','aim');assert.notEqual(angled.ultimate.aimAngle,aimed.ultimate.aimAngle,'Held R did not change aimAngle');
      if(!viewport.mobile)await gesture('up',false);await gesture('superSpecial',false);const arc=await shot('rocket-arc');assert.equal(arc.ultimate.phase,'hold');
    }else if(form==='storm_core'){
      for(const [action,axis,sign] of [['right','x',1],['up','y',-1],['left','x',-1],['down','y',1],['right','x',1]]){
        const before=await page.evaluate(()=>structuredClone(window.__BATCH_B__.live('beacon')));await gesture(action,true);await step(action==='right'?10:5);await gesture(action,false);
        const after=await page.evaluate(()=>structuredClone(window.__BATCH_B__.live('beacon')));assert.ok(sign*(after[axis]-before[axis])>1,'Remote steering '+action);
      }
      await skill('down');const fixed=await page.evaluate(()=>{const d=window.__BATCH_B__;return d.fixed=structuredClone(d.live('beacon'));});assert.equal(fixed?.beaconControlled,false);assert.equal(fixed.phase,'ready');
      await gesture('left',true);await step(5);await gesture('left',false);const stationary=await page.evaluate(()=>window.__BATCH_B__.live('beacon'));assert.ok(Math.hypot(fixed.x-stationary.x,fixed.y-stationary.y)<1,'Second Q did not fix orb');
      await skill('down');await shot('warp');await setup('ultimate');await skill('ultimate');await shot('cloud-near');await setup('far');await skill('ultimate');await shot('cloud-spawn');await shot('cloud-far');
    }else if(form==='recycler'){
      await skill('down');await shot('turret-burst');await setup('ultimate');await skill('ultimate');await shot('mech-active');await shot('mech-repeat');await page.evaluate(()=>{const d=window.__BATCH_B__;d.hammerBase=d.engine.fighters[1].damage;});await skill('ultimate');await shot('hammer');
    }else{
      await skill('down');await shot('ronin-thrust');await setup('ultimate');await skill('ultimate');await shot('ronin-first');await step(1);await skill('ultimate');await shot('ronin-second');await step(1);await skill('ultimate');await shot('ronin-final');
      await setup('ultimate');
      await page.evaluate(()=>{const [f,v]=window.__BATCH_B__.engine.fighters;Object.assign(v,{x:f.x+100,y:f.y,vx:0,vy:0,grounded:true,platformId:f.platformId});});
      await skill('ultimate');await shot('ronin-hit-first');await step(1);
      await page.evaluate(()=>{const d=window.__BATCH_B__,[f,v]=d.engine.fighters;d.firstMoonDamage=v.damage;d.firstMoonDeadline=f.formState.ultimate.windowEndMs;f.facing=-1;Object.assign(v,{x:f.x-100,y:f.y,vx:0,vy:0,grounded:true,platformId:f.platformId,state:'idle',stunMs:0,hitstopMs:0});});
      await skill('ultimate');await shot('ronin-hit-second');
      const renewed=await page.evaluate(()=>{const d=window.__BATCH_B__,s=d.engine.fighters[0].formState.ultimate;return s.windowEndMs>d.firstMoonDeadline&&Math.abs(s.windowEndMs-d.engine.timeMs-1800)<.01;});assert.ok(renewed,'Every slash must renew the continuation window');
    }
    await fs.writeFile(path.join(result.directory,'active-snapshot.json'),JSON.stringify(await page.evaluate(()=>window.__ARENA__.engine.exportState())));
    assert.deepEqual(result.errors,[],'Page or console errors');assert.deepEqual(result.networkFailures,[],'Failed network requests');result.status='passed';
  }catch(error){result.status='failed';result.failure={message:error.message,stack:error.stack};await page.screenshot({path:path.join(result.directory,'failure.png'),fullPage:true,timeout:5000}).catch(()=>{});}
  finally{const evidence=await page.evaluate(()=>{const d=window.__BATCH_B__;return d?{timeline:d.timeline,inputs:d.inputs,events:d.events,checkpoints:d.checkpoints,final:d.sample()}:null;}).catch(()=>null);if(evidence){result.inputs=evidence.inputs;result.events=evidence.events;result.checkpoints=evidence.checkpoints;result.final=evidence.final;await fs.writeFile(path.join(result.directory,'timeline.json'),JSON.stringify(evidence.timeline));}await context.close();await fs.writeFile(path.join(result.directory,'report.json'),JSON.stringify(result,null,2));await fs.writeFile(path.join(result.directory,'replay.html'),replayHTML(result));console.log(JSON.stringify({viewport:viewport.name,form,status:result.status,failure:result.failure?.message}));}
}
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER,args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
  for(const viewport of viewports)for(const [character,form] of cases)await scenario(viewport,character,form);
  report.status=report.scenarios.length===viewports.length*cases.length&&report.scenarios.every(x=>x.status==='passed')?'passed':'failed';
}catch(error){report.status='failed';report.errors.push({message:error.message,stack:error.stack});}
finally{
  await browser?.close();report.finishedAt=new Date().toISOString();await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));
  const links=report.scenarios.map(r=>'<li><a href="'+esc(path.basename(r.directory))+'/replay.html">'+esc(r.scenario.viewport.name+' / '+r.scenario.form+' / '+r.status)+'</a></li>').join('');
  await fs.writeFile(path.join(out,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Batch B verification</title><style>body{font:16px system-ui;background:#17242c;color:#f8f1dc;padding:24px}li{margin:12px}a{color:#96dff4}</style><h1>Batch B / '+esc(report.status)+'</h1><p>Desktop and phone: real third-form selection and active ultimate screenshots. Open each replay for exact state and pixel checks.</p><ul>'+links+'</ul><a href="report.json">Complete report</a>');
}
assert.equal(report.status,'passed','Batch B browser acceptance failed; inspect artifacts/batch-b/report.json');
