// Event-sourced journal: no invented encounters, and no calendar days from camera time scrubs.
import {RESIDENTS,MEETING_SITES,type Resident,type MeetingSite} from './social';
export const JOURNAL_KINDS=['chat','coffee','outing','visit','cooperate','gift','creation','research','photo','relax','exhibit','drone','civic'] as const;
export type JournalKind=typeof JOURNAL_KINDS[number];
export const JOURNAL_LABELS:Record<JournalKind,string>={chat:'街头闲聊',coffee:'咖啡时光',outing:'共同露营',visit:'朋友相聚',cooperate:'职业合作',gift:'赠送礼物',creation:'潮玩制作',research:'研发成果',photo:'摄影记录',relax:'休闲时光',exhibit:'天台布展',drone:'空中巡检',civic:'公共建筑到访'};
export type JournalPart='day'|'dusk'|'night'|'dawn';
const PARTS:JournalPart[]=['day','dusk','night','dawn'];
export const PART_LABELS:Record<JournalPart,string>={day:'白天',dusk:'黄昏',night:'深夜',dawn:'清晨'};
export interface JournalEvent {id:number;day:number;kind:JournalKind;members:Resident[];detail:string;seconds:number;part:JournalPart;site?:MeetingSite;}
export interface JournalDay {day:number;total:number;counts:Partial<Record<JournalKind,number>>;events:JournalEvent[];}
export interface JournalSnapshot {day:number;days:JournalDay[];revision:number;}
const MAX_DAYS=30,MAX_EVENTS=48;
const numeric=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const integer=(v:unknown):v is number=>numeric(v)&&Number.isSafeInteger(v)&&v>=0;
const clean=(s:unknown)=>typeof s==='string'?s.slice(0,240):'';
export function createJournal(){
 let day=1,seq=0,revision=0,cycle:number|undefined,part:JournalPart='day';
 const days:JournalDay[]=[{day,total:0,counts:{},events:[]}];
 const sessionKeys=new Map<string,number>();
 function clock(next:number|undefined,p:JournalPart){
   if(PARTS.includes(p))part=p;
   if(!integer(next))return;
   if(cycle===undefined){cycle=next;return;}
   if(next>cycle){day++;days.unshift({day,total:0,counts:{},events:[]});if(days.length>MAX_DAYS)days.pop();revision++;}
   cycle=next;
 }
 function record(kind:JournalKind,members:readonly Resident[],detail:string,seconds:number,site?:MeetingSite){
   if(!JOURNAL_KINDS.includes(kind)||!numeric(seconds)||seconds<0||!members.length||members.some(n=>!RESIDENTS.includes(n)))return false;
   const group=[...new Set(members)],label=clean(detail);
   const k=kind+'|'+group.slice().sort().join('|')+'|'+label;
   const previous=sessionKeys.get(k);if(previous!==undefined&&Math.abs(seconds-previous)<.15)return false;
   sessionKeys.set(k,seconds);if(sessionKeys.size>128)sessionKeys.delete(sessionKeys.keys().next().value!);
   const current=days[0]!;current.total++;current.counts[kind]=(current.counts[kind]??0)+1;
   current.events.unshift({id:++seq,day,kind,members:group,detail:label,seconds,part,site:site&&Object.hasOwn(MEETING_SITES,site)?site:undefined});
   if(current.events.length>MAX_EVENTS)current.events.pop();revision++;return true;
 }
 function snapshot():JournalSnapshot{return {day,revision,days:days.map(d=>({...d,counts:{...d.counts},events:d.events.map(e=>({...e,members:[...e.members]}))}))};}
 function restore(raw:unknown){
   if(!raw||typeof raw!=='object')return;
   const data=raw as Partial<JournalSnapshot>;if(!Array.isArray(data.days))return;
   const loaded:JournalDay[]=[],ids=new Set<number>(),dates=new Set<number>();let maxId=0;
   for(const d of data.days.slice(0,MAX_DAYS)){
     if(!d||!integer(d.day)||d.day<1||dates.has(d.day)||!Array.isArray(d.events))continue;
     const events:JournalEvent[]=[];
     for(const e of d.events.slice(0,MAX_EVENTS)){
       if(!e||!integer(e.id)||e.id<1||ids.has(e.id)||!JOURNAL_KINDS.includes(e.kind)||!numeric(e.seconds)||e.seconds<0||!PARTS.includes(e.part)||!Array.isArray(e.members)||!e.members.length||e.members.some(n=>!RESIDENTS.includes(n)))continue;
       ids.add(e.id);maxId=Math.max(maxId,e.id);events.push({id:e.id,day:d.day,kind:e.kind,members:[...new Set(e.members)],detail:clean(e.detail),seconds:e.seconds,part:e.part,site:e.site&&Object.hasOwn(MEETING_SITES,e.site)?e.site:undefined});
     }
     const counts:JournalDay['counts']={};
     for(const k of JOURNAL_KINDS){const actual=events.filter(e=>e.kind===k).length,v=d.counts?.[k];const n=Math.max(actual,integer(v)?Math.min(v,100000):0);if(n>0)counts[k]=n;}
     dates.add(d.day);loaded.push({day:d.day,total:Object.values(counts).reduce((a,b)=>a+b,0),counts,events:events.sort((a,b)=>b.id-a.id)});
   }
   if(!loaded.length)return;loaded.sort((a,b)=>b.day-a.day);days.splice(0,days.length,...loaded);day=days[0]!.day;seq=maxId;revision++;cycle=undefined;sessionKeys.clear();
 }
 return {clock,record,snapshot,restore,revision:()=>revision};
}
export function summarizeDay(d:JournalDay):string{
 if(!d.total)return '今天还没有值得记录的事件。小镇正继续生活。';
 const counts=JOURNAL_KINDS.filter(k=>(d.counts[k]??0)>0).sort((a,b)=>(d.counts[b]??0)-(d.counts[a]??0)).slice(0,4).map(k=>JOURNAL_LABELS[k]+' '+d.counts[k]+' 次');
 const latest=d.events[0];return '第 '+d.day+' 天记录了 '+d.total+' 件生活事件：'+counts.join('、')+'。'+(latest?' 最近一次是'+PART_LABELS[latest.part]+'，'+latest.members.join('、')+'：'+latest.detail+'。':'');
}
