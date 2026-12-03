// Scenario-specific, atomic checkpoint. Legacy Little City saves remain separate.
import {encodeTown,decodeTown} from '@/world/save';
import type {World} from '@/core/world';
export const ANIMAL_SAVE_KEY='animal-town-v53:checkpoint:v1';
export const ANIMAL_LAYOUT_BACKUP_KEY=ANIMAL_SAVE_KEY+':before-living-space';
export interface AnimalCheckpoint {version:1;world:string;phase:number;seconds:number;life:unknown;photos:Record<string,string>;}
export const count=(v:unknown,max=1000000):number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;
export function readAnimalCheckpoint(storage:Storage|null,seed:number):{world:World;data:AnimalCheckpoint}|null{
 try{const raw=storage?.getItem(ANIMAL_SAVE_KEY);if(!raw||raw.length>4000000)return null;const d=JSON.parse(raw) as AnimalCheckpoint;if(d?.version!==1||typeof d.world!=='string'||d.world.length>500000||!d.life||typeof d.life!=='object')return null;const decoded=decodeTown(d.world);if(!decoded.ok||decoded.world.seed!==seed)return null;return {world:decoded.world,data:d};}catch{return null;}
}
// Only an exact stock legacy map is eligible. Never rewrite a customized world.
export function migratePristineLayout(storage:Storage|null,loaded:{world:World;data:AnimalCheckpoint},legacy:World,next:World):{world:World;data:AnimalCheckpoint}{
 try{
  if(!storage||encodeTown(loaded.world)!==encodeTown(legacy)||encodeTown(legacy)===encodeTown(next))return loaded;
  const raw=storage.getItem(ANIMAL_SAVE_KEY);if(!raw)return loaded;
  const data={...loaded.data,world:encodeTown(next)};
  storage.setItem(ANIMAL_LAYOUT_BACKUP_KEY,raw);storage.setItem(ANIMAL_SAVE_KEY,JSON.stringify(data));
  return {world:next,data};
 }catch{return loaded;}
}
export function writeAnimalCheckpoint(storage:Storage|null,world:World,phase:number,seconds:number,life:unknown,photos:ReadonlyMap<number,string|null>):boolean{
 if(!storage||!life)return false;
 try{const previous=storage.getItem(ANIMAL_SAVE_KEY);if(previous&&!readAnimalCheckpoint(storage,world.seed)){
  const backup=ANIMAL_SAVE_KEY+':unreadable';if(!storage.getItem(backup))storage.setItem(backup,previous);
 }
 const images:Record<string,string>={};let size=0;for(const [id,img] of [...photos].reverse()){if(!img||!img.startsWith('data:image/jpeg;base64,')||img.length>250000||size+img.length>1200000)continue;images[String(id)]=img;size+=img.length;}
 const data:AnimalCheckpoint={version:1,world:encodeTown(world),phase:Number.isFinite(phase)?Math.max(0,Math.min(.999999,phase)):0,seconds:Number.isFinite(seconds)?Math.max(0,seconds):0,life,photos:images};
 try{storage.setItem(ANIMAL_SAVE_KEY,JSON.stringify(data));return true;}catch{data.photos={};storage.setItem(ANIMAL_SAVE_KEY,JSON.stringify(data));return true;}
 }catch{return false;}
}
