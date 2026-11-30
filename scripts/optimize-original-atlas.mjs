import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
export const sharp=require('../../glorton-research/tools/assets/node_modules/sharp');
export const skins=['red','blue','green','orange'];
export const commonSymbols=['BoomStar','BoomWave','BoomMatter','PunchDamage','PlayerDeath','Spawn1','Shield','Puff','MineVisible','GrenadeVisible','ItemIndicator'];
export const projectiles={peach:['Bullet','Rocket'],trash:['Garbage'],default:['EnergyBall'],coffee:['Poop'],aubergine:['Pencil']};
const geometry=['w','h','width','height','ox','oy'];
export function assetPlan(atlas){
 const plan=new Map();
 const include=(skin,id,group)=>{if(id&&atlas.sprites[skin+':'+id])plan.set(skin+':'+id,group);};
 for(const name of commonSymbols){include('red',atlas.exports[name],'common');if(['Spawn1','Shield'].includes(name))for(const skin of skins)include(skin,atlas.exports[name],'common');}
 include('red',atlas.exports.Star,'star');
 for(const [character,names] of Object.entries(projectiles))for(const name of names)include('red',atlas.exports[name],'projectile-'+character);
 for(const [character,data] of Object.entries(atlas.characters))for(const skin of skins){
  for(const clip of Object.values(data.actions))include(skin,clip.id,'fighter-'+character+'-'+skin);
  if(character==='peach')include(skin,atlas.exports.PeachUpperFired,'fighter-peach-'+skin);
 }
 return plan;
}
export function preserveBaseline(out='public/original',baseline='.verification/render-baseline'){
 if(fs.existsSync(path.join(baseline,'atlas.json')))return;
 const manifest=path.join(out,'atlas.json');if(!fs.existsSync(manifest))return;
 const atlas=JSON.parse(fs.readFileSync(manifest));fs.mkdirSync(baseline,{recursive:true});
 for(const file of new Set(Object.values(atlas.sprites).flatMap(frames=>frames.map(f=>f.file)))){
  if(path.basename(file)!==file)throw Error('Unexpected atlas path '+file);
  fs.copyFileSync(path.join(out,file),path.join(baseline,file));
 }
 // Write the manifest last so an interrupted backup is never considered complete.
 fs.copyFileSync(manifest,path.join(baseline,'atlas.json'));
}
function pack(items,maxSize=2048){
 const pages=[];
 const sorted=[...items].sort((a,b)=>b.h-a.h||b.w-a.w||a.digest.localeCompare(b.digest));
 for(const item of sorted){
  if(item.w>maxSize||item.h>maxSize)throw Error('Oversized frame');
  let best;
  for(const page of pages)for(const row of page.rows)if(row.height>=item.h&&row.x+item.w<=maxSize){const waste=(row.height-item.h)*maxSize+maxSize-row.x-item.w;if(!best||waste<best.waste)best={page,row,waste};}
  if(!best){let page=pages.find(p=>p.height+item.h+2<=maxSize);if(!page){page={rows:[],items:[],width:0,height:0};pages.push(page);}const row={x:0,y:page.height,height:item.h};page.rows.push(row);page.height+=item.h+2;best={page,row};}
  const {page,row}=best;item.x=row.x;item.y=row.y;row.x+=item.w+2;page.width=Math.max(page.width,item.x+item.w);page.items.push(item);item.page=pages.indexOf(page);
 }
 for(const page of pages)page.height=Math.max(...page.items.map(i=>i.y+i.h));
 return pages;
}
export async function optimizeOriginalAtlas({out='public/original',baseline='.verification/render-baseline',source=out}={}){
 preserveBaseline(out,baseline);
 const atlas=JSON.parse(fs.readFileSync(path.join(source,'atlas.json'))),plan=assetPlan(atlas),rects=new Map(),byFile=new Map();
 const references=new Map();
 for(const [key,group] of plan){const refs=[];references.set(key,refs);for(const frame of atlas.sprites[key]){
  const identity=[frame.file,frame.x,frame.y,frame.w,frame.h].join(':');let rect=rects.get(identity);
  if(!rect){rect={...frame};rects.set(identity,rect);if(!byFile.has(frame.file))byFile.set(frame.file,[]);byFile.get(frame.file).push(rect);}
  refs.push({frame,rect,group});
 }}
 for(const [file,rectangles] of byFile){
  const {data,info}=await sharp(fs.readFileSync(path.join(source,file))).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  for(const rect of rectangles){const pixels=Buffer.alloc(rect.w*rect.h*4);for(let y=0;y<rect.h;y++)data.copy(pixels,y*rect.w*4,((rect.y+y)*info.width+rect.x)*4,((rect.y+y)*info.width+rect.x+rect.w)*4);rect.pixels=pixels;rect.digest=crypto.createHash('sha256').update(String(rect.w)+':'+rect.h+':').update(pixels).digest('hex');}
 }
 // Skin-invariant clips use the red entry through the runtime's existing fallback.
 for(const [key,refs] of references){if(key.startsWith('red:'))continue;const red=references.get('red:'+key.split(':')[1]);if(red&&red.length===refs.length&&refs.every((ref,i)=>ref.rect.digest===red[i].rect.digest&&geometry.every(k=>ref.frame[k]===red[i].frame[k])))references.delete(key);}
 // Missing variants also cover manifests deduplicated by an earlier optimization run.
 for(const [character,data] of Object.entries(atlas.characters))for(const clip of Object.values(data.actions)){
  const red=references.get('red:'+clip.id);if(red&&skins.some(skin=>skin!=='red'&&!references.has(skin+':'+clip.id)))for(const ref of red)ref.group='projectile-'+character;
 }
 const groups=new Map();
 for(const refs of references.values())for(const ref of refs){let group=groups.get(ref.group);if(!group){group=new Map();groups.set(ref.group,group);}let item=group.get(ref.rect.digest);if(!item){item={w:ref.rect.w,h:ref.rect.h,pixels:ref.rect.pixels,digest:ref.rect.digest};group.set(item.digest,item);}ref.item=item;}
 const written=new Set(),textures={};
 for(const [name,items] of [...groups].sort(([a],[b])=>a.localeCompare(b))){const pages=pack(items.values());for(let i=0;i<pages.length;i++){
  const page=pages[i],file=name+'-'+i+'.webp',pixels=Buffer.alloc(page.width*page.height*4);
  // Direct row copies preserve RGB beneath alpha as well as visible edge pixels.
  for(const item of page.items)for(let y=0;y<item.h;y++)item.pixels.copy(pixels,((item.y+y)*page.width+item.x)*4,y*item.w*4,(y+1)*item.w*4);
  const encoded=await sharp(pixels,{raw:{width:page.width,height:page.height,channels:4}}).webp({lossless:true,exact:true,effort:6}).toBuffer();
  fs.writeFileSync(path.join(out,file),encoded);
  textures[file]={width:page.width,height:page.height,bytes:fs.statSync(path.join(out,file)).size,group:name};written.add(file);
  for(const item of page.items)item.file=file;
 }}
 const sprites={};for(const [key,refs] of references)sprites[key]=refs.map(({frame,item})=>({...frame,file:item.file,x:item.x,y:item.y}));
 const result={...atlas,sprites,textures,layoutVersion:2};fs.writeFileSync(path.join(out,'atlas.json'),JSON.stringify(result));
 // Original pages are backed up; generated pages are reproducible from that baseline.
 for(const file of new Set(Object.values(atlas.sprites).flatMap(frames=>frames.map(f=>f.file))))if(!written.has(file)&&path.basename(file)===file&&(fs.existsSync(path.join(baseline,file))||(atlas.layoutVersion===2&&atlas.textures?.[file]))&&fs.existsSync(path.join(out,file)))fs.unlinkSync(path.join(out,file));
 console.log(JSON.stringify({sprites:Object.keys(sprites).length,frames:Object.values(sprites).reduce((n,f)=>n+f.length,0),textures:written.size,bytes:Object.values(textures).reduce((n,t)=>n+t.bytes,0),rgbaBytes:Object.values(textures).reduce((n,t)=>n+t.width*t.height*4,0)}));
 return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await optimizeOriginalAtlas();
