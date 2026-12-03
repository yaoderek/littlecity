// The crowd (People, Stage 3; catalogue L21, L22, L24, L25, L27, L32).
//
// The whole simulation of the residents, with no drawing in it: who is
// where, where they are going, how they get there. `people.system.ts` runs
// one of these and draws what it says; the tests in crowd.test.ts step one
// with fixed time steps and check that nobody ever leaves the walking graph.
//
// Deterministic: every choice is rand(person seed, a name, a counter), and
// time comes only from the `time` signal handed to `step`. The same town
// stepped the same way gives the same walks.
//
// A PERSON is always in one of these modes:
//   home     inside their house, not drawn. A timer runs down to the next outing.
//   walk     following the pieces of a walk (walk.ts) toward a goal
//   linger   at a haunt, in a pose, for 5–20 seconds
//   visit    inside a shop or another house, not drawn
//   hop      jumping to the nearest walkable cell after being built over (L27)
//   wait     drawn, standing, waiting for a route to be planned
//   gone     walked off or faded; removed at the end of the step
//   thrown   mischief: blown off their feet or carried off by the Hand
//            (src/life/mischief/thrown.ts moves and draws them until it
//            sets them down again with `settle`)
//
// What a town offers comes from the plan: `resident` actors (L21), haunt-*
// sockets (L22, L25, L32), `arrival` and `way-out` sockets (L27),
// `queue-point` sockets (L24).

import { columnIndex, DIR4, key, keyX, keyY, keyZ, SIZE_X, SIZE_Z, type CellKey, type Dir4 } from '@/core/grid';
import { hash, rand } from '@/core/rand';
import { CORE_ROUTINES, CORE_PREFIX, routineOf, type TownStop } from './animal-routines';
import { MENU, STAGE_LABEL, advanceOrder, orderStage, preferredDrink, type Drink, type BrewStage, type BrewOrder } from './rustle';
import { createLab, type LabSnapshot, type LabStage } from './ai-lab';
import { createOutdoor,CAMP_HOST,CAMP_GUEST,type OutdoorSnapshot,type OutdoorStage,type Guest,type OutingKind } from './whizwave';
import { createStudio,TOYS,type StudioSnapshot,type StudioStage,type Toy } from './studio';
import {createPhotoJournal,PHOTO_SITES,type PhotoSite,type PhotoStage,type PhotoSnapshot} from './photography';
import {createJournal,JOURNAL_LABELS,type JournalSnapshot} from './journal';
import {createMinds,loadResidentMemory,type Activity,type MindSnapshot} from './mind';
import {readAnimalCheckpoint,count} from '@/app/animal-checkpoint';
import {createCollaboration,CONTRACTS,BREAD_PRICE,BAKE_SECONDS,type ContractKind,type Contract,type CollaborationSnapshot} from './collaboration';
import {createSocial,residentOf,createMeetings,MEETING_SITES,type MeetingSite,type MeetingPlan,type Resident,type Meeting,type SocialSnapshot} from './social';
import { RUSTLE_LAYOUT as R, canHandoff, venueHeading, VENUE_SITES, venueCells, CAFE_STOPS, type VenueId, BREW_CONTACTS, WHIZWAVE_SPORT, SUPPLY_STOP,HARBOR,FERRY } from '@/core/animal-layout';
import { CIVIC_SITES,civicAt,civicOccupant,type CivicActivity } from '@/core/civic-layout';
import {createDrone,createRoofVisit,stepRoof,type RoofVisit,type DroneSnapshot,createLocalVisit, usesRustleDoor, rustleDoorOwner,type LocalVisit,type VenueStyle} from './rooftop';
import type { SocketType } from '@/core/vocab';
import type { TimeSignal } from '@/life/api';
import type { Pose, PoseName } from '@/parts/people/pose';
import { usableDoors } from '@/resolve/nav';
import type { DressingPlan, NavDoor, NavGraph, ShapePlan, StructureId } from '@/resolve/plan';
import { AVOID, PEOPLE, PERSON } from '@/style/people';
import { DOORS } from '@/style/animation';
import { createDoors, type DoorTable } from './doors';
import { BODY } from './overlap';
/** How close anybody lets another come: a body and a hand's breadth (steady following sits just outside an overlap). */
const KEEP = BODY + 0.025;
import { createRouter, type Router } from './route';
import { createScuffles, type Scuffle, type Scuffles } from './scuffle';
import type { ErrandHost, ErrandStep, Load } from './errand';
import { HEAVY } from '@/parts/people/loads';
import type { Finery } from '@/parts/people/finery';
import type { BeachWear } from '@/parts/people/beachwear';
import type { Barbarian } from '@/parts/people/barbarian';
import { buildWalk, doorDirs, nodeCentre, nodeHeight, pieceAt, type DoorPlace, type Piece, type Point } from './walk';

export type Mode = 'home' | 'walk' | 'linger' | 'visit' | 'hop' | 'wait' | 'gone' | 'thrown';

export interface Haunt {
  /** The socket's id. */
  id: string;
  type: SocketType;
  node: number;
  cell: CellKey;
  dir?: Dir4;
  structure?: StructureId;
  /** The socket's `name`: a seat socket's id, 'step' or 'pot' (stoop), 'stars' or 'fisher' (night). */
  name?: string;
  user: Person | null;
}

/** A job (L23, L08): its stations in round order, and the resident who has it. */
export interface Work {
  key: string;
  job: string;
  structure: StructureId | undefined;
  stations: Haunt[];
  /** Per station: the lamp prop's id (lamplighter), else ''. */
  refs: string[];
  worker: Person | null;
}

export interface Goal {
  kind: 'home' | 'haunt' | 'leave' | 'errand';
  node: number;
  haunt: Haunt | null;
  /** Go in at this door at the end. */
  door: NavDoor | null;
  /** Where to stand in the node's cell, and which way to face (radians; NaN = as arrived). */
  spot: Point | null;
  face: number;
  pose: PoseName;
  linger: number;
  /** Sitting: height of the seat above the floor; -1 when not sitting. */
  seat: number;
  /** An errand's step (kind 'errand'). */
  errand?: ErrandStep;
  deliveryId?:number;
  meetingSlot?:number;
  meetingSite?:MeetingSite;
  coreStop?: string;
  coreCell?: CellKey;
  civicId?:number;
  civicWork?:boolean;
  groceryOrder?:boolean;
  supplyDelivery?:boolean;
  harborPatrol?:boolean;
  cafeStop?: 'counter'|'order'|'seat';
  labWork?: boolean;
  outdoorStop?: 'shop'|'camp'|'sport'|'badminton';
  studioWork?: boolean;
  photoSite?: PhotoSite;
}

export interface Person {
  mood?:{energy:number;joy:number};
  roofVisit?:RoofVisit;
  localVisit?:LocalVisit;
  roofPreference?:boolean;
  cafePhase?: 'waiting'|'brewing'|'ready'|'drinking';
  cafeSince?: number;
  cafeDrink?: Drink;
  cafeRequest?: Drink;
  cafeBread?:boolean;
  cafeBreadRequest?:boolean;
  cafeRequestAt?: number;
  brewStage?: BrewStage;
  brewDrink?: Drink;
  brewProgress?: number;
  pickupProgress?:number;
  civicActivity?:CivicActivity;
  labStage?: LabStage;
  labProgress?: number;
  outdoorStage?: OutdoorStage;
  outdoorProgress?: number;
  studioStage?: StudioStage;
  studioProgress?: number;
  studioToy?: Toy;
  photoStage?: PhotoStage;
  photoProgress?: number;
  readonly id: string;
  home: StructureId;
  readonly index: number;
  readonly look: number;
  readonly child: boolean;
  readonly seed: number;
  /** 0–1, fixed per person: orders who goes home first, who is a night owl, who rises early. */
  readonly rank: number;
  readonly speed: number;
  /** Among the few allowed out at night (L25). */
  owl: boolean;
  /** Their house has no door they can use: at home for good (resident/indoors). */
  shutIn: boolean;
  /** Their job, if they have one, the station they were last sent to, and how far through tonight's round they are. */
  work: Work | null;
  station: number;
  round: number;
  /** The part of the day they last saw, to notice dusk falling. */
  part: string;
  /** Walking with their arms full (a miller's sack, a baker's tray). */
  carrying: boolean;
  /** What they carry for an errand now, drawn in their hands (also while standing and inside). */
  load: Load | null;
  /** Walking the lamp round, briskly (L08). */
  brisk: boolean;

  mode: Mode;
  visible: boolean;
  /** 0–1: coming into view at the shore or going out of it at the edge of the map. */
  fade: number;
  /**
   * Which way the water (or the map's edge) lies from where they come ashore or leave: they climb up out of
   * it or step down into it while `fade` runs (drawn by people.system.ts). 0, 0 when there is none: then
   * they fade.
   */
  edgeX: number;
  edgeZ: number;
  /** Seconds the coming into view or going out of it takes. */
  fadeTime: number;
  x: number;
  y: number;
  z: number;
  /** Radians about the vertical; 0 faces +z, π/2 faces +x. */
  heading: number;
  pose: PoseName;
  /** Seconds in the current pose (idle poses), and the stride phase (walk). */
  poseTime: number;
  stride: number;
  /** Seat height when sitting, else -1. */
  seat: number;

  /** The graph node whose cell they are in (the node outside the door when inside), and that cell. */
  node: number;
  cell: CellKey;
  walk: Piece[] | null;
  at: number;
  t: number;
  goal: Goal | null;
  /** A goal waiting for its route. */
  want: Goal | null;
  timer: number;
  /** The single-file run they are in, or -1, and the way they are going through it. */
  held: number;
  /** Outings and choices made so far: the counter behind every seeded choice. */
  trips: number;
  /** Seconds spent held up behind somebody (negative: seconds left of stepping round them), and the speed share that leaves them this step. */
  stuck: number;
  slow: number;
  /** Waiting at the end of a single-file stretch. */
  queued: boolean;
  /** The building they are inside while `visit`. */
  inside: NavDoor | null;
  /** hop: where from, where to, how far along. */
  hop: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; t: number } | null;
  /** Their home is gone: walking off. */
  leaving: boolean;
  /** Come up out of the water (mischief: off a ship or boat that went down): on their way in at a door. */
  ashore?: boolean;
  /** Stop and look (L26): seconds left, and the heading to turn to. */
  startled: number;
  startledFace: number;
  /** L26: a small hop is owed once they have turned to look; seconds left of a hop in the air; its height now. */
  jumpy: boolean;
  jump: number;
  lift: number;
  /** L26: stopped for a chat: seconds left, the heading toward the other, the last person chatted with, whose turn it is to talk. */
  chat: number;
  chatFace: number;
  lastMet: Person | null;
  chatWith: Person | null;
  bubble: boolean;
  /** Seconds until they will stop for another chat. */
  chatRest: number;
  /** A pose that overrides `pose` while a reaction lasts (a look, a hop, a chat), else null. */
  react: PoseName | null;
  /** L28: a child flying a kite right now (at a kite spot, with the wind up). */
  flying: boolean;
  /**
   * Stepping aside (L24, people are solid): how far right (+) or left (−) of their line they walk now, where
   * they mean to be, and how fast the step aside is going (for the facing).
   */
  dodge: number;
  dodgeTo: number;
  dodgeV: number;
  /** The step aside as a world offset from their line. */
  offX: number;
  offZ: number;
  /** Held up, they thought again once; cleared once they get going. */
  rethought: boolean;
  /** L50: the scuffle they are in or watching, and whether they are inside its cloud now (not drawn). */
  scuffle: Scuffle | null;
  inCloud: boolean;
  /** In an event's party (a wedding, a parade): never drawn into a scuffle. */
  party: boolean;
  /** Dressed for an event (L57: the wedding party's finery; L63: for the beach; the raid: a raider), or a hat knocked askew (L50), else null. */
  costume: Finery | BeachWear | Barbarian | 'askew' | null;
  /**
   * The raid (src/life/raid): one of a raiding band, not a resident. Every chain leaves them alone (canWork,
   * the board's `assign`); only the raid's own chain sends them anywhere.
   */
  raider?: boolean;
  /** L26, L57: the pose to show while stopped to look (startled), instead of standing: a wave, a clap. */
  admire?: PoseName | null;
  /**
   * L63: where the figure is drawn, offset from where they stand (world x, z), for somebody out past the
   * edge of the land cell they are in: paddling in the shallows, wading in to swim. Drawing only: their
   * place on the walking graph stays where it is. Undefined or 0 for everybody else.
   */
  drawX?: number;
  drawZ?: number;
  /**
   * Mischief (src/life/mischief/thrown.ts): how a thrown person is drawn, while it says. `pose` is drawn
   * instead of the crowd's; with `rot` (a 3×3 turn, column-major, world axes) the whole figure is turned
   * about the point `pivot` (figure units) up its middle, and (x, y, z) is where that point is in the world.
   * `hatless`: the hat knocked off (it lies on the ground, drawn by the mischief). `drop`: the hips brought
   * down this far (figure units: sitting on the ground).
   */
  tumble?: Tumble | null;
}

/** See `Person.tumble`. */
export interface Tumble {
  pose: Pose | null;
  rot: Float32Array | null;
  pivot: number;
  hatless: boolean;
  drop: number;
  /** Drawn this much bigger than the figure's own size (in the air, seen from far off), 1 when not. */
  grow?: number;
}

export interface CrowdEvents {
  /** A home's count of residents inside changed. */
  home?(home: StructureId, count: number): void;
  /** A walker stepped into a new cell. */
  passed?(cell: CellKey, person: Person): void;
  /** L08: the lamplighter reached a lamp (the lamp prop's id). */
  lamp?(lamp: string, person: Person): void;
  /** L50: a scuffle started or ended. */
  scuffle?(s: Scuffle, what: 'start' | 'end'): void;
  /** L23: the bell ringer went in to ring. */
  bell?(structure: StructureId, person: Person): void;
  /** Somebody was added or removed (the drawing must follow). */
  added?(person: Person): void;
  removed?(person: Person): void;
}

export interface CrowdOptions {
  /** How many residents to run (L21: 60 on a desktop, 30 on a phone). Default PEOPLE.cap. */
  cap?: number;
  /** Where a door's threshold is, if known more exactly than the middle of its face. */
  doorAt?: DoorPlace;
  /** The wind at a column, for kites (L28). Without it nobody flies one. */
  wind?(x: number, z: number): { dirX: number; dirZ: number; strength: number };
  /** The place and facing of a seat socket (world x, y, z and heading), if the stage knows it. */
  seatAt?(socket: string): { x: number; y: number; z: number; face: number } | null;
  events?: CrowdEvents;
  /** L36, L37: bodies walkers wait for (soldiers, a horse), read each step. */
  obstacles?(): readonly { x: number; y: number; z: number }[];
  /** L51 and up: the town's chains, which send people on errands. */
  errands?: ErrandHost;
  /** L50: sends somebody to break up a scuffle (the town's chains know the watchman); returns them, or null. */
  respond?(s: Scuffle): Person | null;
  /** L50: overrides the scuffle dials (a fixture forcing one). */
  scuffle?: { chance?: number; squeeze?: number; rest?: number };
  /** L38–L40: how much a place that is only sometimes worth going to weighs now (a quay with a ship in); 0 = not now. */
  favour?(h: Haunt): number;
}

export interface CafeSnapshot { open:boolean; served:number; completed:number; waiting:number; customer:string; phase:string; drink:string; progress:number; stageProgress:number; revenue:number; requested:number; counts:Record<Drink,number>; }
export interface Crowd {
  readonly cafe?: CafeSnapshot;
  requestCoffee?(id:string,drink:Drink,roof?:boolean,bread?:boolean):boolean;
  requestGrocery?(resident:Resident):boolean;
  readonly lab?: LabSnapshot;
  requestResearch?():boolean;
  dispatchRobot?():boolean;
  readonly outdoor?: OutdoorSnapshot;
  requestOuting?(guest:Guest,kind?:OutingKind,afterCoffee?:boolean):boolean;
  cancelOuting?():boolean;
  readonly studio?: StudioSnapshot;
  commissionToy?(toy:Toy):boolean;
  readonly photography?: PhotoSnapshot;
  requestPhoto?(site:PhotoSite):boolean;
  readonly journal?:JournalSnapshot;
  readonly journalRevision?:number;
  readonly minds?:Record<Resident,MindSnapshot>;
  readonly memorySaved?:boolean;
  checkpoint?():unknown;
  markSaved?(saved:boolean):void;
  readonly collaboration?:CollaborationSnapshot;
  harborVisitorEvent?(id:number,event:'arrival'|'departure',x:number,z:number):void;
  requestContract?(kind:ContractKind):boolean;
  cancelContract?():boolean;
  readonly social?: SocialSnapshot;
  readonly meeting?:{active:Meeting|null;completed:number};
  requestMeeting?(a:Resident,b:Resident,site?:MeetingSite):boolean;
  cancelMeeting?():void;
  readonly drone?:DroneSnapshot;
  readonly terraceGuest?:string;
  readonly roofActivities?:{relax:number;exhibits:number;last:Toy|null;pending:number;busy:number[]};
  readonly interiorStyle?:number;
  setInteriorStyle?(style:number):void;
  requestCivicVisit?(resident:Resident,site:number):boolean;
  dispatchDrone?():boolean;
  readonly people: readonly Person[];
  readonly nav: NavGraph | null;
  readonly router: Router | null;
  readonly haunts: readonly Haunt[];
  readonly jobs: readonly Work[];
  /** Residents inside each home right now. */
  readonly atHome: ReadonlyMap<StructureId, number>;
  /** Every door somebody has used, and how far open it is (L29). */
  readonly doors: DoorTable;
  /** The town changed (or is shown for the first time). Does nothing until the dressing has arrived. */
  sync(shape: ShapePlan, dressing: DressingPlan | null, time: TimeSignal): void;
  step(dt: number, time: TimeSignal): void;
  /** A block landed in this cell: people near it stop and look (L26). */
  blockLanded(cell: CellKey): void;
  /** L50: the scuffle going on now, if any, and the means to start one at once (fixtures, sequences). */
  readonly scuffles: Scuffles;
  /** Makes somebody choose what to do now (an errand has come up for them), as soon as they can. */
  rethink(p: Person): void;
  /** Something stands in a cell for a while (L56: a market stall): walkers route round it (0 lifts it). */
  setCrowded(cell: CellKey, extra: number): void;
  /**
   * Mischief: somebody climbing out of the water at (x, y, z), facing `heading`, if there is somewhere to
   * stand within reach (a quay, a beach, a dock): they stand a moment and then walk into town and in at the
   * nearest door. Null if there is nowhere to stand there.
   */
  ashore(x: number, y: number, z: number, heading: number, look: number): Person | null;
  /**
   * Mischief (the UFO): somebody who was not one of the town's people out of doors (a sailor off a ship's deck),
   * standing at (x, y, z) off the walking graph, for the caller to take off their feet at once (thrower.grab).
   * Set down in town, they are as somebody come ashore: into town and in at the nearest door.
   */
  stray(x: number, y: number, z: number, heading: number, look: number): Person;
  /**
   * Mischief (src/life/mischief/thrown.ts): somebody out in the town is taken off their feet now (blown
   * over, picked up): out of their walk, their haunt and their errand (its chain hears it failed, as if
   * they had been called away), mode 'thrown', left exactly where they are for the caller to move. False
   * (and nothing done) for somebody indoors or gone.
   */
  upend(p: Person): boolean;
  /** The walking graph's node nearest a world point (-1 if none), as a person set down there would stand at. */
  nearestNode(x: number, y: number, z: number): number;
  /** Mischief: a thrown person back on their feet in this node's cell (they stand where they are): they choose again. */
  settle(p: Person, node: number): void;
}

const KIND_WEIGHT: Partial<Record<SocketType, number>> = {
  'haunt-square': 4,
  'haunt-shop': 3,
  'haunt-cafe': 3,
  'haunt-bench': 2.5,
  'haunt-pier': 2,
  'haunt-garden': 2,
  'haunt-fountain': 2,
  'haunt-viewpoint': 1.5,
  'haunt-visit': 1.5,
};
/** Where a walker waiting for a single-file stretch stops in their cell (0 = where they came in, 1 = the far edge). */
const WAIT_AT = 0.2;
const TURN_RATE = 9;
/** L28: how much a child prefers somewhere to play over anywhere else (a square weighs 4). */
const PLAY_WEIGHT = 5;
/** L26: the small hop after turning to look: how long, how high. */
const JUMP = 0.36;
const JUMP_HEIGHT = 0.12;
/** A keeper's stay in the lighthouse: all night (they come down when it is day). */
const KEEPER_NIGHT = 1e9;
/** A walker more than this far (radians) from the way they are to go turns on the spot before stepping off. */
const FACE_FIRST = 1;
const DIR_HEADING = [Math.PI, Math.PI / 2, 0, -Math.PI / 2] as const; // N E S W as headings (0 faces +z)

const scratch = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };

/** Who runs rather than walks: children, raiders, and anybody running from them (src/life/raid). */
const runs = (p: Person): boolean => p.child || p.raider === true || (p.brisk && (p.goal?.errand?.tag ?? '').startsWith('flee:'));
/** The gait now: a walk, a run, or (half of those running from raiders) a panic, arms up. */
const gait = (p: Person): 'walk' | 'run' | 'panic' => (!runs(p) ? 'walk' : !p.raider && !p.child && (p.goal?.errand?.tag ?? '').startsWith('flee:') && p.rank < 0.6 ? 'panic' : 'run');

