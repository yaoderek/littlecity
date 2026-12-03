// Authored local routes complement the town's ground graph; no artificial vertical jump.
import { RUSTLE_LAYOUT as R, WORK_VENUES, STORE_FRONT, WHIZWAVE_SERVICE, venueHeading, VENUE_SITES, venuePoint } from '@/core/animal-layout';
export interface Point3{x:number;y:number;z:number;}
export type RoofPhase='ascending'|'seated'|'descending'|'done';
export interface RoofVisit{phase:RoofPhase;index:number;elapsed:number;position:Point3;route:Point3[];completed:boolean;dwell?:number;face?:number;}
export const RUSTLE_DECK=.8+1.10+.085;
const FLOOR=.85,STAIR_X=VENUE_SITES[7].x+1.8,STAIR_START=VENUE_SITES[7].z+.29,STAIR_RUN=1.35,STEPS=12;
export function createRoofVisit(start:Point3):RoofVisit{
 const route:Point3[]=[{...start},{...venuePoint(7,1.36,-.5),y:start.y},{...venuePoint(7,1.36,.12),y:FLOOR},{x:STAIR_X,y:FLOOR,z:VENUE_SITES[7].z+.20}];
 for(let i=0;i<STEPS;i++)route.push({x:STAIR_X,y:FLOOR+(RUSTLE_DECK-FLOOR)*(i+1)/STEPS,z:STAIR_START+(i+.5)*STAIR_RUN/STEPS});
 route.push({x:STAIR_X,y:RUSTLE_DECK,z:VENUE_SITES[7].z+1.81},{...venuePoint(7,.97,1.81),y:RUSTLE_DECK},{...venuePoint(7,.97,1.52),y:RUSTLE_DECK});
 return {phase:'ascending',index:1,elapsed:0,position:{...start},route,completed:false};
}
export function stepRoof(v:RoofVisit,dt:number,day:boolean,speed=.6):{moving:boolean;heading?:number;distance:number}{
 let remaining=Math.max(0,dt),distance=0,heading:number|undefined;
 if(v.phase==='done')return {moving:false,distance};
 if(v.phase==='ascending'&&!day){v.phase='descending';v.index=Math.max(0,v.index-1);}
 if(v.phase==='seated'){
   v.elapsed+=remaining;
   if(day&&v.elapsed<(v.dwell??10))return {moving:false,heading:v.face??-Math.PI/2,distance};
   v.completed=v.elapsed>=(v.dwell??10);v.phase='descending';v.index=v.route.length-2;remaining=0;
 }
 for(let guard=0;guard<40&&remaining>1e-8;guard++){
   const target=v.route[v.index];if(!target){v.phase='done';break;}
   const dx=target.x-v.position.x,dy=target.y-v.position.y,dz=target.z-v.position.z,d=Math.hypot(dx,dy,dz);
   if(d>1e-7){
     const pace=Math.max(.15,speed)*(Math.abs(dy)>.02?.70:1),travel=Math.min(d,pace*remaining),t=travel/d;
     v.position={x:v.position.x+dx*t,y:v.position.y+dy*t,z:v.position.z+dz*t};remaining-=travel/pace;distance+=travel;
     if(Math.hypot(dx,dz)>1e-7)heading=Math.atan2(dx,dz);
     if(travel<d-1e-7)break;
   }
   v.position={...target};
   if(v.phase==='ascending'){if(++v.index>=v.route.length){v.phase='seated';v.elapsed=0;break;}}
   else if(--v.index<0){v.phase='done';break;}
 }
 return {moving:distance>0,heading,distance};
}
export const DRONE_HOME:Point3={...venuePoint(9,1.47,.5),y:.8+1.12+.095+.026};
export type FlightPhase='ready'|'takeoff'|'patrol'|'return'|'landing'|'charging';
export interface DroneSnapshot extends Point3{phase:FlightPhase;heading:number;battery:number;trips:number;visible:boolean;progress:number;}
const HEIGHT=4.15;
const flight:Point3[]=[{...DRONE_HOME,y:HEIGHT},{x:22.8,y:HEIGHT,z:20.9},{x:25.2,y:HEIGHT,z:23.5},{x:28.5,y:HEIGHT,z:26.5},{x:24.2,y:HEIGHT,z:27.2},{...venuePoint(7,1.5,-1.5),y:HEIGHT},{...DRONE_HOME,y:HEIGHT},{...DRONE_HOME}];
export function createDrone(){
 let phase:FlightPhase='ready',position={...DRONE_HOME},heading=0,battery=100,trips=0,index=0,visible=false,open=false,rest=0;
 function dispatch(){if(!visible||!open||phase!=='ready'||battery<95)return false;phase='takeoff';index=0;rest=0;return true;}
 function step(dt:number,present:boolean,day:boolean,enabled:boolean){
   open=day;visible=present;
   if(!present){position={...DRONE_HOME};phase='ready';battery=100;rest=0;index=0;return;}
   const t=Math.max(0,dt);
   if(phase==='charging'){battery=Math.min(100,battery+t*8);if(battery>=100){phase='ready';rest=0;}return;}
   if(phase==='ready'){if(day&&enabled){rest+=t;if(rest>=35)dispatch();}return;}
   let left=t;
   for(let guard=0;guard<12&&left>1e-8;guard++){
     const target=flight[index];if(!target)break;
     phase=index===0?'takeoff':index===flight.length-1?'landing':index>=5?'return':'patrol';
     const dx=target.x-position.x,dy=target.y-position.y,dz=target.z-position.z,d=Math.hypot(dx,dy,dz);
     const speed=index===0||index===flight.length-1?.85:1.65;
     const travel=Math.min(d,speed*left);
     if(d>1e-8){position={x:position.x+dx*travel/d,y:position.y+dy*travel/d,z:position.z+dz*travel/d};left-=travel/speed;battery=Math.max(0,battery-travel/speed*1.6);if(Math.hypot(dx,dz)>.001)heading=Math.atan2(dx,dz);}
     if(travel<d-1e-8)break;
     position={...target};index++;
     if(index>=flight.length){position={...DRONE_HOME};phase='charging';trips++;break;}
   }
 }
 function restore(raw:unknown){if(!raw||typeof raw!=='object')return;const d=raw as Partial<DroneSnapshot>;const number=(v:unknown,max=1000000)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;trips=number(d.trips);phase='ready';position={...DRONE_HOME};battery=100;index=0;rest=0;}
 return {restore,step,dispatch,snapshot():DroneSnapshot{return {...position,heading,battery,trips,visible,phase,progress:phase==='ready'||phase==='charging'?0:index/flight.length};}};
}

