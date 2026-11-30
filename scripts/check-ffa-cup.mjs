import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';

// Use the existing application URL and disposable contexts; never start a server.
const args = new Set(process.argv.slice(2));
for (const arg of args) assert.ok(arg === '--local', 'Unknown argument: ' + arg);
const url = new URL(process.env.FFA_CUP_URL || 'http://127.0.0.1:5173/');
const save = 'glorton-form-cup-v1';
const out = path.resolve(process.env.FFA_CUP_OUT || path.join('artifacts', 'ffa-cup', new Date().toISOString().replace(/[:.]/g, '-')));
const matchTimeout = 420000;
const desktop = {width: 1440, height: 1000};
const mobile = {width: 390, height: 844};
const landscape = {width: 844, height: 390};
const rounds = [5, 4, 1, 3];
const report = {url: url.href, out, mode: 'fresh-isolated-contexts', status: 'running', cases: []};
const button = (page, action, value) => page.locator('[data-cup="' + action + '"]:not([inert] *)' + (value === undefined ? '' : '[data-value="' + value + '"]')).filter({visible: true}).first();
const click = (page, action, value) => button(page, action, value).click();
const rawSave = page => page.evaluate(key => localStorage.getItem(key), save);
const flush = () => writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
let browser;
await mkdir(out, {recursive: true});

async function screenshot(page, row, label, layout = true) {
  await page.evaluate(() => document.fonts.ready);
  if (layout) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal viewport overflow: ' + label);
  const file = path.join(out, row.name + '-' + label + '.png');
  await page.screenshot({path: file, fullPage: true, timeout: 15000});
  row.screenshots.push({label, file, viewport: page.viewportSize()});
}

async function runCase(name, viewport, test, touch = false) {
  const row = {name, viewport, status: 'running', screenshots: [], errors: [], blocked: []};
  report.cases.push(row);
  let context, page;
  try {
    context = await browser.newContext({viewport, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, serviceWorkers: 'block'});
    await context.route('**/*', route => {
      const request = route.request(), target = new URL(request.url());
      const asset = target.pathname === url.pathname || /^\/(src|node_modules|@vite|@id)\//.test(target.pathname) || /\.(ts|js|mjs|css|json|svg|png|webp|jpe?g|gif|woff2?|ttf|ogg|mp3|wav|wasm|ico|map)$/i.test(target.pathname);
      if (target.origin !== url.origin || request.method() !== 'GET' || /^(?:\/(?:api|rpc|socket)(?:\/|$)|\/__)/.test(target.pathname) || !asset) {
        row.blocked.push({kind: 'http', method: request.method(), url: request.url()});
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => {
      const target = new URL(socket.url());
      row.blocked.push({kind: 'websocket', url: target.origin + target.pathname});
      // Never connect upstream. Keep the local HMR socket inert to avoid reload loops.
      if (target.host !== url.host) socket.close();
    });
    await context.addInitScript(() => { navigator.sendBeacon = () => false; });
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(30000);
    page.on('pageerror', error => row.errors.push({kind: 'pageerror', message: error.stack || error.message}));
    page.on('console', message => {
      if (message.type() === 'error' && !/^\[vite\].*(websocket|WebSocket)/.test(message.text())) row.errors.push({kind: 'console', message: message.text()});
    });
    await page.goto(url.href, {waitUntil: 'domcontentloaded'});
    assert.equal(await rawSave(page), null, 'Disposable context inherited a cup');
    await page.locator('[data-action=tournament]').click();
    await loadModules(page);
    await test(page, row);
    assert.deepEqual(row.errors, [], 'Browser runtime or console errors');
    row.status = 'passed';
  } catch (error) {
    row.status = 'failed';
    row.failure = error.stack || String(error);
    if (page && !page.isClosed()) {
      await screenshot(page, row, 'failure', false).catch(error => { row.screenshotError = String(error); });
      row.lastState = await page.evaluate(key => ({url: location.href, text: document.body.innerText.slice(-14000), cup: localStorage.getItem(key), audit: window.ffaCupAudit}), save).catch(() => null);
    }
  } finally {
    if (context) await context.close().catch(error => { row.status = 'failed'; row.cleanupError = String(error); });
    await flush();
    console.log(JSON.stringify(row));
  }
}

async function loadModules(page) {
  await page.evaluate(async key => {
    const activeURL = pathname => {
      const entry = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === pathname).at(-1);
      if (!entry) throw Error('Active module not observed: ' + pathname);
      return entry.name;
    };
    const urls = Object.fromEntries(['tournament', 'tournament-battle', 'tournament-flow', 'game/engine'].map(name => [name, activeURL('/src/' + name + '.ts')]));
    const [tournament, battle, flow, engine] = await Promise.all([import(urls.tournament), import(urls['tournament-battle']), import(urls['tournament-flow']), import(urls['game/engine'])]);
    window.ffaCupModules = {tournament, battle, flow, engine, urls, restore: () => {
      const data = JSON.parse(localStorage.getItem(key));
      if (!data) throw Error('Missing cup archive');
      const cup = tournament.createCup(data.seed, data.level, data.player, data.format, false, {size: data.rosterSize, teammate: data.teammate, nameVersion: data.nameVersion});
      data.games.forEach((games, id) => games.forEach((winner, index) => tournament.recordGame(cup, id, winner, data.runnerUps?.[id]?.[index] ?? undefined)));
      return cup;
    }};
  }, save);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const {tournament, restore} = window.ffaCupModules, cup = restore();
    return {cup, names: Object.fromEntries(cup.roster.map(entry => [entry.id, entry.name])), members: Object.fromEntries((cup.teams || cup.roster).map(entry => [entry.id, tournament.cupMembers(cup, entry.id)]))};
  });
}

