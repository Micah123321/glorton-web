import fs from 'node:fs';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
const base='artifacts/online-verification/smooth/';
const manifest=JSON.parse(fs.readFileSync(base+'source-manifest.json','utf8'));
function verify(){
 const changed=Object.entries(manifest.files).filter(([file,hash])=>!fs.existsSync(file)||crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==hash).map(([file])=>file);
 if(changed.length)throw Error('Source differs from verified snapshot: '+changed.join(', '));
 console.log('Verified '+Object.keys(manifest.files).length+' source file hashes.');
}
verify();
const log=fs.readFileSync(base+'verification.log','utf8');
if(!log.includes('# fail 0')||!log.includes('10 passed'))throw Error('Latest online verification is incomplete');
if(process.argv.includes('--check'))process.exit(0);
for(const [entry,args]of [['node_modules/typescript/bin/tsc',['--noEmit']],['node_modules/vite/bin/vite.js',['build']],['scripts/wrangler.mjs',['deploy']]]){
 verify();const result=spawnSync(process.execPath,[entry,...args],{stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);
}