// Coordinates share the authored landmark footprints. Ground graph remains the
// owner of the approach/return cell; the local route owns the interior/stairs.
export type VenueStyle=7|8|9|10;
export type LocalPurpose='work'|'relax'|'exhibit'|'pickup';
export interface LocalVisit extends RoofVisit{style:VenueStyle;purpose:LocalPurpose;toy?:'bear'|'rustle'|'whizwave';}
export const deckOf=(style:VenueStyle)=>.8+(style===7?1.10+.085:style===8?.99+.03:style===9?1.12+.095:1.08+.03);
// Only the narrow shared door approach is serialized, not the whole shop visit.
export function usesRustleDoor(v:LocalVisit):boolean{return v.style===7&&(v.purpose==='work'||v.purpose==='pickup')&&(v.phase==='ascending'&&v.index<=3||v.phase==='descending'&&v.index<=3);}
export function rustleDoorOwner<T extends {id:string;localVisit?:LocalVisit}>(people:readonly T[],previous?:string):string|undefined{
 const candidates=people.filter(p=>p.localVisit&&usesRustleDoor(p.localVisit));
 if(candidates.some(p=>p.id===previous))return previous;
 return candidates.sort((a,b)=>Math.hypot(a.localVisit!.position.x-R.entry.x,a.localVisit!.position.z-R.entry.z)-Math.hypot(b.localVisit!.position.x-R.entry.x,b.localVisit!.position.z-R.entry.z)||a.id.localeCompare(b.id))[0]?.id;
}
export const workPoint=(style:VenueStyle):Point3=>style===7?{...R.barista}:{...WORK_VENUES[style].work};
const footprint=(style:VenueStyle)=>VENUE_SITES[style];
export function createLocalVisit(style:VenueStyle,purpose:LocalPurpose,start:Point3,toy?:LocalVisit['toy']):LocalVisit{
 const {x,z}=footprint(style),route:Point3[]=[{...start}];
 let dwell=purpose==='work'?55:purpose==='relax'?12:3,face=Math.PI;
 if(purpose==='pickup'){
   route.push({...R.approach,y:start.y},{...R.inside},{...R.guestEntry},{...R.pickup});dwell=Infinity;face=venueHeading(R.pickup,R.barista);
 }else if(purpose==='work'){
   if(style===7){route.push({...R.approach,y:start.y},{...R.inside},{...R.staffEntry},workPoint(style));face=venueHeading(R.barista,R.pickup);}
   else{const w=WORK_VENUES[style];route.push({x:x+STORE_FRONT.entryX,y:start.y,z:z+1.31},{x:x+STORE_FRONT.entryX,y:R.floor,z:z+.85});if(style===8){route.push({x:WHIZWAVE_SERVICE.sideX,y:R.floor,z:z+.85},{x:WHIZWAVE_SERVICE.sideX,y:R.floor,z:w.work.z});}route.push(workPoint(style));face=venueHeading(w.work,w.target);}
 }else{
   // Exterior north-wall stairs, rising west to east. The last tread
   // meets the deck via an opening in the railing.
   const deck=deckOf(style),steps=12;
   route.push({x:x-.20,y:start.y,z:z+1.25},{x:x-.20,y:.8,z:z-.18},{x:x+.09,y:.8,z:z-.18});
   for(let i=0;i<steps;i++)route.push({x:x+.10+(i+.5)*1.78/steps,y:.8+(deck-.8)*(i+1)/steps,z:z-.18});
   route.push({x:x+1.92,y:deck,z:z-.18},{x:x+1.82,y:deck,z:z+.15});
   if(purpose==='relax'){route.push({x:x+1.12,y:deck,z:z+.15},{x:x+1.12,y:deck,z:z+.50},{x:x+.80,y:deck,z:z+.50});face=-Math.PI/2;}
   else{route.push({x:x+1.02,y:deck,z:z+.15},{x:x+.53,y:deck,z:z+.15});face=Math.PI/2;}
 }
 return {style,purpose,toy,route,phase:'ascending',index:1,elapsed:0,position:{...start},completed:false,dwell,face};
}
