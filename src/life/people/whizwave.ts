// Whizwave shop and shared outdoor outings, driven by simulation time.
export type OutdoorStage='stock'|'inspect'|'pack'|'camp'|'relax';
export type OutingKind='camp'|'sport'|'badminton';
export const SPORT_FEE={sport:6,badminton:8} as const;
export const SPORT_DURATION={sport:16,badminton:20} as const;
export type Guest='Nini'|'Pip'|'Lumi';
export const SHOP_STEPS=[{stage:'stock',label:'整理装备',seconds:4},{stage:'inspect',label:'检查装备',seconds:4},{stage:'pack',label:'准备户外套装',seconds:4}] as const;
export const CAMP_STEPS=[{stage:'camp',label:'布置营地',seconds:5},{stage:'relax',label:'湖边休憩',seconds:8}] as const;
import { CAMP_LAYOUT } from '@/core/animal-layout';
export const CAMP_HOST=CAMP_LAYOUT.host,CAMP_GUEST=CAMP_LAYOUT.guest;
export interface OutdoorSnapshot{kind:OutingKind; badminton:number; afterCoffee:boolean; sports:number; sportSeconds:number;open:boolean;phase:string;stage?:OutdoorStage;progress:number;prepared:number;outings:number;guest:Guest|null;meeting:boolean;active:boolean;arrived:number;}
export function createOutdoor(){
 let open=false,working=false,shopStep=0,shopElapsed=0,prepared=0,outings=0;
 let kind:OutingKind='camp',sports=0,badminton=0,sportSeconds=0,afterCoffee=false;
 let guest:Guest|null=null,meeting=false,active=false,wait=0,campStep=0,campElapsed=0,arrived=0;
 let last='';
 function clear(reason:string){guest=null;meeting=false;active=false;wait=0;campStep=0;campElapsed=0;sportSeconds=0;arrived=0;last=reason;}
 function step(dt:number,day:boolean,atShop:boolean,hostAtCamp:boolean,guestAtCamp:boolean,guestExists:boolean){
   dt=Math.max(0,dt);open=day;working=day&&atShop&&!guest;
   if(!day){if(guest)clear('天色已晚 · 活动结束');return;}
   if(guest){
     if(!guestExists){clear('同行居民已离开');return;}
     arrived=Number(hostAtCamp)+Number(guestAtCamp);
     if(!active){wait+=dt;if(arrived===2){active=true;meeting=false;campStep=0;campElapsed=0;}
       else if(wait>=90){clear('集合超时 · 已取消');return;}
     }
     if(active){
       if(arrived!==2){clear('居民离开 · 活动结束');return;}
       if(kind!=='camp'){sportSeconds+=dt;if(sportSeconds>=SPORT_DURATION[kind]){if(kind==='sport')sports++;else badminton++;clear(kind==='sport'?'本次篮球传球练习完成':'本次羽毛球练习完成');}return;}
       campElapsed+=dt;
       while(campStep<CAMP_STEPS.length&&campElapsed>=CAMP_STEPS[campStep]!.seconds){campElapsed-=CAMP_STEPS[campStep]!.seconds;campStep++;}
       if(campStep===CAMP_STEPS.length){outings++;clear('本次露营完成');}
     }
     return;
   }
   if(working){shopElapsed+=dt;while(shopElapsed>=SHOP_STEPS[shopStep]!.seconds){shopElapsed-=SHOP_STEPS[shopStep]!.seconds;shopStep++;if(shopStep===SHOP_STEPS.length){shopStep=0;prepared++;}}}
 }
 function snapshot():OutdoorSnapshot{
   const shop=SHOP_STEPS[shopStep]!,camp=CAMP_STEPS[Math.min(campStep,CAMP_STEPS.length-1)]!;
   return {kind,sports,badminton,afterCoffee,sportSeconds,open,phase:!open?'休息中':guest?active?kind==='sport'?'篮球传球练习':kind==='badminton'?'羽毛球对练':camp.label:kind!=='camp'?'前往运动场集合':'前往营地集合':working?shop.label:last||'Kiki 外出活动',
     stage:active?kind!=='camp'?undefined:camp.stage:working?shop.stage:undefined,progress:active?kind!=='camp'?sportSeconds/SPORT_DURATION[kind]:(campStep*5+campElapsed)/13:guest?arrived/2:working?(shopStep*4+shopElapsed)/12:0,
     prepared,outings,guest,meeting,active,arrived};
 }
 function restore(raw:unknown){if(!raw||typeof raw!=='object')return;const d=raw as Partial<OutdoorSnapshot>;const number=(v:unknown,max=1000000)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;prepared=number(d.prepared);outings=number(d.outings);sports=number(d.sports);badminton=number(d.badminton);afterCoffee=false;shopStep=0;shopElapsed=0;clear('');}
 return {restore,step,snapshot,request(who:Guest,activity:OutingKind='camp',coffee=false){if(!open||guest||!['Nini','Pip','Lumi'].includes(who))return false;if(activity!=='camp'&&activity!=='sport'&&activity!=='badminton')return false;kind=activity;afterCoffee=activity!=='camp'&&coffee;guest=who;meeting=true;active=false;wait=0;arrived=0;last='';return true;},cancel(){if(!guest)return false;clear('已取消活动');return true;}};
}