async function instrument(page, qualify) {
  await page.evaluate(qualify => {
    const {engine: {ArenaEngine}, battle, urls} = window.ffaCupModules;
    if (window.__ARENA__?.engine && window.__ARENA__.engine.constructor !== ArenaEngine) throw Error('Engine hook resolved a different module instance');
    const audit = window.ffaCupAudit = {moduleURLs: urls, rounds: [], writes: []};
    const entries = new WeakMap(), step = ArenaEngine.prototype.step;
    ArenaEngine.prototype.step = function(...inputs) {
      const paused = this.paused, before = this.fighters.map(fighter => fighter.x);
      const result = step.apply(this, inputs);
      if (paused) return result;
      let round = entries.get(this);
      if (!round) {
        round = {config: structuredClone(this.config), frames: 0, activeInputFrames: this.fighters.map(() => 0), motionInputFrames: this.fighters.map(() => 0), terminal: null};
        entries.set(this, round);
        audit.rounds.push(round);
      }
      round.frames++;
      for (let slot = 0; slot < this.fighters.length; slot++) {
        if (inputs[0]?.[slot] && Object.values(inputs[0][slot]).some(Boolean)) {
          round.activeInputFrames[slot]++;
          if (this.phase === 'playing' && before[slot] !== this.fighters[slot].x) round.motionInputFrames[slot]++;
        }
      }
      if (!round.terminal) {
        const outcome = battle.judgeCupGame(this, this.config.stocks === 1 ? 1 : 0, qualify);
        if (outcome !== null) round.terminal = {hash: this.stateHash(), frames: round.frames, outcome, runnerUp: qualify && outcome !== 'tie' ? battle.cupRunnerUp(this) : null, gameMs: this.timeMs, seed: this.config.seed, stocks: this.fighters.map(fighter => fighter.stocks), damage: this.fighters.map(fighter => fighter.damage)};
      }
      return result;
    };
    for (const method of ['setItem', 'removeItem', 'clear']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function(...values) {
        if (this === localStorage) audit.writes.push({method, key: values[0] ?? null});
        return original.apply(this, values);
      };
    }
  }, qualify);
}

async function draw(page, format, seed = 42, player, teammate) {
  await click(page, 'format', format);
  if (player !== undefined) {
    await click(page, 'join');
    await click(page, 'pick', player);
  }
  if (teammate !== undefined) await page.locator('select[data-cup-teammate]').selectOption(teammate);
  await page.evaluate(seed => {
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => {
      if (array instanceof Uint32Array && array.length === 1) { array[0] = seed; return array; }
      return original(array);
    };
    window.restoreFfaRandom = () => { crypto.getRandomValues = original; };
  }, seed);
  try { await click(page, 'draw'); } finally { await page.evaluate(() => window.restoreFfaRandom()); }
}

