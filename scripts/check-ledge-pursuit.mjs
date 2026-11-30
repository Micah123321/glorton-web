import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

// Run in the caller's OS isolation against its already-running Vite server.
// Writes artifacts only; never starts a server or edits game sources.
const url = 'http://127.0.0.1:5173/';
const origin = new URL(url).origin;
const viewport = {width:1440, height:1000};
const limitMs = 12000;
const output = path.resolve('artifacts/ledge-pursuit');
const scenarios = [
  {name:'space-right-edge-to-left-deck', stage:'space', from:'fixed5', fromEdge:'right', to:'fixed1', toEdge:'left'},
  {name:'space-airborne-main-island-recovery', stage:'space', from:'fixed5', to:'fixed1', toEdge:'left', airborne:true},
  {name:'mogadishu-high-building-gap', stage:'mogadishu', from:'fixed6', to:'fixed8', via:'fixed7'},
  {name:'mogadishu-fixed3-to-fixed5', stage:'mogadishu', from:'fixed3', to:'fixed5', via:'fixed4'},
  {name:'mogadishu-fixed5-to-fixed3', stage:'mogadishu', from:'fixed5', to:'fixed3', via:'fixed4'},
  {name:'mogadishu-cpu-v-cpu', stage:'mogadishu', from:'fixed3', to:'fixed5', bothCPU:true},
];
const report = {url, viewport, startedAt:new Date().toISOString(), limitMs,
  isolation:'Fresh nonpersistent contexts; service workers blocked; loopback GET/HEAD only; no API; only local Vite WebSocket.',
  observation:'Natural application loop and CPU decisions. One initial placement during countdown; no keyboard input, manual steps, force, cooldown changes or target pinning. Pauses only capture evidence.',
  scenarios:[], errors:[]};
await fs.mkdir(output, {recursive:true});
const browser = await chromium.launch({headless:true, executablePath:process.env.ARENA_BROWSER || undefined});

async function photograph(page, result, reason) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const info = await page.evaluate(() => {
    const api = window.__ARENA__, e = api.engine;
    const canvas = document.querySelector('canvas');
    if (!canvas) throw Error('Missing battle canvas');
    const r = canvas.getBoundingClientRect();
    const unobstructed = [0.15, 0.5, 0.85].every(x => [0.15, 0.5, 0.85].every(y =>
      document.elementFromPoint(r.left+r.width*x, r.top+r.height*y) === canvas));
    const view = api.performance().view;
    return {timeMs:e.timeMs, phase:e.phase, unobstructed,
      viewportFits:r.left>=0 && r.top>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1,
      actorsInView:e.fighters.every(f => f.x-14>=view.x && f.x+14<=view.x+view.width && f.y-40>=view.y && f.y<=view.y+view.height),
      canvas:{x:r.x,y:r.y,width:r.width,height:r.height}, performance:api.performance()};
  });
  const name = String(result.screenshots.length).padStart(3,'0')+'-'+Math.round(info.timeMs)+'ms-'+reason+'.png';
  const file = path.join(result.directory, name);
  // Preserve the full page and normal HUD, without masks or injected overlays.
  await page.screenshot({path:file, fullPage:true});
  result.screenshots.push({file, reason, capturedAt:new Date().toISOString(), ...info});
  assert.ok(info.unobstructed, 'Battle canvas is obscured');
  assert.ok(info.viewportFits, 'Battle canvas is clipped by the viewport');
  assert.ok(info.actorsInView, 'A fighter is outside the battle camera');
}

