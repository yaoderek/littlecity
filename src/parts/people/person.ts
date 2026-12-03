// The little person (People, Stage 3): the spike's person() redrawn with
// MeshBuilder in the game's style. Pure.
//
// A person is five rigid pieces, each built round its own pivot, so the
// crowd can pose them with matrices instead of redrawing them:
//
//   body   torso, head, hair and hat. Origin at the feet, +Y up, facing +Z.
//   legL   legR   origin at the hip, hanging down −Y. L is on −X.
//   armL   armR   origin at the shoulder, hanging down −Y.
//
// They are tiny on screen (0.42 tall: about 23 pixels at playing zoom), so
// the drawing is all silhouette and flat colour: a big round head, a bean of
// a body, no face. Everything below the neck is ONE ink group and the head
// with its hair and hat is another, so the pen draws a person as two shapes
// and never as a knot of small outlines.

import { rand } from '@/core/rand';
import { compose, rotationX, scaling, translation, type Mat4Like } from '@/core/mat4';
import { MeshBuilder, PATTERN, type MeshData } from '@/gen/mesh';
import { smoothBall, smoothLathe, soft } from '@/gen/soft';
import { PALETTE } from '@/style/palette';
import { PERSON } from '@/style/people';

export type HairStyle = 'short' | 'bob' | 'bun' | 'long' | 'bald';
export type HatStyle = 'none' | 'straw' | 'cap' | 'bobble' | 'helmet';

export type AnimalSpecies = 'bear' | 'rabbit' | 'cat' | 'fox' | 'capybara' | 'dog' | 'owl' | 'otter';
export const CORE_CAST = [
  {name:'Milo',gender:'male',height:.69,species:'bear',fur:'#a77b57',top:'#089092',bottom:'#54463b',role:'咖啡师',color:'#087d7d',girth:1.16},
  {name:'Nini',gender:'female',height:.59,species:'rabbit',fur:'#f6e9df',top:'#84accd',bottom:'#566b87',role:'AI 工程师',color:'#537fa8',girth:.93},
  {name:'Kiki',gender:'female',height:.61,species:'cat',fur:'#9a9da9',top:'#64855b',bottom:'#3c5147',role:'户外店主',color:'#527553',girth:.97},
  {name:'Pip',gender:'male',height:.65,species:'dog',fur:'#d8aa76',top:'#e1ad48',bottom:'#627c9d',role:'潮玩设计师',color:'#b17b2d',girth:1.10},
  {name:'Momo',gender:'male',height:.64,species:'capybara',fur:'#bd946c',top:'#d6b77b',bottom:'#687f66',role:'杂货店主理人',color:'#a48747',girth:1.18},
  {name:'Coco',gender:'female',height:.58,species:'owl',fur:'#bba38b',top:'#b6a5c9',bottom:'#776b82',role:'社区管理员',color:'#806c9b',girth:1.02},
  {name:'Ollie',gender:'male',height:.66,species:'otter',fur:'#967052',top:'#547f92',bottom:'#596e6b',role:'码头管理员',color:'#547b87',girth:1.07},
  {name:'Lumi',gender:'female',height:.62,species:'fox',fur:'#dc884b',top:'#8b77a6',bottom:'#554963',role:'摄影师',color:'#8b638d',girth:.94},
] as const;
export type CoreProfile = typeof CORE_CAST[number];
const castByResident = new WeakMap<object,CoreProfile>();
export function coreProfileOf(resident:object):CoreProfile|undefined { return castByResident.get(resident); }
export function bindCoreProfile(resident:object,profile:CoreProfile):void { castByResident.set(resident,profile); }
export function coreLook(base:Look,profile:CoreProfile):Look {
 return {...base,core:profile.name,species:profile.species,skin:profile.fur,top:profile.top,bottom:profile.bottom,hat:'none',dress:false,child:false,scale:profile.height/DESIGN_HEIGHT,girth:profile.girth};
}

export interface Look {
  species?: AnimalSpecies;
  core?: CoreProfile['name'];
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  hairStyle: HairStyle;
  hat: HatStyle;
  hatColor: string;
  /** A skirt or a long coat: the body flares to the knee and the legs show bare below it. */
  dress: boolean;
  child: boolean;
  /** Whole-figure scale: figure units to world units. PERSON.height ÷ DESIGN_HEIGHT for an average adult, PERSON.child of that for a child. */
  scale: number;
  /** Width of the body, about 1. */
  girth: number;
}

const pickOf = <T>(items: readonly T[], r: number): T => items[Math.min(items.length - 1, Math.floor(r * items.length))]!;

