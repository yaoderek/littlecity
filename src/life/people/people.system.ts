// The people system (People, Stage 3): runs the crowd (crowd.ts) and draws
// it. One system for the whole town, because who walks where is a town-wide
// matter (routes, queues, who is home), not one actor's.
//
// Drawing: each person is five rigid pieces (src/parts/people/person.ts)
// spawned on the stage, posed every frame with matrices (pose.ts). Nothing
// is re-meshed while they walk. The `resident` actors the plan places at
// each front door are the same people standing still; this system hides
// those instances and draws its own, so a town shown without life still has
// its residents at their doors.

import { shipInFor } from '../ships/news';
import {HARBOR,WHIZWAVE_SPORT} from '@/core/animal-layout';
import {createHarborVisitors} from './harbor-visitors';
import {updateHarborArt,disposeHarborArt,type HarborArt} from '@/render/harbor-life';
import { DIR4, key, keyX, keyZ, SEA_Y } from '@/core/grid';
import type { Mat4Like } from '@/core/mat4';
import { defineSystem, type InstanceHandle, type LifeStage, type Signals, type SignalsDriver } from '@/life/api';
import { MeshBuilder, type MeshData } from '@/gen/mesh';
import { bubbleMesh, kiteMesh, lineMesh, TOOL_PIECE, toolMesh, UMBRELLAS, type Tool } from '@/parts/people/extras';
import { buildPerson, buildCoreFace, buildArticulatedArm, DESIGN_HEIGHT, lookOf, PIECES, rigOf, CORE_CAST, coreLook, bindCoreProfile, type Look, type Rig } from '@/parts/people/person';
import { poseOf, rigMatrices, sitDrop } from '@/parts/people/pose';
import type { NavDoor } from '@/resolve/plan';
import { PEOPLE, PERSON } from '@/style/people';
import { obstaclesOf, setCrowd, setDoorTable } from '../doors/table';
import { deferLamp, lightLamp } from '../dusk/lamps.system';
import { easeIn } from '../motion/ease';
import { setOccupied } from '../dusk/occupancy';
import { type Crowd, type Person } from './crowd';
import { MENU, type Drink, type BrewStage } from './rustle';
import { RUSTLE_LAYOUT as R, STUDIO_DISPLAY as D, STUDIO_PROTOTYPE as P, VENUE_SITES, venueCells, CAFE_STOPS, BREW_CONTACTS, WORK_CONTACTS, PICKUP_TRAY, PICKUP_GRIP, pickupCupBlend } from '@/core/animal-layout';
import { civicAt,civicOccupant,homePose } from '@/core/civic-layout';
import type { LabStage,LabSnapshot } from './ai-lab';
import type { DroneSnapshot } from './rooftop';
import { CONTRACTS } from './collaboration';
import type { OutdoorStage } from './whizwave';
import { TOYS,type Toy,type StudioStage,type StudioSnapshot } from './studio';
import type { PhotoStage } from './photography';
import { createLivingTown, type LivingTown } from '../town';
import { seasonOf, weatherOf } from '../season';
import { restingMesh } from '@/parts/people/loads';
import { place } from '../motion/pose';
import { fxOf } from '../fx/fx';
import { raiderScale } from '../raid/far';
import { markCensusReady, recordHome } from './home';
import { carriedMesh, HEAVY, HOLD_OF, holdAnchor, NOT_GROWN } from '@/parts/people/loads';
import { fineryLook, fineryMesh, isFinery } from '@/parts/people/finery';
import { beachLook, beachMesh, isBeachWear } from '@/parts/people/beachwear';
import { applyHold } from '@/parts/people/hands';
import { coffeeGesture, coffeeGripMatrix } from '@/parts/people/coffee-grip';
import { coreMotion,faceMotion,faceMatrices } from '@/parts/people/core-motion';
import { articulatedArm,armAngles,reachArm } from '@/parts/people/articulated-arm';
import { barbarianLook, barbarianMesh, isBarbarian, raiderGear } from '@/parts/people/barbarian';
import type { Load } from './errand';
import { scaresOf } from '../birds/scare';
import { cloudMesh, dazeStarMesh, popMesh, POPS, swearMesh, type PopKind } from '@/parts/people/scuffle-art';
import { rand } from '@/core/rand';
import { LOADS, SCUFFLE } from '@/style/town-life';
import type { Scuffle } from './scuffle';

declare module '@/life/api' {
  interface SignalEvents {
    /** L50: a scuffle started or ended at (x, z). */
    scuffle: { x: number; z: number; what: 'start' | 'end' };
  }
}

/** L50: what is drawn for the scuffle going on (one at a time). */
interface ScuffleArt {
  n: number;
  clouds: InstanceHandle[];
  pops: { kind: PopKind; h: InstanceHandle }[];
  swears: InstanceHandle[];
  stars: InstanceHandle[];
  /** What the two set down before it started, lying beside where they stood. */
  setDown: InstanceHandle[];
  tick: number;
}
const artMeshes: { clouds?: MeshData[]; pops?: Map<PopKind, MeshData>; swears?: MeshData[]; star?: MeshData } = {};
const HIDE: Mat4Like = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -50, 0, 1];

function releaseArt(a: ScuffleArt): void {
  for (const h of a.clouds) h.release();
  for (const p of a.pops) p.h.release();
  for (const h of a.swears) h.release();
  for (const h of a.stars) h.release();
  for (const h of a.setDown) h.release();
}

function spawnArt(stage: LifeStage, n: number, s: Scuffle): ScuffleArt {
  artMeshes.clouds ??= [0, 1, 2].map((v) => cloudMesh(v, SCUFFLE.cloudR, SCUFFLE.cloudH));
  artMeshes.swears ??= [0, 1, 2, 3].map((v) => swearMesh(v));
  artMeshes.star ??= dazeStarMesh();
  if (!artMeshes.pops) {
    artMeshes.pops = new Map();
    for (const k of new Set(POPS)) artMeshes.pops.set(k, popMesh(k));
  }
  const hidden = (m: MeshData): InstanceHandle => {
    const h = stage.spawnMesh(m, HIDE);
    h.setVisible(false);
    return h;
  };
  return {
    n,
    clouds: artMeshes.clouds.map(hidden),
    pops: POPS.map((kind) => ({ kind, h: hidden(artMeshes.pops!.get(kind)!) })),
    swears: artMeshes.swears.map(hidden),
    stars: [0, 1, 2, 3, 4, 5].map(() => hidden(artMeshes.star!)),
    // Set down on the ground a step to the side, away from the cloud.
    setDown: [...s.setDown].map(([p, kind]) => {
      const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz) || 1;
      return stage.spawnMesh(restingMesh(kind), place(p.x + (dx / d) * 0.25 - (dz / d) * 0.15, p.y, p.z + (dz / d) * 0.25 + (dx / d) * 0.15, p.heading));
    }),
    tick: -1,
  };
}

/**
 * Which way the camera looks, to turn the swearing bubble to it: read from the app's debug handle
 * (window.__lc.view), the one place it is known; the default view where there is none (tests, shots).
 */
function cameraAngles(): { yaw: number; pitch: number } {
  type Angles = { yaw: number; pitch: number };
  const view = (globalThis as { __lc?: { view?: { getCamera?(): Angles; getEyeCamera?(): Angles | null } } }).__lc?.view;
  const deg = Math.PI / 180;
  // Fly mode's eye, while someone flies (its pitch is above the horizon, the orbit camera's below).
  const e = view?.getEyeCamera?.();
  if (e) return { yaw: e.yaw * deg, pitch: -e.pitch * deg };
  const c = view?.getCamera?.();
  return c ? { yaw: c.yaw * deg, pitch: c.pitch * deg } : { yaw: 45 * deg, pitch: 35 * deg };
}

/** How much bigger to draw a balloon from far off: 1 close in (zoom 6 and more, and fly mode), up to 1.8 from the whole island. */
function balloonScale(): number {
  const view = (globalThis as { __lc?: { view?: { getCamera?(): { zoom: number }; getEyeCamera?(): unknown } } }).__lc?.view;
  if (!view?.getCamera || view.getEyeCamera?.()) return 1;
  const z = view.getCamera().zoom;
  return 1 + 0.8 * Math.max(0, Math.min(1, (6 - z) / (6 - 1.6)));
}

/** A flat drawing (a balloon) at (x, y, z) turned square to the camera, scaled by `sc`: Ry(yaw) · Rx(-pitch) · S. */
function facing(x: number, y: number, z: number, cam: { yaw: number; pitch: number }, sc: number): Mat4Like {
  const c = Math.cos(cam.yaw), sn = Math.sin(cam.yaw), ct = Math.cos(cam.pitch), st = Math.sin(cam.pitch);
  return [c * sc, 0, -sn * sc, 0, -sn * st * sc, ct * sc, -c * st * sc, 0, sn * ct * sc, st * sc, c * ct * sc, 0, x, y, z, 1];
}

