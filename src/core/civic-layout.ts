// Authored civic interiors: observation IDs are not saved house style codes.
import {keyX,keyY,keyZ} from './grid';
export type CivicKind='grocery'|'post'|'diner'|'bakery'|'repair'|'home'|'station'|'market'|'cinema'|'clinic'|'library';
export interface CivicSite{id:number;name:string;kind:CivicKind;x:number;z:number;w:number;d:number;floors:number;style:number}
export const CIVIC_SITES:readonly CivicSite[]=[
 {id:11,name:'小镇杂货店',kind:'grocery',x:17,z:23,w:2,d:1,floors:1,style:2},
 {id:16,name:'居民公寓',kind:'home',x:15,z:20,w:2,d:1,floors:2,style:4},
 {id:17,name:'山脚住宅',kind:'home',x:17,z:21,w:1,d:1,floors:2,style:6},
 {id:18,name:'花园住宅',kind:'home',x:15,z:25,w:1,d:1,floors:2,style:5},
 {id:23,name:'社区中心',kind:'library',x:24,z:17,w:2,d:1,floors:2,style:4},
];
export const civicById=(id:number)=>CIVIC_SITES.find(s=>s.id===id);
export const civicAt=(x:number,z:number)=>CIVIC_SITES.find(s=>x>=s.x&&x<s.x+s.w&&z>=s.z&&z<s.z+s.d);
export function civicForCells(seed:number,cells:readonly number[],style:number):CivicSite|undefined{
 if(seed!==1984||!cells.length)return;
 const s=civicAt(keyX(cells[0]!),keyZ(cells[0]!));
 if(!s||s.style!==style||cells.length!==s.w*s.d*s.floors)return;
 return cells.every(k=>civicAt(keyX(k),keyZ(k))===s&&keyY(k)>=1&&keyY(k)<=s.floors)?s:undefined;
}
// Ground-floor activity anchors; actual occupants use the existing door/census simulation.
export const CIVIC_SEAT=.19;
export const HOME_UNITS=[
 {name:'Milo',unit:'A101',site:16,col:0,floor:0,color:'#8fb7ae',theme:'coffee'},
 {name:'Nini',unit:'A102',site:16,col:1,floor:0,color:'#a5bfd6',theme:'tech'},
 {name:'Lumi',unit:'A201',site:16,col:0,floor:1,color:'#c6aed1',theme:'photo'},
 {name:'Coco',unit:'A202',site:16,col:1,floor:1,color:'#b2a3ca',theme:'books'},
 {name:'Kiki',unit:'B101',site:17,col:0,floor:0,color:'#91ad82',theme:'outdoor'},
 {name:'Momo',unit:'B102',site:17,col:0,floor:1,color:'#d5b77f',theme:'garden'},
 {name:'Pip',unit:'C101',site:18,col:0,floor:0,color:'#d5b56b',theme:'toys'},
 {name:'Ollie',unit:'C102',site:18,col:0,floor:1,color:'#88adba',theme:'harbor'}
] as const;
// Roof-off observation uses an exploded, side-by-side floor plan: upper floor behind the ground floor.
// The simulation retains the actual home door; this view does not pretend to simulate indoor stairs.
export function homeRoom(unit:typeof HOME_UNITS[number]){const s=civicById(unit.site)!;return {x:s.x+unit.col,z:s.z+unit.floor*1.12,y:.8};}
export function homePose(site:CivicSite,name:string,seconds:number,night:boolean){
 const unit=HOME_UNITS.find(u=>u.site===site.id&&u.name===name);if(!unit)return;
 const p=homeRoom(unit);return {x:p.x+.27,y:p.y+.05,z:p.z+.72,heading:Math.PI,pose:'sit' as const,seat:CIVIC_SEAT,activity:(night?'休息':Math.floor(seconds/12)%2?'阅读':'休息') as CivicActivity};
}
export type CivicActivity='休息'|'阅读'|'用餐'|'购物'|'办理事务'|'等候'|'观看'|'查看商品';
export function civicOccupant(site:CivicSite,slot:number,seconds:number,night:boolean){
 const i=Math.max(0,slot)%Math.max(1,Math.floor(site.w*2));
 const x=site.x+.28+i*.43,z=site.z+.62,y=.85;
 const home=site.kind==='home',sit=home||['diner','station','cinema','clinic','library'].includes(site.kind);
 const activity:CivicActivity=home?(night?'休息':Math.floor(seconds/12+slot)%2?'阅读':'休息'):site.kind==='diner'?'用餐':site.kind==='library'?'阅读':site.kind==='cinema'?'观看':site.kind==='station'||site.kind==='clinic'?'等候':site.kind==='post'?'办理事务':site.kind==='repair'?'查看商品':'购物';
 return {x:Math.min(x,site.x+site.w-.22),y,z,heading:Math.PI,pose:sit?'sit' as const:'look' as const,seat:sit?CIVIC_SEAT:-1,activity};
}
