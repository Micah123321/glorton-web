import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const source='//wsl.localhost/Debian/var/tmp/glorton-online-uSLQY9/project';
const dest=path.resolve('artifacts/online-release-20261125');
if(fs.existsSync(dest))throw Error('Release directory already exists');
const manifest=JSON.parse(fs.readFileSync(source+'/artifacts/source-manifest.json','utf8'));
fs.mkdirSync(dest,{recursive:true});
for(const [file,hash]of Object.entries(manifest.files)){
 const data=fs.readFileSync(source+'/'+file);if(crypto.createHash('sha256').update(data).digest('hex')!==hash)throw Error('Verified source changed: '+file);
 const out=path.join(dest,file);fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,data);
}
fs.cpSync(source+'/dist',dest+'/dist',{recursive:true});
fs.mkdirSync(dest+'/scripts');fs.copyFileSync('scripts/wrangler.mjs',dest+'/scripts/wrangler.mjs');fs.copyFileSync('wrangler.local.jsonc',dest+'/wrangler.local.jsonc');
fs.writeFileSync(dest+'/source-manifest.json',JSON.stringify(manifest,null,2));
fs.symlinkSync(path.resolve('node_modules'),dest+'/node_modules','junction');
console.log(JSON.stringify({release:dest,verifiedFiles:Object.keys(manifest.files).length,source}));