/** A resident's seeded look (L21): skin, hair, clothes and hat from the people palette. */
export function lookOf(seed: number, child = false): Look {
  const r = (...p: (number | string)[]): number => rand(seed, 'look', ...p);
  let top = pickOf(PERSON.tops, r('top'));
  // Trousers that are not the colour of the shirt.
  let bottom = pickOf(PERSON.bottoms, r('bottom'));
  if (bottom === top) bottom = PERSON.bottoms[0]!;
  const hairRoll = r('hair-style');
  const hairStyle: HairStyle = hairRoll < 0.36 ? 'short' : hairRoll < 0.6 ? 'bob' : hairRoll < 0.76 ? 'bun' : hairRoll < 0.94 ? 'long' : 'bald';
  const hatRoll = r('hat');
  const hat: HatStyle = hatRoll < 0.14 ? 'straw' : hatRoll < 0.24 ? 'cap' : hatRoll < 0.3 ? 'bobble' : 'none';
  const species = pickOf<AnimalSpecies>(['bear', 'rabbit', 'cat', 'fox', 'capybara'], r('species'));
  const wardrobe: Record<AnimalSpecies, string> = { bear: '#089092', rabbit: '#e9b6a9', cat: '#718ba5', fox: '#698c70', capybara: '#d3ad68', dog:'#e1ad48',owl:'#b6a5c9',otter:'#547f92' };
  if (r('signature-outfit') < 0.65) top = wardrobe[species];
  const fur: Record<AnimalSpecies, string> = { bear: '#a77b57', rabbit: '#f1dfc8', cat: '#a6a4ae', fox: '#d88b50', capybara: '#b58a65', dog:'#d8aa76',owl:'#bba38b',otter:'#967052' };
  return {
    species,
    skin: fur[species],
    hair: pickOf(PERSON.hair, r('hair')),
    top,
    bottom,
    hairStyle,
    hat,
    hatColor: pickOf(PERSON.hats, r('hat-colour')),
    dress: r('dress') < 0.34,
    child,
    scale: (PERSON.height / DESIGN_HEIGHT) * (child ? PERSON.child * (0.92 + r('size') * 0.16) : 0.95 + r('size') * 0.1),
    girth: 0.92 + r('girth') * 0.18,
  };
}

/**
 * A soldier of a garrison (L36): every one of a troop wears the same tabard in the castle's colour over
 * dark hose, and the same iron helmet; only the face under it is their own.
 */
export function soldierLook(seed: number, tabard: string): Look {
  const look = lookOf(seed, false);
  return { ...look, top: tabard, bottom: PALETTE.metal, hat: 'helmet', hatColor: '#8d8e99', dress: false, hairStyle: 'short', girth: 1, scale: PERSON.height / DESIGN_HEIGHT };
}

/**
 * The figure is drawn this tall in its own units, whatever PERSON.height says: the style value scales
 * the whole figure, so its proportions hold.
 */
export const DESIGN_HEIGHT = 0.42;

/** Where the pieces join, in the figure's own units (before `scale`). */
export interface Rig {
  hipY: number;
  hipX: number;
  shoulderY: number;
  shoulderX: number;
  headY: number;
  head: number;
  leg: number;
  arm: number;
}

/** Authored adult character styling: not applied to random residents or costumes. */
function feminine(look:Look):boolean{return look.core==='Nini'||look.core==='Kiki'||look.core==='Lumi'||look.core==='Coco';}
export function rigOf(look: Look): Rig {
  const head = PERSON.head * (look.child ? 1.12 : feminine(look)?1.025:1);
  return {
    hipY: 0.128,
    hipX: 0.031 * look.girth,
    shoulderY: 0.25,
    shoulderX: 0.064 * look.girth * (feminine(look)?.92:look.core==='Milo'?1.05:1),
    headY: DESIGN_HEIGHT - PERSON.head,
    head,
    leg: 0.128,
    arm: 0.108,
  };
}

export interface PersonMeshes {
  body: MeshData;
  legL: MeshData;
  legR: MeshData;
  armL: MeshData;
  armR: MeshData;
}

/** Points of a ball's profile for `lathe`, from polar angle a0 (0 = top) to a1, bottom to top. */
function arc(radius: number, cy: number, a0: number, a1: number, steps: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = steps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / steps;
    out.push([Math.max(0, radius * Math.sin(a)), cy + radius * Math.cos(a)]);
  }
  return out;
}

const SHOE = PALETTE.metal;

function leg(b: MeshBuilder, look: Look, rig: Rig): void {
  const w = 0.044 * look.girth, d = feminine(look)?.046:.05, len = rig.leg;
  b.setInk('body').setPattern(PATTERN.none);
  b.setColor(look.dress ? look.skin : look.bottom);
  b.box([-w / 2, -len + 0.03, -d / 2], [w / 2, 0, d / 2], { skip: ['top', 'bottom'] });
  // The shoe sticks out in front: at this size it is the one thing that says which way the feet point.
  if(feminine(look)){
    b.setColor(look.core==='Kiki'?'#d9c5a1':look.core==='Nini'?'#e5eaf3':'#d9c2d6');
    smoothBall(b,0,-len+.015,.010,w*.55,.015,d*.70,14,6);
    b.setColor('#f4e9d7');smoothBall(b,0,-len+.006,.012,w*.56,.006,d*.71,14,5);
  }else{
    b.setColor(SHOE);
    b.box([-w / 2 - 0.002, -len, -d / 2 - 0.002], [w / 2 + 0.002, -len + 0.03, d / 2 + 0.026]);
  }
}