async function runScenario(s) {
  const result = {scenario:s, directory:path.join(output,s.name), startedAt:new Date().toISOString(),
    screenshots:[], errors:[], blockedRequests:[], networkFailures:[], status:'running'};
  report.scenarios.push(result);
  await fs.mkdir(result.directory, {recursive:true});
  const context = await browser.newContext({viewport, storageState:{cookies:[],origins:[]}, serviceWorkers:'block'});
  let page;
  try {
    await context.route('**/*', route => {
      const request = route.request(), u = new URL(request.url());
      const apiPath = /^\/api(?:\/|$)/i.test(decodeURIComponent(u.pathname));
      if (u.origin === origin && !apiPath && ['GET','HEAD'].includes(request.method())) return route.continue();
      result.blockedRequests.push({url:u.href, method:request.method()});
      return route.abort('blockedbyclient');
    });
    await context.routeWebSocket('**/*', socket => {
      const u = new URL(socket.url());
      if (u.protocol !== 'ws:' || u.host !== '127.0.0.1:5173' || u.pathname !== '/') {
        result.blockedRequests.push({url:u.href, method:'WebSocket'});
        socket.close();
        return;
      }
      const server = socket.connectToServer();
      server.onMessage(message => {
        let type;
        try { type = JSON.parse(String(message)).type; } catch {}
        if (type === 'update' || type === 'full-reload') {
          result.errors.push({kind:'source-changed', message:'Vite changed during evidence capture'});
        } else socket.send(message);
      });
    });
    page = await context.newPage();
    page.on('pageerror', error => result.errors.push({kind:'pageerror', message:error.message}));
    page.on('console', message => {
      if (message.type() === 'error') result.errors.push({kind:'console', message:message.text()});
    });
    page.on('requestfailed', request => result.networkFailures.push({url:request.url(), error:request.failure()?.errorText}));
    page.on('response', response => {
      if (response.status() >= 400) result.errors.push({kind:'http', url:response.url(), status:response.status()});
    });
    await page.goto(url);
    await page.locator('[data-action="solo"]').click();
    for (const seat of [2,3]) await page.locator('[data-field="role"][data-slot="'+seat+'"]').selectOption('off');
    if (s.bothCPU) await page.locator('[data-field="role"][data-slot="0"]').selectOption('cpu');
    await page.locator('[data-edit-player="0"]').first().click();
    await page.locator('[data-player="0"][data-character="peach"]').click();
    await page.locator('[data-edit-player="1"]').first().click();
    await page.locator('[data-player="1"][data-character="trash"]').click();
    for (const seat of s.bothCPU ? [0,1] : [1]) {
      await page.locator('[data-field="level"][data-slot="'+seat+'"]').selectOption('1');
    }
    await page.locator('[data-action="map"]').click();
    await page.locator('[data-stage="'+s.stage+'"]').click();
    await page.locator('#item-frequency').selectOption('0');
    await page.locator('[data-action="start"]').click();
    // Acquire the match before gameplay. A late attachment fails explicitly.
    await page.waitForFunction(() => {
      const e = window.__ARENA__?.engine;
      if (!e) return false;
      e.paused = true;
      return true;
    });
    result.initial = await page.evaluate(({s,limitMs}) => {
      const api = window.__ARENA__, e = api.engine;
      if (e.phase !== 'countdown' || e.timeMs !== 0 || e.fighters.length !== 2) throw Error('Expected a pristine two-fighter countdown');
      if (e.config.stage !== s.stage || e.config.itemFrequency !== 0 || !e.config.ai[1] || e.config.ai[0] !== !!s.bothCPU) throw Error('Unexpected live match configuration');
      api.input.reset();
      const platform = id => {
        const p = e.platforms.find(p => p.id === id);
        if (!p) throw Error('Missing platform '+id);
        return p;
      };
      const departure = platform(s.from), destination = platform(s.to);
      const xAt = (p,edge) => edge === 'right' ? p.x+p.width-18 : edge === 'left' ? p.x+28 : p.x+p.width/2;
      // Sole actor mutation: initial feet positions/support and zero velocity.
      for (const [i,f] of e.fighters.entries()) {
        const p = i === 1 ? departure : destination;
        Object.assign(f, {x:xAt(p,i === 1 ? s.fromEdge : s.toEdge), y:p.y, vx:0, vy:0, grounded:true, platformId:p.id});
        if (i===1 && s.airborne) Object.assign(f,{x:-300,y:166,vy:2,grounded:false,platformId:null,jumpCount:1,upSpecialReady:true});
      }
      const sample = () => ({timeMs:e.timeMs, wallMs:performance.now(), phase:e.phase,
        fighters:e.fighters.map(f => ({id:f.id,x:f.x,y:f.y,vx:f.vx,vy:f.vy,grounded:f.grounded,platformId:f.platformId,
          action:f.action,state:f.state,damage:f.damage,stocks:f.stocks,deaths:f.deaths,aiTargetId:f.aiTargetId}))});
      const initial = sample();
      const trace = window.__LEDGE_PURSUIT__ = {initial, frames:[], landings:[s.from], transitions:[],
        checkpoint:null, outcome:null, lastCaptureMs:0, ready:false, initialState:e.exportState()};
      const original = e.step.bind(e);
      // Observe one real step; never manufacture controls or invoke extra steps.
      e.step = (...args) => {
        if (e.paused) return;
        const previous = sample();
        original(...args);
        if (e.phase !== 'playing' && !trace.ready) return;
        const frame = sample();
        frame.events = e.events.map(event => ({...event}));
        trace.frames.push(frame);
        if (!trace.ready) {
          trace.ready = true;
          trace.checkpoint = 'start';
          e.paused = true;
          return;
        }
        const [target,cpu] = frame.fighters;
        const changed = cpu.platformId !== previous.fighters[1].platformId;
        if (changed) trace.transitions.push({timeMs:e.timeMs,from:previous.fighters[1].platformId,to:cpu.platformId});
        if (cpu.grounded && cpu.platformId && trace.landings.at(-1) !== cpu.platformId) trace.landings.push(cpu.platformId);
        const lostLife = frame.fighters.some((f,i) => f.stocks !== initial.fighters[i].stocks || f.deaths !== initial.fighters[i].deaths);
        const damageHit = frame.events.some(event => event.kind === 'hit' && (s.bothCPU || event.player === 1)) &&
          frame.fighters.some((f,i) => f.damage > previous.fighters[i].damage);
        const closeHit = damageHit && Math.abs(cpu.x-target.x)<=70 && Math.abs(cpu.y-target.y)<=60;
        const arrived = cpu.grounded && cpu.platformId === s.to;
        if (lostLife) trace.outcome = 'lost-life';
        else if (s.bothCPU ? closeHit : arrived || closeHit) trace.outcome = arrived && !s.bothCPU ? 'landed' : 'effective-contact';
        else if (e.timeMs >= limitMs) trace.outcome = 'timeout';
        else if (e.phase === 'finished') trace.outcome = 'match-finished';
        if (trace.outcome || changed || e.timeMs-trace.lastCaptureMs>=500) {
          trace.checkpoint = trace.outcome || (changed ? cpu.platformId ? 'landing' : 'takeoff' : 'progress');
          trace.lastCaptureMs = e.timeMs;
          e.paused = true;
        }
      };
      e.paused = false;
      return {config:structuredClone(e.config), fighters:initial.fighters, platforms:structuredClone(e.platforms)};
    }, {s,limitMs});
    await page.waitForFunction(() => window.__LEDGE_PURSUIT__.ready && window.__ARENA__.assets().pending === 0, null, {timeout:20000});
    const deadline = Date.now()+120000;
    while (true) {
      assert.ok(Date.now()<deadline, 'Wall-clock capture deadline exceeded');
      await page.waitForFunction(() => !!window.__LEDGE_PURSUIT__.checkpoint, null, {timeout:20000});
      const checkpoint = await page.evaluate(() => {
        const t = window.__LEDGE_PURSUIT__;
        return {reason:t.checkpoint,outcome:t.outcome};
      });
      await photograph(page,result,checkpoint.reason);
      if (checkpoint.outcome) break;
      await page.evaluate(() => {window.__LEDGE_PURSUIT__.checkpoint=null;window.__ARENA__.engine.paused=false;});
    }
    result.trace = await page.evaluate(() => window.__LEDGE_PURSUIT__);
    const trace = result.trace, last = trace.frames.at(-1);
    assert.ok(['landed','effective-contact'].includes(trace.outcome), 'Pursuit ended: '+trace.outcome);
    for (const frame of trace.frames) for (const [i,f] of frame.fighters.entries()) {
      assert.equal(f.stocks,trace.initial.fighters[i].stocks,'Lost stock');
      assert.equal(f.deaths,trace.initial.fighters[i].deaths,'Death recorded');
    }
    if (!s.airborne) assert.ok(trace.transitions.some(t => t.to === null), 'CPU never left its departure platform');
    if (s.via) {
      const roof=result.initial.platforms.find(p=>p.id===s.via);
      const passedAbove=trace.frames.some(({fighters:[,f]})=>f.x>roof.x+14 && f.x<roof.x+roof.width-14 && f.y<=roof.y+.15);
      assert.ok(passedAbove, 'CPU did not travel above the intervening roof '+s.via);
    }
    if (s.bothCPU) {
      for (const [i,f] of last.fighters.entries()) assert.ok(
        trace.frames.some(frame => Math.abs(frame.fighters[i].x-trace.initial.fighters[i].x)>20), 'CPU '+f.id+' made no horizontal progress');
    } else {
      // Idle, not pinned: allow natural hit physics only after the first real hit.
      for (const frame of trace.frames) {
        if (frame.events.some(event => event.kind === 'hit') || frame.fighters[0].damage>trace.initial.fighters[0].damage) break;
        assert.ok(Math.abs(frame.fighters[0].x-trace.initial.fighters[0].x)<0.01, 'Idle target moved before contact');
      }
    }
    assert.deepEqual(result.errors,[], 'Browser errors');
    assert.deepEqual(result.networkFailures,[], 'Network failures');
    result.durationMs = last.timeMs;
    result.status = 'passed';
  } catch (error) {
    result.status = 'failed';
    result.failure = error.stack || String(error);
    if (page && !page.isClosed()) {
      result.trace = await page.evaluate(() => {
        if (window.__ARENA__?.engine) window.__ARENA__.engine.paused=true;
        return window.__LEDGE_PURSUIT__ ?? null;
      }).catch(() => null);
      await page.screenshot({path:path.join(result.directory,'failure.png'),fullPage:true}).catch(error => {
        result.errors.push({kind:'failure-screenshot',message:String(error)});
      });
    }
  } finally {
    result.finishedAt = new Date().toISOString();
    await context.close();
    await fs.writeFile(path.join(result.directory,'trace.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify({name:s.name,status:result.status,durationMs:result.durationMs,outcome:result.trace?.outcome,errors:result.errors}));
  }
}

try {
  for (const scenario of scenarios) await runScenario(scenario);
} catch (error) {
  report.errors.push(error.stack || String(error));
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  report.passed = report.errors.length === 0 && report.scenarios.length === scenarios.length && report.scenarios.every(s => s.status === 'passed');
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));
}
assert.ok(report.passed, 'Ledge pursuit failed; inspect '+path.join(output,'results.json'));
