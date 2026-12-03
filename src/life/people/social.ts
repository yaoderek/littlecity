// Relationship changes are based on simulation events, not a random timer.
import { CAMP_LAYOUT,venuePoint } from '@/core/animal-layout';
export const RESIDENTS=['Milo','Nini','Kiki','Pip','Lumi','Momo','Coco','Ollie'] as const;
export type Resident=typeof RESIDENTS[number];
export type SocialEvent='chat'|'coffee'|'outing'|'visit'|'cooperate'|'gift';
export const PERSONALITY:Record<Resident,string>={Milo:'温和 · 善于倾听',Nini:'好奇 · 专注',Kiki:'开朗 · 热爱自然',Pip:'活泼 · 富有创意',Lumi:'细腻 · 善于观察',Momo:'温和 · 务实',Coco:'耐心 · 爱阅读',Ollie:'沉稳 · 喜爱水边'};
export interface Bond {a:Resident;b:Resident;affinity:number;interactions:number;last?:SocialEvent;}
export interface SocialMemory {a:Resident;b:Resident;kind:SocialEvent;seconds:number;topic?:string;site?:MeetingSite;}
export interface SocialSnapshot {bonds:Bond[];memories:SocialMemory[];}
const delta:Record<SocialEvent,number>={chat:2,coffee:3,outing:6,visit:4,cooperate:5,gift:7};
export function residentOf(id:string):Resident|undefined{
 const n=id.startsWith('animal-town:')?id.slice(12):'';
 return (RESIDENTS as readonly string[]).includes(n)?n as Resident:undefined;
}
export function createSocial(onRecord?:(memory:SocialMemory)=>void){
 const bonds=new Map<string,Bond>(),memories:SocialMemory[]=[],session:SocialMemory[]=[];
 for(let i=0;i<RESIDENTS.length;i++)for(let j=i+1;j<RESIDENTS.length;j++){const a=RESIDENTS[i]!,b=RESIDENTS[j]!;bonds.set([a,b].sort().join('|'),{a,b,affinity:20,interactions:0});}
 function record(a:Resident,b:Resident,kind:SocialEvent,seconds:number,topic?:string,site?:MeetingSite):boolean{
   if(a===b||!Number.isFinite(seconds))return false;
   const bond=bonds.get([a,b].sort().join('|'));if(!bond)return false;
   // Guard against duplicate notification of the same simulation event.
   if(session.some(m=>m.kind===kind&&((m.a===a&&m.b===b)||(m.a===b&&m.b===a))&&Math.abs(m.seconds-seconds)<.1))return false;
   bond.affinity=Math.min(100,bond.affinity+delta[kind]);bond.interactions++;bond.last=kind;
   const event={a,b,kind,seconds,topic,site};memories.unshift(event);session.unshift(event);if(memories.length>40)memories.pop();if(session.length>40)session.pop();onRecord?.({...event});return true;
 }
 return {record,restore(data:unknown){if(!data||typeof data!=='object')return;const raw=data as Partial<SocialSnapshot>;if(Array.isArray(raw.bonds))for(const v of raw.bonds){if(!v||!RESIDENTS.includes(v.a)||!RESIDENTS.includes(v.b)||v.a===v.b)continue;const b=bonds.get([v.a,v.b].sort().join('|'));if(!b||!Number.isFinite(v.affinity)||!Number.isFinite(v.interactions))continue;b.affinity=Math.max(0,Math.min(100,v.affinity));b.interactions=Math.max(0,Math.floor(v.interactions));b.last=v.last&&Object.hasOwn(delta,v.last)?v.last:undefined;}if(Array.isArray(raw.memories)){memories.length=0;for(const v of raw.memories.slice(0,40)){if(!v||!RESIDENTS.includes(v.a)||!RESIDENTS.includes(v.b)||v.a===v.b||!Object.hasOwn(delta,v.kind)||!Number.isFinite(v.seconds))continue;memories.push({a:v.a,b:v.b,kind:v.kind,seconds:v.seconds,topic:typeof v.topic==='string'?v.topic.slice(0,160):undefined,site:v.site&&Object.hasOwn(MEETING_SITES,v.site)?v.site:undefined});}}},snapshot():SocialSnapshot{return {bonds:[...bonds.values()].map(b=>({...b})),memories:memories.map(m=>({...m}))};}};
}