async function assertRoster(page, format) {
  const {cup, members} = await snapshot(page), archive = JSON.parse(await rawSave(page));
  assert.equal(cup.format ?? 'solo', format);
  assert.equal(cup.rosterSize, 32, 'New UI cup did not use 32 entrants');
  assert.equal(archive.rosterSize, 32, 'Roster size not persisted');
  assert.equal(cup.roster.length, 32);
  assert.equal(new Set(cup.roster.map(entry => entry.id)).size, 32, 'Duplicate entrant identities');
  assert.ok(cup.roster.every(entry => typeof entry.name === 'string' && entry.name.length > 0));
  assert.ok(new Set(cup.roster.map(entry => entry.name)).size > 1, 'Nicknames were not varied');
  assert.ok(new Set(cup.roster.map(entry => entry.skin)).size > 1, 'Skins were not varied');
  assert.ok(cup.roster.every(entry => typeof entry.skin === 'string' && entry.skin.length > 0), 'Roster missing skins');
  assert.ok(new Set(cup.roster.map(entry => entry.character + ':' + entry.form)).size < 32, 'Repeated professions were not represented');
  if (format === 'duos') {
    for (const team of cup.teams) assert.deepEqual(members[team.id], team.members.map(id => cup.roster.find(entry => entry.id === id)), 'cupMembers did not resolve team members from the instance roster');
  } else {
    for (const entry of cup.roster) assert.deepEqual(members[entry.id], [entry], 'cupMembers did not resolve the instance roster');
  }
  assert.ok(archive.games.every(games => Array.isArray(games) && games.every(winner => typeof winner === 'string')), 'Legacy string-array games archive changed');
  assert.equal(cup.matches.length, format === 'solo' ? 31 : 15);
  return cup;
}

async function assertFfaCards(page, row, captureRounds = false) {
  const {cup} = await snapshot(page);
  assert.deepEqual(cup.matches.map(match => match.id), Array.from({length: 15}, (_, id) => id));
  assert.deepEqual(cup.matches.map(match => match.round), [...Array(8).fill(5), ...Array(4).fill(4), ...Array(2).fill(1), 3]);
  assert.ok(cup.matches.every(match => match.seats.length === 4));
  const cards = page.locator('article.cup-match');
  assert.equal(await cards.count(), 15, 'FFA bracket missing cards');
  for (let id = 0; id < 15; id++) {
    assert.equal(await cards.nth(id).locator('.cup-seat').count(), 4, 'Match ' + id + ' is missing seats');
    assert.equal((await cards.nth(id).locator('.cup-match-head b').innerText()).trim(), '#' + String(id + 1).padStart(2, '0'));
  }
  for (const round of rounds) {
    if (await button(page, 'round', round).isVisible()) {
      await click(page, 'round', round);
      assert.equal(await button(page, 'round', round).getAttribute('aria-pressed'), 'true');
    } else continue;
    assert.equal(await page.locator('.cup-round[data-current="true"] article.cup-match').count(), round === 5 ? 8 : round === 4 ? 4 : round === 1 ? 2 : 1);
    if (captureRounds) await screenshot(page, row, 'round-' + round + '-' + page.viewportSize().width);
  }
  if (await button(page, 'round', 5).isVisible()) await click(page, 'round', 5);
  row.fourSeatCards = 15;
}

async function playing(page) {
  await page.waitForFunction(() => window.__ARENA__?.engine?.phase === 'playing' && !window.__ARENA__.engine.paused, null, {timeout: 30000});
}

async function unchanged(page, before) {
  assert.equal(await rawSave(page), before, 'Playback changed the cup archive');
  assert.deepEqual(await page.evaluate(() => window.ffaCupAudit.writes), [], 'Playback attempted a local save write');
}

async function revealReplay(page) {
  if (await button(page, 'round', 5).isVisible()) await click(page, 'round', 5);
  const replay = button(page, 'replay', '0:0');
  // A replay button can be nested in a closed details element.
  const attached = page.locator('[data-cup=replay][data-value="0:0"]:not([inert] *)').first();
  await attached.waitFor({state: 'attached'});
  const details = attached.locator('xpath=ancestor::details');
  if (await details.count() && !await details.evaluate(element => element.open)) await details.locator('summary').click();
  await replay.waitFor({state: 'visible'});
}

