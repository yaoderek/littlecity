import {MeshBuilder,type MeshData} from '@/gen/mesh';
import {CIVIC_SEAT,civicOccupant,HOME_UNITS,homeRoom,type CivicSite} from '@/core/civic-layout';
// A roof-off ground-floor observation mesh, not a new permanent house style.
export function civicInterior(site:CivicSite):MeshData{
 if(site.kind==='home')return homeInterior(site);
 const b=new MeshBuilder({ink:'civic-'+site.id}),{x,z,w,d}=site,y=.8;
 const box=(c:string,a:number,h:number,k:number,sx:number,sy:number,sz:number)=>{b.setColor(c).setInk(c).box([x+a-sx/2,y+h,z+k-sz/2],[x+a+sx/2,y+h+sy,z+k+sz/2]);};
 const timber='#aa8e70',cream='#ead9b9',accent='#8aa49a',dark='#586c68';
 box('#dfccaa',w/2,.005,d/2,w-.04,.045,d-.04);
 box(cream,w/2,.05,.045,w-.07,.46,.07);box(cream,.045,.05,d/2,.07,.18,d-.08);box(cream,w-.045,.05,d/2,.07,.18,d-.08);
 const shelf=(a:number,k:number,sx:number)=>{box(timber,a,.05,k,sx,.45,.15);for(let j=0;j<3;j++){box(cream,a,.08+j*.15,k+.02,sx,.025,.19);for(let i=0;i<Math.floor(sx/.11);i++)box(['#abbe9e','#d1a77e','#aebbd2'][i%3]!,a-sx/2+.065+i*.11,.105+j*.15,k+.04,.075,.07,.09);}};
 const counter=(a:number,k:number,sx:number)=>{box(timber,a,.05,k,sx,.29,.19);box(cream,a,.34,k,sx+.025,.04,.22);};
 const seat=(a:number,k:number)=>{box(timber,a,.05,k,.17,CIVIC_SEAT-.025,.17);box(accent,a,.05+CIVIC_SEAT-.025,k,.19,.025,.19);box(accent,a,.05+CIVIC_SEAT,k+.075,.19,.16,.035);};
 const table=(a:number,k:number)=>{box(timber,a,.05,k,.045,.28,.045);box(cream,a,.33,k,.27,.035,.23);};
 const slotCount=Math.max(1,Math.floor(w*2));
 const seats=()=>{for(let i=0;i<slotCount;i++){const p=civicOccupant(site,i,0,false);seat(p.x-x,p.z-z);}};
 switch(site.kind){

 case 'grocery':case 'market':{
   shelf(w/2,.17,w-.20);counter(w-.24,.42,.27);box('#63877a',w-.24,.38,.42,.10,.04,.08);
   if(w>1){for(const [a,color] of [[.28,'#c18d54'],[.56,'#91ac72'],[.84,'#d6a15e']] as const){box(timber,a,.05,.42,.22,.18,.19);box(cream,a,.23,.42,.23,.028,.20);for(let i=0;i<3;i++)box(color,a-.065+i*.065,.258,.42,.045,.048,.065);}}
   break;}
 case 'bakery':counter(w/2,.23,w-.19);for(let i=0;i<5;i++)box('#cb9555',.15+i*.17,.38,.23,.10,.045,.10);box(dark,w-.17,.05,.43,.17,.30,.16);break;
 case 'post':counter(w/2,.28,w-.18);shelf(w/2,.13,w-.22);box('#d5ac79',.22,.38,.28,.12,.08,.11);break;
 case 'repair':counter(w/2,.22,w-.19);shelf(w/2,.12,w-.25);box(dark,.23,.38,.23,.16,.025,.07);box('#b2c5c4',.55,.38,.22,.14,.055,.09);break;
 case 'diner':for(let i=0;i<slotCount;i++){const p=civicOccupant(site,i,0,false);table(p.x-x,.37);box('#f4ede1',p.x-x,.365,.37,.08,.015,.075);}seats();break;
 case 'library':{
   shelf(.55,.14,Math.min(.88,w-.18));
   if(w>1){counter(w-.32,.21,.46);for(let i=0;i<3;i++)box('#c5ad90',w-.49+i*.16,.38,.21,.10,.065,.09);box('#92a99e',w-.35,.18,.05,.52,.29,.025);for(let i=0;i<3;i++)box('#f3e7c8',w-.51+i*.16,.32,.075,.105,.11,.01);}
   for(let i=0;i<Math.min(2,slotCount);i++){const p=civicOccupant(site,i,0,false);table(p.x-x,.37);box('#b4a4c8',p.x-x,.365,.37,.09,.014,.08);seat(p.x-x,p.z-z);}break;}
 case 'clinic':box('#c5dad8',w/2,.14,.22,.62,.12,.24);box('#ebf0e9',w/2,.26,.22,.60,.055,.22);seats();break;
 case 'station':counter(w/2,.18,w-.18);seats();break;
 case 'cinema':box('#d0dae0',w/2,.13,.12,w-.20,.31,.035);seats();break;
 }
 return b.build();
}