// One shared rendezvous: real ground destinations, two or three participants.
export const MEETING_SITES={
 plaza:{label:'中央广场',spots:[{x:24.5,z:23.5},{x:25.5,z:23.5},{x:25.5,z:24.5}]},
 rustle:{label:'Rustle 咖啡馆外街角',spots:[venuePoint(7,2.5,-1.5),venuePoint(7,3.5,-1.5)]},
 lab:{label:'AI Lab 外步道',spots:[venuePoint(9,2.5,1.5),venuePoint(9,2.5,2.5)]},
 outdoor:{label:'Whizwave 营地入口',spots:[{x:25.5,z:26.5},{x:26.5,z:27.5}]},
 studio:{label:'Studio 展厅外',spots:[{x:24.5,z:20.5},{x:25.5,z:20.5}]},
 waterfront:{label:'滨水散步道',spots:CAMP_LAYOUT.waterfrontMeeting}
} as const;
export type MeetingSite=keyof typeof MEETING_SITES;
export const MEETING_SPOTS=MEETING_SITES.plaza.spots;
export type MeetingPhase='approach'|'greeting'|'conversation'|'farewell';
export interface Meeting {a:Resident;b:Resident;members:Resident[];site:MeetingSite;evening:boolean;phase:MeetingPhase;elapsed:number;age:number;topic:string;lines:readonly string[];speakers:readonly Resident[];speaker:Resident;line:string;}
export interface MeetingPlan {members:Resident[];site:MeetingSite;evening:boolean;}
const TOPICS:Record<Resident,readonly [string,string,string]>={
 Milo:['咖啡与日常','今天的咖啡香很不错。','下次一起试试新配方吧。'],
 Nini:['小镇的新发明','我最近在研究一个小装置。','希望它能帮上大家的忙。'],
 Kiki:['户外散步','水边的风今天很舒服。','下次一起出去走走吧。'],
 Pip:['创意与潮玩','今天又想到一个新作品。','想听听你的意见。'],
 Lumi:['小镇的光影','今天的光线特别温柔。','有机会一起拍张照片吧。'],
 Momo:['新鲜食材','今天的杂货已经整理好了。','下次试试新的食谱吧。'],
 Coco:['社区生活','社区中心有新的书和公告。','欢迎有空来坐坐。'],
 Ollie:['码头与天气','今天水面很平静。','下次一起去码头散步吧。']
};
const REPLIES:Record<Resident,string>={Milo:'好呀，慢慢来。',Nini:'听起来很有意思！',Kiki:'说定了，真期待！',Pip:'我已经有新灵感了！',Lumi:'我会记住这个时刻。',Momo:'我给你留一点好食材。',Coco:'我把这个点子记下来。',Ollie:'水边见，慢慢走。'};
const SITE_TOPICS:Partial<Record<MeetingSite,readonly [string,string,string]>>={
 rustle:['咖啡馆的新菜单','想想下次要试哪种咖啡。','改天再来坐坐。'],
 lab:['实验室的创意','小镇的新工具可以帮助哪些居民呢？','下次再交流新点子。'],
 outdoor:['下一次露营','下次去水边走走，带点轻便装备。','说好了，有空一起去。'],
 studio:['潮玩展览','最近的展品给了我不少灵感。','期待下一件新作品。'],
 waterfront:['滨水散步','这里的风让人觉得很放松。','有空再来散步吧。']
};
export function createMeetings(){
 let active:Meeting|null=null,clock=0,cooldown=8,cursor=0,completed=0;
 const pairLast=new Map<string,number>();
 const pair=(a:Resident,b:Resident)=>[a,b].sort().join('|');
 function pairs(members:readonly Resident[]){return members.flatMap((a,i)=>members.slice(i+1).map(b=>({a,b})));}
 function start(a:Resident,b:Resident,site:MeetingSite='plaza',third?:Resident,evening=false):boolean{
   const members=third?[a,b,third]:[a,b];
   if(active||!Object.hasOwn(MEETING_SITES,site)||members.length>MEETING_SITES[site].spots.length||new Set(members).size!==members.length||members.some(n=>!RESIDENTS.includes(n))||pairs(members).some(p=>clock-(pairLast.get(pair(p.a,p.b))??-Infinity)<45))return false;
   const [topic,opening,ending]=evening?['暮色小聚','今天辛苦了，看看小镇的灯光吧。','早点回家，明天见。']:SITE_TOPICS[site]??TOPICS[a];
   const lines=members.map((n,i)=>'你好，'+members[(i+1)%members.length]+'！');
   const speakers=[...members];lines.push(opening);speakers.push(a);
   for(const n of members.slice(1)){lines.push(REPLIES[n]);speakers.push(n);}
   lines.push(ending,'回头见！');speakers.push(a,b);
   active={a,b,members,site,evening,phase:'approach',elapsed:0,age:0,topic,lines,speakers,speaker:a,line:''};return true;
 }
 function finish(success:boolean){
   const m=active;if(!m)return null;
   for(const p of pairs(m.members))pairLast.set(pair(p.a,p.b),clock);
   active=null;cooldown=success?18:8;
   if(success){completed++;return {a:m.a,b:m.b,members:[...m.members],site:m.site,evening:m.evening,topic:m.topic,pairs:pairs(m.members)};}return null;
 }
 function step(dt:number,open:boolean,eligible:readonly Resident[],arrived:(name:Resident,slot:number)=>boolean,valid:(name:Resident)=>boolean,plan?:(members:Resident[])=>MeetingPlan|null,priority?:(members:Resident[])=>number){
   if(!Number.isFinite(dt)||dt<0)return null;clock+=dt;
   if(!active){cooldown=Math.max(0,cooldown-dt);if(open&&cooldown===0){
     const choices=RESIDENTS.filter(r=>eligible.includes(r));
     if(priority&&choices.length>=2){const candidates:Resident[][]=[];for(let i=0;i<choices.length;i++)for(let j=i+1;j<choices.length;j++){const a=choices[i]!,b=choices[j]!,c=choices.find(n=>n!==a&&n!==b);if(c&&completed%3===2)candidates.push([a,b,c]);candidates.push([a,b]);}candidates.sort((a,b)=>priority(b)-priority(a));for(const group of candidates){const proposed=plan?plan(group):{members:group,site:'plaza' as const,evening:false};if(!proposed)continue;const [a,b,c]=proposed.members;if(a&&b&&start(a,b,proposed.site,c,proposed.evening))return null;}return null;}
     for(let i=0;i<choices.length&&!active;i++)for(let j=1;j<choices.length&&!active;j++){
       const a=choices[(cursor+i)%choices.length]!,b=choices[(cursor+i+j)%choices.length]!;
       const c=choices.find(n=>n!==a&&n!==b);
       const groups:Resident[][]=c&&completed%3===2?[[a,b,c],[a,b]]:[[a,b]];
       for(const group of groups){
         const proposed=plan?plan(group):{members:group,site:'plaza' as const,evening:false};
         if(!proposed)continue;const [first,second,third]=proposed.members;
         if(first&&second&&start(first,second,proposed.site,third,proposed.evening)){cursor=(cursor+i+1)%RESIDENTS.length;break;}
       }
     }
   }return null;}
   const m=active;m.age+=dt;
   if(!open||m.members.some(n=>!valid(n))||m.age>75)return finish(false);
   if(!m.members.every((n,i)=>arrived(n,i))){if(m.phase!=='approach')return finish(false);return null;}
   m.elapsed+=dt;const t=m.elapsed,duration=m.lines.length*2;
   m.phase=t<m.members.length*2?'greeting':t<duration-4?'conversation':'farewell';
   const i=Math.min(m.lines.length-1,Math.floor(t/2));m.speaker=m.speakers[i]!;m.line=m.lines[i]!;
   if(t>=duration)return finish(true);return null;
 }
 return {step,start,cancel(){finish(false);},snapshot(){return {active:active?{...active,members:[...active.members],lines:[...active.lines],speakers:[...active.speakers]}:null,completed};},slot(name:Resident){return active?.members.indexOf(name)??-1;}};
}
