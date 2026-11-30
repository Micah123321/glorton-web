import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';

// This runner only visits the existing app using disposable browser storage.
const args = new Set(process.argv.slice(2));
for (const arg of args) assert.ok(['--local','--solo'].includes(arg), 'Unknown argument: ' + arg);
const url = new URL('http://127.0.0.1:5173/');
const saveKey = 'glorton-form-cup-v1';
const out = path.resolve('artifacts', 'cup-stats', new Date().toISOString().replace(/[:.]/g, '-'));
const timeout = 420000;
const viewports = [
  {name: 'desktop', width: 1440, height: 1000},
  {name: 'mobile', width: 390, height: 844},
  {name: 'landscape', width: 844, height: 390},
];
const fields = ['kills', 'deaths', 'damage', 'assists'];
const labels = {
  headers: ['\u9009\u624b', '\u51fb\u6740', '\u6b7b\u4ea1', '\u4f24\u5bb3', '\u52a9\u653b'],
  main: '\u672c\u5c40\u6570\u636e', extra: '\u52a0\u8d5b',
  stats: '\u5bf9\u5c40\u6570\u636e', replayEnd: '\u56de\u653e\u7ed3\u675f',
  replayError: '\u56de\u653e\u6821\u9a8c\u672a\u901a\u8fc7',
};
const report = {
  url: url.href, out, startedAt: new Date().toISOString(), status: 'running',
  isolation: 'new browser, fresh contexts, no persistent profile, GET assets only, no upstream WebSockets',
  observation: 'read actual collector and engine; no combat hooks or outcome mutations',
  visualReview: 'pending: inspect the generated viewport screenshots before UI acceptance', cases: [],
};
const button = (page, action, value) => page.locator('[data-cup="' + action + '"]:not([inert] *)' + (value === undefined ? '' : '[data-value="' + value + '"]')).filter({visible: true}).first();
const click = (page, action, value) => button(page, action, value).click();
const rawSave = page => page.evaluate(key => localStorage.getItem(key), saveKey);
const flush = () => writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
let browser;
await mkdir(out, {recursive: true});

async function capture(page, row, label, checkLayout = true) {
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(out, row.name + '-' + label + '.png');
  await page.screenshot({path: file, fullPage: false, animations: 'disabled', timeout: 15000});
  const layout = await page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role=dialog]')].find(node => node.getClientRects().length);
    const box = dialog?.getBoundingClientRect();
    const visibleTables = [...document.querySelectorAll('.cup-stats')].filter(node => node.getClientRects().length);
    return {
      width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth,
      dialog: box ? {x: box.x, y: box.y, width: box.width, height: box.height} : null,
      tables: visibleTables.map(table => {
        const rect = table.getBoundingClientRect();
        return {
          x: rect.x, right: rect.right, width: rect.width, overflow: table.scrollWidth - table.clientWidth,
          cells: [...table.querySelectorAll('td[data-stat]')].map(cell => {
            const box = cell.getBoundingClientRect(), style = getComputedStyle(cell);
            return {seat: cell.closest('tr').getAttribute('data-stats-seat'), stat: cell.getAttribute('data-stat'),
              x: box.x, right: box.right, overflow: cell.scrollWidth - cell.clientWidth, font: style.font, color: style.color};
          }),
        };
      }),
    };
  });
  row.screenshots.push({label, file, viewport: page.viewportSize(), fullViewport: true, layout});
  if (checkLayout) {
    assert.ok(layout.documentWidth <= layout.width + 1, 'Horizontal document overflow: ' + label);
    if (layout.dialog) {
      assert.ok(layout.dialog.x >= -1 && layout.dialog.y >= -1, 'Dialog starts outside the viewport: ' + label);
      assert.ok(layout.dialog.x + layout.dialog.width <= layout.width + 1 && layout.dialog.y + layout.dialog.height <= layout.height + 1, 'Dialog extends outside the viewport: ' + label);
    }
    for (const table of layout.tables) {
      assert.ok(table.x >= -1 && table.right <= layout.width + 1, 'Statistics table is clipped horizontally: ' + label);
      assert.ok(table.overflow <= 1, 'Statistics cell content overflows its table: ' + label);
      for (const cell of table.cells) {
        assert.ok(cell.x >= -1 && cell.right <= layout.width + 1 && cell.overflow <= 1,
          'Numeric cell is clipped: ' + label + ', seat ' + cell.seat + ', ' + cell.stat);
      }
    }
  }
}

