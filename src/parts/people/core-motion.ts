import type { Look,Rig } from './person';
import type { Pose } from './pose';
type Core=NonNullable<Look['core']>;
const gait:Record<Core,{leg:number;arm:number;lean:number;bob:number;period:number;glance:number}> = {
 Milo:{leg:.89,arm:.76,lean:.035,bob:.82,period:4.8,glance:.12},
 Nini:{leg:.91,arm:.78,lean:.036,bob:1.04,period:3.8,glance:.19},
 Kiki:{leg:1.01,arm:.92,lean:.052,bob:.9,period:4.2,glance:.17},
 Pip:{leg:1.07,arm:1.12,lean:.08,bob:1.28,period:3.4,glance:.24},
 Momo:{leg:.84,arm:.72,lean:.028,bob:.79,period:5.2,glance:.13},
 Coco:{leg:.87,arm:.68,lean:.022,bob:.85,period:4.9,glance:.25},
 Ollie:{leg:1.02,arm:.91,lean:.045,bob:.93,period:4.4,glance:.16},
 Lumi:{leg:.88,arm:.74,lean:.025,bob:.84,period:5.1,glance:.21},
};
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
export function coreMotion(pose:Pose,look:Look,seconds:number,walking:boolean,idle:boolean,coffee:boolean):void{
 if(!look.core||coffee)return;
 const g=gait[look.core];
 if(walking){
   pose.legL*=g.leg;pose.legR*=g.leg;pose.armL*=g.arm;pose.armR*=g.arm;
   pose.lift*=g.bob;pose.lean=g.lean;
 }else if(idle){
   const breath=Math.sin(seconds*2*Math.PI/g.period);
   pose.lift+=.0028*breath;pose.lean+=.022*breath;
   pose.armL+=.025*breath;pose.armR-=.025*breath;
 }
}
export interface FaceMotion {yaw:number;pitch:number;blink:number;smile:boolean;}
export function faceMotion(look:Look,seconds:number,walking:boolean,coffee:boolean,talking:boolean,seed:number):FaceMotion{
 const g=gait[look.core??'Milo'];
 const cycle=(seconds+seed*.71)%(g.period+.53);
 const blink=1-.94*Math.max(0,1-Math.abs(cycle-.28)/.14);
 const yaw=coffee?0:Math.sin(seconds*.72+seed)*g.glance*(walking?.38:1);
 const pitch=coffee?0:Math.sin(seconds*(walking?4:1.1)+seed)* (walking?.025:.045);
 return {yaw,pitch,blink:clamp(blink),smile:talking||(!walking&&!coffee&&cycle>1.4&&cycle<2.8)};
}
/** Head rotates around the neck, not around world origin. Eyes inherit the same head transform. */
export function faceMatrices(body:ArrayLike<number>,rig:Rig,m:FaceMotion):{head:Float32Array;eyes:Float32Array}{
 const cy=Math.cos(m.yaw),sy=Math.sin(m.yaw),cx=Math.cos(m.pitch),sx=Math.sin(m.pitch);
 const h=new Float32Array(16);
 const rotate=(x:number,y:number,z:number)=>[cy*x+sy*(sx*y+cx*z),cx*y-sx*z,-sy*x+cy*(sx*y+cx*z)];
 const mul=(v:number[],row:number)=>body[row]!*v[0]!+body[4+row]!*v[1]!+body[8+row]!*v[2]!;
 const axes=[rotate(1,0,0),rotate(0,1,0),rotate(0,0,1)];
 for(let c=0;c<3;c++)for(let row=0;row<3;row++)h[c*4+row]=mul(axes[c]!,row);
 const pivot=rig.headY-rig.head*.64;
 for(let row=0;row<3;row++)h[12+row]=body[12+row]!+body[4+row]!*pivot-h[4+row]!*pivot;
 h[15]=1;
 const e=new Float32Array(h),ey=rig.headY+.1*rig.head;
 for(let row=0;row<3;row++){e[4+row]=h[4+row]!*m.blink;e[12+row]=h[12+row]!+h[4+row]!*ey*(1-m.blink);}
 return {head:h,eyes:e};
}