async function replayControls(page, row) {
  await playing(page);
  const speed = async () => {
    const text = await button(page, 'replay-speed').innerText(), match = text.match(/\b([124])\b/);
    assert.ok(match, 'Missing replay speed: ' + text);
    return Number(match[1]);
  };
  assert.equal(await speed(), 1);
  row.speeds = [1];
  for (const expected of [2, 4, 1, 2, 4]) {
    await click(page, 'replay-speed');
    assert.equal(await speed(), expected);
    row.speeds.push(expected);
  }
  await page.locator('[data-action=pause]').click();
  await page.locator('[role=dialog]').waitFor();
  const frozen = () => page.evaluate(() => ({hash: window.__ARENA__.engine.stateHash(), time: window.__ARENA__.engine.timeMs, frames: window.ffaCupAudit.rounds.at(-1).frames, paused: window.__ARENA__.engine.paused}));
  const before = await frozen();
  assert.equal(before.paused, false, 'Replay pause should leave engine input state intact');
  await page.waitForTimeout(300);
  assert.deepEqual(await frozen(), before, 'Paused replay kept stepping');
  await screenshot(page, row, 'replay-paused');
  await page.locator('[data-action=resume]').click();
  await page.waitForFunction(time => window.__ARENA__.engine.timeMs > time, before.time);
  row.pauseResume = true;
  await screenshot(page, row, 'replay-4x');
}

async function finishReplay(page, row) {
  const deadline = Date.now() + matchTimeout;
  for (let extra = 0; extra <= 8; extra++) {
    const remaining = deadline - Date.now();
    assert.ok(remaining > 0, 'Replay exceeded total timeout');
    await page.waitForFunction(() => !!document.querySelector('[role=dialog] [data-cup=replay-again]'), null, {timeout: remaining});
    const text = await page.locator('[role=dialog]').innerText();
    assert.ok(!text.includes('\u56de\u653e\u6821\u9a8c\u672a\u901a\u8fc7'), 'Replay reported a terminal mismatch');
    if (!await button(page, 'replay-next').isVisible()) {
      assert.ok(text.includes('\u56de\u653e\u7ed3\u675f'), 'Missing recorded replay completion status');
      row.overtime = extra;
      await screenshot(page, row, 'replay-result');
      const audited = await page.evaluate(() => window.ffaCupAudit.rounds);
      assert.ok(audited.length && audited.every(round => round.terminal), 'Missing replay terminal evidence');
      return audited.map(round => round.terminal);
    }
    assert.ok(extra < 8, 'Too many replay overtime rounds');
    await click(page, 'replay-next');
  }
}

