import fs from 'node:fs';import crypto from 'node:crypto';
const report=JSON.parse(fs.readFileSync('artifacts/source-manifest.json','utf8'));
const mismatch=Object.entries(report.files).filter(([p,h])=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')!==h).map(([p])=>p);
if(mismatch.length){console.error('Version mismatches:',mismatch);process.exitCode=1;}else console.log('Verified current source equals isolated verification copy ('+Object.keys(report.files).length+' files).');
