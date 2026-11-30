import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const url = 'http://127.0.0.1:5173/';
const origin = new URL(url).origin;
const output = 'artifacts/skill-facing';
const characters = ['default', 'strawberry', 'peach', 'trash', 'coffee', 'aubergine'];
const moves = [
  ['K', 'special', ['special']], ['Q', 'downSpecial', ['downSpecial']],
  ['R', 'superSpecial', ['superSpecial']], ['E', 'upSpecial', ['upSpecial']],
  ['up+K', 'upSpecial', ['up', 'special']], ['neutral R', 'superSpecial', ['superSpecial']],
];
const keys = {left:'KeyA', right:'KeyD', up:'KeyW', special:'KeyK', downSpecial:'KeyQ', superSpecial:'KeyR', upSpecial:'KeyE'};
const report = {url, devices:[], cases:[], screenshots:[]};

// Observe the real game's sampled controls on both sides of its unmodified step.
// Pause at frame boundaries so browser input latency cannot consume the windup.
function installProbe() {
  const e = window.__ARENA__.engine, original = e.step.bind(e), baseline = e.exportState();
  const probe = window.facingProbe = {phase:'idle', rows:[], picture:false};
  probe.reset = (character, facing, picture) => {
    e.importState(baseline);
    e.config.characters[0] = character;
    const roof = e.platforms.find(p => p.id === 'roof');
    e.fighters.forEach((f, i) => Object.assign(f, {
      character:e.config.characters[i], form:'classic', x:roof.x + roof.width * (i ? .88 : .48), y:roof.y,
      facing:i ? -1 : facing, vx:0, vy:0, grounded:true, platformId:roof.id, state:'idle', action:'none',
      actionMs:0, actionFrame:0, spawnMs:0, hitstopMs:0, stunMs:0, invulnerableMs:i ? 99999 : 0,
      downSpecialCooldownMs:0, superSpecialCooldownMs:0, upSpecialReady:true,
    }));
    e.paused = true;
    Object.assign(probe, {phase:'ready', rows:[], picture});
  };
  probe.run = phase => { probe.phase = phase; e.paused = false; };
  e.step = inputs => {
    if (e.paused) return original(inputs);
    const f = e.fighters[0], before = f.action, wasFacing = f.facing, c = inputs[0];
    original(inputs);
    if (!['cast', 'reverse'].includes(probe.phase)) return;
    const row = {before, wasFacing, action:f.action, facing:f.facing, actionMs:f.actionMs, actionFrame:f.actionFrame,
      dir:Number(c.right)-Number(c.left), special:!!c.specialPressed, frozen:e.effects.some(x=>x.kind==='superCast'),
      attacks:e.superAttacks.filter(a=>a.owner===0).map(a=>a.facing),
      shots:e.projectiles.filter(p=>p.owner===0).map(p=>Math.sign(p.vx)),
      beams:e.effects.filter(x=>x.kind==='beam').map(x=>x.facing)};
    probe.rows.push(row);
    const stop = next => { probe.phase = next; e.paused = true; };
    if (probe.phase === 'cast' && (c.specialPressed || f.action !== 'none')) stop('castSeen');
    if (probe.phase === 'reverse' && f.action === 'none') stop('recovered');
    if (probe.phase === 'reverse' && probe.picture && row.dir && !row.frozen && row.actionMs >= 100) {
      probe.picture = false; stop('picture');
    }
  };
}

async function controller(page, context, mobile) {
  if (!mobile) return {
    set:async (names, old=[]) => {
      for (const n of old.filter(n=>!names.includes(n))) await page.keyboard.up(keys[n]);
      for (const n of names.filter(n=>!old.includes(n))) await page.keyboard.down(keys[n]);
    },
  };
  const cdp = await context.newCDPSession(page), points = new Map();
  for (const [id, n] of Object.keys(keys).entries()) {
    const button = page.locator('[data-touch-seat="0"] [data-touch-action="'+n+'"]');
    const p = await button.evaluate(el=>{
      const b=el.getBoundingClientRect(), x=b.x+b.width/2, y=b.y+b.height/2;
      if (!b.width || !b.height || !el.contains(document.elementFromPoint(x,y))) throw Error('Unreachable touch button: '+el.dataset.touchAction);
      return {x,y};
    });
    points.set(n,{id:id+1,...p});
  }
  // CDP touchStart adds fingers in order (modifiers first), through native hit testing.
  return {set:async(names,old=[])=>{
    if (old.length) await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    for(let i=1;i<=names.length;i++) await cdp.send('Input.dispatchTouchEvent',{
      type:'touchStart',touchPoints:names.slice(0,i).map(n=>points.get(n)),
    });
  }};
}