/** Poses the scuffle's drawings, on twos (SCUFFLE.drawRate). */
function drawArt(a: ScuffleArt, s: Scuffle, seconds: number): void {
  const tick = Math.floor(seconds * SCUFFLE.drawRate);
  if (tick === a.tick) return;
  a.tick = tick;
  const m = (x: number, y: number, z: number, yaw: number, sc: number, tilt = 0): Mat4Like => {
    const c = Math.cos(yaw), sn = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
    // Ry(yaw) · Rx(−tilt) · S: tilt > 0 turns +Z up toward the sky
    return [c * sc, 0, -sn * sc, 0, -sn * st * sc, ct * sc, -c * st * sc, 0, sn * ct * sc, st * sc, c * ct * sc, 0, x, y, z, 1];
  };
  const fight = s.phase === 'fight';
  // The cloud: one of three heaps at a time, turning; it pops up at the start and bursts at the end.
  const puff = s.phase === 'dazed' && s.t < 0.3;
  const show = fight || puff;
  const k = tick % 3;
  a.clouds.forEach((h, i) => {
    const on = show && i === k;
    h.setVisible(on);
    if (!on) return;
    const grow = Math.min(1, s.age / 0.18);
    let sc = grow < 1 ? 0.4 + grow * 0.75 : 1 + 0.06 * Math.sin(tick * 2.1);
    if (puff) sc = 1.15 + s.t * 1.2;
    const wob = Math.sin(tick * 1.7) * 0.04;
    h.setMatrix(m(s.cx, s.y + (puff ? 0.04 : Math.abs(wob)), s.cz, tick * 0.9 + (s.seed % 10), puff ? sc * 0.7 : sc));
  });
  // Pop-outs: a few at a time round the cloud, a new place every drawing.
  a.pops.forEach((p, i) => {
    const r = (what: string): number => rand(s.seed, 'pop', what, i, tick);
    const on = fight && s.age > 0.25 && s.t < s.fight - 0.2 && r('on') < 0.6;
    p.h.setVisible(on);
    if (!on) return;
    const ang = r('a') * Math.PI * 2;
    const out = SCUFFLE.cloudR * (0.85 + r('o') * 0.35);
    const y = s.y + 0.08 + r('y') * SCUFFLE.cloudH * 0.8;
    const yaw = Math.atan2(Math.cos(ang), Math.sin(ang));
    const tilt = p.kind === 'hat' ? 0.5 + r('t') : p.kind === 'star' ? 0 : (r('t') - 0.5) * 0.8;
    p.h.setMatrix(m(s.cx + Math.cos(ang) * out, y, s.cz + Math.sin(ang) * out, p.kind === 'star' ? tick * 0.7 : yaw, p.kind === 'star' ? 1.8 : 1.7, tilt));
  });
  // The swearing: a new row every SCUFFLE.swear seconds, turned to face the camera.
  const cam = cameraAngles();
  const which = Math.floor(s.age / SCUFFLE.swear) % a.swears.length;
  a.swears.forEach((h, i) => {
    const on = fight && s.age > 0.2 && i === which;
    h.setVisible(on);
    // Drawn bigger from farther off (as carried loads are), so its symbols still read in the builder's view.
    if (on) h.setMatrix(m(s.cx, s.y + SCUFFLE.cloudH + 0.1 + (tick % 2) * 0.015, s.cz, cam.yaw, 1.35 * balloonScale(), cam.pitch));
  });
  // Stars round the dazed heads.
  const dazed = s.phase === 'dazed' || (s.phase === 'up' && s.t < 0.4);
  a.stars.forEach((h, i) => {
    const who = i < 3 ? s.a : s.b;
    h.setVisible(dazed);
    if (!dazed) return;
    const head = who.y + (s.phase === 'dazed' ? 0.34 : 0.5);
    const ang = tick * 0.55 + (i % 3) * ((Math.PI * 2) / 3) + (i < 3 ? 0 : 1);
    h.setMatrix(m(who.x + Math.cos(ang) * 0.1, head + Math.sin(ang * 2) * 0.012, who.z + Math.sin(ang) * 0.1, -ang, 1));
  });
}

interface Drawn {
  cafeCup?: InstanceHandle | null;
  photoCamera?: InstanceHandle|null;
  cafeCupDrink?: Drink;
  brewProp?: {kind:string;handle:InstanceHandle}|null;
  brewFx?: InstanceHandle|null;
  brewFxKind?: string;
  face?: {head:InstanceHandle;eyes:InstanceHandle;smile:InstanceHandle}|null;
  jointArms?: {upper:InstanceHandle;fore:InstanceHandle;paw:InstanceHandle}[]|null;
  look: Look;
  rig: Rig;
  handles: InstanceHandle[] | null;
  shown: boolean;
  /** What was last sent to the stage, to leave a still figure alone. */
  last: Float32Array;
  /** The chat bubble over their head while they talk. */
  bubble: InstanceHandle | null;
  /** A child's kite and its line (L28). */
  kite: { kite: InstanceHandle; line: InstanceHandle } | null;
  /** What they hold for their work: a broom, a rod, a sack… */
  tool: { kind: Tool; handle: InstanceHandle } | null;
  /** What they carry on an errand (L51 and up). */
  load: { kind: Load; handle: InstanceHandle } | null;
  /** Their everyday look, and the costume the drawing is in now (L57). */
  base: Look;
  costume: Person['costume'];
  /** L50: the hat knocked askew in a scuffle, drawn on its own. */
  askew: InstanceHandle | null;
  /** L57: wedding finery over the figure (a top hat, a veil and train…), placed with the body. */
  finery?: InstanceHandle | null;
  /** Seasons: wrapped up for the cold (a coat and a woolly hat). */
  wrapped?: boolean;
  /** Mischief: drawn without the hat (knocked off). */
  hatless?: boolean;
  /** The broom's stroke last drawn (a puff of dust at each). */
  stroke: number;
}

/**
 * Mischief: people in the air are drawn this many times a second, place and pose together (the rest of the crowd
 * PERSON.drawRate). Every frame: a body on a fast arc stepped at a lower rate, or its limbs held while it moved,
 * read as a strobe (Derek: "very obviously wrong").
 */
const FLY_RATE = 60;
let flyTick = -1;

/** Seasons: what the sky is doing, read once a frame in update (draw() has no signals). */
const sky = { rain: 0, cold: 0 };

/** Seasons: wrapped up for the cold: most put on a woolly hat, many a long coat. Each by their own seed. */
export function wrapLook(look: Look, id: string): Look {
  const r = (k: string): number => rand(0, id, 'wrap', k);
  const warm = ['#c8524a', '#e3b04b', '#5f8f6a', '#4f6fa8', '#8a5a8f'];
  const hat = look.hat === 'helmet' || look.hat === 'cap' ? look.hat : r('hat') < 0.78 ? 'bobble' : look.hat === 'straw' ? 'none' : look.hat;
  return { ...look, hat, hatColor: hat === 'bobble' ? warm[Math.floor(r('colour') * warm.length)]! : look.hatColor, dress: look.dress || (!look.child && r('coat') < 0.5) };
}

const loadM = new Float32Array(16);
/**
 * How much bigger to draw what people carry, from how far off the camera is: 1 close in (zoom 6 and
 * more), up to LOADS.far from the whole-island view. Read from the app's view (window.__lc), as the
 * scuffle's bubble does; 1 where there is none (tests, shots without the app).
 */
function loadScale(): number {
  const z = (globalThis as { __lc?: { view?: { getCamera?(): { zoom: number } } } }).__lc?.view?.getCamera?.().zoom;
  if (z === undefined) return 1;
  return 1 + (LOADS.far - 1) * Math.max(0, Math.min(1, (6 - z) / (6 - 1.6)));
}

/** L57: dressed for a wedding (finery.ts: the bride in white, the groom in black, …). */
export function costumeLook(base: Look, costume: Person['costume'], id = ''): Look {
  if (isFinery(costume)) return fineryLook(base, costume, id);
  // L63: dressed for the beach.
  if (isBeachWear(costume)) return beachLook(base, costume, id);
  // L50: after a scuffle the hat sits askew (drawn on its own, tipped; see draw()).
  if (costume === 'askew') return { ...base, hat: 'none' };
  // The raid: a raider (barbarian.ts).
  if (isBarbarian(costume)) return barbarianLook(base, costume);
  return base;
}

/** The tool in a person's hands now, from their pose and their job, or null. */
export function toolOf(p: Person, pose: string): Tool | null {
  if (pose === 'mow') return 'scythe';
  // The playing field: a racket or a mallet for the whole game (src/life/field).
  const tag = p.mode === 'linger' ? p.goal?.errand?.tag : undefined;
  if (tag === 'field:racket'||p.mode==='linger'&&p.goal?.outdoorStop==='badminton'&&(pose==='swing'||pose==='ready')) return 'racket';
  if (tag === 'field:mallet') return 'mallet';
  // L63: a book in a deckchair, a spade at a sandcastle.
  if (pose === 'read') return 'book';
  if (pose === 'dig') return 'spade';
  // An errand's load fills their hands (loads.ts draws it): no other tool while it does.
  if (p.load) return null;
  // The raid: a townsperson taking on a raider, with a broom or a frying pan held up.
  const chase = p.goal?.errand?.tag;
  if (chase === 'chase:brawl' && !p.load) return rand(0, p.id, 'pan') < 0.5 ? 'pan' : 'broom';
  // The raid: a raider's brand, axe or club held up, the chief's standard (barbarian.ts).
  if (isBarbarian(p.costume) && pose !== 'sit' && pose !== 'lie' && pose !== 'dust') return raiderGear(p.costume);
  if (pose === 'hammer') return 'hammer';
  if (pose === 'juggle') return Math.floor(p.poseTime * 5) % 2 === 0 ? 'balls-a' : 'balls-b';
  const job = p.work?.job;
  const atWork = p.mode === 'linger' && p.goal?.haunt?.type === 'workplace';
  if (pose === 'sweep') return 'broom';
  if (pose === 'fish') return 'rod';
  if (pose === 'tend') return 'can';
  if (job === 'lamplighter' && (p.brisk || atWork)) return pose === 'wave' ? 'reach' : 'pole';
  if (pose === 'walk' && p.carrying) return job === 'baker' ? 'tray' : 'sack';
  if (pose === 'carry') return job === 'miller' ? 'sack' : 'tray';
  return null;
}

const toolMeshes = new Map<Tool, MeshData>();

interface State {
  harbor:HarborArt; harborPresent:boolean; sportPresent:boolean; animalTown:boolean; tourists:ReturnType<typeof createHarborVisitors>;
  drone?:InstanceHandle;
  droneRotors?:InstanceHandle[];
  robot?: InstanceHandle;
  robotLamp?: InstanceHandle;
  studioPresent?: boolean;
  poolPresent?:boolean;
  rustlePresent?:boolean;
  labPresent?:boolean;
  deliveredDisplay?:Map<string,InstanceHandle>;
  poolRipples?:InstanceHandle[];
  roofExhibit?:{toy:Toy;handle:InstanceHandle};
  carryingExhibit?:{toy:Toy;handle:InstanceHandle};
  studioDisplay?: Map<Toy,InstanceHandle>;
  studioPrototype?: {id:string;handle:InstanceHandle};
  crowd: Crowd;
  /** The crowd with the town's chains on it (L51 and up). */
  town: LivingTown;
  drawn: Map<Person, Drawn>;
  bubbleMesh: MeshData | null;
  lineMesh: MeshData | null;
  /** The plan's own resident instances, kept hidden. */
  standIns: InstanceHandle[];
  /** The drawing last shown (see update), and whether the town changed since, which draws at once. */
  tick: number;
  fresh: boolean;
  unsubscribe: () => void;
  /** L50: the scuffle's drawings, while one is on. */
  art: ScuffleArt | null;
}