/** Three independent sleeve and paw meshes, with rounded overlapping joint ends. */
export function buildArticulatedArm(look:Look,ink:number|string):{upper:MeshData;fore:MeshData;paw:MeshData}{
  const upper=new MeshBuilder({ink}),fore=new MeshBuilder({ink}),paw=new MeshBuilder({ink});
  const r=feminine(look)?.019:.018;
  upper.setInk('sleeve').setColor(look.top).setPattern(PATTERN.none);
  smoothLathe(upper,[[0,-.055],[r*.72,-.053],[r,-.046],[r*1.03,-.018],[r*.86,.004],[0,.009]],{segments:16,crease:1.2});
  fore.setInk('sleeve').setColor(look.top).setPattern(PATTERN.none);
  smoothLathe(fore,[[0,-.039],[r*.70,-.037],[r*.89,-.026],[r,-.008],[r*.76,.007],[0,.010]],{segments:16,crease:1.2});
  fore.setColor(feminine(look)?(look.core==='Kiki'?'#d6d3b8':look.core==='Nini'?'#e4eef4':'#e3cfdc'):look.top);
  smoothLathe(fore,[[r*.76,-.037],[r*.85,-.034],[r*.85,-.029]],{segments:16,crease:1.2});
  paw.setInk('paw').setColor(look.skin).setPattern(PATTERN.none);
  smoothBall(paw,0,-.0125,0,.018,.017,.019,14,8);
  return {upper:upper.build(),fore:fore.build(),paw:paw.build()};
}

function arm(b: MeshBuilder, look: Look, rig: Rig): void {
  const w = 0.03, d = 0.036, len = rig.arm, hand = 0.03;
  b.setInk('body').setPattern(PATTERN.none);
  b.setColor(look.top);
  if(feminine(look)){
    // Soft loose sleeves, gathered cuffs; retain the same paw centre for props.
    b.at(scaling(1,1,1.12),()=>smoothLathe(b,[[0,-len+hand-.003],[.015,-len+hand-.002],[.020,-len+hand+.014],[.021,-.040],[.019,-.012],[.014,.008],[0,.012]],{segments:16,crease:1.2}));
    b.setColor(look.core==='Kiki'?'#d6d3b8':look.core==='Nini'?'#e4eef4':'#e3cfdc');
    smoothLathe(b,[[.015,-len+hand-.003],[.016,-len+hand+.006]],{segments:16});
  }else b.box([-w / 2, -len + hand, -d / 2], [w / 2, 0.012, d / 2], { skip: ['bottom'] });
  b.setColor(look.skin);
  // The hand: a little round mitten out of the sleeve (a box's corners read as a block close up).
  b.box([-w / 2, -len + hand * 0.55, -d / 2], [w / 2, -len + hand, d / 2], { skip: ['top', 'bottom'] });
  smoothBall(b, 0, -len + hand * 0.45, 0, w * 0.62, hand * 0.5, d * 0.55, 5, 3);
}

