import type {Fighter,Platform} from './model';
import type {FormEntity} from './skill-definitions';
export const EPS=1e-7;
export const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
export function segmentBox(x:number,y:number,dx:number,dy:number,l:number,t:number,r:number,b:number):number|null {
 let near=0,far=1;
 for(const [o,d,lo,hi] of [[x,dx,l,r],[y,dy,t,b]]){
  if(Math.abs(d)<EPS){if(o<lo||o>hi)return null;}
  else{const a=(lo-o)/d,z=(hi-o)/d;near=Math.max(near,Math.min(a,z));far=Math.min(far,Math.max(a,z));if(near>far)return null;}
 }
 return near;
}
export function supportBelow(platforms:Platform[],x:number,y:number,reach=120):Platform|undefined {
 return platforms.filter(p=>x>=p.x&&x<=p.x+p.width&&p.y>=y-EPS&&p.y-y<=reach+EPS).sort((a,b)=>a.y-b.y||a.id.localeCompare(b.id))[0];
}
export function anchor(entity:FormEntity,p:Platform):void {entity.platformId=p.id;entity.offsetX=entity.x-p.x;entity.offsetY=entity.y-p.y;}
export function followAnchor(entity:FormEntity,platforms:Platform[]):boolean {
 if(!entity.platformId)return true;
 const p=platforms.find(p=>p.id===entity.platformId);
 if(!p||Math.abs(p.dx)>50||Math.abs(p.dy)>50)return false;
 entity.x=p.x+entity.offsetX;entity.y=p.y+entity.offsetY;return true;
}
export function terrainContact(platforms:Platform[],x:number,y:number,dx:number,dy:number,rx=0,ry=rx,oneWay=true):{t:number;platform?:Platform;top:boolean} {
 let first=2,platform:Platform|undefined,top=false;
 for(const p of platforms){
  let t:number|null=null;
  if(p.oneWay){if(oneWay&&dy>EPS&&y+ry<=p.y+EPS){const at=(p.y-ry-y)/dy,px=x+dx*at;if(at>=-EPS&&at<=1+EPS&&px>=p.x-rx&&px<=p.x+p.width+rx)t=clamp(at,0,1);}}
  else{
   t=segmentBox(x,y,dx,dy,p.x-rx,p.y-ry,p.x+p.width+rx,p.y+p.height+ry);
   const leaving=t===0&&((Math.abs(x-(p.x-rx))<EPS&&dx<=0)||(Math.abs(x-(p.x+p.width+rx))<EPS&&dx>=0)||(Math.abs(y-(p.y-ry))<EPS&&dy<=0)||(Math.abs(y-(p.y+p.height+ry))<EPS&&dy>=0));
   if(leaving)t=null;
  }
  if(t!==null&&t<first){first=t;platform=p;top=dy>0&&y+ry<=p.y+EPS;}
 }
 return {t:first,platform,top};
}
export function bodySweep(platforms:Platform[],f:Pick<Fighter,'x'|'y'>,dx:number,dy:number):number {
 return Math.min(1,terrainContact(platforms,f.x,f.y-20,dx,dy,14,20,true).t);
}
export function visible(platforms:Platform[],x:number,y:number,tx:number,ty:number):boolean {
 return terrainContact(platforms,x,y,tx-x,ty-y,0,0,false).t>=1-EPS;
}
export function inCircle(x:number,y:number,r:number,f:Pick<Fighter,'x'|'y'>):boolean {
 return Math.hypot(Math.max(0,Math.abs(f.x-x)-14),Math.max(0,y-f.y,f.y-40-y))<=r+EPS;
}
export function damageEntity(entity:FormEntity,key:string,damage:number):boolean {
 if(entity.hp<=0||entity.phase==='spent'||entity.hitKeys.includes(key))return false;
 entity.hitKeys.push(key);entity.hp=Math.max(0,entity.hp-damage);
 if(entity.hp===0)entity.phase='spent';return true;
}
// Keep a garden in the caster's connected surface interval, including wall-overlapping aims.
export function platformInterval(platforms:Platform[],p:Platform,target:number,origin:number,halfHeight:number):{left:number;right:number} {
 let spans=[{left:p.x,right:p.x+p.width}];
 for(const wall of platforms){
  if(wall.oneWay||wall.id===p.id||wall.y>=p.y||wall.y+wall.height<=p.y-halfHeight)continue;
  spans=spans.flatMap(span=>wall.x>=span.right||wall.x+wall.width<=span.left?[span]:[
   {left:span.left,right:Math.min(span.right,wall.x)},
   {left:Math.max(span.left,wall.x+wall.width),right:span.right},
  ].filter(s=>s.right-s.left>EPS));
 }
 const standing=spans.find(s=>origin>=s.left-EPS&&origin<=s.right+EPS);
 return standing??spans.sort((a,b)=>Math.abs(clamp(target,a.left,a.right)-target)-Math.abs(clamp(target,b.left,b.right)-target)||a.left-b.left)[0]??{left:p.x,right:p.x};
}
