// Only mutate the isolated disposable /work snapshot.
import fs from 'node:fs';
if(process.cwd()!=='/work'||fs.existsSync('/mnt/e'))throw Error('baseline requires isolated /work');
const path='src/game/engine.ts';let text=fs.readFileSync(path,'utf8');
const from=text.indexOf('  private startSuper('),to=text.indexOf('  // Void anchors',from);if(from<0||to<0)throw Error('startSuper anchor missing');
let block=text.slice(from,to);block=block.split('\n').filter(line=>!line.includes("kind:'superCast'")).join('\n');block=block.replace('    owner.vx=owner.vy=0;',"    this.emit({kind:'shoot',player:owner.id,x:owner.x,y:owner.y});\n    owner.vx=owner.vy=0;");
fs.writeFileSync(path,text.slice(0,from)+block+text.slice(to));
const tests='src/game/super-specials.test.ts';fs.writeFileSync(tests,fs.readFileSync(tests,'utf8').replaceAll("v.kind==='superCast'","v.kind==='shoot'"));