async function reachable(locator, label) {
  await locator.waitFor({state: 'visible'});
  assert.ok(await locator.isEnabled(), 'Disabled control: ' + label);
  await locator.scrollIntoViewIfNeeded();
  await locator.click({trial: true});
  assert.ok(await locator.evaluate(element => {
    const rect = element.getBoundingClientRect(), x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && !!hit && element.contains(hit);
  }), 'Control is clipped or covered: ' + label);
}

async function captureAll(page, row, state, action) {
  const original = page.viewportSize();
  for (const viewport of viewports) {
    await page.setViewportSize({width: viewport.width, height: viewport.height});
    await page.evaluate(() => {
      for (const node of document.querySelectorAll('[role=dialog], [role=dialog] *')) if (node.scrollTop) node.scrollTop = 0;
      window.scrollTo(0, 0);
    });
    await capture(page, row, state + '-' + viewport.name);
    if (action) {
      await reachable(button(page, action), state + ': ' + action);
      if (viewport.name === 'landscape') await capture(page, row, state + '-' + viewport.name + '-controls');
    }
  }
  await page.setViewportSize(original);
}

async function loadModules(page) {
  await page.evaluate(async () => {
    const names = ['tournament', 'tournament-flow', 'tournament-battle', 'game/engine', 'game/combat-stats', 'game/forms'];
    const urls = Object.fromEntries(names.map(name => {
      const pathname = '/src/' + name + '.ts';
      const observed = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === pathname).at(-1);
      if (!observed) throw Error('Active application module was not observed: ' + pathname);
      return [name, observed.name];
    }));
    const modules = await Promise.all(names.map(name => import(urls[name])));
    window.cupStatsModules = Object.fromEntries(names.map((name, index) => [name, modules[index]]));
    window.cupStatsModules.urls = urls;
  });
}

async function cupSnapshot(page, id = 0) {
  return page.evaluate(id => {
    const modules = window.cupStatsModules;
    const cup = new modules['tournament-flow'].CupFlow(() => {}, () => {}).cup;
    if (!cup) throw Error('CupFlow did not restore the archive');
    const match = cup.matches[id];
    const entrants = match.seats.flatMap(seat => modules.tournament.cupMembers(cup, seat));
    const identities = entrants.map((entrant, slot) => ({
      id: entrant.id, name: entrant.name, character: entrant.character, form: entrant.form,
      formName: modules['game/forms'].getForm(entrant.character, entrant.form).name,
      team: cup.format === 'duos' ? Math.floor(slot / 2) : slot,
      teamName: cup.format === 'duos' ? modules.tournament.cupSideName(cup, match.seats[Math.floor(slot / 2)]) : null,
      mine: entrant.id === cup.player,
    }));
    return {cup, match, identities};
  }, id);
}

async function assertTables(page, expectedRounds, identities, scope = page.locator('[role=dialog]')) {
  const tables = scope.locator('.cup-stats');
  assert.equal(await tables.count(), expectedRounds.length, 'Missing round statistics tables');
  const observed = [];
  for (let index = 0; index < expectedRounds.length; index++) {
    const expected = expectedRounds[index];
    const table = tables.nth(index);
    const data = await table.evaluate(element => ({
      caption: element.querySelector('caption')?.textContent?.trim(),
      headers: [...element.querySelectorAll('thead th')].map(node => node.textContent.trim()),
      rows: [...element.querySelectorAll('tr[data-stats-seat]')].map(row => ({
        seat: row.getAttribute('data-stats-seat'), team: row.getAttribute('data-team'),
        identity: row.querySelector('th[scope=row]')?.textContent?.trim(),
        nickname: row.querySelector('th strong')?.textContent?.trim(),
        mine: row.classList.contains('cup-stats-mine'),
        cells: Object.fromEntries(['kills', 'deaths', 'damage', 'assists'].map(key => [key, [...row.querySelectorAll('td[data-stat="' + key + '"]')].map(cell => cell.textContent.trim())])),
      })),
    }));
    assert.deepEqual(data.headers, labels.headers, 'Statistics headers changed');
    assert.equal(data.caption, expected.extra ? labels.extra + ' ' + expected.extra + ' \u6570\u636e' : labels.main, 'Wrong normal/overtime caption');
    assert.equal(data.rows.length, identities.length, 'Individual fighter rows are missing');
    assert.equal(expected.stats.length, identities.length, 'Stored stats are not in fighter order');
    for (let seat = 0; seat < identities.length; seat++) {
      const actual = data.rows[seat], identity = identities[seat], stats = expected.stats[seat];
      assert.equal(actual.seat, String(seat), 'Fighter seat order changed');
      assert.equal(actual.team, String(identity.team), 'Wrong fighter team grouping');
      assert.ok(actual.nickname?.startsWith(identity.name), 'Wrong nickname for fighter ' + seat);
      assert.ok(actual.identity?.includes(identity.formName), 'Fighter form identity is missing');
      if (identity.teamName) assert.ok(actual.identity.includes(identity.teamName), 'Duos row lost its team name');
      assert.equal(actual.mine, identity.mine, 'Wrong player identity marker');
      for (const field of fields) {
        assert.ok(Number.isFinite(stats[field]) && stats[field] >= 0, 'Invalid archived statistic: ' + field);
        const text = field === 'damage' ? stats[field].toLocaleString('zh-CN', {maximumFractionDigits: 1, minimumFractionDigits: 1}) : String(stats[field]);
        assert.deepEqual(actual.cells[field], [text], 'Wrong ' + field + ' at seat ' + seat);
      }
    }
    observed.push(data);
  }
  return observed;
}