async function verify(page, input, device, character, move, initial, picture) {
  const [label, action, buttons] = move, neutral = label === 'neutral R';
  const aim = initial === 1 ? 'right' : 'left', contrary = initial === 1 ? 'left' : 'right';
  const held = [...(neutral ? [] : [aim]), ...buttons];
  const phase = async value => page.waitForFunction(v=>window.facingProbe?.phase===v, value, {timeout:5000});
  const run = async stage => page.evaluate(s=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{window.facingProbe.run(s);resolve();}))),stage);
  await page.evaluate(([c,f,p])=>window.facingProbe.reset(c,f,p), [character,neutral ? initial : -initial,picture]);
  await input.set(held);
  await run('cast'); await phase('castSeen');
  const cast = await page.evaluate(()=>window.facingProbe.rows.at(-1));
  assert.equal(cast.before,'none'); assert.equal(cast.special,true);
  assert.equal(cast.wasFacing,neutral ? initial : -initial);
  assert.equal(cast.dir,neutral ? 0 : initial);
  assert.equal(cast.action,action); assert.equal(cast.facing,initial,'cast direction');
  await input.set([contrary],held);
  await run('reverse');
  if (picture) {
    await phase('picture');
    const path=output+'/'+device+'-'+character+'-'+label+'.png';
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const presented=await page.evaluate(()=>window.__ARENA__.performance().presented.find(f=>f.id===0));
    assert.equal(presented.action,action); assert.equal(presented.facing,action==='upSpecial' ? -initial : initial);
    const png=await page.screenshot({path});
    const viewport=page.viewportSize();
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[viewport.width,viewport.height]);
    assert.equal((await fs.stat(path)).size,png.length);
    report.screenshots.push({device,path,viewport,presented,state:await page.evaluate(()=>window.facingProbe.rows.at(-1))});
    await run('reverse');
  }
  await phase('recovered'); await input.set([], [contrary]);
  const rows = await page.evaluate(()=>window.facingProbe.rows);
  const active = rows.slice(rows.findIndex(r=>r.special)+1,-1);
  assert.ok(active.length>=2,'requires multiple active frames');
  const expected = action === 'upSpecial' ? -initial : initial;
  for (const r of active) {
    assert.equal(r.before,action); assert.equal(r.action,action); assert.equal(r.special,false);
    assert.equal(r.dir,-initial,'reverse must reach the engine during action');
    assert.equal(r.facing,expected,'facing during action at '+r.actionMs+' ms');
  }
  assert.equal(rows.at(-1).before,action); assert.equal(rows.at(-1).action,'none');
  if (action==='superSpecial') {
    assert.ok(cast.frozen && active.some(r=>r.frozen) && active.some(r=>!r.frozen && r.actionMs>0));
    assert.ok(cast.attacks.length>0);
    for(const r of [cast,...active]) for(const d of r.attacks) assert.equal(d,initial,'super attack direction');
  }
  if (action==='special') {
    // Ball's projectile spawns on its final authored frame, just before recovery.
    const dirs=rows.filter(r=>r.before===action).flatMap(r=>character==='strawberry' ? r.beams : r.shots);
    assert.ok(dirs.length>0,'expected an actual beam or projectile');
    for(const d of dirs) assert.equal(d,initial,'ranged attack direction');
  }
  return {device,character,label,action,cast,firstReverse:active[0],lastActive:active.at(-1),
    checkedFrames:active.length,frozenFrames:active.filter(r=>r.frozen).length};
}

async function verifyDevice(browser,mobile) {
  const device=mobile?'mobile':'desktop', viewport=mobile?{width:844,height:390}:{width:1375,height:825};
  const log={device,viewport,consoleErrors:[],pageErrors:[],failedRequests:[],blocked:[],mocked:[]};
  report.devices.push(log);
  const context=await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1,
    serviceWorkers:'block',storageState:{cookies:[],origins:[]}});
  try {
    await context.route('**/*',route=>{
      const u=new URL(route.request().url());
      if (u.origin!==origin) {log.blocked.push(u.origin);return route.abort();}
      if (u.pathname==='/api'||u.pathname.startsWith('/api/')) {
        log.mocked.push(u.pathname);return route.fulfill({json:{entries:[]}});
      }
      return route.continue();
    });
    // Keep this document on one served revision; do not open a real HMR or API socket.
    await context.routeWebSocket(/.*/,ws=>{
      const u=new URL(ws.url());
      if(u.host===new URL(url).host && u.pathname==='/') ws.send(JSON.stringify({type:'connected'}));
      else {log.blocked.push(u.origin+u.pathname);ws.close();}
    });
    const page=await context.newPage();
    page.on('pageerror',e=>log.pageErrors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')log.consoleErrors.push(m.text());});
    page.on('requestfailed',r=>log.failedRequests.push({url:r.url(),error:r.failure()?.errorText}));
    await page.goto(url); await page.locator('[data-action=tutorial]').click();
    await page.waitForFunction(()=>window.__ARENA__?.engine?.phase==='playing' && window.__ARENA__.engine.timeMs>=500 && document.querySelector('#countdown')?.textContent==='');
    if(mobile) await page.locator('[data-action=fullscreen]').tap();
    await page.evaluate(installProbe);
    const input=await controller(page,context,mobile);
    for (let i=0;i<characters.length;i++) for(let j=0;j<moves.length;j++) {
      const character=characters[i], move=moves[j];
      try {
        report.cases.push(await verify(page,input,device,character,move,(i+j)%2?1:-1,
          character==='default' && move[0]==='R'));
      } catch (cause) {
        report.failedCase={device,character,label:move[0],trace:await page.evaluate(()=>window.facingProbe?.rows??[])};
        throw new Error([device,character,move[0]].join(' / ')+': '+cause.message,{cause});
      }
    }
    for(const k of ['consoleErrors','pageErrors','failedRequests','blocked']) assert.deepEqual(log[k],[],k);
  } finally {await context.close();}
}

await fs.mkdir(output,{recursive:true});
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await chromium.launch({headless:true,...(await fs.access(chrome).then(()=>true,()=>false)?{executablePath:chrome}:{})});
try {
  for(const mobile of [false,true]) await verifyDevice(browser,mobile);
  report.passed=true;
} catch (error) {report.passed=false;report.error=error.message;throw error;}
finally {
  await browser.close();await fs.writeFile(output+'/results.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,screenshots:report.screenshots.map(s=>s.path),report:output+'/results.json'}));
}