// Relaxed clothing silhouettes with slight front ease, not a sculpted body bulge.
function garmentEase(look:Look):number{return look.core==='Lumi'?.008:look.core==='Nini'?.006:.004;}
function garmentCurve(y:number):number{const t=Math.max(0,Math.min(1,(y-.15)/.12));return Math.sin(Math.PI*t)**2;}
function relaxedTop(b:MeshBuilder,look:Look,segs:number):void {
  const top=new MeshBuilder();
  top.setColor(look.top).setInk('body').setPattern(PATTERN.none);
  const profile: [number,number][] = look.core==='Nini'
    ? [[0,.105],[.078,.107],[.081,.119],[.075,.147],[.069,.18],[.067,.215],[.060,.245],[.042,.27],[.028,.283],[0,.29]]
    : look.core==='Kiki'
    ? [[0,.139],[.069,.140],[.071,.153],[.068,.181],[.070,.217],[.061,.245],[.044,.269],[.028,.283],[0,.29]]
    : [[0,.101],[.078,.103],[.080,.116],[.074,.149],[.068,.18],[.066,.217],[.060,.245],[.040,.27],[.028,.283],[0,.29]];
  smoothLathe(top,profile,{segments:segs,crease:1.2});
  const mesh=top.build(),depth=garmentEase(look);
  for(let i=0;i<mesh.position.length;i+=3){
    const y=mesh.position[i+1]!,z=mesh.position[i+2]!;
    if(z<=0||y<=.15||y>=.27)continue;
    const t=(y-.15)/.12,ratio=z/.07,a=depth*garmentCurve(y);
    const dy=depth*Math.PI*Math.sin(2*Math.PI*t)/.12*ratio*ratio;
    const dz=1+2*a*z/(.07*.07);
    mesh.position[i+2]=z+a*ratio*ratio;
    const nx=mesh.normal[i]!,nz=mesh.normal[i+2]!/dz,ny=mesh.normal[i+1]!-dy*nz;
    const len=Math.hypot(nx,ny,nz)||1;
    mesh.normal[i]=nx/len;mesh.normal[i+1]=ny/len;mesh.normal[i+2]=nz/len;
  }
  b.add(mesh);
}
function body(b: MeshBuilder, look: Look, rig: Rig, splitHead=false): void {
  const g = look.girth;
  const segs = look.core?20:10;
  b.setInk('body').setPattern(PATTERN.none);
  // The torso: a bean, a little flatter front to back than side to side; smooth along its profile as
  // well as round it, so it shades in soft bands instead of rings.
  b.at(scaling(g, 1, 0.8), () => {
    if (feminine(look)) {
      const kiki=look.core==='Kiki',nini=look.core==='Nini';
      b.setColor(look.bottom);
      smoothLathe(b,[[0,.098],[.052,.103],[.059,.128],[.059,.15],[.055,.169]],{segments:segs,crease:1.2});
      relaxedTop(b,look,segs);
      // Soft contrasting hems. Short enough to leave hip/leg articulation free.
      b.setColor(nini?'#dbe9f2':kiki?'#d6d3b8':'#d7bdcf');
      const hem=kiki?.070:.080,y=kiki?.145:nini?.112:.108;
      smoothLathe(b,[[hem-.002,y-.005],[hem+.001,y],[hem,y+.007]],{segments:segs,crease:1.2});
      // Small Peter Pan collar / fleece collar / scarf base, using curved geometry.
      b.setColor(nini?'#f5f3e9':kiki?'#d6d3b8':'#e4ccd9');
      smoothLathe(b,[[.031,.269],[.038,.277],[.032,.284]],{segments:segs,crease:1.2});
    } else if (look.dress) {
      b.setColor(look.top);
      smoothLathe(b, [[0, 0.062], [0.082, 0.066], [0.074, 0.12], [0.056, 0.2], [0.05, 0.25], [0.03, 0.283], [0, 0.29]], { segments: segs, crease: 1.2 });
    } else {
      b.setColor(look.bottom);
      smoothLathe(b, [[0, 0.098], [0.05, 0.102], [0.058, 0.152]], { segments: segs, crease: 1.2 });
      b.setColor(look.top);
      smoothLathe(b, [[0.058, 0.152], [0.057, 0.21], [0.05, 0.25], [0.03, 0.283], [0, 0.29]], { segments: segs, crease: 1.2 });
    }
  });
  if (look.species) {
    if(!splitHead)animalHead(b, look, rig);
    else animalTail(b,look,rig);
    coreAccessories(b,look,splitHead);
    return;
  }
  // The head and its hair: one soft body (src/gen/soft.ts), so the pen draws the round of the head
  // and nothing across the face or where the hair lies on it; the hair is its colour, not a line.
  const r = rig.head, cy = rig.headY;
  const hs = HEAD_SEGMENTS;
  const hr = r * 1.08;
  soft(b, { ink: 'head' }, (s) => {
    const tilt = (rad: number, fn: () => void): void => {
      s.at(compose(translation(0, cy, 0), rotationX(-rad), translation(0, -cy, 0)), fn);
    };
    s.b.setColor(look.skin);
    s.ball(0, cy, 0, r, r, r, hs, 6);
    s.b.setColor(look.hair);
    switch (look.hairStyle) {
      case 'short':
        tilt(0.42, () => s.b.lathe(arc(hr, cy, 0, 1.55, 4), { segments: hs }));
        break;
      case 'bob':
        tilt(0.62, () => s.b.lathe(arc(hr * 1.03, cy, 0, 1.95, 5), { segments: hs }));
        break;
      case 'bun':
        tilt(0.42, () => s.b.lathe(arc(hr, cy, 0, 1.55, 4), { segments: hs }));
        s.ball(0, cy + r * 0.86, -r * 0.62, r * 0.42, r * 0.42, r * 0.42, 8, 5);
        break;
      case 'long':
        tilt(0.5, () => s.b.lathe(arc(hr, cy, 0, 1.7, 4), { segments: hs }));
        // Down the back to the shoulders: the back half of a sleeve, shaded as one with the head.
        s.hold(0, cy - r * 0.55, -r * 0.1, hr, r * 1.45, hr);
        s.b.lathe([[hr * 0.86, rig.shoulderY - 0.012], [hr * 1.02, cy - r * 0.3], [hr, cy + r * 0.2]], { segments: hs, start: Math.PI + 0.25, sweep: Math.PI - 0.5 });
        break;
      case 'bald':
        break;
    }
    // A cap's crown and a woolly hat sit close on the head like hair: part of its round.
    if (look.hat === 'cap') {
      s.b.setColor(look.hatColor);
      tilt(0.16, () => s.b.lathe(arc(hr * 1.06, cy, 0, 1.25, 4), { segments: hs }));
    } else if (look.hat === 'bobble') {
      s.b.setColor(look.hatColor);
      tilt(0.2, () => s.b.lathe([[hr * 1.08, cy + r * 0.28], [hr * 1.02, cy + r * 0.6], [hr * 0.6, cy + r + 0.018], [0, cy + r + 0.03]], { segments: hs }));
    }
  });
  if (look.hat !== 'none') {
    // Hats that stand off the head keep their own edges: a brim is drawn on purpose.
    b.setInk('head').setColor(look.hatColor);
    const top = cy + r;
    if (look.hat === 'straw') {
      const y = top - r * 0.5;
      smoothLathe(b, [[r * 1.62, y], [r * 1.62, y + 0.012], [r * 0.86, y + 0.016], [r * 0.74, y + r * 0.62], [0, y + r * 0.7]], { segments: hs, crease: 0.9 });
      b.lathe([[0, y], [r * 1.62, y]], { segments: hs });
    } else if (look.hat === 'cap') {
      b.box([-r * 0.62, cy + r * 0.34, r * 0.5], [r * 0.62, cy + r * 0.46, r * 1.5]);
    } else if (look.hat === 'helmet') {
      // L36: a soldier's kettle hat: a round iron crown with a wide brim, and a little spike on top.
      const y = cy + r * 0.18;
      smoothLathe(b, [[r * 1.45, y], [r * 1.45, y + 0.01], [r * 1.08, y + 0.014], [r * 1.08, y + r * 0.55], [r * 0.7, top + 0.012], [0, top + 0.02]], { segments: hs, crease: 0.9 });
      b.lathe([[0, y], [r * 1.45, y]], { segments: hs });
      b.lathe([[0.008, top + 0.018], [0, top + 0.05]], { segments: 5 });
    } else if (look.hat === 'bobble') {
      b.setColor(PALETTE.white);
      smoothBall(b, 0, top + 0.04, -0.01, r * 0.3, r * 0.3, r * 0.3, 7, 4);
    }
  }
}