/** The five pieces' matrices, then (slot 5) a long tool's, in the figure's frame and in the world. */
const local = new Float32Array(96);
const world = new Float32Array(96);
const IDENTITY: Mat4Like = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** The resident cap for this device (L21): 60, or 30 on a phone-sized viewport. */
export function residentCap(): number {
  const w = (globalThis as { innerWidth?: number }).innerWidth;
  const h = (globalThis as { innerHeight?: number }).innerHeight;
  if (typeof w === 'number' && typeof h === 'number' && Math.min(w, h) < PEOPLE.phoneSide) return PEOPLE.capPhone;
  return PEOPLE.cap;
}

function emit<E extends 'personPassed' | 'residentHome' | 'lampReached' | 'bellRung' | 'scuffle'>(signals: Signals, event: E, payload: Parameters<SignalsDriver['emit']>[1]): void {
  (signals as Partial<SignalsDriver>).emit?.(event, payload as never);
}

/**
 * Mischief: a thrown figure, the whole of it turned about a point up its middle (`Person.tumble`):
 * world = T(x, y, z) · R · S(scale) · T(0, −pivot, 0) · local, into `world`.
 */
function tumbled(t: NonNullable<Person['tumble']>, scale: number, x: number, y: number, z: number, n: number): void {
  const R = t.rot!;
  for (let i = 0; i < n; i++) {
    const k = i * 16;
    for (let col = 0; col < 4; col++) {
      const o = k + col * 4;
      const lx = local[o]! * scale, ly = (local[o + 1]! - (col === 3 ? t.pivot : 0)) * scale, lz = local[o + 2]! * scale;
      world[o] = R[0]! * lx + R[3]! * ly + R[6]! * lz + (col === 3 ? x : 0);
      world[o + 1] = R[1]! * lx + R[4]! * ly + R[7]! * lz + (col === 3 ? y : 0);
      world[o + 2] = R[2]! * lx + R[5]! * ly + R[8]! * lz + (col === 3 ? z : 0);
      world[o + 3] = col === 3 ? 1 : 0;
    }
  }
}

const rustleCups=new Map<Drink,MeshData>();
function cupMesh(drink:Drink='americano'):MeshData{
 const cached=rustleCups.get(drink);if(cached)return cached;
 const b=new MeshBuilder();
 // Closed solid ceramic base, outer wall, rounded rim and inner wall, with actual liquid surface.
 b.setColor('#fff5e6').setInk('cup').lathe([[0,0],[.027,0],[.033,.009],[.035,.057],[.034,.064],[.028,.064],[.027,.057],[.025,.015],[0,.015]],{segments:24});
 b.setColor(MENU[drink].milk?'#cba482':'#70442d').setInk('coffee').lathe([[.027,.053],[0,.053]],{segments:24});
 b.setColor(drink==='cappuccino'?'#faf0d9':drink==='latte'?'#f1dfbd':'#bc895e').setInk('coffee crema').lathe([[MENU[drink].milk?.022:.015,.0535],[0,.0535]],{segments:20});
 // A full curved handle, facing the palm: torus swept in the X/Y plane.
 b.setColor('#fff5e6').setInk('handle');
 const handle=(u:number,v:number):[number,number,number]=>[-.042-(.021+.005*Math.cos(v))*Math.cos(u),.033+(.021+.005*Math.cos(v))*Math.sin(u),.005*Math.sin(v)];
 for(let i=0;i<24;i++)for(let j=0;j<8;j++){
   const u=i*Math.PI/12,u1=(i+1)*Math.PI/12,v=j*Math.PI/4,v1=(j+1)*Math.PI/4;
   b.quad(handle(u,v),handle(u,v1),handle(u1,v1),handle(u1,v));
 }
 const mesh=b.build();rustleCups.set(drink,mesh);return mesh;
}
const brewMeshes=new Map<string,MeshData>();
function brewMesh(kind:string):MeshData{
 const cached=brewMeshes.get(kind);if(cached)return cached;
 const b=new MeshBuilder();
 if(kind==='pitcher'){
   b.setColor('#b7c8ca').setInk('pitcher').lathe([[0,0],[.028,0],[.035,.012],[.028,.073],[.023,.074],[.022,.018],[0,.018]],{segments:20});
   b.setColor('#fff1dc').lathe([[.022,.051],[0,.051]],{segments:18});
   b.setColor('#899d9d').box([-.049,.034,-.008],[-.027,.043,.008]);
 }else if(kind==='tamper'){
   b.setColor('#9caeb0').lathe([[0,0],[.028,0],[.028,.010],[.012,.014],[.012,.038],[0,.047]],{segments:16});
   b.setColor('#8a6043').lathe([[0,.020],[.018,.024],[.019,.042],[0,.052]],{segments:16});
 }else if(kind==='book'){
   b.setColor('#759a99').box([-.065,0,-.042],[.065,.012,.042]);
   b.setColor('#f4e9cc').box([-.058,.012,-.039],[-.003,.018,.039]);b.box([.003,.012,-.039],[.058,.018,.039]);
 }else if(kind==='snack'){
   b.setColor('#c28e56').lathe([[0,0],[.027,0],[.038,.018],[.029,.036],[0,.037]],{segments:12});
 }else if(kind==='cloth'){
   b.setColor('#c8e1d8').box([-.035,0,-.027],[.035,.012,.027]);
 }else if(kind==='steam'){
   b.setColor('#f6f2de').lathe([[0,0],[.010,.004],[.020,.022],[.018,.044],[0,.065]],{segments:12});
 }else{
   b.setColor('#815037').lathe([[.003,0],[.003,.08]],{segments:8});
 }
 const m=b.build();brewMeshes.set(kind,m);return m;
}
function brewPose(pose:ReturnType<typeof poseOf>,stage:BrewStage,t:number):void{
 const wave=Math.sin(t*Math.PI*4);
 pose.lean=.10;pose.twist=0;pose.outR=.13;pose.outL=.13;
 switch(stage){
   case 'grind':pose.armR=1.32+.12*wave;pose.armL=.75;pose.twist=-.23;break;
   case 'tamp':pose.armR=1.14+.19*wave;pose.armL=1.05;pose.lean=.19;break;
   case 'extract':pose.armR=1.39-.22*t;pose.armL=.32;break;
   case 'water':pose.armR=1.32+.09*wave;pose.armL=1.10;break;
   case 'steam':pose.armR=1.06+.10*wave;pose.armL=1.27;pose.twist=.18;break;
   case 'pour':pose.armR=1.28+.07*wave;pose.armL=1.15;break;
   case 'handoff':pose.armR=1.45;pose.armL=.35;pose.lean=.14;break;
   case 'clean':pose.armR=1.13+.18*wave;pose.outR=.25+.12*wave;pose.armL=.32;pose.lean=.20;break;
 }
}

