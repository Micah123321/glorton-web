import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn, spawnSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {beginRun, runStage, finishRun, verifyRelease, parseUnit, parseBrowser} from './verification-manifest.mjs';
import {collectInputs, digest} from './source-manifest.mjs';
import {selectWranglerConfig} from './wrangler.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const json = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function fixture(t, config = 'wrangler.jsonc') {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verification-manifest-'));
 t.after(() => fs.rmSync(root, {recursive: true, force: true}));
 const put = (name, text = '') => {const file = path.join(root, name); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text);};
 for (const dir of ['public', 'migrations', 'tests']) fs.mkdirSync(path.join(root, dir), {recursive: true});
 put('src/game/example.test.ts', "import test from 'node:test'; import assert from 'node:assert/strict'; test('synthetic passing unit',()=>assert.equal(2+2,4));\n");
 put('src/example.test.ts', "import test from 'node:test'; test('second synthetic unit',()=>{});\n");
 put('worker/example.test.ts', "import test from 'node:test'; test('third synthetic unit',()=>{});\n");
 put('src/main.ts', 'export const synthetic = true;');
 put('tests/online.spec.ts', '// synthetic browser input');
 put('wrangler.jsonc', '{"name":"synthetic-placeholder"}');
 if (config === 'wrangler.local.jsonc') put(config, '{"name":"synthetic-local"}');
 put('package.json', '{"type":"module"}');
 put('index.html', '<html></html>');
 for (const name of ['source-manifest.mjs', 'verification-manifest.mjs', 'publish-online-verified.mjs', 'wrangler.mjs', 'inside-online-isolation.sh']) put('scripts/' + name, fs.readFileSync(path.join(scripts, name), 'utf8'));
 put('node_modules/typescript/bin/tsc', 'process.exit(0);');
 put('node_modules/vite/bin/vite.js', 'process.exit(0);');
 put('node_modules/wrangler/bin/wrangler.js', "if(process.argv.includes('deploy'))require('node:fs').writeFileSync('DEPLOYED','bad');");
 // The fixture units use plain JavaScript; this synthetic loader keeps the toolchain disposable.
 put('node_modules/tsx/package.json', '{"type":"module","exports":"./index.mjs"}');
 put('node_modules/tsx/index.mjs', '');
 put('node_modules/@playwright/test/cli.js', `const list=process.argv.includes('--list');const now=new Date().toISOString();const result={errors:[],suites:[{specs:[{id:'synthetic-browser',ok:!list,tests:[{projectName:'',repeatEachIndex:0,expectedStatus:'passed',status:list?'skipped':'expected',results:list?[]:[{status:'passed',errors:[]}]}]}]}],stats:{startTime:now,duration:0,expected:list?0:1,unexpected:0,flaky:0,skipped:0}};console.log(JSON.stringify(result));`);
 const base = path.join(root, 'artifacts/online-verification/focused');
 const runId = 'synthetic-run';
 const evidence = path.join(root, 'artifacts/verification-evidence');
 const saved = path.join(base, 'runs', runId);
 const receiptFile = path.join(saved, 'verification-evidence/receipt.json');
 const currentFile = path.join(base, 'current.json');
 const seal = () => {
  const receipt = read(receiptFile);
  json(currentFile, {schemaVersion: 1, runId, status: 'passed', exitCode: 0, receiptSha256: digest(fs.readFileSync(receiptFile)), logSha256: digest(fs.readFileSync(path.join(saved, 'verification.log')))});
  return receipt;
 };
 const complete = () => {
  const state = beginRun(root, 'focused', config, runId);
  // Readiness performs real HTTP requests, confined to this synthetic loopback server.
  for (const step of state.plan) runStage(root, step.name);
  finishRun(root);
  fs.mkdirSync(saved, {recursive: true});
  fs.cpSync(path.join(root, 'artifacts/verification-evidence'), path.join(saved, 'verification-evidence'), {recursive: true});
  fs.copyFileSync(path.join(root, 'artifacts/source-manifest.json'), path.join(saved, 'source-manifest.json'));
  fs.writeFileSync(path.join(saved, 'verification.log'), '# fail 0\n10 passed\n');
  seal();
 };
 const verify = (options = {}) => verifyRelease({root, base, ...options});
 const editReceipt = mutate => {const receipt = read(receiptFile); mutate(receipt); json(receiptFile, receipt); seal();};
 return {root, put, base, evidence, saved, receiptFile, currentFile, seal, complete, verify, editReceipt};
}