const storedRounds = replay => {
  assert.ok(replay?.rounds?.length, 'Missing saved replay');
  return replay.rounds.map((round, extra) => {
    assert.ok(Array.isArray(round.stats), 'Missing replay.rounds[].stats');
    return {...round, extra};
  });
};

async function reveal(page, action, id, gameIndex = 0) {
  const round = await page.evaluate(id => new window.cupStatsModules['tournament-flow'].CupFlow(() => {}, () => {}).cup.matches[id].round, id);
  if (await button(page, 'round', round).isVisible()) await click(page, 'round', round);
  const locator = page.locator('[data-cup="' + action + '"][data-value="' + id + ':' + gameIndex + '"]:not([inert] *)').first();
  await locator.waitFor({state: 'attached'});
  const details = locator.locator('xpath=ancestor::details');
  if (await details.count() && !await details.first().evaluate(element => element.open)) await details.first().locator('summary').click();
  await reachable(locator, action + ' ' + id + ':' + gameIndex);
  if (action === 'stats') assert.equal((await locator.innerText()).trim(), '数据', 'Historical stats button label changed');
  return locator;
}

async function draw(page, format, seed = 42) {
  await click(page, 'format', format);
  // Fix only the draw seed; never intercept engine randomness, input or combat.
  await page.evaluate(seed => {
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => {
      if (array instanceof Uint32Array && array.length === 1) { array[0] = seed; return array; }
      return original(array);
    };
    window.restoreCupStatsRandom = () => { crypto.getRandomValues = original; };
  }, seed);
  try { await click(page, 'draw'); }
  finally { await page.evaluate(() => window.restoreCupStatsRandom()); }
}

async function moduleInvariants(page) {
  return page.evaluate(() => {
    const modules = window.cupStatsModules, {createCup} = modules.tournament;
    const legacy = createCup(42, 7, null, 'duos', false, {size: 32});
    const renamed = createCup(42, 7, null, 'duos', false, {size: 32, nameVersion: 2});
    const withoutNames = cup => JSON.parse(JSON.stringify(cup, (key, value) => key === 'name' || key === 'nameVersion' ? undefined : value));
    if (JSON.stringify(withoutNames(legacy)) !== JSON.stringify(withoutNames(renamed))) throw Error('nameVersion changed roster identities, skins, teams or schedule');
    if (!renamed.roster.some((entrant, index) => entrant.name !== legacy.roster[index].name)) throw Error('nameVersion did not update any nickname');
    const battle = modules['tournament-battle'];
    const config = battle.makeCupConfig(renamed, renamed.matches[0], 0, 0);
    if (JSON.stringify(config) !== JSON.stringify(battle.makeCupConfig(legacy, legacy.matches[0], 0, 0))) throw Error('nameVersion changed battle config');
    const {ArenaEngine} = modules['game/engine'], collector = modules['game/combat-stats'];
    const plain = new ArenaEngine(structuredClone(config)), observed = new ArenaEngine(structuredClone(config));
    const initial = observed.stateHash();
    collector.attachCombatStats(observed);
    if (observed.stateHash() !== initial) throw Error('Attaching collector changed stateHash');
    const samples = [];
    for (let frame = 0; frame < 1200; frame++) {
      plain.step(); observed.step();
      if (frame % 60 === 59) {
        const hash = observed.stateHash();
        if (hash !== plain.stateHash()) throw Error('Collector changed combat at frame ' + (frame + 1));
        collector.readCombatStats(observed);
        if (observed.stateHash() !== hash) throw Error('Reading collector changed stateHash');
        samples.push({frame: frame + 1, hash});
      }
    }
    return {nameVersionOnlyChangesNames: true, collectorHashSamples: samples, moduleURLs: modules.urls};
  });
}

