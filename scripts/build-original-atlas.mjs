import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const sharp=require('../../glorton-research/tools/assets/node_modules/sharp');
import {optimizeOriginalAtlas,preserveBaseline,commonSymbols,projectiles} from './optimize-original-atlas.mjs';
import {buildItemVisuals} from './build-item-visuals.mjs';
import {buildPeachRocketFrames} from './build-peach-rocket-frames.mjs';
const root='../glorton-research/exported',out=process.argv[2]??'public/original',SIZE=2048;
preserveBaseline(out);
fs.mkdirSync(out,{recursive:true});
const inventory=JSON.parse(fs.readFileSync('../glorton-research/assets-inventory.json'));
const manifest={sprites:{},characters:{},exports:inventory.exports};
const names={strawberry:'SBLPlayer',peach:'PeachPlayer',trash:'TrashPlayer',coffee:'CoffeePlayer',default:'DefaultPlayer',aubergine:'AuberginePlayer'};
for(const [name,source]of Object.entries(names))manifest.characters[name]={pose:inventory.exports[source+'_Pose'],actions:Object.fromEntries(inventory.selected[source].children.map(p=>[p.name,{id:p.id,matrix:p.matrix,frames:p.frames}]))};
const fighterIds=new Set(Object.values(manifest.characters).flatMap(c=>Object.values(c.actions).map(clip=>clip.id)));
const wanted=new Set([...fighterIds,...['Star',...commonSymbols,...Object.values(projectiles).flat()].map(name=>manifest.exports[name]).filter(Boolean)]);
const written=new Set();
for(const skin of ['red','blue','green','orange']){
 let x=0,y=0,row=0,page=0,layers=[];
 const duplicate=new Map();
 async function flush(){
  if(!layers.length)return;
  const file=skin+'-'+page+'.png';
  await sharp({create:{width:SIZE,height:SIZE,channels:4,background:'#00000000'}}).composite(layers).png().toFile(out+'/'+file);
  written.add(file);layers=[];page++;x=0;y=0;row=0;
 }
 const dir=path.join(root,skin,'svg');
 for(const folder of fs.readdirSync(dir)){
  const id=Number(folder.match(/DefineSprite_(\d+)/)?.[1]);if(!id||!wanted.has(id))continue;
  if(skin!=='red'&&!fighterIds.has(id)&&![manifest.exports.Shield,manifest.exports.Spawn1].includes(id))continue;
  const frames=manifest.sprites[skin+':'+id]=[];
  const files=fs.readdirSync(path.join(dir,folder)).filter(n=>n.endsWith('.svg')).sort((a,b)=>parseInt(a)-parseInt(b));
  for(const file of files){
   const svg=fs.readFileSync(path.join(dir,folder,file),'utf8');
   const width=Number(svg.match(/width="([\d.]+)px"/)?.[1]??1),height=Number(svg.match(/height="([\d.]+)px"/)?.[1]??1);
   const transform=svg.match(/<g transform="matrix\(([^)]+)\)"/);
   const matrix=transform?transform[1].split(',').map(Number):[1,0,0,1,0,0];
   const scale=Math.min([109,121,132,135,137,149].includes(id)?1:3,(SIZE-4)/Math.max(width,height));
   const pw=Math.max(1,Math.ceil(width*scale)),ph=Math.max(1,Math.ceil(height*scale));
   const rendered=await sharp(Buffer.from(svg)).resize(pw,ph).png().toBuffer();
   const {data:png,info}=await sharp(rendered).trim({threshold:0}).png().toBuffer({resolveWithObject:true});
   const w=info.width,h=info.height;
   const ox=matrix[4]+(info.trimOffsetLeft??0)/scale,oy=matrix[5]+(info.trimOffsetTop??0)/scale;
   const digest=crypto.createHash('sha256').update(png).digest('hex');
   const same=duplicate.get(digest);
   if(same){frames.push({...same,ox,oy});continue;}
   if(x+w+2>SIZE){x=0;y+=row+2;row=0;}
   if(y+h+2>SIZE)await flush();
   layers.push({input:png,left:x,top:y});
   const frame={file:skin+'-'+page+'.png',x,y,w,h,width:w/scale,height:h/scale,ox,oy};
   frames.push(frame);duplicate.set(digest,frame);x+=w+2;row=Math.max(row,h);
  }
 }
 await flush();console.log('Packed',skin,page,'trimmed atlases');
}
fs.writeFileSync(out+'/atlas.json',JSON.stringify(manifest));
await buildItemVisuals({out,optimize:false});
await buildPeachRocketFrames({out,optimize:false});
await optimizeOriginalAtlas({out});
console.log('Sprite variants',Object.keys(manifest.sprites).length);