/** Animal Town: rigid head and tail geometry, preserving the original five-piece rig. */
function animalHead(b: MeshBuilder, look: Look, rig: Rig, split=false): void {
  const r = rig.head, y = rig.headY, species = look.species!;
  const ball = (x: number, yy: number, z: number, a: number, h: number, d: number, color: string): void => {
    b.setColor(color);
    smoothBall(b, x*r, y+yy*r, z*r, a*r, h*r, d*r, 10, 6);
  };
  const fur = look.skin, cream = species === 'fox' ? '#f8e4ca' : '#e8c6a5';
  b.setInk('head').setPattern(PATTERN.none);
  // Authored silhouettes, not a generic male/female shape multiplier.
  const shape=look.core==='Momo'?[1.15,.88,1.13]:look.core==='Coco'?[1.12,1.04,.98]:look.core==='Ollie'?[1.06,.96,1.02]:look.core==='Milo'?[1.16,1.00,1.03]:look.core==='Nini'?[1.04,1.02,.96]:look.core==='Kiki'?[1.08,.93,.96]:look.core==='Pip'?[1.15,.97,1.00]:look.core==='Lumi'?[1.03,1.04,1.00]:[1.10,.98,.98];
  ball(0,0,0,shape[0]!,shape[1]!,shape[2]!,fur);
  // Distinct hair/fur silhouettes visible from the orbit camera.
  if(look.core==='Milo'){
    ball(-.18,.91,.18,.32,.16,.32,'#9d704c');
    ball(.14,.98,.13,.25,.16,.27,'#a77b57');
  }else if(look.core==='Nini'){
    ball(-.22,.82,.43,.40,.17,.24,'#eee0d6');
    ball(.10,.89,.37,.30,.14,.22,'#f6e9df');
    // Small blue enamel hair clip.
    ball(-.52,.77,.58,.16,.055,.07,'#6f96b7');
    ball(-.81,.30,-.12,.26,.52,.30,'#e9d9cd');
    ball(.81,.30,-.12,.26,.52,.30,'#e9d9cd');
  }else if(look.core==='Kiki'){
    ball(-.35,.76,.48,.32,.19,.25,'#777d8c');
    ball(.06,.81,.39,.30,.16,.24,'#aeb1bd');
    ball(-.73,.42,-.12,.29,.43,.32,'#777d8c');
  }else if(look.core==='Pip'){
    ball(-.20,.83,.38,.38,.20,.24,'#bd8858');
    ball(.19,.90,.35,.28,.17,.25,'#d8aa76');
  }else if(look.core==='Lumi'){
    ball(-.28,.80,.43,.40,.20,.25,'#c9753e');
    ball(.17,.91,.26,.35,.19,.27,'#e49855');
    // Side-swept long fur locks follow the independent head, down to the neck.
    ball(-.86,.09,-.21,.25,.78,.34,'#c9753e');
    ball(.78,-.02,-.24,.24,.68,.30,'#dc884b');
    ball(-.73,.73,.22,.15,.075,.095,'#bca0ce');
  }
  for (const side of [-1,1]) {
    const rabbit = species === 'rabbit', pointed = species === 'cat' || species === 'fox';
    const ex = side*(rabbit ? 0.48 : 0.76);
    const ey = rabbit ? 1.48 : pointed ? 0.92 : 0.74;
    const eh = rabbit ? 0.85 : pointed ? 0.53 : species === 'capybara' ? 0.23 : 0.37;
    if(species==='owl'){
      ball(side*.66,.79,-.04,.22,.26,.26,fur);ball(side*.43,.09,.79,.43,.49,.23,'#f1e1cc');
    }else if(species==='otter'){
      ball(side*.83,.46,-.04,.24,.25,.19,fur);ball(side*.83,.46,.10,.13,.14,.08,'#d7ac88');
    }else if (species === 'dog') {
      ball(side*1.02,-.10,-.06,.31,.78,.30,'#916344');
    } else if (pointed) {
      b.setColor(fur);
      b.at(translation(ex*r,y+(ey-eh*0.55)*r,0), () => smoothLathe(b, [[0,0],[r*0.35,0],[r*0.24,r*eh],[0,r*eh*1.9]], { segments: 6, crease: 1.2 }));
    } else ball(ex,ey,0, rabbit ? 0.25 : 0.34,eh,0.24,fur);
    if(species!=='dog'&&species!=='owl'&&species!=='otter') ball(ex,ey,0.18,rabbit ? 0.13 : 0.18,eh*0.68,0.09,'#d6a69a');
    const eyeH=look.core==='Nini'?.175:look.core==='Kiki'?.135:look.core==='Lumi'?.16:.13;
    const eyeW=look.core==='Kiki'?.134:look.core==='Milo'?.095:.105;
    if(!split){ball(side*.43,.10,.91,eyeW,eyeH,.075,'#302a29');
    ball(side*.46,.15,.97,.028,.035,.025,'#fff8ed');}
    if(look.core==='Milo'||look.core==='Pip'){
      ball(side*.44,.33,.88,.17,.041,.047,look.core==='Milo'?'#805b3d':'#986a44');
    }else if(look.core==='Lumi'){
      ball(side*.54,.22,.93,.08,.035,.045,'#50392f');
    }
    if(feminine(look)){
      const blush=look.core==='Nini'?'#e8b9b5':look.core==='Kiki'?'#bd9ca3':'#e9aa81';
      ball(side*.65,-.18,.79,.145,.073,.044,blush);
      if(look.core==='Lumi'){
        // Small gold studs below the ears, not at the moving eye.
        ball(side*.89,.62,.31,.077,.077,.058,'#e4bd78');
      }else if(look.core==='Kiki'){
        ball(side*.87,.54,.35,.066,.066,.048,'#cad0c9');
      }
    }else if(look.core==='Pip')ball(side*.67,-.17,.82,.13,.067,.039,'#ca926c');
  }
  const capy = species === 'capybara';
  if(species==='owl'){ball(0,-.27,1.01,.17,.21,.23,'#ce9551');ball(0,-.38,1.13,.095,.08,.09,'#b77c3d');}
  else {ball(0,-0.34,0.81,capy ? 0.64 : 0.48,capy ? 0.36 : 0.31,capy ? 0.52 : 0.32,cream);ball(0,-0.23,capy ? 1.28 : 1.11,0.15,0.095,0.09,'#49352e');}
  if (look.hat !== 'none') {
    const crown = species === 'rabbit' ? 0.93 : 1.04;
    ball(0,crown,-0.12,0.48,0.24,0.43,look.hatColor);
    if (look.hat === 'cap') ball(0,crown-0.12,0.32,0.42,0.055,0.38,look.hatColor);
    if (look.hat === 'bobble') ball(0,crown+0.28,-0.12,0.13,0.13,0.13,'#f7e9d7');
  }
  if(!split)animalTail(b,look,rig);
}
function animalTail(b:MeshBuilder,look:Look,rig:Rig):void {
  const r=rig.head,y=rig.headY,species=look.species!,fur=look.skin,cream=species==='fox'?'#f8e4ca':'#e8c6a5';
  const ball=(x:number,yy:number,z:number,a:number,h:number,d:number,color:string)=>{b.setColor(color);smoothBall(b,x*r,y+yy*r,z*r,a*r,h*r,d*r,10,6);};
  b.setInk('body');
  if (species === 'fox' || species === 'cat') {
    ball(0,-2.0,-0.92,species === 'fox' ? 0.36 : 0.16,0.56,species === 'fox' ? 0.68 : 0.43,fur);
    if (species === 'fox') ball(0,-1.79,-1.43,0.23,0.28,0.29,cream);
  } else if (species === 'rabbit') {
    ball(0,-2.05,-0.72,0.28,0.28,0.28,'#fff2df');
  } else if(species==='dog') ball(0,-1.95,-.96,.18,.38,.47,'#916344');
  else if(species==='otter'){ball(0,-2.0,-1.0,.24,.28,.65,fur);ball(0,-2.05,-1.52,.14,.16,.35,fur);}
  else if(species==='owl')ball(0,-1.94,-.85,.32,.45,.28,'#98836d');
}