export function createCrowd(opts: CrowdOptions = {}): Crowd {
  const people: Person[] = [];
  const byId = new Map<string, Person>();
  const atHome = new Map<StructureId, number>();
  const events = opts.events ?? {};
  let nav: NavGraph | null = null;
  let router: Router | null = null;
  let haunts: Haunt[] = [];
  let hauntById = new Map<string, Haunt>();
  let stranded = new Set<StructureId>();
  let jobs: Work[] = [];
  let seed = 0;
  let runCount = new Int16Array(0);
  let runSense = new Int8Array(0);
  /** Seconds since dusk began (0 by day): everyone has set off for home by PEOPLE.duskSpread. */
  let duskClock = 0;
  let planCursor = 0;
  const doors = createDoors();
  /** Cells with something standing in them a while, and how much dearer they are to cross (setCrowded). */
  const crowdedCells = new Map<CellKey, number>();
  /** Cluttered cells (café tables, benches) where somebody sits now: routes go round them while they do. */
  let seated = new Set<number>();
  const updateSeated = (): void => {
    if (!nav || !router) return;
    const now = new Set<number>();
    for (const p of people) if (!p.roofVisit && !p.localVisit && p.mode === 'linger' && p.seat >= 0 && p.node >= 0 && nav.nodes[p.node]!.clutter) now.add(p.node);
    for (const n of now) if (!seated.has(n)) router.setExtra(n, Math.max(PEOPLE.seatedExtra, crowdedCells.get(nav.nodes[n]!.cell) ?? 0));
    for (const n of seated) if (!now.has(n)) router.setExtra(n, crowdedCells.get(nav.nodes[n]!.cell) ?? 0);
    seated = now;
  };
  /** Shop doors (they stand open by day). */
  let shopDoors: string[] = [];

  // ── small helpers ─────────────────────────────────────────────────────
  const r = (p: Person, what: string, n = p.trips): number => rand(p.seed, what, n);
  const setHome = (home: StructureId, delta: number): void => {
    const count = Math.max(0, (atHome.get(home) ?? 0) + delta);
    atHome.set(home, count);
    events.home?.(home, count);
  };
  const homeDoor = (p: Person): NavDoor | null => (nav ? (usableDoors(nav, p.home)[0] ?? null) : null);
  const release = (p: Person): void => {
    if (p.held >= 0 && p.held < runCount.length && runCount[p.held]! > 0) runCount[p.held]!--;
    p.held = -1;
    p.queued = false;
  };
  const leaveHaunt = (p: Person): void => {
    if (p.goal?.haunt && p.goal.haunt.user === p) p.goal.haunt.user = null;
  };
  const clearWalk = (p: Person): void => {
    release(p);
    p.walk = null;
    p.at = 0;
    p.t = 0;
  };
  const place = (p: Person, node: number): void => {
    p.node = node;
    p.cell = nav!.nodes[node]!.cell;
  };
  const standAt = (p: Person, node: number): void => {
    const c = nodeCentre(nav!, node);
    place(p, node);
    p.x = c.x;
    p.z = c.z;
    p.y = nodeHeight(nav!, node);
  };

  // ── choosing where to go (L22, L25, L32) ───────────────────────────────
  /** Work that keeps somebody out when the rest go in: the lamplighter's round, the ringer's bell, the keeper's light, the baker's dawn. */
  const onDuty = (p: Person, time: TimeSignal): boolean => {
    const w = p.work;
    if (!w) return false;
    if (w.job === 'lamplighter') return (time.isDusk || time.isNight) && p.round < w.stations.length;
    if (w.job === 'bell-ringer') return time.isDusk && p.round === 0;
    if (w.job === 'keeper') return time.isDusk || time.isNight;
    if (w.job === 'baker') return time.isDawn;
    return false;
  };
  const mustBeHome = (p: Person, time: TimeSignal): boolean => {
    if (p.leaving) return false;
    if (time.isDay||time.isDusk&&(p.id===CORE_PREFIX+'Lumi'||(residentOf(p.id)&&meetings.snapshot().active?.members.includes(residentOf(p.id)!)))) return false;
    if (onDuty(p, time)) return false;
    if (time.isDawn) return p.rank > 0.35; // the early risers are out at dawn
    if (p.owl) return false;
    return duskClock >= p.rank * PEOPLE.duskSpread;
  };
  const homeGoal = (p: Person): Goal | null => {
    const door = homeDoor(p);
    if (!door) return null;
    return { kind: 'home', node: door.node, haunt: null, door, spot: null, face: NaN, pose: 'stand', linger: 0, seat: -1 };
  };
  const hauntGoal = (p: Person, h: Haunt): Goal => {
    const c = nodeCentre(nav!, h.node);
    const linger = PEOPLE.lingerMin + r(p, 'linger') * (PEOPLE.lingerMax - PEOPLE.lingerMin);
    const g: Goal = { kind: 'haunt', node: h.node, haunt: h, door: null, spot: null, face: NaN, pose: 'stand', linger, seat: -1 };
    const facing = (reach: number): void => {
      if (h.dir === undefined) return;
      const [dx, dz] = DIR4[h.dir]!;
      const side = (r(p, 'side') - 0.5) * 0.3;
      g.spot = { x: c.x + dx * reach - dz * side, z: c.z + dz * reach + dx * side };
      g.face = DIR_HEADING[h.dir]!;
    };
    const anywhere = (): void => {
      const a = r(p, 'angle') * Math.PI * 2, d = 0.08 + r(p, 'reach') * 0.14; // clear of whatever stands at the cell's edges
      g.spot = { x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d };
      g.face = r(p, 'face') * Math.PI * 2;
    };
    switch (h.type) {
      case 'haunt-square': {
        anywhere();
        const k = r(p, 'pose');
        g.pose = k < 0.5 ? 'stand' : k < 0.75 ? 'chat' : k < 0.88 ? 'look' : 'wave';
        break;
      }
      case 'haunt-garden':
        anywhere();
        g.pose = r(p, 'pose') < 0.7 ? 'tend' : 'stand';
        break;
      case 'haunt-shop': {
        // Half go in (a shop with a door); the rest stand at the window or the counter.
        const door = h.structure !== undefined ? usableDoors(nav!, h.structure).find((d) => d.node === h.node) : undefined;
        if (door && r(p, 'go-in') < 0.5) g.door = door;
        else {
          // At the window, close to the wall and off to one side of the doorway: the middle of the street is
          // left to whoever walks past (a shop on a lane one cell wide is the common case).
          const side = r(p, 'window') < 0.5 ? -0.27 : 0.27;
          if (h.dir !== undefined) {
            const [dx, dz] = DIR4[h.dir]!;
            g.spot = { x: c.x + dx * 0.3 - dz * side, z: c.z + dz * 0.3 + dx * side };
            g.face = DIR_HEADING[h.dir]!;
          }
          g.pose = r(p, 'pose') < 0.5 ? 'chat' : 'stand';
        }
        break;
      }
      case 'haunt-visit': {
        const door = h.structure !== undefined ? usableDoors(nav!, h.structure).find((d) => d.node === h.node) : undefined;
        if (door) g.door = door;
        else facing(0.2);
        break;
      }
      case 'haunt-cafe':
      case 'haunt-bench': {
        const seat = h.name !== undefined ? opts.seatAt?.(h.name) : null;
        g.pose = 'sit';
        if (seat && Math.abs(seat.x - c.x) <= 0.5 && Math.abs(seat.z - c.z) <= 0.5) {
          g.spot = { x: seat.x, z: seat.z };
          g.face = seat.face;
          g.seat = Math.max(0, seat.y - keyY(h.cell) * 0.8);
        } else if (h.dir !== undefined) {
          facing(0.05);
          g.seat = 0;
        } else {
          // Where the seat is not known (no frame for it), round the table: each seat its own place by its
          // number, facing the middle (two seats of one table never one spot).
          const n = Number((h.name ?? '').match(/(\d+)$/)?.[1] ?? 0);
          const a = n * (Math.PI / 2) + 0.4;
          g.spot = { x: c.x + Math.sin(a) * 0.24, z: c.z + Math.cos(a) * 0.24 };
          g.face = a + Math.PI;
          g.seat = 0;
        }
        break;
      }
      case 'haunt-pier':
        facing(0.3);
        g.pose = 'fish';
        g.linger *= 1.5;
        break;
      case 'haunt-fountain':
        facing(0.27);
        g.pose = r(p, 'pose') < 0.6 ? 'stand' : 'look';
        break;
      case 'haunt-viewpoint':
      case 'haunt-ship':
        facing(0.3);
        g.pose = 'look';
        break;
      case 'haunt-night':
        facing(0.3);
        g.pose = h.name === 'fisher' ? 'fish' : 'look';
        g.linger = 30 + r(p, 'linger') * 30;
        break;
      case 'workplace': {
        const [job, , ref] = (h.name ?? '').split('|');
        // The door they go in at: the workplace's, or for a miller's far station the windmill's.
        const building = job === 'miller' && ref ? Number(ref) : h.structure;
        const door = nav!.doors.find((d) => d.node === h.node && d.structure === building);
        const beside = (pose: PoseName, lo: number, hi: number): void => {
          // Beside the door, back to the wall, looking out.
          if (h.dir !== undefined) {
            const [dx, dz] = DIR4[h.dir]!;
            // Not in front of a shop's door, which stands open by day (L29): by its window.
            const side = door && shopDoors.includes(door.feature) ? -0.3 : r(p, 'side') < 0.5 ? -0.3 : 0.3;
            g.spot = { x: c.x - dx * 0.24 - dz * side, z: c.z - dz * 0.24 + dx * side };
            g.face = DIR_HEADING[h.dir]!;
          } else anywhere();
          g.pose = pose;
          g.linger = lo + r(p, 'linger') * (hi - lo);
        };
        switch (job) {
          case 'shopkeeper':
            beside('sweep', 14, 30);
            break;
          case 'baker':
            beside('carry', 14, 30);
            break;
          case 'miller':
            if (door) g.door = door;
            g.linger = 3 + r(p, 'linger') * 3;
            break;
          case 'keeper':
            if (door) g.door = door;
            g.linger = KEEPER_NIGHT; // until day (the visit case lets them out)
            break;
          case 'bell-ringer':
            if (door) g.door = door;
            g.linger = 8;
            break;
          case 'fisher':
            facing(0.3);
            g.pose = 'fish';
            g.linger = 30 + r(p, 'linger') * 30;
            break;
          case 'gardener':
            anywhere();
            g.pose = 'tend';
            g.linger = 12 + r(p, 'linger') * 14;
            break;
          case 'vendor':
            facing(0.16);
            g.pose = r(p, 'pose') < 0.5 ? 'chat' : 'stand';
            g.linger = 30 + r(p, 'linger') * 30;
            break;
          case 'guard':
            g.spot = { x: c.x, z: c.z };
            g.face = r(p, 'face') * Math.PI * 2;
            g.linger = 2 + r(p, 'linger') * 3;
            break;
          case 'lamplighter':
            g.spot = { x: c.x + (r(p, 'lx') - 0.5) * 0.2, z: c.z + (r(p, 'lz') - 0.5) * 0.2 };
            g.pose = 'wave'; // an arm up to the lamp
            g.linger = 0.6;
            break;
          default:
            anywhere();
        }
        break;
      }
      case 'haunt-play':
        anywhere();
        g.linger = h.name === 'kite' ? 15 + r(p, 'linger') * 15 : 1 + r(p, 'linger') * 1.5;
        break;
      case 'haunt-stoop':
        if (h.name === 'step') {
          facing(-0.3); // back against the house, on the step
          g.pose = 'sit';
          g.seat = 0;
        } else {
          facing(0.25);
          g.pose = 'tend';
        }
        break;
      default:
        anywhere();
    }
    if (g.spot && g.seat < 0) g.spot = freeSpot(p, h.node, g.spot);
    return g;
  };
  /**
   * People are solid: a spot to stand at that nobody else stands at or is on the way to (a busy square
   * shows people near each other, not inside each other). The spot asked for if it is free, else the
   * nearest free one round the cell.
   */
  const freeSpot = (p: Person, node: number, want: Point): Point => {
    const taken: Point[] = [];
    for (const q of people) {
      if (q === p || q.mode === 'gone' || q.mode === 'home' || q.mode === 'visit') continue;
      if (q.mode === 'linger' || q.mode === 'wait') {
        if (q.node === node) taken.push({ x: q.x, z: q.z });
      } else if (q.goal?.node === node && q.goal.spot) taken.push(q.goal.spot);
    }
    const free = (s: Point): boolean => taken.every((t) => Math.hypot(t.x - s.x, t.z - s.z) >= BODY + 0.08);
    if (free(want)) return want;
    const c = nodeCentre(nav!, node);
    let best = want, bestD = Infinity;
    for (let ring = 1; ring <= 2; ring++) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + ring * 0.4;
        const r = ring * 0.17;
        const s = { x: Math.max(c.x - 0.36, Math.min(c.x + 0.36, want.x + Math.cos(a) * r)), z: Math.max(c.z - 0.36, Math.min(c.z + 0.36, want.z + Math.sin(a) * r)) };
        // Not out where a door's leaf swings, by its wall.
        if (doorDirs(nav!, node).some((dir) => (s.x - c.x) * -DIR4[dir]![0] + (s.z - c.z) * -DIR4[dir]![1] > -0.05)) continue;
        const d = Math.hypot(s.x - want.x, s.z - want.z);
        if (free(s) && d < bestD) {
          bestD = d;
          best = s;
        }
      }
      if (bestD < Infinity) break;
    }
    return best;
  };
  const pickHaunt = (p: Person, time: TimeSignal): Haunt | null => {
    if (!nav || p.node < 0) return null;
    const part = nav.part[p.node]!;
    const night = !time.isDay && !time.isDawn;
    const lastId = p.goal?.haunt?.id;
    const open: Haunt[] = [];
    const weights: number[] = [];
    const here = nav.nodes[p.node]!.cell;
    const strandedHome = stranded.has(p.home);
    // When it is windy, a kite is the thing (L28).
    const windy = p.child && opts.wind !== undefined && opts.wind(p.x, p.z).strength > PEOPLE.kiteWind;
    for (const h of haunts) {
      if (h.user !== null || h.id === lastId || nav.part[h.node] !== part) continue;
      let w: number;
      if (strandedHome) w = h.type === 'haunt-stoop' && h.structure === p.home ? 1 : 0;
      else if (night) w = h.type === 'haunt-night' && p.owl ? 1 : 0;
      else if (h.type === 'haunt-ship') w = opts.favour?.(h) ?? 0;
      else if (h.type === 'haunt-play') w = !p.child ? 0 : h.name !== 'kite' ? PLAY_WEIGHT : windy ? PLAY_WEIGHT * 2 : 1;
      else w = h.type === 'haunt-visit' && h.structure === p.home ? 0 : (KIND_WEIGHT[h.type] ?? 0);
      if (w <= 0) continue;
      open.push(h);
      weights.push(w);
    }
    if (open.length === 0) return null;
    // The kind first, by its weight, whatever the number of places of that kind; then a place of that
    // kind, nearer ones more likely. Flying a kite and chasing pigeons are two kinds of play.
    const kindOf = (h: Haunt): string => (h.type === 'haunt-play' ? `play:${h.name ?? ''}` : h.type);
    const kinds = [...new Set(open.map(kindOf))];
    const kind = kinds[Math.min(kinds.length - 1, pickIndex(kinds.map((k) => weights[open.findIndex((h) => kindOf(h) === k)]!), r(p, 'kind')))]!;
    const of = open.filter((h) => kindOf(h) === kind);
    const near = of.map((h) => 1 / (6 + Math.abs(keyX(h.cell) - keyX(here)) + Math.abs(keyZ(h.cell) - keyZ(here))));
    return of[pickIndex(near, r(p, 'place'))]!;
  };
  /** Where their job wants them now, if anywhere. */
  const workGoal = (p: Person, time: TimeSignal): Goal | null => {
    const w = p.work;
    if (!w || !nav || p.node < 0 || w.stations.length === 0) return null;
    const to = (i: number): Goal | null => {
      const h = w.stations[i]!;
      if (nav!.part[h.node] !== nav!.part[p.node]) return null;
      p.station = i;
      return hauntGoal(p, h);
    };
    switch (w.job) {
      case 'lamplighter':
        return onDuty(p, time) ? to(p.round) : null;
      case 'bell-ringer':
      case 'keeper':
        return onDuty(p, time) ? to(0) : null;
      case 'baker':
        if (time.isDawn) return to(0);
        break;
      default:
    }
    if (!time.isDay) return null;
    // By day: mostly at work, sometimes off like anybody else. A guard and a miller keep to their round.
    const keen = w.job === 'guard' || w.job === 'miller' ? 0.92 : 0.7;
    if (r(p, 'work') >= keen) return null;
    return to(w.stations.length > 1 ? (p.station + 1) % w.stations.length : 0);
  };
  /** What a person does next, as a goal waiting for its route. Null: nothing to do, stay. */
  const journal=createJournal(),minds=createMinds(),resting=new Set<Resident>();let memoryEnabled=false,memorySaved=false;
  const lab=createLab(),outdoor=createOutdoor(),studio=createStudio(),photography=createPhotoJournal(),social=createSocial(m=>{minds.record(m.a,m.kind,m.topic??JOURNAL_LABELS[m.kind],m.seconds,m.b,m.site);minds.record(m.b,m.kind,m.topic??JOURNAL_LABELS[m.kind],m.seconds,m.a,m.site);if(m.kind!=='visit')journal.record(m.kind,[m.a,m.b],m.topic??JOURNAL_LABELS[m.kind],m.seconds,m.site??(m.kind==='coffee'?'rustle':m.kind==='outing'?'outdoor':undefined));}),drone=createDrone(),meetings=createMeetings(),collaboration=createCollaboration();
  let contractFlight:{id:number;trips:number}|null=null;
  let interiorStyle=0;
  let relaxVisits=0,exhibits=0,lastExhibit:Toy|null=null;
  const pendingExhibits:Toy[]=[];
  const hasRoof=(style:number)=>!!shapeNow&&Object.hasOwn(VENUE_SITES,style)&&venueCells(style as VenueId).every(([x,z])=>shapeNow!.world.blocks.get(key(x,1,z))?.style===style);
  let cafeService:BrewOrder|null=null,cleanRemaining=0,bakeElapsed=0;
  let localDoorOwner:string|undefined;
  let cafeServed=0,cafeCompleted=0,cafeOpen=false,cafeRevenue=0;
  const cafeCounts:Record<Drink,number>={espresso:0,americano:0,latte:0,cappuccino:0};
  const localWorking=(p:Person,style:number)=>!hasRoof(style)||p.localVisit?.purpose==='work'&&p.localVisit.phase==='seated';
  const atCafe=(p:Person,stop:Goal['cafeStop'])=>p.visible&&p.mode==='linger'&&p.goal?.cafeStop===stop&&(stop!=='counter'||localWorking(p,7));
  // Open bar: Milo faces the visitor by default, turning only toward side-mounted equipment.
  const cafeFacing=(p:Person,fallback:number):number=>{
    if(p.goal?.cafeStop==='counter'){
      const guest=cafeService?people.find(q=>q.id===cafeService!.id&&q.visible):undefined;
      if(guest&&p.brewStage==='handoff')return venueHeading(p,guest);
      if(p.brewStage){const indoors=p.localVisit?.purpose==='work'&&p.localVisit.phase==='seated';return venueHeading(p,indoors?BREW_CONTACTS[p.brewStage]:R.outdoorMachine);}
      if(guest)return venueHeading(p,guest);
      if(p.localVisit?.purpose==='work'&&p.localVisit.phase==='seated')return venueHeading(p,R.pickup);
    }
    if(p.goal?.cafeStop==='order'&&(p.cafePhase==='waiting'||p.cafePhase==='brewing')){
      const barista=people.find(q=>q.id===CORE_PREFIX+'Milo'&&q.visible);
      if(barista&&(!hasRoof(7)||p.localVisit?.purpose==='pickup'))return venueHeading(p,barista);
    }
    return fallback;
  };
  const coffeeNeed=new Map<Resident,number>([['Nini',45],['Kiki',35],['Pip',25],['Lumi',15],['Momo',12],['Coco',20],['Ollie',8]]);
  const coffeeThreshold:Partial<Record<Resident,number>>={Nini:55,Kiki:65,Pip:70,Lumi:48,Momo:74,Coco:68,Ollie:76};
  const wantsCoffee=(p:Person)=>{const name=residentOf(p.id);return !!name&&name!=='Milo'&&(coffeeNeed.get(name)??0)>=(coffeeThreshold[name]??60)&&collaboration.canBuy(name,preferredDrink(p.id))&&collaboration.balance(name)>=MENU[preferredDrink(p.id)].price+20;};
  const clearCoffee=(p:Person)=>{const name=residentOf(p.id);if(name)collaboration.refundCoffee(name);p.cafePhase=undefined;p.cafeDrink=undefined;p.cafeBread=undefined;if(!p.cafeRequest)p.roofPreference=undefined;};
  const stepCafe=(dt:number,time:TimeSignal):void=>{
    cafeOpen=time.isDay||time.isDawn;
    for(const p of people)p.pickupProgress=undefined;
    if(cafeOpen)for(const [name,need] of coffeeNeed)coffeeNeed.set(name,Math.min(120,need+Math.max(0,dt)));
    const milo=people.find(p=>p.id===CORE_PREFIX+'Milo');
    const available=!!milo&&atCafe(milo,'counter');
    if(milo){milo.brewStage=undefined;milo.brewDrink=undefined;milo.brewProgress=0;}
    if(!cafeOpen){
      cafeService=null;cleanRemaining=0;bakeElapsed=0;
      for(const name of coffeeNeed.keys())collaboration.refundCoffee(name);
      for(const p of people){p.cafeRequest=undefined;p.cafeBreadRequest=undefined;if(p.cafePhase){clearCoffee(p);if(p.mode==='linger'&&p.goal?.cafeStop)p.timer=0;}}
      return;
    }
    if(available&&milo)milo.timer=Math.max(milo.timer,2);
    for(const p of people){
      if(p.cafeRequest&&time.seconds-(p.cafeRequestAt??time.seconds)>90){p.cafeRequest=undefined;p.cafeBreadRequest=undefined;p.roofPreference=undefined;}
      if(!p.cafePhase)continue;
      if(p.cafePhase==='drinking'&&!atCafe(p,'seat'))clearCoffee(p);
      if((p.cafePhase==='waiting'||p.cafePhase==='brewing')&&!atCafe(p,'order'))clearCoffee(p);
      if(p.cafePhase==='ready'&&time.seconds-(p.cafeSince??time.seconds)>35){clearCoffee(p);if(p.mode==='linger')p.timer=0;}
      if(p.cafePhase==='waiting'||p.cafePhase==='brewing'){
        if(time.seconds-(p.cafeSince??time.seconds)>55){clearCoffee(p);p.timer=0;}
        else p.timer=Math.max(p.timer,2);
      }
    }
    // Supplies arrive through Momo's actual delivery route, never automatically at the counter.
    if(available&&cleanRemaining>0)cleanRemaining=Math.max(0,cleanRemaining-dt);
    if(cafeService){
      const p=people.find(q=>q.id===cafeService!.id);
      if(!p||!atCafe(p,'order')||p.cafePhase!=='brewing'){const name=residentOf(cafeService.id);if(name)collaboration.refundCoffee(name);cafeService=null;}
      else if(available&&(!hasRoof(7)||p.localVisit?.purpose==='pickup'&&p.localVisit.phase==='seated'&&canHandoff(milo!,p))&&advanceOrder(cafeService,dt)){
        const name=residentOf(p.id);
        if(name&&collaboration.settleCoffee(name,cafeService.drink,time.seconds)){
          p.cafePhase='ready';p.cafeSince=time.seconds;p.timer=0;coffeeNeed.set(name,0);
          cafeServed++;cafeRevenue+=MENU[cafeService.drink].price+(p.cafeBread?BREAD_PRICE:0);if(p.cafeBread)journal.record('coffee',['Milo',name],'咖啡与新鲜面包已交付',time.seconds,'rustle');cafeCounts[cafeService.drink]++;
        }else{clearCoffee(p);p.timer=0;}
        cafeService=null;cleanRemaining=2.2;
      }
    }
    // Only one table is currently modeled. Never accept a second order while its seat is reserved.
    if(!cafeService&&cleanRemaining<=0&&available&&!people.some(p=>p.roofVisit||p.cafePhase==='ready'||p.cafePhase==='drinking'||p.mode==='walk'&&p.goal?.cafeStop==='seat')){
      const p=people.filter(q=>q.cafePhase==='waiting'&&atCafe(q,'order')).sort((a,b)=>(a.cafeSince??0)-(b.cafeSince??0)||a.id.localeCompare(b.id))[0];
      if(p){const name=residentOf(p.id),drink=p.cafeDrink??preferredDrink(p.id);
        if(name&&collaboration.reserveCoffee(name,drink,!!p.cafeBread)){p.cafePhase='brewing';p.cafeSince=time.seconds;p.cafeDrink=drink;cafeService={id:p.id,drink,step:0,elapsed:0};if(hasRoof(7)){p.localVisit=createLocalVisit(7,'pickup',{x:p.x,y:p.y,z:p.z});p.pose='walk';p.seat=-1;}}
        else{clearCoffee(p);p.timer=0;if(name)coffeeNeed.set(name,0);}
      }
    }
    if(available&&!cafeService&&cleanRemaining<=0&&!people.some(p=>p.cafePhase==='waiting'||p.cafePhase==='brewing')&&collaboration.canBake()){
      bakeElapsed+=dt;if(bakeElapsed>=BAKE_SECONDS){bakeElapsed=0;if(collaboration.bakeBatch())journal.record('creation',['Milo'],'烘焙完成 · 4 份面包',time.seconds,'rustle');}
    }else bakeElapsed=0;
    if(milo&&available){
      const guest=cafeService?people.find(q=>q.id===cafeService!.id):undefined;
      const st=cafeService&&(!hasRoof(7)||guest?.localVisit?.purpose==='pickup'&&guest.localVisit.phase==='seated'&&canHandoff(milo,guest))?orderStage(cafeService):null;
      if(guest&&st?.stage==='handoff')guest.pickupProgress=st.progress;
      milo.brewStage=st?.stage??(cleanRemaining>0?'clean':undefined);
      milo.brewDrink=cafeService?.drink;
      milo.brewProgress=st?.progress??(cleanRemaining>0?1-cleanRemaining/2.2:0);
      const pose:PoseName='stand';
      if(milo.pose!==pose){milo.pose=pose;milo.poseTime=0;}
    }
  };
  const coreGoal = (p:Person, time:TimeSignal, override?:Goal['cafeStop'],campOverride:boolean|OutingKind=false,photoOverride?:PhotoSite,supplyOverride=false):Goal|null => {
    const routine=routineOf(p.id);
    if(!routine||!nav||p.node<0||(!time.isDay&&!time.isDawn&&!(time.isDusk&&p.id===CORE_PREFIX+'Lumi')))return null;
    const outing=outdoor.snapshot();
    const camping=campOverride||(!override&&!p.cafeRequest&&!!outing.guest&&(p.id===CORE_PREFIX+'Kiki'||p.id===CORE_PREFIX+outing.guest));
    const activity=typeof campOverride==='string'?campOverride:outing.kind;
    const sport=camping&&activity!=='camp';
    const labPriority=!camping&&p.id===CORE_PREFIX+'Nini'&&lab.snapshot().queued&&!p.cafeRequest;
    const st=studio.snapshot();
    const studioPriority=!camping&&p.id===CORE_PREFIX+'Pip'&&!!(st.order||st.queued||pendingExhibits.length&&interiorStyle!==10)&&!p.cafeRequest;
    const takingPhoto=!camping&&!override&&!p.cafeRequest&&p.id===CORE_PREFIX+'Lumi'&&(time.isDusk||!!photoOverride||!!photography.pending()||time.isDawn||!wantsCoffee(p));
    const photoSite=takingPhoto&&!override?(photoOverride??photography.choose(time.isDusk?'rustle-roof':undefined)):undefined;
    const name=residentOf(p.id),mind=name?minds.metrics(name):null;
    const leisure=!!mind&&(mind.joy<45||mind.inspiration<35)&&!labPriority&&!studioPriority&&!time.isDawn;
    const cafeStop=supplyOverride||camping||photoSite?undefined:override??(p.id===CORE_PREFIX+'Milo'?'counter':(p.cafeRequest||(!labPriority&&!studioPriority&&!time.isDawn&&wantsCoffee(p)))?'order':undefined);
    const stop:TownStop = supplyOverride?{label:'Rustle 食材交货点',...SUPPLY_STOP}:photoSite?PHOTO_SITES[photoSite]:camping?{label:sport?'Whizwave 运动场':'Whizwave 滨水营地',...(sport?(p.id===CORE_PREFIX+'Kiki'?WHIZWAVE_SPORT.host:WHIZWAVE_SPORT.guest):(p.id===CORE_PREFIX+'Kiki'?CAMP_HOST:CAMP_GUEST))}:cafeStop==='counter'?{label:'Rustle 咖啡操作台',...CAFE_STOPS.counter}:
      cafeStop==='order'?{label:'Rustle 点单区',...CAFE_STOPS.order}:
      cafeStop==='seat'?{label:'Rustle 露台座位',...CAFE_STOPS.seat}:
      labPriority||studioPriority||time.isDawn||!leisure&&p.trips%4<2?routine.work:routine.hobby;
    const studioWork=!camping&&!cafeStop&&p.id===CORE_PREFIX+'Pip'&&stop===routine.work;
    const labWork=!cafeStop&&p.id===CORE_PREFIX+'Nini'&&stop===routine.work;
    const shopWork=!camping&&!cafeStop&&p.id===CORE_PREFIX+'Kiki'&&stop===routine.work;
    let best=-1,score=Infinity;
    for(let i=0;i<nav.nodes.length;i++){
      const n=nav.nodes[i]!;
      if(nav.part[i]!==nav.part[p.node]||!['path','plaza','garden','grass','deck','trail'].includes(n.surface)||keyY(n.cell)!==(stop.level??1)||n.clutter&&cafeStop!=='seat')continue;
      const c=nodeCentre(nav,i),d=Math.hypot(c.x-stop.x,c.z-stop.z)+(n.surface==='grass'?.35:0);
      if(d<score){best=i;score=d;}
    }
    if(best<0||score>4)return null;
    const c=nodeCentre(nav,best);
    if((cafeStop||labWork||shopWork||camping||studioWork||photoSite||stop.level!==undefined)&&Math.hypot(c.x-stop.x,c.z-stop.z)>.55)return null;
    return {kind:'haunt',node:best,haunt:null,door:null,spot:supplyOverride||photoSite?{x:stop.x,z:stop.z}:studioWork?{x:c.x,z:c.z-.20}:shopWork?{x:c.x,z:c.z-.20}:camping?{x:stop.x,z:stop.z}:labWork?{x:c.x,z:c.z-.20}:cafeStop==='seat'||cafeStop==='counter'?{x:c.x,z:c.z}:freeSpot(p,best,{x:c.x,z:c.z}),face:photoSite?Math.atan2(PHOTO_SITES[photoSite].tx-c.x,PHOTO_SITES[photoSite].tz-c.z):cafeStop==='counter'?Math.PI/2:cafeStop==='order'?-Math.PI/2:cafeStop==='seat'?Math.PI/2:labWork||shopWork||studioWork?Math.PI:camping?(p.id===CORE_PREFIX+'Kiki'?Math.PI/2:-Math.PI/2):NaN,pose:cafeStop==='seat'?'sit':cafeStop||labWork||shopWork||camping||studioWork||photoSite?'stand':'look',linger:photoSite?6:cafeStop==='seat'?10:cafeStop?25:stop===routine.work?22:12,seat:cafeStop==='seat'?.22:-1,coreStop:stop.label,coreCell:nav.nodes[best]!.cell,...(supplyOverride?{supplyDelivery:true}:{}),...(name==='Ollie'&&stop===routine.work?{harborPatrol:true}:{}),...(cafeStop?{cafeStop}:{}),...(labWork?{labWork:true}:{}),...(studioWork?{studioWork:true}:{}),...(photoSite?{photoSite}:{}),...(camping?{outdoorStop:sport?activity:'camp' as const}:shopWork?{outdoorStop:'shop' as const}:{})};
  };
  // Committed jobs, orders, outings, photographs and roof routes have priority.
  const meetingFree=(p:Person):boolean=>{
    const name=residentOf(p.id),outing=outdoor.snapshot();
    if(!name||p.leaving||p.shutIn||p.localVisit||p.roofVisit||p.cafePhase||p.cafeRequest||p.load||p.scuffle||p.tumble||p.mode==='gone'||p.mode==='thrown'||p.mode==='hop'||p.node<0)return false;
    if(outing.guest&&(name==='Kiki'||name===outing.guest))return false;
    if(p.goal?.civicWork&&p.mode==='visit'||p.goal?.supplyDelivery||p.want?.supplyDelivery||p.goal?.harborPatrol&&p.mode==='linger')return false;
    const job=collaboration.snapshot().active;if(job&&CONTRACTS[job.kind].provider===name)return false;
    if(name==='Nini'&&lab.snapshot().queued||name==='Pip'&&(studio.snapshot().order||studio.snapshot().queued||pendingExhibits.length)||name==='Lumi'&&photography.pending())return false;
    return !p.brewStage&&!p.labStage&&!p.outdoorStage&&!p.studioStage&&!p.photoStage;
  };
  const meetingGoal=(p:Person,slot:number,site:MeetingSite='plaza'):Goal|null=>{
    if(!nav||!router||p.node<0)return null;
    const spots=MEETING_SITES[site]?.spots,spot=spots?.[slot];if(!spot)return null;
    let best=-1,score=.56;
    for(let i=0;i<nav.nodes.length;i++){
      const n=nav.nodes[i]!;if(keyY(n.cell)!==1||n.clutter||nav.part[i]!==nav.part[p.node]||!['path','plaza','garden','grass'].includes(n.surface))continue;
      const c=nodeCentre(nav,i),d=Math.hypot(c.x-spot.x,c.z-spot.z);if(d<score){best=i;score=d;}
    }
    if(best<0||!router.find(p.node,best,[p.home]))return null;
    return {kind:'haunt',node:best,haunt:null,door:null,spot:{x:spot.x,z:spot.z},face:Math.atan2(spots.reduce((a,q)=>a+q.x,0)/spots.length-spot.x,spots.reduce((a,q)=>a+q.z,0)/spots.length-spot.z),pose:'stand',linger:2,seat:-1,coreCell:nav.nodes[best]!.cell,coreStop:MEETING_SITES[site].label+' · 赴约',meetingSlot:slot,meetingSite:site};
  };
  const personFor=(name:Resident)=>people.find(p=>p.id===CORE_PREFIX+name);
  const meetingCandidate=(p:Person)=>meetingFree(p)&&!resting.has(residentOf(p.id)!)&&minds.metrics(residentOf(p.id)!).energy>=35&&p.chat<=0&&!p.want&&['home','wait','linger'].includes(p.mode);
  let meetingScan=0,duskMeeting=false;
  const meetingPlan=(members:Resident[],evening:boolean):MeetingPlan|null=>{
    const preferred:Partial<Record<Resident,MeetingSite>>={Milo:'rustle',Nini:'lab',Kiki:'outdoor',Pip:'studio',Lumi:'waterfront'};
    const sites:MeetingSite[]=evening?['waterfront','plaza']:[preferred[members[0]!]??'plaza','plaza','waterfront','rustle','lab','outdoor','studio'];
    sites.sort((a,b)=>members.reduce((n,r)=>n+(minds.snapshot(r).places[b]??0)-(minds.snapshot(r).places[a]??0),0));
    for(const group of [members,members.slice(0,2)]){
      for(const site of new Set(sites)){
        if(MEETING_SITES[site].spots.length<group.length)continue;
        if(group.every((name,slot)=>{const p=personFor(name);return !!p&&!!meetingGoal(p,slot,site);}))return {members:group,site,evening};
      }
    }return null;
  };
  const stepMeetings=(dt:number,time:TimeSignal)=>{
    const before=meetings.snapshot().active;
    if(!time.isDusk)duskMeeting=false;
    const evening=time.isDusk,open=time.isDay||time.isDawn||evening&&(!duskMeeting||!!before?.evening);
    meetingScan+=dt;
    const eligible=!before&&open&&meetingScan>=1?people.filter(p=>meetingCandidate(p)&&(!evening||p.mode!=='home'&&p.visible)).map(p=>residentOf(p.id)!):[];
    if(meetingScan>=1)meetingScan=0;
    const result=meetings.step(dt,open,eligible,(name,slot)=>{
      const p=personFor(name),site=before?.site,spot=site?MEETING_SITES[site].spots[slot]:undefined;
      return !!p&&!!spot&&p.visible&&p.mode==='linger'&&p.goal?.meetingSlot===slot&&p.goal.meetingSite===site&&Math.hypot(p.x-spot.x,p.z-spot.z)<.22;
    },name=>{const p=personFor(name);return !!p&&meetingFree(p);},members=>meetingPlan(members,evening),members=>{const bonds=social.snapshot().bonds;let score=members.reduce((n,r)=>n+(100-minds.snapshot(r).connection)*.65,0)/members.length;for(const b of bonds)if(members.includes(b.a)&&members.includes(b.b))score+=b.affinity*.12;return score;});
    if(result){for(const pair of result.pairs)social.record(pair.a,pair.b,'visit',time.seconds,result.topic,result.site);journal.record('visit',result.members,result.topic,time.seconds,result.site);}
    const active=meetings.snapshot().active;
    if(active&&!before){
      if(active.evening)duskMeeting=true;
      for(const [slot,name] of active.members.entries()){
        const p=personFor(name),g=p?meetingGoal(p,slot,active.site):null;if(!p||!g){meetings.cancel();break;}
        p.want=g;if(p.mode==='wait')p.timer=0;
      }
    }
    if(!meetings.snapshot().active){
      for(const p of people){
        if(p.want?.meetingSlot!==undefined)p.want=null;
        if(p.goal?.meetingSlot!==undefined){
          p.goal.meetingSlot=undefined;p.goal.meetingSite=undefined;p.bubble=false;
          if(p.mode==='linger'){p.timer=0;p.pose='stand';}
          else if(p.mode==='walk'&&!p.want&&p.walk?.[p.at]?.kind==='move')p.want=nextGoal(p,time,false);
        }
      }
    }
  };
  const contractSitePresent=(kind:ContractKind)=>{
    const d=CONTRACTS[kind],style=d.site==='rustle'?7:d.site==='lab'?9:d.site==='outdoor'?8:10;
    return hasRoof(style)&& (d.kind==='lab'?hasRoof(9):d.kind==='toy'?hasRoof(10):true);
  };
  const contractAvailable=(kind:ContractKind):boolean=>{
    const d=CONTRACTS[kind],p=personFor(d.provider),q=personFor(d.customer),o=outdoor.snapshot();
    return !!p&&!!q&&!p.leaving&&!q.leaving&&!p.shutIn&&!p.cafeRequest&&!p.cafePhase&&meetings.slot(d.provider)<0&&(!o.guest||d.provider!==o.guest)&&contractSitePresent(kind);
  };
  const deliveryGoal=(p:Person,job:Contract):Goal|null=>{
    const d=CONTRACTS[job.kind];if(d.kind!=='toy'||residentOf(p.id)!==d.provider||!contractSitePresent(job.kind))return null;
    const g=meetingGoal(p,0,d.site);if(!g)return null;
    g.meetingSlot=undefined;g.meetingSite=undefined;g.deliveryId=job.id;g.coreStop=MEETING_SITES[d.site].label+' · 交付潮玩';g.linger=3;return g;
  };
  const stepCollaboration=(dt:number,time:TimeSignal)=>{
    const day=time.isDay||time.isDawn;
    const result=collaboration.step(dt,day,time.seconds,{
      available:contractAvailable,
      demand(kind){const d=CONTRACTS[kind],ledger=collaboration.snapshot();if(ledger.balances[d.customer]<d.price+20)return 0;
        if(d.kind==='toy'&&ledger.received[d.customer][d.toy]>=1)return 0;
        const last=ledger.receipts.find(r=>r.kind===kind);if(last&&time.seconds-last.seconds<150)return 0;
        const bond=social.snapshot().bonds.find(b=>[b.a,b.b].includes(d.provider)&&[b.a,b.b].includes(d.customer));
        if(kind==='gift'&&(bond?.affinity??20)<35)return 0;
        return (d.kind==='toy'?35:d.kind==='lab'?25:20)+(bond?.affinity??20)*.25+Math.min(20,ledger.balances[d.customer]/20);},
      begin(kind,id){
        const d=CONTRACTS[kind],p=personFor(d.provider);if(!p)return null;
        if(d.kind==='lab'){const l=lab.snapshot();if(l.queued||!l.ready||!lab.request())return null;contractFlight=null;return l.projects;}
        if(d.kind==='toy'){const st=studio.snapshot();if(st.order||st.queued||pendingExhibits.length||!studio.request(d.toy))return null;return st.counts[d.toy];}
        const ph=photography.snapshot();
        if(!coreGoal(p,time,undefined,false,d.photo)||!photography.request(d.photo))return null;
        if(!p.photoStage&&['home','linger','wait','visit'].includes(p.mode))p.timer=0;
        return ph.count;
      },
      produced(job){
        const d=CONTRACTS[job.kind];
        if(d.kind==='lab')return lab.snapshot().projects>job.baseline;
        if(d.kind==='toy')return studio.snapshot().counts[d.toy]>job.baseline;
        const ph=photography.snapshot();
        if(ph.records.some(r=>r.id>job.baseline&&r.site===d.photo))return true;
        // A queued photo is discarded by night; retry the same commission next day.
        const p=personFor(d.provider);
        if(p&&!p.cafePhase&&!p.cafeRequest&&photography.pending()!==d.photo&&ph.queued===null&&coreGoal(p,time,undefined,false,d.photo))photography.request(d.photo);
        return false;
      },
      delivered(job){
        const d=CONTRACTS[job.kind];if(!contractSitePresent(job.kind))return null;
        if(d.kind==='lab'){
          const l=lab.snapshot();
          if(contractFlight?.id===job.id&&l.trips>contractFlight.trips)return '机器人已抵达 Rustle 巡检点';
          if(nav&&lab.dispatch(nav))contractFlight={id:job.id,trips:l.trips};
          return null;
        }
        if(d.kind==='photo'){const photo=photography.snapshot().records.find(r=>r.id>job.baseline&&r.site===d.photo);return photo?'已交付相册 #'+photo.id+' · '+photo.title:null;}
        const p=personFor(d.provider),spot=MEETING_SITES[d.site].spots[0];
        if(p?.visible&&p.mode==='linger'&&p.goal?.deliveryId===job.id&&Math.hypot(p.x-spot.x,p.z-spot.z)<.22)return TOYS[d.toy].name+' 已送达 '+MEETING_SITES[d.site].label+' 的交付点';
        if(p&&!p.localVisit&&!p.roofVisit&&!p.cafePhase&&!p.cafeRequest&&!p.want&&['home','wait','linger'].includes(p.mode))p.want=deliveryGoal(p,job);
        return null;
      }
    });
    if(result){const d=CONTRACTS[result.kind];social.record(d.provider,d.customer,result.kind==='gift'?'gift':'cooperate',time.seconds,d.label,d.site);}
    const active=collaboration.snapshot().active;
    for(const p of people){
      if(p.want?.deliveryId!==undefined&&p.want.deliveryId!==active?.id)p.want=null;
      if(p.goal?.deliveryId!==undefined&&p.goal.deliveryId!==active?.id){p.goal.deliveryId=undefined;if(p.mode==='linger')p.timer=0;}
    }
  };
  const civicGoal=(p:Person,requested?:number,staff=false):Goal|null=>{
    if(!nav||!router||!memoryEnabled||p.node<0||(requested===undefined&&p.trips%7!==0)||p.cafeRequest||p.cafePhase||p.localVisit||p.roofVisit)return null;
    const name=residentOf(p.id);if(!name||(!requested&&(name==='Milo'||name==='Lumi'))||!staff&&(outdoor.snapshot().guest||lab.snapshot().queued||studio.snapshot().queued||collaboration.snapshot().active))return null;
    const ids=requested!==undefined?[requested]:name==='Nini'||name==='Pip'?[23,11]:[11,23];
    const start=Math.floor(p.trips/7)%ids.length;
    for(let i=0;i<ids.length;i++){
      const id=ids[(start+i)%ids.length],site=CIVIC_SITES.find(s=>s.id===id);if(!site||site.kind==='home')continue;
      const door=nav.doors.find(d=>d.node>=0&&civicAt(keyX(d.cell),keyZ(d.cell))?.id===id&&router!.find(p.node,d.node,[p.home,d.structure]));
      if(!door||people.some(q=>q!==p&&(staff?!!(q.want?.civicWork||q.goal?.civicWork):!(q.want?.civicWork||q.goal?.civicWork))&&(q.want?.civicId===id||q.goal?.civicId===id||q.mode==='visit'&&q.inside?.structure===door.structure)))continue;
      return {kind:'haunt',node:door.node,haunt:null,door,spot:null,face:NaN,pose:'stand',linger:staff?28:12,seat:-1,coreStop:site.name+(staff?' · 工作':''),coreCell:nav.nodes[door.node]!.cell,civicId:id,civicWork:staff};
    }return null;
  };
  const nextGoal = (p: Person, time: TimeSignal, fromHome: boolean): Goal | null => {
    p.trips++;
    if (p.leaving) return leaveGoal(p);
    if(routineOf(p.id)){
      const name=residentOf(p.id),slot=name?meetings.slot(name):-1,m=meetings.snapshot().active;
      if(name==='Momo'&&!p.cafeRequest&&!p.cafePhase&&(time.isDay||time.isDawn)&&collaboration.canDeliverSupply()){const g=coreGoal(p,time,undefined,false,undefined,true);if(g)return g;}
      if(slot>=0&&m&&meetingFree(p)&&(time.isDay||time.isDawn||time.isDusk&&m.evening)){const g=meetingGoal(p,slot,m.site);if(g)return g;}
      if(p.cafePhase==='drinking'&&p.goal?.cafeStop==='seat'){if(p.timer<=0&&(time.isDay||time.isDawn)){cafeCompleted++;const guest=residentOf(p.id);if(guest)social.record('Milo',guest,'coffee',time.seconds);}clearCoffee(p);}
      if(time.isDusk&&p.id===CORE_PREFIX+'Lumi'){clearCoffee(p);p.cafeRequest=undefined;p.cafeBreadRequest=undefined;const photo=coreGoal(p,time);if(photo?.photoSite){photography.assign(photo.photoSite);return photo;}}
      if(!time.isDay&&!time.isDawn){clearCoffee(p);p.cafeRequest=undefined;p.cafeBreadRequest=undefined;return fromHome?null:homeGoal(p);}
      if(p.cafePhase==='ready'){const seat=coreGoal(p,time,'seat');if(seat)return seat;clearCoffee(p);}
      if(p.cafePhase==='waiting'||p.cafePhase==='brewing')clearCoffee(p);
      const job=collaboration.snapshot().active;if(job?.phase==='delivery'&&!p.cafeRequest&&!p.cafePhase){const g=deliveryGoal(p,job);if(g)return g;}
      if(name&&!p.cafeRequest&&meetingFree(p)){const energy=minds.metrics(name).energy;if(energy<35)resting.add(name);if(energy>=65)resting.delete(name);if(resting.has(name)){if(fromHome){p.timer=5;return null;}const back=homeGoal(p);if(back)return back;}}
      if(!p.cafeRequest&&!p.cafePhase&&(name==='Momo'||name==='Coco')&&(time.isDawn||p.trips%4<2)){const work=civicGoal(p,name==='Momo'?11:23,true);if(work)return work;}
      const civic=civicGoal(p);if(civic)return civic;
      const goal=coreGoal(p,time);if(goal){if(goal.photoSite)photography.assign(goal.photoSite);return goal;}
    }
    // The town's chains first: an errand under way goes on; a new one may be offered.
    const e = opts.errands?.next(p, time);
    if (e) {
      const g = errandGoal(p, e);
      if (g) return g;
      opts.errands!.failed(p, e);
    }
    // Something still in their hands that no errand wants: it goes home with them.
    if (p.load) return fromHome ? null : homeGoal(p);
    const work = workGoal(p, time);
    if (work) return work;
    if (mustBeHome(p, time)) return fromHome ? null : homeGoal(p);
    // Out and about: mostly on to another place, sometimes home for a while.
    if (!fromHome && r(p, 'home') < 0.28) return homeGoal(p);
    const h = pickHaunt(p, time);
    if (h) return hauntGoal(p, h);
    return fromHome ? null : homeGoal(p);
  };
  /** The goal for an errand's step, or null if its place is not on the graph (or not where they can walk). */
  const errandGoal = (p: Person, e: ErrandStep): Goal | null => {
    if (!nav) return null;
    const node = nav.nodeAt.get(e.cell);
    if (node === undefined || (p.node >= 0 && nav.part[node] !== nav.part[p.node])) return null;
    let door: NavDoor | null = null;
    if (e.door) {
      door = nav.doors.find((d) => d.feature === e.door!.feature && d.structure === e.door!.structure && d.node === node) ?? null;
      if (!door) return null;
    }
    // A spot is in its own cell (a chain that falls back to another cell may keep its first one's spot: the walk
    // would end in a snap across to it).
    const c = nodeCentre(nav, node);
    const inCell = e.spot ? { x: Math.max(c.x - 0.45, Math.min(c.x + 0.45, e.spot.x)), z: Math.max(c.z - 0.45, Math.min(c.z + 0.45, e.spot.z)) } : null;
    const spot = door ? null : inCell ? freeSpot(p, node, inCell) : null;
    return { kind: 'errand', node, haunt: null, door, spot, face: e.face, pose: e.pose, linger: e.linger, seat: -1, errand: e };
  };
  const leaveGoal = (p: Person): Goal | null => {
    if (!nav || p.node < 0) return null;
    const part = nav.part[p.node]!;
    const here = nav.nodes[p.node]!.cell;
    // Out of the water already: they go in, not back out to sea.
    const inland = p.ashore === true;
    let best: Haunt | null = null;
    let bestD = Infinity;
    for (const h of haunts) {
      if (h.type !== 'way-out' || nav.part[h.node] !== part) continue;
      // Out over the water or off the map's edge, where they can step out of view, before a dead end.
      const d = Math.abs(keyX(h.cell) - keyX(here)) + Math.abs(keyZ(h.cell) - keyZ(here)) + (edgeOf(h.node) ? 0 : 1000);
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    if (!inland && best && edgeOf(best.node)) return { kind: 'leave', node: best.node, haunt: null, door: null, spot: null, face: NaN, pose: 'stand', linger: 0, seat: -1 };
    // No water or map's edge to step out of view at: they go in at the nearest door instead (gone inside, not
    // shrunk away where they stand; nothing in the town shrinks out of existence).
    let door: NavDoor | null = null;
    let doorD = Infinity;
    for (const d of nav.doors) {
      if (d.node < 0 || nav.part[d.node] !== part) continue;
      const c = nav.nodes[d.node]!.cell;
      const dd = Math.abs(keyX(c) - keyX(here)) + Math.abs(keyZ(c) - keyZ(here));
      if (dd < doorD) {
        doorD = dd;
        door = d;
      }
    }
    if (door) return { kind: 'leave', node: door.node, haunt: null, door, spot: null, face: NaN, pose: 'stand', linger: 0, seat: -1 };
    if (!best) return null;
    return { kind: 'leave', node: best.node, haunt: null, door: null, spot: null, face: NaN, pose: 'stand', linger: 0, seat: -1 };
  };

  /** The side of a node's cell that gives onto open water or the map's edge, as a unit (x, z), or null. */
  let terrain: ShapePlan['terrain'] | null = null;
  let blocks: ShapePlan['structureAt'] | null = null;
  const edgeOf = (node: number): [number, number] | null => {
    if (!nav || !terrain || node < 0) return null;
    const c = nav.nodes[node]!.cell;
    const x = keyX(c), y = keyY(c), z = keyZ(c);
    let best: [number, number] | null = null;
    for (const [dx, dz] of DIR4) {
      const nx = x + dx, nz = z + dz;
      const off = nx < 0 || nz < 0 || nx >= SIZE_X || nz >= SIZE_Z;
      if (!off) {
        if (terrain.height[columnIndex(nx, nz)] !== 0) continue;
        const n = key(nx, y, nz);
        if (nav.nodeAt.has(n) || blocks?.has(n)) continue;
      }
      // Water before the map's edge.
      if (!best || !off) best = [dx, dz];
      if (!off) break;
    }
    if (!best) return null;
    // How far out of view: off a dock's end it is a step down into a boat; down a beach, a wade.
    const out = nav.nodes[node]!.surface === 'deck' ? 0.45 : terrain.height[columnIndex(x, z)] !== 0 && nav.nodes[node]!.surface === 'sand' ? 1.6 : 0.7;
    return [best[0] * out, best[1] * out];
  };

  /** Seconds to walk the way out of view at the water or the map's edge, at a stroll. */
  const edgeTime = (p: Person): number => Math.hypot(p.edgeX, p.edgeZ) / (p.speed * 0.8);

  // ── routes ────────────────────────────────────────────────────────────
  /** Plans the walk to `goal` and starts it. False if there is no route. */
  const startWalk = (p: Person, goal: Goal): boolean => {
    if (!nav || !router || p.node < 0 || goal.node < 0) return false;
    const free = [p.home];
    if (goal.haunt?.structure !== undefined) free.push(goal.haunt.structure);
    if (goal.door) free.push(goal.door.structure);
    if (p.inside) free.push(p.inside.structure);
    const route = router.find(p.node, goal.node, free);
    if (!route) return false;
    const inside = p.mode === 'home' ? homeDoor(p) : p.mode === 'visit' ? p.inside : null;
    const pieces = buildWalk(nav, route, {
      ...(inside ? { startDoor: inside } : { from: { x: p.x, z: p.z } }),
      ...(goal.door ? { endDoor: goal.door } : goal.spot ? { to: goal.spot } : {}),
      // A raider runs his own line across the width of the way (a mob spread over the street, not a file).
      lane: p.raider ? (rand(p.seed, 'lane', p.trips) - 0.5) * 0.56 : PEOPLE.lane * (0.75 + rand(p.seed, 'lane') * 0.5),
      ...(opts.doorAt ? { doorAt: opts.doorAt } : {}),
    });
    if (p.mode === 'home') setHome(p.home, -1);
    leaveHaunt(p);
    clearWalk(p);
    if (goal.haunt && !goal.door) goal.haunt.user = p;
    p.goal = goal;
    p.want = null;
    p.walk = pieces;
    p.inside = null;
    p.mode = 'walk';
    p.dodge = p.dodgeTo = p.dodgeV = p.offX = p.offZ = 0;
    p.visible = true;
    p.pose = gait(p);
    p.seat = -1;
    p.stuck = 0;
    p.flying = false;
    // An errand's load is in their hands on the way; whatever else they hold stays in their hands (nothing
    // vanishes in view) until they are home with it (nextGoal sends them there next).
    p.load = goal.errand ? goal.errand.load : p.load;
    p.carrying = p.load !== null || (goal.haunt?.type === 'workplace' && (p.work?.job === 'miller' || p.work?.job === 'baker'));
    p.brisk = (goal.haunt?.type === 'workplace' && p.work?.job === 'lamplighter') || goal.errand?.brisk === true;
    enterPiece(p);
    return true;
  };
  const enterPiece = (p: Person): void => {
    const piece = p.walk![p.at]!;
    p.visible = piece.kind !== 'hide';
    if (piece.node !== p.node) {
      place(p, piece.node);
      if (piece.kind === 'move') events.passed?.(p.cell, p);
    }
    pieceAt(piece, p.t, scratch);
    p.x = scratch.x;
    p.y = scratch.y;
    p.z = scratch.z;
  };
  const senseOf = (link: number, from: number): number => {
    const l = nav!.links[link]!;
    const to = l.a === from ? l.b : l.a;
    const dh = nodeHeight(nav!, to) - nodeHeight(nav!, from);
    return dh > 0 ? 1 : dh < 0 ? -1 : nav!.nodes[to]!.cell > nav!.nodes[from]!.cell ? 1 : -1;
  };
  /** May this walker go on into the single-file stretch at the end of their piece? Takes it if so. */
  const mayEnter = (p: Person, piece: Piece): boolean => {
    // Raiders shove through a narrow way, never waiting their turn at it (and never holding it from others).
    if (p.raider) return true;
    if (piece.link < 0) return true;
    const run = nav!.runOf[piece.link]!;
    if (run < 0 || p.held === run) return true;
    const sense = senseOf(piece.link, piece.node);
    if (runCount[run]! > 0 && runSense[run] !== sense) return false;
    release(p);
    runCount[run]!++;
    runSense[run] = sense;
    p.held = run;
    return true;
  };
  const arrive = (p: Person): void => {
    const goal = p.goal;
    clearWalk(p);
    p.carrying = false;
    p.brisk = false;
    if (goal?.haunt?.type === 'workplace' && p.work) {
      if (p.work.job === 'lamplighter') {
        events.lamp?.(p.work.refs[p.station] ?? '', p);
        p.round = Math.max(p.round, p.station + 1);
      } else if (p.work.job === 'bell-ringer') {
        p.round = 1;
        if (p.work.structure !== undefined) events.bell?.(p.work.structure, p);
      }
    }
    if(goal?.cafeStop==='order'){p.cafePhase='waiting';p.cafeSince=now?.seconds??0;p.cafeDrink=p.cafeRequest??preferredDrink(p.id);p.cafeBread=!!p.cafeRequest&&!!p.cafeBreadRequest;p.cafeRequest=undefined;p.cafeBreadRequest=undefined;}
    else if(goal?.cafeStop==='seat'&&p.cafePhase==='ready'){p.cafePhase='drinking';if(hasRoof(7)&&interiorStyle!==7&&(now?.isDay||now?.isDawn)&&(p.roofPreference??(cafeServed%2===0))&&!people.some(q=>q.roofVisit)){p.roofVisit=createRoofVisit({x:p.x,y:p.y,z:p.z});}}
    else if(goal?.cafeStop!=='counter')clearCoffee(p);
    if (!goal) {
      p.mode = 'linger';
      p.timer = 2;
      return;
    }
    // The chain hears first: it sets down, picks up, fills a stall (and may change what is in their hands).
    if (goal.errand) opts.errands?.arrived(p, goal.errand);
    if (goal.kind === 'home') {
      p.load = null; // put away inside
      p.mode = 'home';
      p.visible = false;
      p.timer = PEOPLE.homeMin + r(p, 'home-stay') * (PEOPLE.homeMax - PEOPLE.homeMin);
      setHome(p.home, 1);
    } else if (goal.kind === 'leave' && goal.door) {
      // In at a door, and gone.
      remove(p);
    } else if (goal.kind === 'leave') {
      p.mode = 'linger';
      p.pose = 'wave';
      p.poseTime = 0;
      p.timer = PEOPLE.fade;
      // Down into the water, or off the edge, if there is one: they walk on out of view.
      const edge = edgeOf(p.node);
      p.edgeX = edge?.[0] ?? 0;
      p.edgeZ = edge?.[1] ?? 0;
      if (edge) {
        p.pose = 'walk';
        p.timer = p.fadeTime = edgeTime(p);
      }
    } else if (goal.door) {
      p.mode = 'visit';
      p.visible = false;
      p.inside = goal.door;
      p.timer = goal.linger;
    } else {
      p.mode = 'linger';
      p.pose = goal.pose;
      p.poseTime = 0;
      p.seat = goal.seat;
      p.timer = goal.linger;
      if(p.roofVisit){p.pose='walk';p.seat=-1;}
      const style:VenueStyle|0=goal.cafeStop==='counter'?7:goal.labWork?9:goal.outdoorStop==='shop'?8:goal.studioWork?10:0;
      if(style&&hasRoof(style)&&routineOf(p.id)&&(now?.isDay||now?.isDawn)){
        const purpose=style===10&&pendingExhibits.length&&interiorStyle!==10?'exhibit':style===8&&p.trips%3===0&&outdoor.snapshot().prepared>0&&!outdoor.snapshot().guest&&interiorStyle!==8?'relax':'work';
        p.localVisit=createLocalVisit(style,purpose,{x:p.x,y:p.y,z:p.z},purpose==='exhibit'?pendingExhibits[0]:undefined);
        p.pose='walk';p.seat=-1;
      }
    }
  };

  // ── doors (L29) ───────────────────────────────────────────────────────
  /** The doors this walker needs open now: the one they are in, about to reach, or just came out of. */
  /** The doors opening onto each node (for whoever stands on a doorstep). */
  let doorsAt = new Map<number, NavDoor[]>();
  let doorsFor: NavGraph | null = null;
  const claimDoors = (p: Person): void => {
    // Nobody is shut in a door's swing: somebody standing on its doorstep holds it open.
    if (nav && p.visible && p.node >= 0 && p.mode !== 'home' && p.mode !== 'visit' && p.mode !== 'gone') {
      if (doorsFor !== nav) {
        doorsFor = nav;
        doorsAt = new Map();
        for (const d of nav.doors) if (d.node >= 0 && d.dir !== undefined) doorsAt.set(d.node, [...(doorsAt.get(d.node) ?? []), d]);
      }
      for (const d of doorsAt.get(p.node) ?? []) {
        const [dx, dz] = DIR4[d.dir!]!;
        const tx = keyX(d.cell) + 0.5 + dx * 0.5, tz = keyZ(d.cell) + 0.5 + dz * 0.5;
        if (doors.open(d.feature) > 0 && Math.abs(p.x - tx) < 0.45 && Math.abs(p.z - tz) < 0.45 && Math.hypot(p.x - tx, p.z - tz) < 0.42) doors.claim(d.feature);
      }
    }
    if (p.mode !== 'walk' || !p.walk) return;
    const walk = p.walk;
    const cur = walk[p.at]!, next = walk[p.at + 1], prev = walk[p.at - 1];
    if (cur.kind === 'door' && cur.door) {
      doors.claim(cur.door.feature);
      doors.passing(cur.door.feature, cur.enter);
    }
    if (next?.kind === 'door' && next.door) {
      if (cur.kind === 'move' && (1 - p.t) * cur.length < DOORS.reach) doors.claim(next.door.feature);
      else if (cur.kind === 'hide' && (1 - p.t) * cur.seconds < DOORS.lead) doors.claim(next.door.feature);
    }
    if (prev?.kind === 'door' && prev.door && !prev.enter && cur.kind === 'move' && p.t * cur.length < DOORS.clear) doors.claim(prev.door.feature);
  };

  // ── moving ────────────────────────────────────────────────────────────
  const turnTo = (p: Person, target: number, dt: number): void => {
    let d = target - p.heading;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    const max = TURN_RATE * dt;
    p.heading += d > max ? max : d < -max ? -max : d;
  };
  /** How far aside a walker may step on this piece now: none in a doorway or a single-file stretch, little by clutter, and less and less toward where the walk ends or narrows. */
  const asideRoom = (p: Person, piece: Piece): number => {
    if (piece.kind !== 'move' || !nav) return 0;
    const node = nav.nodes[piece.node]!;
    const inRun = (link: number): boolean => link >= 0 && nav!.runOf[link]! >= 0;
    const prev = p.walk![p.at - 1];
    // Inside a single-file stretch (both ends of the piece in it): no room at all.
    if (prev && inRun(prev.link) && inRun(piece.link)) return 0;
    // By a door the leaf swings out over the side of the cell: little room there.
    let room = node.clutter ? AVOID.roomCluttered : AVOID.room;
    const next = p.walk![p.at + 1];
    const narrows = !next || next.kind !== 'move' || inRun(piece.link);
    // Queued at the mouth of a single-file stretch, they stand aside to let the others out.
    if (narrows && !p.queued) room *= Math.min(1, ((1 - p.t) * piece.length) / AVOID.settle);
    if ((prev && prev.kind !== 'move') || (prev && inRun(prev.link))) room *= Math.min(1, (p.t * piece.length) / AVOID.settle);
    return room;
  };
  /** Moves a walker aside from their line by `dodge`, eased toward `dodgeTo`, and keeps them in their cell. */
  const stepAside = (p: Person, piece: Piece, dt: number, moved: number, turning: boolean): void => {
    const len = Math.hypot(scratch.dx, scratch.dz);
    if (len < 1e-8) return;
    const rx = -scratch.dz / len, rz = scratch.dx / len; // right of the way it goes
    const room = asideRoom(p, piece);
    const want = Math.max(-room, Math.min(room, p.dodgeTo));
    const was = p.dodge;
    // The step aside is kept as a world offset (offX, offZ), so a change of direction from one piece to
    // the next turns it smoothly instead of swinging the walker across. `dodge` is its part to the right.
    p.dodge = p.offX * rx + p.offZ * rz;
    // Mostly while walking, as part of a stride. Held up, a slower side step out (to get by), and only when
    // facing the way (else it would be a step backwards); never a shuffle back and forth (the target
    // changes only with the one person in the way).
    let off = Math.atan2(scratch.dx, scratch.dz) - p.heading;
    off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
    const facing = Math.abs(off) < 0.5;
    const outward = Math.abs(want) > Math.abs(p.dodge);
    let rate = turning || !facing ? 0 : moved > 1e-6 ? AVOID.rate : p.queued && outward ? AVOID.rate * 0.6 : 0;
    // A side step gathers pace (a third of a second), so the body has turned into it first.
    rate = Math.min(rate, Math.abs(p.dodgeV) + 1.2 * dt);
    // Where the offset should be: `want` to the right, nothing along the way (that part is let go at once
    // as the way turns, at the walker's own pace, never faster than it walks).
    let tx = rx * want, tz = rz * want;
    if (Math.abs(p.dodge) > room + 1e-9) {
      const keep = Math.sign(p.dodge) * room;
      tx = rx * keep;
      tz = rz * keep;
    }
    // By a door, never aside toward its wall: its leaf swings out there.
    for (const d of doorDirs(nav!, piece.node)) {
      const [wx, wz] = DIR4[d]!;
      const toward = -(tx * wx + tz * wz);
      if (toward > 0) {
        tx += wx * toward;
        tz += wz * toward;
      }
    }
    // Across the way: at the side-step rate. Along it (left over from before a turn): let go no faster
    // than half of what it walked this frame, so it never puts a step backwards into the walk.
    const fx = scratch.dx / len, fz = scratch.dz / len;
    const ex = tx - p.offX, ez = tz - p.offZ;
    const eLat = ex * rx + ez * rz, eAlong = ex * fx + ez * fz;
    // (Not while turning on the spot: that would slide them sideways, or backwards, before they face the way.)
    const shrinkRoom = Math.abs(p.dodge) > room + 1e-9 && !turning ? AVOID.rate * 2 : 0;
    const latMost = Math.max(rate, shrinkRoom) * dt;
    const alongMost = moved * 0.5;
    const dLat = Math.max(-latMost, Math.min(latMost, eLat));
    const dAlong = Math.max(-alongMost, Math.min(alongMost, eAlong));
    let nx = p.offX + rx * dLat + fx * dAlong, nz = p.offZ + rz * dLat + fz * dAlong;
    if (nx !== p.offX || nz !== p.offZ) {
      // Never a step aside into somebody beside.
      for (const q of people) {
        if (q === p || !q.visible || q.mode === 'gone' || q.mode === 'hop' || q.mode === 'thrown' || q.mode === 'home' || q.mode === 'visit') continue;
        const dx = q.x - p.x, dz = q.z - p.z;
        if (dx > 0.4 || dx < -0.4 || dz > 0.4 || dz < -0.4 || Math.abs(q.y - p.y) > 0.3) continue;
        // p.x, p.z is the line here (the offset is added below).
        const dNew = Math.hypot(dx - nx, dz - nz), dOld = Math.hypot(dx - p.offX, dz - p.offZ);
        if (dNew < KEEP && dNew < dOld) {
          nx = p.offX;
          nz = p.offZ;
          break;
        }
      }
    }
    p.offX = nx;
    p.offZ = nz;
    p.dodge = nx * rx + nz * rz;
    p.dodgeV = dt > 0 ? (p.dodge - was) / dt : 0;
    if (nx === 0 && nz === 0) return;
    const bx = p.x, bz = p.z;
    p.x += nx;
    p.z += nz;
    // Never out of its cell across the way it goes (a wall, a fence, water or a building may be there);
    // the line itself may run nearer the side, and stays where it is.
    const c = nav!.nodes[piece.node]!.cell;
    const x0 = keyX(c), z0 = keyZ(c);
    if (Math.abs(scratch.dx) < Math.abs(scratch.dz)) p.x = Math.max(Math.min(bx, x0 + AVOID.margin), Math.min(Math.max(bx, x0 + 1 - AVOID.margin), p.x));
    else p.z = Math.max(Math.min(bz, z0 + AVOID.margin), Math.min(Math.max(bz, z0 + 1 - AVOID.margin), p.z));
    // And on a turn, not across its other sides either.
    p.x = Math.max(x0 + 1e-4, Math.min(x0 + 1 - 1e-4, p.x));
    p.z = Math.max(z0 + 1e-4, Math.min(z0 + 1 - 1e-4, p.z));
  };

  /** Somebody stands on the doorstep (or the spot under a hatch): whoever is inside waits to come out. */
  const doorstepTaken = (p: Person, piece: Piece): boolean => {
    for (const q of people) {
      if (q === p || !q.visible || q.mode === 'gone' || q.mode === 'home' || q.mode === 'visit' || q.mode === 'hop' || q.mode === 'thrown') continue;
      if (q.mode === 'walk' && q.walk![q.at]!.kind !== 'move') continue;
      // Somebody waiting on the doorstep to go in through this very door waits for us: no standoff
      // (under a roof hatch the one waiting below stands on the spot the one coming down lands on).
      const theirs = q.mode === 'walk' ? q.walk![q.at + 1] : undefined;
      if (q.queued && theirs?.kind === 'door' && theirs.enter && theirs.door?.feature === piece.door?.feature) continue;
      if (Math.abs(q.y - piece.base) > 0.3) continue;
      if (Math.hypot(q.x - piece.x1, q.z - piece.z1) < BODY + 0.06) return true;
    }
    return false;
  };

  const advance = (p: Person, dt: number): void => {
    const px0 = p.x, pz0 = p.z;
    const walk = p.walk!;
    let left = dt;
    let moved = 0;
    let turning = false;
    p.queued = false;
    for (let guard = 0; guard < 32 && left > 1e-9; guard++) {
      const piece = walk[p.at]!;
      let rate: number; // share of the piece per second
      let limit = 1;
      if (piece.kind === 'move') {
        // Turn first, then walk: nobody sets off backwards.
        pieceAt(piece, p.t, scratch);
        if (scratch.dx * scratch.dx + scratch.dz * scratch.dz > 1e-8) {
          const want = Math.atan2(scratch.dx, scratch.dz);
          let d = want - p.heading;
          d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
          if (d > FACE_FIRST || d < -FACE_FIRST) {
            turnTo(p, want, left);
            turning = true;
            break;
          }
        }
      }
      if (piece.kind === 'hide') rate = 1 / Math.max(0.05, piece.seconds);
      else {
        const speed = p.speed * piece.pace * (piece.kind === 'door' ? 1 : p.slow) * (p.brisk ? PEOPLE.lampPace : 1) * (p.load !== null && HEAVY.has(p.load) ? PEOPLE.laden : 1);
        rate = speed / piece.length;
        if (piece.kind === 'move' && !mayEnter(p, piece)) {
          limit = WAIT_AT;
          p.queued = true;
        }
        // L29: nobody steps into a doorway until its door is open, nor while somebody is coming the other way.
        const next = walk[p.at + 1];
        if (piece.kind === 'move' && next?.kind === 'door' && next.enter && next.door && (!doors.ready(next.door.feature) || doors.comingOut(next.door.feature) > 0)) {
          // Under a roof hatch the one coming down lands where the one waiting would stand: wait a body back.
          const back = next.door.feature.startsWith('hatch@') ? DOORS.wait + 2 * BODY + 0.06 : DOORS.wait;
          limit = Math.min(limit, Math.max(p.t, 1 - back / piece.length));
          p.queued = true;
        } else if (piece.kind === 'door' && piece.door && p.t === 0 && (!doors.ready(piece.door.feature) || (!piece.enter && (doors.goingIn(piece.door.feature) > 0 || doorstepTaken(p, piece))))) {
          limit = 0;
          p.queued = true;
        }
      }
      const room = limit - p.t;
      if (room <= 0) break; // waiting
      const need = rate > 0 ? room / rate : Infinity;
      if (need > left) {
        p.t += left * rate;
        if (piece.kind !== 'hide') moved += left * rate * piece.length;
        break;
      }
      left -= need;
      if (piece.kind !== 'hide') moved += room * piece.length;
      p.t = limit;
      if (limit < 1) break;
      // On to the next piece.
      if (p.at + 1 >= walk.length) {
        pieceAt(piece, 1, scratch);
        p.x = scratch.x;
        p.y = scratch.y;
        p.z = scratch.z;
        arrive(p);
        return;
      }
      const crossed = piece.link;
      p.at++;
      p.t = 0;
      const next = walk[p.at]!;
      if (crossed >= 0 && p.held >= 0 && (next.link < 0 || nav!.runOf[next.link] !== p.held)) release(p);
      enterPiece(p);
    }
    const piece = walk[p.at]!;
    pieceAt(piece, p.t, scratch);
    p.x = scratch.x;
    p.y = scratch.y;
    p.z = scratch.z;
    p.visible = piece.kind !== 'hide';
    const fx = scratch.dx, fz = scratch.dz;
    stepAside(p, piece, dt, moved, turning);
    if (!turning && fx * fx + fz * fz > 1e-8 && piece.kind !== 'hide') {
      // The body turns with the way it really goes, a step aside included (nobody strafes), but never
      // more than a little off the way of the walk.
      const way = Math.atan2(fx, fz);
      const mx = p.x - px0, mz = p.z - pz0;
      let want = way;
      if (mx * mx + mz * mz > 1e-7) {
        let d = Math.atan2(mx, mz) - way;
        d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
        want = way + Math.max(-0.75, Math.min(0.75, d));
      }
      turnTo(p, want, dt);
    }
    if (moved > 0.02 * dt * 30) p.rethought = false;
    if (moved > 1e-6) {
      p.stride += (moved * PERSON.stepsPerCell * 0.5) / (p.child ? 0.8 : 1);
      p.pose = gait(p);
      p.stuck = p.stuck < 0 ? Math.min(0, p.stuck + dt) : 0;
    } else {
      // Held up: stand, do not march on the spot.
      p.pose = 'stand';
      p.poseTime += dt;
      p.stride = Math.round(p.stride * 2) / 2;
      if (piece.kind !== 'hide' && !p.queued && !turning) p.stuck = p.stuck < 0 ? Math.min(0, p.stuck + dt) : p.stuck + dt;
    }
  };
  /** How much of their speed each walker keeps, from who is just ahead of them (L24: people queue). */
  /** Too busy to stop: on the lamp round, or called home by the dusk. */
  let now: TimeSignal | null = null;
  const onDutyNow = (p: Person): boolean => now !== null && (onDuty(p, now) || mustBeHome(p, now));
  // ── L50: the scuffle ──────────────────────────────────────────────────
  let inns = new Set<StructureId>();
  let shapeNow: ShapePlan | null = null;
  const scuffles = createScuffles({
    people,
    nav: () => nav,
    shape: () => shapeNow,
    busy: (p) => onDutyNow(p) || (p.work !== null && now !== null && onDuty(p, now)),
    seed: () => seed,
    innGoal(p) {
      if (!nav || p.node < 0) return null;
      const part = nav.part[p.node];
      let best: Haunt | null = null, bestD = Infinity;
      for (const h of haunts) {
        if (h.structure === undefined || !inns.has(h.structure) || (h.type !== 'haunt-visit' && h.type !== 'haunt-shop') || nav.part[h.node] !== part) continue;
        const d = Math.abs(keyX(h.cell) - keyX(p.cell)) + Math.abs(keyZ(h.cell) - keyZ(p.cell));
        if (d < bestD || (d === bestD && best !== null && h.id < best.id)) {
          bestD = d;
          best = h;
        }
      }
      if (!best) return null;
      const g = hauntGoal(p, best);
      const door = best.structure !== undefined ? usableDoors(nav, best.structure).find((d) => d.node === best.node) : undefined;
      if (door) {
        g.door = door;
        g.spot = null;
      }
      g.linger = 20 + r(p, 'inn') * 15;
      return g;
    },
    events: {
      scuffle: (s, what) => events.scuffle?.(s, what),
    },
    respond: (s) => opts.respond?.(s) ?? null,
    ...(opts.scuffle ? { dials: opts.scuffle } : {}),
  });
  const follow = (dt: number): void => {
    const bodies = opts.obstacles?.() ?? null;
    for (const p of people) {
      p.slow = 1;
      if (p.mode !== 'walk' || !p.visible) continue;
      // Never a standstill. Held up five seconds (a knot nobody can step out of), think again and go
      // another way, or somewhere else; only if there is nowhere else, squeeze past (stuck < 0 counts that down).
      if (p.stuck > 3 && !p.rethought && !p.want && p.goal?.civicId===undefined && now && p.walk![p.at]!.kind === 'move' && p.walk![p.at + 1]?.kind !== 'door') {
        p.want = nextGoal(p, now, false);
        p.rethought = true;
        // Thinking again is not being held up: the new walk starts afresh. Held up again before getting
        // anywhere, the count runs on to squeezing past.
        if (p.want) p.stuck = 0;
      }
      if (p.stuck > 4.5) {
        // L50: squeezing past somebody, now and then, is a scuffle.
        const fx0 = Math.sin(p.heading), fz0 = Math.cos(p.heading);
        let in_: Person | null = null;
        for (const q of people) {
          if (q === p || q.mode !== 'walk' || !q.visible) continue;
          const dx = q.x - p.x, dz = q.z - p.z;
          if (dx * fx0 + dz * fz0 > 0 && dx * dx + dz * dz < 0.36 && Math.abs(q.y - p.y) < 0.3) in_ = q;
        }
        if (in_ && scuffles.bump(p, in_, 0, true)) continue;
        p.stuck = -1.5;
      }
      if (p.stuck < 0) continue;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      for (const q of people) {
        if (q === p || !q.visible || q.mode !== 'walk') continue;
        // A raiding band is a mob: they jostle through one another (src/life/raid), never queue.
        if (p.raider && q.raider) continue;
        const dx = q.x - p.x, dz = q.z - p.z;
        if (dx > 0.6 || dx < -0.6 || dz > 0.6 || dz < -0.6 || Math.abs(q.y - p.y) > 0.3) continue;
        // Two people meeting (L26): going opposite ways, about to pass, on open ground. Once per meeting.
        if (p.id < q.id && p.lastMet !== q && Math.sin(q.heading) * fx + Math.cos(q.heading) * fz < -0.5 && dx * dx + dz * dz < 0.2) {
          p.lastMet = q;
          q.lastMet = p;
          // L50: a head-on bump, now and then, is a scuffle.
          if (scuffles.bump(p, q, Math.abs(dx * fz - dz * fx), false)) continue;
          const open = (w: Person): boolean =>
            w.goal?.meetingSlot===undefined&&w.chat <= 0 && w.chatRest <= 0 && w.startled <= 0 && !w.scuffle && w.held < 0 && !w.queued && !w.leaving && !w.carrying && w.fade >= 1 && w.walk![w.at]!.kind === 'move' && !onDutyNow(w);
          if (open(p) && open(q) && rand(p.seed, 'chat', q.seed, p.trips) < PEOPLE.chat) {
            const t = PEOPLE.chatTime * (0.6 + 0.4 * rand(p.seed, 'chat-time', q.seed, p.trips));
            p.chat = q.chat = t;
            p.chatRest = q.chatRest = t + PEOPLE.chatRest;
            p.chatWith = q;
            q.chatWith = p;
            const a=residentOf(p.id),b=residentOf(q.id);if(a&&b&&now)social.record(a,b,'chat',now.seconds);
            p.chatFace = Math.atan2(dx, dz);
            q.chatFace = Math.atan2(-dx, -dz);
          }
        }
        const ahead = dx * fx + dz * fz;
        if (ahead <= 0.02 || ahead >= PEOPLE.slowAt) continue;
        if (Math.abs(dx * fz - dz * fx) > 0.16) continue;
        // Only somebody going my way holds me up; somebody coming the other way passes on their side.
        if (Math.sin(q.heading) * fx + Math.cos(q.heading) * fz < 0.5) continue;
        const k = (ahead - PEOPLE.gap) / (PEOPLE.slowAt - PEOPLE.gap);
        const keep = k < 0 ? 0 : k;
        if (keep < p.slow) p.slow = keep;
      }
      // People are solid (the owner's request). Each walker looks at whoever is nearest in its way, from
      // just beside it to AVOID.look ahead, and makes one decision about them:
      //   coming the other way    both keep right: step right
      //   going the same way      slower and room to pass: step out to the left; else fall in behind (the
      //                           slowing above); shoulder to shoulder: ease apart
      //   crossing its way        give way to whoever comes from the right: slow, and wait if close
      //   standing still          go round the side away from them
      // A tie (straight ahead) goes by id, so two people meeting resolve it the same way every time. One
      // decision at a time, the nearest first: no dancing left and right.
      {
        const piece = p.walk![p.at]!;
        const room = piece.kind === 'move' ? asideRoom(p, piece) : 0;
        const rx = -fz, rz = fx;
        let nearest = Infinity, target = 0, blocked = false;
        for (const q of people) {
          if (q === p || !q.visible || q.mode === 'gone' || q.mode === 'hop' || q.mode === 'thrown' || (p.raider && q.raider)) continue;
          if (q.mode === 'walk' && q.walk![q.at]!.kind !== 'move') continue;
          const dx = q.x - p.x, dz = q.z - p.z;
          if (dx > 1.4 || dx < -1.4 || dz > 1.4 || dz < -1.4 || Math.abs(q.y - p.y) > 0.3) continue;
          const ahead = dx * fx + dz * fz;
          const lat = dx * rx + dz * rz;
          if (ahead < -AVOID.clear * 0.7 || ahead > AVOID.look || Math.abs(lat) >= AVOID.clear) continue;
          const d = Math.hypot(dx, dz);
          if (d >= nearest) continue;
          const moving = q.mode === 'walk' && q.slow > 0.05 && !q.queued && q.startled <= 0 && q.chat <= 0 && !q.scuffle;
          const along = Math.sin(q.heading) * fx + Math.cos(q.heading) * fz;
          const right = lat + AVOID.clear, left = -(AVOID.clear - lat);
          const away = (): number => {
            // Already stepping one way round somebody close ahead: keep to it (no dithering left and right as
            // the step aside itself moves them across their line).
            const goRight = Math.abs(lat) < AVOID.clear * 0.5 && Math.abs(p.dodgeTo) > 0.01 ? p.dodgeTo > 0 : Math.abs(lat) < 0.02 ? p.id < q.id : lat < 0;
            let s = goRight ? right : left;
            if (Math.abs(p.dodge + s) > room) s = goRight ? left : right; // no room that side: the other
            return s;
          };
          let shift: number;
          let yieldTo = false;
          if (ahead < 0.02) {
            // Beside: keep the step aside that got me here, or ease apart from a shoulder.
            shift = away();
          } else if (moving && along > 0.5) {
            // The same way: overtake on the outside only if they are slower and there is room.
            if (q.speed * q.slow >= p.speed * 0.92 || p.dodge + left < -room) continue;
            shift = left;
          } else if (moving && along < -0.3) shift = right;
          else if (moving) {
            // Across my way: whoever has the other coming from the right gives way.
            shift = 0;
            yieldTo = lat > 0;
          } else shift = away();
          nearest = d;
          target = p.dodge + shift;
          // Not enough room to get by, or giving way: wait for them (meeting head on, one waits: the tie by id).
          blocked = ahead > 0.02 && ahead < AVOID.wait && (yieldTo || (Math.abs(target) > room + 0.01 && (!moving || along > -0.3 || p.id > q.id)));
          if (yieldTo && ahead < AVOID.look) p.slow = Math.min(p.slow, Math.max(0, (ahead - AVOID.wait) / (AVOID.look - AVOID.wait)));
        }
        p.dodgeTo = nearest < Infinity ? target : 0;
        // Waiting their turn at a single-file stretch: to the right, out of the way of whoever comes out.
        if (p.queued && p.walk![p.at + 1]?.kind !== 'door') p.dodgeTo = room * 0.85;
        if (blocked) p.slow = 0;
        // And whatever was decided, never a step into somebody: no closer than a body to anyone ahead.
        const reach = p.speed * dt * 1.4;
        if (reach > 0) {
          for (const q of people) {
            if (q === p || !q.visible || q.mode === 'gone' || q.mode === 'hop' || q.mode === 'thrown' || q.mode === 'home' || q.mode === 'visit') continue;
            // A raiding band jostles through itself here too (else a band landing on a narrow strip packs solid).
            if (p.raider && q.raider) continue;
            if (q.mode === 'walk' && q.walk![q.at]!.kind !== 'move') continue;
            const dx = q.x - p.x, dz = q.z - p.z;
            if (dx > 0.5 || dx < -0.5 || dz > 0.5 || dz < -0.5 || Math.abs(q.y - p.y) > 0.3) continue;
            const ahead = dx * fx + dz * fz;
            const lat = dx * rx + dz * rz;
            if (ahead <= 0 || Math.abs(lat) >= KEEP) continue;
            const allowed = ahead - Math.sqrt(KEEP * KEEP - lat * lat) - 0.005;
            const keep = Math.max(0, Math.min(1, allowed / reach));
            if (keep < p.slow) p.slow = keep;
          }
        }
      }
      // L36, L37: they wait for the garrison's column or the rider's horse to pass, without counting it as
      // being held up (nobody steps round a soldier).
      // (Raiders barge past soldiers: they are not held up by the garrison's column.)
      if (bodies && !p.raider) {
        for (const o of bodies) {
          const dx = o.x - p.x, dz = o.z - p.z;
          if (dx > 0.6 || dx < -0.6 || dz > 0.6 || dz < -0.6 || Math.abs(o.y - p.y) > 0.3) continue;
          const ahead = dx * fx + dz * fz;
          if (ahead <= 0 || ahead >= PEOPLE.slowAt || Math.abs(dx * fz - dz * fx) > 0.2) continue;
          p.slow = 0;
          p.stuck = 0;
        }
      }
    }
  };

  // ── hopping, leaving, arriving (L27) ───────────────────────────────────
  const nearestNode = (x: number, y: number, z: number): number => {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < nav!.nodes.length; i++) {
      const n = nav!.nodes[i]!;
      if (n.rot !== undefined || n.passage !== undefined) continue;
      const dx = keyX(n.cell) + 0.5 - x, dz = keyZ(n.cell) + 0.5 - z, dy = (keyY(n.cell) * 0.8 - y) * 1.5;
      const d = dx * dx + dz * dz + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  /**
   * Shaping the land: a resident on a column that rose or sank rides it, to the same spot a level up or
   * down, if that is still somewhere to stand (else the caller sends them to the nearest place that is).
   */
  const rideOf = (p: Person, was: ShapePlan['terrain'] | null): number => {
    if (!was || !terrain || was === terrain || p.cell < 0) return -1;
    const col = columnIndex(keyX(p.cell), keyZ(p.cell));
    const dy = terrain.height[col]! - was.height[col]!;
    if (dy === 0 || terrain.height[col] === 0) return -1;
    return nav!.nodeAt.get(p.cell + dy * (1 << 12)) ?? -1;
  };
  /** How far a hop may carry somebody (cells): it is a step up, down or across onto ground close by. */
  const HOP_REACH = 2.5;
  const hopTo = (p: Person, node: number): void => {
    const c = nodeCentre(nav!, node);
    if (Math.hypot(p.x - c.x, p.z - c.z) > HOP_REACH) {
      // A hop is a step onto ground close by. From further (somebody indoors since the town opened has
      // never stood anywhere: they flew across the map from its corner) they are simply there.
      p.x = c.x;
      p.z = c.z;
      p.y = nodeHeight(nav!, node);
    }
    clearWalk(p);
    leaveHaunt(p);
    p.hop = { x0: p.x, y0: p.y, z0: p.z, x1: c.x, y1: nodeHeight(nav!, node), z1: c.z, t: 0 };
    p.mode = 'hop';
    p.visible = true;
    p.pose = 'hop';
    p.inside = null;
    p.seat = -1;
    place(p, node);
  };
  const remove = (p: Person): void => {
    if (p.mode === 'home') setHome(p.home, -1);
    leaveHaunt(p);
    clearWalk(p);
    p.mode = 'gone';
    p.visible = false;
  };

  // ── a new town ────────────────────────────────────────────────────────
  const readHaunts = (dressing: DressingPlan): void => {
    const old = hauntById;
    haunts = [];
    hauntById = new Map();
    stranded = new Set();
    for (const s of dressing.sockets) {
      if (!s.type.startsWith('haunt-') && s.type !== 'arrival' && s.type !== 'way-out' && s.type !== 'workplace') continue;
      const node = nav!.nodeAt.get(s.cell);
      if (node === undefined) continue;
      const user = old.get(s.id)?.user ?? null;
      const h: Haunt = {
        id: s.id,
        type: s.type,
        node,
        cell: s.cell,
        ...(s.dir !== undefined ? { dir: s.dir } : {}),
        ...(s.structure !== undefined ? { structure: s.structure } : {}),
        ...(s.name !== undefined ? { name: s.name } : {}),
        user: user && user.mode !== 'gone' ? user : null,
      };
      haunts.push(h);
      hauntById.set(h.id, h);
      if (h.type === 'haunt-stoop' && h.structure !== undefined) stranded.add(h.structure);
    }
    // Jobs: the workplace sockets grouped by job and workplace (one lamplighter for the whole town).
    const byKey = new Map<string, { h: Haunt; order: number; ref: string }[]>();
    for (const h of haunts) {
      if (h.type !== 'workplace') continue;
      const [job = '', order = '0', ref = ''] = (h.name ?? '').split('|');
      const key = job === 'lamplighter' ? job : `${job}:${h.structure ?? h.cell}`;
      const list = byKey.get(key);
      if (list) list.push({ h, order: Number(order), ref });
      else byKey.set(key, [{ h, order: Number(order), ref }]);
    }
    const before = new Map(jobs.map((j) => [j.key, j.worker] as const));
    jobs = [...byKey]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([key, list]) => {
        list.sort((a, b) => a.order - b.order);
        const worker = before.get(key) ?? null;
        return { key, job: key.split(':')[0]!, structure: list[0]!.h.structure, stations: list.map((e) => e.h), refs: list.map((e) => e.ref), worker: worker && worker.mode !== 'gone' ? worker : null };
      });
  };
  /** Gives every job to one resident: whoever lives at the workplace, else whoever lives nearest. Those who have one keep it. */
  const assignJobs = (): void => {
    const free = (p: Person): boolean => p.mode !== 'gone' && !p.shutIn && !p.child && !p.leaving && !routineOf(p.id);
    for (const p of people) p.work = null;
    for (const j of jobs) {
      if (j.worker && free(j.worker) && !j.worker.work) j.worker.work = j;
      else j.worker = null;
    }
    // Those who live at their workplace first (a shopkeeper over the shop), then whoever lives nearest.
    for (const liveIn of [true, false]) {
      for (const j of jobs) {
        if (j.worker) continue;
        const at = j.stations[0]!;
        let best: Person | null = null;
        let bestD = Infinity;
        for (const p of people) {
          if (!free(p) || p.work || (liveIn && p.home !== j.structure)) continue;
          const door = homeDoor(p);
          if (!door || nav!.part[door.node] !== nav!.part[at.node]) continue;
          const d = Math.abs(keyX(door.cell) - keyX(at.cell)) + Math.abs(keyZ(door.cell) - keyZ(at.cell));
          if (d < bestD || (d === bestD && best !== null && p.id < best.id)) {
            bestD = d;
            best = p;
          }
        }
        if (best) {
          j.worker = best;
          best.work = j;
          best.station = -1;
        }
      }
    }
  };
  /** Points a goal at the new graph's nodes, doors and haunts. False if what it was for is gone. */
  const refreshGoal = (p: Person, g: Goal): boolean => {
    if(g.coreCell!==undefined){const node=nav!.nodeAt.get(g.coreCell);if(node===undefined)return false;if(g.door){const door=nav!.doors.find(d=>d.feature===g.door!.feature&&d.structure===g.door!.structure&&d.node===node);if(!door)return false;g.door=door;}g.node=node;return true;}
    if (g.kind === 'home') {
      const door = homeDoor(p);
      if (!door) return false;
      g.door = door;
      g.node = door.node;
      return true;
    }
    if (g.kind === 'errand' && g.errand) {
      const node = nav!.nodeAt.get(g.errand.cell);
      if (node === undefined) return false;
      if (g.door) {
        const door = nav!.doors.find((d) => d.feature === g.door!.feature && d.structure === g.door!.structure && d.node === node);
        if (!door) return false;
        g.door = door;
      }
      g.node = node;
      return true;
    }
    if (g.kind !== 'haunt' || !g.haunt) return false;
    const h = hauntById.get(g.haunt.id);
    if (!h || (h.user !== null && h.user !== p && !g.door)) return false;
    if (g.door) {
      const door = nav!.doors.find((d) => d.feature === g.door!.feature && d.structure === g.door!.structure && d.node === h.node);
      if (!door) return false;
      g.door = door;
    } else h.user = p;
    g.haunt = h;
    g.node = h.node;
    return true;
  };
  /** Keeps a walk going across a change of graph if every piece of the rest of it is still there. */
  const carryWalk = (p: Person, old: NavGraph): boolean => {
    const walk = p.walk!;
    const moved: Piece[] = [];
    for (let i = p.at; i < walk.length; i++) {
      const piece = walk[i]!;
      const node = nav!.nodeAt.get(old.nodes[piece.node]!.cell);
      if (node === undefined) return false;
      const was = old.nodes[piece.node]!, now = nav!.nodes[node]!;
      if (was.rot !== now.rot || was.passage !== now.passage) return false;
      let link = -1;
      if (piece.link >= 0) {
        const ol = old.links[piece.link]!;
        const other = nav!.nodeAt.get(old.nodes[ol.a === piece.node ? ol.b : ol.a]!.cell);
        if (other === undefined) return false;
        for (let k = nav!.linkStart[node]!; k < nav!.linkStart[node + 1]!; k++) {
          const nl = nav!.links[nav!.linkOf[k]!]!;
          if ((nl.a === other || nl.b === other) && nl.via === ol.via && nl.structure === ol.structure) link = nav!.linkOf[k]!;
        }
        if (link < 0) return false;
      }
      let door: NavDoor | null = null;
      if (piece.door) {
        door = nav!.doors.find((d) => d.feature === piece.door!.feature && d.structure === piece.door!.structure && d.node >= 0) ?? null;
        if (!door || nav!.nodes[door.node]!.cell !== old.nodes[piece.door.node]!.cell) return false;
      }
      moved.push({ ...piece, node, link, door });
    }
    p.walk = moved;
    p.at = 0;
    p.held = -1;
    return true;
  };
  const warmStart = (p: Person, time: TimeSignal): void => {
    // The town is already going about its day when it is first seen.
    const door = homeDoor(p);
    p.mode = 'home';
    p.visible = false;
    setHome(p.home, 1);
    if (!door) return;
    standAt(p, door.node);
    p.timer = PEOPLE.homeMin + rand(p.seed, 'first-stay') * (PEOPLE.homeMax - PEOPLE.homeMin);
    if(routineOf(p.id) && (time.isDay||time.isDawn)){
      const goal=coreGoal(p,time);if(goal&&startWalk(p,goal))return;
    }
    if (mustBeHome(p, time) && !time.isDusk) return;
    const k = rand(p.seed, 'first');
    const share = time.isDusk ? 0.55 : time.isDay ? 0.78 : p.owl ? 1 : 0.3;
    if (k > share) {
      p.timer *= k; // at home, some about to come out
      return;
    }
    const h = pickHaunt(p, time.isDusk ? { ...time, isDay: true, isDusk: false } : time);
    if (!h) return;
    const goal = hauntGoal(p, h);
    if (time.isDusk) {
      // On the way back from wherever they were.
      const back = homeGoal(p);
      if (!back) return;
      standAt(p, h.node);
      p.mode = 'wait';
      if (!startWalk(p, back)) {
        standAt(p, door.node);
        p.mode = 'home';
        p.visible = false;
        return;
      }
      setHome(p.home, -1);
    } else if (!startWalk(p, goal)) return;
    // Somewhere along the way, or already there.
    const walk = p.walk!;
    const along = rand(p.seed, 'first-along');
    if (!time.isDusk && along > 0.55) {
      const last = walk[walk.length - 1]!;
      p.at = walk.length - 1;
      p.t = 1;
      place(p, last.node);
      pieceAt(last, 1, scratch);
      p.x = scratch.x;
      p.y = scratch.y;
      p.z = scratch.z;
      p.heading = Number.isNaN(goal.face) ? rand(p.seed, 'first-face') * 6.28 : goal.face;
      arrive(p);
      p.timer *= rand(p.seed, 'first-linger');
      return;
    }
    // Start on a piece in the open, clear of any single-file stretch.
    const want = Math.floor((along / 0.55) * walk.length * (time.isDusk ? 0.8 : 1));
    let at = -1;
    for (let i = Math.min(walk.length - 1, want); i >= 0; i--) {
      const piece = walk[i]!;
      if (piece.kind !== 'move') continue;
      if (piece.link >= 0 && nav!.runOf[piece.link]! >= 0) continue;
      if (i > 0 && walk[i - 1]!.link >= 0 && nav!.runOf[walk[i - 1]!.link]! >= 0) continue;
      at = i;
      break;
    }
    if (at <= 0) return;
    p.at = at;
    p.t = rand(p.seed, 'first-t') * 0.9;
    place(p, walk[at]!.node);
    pieceAt(walk[at]!, p.t, scratch);
    p.x = scratch.x;
    p.y = scratch.y;
    p.z = scratch.z;
    p.heading = Math.atan2(scratch.dx, scratch.dz);
    p.stride = rand(p.seed, 'first-stride');
  };
  const arriveFromShore = (p: Person, order: number): void => {
    // A newcomer comes ashore at the nearest dock or beach and walks home.
    const landing = haunts.find((h) => h.type === 'arrival' && h.structure === p.home);
    const door = homeDoor(p);
    if (!landing || !door) {
      p.mode = 'home';
      p.visible = false;
      p.timer = PEOPLE.homeMin + rand(p.seed, 'first-stay') * (PEOPLE.homeMax - PEOPLE.homeMin);
      if (door) standAt(p, door.node);
      setHome(p.home, 1);
      return;
    }
    standAt(p, landing.node);
    // Up out of the boat (or the shallows) on the water side of the landing.
    const edge = edgeOf(landing.node);
    p.edgeX = edge?.[0] ?? 0;
    p.edgeZ = edge?.[1] ?? 0;
    p.fadeTime = edge ? edgeTime(p) : PEOPLE.fade;
    if (edge) p.heading = Math.atan2(-p.edgeX, -p.edgeZ);
    const c = nodeCentre(nav!, landing.node);
    p.x = c.x + (rand(p.seed, 'land-x') - 0.5) * 0.4;
    p.z = c.z + (rand(p.seed, 'land-z') - 0.5) * 0.4;
    p.mode = 'wait';
    p.visible = false;
    p.fade = 0;
    p.timer = order * 1.4; // one after another down the gangway
    p.want = homeGoal(p);
  };

  let ashoreCount = 0;
  const makePerson = (id: string, home: StructureId, index: number, look: number, child: boolean): Person => {
    const s = hash(seed, 'person', id);
    return {
      id, home, index, look, child, seed: s,
      rank: rand(s, 'rank'),
      speed: PEOPLE.speed * (1 + (rand(s, 'speed') * 2 - 1) * PEOPLE.speedVary) * (child ? PEOPLE.childSpeed : 1),
      owl: false,
      shutIn: false,
      work: null, station: -1, round: 0, part: '', carrying: false, load: null, brisk: false,
      mode: 'home', visible: false, fade: 1,
      x: 0, y: 0, z: 0, heading: rand(s, 'heading') * 6.28,
      pose: 'stand', poseTime: rand(s, 'pose') * 10, stride: 0, seat: -1,
      node: -1, cell: -1, walk: null, at: 0, t: 0,
      goal: null, want: null, timer: 0, held: -1, trips: 0, stuck: 0, slow: 1, queued: false,
      inside: null, hop: null, leaving: false, startled: 0, startledFace: 0, edgeX: 0, edgeZ: 0, fadeTime: PEOPLE.fade,
      jumpy: false, jump: 0, lift: 0, chat: 0, chatFace: 0, lastMet: null, chatWith: null, bubble: false, chatRest: 0, react: null, flying: false,
      dodge: 0, dodgeTo: 0, dodgeV: 0, offX: 0, offZ: 0, rethought: false,
      scuffle: null, inCloud: false, party: false, costume: null,
    };
  };

  const crowd: Crowd = {
    get journal(){return journal.snapshot();},
    get journalRevision(){return journal.revision();},
    get minds(){return minds.all();},
    get memorySaved(){return memorySaved;},
    markSaved(saved){memorySaved=saved;},
    checkpoint(){if(!memoryEnabled)return null;return {minds:minds.all(),social:social.snapshot(),journal:journal.snapshot(),economy:collaboration.checkpoint(),studio:studio.snapshot(),lab:lab.snapshot(),outdoor:outdoor.snapshot(),drone:drone.snapshot(),photo:photography.snapshot(),cafe:{completed:cafeCompleted,counts:{...cafeCounts}},roof:{relax:relaxVisits,exhibits,last:lastExhibit,pending:[...pendingExhibits]}};},
    get collaboration(){return collaboration.snapshot();},
    harborVisitorEvent(id,event,x,z){
      if(!memoryEnabled||!now||!Number.isInteger(id)||id<0||id>1||!Number.isFinite(x)||!Number.isFinite(z)||Math.hypot(x-FERRY.boarding.x,z-FERRY.boarding.z)>.25)return;
      const ollie=personFor('Ollie');const greeted=event==='arrival'&&!!ollie?.visible&&ollie.mode==='linger'&&!!ollie.goal?.harborPatrol&&Math.hypot(ollie.x-x,ollie.z-z)<2.5;
      collaboration.visitorEvent(event,greeted);
      if(greeted&&ollie){ollie.pose='wave';ollie.poseTime=0;ollie.heading=Math.atan2(x-ollie.x,z-ollie.z);journal.record('civic',['Ollie'],'在码头迎接游客 '+(id+1),now.seconds,'waterfront');}
    },
    requestContract(kind){return !!now&&(now.isDay||now.isDawn)&&Object.hasOwn(CONTRACTS,kind)&&contractAvailable(kind)&&collaboration.request(kind);},
    cancelContract(){return collaboration.cancelQueued();},
    get social(){return social.snapshot();},
    get meeting(){return meetings.snapshot();},
    requestMeeting(a,b,site='plaza'){
      if(!now||!(now.isDay||now.isDawn||now.isDusk&&!duskMeeting)||!Object.hasOwn(MEETING_SITES,site))return false;
      const pa=personFor(a),pb=personFor(b);if(!pa||!pb||!meetingCandidate(pa)||!meetingCandidate(pb))return false;
      if(now.isDusk&&(pa.mode==='home'||pb.mode==='home'||!['plaza','waterfront'].includes(site)))return false;
      const ga=meetingGoal(pa,0,site),gb=meetingGoal(pb,1,site);
      if(!ga||!gb||!meetings.start(a,b,site,undefined,now.isDusk))return false;
      if(now.isDusk)duskMeeting=true;
      pa.want=ga;pb.want=gb;if(pa.mode==='wait')pa.timer=0;if(pb.mode==='wait')pb.timer=0;return true;
    },
    cancelMeeting(){meetings.cancel();},
    get drone(){return drone.snapshot();},
    get terraceGuest(){return people.find(p=>p.roofVisit)?.id;},
    get roofActivities(){return {relax:relaxVisits,exhibits,last:lastExhibit,pending:pendingExhibits.length,busy:people.flatMap(p=>p.localVisit&&(p.localVisit.purpose==='relax'||p.localVisit.purpose==='exhibit')?[p.localVisit.style]:[])};},
    get interiorStyle(){return interiorStyle;},
    setInteriorStyle(style){interiorStyle=style;},
    requestGrocery(name){if(!now||!(now.isDay||now.isDawn)||!collaboration.canBuyGrocery(name))return false;const p=personFor(name);if(!p||!meetingCandidate(p)||p.want)return false;const g=civicGoal(p,11);if(!g)return false;g.groceryOrder=true;p.want=g;p.timer=0;return true;},
    requestCivicVisit(name,site){if(!now||!(now.isDay||now.isDawn))return false;const p=personFor(name);if(!p||!meetingCandidate(p)||p.want)return false;const g=civicGoal(p,site);if(!g)return false;p.want=g;p.timer=0;return true;},
    dispatchDrone(){return hasRoof(9)&&lab.snapshot().ready&&interiorStyle!==9&&drone.dispatch();},
    get photography(){return photography.snapshot();},
    requestPhoto(site){
      const lumi=people.find(p=>p.id===CORE_PREFIX+'Lumi');
      if(!now||!lumi||lumi.leaving||lumi.cafePhase||lumi.cafeRequest||outdoor.snapshot().guest==='Lumi'||!Object.hasOwn(PHOTO_SITES,site)||!coreGoal(lumi,now,undefined,false,site)||!photography.request(site))return false;
      if(!lumi.photoStage&&(lumi.mode==='home'||lumi.mode==='linger'||lumi.mode==='visit'||lumi.mode==='wait'))lumi.timer=Math.min(lumi.timer,0);
      return true;
    },
    get studio(){return studio.snapshot();},
    commissionToy(toy){
      const job=collaboration.snapshot().active;if(job&&CONTRACTS[job.kind].kind==='toy'&&job.phase!=='queued')return false;
      const pip=people.find(p=>p.id===CORE_PREFIX+'Pip');
      if(!pip||pip.leaving||!studio.request(toy))return false;
      if(!pip.cafePhase&&!pip.cafeRequest&&!pip.outdoorStage&&!pip.goal?.cafeStop&&!pip.goal?.outdoorStop&&(pip.mode==='home'||pip.mode==='linger'||pip.mode==='visit'||pip.mode==='wait'))pip.timer=Math.min(pip.timer,0);
      return true;
    },
    get outdoor(){return outdoor.snapshot();},
    requestOuting(guest,kind='camp',afterCoffee=false){
      if(!now||!(now.isDay||now.isDawn)||!['Nini','Pip','Lumi'].includes(guest))return false;
      const host=people.find(p=>p.id===CORE_PREFIX+'Kiki'),friend=people.find(p=>p.id===CORE_PREFIX+guest);
      if(!host||!friend||[host,friend].some(p=>p.leaving||p.cafePhase||p.cafeRequest||p.goal?.cafeStop||p.mode==='thrown'))return false;
      if(kind!=='camp'&&!Array.from({length:WHIZWAVE_SPORT.w*WHIZWAVE_SPORT.d},(_,i)=>key(WHIZWAVE_SPORT.x+i%WHIZWAVE_SPORT.w,1,WHIZWAVE_SPORT.z+Math.floor(i/WHIZWAVE_SPORT.w))).every(k=>shapeNow?.world.floors.get(k)==='field'))return false;
      const a=coreGoal(host,now,undefined,kind),b=coreGoal(friend,now,undefined,kind);if(!a||!b)return false;
      if(kind!=='camp'&&!collaboration.reserveRental(guest,kind))return false;
      if(!outdoor.request(guest,kind,afterCoffee)){if(kind!=='camp')collaboration.finishRental(false);return false;}
      for(const [p,g] of [[host,a],[friend,b]] as const)if(!p.localVisit&&!p.roofVisit&&['home','linger','wait','visit'].includes(p.mode))p.want=g;
      for(const p of [host,friend])if(!p.labStage&&(p.mode==='home'||p.mode==='linger'||p.mode==='visit'||p.mode==='wait'))p.timer=Math.min(p.timer,0);
      return true;
    },
    cancelOuting(){const ok=outdoor.cancel();if(ok)collaboration.finishRental(false);return ok;},
    get lab(){return lab.snapshot();},
    requestResearch(){const job=collaboration.snapshot().active;return !(job&&CONTRACTS[job.kind].kind==='lab'&&job.phase!=='queued')&&lab.request();},
    dispatchRobot(){const job=collaboration.snapshot().active;return !(job&&CONTRACTS[job.kind].kind==='lab'&&job.phase!=='queued')&&!!nav&&hasRoof(7)&&hasRoof(9)&&lab.dispatch(nav);},
    get cafe(){
      const milo=people.find(p=>p.id===CORE_PREFIX+'Milo');
      const active=people.find(p=>p.id===cafeService?.id);
      const approaching=!!cafeService&&hasRoof(7)&&active?.localVisit?.phase!=='seated';
      const st=cafeService&&!approaching?orderStage(cafeService):null;
      const available=!!milo&&atCafe(milo,'counter');
      return {open:cafeOpen,served:cafeServed,completed:cafeCompleted,waiting:people.filter(p=>p.cafePhase==='waiting'||p.cafePhase==='brewing').length,customer:active?.id.slice(CORE_PREFIX.length)??'',phase:!cafeOpen?'休息中':bakeElapsed>0?'烘焙准备与制作':!available?'Milo 前往咖啡馆':approaching?'顾客进入取餐区':st?STAGE_LABEL[st.stage]:cleanRemaining>0?STAGE_LABEL.clean:'营业 · 等待顾客',drink:cafeService?MENU[cafeService.drink].label:'',progress:st?.total??(bakeElapsed/BAKE_SECONDS),stageProgress:st?.progress??0,revenue:cafeRevenue,requested:people.filter(p=>p.cafeRequest).length,counts:{...cafeCounts}};
    },
    requestCoffee(id,drink,roof,bread=false){
      const p=people.find(q=>q.id===id);
      if((outdoor.snapshot().guest&&(id===CORE_PREFIX+'Kiki'||id===CORE_PREFIX+outdoor.snapshot().guest))||!cafeOpen||!now||!p||!routineOf(id)||id===CORE_PREFIX+'Milo'||p.leaving||p.cafePhase||p.cafeRequest||p.goal?.cafeStop||!Object.hasOwn(MENU,drink))return false;
      const name=residentOf(id);if(!name||!collaboration.canBuy(name,drink,bread)||!coreGoal(p,now,'order')||(roof&&(!hasRoof(7)||interiorStyle===7)))return false;
      p.cafeRequest=drink;p.cafeBreadRequest=bread;p.cafeRequestAt=now.seconds;p.roofPreference=roof;
      if(p.mode==='home'||p.mode==='linger'||p.mode==='visit'||p.mode==='wait')p.timer=Math.min(p.timer,0);
      return true;
    },
    ashore(x, y, z, heading, look) {
      if (!nav) return null;
      const node = nearestNode(x, y, z);
      if (node < 0) return null;
      const c = nodeCentre(nav, node);
      if (Math.hypot(c.x - x, c.z - z) > 1.3 || Math.abs(nodeHeight(nav, node) - y) > 0.9) return null;
      const id = `ashore:${(ashoreCount = ashoreCount + 1)}`;
      const p = makePerson(id, -1 as StructureId, 0, look, false);
      p.ashore = true;
      p.leaving = true;
      standAt(p, node);
      p.x = x;
      p.z = z;
      p.heading = heading;
      p.mode = 'wait';
      p.visible = true;
      p.fade = 1;
      p.pose = 'stand';
      // A moment to catch their breath on the quay, then off.
      p.timer = 1.2;
      people.push(p);
      byId.set(id, p);
      events.added?.(p);
      return p;
    },
    stray(x, y, z, heading, look) {
      const id = `ashore:${(ashoreCount = ashoreCount + 1)}`;
      const p = makePerson(id, -1 as StructureId, 0, look, false);
      p.ashore = true;
      p.leaving = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.heading = heading;
      p.mode = 'wait';
      p.visible = true;
      p.fade = 1;
      p.pose = 'stand';
      p.timer = 1.2;
      people.push(p);
      byId.set(id, p);
      events.added?.(p);
      return p;
    },
    people,
    get nav() {
      return nav;
    },
    get router() {
      return router;
    },
    get haunts() {
      return haunts;
    },
    get jobs() {
      return jobs;
    },
    atHome,
    doors,

    sync(shape, dressing, time) {
      if (!dressing) return;
      const first = nav === null;
      const old = nav;
      seed = shape.world.seed;
      shapeNow = shape;
      const oldTerrain = terrain;
      terrain = shape.terrain;
      blocks = shape.structureAt;
      // L29: doors new to the town start as they should already be; shops stand open by day.
      doors.settle();
      shopDoors = shape.features.filter((f) => f.type === 'door' && f.variant === 'shop').map((f) => f.id);
      nav = dressing.nav;
      router = createRouter(nav);
      seated = new Set();
      for (const [cell, extra] of crowdedCells) {
        const node = nav.nodeAt.get(cell);
        if (node !== undefined) router.setExtra(node, extra);
      }
      runCount = new Int16Array(nav.runs.length);
      runSense = new Int8Array(nav.runs.length);
      readHaunts(dressing);

      // Who lives here now (L21): the plan's residents in order, up to the cap.
      const cap = opts.cap ?? PEOPLE.cap;
      // Those who can never leave their house (resident/indoors) are kept, at home, and are not counted.
      const wanted = new Map<string, { home: StructureId; index: number; look: number; child: boolean; indoors: boolean }>();
      let walkers = 0;
      const animalTown=typeof location!=='undefined'&&new URLSearchParams(location.search).get('scenario')==='animal-town-v4';
      if(animalTown){
        if(!memoryEnabled){
          memoryEnabled=true;
          let checkpoint:ReturnType<typeof readAnimalCheckpoint>=null;
          try{checkpoint=readAnimalCheckpoint(globalThis.localStorage,seed);}catch{}
          if(checkpoint){
            const d=checkpoint.data.life as {minds?:unknown;social?:unknown;journal?:unknown;economy?:unknown;studio?:unknown;lab?:unknown;outdoor?:unknown;drone?:unknown;photo?:unknown;cafe?:{completed?:unknown;counts?:Partial<Record<Drink,number>>};roof?:{relax?:unknown;exhibits?:unknown;last?:Toy;pending?:Toy[]}};
            minds.restore(d.minds);social.restore(d.social);journal.restore(d.journal);collaboration.restore(d.economy);studio.restore(d.studio);lab.restore(d.lab);outdoor.restore(d.outdoor);drone.restore(d.drone);photography.restore(d.photo);
            const e=collaboration.snapshot();cafeServed=e.cafeSales;cafeRevenue=e.cafeRevenue;cafeCompleted=Math.min(cafeServed,count(d.cafe?.completed));for(const drink of Object.keys(MENU) as Drink[])cafeCounts[drink]=count(d.cafe?.counts?.[drink]);
            relaxVisits=count(d.roof?.relax);exhibits=count(d.roof?.exhibits);lastExhibit=d.roof?.last&&Object.hasOwn(TOYS,d.roof.last)?d.roof.last:null;
            if(Array.isArray(d.roof?.pending))pendingExhibits.push(...d.roof.pending.filter(t=>Object.hasOwn(TOYS,t)).slice(0,12));
            memorySaved=true;
          }else{const saved=loadResidentMemory();if(saved){minds.restore(saved.minds);social.restore(saved.social);journal.restore(saved.journal);memorySaved=true;}}
        }
        for(const [name,routine] of Object.entries(CORE_ROUTINES)){
          const preferred=shape.structureAt.get(key(routine.home.x,1,routine.home.z));
          const home=preferred!==undefined&&usableDoors(nav,preferred).length?preferred:
            [...shape.structures.values()].find(s=>s.kind==='house'&&usableDoors(nav!,s.id).length)?.id;
          if(home===undefined)continue;
          const id=CORE_PREFIX+name;
          wanted.set(id,{home,index:walkers,look:hash(seed,id),child:false,indoors:false});
          walkers++;
        }
      }
      for (const a of dressing.actors) {
        if (a.type !== 'resident' || a.home === undefined || animalTown) continue;
        if (a.variant !== 'indoors' && walkers++ >= (animalTown?Math.min(cap,7):cap)) continue;
        const params = (a.params ?? {}) as { index?: number; look?: number };
        wanted.set(a.id, { home: a.home, index: params.index ?? 0, look: params.look ?? 0, child: a.variant === 'child', indoors: a.variant === 'indoors' });
      }

      // Those already here: keep them where they are if the ground under them is still ground.
      for (const p of people) {
        if (p.mode === 'gone') continue;
        p.want = null; // it names nodes and doors of the old graph
        const still = wanted.has(p.id);
        if (still && p.leaving) {
          // Their home is back (an undo): they turn round.
          p.leaving = false;
          p.fade = 1;
          p.want = null;
          if (p.goal?.kind === 'leave') p.goal = null;
        }
        // A raider (src/life/raid) is nobody's resident: the raid sends them home, not the town's change.
        if (!still && !p.leaving && !p.raider) {
          if (p.mode === 'home') {
            // The house came down with them in it: they are standing where its door was.
            setHome(p.home, -1);
            p.mode = 'wait';
            p.visible = true;
          }
          p.leaving = true;
          p.want = null;
        }
        if (p.mode === 'home') {
          const door = homeDoor(p);
          if (door) standAt(p, door.node);
          else p.node = -1;
          continue;
        }
        if (p.mode === 'thrown') {
          // In the air or dizzy on the ground (mischief): left alone; their place is kept in the new graph.
          const at = p.cell >= 0 ? nav.nodeAt.get(p.cell) : undefined;
          const n = at ?? nearestNode(p.x, p.y, p.z);
          if (n >= 0) place(p, n);
          continue;
        }
        const node = p.cell >= 0 ? nav.nodeAt.get(p.cell) : undefined;
        if(p.localVisit){if(node!==undefined&&hasRoof(p.localVisit.style)&&!p.leaving&&p.goal&&refreshGoal(p,p.goal)){place(p,node);continue;}p.localVisit=undefined;if(node!==undefined)standAt(p,node);}
        if(p.roofVisit){if(node!==undefined&&hasRoof(7)&&!p.leaving&&p.goal&&refreshGoal(p,p.goal)){place(p,node);continue;}p.roofVisit=undefined;clearCoffee(p);if(node!==undefined)standAt(p,node);}
        if (p.mode === 'visit') {
          const door = p.inside && nav.doors.find((d) => d.feature === p.inside!.feature && d.structure === p.inside!.structure && d.node >= 0);
          if (door) {
            p.inside = door;
            place(p, door.node);
            continue;
          }
          p.inside = null;
        } else if (node !== undefined && p.leaving && p.goal?.kind === 'leave' && old && (p.mode === 'linger' || (p.mode === 'walk' && p.walk))) {
          // On their way off the island (their home is gone or being mended): the town changing round them
          // (a mend step elsewhere, every few seconds while a street is rebuilt) does not stop them. Before,
          // it stood them still and planned again, so one who had begun to fade away at a way-out with no
          // water to step into grew back to full size, set off again and faded again: "shrink and grow,
          // over and over". They carry on: still walking there, or still going.
          const target = old.nodes[p.goal.node]?.cell;
          const to = target === undefined ? undefined : nav.nodeAt.get(target);
          const g = p.goal;
          const door = g.door ? nav.doors.find((d) => d.feature === g.door!.feature && d.structure === g.door!.structure && d.node === to) : null;
          if (to !== undefined && door !== undefined && (p.mode === 'linger' || carryWalk(p, old))) {
            g.node = to;
            g.door = door;
            place(p, node);
            continue;
          }
        } else if (node !== undefined && p.mode === 'walk' && p.walk && old && !p.leaving && p.goal && p.goal.kind !== 'leave' && refreshGoal(p, p.goal) && carryWalk(p, old)) {
          place(p, node);
          continue;
        } else if (node !== undefined && p.mode === 'linger' && !p.leaving && (p.goal?.haunt || p.goal?.errand) && refreshGoal(p, p.goal!)) {
          place(p, node);
          continue;
        }
        // Their walk is broken, their haunt is gone or the ground is: stand, hop clear if need be, plan again.
        const wasGoal = p.goal;
        leaveHaunt(p);
        clearWalk(p);
        p.goal = null;
        const rode = node === undefined ? rideOf(p, oldTerrain) : -1;
        if (node === undefined || p.mode === 'visit') hopTo(p, rode >= 0 ? rode : nearestNode(p.x, p.y, p.z));
        else {
          place(p, node);
          p.mode = 'wait';
          p.visible = true;
          p.pose = 'stand';
          p.seat = -1;
          p.timer = 0;
        }
        // Go on to where they were going, if it is still there.
        if (!p.leaving && wasGoal) {
          if (wasGoal.errand) {
            // The chain is asked again what they do now (the step, or something else if its place is gone).
            p.timer = 0;
            if (p.mode === 'hop') p.want = null;
          } else if (wasGoal.kind === 'home') p.want = homeGoal(p);
          else if (wasGoal.haunt && hauntById.has(wasGoal.haunt.id)) p.want = hauntGoal(p, hauntById.get(wasGoal.haunt.id)!);
        }
      }

      // Newcomers.
      let order = 0;
      const fresh: Person[] = [];
      for (const [id, w] of wanted) {
        const had = byId.get(id);
        if (had && had.mode !== 'gone') {
          had.home = w.home;
          had.shutIn = w.indoors;
          continue;
        }
        const p = makePerson(id, w.home, w.index, w.look, w.child);
        p.shutIn = w.indoors;
        people.push(p);
        byId.set(id, p);
        fresh.push(p);
        events.added?.(p);
      }
      // The night owls (L25): the lowest ranks, never more than a tenth of the town.
      const owls = Math.floor(Math.min(walkers, cap) * PEOPLE.nightOut);
      const ranked = people.filter((p) => p.mode !== 'gone' && !p.leaving && !p.shutIn).sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1));
      for (const p of people) p.owl = false;
      ranked.forEach((p, i) => (p.owl = i < owls));
      assignJobs();
      inns = new Set([...shape.roles].filter(([, r]) => r.role === 'inn').map(([id]) => id));
      scuffles.sync();
      for (const p of fresh) {
        p.part = time.part;
        if (first) warmStart(p, time);
        else arriveFromShore(p, order++);
      }
    },

    step(dt, time) {
      if (!nav) return;
      duskClock = time.isDusk || time.isNight ? duskClock + dt : 0;
      now = time;
      journal.clock(time.naturalCycle,time.part);
      for (const key of shopDoors) doors.stand(key, time.isDay, rand(seed, 'shop-door', key) * DOORS.shopSpread);
      for (const p of people) claimDoors(p);
      doors.step(dt);
      follow(dt);
      stepCafe(dt,time);
      const momo=personFor('Momo'),milo=personFor('Milo');
      if((time.isDay||time.isDawn)&&momo?.visible&&momo.mode==='linger'&&momo.goal?.supplyDelivery&&Math.hypot(momo.x-SUPPLY_STOP.x,momo.z-SUPPLY_STOP.z)<.23&&milo&&atCafe(milo,'counter')&&collaboration.restock()){
        momo.goal.supplyDelivery=false;momo.timer=0;social.record('Momo','Milo','cooperate',time.seconds,'杂货店完成咖啡原料交付','rustle');journal.record('cooperate',['Momo','Milo'],'咖啡豆、牛奶与杯具已交付 · 24 币',time.seconds,'rustle');
      }
      stepMeetings(dt,time);
      const nini=people.find(p=>p.id===CORE_PREFIX+'Nini');
      if(nini){
        const atWork=nini.visible&&nini.mode==='linger'&&!!nini.goal?.labWork&&localWorking(nini,9);
        const previousProjects=lab.snapshot().projects;
        lab.step(dt,nav,time.isDay||time.isDawn,atWork,(x,z)=>people.some(p=>p.visible&&p.mode==='walk'&&Math.hypot(p.x-x,p.z-z)<.27));
        const status=lab.snapshot();if(status.projects>previousProjects){minds.record('Nini','research','完成一次研发',time.seconds,undefined,'lab');journal.record('research',['Nini'],'完成一次机器人研发',time.seconds,'lab');}nini.labStage=status.stage;nini.labProgress=status.stageProgress;
        if(status.stage)nini.timer=Math.max(nini.timer,2);
      }
      const previousFlights=drone.snapshot().trips;drone.step(dt,hasRoof(9),time.isDay||time.isDawn,lab.snapshot().ready&&interiorStyle!==9);if(drone.snapshot().trips>previousFlights)journal.record('drone',['Nini'],'无人机完成巡检并降落',time.seconds,'lab');
      const kiki=people.find(p=>p.id===CORE_PREFIX+'Kiki');
      const prior=outdoor.snapshot(),guest=people.find(p=>p.id===CORE_PREFIX+prior.guest);
      const atCamp=(p:Person|undefined)=>{if(!p||!p.visible||p.mode!=='linger'||p.goal?.outdoorStop!==prior.kind)return false;const target=prior.kind!=='camp'?(p===kiki?WHIZWAVE_SPORT.host:WHIZWAVE_SPORT.guest):(p===kiki?CAMP_HOST:CAMP_GUEST);return Math.hypot(p.x-target.x,p.z-target.z)<.23;};
      const atShop=!!kiki&&kiki.visible&&kiki.mode==='linger'&&kiki.goal?.outdoorStop==='shop'&&localWorking(kiki,8);
      outdoor.step(dt,time.isDay||time.isDawn,atShop,atCamp(kiki),atCamp(guest),!!guest);
      const outing=outdoor.snapshot();
      if(outing.outings>prior.outings&&prior.guest)social.record('Kiki',prior.guest,'outing',time.seconds);
      const sportCompleted=outing.sports>prior.sports||outing.badminton>prior.badminton;
      if(prior.guest&&!outing.guest&&prior.kind!=='camp')collaboration.finishRental(sportCompleted);
      if(sportCompleted&&prior.guest){social.record('Kiki',prior.guest,'outing',time.seconds,prior.kind==='badminton'?'Whizwave 双人羽毛球练习':'Whizwave 双人篮球传球练习','outdoor');
        if(prior.afterCoffee&&(time.isDay||time.isDawn))for(const p of [kiki,guest]){const n=p&&residentOf(p.id);if(p&&n&&!p.cafeRequest&&!p.cafePhase&&collaboration.canBuy(n,'americano')&&coreGoal(p,time,'order')){p.cafeRequest='americano';p.cafeBreadRequest=false;p.cafeRequestAt=time.seconds;p.timer=0;}}
      }
      for(const p of people){p.outdoorStage=undefined;p.outdoorProgress=undefined;}
      if(kiki&&atShop&&!outing.guest){kiki.outdoorStage=outing.stage;kiki.outdoorProgress=outing.progress;}
      if(outing.guest){for(const p of [kiki,guest])if(p&&atCamp(p)){p.timer=Math.max(p.timer,2);p.outdoorStage=outing.active?outing.stage:undefined;p.outdoorProgress=outing.progress;if(outing.kind!=='camp'&&outing.active){const turn=Math.floor(outing.sportSeconds/2)%2,local=outing.sportSeconds%2;const sender=turn===0?p===kiki:p===guest;p.pose=sender&&local<.85?(outing.kind==='badminton'?'swing':'pass'):'ready';p.poseTime=sender?Math.min(local,.8):0;p.react=null;p.heading=p===kiki?Math.PI/2:-Math.PI/2;}}}
      else if(prior.guest){for(const p of [kiki,guest])if(p&&atCamp(p)){p.timer=0;p.pose='stand';}}
      const pip=people.find(p=>p.id===CORE_PREFIX+'Pip');
      const studioPresent=shapeNow?.world.blocks.get(key(23,1,19))?.style===10&&shapeNow?.world.blocks.get(key(24,1,19))?.style===10;
      const atStudio=studioPresent&&!!pip&&pip.visible&&pip.mode==='linger'&&!!pip.goal?.studioWork&&localWorking(pip,10);
      const prevToy=studio.snapshot().completed;
      studio.step(dt,studioPresent&&(time.isDay||time.isDawn),atStudio);
      const toy=studio.snapshot();if(toy.completed>prevToy&&toy.last){minds.record('Pip','creation','制作完成 '+TOYS[toy.last].name,time.seconds,undefined,'studio');journal.record('creation',['Pip'],'制作完成 '+TOYS[toy.last].name,time.seconds,'studio');const job=collaboration.snapshot().active,d=job?CONTRACTS[job.kind]:null;if(!(job?.phase==='working'&&d?.kind==='toy'&&d.toy===toy.last&&toy.counts[d.toy]>job.baseline))pendingExhibits.push(toy.last);if(pip?.localVisit?.purpose==='work')pip.localVisit.dwell=pip.localVisit.elapsed;}
      if(pip){pip.studioStage=toy.stage;pip.studioProgress=toy.stageProgress;pip.studioToy=toy.order??undefined;if(toy.stage&&atStudio)pip.timer=Math.max(pip.timer,2);}
      const lumi=people.find(p=>p.id===CORE_PREFIX+'Lumi');
      const photoGoal=lumi?.visible&&lumi.mode==='linger'?lumi.goal?.photoSite:undefined;
      const photoStop=photoGoal?PHOTO_SITES[photoGoal]:undefined;
      const atPhoto=photoGoal&&photoStop&&lumi&&Math.hypot(lumi.x-photoStop.x,lumi.z-photoStop.z)<.45&&Math.abs(lumi.y-(photoStop.level??1)*.8)<.18?photoGoal:undefined;
      if(atPhoto&&!photography.snapshot().activeTarget)photography.assign(atPhoto);
      const before=photography.snapshot().count;
      photography.step(dt,time.isDay||time.isDawn||time.isDusk,atPhoto,time.seconds,time.isDusk?'暮色':time.isDawn?'晨光':'日间',site=>{
        const near=(p:Person)=>p.visible&&Math.hypot(p.x-PHOTO_SITES[site].tx,p.z-PHOTO_SITES[site].tz)<3;
        if(site==='hill')return '沿山径登上观景台，记录山水小镇的风景。';
        if(site==='harbor')return '在木质码头尽头记录水面与停泊的小船。';
        if(site==='rustle-roof'){const visitor=people.find(p=>p.roofVisit?.phase==='seated');return visitor?visitor.id.slice(CORE_PREFIX.length)+' 正在二层喝咖啡。':'露台咖啡馆与天空。';}
        if(site==='lab-roof'){const d=drone.snapshot();return d.phase==='ready'||d.phase==='charging'?'无人机停靠在屋顶平台。':'无人机正在'+d.phase+'。';}
        if(site==='outdoor-roof'){return people.some(p=>p.localVisit?.purpose==='relax'&&p.localVisit.phase==='seated')?'Kiki 在屋顶泡池休息。':'木平台与浅水泡池。';}
        if(site==='studio-roof'){return lastExhibit?'天台已展示 '+TOYS[lastExhibit].name+'。':'天台雕塑与艺术展台。';}
        if(site==='rustle'){const barista=people.find(p=>p.id===CORE_PREFIX+'Milo'&&near(p)&&p.brewStage);const customer=people.find(p=>near(p)&&p.cafePhase==='drinking');if(barista&&customer)return 'Milo 正在制作咖啡，'+customer.id.slice(CORE_PREFIX.length)+' 在露台喝咖啡。';if(barista)return 'Milo 正在制作咖啡。';if(customer)return customer.id.slice(CORE_PREFIX.length)+' 在露台喝咖啡。';}
        if(site==='lab'&&nini&&near(nini)&&nini.labStage)return 'Nini 正在'+lab.snapshot().phase+'。';
        if(site==='studio'&&pip&&near(pip)&&pip.studioStage)return 'Pip 正在'+studio.snapshot().phase+'。';
        if(site==='camp'&&outing.active&&kiki&&near(kiki)&&guest&&near(guest))return 'Kiki 和 '+outing.guest+' 正在'+outing.phase+'。';
        const robot=lab.snapshot().robot;if(robot.visible&&Math.hypot(robot.x-PHOTO_SITES[site].tx,robot.z-PHOTO_SITES[site].tz)<3&&robot.moving)return '服务机器人经过取景区域。';
        const names=people.filter(p=>p!==lumi&&near(p)&&routineOf(p.id)).map(p=>p.id.slice(CORE_PREFIX.length));
        return names.length?'取景区域内有 '+names.join('、')+'。':'记录小镇此刻的景色。';
      });
      const photo=photography.snapshot();
      if(lumi){lumi.photoStage=photo.stage;lumi.photoProgress=photo.progress;if(photo.stage)lumi.timer=Math.max(lumi.timer,2);if(photo.count!==before){const latest=photo.records[0];if(latest){minds.record('Lumi','photo',latest.title,time.seconds);const place:MeetingSite=latest.site.startsWith('rustle')?'rustle':latest.site.startsWith('lab')?'lab':latest.site.startsWith('studio')?'studio':latest.site==='camp'||latest.site==='outdoor-roof'?'outdoor':latest.site==='waterfront'?'waterfront':'plaza';journal.record('photo',['Lumi'],latest.title+' · '+latest.detail,time.seconds,place);}lumi.timer=0;if(lumi.goal)lumi.goal.photoSite=undefined;}}
      stepCollaboration(dt,time);
      localDoorOwner=rustleDoorOwner(people.filter(p=>!p.leaving&&p.mode==='linger'&&!p.tumble),localDoorOwner);
      // The app saves the world and this durable checkpoint together.
      let plans = Math.max(1, Math.round(PEOPLE.plansPerFrame));
      const n = people.length;
      for (let i = 0; i < n; i++) {
        const p = people[i]!;
        const resident=residentOf(p.id);if(resident){const activity:Activity=p.mode==='home'?'rest':p.mode==='walk'||p.roofVisit&&p.roofVisit.phase!=='seated'||p.localVisit&&p.localVisit.phase!=='seated'?'walk':p.goal?.meetingSlot!==undefined&&meetings.snapshot().active?.phase!=='approach'?'social':p.brewStage||p.labStage||p.studioStage||p.photoStage||p.goal?.civicWork&&p.mode==='visit'||p.localVisit?.purpose==='work'?'work':'leisure';minds.tick(resident,dt,activity);p.mood=minds.metrics(resident);}
        if(p.localVisit){
          const v=p.localVisit;
          if(!hasRoof(v.style)||p.leaving||p.mode!=='linger'||p.tumble){p.localVisit=undefined;if(p.mode==='linger'&&p.node>=0){standAt(p,p.node);p.timer=0;p.pose='stand';p.seat=-1;}}
          else{
            const day=(time.isDay||time.isDawn)&&!(v.style===8&&outdoor.snapshot().guest)&&!(v.purpose==='work'&&p.cafeRequest)&&!(v.purpose==='pickup'&&p.cafePhase!=='brewing');
            // Stay inside during ongoing service or a queued lab job, then walk back.
            if(v.phase==='seated'&&v.purpose==='work'&&day&&(v.style===7&&(!!cafeService||cleanRemaining>0||people.some(q=>q.cafeRequest||q.cafePhase==='waiting'||q.cafePhase==='brewing'))||v.style===9&&lab.snapshot().queued))v.elapsed=0;
            const blockedDoor=usesRustleDoor(v)&&localDoorOwner!==p.id;
            const motion=blockedDoor?{distance:0,moving:false,heading:undefined}:stepRoof(v,dt,day,Math.max(.48,p.speed));
            if(v.phase==='seated'&&v.style===7&&v.purpose==='work'){
              const z=p.brewStage?Math.max(VENUE_SITES[7].z+.43,Math.min(VENUE_SITES[7].z+.80,BREW_CONTACTS[p.brewStage].z)):R.barista.z;
              const x=p.brewStage?VENUE_SITES[7].x+.90:R.barista.x;
              const dx=x-v.position.x,dz=z-v.position.z,d=Math.hypot(dx,dz),travel=Math.min(d,.28*dt);
              if(d>1e-8){v.position.x+=dx/d*travel;v.position.z+=dz/d*travel;}
            }
            Object.assign(p,v.position);p.react=null;p.lift=0;p.offX=p.offZ=0;p.poseTime+=dt;p.want=null;p.timer=2;
            if(motion.heading!==undefined)turnTo(p,motion.heading,dt);
            if(v.phase==='seated'){
              if(v.style===7&&(v.purpose==='work'||v.purpose==='pickup'))turnTo(p,cafeFacing(p,v.face??Math.PI),dt);else p.heading=v.face??Math.PI;p.pose=v.purpose==='relax'?'sit':'stand';p.seat=v.purpose==='relax'?0.08:-1;
              if(v.purpose==='exhibit'&&v.toy&&v.elapsed>=1){lastExhibit=v.toy;exhibits++;journal.record('exhibit',['Pip'],'天台展出 '+TOYS[v.toy].name,time.seconds,'studio');pendingExhibits.shift();v.toy=undefined;}
            }else{p.pose=blockedDoor?'stand':'walk';p.seat=-1;p.stride+=motion.distance*PERSON.stepsPerCell;}
            if(v.phase==='done'){
              if(v.purpose==='relax'&&v.completed){relaxVisits++;const name=residentOf(p.id);if(name){minds.record(name,'relax','在 Whizwave 屋顶放松',time.seconds,undefined,'outdoor');journal.record('relax',[name],'在 Whizwave 屋顶放松',time.seconds,'outdoor');}}
              p.localVisit=undefined;p.pose='stand';p.seat=-1;p.timer=0;
              if(day&&v.style===10&&pendingExhibits.length&&interiorStyle!==10&&v.purpose==='work'){p.localVisit=createLocalVisit(10,'exhibit',{x:p.x,y:p.y,z:p.z},pendingExhibits[0]);}
            }
            continue;
          }
        }
        if(p.roofVisit){
          const v=p.roofVisit;
          if(!hasRoof(7)||p.leaving||p.mode!=='linger'||p.tumble){p.roofVisit=undefined;clearCoffee(p);if(p.mode==='linger'&&p.node>=0){standAt(p,p.node);p.timer=0;p.seat=-1;p.pose='stand';}}
          else{
            const motion=stepRoof(v,dt,time.isDay||time.isDawn,Math.max(.48,p.speed));
            Object.assign(p,v.position);p.react=null;p.lift=0;p.offX=p.offZ=0;p.poseTime+=dt;p.want=null;p.timer=2;
            if(motion.heading!==undefined)turnTo(p,motion.heading,dt);
            if(v.phase==='seated'){p.pose='sit';p.seat=.22;p.heading=-Math.PI/2;}
            else{p.pose='walk';p.seat=-1;p.stride+=motion.distance*PERSON.stepsPerCell;}
            if(v.phase==='done'){if(v.completed){cafeCompleted++;const guest=residentOf(p.id);if(guest)social.record('Milo',guest,'coffee',time.seconds);}p.roofVisit=undefined;clearCoffee(p);p.pose='stand';p.timer=0;}
            continue;
          }
        }
        if (p.part !== time.part) {
          const was = p.part;
          p.part = time.part;
          if (time.isDay) p.round = 0;
          // Duty calls: whatever they were doing, they set off (a moment apart, by rank).
          if (was !== '' && onDuty(p, time)) {
            if (p.mode === 'home' || p.mode === 'linger' || p.mode === 'visit') p.timer = Math.min(p.timer, p.rank * 2);
            else if (p.mode === 'walk' && !p.want && p.goal?.kind === 'haunt' && p.walk![p.at]!.kind === 'move') p.want = workGoal(p, time);
          }
        }
        switch (p.mode) {
          case 'home':
            p.timer -= dt;
            if (p.timer <= 0 && p.node >= 0 && !p.want) {
              p.want = nextGoal(p, time, true);
              if (!p.want) p.timer = 3 + r(p, 'retry') * 5;
            }
            break;
          case 'visit':
            p.timer -= dt;
            if(p.timer<=0&&p.goal?.civicId!==undefined&&p.inside){
              const site=CIVIC_SITES.find(s=>s.id===p.goal!.civicId),resident=residentOf(p.id);
              if(site&&resident){if(p.goal?.civicWork&&(time.isDay||time.isDawn)){if(resident==='Momo'){collaboration.prepareSupply();collaboration.prepareRetail();}if(resident==='Coco')collaboration.completeService('community');}if(site.id===11&&p.goal?.groceryOrder&&(time.isDay||time.isDawn)){const seller=personFor('Momo');if(seller?.mode==='visit'&&seller.goal?.civicId===11&&seller.goal?.civicWork&&seller.inside?.structure===p.inside?.structure&&collaboration.buyGrocery(resident)){journal.record('civic',['Momo',resident],'完成杂货购买 · 6 币',time.seconds);minds.record(resident,'civic','从杂货店购入生活用品',time.seconds,'Momo');}else journal.record('civic',[resident],'杂货未成交 · 店主不在或库存不足',time.seconds);}
              const action=p.goal?.civicWork?(resident==='Momo'?'整理商品与食材':'整理书籍和社区公告'):civicOccupant(site,0,time.seconds,false).activity,detail=site.name+' · '+action;minds.record(resident,'civic',detail,time.seconds);journal.record('civic',[resident],detail,time.seconds);}
              p.goal.civicId=undefined;p.goal.civicWork=false;p.goal.groceryOrder=false;
            }
            // The keeper comes down when it is day.
            if (p.goal?.linger === KEEPER_NIGHT) p.timer = time.isDay || time.isDawn ? Math.min(p.timer, 0) : 1;
            if (p.timer <= 0 && !p.want) {
              p.want = nextGoal(p, time, false);
              if (!p.want) p.timer = 4;
            }
            break;
          case 'linger': {
            if(p.goal?.meetingSlot!==undefined){
              const m=meetings.snapshot().active,name=residentOf(p.id);
              if(m&&name&&m.site===p.goal.meetingSite&&meetings.slot(name)===p.goal.meetingSlot){
                p.timer=2;p.poseTime+=dt;p.pose=m.phase==='greeting'?'wave':m.phase==='conversation'?'chat':'stand';
                const speaker=personFor(m.speaker);const facing=speaker&&speaker!==p&&speaker.visible&&speaker.goal?.meetingSite===m.site?Math.atan2(speaker.x-p.x,speaker.z-p.z):p.goal.face;
                turnTo(p,facing,dt);break;
              }
              p.goal.meetingSlot=undefined;p.timer=0;p.pose='stand';
            }
            p.poseTime += dt;
            p.timer -= dt;
            if(p.goal?.harborPatrol&&p.timer<=0){p.goal.harborPatrol=false;if((time.isDay||time.isDawn)&&p.visible&&Math.hypot(p.x-HARBOR.tip.x,p.z-HARBOR.tip.z)<.55){collaboration.completeService('patrols');journal.record('civic',['Ollie'],'完成码头安全巡视',time.seconds,'waterfront');}}
            if (p.goal && !Number.isNaN(p.goal.face) && !p.flying) turnTo(p, cafeFacing(p,p.goal.face), dt);
            if (p.goal?.kind === 'leave') {
              p.fade = Math.max(0, p.timer / p.fadeTime);
              if (p.edgeX !== 0 || p.edgeZ !== 0) {
                turnTo(p, Math.atan2(p.edgeX, p.edgeZ), dt);
                p.pose = 'walk';
                p.stride += (dt * p.speed * PERSON.stepsPerCell * 0.5) / (p.child ? 0.8 : 1);
              }
              if (p.timer <= 0) remove(p);
              break;
            }
            if (p.startled > 0) break;
            // Dusk calls everybody in, whatever they were doing.
            if (p.timer > 0 && mustBeHome(p, time) && p.goal?.haunt?.type !== 'haunt-night' && p.goal?.kind !== 'errand') p.timer = 0;
            if (p.timer <= 0 && !p.want) {
              p.want = nextGoal(p, time, false);
              if (!p.want) p.timer = 4 + r(p, 'retry') * 4;
            }
            break;
          }
          case 'walk':
            if (p.startled > 0 || p.chat > 0 || (p.scuffle && (p.scuffle.a === p || p.scuffle.b === p))) {
              p.pose = 'stand';
              p.poseTime += dt;
              break;
            }
            if (p.fade < 1) p.fade = Math.min(1, p.fade + dt / PEOPLE.fade);
            // Dusk turns people round where they are.
            if (!p.want && p.goal?.kind === 'haunt' && p.walk![p.at]!.kind === 'move' && mustBeHome(p, time) && p.goal.haunt?.type !== 'haunt-night') {
              p.want = homeGoal(p);
            }
            advance(p, dt);
            break;
          case 'hop': {
            const h = p.hop!;
            h.t += dt / PEOPLE.hop;
            const t = Math.min(1, h.t);
            p.x = h.x0 + (h.x1 - h.x0) * t;
            p.z = h.z0 + (h.z1 - h.z0) * t;
            p.y = h.y0 + (h.y1 - h.y0) * t + Math.sin(t * Math.PI) * PEOPLE.hopHeight;
            if (t >= 1) {
              p.hop = null;
              p.mode = 'wait';
              p.pose = 'stand';
              p.timer = 0.3;
            }
            break;
          }
          case 'wait':
            // A newcomer climbs up out of the water first (L27), at a walk, then sets off home.
            if (p.timer <= 0 && p.fade < 1 && (p.edgeX !== 0 || p.edgeZ !== 0) && !p.leaving) {
              p.visible = true;
              p.fade = Math.min(1, p.fade + dt / p.fadeTime);
              turnTo(p, Math.atan2(-p.edgeX, -p.edgeZ), dt);
              p.pose = p.child ? 'run' : 'walk';
              p.stride += (dt * p.speed * PERSON.stepsPerCell * 0.5) / (p.child ? 0.8 : 1);
              break;
            }
            p.poseTime += dt;
            p.timer -= dt;

            if (p.timer <= 0 && !p.want) {
              p.want = p.leaving ? leaveGoal(p) : nextGoal(p, time, false);
              if (!p.want) {
                if (p.leaving) {
                  // Nowhere to walk off to: fade where they stand.
                  p.goal = { kind: 'leave', node: p.node, haunt: null, door: null, spot: null, face: NaN, pose: 'wave', linger: 0, seat: -1 };
                  p.edgeX = p.edgeZ = 0;
                  p.mode = 'linger';
                  p.pose = 'wave';
                  p.timer = PEOPLE.fade;
                } else p.timer = 3 + r(p, 'retry') * 4;
              }
            }
            break;
          case 'gone':
          case 'thrown':
            break;
        }
        // Reactions (L26). `react` is the pose shown while one lasts.
        p.react = null;
        const meetup=meetings.snapshot().active;
        p.bubble=!!meetup&&meetup.phase!=='approach'&&p.mode==='linger'&&p.goal?.meetingSlot!==undefined&&p.id===CORE_PREFIX+meetup.speaker;
        if (p.chatRest > 0) p.chatRest -= dt;
        // A child at a kite spot flies a kite while the wind is up (L28), facing downwind to watch it.
        if (p.child && p.mode === 'linger' && opts.wind && p.goal?.haunt?.type === 'haunt-play' && p.goal.haunt.name === 'kite') {
          const wind = opts.wind(p.x, p.z);
          p.flying = wind.strength > PEOPLE.kiteWind * (p.flying ? 0.75 : 1);
          if (p.flying) {
            turnTo(p, Math.atan2(wind.dirX, wind.dirZ), dt);
            p.react = 'kite';
          }
        } else p.flying = false;
        if (p.startled > 0) {
          p.startled -= dt;
          if (p.seat < 0) {
            turnTo(p, p.startledFace, dt);
            p.react = p.admire ?? 'stand';
          }
          if (p.startled <= 0) p.admire = null;
          // Once they have turned: a small hop, for some.
          let off = p.startledFace - p.heading;
          off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
          if (p.jumpy && Math.abs(off) < 0.2) {
            p.jumpy = false;
            p.jump = JUMP;
          }
        } else p.jumpy = false;
        if (p.jump > 0) {
          p.jump -= dt;
          p.lift = Math.sin(Math.PI * (1 - Math.max(0, p.jump) / JUMP)) * JUMP_HEIGHT;
          p.react = 'hop';
        } else p.lift = 0;
        if (p.chat > 0) {
          p.chat -= dt;
          p.poseTime += dt;
          // A block landing interrupts: they both look at that first.
          if (p.startled <= 0) {
            turnTo(p, p.chatFace, dt);
            p.react = 'chat';
            // They take turns: the one with the lower id starts.
            const turn = Math.floor(p.chat * 0.9) % 2 === 0;
            p.bubble = p.chatWith !== null && (p.id < p.chatWith.id ? turn : !turn);
          }
          if (p.mode !== 'walk' || p.chat <= 0) {
            p.chat = 0;
            p.chatWith = null;
          }
        }
      }
      // L50: the scuffle, after everybody's own reactions (it sets the poses of the two and of the ring).
      scuffles.step(dt, time);
      updateSeated();
      // Routes: a few a frame, taking turns, so sixty people asking at once never show in a frame.
      for (let k = 0; k < n && plans > 0; k++) {
        const p = people[(planCursor + k) % n]!;
        if (p.localVisit||p.roofVisit||!p.want || p.mode === 'gone' || p.mode === 'hop' || p.mode === 'thrown') continue;
        if (p.mode === 'wait' && (p.timer > 0 || (p.fade < 1 && (p.edgeX !== 0 || p.edgeZ !== 0) && !p.leaving))) continue;
        if (p.mode === 'walk' && p.walk![p.at]!.kind !== 'move') continue; // not half-way through a door
        plans--;
        const goal = p.want;
        p.want = null;
        if (goal.haunt && goal.haunt.user !== null && goal.haunt.user !== p && !goal.door) continue; // somebody got there first
        const wasWaiting = p.mode === 'wait';
        if (startWalk(p, goal)) {
          if (wasWaiting && p.fade < 1) p.visible = true;
          continue;
        }
        if (goal.errand) opts.errands?.failed(p, goal.errand);
        if(goal.meetingSlot!==undefined)meetings.cancel();
        if(goal.cafeStop)p.cafePhase=undefined;
        // No way there. Home, if that can be reached; else stay a while.
        if (goal.kind !== 'home' && p.mode !== 'home') {
          const back = homeGoal(p);
          if (back && startWalk(p, back)) continue;
        }
        if (p.mode === 'walk') {
          clearWalk(p);
          p.mode = 'wait';
          p.pose = 'stand';
        }
        p.timer = 5 + r(p, 'retry') * 5;
      }
      planCursor = n > 0 ? (planCursor + 1) % n : 0;
      // Clear away those who left.
      for (let i = people.length - 1; i >= 0; i--) {
        const p = people[i]!;
        if (p.mode !== 'gone') continue;
        people.splice(i, 1);
        if (byId.get(p.id) === p) byId.delete(p.id);
        events.removed?.(p);
      }
    },

    get scuffles() {
      return scuffles;
    },
    setCrowded(cell, extra) {
      if (extra > 0) crowdedCells.set(cell, extra);
      else crowdedCells.delete(cell);
      const node = nav?.nodeAt.get(cell);
      if (router && node !== undefined) router.setExtra(node, Math.max(extra, seated.has(node) ? PEOPLE.seatedExtra : 0));
    },
    upend(p) {
      if (!nav || p.mode === 'home' || p.mode === 'visit' || p.mode === 'gone' || p.shutIn) return false;
      if (p.mode === 'thrown') return true;
      if (p.scuffle && (p.scuffle.a === p || p.scuffle.b === p)) scuffles.end();
      p.scuffle = null;
      p.inCloud = false;
      // Their errand fell through (its chain carries on without them, as when somebody is called away).
      const g = p.goal, w = p.want;
      p.want = null;
      if (g?.errand) opts.errands?.failed(p, g.errand);
      if (w?.errand && w.errand !== g?.errand) opts.errands?.failed(p, w.errand);
      leaveHaunt(p);
      clearWalk(p);
      // Drawn where they are drawn (a paddler out in the shallows).
      p.x += p.drawX ?? 0;
      p.z += p.drawZ ?? 0;
      p.drawX = p.drawZ = 0;
      p.goal = null;
      p.hop = null;
      p.inside = null;
      p.seat = -1;
      p.mode = 'thrown';
      p.visible = true;
      p.fade = 1;
      p.edgeX = p.edgeZ = 0;
      p.startled = p.jump = p.lift = p.chat = 0;
      p.jumpy = false;
      p.chatWith = null;
      p.bubble = false;
      p.react = null;
      p.flying = false;
      p.dodge = p.dodgeTo = p.dodgeV = p.offX = p.offZ = 0;
      p.stuck = 0;
      p.slow = 1;
      p.admire = null;
      return true;
    },
    nearestNode(x, y, z) {
      return nav ? nearestNode(x, y, z) : -1;
    },
    settle(p, node) {
      if (p.mode !== 'thrown') return;
      p.tumble = null;
      if (!nav || node < 0 || node >= nav.nodes.length) {
        p.mode = 'wait';
        p.timer = 0.5;
        return;
      }
      place(p, node);
      p.y = nodeHeight(nav, node);
      p.mode = 'wait';
      p.visible = true;
      p.pose = 'stand';
      p.poseTime = 0;
      p.timer = 0.4 + r(p, 'settle') * 0.6;
      p.trips++;
    },
    rethink(p) {
      if (p.mode === 'home' || p.mode === 'linger' || p.mode === 'visit' || p.mode === 'wait') p.timer = Math.min(p.timer, 0);
      else if (p.mode === 'walk' && now && !p.want && p.walk && p.walk[p.at]!.kind === 'move') p.want = nextGoal(p, now, false);
    },
    blockLanded(cell) {
      const x = keyX(cell) + 0.5, z = keyZ(cell) + 0.5;
      for (const p of people) {
        if (!p.visible || (p.mode !== 'walk' && p.mode !== 'linger')) continue;
        if (p.mode === 'walk' && p.walk![p.at]!.kind !== 'move') continue;
        const dx = x - p.x, dz = z - p.z;
        if (Math.abs(dx) + Math.abs(dz) > PEOPLE.lookReach || (dx === 0 && dz === 0)) continue;
        p.startled = PEOPLE.lookTime * (0.7 + rand(p.seed, 'startle', p.trips) * 0.6);
        p.startledFace = Math.atan2(dx, dz);
        p.jumpy = p.seat < 0 && rand(p.seed, 'hop', p.trips, cell) < PEOPLE.lookHop;
      }
    },
  };
  return crowd;
}

/** The index a roll in [0, 1) picks from a list of weights. */
function pickIndex(weights: readonly number[], roll: number): number {
  let total = 0;
  for (const w of weights) total += w;
  let t = roll * total;
  for (let i = 0; i < weights.length; i++) {
    t -= weights[i]!;
    if (t < 0) return i;
  }
  return weights.length - 1;
}
