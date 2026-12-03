import {RESIDENTS,type Resident,type SocialEvent,type SocialSnapshot,type MeetingSite,MEETING_SITES} from './social';
export type Activity='rest'|'work'|'walk'|'social'|'leisure';
export type LifeEvent=SocialEvent|'creation'|'research'|'photo'|'relax'|'civic';
export interface PersonalMemory {kind:LifeEvent;detail:string;seconds:number;friend?:Resident;site?:MeetingSite;}
export interface Mind {energy:number;joy:number;connection:number;inspiration:number;activity:Activity;memories:PersonalMemory[];places:Partial<Record<MeetingSite,number>>;}
export interface MindSnapshot extends Mind {label:string;need:'休息'|'交流'|'创作'|'放松'|'日常';}
const initial:Record<Resident,number[]>={Milo:[82,74,68,65],Nini:[88,70,62,85],Kiki:[90,82,75,68],Pip:[80,77,65,89],Lumi:[84,75,58,83],Momo:[86,76,72,60],Coco:[80,72,80,84],Ollie:[91,78,62,67]};
const clamp=(n:number)=>Math.max(0,Math.min(100,n));
const validNumber=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const events:LifeEvent[]=['chat','coffee','outing','visit','cooperate','gift','creation','research','photo','relax','civic'];
const effect:Record<LifeEvent,readonly [number,number,number,number]>={chat:[0,2,5,1],coffee:[8,5,5,2],outing:[-3,10,12,8],visit:[0,5,12,3],cooperate:[-2,7,8,9],gift:[0,12,15,5],creation:[-4,10,0,12],research:[-4,9,0,12],photo:[0,6,0,8],relax:[12,8,0,3],civic:[3,5,0,4]};
export function createMinds(){
 const minds=new Map<Resident,Mind>();
 for(const name of RESIDENTS){const [energy,joy,connection,inspiration]=initial[name];minds.set(name,{energy:energy!,joy:joy!,connection:connection!,inspiration:inspiration!,activity:'rest',memories:[],places:{}});}
 function tick(name:Resident,dt:number,activity:Activity){
   const m=minds.get(name);if(!m||!validNumber(dt)||dt<0)return;
   const rate=activity==='rest'?[.85,.10,-.035,.08]:activity==='work'?[-.24,-.015,-.08,-.09]:activity==='walk'?[-.12,.005,-.045,.04]:activity==='social'?[-.045,.10,.30,.06]:[.18,.08,-.025,.08];
   m.activity=activity;m.energy=clamp(m.energy+dt*rate[0]!);m.joy=clamp(m.joy+dt*rate[1]!);m.connection=clamp(m.connection+dt*rate[2]!);m.inspiration=clamp(m.inspiration+dt*rate[3]!);
 }
 function record(name:Resident,kind:LifeEvent,detail:string,seconds:number,friend?:Resident,site?:MeetingSite){
   const m=minds.get(name);if(!m||!events.includes(kind)||!validNumber(seconds))return false;
   const [e,j,c,i]=effect[kind];m.energy=clamp(m.energy+e);m.joy=clamp(m.joy+j);m.connection=clamp(m.connection+c);m.inspiration=clamp(m.inspiration+i);
   m.memories.unshift({kind,detail:detail.slice(0,160),seconds,friend,site});if(m.memories.length>32)m.memories.pop();
   if(site&&Object.hasOwn(MEETING_SITES,site))m.places[site]=Math.min(100,(m.places[site]??0)+1);
   return true;
 }
 function snapshot(name:Resident):MindSnapshot{
   const m=minds.get(name)!;
   const need=m.energy<35?'休息':m.connection<45?'交流':m.inspiration<35?'创作':m.joy<45?'放松':'日常';
   const label=need==='休息'?'疲惫':need==='交流'?'想念朋友':need==='放松'?'有些低落':m.inspiration>=78?'灵感充沛':m.joy>=80?'心情愉快':'平静';
   return {...m,label,need,memories:m.memories.map(v=>({...v})),places:{...m.places}};
 }
 function restore(data:unknown){
   if(!data||typeof data!=='object')return;
   for(const name of RESIDENTS){const raw=(data as Partial<Record<Resident,Partial<Mind>>>)[name],m=minds.get(name)!;if(!raw||typeof raw!=='object')continue;
     for(const k of ['energy','joy','connection','inspiration'] as const)if(validNumber(raw[k]))m[k]=clamp(raw[k]!);
     if(Array.isArray(raw.memories))m.memories=raw.memories.filter(v=>v&&events.includes(v.kind)&&typeof v.detail==='string'&&validNumber(v.seconds)&&(!v.friend||RESIDENTS.includes(v.friend))&&(!v.site||Object.hasOwn(MEETING_SITES,v.site))).slice(0,32).map(v=>({...v,detail:v.detail.slice(0,160)}));
     if(raw.places&&typeof raw.places==='object')for(const site of Object.keys(MEETING_SITES) as MeetingSite[]){const v=raw.places[site];if(validNumber(v))m.places[site]=clamp(Math.floor(v));}
   }
 }
 return {tick,record,snapshot,restore,metrics(name:Resident){const m=minds.get(name)!;return {energy:m.energy,joy:m.joy,connection:m.connection,inspiration:m.inspiration};},all(){return Object.fromEntries(RESIDENTS.map(n=>[n,snapshot(n)])) as Record<Resident,MindSnapshot>;}};
}
// Only completed personal/social history is stored. In-flight work and money
// are deliberately excluded until the unified world save is implemented.
const SAVE_KEY='animal-town-v53:resident-memory:v1';
export function loadResidentMemory():{minds:unknown;social:unknown;journal?:unknown}|null{try{const raw=globalThis.localStorage?.getItem(SAVE_KEY);if(!raw)return null;const v=JSON.parse(raw);return v?.version===1?v:null;}catch{return null;}}
export function saveResidentMemory(minds:Record<Resident,MindSnapshot>,social:SocialSnapshot,journal?:unknown):boolean{try{if(!globalThis.localStorage)return false;globalThis.localStorage.setItem(SAVE_KEY,JSON.stringify({version:1,minds,social,journal}));return true;}catch{return false;}}