/** Signature occupational details, attached to the rigid torso. */
function coreAccessories(b:MeshBuilder,look:Look,splitHead=false):void {
 if(!look.core)return;
 const rect=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{
   // Keep forward-facing accessories outside the tailored clothing surface.
   const lift=z>0&&feminine(look)?garmentEase(look)*.8*garmentCurve(y+h*.5):0;
   z+=lift;
   b.setInk('signature-'+c).setColor(c).box([x-w/2,y,z-d/2],[x+w/2,y+h,z+d/2]);
 };
 if(look.core==='Milo'){
   rect('#e9dbbe',0,.14,.048,.079,.10,.018);
   for(const x of [-.027,.027])rect('#e9dbbe',x,.22,.039,.012,.052,.012);
   rect('#75563c',0,.163,.061,.035,.026,.009);
 }else if(look.core==='Nini'){
   if(!splitHead)coreGlasses(b,look);
   b.setInk('collar').setColor('#f5f3e9');
   for(const x of [-.020,.020])smoothBall(b,x,.252,.046,.023,.012,.012,14,6);
   // Cream patch pockets and rounded buttons.
   for(const x of [-.037,.037]){
     b.setColor('#dce9f1');smoothBall(b,x,.143,.043,.018,.022,.008,14,6);
   }
   for(const yy of [.182,.209,.236]){b.setColor('#f5f3e9');smoothBall(b,0,yy,.061,.007,.007,.004,12,5);}
   rect('#eaf5f5',.030,.210,.054,.018,.024,.006);
 }else if(look.core==='Kiki'){
   // Small rounded hiking backpack and padded straps.
   b.setInk('backpack').setColor('#344e40');smoothBall(b,0,.199,-.066,.046,.057,.030,18,8);
   b.setColor('#dbbc79');smoothBall(b,0,.217,-.090,.036,.020,.012,14,6);
   for(const x of [-.037,.037])for(let j=0;j<8;j++)rect('#405a46',x,.171+j*.010,.047,.012,.011,.009);
   for(const x of [-.037,.037]){b.setColor('#b3c6a8');smoothBall(b,x,.166,.044,.021,.018,.008,14,6);}
   for(let j=0;j<8;j++)rect('#d6d3b8',0,.166+j*.010,.062,.006,.011,.006);
   // Tiny warm yellow trail badge.
   b.setColor('#e3ba76');smoothBall(b,.036,.232,.051,.010,.010,.004,12,6);
 }else if(look.core==='Pip'){
   rect('#627c9d',0,.14,.05,.085,.068,.014);
   for(const x of [-.029,.029])rect('#627c9d',x,.20,.042,.014,.064,.014);
   rect('#f4dca0',0,.164,.061,.038,.024,.008);
   rect('#47617b',.044,.145,.044,.022,.042,.015);
 }else if(look.core==='Momo'){
   rect('#687f66',0,.14,.052,.09,.105,.015);for(const x of [-.028,.028])rect('#687f66',x,.22,.047,.012,.052,.012);rect('#f2ddb4',0,.17,.064,.036,.026,.008);
 }else if(look.core==='Coco'){
   if(!splitHead)coreGlasses(b,look);for(const x of [-.026,.026])rect('#eee0c7',x,.234,.048,.031,.026,.01);for(const y of [.17,.20,.23])rect('#eee0c7',0,y,.059,.009,.009,.008);
 }else if(look.core==='Ollie'){
   for(const x of [-.034,.034])rect('#e1ba77',x,.14,.051,.025,.115,.013);rect('#e1ba77',0,.16,.059,.079,.037,.014);rect('#e8e1ce',0,.213,.062,.037,.023,.009);
 }else if(look.core==='Lumi'){
   for(const x of [-.032,.032])for(let j=0;j<8;j++)rect('#3a323d',x,.19+j*.010,.047,.009,.011,.01);
   // Camera geometry is rendered as a separate prop on the neck strap or in the paws.
   rect('#e2c5b9',0,.242,.040,.052,.017,.012);
   // Layered scarf and coat belt, camera remains unobstructed.
   b.setColor('#d5b9ca').setInk('scarf');
   smoothBall(b,-.023,.254,.036,.049,.015,.022,14,6);
   smoothBall(b,.027,.235,.049,.015,.030,.011,12,6);
   b.setColor('#efd9e3');smoothBall(b,-.037,.139,.046,.019,.018,.008,14,6);
   b.setColor('#efd9e3');smoothBall(b,.037,.139,.046,.019,.018,.008,14,6);
 }
}

