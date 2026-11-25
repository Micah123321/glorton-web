import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {optimizeOriginalAtlas,preserveBaseline} from './optimize-original-atlas.mjs';
const require=createRequire(import.meta.url),sharp=require('../../glorton-research/tools/assets/node_modules/sharp');
export async function buildPeachRocketFrames({out='public/original',optimize=true}={}){
 preserveBaseline(out);
 const file=path.join(out,'atlas.json'),atlas=JSON.parse(fs.readFileSync(file));
 const clip=atlas.characters.peach.actions.specialUp,id=10547,SIZE=2048;
 for(const skin of ['red','blue','green','orange']){
  const frames=(atlas.sprites[skin+':'+clip.id]??atlas.sprites['red:'+clip.id]).slice(),layers=[];let x=0,y=0,row=0,width=0;
  for(let frame=15;frame<=clip.frames;frame++){
   const source=fs.readFileSync(path.join('../glorton-research/exported',skin,'svg','DefineSprite_'+clip.id,frame+'.svg'),'utf8');
   const clean=source.replace(/<use[^>]*id="rocket"[^>]*\/>/g,'');
   if(clean===source)throw Error('Missing original rocket layer at '+skin+':'+frame);
   const transform=source.match(/<g transform="matrix\(([^)]+)\)"/)[1].split(',').map(Number);
   const {data,info}=await sharp(Buffer.from(clean),{density:216}).trim({threshold:0}).png().toBuffer({resolveWithObject:true});
   if(x+info.width>SIZE){x=0;y+=row+2;row=0;}
   if(y+info.height>SIZE)throw Error('Peach atlas exceeds dedicated page');
   layers.push({input:data,left:x,top:y});
   frames[frame-1]={file:'peach-fired-'+skin+'.png',x,y,w:info.width,h:info.height,width:info.width/3,height:info.height/3,ox:transform[4]+(info.trimOffsetLeft??0)/3,oy:transform[5]+(info.trimOffsetTop??0)/3};
   width=Math.max(width,x+info.width);x+=info.width+2;row=Math.max(row,info.height);
  }
  await sharp({create:{width,height:y+row,channels:4,background:'#00000000'}}).composite(layers).png().toFile(path.join(out,'peach-fired-'+skin+'.png'));
  atlas.sprites[skin+':'+id]=frames;
 }
 atlas.exports.PeachUpperFired=id;fs.writeFileSync(file,JSON.stringify(atlas));if(optimize)await optimizeOriginalAtlas({out});
 console.log('Packed fired upper-special frames for all peach skins; removed only baked rocket layer.');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildPeachRocketFrames();
