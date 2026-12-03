// Rustle's recipe clock. All stages run on simulation time, never wall-clock timers.
export type Drink='espresso'|'americano'|'latte'|'cappuccino';
export type BrewStage='grind'|'tamp'|'extract'|'water'|'steam'|'pour'|'handoff'|'clean';
export const MENU:Record<Drink,{label:string;price:number;milk:boolean}> = {
 espresso:{label:'浓缩咖啡',price:12,milk:false},
 americano:{label:'美式咖啡',price:16,milk:false},
 latte:{label:'拿铁',price:22,milk:true},
 cappuccino:{label:'卡布奇诺',price:24,milk:true},
};
export const STAGE_LABEL:Record<BrewStage,string>={grind:'磨豆',tamp:'压粉',extract:'萃取浓缩',water:'加入热水',steam:'打奶泡',pour:'注奶融合',handoff:'递杯',clean:'清洁操作台'};
type Step={stage:BrewStage;seconds:number};
export function recipe(drink:Drink):Step[]{
 const steps:Step[]=[{stage:'grind',seconds:2},{stage:'tamp',seconds:1.5},{stage:'extract',seconds:3}];
 if(MENU[drink].milk)steps.push({stage:'steam',seconds:2.5},{stage:'pour',seconds:2});
 else if(drink==='americano')steps.push({stage:'water',seconds:1.5});
 steps.push({stage:'handoff',seconds:1.8});
 return steps;
}
export interface BrewOrder{id:string;drink:Drink;step:number;elapsed:number;}
export function advanceOrder(order:BrewOrder,dt:number):boolean{
 const steps=recipe(order.drink);
 order.elapsed+=Math.max(0,dt);
 while(order.step<steps.length&&order.elapsed>=steps[order.step]!.seconds){
   order.elapsed-=steps[order.step]!.seconds;order.step++;
 }
 return order.step>=steps.length;
}
export function orderStage(order:BrewOrder):{stage:BrewStage;progress:number;total:number}{
 const steps=recipe(order.drink),step=steps[Math.min(order.step,steps.length-1)]!;
 const done=steps.slice(0,order.step).reduce((sum,s)=>sum+s.seconds,0);
 const total=steps.reduce((sum,s)=>sum+s.seconds,0);
 return {stage:step.stage,progress:Math.min(1,order.elapsed/step.seconds),total:Math.min(1,(done+order.elapsed)/total)};
}
export function preferredDrink(id:string):Drink{
 return id.endsWith('Nini')?'latte':id.endsWith('Kiki')?'americano':id.endsWith('Pip')?'cappuccino':'espresso';
}
