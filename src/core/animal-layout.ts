// V5.3 venue registry: existing footprint geometry, new world placement.
export const VENUE_SITES={
 7:{x:18,z:25,w:2,d:2,name:'Rustle'},
 8:{x:26,z:25,w:2,d:1,name:'Whizwave'},
 9:{x:26,z:20,w:2,d:1,name:'AI Lab'},
 10:{x:23,z:19,w:2,d:1,name:'Studio'},
} as const;
export type VenueId=keyof typeof VENUE_SITES;
// Exact authored footprint: never suppress decorations on unrelated houses.
export function isBrandVenue(seed:number,style:number,cells:readonly {x:number;z:number}[]):boolean{
 if(seed!==1984||(style!==7&&style!==8))return false;
 const v=VENUE_SITES[style];return cells.length===v.w*v.d&&new Set(cells.map(p=>`${p.x},${p.z}`)).size===cells.length&&cells.every(p=>p.x>=v.x&&p.x<v.x+v.w&&p.z>=v.z&&p.z<v.z+v.d);
}
export function venuePoint(style:VenueId,x:number,z:number){const site=VENUE_SITES[style];return {x:site.x+x,z:site.z+z};}
export function venueCells(style:VenueId){const v=VENUE_SITES[style];return Array.from({length:v.w*v.d},(_,i)=>[v.x+i%v.w,v.z+Math.floor(i/v.w)] as const);}
export const HILL={x:20,z:12,foot:{x:20.5,z:17.5,level:1},summit:{x:20.5,z:12.5,level:3}} as const;
export const HARBOR={shore:{x:29.5,z:27.5,level:1},tip:{x:32.5,z:27.5,level:1},cells:[[30,27],[31,27],[32,27],[32,28],[32,29]]} as const;
export const FERRY={x:31.48,z:29.45,length:2.20,beam:.92,boarding:{x:32.5,z:29.5},yaw:Math.PI,capacity:4} as const;
export const WHIZWAVE_SPORT={x:23,z:29,w:4,d:3,entry:{x:24.5,z:28.5},brand:'Whizwave Outdoor Club',host:{x:24.5,z:30.5},guest:{x:25.5,z:30.5}} as const;
export const SUPPLY_STOP={...venuePoint(7,3.5,-.5),level:1} as const;
export const VISITOR_STOPS={dock:FERRY.boarding,outdoor:{x:25.5,z:26.5},sport:WHIZWAVE_SPORT.entry,cafe:{x:21.5,z:24.5},square:{x:24.5,z:24.5}} as const;
export const CAFE_STOPS={counter:venuePoint(7,.5,-.5),order:venuePoint(7,1.5,-.5),seat:venuePoint(7,2.5,-.5)} as const;
export type VenuePoint={x:number;y:number;z:number};
export const RUSTLE_LAYOUT={
 floor:.85, entry:{x:VENUE_SITES[7].x+1.25,z:VENUE_SITES[7].z+0.035}, approach:{x:VENUE_SITES[7].x+1.25,z:VENUE_SITES[7].z+-0.5},
 inside:{x:VENUE_SITES[7].x+1.25,y:.85,z:VENUE_SITES[7].z+0.13},staffEntry:{x:VENUE_SITES[7].x+0.82,y:.85,z:VENUE_SITES[7].z+0.13},guestEntry:{x:VENUE_SITES[7].x+1.42,y:.85,z:VENUE_SITES[7].z+0.13},barista:{x:VENUE_SITES[7].x+0.82,y:.85,z:VENUE_SITES[7].z+0.72},pickup:{x:VENUE_SITES[7].x+1.42,y:.85,z:VENUE_SITES[7].z+0.72},
 counter:{x:VENUE_SITES[7].x+1.12,y:1.20,z:VENUE_SITES[7].z+0.76,width:.24,depth:1.08},display:{x:VENUE_SITES[7].x+0.2,y:1.20,z:VENUE_SITES[7].z+0.6},
 indoorMachine:{x:VENUE_SITES[7].x+1.12,y:1.20,z:VENUE_SITES[7].z+0.46},outdoorMachine:{x:VENUE_SITES[7].x+0.9,y:1.20,z:VENUE_SITES[7].z+-0.62},
 indoorScale:{x:.90,y:.68,z:.90},outdoorScale:{x:.88,y:.60,z:.85},
 indoorExtract:{x:VENUE_SITES[7].x+1.012,y:1.2748,z:VENUE_SITES[7].z+0.46},indoorSteam:{x:VENUE_SITES[7].x+1.012,y:1.251,z:VENUE_SITES[7].z+0.595},outdoorExtract:{x:VENUE_SITES[7].x+0.8208,y:1.269,z:VENUE_SITES[7].z+-0.6965},
 outdoorSteam:{x:VENUE_SITES[7].x+0.8296,y:1.251,z:VENUE_SITES[7].z+-0.4789},maxHandoffDistance:.62,
} as const;
// Authored 2×1 storefronts. X offsets are relative to the west wall.
export type WorkVenue=8|9|10;
export const STORE_FRONT={left:.33,right:1.67,fixtureMaxWidth:.62,entryX:1,entryHalfWidth:.33,worktop:.40,staffClearance:.14} as const;
export const WORK_VENUES={
 8:{origin:venuePoint(8,0,0),work:{...venuePoint(8,.85,.22),y:.85},target:{...venuePoint(8,.85,.56),y:1.20}},
 9:{origin:venuePoint(9,0,0),work:{...venuePoint(9,.52,.78),y:.85},target:{...venuePoint(9,.52,.30),y:1.22}},
 10:{origin:venuePoint(10,0,0),work:{...venuePoint(10,.44,.78),y:.85},target:{...venuePoint(10,.44,.30),y:1.215}},
} as const;
export const WHIZWAVE_SERVICE={...venuePoint(8,.85,.56),sideX:VENUE_SITES[8].x+1.32,guest:{...venuePoint(8,.85,.90),y:.85}} as const;
export const STUDIO_DISPLAY={...venuePoint(10,1.67,1.07),y:1.203,spacing:.18,scale:.78} as const;
export const STUDIO_PROTOTYPE=WORK_VENUES[10].target;
export const LAB_DOCK=venuePoint(9,.5,1.5);
// East side of Rustle, outside the customer queue, terrace and stair entrance.
export const RUSTLE_ROBOT_STOP=venuePoint(7,2.5,1.5);
export const ROBOT_LAYOUT={home:LAB_DOCK,destination:RUSTLE_ROBOT_STOP,keepClear:[CAFE_STOPS.counter,CAFE_STOPS.order,CAFE_STOPS.seat,venuePoint(9,1.5,1.5)]} as const;
// Keep stationary activities off the centre of the waterfront walking lane.
// The campsite's north apron is accessible from the existing two path cells.
export const CAMP_LAYOUT={
 host:{x:28.5,z:27.84},guest:{x:29.5,z:27.84},
 table:{x:29,z:28.65},tents:[{x:28.5,z:29.5},{x:29.5,z:29.5}],
 photo:{x:27.5,z:27.84},waterfrontMeeting:[{x:26.5,z:27.20},{x:27.5,z:27.20},{x:28.5,z:27.20}],
} as const;
export const PUBLIC_LAYOUT={
 marketStalls:[{x:18,z:29},{x:18,z:30}],
 marketWalk:[{x:19,z:29},{x:19,z:30}],
 clearPaths:[{x:16,z:24},{x:15,z:21},{x:16,z:21},{x:18,z:24},{x:22,z:22},{x:23,z:22}],
} as const;
// Focus mode only cuts the building containing the selected resident.
export function followCutaway(p:VenuePoint,blocked:readonly number[]=[]):number{
 if(p.y<.79||p.y>1.05)return 0;
 const venues=([7,8,9,10] as const).map(style=>{const v=VENUE_SITES[style];return [style,v.x,v.z,v.w,v.d] as const;});
 return venues.find(([style,x,z,w,d])=>!blocked.includes(style)&&p.x>x+.04&&p.x<x+w-.04&&p.z>z+.04&&p.z<z+d-.04)?.[0]??0;
}
// Limit compact shop dressing to authored civic/retail sites, not base-game towns.
export const isAnimalRetailSite=(seed:number,x:number,z:number)=>seed===1984&&[
 [17,23],[17,24],[18,25],[19,24],[25,19],[23,29],[24,29],[20,29],[21,31],[22,31],[14,23],[24,17],
].some(([a,b])=>x===a&&z===b);
// Equipment-side interaction targets; hand anchors, not mesh centres.
export const BREW_CONTACTS={
 grind:{x:VENUE_SITES[7].x+1,y:1.275,z:VENUE_SITES[7].z+0.29},tamp:{x:VENUE_SITES[7].x+1,y:1.25,z:VENUE_SITES[7].z+0.46},
 extract:{x:VENUE_SITES[7].x+1,y:1.29,z:VENUE_SITES[7].z+0.46},water:{x:VENUE_SITES[7].x+1,y:1.26,z:VENUE_SITES[7].z+0.55},
 steam:{x:VENUE_SITES[7].x+1,y:1.28,z:VENUE_SITES[7].z+0.595},pour:{x:VENUE_SITES[7].x+1.01,y:1.26,z:VENUE_SITES[7].z+0.72},
 handoff:{x:VENUE_SITES[7].x+1.08,y:1.255,z:VENUE_SITES[7].z+0.72},clean:{x:VENUE_SITES[7].x+1,y:1.215,z:VENUE_SITES[7].z+0.8},
} as const;
export const PICKUP_TRAY={x:VENUE_SITES[7].x+1.12,y:1.208,z:VENUE_SITES[7].z+0.72} as const;
export const PICKUP_GRIP={x:VENUE_SITES[7].x+1.22,y:1.255,z:VENUE_SITES[7].z+0.72} as const;
// Smooth transition: the producer owns the cup until the settled sale.
export function pickupCupBlend(progress:number):number{const t=Math.max(0,Math.min(1,progress));return t*t*(3-2*t);}
export const WORK_CONTACTS={8:{...venuePoint(8,.85,.44),y:1.23},9:{...venuePoint(9,.40,.41),y:1.24},10:{...venuePoint(10,.44,.44),y:1.24}} as const;
export const venueHeading=(a:VenuePoint,b:VenuePoint)=>Math.atan2(b.x-a.x,b.z-a.z);
export function canHandoff(a:VenuePoint,b:VenuePoint):boolean{
 return (a.z>=RUSTLE_LAYOUT.entry.z)===(b.z>=RUSTLE_LAYOUT.entry.z)&&Math.abs(a.y-b.y)<.12&&Math.hypot(a.x-b.x,a.z-b.z)<=RUSTLE_LAYOUT.maxHandoffDistance;
}
