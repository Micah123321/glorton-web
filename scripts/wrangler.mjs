import {existsSync} from 'node:fs';
import {spawn} from 'node:child_process';

const args=process.argv.slice(2);
if(!args.some(arg=>arg==='--config'||arg.startsWith('--config='))){
 const config=existsSync('wrangler.local.jsonc')?'wrangler.local.jsonc':'wrangler.jsonc';
 args.push('--config',config);
}
const child=spawn(process.execPath,['node_modules/wrangler/bin/wrangler.js',...args],{stdio:'inherit'});
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
process.once('SIGINT',()=>child.kill('SIGINT'));
process.once('SIGTERM',()=>child.kill('SIGTERM'));