async function quickReplayCase(page, row) {
  for (const format of ['solo', 'duos', 'ffa']) assert.ok(await button(page, 'format', format).isVisible());
  await click(page, 'format', 'ffa');
  await screenshot(page, row, 'setup-ffa');
  await draw(page, 'ffa');
  const initial = await assertRoster(page, 'ffa');
  assert.equal(new Set(initial.matches.slice(0, 8).flatMap(match => match.seats)).size, 32);
  await assertFfaCards(page, row);
  await screenshot(page, row, 'bracket-32');
  await instrument(page, true);
  await click(page, 'quick', 0);
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.games[0]?.length === 1, save, {timeout: matchTimeout});
  await button(page, 'stats-close').waitFor();
  await click(page, 'stats-close');
  await button(page, 'replay', '0:0').waitFor();
  const before = await rawSave(page), archive = JSON.parse(before), state = await snapshot(page);
  assert.equal(archive.games.flat().length, 1, 'Quick unexpectedly played other fixtures');
  assert.equal(archive.runnerUps.length, 15);
  assert.ok(archive.runnerUps.every((values, id) => Array.isArray(values) && values.length === archive.games[id].length), 'Runner-up archive is not parallel to games');
  const winner = archive.games[0][0], runnerUp = archive.runnerUps[0][0];
  assert.equal(typeof runnerUp, 'string');
  assert.notEqual(winner, runnerUp);
  assert.deepEqual(state.cup.matches[0].qualified, [winner, runnerUp]);
  assert.equal(state.cup.matches[0].games[0].runnerUp, runnerUp);
  for (const id of [winner, runnerUp]) {
    assert.ok(initial.matches[0].seats.includes(id));
    assert.equal(state.cup.matches.slice(8, 12).flatMap(match => match.seats).filter(seat => seat === id).length, 1, 'Qualifier did not advance exactly once');
    const target = state.cup.matches.slice(8, 12).find(match => match.seats.includes(id));
    assert.ok((await page.locator('article.cup-match').nth(target.id).textContent()).includes(state.names[id]), 'Advanced name missing from round-of-16 card');
  }
  const audited = await page.evaluate(() => window.ffaCupAudit.rounds);
  assert.ok(audited.length && audited.every(round => round.terminal), 'Quick missing real terminal engine evidence');
  assert.ok(audited.every(round => round.config.characters.length === 4 && round.config.ai.every(Boolean) && new Set(round.config.teams).size === 4), 'Quick was not a four-way AI match');
  row.baseline = audited.map(round => round.terminal);
  assert.equal(row.baseline.at(-1).outcome, initial.matches[0].seats.indexOf(winner));
  assert.equal(row.baseline.at(-1).runnerUp, initial.matches[0].seats.indexOf(runnerUp));
  assert.deepEqual(archive.replays[0][0].rounds.map(round => ({hash: round.hash, frames: round.frames})), row.baseline.map(round => ({hash: round.hash, frames: round.frames})));
  row.naturalQuick = {match: 0, qualified: [winner, runnerUp], savedRecording: true};
  await screenshot(page, row, 'two-qualified');
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('[data-action=tournament]').click();
  await loadModules(page);
  assert.equal(await rawSave(page), before, 'Restore rewrote the archive');
  assert.deepEqual(await snapshot(page), state, 'Restored roster or bracket changed');
  const restored = await page.evaluate(() => new window.ffaCupModules.flow.CupFlow(() => {}, () => {}).cup);
  assert.ok(restored, 'Actual CupFlow failed to restore');
  assert.deepEqual(restored.matches[0].qualified, [winner, runnerUp]);
  assert.deepEqual(restored.roster, state.cup.roster);
  await instrument(page, true);
  await revealReplay(page);
  await screenshot(page, row, 'restored');
  await click(page, 'replay', '0:0');
  await replayControls(page, row);
  const actual = await finishReplay(page, row);
  assert.deepEqual(actual, row.baseline, 'Replay terminal hashes, frames, rankings or state differ from quick');
  await unchanged(page, before);
  row.replayTerminal = actual;
  await click(page, 'replay-again');
  await playing(page);
  await page.locator('[data-action=pause]').click();
  await click(page, 'board');
  await revealReplay(page);
  await unchanged(page, before);
  row.restoreReplayControlsAndZeroWrites = true;
  await screenshot(page, row, 'returned');
}

async function responsiveCase(page, row) {
  await draw(page, 'ffa', 92);
  await assertRoster(page, 'ffa');
  await assertFfaCards(page, row, true);
  await page.setViewportSize(landscape);
  await assertFfaCards(page, row, true);
  row.viewports = [mobile, landscape];
}

async function chooseHuman(page, format) {
  return page.evaluate(format => {
    const {tournament: {createCup, ENTRANTS, playerSide}, battle: {makeCupConfig}} = window.ffaCupModules;
    for (let seed = 42; seed < 106; seed++) for (const entrant of ENTRANTS) {
      const options = {size: 32, teammate: format === 'duos' ? entrant.id : undefined};
      const cup = createCup(seed, 7, entrant.id, format, false, options), side = playerSide(cup);
      const match = cup.matches.find(match => match.seats.includes(side) && match.seats.every(Boolean));
      if (!match) continue;
      const config = makeCupConfig(cup, match, 0), seat = config.ai.indexOf(false);
      if (seat > 0 && config.ai.filter(ai => !ai).length === 1) return {seed, player: entrant.id, teammate: options.teammate, id: match.id, seat, config};
    }
    throw Error('No deterministic non-zero human seat found');
  }, format);
}

