import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';

export function selectWranglerConfig(args = [], root = process.cwd()) {
 const selected = [];
 for (let i = 0; i < args.length; i++) {
  if (args[i] === '--config' || args[i] === '-c') selected.push(args[++i]);
  else if (args[i].startsWith('--config=')) selected.push(args[i].slice(9));
 }
 if (selected.length > 1 || selected.some(value => !value || value.startsWith('-'))) throw Error('Exactly one Wrangler config is required');
 const config = selected[0] ?? (existsSync(path.join(root, 'wrangler.local.jsonc')) ? 'wrangler.local.jsonc' : 'wrangler.jsonc');
 return {config, args: selected.length ? [...args] : [...args, '--config', config]};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const {args} = selectWranglerConfig(process.argv.slice(2));
 const child = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {stdio: 'inherit'});
 child.on('error', error => {console.error(error.message); process.exitCode = 1;});
 child.on('exit', code => {process.exitCode = code ?? 1;});
 process.once('SIGINT', () => child.kill('SIGINT'));
 process.once('SIGTERM', () => child.kill('SIGTERM'));
}
