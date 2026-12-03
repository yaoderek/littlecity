// One compact, horizontal tray for both the baker's tool and delivery load.
// Coordinates are in the figure's body frame, +Z forward.
import {MeshBuilder,type MeshData} from '@/gen/mesh';
import type {Vec3} from '@/core/mat4';
export const TRAY_AT:Vec3=[0,.23,.125];
export const TRAY_HALF={x:.082,z:.04} as const;
export const TRAY_GRIPS:[Vec3,Vec3]=[[.06,.22,.085],[-.06,.22,.085]];
export function drawBreadTray(b:MeshBuilder){
 b.setColor('#a77a51').setInk('bread tray').box([-TRAY_HALF.x,0,-TRAY_HALF.z],[TRAY_HALF.x,.008,TRAY_HALF.z]);
 for(const x of [-.052,0,.052]){b.setColor('#d89c54').setInk('bread');b.at([1,0,0,0,0,1,0,0,0,0,1,0,x,.008,.005,1],()=>b.lathe([[0,0],[.018,0],[.021,.012],[.016,.023],[0,.025]],{segments:10}));}
}
export function breadTrayMesh():MeshData{const b=new MeshBuilder({ink:'bread-tray'});drawBreadTray(b);return b.build();}
