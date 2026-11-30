import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {assetPlan,commonSymbols,projectiles,sharp,skins} from './optimize-original-atlas.mjs';
const baseline=process.argv[2]??'.verification/render-baseline',out=process.argv[3]??'public/original';
const before=JSON.parse(fs.readFileSync(path.join(baseline,'atlas.json'))),after=JSON.parse(fs.readFileSync(path.join(out,'atlas.json')));
assert.deepEqual(after.characters,before.characters,'Character matrices, timelines and hand metadata');
assert.deepEqual(after.exports,before.exports,'Peach and item export IDs');
const plan=assetPlan(before),hashes=new Map();
async function frameHashes(root,atlas,keys){
 const grouped=new Map(),result=new Map();
 for(const key of keys){const frames=atlas.sprites[key]??atlas.sprites['red:'+key.split(':')[1]];assert.ok(frames,'Missing '+key);result.set(key,frames.map(frame=>{const id=[frame.file,frame.x,frame.y,frame.w,frame.h].join(':');if(!grouped.has(frame.file))grouped.set(frame.file,new Map());grouped.get(frame.file).set(id,frame);return id;}));}
 for(const [file,rectangles] of grouped){
  const {data,info}=await sharp(path.join(root,file)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  for(const [id,f] of rectangles){assert.ok(f.x>=0&&f.y>=0&&f.x+f.w<=info.width&&f.y+f.h<=info.height,'Out-of-bounds '+id);const hash=crypto.createHash('sha256');for(let y=0;y<f.h;y++)hash.update(data.subarray(((f.y+y)*info.width+f.x)*4,((f.y+y)*info.width+f.x+f.w)*4));hashes.set(root+':'+id,hash.digest('hex'));}
 }
 return result;
}
const oldHashes=await frameHashes(baseline,before,plan.keys()),newHashes=await frameHashes(out,after,plan.keys());
let frames=0;
for(const key of plan.keys()){
 const old=before.sprites[key],next=after.sprites[key]??after.sprites['red:'+key.split(':')[1]];assert.equal(next.length,old.length,'Timeline '+key);
 for(let i=0;i<old.length;i++){for(const field of ['w','h','width','height','ox','oy'])assert.equal(next[i][field],old[i][field],key+':'+i+' '+field);assert.equal(hashes.get(out+':'+newHashes.get(key)[i]),hashes.get(baseline+':'+oldHashes.get(key)[i]),'RGBA '+key+':'+i);frames++;}
}
for(const key of Object.keys(after.sprites))assert.ok(plan.has(key),'Unused sprite '+key);
for(const [character,data] of Object.entries(after.characters))for(const [action,clip] of Object.entries(data.actions)){
 if(skins.some(skin=>skin!=='red'&&!after.sprites[skin+':'+clip.id]))for(const frame of after.sprites['red:'+clip.id]??[])assert.equal(after.textures[frame.file]?.group,'projectile-'+character,'Shared action page '+character+':'+action);
}
const textureMetadata=new Map();
async function stats(root,atlas,files){let bytes=0,rgbaBytes=0;for(const file of files){const key=root+':'+file;let m=textureMetadata.get(key);if(!m){m=await sharp(path.join(root,file)).metadata();textureMetadata.set(key,m);}bytes+=fs.statSync(path.join(root,file)).size;rgbaBytes+=m.width*m.height*4;}return {files:files.size,bytes,rgbaBytes};}
function loadFiles(atlas,fighters,allCharacters=false,starItems=false,legacy=false){
 const files=new Set(legacy?['item-visuals.png']:[]),include=(id,skin='red')=>{for(const f of atlas.sprites[skin+':'+id]??atlas.sprites['red:'+id]??[])files.add(f.file);};
 for(const name of legacy?[...commonSymbols,'Spawn2','Garbage','Bullet','Rocket','EnergyBall','Poop','Pencil','Star']:commonSymbols)include(atlas.exports[name]);
 if(starItems)include(atlas.exports.Star);
 const selected=allCharacters?Object.keys(atlas.characters):[...new Set(fighters.map(f=>f.character))];
 for(const character of selected){for(const name of projectiles[character]??[])include(atlas.exports[name]);const variants=allCharacters?[...new Set(fighters.map(f=>f.skin??'red'))]:fighters.filter(f=>f.character===character).map(f=>f.skin??'red');for(const skin of variants){for(const clip of Object.values(atlas.characters[character].actions))include(clip.id,skin);for(const name of ['Shield','Spawn1'])include(atlas.exports[name],skin);if(character==='peach')include(atlas.exports.PeachUpperFired,skin);}}
 return files;
}
const scenarios=[['duel',[{character:'strawberry',skin:'red'},{character:'peach',skin:'blue'}],false,false],['four',[{character:'trash',skin:'red'},{character:'coffee',skin:'blue'},{character:'default',skin:'green'},{character:'aubergine',skin:'orange'}],false,false],['endurance',[{character:'strawberry',skin:'red'},{character:'peach',skin:'blue'}],true,false],['duel-star',[{character:'strawberry',skin:'red'},{character:'peach',skin:'blue'}],false,true]];
const nonRed=skins.filter(skin=>skin!=='red'),nonRedTeam=Object.keys(after.characters).map((character,i)=>({character,skin:nonRed[i%nonRed.length]}));
for(const character of Object.keys(after.characters))for(const skin of nonRed)scenarios.push([character+'-'+skin,[{character,skin}],false,false]);
scenarios.push(['non-red-team',nonRedTeam,false,false],['mixed-red-team',nonRedTeam.map((f,i)=>i===0?{...f,skin:'red'}:f),false,false]);
const rosters={};for(const [name,fighters,all,star] of scenarios){
 const loaded=loadFiles(after,fighters,all,star),selected=new Set();
 for(const character of all?Object.keys(after.characters):new Set(fighters.map(f=>f.character)))for(const skin of all?new Set(fighters.length?fighters.map(f=>f.skin??'red'):['red']):fighters.filter(f=>f.character===character).map(f=>f.skin??'red'))selected.add('fighter-'+character+'-'+skin);
 for(const file of loaded){const group=after.textures[file]?.group;assert.ok(group,'Missing texture group '+file);if(group.startsWith('fighter-'))assert.ok(selected.has(group),name+' loaded unselected fighter page '+file);}
 rosters[name]={before:await stats(baseline,before,loadFiles(before,fighters,all,star,true)),after:await stats(out,after,loaded)};
}
for(const [name,data] of Object.entries(rosters)){assert.ok(data.after.bytes<data.before.bytes,name+' download regression');assert.ok(data.after.rgbaBytes<data.before.rgbaBytes,name+' RGBA regression');}
const files=new Set(Object.values(after.sprites).flatMap(fs=>fs.map(f=>f.file)));for(const file of files){assert.ok(file.endsWith('.webp'));const m=textureMetadata.get(out+':'+file)??await sharp(path.join(out,file)).metadata();assert.equal(m.format,'webp');assert.equal(m.width,after.textures[file].width);assert.equal(m.height,after.textures[file].height);}
const report={frames,variants:plan.size,retainedVariants:Object.keys(after.sprites).length,removedVariants:Object.keys(before.sprites).length-Object.keys(after.sprites).length,before:await stats(baseline,before,new Set(Object.values(before.sprites).flatMap(fs=>fs.map(f=>f.file)))),after:await stats(out,after,files),rosters};
fs.mkdirSync('.verification',{recursive:true});fs.writeFileSync('.verification/render-assets-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
