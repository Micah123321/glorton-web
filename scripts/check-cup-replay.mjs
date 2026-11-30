import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';

// --local uses the existing Vite URL with a new disposable browser and context.
const args = new Set(process.argv.slice(2));
for (const arg of args) assert.ok(['--local', '--human'].includes(arg), 'Unknown argument: ' + arg);
assert.ok(args.has('--local') || process.env.CUP_REPLAY_ISOLATED === '1', 'Use the isolated runner or --local');
const url = 'http://127.0.0.1:5173';
const save = 'glorton-form-cup-v1';
const out = path.resolve(process.env.CUP_REPLAY_OUT || path.join('artifacts', 'cup-replay', new Date().toISOString().replace(/[:.]/g, '-')));
const report = {url, mode: args.has('--local') ? 'local-fresh-context' : 'offline-namespace', out, status: 'running', cases: []};
const timeout = 420000;
const button = (page, action, value) => page.locator('[data-cup="' + action + '"]:not([inert] *)' + (value === undefined ? '' : '[data-value="' + value + '"]'));
const click = (page, action, value) => button(page, action, value).filter({visible: true}).first().click();
const rawSave = page => page.evaluate(key => localStorage.getItem(key), save);
let browser;
await mkdir(out, {recursive: true});
const flush = () => writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));

async function screenshot(page, row, label, checkLayout = true) {
  await page.evaluate(() => document.fonts.ready);
  if (checkLayout) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal viewport overflow');
  const file = path.join(out, row.name + '-' + label + '.png');
  await page.screenshot({path: file, fullPage: true, timeout: 15000});
  row.screenshots.push(file);
}