async function observeEngine(page, id, extra) {
  return page.evaluate(({id, extra}) => {
    const modules = window.cupStatsModules, engine = window.__ARENA__?.engine;
    if (!engine || engine.constructor !== modules['game/engine'].ArenaEngine) throw Error('Actual active engine module was not resolved');
    const cup = new modules['tournament-flow'].CupFlow(() => {}, () => {}).cup;
    const match = cup.matches[id], hash = engine.stateHash();
    const stats = modules['game/combat-stats'].readCombatStats(engine);
    if (engine.stateHash() !== hash) throw Error('Reading active stats changed stateHash');
    return {
      hash, stats, outcome: modules['tournament-battle'].judgeCupGame(engine, extra, cup.format === 'ffa' && match.round !== 3),
      gameMs: engine.timeMs, config: structuredClone(engine.config),
      fighters: engine.fighters.map(fighter => ({id: fighter.id, kills: fighter.kills, deaths: fighter.deaths, stocks: fighter.stocks})),
    };
  }, {id, extra});
}

async function replay(page, row, archive, identities, id = 0, gameIndex = 0) {
  const before = await rawSave(page), expected = storedRounds(archive.replays[id][gameIndex]);
  await page.evaluate(() => { window.cupStatsWrites.length = 0; });
  await (await reveal(page, 'replay', id, gameIndex)).click();
  await page.waitForFunction(() => !!window.__ARENA__?.engine && !window.__ARENA__.engine.paused);
  assert.match(await button(page, 'replay-speed').innerText(), /1/);
  await click(page, 'replay-speed'); await click(page, 'replay-speed');
  assert.match(await button(page, 'replay-speed').innerText(), /4/);
  await page.locator('[data-action=pause]').click();
  const frozen = await observeEngine(page, id, 0);
  await captureAll(page, row, 'replay-4x-paused', 'board');
  const stillFrozen = await observeEngine(page, id, 0);
  assert.equal(stillFrozen.hash, frozen.hash, 'Paused replay kept stepping');
  assert.deepEqual(stillFrozen.stats, frozen.stats, 'Paused replay changed stats');
  await page.locator('[data-action=resume]').click();
  row.playback = [];
  for (const round of expected) {
    await page.locator('[role=dialog] [data-cup=replay-again]').waitFor({state: 'visible', timeout});
    const dialog = page.locator('[role=dialog]');
    assert.ok(!(await dialog.innerText()).includes(labels.replayError), 'Replay reported a terminal mismatch');
    const actual = await observeEngine(page, id, round.extra);
    assert.equal(actual.hash, round.hash, 'Playback terminal stateHash differs from natural quick');
    assert.deepEqual(actual.stats, round.stats, 'Live replay collector differs from natural quick stats');
    actual.fighters.forEach((fighter, seat) => {
      assert.equal(fighter.kills, round.stats[seat].kills); assert.equal(fighter.deaths, round.stats[seat].deaths);
      assert.equal(actual.config.characters[seat], identities[seat].character);
      assert.equal(actual.config.forms[seat], identities[seat].form);
    });
    actual.table = await assertTables(page, [round], identities);
    row.playback.push(actual);
    await captureAll(page, row, 'replay-result-' + round.extra, 'board');
    const hasExtra = await button(page, 'replay-next').isVisible();
    assert.equal(hasExtra, round.extra < expected.length - 1, 'Replay overtime availability differs from recording');
    if (hasExtra) {
      assert.equal(actual.outcome, 'tie', 'Overtime continuation was not a genuine tie');
      await click(page, 'replay-next');
      assert.match(await button(page, 'replay-speed').innerText(), /4/, 'Overtime lost playback speed');
    } else {
      assert.ok((await dialog.innerText()).includes(labels.replayEnd), 'Missing successful replay status');
      assert.equal(archive.games[id][gameIndex], (await cupSnapshot(page, id)).match.seats[actual.outcome], 'Replay winner differs from the saved quick result');
    }
  }
  await click(page, 'board');
  assert.equal(await rawSave(page), before, 'Playback changed the cup archive');
  row.playbackWrites = await page.evaluate(() => window.cupStatsWrites);
  assert.deepEqual(row.playbackWrites, [], 'Playback attempted localStorage writes');
  row.replayStatsHashAndZeroWrites = true;
  await captureAll(page, row, 'replay-returned');
}