let robotBody:MeshData|undefined,robotLight:MeshData|undefined;
function labRobotMesh():MeshData{
 if(robotBody)return robotBody;
 const b=new MeshBuilder();
 const box=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{b.setColor(c).setInk(c).box([x-w/2,y,z-d/2],[x+w/2,y+h,z+d/2]);};
 const round=(c:string,x:number,y:number,z:number,r:number,h:number)=>{b.setColor(c).setInk(c);b.translate(x,y,z);b.lathe([[0,0],[r*.8,0],[r,h*.22],[r*.95,h*.8],[r*.74,h],[0,h]],{segments:24});b.translate(-x,-y,-z);};
 round('#384c58',0,.012,0,.126,.060);
 round('#d8e8e6',0,.064,0,.112,.154);
 round('#8bb8bf',0,.206,0,.077,.041);
 round('#e7f0ef',0,.242,0,.108,.134);
 box('#344e62',0,.267,.091,.150,.078,.030);
 for(const side of [-1,1]){box('#9fe5db',side*.037,.288,.109,.025,.031,.009);round('#6e9eac',side*.114,.115,0,.033,.064);}
 box('#bdd5d5',0,.161,.101,.132,.032,.035);
 round('#6e9eac',0,.368,0,.012,.048);
 round('#d5ece5',0,.409,0,.024,.025);
 robotBody=b.build();return robotBody;
}
let droneBody:MeshData|undefined,droneRotor:MeshData|undefined;
function droneMeshes(){
 if(!droneBody||!droneRotor){
   const b=new MeshBuilder({ink:'roof survey drone'});
   const box=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>b.setColor(c).setInk(c).box([x-w/2,y,z-d/2],[x+w/2,y+h,z+d/2]);
   const round=(c:string,x:number,y:number,z:number,r:number,h:number)=>{b.setColor(c);b.translate(x,y,z);b.lathe([[0,0],[r,0],[r,h],[0,h]],{segments:16});b.translate(-x,-y,-z);};
   for(const x of [-.095,.095])box('#526a77',x,0,0,.033,.077,.16);
   box('#ebf1ed',0,.077,0,.24,.085,.20);box('#7dabb9',0,.104,.096,.13,.045,.029);
   box('#263c47',0,.083,.125,.075,.042,.038);
   for(const dx of [-1,1])for(const dz of [-1,1]){
     box('#809ca4',dx*.145,.112,dz*.087,.18,.035,.046);
     round('#688893',dx*.225,.111,dz*.125,.048,.046);
     round('#d8e3df',dx*.225,.157,dz*.125,.022,.035);
     b.with({pattern:25},()=>box(dx<0?'#ffd49d':'#9af1df',dx*.225,.11,dz*.173,.023,.023,.020));
   }
   droneBody=b.build();
   const q=new MeshBuilder({ink:'drone rotor'});q.setColor('#46616a').box([-.073,0,-.014],[.073,.012,.014]);q.box([-.014,0,-.073],[.014,.012,.073]);droneRotor=q.build();
 }
 return {body:droneBody!,rotor:droneRotor!};
}
function updateDrone(state:State,stage:LifeStage,r:DroneSnapshot|undefined,seconds:number):void{
 const airborne=!!r&&!['ready','charging'].includes(r.phase);
 if(!r?.visible||(!airborne&&state.crowd.interiorStyle===9)){state.drone?.setVisible(false);for(const h of state.droneRotors??[])h.setVisible(false);return;}
 const {body,rotor}=droneMeshes(),c=Math.cos(r.heading),s=Math.sin(r.heading);
 const m=[c,0,-s,0,0,1,0,0,s,0,c,0,r.x,r.y,r.z,1];
 state.drone??=stage.spawnMesh(body,m);state.drone.setMatrix(m);state.drone.setVisible(true);
 state.droneRotors??=Array.from({length:4},()=>stage.spawnMesh(rotor,IDENTITY));
 for(let i=0;i<4;i++){
   const dx=i<2?-.225:.225,dz=i%2?-.125:.125,x=r.x+c*dx+s*dz,z=r.z-s*dx+c*dz;
   const a=r.heading+(airborne?seconds*42*(i%2?1:-1):0),u=Math.cos(a),v=Math.sin(a);
   const h=state.droneRotors[i]!;h.setMatrix([u,0,-v,0,0,1,0,0,v,0,u,0,x,r.y+.19,z,1]);h.setVisible(true);
 }
}
function updateLabRobot(state:State,stage:LifeStage,lab:LabSnapshot|undefined,seconds:number):void{
 if(!lab?.robot.visible){state.robot?.setVisible(false);state.robotLamp?.setVisible(false);return;}
 const r=lab.robot,c=Math.cos(r.heading),s=Math.sin(r.heading);
 const y=r.y+(r.moving?.004*Math.sin(seconds*18):0);
 const m=[c,0,-s,0,0,1,0,0,s,0,c,0,r.x,y,r.z,1];
 state.robot??=stage.spawnMesh(labRobotMesh(),m);state.robot.setMatrix(m);state.robot.setVisible(true);
 if(!robotLight){const b=new MeshBuilder();b.setColor('#70e1c4').lathe([[0,0],[.021,0],[.023,.018],[0,.023]],{segments:16});robotLight=b.build();}
 const pulse=.8+.2*Math.sin(seconds*(r.moving?8:3));
 const lm=[pulse,0,0,0,0,pulse,0,0,0,0,pulse,0,r.x,y+.431,r.z,1];
 state.robotLamp??=stage.spawnMesh(robotLight,lm);state.robotLamp.setMatrix(lm);state.robotLamp.setVisible(lab.ready);
}
function labPose(pose:ReturnType<typeof poseOf>,stage:LabStage,t:number):void{
 const v=Math.sin(t*Math.PI*12),w=Math.cos(t*Math.PI*12);
 pose.lean=.12;pose.twist=0;pose.outL=.12;pose.outR=.12;
 switch(stage){
 case 'design':pose.armR=1.18+.12*v;pose.armL=.62;break;
 case 'code':pose.armR=1.16+.14*v;pose.armL=1.16+.14*w;break;
 case 'assemble':pose.armR=1.25+.20*v;pose.armL=1.15+.12*w;pose.twist=.13;break;
 case 'calibrate':pose.armR=1.42+.08*v;pose.armL=.70;pose.lean=.16;break;
 case 'test':pose.armR=.65+.55*Math.max(0,v);pose.armL=.48;break;
 }
}
function outdoorPose(pose:ReturnType<typeof poseOf>,stage:OutdoorStage,t:number,host:boolean):void{
 const wave=Math.sin(t*Math.PI*12);
 pose.lean=.07;pose.twist=0;pose.outL=.15;pose.outR=.15;
 switch(stage){
 case 'stock':pose.armR=1.13+.18*wave;pose.armL=.77;pose.twist=.14;break;
 case 'inspect':pose.armR=1.34;pose.armL=1.15;pose.lean=.15+.02*wave;break;
 case 'pack':pose.armR=1.12+.20*wave;pose.armL=1.12-.20*wave;pose.lean=.12;break;
 case 'camp':pose.armR=(host?1.2:1.05)+.24*wave;pose.armL=.8-.15*wave;pose.lean=.18;break;
 case 'relax':pose.armR=.42+.18*wave;pose.armL=.35;pose.lean=.01;pose.twist=.07*wave;break;
 }
}
// All designs are original procedural models, cached per design and production state.
const collectibleMeshes=new Map<string,MeshData>();
function collectibleMesh(toy:Toy,clay:boolean):MeshData{
 const id=toy+(clay?':clay':':paint');const old=collectibleMeshes.get(id);if(old)return old;
 const b=new MeshBuilder({ink:'collectible-'+id}),def=TOYS[toy];
 const body=clay?'#d5cfc3':def.color,accent=clay?'#c4beb2':def.accent,face=clay?'#ded7cd':'#f5e1c5';
 const ball=(c:string,x:number,y:number,z:number,r:number)=>{b.setColor(c);b.translate(x,y,z);b.lathe(Array.from({length:13},(_,i)=>[Math.sin(i*Math.PI/12)*r,(1-Math.cos(i*Math.PI/12))*r] as const),{segments:16});b.translate(-x,-y,-z);};
 const box=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>b.setColor(c).box([x-w/2,y,z-d/2],[x+w/2,y+h,z+d/2]);
 ball(accent,0,.035,0,.045);ball(body,0,.091,0,.061);
 for(const k of [-1,1]){ball(body,k*.047,.185,0,.025);ball(body,k*.035,0,.012,.024);ball(accent,k*.050,.058,.012,.020);}
 ball(face,0,.113,.048,.026);
 if(!clay){for(const k of [-1,1])ball('#41352e',k*.025,.147,.056,.008);ball('#41352e',0,.139,.072,.008);}
 if(toy==='rustle'){
   box(accent,0,.065,.043,.067,.057,.022);
   b.setColor(clay?body:'#fbebd3');b.translate(.050,.048,.041);b.lathe([[0,0],[.019,0],[.023,.042],[.018,.042],[0,.010]],{segments:16});b.translate(-.050,-.048,-.041);
 }else if(toy==='whizwave'){
   ball(accent,0,.036,-.048,.044);box(accent,0,.202,.009,.106,.018,.112);
   box(clay?body:'#d6c39b',0,.077,.048,.052,.023,.012);
 }else{ball(accent,0,.068,.046,.021);}
 const mesh=b.build();collectibleMeshes.set(id,mesh);return mesh;
}
function studioPose(pose:ReturnType<typeof poseOf>,stage:StudioStage,t:number):void{
 const w=Math.sin(t*Math.PI*12);
 pose.lean=.12;pose.outR=.12;pose.outL=.13;pose.twist=0;
 switch(stage){
 case 'sketch':pose.armR=1.26+.15*w;pose.armL=.80;pose.lean=.18;break;
 case 'prototype':pose.armR=1.14+.22*w;pose.armL=1.15-.10*w;break;
 case 'paint':pose.armR=1.35+.10*w;pose.armL=1.13;pose.twist=.12;break;
 case 'finish':pose.armR=1.08;pose.armL=.88;pose.lean=.08;break;
 }
}
let rippleMesh:MeshData|undefined;
function updateRoofLife(state:State,stage:LifeStage,seconds:number):void{
 const activities=state.crowd.roofActivities;
 const inventory=state.crowd.collaboration?.received;
 state.deliveredDisplay??=new Map();
 for(const [owner,toy,present,x,y,z] of [['Milo','rustle',state.rustlePresent,R.display.x,R.display.y,R.display.z],['Kiki','whizwave',state.poolPresent,27.70,1.475,25.36],['Nini','bear',state.labPresent,VENUE_SITES[9].x+1.70,1.455,VENUE_SITES[9].z+.32]] as const){
   const count=inventory?.[owner][toy]??0,show=!!present&&count>0;
   let h=state.deliveredDisplay.get(owner);if(show&&!h){h=stage.spawnMesh(collectibleMesh(toy,false),[.75,0,0,0,0,.75,0,0,0,0,.75,0,x,y,z,1]);state.deliveredDisplay.set(owner,h);}h?.setVisible(show);
 }
 const pool=!!state.poolPresent&&state.crowd.interiorStyle!==8;
 if(pool){
   if(!rippleMesh){const b=new MeshBuilder({ink:'water ripple'});b.setColor('#a4e0dc').box([-.075,0,-.006],[.075,.004,.006]);rippleMesh=b.build();}
   state.poolRipples??=Array.from({length:3},()=>stage.spawnMesh(rippleMesh!,IDENTITY));
   for(let i=0;i<3;i++){const t=seconds*.85+i*2.1,x=26.46+.10*Math.sin(t),z=25.5-.15+i*.15,k=.70+.32*Math.sin(t+1);const h=state.poolRipples[i]!;h.setMatrix([k,0,0,0,0,1,0,0,0,0,1,0,x,1.907,z,1]);h.setVisible(true);}
 }else for(const h of state.poolRipples??[])h.setVisible(false);
 const toy=activities?.last;
 if(state.roofExhibit&&state.roofExhibit.toy!==toy){state.roofExhibit.handle.release();state.roofExhibit=undefined;}
 if(toy&&state.studioPresent&&!state.roofExhibit){const m=[1,0,0,0,0,1,0,0,0,0,1,0,23.31,2.095,19.50,1];state.roofExhibit={toy,handle:stage.spawnMesh(collectibleMesh(toy,false),m)};}
 state.roofExhibit?.handle.setVisible(!!state.studioPresent&&state.crowd.interiorStyle!==10);
 const pip=state.crowd.people.find(p=>p.id==='animal-town:Pip'),job=state.crowd.collaboration?.active,def=job?CONTRACTS[job.kind]:null;
 const carried=pip?.localVisit?.purpose==='exhibit'?pip.localVisit.toy:job?.phase==='delivery'&&def?.kind==='toy'&&pip?.goal?.deliveryId===job.id?def.toy:undefined;
 if(state.carryingExhibit&&state.carryingExhibit.toy!==carried){state.carryingExhibit.handle.release();state.carryingExhibit=undefined;}
 if(carried&&pip?.visible){const c=Math.cos(pip.heading),s=Math.sin(pip.heading),m=[c,0,-s,0,0,1,0,0,s,0,c,0,pip.x+s*.14,pip.y+.27,pip.z+c*.14,1];state.carryingExhibit??={toy:carried,handle:stage.spawnMesh(collectibleMesh(carried,false),m)};state.carryingExhibit.handle.setMatrix(m);state.carryingExhibit.handle.setVisible(true);}else state.carryingExhibit?.handle.setVisible(false);
}
function updateStudioArt(state:State,stage:LifeStage,status:StudioSnapshot|undefined):void{
 state.studioDisplay??=new Map();
 for(const [i,toy] of (['bear','rustle','whizwave'] as Toy[]).entries()){
   const show=!!state.studioPresent&&!!status&&status.counts[toy]>0;
   let handle=state.studioDisplay.get(toy);
   if(show&&!handle){const k=D.scale,m=[k,0,0,0,0,k,0,0,0,0,k,0,D.x+(i-1)*D.spacing,D.y,D.z,1];handle=stage.spawnMesh(collectibleMesh(toy,false),m);state.studioDisplay.set(toy,handle);}
   handle?.setVisible(show);
 }
 const order=status?.order,st=status?.stage;
 const visible=!!state.studioPresent&&!!order&&!!st&&st!=='sketch';
 const clay=st==='prototype',id=order+(clay?':clay':':paint');
 if(state.studioPrototype&&(!visible||state.studioPrototype.id!==id)){state.studioPrototype.handle.release();state.studioPrototype=undefined;}
 if(visible&&order&&!state.studioPrototype){const m=[1,0,0,0,0,1,0,0,0,0,1,0,P.x,P.y,P.z,1];state.studioPrototype={id,handle:stage.spawnMesh(collectibleMesh(order,clay),m)};}
}
let cameraModel:MeshData|undefined;
function photoCameraMesh():MeshData{
 if(cameraModel)return cameraModel;
 const b=new MeshBuilder({ink:'lumi-camera'});
 b.setColor('#41434d').box([-.041,-.025,-.020],[.041,.025,.020]);
 b.setColor('#8b929c').box([-.041,.017,-.020],[.041,.027,.020]);
 b.setColor('#2f3541').box([-.014,.027,-.013],[.014,.035,.013]);
 b.setColor('#b4c3ce').box([.023,.026,-.009],[.035,.032,.009]);
 // Stepped concentric lens barrel, oriented toward the subject.
 const lens=(r:number,z0:number,z1:number,c:string)=>{
   b.setColor(c);
   for(let i=0;i<20;i++){
     const a=i*Math.PI/10,k=(i+1)*Math.PI/10,x=Math.cos(a)*r,y=Math.sin(a)*r,u=Math.cos(k)*r,v=Math.sin(k)*r;
     b.quad([x,y,z0],[u,v,z0],[u,v,z1],[x,y,z1]);
     b.tri([0,0,z1],[x,y,z1],[u,v,z1]);
   }
 };
 lens(.025,.019,.038,'#383c47');lens(.021,.038,.049,'#8b9da9');lens(.016,.049,.051,'#304c62');
 b.setColor('#8cc5d1').box([-.005,.003,.051],[.003,.008,.053]);
 cameraModel=b.build();return cameraModel;
}
function photoPose(pose:ReturnType<typeof poseOf>,stage:PhotoStage,t:number):void{
 const raise=Math.min(1,t*3.2),sway=stage==='frame'?Math.sin(t*Math.PI*4)*.04:0;
 pose.lean=.025;pose.twist=sway;
 pose.armR=1.15+.62*raise;pose.armL=1.12+.62*raise;
 pose.outR=-.10;pose.outL=-.10;
 if(stage==='shoot'){pose.armR+=.02*Math.sin(t*Math.PI*10);}
}
function draw(p: Person, d: Drawn, stage: LifeStage, gust: boolean, seconds=0): void {
  // Render-only carried goods, not a generic engine errand. The physical delivery controls their lifetime.
  if(p.id==='animal-town:Momo'&&p.goal?.supplyDelivery&&(p.mode==='walk'||p.mode==='linger')&&p.visible)p={...p,load:'supply-crate',carrying:true};
  // At the water or the map's edge people climb up into view or step down out of it; elsewhere they fade.
  const edge = p.edgeX !== 0 || p.edgeZ !== 0;
  const visible = p.visible && !p.inCloud && p.fade > (edge ? 0.001 : 0.02);
  if (!visible) {
    if (d.shown && d.handles) for (const h of d.handles) h.setVisible(false);
    d.shown = false;
    d.tool?.handle.release();
    d.tool = null;
    d.load?.handle.release();
    d.load = null;
    d.askew?.release();
    d.askew = null;
    d.finery?.setVisible(false);
    d.cafeCup?.setVisible(false);
    d.photoCamera?.setVisible(false);
    d.brewProp?.handle.setVisible(false);d.brewFx?.setVisible(false);
    if(d.face)for(const h of Object.values(d.face))h.setVisible(false);
    for(const arm of d.jointArms??[])for(const h of Object.values(arm))h.setVisible(false);
    return;
  }
  // Seasons: each puts on (or takes off) their winter things at their own point as it turns cold.
  const wrapped = sky.cold > 0.4 + 0.3 * rand(0, p.id, 'wrap-at') && p.costume === null;
  // Mischief: thrown, and the hat knocked off (it lies on the ground until they pick it up).
  const hatless = p.tumble?.hatless === true;
  if (d.costume !== p.costume || (d.wrapped ?? false) !== wrapped || (d.hatless ?? false) !== hatless) {
    // L57: dressed for the wedding (or back in everyday clothes): drawn afresh.
    d.costume = p.costume;
    d.wrapped = wrapped;
    d.hatless = hatless;
    d.look = wrapped ? wrapLook(d.base, p.id) : costumeLook(d.base, p.costume, p.id);
    if (hatless) d.look = { ...d.look, hat: 'none' };
    d.rig = rigOf(d.look);
    if (d.handles) for (const h of d.handles) h.release();
    d.handles = null;
    if(d.face)for(const h of Object.values(d.face))h.release();d.face=null;
    for(const arm of d.jointArms??[])for(const h of Object.values(arm))h.release();d.jointArms=null;
    d.finery?.release();
    d.finery = null;
  }
  if (!d.handles) {
    // Built the first time they are seen, so a town of sixty does not mesh sixty people in one frame.
    const meshes = buildPerson(d.look, p.id, !!d.look.core);
    d.handles = PIECES.map((piece) => stage.spawnMesh(meshes[piece], IDENTITY));
    if(d.look.core){const face=buildCoreFace(d.look,p.id);d.face={head:stage.spawnMesh(face.head,IDENTITY),eyes:stage.spawnMesh(face.eyes,IDENTITY),smile:stage.spawnMesh(face.smile,IDENTITY)};}
    if(d.look.core){const arm=buildArticulatedArm(d.look,p.id);d.jointArms=[0,1].map(()=>({upper:stage.spawnMesh(arm.upper,IDENTITY),fore:stage.spawnMesh(arm.fore,IDENTITY),paw:stage.spawnMesh(arm.paw,IDENTITY)}));}
    // L57: their wedding finery, over the figure.
    const extra = isFinery(p.costume) ? fineryMesh(d.look, d.rig, p.costume, p.id) : isBeachWear(p.costume) ? beachMesh(d.look, d.rig, p.costume, p.id) : isBarbarian(p.costume) ? barbarianMesh(d.look, d.rig, p.costume, p.id) : null;
    d.finery = extra ? stage.spawnMesh(extra, IDENTITY) : null;
    d.shown = false;
  }
  const tumble = p.tumble ?? null;
  const name = p.cafePhase==='drinking'&&p.seat>=0&&!tumble ? 'sit' : p.react ?? p.pose;
  const walking = !tumble?.pose && (name === 'walk' || name === 'run' || name === 'panic');
  const pose = tumble?.pose ? { ...tumble.pose } : poseOf(name, walking ? p.stride : p.poseTime, p.rank);
  const drinking=p.cafePhase==='drinking'&&!tumble&&(!p.roofVisit||p.roofVisit.phase==='seated');
  const holdingCoffee=!tumble&&(drinking||p.cafePhase==='ready'||!!p.roofVisit&&p.cafePhase==='drinking');
  const receiving=!tumble&&p.localVisit?.purpose==='pickup'&&(p.pickupProgress!==undefined||p.cafePhase==='ready'&&seconds-(p.cafeSince??seconds)<.65);
  const brew=!tumble&&d.look.core==='Milo'&&p.mode==='linger'&&p.goal?.cafeStop==='counter'?p.brewStage:undefined;
  const labWork=!tumble&&d.look.core==='Nini'&&p.mode==='linger'&&p.goal?.labWork?p.labStage:undefined;
  const outdoorWork=!tumble&&p.mode==='linger'&&p.goal?.outdoorStop?p.outdoorStage:undefined;
  const studioWork=!tumble&&d.look.core==='Pip'&&p.mode==='linger'&&p.goal?.studioWork?p.studioStage:undefined;
  const photoWork=!tumble&&d.look.core==='Lumi'&&p.mode==='linger'&&p.goal?.photoSite?p.photoStage:undefined;
  // Work takes precedence over incidental poses, umbrella and other handheld props.
  // L26: a strong gust, and a hand goes to the hat.
  if (gust && d.look.hat !== 'none' && (walking || name === 'stand')) {
    pose.armR = 2.95;
    pose.outR = -0.2;
  }
  // Hands on what they hold (hands.ts): the thing is placed, then the arms are posed onto it.
  // Seasons: in the rain, an umbrella for anyone walking or standing about with their hands free.
  const tool = tumble || holdingCoffee || receiving || brew || labWork || outdoorWork || studioWork || photoWork ? null :
    toolOf(p, name) ??
    (sky.rain > 0.25 && !p.load && rand(0, p.id, 'umbrella') < 0.75 && (walking || name === 'stand' || name === 'look' || name === 'chat')
      ? UMBRELLAS[Math.floor(rand(0, p.id, 'umbrella-colour') * UMBRELLAS.length)]!
      : null);
  // A load is in the hands whatever the pose (a cheer, a turn to look, a flinch): only the scythe leaves them, to mow.
  const holding = !holdingCoffee && !receiving && !brew && !labWork && !outdoorWork && !studioWork && !photoWork && p.load !== null && name !== 'mow';
  const longTool = applyHold(pose, d.rig, {
    tool: tool ?? (walking && !tumble && !holdingCoffee && !brew && !labWork && !outdoorWork && !studioWork && !photoWork && p.carrying && !p.load ? (p.work?.job === 'baker' ? 'tray' : 'sack') : null),
    load: holding ? p.load : null,
    hold: holding ? HOLD_OF[p.load!] : null,
    anchor: holding ? holdAnchor(p.load!) : null,
  });
  if (holding && walking && HEAVY.has(p.load!)) pose.lean += 0.14;
  if(!tumble&&!tool&&!holding&&!longTool)coreMotion(pose,d.look,seconds,walking,name==='stand'||name==='sit',holdingCoffee);
  if((p.localVisit?.purpose==='exhibit'&&p.localVisit.toy||p.goal?.deliveryId!==undefined)&&!tumble){pose.armL=1.18;pose.armR=1.18;pose.outL=.08;pose.outR=.08;}
  const coffee=holdingCoffee?coffeeGesture(pose,d.look,p.poseTime,drinking):null;
  if(brew)brewPose(pose,brew,p.brewProgress??0);
   if(receiving){pose.armR=1.45;pose.outR=.10;pose.lean=.12;}
   if(p.civicActivity==='阅读'){pose.armL=1.28;pose.armR=1.28;pose.outR=-.15;pose.outL=-.15;pose.lean=.08;}
   if(p.civicActivity==='用餐'){pose.armR=1.22+.64*Math.max(0,Math.sin(seconds*1.8));pose.outR=.07;}
  if(labWork)labPose(pose,labWork,p.labProgress??0);
  if(outdoorWork)outdoorPose(pose,outdoorWork,p.outdoorProgress??0,d.look.core==='Kiki');
  if(studioWork)studioPose(pose,studioWork,p.studioProgress??0);
  if(photoWork)photoPose(pose,photoWork,p.photoProgress??0);
  const sitting = name === 'sit' && p.seat >= 0;
  const scale = d.look.scale * (edge ? 1 : 0.35 + 0.65 * p.fade) * (tumble?.grow ?? 1) * (p.raider ? raiderScale() : 1);
  const away = edge ? 1 - p.fade : 0;
  // Down below the water (SEA_Y) by the end, head and all: a step out, then the drop.
  const depth = Math.max(0.5, p.y - SEA_Y + DESIGN_HEIGHT * scale + 0.05);
  const px = p.x + p.edgeX * away + (p.drawX ?? 0), pz = p.z + p.edgeZ * away + (p.drawZ ?? 0);
  // The drop comes over the last part of the way: off a dock's end at once, down a beach into the shallows.
  const len = Math.hypot(p.edgeX, p.edgeZ);
  const from = len > 1 ? 0.62 : 0.15;
  const py = p.y + p.lift - depth * easeIn(Math.max(0, Math.min(1, (away - from) / (0.92 - from))));
  rigMatrices(d.look, pose, local, tumble ? tumble.drop : sitting ? sitDrop(d.rig, p.seat / scale) : 0, d.rig);
  if (longTool) local.set(longTool, 80);
  if (tumble?.rot) tumbled(tumble, scale, p.x, p.y, p.z, longTool ? 6 : 5);
  else {
    // world = T(x, y, z) · Ry(heading) · S(scale) · local
    const c = Math.cos(p.heading) * scale, s = Math.sin(p.heading) * scale;
    for (let i = 0; i < (longTool ? 6 : 5); i++) {
      const k = i * 16;
      for (let col = 0; col < 4; col++) {
        const o = k + col * 4;
        const lx = local[o]!, ly = local[o + 1]!, lz = local[o + 2]!;
        world[o] = c * lx + s * lz + (col === 3 ? px : 0);
        world[o + 1] = scale * ly + (col === 3 ? py : 0);
        world[o + 2] = -s * lx + c * lz + (col === 3 ? pz : 0);
        world[o + 3] = col === 3 ? 1 : 0;
      }
    }
  }
  // The tool of their trade, in the hand that holds it.
  if (d.tool && d.tool.kind !== tool) {
    d.tool.handle.release();
    d.tool = null;
  }
  if (tool && !d.tool) {
    let mesh = toolMeshes.get(tool);
    if (!mesh) toolMeshes.set(tool, (mesh = toolMesh(tool)));
    d.tool = { kind: tool, handle: stage.spawnMesh(mesh, world.subarray(TOOL_PIECE[tool] * 16, TOOL_PIECE[tool] * 16 + 16)) };
    d.shown = false; // place it now
  }
  // An errand's load: in the hands, at the body's frame (a scythe off the shoulder and in the hands while mowing).
  const load = name === 'mow'||holdingCoffee||brew||labWork||outdoorWork||studioWork||photoWork ? null : p.load;
  if (d.load && d.load.kind !== load) {
    d.load.handle.release();
    d.load = null;
  }
  if (load && !d.load) {
    d.load = { kind: load, handle: stage.spawnMesh(carriedMesh(load), world.subarray(0, 16)) };
    d.shown = false;
  }
  // Use articulated sleeves only for supported free-hand motions; keep native tool and load rig intact.
  const jointed=!!d.jointArms&&!tumble&&!tool&&!holding&&!longTool&&(!p.carrying||!!holdingCoffee||!!brew||!!labWork||!!outdoorWork||!!studioWork||!!photoWork)&&(!gust||!!brew||!!labWork||!!outdoorWork||!!studioWork||!!photoWork);
  let gripOverride:[number,number,number]|undefined,leftGrip:[number,number,number]|undefined;
  if(d.jointArms){
    const brewing=!!brew||!!labWork||!!outdoorWork||!!studioWork||!!photoWork;
    for(let i=0;i<2;i++){
      const h=d.jointArms[i]!;
      for(const part of Object.values(h))part.setVisible(jointed);
      if(jointed){const offset=(3+i)*16;
        const legacy=world.subarray(offset,offset+16),angles=armAngles(d.look,name,p.poseTime,i===0?-1:1,coffee?.sip??null,brewing);
         const insideWork=p.localVisit?.purpose==='work'&&p.localVisit.phase==='seated';
         const target=i===1?(receiving?PICKUP_GRIP:insideWork?(brew?BREW_CONTACTS[brew]:labWork?WORK_CONTACTS[9]:outdoorWork?WORK_CONTACTS[8]:studioWork?WORK_CONTACTS[10]:undefined):undefined):undefined;
         const a=target?reachArm(legacy,angles,[target.x,target.y,target.z],.85):articulatedArm(legacy,angles);
        h.upper.setMatrix(a.upper);h.fore.setMatrix(a.fore);h.paw.setMatrix(a.paw);
        if(i===1)gripOverride=a.grip;else leftGrip=a.grip;
      }
    }
  }
  if(photoWork&&gripOverride&&leftGrip){
    const c=Math.cos(p.heading)*scale,s=Math.sin(p.heading)*scale;
    const x=(gripOverride[0]+leftGrip[0])/2,y=(gripOverride[1]+leftGrip[1])/2,z=(gripOverride[2]+leftGrip[2])/2;
    const m=[c,0,-s,0,0,scale,0,0,s,0,c,0,x,y+.010*scale,z,1];
    d.photoCamera??=stage.spawnMesh(photoCameraMesh(),m);d.photoCamera.setMatrix(m);d.photoCamera.setVisible(true);
  }else if(d.look.core==='Lumi'){
    const m=new Float32Array(world.subarray(0,16));
    for(let i=0;i<3;i++)m[12+i]=m[12+i]!+m[4+i]!*.175+m[8+i]!*.074;
    d.photoCamera??=stage.spawnMesh(photoCameraMesh(),m);d.photoCamera.setMatrix(m);d.photoCamera.setVisible(true);
  }else if(d.photoCamera){d.photoCamera.release();d.photoCamera=null;}
  // The outer curve of the handle is locked to the animated paw's real centre.
  if(coffee||brew==='handoff'){
    const drink=(brew==='handoff'?p.brewDrink:p.cafeDrink)??'americano';
    const gesture=coffee??{sip:0,yaw:-1.4,tilt:0};
    const m=coffeeGripMatrix(world.subarray(64,80),d.rig,p.heading,scale,gesture,gripOverride);
    // Put the cup on the pickup mat, then lift it from that same point. The
    // ledger transfers ownership once, so no second cup appears before settlement.
    const indoor=p.localVisit?.phase==='seated'&&p.localVisit.purpose==='work';
    const toTray=brew==='handoff'&&indoor?pickupCupBlend(((p.brewProgress??0)-.45)/.55):p.cafePhase==='ready'&&p.localVisit?.purpose==='pickup'?1-pickupCupBlend((seconds-(p.cafeSince??seconds))/.65):0;
    if(toTray>0){m[12]=m[12]!+(PICKUP_TRAY.x-m[12]!)*toTray;m[13]=m[13]!+(PICKUP_TRAY.y-m[13]!)*toTray;m[14]=m[14]!+(PICKUP_TRAY.z-m[14]!)*toTray;}
    if(d.cafeCup&&d.cafeCupDrink!==drink){d.cafeCup.release();d.cafeCup=null;}
    if(!d.cafeCup){d.cafeCup=stage.spawnMesh(cupMesh(drink),m);d.cafeCupDrink=drink;}
    d.cafeCup.setMatrix(m);d.cafeCup.setVisible(true);
  }else if(d.cafeCup){d.cafeCup.release();d.cafeCup=null;}
  const propKind=brew==='steam'||brew==='pour'||brew==='water'?'pitcher':brew==='tamp'?'tamper':brew==='clean'?'cloth':p.civicActivity==='阅读'?'book':p.civicActivity==='用餐'?'snack':null;
  if(d.brewProp&&d.brewProp.kind!==propKind){d.brewProp.handle.release();d.brewProp=null;}
  if(propKind&&gripOverride){
    const [x,y,z]=propKind==='book'&&leftGrip?[(gripOverride[0]+leftGrip[0])/2,(gripOverride[1]+leftGrip[1])/2,(gripOverride[2]+leftGrip[2])/2]:gripOverride;const c=Math.cos(p.heading),sn=Math.sin(p.heading),tilt=brew==='pour'?.9*(p.brewProgress??0):0,ct=Math.cos(tilt),st=Math.sin(tilt);
    const m=[c*scale,0,-sn*scale,0,sn*st*scale,ct*scale,c*st*scale,0,sn*ct*scale,-st*scale,c*ct*scale,0,x,y-.03*scale,z,1];
    if(!d.brewProp)d.brewProp={kind:propKind,handle:stage.spawnMesh(brewMesh(propKind),m)};
    d.brewProp.handle.setMatrix(m);d.brewProp.handle.setVisible(true);
  }else d.brewProp?.handle.setVisible(false);
  // Effects anchored to the espresso group's drip tray and wand, only while that recipe step runs.
  const effect=brew==='extract'?'stream':brew==='steam'?'steam':null;
  if(d.brewFx&&(d.brewFxKind!==effect||!effect)){d.brewFx.release();d.brewFx=null;}
  const indoorBrew=p.localVisit?.purpose==='work'&&p.localVisit.phase==='seated';
  if(effect&&(indoorBrew||Math.abs(p.x-CAFE_STOPS.counter.x)<.4&&Math.abs(p.z-CAFE_STOPS.counter.z)<.4)){
    const t=p.brewProgress??0,steam=effect==='steam';
    const anchor=indoorBrew?(steam?R.indoorSteam:R.indoorExtract):steam?R.outdoorSteam:R.outdoorExtract;
    const m=[1,0,0,0,0,steam?.6+t*.4:indoorBrew?.28:.10,0,0,0,0,1,0,anchor.x,anchor.y,anchor.z,1];
    if(!d.brewFx){d.brewFx=stage.spawnMesh(brewMesh(effect),m);d.brewFxKind=effect;}
    d.brewFx.setMatrix(m);d.brewFx.setVisible(true);
  }else d.brewFx?.setVisible(false);
  if(d.face){
    const motion=faceMotion(d.look,seconds,walking,holdingCoffee,p.bubble,rand(0,p.id,'face-phase')*7);
    if(p.mood&&!tumble){if(p.mood.energy<35){motion.pitch+=.07;motion.smile=false;}else if(p.mood.joy>=82&&!walking)motion.smile=true;else if(p.mood.joy<45)motion.smile=false;}
    if(tumble){motion.yaw=0;motion.pitch=0;}
    const fm=faceMatrices(world.subarray(0,16),d.rig,motion);
    d.face.head.setMatrix(fm.head);d.face.eyes.setMatrix(fm.eyes);d.face.smile.setMatrix(fm.head);
    d.face.head.setVisible(true);d.face.eyes.setVisible(true);d.face.smile.setVisible(motion.smile&&!tumble);
  }
  // A still figure is left alone: nothing moved, so the page need not redraw its shade.
  let same = d.shown;
  for (let i = 0; same && i < 96; i++) same = d.last[i] === world[i];
  if (!d.shown) {
    for (const h of d.handles) h.setVisible(true);
    d.finery?.setVisible(true);
    d.shown = true;
  }
  if(d.jointArms){d.handles[3]!.setVisible(!jointed);d.handles[4]!.setVisible(!jointed);}
  if (same) return;
  d.last.set(world);
  for (let i = 0; i < 5; i++) d.handles[i]!.setMatrix(world.subarray(i * 16, i * 16 + 16));
  d.finery?.setMatrix(world.subarray(0, 16));
  if (d.tool) d.tool.handle.setMatrix(world.subarray(TOOL_PIECE[d.tool.kind] * 16, TOOL_PIECE[d.tool.kind] * 16 + 16));
  // A little dust off the broom at the end of each stroke.
  if (name === 'sweep' && d.tool?.kind === 'broom') {
    const stroke = Math.floor((p.poseTime + p.rank * 7) * 3);
    if (stroke !== d.stroke && stroke % 2 === 0 && stroke % 8 !== 6) {
      const bx = world[92]!, by = world[93]!, bz = world[94]!;
      fxOf(stage).play({ actor: 'puff', variant: 'dust' }, 0.4, (t, m) => place(bx + t * 0.04, by + 0.01 + t * 0.05, bz, 0, 0.07 + t * 0.12, 0.07 + t * 0.12, 0.07 + t * 0.12, m));
    }
    d.stroke = stroke;
  }
  // L50: a hat tipped over one ear after a scuffle.
  const askew = p.costume === 'askew' && d.base.hat !== 'none';
  if (askew && !d.askew) d.askew = stage.spawnMesh(popMesh('hat'), IDENTITY);
  if (!askew && d.askew) {
    d.askew.release();
    d.askew = null;
  }
  if (d.askew) {
    // On the head (the body frame's top, figure units), tipped sideways and a little back.
    const t = 0.55, ct = Math.cos(t), st = Math.sin(t);
    const k = 0.95;
    // body · T(0.03, 0.385, -0.01) · Rz(t) · S(k / scale): the hat is in world units, the body frame in figure units.
    const sc = k / d.look.scale;
    const lx = [ct * sc, st * sc, 0], ly = [-st * sc, ct * sc, 0], lz = [0, 0, sc];
    const m = new Array<number>(16).fill(0);
    for (let c = 0; c < 3; c++) {
      const v = [lx, ly, lz][c]!;
      for (let r = 0; r < 3; r++) m[c * 4 + r] = world[r]! * v[0]! + world[4 + r]! * v[1]! + world[8 + r]! * v[2]!;
    }
    for (let r = 0; r < 3; r++) m[12 + r] = world[r]! * 0.03 + world[4 + r]! * 0.385 + world[8 + r]! * -0.01 + world[12 + r]!;
    m[15] = 1;
    d.askew.setMatrix(m);
  }
  if (d.load) {
    // About its hold anchor, and bigger when the camera is far off (so a sack still reads on a shoulder
    // from the whole-island view; close up it is its own size).
    const [ax, ay, az] = holdAnchor(d.load.kind);
    const k = NOT_GROWN.has(d.load.kind) ? 1 : loadScale();
    for (let i = 0; i < 12; i++) loadM[i] = world[i]! * (i % 4 === 3 ? 1 : k);
    loadM[12] = world[0]! * ax + world[4]! * ay + world[8]! * az + world[12]!;
    loadM[13] = world[1]! * ax + world[5]! * ay + world[9]! * az + world[13]!;
    loadM[14] = world[2]! * ax + world[6]! * ay + world[10]! * az + world[14]!;
    loadM[15] = 1;
    d.load.handle.setMatrix(loadM);
  }
}

