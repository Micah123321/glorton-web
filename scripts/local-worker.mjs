import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import path from 'node:path';

const state=path.resolve(process.argv[2]??'.local/state');
const profile=path.resolve('.local/worker-profile');
mkdirSync(state,{recursive:true});mkdirSync(profile,{recursive:true});
const env={PATH:process.env.PATH,Path:process.env.Path,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:profile,APPDATA:profile,LOCALAPPDATA:profile,XDG_CONFIG_HOME:profile,WRANGLER_SEND_METRICS:'false',CI:'1'};
const run=args=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,['scripts/wrangler.mjs',...args],{stdio:'inherit',env});process.once('SIGINT',()=>child.kill());process.once('SIGTERM',()=>child.kill());child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error('Local Worker exited '+code)));});
await run(['d1','migrations','apply','glorton-leaderboard','--local','--persist-to',state]);
await run(['dev','--local','--persist-to',state,'--port','8787']);