async function naturalCase(page, row, format) {
  await draw(page, format);
  const initial = await cupSnapshot(page);
  assert.equal(initial.cup.nameVersion, 2, 'UI draw did not opt into nameVersion 2');
  assert.equal(initial.cup.rosterSize, 32);
  assert.equal(initial.identities.length, format === 'solo' ? 2 : 4);
  if (format === 'ffa') row.invariants = await moduleInvariants(page);
  await click(page, 'quick', 0);
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.games[0]?.length === 1, saveKey, {timeout});
  await button(page, 'stats-close').waitFor({state: 'visible'});
  const before = await rawSave(page), archive = JSON.parse(before), rounds = storedRounds(archive.replays?.[0]?.[0]);
  assert.equal(archive.games.flat().length, 1, 'Quick settled an unrelated match');
  assert.ok(rounds.some(round => round.stats.some(stats => stats.damage > 0)), 'Natural quick recorded no damage');
  assert.ok(rounds.some(round => round.stats.some(stats => stats.kills > 0)), 'Natural quick recorded no kills');
  assert.ok(rounds.some(round => round.stats.some(stats => stats.deaths > 0)), 'Natural quick recorded no deaths');
  assert.deepEqual((await cupSnapshot(page)).match.games[0].replay, archive.replays[0][0], 'CupFlow lost saved stats');
  row.quick = {synthetic: false, matchId: 0, gameIndex: 0, rounds, identities: initial.identities, nameVersion: archive.nameVersion};
  row.quick.tables = await assertTables(page, rounds, initial.identities);
  assert.ok((await page.locator('[role=dialog]').innerText()).includes(labels.stats));
  await captureAll(page, row, 'quick-auto-stats', 'stats-close');
  await click(page, 'stats-close');
  assert.equal(await page.locator('[role=dialog]:visible').count(), 0, 'Stats close left a dialog open');
  await reveal(page, 'stats', 0);
  await captureAll(page, row, 'quick-closed-bracket');
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('[data-action=tournament]').click();
  await loadModules(page);
  assert.equal(await rawSave(page), before, 'Refresh changed saved stats or match results');
  assert.deepEqual((await cupSnapshot(page)).identities, initial.identities, 'Refresh changed fighter names or identity order');
  await page.evaluate(() => { window.cupStatsWrites.length = 0; });
  await (await reveal(page, 'stats', 0)).click();
  await button(page, 'stats-close').waitFor({state: 'visible'});
  row.historyTables = await assertTables(page, rounds, initial.identities);
  assert.deepEqual(row.historyTables, row.quick.tables, 'Restored history differs from automatic quick stats');
  await captureAll(page, row, 'restored-history-stats', 'stats-close');
  await click(page, 'stats-close');
  assert.equal(await rawSave(page), before, 'Opening history changed the archive');
  row.historyWrites = await page.evaluate(() => window.cupStatsWrites);
  assert.deepEqual(row.historyWrites, [], 'History attempted a localStorage write');
  await replay(page, row, archive, initial.identities);
  if (format === 'solo') await liveCase(page, row);
}

