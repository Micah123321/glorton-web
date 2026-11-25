import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {collectInputs, digest} from './source-manifest.mjs';
import {selectWranglerConfig} from './wrangler.mjs';

const evidencePath = 'artifacts/verification-evidence';
const maxAge = 24 * 60 * 60 * 1000;
const modes = ['focused', 'smooth', 'all', 'logic', 'jitter', 'mobile', 'remote'];
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function requireThat(condition, message) { if (!condition) throw Error(message); }
function writeJSON(file, value, exclusive = false) {
 fs.mkdirSync(path.dirname(file), {recursive: true});
 fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag: exclusive ? 'wx' : 'w'});
}
export function configuration(root, config) {
 requireThat(['wrangler.jsonc', 'wrangler.local.jsonc'].includes(config), 'Unsupported verification config');
 return {path: config, kind: config === 'wrangler.jsonc' ? 'default-placeholder' : 'explicit-local', sha256: digest(fs.readFileSync(path.join(root, config)))};
}
const readyCode = 'let n=0;const check=()=>Promise.all([8787,5173,5174].map(port=>fetch("http://127.0.0.1:"+port+(port===8787?"/api/leaderboard?opponents=1&stage=rooftop&stocks=3&itemFrequency=3&starItems=false":"/")).then(r=>{if(!r.ok)throw Error(r.status)}))).catch(()=>{if(++n>120)process.exit(1);setTimeout(check,250)});check();';
export function verificationPlan(root, mode, config) {
 requireThat(modes.includes(mode), 'Unknown verification mode');
 const focusedUnits = ['src/netcode.test.ts', 'src/online-protocol.test.ts', 'src/game/presentation.test.ts', 'src/game/remote-presentation.test.ts', 'src/game/snapshot.test.ts', 'src/input.test.ts', 'src/touch-input.test.ts', 'worker/rooms.test.ts'];
 const units = ['smooth', 'jitter', 'mobile', 'remote'].includes(mode) ? focusedUnits : ['src/game', 'src', 'worker', 'scripts'].flatMap(dir => fs.readdirSync(path.join(root, dir)).filter(name => /[.]test[.](ts|mjs)$/.test(name)).map(name => dir + '/' + name)).sort();
 requireThat(units.length > 0 && units.every(file => fs.existsSync(path.join(root, file))), 'Missing unit test inputs');
 const browserArgs = ['test', 'online.spec.ts', '--forbid-only', '--retries=0'];
 if (mode === 'all') browserArgs.push('fullscreen.spec.ts', 'touch-controls.spec.ts');
 if (mode === 'remote') browserArgs.push('--grep', 'remote alternating');
 if (mode === 'mobile') browserArgs.push('--grep', 'mobile guest repeated');
 if (mode === 'jitter') browserArgs.push('--grep', 'latency and jitter', '--repeat-each', '5');
 const plan = [
  {name: 'typecheck', args: ['node_modules/typescript/bin/tsc', '--noEmit']},
  {name: 'unit', args: ['--import', 'tsx', '--test', '--test-reporter=tap', ...units], report: 'unit.tap'},
 ];
 if (mode !== 'logic') plan.push(
  {name: 'build', args: ['node_modules/vite/bin/vite.js', 'build', '--configLoader', 'runner']},
  {name: 'migrate', args: ['scripts/wrangler.mjs', 'd1', 'migrations', 'apply', 'glorton-leaderboard', '--local', '--persist-to', '/tmp/online-d1', '--config', config]},
  {name: 'ready', args: ['-e', readyCode]},
  {name: 'browser-plan', args: ['node_modules/@playwright/test/cli.js', ...browserArgs, '--list', '--reporter=json'], report: 'browser-plan.json'},
  {name: 'browser', args: ['node_modules/@playwright/test/cli.js', ...browserArgs, '--reporter=json'], report: 'browser-results.json'},
 );
 return plan;
}
export function parseUnit(text) {
 requireThat(text.startsWith('TAP version 13\n') && /\n# duration_ms [\d.]+\s*$/.test(text) && !/^\s*not ok /m.test(text), 'Incomplete or failed unit TAP');
 const summary = {};
 for (const name of ['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo']) {
  const matches = [...text.matchAll(new RegExp('^# ' + name + ' (\\d+)\\r?$', 'gm'))];
  requireThat(matches.length === 1, 'Missing or duplicate unit summary: ' + name);
  summary[name] = Number(matches[0][1]);
 }
 requireThat(summary.tests > 0 && summary.pass === summary.tests && ['fail', 'cancelled', 'skipped', 'todo'].every(key => summary[key] === 0), 'Unit tests failed, skipped, cancelled, or incomplete');
 return summary;
}
function browserTests(report, expandRepeats = false) {
 requireThat(Array.isArray(report.errors) && report.errors.length === 0 && Array.isArray(report.suites), 'Browser report contains errors or missing suites');
 const entries = [];
 function visit(suite) {
  for (const spec of suite.specs ?? []) {
   requireThat(typeof spec.id === 'string' && Array.isArray(spec.tests) && spec.tests.length > 0, 'Missing browser test identity');
   const groups = new Map();
   for (const test of spec.tests) {
    const project = test.projectId ?? test.projectName;
    requireThat(typeof project === 'string', 'Missing browser project identity');
    const group = groups.get(project) ?? [];
    group.push(test);
    groups.set(project, group);
   }
   for (const [project, tests] of groups) {
    const repeat = expandRepeats ? (report.config?.projects?.find(p => (p.id ?? p.name) === project)?.repeatEach ?? 1) : tests.length;
    requireThat(Number.isSafeInteger(repeat) && repeat > 0 && (!expandRepeats || tests.length === 1 || tests.length === repeat), 'Invalid browser repeat plan');
    for (let i = 0; i < repeat; i++) entries.push({key: spec.id + ':' + project + ':' + i, spec, test: tests[i] ?? tests[0]});
   }
  }
  for (const child of suite.suites ?? []) visit(child);
 }
 for (const suite of report.suites) visit(suite);
 requireThat(entries.length > 0 && new Set(entries.map(entry => entry.key)).size === entries.length, 'Empty or duplicate browser plan');
 return entries;
}
export function parseBrowser(plan, report) {
 const planned = browserTests(plan, true);
 requireThat(planned.every(({test}) => Array.isArray(test.results) && test.results.length === 0), 'Browser plan contains executed or stale results');
 const actual = browserTests(report);
 requireThat(same(planned.map(e => e.key).sort(), actual.map(e => e.key).sort()), 'Browser execution differs from its complete test plan');
 requireThat(actual.every(({spec, test}) => spec.ok === true && test.expectedStatus === 'passed' && test.status === 'expected' && test.results?.length === 1 && test.results[0].status === 'passed' && !test.results[0].error && !(test.results[0].errors?.length)), 'Browser tests failed, skipped, retried, or incomplete');
 const stats = report.stats;
 requireThat(stats && stats.expected === actual.length && stats.unexpected === 0 && stats.flaky === 0 && stats.skipped === 0 && Number.isFinite(stats.duration) && stats.duration >= 0, 'Invalid browser result summary');
 return {planned: planned.length, passed: actual.length, failed: stats.unexpected, skipped: stats.skipped, flaky: stats.flaky};
}
export function beginRun(root, mode, config, runId) {
 requireThat(/^[a-zA-Z0-9-]+$/.test(runId), 'Invalid run identity');
 const dir = path.join(root, evidencePath);
 fs.mkdirSync(dir, {recursive: true});
 const identity = configuration(root, config);
 const inputs = {inputSet: 'online-v1', files: collectInputs(root, {verification: true, config})};
 const state = {schemaVersion: 1, runId, mode, status: 'running', startedAt: new Date().toISOString(), configuration: identity, inputs, plan: verificationPlan(root, mode, config), stages: []};
 writeJSON(path.join(dir, 'run.json'), state, true);
 writeJSON(path.join(root, 'artifacts/source-manifest.json'), inputs);
 return state;
}
export function runStage(root, name) {
 const dir = path.join(root, evidencePath);
 const state = readJSON(path.join(dir, 'run.json'));
 const step = state.plan[state.stages.length];
 requireThat(state.status === 'running' && step?.name === name, 'Unexpected or duplicate verification stage: ' + name);
 const stage = {...step, startedAt: new Date().toISOString(), exitCode: null, status: 'running'};
 state.stages.push(stage);
 writeJSON(path.join(dir, 'run.json'), state);
 let fd;
 try {
  if (step.report) fd = fs.openSync(path.join(dir, step.report), 'wx');
  const env = {...process.env, FORCE_COLOR: '0'};
  // Nested verification must launch a fresh Node test runner, not inherit its parent's runner IPC context.
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, step.args, {cwd: root, stdio: fd === undefined ? 'inherit' : ['ignore', fd, 'inherit'], env});
  stage.exitCode = result.status;
  stage.signal = result.signal;
  stage.finishedAt = new Date().toISOString();
  stage.status = !result.error && !result.signal && result.status === 0 ? 'passed' : 'failed';
  if (result.error) stage.error = result.error.message;
  if (step.report) {
   stage.reportSha256 = digest(fs.readFileSync(path.join(dir, step.report)));
   if (stage.status === 'passed' && name === 'unit') stage.summary = parseUnit(fs.readFileSync(path.join(dir, step.report), 'utf8'));
   if (stage.status === 'passed' && name === 'browser-plan') stage.summary = {planned: browserTests(readJSON(path.join(dir, step.report)), true).length};
   if (stage.status === 'passed' && name === 'browser') stage.summary = parseBrowser(readJSON(path.join(dir, 'browser-plan.json')), readJSON(path.join(dir, step.report)));
  }
  requireThat(stage.status === 'passed', 'Verification stage failed: ' + name);
 } catch (error) {
  stage.status = 'failed';
  stage.error = error.message;
  throw error;
 } finally {
  if (fd !== undefined) fs.closeSync(fd);
  writeJSON(path.join(dir, 'run.json'), state);
 }
 console.log('Completed ' + name + (stage.summary ? ': ' + JSON.stringify(stage.summary) : ''));
}
function validateReceipt(root, dir, receipt, now, allowLogic = false) {
 requireThat(receipt.schemaVersion === 1 && receipt.status === 'passed' && /^[a-zA-Z0-9-]+$/.test(receipt.runId), 'Incomplete verification receipt');
 const start = Date.parse(receipt.startedAt), finish = Date.parse(receipt.finishedAt);
 requireThat(Number.isFinite(start) && Number.isFinite(finish) && finish >= start && finish <= now + 60000 && now - start <= maxAge, 'Stale or invalid verification time');
 if (!allowLogic) requireThat(['focused', 'smooth', 'all'].includes(receipt.mode), 'Partial verification modes are not publishable');
 requireThat(receipt.inputs?.inputSet === 'online-v1', 'Missing complete input manifest');
 const current = collectInputs(root, {verification: true, config: receipt.configuration?.path});
 requireThat(same(receipt.inputs.files, current), 'Input files were added, removed, or changed since verification');
 requireThat(same(receipt.configuration, configuration(root, receipt.configuration?.path)), 'Verification configuration changed');
 const plan = verificationPlan(root, receipt.mode, receipt.configuration.path);
 requireThat(same(receipt.plan, plan) && receipt.stages?.length === plan.length, 'Verification stages were skipped or changed');
 let previous = start;
 for (let i = 0; i < plan.length; i++) {
  const stage = receipt.stages[i], expected = plan[i];
  requireThat(stage.name === expected.name && same(stage.args, expected.args) && stage.status === 'passed' && stage.exitCode === 0 && !stage.signal && !stage.error, 'Failed or incomplete stage: ' + expected.name);
  const began = Date.parse(stage.startedAt), ended = Date.parse(stage.finishedAt);
  requireThat(began >= previous && ended >= began && ended <= finish, 'Invalid stage timing: ' + stage.name);
  previous = ended;
  if (expected.report) {
   requireThat(stage.report === expected.report, 'Unexpected report path');
   const data = fs.readFileSync(path.join(dir, expected.report));
   requireThat(digest(data) === stage.reportSha256, 'Report changed: ' + expected.report);
   let summary;
   if (stage.name === 'unit') summary = parseUnit(data.toString('utf8'));
   if (stage.name === 'browser-plan') summary = {planned: browserTests(JSON.parse(data), true).length};
   if (stage.name === 'browser') {
    const report = JSON.parse(data);
    summary = parseBrowser(readJSON(path.join(dir, 'browser-plan.json')), report);
    const reportStart = Date.parse(report.stats.startTime);
    requireThat(reportStart >= began - 1000 && reportStart <= ended && reportStart + report.stats.duration <= ended + 1000, 'Stale browser report');
   }
   requireThat(same(summary, stage.summary), 'Report summary mismatch: ' + stage.name);
  }
 }
 return receipt;
}
export function finishRun(root) {
 const dir = path.join(root, evidencePath);
 const state = readJSON(path.join(dir, 'run.json'));
 requireThat(state.status === 'running', 'Run is not active');
 const receipt = {...state, status: 'passed', finishedAt: new Date().toISOString()};
 validateReceipt(root, dir, receipt, Date.now(), true);
 writeJSON(path.join(dir, 'receipt.json'), receipt, true);
 console.log('Recorded verification receipt for ' + receipt.runId + ' (' + receipt.configuration.kind + ')');
 return receipt;
}
export function verifyRelease({root = process.cwd(), base = path.join(root, 'artifacts/online-verification/smooth'), configArgs = [], now = Date.now()} = {}) {
 const latest = readJSON(path.join(base, 'current.json'));
 requireThat(latest.schemaVersion === 1 && latest.status === 'passed' && latest.exitCode === 0 && /^[a-zA-Z0-9-]+$/.test(latest.runId), 'Latest isolated run failed, is running, or is missing');
 const run = path.join(base, 'runs', latest.runId), dir = path.join(run, 'verification-evidence');
 const raw = fs.readFileSync(path.join(dir, 'receipt.json'));
 requireThat(digest(raw) === latest.receiptSha256 && digest(fs.readFileSync(path.join(run, 'verification.log'))) === latest.logSha256, 'Latest evidence is stale or changed');
 const receipt = JSON.parse(raw);
 requireThat(receipt.runId === latest.runId, 'Run identity mismatch');
 const selected = selectWranglerConfig(configArgs, root).config;
 // Compare identity before hashing: a placeholder run never attests to a local deployment config.
 requireThat(receipt.configuration?.path === selected, 'Selected deployment config differs from isolated verification (' + selected + ' vs ' + receipt.configuration?.path + ')');
 validateReceipt(root, dir, receipt, now);
 requireThat(same(readJSON(path.join(run, 'source-manifest.json')), receipt.inputs), 'Source manifest differs from verification receipt');
 requireThat(same(readJSON(path.join(base, 'current.json')), latest), 'Latest run changed during verification');
 return receipt;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 try {
  const [action, ...args] = process.argv.slice(2);
  if (action === 'begin' && args.length === 3) beginRun(process.cwd(), ...args);
  else if (action === 'stage' && args.length === 1) runStage(process.cwd(), args[0]);
  else if (action === 'finish' && args.length === 0) finishRun(process.cwd());
  else throw Error('Usage: verification-manifest.mjs begin MODE CONFIG RUN_ID | stage NAME | finish');
 } catch (error) { console.error(error.message); process.exitCode = 1; }
}