export default defineSystem<State>({
  id: 'people',
  order: 20,
  create(ctx) {
    const drawn = new Map<Person, Drawn>();
    const animalTown = typeof location !== 'undefined' && new URLSearchParams(location.search).get('scenario') === 'animal-town-v4';
    const doorAt = (door: NavDoor): { x: number; z: number } | null => {
      if (door.socket === undefined || door.dir === undefined) return null;
      const m = ctx.stage.socket(door.socket);
      if (!m) return null;
      // Only a frame that really is at this door's face (a stage with no layout answers with the origin).
      const [dx, dz] = DIR4[door.dir]!;
      const fx = keyX(door.cell) + 0.5 + dx * 0.5, fz = keyZ(door.cell) + 0.5 + dz * 0.5;
      const x = m[12]!, z = m[14]!;
      return Math.abs(x - fx) < 0.8 && Math.abs(z - fz) < 0.8 ? { x, z } : null;
    };
    const town = createLivingTown({
      seed: ctx.seed,
      stage: ctx.stage,
      restingMesh,
      cap: residentCap(),
      doorAt,
      wind: (x, z) => ctx.signals.wind(x, z),
      obstacles: () => obstaclesOf(ctx.stage),
      // L38–L40: the quay draws a crowd while a big ship is in.
      favour: (h) => (shipInFor(ctx.stage, h.id.split('/')[0]!) ? 6 : 0),
      seatAt(socket) {
        const m = ctx.stage.socket(socket);
        if (!m || (m[12] === 0 && m[13] === 0 && m[14] === 0)) return null;
        return { x: m[12]!, y: m[13]!, z: m[14]!, face: Math.atan2(m[8]!, m[10]!) };
      },
      events: {
        home(home, count) {
          recordHome(ctx.signals, home, count);
          emit(ctx.signals, 'residentHome', { home, count });
          // L07, L25: a house's windows light only while somebody is in.
          setOccupied(ctx.stage, home, count > 0);
        },
        passed(cell) {
          emit(ctx.signals, 'personPassed', cell);
        },
        lamp(lamp) {
          emit(ctx.signals, 'lampReached', { lamp });
          lightLamp(ctx.stage, lamp); // L08: it lights as they reach it
        },
        bell(structure) {
          emit(ctx.signals, 'bellRung', structure);
        },
        scuffle(s, what) {
          emit(ctx.signals, 'scuffle', { x: s.x, z: s.z, what });
          // The pigeons round it scatter.
          if (what === 'start') scaresOf(ctx.stage).add(s.cell, 3, false, ctx.signals.time.seconds);
        },
        added(p) {
          let look = lookOf(p.look, p.child);
          if(animalTown){
            const profile=CORE_CAST.find(c=>p.id==='animal-town:'+c.name);
            if(profile){bindCoreProfile(p,profile);look=coreLook(look,profile);}
          }
          drawn.set(p, { look, rig: rigOf(look), handles: null, shown: false, last: new Float32Array(96), bubble: null, kite: null, tool: null, load: null, base: look, costume: null, askew: null, stroke: 0 });
        },
        removed(p) {
          const d = drawn.get(p);
          if (d?.handles) for (const h of d.handles) h.release();
          d?.bubble?.release();
          d?.kite?.kite.release();
          d?.kite?.line.release();
          d?.tool?.handle.release();
          d?.load?.handle.release();
          d?.askew?.release();
          d?.finery?.release();
          d?.cafeCup?.release();d?.photoCamera?.release();
          d?.brewProp?.handle.release();d?.brewFx?.release();
          if(d?.face)for(const h of Object.values(d.face))h.release();
          for(const arm of d?.jointArms??[])for(const h of Object.values(arm))h.release();
          drawn.delete(p);
        },
      },
    });
    const crowd = town.crowd;
    const offs = [
      ctx.signals.on('blockLanded', (cell) => {
        crowd.blockLanded(cell);
        town.landed(cell); // L54: builders come
      }),
      // Something taken away: those near turn and look too.
      ctx.signals.on('blockRemoved', (cell) => crowd.blockLanded(cell)),
    ];
    const unsubscribe = (): void => offs.forEach((off) => off());
    // L29: the door leaves swing as the crowd's door table says.
    setDoorTable(ctx.stage, crowd.doors);
    setCrowd(ctx.stage, crowd);
    // The debug handle for browser tests and for watching (like the app's window.__lc): the newest crowd.
    (globalThis as { __lcPeople?: Crowd }).__lcPeople = crowd;
    (globalThis as { __lcTown?: LivingTown }).__lcTown = town;
    return { harbor:{},harborPresent:false,sportPresent:false,animalTown,tourists:createHarborVisitors(),crowd, town, drawn, bubbleMesh: null, lineMesh: null, standIns: [], tick: -1, fresh: true, unsubscribe, art: null };
  },
  sync(state, next, _prev, ctx) {
    state.harborPresent=state.animalTown&&HARBOR.cells.every(([x,z])=>next.shape.world.blocks.get(key(x,0,z))?.kind==='dock');
    const sport=WHIZWAVE_SPORT;state.sportPresent=state.animalTown&&Array.from({length:sport.w*sport.d},(_,i)=>key(sport.x+i%sport.w,1,sport.z+Math.floor(i/sport.w))).every(k=>next.shape.world.floors.get(k)==='field');
    if(next.dressing)state.tourists.sync(state.harborPresent&&state.sportPresent?next.dressing.nav:null);
    state.rustlePresent=venueCells(7).every(([x,z])=>next.shape.world.blocks.get(key(x!,1,z!))?.style===7);
    state.labPresent=venueCells(9).every(([x,z])=>next.shape.world.blocks.get(key(x,1,z))?.style===9);
    state.poolPresent=next.shape.world.blocks.get(key(26,1,25))?.style===8&&next.shape.world.blocks.get(key(27,1,25))?.style===8;
    state.studioPresent=next.shape.world.blocks.get(key(23,1,19))?.style===10&&next.shape.world.blocks.get(key(24,1,19))?.style===10;
    if (!next.dressing) {
      // Just after an edit: the town's chains take the new shape now (L54 reads what landed).
      state.town.sync(next.shape, null, ctx.signals.time);
      return;
    }
    state.standIns = [];
    for (const a of next.dressing.actors) {
      if (a.type !== 'resident') continue;
      const h = ctx.stage.instance(a.id);
      if (h) state.standIns.push(h);
    }
    for (const h of state.standIns) h.setVisible(false);
    state.town.sync(next.shape, next.dressing, ctx.signals.time);
    state.fresh = true;
    // The lamps on the lamplighter's round wait for them: each a little longer than the walk to it
    // should take, so a lamp they never reach still lights, in round order.
    const round = state.crowd.jobs.find((j) => j.job === 'lamplighter' && j.worker !== null);
    if (round) round.refs.forEach((lamp, k) => deferLamp(ctx.stage, lamp, PEOPLE.lampWait + k * PEOPLE.lampStep));
    markCensusReady(ctx.signals);
  },
  update(state, dt, signals, ctx) {
    // Whatever else touches the plan's instances (pop-in, a re-sync), the stand-ins stay hidden.
    for (const h of state.standIns) h.setVisible(false);
    state.town.board.setSky(seasonOf(signals), weatherOf(signals));
    sky.rain = weatherOf(signals).rain;
    sky.cold = seasonOf(signals).cold;
    state.town.step(dt, signals.time);
    state.tourists.step(dt,signals.time.isDay||signals.time.isDawn,(x,z)=>state.crowd.people.some(p=>p.visible&&Math.abs(p.y-.8)<.25&&Math.hypot(p.x-x,p.z-z)<.26),(visitor,event)=>state.crowd.harborVisitorEvent?.(visitor.id,event,visitor.position.x,visitor.position.z));
    updateHarborArt(state.harbor,ctx.stage,state.harborPresent,state.sportPresent,state.tourists.snapshot(),signals.time.seconds,state.crowd.outdoor);
    updateLabRobot(state,ctx.stage,state.crowd.lab,signals.time.seconds);
    updateDrone(state,ctx.stage,state.crowd.drone,signals.time.seconds);
    updateStudioArt(state,ctx.stage,state.crowd.studio);
    updateRoofLife(state,ctx.stage,signals.time.seconds);
    // L50: the scuffle's cloud, its pop-outs, its swearing and the dazed stars.
    const sc = state.crowd.scuffles.now;
    if (state.art && (!sc || sc.n !== state.art.n)) {
      releaseArt(state.art);
      state.art = null;
    }
    if (sc) {
      state.art ??= spawnArt(ctx.stage, sc.n, sc);
      drawArt(state.art, sc, signals.time.seconds);
    }
    // Drawn "on twos": the crowd steps every frame, but the picture of it changes PERSON.drawRate times
    // a second. That is the hand of the thing, and it also spares the page: every frame in which
    // something moved costs the renderer a second pass for the shade on the ground.
    const tick = Math.floor(signals.time.seconds * PERSON.drawRate);
    if (tick === state.tick && !state.fresh) {
      // Except anybody flying through the air (mischief): their place is drawn FLY_RATE times a second (their
      // pose is still held at the crowd's rate), smooth enough for a fast arc and half the cost of every frame.
      const fly = Math.floor(signals.time.seconds * ((globalThis as { __lcFlyRate?: number }).__lcFlyRate ?? FLY_RATE));
      if (fly === flyTick) return;
      flyTick = fly;
      for (const p of state.crowd.people) {
        if (!p.tumble?.rot) continue;
        const d = state.drawn.get(p);
        if (d) draw(p, d, ctx.stage, false, signals.time.seconds);
      }
      return;
    }
    state.tick = tick;
    state.fresh = false;
    for (const p of state.crowd.people) {
      const d = state.drawn.get(p);
      if (!d) continue;
      const gust = p.visible && d.look.hat !== 'none' && signals.wind(p.x, p.z).strength > PEOPLE.gust;
      // Reveal only actual indoor occupants when their building is being observed.
      const indoorDoor=p.mode==='home'?state.crowd.nav?.doors.find(q=>q.structure===p.home):p.mode==='visit'?p.inside:null;
      const civic=indoorDoor?civicAt(keyX(indoorDoor.cell),keyZ(indoorDoor.cell)):undefined;
      const showIndoor=!!d.look.core&&civic?.id===state.crowd.interiorStyle;
      if(showIndoor&&civic){
        const residents=state.crowd.people.filter(q=>q.mode==='home'&&q.home===p.home&&q.id.startsWith('animal-town:')).sort((a,b)=>a.id.localeCompare(b.id));
        const slot=p.mode==='home'?Math.max(0,residents.indexOf(p)):0;
        const pose=p.goal?.civicWork?{x:civic.x+civic.w-.24,y:.85,z:civic.z+.76,heading:Math.PI,pose:'tend' as const,seat:-1,activity:'查看商品' as const}:(p.mode==='home'?homePose(civic,d.look.core!,signals.time.seconds,signals.time.isNight):undefined)??civicOccupant(civic,slot,signals.time.seconds,signals.time.isNight);
        draw({...p,...pose,civicActivity:pose.activity,visible:true,inCloud:false,fade:1,lift:0,drawX:0,drawZ:0,edgeX:0,edgeZ:0,react:null,poseTime:signals.time.seconds,load:null,carrying:false,flying:false},d,ctx.stage,false,signals.time.seconds);
      }else draw(p,d,ctx.stage,gust,signals.time.seconds);
      // The chat bubble over whoever is talking (L26).
      const talking = p.bubble && p.visible;
      if (talking) {
        d.bubble ??= ctx.stage.spawnMesh((state.bubbleMesh ??= bubbleMesh()), IDENTITY);
        // A flat balloon, turned to the camera as the scuffle's swearing is.
        d.bubble.setMatrix(facing(p.x, p.y + (DESIGN_HEIGHT + 0.2) * d.look.scale, p.z, cameraAngles(), balloonScale()));
      } else if (d.bubble) {
        d.bubble.release();
        d.bubble = null;
      }
      // A kite (L28): downwind and up, weaving a little; its line from the raised hand.
      if (p.flying && p.visible) {
        if (!d.kite) {
          state.lineMesh ??= lineMesh();
          d.kite = { kite: ctx.stage.spawnMesh(kiteMesh(p.look % 10), IDENTITY), line: ctx.stage.spawnMesh(state.lineMesh, IDENTITY) };
        }
        const wind = signals.wind(p.x, p.z);
        const t = signals.time.seconds;
        const weave = Math.sin(t * 1.3 + p.rank * 20) * 0.2, bob = Math.sin(t * 0.9 + p.rank * 11) * 0.1;
        const pull = Math.min(1.3, 0.7 + wind.strength);
        const kx = p.x + wind.dirX * PEOPLE.kiteOut * pull - wind.dirZ * weave;
        const ky = p.y + PEOPLE.kiteUp + bob;
        const kz = p.z + wind.dirZ * PEOPLE.kiteOut * pull + wind.dirX * weave;
        const hx = p.x + Math.sin(p.heading) * 0.05, hy = p.y + 0.44 * d.look.scale, hz = p.z + Math.cos(p.heading) * 0.05;
        // The kite faces back toward the child, tipped up into the wind.
        const zx = -wind.dirX * 0.8, zy = 0.6, zz = -wind.dirZ * 0.8;
        const xl = Math.hypot(zz, zx) || 1;
        const xx = zz / xl, xz = -zx / xl;
        d.kite.kite.setMatrix([xx, 0, xz, 0, zy * xz, zz * xx - zx * xz, -zy * xx, 0, zx, zy, zz, 0, kx, ky, kz, 1]);
        // The line: its mesh runs one unit along +X, so the X column is the whole span.
        const lx = kx - hx, ly = ky - hy, lz = kz - hz;
        const ll = Math.hypot(lx, ly, lz) || 1;
        const sx = lz / (Math.hypot(lx, lz) || 1), sz = -lx / (Math.hypot(lx, lz) || 1);
        const ux = (-ly * sz) / ll, uy = (sz * lx - sx * lz) / ll, uz = (ly * sx) / ll; // S × L: right-handed
        d.kite.line.setMatrix([lx, ly, lz, 0, ux, uy, uz, 0, sx, 0, sz, 0, hx, hy, hz, 1]);
      } else if (d.kite) {
        d.kite.kite.release();
        d.kite.line.release();
        d.kite = null;
      }
    }
  },
  dispose(state, ctx) {
    state.unsubscribe();disposeHarborArt(state.harbor);
    state.robot?.release();state.robotLamp?.release();state.drone?.release();for(const h of state.droneRotors??[])h.release();
    for(const h of state.deliveredDisplay?.values()??[])h.release();state.deliveredDisplay?.clear();
    state.roofExhibit?.handle.release();state.carryingExhibit?.handle.release();for(const h of state.poolRipples??[])h.release();
    state.studioPrototype?.handle.release();for(const h of state.studioDisplay?.values()??[])h.release();state.studioDisplay?.clear();
    state.town.dispose();
    if (state.art) releaseArt(state.art);
    state.art = null;
    setDoorTable(ctx.stage, null);
    setCrowd(ctx.stage, null);
    for (const d of state.drawn.values()) {
      if (d.handles) for (const h of d.handles) h.release();
      d.bubble?.release();
      d.kite?.kite.release();
      d.kite?.line.release();
      d.tool?.handle.release();
      d.load?.handle.release();
      d.askew?.release();
      d.finery?.release();
      d.cafeCup?.release();d.photoCamera?.release();
      d.brewProp?.handle.release();d.brewFx?.release();
      if(d.face)for(const h of Object.values(d.face))h.release();
      for(const arm of d.jointArms??[])for(const h of Object.values(arm))h.release();
    }
    state.drawn.clear();
  },
});

