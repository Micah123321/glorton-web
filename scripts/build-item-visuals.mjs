import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {optimizeOriginalAtlas,preserveBaseline} from './optimize-original-atlas.mjs';
const require=createRequire(import.meta.url),sharp=require('../../glorton-research/tools/assets/node_modules/sharp');
export async function buildItemVisuals({out='public/original',optimize=true}={}){
 preserveBaseline(out);
 const file=path.join(out,'atlas.json'),atlas=JSON.parse(fs.readFileSync(file));
 const inventory=JSON.parse(fs.readFileSync('../glorton-research/binary-analysis.json'));
 const identity={sx:1,sy:1,r0:0,r1:0,tx:0,ty:0};
 function multiply(a,b){return {sx:a.sx*b.sx+a.r0*b.r1,sy:a.r1*b.r0+a.sy*b.sy,r0:a.sx*b.r0+a.r0*b.sy,r1:a.r1*b.sx+a.sy*b.r1,tx:a.sx*b.tx+a.r0*b.ty+a.tx,ty:a.r1*b.tx+a.sy*b.ty+a.ty};}
 function handAt(id,frame,seen=new Set()){
  const sprite=inventory.sprites[id];if(!sprite||seen.has(id))return null;
  const chain=new Set(seen).add(id),display=new Map();
  for(const p of sprite.placements){if(p.frame>frame)continue;display.set(p.depth,{...display.get(p.depth),...p});}
  for(const p of display.values()){
   const child=inventory.sprites[p.id];if(!child)continue;
   if(p.name==='hand'&&child.labels.some(l=>l.label==='mine'||l.label==='grenade'))return Object.fromEntries(['mine','grenade'].map(kind=>{const label=child.labels.find(l=>l.label===kind);const item=label&&child.placements.find(p=>p.frame===label.frame&&p.id===atlas.exports[kind==='mine'?'Mine':'Grenade']);return [kind,multiply(p.matrix??identity,item?.matrix??{...identity,tx:5.75,ty:7.5})];}));
   const nested=handAt(p.id,Math.min(frame,child.frames),chain);if(nested)return Object.fromEntries(Object.entries(nested).map(([key,m])=>[key,multiply(p.matrix??identity,m)]));
  }
  return null;
 }
 for(const character of Object.values(atlas.characters))for(const clip of Object.values(character.actions))clip.hands=Array.from({length:clip.frames},(_,i)=>handAt(clip.id,i+1));
 const layers=[];let x=0,height=0;
 for(const [id,name,shift]of [[49,'MineVisible',0],[51,'GrenadeVisible',7],[906,'ItemIndicator',0]]){
  const svg=fs.readFileSync('../glorton-research/item-shapes/'+id+'.svg','utf8');
  const m=svg.match(/<g transform="matrix\(([^)]+)\)"/)[1].split(',').map(Number);
  const {data,info}=await sharp(Buffer.from(svg),{density:216}).trim({threshold:0}).png().toBuffer({resolveWithObject:true});
  const frame={file:'item-visuals.png',x,y:0,w:info.width,h:info.height,width:info.width/3,height:info.height/3,ox:m[4]+(info.trimOffsetLeft??0)/3,oy:m[5]+(info.trimOffsetTop??0)/3+shift};
  layers.push({input:data,left:x,top:0});x+=info.width+4;height=Math.max(height,info.height);
  const key=id+10000;atlas.exports[name]=key;for(const skin of ['red','blue','green','orange'])delete atlas.sprites[skin+':'+key];atlas.sprites['red:'+key]=[frame];
 }
 await sharp({create:{width:x-4,height,channels:4,background:'#00000000'}}).composite(layers).png().toFile(path.join(out,'item-visuals.png'));
 fs.writeFileSync(file,JSON.stringify(atlas));if(optimize)await optimizeOriginalAtlas({out});
 console.log('Packed original item shapes and preserved hand transforms');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildItemVisuals();