async function runCase(name, mobile, test) {
  const row = {name, viewport: mobile ? {width: 390, height: 844} : {width: 1440, height: 1000}, status: 'running', screenshots: [], errors: [], blocked: []};
  report.cases.push(row);
  let context, page;
  try {
    context = await browser.newContext({viewport: row.viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block'});
    await context.route('**/*', route => {
      const request = route.request(), target = new URL(request.url());
      const asset = target.pathname === '/' || /^\/(src|node_modules|@vite|@id)\//.test(target.pathname) || /\.(ts|js|mjs|css|json|svg|png|webp|jpe?g|gif|woff2?|ttf|ogg|mp3|wav|wasm|ico|map)$/i.test(target.pathname);
      if (target.origin !== url || request.method() !== 'GET' || /^(?:\/(?:api|rpc|socket)(?:\/|$)|\/__)/.test(target.pathname) || !asset) {
        row.blocked.push({kind: 'http', method: request.method(), url: request.url()});
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => {
      const u=new URL(socket.url());
      row.blocked.push({kind:'websocket',url:u.origin+u.pathname});
      // Leave Vite's local HMR socket inert; a close would trigger page reloads.
      if(u.host!==new URL(url).host)socket.close();
    });
    await context.addInitScript(() => { navigator.sendBeacon = () => false; });
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => row.errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !/^\[vite\].*(websocket|WebSocket)/.test(message.text())) row.errors.push(message.text());
    });
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    await page.locator('[data-action=tournament]').click();
    await test(page, row);
    assert.deepEqual(row.errors, [], 'Browser runtime or console errors');
    row.status = 'passed';
  } catch (error) {
    row.status = 'failed';
    row.failure = error.stack || String(error);
    if (page && !page.isClosed()) {
      await screenshot(page, row, 'failure', false).catch(error => { row.screenshotError = String(error); });
      row.lastState = await page.evaluate(key => ({url: location.href, text: document.body.innerText.slice(-12000), cup: localStorage.getItem(key), audit: window.cupReplayAudit}), save).catch(() => null);
    }
  } finally {
    if (context) await context.close();
    await flush();
    console.log(JSON.stringify(row));
  }
}

// Observe unmodified engine steps, including quick simulations outside window.__ARENA__.
async function instrument(page) {
  await page.evaluate(async key => {
    // Vite may serve a timestamped module after HMR. Patch the instance used by the page.
    const engineURL=performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/game/engine.ts')?.name;
    if(!engineURL)throw Error('Active engine module not observed');
    const {ArenaEngine} = await import(engineURL);
    const {judgeCupGame} = await import('/src/tournament-battle.ts');
    const audit = window.cupReplayAudit = {rounds: [], writes: []};
    const entries = new WeakMap(), step = ArenaEngine.prototype.step;
    ArenaEngine.prototype.step = function(...inputs) {
      const paused = this.paused;
      const result = step.apply(this, inputs);
      if (paused) return result;
      let round = entries.get(this);
      if (!round) {
        round = {config: structuredClone(this.config), frames: 0, activeInputFrames: 0, terminal: null};
        entries.set(this, round);
        audit.rounds.push(round);
      }
      round.frames++;
      if ((inputs[0] || []).some(input => input && Object.values(input).some(Boolean))) round.activeInputFrames++;
      if (!round.terminal) {
        const outcome = judgeCupGame(this, this.config.stocks === 1 ? 1 : 0);
        if (outcome !== null) round.terminal = {hash: this.stateHash(), frames: round.frames, outcome, gameMs: this.timeMs, seed: this.config.seed, stocks: this.fighters.map(f => f.stocks), damage: this.fighters.map(f => f.damage)};
      }
      return result;
    };
    for (const method of ['setItem', 'removeItem', 'clear']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function(...values) {
        if (this === localStorage && (method === 'clear' || values[0] === key)) audit.writes.push({method, key: values[0] ?? null});
        return original.apply(this, values);
      };
    }
  }, save);
}
const auditRounds = page => page.evaluate(() => window.cupReplayAudit.rounds);
async function unchanged(page, before) {
  assert.equal(await rawSave(page), before, 'Replay changed the persisted cup');
  assert.deepEqual(await page.evaluate(() => window.cupReplayAudit.writes), [], 'Replay attempted a cup storage write');
}
async function revealReplay(page, value = '0:0') {
  // Mobile restore selects the next playable round; return to the completed first card.
  if (await button(page, 'round', 0).isVisible()) await click(page, 'round', 0);
  const replay = button(page, 'replay', value);
  await replay.waitFor({state: 'attached'});
  const details = replay.locator('xpath=ancestor::details');
  if (await details.count() && !await details.evaluate(element => element.open)) await details.locator('summary').click();
  await replay.waitFor({state: 'visible'});
  return replay;
}
async function playing(page) {
  await page.waitForFunction(() => window.__ARENA__?.engine?.phase === 'playing' && !window.__ARENA__.engine.paused, null, {timeout: 30000});
}
async function speed(page) {
  const control = button(page, 'replay-speed');
  const label = await control.innerText();
  const match = label.match(/\b([124])\b/);
  assert.ok(match, 'Replay speed must display 1, 2 or 4: ' + label);
  return Number(match[1]);
}
async function controls(page, row) {
  await playing(page);
  assert.equal(await speed(page), 1);
  row.speeds = [1];
  for (const expected of [2, 4, 1, 2, 4]) {
    await click(page, 'replay-speed');
    assert.equal(await speed(page), expected);
    row.speeds.push(expected);
  }
  await page.locator('[data-action=pause]').click();
  await page.locator('[role=dialog]').waitFor();
  assert.ok(await button(page, 'board').isEnabled());
  const frozen = () => page.evaluate(() => ({time: window.__ARENA__.engine.timeMs, hash: window.__ARENA__.engine.stateHash(), paused: window.__ARENA__.engine.paused}));
  const before = await frozen();
  // Playback pauses outside the engine: its pause setter would clear buffered combat input.
  assert.equal(before.paused, false);
  await page.waitForTimeout(300);
  assert.deepEqual(await frozen(), before, 'Paused replay continued stepping');
  await screenshot(page, row, 'paused');
  await page.locator('[data-action=resume]').click();
  await page.waitForFunction(time => window.__ARENA__.engine.timeMs > time, before.time);
  row.pauseResume = true;
  await screenshot(page, row, 'playing-4x');
}
async function finishReplay(page, row) {
  let overtime = 0;
  for (;;) {
    await page.waitForFunction(() => !!document.querySelector('[role=dialog] [data-cup=replay-again], [role=dialog] [data-cup=replay-next]'), null, {timeout});
    const again = button(page, 'replay-again');
    if (await again.isVisible() && !await button(page,'replay-next').isVisible()) {
      const text = await page.locator('[role=dialog]').innerText();
      assert.ok(text.includes('\u56de\u653e\u7ed3\u675f') || text.includes('\u56de\u653e\u6821\u9a8c\u672a\u901a\u8fc7'), 'Missing replay completion status');
      await screenshot(page, row, 'result');
      assert.ok(text.includes('\u56de\u653e\u7ed3\u675f') && !text.includes('\u56de\u653e\u6821\u9a8c\u672a\u901a\u8fc7'), 'Replay reported a hash mismatch');
      break;
    }
    assert.ok(++overtime <= 8, 'Unexpectedly many replay overtime rounds');
    await screenshot(page, row, 'overtime-' + overtime);
    await click(page, 'replay-next');
  }
  row.overtime = overtime;
  const rounds = await auditRounds(page);
  assert.ok(rounds.length && rounds.every(round => round.terminal), 'Replay missing terminal engine evidence');
  return rounds.map(round => round.terminal);
}
async function replaySaved(page, row, before, expected) {
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('[data-action=tournament]').click();
  assert.equal(await rawSave(page), before, 'Cup restore changed its archive');
  await instrument(page);
  await revealReplay(page);
  await screenshot(page, row, 'restored-card');
  await click(page, 'replay', '0:0');
  await controls(page, row);
  const actual = await finishReplay(page, row);
  assert.deepEqual(actual, expected, 'Replay terminal hashes, outcomes or frame counts diverged');
  await unchanged(page, before);
  row.terminal = actual;
  row.archiveUnchanged = true;
  await click(page, 'replay-again');
  await playing(page);
  await page.locator('[data-action=pause]').click();
  await click(page, 'board');
  await revealReplay(page);
  await unchanged(page, before);
  row.replayAgainAndReturn = true;
  await screenshot(page, row, 'returned-card');
}
async function draw(page, format, human = false) {
  if (format === 'duos') await click(page, 'format', 'duos');
  if (human) {
    const player = await page.evaluate(async () => {
      const {createCup} = await import('/src/tournament.ts');
      return createCup(42, 7, null).matches[0].seats[0];
    });
    await click(page, 'join');
    await click(page, 'pick', player);
  }
  await page.evaluate(() => {
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => {
      if (array instanceof Uint32Array && array.length === 1) { array[0] = 42; return array; }
      return original(array);
    };
    window.restoreCupRandom = () => { crypto.getRandomValues = original; };
  });
  try { await click(page, 'draw'); } finally { await page.evaluate(() => window.restoreCupRandom()); }
}
async function cpuCase(page, row, format) {
  await draw(page, format);
  await instrument(page);
  await click(page, 'quick', 0);
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.games[0]?.length === 1, save, {timeout});
  const before = await rawSave(page), saved = JSON.parse(before);
  assert.equal(saved.games.flat().length, 1);
  const rounds = await auditRounds(page);
  assert.ok(rounds.length && rounds.every(round => round.terminal), 'Quick simulation missing terminal evidence');
  row.baseline = rounds.map(round => round.terminal);
  await replaySaved(page, row, before, row.baseline);
}
async function legacyCase(page, row, human) {
  await page.evaluate(async ({key, human}) => {
    const {createCup} = await import('/src/tournament.ts');
    const cup = createCup(42, 7, null, 'solo', true);
    localStorage.setItem(key, JSON.stringify({seed: 42, level: 7, player: human ? cup.matches[0].seats[0] : null, format: 'solo', games: cup.matches.map((match, index) => index === 0 ? [match.seats[0]] : [])}));
  }, {key: save, human});
  const before = await rawSave(page);
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('[data-action=tournament]').click();
  await instrument(page);
  assert.equal(await page.locator('article.cup-match').count(), 11, 'Legacy bracket layout changed');
  if (human) {
    if(await button(page,'round',0).isVisible())await click(page,'round',0);
    assert.equal(await button(page,'replay','0:0').count(),0);
    assert.ok(await page.locator('.cup-no-replay').first().isVisible());
    row.oldHumanDisabled = true;
    await screenshot(page, row, 'disabled');
  } else {
    const replay = await revealReplay(page);
    assert.equal(await replay.isEnabled(), true, 'Old CPU game must offer deterministic reconstruction');
    await click(page, 'replay', '0:0');
    await playing(page);
    assert.ok(await page.evaluate(() => window.__ARENA__.engine.config.ai.every(Boolean)));
    await screenshot(page, row, 'cpu-reconstruction');
    await page.locator('[data-action=pause]').click();
    await click(page, 'board');
    row.legacyCpuEntry = true;
  }
  await unchanged(page, before);
  row.archiveUnchanged = true;
}
async function humanCase(page, row) {
  await draw(page, 'solo', true);
  await instrument(page);
  await click(page, 'match', 0);
  let extra = 0;
  for (;;) {
    await playing(page);
    await page.keyboard.down('KeyA');
    try { await page.locator('[role=dialog] [data-cup=next]').waitFor({timeout}); }
    finally { await page.keyboard.up('KeyA'); }
    if (JSON.parse(await rawSave(page)).games[0].length) break;
    assert.ok(++extra <= 8, 'Unexpectedly many human overtime rounds');
    await click(page, 'next');
  }
  const rounds = await auditRounds(page);
  assert.ok(rounds.some(round => round.activeInputFrames > 0), 'No real keyboard input reached the human game');
  assert.ok(rounds.every(round => round.terminal));
  row.baseline = rounds.map(round => round.terminal);
  const before = await rawSave(page);
  await replaySaved(page, row, before, row.baseline);
}

