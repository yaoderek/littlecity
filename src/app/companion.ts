import type {CameraPose} from '@/render/api';
export const SCENES=[
 {label:'小镇全景',target:[23,1,22.5],yaw:25,pitch:36,zoom:2.9},
 {label:'Rustle 咖啡时光',target:[19,1.7,25.5],yaw:25,pitch:46,zoom:7.1},
 {label:'AI Lab',target:[27,1.65,20.8],yaw:40,pitch:46,zoom:7},
 {label:'Studio 创意工坊',target:[24,1.65,19.8],yaw:25,pitch:42,zoom:7},
 {label:'Whizwave 户外生活',target:[27,1.7,25.6],yaw:20,pitch:45,zoom:7},
 {label:'Whizwave 运动场',target:[25,1,29.5],yaw:25,pitch:43,zoom:6},
 {label:'滨水散步',target:[29,1,28],yaw:10,pitch:30,zoom:5.8},
 {label:'山坡',target:[20,1.8,13.5],yaw:25,pitch:45,zoom:6},
 {label:'生活码头',target:[31,1,27.5],yaw:25,pitch:40,zoom:7},
 {label:'中央广场',target:[24.8,1,23.3],yaw:45,pitch:37,zoom:6.2}
] as const;
export type CompanionMode='cycle'|'dusk'|'night';
export const blendCamera=(a:CameraPose,b:CameraPose,t:number):CameraPose=>{
 const x=Math.max(0,Math.min(1,t)),u=x*x*(3-2*x),mix=(a:number,b:number)=>a+(b-a)*u;
 const turn=((b.yaw-a.yaw+540)%360+360)%360-180;
 return {yaw:a.yaw+turn*u,pitch:mix(a.pitch,b.pitch),zoom:mix(a.zoom,b.zoom),target:[mix(a.target[0],b.target[0]),mix(a.target[1],b.target[1]),mix(a.target[2],b.target[2])]};
};
export function createTour(){
 let index=0,elapsed=0,from:CameraPose|null=null,paused=false;
 return {start(camera:CameraPose){from=camera;elapsed=0;index=0;paused=false;},pause(){paused=true;},resume(camera:CameraPose){from=camera;elapsed=0;paused=false;},step(dt:number):CameraPose|null{
   if(!from||paused||!Number.isFinite(dt)||dt<0)return null;
   elapsed+=Math.min(dt,.1);
   const to=SCENES[index]!,pose=blendCamera(from,to,elapsed/7);
   if(elapsed>=22){from=pose;elapsed=0;index=(index+1)%SCENES.length;}
   return pose;
 },get label(){return SCENES[index]!.label;},get paused(){return paused;}};
}
export function createFocus(){
 let remaining=0,deadline=0,state:'idle'|'running'|'paused'|'done'='idle';
 function update(now:number){if(state==='running'&&Number.isFinite(now)){remaining=Math.max(0,deadline-now);if(!remaining)state='done';}return {state,remaining};}
 return {start(minutes:number,now:number){if(!Number.isFinite(now)||![15,25,45,60].includes(minutes))return false;remaining=minutes*60000;deadline=now+remaining;state='running';return true;},
 pause(now:number){update(now);if(state==='running')state='paused';},
 resume(now:number){if(state==='paused'&&Number.isFinite(now)){deadline=now+remaining;state='running';}},
 reset(){state='idle';remaining=0;deadline=0;},update};
}
// Additional quiet birds/crickets and café sounds. Original oscillator/noise
// synthesis, no sample assets. The existing sound system owns wind and waves.
export function createCompanionAudio(){
 let ac:AudioContext|null=null,master:GainNode|null=null,enabled=false,elapsed=0,next=2,level=.45;
 const voices=new Set<OscillatorNode>();
 function unlock(){if(!ac&&typeof window.AudioContext==='function'){try{ac=new AudioContext();master=ac.createGain();master.gain.value=0;master.connect(ac.destination);}catch{return false;}}if(ac){void ac.resume().catch(()=>undefined);return true;}return false;}
 function stop(){for(const osc of voices){try{osc.stop();}catch{}}voices.clear();}
 function tone(freq:number,end:number,at:number,duration:number,amp:number,type:OscillatorType='sine'){
   if(!ac||!master)return;
   const o=ac.createOscillator(),g=ac.createGain();o.type=type;o.frequency.setValueAtTime(freq,at);o.frequency.exponentialRampToValueAtTime(end,at+duration);
   g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(amp,at+.025);g.gain.exponentialRampToValueAtTime(.0001,at+duration);
   o.connect(g).connect(master);voices.add(o);o.onended=()=>{voices.delete(o);o.disconnect();g.disconnect();};o.start(at);o.stop(at+duration+.03);
 }
 return {unlock,enable(on:boolean){enabled=on;if(!on){stop();elapsed=0;}},setLevel(n:number){level=Math.max(0,Math.min(1,n));},step(dt:number,night:boolean,cafe:boolean,allowed:boolean){
   if(!ac||!master)return;const audible=enabled&&allowed&&!document.hidden&&level>0;
   master.gain.setTargetAtTime(audible?level*.18:0,ac.currentTime,.10);
   if(!audible){stop();elapsed=0;return;}if(ac.state!=='running')return;
   elapsed+=Math.max(0,Math.min(.1,dt));if(elapsed<next)return;elapsed=0;next=night?4+Math.random()*6:6+Math.random()*9;
   const t=ac.currentTime+.02;
   if(night){for(let i=0;i<4;i++)tone(3600,3450,t+i*.14,.075,.018);}
   else if(cafe&&Math.random()<.5){tone(1260,840,t,.22,.025,'triangle');tone(1850,1350,t+.09,.14,.013);}
   else {const f=1200+Math.random()*600;tone(f,f*1.65,t,.16,.035);tone(f*1.5,f*.9,t+.21,.19,.03);}
 },dispose(){stop();enabled=false;void ac?.close().catch(()=>undefined);ac=null;master=null;}};
}
