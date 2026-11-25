import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const digest = data => crypto.createHash('sha256').update(data).digest('hex');
export const isInputFile = name => /\.(?:[cm]?[jt]sx?|jsonc?|html|css|lock|ya?ml)$/.test(name) && !/^wrangler\.local\./.test(name);
export function collectInputs(root = process.cwd(), {verification = false, config} = {}) {
 const files = {};
 const add = relative => {
  const full = path.join(root, relative);
  const stat = fs.lstatSync(full);
  if (stat.isSymbolicLink()) throw Error('Input symlinks are not supported: ' + relative);
  if (stat.isDirectory()) {
   for (const name of fs.readdirSync(full).sort()) add(path.posix.join(relative, name));
  } else if (stat.isFile()) files[relative] = digest(fs.readFileSync(full));
  else throw Error('Unsupported input: ' + relative);
 };
 for (const dir of ['src', 'public', 'worker', 'migrations', ...(verification ? ['scripts', 'tests'] : [])]) {
  if (fs.existsSync(path.join(root, dir))) add(dir);
 }
 for (const name of verification ? fs.readdirSync(root).filter(isInputFile) : ['index.html', 'package.json', 'package-lock.json', 'wrangler.jsonc', 'vite.config.ts', 'tsconfig.json']) {
  if (fs.existsSync(path.join(root, name))) add(name);
 }
 if (config && !Object.hasOwn(files, config)) add(config);
 return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const verification = process.argv.includes('--verification');
 const configIndex = process.argv.indexOf('--config');
 const config = configIndex < 0 ? undefined : process.argv[configIndex + 1];
 const files = collectInputs(process.cwd(), {verification, config});
 fs.mkdirSync('artifacts', {recursive: true});
 fs.writeFileSync('artifacts/source-manifest.json', JSON.stringify({...(verification ? {inputSet: 'online-v1'} : {}), files}, null, 2));
 console.log('Recorded ' + Object.keys(files).length + ' source hashes.');
}