// Child readiness probes cannot use a server owned by the synchronously blocked parent.
let server;
test.before(() => {
 server = spawn(process.execPath, ['--input-type=module', '-e', "import http from 'node:http';for(const port of [8787,5173,5174])http.createServer((q,s)=>s.end('ok')).listen(port,'127.0.0.1');"], {stdio: 'ignore'});
});
test.after(() => server?.kill());

test('complete isolated evidence passes; --check does not deploy', t => {
 const f = fixture(t); f.complete();
 const receipt = f.verify();
 assert.equal(receipt.configuration.kind, 'default-placeholder');
 assert.equal(receipt.stages.find(s => s.name === 'unit').summary.tests, 3);
 const result = spawnSync(process.execPath, [path.join(f.root, 'scripts/publish-online-verified.mjs'), '--check', '--evidence', f.base], {cwd: f.root, encoding: 'utf8'});
 assert.equal(result.status, 0, result.stderr);
 assert.equal(fs.existsSync(path.join(f.root, 'DEPLOYED')), false);
});

test('inside-online shell emits complete evidence and logic runs stay nonpublishable', async t => {
 for (const mode of ['focused','logic']) await t.test(mode,t=>{
  const f=fixture(t);
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const result=spawnSync('/bin/sh',['scripts/inside-online-isolation.sh',mode,'wrangler.jsonc','shell-run'],{cwd:f.root,env,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr+'\n'+result.stdout);
  const receipt=read(path.join(f.evidence,'receipt.json'));
  assert.equal(receipt.status,'passed');
  assert.equal(receipt.runId,'shell-run');
  assert.equal(receipt.stages.length,mode==='logic'?2:7);
  if(mode==='logic')assert.equal(receipt.stages.some(s=>s.name==='browser'),false);
 });
});

test('exact input set rejects added, deleted, and modified inputs', async t => {
 for (const [label, mutate] of [
  ['added source', f => f.put('src/added.ts', 'new')],
  ['added script', f => f.put('scripts/added.mjs', 'new')],
  ['added browser test', f => f.put('tests/added.spec.ts', 'new')],
  ['added root config', f => f.put('vite.extra.config.ts', 'new')],
  ['deleted', f => fs.unlinkSync(path.join(f.root, 'src/main.ts'))],
  ['modified', f => f.put('src/main.ts', 'changed')],
 ]) await t.test(label, t => {const f = fixture(t); f.complete(); mutate(f); assert.throws(() => f.verify(), /Input files/);});
});

test('selected placeholder and local config identities and hashes stay distinct', async t => {
 await t.test('placeholder cannot attest to auto-selected local config', t => {const f = fixture(t); f.complete(); f.put('wrangler.local.jsonc', '{"synthetic":true}'); assert.throws(() => f.verify(), /Selected deployment config differs/); assert.doesNotThrow(() => f.verify({configArgs: ['--config', 'wrangler.jsonc']}));});
 await t.test('explicit local config passes and detects changed hash', t => {const f = fixture(t, 'wrangler.local.jsonc'); f.complete(); assert.equal(f.verify().configuration.kind, 'explicit-local'); f.put('wrangler.local.jsonc', '{"synthetic":"changed"}'); assert.throws(() => f.verify(), /Input files|configuration changed/);});
 await t.test('default config hash changes invalidate evidence', t => {const f = fixture(t); f.complete(); f.put('wrangler.jsonc', '{"changed":true}'); assert.throws(() => f.verify(), /Input files|configuration changed/);});
 assert.equal(selectWranglerConfig(['--config=wrangler.jsonc']).config, 'wrangler.jsonc');
 assert.throws(() => selectWranglerConfig(['--config']));
 assert.throws(() => selectWranglerConfig(['--config=a', '--config=b']));
});

test('missing, changed, failed, stale, and partial evidence all fail closed', async t => {
 for (const [label, mutate] of [
  ['missing pointer', f => fs.unlinkSync(f.currentFile)],
  ['missing receipt', f => fs.unlinkSync(f.receiptFile)],
  ['missing report', f => fs.unlinkSync(path.join(f.saved, 'verification-evidence/unit.tap'))],
  ['changed report', f => fs.appendFileSync(path.join(f.saved, 'verification-evidence/unit.tap'), '# changed')],
  ['changed log', f => fs.appendFileSync(path.join(f.saved, 'verification.log'), '1 failed')],
  ['new failed run', f => json(f.currentFile, {schemaVersion:1, runId:'new-run',status:'failed',exitCode:1})],
  ['new interrupted run', f => json(f.currentFile, {schemaVersion:1, runId:'new-run',status:'running',exitCode:null})],
  ['nonzero stage', f => f.editReceipt(r => {r.stages[1].exitCode = 1;})],
  ['missing stage', f => f.editReceipt(r => {r.stages.pop();})],
  ['summary mismatch', f => f.editReceipt(r => {r.stages[1].summary.tests++;})],
  ['stale run', f => f.editReceipt(r => {r.startedAt = new Date(Date.now()-86400001).toISOString();})],
  ['stale browser', f => {const report=path.join(f.saved,'verification-evidence/browser-results.json');const data=read(report);data.stats.startTime='2000-01-01T00:00:00.000Z';json(report,data);f.editReceipt(r=>{r.stages.at(-1).reportSha256=digest(fs.readFileSync(report));});}],
  ['partial mode', f => f.editReceipt(r => {r.mode = 'remote';})],
  ['old log only', f => {fs.rmSync(path.join(f.saved, 'verification-evidence'),{recursive:true});}],
 ]) await t.test(label, t => {const f = fixture(t); f.complete(); mutate(f); assert.throws(() => f.verify());});
});

test('failed runner records its exit and never emits a receipt', t => {
 const f = fixture(t); f.put('node_modules/typescript/bin/tsc', 'process.exit(7);');
 beginRun(f.root, 'focused', 'wrangler.jsonc', 'failed-run');
 assert.throws(() => runStage(f.root, 'typecheck'), /failed/);
 assert.equal(read(path.join(f.evidence,'run.json')).stages[0].exitCode,7);
 assert.throws(() => finishRun(f.root));
 assert.equal(fs.existsSync(path.join(f.evidence,'receipt.json')),false);
});

test('unit summaries reject failures, skips, zero tests, truncation, and old success fragments', () => {
 const tap = 'TAP version 13\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 1\n';
 assert.equal(parseUnit(tap).tests,1);
 for (const text of [tap.replace('# fail 0','# fail 1'),tap.replace('# skipped 0','# skipped 1'),tap.replace('# cancelled 0','# cancelled 1'),tap.replace('# tests 1','# tests 0'),tap.replace('# duration_ms 1\n',''),tap+'10 passed\n1 failed\n',tap+tap]) assert.throws(()=>parseUnit(text));
});

test('browser report requires all planned tests with no failure, skip, retry, or empty run', () => {
 const plan={errors:[],suites:[{specs:[{id:'a',tests:[{projectName:'',results:[]}]}]}]};
 const report={errors:[],suites:[{specs:[{id:'a',ok:true,tests:[{projectName:'',expectedStatus:'passed',status:'expected',results:[{status:'passed',errors:[]}]}]}]}],stats:{expected:1,unexpected:0,flaky:0,skipped:0,duration:1}};
 assert.equal(parseBrowser(plan,report).passed,1);
 for (const mutate of [r=>{r.stats.unexpected=1;},r=>{r.stats.skipped=1;},r=>{r.suites[0].specs[0].tests[0].results[0].status='failed';},r=>{r.suites[0].specs[0].tests[0].expectedStatus='failed';},r=>{r.suites[0].specs[0].tests[0].results.push({status:'passed'});},r=>{r.suites=[];},r=>{r.suites[0].specs[0].id='unplanned';},r=>{r.errors.push({message:'worker crashed'});}]) {const changed=structuredClone(report);mutate(changed);assert.throws(()=>parseBrowser(plan,changed));}
});

test('Playwright repeat counts work when JSON omits repeatEachIndex', () => {
 const spec={id:'repeat',ok:true,tests:[{projectId:'',projectName:'',expectedStatus:'passed',status:'expected',results:[{status:'passed',errors:[]}]}]};
 const report={errors:[],suites:[{specs:[{...spec,tests:[structuredClone(spec.tests[0]),structuredClone(spec.tests[0])]}]}],stats:{expected:2,unexpected:0,flaky:0,skipped:0,duration:1}};
 const plan={config:{projects:[{id:'',name:'',repeatEach:2}]},errors:[],suites:[{specs:[{...spec,tests:[{projectId:'',projectName:'',results:[]}]}]}]};
 assert.equal(parseBrowser(plan,report).passed,2);
 report.suites[0].specs[0].tests.pop();
 report.stats.expected=1;
 assert.throws(()=>parseBrowser(plan,report),/complete test plan/);
});

test('legacy source manifest retains files map without requiring tests or scripts', t => {
 const f=fixture(t);
 const legacy=collectInputs(f.root);
 assert.ok(legacy['src/main.ts']);
 assert.ok(!Object.keys(legacy).some(name=>name.startsWith('scripts/')||name.startsWith('tests/')));
 const result=spawnSync(process.execPath,[path.join(f.root,'scripts/source-manifest.mjs')],{cwd:f.root,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.deepEqual(read(path.join(f.root,'artifacts/source-manifest.json')),{files:legacy});
});
