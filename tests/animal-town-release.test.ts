import {describe,it,expect,vi} from 'vitest';
import {resolveScenario} from '@/scenario';
import scenario,{legacyAnimalScenario} from '../scenarios/core/animal-town-v4.scenario';
import {TRAY_AT,TRAY_GRIPS,TRAY_HALF,breadTrayMesh} from '@/parts/people/tray-hold';
import {meshBounds} from '@/gen/mesh';
import {HOLD_OF,holdAnchor,carriedMesh,NOT_GROWN} from '@/parts/people/loads';
import {toolMesh} from '@/parts/people/extras';
import {createHarborVisitors,visitorRoute} from '@/life/people/harbor-visitors';
import {harborFerryMesh,practiceBallPosition,badmintonNetMesh,shuttlePosition} from '@/render/harbor-life';
import {createLab,robotPath,LAB_HOME,LAB_DEST} from '@/life/people/ai-lab';
import {createCrowd} from '@/life/people/crowd';
import {readAnimalCheckpoint,writeAnimalCheckpoint,migratePristineLayout,ANIMAL_LAYOUT_BACKUP_KEY,ANIMAL_SAVE_KEY} from '@/app/animal-checkpoint';
import {createCollaboration} from '@/life/people/collaboration';
import {createMinds} from '@/life/people/mind';
import {createSocial,createMeetings} from '@/life/people/social';
import {createJournal} from '@/life/people/journal';
import {createStudio} from '@/life/people/studio';
import {createOutdoor} from '@/life/people/whizwave';
import {createPhotoJournal,PHOTO_SITES} from '@/life/people/photography';
import {key} from '@/core/grid';
import {buildScenario} from '@/scenario';
import {CIVIC_SITES,civicForCells,civicOccupant,HOME_UNITS,homeRoom,homePose,civicById} from '@/core/civic-layout';
import {civicInterior} from '@/render/civic-interiors';
import {SlotTable} from '@/render/slots';
import {reachArm,UPPER,FORE,PALM} from '@/parts/people/articulated-arm';
import {createRoofVisit,createLocalVisit,stepRoof,createDrone, usesRustleDoor, rustleDoorOwner} from '@/life/people/rooftop';
import { RUSTLE_LAYOUT as R, canHandoff, venueHeading, WORK_VENUES, STORE_FRONT as S, followCutaway, isAnimalRetailSite, CAMP_LAYOUT, PUBLIC_LAYOUT, pickupCupBlend, HILL,HARBOR,VENUE_SITES,venueCells,ROBOT_LAYOUT,FERRY,WHIZWAVE_SPORT,VISITOR_STOPS,SUPPLY_STOP } from '@/core/animal-layout';
import {createTour,createFocus} from '@/app/companion';
import {createSignals} from '@/life/signals';
const ports={available:()=>true,begin:()=>0,produced:()=>true,delivered:()=> 'verified',demand:()=>0};
describe('Animal Town 5.1 release checkpoint',()=>{
 it('assigns eight distinct personal rooms to three two-storey homes',()=>{
 const town=resolveScenario(scenario);expect(HOME_UNITS).toHaveLength(8);expect(new Set(HOME_UNITS.map(u=>u.unit)).size).toBe(8);
 for(const u of HOME_UNITS){const s=civicById(u.site)!;expect(s.floors).toBe(2);expect(town.world.blocks.get(key(s.x+u.col,u.floor+1,s.z))?.kind).toBe('house');const p=homeRoom(u),a=homePose(s,u.name,0,true)!;expect(a.x).toBeGreaterThan(p.x);expect(a.z).toBeGreaterThan(p.z);}
 expect(new Set(HOME_UNITS.map(u=>{const p=homeRoom(u);return p.x+':'+p.z;})).size).toBe(8);
 });
 it('settles Momo supply only when low stock and a prepared batch exist, with conserved money',()=>{
  const c=createCollaboration();expect(c.restock()).toBe(false);expect(c.prepareSupply()).toBe(true);expect(c.snapshot().services.stock).toBe(1);expect(c.restock()).toBe(false);
  for(let i=0;i<6;i++){expect(c.reserveCoffee('Nini','latte')).toBe(true);expect(c.settleCoffee('Nini','latte',i)).toBe(true);}
  expect(c.canDeliverSupply()).toBe(true);const before=c.snapshot();expect(c.restock()).toBe(true);const a=c.snapshot();
  expect(a.services.stock).toBe(0);expect(a.services.deliveries).toBe(1);expect(a.balances.Momo-before.balances.Momo).toBe(24);expect(a.balances.Milo-before.balances.Milo).toBe(-24);expect(a.pantry.beans-before.pantry.beans).toBe(12);expect(c.restock()).toBe(false);
  c.completeService('community');c.completeService('patrols');const restored=createCollaboration();expect(restored.restore(c.checkpoint())).toBe(true);expect(restored.snapshot().services).toEqual(c.snapshot().services);expect(Object.values(a.balances).reduce((n,v)=>n+v,0)+a.supplyFund).toBe(1600);
 });
 it('observes an actual Momo delivery to Rustle from a low-stock saved town',()=>{
  const town=resolveScenario(scenario),store=new Map<string,string>(),storage={getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>void store.set(k,v)} as Storage;
  const economy=createCollaboration();expect(economy.prepareSupply()).toBe(true);
  for(let i=0;i<6;i++){expect(economy.reserveCoffee('Nini','latte')).toBe(true);expect(economy.settleCoffee('Nini','latte',i)).toBe(true);}
  expect(economy.canDeliverSupply()).toBe(true);expect(writeAnimalCheckpoint(storage,town.world,.5,0,{economy:economy.checkpoint()},new Map())).toBe(true);
  vi.stubGlobal('location',{search:'?scenario=animal-town-v4'});vi.stubGlobal('localStorage',storage);
  try{const c=createCrowd({cap:8}),s=createSignals(town.world.seed);s.hold('day');c.sync(town.shape,town.dressing,s.time);
   let traveled=false,delivered=false;
   for(let i=0;i<10000;i++){c.step(s.advance(.1),s.time);const m=c.people.find(p=>p.id==='animal-town:Momo');
    if(m?.goal?.supplyDelivery&&m.mode==='walk')traveled=true;
    if((c.collaboration?.services.deliveries??0)>0){expect(m?.visible).toBe(true);expect(Math.hypot(m!.x-SUPPLY_STOP.x,m!.z-SUPPLY_STOP.z)).toBeLessThan(.25);delivered=true;break;}
   }
   expect(traveled).toBe(true);expect(delivered).toBe(true);
  }finally{vi.unstubAllGlobals();}
 });
 it('uses a small forward-facing supply crate and persists real reception counters and notices',()=>{
  const m=meshBounds(carriedMesh('supply-crate')),a=holdAnchor('supply-crate');
  expect(HOLD_OF['supply-crate']).toBe('tray');expect(NOT_GROWN.has('supply-crate')).toBe(true);expect(a[2]+m.min[2]).toBeGreaterThan(.075);
  const c=createCollaboration();c.visitorEvent('arrival',true);c.visitorEvent('arrival',false);c.visitorEvent('departure');c.completeService('community');
  expect(c.snapshot().services).toMatchObject({arrivals:2,departures:1,welcomes:1,community:1});expect(c.snapshot().services.notice).toContain('杂货');
  const d=createCollaboration();expect(d.restore(c.checkpoint())).toBe(true);expect(d.snapshot().services).toEqual(c.snapshot().services);
 });
 it('reports only actual visitor arrival and departure events at the dock',()=>{
  const town=resolveScenario(scenario),v=createHarborVisitors();v.sync(town.dressing.nav);let arrivals=0,departures=0;
  for(let i=0;i<4500;i++){v.step(.1,i<2200,()=>false,(a,event)=>{expect(Math.hypot(a.position.x-VISITOR_STOPS.dock.x,a.position.z-VISITOR_STOPS.dock.z)).toBeLessThan(.01);if(event==='arrival')arrivals++;else departures++;expect(departures).toBeLessThanOrEqual(arrivals);});if(i>2200&&v.snapshot().every(a=>a.completed>0&&!a.visible))break;}
  expect(arrivals).toBeGreaterThanOrEqual(2);expect(departures).toBe(arrivals);
 });
 it('bakes from finite flour, holds bread orders, refunds and restores settled retail purchases',()=>{
  const c=createCollaboration();expect(c.snapshot().services.bread).toBe(0);expect(c.reserveCoffee('Nini','latte',true)).toBe(false);
  expect(c.bakeBatch()).toBe(true);expect(c.snapshot().services).toMatchObject({flour:2,bread:4,baked:4});
  expect(c.reserveCoffee('Nini','latte',true)).toBe(true);expect(c.snapshot().cafeEscrow).toBe(30);expect(c.snapshot().services.bread).toBe(3);
  const restored=createCollaboration();expect(restored.restore(c.checkpoint())).toBe(true);expect(restored.snapshot().services.bread).toBe(4);expect(restored.snapshot().balances.Nini).toBe(200);
  expect(c.refundCoffee('Nini')).toBe(true);expect(c.snapshot().services.bread).toBe(4);
  expect(c.reserveCoffee('Nini','latte',true)).toBe(true);expect(c.settleCoffee('Nini','latte',15)).toBe(true);
  expect(c.snapshot().services).toMatchObject({bread:3,breadSold:1,breadRevenue:8});
  expect(c.buyGrocery('Pip')).toBe(false);expect(c.prepareRetail()).toBe(true);expect(c.buyGrocery('Momo')).toBe(false);expect(c.buyGrocery('Pip')).toBe(true);
  const a=c.snapshot();expect(a.services).toMatchObject({retailStock:2,retailSales:1,retailRevenue:6});expect(a.balances.Pip).toBe(194);expect(a.balances.Momo).toBe(202);
  expect(Object.values(a.balances).reduce((x,y)=>x+y,0)+a.supplyFund).toBe(1600);
  expect(restored.restore(c.checkpoint())).toBe(true);expect(restored.snapshot().cafeReceipts).toEqual(a.cafeReceipts);expect(restored.snapshot().services).toEqual(a.services);
 });
 it('refunds unfinished coffee and contracts without modifying the running simulation',()=>{
  const c=createCollaboration();expect(c.reserveCoffee('Kiki','americano')).toBe(true);expect(c.request('rustleToy')).toBe(true);
  const before=c.snapshot();const stable=c.checkpoint();expect(c.snapshot()).toEqual(before);
  const b=createCollaboration();expect(b.restore(stable)).toBe(true);const s=b.snapshot();
  expect(s.balances).toEqual({Milo:200,Nini:200,Kiki:200,Pip:200,Lumi:200,Momo:200,Coco:200,Ollie:200});expect(s.cafeEscrow+s.escrow).toBe(0);expect(s.pantry).toEqual({beans:12,milk:8,cups:12});expect(s.active).toBeNull();
 });
 it('preserves settled coffee, contract inventory, and currency conservation',()=>{
  const c=createCollaboration();expect(c.reserveCoffee('Nini','latte')).toBe(true);expect(c.settleCoffee('Nini','latte',5)).toBe(true);expect(c.request('rustleToy')).toBe(true);
  for(let i=0;i<3;i++)c.step(1,true,i,ports);
  const b=createCollaboration();expect(b.restore(JSON.parse(JSON.stringify(c.checkpoint())))).toBe(true);const a=b.snapshot();
  expect(a.cafeSales).toBe(1);expect(a.cafeRevenue).toBe(22);expect(a.received.Milo.rustle).toBe(1);expect(a.completed).toBe(1);expect(Object.values(a.balances).reduce((x,y)=>x+y,0)+a.supplyFund).toBe(1600);
  expect(b.restore({balances:{Milo:99999}})).toBe(false);
  const legacy=structuredClone(b.checkpoint());delete (legacy.balances as Partial<typeof legacy.balances>).Momo;delete (legacy.balances as Partial<typeof legacy.balances>).Coco;delete (legacy.balances as Partial<typeof legacy.balances>).Ollie;const upgraded=createCollaboration();expect(upgraded.restore(legacy)).toBe(true);expect(upgraded.snapshot().balances.Momo).toBe(200);expect(upgraded.snapshot().balances.Milo).toBe(legacy.balances.Milo);
 });
 it('restores memory, relationships and journal without replaying completed events',()=>{
  const m=createMinds(),s=createSocial(),j=createJournal();s.record('Milo','Nini','coffee',5);m.record('Nini','coffee','拿铁',5,'Milo','rustle');j.clock(0,'day');j.record('coffee',['Milo','Nini'],'咖啡',5,'rustle');
  const m2=createMinds(),s2=createSocial(),j2=createJournal();m2.restore(m.all());s2.restore(s.snapshot());j2.restore(j.snapshot());
  expect(m2.snapshot('Nini').memories).toEqual(m.snapshot('Nini').memories);expect(s2.snapshot()).toEqual(s.snapshot());expect(j2.snapshot().days).toEqual(j.snapshot().days);
 });
 it('retains finished toy, outing and photo records with no in-flight jobs',()=>{
  const studio=createStudio();studio.step(18,true,true);const s2=createStudio();s2.restore(studio.snapshot());expect(s2.snapshot().completed).toBe(1);expect(s2.snapshot().order).toBeNull();
  const o=createOutdoor();o.step(12,true,true,false,false,true);const o2=createOutdoor();o2.restore(o.snapshot());expect(o2.snapshot().prepared).toBe(1);
  const p=createPhotoJournal();p.assign('rustle');p.step(4,true,'rustle',12,'日间',()=> 'test');const p2=createPhotoJournal();p2.restore(p.snapshot());expect(p2.snapshot().records).toEqual(p.snapshot().records);expect(p2.pending()).toBeNull();
 });
 it('returns interrupted terrace and interior routes continuously',()=>{
  for(const dt of [.016,.1,.5])for(const route of [createRoofVisit({x:20.5,y:.8,z:24.5}),createLocalVisit(8,'relax',{x:26.5,y:.8,z:26.3}),createLocalVisit(10,'exhibit',{x:23.5,y:.8,z:20.3}),createLocalVisit(7,'work',{x:18.5,y:.8,z:24.5})]){
   const start={...route.position};let t=0;while(route.phase!=='done'&&t<150){const p={...route.position};stepRoof(route,dt,t<7,.6);expect(Math.hypot(route.position.x-p.x,route.position.y-p.y,route.position.z-p.z)).toBeLessThanOrEqual(.6*dt+1e-6);t+=dt;}
   expect(route.phase).toBe('done');expect(route.position).toEqual(start);
  }
 });
 it('reserves the shared café door and interpolates the single cup transfer',()=>{
  const a={id:'Milo',localVisit:createLocalVisit(7,'work',{x:18.5,y:.8,z:24.5})},b={id:'Nini',localVisit:createLocalVisit(7,'pickup',{x:19.5,y:.8,z:24.5})};
  expect(usesRustleDoor(a.localVisit)).toBe(true);
  const owner=rustleDoorOwner([a,b]);expect(owner).toBeTruthy();
  expect(rustleDoorOwner([b,a],owner)).toBe(owner);
  const first=owner===a.id?a:b,second=first===a?b:a;
  for(let i=0;i<200&&first.localVisit.phase!=='seated';i++)stepRoof(first.localVisit,.1,true,.6);
  expect(usesRustleDoor(first.localVisit)).toBe(false);expect(rustleDoorOwner([a,b],owner)).toBe(second.id);
  expect(pickupCupBlend(0)).toBe(0);expect(pickupCupBlend(.5)).toBe(.5);expect(pickupCupBlend(1)).toBe(1);
 });
 it('keeps Rustle pickup inside the door and returns continuously',()=>{
  const start={x:19.5,y:.8,z:24.5},v=createLocalVisit(7,'pickup',start);
  expect(canHandoff(R.barista,start)).toBe(false);expect(canHandoff(R.barista,R.pickup)).toBe(true);
  const service=venueHeading(R.barista,R.pickup),machine=venueHeading(R.barista,R.indoorMachine);
  expect(service).toBeCloseTo(Math.PI/2);expect(Math.abs(machine-service)).toBeLessThan(Math.PI/3);
  expect(R.barista.x).toBeLessThan(R.counter.x-R.counter.width/2);expect(R.pickup.x).toBeGreaterThan(R.counter.x+R.counter.width/2);
  const staff=createLocalVisit(7,'work',start);expect(staff.face).toBeCloseTo(service);expect(staff.route).toContainEqual(R.staffEntry);expect(v.route).toContainEqual(R.guestEntry);
  for(let i=0;i<100&&v.phase!=='seated';i++)stepRoof(v,.1,true,.6);
  expect(v.phase).toBe('seated');expect(v.position).toEqual(R.pickup);
  for(let i=0;i<100;i++)stepRoof(v,.1,true,.6);expect(v.phase).toBe('seated');
  for(let i=0;i<100&&v.phase!=='done';i++)stepRoof(v,.1,false,.6);
  expect(v.phase).toBe('done');expect(v.position).toEqual(start);
 });
 it('keeps authored storefront fixtures outside the shared entrance corridor',()=>{
  expect(S.left+S.fixtureMaxWidth/2).toBeLessThan(S.entryX-S.entryHalfWidth);
  expect(S.right-S.fixtureMaxWidth/2).toBeGreaterThan(S.entryX+S.entryHalfWidth);
  for(const style of [8,9,10] as const){const w=WORK_VENUES[style],v=createLocalVisit(style,'work',{x:w.origin.x+1,y:.8,z:w.origin.z+1.5});
   expect(v.route.at(-1)).toEqual(w.work);expect(v.face).toBeCloseTo(venueHeading(w.work,w.target));if(style===8){expect(v.face).toBeCloseTo(0);expect(v.route.length).toBeGreaterThan(4);}
   expect(v.route[1]?.x).toBe(w.origin.x+S.entryX);expect(v.route[2]?.x).toBe(w.origin.x+S.entryX);
   expect(Math.hypot(w.work.x-w.target.x,w.work.z-w.target.z)).toBeGreaterThan(.30);
   expect(Math.hypot(w.work.x-w.target.x,w.work.z-w.target.z)).toBeLessThan(.55);
  }
 });
 it('only cuts away a focused ground-floor resident, never an occupied roof',()=>{
  expect(followCutaway(R.barista)).toBe(7);expect(followCutaway(R.barista,[7])).toBe(0);
  expect(followCutaway({...R.barista,y:2})).toBe(0);expect(followCutaway({x:19.5,y:.8,z:24.5})).toBe(0);
  for(const style of [8,9,10] as const)expect(followCutaway(WORK_VENUES[style].work)).toBe(style);
  expect(isAnimalRetailSite(1984,17,23)).toBe(true);expect(isAnimalRetailSite(1,17,23)).toBe(false);
 });
 it('requires all three residents at a meeting and records one completion',()=>{
  const m=createMeetings();expect(m.start('Nini','Kiki','plaza','Lumi')).toBe(true);for(let i=0;i<5;i++)m.step(1,true,[],(_,slot)=>slot!==2,()=>true);expect(m.snapshot().active?.phase).toBe('approach');let result=null;for(let i=0;i<25&&m.snapshot().active;i++)result=m.step(1,true,[],()=>true,()=>true);expect(result?.pairs).toHaveLength(3);expect(m.snapshot().completed).toBe(1);
 });
 it('keeps clock, focus and camera independently stable',()=>{
  const s=createSignals(7);s.restoreClock(.8,1000);expect(s.time.seconds).toBe(1000);s.hold('night');s.advance(.1);expect(s.time.naturalCycle).toBe(0);
  const f=createFocus();f.start(25,0);f.pause(60000);expect(f.update(200000).remaining).toBe(1440000);f.resume(300000);expect(f.update(1740000).state).toBe('done');
  const tour=createTour();tour.start({target:[23,1,24],zoom:3,yaw:25,pitch:34});expect(tour.step(.1)).not.toBeNull();tour.pause();expect(tour.step(.1)).toBeNull();
 });
});