function homeInterior(site:CivicSite):MeshData{
 const b=new MeshBuilder({ink:'personal-home-'+site.id});
 for(const u of HOME_UNITS.filter(u=>u.site===site.id)){
 const p=homeRoom(u),box=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{b.setColor(c).setInk(c).box([p.x+x-w/2,p.y+y,p.z+z-d/2],[p.x+x+w/2,p.y+y+h,p.z+z+d/2]);};
 const wood='#b29a7f',cream='#efe4d1';
 box('#dbc8a8',.5,0,.5,.96,.05,.96);box(cream,.5,.05,.045,.96,.55,.07);box(cream,.045,.05,.5,.07,.31,.92);box(cream,.955,.05,.5,.07,.31,.92);
 box(wood,.72,.05,.35,.38,.13,.62);box('#f7f0e2',.72,.18,.35,.36,.055,.60);box(u.color,.72,.235,.43,.36,.035,.44);box('#fff7e7',.72,.235,.12,.27,.05,.13);
 box(u.color,.27,.055,.72,.24,.16,.24);box(u.color,.27,.21,.81,.24,.17,.055);
 box(wood,.28,.05,.29,.37,.29,.29);box(cream,.28,.34,.29,.39,.04,.31);
 box(u.color,.28,.052,.52,.34,.007,.18);
 if(u.theme==='tech'){box('#526e81',.28,.38,.23,.29,.17,.045);box('#b9d9de',.28,.40,.257,.25,.12,.01);box('#566c73',.28,.38,.35,.23,.025,.09);}
 else if(u.theme==='books'){for(let i=0;i<5;i++)box(['#948cb5','#bb9a72','#9fba9b'][i%3]!,.13+i*.07,.38,.25,.05,.17,.12);}
 else if(u.theme==='photo'){box('#59666c',.28,.38,.28,.14,.09,.09);box('#839ca5',.28,.4,.34,.08,.06,.05);box(u.color,.25,.38,.065,.32,.20,.02);}
 else if(u.theme==='outdoor'){box('#54715d',.27,.38,.25,.22,.20,.18);box('#cfb17d',.27,.48,.35,.18,.07,.03);}
 else if(u.theme==='garden'){for(let i=0;i<3;i++){box('#bb8a61',.14+i*.13,.38,.28,.1,.09,.1);box('#7d9b65',.14+i*.13,.47,.28,.1,.11,.1);}}
 else if(u.theme==='toys'){for(let i=0;i<3;i++){box(['#c89b6d','#8cb1a5','#aab7d5'][i]!,.15+i*.13,.38,.28,.09,.13,.09);}}
 else if(u.theme==='harbor'){box('#547e8d',.28,.38,.28,.28,.055,.15);box('#f5e4c5',.28,.435,.28,.08,.16,.04);}
 else{box('#688f84',.25,.38,.27,.15,.13,.12);box('#f8ecd6',.36,.38,.35,.08,.09,.08);}
 box('#e3d6b7',.28,.55,.055,.30,.055,.025); // personal color plate
 }
 return b.build();
}
