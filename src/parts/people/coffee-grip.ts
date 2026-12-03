// Rustle coffee grip: the mug's handle, rather than its centre, is constrained to the paw.
import type { Look, Rig } from './person';
import type { Pose } from './pose';

// Centre of the outer arc of the actual mug handle, in mug model units.
export const MUG_GRIP = [-.063,.033,0] as const;
type V3 = [number,number,number];
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const ease=(v:number)=>{const t=clamp(v);return t*t*(3-2*t);};
const styles = {
 Milo:{period:4.1,raise:1.87,rest:1.05,spread:.30,tilt:.22},
 Nini:{period:4.3,raise:1.96,rest:1.17,spread:.23,tilt:.23},
 Kiki:{period:3.9,raise:1.84,rest:1.03,spread:.29,tilt:.20},
 Pip:{period:3.5,raise:1.91,rest:1.11,spread:.32,tilt:.26},
 Momo:{period:4.7,raise:1.89,rest:1.08,spread:.31,tilt:.21},
 Coco:{period:4.6,raise:1.94,rest:1.12,spread:.26,tilt:.19},
 Ollie:{period:4.0,raise:1.88,rest:1.09,spread:.28,tilt:.23},
 Lumi:{period:4.5,raise:1.88,rest:1.13,spread:.26,tilt:.19},
} as const;
export interface CoffeeGesture { sip:number; yaw:number; tilt:number; }
export function coffeeGesture(pose:Pose,look:Look,seconds:number,drinking:boolean):CoffeeGesture {
 const st=styles[look.core??'Milo'];
 const t=((seconds%st.period)+st.period)%st.period;
 const sip=drinking?ease((t-.45)/.7)*ease((2.7-t)/.65):0;
 pose.armR=st.rest+(st.raise-st.rest)*sip;
 // Bend the entire arm in toward the face at the top of the sip.
 pose.outR=st.spread*(1-sip)+.07*sip;
 if(drinking){
   pose.lean=(look.core==='Pip'?.035:0)-.035+.045*sip;
   pose.twist=0;
   // Keep the free paw on the thigh rather than holding a second invisible prop.
   pose.armL=.36;pose.outL=.08;
 }
 return {sip,yaw:-1.40-1.06*sip,tilt:-st.tilt*sip};
}
/** The right-arm matrix is already in world space. Anchor to the mitten's actual centre.
 * A local yaw rotates the mug handle toward the paw; pitch is applied in the character's
 * frame, so the rim moves toward the mouth rather than sideways as the character turns.
 */
export function coffeeGripMatrix(arm:ArrayLike<number>,rig:Rig,heading:number,scale:number,g:CoffeeGesture,gripOverride?:V3):Float32Array {
 const reach=rig.arm-.03*.45;
 const paw:V3=gripOverride??[arm[12]!-arm[4]!*reach,arm[13]!-arm[5]!*reach,arm[14]!-arm[6]!*reach];
 const c=Math.cos(heading),s=Math.sin(heading),cy=Math.cos(g.yaw),sy=Math.sin(g.yaw),ct=Math.cos(g.tilt),st=Math.sin(g.tilt);
 const k=scale*1.10;
 const rotate=(x:number,y:number,z:number):V3=>{
   const ry=y*ct-z*st,rz=y*st+z*ct;
   return [(c*x+s*rz)*k,ry*k,(-s*x+c*rz)*k];
 };
 const X=rotate(cy,0,-sy),Y=rotate(0,1,0),Z=rotate(sy,0,cy);
 const grip:V3=[X[0]*MUG_GRIP[0]+Y[0]*MUG_GRIP[1],X[1]*MUG_GRIP[0]+Y[1]*MUG_GRIP[1],X[2]*MUG_GRIP[0]+Y[2]*MUG_GRIP[1]];
 return new Float32Array([...X,0,...Y,0,...Z,0,paw[0]-grip[0],paw[1]-grip[1],paw[2]-grip[2],1]);
}