async function finalsCase(page,row){
  // Seed only completed feeders; play every final game through the real Quick button.
  const id=await page.evaluate(async key=>{
    const {createCup,recordGame}=await import('/src/tournament.ts');
    const cup=createCup(42,7,null,'duos');
    for(const m of cup.matches.slice(0,-1))recordGame(cup,m.id,m.seats[0]);
    localStorage.setItem(key,JSON.stringify({seed:42,level:7,player:null,format:'duos',games:cup.matches.map(m=>m.games.map(g=>g.winner))}));
    return cup.matches.at(-1).id;
  },save);
  await page.reload();await page.locator('[data-action=tournament]').click();
  let count=0;
  while(count<3&&!await page.locator('.cup-podium').count()){
    await click(page,'quick',id);count++;
    await page.waitForFunction(({key,id,count})=>JSON.parse(localStorage.getItem(key)).games[id].length===count,{key:save,id,count});
  }
  assert.ok(count>=2);await page.locator('.cup-podium').waitFor();
  const before=await rawSave(page);await instrument(page);
  await screenshot(page,row,'champion-bracket');
  for(let index=0;index<count;index++){
    await click(page,'replay',id+':'+index);await playing(page);
    const config=await page.evaluate(()=>window.__ARENA__.engine.config);
    (row.seeds??=[]).push(config.seed);(row.stages??=[]).push(config.stage);
    await click(page,'board');
  }
  assert.equal(new Set(row.seeds).size,count);assert.equal(new Set(row.stages).size,count);
  await unchanged(page,before);
}

try {
  browser = await chromium.launch({headless: true, executablePath: process.env.ARENA_BROWSER || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--no-first-run', '--no-default-browser-check', '--metrics-recording-only', '--disable-domain-reliability', '--disable-features=MediaRouter,OptimizationHints,AutofillServerCommunication,Translate']});
  await runCase('desktop-solo', false, (page, row) => cpuCase(page, row, 'solo'));
  await runCase('mobile-duos', true, (page, row) => cpuCase(page, row, 'duos'));
  await runCase('legacy-cpu', false, (page, row) => legacyCase(page, row, false));
  await runCase('legacy-human', true, (page, row) => legacyCase(page, row, true));
  await runCase('champion-final', false, finalsCase);
  if (args.has('--human')) await runCase('human-input', false, humanCase);
  report.humanInput = args.has('--human') ? 'requested' : 'not-requested (enable with --human)';
  report.status = report.cases.every(row => row.status === 'passed') ? 'passed' : 'failed';
} catch (error) {
  report.status = 'failed';
  report.failure = error.stack || String(error);
} finally {
  if (browser) await browser.close();
  await flush();
  console.log(JSON.stringify({status: report.status, report: path.join(out, 'report.json')}));
  if (report.status !== 'passed') process.exitCode = 1;
}