describe('Animal Town actual map integration',()=>{
 it('backs up pristine legacy checkpoints before migrating and preserves edited maps',()=>{
  const legacy=buildScenario(legacyAnimalScenario()).world,next=buildScenario(scenario).world,store=new Map<string,string>();
  const storage={getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>void store.set(k,v)} as Storage;
  expect(writeAnimalCheckpoint(storage,legacy,.5,123,{journal:{marker:1}},new Map())).toBe(true);
  const loaded=readAnimalCheckpoint(storage,legacy.seed)!;const original=store.get(ANIMAL_SAVE_KEY);
  const migrated=migratePristineLayout(storage,loaded,legacy,next);
  expect(migrated.world.blocks).toEqual(next.blocks);expect(migrated.data.seconds).toBe(123);expect(migrated.data.life).toEqual({journal:{marker:1}});
  expect(store.get(ANIMAL_LAYOUT_BACKUP_KEY)).toBe(original);
  const floors=new Map(legacy.floors);floors.delete(floors.keys().next().value!);const edited={...loaded,world:{...legacy,floors}};
  expect(migratePristineLayout(storage,edited,legacy,next)).toBe(edited);
 });
 it('round-trips the authored world through its codec without losing blocks or floors',()=>{
  const town=resolveScenario(scenario),store=new Map<string,string>();
  const storage={getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>void store.set(k,v)} as Storage;
  expect(writeAnimalCheckpoint(storage,town.world,.5,123,{journal:{}},new Map())).toBe(true);
  const loaded=readAnimalCheckpoint(storage,town.world.seed);
  expect(loaded?.world.blocks).toEqual(town.world.blocks);expect(loaded?.world.floors).toEqual(town.world.floors);expect(loaded?.data.seconds).toBe(123);
  expect(readAnimalCheckpoint(storage,town.world.seed+1)).toBeNull();
 });
 it('keeps roof attachments suppressed without changing their simulation visibility',()=>{
  const slots=new SlotTable(),id=slots.alloc();
  slots.setSuppressed(id,true);expect(slots.isVisible(id)).toBe(false);
  slots.setVisible(id,false);slots.setVisible(id,true);expect(slots.isVisible(id)).toBe(false);
  slots.setSuppressed(id,false);expect(slots.isVisible(id)).toBe(true);
  slots.setVisible(id,false);slots.setSuppressed(id,true);slots.setSuppressed(id,false);expect(slots.isVisible(id)).toBe(false);
  slots.release(id);expect(slots.alloc()).toBe(id);expect(slots.isVisible(id)).toBe(true);
 });
 it('solves reachable grip targets without stretching the upper or lower arm',()=>{
  const m=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),angles={bend:.5,wrist:0};
  for(const target of [[.04,-.04,.02],[2,1,-3],[0,0,0]] as [number,number,number][]){
    const a=reachArm(m,angles,target),elbow=Array.from(a.fore.slice(12,15)),wrist=Array.from(a.paw.slice(12,15));
    expect(Math.hypot(...elbow)).toBeCloseTo(UPPER,5);
    expect(Math.hypot(...wrist.map((v,i)=>v-elbow[i]!))).toBeCloseTo(FORE,5);
    expect(Math.hypot(...a.grip.map((v,i)=>v-wrist[i]!))).toBeCloseTo(PALM,5);
    expect([...a.upper,...a.fore,...a.paw,...a.grip].every(Number.isFinite)).toBe(true);
    if(target[0]===.04)expect(a.error).toBeLessThan(1e-5);else expect(a.error).toBeGreaterThan(0);
  }
 });
 it('provides five retained civilian interiors without changing saved house styles',()=>{
  const town=resolveScenario(scenario);expect(CIVIC_SITES).toHaveLength(5);
  for(const site of CIVIC_SITES){
   const cells=[];for(let dx=0;dx<site.w;dx++)for(let dz=0;dz<site.d;dz++)for(let y=1;y<=site.floors;y++){const k=key(site.x+dx,y,site.z+dz);cells.push(k);expect(town.world.blocks.get(k)?.style).toBe(site.style);}
   expect(civicForCells(town.world.seed,cells,site.style)?.id).toBe(site.id);
   expect([...town.shape.structures.values()].some(s=>s.kind==='house'&&civicForCells(town.world.seed,s.cells,town.world.blocks.get(s.cells[0]!)?.style??0)?.id===site.id),site.name+' structure').toBe(true);expect(civicForCells(1,cells,site.style)).toBeUndefined();
   const mesh=civicInterior(site);expect(mesh.position.length).toBeGreaterThan(0);
   const p=civicOccupant(site,0,0,false);expect(p.x).toBeGreaterThan(site.x);expect(p.x).toBeLessThan(site.x+site.w);expect(p.z).toBeLessThan(site.z+site.d);
  }
 });
 it('keeps both brand facades free of generated bakery signs and awnings',()=>{
  const town=resolveScenario(scenario);
  const brandIds=new Set([...town.shape.structures.values()].filter(s=>s.kind==='house'&&[7,8].includes(town.world.blocks.get(s.cells[0]!)?.style??0)).map(s=>s.id));
  expect(brandIds.size).toBe(2);
  const sockets=new Set(town.shape.sockets.filter(s=>s.structure!==undefined&&brandIds.has(s.structure)).map(s=>s.id));
  expect(town.dressing.props.filter(p=>['awning','hanging-sign'].includes(p.type)&&'socket' in p.at&&sockets.has(p.at.socket))).toHaveLength(0);
 });
 it('uses the same compact forward tray for delivery loads and baker tools',()=>{
  expect(HOLD_OF.tray).toBe('tray');expect(NOT_GROWN.has('tray')).toBe(true);expect(holdAnchor('tray')).toEqual(TRAY_AT);
  const mesh=meshBounds(breadTrayMesh()),load=meshBounds(carriedMesh('tray')),tool=meshBounds(toolMesh('tray'));
  expect(load.min[2]).toBeCloseTo(mesh.min[2]);expect(tool.min[2]).toBeCloseTo(TRAY_AT[2]+mesh.min[2]);
  expect(tool.min[2]).toBeGreaterThan(.075);expect(tool.max[1]).toBeLessThan(.27);expect(TRAY_AT[2]-TRAY_HALF.z).toBeGreaterThan(.075);
  for(const g of TRAY_GRIPS){expect(Math.abs(g[0])).toBeLessThan(TRAY_HALF.x);expect(g[2]).toBeCloseTo(TRAY_AT[2]-TRAY_HALF.z);}
 });
 it('drives the real relocated Lab to Rustle and returns without entering buildings or the coffee queue',()=>{
  const town=resolveScenario(scenario),nav=town.dressing.nav;
  const node=(p:{x:number;z:number})=>nav.nodeAt.get(key(Math.floor(p.x),1,Math.floor(p.z)))??-1;
  const route=robotPath(nav,node(LAB_HOME),node(LAB_DEST));expect(route).not.toBeNull();
  expect(LAB_DEST).toEqual(ROBOT_LAYOUT.destination);
  expect(LAB_DEST.x).toBe(VENUE_SITES[7].x+2.5);expect(LAB_DEST.z).toBe(VENUE_SITES[7].z+1.5);
  for(const p of route!){const k=node(p);expect(k).toBeGreaterThanOrEqual(0);expect(nav.nodes[k]!.clutter).not.toBe(true);expect(town.world.blocks.has(key(Math.floor(p.x),1,Math.floor(p.z)))).toBe(false);expect(ROBOT_LAYOUT.keepClear.some(q=>Math.hypot(p.x-q.x,p.z-q.z)<.1)).toBe(false);}
  const lab=createLab();lab.restore({projects:1,trips:0});lab.step(.1,nav,true,false,()=>false);expect(lab.dispatch(nav)).toBe(true);
  const start=lab.snapshot().robot;lab.step(.1,nav,true,false,()=>true);lab.step(.1,nav,true,false,()=>true);expect(lab.snapshot().robot.x).toBeCloseTo(start.x);expect(lab.snapshot().robot.z).toBeCloseTo(start.z);
  let arrived=false,returned=false;
  for(let i=0;i<4000;i++){
   const before=lab.snapshot().robot;lab.step(.1,nav,true,false,()=>false);const s=lab.snapshot(),p=s.robot;
   expect(Math.hypot(p.x-before.x,p.z-before.z)).toBeLessThanOrEqual(.096);
   if(s.trips===1&&!arrived){arrived=true;expect(p.x).toBeCloseTo(LAB_DEST.x);expect(p.z).toBeCloseTo(LAB_DEST.z);const paused={...p};lab.step(1,nav,false,false,()=>false);expect(lab.snapshot().robot.x).toBe(paused.x);expect(lab.snapshot().robot.z).toBe(paused.z);}
   if(s.trips===1&&p.status==='已返回 · 待命'){returned=true;expect(p.x).toBeCloseTo(LAB_HOME.x);expect(p.z).toBeCloseTo(LAB_HOME.z);break;}
  }
  expect(arrived).toBe(true);expect(returned).toBe(true);expect(lab.snapshot().trips).toBe(1);
 });
 it('adds a boat-sized berth and a real Whizwave basketball court without a tenth house',()=>{
  const town=resolveScenario(scenario),s=WHIZWAVE_SPORT;
  expect([...town.shape.structures.values()].filter(s=>s.kind==='house')).toHaveLength(9);
  for(let x=s.x;x<s.x+s.w;x++)for(let z=s.z;z<s.z+s.d;z++)expect(town.world.floors.get(key(x,1,z))).toBe('field');
  expect([...town.shape.roles.values()].some(r=>r.role==='basketball-court')).toBe(true);
  expect(town.dressing.actors.filter(a=>a.type==='rowboat'||a.type==='fishing-boat')).toHaveLength(0);
  const m=meshBounds(harborFerryMesh());expect(m.max[2]-m.min[2]).toBeGreaterThan(2);expect(m.max[0]-m.min[0]).toBeGreaterThan(.8);
  expect(FERRY.capacity).toBe(4);
 });
 it('counts Whizwave sport only after both players arrive, and ends without credit when interrupted',()=>{
  const o=createOutdoor();o.step(.1,true,true,false,false,true);expect(o.request('Nini','sport')).toBe(true);
  o.step(10,true,false,true,false,true);expect(o.snapshot().sports).toBe(0);expect(o.snapshot().active).toBe(false);
  o.step(8,true,false,true,true,true);expect(o.snapshot().active).toBe(true);expect(o.snapshot().sports).toBe(0);
  o.step(8,true,false,true,true,true);expect(o.snapshot().sports).toBe(1);expect(o.snapshot().guest).toBeNull();expect(o.snapshot().outings).toBe(0);
  expect(o.request('Pip','sport')).toBe(true);o.step(2,true,false,true,true,true);o.step(.1,true,false,false,true,true);expect(o.snapshot().sports).toBe(1);
  for(let t=0;t<16;t+=.05){const p=practiceBallPosition(t);expect(p.x).toBeGreaterThan(WHIZWAVE_SPORT.host.x);expect(p.x).toBeLessThan(WHIZWAVE_SPORT.guest.x);expect(p.y).toBeGreaterThan(1.1);}
 });
 it('reserves rental fees, refunds interruption and settles a completed badminton activity exactly once',()=>{
  const c=createCollaboration(),o=createOutdoor();o.step(.1,true,true,false,false,true);
  expect(c.reserveRental('Nini','badminton')).toBe(true);expect(c.snapshot().rentalEscrow).toBe(8);expect(c.snapshot().balances.Nini).toBe(192);
  expect(o.request('Nini','badminton',true)).toBe(true);o.step(5,true,false,true,false,true);expect(o.snapshot().badminton).toBe(0);
  expect(o.cancel()).toBe(true);expect(c.finishRental(false)).toBe(true);expect(c.snapshot().balances.Nini).toBe(200);
  expect(c.reserveRental('Pip','badminton')).toBe(true);expect(o.request('Pip','badminton',true)).toBe(true);
  const saved=createCollaboration();expect(saved.restore(c.checkpoint())).toBe(true);expect(saved.snapshot().balances.Pip).toBe(200);
  o.step(10,true,false,true,true,true);expect(o.snapshot().active).toBe(true);o.step(10,true,false,true,true,true);
  expect(o.snapshot().badminton).toBe(1);expect(c.finishRental(true)).toBe(true);expect(c.finishRental(true)).toBe(false);
  const a=c.snapshot();expect(a.services.rentals).toBe(1);expect(a.services.rentalRevenue).toBe(8);expect(a.balances.Kiki).toBe(208);expect(a.balances.Pip).toBe(192);
  const m=meshBounds(badmintonNetMesh());expect(m.max[1]).toBeGreaterThan(.58);expect(shuttlePosition(.775).y).toBeGreaterThan(.81+m.max[1]);
 });
 it('circulates two staggered visitors from the dock and returns both by the ground graph',()=>{
  const town=resolveScenario(scenario),nav=town.dressing.nav;
  for(const stop of ['outdoor','sport','cafe','square'] as const)expect(visitorRoute(nav,'dock',stop),stop).not.toBeNull();
  const visitors=createHarborVisitors();visitors.sync(nav);let seen=0;const stops=new Set<string>();
  for(let i=0;i<4500;i++){visitors.step(.1,i<2200);const a=visitors.snapshot();seen=Math.max(seen,a.filter(v=>v.visible).length);for(const v of a)if(v.visible)stops.add(v.stop);if(a.every(v=>v.completed>0&&!v.visible)&&i>2200)break;}
  expect(seen).toBe(2);expect(stops.has('sport')).toBe(true);expect(stops.has('cafe')).toBe(true);expect(visitors.snapshot().every(v=>v.completed>0&&!v.visible)).toBe(true);
 });
 it('has nine authored buildings, a continuous hill route and a reachable timber pier',()=>{
  const town=resolveScenario(scenario),nav=town.dressing.nav;
  expect([...town.shape.structures.values()].filter(s=>s.kind==='house')).toHaveLength(9);
  for(const style of [7,8,9,10] as const)for(const [x,z] of venueCells(style))expect(town.world.blocks.get(key(x,1,z))?.style).toBe(style);
  const point=(p:{x:number;z:number;level:number})=>nav.nodeAt.get(key(Math.floor(p.x),p.level,Math.floor(p.z)));
  const foot=point(HILL.foot),top=point(HILL.summit),shore=point(HARBOR.shore),tip=point(HARBOR.tip);
  expect(foot).toBeDefined();expect(top).toBeDefined();expect(shore).toBeDefined();expect(tip).toBeDefined();
  expect(nav.part[foot!]).toBe(nav.part[top!]);expect(nav.part[shore!]).toBe(nav.part[tip!]);expect(nav.part[foot!]).toBe(nav.part[shore!]);
  for(const [x,z] of HARBOR.cells)expect(town.world.blocks.get(key(x,0,z))?.kind).toBe('dock');
  expect(VENUE_SITES[7].z).toBeGreaterThan(VENUE_SITES[9].z);
  expect(PHOTO_SITES.hill.level).toBe(3);expect(PHOTO_SITES.harbor.x).toBe(HARBOR.tip.x);
 });
 it('keeps civic paths and market browsing cells clear in the actual authored world',()=>{
  const town=resolveScenario(scenario);
  for(const {x,z} of [...PUBLIC_LAYOUT.marketWalk,...PUBLIC_LAYOUT.clearPaths]){
   const cell=key(x,1,z);expect(town.world.blocks.has(cell),`blocked civic access ${x},${z}`).toBe(false);
   expect(town.world.floors.has(cell),`missing civic floor ${x},${z}`).toBe(true);
  }
  for(const {x,z} of PUBLIC_LAYOUT.marketStalls)expect(town.world.blocks.get(key(x,1,z))?.kind).toBe('stall');
 });
 it('separates camping, walking, photography and rendezvous positions',()=>{
  const {host,guest,photo,waterfrontMeeting,table,tents}=CAMP_LAYOUT;
  const positions=[host,guest,photo,...waterfrontMeeting];
  for(let i=0;i<positions.length;i++)for(const b of positions.slice(i+1)){
   const a=positions[i]!;expect(Math.hypot(a.x-b.x,a.z-b.z)).toBeGreaterThanOrEqual(.6);
  }
  for(const a of [host,guest]){expect(Math.abs(a.z-27.5)).toBeLessThan(.36);expect(Math.hypot(a.x-table.x,a.z-table.z)).toBeGreaterThan(.7);
   for(const t of tents)expect(Math.hypot(a.x-t.x,a.z-t.z)).toBeGreaterThan(1);}
  expect(PHOTO_SITES.camp.x).toBe(photo.x);expect(PHOTO_SITES.camp.z).toBe(photo.z);
 });
 it('routes an explicit civic visit through a real door and returns to the town',()=>{
  vi.stubGlobal('location',{search:'?scenario=animal-town-v4'});vi.stubGlobal('localStorage',undefined);
  try{const town=resolveScenario(scenario),c=createCrowd({cap:8}),s=createSignals(town.world.seed);s.hold('day');c.sync(town.shape,town.dressing,s.time);
   let chosen:string|undefined,site=0,arrived=false,left=false;
   for(let i=0;i<10000&&!left;i++){
    c.step(s.advance(.1),s.time);
    if(!chosen&&i%5===0){for(const name of ['Kiki','Pip','Nini','Lumi'] as const){for(const dest of [11,12,13,14,15,19,20,21,22,23]){if(c.requestCivicVisit?.(name,dest)){chosen='animal-town:'+name;site=dest;break;}}if(chosen)break;}}
    const p=c.people.find(p=>p.id===chosen);
    if(p?.mode==='visit'&&p.goal?.civicId===site&&p.inside){arrived=true;expect(p.visible).toBe(false);}
    if(arrived&&p?.mode==='walk')left=true;
   }
   expect(chosen,'no free resident with a reachable door').toBeTruthy();expect(arrived,JSON.stringify({chosen,site,mode:c.people.find(p=>p.id===chosen)?.mode,goal:c.people.find(p=>p.id===chosen)?.goal?.coreStop})).toBe(true);expect(left).toBe(true);
   expect(c.journal?.days.flatMap(d=>d.events).some(e=>e.kind==='civic'&&e.members.includes(chosen!.slice(12) as 'Kiki'|'Pip'|'Nini'|'Lumi'))).toBe(true);
  }finally{vi.unstubAllGlobals();}
 });
 it('records real summit and harbor photography only after Lumi reaches the destination',()=>{
  vi.stubGlobal('location',{search:'?scenario=animal-town-v4'});vi.stubGlobal('localStorage',undefined);
  try{const town=resolveScenario(scenario),c=createCrowd({cap:8}),s=createSignals(town.world.seed);s.hold('day');c.sync(town.shape,town.dressing,s.time);
   for(const site of ['hill','harbor'] as const){let observed=false;
    for(let i=0;i<16000;i++){
      c.step(s.advance(.1),s.time);
      if(i%20===0&&!c.photography?.records.some(p=>p.site===site))c.requestPhoto?.(site);
      const p=c.people.find(p=>p.id==='animal-town:Lumi');
      if(p?.photoStage&&p.goal?.photoSite===site){observed=true;expect(Math.hypot(p.x-PHOTO_SITES[site].x,p.z-PHOTO_SITES[site].z)).toBeLessThan(.45);expect(Math.abs(p.y-(PHOTO_SITES[site].level??1)*.8)).toBeLessThan(.18);}
      if(c.photography?.records.some(p=>p.site===site))break;
    }
    expect(observed,site+' reached').toBe(true);expect(c.photography?.records.some(p=>p.site===site),site+' recorded').toBe(true);
   }
  }finally{vi.unstubAllGlobals();}
 });
 it('actually completes a Rustle pickup and sale in the authored town',()=>{
  vi.stubGlobal('location',{search:'?scenario=animal-town-v4'});vi.stubGlobal('localStorage',undefined);
  try{const town=resolveScenario(scenario),c=createCrowd({cap:8}),s=createSignals(town.world.seed);
   s.hold('day');c.sync(town.shape,town.dressing,s.time);
   let handoffs=0;const phases=new Set<string>();
   for(let i=0;i<9000;i++){
    c.step(s.advance(.1),s.time);
    const milo=c.people.find(p=>p.id==='animal-town:Milo');
    const guest=c.people.find(p=>p.localVisit?.purpose==='pickup');
    if(milo?.brewStage)phases.add(milo.brewStage);
    if(milo?.brewStage==='handoff'){
     expect(guest?.localVisit?.phase).toBe('seated');expect(canHandoff(milo,guest!)).toBe(true);handoffs++;
    }
    if(handoffs&&c.cafe?.served&&c.cafe.completed)break;
   }
   expect(handoffs,'observed stages: '+[...phases].join(',')+'; café: '+JSON.stringify(c.cafe)).toBeGreaterThan(0);
   expect(c.cafe?.served).toBeGreaterThan(0);
   expect(c.cafe?.completed).toBeGreaterThan(0);
   expect(c.collaboration?.cafeSales).toBe(c.cafe?.served);
  }finally{vi.unstubAllGlobals();}
 });
 it('advances the actual resolved town with eight named residents across day and night',()=>{
  vi.stubGlobal('location',{search:'?scenario=animal-town-v4'});vi.stubGlobal('localStorage',undefined);
  try{const town=resolveScenario(scenario),c=createCrowd({cap:8}),s=createSignals(town.world.seed);
   c.sync(town.shape,town.dressing,s.time);
   expect(c.people.filter(p=>p.id.startsWith('animal-town:'))).toHaveLength(8);
   for(let i=0;i<3600;i++){if(i===2600)s.hold('night');if(i===3200)s.hold('day');const dt=s.advance(.1);c.step(dt,s.time);
     if(i%50===0){for(const p of c.people)expect([p.x,p.y,p.z].every(Number.isFinite)).toBe(true);}
   }
   const data=c.checkpoint?.();expect(data).toBeTruthy();const ledger=c.collaboration!;
   expect(Object.values(ledger.balances).reduce((a,b)=>a+b,0)+ledger.escrow+ledger.cafeEscrow+ledger.rentalEscrow+ledger.supplyFund).toBe(1600);
  }finally{vi.unstubAllGlobals();}
 });
});
