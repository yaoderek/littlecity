// Pip's original designer toy commissions. No wall-clock timers; an order advances only at work.
export type Toy='bear'|'rustle'|'whizwave';
export type StudioStage='sketch'|'prototype'|'paint'|'finish';
export const TOYS:Record<Toy,{name:string;brand:string;color:string;accent:string}> = {
 bear:{name:'Pocket Bear',brand:'Animal Town',color:'#c69d83',accent:'#b9a0cc'},
 rustle:{name:'Rustle Coffee Bear',brand:'Rustle',color:'#ad805f',accent:'#a6774f'},
 whizwave:{name:'Whizwave Trail Buddy',brand:'Whizwave',color:'#ceb28f',accent:'#67967d'}
};
export const STUDIO_STEPS=[{stage:'sketch',label:'设计草图',seconds:4},{stage:'prototype',label:'制作原型',seconds:6},{stage:'paint',label:'模型涂装',seconds:5},{stage:'finish',label:'成品检验',seconds:3}] as const;
export interface StudioSnapshot{open:boolean;phase:string;stage?:StudioStage;progress:number;stageProgress:number;order:Toy|null;queued:number;completed:number;counts:Record<Toy,number>;last:Toy|null;}
export function createStudio(){
 let open=false,working=false,order:Toy|null='bear',queue:Toy[]=[],index=0,elapsed=0,completed=0,last:Toy|null=null;
 const counts:Record<Toy,number>={bear:0,rustle:0,whizwave:0};
 function step(dt:number,day:boolean,atWork:boolean){
   open=day;working=day&&atWork;
   if(!working)return;
   if(!order&&queue.length){order=queue.shift()!;index=0;elapsed=0;}
   if(!order)return;
   elapsed+=Math.max(0,dt);
   while(index<STUDIO_STEPS.length&&elapsed>=STUDIO_STEPS[index]!.seconds){elapsed-=STUDIO_STEPS[index]!.seconds;index++;}
   if(index===STUDIO_STEPS.length){counts[order]++;completed++;last=order;order=null;index=0;elapsed=0;}
 }
 function snapshot():StudioSnapshot{
   const s=STUDIO_STEPS[index]!,done=STUDIO_STEPS.slice(0,index).reduce((a,b)=>a+b.seconds,0);
   return {open,phase:!open?'休息中':!order?(queue.length?'委托等待中':'待接单'):working?s.label:'等待 Pip 到岗',stage:working&&order?s.stage:undefined,progress:order?(done+elapsed)/18:0,stageProgress:order?elapsed/s.seconds:0,order,queued:queue.length,completed,counts:{...counts},last};
 }
 function restore(raw:unknown){if(!raw||typeof raw!=='object')return;const d=raw as Partial<StudioSnapshot>;const number=(v:unknown,max=1000000)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;for(const t of Object.keys(counts) as Toy[])counts[t]=number(d.counts?.[t]);completed=counts.bear+counts.rustle+counts.whizwave;last=d.last&&Object.hasOwn(TOYS,d.last)&&counts[d.last]>0?d.last:null;order=completed?null:'bear';queue=[];index=0;elapsed=0;}
 return {restore,step,snapshot,request(toy:Toy){if(!open||!Object.hasOwn(TOYS,toy)||queue.length>=3)return false;queue.push(toy);return true;}};
}