async function observeHuman(page, row, expected) {
  await playing(page);
  const config = await page.evaluate(() => structuredClone(window.__ARENA__.engine.config));
  for (const key of ['characters', 'forms', 'skins', 'teams', 'ai', 'seed', 'stage']) assert.deepEqual(config[key], expected.config[key], 'Actual battle config differs: ' + key);
  assert.equal(config.characters.length, 4);
  assert.equal(config.ai.filter(ai => !ai).length, 1);
  assert.equal(config.ai.indexOf(false), expected.seat);
  assert.ok(expected.seat > 0);
  assert.equal(await page.locator('.fighter-hud:not(.vacant)').count(), 4);
  const key = await page.evaluate(() => window.__ARENA__.input.bindings[0].left);
  assert.equal(typeof key, 'string', 'Missing local player-one keyboard binding');
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(seat => window.ffaCupAudit.rounds.some(round => round.activeInputFrames[seat] >= 12 && round.motionInputFrames[seat] > 0), expected.seat, {timeout: 10000});
  } finally { await page.keyboard.up(key); }
  const observed = await page.evaluate(() => window.ffaCupAudit.rounds);
  assert.ok(observed.length > 0);
  assert.ok(observed.every(round => round.activeInputFrames.every((frames, seat) => seat === expected.seat || frames === 0)), 'Human controls leaked into other seats');
  row.human = {seat: expected.seat, key, config, observation: observed.map(({activeInputFrames, motionInputFrames}) => ({activeInputFrames, motionInputFrames})), method: 'real-keyboard-and-read-only-engine-observation'};
  await screenshot(page, row, 'nonzero-human-seat');
  if (row.name === 'nonzero-human-ffa') {
    await page.setViewportSize(landscape);
    await screenshot(page, row, 'battle-landscape');
  }
  await page.locator('[data-action=pause]').click();
  await click(page, 'board');
}

async function humanFfaCase(page, row) {
  const expected = await chooseHuman(page, 'ffa');
  await draw(page, 'ffa', expected.seed, expected.player);
  await assertRoster(page, 'ffa');
  await instrument(page, true);
  await click(page, 'mine');
  await observeHuman(page, row, expected);
}

async function duosCase(page, row) {
  const expected = await chooseHuman(page, 'duos');
  await click(page, 'format', 'duos');
  await click(page, 'join');
  const select = page.locator('select[data-cup-teammate]');
  assert.equal(await select.locator('option[value=""]').count(), 1, 'Missing random teammate option');
  assert.equal(await select.inputValue(), '', 'AI teammate must default to random');
  await click(page, 'pick', expected.player);
  await select.selectOption(expected.teammate);
  await screenshot(page, row, 'setup-teammate');
  await draw(page, 'duos', expected.seed, expected.player, expected.teammate);
  const cup = await assertRoster(page, 'duos'), before = await rawSave(page);
  assert.equal(cup.teammate, expected.teammate);
  assert.equal(JSON.parse(before).teammate, expected.teammate);
  assert.equal(cup.teams.length, 16);
  assert.ok(new Set(cup.teams.map(team => team.name)).size > 1);
  const team = cup.teams.find(team => team.members.includes(cup.player));
  assert.ok(team, 'Player team missing');
  const members = cup.roster.filter(entry => team.members.includes(entry.id));
  assert.equal(members.length, 2);
  assert.notEqual(members[0].id, members[1].id);
  assert.equal(members[0].character, members[1].character);
  assert.equal(members[0].form, members[1].form);
  for (const team of cup.teams) {
    const names = team.members.map(id => cup.roster.find(entry => entry.id === id).name);
    assert.notEqual(team.name, names.join(' + '), 'Team name was derived from member names');
  }
  const list = page.locator('.cup-team-list');
  assert.equal(await list.locator('li').count(), 16);
  const namesBefore = await list.textContent();
  await screenshot(page, row, 'same-profession-team');
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('[data-action=tournament]').click();
  await loadModules(page);
  assert.equal(await rawSave(page), before, 'Refresh changed teammate selection or team archive');
  assert.deepEqual((await snapshot(page)).cup.teams, cup.teams, 'Random team names changed on refresh');
  assert.equal(await page.locator('.cup-team-list').textContent(), namesBefore);
  const restored = await page.evaluate(() => new window.ffaCupModules.flow.CupFlow(() => {}, () => {}).cup);
  assert.equal(restored?.teammate, expected.teammate);
  assert.deepEqual(restored.teams, cup.teams);
  row.teammate = {template: expected.teammate, members, teamName: team.name, stableAfterRefresh: true};
  await instrument(page, false);
  await click(page, 'mine');
  await observeHuman(page, row, expected);
}

async function soloDefaultCase(page, row) {
  assert.equal(await button(page, 'format', 'solo').getAttribute('aria-pressed'), 'true');
  // Do not set a size: this assertion exercises the actual UI default.
  await click(page, 'draw');
  const cup = await assertRoster(page, 'solo');
  assert.equal(new Set(cup.matches.slice(0, 16).flatMap(match => match.seats)).size, 32);
  row.rosterSize = 32;
  await screenshot(page, row, 'default-32');
}

