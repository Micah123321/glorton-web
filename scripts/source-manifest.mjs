import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const root=path.resolve('.');const paths=[];
function walk(dir){for(const name of fs.readdirSync(dir)){const p=path.join(dir,name);if(fs.statSync(p).isDirectory())walk(p);else paths.push(p);}}
walk('src');walk('public');if(fs.existsSync('worker'))walk('worker');if(fs.existsSync('migrations'))walk('migrations');paths.push('index.html','package.json','package-lock.json');for(const p of ['wrangler.jsonc','vite.config.ts','tsconfig.json'])if(fs.existsSync(p))paths.push(p);
const files=Object.fromEntries(paths.sort().map(p=>[p.replaceAll('\\','/'),crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')]));
fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/source-manifest.json',JSON.stringify({files},null,2));console.log('Recorded '+paths.length+' source hashes.');
