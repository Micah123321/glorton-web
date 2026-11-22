import {spawn} from 'node:child_process';
import {mkdirSync,existsSync} from 'node:fs';

const children=new Set();
function launch(script,args){
 const child=spawn(process.execPath,[script,...args],{stdio:'inherit'});children.add(child);
 child.on('exit',code=>{children.delete(child);if(code&&children.size)stop(code);});return child;
}
function wait(child){return new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error('Development setup exited '+code)));});}
function stop(code=0){for(const child of children)child.kill();process.exitCode=code;}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
mkdirSync('.local/state',{recursive:true});
try{
 if(!existsSync('dist/index.html'))await wait(launch('node_modules/vite/bin/vite.js',['build']));
 launch('scripts/local-worker.mjs',[]);
 launch('node_modules/vite/bin/vite.js',['--host','127.0.0.1','--port','5173','--strictPort']);
}catch(error){console.error(error.message);stop(1);}