function coreGlasses(b:MeshBuilder,look:Look):void {
 if(look.core!=='Nini'&&look.core!=='Coco')return;
 const r=rigOf(look).head,y=rigOf(look).headY+.009,z=r*1.06;
 const rect=(x:number,yy:number,w:number,h:number)=>{b.setInk('glasses').setColor('#455b76').box([x-w/2,yy,z-.006],[x+w/2,yy+h,z+.006]);};
 for(const x of [-r*.43,r*.43]){
   rect(x,y-.021,.047,.006);rect(x,y+.020,.047,.006);
   for(const dx of [-.023,.023])rect(x+dx,y-.021,.006,.047);
 }
 rect(0,y,.032,.006);
}
/** Separate head and eyes for the five core residents; legacy static figures remain unchanged. */
export function buildCoreFace(look:Look,ink:number|string):{head:MeshData;eyes:MeshData;smile:MeshData}{
 const rig=rigOf(look),r=rig.head,y=rig.headY;
 const head=new MeshBuilder({ink});animalHead(head,look,rig,true);coreGlasses(head,look);
 const eyes=new MeshBuilder({ink});eyes.setInk('eyes').setPattern(PATTERN.none);
 const eh=look.core==='Nini'?.175:look.core==='Kiki'?.135:look.core==='Lumi'?.16:.13;
 const ew=look.core==='Kiki'?.134:look.core==='Milo'?.095:.105;
 for(const side of [-1,1]){
   eyes.setColor('#302a29');smoothBall(eyes,side*.43*r,y+.10*r,.91*r,ew*r,eh*r,.075*r,12,6);
   eyes.setColor('#fff8ed');smoothBall(eyes,side*.46*r,y+.15*r,.97*r,.028*r,.035*r,.025*r,8,4);
   if(feminine(look)){
     // Upper eye contour and two tapered lashes are part of the blinking eye mesh.
     eyes.setColor('#44343b');
     for(let j=0;j<6;j++){
       const t=j/5,x=side*(.43+ew*(t-.5)*2),yy=.10+eh*Math.sqrt(Math.max(0,1-(2*t-1)**2));
       smoothBall(eyes,x*r,y+yy*r,.962*r,.033*r,.023*r,.027*r,8,4);
     }
     for(let j=0;j<2;j++)for(let k=0;k<4;k++){
       const t=k/3,x=side*(.43+ew*.8+.035*j+.085*t),yy=.10+eh*.63+.035*j+.065*t;
       const size=(.025-.013*t)*r;
       smoothBall(eyes,x*r,y+yy*r,.962*r,size,size,.020*r,8,4);
     }
   }
 }
 const smile=new MeshBuilder({ink});smile.setInk('smile').setColor('#62463b');
 for(let i=0;i<9;i++){
   const x=(i-4)*.04,yy=-.55+.9*x*x,z=1.09-.7*x*x;
   smoothBall(smile,x*r,y+yy*r,z*r,.038*r,.023*r,.018*r,8,4);
 }
 return {head:head.build(),eyes:eyes.build(),smile:smile.build()};
}

