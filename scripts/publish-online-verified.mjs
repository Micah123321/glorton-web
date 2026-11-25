import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {verifyRelease} from './verification-manifest.mjs';

try {
 const args = process.argv.slice(2);
 let check = false, base = path.resolve('artifacts/online-verification/smooth');
 const configArgs = [];
 for (let i = 0; i < args.length; i++) {
  if (args[i] === '--check') check = true;
  else if (args[i] === '--evidence' && args[i + 1]) base = path.resolve(args[++i]);
  else if (args[i] === '--config' && args[i + 1]) configArgs.push('--config', args[++i]);
  else throw Error('Usage: publish-online-verified.mjs [--check] [--evidence DIR] [--config FILE]');
 }
 const verify = () => verifyRelease({base, configArgs});
 const receipt = verify();
 console.log('Verified ' + Object.keys(receipt.inputs.files).length + ' input hashes and complete isolated run ' + receipt.runId + '; config=' + receipt.configuration.path + ' (' + receipt.configuration.kind + ', sha256=' + receipt.configuration.sha256 + ').');
 if (!check) {
  for (const entry of [
   ['node_modules/typescript/bin/tsc', '--noEmit'],
   ['node_modules/vite/bin/vite.js', 'build', '--configLoader', 'runner'],
   ['scripts/wrangler.mjs', 'deploy', '--config', receipt.configuration.path],
  ]) {
   verify();
   const result = spawnSync(process.execPath, entry, {stdio: 'inherit'});
   if (result.error) throw result.error;
   if (result.signal || result.status !== 0) throw Error('Publish stage failed: ' + entry[0] + ' (exit=' + result.status + ')');
  }
 }
} catch (error) {console.error(error.message); process.exitCode = 1;}
