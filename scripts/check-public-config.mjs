import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

assert.equal(process.cwd(),'/work');
const fixture=mkdtempSync(path.join(os.tmpdir(),'glorton-public-config-'));
mkdirSync(path.join(fixture,'node_modules/wrangler/bin'),{recursive:true});
writeFileSync(path.join(fixture,'node_modules/wrangler/bin/wrangler.js'),'console.log(JSON.stringify(process.argv.slice(2)));');
writeFileSync(path.join(fixture,'wrangler.jsonc'),'{}');
const run=args=>{
 const result=spawnSync(process.execPath,[path.resolve('scripts/wrangler.mjs'),...args],{cwd:fixture,encoding:'utf8',env:{PATH:process.env.PATH}});
 assert.equal(result.status,0,result.stderr);
 return JSON.parse(result.stdout);
};
assert.deepEqual(run(['deploy','--dry-run']),['deploy','--dry-run','--config','wrangler.jsonc']);
writeFileSync(path.join(fixture,'wrangler.local.jsonc'),'{}');
assert.deepEqual(run(['deploy','--dry-run']),['deploy','--dry-run','--config','wrangler.local.jsonc']);
assert.deepEqual(run(['deploy','--config','custom.jsonc']),['deploy','--config','custom.jsonc']);
assert.deepEqual(run(['deploy','--config=custom.jsonc']),['deploy','--config=custom.jsonc']);
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
assert.equal(config.account_id,undefined);
assert.equal(config.d1_databases[0].database_id,'00000000-0000-0000-0000-000000000000');
assert.ok(!readdirSync('.').includes('wrangler.local.jsonc'));
const checks=[];
for(const file of readdirSync('scripts')){
 const full=path.join('scripts',file);
 if(file.endsWith('.sh')){const result=spawnSync('/bin/sh',['-n',full],{encoding:'utf8'});assert.equal(result.status,0,file+': '+result.stderr);checks.push(file);}
 if(file.endsWith('.mjs')){const result=spawnSync(process.execPath,['--check',full],{encoding:'utf8'});assert.equal(result.status,0,file+': '+result.stderr);}
}
console.log(JSON.stringify({configSelectionCases:4,publicTemplate:true,privateConfigAbsent:true,shellScripts:checks.length,scriptSyntax:true}));
