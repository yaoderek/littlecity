// Lumi's local photo journal. Records are created only after reaching an authored viewpoint.
import { CAMP_LAYOUT,VENUE_SITES,HILL,HARBOR } from '@/core/animal-layout';
export type PhotoSite='hill'|'harbor'|'square'|'waterfront'|'rustle'|'lab'|'studio'|'camp'|'rustle-roof'|'lab-roof'|'outdoor-roof'|'studio-roof';
export type PhotoStage='frame'|'focus'|'shoot';
export const PHOTO_SITES:Record<PhotoSite,{label:string;x:number;z:number;tx:number;tz:number;yaw:number;height?:number;pitch?:number;level?:number;zoom?:number}> = {
 hill:{label:'山顶远眺',...HILL.summit,tx:23,tz:22,yaw:205,height:1.5,pitch:35,zoom:3.3},
 harbor:{label:'生活码头',...HARBOR.tip,tx:HARBOR.tip.x,tz:HARBOR.tip.z,yaw:45},
 square:{label:'中央广场',x:24.5,z:23.5,tx:25, tz:22.5,yaw:0},
 waterfront:{label:'滨水花园',x:29.5,z:26.5,tx:30,tz:27.5,yaw:210},
 rustle:{label:'Rustle 咖啡馆',x:VENUE_SITES[7].x+3.5,z:VENUE_SITES[7].z-1.5,tx:VENUE_SITES[7].x+1.5,tz:VENUE_SITES[7].z-.3,yaw:90},
 lab:{label:'AI Creative Lab',x:VENUE_SITES[9].x+2.5,z:VENUE_SITES[9].z+1.5,tx:VENUE_SITES[9].x+1.1,tz:VENUE_SITES[9].z+1.4,yaw:90},
 studio:{label:'Studio 潮玩工坊',x:25.5,z:20.5,tx:24,tz:20.1,yaw:90},
 camp:{label:'Whizwave 滨水营地',...CAMP_LAYOUT.photo,tx:29,tz:28.4,yaw:260},
 'rustle-roof':{label:'Rustle · 二层露台取景',x:VENUE_SITES[7].x+3.5,z:VENUE_SITES[7].z-1.5,tx:VENUE_SITES[7].x+1,tz:VENUE_SITES[7].z+1,yaw:25,height:2.45,pitch:58},
 'lab-roof':{label:'AI Lab · 无人机平台取景',x:VENUE_SITES[9].x+2.5,z:VENUE_SITES[9].z+1.5,tx:VENUE_SITES[9].x+1,tz:VENUE_SITES[9].z+.5,yaw:25,height:2.45,pitch:58},
 'outdoor-roof':{label:'Whizwave · 泡池天台取景',x:27.5,z:27.5,tx:27,tz:25.5,yaw:25,height:2.45,pitch:58},
 'studio-roof':{label:'Studio · 天台展览取景',x:25.5,z:20.5,tx:24,tz:19.5,yaw:25,height:2.45,pitch:58}
};
const ORDER:PhotoSite[]=['hill','harbor','square','rustle-roof','lab','lab-roof','studio','studio-roof','camp','outdoor-roof','waterfront','rustle'];
export interface PhotoRecord {id:number;site:PhotoSite;title:string;detail:string;seconds:number;light:string;}
export interface PhotoSnapshot {open:boolean;target:PhotoSite|null;activeTarget:PhotoSite|null;queued:PhotoSite|null;stage?:PhotoStage;progress:number;count:number;records:PhotoRecord[];}
export function createPhotoJournal(){
 let open=false,target:PhotoSite|null=null,requested:PhotoSite|null=null,elapsed=0,count=0,working=false,cursor=0;
 const records:PhotoRecord[]=[];
 function choose(preferred?:PhotoSite):PhotoSite{return requested??target??preferred??ORDER[cursor%ORDER.length]!;}
 function assign(site:PhotoSite){if(target!==site){target=site;elapsed=0;}if(requested===site)requested=null;}
 function step(dt:number,day:boolean,atSite:PhotoSite|undefined,seconds:number,light:string,observe:(site:PhotoSite)=>string){
   open=day;working=day&&!!target&&atSite===target;
   if(!day){target=null;requested=null;elapsed=0;return;}
   if(!working){elapsed=0;return;}
   elapsed+=Math.max(0,dt);
   if(elapsed>=4&&target){const site=target;
     records.unshift({id:++count,site,title:PHOTO_SITES[site].label,detail:observe(site),seconds,light});
     if(records.length>24)records.pop();
     cursor++;target=null;elapsed=0;working=false;
   }
 }
 function snapshot():PhotoSnapshot{return {open,target:target??requested,activeTarget:target,queued:requested,stage:working?elapsed<1.5?'frame':elapsed<3?'focus':'shoot':undefined,progress:working?elapsed/4:0,count,records:records.slice()};}
 function restore(raw:unknown){if(!raw||typeof raw!=='object')return;const d=raw as Partial<PhotoSnapshot>;const number=(v:unknown,max=1000000)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;const ids=new Set<number>();records.splice(0,records.length,...(Array.isArray(d.records)?d.records.filter(r=>{if(!r||!Number.isSafeInteger(r.id)||r.id<=0||ids.has(r.id)||!Object.hasOwn(PHOTO_SITES,r.site)||!Number.isFinite(r.seconds)||typeof r.detail!=='string'||typeof r.light!=='string')return false;ids.add(r.id);return true;}).slice(0,24).map(r=>({...r,title:PHOTO_SITES[r.site].label,detail:r.detail.slice(0,240),light:r.light.slice(0,16)})).sort((a,b)=>b.id-a.id):[]));count=Math.max(number(d.count),...records.map(r=>r.id));cursor=count;target=null;requested=null;elapsed=0;working=false;}
 return {restore,step,snapshot,choose,assign,request(site:PhotoSite){if(!open||!Object.hasOwn(PHOTO_SITES,site)||requested||target===site)return false;requested=site;return true;},pending(){return requested??target;}};
}
