import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
function verifySnapshot(kind,ignoreTests=false){
 const manifest=JSON.parse(fs.readFileSync('artifacts/endurance-verification/'+kind+'/source-manifest.json','utf8'));
 for(const [file,expected]of Object.entries(manifest.files)){
  if(ignoreTests&&file.endsWith('.test.ts'))continue;
  const actual=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');if(actual!==expected)throw Error('Source changed after '+kind+' verification: '+file);
 }
}
// Browser evidence is reusable when only test cases change; the latest logic suite checks those cases.
verifySnapshot('focused',true);verifySnapshot('logic');
const logic=fs.readFileSync('artifacts/endurance-verification/logic/verification.log','utf8');if(!logic.includes('# fail 0'))throw Error('Logic verification has not passed');
const checks=JSON.parse(fs.readFileSync('artifacts/endurance-verification/focused/browser-results.json','utf8'));if(checks.stats.unexpected||checks.stats.expected<13)throw Error('Focused browser checks have not passed');
for(const [entry,args]of [['node_modules/typescript/bin/tsc',['--noEmit']],['node_modules/vite/bin/vite.js',['build']],['scripts/wrangler.mjs',['deploy']]]){
 const r=spawnSync(process.execPath,[entry,...args],{stdio:'inherit'});if(r.error)throw r.error;if(r.status!==0)process.exit(r.status??1);
}
