import { keyX,keyY,keyZ,CELL_H } from '@/core/grid';
import type { NavGraph } from '@/resolve/plan';
export type LabStage='design'|'code'|'assemble'|'calibrate'|'test';
export const LAB_STEPS:readonly {stage:LabStage;label:string;duration:number}[]=[
 {stage:'design',label:'设计方案',duration:3},{stage:'code',label:'编程与调试',duration:5},
 {stage:'assemble',label:'组装机器人',duration:5},{stage:'calibrate',label:'传感器校准',duration:3},
 {stage:'test',label:'功能测试',duration:4}
];
import { ROBOT_LAYOUT } from '@/core/animal-layout';
export const LAB_HOME:{x:number;z:number}={...ROBOT_LAYOUT.home};
export const LAB_DEST={...ROBOT_LAYOUT.destination};
export interface LabPoint{x:number;y:number;z:number;}
export interface LabSnapshot{phase:string;stage?:LabStage;progress:number;stageProgress:number;ready:boolean;projects:number;queued:boolean;open:boolean;robot:LabPoint&{heading:number;moving:boolean;visible:boolean;status:string};trips:number;}
const eligible=(nav:NavGraph,i:number)=>{const n=nav.nodes[i];return !!n&&keyY(n.cell)===1&&!n.clutter&&['path','plaza','grass'].includes(n.surface)&&!ROBOT_LAYOUT.keepClear.some(p=>Math.floor(p.x)===keyX(n.cell)&&Math.floor(p.z)===keyZ(n.cell));};
const point=(nav:NavGraph,i:number):LabPoint=>{const n=nav.nodes[i]!;return {x:keyX(n.cell)+.5,y:keyY(n.cell)*CELL_H+(n.lift??0)+.025,z:keyZ(n.cell)+.5};};
function nearest(nav:NavGraph,x:number,z:number):number{
 let best=-1,dist=.56;for(let i=0;i<nav.nodes.length;i++){if(!eligible(nav,i))continue;const p=point(nav,i),d=Math.hypot(p.x-x,p.z-z);if(d<dist){best=i;dist=d;}}return best;
}
/** Ground-only path: no stairs, building interiors, or blocked cells. */
export function robotPath(nav:NavGraph,from:number,to:number):LabPoint[]|null{
 if(!eligible(nav,from)||!eligible(nav,to))return null;
 const prev=new Int32Array(nav.nodes.length);prev.fill(-2);prev[from]=-1;
 // Prefer paved pedestrian streets to grass, and never drive through a queue.
 const costs=new Float64Array(nav.nodes.length);costs.fill(Infinity);costs[from]=0;
 const done=new Uint8Array(nav.nodes.length),q=[from];
 while(q.length){
   q.sort((a,b)=>costs[b]!-costs[a]!||b-a);const n=q.pop()!;if(done[n])continue;done[n]=1;if(n===to)break;
   for(let i=nav.linkStart[n]!;i<nav.linkStart[n+1]!;i++){
     const l=nav.links[nav.linkOf[i]!]!;if(l.via!=='walk')continue;
     const k=l.a===n?l.b:l.a;if(done[k]||!eligible(nav,k))continue;
     const cost=costs[n]!+(nav.nodes[k]!.surface==='grass'?6:1);
     if(cost<costs[k]!){costs[k]=cost;prev[k]=n;q.push(k);}
   }
 }
 if(prev[to]===-2)return null;
 const path:LabPoint[]=[];for(let i=to;i!==-1;i=prev[i]!)path.push(point(nav,i));return path.reverse();
}
export function createLab(){
 let index=0,elapsed=0,queued=true,ready=false,projects=0,open=false,working=false,trips=0;
 let route:LabPoint[]|null=null,returnRoute:LabPoint[]|null=null,at=0,wait=0,returning=false,graph:NavGraph|null=null;
 let robot={x:LAB_HOME.x,y:CELL_H+.025,z:LAB_HOME.z,heading:0,moving:false,visible:false,status:'尚未完成'};
 function step(dt:number,nav:NavGraph,day:boolean,atWork:boolean,occupied:(x:number,z:number)=>boolean){
   open=day;working=day&&atWork&&queued;
   if(working){
     elapsed+=Math.max(0,dt);
     while(index<LAB_STEPS.length&&elapsed>=LAB_STEPS[index]!.duration){
       elapsed-=LAB_STEPS[index]!.duration;index++;
     }
     if(index>=LAB_STEPS.length){queued=false;ready=true;projects++;working=false;index=0;elapsed=0;}
   }
   const home=nearest(nav,LAB_HOME.x,LAB_HOME.z);
   if(graph!==nav){
     graph=nav;
     if(route){
       // Replan from the actual cell, not from the charging dock or a stale route.
       const from=nearest(nav,robot.x,robot.z),to=nearest(nav,LAB_DEST.x,LAB_DEST.z);
       const next=robotPath(nav,from,returning?home:to),back=returning?null:robotPath(nav,to,home);
       if(next&&(returning||back)){route=next;returnRoute=back;at=0;robot.status='道路变化 · 已重新规划';}
       else{route=null;returnRoute=null;returning=false;wait=0;robot.status='路线已阻断，请检查道路后重新派遣';}
     }
   }
   robot.visible=(ready||working&&index>=2)&&home>=0;
   if(!ready){if(home>=0)Object.assign(robot,point(nav,home));robot.status='研发中';return;}
   if(!route){robot.moving=false;if(robot.status==='研发中')robot.status='待命';return;}
   if(!day){robot.moving=false;robot.status='夜间暂停';return;}
   if(wait>0){wait=Math.max(0,wait-dt);robot.moving=false;robot.status='到达 Rustle · 巡检';return;}
   const target=route[at];if(!target){route=null;robot.moving=false;return;}
   const dx=target.x-robot.x,dz=target.z-robot.z,d=Math.hypot(dx,dz);
   if(d<.015){
     Object.assign(robot,target);at++;
     if(at>=route.length){
       if(!returning){trips++;returning=true;route=returnRoute;returnRoute=null;at=1;wait=2;robot.status='到达 Rustle · 巡检';}
       else{route=null;returning=false;robot.status='已返回 · 待命';}
       robot.moving=false;
     }return;
   }
   const travel=Math.min(d,.80*Math.max(0,dt)),nx=robot.x+dx/d*travel,nz=robot.z+dz/d*travel;
   if(occupied(nx,nz)){robot.moving=false;robot.status='避让居民';return;}
   robot.heading=Math.atan2(dx,dz);robot.x=nx;robot.z=nz;robot.y+=(target.y-robot.y)*Math.min(1,dt*8);robot.moving=true;
   robot.status=returning?'返回实验室':'前往 Rustle';
 }
 function snapshot():LabSnapshot{
   const s=LAB_STEPS[index]!,total=LAB_STEPS.reduce((a,b)=>a+b.duration,0);
   const done=LAB_STEPS.slice(0,index).reduce((a,b)=>a+b.duration,0);
   return {open,phase:!open?'休息中':working?s.label:queued?'等待 Nini 到岗':'研发完成 · 可派遣',stage:working?s.stage:undefined,progress:queued?Math.min(1,(done+elapsed)/total):ready?1:0,stageProgress:working?elapsed/s.duration:0,ready,projects,queued,robot:{...robot},trips};
 }
 function restore(raw:unknown){if(!raw||typeof raw!=='object')return;const d=raw as Partial<LabSnapshot>;const number=(v:unknown,max=1000000)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;projects=number(d.projects);trips=number(d.trips);ready=projects>0;queued=!ready;index=0;elapsed=0;route=null;returnRoute=null;returning=false;wait=0;robot={x:LAB_HOME.x,y:CELL_H+.025,z:LAB_HOME.z,heading:0,moving:false,visible:false,status:ready?'待命':'尚未完成'};}
 return {restore,step,snapshot,request(){if(!open||queued||route||Math.hypot(robot.x-LAB_HOME.x,robot.z-LAB_HOME.z)>.56)return false;queued=true;index=0;elapsed=0;return true;},dispatch(nav:NavGraph){
   if(!open||!ready||queued||route||!robot.visible)return false;
   const from=nearest(nav,robot.x,robot.z),to=nearest(nav,LAB_DEST.x,LAB_DEST.z),home=nearest(nav,LAB_HOME.x,LAB_HOME.z);
   const path=robotPath(nav,from,to),back=robotPath(nav,to,home);if(!path||!back||back.length<2){robot.status='路线不通 · 无法派遣';return false;}
   route=path;returnRoute=back;at=0;returning=false;wait=0;robot.status='前往 Rustle';return true;
 }};
}
