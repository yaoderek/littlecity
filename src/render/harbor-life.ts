// Authored ferry, compact sports branding and two independent walking visitor models.
import {MeshBuilder,type MeshData} from '@/gen/mesh';
import {FERRY,WHIZWAVE_SPORT} from '@/core/animal-layout';
import {SEA_Y} from '@/core/grid';
import {drawHull} from '@/parts/actors/boats/hull';
import {buildPerson,lookOf,PIECES,rigOf,DESIGN_HEIGHT,type Look} from '@/parts/people/person';
import {poseOf,rigMatrices} from '@/parts/people/pose';
import type {LifeStage,InstanceHandle} from '@/life/api';
import type {OutdoorSnapshot} from '@/life/people/whizwave';
import type {Visitor} from '@/life/people/harbor-visitors';
const box=(b:MeshBuilder,c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{b.setColor(c).setInk(c).box([x-w/2,y,z-d/2],[x+w/2,y+h,z+d/2]);};
let ferry:MeshData|undefined,marker:MeshData|undefined;
export function harborFerryMesh():MeshData{
 if(ferry)return ferry;const b=new MeshBuilder({ink:'harbor electric ferry'});
 drawHull(b,{length:FERRY.length,beam:FERRY.beam,freeboard:.25,bowRise:.07,sternRise:.02,draft:.15,widest:.45,transom:.88,bowPoint:.55,stemRake:.25,transomRake:.10,round:.32,vee:.75,skin:.035,strake:.07,boot:.035,sole:.12,stations:16},{bottom:'#416f73',topsides:'#f7efda',strake:'#398e8a',rail:'#e0d6ba',inside:'#e7d5b4',sole:'#c3a37c'});
 // Flat timber deck, individual seats (four passengers) and forward helm.
 box(b,'#c6a782',0,.13,-.18,.68,.035,1.43);
 for(const z of [-.58,-.19])for(const x of [-.19,.19]){box(b,'#e3ceab',x,.165,z,.27,.105,.27);box(b,'#74a6a0',x,.27,z,.27,.045,.27);box(b,'#749a93',x,.30,z-.12,.27,.22,.045);}
 box(b,'#ded4bf',.17,.17,.39,.29,.24,.20);box(b,'#648e91',.17,.41,.41,.29,.17,.047);
 box(b,'#b9d1cd',0,.28,.77,.42,.15,.24);
 for(const x of [-.32,.32])for(const z of [-.70,.04])box(b,'#738c87',x,.25,z,.034,.61,.034);
 box(b,'#ede4ce',0,.86,-.33,.76,.075,.92);box(b,'#4d918d',0,.935,-.33,.48,.028,.74);
 box(b,'#faf1dc',0,.963,-.33,.08,.055,.08);
 return ferry=b.build();
}
function sportsMarker():MeshData{
 if(marker)return marker;const b=new MeshBuilder({ink:'Whizwave sports station'});
 // Low green equipment rack outside the court, no tall fence or storefront occlusion.
 box(b,'#567d62',0,0,0,.67,.34,.22);box(b,'#e7d6b6',0,.34,0,.72,.035,.26);
 for(const x of [-.22,0,.22]){b.setColor('#cd9b60').translate(x,.40,0).lathe([[0,0],[.08,.025],[.09,.08],[.065,.14],[0,.16]],{segments:12}).translate(-x,-.40,0);}
 // White wave icon on front.
 for(let i=0;i<9;i++)box(b,'#f1efdb',-.27+i*.068,.18+.04*Math.sin(i*.78),.12,.072,.027,.016);
 return marker=b.build();
}
let practiceBall:MeshData|undefined;
export function practiceBallPosition(seconds:number){const t=Math.max(0,seconds)%2,reverse=Math.floor(Math.max(0,seconds)/2)%2===1,a=reverse?WHIZWAVE_SPORT.guest:WHIZWAVE_SPORT.host,b=reverse?WHIZWAVE_SPORT.host:WHIZWAVE_SPORT.guest,dir=Math.sign(b.x-a.x),u=Math.max(0,Math.min(1,(t-.35)/.85));return {x:a.x+dir*.20+(b.x-a.x-dir*.40)*u,y:.8+.37+.20*Math.sin(Math.PI*u),z:a.z};}
let netMesh:MeshData|undefined,shuttleMesh:MeshData|undefined;
export function badmintonNetMesh(){if(netMesh)return netMesh;const b=new MeshBuilder({ink:'portable Whizwave net'});for(const z of [-.8,.8]){box(b,'#486f67',0,0,z,.04,.59,.04);box(b,'#647b72',0,0,z,.18,.035,.13);}for(let i=0;i<=16;i++)box(b,'#dce5d9',0,.32,-.8+i*.1,.008,.25,.008);for(let i=0;i<=5;i++)box(b,'#dce5d9',0,.32+i*.05,0,.008,.008,1.6);box(b,'#f2e7ce',0,.57,0,.035,.025,1.64);return netMesh=b.build();}
export function shuttlePosition(seconds:number){const p=practiceBallPosition(seconds),u=Math.max(0,Math.min(1,((Math.max(0,seconds)%2)-.35)/.85));return {...p,y:1.42+.36*Math.sin(Math.PI*u)};}
export interface HarborArt {net?:InstanceHandle;shuttle?:InstanceHandle;ball?:InstanceHandle;boat?:InstanceHandle;gear?:InstanceHandle;visitors?:{handles:InstanceHandle[];look:Look}[]}
export function updateHarborArt(art:HarborArt,stage:LifeStage,present:boolean,sport:boolean,visitors:Visitor[],seconds:number,outing?:OutdoorSnapshot){
 const matrix=(x:number,y:number,z:number,yaw:number)=>{const c=Math.cos(yaw),s=Math.sin(yaw);return [c,0,-s,0,0,1,0,0,s,0,c,0,x,y,z,1];};
 if(present){const m=matrix(FERRY.x,SEA_Y+.012*Math.sin(seconds*1.5),FERRY.z,FERRY.yaw);art.boat??=stage.spawnMesh(harborFerryMesh(),m);art.boat.setMatrix(m);art.boat.setVisible(true);}else art.boat?.setVisible(false);
 if(sport){const m=matrix(WHIZWAVE_SPORT.x+3.55,.83,WHIZWAVE_SPORT.z+.15,0);art.gear??=stage.spawnMesh(sportsMarker(),m);art.gear.setMatrix(m);art.gear.setVisible(true);}else art.gear?.setVisible(false);
 if(sport&&outing?.kind==='sport'&&outing.active){if(!practiceBall){const b=new MeshBuilder({ink:'practice basketball'});b.setColor('#c98748').lathe(Array.from({length:13},(_,i)=>[.083*Math.sin(i*Math.PI/12),-.083*Math.cos(i*Math.PI/12)] as const),{segments:16});practiceBall=b.build();}const p=practiceBallPosition(outing.sportSeconds),m=matrix(p.x,p.y,p.z,0);art.ball??=stage.spawnMesh(practiceBall,m);art.ball.setMatrix(m);art.ball.setVisible(true);}else art.ball?.setVisible(false);
 if(sport&&outing?.kind==='badminton'&&outing.active){const m=matrix((WHIZWAVE_SPORT.host.x+WHIZWAVE_SPORT.guest.x)/2,.81,WHIZWAVE_SPORT.host.z,0);art.net??=stage.spawnMesh(badmintonNetMesh(),m);art.net.setMatrix(m);art.net.setVisible(true);if(!shuttleMesh){const b=new MeshBuilder({ink:'shuttlecock'});b.setColor('#eadbc0').lathe([[0,0],[.025,0],[.025,.025],[.043,.085],[.033,.085],[.014,.025],[0,.025]],{segments:12});shuttleMesh=b.build();}const p=shuttlePosition(outing.sportSeconds),s=matrix(p.x,p.y,p.z,0);art.shuttle??=stage.spawnMesh(shuttleMesh,s);art.shuttle.setMatrix(s);art.shuttle.setVisible(true);}else{art.net?.setVisible(false);art.shuttle?.setVisible(false);}
 art.visitors??=[];
 for(const v of visitors){
   let d=art.visitors[v.id];if(!present||!v.visible){for(const h of d?.handles??[])h.setVisible(false);continue;}
   if(!d){const look:Look={...lookOf(4041+v.id*523),species:v.id===0?'cat':'capybara',skin:v.id===0?'#c8b7a1':'#ba9270',top:v.id===0?'#aab9d0':'#d6a775',bottom:'#66776e',hat:'none',dress:false,scale:(v.id===0?.56:.60)/DESIGN_HEIGHT,girth:1.04};
     const meshes=buildPerson(look,'harbor-visitor-'+v.id,false);d={look,handles:PIECES.map(p=>stage.spawnMesh(meshes[p],matrix(0,0,0,0)))};art.visitors[v.id]=d;
   }
   const local=rigMatrices(d.look,poseOf(v.moving?'walk':'look',v.moving?v.stride:seconds,v.id),new Float32Array(80),0,rigOf(d.look));
   const c=Math.cos(v.heading)*d.look.scale,s=Math.sin(v.heading)*d.look.scale;
   for(let i=0;i<5;i++){const m=new Float32Array(16);for(let j=0;j<4;j++){const k=i*16+j*4,x=local[k]!,y=local[k+1]!,z=local[k+2]!;m[j*4]=c*x+s*z+(j===3?v.position.x:0);m[j*4+1]=d.look.scale*y+(j===3?v.position.y:0);m[j*4+2]=-s*x+c*z+(j===3?v.position.z:0);m[j*4+3]=j===3?1:0;}d.handles[i]!.setMatrix(m);d.handles[i]!.setVisible(true);}
 }
}
export function disposeHarborArt(art:HarborArt){art.net?.release();art.shuttle?.release();art.ball?.release();art.boat?.release();art.gear?.release();for(const d of art.visitors??[])for(const h of d.handles)h.release();}