async function liveCase(page, row) {
  const id = 1, initial = await cupSnapshot(page, id);
  await button(page, 'match', id).click();
  await page.waitForFunction(() => !!window.__ARENA__?.engine && !window.__ARENA__.engine.paused);
  // Advance browser time while the app still executes every real engine step.
  await page.clock.install();
  row.live = {synthetic: false, timeControl: 'Playwright clock.runFor; no combat hooks', rounds: []};
  for (let extra = 0; extra < 32; extra++) {
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(now + 100));
    let elapsed = 0;
    const deadline = Date.now() + timeout;
    while (!await page.locator('[role=dialog] .cup-stats').count()) {
      assert.ok(Date.now() < deadline && elapsed < 1100000, 'Live round did not settle within its frame/time bound');
      await page.clock.runFor(2000);
      elapsed += 2000;
    }
    await page.clock.resume();
    const actual = await observeEngine(page, id, extra);
    assert.notEqual(actual.outcome, null, 'Live result was displayed before a real decisive branch');
    actual.extra = extra;
    actual.table = await assertTables(page, [actual], initial.identities);
    row.live.rounds.push(actual);
    await captureAll(page, row, 'live-result-' + extra, 'next');
    if (actual.outcome === 'tie') { await click(page, 'next'); continue; }
    const archive = JSON.parse(await rawSave(page)), rounds = storedRounds(archive.replays?.[id]?.[0]);
    assert.equal(rounds.length, row.live.rounds.length);
    rounds.forEach((round, index) => {
      // Opening the live result pauses the engine and clears input buffers after recording.
      // Verify the recorded terminal hash through playback below, not against this paused state.
      assert.match(round.hash, /^[0-9a-f]{8}$/);
      assert.deepEqual(round.stats, row.live.rounds[index].stats, 'Live archive stats diverged');
    });
    assert.ok(rounds.some(round => round.stats.some(stats => stats.damage > 0)));
    // A timed round can legitimately finish with damage and no stock losses.
    assert.ok(rounds.every(round => round.stats.every(stats => Number.isInteger(stats.kills) && stats.kills >= 0 && Number.isInteger(stats.deaths) && stats.deaths >= 0)));
    row.live.archiveMatchesCollector = true;
    await click(page, 'next');
    await (await reveal(page, 'stats', id)).click();
    await assertTables(page, rounds, initial.identities);
    await captureAll(page, row, 'live-history-stats', 'stats-close');
    await click(page, 'stats-close');
    const replayRow={name:row.name+'-live',screenshots:[]};
    await replay(page, replayRow, archive, initial.identities, id, 0);
    row.live.replay=replayRow;
    return;
  }
  throw Error('Live game exceeded the supported overtime count');
}

async function syntheticCase(page, row) {
  row.synthetic = true;
  row.purpose = 'Layout only: extreme damage/KDA, nonzero assists and overtime captions; no real result or replay claim';
  await page.evaluate(key => {
    const {createCup, recordGame} = window.cupStatsModules.tournament;
    const cup = createCup(42, 7, null, 'duos', false, {size: 32, nameVersion: 2});
    const match = cup.matches[0];
    recordGame(cup, 0, match.seats[0]);
    const stats = [
      {kills: 1000000, deaths: 999999, damage: 1000000000, assists: 888888},
      {kills: 999999, deaths: 1000000, damage: 999999999.9, assists: 1000000},
      {kills: 123456, deaths: 654321, damage: 123456789.1, assists: 7},
      {kills: 0, deaths: 0, damage: 0, assists: 1},
    ];
    match.games[0].replay = {v: 1, rounds: [
      {hash: '00000000', frames: 1, inputs: [], pauses: [], stats},
      {hash: '11111111', frames: 1, inputs: [], pauses: [], stats: stats.slice().reverse()},
    ]};
    localStorage.setItem(key, JSON.stringify({
      seed: cup.seed, level: cup.level, player: cup.player, format: cup.format, rosterSize: 32, nameVersion: 2,
      teammate: null, runnerUps: cup.matches.map(match => match.games.map(() => null)),
      games: cup.matches.map(match => match.games.map(game => game.winner)),
      replays: cup.matches.map(match => match.games.map(game => game.replay)),
    }));
  }, saveKey);
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('[data-action=tournament]').click();
  await loadModules(page);
  const before = await rawSave(page), archive = JSON.parse(before), initial = await cupSnapshot(page);
  const rounds = storedRounds(archive.replays[0][0]);
  await (await reveal(page, 'stats', 0)).click();
  await button(page, 'stats-close').waitFor({state: 'visible'});
  row.tables = await assertTables(page, rounds, initial.identities);
  await captureAll(page, row, 'synthetic-extremes-assists-overtime', 'stats-close');
  await click(page, 'stats-close');
  assert.equal(await rawSave(page), before, 'Synthetic history changed its isolated fixture');
}