/** Round a head: enough sides that its outline reads round close up (fly mode), few enough for a crowd. */
const HEAD_SEGMENTS = 12;

/**
 * The five pieces of one person. `ink` namespaces the ink groups: pass the
 * person's id, so two people standing together get a line between them.
 */
export function buildPerson(look: Look, ink: number | string, splitHead=false): PersonMeshes {
  const rig = rigOf(look);
  const piece = (draw: (b: MeshBuilder) => void): MeshData => {
    const b = new MeshBuilder({ ink });
    draw(b);
    return b.build();
  };
  return {
    body: piece((b) => body(b, look, rig, splitHead&&!!look.core)),
    legL: piece((b) => leg(b, look, rig)),
    legR: piece((b) => leg(b, look, rig)),
    armL: piece((b) => arm(b, look, rig)),
    armR: piece((b) => arm(b, look, rig)),
  };
}

/** The order of the pieces wherever they are listed (rig matrices, handles). */
export const PIECES = ['body', 'legL', 'legR', 'armL', 'armR'] as const;
export type Piece = (typeof PIECES)[number];

/** One mesh of a whole person, each piece placed by its matrix (PIECES order): for the static part. */
export function assemblePerson(meshes: PersonMeshes, matrices: readonly Mat4Like[], into: MeshBuilder): MeshBuilder {
  PIECES.forEach((p, i) => into.add(meshes[p], matrices[i]));
  return into;
}
