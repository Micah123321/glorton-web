import fs from 'node:fs';
const source=JSON.parse(fs.readFileSync(new URL('../../glorton-research/binary-analysis.json',import.meta.url),'utf8'));
const track=source.sprites['864'].placements.filter(p=>p.depth===90&&p.matrix).map(p=>[p.frame,p.matrix.tx,p.matrix.ty]);
const template=`import type {Platform} from './model';
// Geometry and timeline positions measured from the original published SWF.
const TRACK: readonly number[][] = ${JSON.stringify(track)};
const BASE: readonly [string,number,number,number,number,boolean][] = [
 ['roof',214.3,254.05,747.07,538.93,false],
 ['upper',354.05,152.65,465.69,11.85,true],
 ['left',148.7,300.75,73.3,10.23,true],
 ['right',953.25,300.75,73.3,12.08,true],
 ['right-block',876.6,229.5,47.61,24.54,false],
 ['left-block',308.7,230.05,47.61,24.54,false],
];
export function platformsAt(timeMs:number):Platform[]{
 const frame=Math.floor(timeMs*30/1000)%408+1;
 let point=TRACK[0];
 for(const p of TRACK){if(p[0]>frame)break;point=p;}
 return [...BASE.map(([id,x,y,width,height,oneWay])=>({id,x,y,width,height,oneWay,dx:0,dy:0})),
 {id:'moving',x:point[1],y:point[2],width:36.5,height:7.1,oneWay:true,dx:0,dy:0}];
}
export const SPAWNS=[{x:528.65,y:152.5},{x:585.3,y:152.5}] as const;
`;
fs.mkdirSync(new URL('../src/game/',import.meta.url),{recursive:true});
fs.writeFileSync(new URL('../src/game/stage.ts',import.meta.url),template);
console.log('Extracted '+track.length+' platform keyframes; original code is not reused.');