async function runCase(name, viewport, test) {
  const row = {name, initialViewport: viewport, status: 'running', screenshots: [], errors: [], blocked: []};
  report.cases.push(row);
  let context, page;
  try {
    context = await browser.newContext({
      viewport: {width: viewport.width, height: viewport.height}, isMobile: viewport.name !== 'desktop',
      hasTouch: viewport.name !== 'desktop', deviceScaleFactor: 1, serviceWorkers: 'block',
    });
    await context.route('**/*', route => {
      const request = route.request(), target = new URL(request.url());
      const asset = target.pathname === '/' || /^\/(src|node_modules|@vite|@id)\//.test(target.pathname) || /\.(ts|js|mjs|css|json|svg|png|webp|jpe?g|gif|woff2?|ttf|ogg|mp3|wav|wasm|ico|map)$/i.test(target.pathname);
      if (target.origin !== url.origin || request.method() !== 'GET' || /^(?:\/(?:api|rpc|socket)(?:\/|$)|\/__)/i.test(target.pathname) || !asset) {
        row.blocked.push({kind: 'http', method: request.method(), url: request.url()});
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => {
      const target = new URL(socket.url());
      row.blocked.push({kind: 'websocket', url: target.origin + target.pathname});
      // No connectToServer call: keep local Vite HMR inert to prevent reload loops.
      if (target.host !== url.host) socket.close();
    });
    await context.addInitScript(() => {
      performance.setResourceTimingBufferSize(10000);
      navigator.sendBeacon = () => false;
      window.cupStatsInitialStorageKeys = Object.keys(localStorage);
      window.cupStatsWrites = [];
      for (const method of ['setItem', 'removeItem', 'clear']) {
        const original = Storage.prototype[method];
        Storage.prototype[method] = function(...values) {
          if (this === localStorage) window.cupStatsWrites.push({method, key: values[0] ?? null});
          return original.apply(this, values);
        };
      }
    });
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(30000);
    page.on('pageerror', error => row.errors.push({kind: 'pageerror', message: error.stack || error.message}));
    page.on('console', message => {
      if (message.type() === 'error' && !/^\[vite\].*(websocket|WebSocket)/.test(message.text())) row.errors.push({kind: 'console', message: message.text()});
    });
    await page.goto(url.href, {waitUntil: 'domcontentloaded'});
    assert.deepEqual(await page.evaluate(() => window.cupStatsInitialStorageKeys), [], 'Context inherited real localStorage');
    assert.equal(await rawSave(page), null, 'Context inherited a saved cup');
    await page.locator('[data-action=tournament]').click();
    await loadModules(page);
    await test(page, row);
    assert.deepEqual(row.errors, [], 'Browser runtime or console errors');
    row.status = 'passed';
  } catch (error) {
    row.status = 'failed';
    row.failure = error.stack || String(error);
    if (page && !page.isClosed()) {
      await page.clock.resume().catch(() => {});
      await capture(page, row, 'failure', false).catch(error => { row.screenshotError = String(error); });
      row.lastState = await page.evaluate(key => ({url: location.href, text: document.body.innerText.slice(-14000), archive: localStorage.getItem(key), writes: window.cupStatsWrites}), saveKey).catch(() => null);
    }
  } finally {
    if (context) await context.close().catch(error => { row.status = 'failed'; row.cleanupError = String(error); });
    await flush();
    console.log(JSON.stringify({case: row.name, status: row.status, failure: row.failure}));
  }
}

try {
  browser = await chromium.launch({
    headless: true, executablePath: process.env.ARENA_BROWSER || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--no-first-run', '--no-default-browser-check', '--metrics-recording-only', '--disable-domain-reliability', '--disable-features=MediaRouter,OptimizationHints,AutofillServerCommunication,Translate'],
  });
  if (!args.has('--solo')) {
    await runCase('natural-ffa', viewports[0], (page, row) => naturalCase(page, row, 'ffa'));
    await runCase('natural-duos', viewports[1], (page, row) => naturalCase(page, row, 'duos'));
  }
  await runCase('natural-solo', viewports[2], (page, row) => naturalCase(page, row, 'solo'));
  if (!args.has('--solo')) await runCase('synthetic-layout', viewports[0], syntheticCase);
  report.status = report.cases.every(row => row.status === 'passed') ? 'passed' : 'failed';
} catch (error) {
  report.status = 'failed';
  report.failure = error.stack || String(error);
} finally {
  if (browser) await browser.close().catch(error => { report.status = 'failed'; report.cleanupError = String(error); });
  report.finishedAt = new Date().toISOString();
  await flush();
  console.log(JSON.stringify({status: report.status, report: path.join(out, 'report.json'), visualReview: report.visualReview}));
  if (report.status !== 'passed') process.exitCode = 1;
}
