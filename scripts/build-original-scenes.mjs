import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url),sharp=require('../../glorton-research/tools/assets/node_modules/sharp');
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const root=path.resolve(project,'../glorton-research'),out=path.join(project,'public/original/scenes');
const baseline=path.join(project,'.verification/render-scene-baseline');
const verification=path.join(project,'.verification/render-scenes');fs.mkdirSync(verification,{recursive:true});
const manifest=path.join(project,'public/original/scenes.json');
const inv=JSON.parse(fs.readFileSync(path.join(root,'binary-analysis.json'))),assets=JSON.parse(fs.readFileSync(path.join(root,'assets-inventory.json')));
fs.mkdirSync(out,{recursive:true});fs.mkdirSync(baseline,{recursive:true});
// Preserve the pre-optimization renderer's inputs once, including every animation frame.
if(!fs.existsSync(path.join(baseline,'scenes.json'))){
 const old=JSON.parse(fs.readFileSync(manifest));
 for(const frames of Object.values(old.symbols))for(const frame of frames)fs.copyFileSync(path.join(out,frame.file),path.join(baseline,frame.file));
 fs.copyFileSync(manifest,path.join(baseline,'scenes.json'));
}
const result={symbols:{},stages:{}},report={frames:[],b52:{},totals:{beforePixels:0,afterPixels:0,beforeBytes:0,afterBytes:0}};
const source=new Map();
for(const name of fs.readdirSync(path.join(root,'exported/scenes/shapes')))if(name.endsWith('.svg'))source.set(Number(name.split('.')[0]),[path.join(root,'exported/scenes/shapes',name)]);
for(const folder of fs.readdirSync(path.join(root,'exported/scenes/sprites'))){
 const id=Number(folder.match(/DefineSprite_([0-9]+)/)?.[1]);
 source.set(id,fs.readdirSync(path.join(root,'exported/scenes/sprites',folder)).filter(n=>n.endsWith('.svg')).sort((a,b)=>parseInt(a)-parseInt(b)).map(n=>path.join(root,'exported/scenes/sprites',folder,n)));
}
const b52=[];
// Derive child definitions from the shipped frame, not from a flattened bitmap.
const b52Sources=source.get(833);
if(!b52Sources||b52Sources.length!==18)throw Error('Expected all 18 authored B52 SVG frames');
// A fresh checkout has WebP layers, so reconstruct the comparison PNGs from
// each independent authored SVG instead of relying on an old local backup.
for(let i=0;i<b52Sources.length;i++){
 const file=path.join(baseline,'833-'+i+'.png');
 if(!fs.existsSync(file))await sharp(fs.readFileSync(b52Sources[i])).resize(4096,302).png().toFile(file);
}
const b52Svg=fs.readFileSync(b52Sources[0],'utf8');
const b52Defs=b52Svg.match(/<defs>([\s\S]*?)<\/defs>/)[1];
const b52Uses=[...b52Svg.matchAll(/<use [^>]+\/>/g)].map(m=>m[0]);
const b52Tracks=[1,2,3].map(depth=>inv.sprites[833].placements.filter(p=>p.depth===depth));
const b52Layers=[];
function normalizeTransparent(raw){for(let p=0;p<raw.length;p+=4)if(raw[p+3]===0)raw.fill(0,p,p+3);return raw;}
function bounds(raw,w,h){let left=w,top=h,right=-1,bottom=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(raw[(y*w+x)*4+3]){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}return right<0?{left:0,top:0,width:1,height:1}:{left,top,width:right-left+1,height:bottom-top+1};}
for(const [id,files] of source){
 if(id===833)continue;
 result.symbols[id]=[];
 for(let i=0;i<files.length;i++){
  const svg=fs.readFileSync(files[i],'utf8'),w=Number(svg.match(/width="([0-9.]+)px"/)?.[1]??1),h=Number(svg.match(/height="([0-9.]+)px"/)?.[1]??1);
  const matrix=svg.match(/<g transform="matrix[(]([^)]*)[)]"/)?.[1].split(',').map(Number)??[1,0,0,1,0,0];
  if(w<=0||h<=0)continue;
  const scale=Math.min(2,4096/Math.max(w,h)),pw=Math.max(1,Math.ceil(w*scale)),ph=Math.max(1,Math.ceil(h*scale));
  const raw=normalizeTransparent(await sharp(Buffer.from(svg)).resize(pw,ph).ensureAlpha().raw().toBuffer());
  const crop=bounds(raw,pw,ph),file=id+'-'+i+'.webp';
  const cropped=await sharp(raw,{raw:{width:pw,height:ph,channels:4}}).extract(crop).raw().toBuffer();
  const encoded=await sharp(cropped,{raw:{width:crop.width,height:crop.height,channels:4}}).webp({lossless:true,effort:6}).toBuffer();
  const decoded=normalizeTransparent(await sharp(encoded).ensureAlpha().raw().toBuffer());
  if(!cropped.equals(decoded))throw Error('Lossless pixel verification failed: '+file);
  let opaque=true;for(let p=3;p<cropped.length;p+=4)if(cropped[p]!==255){opaque=false;break;}
  fs.writeFileSync(path.join(out,file),encoded);
  result.symbols[id].push({file,width:crop.width*w/pw,height:crop.height*h/ph,ox:matrix[4]-crop.left*w/pw,oy:matrix[5]-crop.top*h/ph,pixelWidth:crop.width,pixelHeight:crop.height,opaque});
  const oldFile=path.join(baseline,id+'-'+i+'.png');let baselineEqual=null;
  if(fs.existsSync(oldFile)){const old=normalizeTransparent(await sharp(oldFile).ensureAlpha().raw().toBuffer());baselineEqual=old.equals(raw);if(!baselineEqual)throw Error('Source differs from original baseline: '+file);report.totals.beforeBytes+=fs.statSync(oldFile).size;}
  report.frames.push({id,frame:i,file,source:path.relative(project,files[i]).split(path.sep).join('/'),original:[pw,ph],crop,baselineEqual,visibleRgbaDifferences:0,sha256:createHash('sha256').update(encoded).digest('hex')});
  report.totals.beforePixels+=pw*ph;report.totals.afterPixels+=crop.width*crop.height;report.totals.afterBytes+=encoded.length;
 }
}
// The two moving shapes contain repeated vector contours at x=382.6 / 1364.7.
// Keep full child textures for exact authored-placement reconstruction; runtime samples
// one period from them, preserving transparent silhouettes and depth order.
const clip={x:-2166.05,y:21.05,width:4094.25,height:301.05};
const periods=[0,382.6,1364.7];
for(let d=0;d<3;d++){
 const track=b52Tracks[d],id=track[0].id,extent=[565,767,2731][d];
 const body=b52Defs.match(new RegExp('<g id="shape'+d+'">([\\s\\S]*?)</g>'))[1];
 const svg='<svg xmlns:ffdec="https://www.free-decompiler.com/flash" xmlns="http://www.w3.org/2000/svg" width="'+(extent*2)+'" height="660" viewBox="-1 -1 '+extent+' 330">'+body+'</svg>';
 const raw=normalizeTransparent(await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer()),crop=bounds(raw,extent*2,660);
 const pixels=await sharp(raw,{raw:{width:extent*2,height:660,channels:4}}).extract(crop).raw().toBuffer();
 const encoded=await sharp(pixels,{raw:{width:crop.width,height:crop.height,channels:4}}).webp({lossless:true,effort:6}).toBuffer();
 const decoded=normalizeTransparent(await sharp(encoded).ensureAlpha().raw().toBuffer());
 if(!pixels.equals(decoded))throw Error('Child lossless verification failed: '+id);
 const file=id+'-0.webp',f={file,width:crop.width/2,height:crop.height/2,ox:1-crop.left/2,oy:1-crop.top/2,pixelWidth:crop.width,pixelHeight:crop.height,opaque:false};
 fs.writeFileSync(path.join(out,file),encoded);result.symbols[id]=[f];
 const first=track[0].matrix,last=track.at(-1).matrix;
 const velocity=d?(last.tx-first.tx)/(track.length-1):0;
 b52Layers.push({id,matrix:{...first,ty:(first.ty+last.ty)/2},period:periods[d],velocity});
 const png=await sharp(decoded,{raw:{width:crop.width,height:crop.height,channels:4}}).png().toBuffer();
 b52.push({f,png,encoded,body});
 report.totals.afterPixels+=crop.width*crop.height;report.totals.afterBytes+=encoded.length;
}
result.composites={833:{clip,layers:b52Layers}};
const metrics=(a,b)=>{let different=0,alphaDifferent=0,maskDifferent=0,sum=0,max=0;for(let p=0;p<a.length;p+=4){let changed=false;if(a[p+3]!==b[p+3])alphaDifferent++;if((a[p+3]>0)!==(b[p+3]>0))maskDifferent++;for(let k=0;k<4;k++){const delta=Math.abs(k===3?a[p+k]-b[p+k]:a[p+k]*a[p+3]/255-b[p+k]*b[p+3]/255);sum+=delta;max=Math.max(max,delta);if(delta)changed=true;}if(changed)different++;}return {different,alphaDifferent,maskDifferent,premultipliedMae:sum/a.length,max};};
const wrapper=body=>'<svg xmlns:ffdec="https://www.free-decompiler.com/flash" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="4094.25px" height="301.05px"><g transform="translate(2166.05 -21.05)">'+body+'</g><defs>'+b52Defs+'</defs></svg>';
const raster=async svg=>normalizeTransparent(await sharp(Buffer.from(svg)).resize(4096,302).ensureAlpha().raw().toBuffer());
report.b52={representation:'3 static child textures; independent continuous periodic translation',clip,tracks:b52Tracks,layers:b52Layers,frames:[],seams:[],corrections:'831/832 repeat one verified contour period instead of resetting the entire 18-frame composite; subpixel vertical drift is fixed at its midpoint; moving contours tile inside the original SVG viewport (finite offscreen source edges are intentionally extended).',beforeDecodedBytes:0,trimmedBeforeDecodedBytes:0,afterDecodedBytes:b52.reduce((n,b)=>n+b.f.pixelWidth*b.f.pixelHeight*4,0)};
for(let i=0;i<18;i++){
 const original=normalizeTransparent(await sharp(path.join(baseline,'833-'+i+'.png')).ensureAlpha().raw().toBuffer());
 const placements=b52Tracks.map(t=>(t[i]??t[0]).matrix);
 const vectors=placements.map((m,d)=>'<g transform="translate('+m.tx+' '+m.ty+')">'+b52[d].body+'</g>').join('');
 const textures=placements.map((m,d)=>{const {f,png}=b52[d];return '<image x="'+(m.tx-f.ox)+'" y="'+(m.ty-f.oy)+'" width="'+f.width+'" height="'+f.height+'" xlink:href="data:image/png;base64,'+png.toString('base64')+'"/>';}).join('');
 const vector=metrics(original,await raster(wrapper(vectors))),texture=metrics(original,await raster(wrapper(textures)));
 if(vector.different)throw Error('Child placement/source mismatch at frame '+(i+1));
 report.b52.frames.push({frame:i+1,vector,texture});
 const cropped=bounds(original,4096,302);report.b52.beforeDecodedBytes+=original.length;report.b52.trimmedBeforeDecodedBytes+=cropped.width*cropped.height*4;
 report.totals.beforePixels+=4096*302;report.totals.beforeBytes+=fs.statSync(path.join(baseline,'833-'+i+'.png')).size;
}
for(let d=1;d<3;d++){
 const t=b52Tracks[d],first=t[0].matrix,last=t.at(-1).matrix,l=b52Layers[d];
 report.b52.seams.push({id:l.id,authoredReset:{dx:first.tx-last.tx,dy:first.ty-last.ty},period:l.period,velocityPerFrame:l.velocity,continuousPeriodMs:l.period/l.velocity*1000/30,maxVerticalCorrection:Math.abs(last.ty-first.ty)/2});
}
for(const [stage,name] of Object.entries({rooftop:'Rooftop',mogadishu:'Mogadishu',b52:'B52',space:'Space'})){
 const s=inv.sprites[assets.exports[name]],hidden=new Set(s.placements.filter(p=>p.name&&/^(Fixed|Moving|AI|Spawn|Boom|Killer)/.test(p.name)).map(p=>p.depth));
 result.stages[stage]={frames:s.frames,background:assets.exports[name+'_Background'],thumb:assets.exports[name+'_Thumb'],placements:s.placements.filter(p=>!hidden.has(p.depth))};
}
// Optional isolated raster verification: no application entrypoint, network, storage or test runner.
if(process.argv.includes('--verify-browser')){
 const {chromium}=require('@playwright/test'),ts=require('typescript');
 const renderer=ts.transpileModule(fs.readFileSync(path.join(project,'src/game/original-scenes.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
 const fixture={...result,stages:{...result.stages,b52:{...result.stages.b52,frames:1,placements:[{frame:1,depth:1,id:833,matrix:{sx:1,sy:1,r0:0,r1:0,tx:0,ty:0}}]}}};
 const native=await sharp(Buffer.from(b52Svg)).metadata(),cover=Math.max(4096/native.width,302/native.height);
 const projection={scale:cover,cropX:Math.floor((Math.round(native.width*cover)-4096)/2),cropY:Math.floor((Math.round(native.height*cover)-302)/2),native:[native.width,native.height],target:[4096,302]};
 report.b52.baselineProjection=projection;
 const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER});
 try{
  const page=await browser.newPage({viewport:{width:1260,height:460},deviceScaleFactor:1});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route('**/*',async route=>{const pathname=new URL(route.request().url()).pathname;
   if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><style>body{font:14px sans-serif;background:#eceff3;color:#172233;margin:16px}canvas{width:1200px;height:88px;background:repeating-conic-gradient(#ddd 0% 25%,#fff 0% 50%) 50% / 12px 12px;display:block}p{margin:8px 0}</style><h3>B52: original PNG / reconstructed child textures / continuous periodic renderer</h3>'});
   if(pathname==='/favicon.ico')return route.fulfill({status:204,body:''});
   if(pathname==='/renderer.js')return route.fulfill({contentType:'text/javascript',body:renderer});
   if(pathname==='/original/scenes.json')return route.fulfill({contentType:'application/json',body:JSON.stringify(fixture)});
   const name=path.basename(pathname);
   if(/^833-\d+\.png$/.test(name))return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(baseline,name))});
   if(/^(830|831|832|211)-0\.webp$/.test(name))return route.fulfill({contentType:'image/webp',body:fs.readFileSync(path.join(out,name))});
   return route.abort();
  });
  await page.goto('http://scene-verification.invalid/');
  report.b52.browser=await page.evaluate(async ({tracks,layerFrames,periods,clip,projection})=>{
   const renderer=await import('/renderer.js');await renderer.loadOriginalScenes('b52');
   const load=async src=>{const image=new Image();image.src=src;await image.decode();return image;};
   const images=await Promise.all(layerFrames.map(f=>load('/original/scenes/'+f.file)));
   const make=()=>{const canvas=document.createElement('canvas');canvas.width=4096;canvas.height=302;return canvas;};
   const base=make(),rebuilt=make(),continuous=make(),a=base.getContext('2d'),b=rebuilt.getContext('2d'),c=continuous.getContext('2d');
   const raw=ctx=>ctx.getImageData(0,0,4096,302).data;
   const diff=(x,y,left=0,right=4096)=>{let changed=0,mask=0,maskBeyondOnePixel=0,alpha=0,total=0,max=0;for(let row=0;row<302;row++)for(let col=left;col<right;col++){const p=(row*4096+col)*4;let change=false;for(let k=0;k<4;k++){const d=Math.abs(k===3?x[p+k]-y[p+k]:x[p+k]*x[p+3]/255-y[p+k]*y[p+3]/255);total+=d;max=Math.max(max,d);if(d)change=true;}if(change)changed++;if(x[p+3]!==y[p+3])alpha++;if((x[p+3]>0)!==(y[p+3]>0)){mask++;const missing=x[p+3]>0?y:x;let nearby=false;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const yy=row+dy,xx=col+dx;if(xx>=0&&xx<4096&&yy>=0&&yy<302&&missing[(yy*4096+xx)*4+3]>0)nearby=true;}if(!nearby)maskBeyondOnePixel++;}}return {changed,mask,maskBeyondOnePixel,alpha,mae:total/((right-left)*302*4),max};};
   const begin=ctx=>{ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,4096,302);const cover=projection.scale;ctx.setTransform(cover,0,0,cover,-clip.x*cover-projection.cropX,-clip.y*cover-projection.cropY);};
   const render=time=>{begin(c);renderer.drawOriginalScene(c,'b52',time);return raw(c);};
   const frames=[];
   for(let i=0;i<18;i++){
    const image=await load('/baseline/833-'+i+'.png');a.clearRect(0,0,4096,302);a.drawImage(image,0,0);begin(b);
    for(let d=0;d<3;d++){const f=layerFrames[d],m=(tracks[d][i]??tracks[d][0]).matrix;b.drawImage(images[d],m.tx-f.ox,m.ty-f.oy,f.width,f.height);}
    const original=raw(a),texture=raw(b),current=render(i*1000/30);
    const left=Math.ceil(-clip.x*projection.scale-projection.cropX),right=Math.floor((562-clip.x)*projection.scale-projection.cropX);
    frames.push({frame:i+1,texture:diff(original,texture),continuousVisible:diff(original,current,left,right),continuousFull:diff(original,current)});
   }
   const seams=[600,...periods.slice(1).map((period,d)=>period/((tracks[d+1].at(-1).matrix.tx-tracks[d+1][0].matrix.tx)/17)*1000/30)].map(time=>({time,delta:diff(render(time-.001),render(time+.001))}));
   const subframe=diff(render(0),render(1000/60));
   const spatialSeams=[0,1000/60,566.6874290111017,600,12345].map(time=>{const pixels=render(time);let transparentColumns=0,wrongColorColumns=0;for(let x=0;x<4096;x++){const p=(200*4096+x)*4;if(pixels[p+3]!==255)transparentColumns++;if(pixels[p]!==216||pixels[p+1]!==203||pixels[p+2]!==90)wrongColorColumns++;}return {time,transparentColumns,wrongColorColumns};});
   for(const [label,canvas] of [['Old PNG (frame 18)',base],['Three child textures at original placements',rebuilt],['Continuous periodic renderer (frame 18)',continuous]]){const text=document.createElement('p');text.textContent=label;document.body.append(text,canvas);}
   render(17*1000/30);
   return {frames,seams,spatialSeams,subframe,cache:renderer.originalSceneCacheStats()};
  },{tracks:b52Tracks,layerFrames:b52.map(b=>b.f),periods,clip,projection});
  await page.screenshot({path:path.join(verification,'b52-reconstruction.png')});
  fs.writeFileSync(path.join(verification,'verification.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({browserMaxTextureMae:Math.max(...report.b52.browser.frames.map(f=>f.texture.mae)),maskBeyondOnePixel:report.b52.browser.frames.reduce((n,f)=>n+f.texture.maskBeyondOnePixel,0),maxSeamMae:Math.max(...report.b52.browser.seams.map(s=>s.delta.mae))}));
  if(errors.length)throw Error(errors.join('\n'));
  const background=result.symbols[result.stages.b52.background][0];
  report.b52.runtimeChildDecodedBytes=report.b52.browser.cache.decodedBytes-background.pixelWidth*background.pixelHeight*4;
  report.b52.browser.consoleErrors=errors;
  if(report.b52.browser.seams.some(s=>s.delta.mae>.1))throw Error('Periodic seam exceeds subpixel tolerance');
  if(report.b52.browser.spatialSeams.some(s=>s.transparentColumns||s.wrongColorColumns))throw Error('Periodic tile has a visible spatial seam');
  if(!report.b52.browser.subframe.changed)throw Error('Continuous renderer did not advance at 60 Hz');
  // Canvas and librsvg use different fractional coverage filters: require sub-unit
  // premultiplied error AND a silhouette difference confined to a one-pixel edge.
  if(report.b52.browser.frames.some(f=>f.texture.mae>.5||f.texture.maskBeyondOnePixel))throw Error('Texture reconstruction exceeds raster tolerance');
 }finally{await browser.close();}
}
fs.writeFileSync(manifest,JSON.stringify(result));
fs.writeFileSync(path.join(verification,'verification.json'),JSON.stringify(report,null,2));
const keep=new Set(Object.values(result.symbols).flat().map(f=>f.file));
for(const name of fs.readdirSync(out))if(/^[0-9]+-[0-9]+[.](png|webp)$/.test(name)&&!keep.has(name))fs.unlinkSync(path.join(out,name));
console.log(JSON.stringify({symbols:Object.keys(result.symbols).length,frames:report.frames.length,totals:report.totals,b52:report.b52.representation,verification:path.join(verification,'verification.json')}));