import fs from 'node:fs';
import crypto from 'node:crypto';
const manifest=JSON.parse(fs.readFileSync(process.argv[2]??'artifacts/endurance-verification/focused/source-manifest.json','utf8'));const mismatches=[];let checked=0;
for(const [file,expected] of Object.entries(manifest.files)){if(process.argv.includes('--runtime')&&file.endsWith('.test.ts'))continue;const actual=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');checked++;if(actual!==expected)mismatches.push(file);}
console.log(JSON.stringify({checked,mismatches}));if(mismatches.length)process.exitCode=1;
