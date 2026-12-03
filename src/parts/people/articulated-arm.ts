// Articulated arm rig for the five named residents. Legacy tools retain their original rig.
import type { Look } from './person';
import type { PoseName } from './pose';
export const UPPER=.047, FORE=.035, PALM=.0125;
export interface ArmAngles { bend:number; wrist:number; }
export function armAngles(look:Look,pose:PoseName,seconds:number,side:-1|1,coffee:number|null,brewing:boolean):ArmAngles {
 if(coffee!==null&&side===1)return {bend:.53+.49*coffee,wrist:.12+.20*coffee};
 if(brewing)return {bend:.54+.21*Math.sin(seconds*3+side*.8),wrist:.10*Math.sin(seconds*3)};
 if(pose==='wave'&&side===1)return {bend:.62,wrist:.20*Math.sin(seconds*7)};
 if(pose==='chat')return {bend:.26+.18*Math.sin(seconds*3+side),wrist:.12*Math.sin(seconds*2.3+side)};
 if(pose==='walk'||pose==='run')return {bend:.16+.06*Math.sin(seconds*4+side),wrist:.05};
 if(pose==='sit')return {bend:.32,wrist:.06};
 return {bend:.12+.04*Math.sin(seconds*1.3+side),wrist:.04};
}
type V3=[number,number,number];
function rotateX(m:ArrayLike<number>,angle:number):Float32Array {
 const c=Math.cos(angle),s=Math.sin(angle),out=new Float32Array(m);
 for(let i=0;i<3;i++){out[4+i]=c*m[4+i]!+s*m[8+i]!;out[8+i]=-s*m[4+i]!+c*m[8+i]!;}
 return out;
}
function down(m:Float32Array,len:number):Float32Array {
 const o=new Float32Array(m);for(let i=0;i<3;i++)o[12+i]=m[12+i]!-m[4+i]!*len;return o;
}
/** Forward kinematics with continuous elbow and wrist pivots, in the existing arm's world frame. */
export function articulatedArm(legacy:ArrayLike<number>,angles:ArmAngles):{upper:Float32Array;fore:Float32Array;paw:Float32Array;grip:V3} {
 const upper=rotateX(legacy,angles.bend*.48);
 const fore=rotateX(down(upper,UPPER),-angles.bend);
 const paw=rotateX(down(fore,FORE),angles.wrist);
 const grip:V3=[paw[12]!-paw[4]!*PALM,paw[13]!-paw[5]!*PALM,paw[14]!-paw[6]!*PALM];
 return {upper,fore,paw,grip};
}
// Two-link IK: the distal length includes the palm. Clamp unreachable
// targets rather than stretching a character's limbs.
const sub=(a:V3,b:V3):V3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a:V3,b:V3):V3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a:V3,s:number):V3=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a:V3,b:V3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm=(a:V3)=>Math.hypot(...a);
const unit=(a:V3):V3=>mul(a,1/Math.max(1e-9,norm(a)));
const cross=(a:V3,b:V3):V3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function reachArm(legacy:ArrayLike<number>,angles:ArmAngles,target:V3,blend=1){
 const base=articulatedArm(legacy,angles),shoulder:V3=[legacy[12]!,legacy[13]!,legacy[14]!];
 const scale=norm([legacy[4]!,legacy[5]!,legacy[6]!]);
 if(scale<1e-6)return {...base,error:norm(sub(target,base.grip))};
 const dest=add(base.grip,mul(sub(target,base.grip),Math.max(0,Math.min(1,blend))));
 const delta=sub(dest,shoulder),distance=norm(delta);
 const L=UPPER*scale,M=(FORE+PALM)*scale,d=Math.max(Math.abs(L-M)+1e-5,Math.min(L+M-1e-5,distance));
 const axis=distance>1e-7?unit(delta):unit(sub(base.grip,shoulder));
 const hint=sub([base.fore[12]!,base.fore[13]!,base.fore[14]!],shoulder);
 let pole=sub(hint,mul(axis,dot(hint,axis)));
 if(norm(pole)<1e-6){const hint2:V3=[0,-1,0];pole=sub(hint2,mul(axis,dot(hint2,axis)));}
 if(norm(pole)<1e-6)pole=cross(axis,[1,0,0]);
 const along=(L*L-M*M+d*d)/(2*d),height=Math.sqrt(Math.max(0,L*L-along*along));
 const elbow=add(shoulder,add(mul(axis,along),mul(unit(pole),height)));
 const grip=add(shoulder,mul(axis,d)),distal=unit(sub(grip,elbow)),wrist=add(elbow,mul(distal,FORE*scale));
 const frame=(origin:V3,direction:V3):Float32Array=>{
   const Y=mul(unit(direction),-1),oldX:V3=[legacy[0]!,legacy[1]!,legacy[2]!];
   let X=sub(oldX,mul(Y,dot(oldX,Y)));
   if(norm(X)<1e-6)X=cross(Y,Math.abs(Y[2])<.9?[0,0,1]:[1,0,0]);
   X=unit(X);const Z=cross(X,Y);
   return new Float32Array([...mul(X,scale),0,...mul(Y,scale),0,...mul(Z,scale),0,...origin,1]);
 };
 return {upper:frame(shoulder,sub(elbow,shoulder)),fore:frame(elbow,distal),paw:frame(wrist,distal),grip,error:norm(sub(target,grip))};
}

