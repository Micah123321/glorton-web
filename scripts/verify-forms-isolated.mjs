import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const label=process.argv[2]||'current';
if(!/^[a-z0-9-]+$/i.test(label))throw new Error('Invalid verification label');
const reuse=process.argv[3];
if(reuse&&(!path.isAbsolute(reuse)||!path.basename(reuse).startsWith('glorton-forms-')))throw new Error('Invalid isolated snapshot');
const root=reuse||fs.mkdtempSync(path.join(os.tmpdir(),'glorton-forms-'));
if(!reuse)for(const item of ['src','worker','migrations','public','package.json','package-lock.json','tsconfig.json','index.html'])fs.cpSync(path.join(source,item),path.join(root,item),{recursive:true});
if(!reuse)fs.symlinkSync(path.join(source,'node_modules'),path.join(root,'node_modules'),process.platform==='win32'?'junction':'dir');
fs.writeFileSync(path.join(root,'vite.config.ts'),"export default {cacheDir:'.cache/vite'};\n");
const env={PATH:process.env.PATH||'',SystemRoot:process.env.SystemRoot||'',WINDIR:process.env.WINDIR||'',TEMP:root,TMP:root,CI:'1',NO_PROXY:'*',WRANGLER_SEND_METRICS:'false'};
const artifacts=path.join(source,'artifacts','forms',label);fs.mkdirSync(artifacts,{recursive:true});
const results=[];
function run(name,args){const log=path.join(artifacts,name+'.log'),fd=fs.openSync(log,'w');const result=spawnSync(process.execPath,args,{cwd:root,env,stdio:['ignore',fd,fd]});fs.closeSync(fd);results.push({name,status:result.status,error:result.error?.message,log});console.log(JSON.stringify(results.at(-1)));}
const collect=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?collect(path.join(dir,e.name)):e.name.endsWith('.test.ts')?[path.join(dir,e.name)]:[]);
run('logic',['--import',pathToFileURL(path.join(source,'node_modules','tsx','dist','loader.mjs')).href,'--test',...collect(path.join(root,'src')),...collect(path.join(root,'worker'))]);
if(label!=='baseline'){run('typecheck',[path.join(source,'node_modules','typescript','bin','tsc'),'--noEmit']);run('build',[path.join(source,'node_modules','vite','bin','vite.js'),'build']);}
fs.writeFileSync(path.join(artifacts,'result.json'),JSON.stringify({root,label,results},null,2));console.log(JSON.stringify({root,label,results}));process.exitCode=results.some(r=>r.status!==0)?1:0;
