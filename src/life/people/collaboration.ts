// Small-town service contracts. A receipt requires observed production and delivery;
// All named resident purchases and service contracts share a conserved currency pool.
import type {Resident,MeetingSite} from './social';
import {MENU,type Drink} from './rustle';
import type {Toy} from './studio';
import {SPORT_FEE} from './whizwave';
import type {PhotoSite} from './photography';
export const CONTRACTS={
 lab:{label:'Rustle 机器人巡检',provider:'Nini',customer:'Milo',price:36,kind:'lab',site:'rustle'},
 rustleToy:{label:'Rustle 联名咖啡熊',provider:'Pip',customer:'Milo',price:28,kind:'toy',toy:'rustle',site:'rustle'},
 outdoorToy:{label:'Whizwave 联名户外潮玩',provider:'Pip',customer:'Kiki',price:28,kind:'toy',toy:'whizwave',site:'outdoor'},
 rustlePhoto:{label:'Rustle 店铺宣传照片',provider:'Lumi',customer:'Milo',price:12,kind:'photo',photo:'rustle-roof',site:'rustle'},
 labPhoto:{label:'AI Lab 科技宣传照片',provider:'Lumi',customer:'Nini',price:12,kind:'photo',photo:'lab-roof',site:'lab'},
 outdoorPhoto:{label:'Whizwave 户外宣传照片',provider:'Lumi',customer:'Kiki',price:12,kind:'photo',photo:'outdoor-roof',site:'outdoor'},
 studioPhoto:{label:'Studio 展品宣传照片',provider:'Lumi',customer:'Pip',price:12,kind:'photo',photo:'studio-roof',site:'studio'},
 gift:{label:'Pip 赠送 Nini 原创小熊',provider:'Pip',customer:'Nini',price:0,kind:'toy',toy:'bear',site:'lab'}
} as const satisfies Record<string,{label:string;provider:Resident;customer:Resident;price:number;kind:'lab'|'toy'|'photo';site:MeetingSite;toy?:Toy;photo?:PhotoSite}>;
export type ContractKind=keyof typeof CONTRACTS;
export type ContractPhase='queued'|'working'|'delivery';
export interface Contract {id:number;kind:ContractKind;phase:ContractPhase;baseline:number;age:number;}
export interface Receipt {id:number;kind:ContractKind;seconds:number;evidence:string;price:number;}
export const BREAD_PRICE=8,GROCERY_PRICE=6,BAKE_SECONDS=12;
export interface CafeReceipt {id:number;customer:Resident;drink:Drink;price:number;seconds:number;bread?:boolean;}
export interface TownServices {stock:number;prepared:number;deliveries:number;community:number;patrols:number;welcomes:number;arrivals:number;departures:number;notice:string;rentals:number;rentalRevenue:number;flour:number;bread:number;baked:number;breadSold:number;breadRevenue:number;retailStock:number;retailSales:number;retailRevenue:number;}
export const WHOLESALE_COST=12,DELIVERY_PRICE=24;
export interface CollaborationSnapshot {services:TownServices;active:Contract|null;balances:Record<Resident,number>;receipts:Receipt[];completed:number;failed:number;escrow:number;cafeEscrow:number;rentalEscrow:number;cafeRevenue:number;cafeSales:number;pantry:{beans:number;milk:number;cups:number};supplyFund:number;restocks:number;cafeReceipts:CafeReceipt[];received:Record<Resident,Record<Toy,number>>;}
export interface ContractPorts {
 available:(kind:ContractKind)=>boolean;
 demand?:(kind:ContractKind)=>number;
 begin:(kind:ContractKind,id:number)=>number|null;
 produced:(job:Contract)=>boolean;
 delivered:(job:Contract)=>string|null;
}
export function createCollaboration(){
 const balances:Record<Resident,number>={Milo:200,Nini:200,Kiki:200,Pip:200,Lumi:200,Momo:200,Coco:200,Ollie:200};
 const received:Record<Resident,Record<Toy,number>>={Milo:{bear:0,rustle:0,whizwave:0},Nini:{bear:0,rustle:0,whizwave:0},Kiki:{bear:0,rustle:0,whizwave:0},Pip:{bear:0,rustle:0,whizwave:0},Lumi:{bear:0,rustle:0,whizwave:0},Momo:{bear:0,rustle:0,whizwave:0},Coco:{bear:0,rustle:0,whizwave:0},Ollie:{bear:0,rustle:0,whizwave:0}};
 let gifted=false,active:Contract|null=null,seq=0,completed=0,failed=0,cursor=0,cooldown=20,escrow=0;
 const receipts:Receipt[]=[],cafeReceipts:CafeReceipt[]=[];
 const holds=new Map<Resident,{drink:Drink;price:number;bread:boolean}>();let cafeRevenue=0,cafeSales=0,supplyFund=0,restocks=0;
 const pantry={beans:12,milk:8,cups:12};
 const services:TownServices={stock:0,prepared:0,deliveries:0,community:0,patrols:0,welcomes:0,arrivals:0,departures:0,notice:'社区公告尚未更新',rentals:0,rentalRevenue:0,flour:4,bread:0,baked:0,breadSold:0,breadRevenue:0,retailStock:0,retailSales:0,retailRevenue:0};
 let rental:{guest:Resident;fee:number}|null=null;
 function reserveRental(guest:Resident,kind:keyof typeof SPORT_FEE){const fee=SPORT_FEE[kind];if(rental||guest==='Kiki'||!Object.hasOwn(balances,guest)||!fee||balances[guest]<fee)return false;balances[guest]-=fee;rental={guest,fee};return true;}
 function finishRental(completed:boolean){if(!rental)return false;const {guest,fee}=rental;rental=null;if(completed){balances.Kiki+=fee;services.rentals++;services.rentalRevenue+=fee;}else balances[guest]+=fee;return true;}
 function needsSupply(){return pantry.beans<4||pantry.milk<3||pantry.cups<4||services.flour<2;}
 function canBake(){return services.flour>=2&&services.bread<=4;}
 function bakeBatch(){if(!canBake())return false;services.flour-=2;services.bread+=4;services.baked+=4;return true;}
 function prepareRetail(){if(services.retailStock>3||balances.Momo<4)return false;balances.Momo-=4;supplyFund+=4;services.retailStock+=3;return true;}
 function canBuyGrocery(name:Resident){return name!=='Momo'&&Object.hasOwn(balances,name)&&services.retailStock>0&&balances[name]>=GROCERY_PRICE;}
 function buyGrocery(name:Resident){if(!canBuyGrocery(name))return false;balances[name]-=GROCERY_PRICE;balances.Momo+=GROCERY_PRICE;services.retailStock--;services.retailSales++;services.retailRevenue+=GROCERY_PRICE;return true;}
 function prepareSupply(){if(services.stock>=3||balances.Momo<WHOLESALE_COST)return false;balances.Momo-=WHOLESALE_COST;supplyFund+=WHOLESALE_COST;services.stock++;services.prepared++;return true;}
 function canDeliverSupply(){return needsSupply()&&services.stock>0&&balances.Milo>=DELIVERY_PRICE;}
 // Called only on confirmed physical delivery; the transaction is atomic.
 function restock(){if(!canDeliverSupply())return false;balances.Milo-=DELIVERY_PRICE;balances.Momo+=DELIVERY_PRICE;services.stock--;services.deliveries++;pantry.beans+=12;pantry.milk+=8;pantry.cups+=12;services.flour+=4;restocks++;return true;}
 function completeService(kind:'community'|'patrols'){services[kind]++;if(kind==='community')services.notice=services.community%3===1?'今日杂货备货：'+services.stock+' 批 · Rustle 已收货 '+services.deliveries+' 批':services.community%3===2?'滨水步道开放 · 已接待到访 '+services.arrivals+' 位':'Whizwave 运动场可供休闲练习 · 请保持通道畅通';}
 function visitorEvent(event:'arrival'|'departure',welcomed=false){if(event==='arrival'){services.arrivals++;if(welcomed)services.welcomes++;}else services.departures++;}
 function canBuy(name:Resident,drink:Drink,bread=false){return name!=='Milo'&&Object.hasOwn(balances,name)&&Object.hasOwn(MENU,drink)&&!holds.has(name)&&balances[name]>=MENU[drink].price+(bread?BREAD_PRICE:0)&&(!bread||services.bread>0)&&pantry.beans>0&&pantry.cups>0&&(!MENU[drink].milk||pantry.milk>0);}
 function reserveCoffee(name:Resident,drink:Drink,bread=false){if(!canBuy(name,drink,bread))return false;const price=MENU[drink].price+(bread?BREAD_PRICE:0);if(bread)services.bread--;balances[name]-=price;pantry.beans--;pantry.cups--;if(MENU[drink].milk)pantry.milk--;holds.set(name,{drink,price,bread});return true;}
 function refundCoffee(name:Resident){const h=holds.get(name);if(!h)return false;balances[name]+=h.price;if(h.bread)services.bread++;pantry.beans++;pantry.cups++;if(MENU[h.drink].milk)pantry.milk++;holds.delete(name);return true;}
 function settleCoffee(name:Resident,drink:Drink,seconds:number){const h=holds.get(name);if(!h||h.drink!==drink||!Number.isFinite(seconds))return false;holds.delete(name);balances.Milo+=h.price;cafeRevenue+=h.price;if(h.bread){services.breadSold++;services.breadRevenue+=BREAD_PRICE;}cafeReceipts.unshift({id:++cafeSales,customer:name,drink,price:h.price,seconds,...(h.bread?{bread:true}:{})});if(cafeReceipts.length>32)cafeReceipts.pop();return true;}
 function balance(name:Resident){return balances[name];}
 const order=Object.keys(CONTRACTS) as ContractKind[];
 function request(kind:ContractKind){
   if(active||!Object.hasOwn(CONTRACTS,kind))return false;
   const d=CONTRACTS[kind];if(balances[d.customer]<d.price||kind==='gift'&&gifted)return false;
   balances[d.customer]-=d.price;escrow=d.price;active={id:++seq,kind,phase:'queued',baseline:-1,age:0};return true;
 }
 function abort(){if(!active)return false;balances[CONTRACTS[active.kind].customer]+=escrow;escrow=0;active=null;failed++;cooldown=20;return true;}
 function step(dt:number,day:boolean,seconds:number,ports:ContractPorts):Receipt|null{
   if(!Number.isFinite(dt)||dt<0||!day)return null;
   if(!active){cooldown=Math.max(0,cooldown-dt);if(cooldown===0){const ranked=order.map((_,i)=>({k:order[(cursor+i)%order.length]!,i})).map(v=>({...v,score:ports.demand?ports.demand(v.k):1})).filter(v=>Number.isFinite(v.score)&&v.score>0).sort((a,b)=>b.score-a.score||a.i-b.i);for(const {k,i} of ranked){if(ports.available(k)&&request(k)){cursor=(cursor+i+1)%order.length;break;}}cooldown=active?0:5;}return null;}
   const j=active;j.age+=dt;
   if(j.age>300){abort();return null;}
   if(j.phase==='queued'){
     if(!ports.available(j.kind))return null;
     const base=ports.begin(j.kind,j.id);if(base===null||!Number.isFinite(base)||base<0)return null;
     j.baseline=base;j.phase='working';return null;
   }
   if(j.phase==='working'){if(ports.produced(j))j.phase='delivery';return null;}
   const evidence=ports.delivered(j);if(!evidence)return null;
   const d=CONTRACTS[j.kind],receipt={id:j.id,kind:j.kind,seconds,evidence,price:d.price};
   balances[d.provider]+=escrow;escrow=0;completed++;if(j.kind==='gift')gifted=true;if(d.kind==='toy')received[d.customer][d.toy]++;receipts.unshift(receipt);if(receipts.length>48)receipts.pop();
   active=null;cooldown=25;return {...receipt};
 }
 function checkpoint(){const b={...balances},p={...pantry},s={...services};if(active)b[CONTRACTS[active.kind].customer]+=escrow;if(rental)b[rental.guest]+=rental.fee;for(const [name,h] of holds){b[name]+=h.price;if(h.bread)s.bread++;p.beans++;p.cups++;if(MENU[h.drink].milk)p.milk++;}return {services:s,balances:b,pantry:p,supplyFund,restocks,cafeRevenue,cafeSales,completed,failed,seq,gifted,receipts:receipts.map(r=>({...r})),cafeReceipts:cafeReceipts.map(r=>({...r})),received:structuredClone(received)};}
 function restore(raw:unknown){if(!raw||typeof raw!=='object')return false;const d=raw as ReturnType<typeof checkpoint>;const number=(v:unknown,max=1000000)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;
 const names=Object.keys(balances) as Resident[];const valid=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
 const original=names.slice(0,5),added=names.slice(5);const legacy=!!d.balances&&added.every(n=>!Object.hasOwn(d.balances,n));const saved=legacy?original:names;
 if(!d.balances||!d.pantry||!saved.every(n=>valid(d.balances[n]))||!valid(d.supplyFund)||saved.reduce((a,n)=>a+d.balances[n],d.supplyFund)!==saved.length*200||!['beans','milk','cups'].every(k=>valid(d.pantry[k as keyof typeof pantry])))return false;
 for(const n of names){balances[n]=legacy&&added.includes(n)?200:d.balances[n];for(const t of ['bear','rustle','whizwave'] as const)received[n][t]=number(d.received?.[n]?.[t]);}
 const svc=d.services;const prepared=number(svc?.prepared),deliveries=Math.min(prepared,number(svc?.deliveries));Object.assign(services,{prepared,deliveries,stock:Math.min(3,prepared-deliveries,number(svc?.stock)),community:number(svc?.community),patrols:number(svc?.patrols),arrivals:number(svc?.arrivals),departures:number(svc?.departures),welcomes:Math.min(number(svc?.arrivals),number(svc?.welcomes)),notice:typeof svc?.notice==='string'?svc.notice.slice(0,160):'社区公告尚未更新',rentals:number(svc?.rentals),rentalRevenue:number(svc?.rentalRevenue),flour:svc?.flour===undefined?4:number(svc.flour),bread:number(svc?.bread),baked:number(svc?.baked),breadSold:number(svc?.breadSold),breadRevenue:number(svc?.breadRevenue),retailStock:number(svc?.retailStock,6),retailSales:number(svc?.retailSales),retailRevenue:number(svc?.retailRevenue)});
 Object.assign(pantry,{beans:number(d.pantry.beans),milk:number(d.pantry.milk),cups:number(d.pantry.cups)});supplyFund=d.supplyFund;restocks=number(d.restocks);cafeRevenue=number(d.cafeRevenue);cafeSales=number(d.cafeSales);completed=number(d.completed);failed=number(d.failed);seq=number(d.seq);gifted=d.gifted===true||received.Nini.bear>0;
 receipts.splice(0,receipts.length,...(Array.isArray(d.receipts)?d.receipts.filter(r=>r&&Object.hasOwn(CONTRACTS,r.kind)&&valid(r.id)&&typeof r.evidence==='string'&&Number.isFinite(r.seconds)&&r.price===CONTRACTS[r.kind].price).slice(0,48).map(r=>({...r,evidence:r.evidence.slice(0,240)})):[]));seq=Math.max(seq,...receipts.map(r=>r.id));
 cafeReceipts.splice(0,cafeReceipts.length,...(Array.isArray(d.cafeReceipts)?d.cafeReceipts.filter(r=>r&&names.includes(r.customer)&&Object.hasOwn(MENU,r.drink)&&valid(r.id)&&Number.isFinite(r.seconds)&&r.price===MENU[r.drink].price+(r.bread===true?BREAD_PRICE:0)).slice(0,32):[]));cafeSales=Math.max(cafeSales,...cafeReceipts.map(r=>r.id));active=null;escrow=0;rental=null;holds.clear();cooldown=20;return true;}
 return {checkpoint,restore,request,step,canBuy,reserveCoffee,refundCoffee,settleCoffee,restock,needsSupply,canBake,bakeBatch,prepareRetail,canBuyGrocery,buyGrocery,prepareSupply,canDeliverSupply,completeService,visitorEvent,reserveRental,finishRental,balance,hasCoffeeHold(name:Resident){return holds.has(name);},cancelQueued(){return active?.phase==='queued'?abort():false;},snapshot():CollaborationSnapshot{return {services:{...services},active:active?{...active}:null,balances:{...balances},receipts:receipts.map(r=>({...r})),completed,failed,escrow,cafeEscrow:[...holds.values()].reduce((n,h)=>n+h.price,0),rentalEscrow:rental?.fee??0,cafeRevenue,cafeSales,pantry:{...pantry},supplyFund,restocks,cafeReceipts:cafeReceipts.map(r=>({...r})),received:{Milo:{...received.Milo},Nini:{...received.Nini},Kiki:{...received.Kiki},Pip:{...received.Pip},Lumi:{...received.Lumi},Momo:{...received.Momo},Coco:{...received.Coco},Ollie:{...received.Ollie}}};}};
}