async function syntheticFinalCase(page, row) {
  row.evidenceKind = 'synthetic-recordGame-results-only; not natural match evidence';
  const fixture = await page.evaluate(key => {
    const {tournament: {createCup, recordGame}} = window.ffaCupModules;
    const cup = createCup(92, 7, null, 'ffa', false, {size: 32});
    for (const match of cup.matches.slice(0, 14)) recordGame(cup, match.id, match.seats[0], match.seats[1]);
    const final = cup.matches[14], seats = [...final.seats];
    const winners = [seats[0], seats[1], seats[2], seats[3], seats[0]];
    const checkpoints = [];
    for (const winner of winners) {
      recordGame(cup, 14, winner);
      checkpoints.push({games: final.games.length, winner: final.winner});
    }
    localStorage.setItem(key, JSON.stringify({seed: cup.seed, level: cup.level, player: cup.player, format: 'ffa', rosterSize: 32, teammate: cup.teammate ?? null, games: cup.matches.map(match => match.games.map(game => game.winner)), runnerUps: cup.matches.map(match => match.games.map(game => game.runnerUp ?? null))}));
    return {seats, winners, checkpoints, final, roster: cup.roster, qualified: cup.matches.slice(0, 14).map(match => match.qualified)};
  }, save);
  assert.deepEqual(fixture.checkpoints.slice(0, 4).map(point => point.winner), [null, null, null, null]);
  assert.equal(fixture.checkpoints[4].winner, fixture.seats[0]);
  assert.equal(fixture.final.games.length, 5);
  assert.ok(fixture.final.games.every(game => game.runnerUp === undefined));
  assert.ok(fixture.qualified.every(ids => ids.length === 2));
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('[data-action=tournament]').click();
  await loadModules(page);
  await page.locator('.cup-podium').waitFor();
  const restored = await page.evaluate(() => new window.ffaCupModules.flow.CupFlow(() => {}, () => {}).cup);
  assert.ok(restored, 'Five-game final failed actual CupFlow restore');
  assert.deepEqual(restored.matches[14].games.map(game => game.winner), fixture.winners);
  assert.equal(restored.matches[14].winner, fixture.seats[0]);
  assert.deepEqual(restored.roster, fixture.roster);
  const champion = fixture.roster.find(entry => entry.id === fixture.seats[0]);
  assert.ok((await page.locator('.cup-podium').textContent()).includes(champion.name), 'Champion UI missing the winning roster nickname');
  await assertFfaCards(page, row);
  if (await button(page, 'round', 3).isVisible()) await click(page, 'round', 3);
  const card = page.locator('article.cup-match').nth(14);
  assert.equal(await card.locator('.cup-log li').count(), 5);
  assert.deepEqual(await card.locator('.cup-seat-end b').allTextContents(), ['2', '1', '1', '1'], 'Final score does not match the five synthetic results');
  row.synthetic = {winners: fixture.winners, champion: champion.id, games: 5, checkpoints: fixture.checkpoints, naturallyPlayed: false};
  await screenshot(page, row, 'synthetic-five-game-champion');
  await page.setViewportSize(mobile);
  await screenshot(page, row, 'synthetic-champion-mobile');
  await page.setViewportSize(landscape);
  await screenshot(page, row, 'synthetic-champion-landscape');
}

try {
  browser = await chromium.launch({headless: true, executablePath: process.env.ARENA_BROWSER || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--no-first-run', '--no-default-browser-check', '--metrics-recording-only', '--disable-domain-reliability', '--disable-features=MediaRouter,OptimizationHints,AutofillServerCommunication,Translate']});
  await runCase('desktop-ffa-quick-replay', desktop, quickReplayCase);
  await runCase('responsive-ffa', mobile, responsiveCase, true);
  await runCase('nonzero-human-ffa', desktop, humanFfaCase);
  await runCase('duos-same-profession-ai', mobile, duosCase, true);
  await runCase('solo-default-32', desktop, soloDefaultCase);
  await runCase('synthetic-five-game-final', desktop, syntheticFinalCase);
  report.status = report.cases.every(row => row.status === 'passed') ? 'passed' : 'failed';
} catch (error) {
  report.status = 'failed';
  report.failure = error.stack || String(error);
} finally {
  if (browser) await browser.close().catch(error => { report.status = 'failed'; report.cleanupError = String(error); });
  await flush();
  console.log(JSON.stringify({status: report.status, report: path.join(out, 'report.json')}));
  if (report.status !== 'passed') process.exitCode = 1;
}
