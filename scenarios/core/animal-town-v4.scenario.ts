import { scenario,type ScenarioDef,type TownBuilder } from '@/scenario';
import { PUBLIC_LAYOUT,VENUE_SITES,HARBOR,WHIZWAVE_SPORT } from '@/core/animal-layout';
function buildMap(b:TownBuilder,legacy=false){
 // [name, x, z, width, depth, storeys, wall colour, house style]
 const buildings = [["Rustle",20,23,2,2,1,5,7],["Grocery",17,23,1,1,1,1,2],["Post office",17,24,1,1,1,3,1],["Diner",18,25,1,1,1,6,3],["Bakery",19,24,1,1,1,0,2],["AI Lab",19,18,2,1,1,5,9],["Studio",23,19,2,1,1,1,10],["Repair",25,19,1,1,1,6,3],["Whizwave",26,25,2,1,1,3,8],["Apartments",15,20,2,1,2,1,4],["Cottage",17,21,1,1,1,2,6],["Cottage",18,27,1,1,1,6,5],["Station",23,29,2,1,1,0,4],["Market",20,29,1,1,1,3,3],["Cinema",21,31,2,1,1,2,4],["Clinic",14,23,1,1,1,5,1],["Community library",24,17,1,1,2,4,4]] as const;
 for(const [,x,z,w,d,floors,color,style] of buildings) {
   for(let dz=0;dz<d;dz++) for(let dx=0;dx<w;dx++) for(let f=0;f<floors;f++){
     const a=x+dx,c=z+dz,y=b.ground(a,c)+f;
     b.edit({type:'placeBlock',cell:b.cell(a,y,c),kind:'house',color,style,from:f?b.cell(a,y-1,c):null});
   }
 }
 // Avoid duplicate floor edits (the engine rejects these), roof paths and water.
 const pathCell=(x:number,z:number)=>{
   const y=b.ground(x,z), k=b.cell(x,y,z);
   if(y>0 && !b.world.blocks.has(k) && !b.world.floors.has(k)) b.path(x,z);
 };
 const routes = [[[19,19],[21,19],[21,21],[23,21],[23,24],[25,24],[25,27],[29,27]],[[16,22],[20,22]],[[18,23],[19,23]],[[19,25],[23,25]],[[19,26],[19,28],[25,28]],[[22,30],[24,30]],[[23,20],[25,20]],[[14,24],[16,24],[16,22]],[[24,18],[24,20]],[[20,30],[20,31],[20,32],[23,32]],[[31,27],[31,29]]] as const;
 for(const route of routes){
   let [x,z]: readonly number[]=route[0]!;
   pathCell(x!,z!);
   for(const [a,c] of route.slice(1)){
     while(x!==a){x=x!+Math.sign(a-x!);pathCell(x,z!);}
     while(z!==c){z=z!+Math.sign(c-z!);pathCell(x!,z);}
   }
 }
 b.plaza(24,22,25,23); b.put('fountain',25,22);
 // Stalls line the west edge, leaving a contiguous east-side browsing aisle.
 if(legacy){b.plaza(19,29,19,30);b.put('stall',19,29);b.put('stall',19,30);}
 else {b.plaza(18,29,19,30);for(const {x,z} of PUBLIC_LAYOUT.marketStalls)b.put('stall',x,z);for(const {x,z} of PUBLIC_LAYOUT.clearPaths)pathCell(x,z);}
 b.garden(28,28,29,29); b.garden(16,26,17,26); b.garden(30,24,30,26);
 // Narrow waterfront inlet and a wooden crossing at the shore.
 b.put('dock',30,27); b.path(30,27);
 for(const [x,z] of [[16,17],[17,18],[18,16],[20,16],[22,16],legacy?[16,24]:[15,25],[29,24],[32,26],[16,26],[20,15]] as const) b.put('tree',x,z);
}
function buildHillsHarbor(b:TownBuilder,previous=false,oldHomes=false){
 const sites=[...([7,8,9,10] as const).map(style=>({...VENUE_SITES[style],style,color:style===7||style===9?5:style===8?3:1,floors:1})),
 {x:17,z:23,w:2,d:1,floors:1,color:1,style:2},{x:15,z:20,w:2,d:1,floors:2,color:1,style:4},{x:17,z:21,w:1,d:1,floors:previous||oldHomes?1:2,color:2,style:6},{x:15,z:25,w:1,d:1,floors:previous||oldHomes?1:2,color:6,style:5},{x:24,z:17,w:2,d:1,floors:2,color:4,style:4}];
 for(const v of sites)for(let dx=0;dx<v.w;dx++)for(let dz=0;dz<v.d;dz++)for(let f=0;f<v.floors;f++){const x=v.x+dx,z=v.z+dz,y=1+f;b.edit({type:'placeBlock',cell:b.cell(x,y,z),kind:'house',color:v.color,style:v.style,from:f?b.cell(x,y-1,z):null});}
 const path=(x:number,z:number)=>{const y=b.ground(x,z),k=b.cell(x,y,z);if(y&&!b.world.blocks.has(k)&&!b.world.floors.has(k))b.path(x,z);};
 const routes=[[[16,22],[29,22]],[[16,21],[16,26]],[[14,24],[28,24]],[[20,17],[20,24]],[[20,19],[25,19]],[[24,18],[25,18]],[[24,18],[24,24]],[[26,21],[28,21]],[[26,21],[26,24]],[[25,24],[25,28]],[[20,24],[20,30]],[[16,27],[29,27]],[[19,28],[25,28]],[[22,22],[22,28]],[[29,24],[29,27]],[[16,26],[16,27]],[[19,27],[20,27]]];
 for(const route of routes){let [x,z]=route[0]!;path(x!,z!);for(const [a,c] of route.slice(1)){while(x!==a){x=x!+Math.sign(a!-x!);path(x,z!);}while(z!==c){z=z!+Math.sign(c!-z!);path(x!,z);}}}
 for(const {x,z} of [...PUBLIC_LAYOUT.clearPaths,...PUBLIC_LAYOUT.marketWalk])path(x,z);
 b.plaza(24,22,25,23);b.put('fountain',25,22);
 b.plaza(18,29,19,30);for(const {x,z} of PUBLIC_LAYOUT.marketStalls)b.put('stall',x,z);
 b.garden(28,28,29,29);b.garden(16,28,17,29);
 // Quiet meadow along the hill instead of more commercial shells.
 b.garden(19,12,19,12);
 for(const [x,z] of previous?HARBOR.cells.slice(0,4):HARBOR.cells){b.put('dock',x,z);b.path(x,z);}
 if(!previous){const s=WHIZWAVE_SPORT;b.floor('field',s.x,s.z,s.x+s.w-1,s.z+s.d-1);for(let x=22;x<=27;x++)path(x,28);for(let z=29;z<=31;z++)path(22,z);path(25,26);path(25,27);}
 // One-cell stairs between the three terraces; adjacent ground tops differ by one level.
 for(const [z,y] of [[16,1],[14,2]] as const)b.edit({type:'placeBlock',cell:b.cell(20,y,z),kind:'stairs',rot:0,color:2,from:null});
 for(const z of [17,15,13,12])path(20,z);
 for(const [x,z] of [[17,16],[18,13],[22,13],[23,15],[15,18],[14,22],[16,30],[27,29],[29,23]] as const)b.put('tree',x,z);
}
const definition:ScenarioDef={
 name:'animal-town-v4',seed:1984,
 terrain(t){t.disc(22,23,10,1).disc(29,26,7,1).disc(18,18,6,1);t.water(33,29,37,36);t.water(30,27,33,32);t.disc(20,12,5,1).disc(20,12,3,2).disc(20,12,1,3);},
 build:b=>buildHillsHarbor(b),cameras:[{yaw:25,pitch:36,zoom:2.9,target:[23,1,22.5]}],
 about:'Hills & Harbor: nine buildings, dual-brand foreground, hill walks and a waterfront pier.'
};
export default scenario(definition);
export const previousHomesScenario=()=>scenario({...definition,build:b=>buildHillsHarbor(b,false,true)});
export const previousHillsHarborScenario=()=>scenario({...definition,build:b=>buildHillsHarbor(b,true)});
// Construct only for a save migration; a function is not a discovered scenario.
export const legacyAnimalScenario=()=>scenario({...definition,terrain(t){t.disc(22,23,10,1).disc(29,26,7,1).disc(18,18,6,1);t.water(33,29,37,36);t.water(30,27,30,32);},build:b=>buildMap(b,true)});
