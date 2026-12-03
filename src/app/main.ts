// The app: wiring and the main loop (CONTRACTS section 12). Owner: Interface.
//
//   world → staged resolve → view → life, once per edit (src/app/game.ts)
//   signals.advance → resolver.poll → life.update → view.render, once per frame
//
// Which town opens:
//   #t=<code>          a share link: that town, as a copy (design section 15)
//   ?scenario=<name>   a scenario (never saved)
//   ?seed=<n>          a fresh island with that seed (&gen=1 for the first island generator)
//   otherwise          the autosaved town, or a fresh island
//
// How sharp the page is drawn governs itself (src/render/quality.ts): it starts at the sharpest the
// screen allows (a step below, on a big 1x screen) and steps down only while frames are slow or uneven. ?quality=<level> holds a level (0
// the sharpest); under automation (browser tests, captures) the sharpest is held unless
// ?quality=auto. ?ink=full|half fixes the ink and the pixel ratio as before. A small touch screen
// also gets a smaller crowd in life; ?density=1|2|3 (the highest rule tier that dresses the town)
// overrides it.
//
// Seasons and weather (design section 13a) run by themselves; ?season=spring|summer|autumn|winter|
// festival|<year 0..1> and ?weather=auto|clear|cloudy|rain|storm|fog|wind|snow hold them (a scenario
// can name them too), and &settle=1 brings the weather in at once (settled snow included).
//
// The words are in the player's language (src/i18n): ?lang=en|zh|es|fr|pt|ja|ko|de|tr shows one without remembering it.
//
// window.__lc is the debug handle browser tests and the console use.

import { sceneNote, type SceneNote } from './scene-note';
import { createStatsStrip } from '@/ui/stats/strip';
import { createStatsWatch } from '@/ui/stats/watch';
import { hash } from '@/core/rand';
import { followCutaway } from '@/core/animal-layout';
import { CIVIC_SITES,civicAt,civicById } from '@/core/civic-layout';
import { keyX,keyZ } from '@/core/grid';
import type { Edit, Terrain, World } from '@/core/world';
import type { LifeRuntime } from '@/life/api';
import { createLife } from '@/life/runtime';
import { crowdOf } from '@/life/doors/table';
import { CORE_CAST, coreProfileOf, type CoreProfile } from '@/parts/people/person';
import { CORE_ROUTINES } from '@/life/people/animal-routines';
import { TOYS,type Toy } from '@/life/people/studio';
import { PHOTO_SITES,type PhotoSite,type PhotoRecord } from '@/life/people/photography';
import { PERSONALITY,RESIDENTS,MEETING_SITES,type MeetingSite,type Resident } from '@/life/people/social';
import { CONTRACTS,type ContractKind } from '@/life/people/collaboration';
import { summarizeDay,JOURNAL_LABELS,PART_LABELS } from '@/life/people/journal';
import { mischiefOf } from '@/life/mischief/director';
import { raidsOf } from '@/life/raid/raids';
import { applyCalendar } from '@/life/season';
import { createSignals, type TownSignals } from '@/life/signals';
import { createTownView, type CameraPose } from '@/render/index';
import { createGovernor, deviceLevel, startLevel } from '@/render/quality';
import { createPace } from './pace';
import type { ShapePlan } from '@/resolve/plan';
import { buildScenario, scenarioResolveOptions, type CameraSpec, type Scenario } from '@/scenario';
import { generateTerrain, initialWorld, NEW_ISLAND_GEN, terrainOf, type TerrainGen } from '@/terrain/terrain';
import { download, townFromHash, townPicture } from '@/ui/files';
import { dressDue, onlyStartingTrees } from '@/ui/growth';
import { isPhone } from '@/ui/dom';
import { createInterface, type Interface } from '@/ui/interface';
import { loadTown } from '@/world/save';
import {previousHillsHarborScenario,previousHomesScenario} from '../../scenarios/core/animal-town-v4.scenario';
import {readAnimalCheckpoint,writeAnimalCheckpoint,migratePristineLayout} from './animal-checkpoint';
import { frameDrawn, slowDevice, startAnalytics, track, townShown } from './analytics';
import { createAutosave } from './autosave';
import { createGame, type GameStart } from './game';
import { createMusic } from './music';
import { createTour,createFocus,createCompanionAudio,type CompanionMode } from './companion';
import { soundOn,SOUND_EVENT,SOUND_VOLUME_KEY,SOUND_VOLUME_EVENT,SOUND_VOLUME_DEFAULT,MUSIC_VOLUME_KEY,MUSIC_VOLUME_EVENT,MUSIC_VOLUME_DEFAULT,readVolume,writeVolume } from '@/life/sound/volume';
import type { TimeHold } from '@/life/api';
import { browserLibrary } from './library';
import { createKeeper, ID_KEY } from './towns';
import { dismissLoader } from './loader';
import { currentLang, LANG_KEY, loadLanguage, pickLang, t, type Lang } from '@/i18n';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A new island: the newest generator (design section 6), unless the URL asks for the first (tests pin it). */
function freshIsland(seed: number, pinned?: TerrainGen): GameStart {
  const gen: TerrainGen = pinned ?? (new URLSearchParams(location.search).get('gen') === '1' ? 1 : NEW_ISLAND_GEN);
  const terrain = generateTerrain(seed, gen);
  return { terrain, world: initialWorld(seed, terrain, gen) };
}
/** A saved or shared town: on the island its own generator made (World.terrainGen; absent = 1). */
const townOf = (world: World): GameStart => ({ world, terrain: terrainOf(world) });
const newSeed = (): number => hash(Date.now() | 0, 'island', Math.floor(Math.random() * 0x7fffffff)) | 0;

// ── which language (src/i18n) ────────────────────────────────────────────
// Before anything says a word: ?lang= (a preview), the player's choice in the menu, the browser's languages.
await loadLanguage(pickLang({ param: new URLSearchParams(location.search).get('lang'), chosen: storage()?.getItem(LANG_KEY), browser: navigator.languages ?? [navigator.language], path: location.pathname }));
// The tab's name in the player's language (a link shared in another opens with that language's title).
document.title = 'Animal Town · 动物小镇';

// ── which town ───────────────────────────────────────────────────────────
const params = new URLSearchParams(location.search);
const scenarioName = params.get('scenario');
const seedParam = params.get('seed');
// The scenarios are fetched only when one is asked for. Never import them at the top of this file: some
// (scenarios/core/grown-*) plan a whole town as they load, and all of them together were four fifths of
// the page's start on a slow phone, for players who never see one (tests/e2e/start.e2e.test.ts).
let scn: Scenario | undefined = scenarioName ? (await import('@/scenario/discover')).findScenario(scenarioName) : undefined;
if (scenarioName && !scn) console.warn(`no scenario named '${scenarioName}'`);

// My towns (src/app/towns.ts): the keeper files the saved town in the library before anything can be saved over it.
/** The town on screen, once the game exists (the keeper asks before it does). */
let gameNow: { readonly world: World; readonly terrain: Terrain } | null = null;
/** Something of the player's is on the island: more than its starting trees, or reshaped land. */
const isTown = (w: World): boolean => (w.terrainEdits?.size ?? 0) > 0 || !onlyStartingTrees(w, gameNow?.world === w ? gameNow.terrain : terrainOf(w));
const keeper = createKeeper({
  storage: storage(),
  library: browserLibrary(storage()).then((r) => r.library),
  worth: isTown,
  onTrouble: () => ui?.feedback.toast(t('My towns could not be written just now. The town you are on is still saved.')),
});

const saved = scn || seedParam !== null ? null : loadTown(storage());
const shared = townFromHash(location.hash);
/** A shared town opened by someone who has a town of their own: shown, but not saved over theirs until they say so. */
let visiting = false;
let start: GameStart;
let scenarioCamera: CameraSpec | undefined;
let animalCheckpoint:ReturnType<typeof readAnimalCheckpoint>=null;
if (shared?.ok) {
  start = townOf(shared.world);
  visiting = saved !== null;
  scn = undefined;
} else if (scn) {
  const built = buildScenario(scn);
  animalCheckpoint=scn.name==='animal-town-v4'?readAnimalCheckpoint(storage(),built.world.seed):null;
  if(animalCheckpoint&&scn.name==='animal-town-v4'){animalCheckpoint=migratePristineLayout(storage(),animalCheckpoint,buildScenario(previousHillsHarborScenario()).world,built.world);animalCheckpoint=migratePristineLayout(storage(),animalCheckpoint,buildScenario(previousHomesScenario()).world,built.world);}

  start = { world: animalCheckpoint?.world??built.world, terrain: built.terrain, resolve: scenarioResolveOptions(scn) };
  scenarioCamera = built.cameras[0];
} else if (saved) {
  start = townOf(saved);
  keeper.current = keeper.savedId;
} else {
  start = freshIsland(seedParam !== null ? Number(seedParam) | 0 : newSeed());
}

// ── device settings ──────────────────────────────────────────────────────
const inkParam = params.get('ink');
const densityParam = Number(params.get('density'));
const density = densityParam === 1 || densityParam === 2 || densityParam === 3 ? densityParam : undefined;
/** The town with the decoration density (rule tiers) asked for in the URL, if any. */
const tiered = (s: GameStart): GameStart => (density === undefined ? s : { ...s, resolve: { ...s.resolve, maxTier: density } });

// ── the parts ────────────────────────────────────────────────────────────
const canvas = document.getElementById('town') as HTMLCanvasElement;
// ?draw=packed or ?draw=plain: how the town's target is laid out (src/render/packed.ts), for the tests.
const drawParam = params.get('draw');
const view = createTownView(canvas, {
  ink: inkParam === 'full' || inkParam === 'half' ? inkParam : 'auto',
  ...(drawParam === 'packed' || drawParam === 'plain' ? { packed: drawParam === 'packed' } : {}),
});
let signals: TownSignals = createSignals(start.world.seed);
if(animalCheckpoint)signals.restoreClock(animalCheckpoint.data.phase,animalCheckpoint.data.seconds);
applyCalendar(signals, params.get('season') ?? scn?.season, params.get('weather') ?? scn?.weather, params.get('settle') === '1' || (scn !== undefined && (scn.season !== undefined || scn.weather !== undefined)));
let life: LifeRuntime = createLife(view.stage, signals);
let ui: Interface | null = null;
let note: SceneNote | null = null;
const statsWatch = createStatsWatch({ shape: () => game.shape });
let statsStrip: ReturnType<typeof createStatsStrip> | null = null;
/** The numbers on screen: on, except on a phone, where there is no room for them; the player's own choice (the menu) either way. */
const STATS_KEY = 'little-city.stats';
let statsOn = (storage()?.getItem(STATS_KEY) ?? (isPhone() ? 'off' : 'on')) === 'on';

const autosave = createAutosave({
  storage: storage(),
  world: () => game.world,
  write: (w) => keeper.save(w),
  onFail: () => ui?.feedback.toast(t('This browser will not let the town be saved, so it lasts only until you close the page.')),
});
autosave.enabled = !scn && !visiting;

/**
 * Frames still to come whose length says nothing of how fast the page is drawn: the town was just
 * resolved or rebuilt (an edit, its dressing). The quality governor leaves them out.
 */
let busyFrames = 0;
let lastDressed = -Infinity;
/** Mischief's edit is being shown: its changed buildings are redrawn a few a frame, not all in this one. */
let fromMischief = false;
let ghostQueued = false;
/** The dressed town is ready and the loading drawing is to go once it has been drawn. */
let loaderDue = false;
const BUSY_FRAMES = 3;
/** Milliseconds of the page's own work on the town since the last frame began. */
let townWork = 0;
/** When the dressing is worked out: at once, or on a slow device a little after the edit is drawn. */
const pace = createPace();

const game = createGame(tiered(start), {
  // CONTRACTS section 12: setTown before life.sync, so the instances exist.
  show(shape: ShapePlan, landed: Edit | null, more?: readonly Edit[]) {
    const t = performance.now();
    busyFrames = BUSY_FRAMES;
    pace.shown();
    // Mischief's edits are spread over frames. The player's own (a click, a growth piece) draws what it
    // changed and leaves mischief's waiting rebuilds waiting. Undo, redo, abort and a new town draw all now.
    view.setTown(shape, null, { spread: fromMischief || (landed !== null ? 'waiting' : false) });
    life.sync({ shape, dressing: null });
    townShown(shape, landed !== null);
    for (const e of landed ? [landed, ...(more ?? [])] : []) {
      if (e.type === 'placeBlock') signals.emit('blockLanded', e.cell);
      if (e.type === 'eraseBlock') signals.emit('blockRemoved', e.cell);
    }
    townWork += performance.now() - t;
  },
  changed() {
    ui?.sync();
    autosave.schedule();
  },
});

gameNow = game;

// Mischief (design section 13b): what it does reaches the town as ordinary edits, one undo step per act.
// The background piano: the page's, not a town's (it plays on through a new island).
const music = createMusic();

const mischief = mischiefOf(view.stage);
/** Runs one of mischief's edits with its rebuilds spread over frames. */
const spreading = (run: () => void): void => {
  fromMischief = true;
  try {
    run();
  } finally {
    fromMischief = false;
  }
};
mischief.connect({
  begin: () => game.begin(),
  apply: (edits) => spreading(() => game.editAll(edits)),
  end: () => game.end(),
  abort: () => void game.abort(),
  edit: (edits) => spreading(() => game.editAll(edits)),
  amend: (edits) => spreading(() => game.amend(edits)),
});

/** A different town: life and the signals start over with its seed; the held time of day carries across. */
function open(next: GameStart): void {
  const holding = signals.holding;
  mischief.detach();
  const { seasonHolding, weatherHolding } = signals;
  life.dispose();
  // A new island must not wait out the old one's dressing interval and show its props meanwhile.
  lastDressed = -Infinity;
  pace.reset();
  signals = createSignals(next.world.seed);
  signals.hold(holding);
  if (seasonHolding !== 'run') signals.holdSeason(seasonHolding);
  if (weatherHolding !== 'auto') signals.holdWeather(weatherHolding);
  life = createLife(view.stage, signals);
  game.restart(tiered(next));
}

/** A picture of the town on screen for My towns, if it is a kept town. */
function snap(): void {
  if (!autosave.enabled || keeper.current === null) return;
  const pic = townPicture(canvas, render);
  if (pic) keeper.thumb(pic);
}
/** Before the town on screen gives way to another: its last edits saved, its picture taken. */
function leaving(): void {
  if (!autosave.enabled) return;
  autosave.flush();
  snap();
}
/** The world when the last growth finished: growing again over it is another try, not a new town. */
let grownWorld: World | null = null;
const fileName = (name: string): string => `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'my-town'}.littlecity`;

function leaveSpecialTown(): void {
  saveAnimalNow();stopCompanion();
  scn = undefined;
  visiting = false;
  autosave.enabled = true;
  if (location.search || location.hash) history.replaceState(null, '', location.pathname);
}

function resize(): void {
  view.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
}
window.addEventListener('resize', resize);
resize();
const opening = view.getCamera();
/** The whole-island view a new island opens on (Escape with nothing open glides back to it). */
function homeCamera(): CameraPose {
  const c = opening;
  // A phone held upright: pull back so the island's width fits the screen.
  return window.innerWidth < window.innerHeight ? { ...c, zoom: Math.max(0.7, c.zoom * Math.min(1, (window.innerWidth / window.innerHeight) * 1.05)) } : c;
}
view.setCamera(scenarioCamera ?? homeCamera());

// Animal Town: camera-anchored bilingual landmark wayfinding.
const landmarkSites = [
  { name:'Rustle', sub:'咖啡馆', x:19,z:26, color:'#8b5437', floor:1 },
  { name:'WHIZWAVE', sub:'户外生活', x:27,z:25.5, color:'#336b58', floor:1 },
  { name:'AI Creative Lab', sub:'AI 创意实验室', x:27,z:20.5, color:'#375f85', floor:1 },
  { name:'Studio', sub:'潮玩工坊', x:24,z:19.5, color:'#825c91', floor:1 },
] as const;
const landmarkLayer = document.createElement('div');
landmarkLayer.setAttribute('aria-label','Animal Town landmarks');
Object.assign(landmarkLayer.style,{position:'fixed',inset:'0',zIndex:'8',pointerEvents:'none',overflow:'hidden'});
const landmarkButtons = landmarkSites.map(site=>{
  const el=document.createElement('button');
  el.type='button'; el.setAttribute('aria-label',site.name+' '+site.sub);
  Object.assign(el.style,{position:'absolute',display:'none',transform:'translate(-50%,-100%)',pointerEvents:'auto',border:'1px solid rgba(255,255,255,.85)',borderRadius:'8px',padding:'5px 9px',background:site.color,color:'#fff',boxShadow:'0 2px 7px #0003',font:'600 12px/1.15 system-ui,sans-serif',textAlign:'center',whiteSpace:'nowrap',cursor:'pointer'});
  const name=document.createElement('span'); name.textContent=site.name;
  const sub=document.createElement('span'); sub.textContent=site.sub;
  Object.assign(sub.style,{display:'block',font:'10px/1.4 system-ui,sans-serif',opacity:'.9'});
  const pin=document.createElement('span');
  Object.assign(pin.style,{position:'absolute',width:'8px',height:'8px',bottom:'-4px',left:'calc(50% - 4px)',background:site.color,transform:'rotate(45deg)',borderRadius:'1px'});
  el.append(name,sub,pin);
  el.addEventListener('pointerdown',e=>e.stopPropagation());
  el.addEventListener('click',e=>{e.stopPropagation();view.setCamera({target:[site.x,1.5,site.z],zoom:Math.max(7,view.getCamera().zoom),pitch:29});openVenue(site.name);});
  landmarkLayer.append(el); return el;
});
const landmarkToggle=document.createElement('button');
landmarkToggle.type='button';landmarkToggle.textContent='标识 · ON';
Object.assign(landmarkToggle.style,{position:'absolute',right:'14px',top:'max(90px, 13vh)',pointerEvents:'auto',border:'1px solid #ffffff99',borderRadius:'18px',background:'#31493ee6',color:'white',padding:'7px 12px',font:'600 12px system-ui',cursor:'pointer'});
let landmarksOn=params.get('labels')==='1';
landmarkToggle.textContent=landmarksOn?'标识 · ON':'标识 · OFF';
landmarkToggle.addEventListener('click',()=>{landmarksOn=!landmarksOn;landmarkToggle.textContent=landmarksOn?'标识 · ON':'标识 · OFF';});
document.body.append(landmarkLayer);
function updateLandmarks():void{
  const active=scn?.name==='animal-town-v4' && !view.getEyeCamera() && view.started?.()!==false;
  landmarkLayer.style.display=active?'block':'none'; if(!active)return;
  const rect=canvas.getBoundingClientRect();
  const placed:{x:number,y:number,w:number,h:number}[]=[];
  for(let i=0;i<landmarkSites.length;i++){
    const site=landmarkSites[i]!,el=landmarkButtons[i]!;
    const [sx,sy]=view.worldToScreen([site.x,2.75,site.z]);
    const x=sx+rect.left,y=sy+rect.top;
    if(!landmarksOn || x<45||x>innerWidth-45||y<55||y>innerHeight-70){el.style.display='none';continue;}
    el.style.display='block';
    const w=el.offsetWidth,h=el.offsetHeight;
    let yy=y;
    for(let pass=0;pass<placed.length+1;pass++){
      const collision=placed.find(p=>Math.abs(p.x-x)<(p.w+w)/2+5 && yy>p.y-p.h-5 && yy-h<p.y+5);
      if(!collision)break;yy=collision.y-collision.h-7;
    }
    if(yy-h<8){el.style.display='none';continue;}
    el.style.left=x+'px';el.style.top=yy+'px';placed.push({x,y:yy,w,h});
  }
}
// Protagonist directory, live activity and optional continuous orbit-camera tracking.
let selectedCast:CoreProfile|undefined;
let followingCast=false;
let lastCastStatus='';
const castPanel=document.createElement('section');
Object.assign(castPanel.style,{position:'absolute',left:'12px',top:'max(92px, 14vh)',width:'min(248px, calc(100vw - 24px))',pointerEvents:'auto',padding:'10px',borderRadius:'13px',background:'#fffaf0f5',color:'#34453e',boxShadow:'0 3px 14px #0002',font:'13px/1.45 system-ui,sans-serif'});
const castHeader=document.createElement('button');castHeader.type='button';castHeader.textContent='小镇居民 · 5';
Object.assign(castHeader.style,{border:'0',background:'transparent',font:'600 14px system-ui',color:'inherit',cursor:'pointer',padding:'2px 0'});
const castBody=document.createElement('div');castBody.hidden=true;
const castNav=document.createElement('div');Object.assign(castNav.style,{display:'flex',gap:'4px',flexWrap:'wrap',marginTop:'8px'});
const castDetails=document.createElement('div');Object.assign(castDetails.style,{margin:'8px 0',whiteSpace:'pre-line',fontSize:'12px'});
const castFollow=document.createElement('button');castFollow.type='button';castFollow.textContent='跟随角色';
const castHome=document.createElement('button');castHome.type='button';castHome.textContent='返回全景';
for(const b of [castFollow,castHome])Object.assign(b.style,{border:'1px solid #bacabd',borderRadius:'8px',padding:'5px 8px',background:'#f4f6ec',color:'#345345',cursor:'pointer',marginRight:'5px'});
function selectCast(profile:CoreProfile,follow:boolean):void{
 setInterior(0);selectedCast=profile;followingCast=follow;castBody.hidden=false;lastCastStatus='';showTownSheet('cast');
 const p=crowdOf(view.stage)?.people.find(p=>coreProfileOf(p)===profile);
 if(p&&p.visible)view.setCamera({target:[p.x,p.y/.8+.35,p.z],zoom:9,pitch:30});
 else {const h=CORE_ROUTINES[profile.name].home;view.setCamera({target:[h.x+.5,1.5,h.z+.5],zoom:7,pitch:32});}
}
for(const profile of CORE_CAST){
 const b=document.createElement('button');b.type='button';b.textContent=profile.name;
 Object.assign(b.style,{background:profile.color,color:'white',border:'0',borderRadius:'7px',padding:'5px 7px',cursor:'pointer',font:'600 11px system-ui'});
 b.addEventListener('click',()=>selectCast(profile,false));castNav.append(b);
}
castHeader.addEventListener('click',()=>{castBody.hidden=!castBody.hidden;if(!castBody.hidden&&!selectedCast)selectCast(CORE_CAST[0]!,false);});
castFollow.addEventListener('click',()=>{if(!selectedCast)return;followingCast=!followingCast;lastCastStatus='';if(followingCast)selectCast(selectedCast,true);});
castHome.addEventListener('click',()=>{followingCast=false;setInterior(0);view.setCamera(scenarioCamera??homeCamera());lastCastStatus='';});
const civicVisitBox=document.createElement('div');Object.assign(civicVisitBox.style,{display:'grid',gap:'5px',marginTop:'8px'});
const civicVisitSelect=document.createElement('select');civicVisitSelect.setAttribute('aria-label','前往公共建筑');
for(const site of CIVIC_SITES.filter(s=>s.kind!=='home')){const o=document.createElement('option');o.value=String(site.id);o.textContent=site.name;civicVisitSelect.append(o);}
const civicVisitButton=document.createElement('button');civicVisitButton.textContent='安排居民到访';
const groceryButton=document.createElement('button');groceryButton.textContent='到杂货店购买生活用品 · 6 币';
const civicVisitFeedback=document.createElement('div');civicVisitFeedback.setAttribute('aria-live','polite');
civicVisitButton.addEventListener('click',()=>{if(!selectedCast)return;const ok=crowdOf(view.stage)?.requestCivicVisit?.(selectedCast.name,Number(civicVisitSelect.value));civicVisitFeedback.textContent=ok?'已安排步行到访，可跟随观察。':'暂不可到访：居民忙碌、建筑不可达或非营业时间。';});
groceryButton.addEventListener('click',()=>{if(!selectedCast)return;const ok=crowdOf(view.stage)?.requestGrocery?.(selectedCast.name);civicVisitFeedback.textContent=ok?'已安排到店购物，店主在场时才成交。':'暂不可购物：余额、库存、时间或路线条件不满足。';});
civicVisitBox.append(civicVisitSelect,civicVisitButton,groceryButton,civicVisitFeedback);
const meetingBox=document.createElement('div');Object.assign(meetingBox.style,{marginTop:'10px',borderTop:'1px solid #d6ddd2',paddingTop:'8px',display:'grid',gap:'5px'});
const meetingStatus=document.createElement('div');meetingStatus.style.whiteSpace='pre-line';meetingStatus.style.fontSize='12px';
const meetingFriend=document.createElement('select');meetingFriend.setAttribute('aria-label','会面对象');
for(const name of RESIDENTS){const o=document.createElement('option');o.value=name;o.textContent=name;meetingFriend.append(o);}
const meetingPlace=document.createElement('select');meetingPlace.setAttribute('aria-label','会面地点');for(const [id,site] of Object.entries(MEETING_SITES)){const o=document.createElement('option');o.value=id;o.textContent=site.label;meetingPlace.append(o);}
const meetingInvite=document.createElement('button'),meetingWatch=document.createElement('button'),meetingCancel=document.createElement('button');
meetingInvite.textContent='邀请居民会面';meetingWatch.textContent='观察当前会面';meetingCancel.textContent='取消本次会面';
for(const el of [meetingFriend,meetingPlace,meetingInvite,meetingWatch,meetingCancel])Object.assign(el.style,{width:'100%',padding:'6px',border:'1px solid #bacabd',borderRadius:'8px',background:'#f4f6ec',color:'#345345',font:'12px system-ui'});
const meetingFeedback=document.createElement('div');meetingFeedback.setAttribute('aria-live','polite');
meetingInvite.addEventListener('click',()=>{if(!selectedCast)return;const ok=crowdOf(view.stage)?.requestMeeting?.(selectedCast.name,meetingFriend.value as Resident,meetingPlace.value as MeetingSite);meetingFeedback.textContent=ok?'已约好，双方将步行前往会面地点。':'暂时无法会面：居民正在工作、已有约定、道路不通或处于冷却时间。';});
meetingWatch.addEventListener('click',()=>{const m=crowdOf(view.stage)?.meeting?.active;if(!m)return;const spots=MEETING_SITES[m.site].spots.slice(0,m.members.length);followingCast=false;setInterior(0);view.setCamera({target:[spots.reduce((n,p)=>n+p.x,0)/spots.length,1.4,spots.reduce((n,p)=>n+p.z,0)/spots.length],zoom:9,pitch:38});closeTownSheet();});
meetingCancel.addEventListener('click',()=>{crowdOf(view.stage)?.cancelMeeting?.();meetingFeedback.textContent='已取消会面。';});
meetingBox.append(meetingStatus,meetingFriend,meetingPlace,meetingInvite,meetingWatch,meetingCancel,meetingFeedback);
const contractBox=document.createElement('details');Object.assign(contractBox.style,{marginTop:'10px',borderTop:'1px solid #d6ddd2',paddingTop:'8px'});
const contractTitle=document.createElement('summary');contractTitle.textContent='小镇合作与交易';contractTitle.style.cursor='pointer';
const contractStatus=document.createElement('div');contractStatus.style.whiteSpace='pre-line';contractStatus.style.fontSize='12px';
const contractSelect=document.createElement('select');contractSelect.setAttribute('aria-label','合作项目');
for(const [id,d] of Object.entries(CONTRACTS)){const o=document.createElement('option');o.value=id;o.textContent=d.label+' · '+d.price+' 币';contractSelect.append(o);}
const contractRequest=document.createElement('button'),contractCancel=document.createElement('button');
contractRequest.textContent='安排合作';contractCancel.textContent='撤销未开始委托';
for(const el of [contractSelect,contractRequest,contractCancel])Object.assign(el.style,{width:'100%',marginTop:'5px',padding:'6px',border:'1px solid #bacabd',borderRadius:'8px',background:'#f4f6ec',color:'#345345',font:'12px system-ui'});
const contractFeedback=document.createElement('div');contractFeedback.setAttribute('aria-live','polite');
contractRequest.addEventListener('click',()=>{contractFeedback.textContent=crowdOf(view.stage)?.requestContract?.(contractSelect.value as ContractKind)?'委托已受理，预算预留，完成后结算。':'已有委托、余额不足、居民忙碌或场所不可用。';});
contractCancel.addEventListener('click',()=>{contractFeedback.textContent=crowdOf(view.stage)?.cancelContract?.()?'委托撤销，预算已退回。':'制作已开始，不能撤销。';});
contractBox.append(contractTitle,contractStatus,contractSelect,contractRequest,contractCancel,contractFeedback);
castBody.append(castNav,castDetails,castFollow,castHome,civicVisitBox,meetingBox,contractBox);castPanel.append(castHeader,castBody);landmarkLayer.append(castPanel);
canvas.addEventListener('pointerdown',()=>{followingCast=false;lastCastStatus='';});
function updateCastPanel():void{
 if(scn?.name!=='animal-town-v4'||!selectedCast||view.getEyeCamera())return;
 const profile=selectedCast,routine=CORE_ROUTINES[profile.name];
 const p=crowdOf(view.stage)?.people.find(p=>coreProfileOf(p)===profile);
 let status='等待居民生成';
 if(p){
   status=p.localVisit?(p.localVisit.purpose==='work'?(p.localVisit.phase==='seated'?'室内工作':'步行进出店铺'):p.localVisit.purpose==='relax'?(p.localVisit.phase==='seated'?'屋顶泡池休息':'往返屋顶'):p.localVisit.purpose==='pickup'?(p.localVisit.phase==='seated'?'室内等候咖啡':'进出取餐区'):(p.localVisit.phase==='seated'?'天台布展':'运输潮玩')):p.roofVisit?'Rustle · '+({ascending:'步行上楼',seated:'二层露台喝咖啡',descending:'步行下楼',done:'离开露台'}[p.roofVisit.phase]):p.photoStage?'Lumi · '+({frame:'取景',focus:'对焦',shoot:'拍摄'}[p.photoStage]):p.studioStage?'Studio · '+(crowdOf(view.stage)?.studio?.phase??'制作中'):p.outdoorStage?'Whizwave · '+(crowdOf(view.stage)?.outdoor?.phase??'户外活动'):p.labStage?'AI Lab · '+(crowdOf(view.stage)?.lab?.phase??'研发中'):p.cafePhase==='waiting'?'Rustle 等候点单':p.cafePhase==='brewing'?'等候 Milo 制作咖啡':p.cafePhase==='ready'?'咖啡已做好 · 前往座位':p.cafePhase==='drinking'?'在 Rustle 露台喝咖啡':p.id==='animal-town:Milo'&&p.mode==='linger'&&p.goal?.cafeStop==='counter'?(crowdOf(view.stage)?.cafe?.phase??'咖啡馆营业') :p.mode==='home'?'在家休息':p.mode==='walk'?'前往 '+(p.goal?.coreStop??(p.goal?.kind==='home'?routine.home.label:'小镇其他地点')):p.mode==='linger'?'停留于 '+(p.goal?.coreStop??'小镇街区'):p.mode==='visit'?'正在 '+(p.goal?.coreStop??'建筑室内'):'在小镇活动';
   if(followingCast&&p.visible&&!p.inCloud)view.setCamera({target:[p.x,p.y/.8+.35,p.z]});
 }
 const crowd=crowdOf(view.stage),meeting=crowd?.meeting,m=meeting?.active;
 const inMeeting=m?.members.includes(profile.name);
 if(m&&inMeeting)status=m.phase==='approach'?'前往 '+MEETING_SITES[m.site].label:m.phase==='greeting'?'打招呼':m.phase==='conversation'?'与 '+m.members.filter(n=>n!==profile.name).join('、')+' 聊天':'道别';
 for(const option of meetingFriend.options)option.disabled=option.value===profile.name;
 if(meetingFriend.value===profile.name)meetingFriend.value=RESIDENTS.find(n=>n!==profile.name)!;
 for(const o of meetingPlace.options)o.disabled=signals.time.isDusk&&!['plaza','waterfront'].includes(o.value);
 if(signals.time.isDusk&&!['plaza','waterfront'].includes(meetingPlace.value))meetingPlace.value='waterfront';
 meetingInvite.disabled=!!m||!(signals.time.isDay||signals.time.isDawn||signals.time.isDusk);meetingWatch.disabled=!m;meetingCancel.disabled=!m;
 const mt='已完成会面 '+(meeting?.completed??0)+' 次'+(m?'\n'+m.members.join(' & ')+' · '+MEETING_SITES[m.site].label+'\n'+(m.phase==='approach'?'赴约中':m.topic)+(m.line?'\n'+m.speaker+'：'+m.line:''):'\n居民将在空闲时自主相约');
 if(meetingStatus.textContent!==mt)meetingStatus.textContent=mt;
 const ledger=crowd?.collaboration,j=ledger?.active;
 if(ledger){const phase={queued:'等待受理',working:'制作 / 研发 / 拍摄',delivery:'等待交付'};const txt='可用余额：'+ledger.balances[profile.name]+' 币\n已完成 '+ledger.completed+' · 未完成退回 '+ledger.failed+'\n'+(j?CONTRACTS[j.kind].label+' · '+phase[j.phase]+'\n合作预留 '+ledger.escrow+' 币':'暂无进行中委托')+(ledger.receipts.length?'\n最近交付\n'+ledger.receipts.slice(0,3).map(r=>CONTRACTS[r.kind].label+' · '+r.evidence+' · '+r.price+' 币').join('\n'):'');const inventory=Object.entries(ledger.received[profile.name]).filter(([,n])=>n>0).map(([toy,n])=>TOYS[toy as Toy].name+' × '+n).join('、');const full=txt+(inventory?'\n已收到：'+inventory:'');if(contractStatus.textContent!==full)contractStatus.textContent=full;}
 contractRequest.disabled=!!j||!(signals.time.isDay||signals.time.isDawn);contractCancel.disabled=j?.phase!=='queued';
 const social=crowd?.social;
 const bonds=social?.bonds.filter(b=>b.a===profile.name||b.b===profile.name).sort((a,b)=>b.affinity-a.affinity)??[];
 const labels={chat:'聊天',coffee:'咖啡相聚',outing:'共同露营',visit:'朋友会面',cooperate:'跨店合作',gift:'赠送礼物'};
 const recent=social?.memories.filter(m=>m.a===profile.name||m.b===profile.name).slice(0,3)??[];
 const relationship='\n\n性格：'+PERSONALITY[profile.name]+'\n人际关系\n'+bonds.map(b=>(b.a===profile.name?b.b:b.a)+' · '+b.affinity+'/100 · '+b.interactions+' 次互动').join('\n')+(recent.length?'\n\n最近互动\n'+recent.map(m=>(m.a===profile.name?m.b:m.a)+' · '+labels[m.kind]+(m.site?' · '+MEETING_SITES[m.site].label:'')+(m.topic?' · '+m.topic:'')).join('\n'):'\n暂无互动记录');
 const mind=crowd?.minds?.[profile.name];
 const feeling=mind?'\n\n心情：'+mind.label+' · 当前需求：'+mind.need+'\n精力 '+Math.round(mind.energy)+'/100 · 快乐 '+Math.round(mind.joy)+'/100\n社交满足 '+Math.round(mind.connection)+'/100 · 灵感 '+Math.round(mind.inspiration)+'/100'+(mind.memories.length?'\n个人记忆\n'+mind.memories.slice(0,3).map(v=>v.detail+(v.friend?' · '+v.friend:'')).join('\n'):'')+'\n'+(crowd?.memorySaved?'个人记忆已保存在此设备':'个人记忆尚未保存'):'\n';
 const svc=ledger?.services;const jobInfo=svc?(profile.name==='Momo'?'\n杂货库存 '+svc.stock+' 批 · 已交付 '+svc.deliveries+' 批\n零售库存 '+svc.retailStock+' 件 · 已售 '+svc.retailSales+' 件 · 营收 '+svc.retailRevenue+' 币':profile.name==='Coco'?'\n社区服务完成 '+svc.community+' 次\n最新公告：'+svc.notice:profile.name==='Ollie'?'\n码头巡视完成 '+svc.patrols+' 次 · 亲自接待 '+svc.welcomes+' 位\n累计游客到访 '+svc.arrivals+' 人次 · 离开 '+svc.departures+' 人次':''):'';
 groceryButton.disabled=profile.name==='Momo'||!ledger||ledger.services.retailStock<=0||ledger.balances[profile.name]<6||!(signals.time.isDay||signals.time.isDawn);
 const body=profile.name+' · '+profile.role+'\n性别：'+(profile.gender==='female'?'女':'男')+'\n'+routine.bio+'\n住所：'+routine.home.label+' · '+routine.unit+'\n日常工作点：'+routine.work.label+'\n当前：'+status+jobInfo+feeling+relationship;
 const state=body+'|'+followingCast;
 if(lastCastStatus!==state){castDetails.textContent=body;castFollow.textContent=followingCast?'停止跟随':'跟随角色';lastCastStatus=state;}
}
// Five named protagonists: screen-space labels anchored to live resident positions.
const castLabels = CORE_CAST.map(profile=>{
 const el=document.createElement('button'); el.type='button';el.textContent=profile.name;
 el.title=profile.name+' · '+profile.role+' · '+(profile.gender==='female'?'女':'男');el.setAttribute('aria-label',el.title);
 Object.assign(el.style,{position:'absolute',display:'none',transform:'translate(-50%,-100%)',pointerEvents:'auto',border:'1px solid #fff',borderRadius:'12px',background:profile.color,color:'#fff',padding:'3px 8px',font:'600 11px/1.15 system-ui',boxShadow:'0 1px 5px #0004',cursor:'pointer',whiteSpace:'nowrap'});
 el.addEventListener('pointerdown',e=>e.stopPropagation());
 el.addEventListener('click',e=>{
   e.stopPropagation();selectCast(profile,true);
 });
 landmarkLayer.append(el);return el;
});
function updateCastLabels():void{
 const active=scn?.name==='animal-town-v4'&&landmarksOn&&!view.getEyeCamera()&&view.started?.()!==false;
 const people=active?crowdOf(view.stage)?.people:undefined;
 const bounds=canvas.getBoundingClientRect();
 const placed:{x:number,y:number,w:number,h:number}[]=[];
 for(let i=0;i<CORE_CAST.length;i++){
   const profile=CORE_CAST[i]!,el=castLabels[i]!;
   const p=people?.find(p=>coreProfileOf(p)===profile&&p.visible&&!p.inCloud&&p.fade>.4);
   if(!p){el.style.display='none';continue;}
   const height=profile.height+(profile.species==='rabbit'?.29:.11)-(p.mode==='linger'&&p.pose==='sit'?.12:0);
   const [sx,sy]=view.worldToScreen([p.x+(p.drawX??0),p.y+p.lift+height,p.z+(p.drawZ??0)]);
   const x=bounds.left+sx,y=bounds.top+sy;
   if(x<20||x>innerWidth-20||y<30||y>innerHeight-50){el.style.display='none';continue;}
   el.style.display='block';const w=el.offsetWidth,h=el.offsetHeight;let yy=y;
   for(let pass=0;pass<placed.length+1;pass++){
     const overlap=placed.find(q=>Math.abs(q.x-x)<(w+q.w)/2+3&&yy>q.y-q.h-3&&yy-h<q.y+3);
     if(!overlap)break;yy=overlap.y-overlap.h-4;
   }
   el.style.left=x+'px';el.style.top=yy+'px';placed.push({x,y:yy,w,h});
 }
}
// Compact Rustle counter: driven by the actual simulation, not an independent timer.
const rustlePanel=document.createElement('section');
Object.assign(rustlePanel.style,{position:'absolute',right:'12px',top:'max(125px, 19vh)',padding:'8px 10px',background:'#fffaf0ee',color:'#5d4634',borderRadius:'11px',boxShadow:'0 2px 8px #0002',font:'12px/1.45 system-ui',pointerEvents:'auto',maxWidth:'170px'});
const rustleTitle=document.createElement('button');rustleTitle.type='button';rustleTitle.textContent='☕ Rustle Coffee';
Object.assign(rustleTitle.style,{border:'0',background:'transparent',padding:0,color:'#795039',font:'600 12px system-ui',cursor:'pointer'});
const rustleBody=document.createElement('div');rustleBody.hidden=true;
const rustleStatus=document.createElement('div');rustleStatus.style.whiteSpace='pre-line';
const rustleProgress=document.createElement('progress');rustleProgress.max=1;rustleProgress.value=0;rustleProgress.style.width='100%';rustleProgress.style.accentColor='#a5764f';
const rustleGuest=document.createElement('select');rustleGuest.setAttribute('aria-label','邀请居民');
for(const name of RESIDENTS.filter(n=>n!=='Milo')){const o=document.createElement('option');o.value='animal-town:'+name;o.textContent=name;rustleGuest.append(o);}
const rustleDrink=document.createElement('select');rustleDrink.setAttribute('aria-label','咖啡种类');
for(const [id,label] of [['espresso','浓缩 · 12'],['americano','美式 · 16'],['latte','拿铁 · 22'],['cappuccino','卡布奇诺 · 24']]){const o=document.createElement('option');o.value=id!;o.textContent=label!;rustleDrink.append(o);}
rustleDrink.value='latte';
const rustleSeat=document.createElement('select');rustleSeat.setAttribute('aria-label','座位偏好');for(const [value,label] of [['auto','自动安排座位'],['ground','一层室外座位'],['roof','二层露台座位']]){const o=document.createElement('option');o.value=value!;o.textContent=label!;rustleSeat.append(o);}
const rustleBread=document.createElement('input');rustleBread.type='checkbox';const rustleBreadLabel=document.createElement('label');rustleBreadLabel.append(rustleBread,' 加购面包 · 8 币');
const rustleInvite=document.createElement('button');rustleInvite.type='button';rustleInvite.textContent='请居民喝咖啡';
const rustleFeedback=document.createElement('div');rustleFeedback.setAttribute('aria-live','polite');rustleFeedback.style.color='#806447';
for(const el of [rustleGuest,rustleDrink,rustleSeat,rustleInvite])Object.assign(el.style,{width:'100%',marginTop:'5px',border:'1px solid #d4c1a9',borderRadius:'6px',padding:'4px',color:'#5d4634',background:'#fffaf0',font:'12px system-ui'});
rustleInvite.addEventListener('click',()=>{const drink=rustleDrink.value as import('@/life/people/rustle').Drink;const ok=crowdOf(view.stage)?.requestCoffee?.(rustleGuest.value,drink,rustleSeat.value==='auto'?undefined:rustleSeat.value==='roof',rustleBread.checked);rustleFeedback.textContent=ok?'已安排，居民将在当前活动结束后前来。':'暂时无法安排：咖啡馆休息、居民已有订单或道路不通。';});
rustleBody.append(rustleStatus,rustleProgress,rustleGuest,rustleDrink,rustleSeat,rustleBreadLabel,rustleInvite,rustleFeedback);
rustleTitle.addEventListener('click',()=>{rustleBody.hidden=!rustleBody.hidden;photoBody.hidden=true;labBody.hidden=true;outdoorBody.hidden=true;studioBody.hidden=true;followingCast=false;if(!rustleBody.hidden)view.setCamera({target:[19.4,1.5,25.8],zoom:8.5,pitch:35});});
rustlePanel.append(rustleTitle,rustleBody);landmarkLayer.append(rustlePanel);
let rustleText='';
function updateRustle():void{
 const cafe=crowdOf(view.stage)?.cafe;
 if(!cafe)return;
 const guest=crowdOf(view.stage)?.terraceGuest;
 const ledger=crowdOf(view.stage)?.collaboration;
 const text=(guest?'二层使用中 · '+guest.slice('animal-town:'.length)+'\n':'')+cafe.phase+(cafe.customer?' · '+cafe.customer:'')+(cafe.drink?'\n'+cafe.drink:'')+'\n等候 '+cafe.waiting+' 位 · 邀请 '+cafe.requested+'\n已出杯 '+cafe.served+' · 完成 '+cafe.completed+'\n累计营收 '+cafe.revenue+' 小镇币'+(ledger?'\n可用余额 '+ledger.balances.Milo+' 币\n库存：咖啡豆 '+ledger.pantry.beans+' · 牛奶 '+ledger.pantry.milk+' · 杯具 '+ledger.pantry.cups+'\n采购补货 '+ledger.restocks+' 次 · Momo 已交付 '+ledger.services.deliveries+' 批\n杂货店待交付 '+ledger.services.stock+' 批\n面粉 '+ledger.services.flour+' · 面包 '+ledger.services.bread+' 份\n累计烘焙 '+ledger.services.baked+' · 售出 '+ledger.services.breadSold+' 份':'');
 if(text!==rustleText){rustleText=text;rustleStatus.textContent=text;}
 rustleProgress.hidden=!cafe.drink&&cafe.progress<=0;rustleProgress.value=cafe.progress;rustleInvite.disabled=!cafe.open;
}
const labPanel=document.createElement('section');
Object.assign(labPanel.style,{position:'absolute',right:'12px',top:'max(165px, 25vh)',padding:'8px 10px',background:'#f0f8faee',color:'#385469',borderRadius:'11px',boxShadow:'0 2px 8px #0002',font:'12px/1.45 system-ui',pointerEvents:'auto',maxWidth:'170px'});
const labTitle=document.createElement('button');labTitle.type='button';labTitle.textContent='🤖 AI Creative Lab';
Object.assign(labTitle.style,{border:'0',background:'transparent',padding:0,color:'#375f85',font:'600 12px system-ui',cursor:'pointer'});
const labBody=document.createElement('div');labBody.hidden=true;
const labStatus=document.createElement('div');labStatus.style.whiteSpace='pre-line';
const labProgress=document.createElement('progress');labProgress.max=1;labProgress.value=0;labProgress.style.width='100%';labProgress.style.accentColor='#6e9db5';
const labResearch=document.createElement('button'),labDispatch=document.createElement('button'),labTrack=document.createElement('button');
labResearch.textContent='安排新研发';labDispatch.textContent='派机器人去 Rustle';labTrack.textContent='查看机器人位置';
for(const el of [labResearch,labDispatch,labTrack]){el.type='button';Object.assign(el.style,{width:'100%',marginTop:'5px',border:'1px solid #a9c4ce',borderRadius:'6px',padding:'5px',color:'#385469',background:'#f0f8fa',font:'12px system-ui'});}
const droneDispatch=document.createElement('button'),droneTrack=document.createElement('button');
for(const el of [droneDispatch,droneTrack]){el.type='button';Object.assign(el.style,{width:'100%',marginTop:'5px',border:'1px solid #a9c4ce',borderRadius:'6px',padding:'5px',color:'#385469',background:'#f0f8fa',font:'12px system-ui'});}
droneDispatch.textContent='派遣无人机巡检';droneTrack.textContent='查看无人机';
const labFeedback=document.createElement('div');labFeedback.setAttribute('aria-live','polite');
labTitle.addEventListener('click',()=>{labBody.hidden=!labBody.hidden;photoBody.hidden=true;rustleBody.hidden=true;outdoorBody.hidden=true;studioBody.hidden=true;followingCast=false;if(!labBody.hidden)view.setCamera({target:[27,1.5,21.2],zoom:8.5,pitch:35});});
labResearch.addEventListener('click',()=>{labFeedback.textContent=crowdOf(view.stage)?.requestResearch?.()?'研发已安排，等待 Nini 到岗。':'暂时无法开始，请等待当前任务结束、机器人归位。';});
labDispatch.addEventListener('click',()=>{labFeedback.textContent=crowdOf(view.stage)?.dispatchRobot?.()?'已规划去程与返程，开始巡检。':'尚未就绪、任务进行中或没有可通行路线。';});
labTrack.addEventListener('click',()=>{const r=crowdOf(view.stage)?.lab?.robot;if(r?.visible){followingCast=false;view.setCamera({target:[r.x,r.y/.8+.2,r.z],zoom:9,pitch:35});}});
droneDispatch.addEventListener('click',()=>{setInterior(0);labFeedback.textContent=crowdOf(view.stage)?.dispatchDrone?.()?'无人机开始起飞。':'无人机尚未就绪、正在充电或非营业时间。';});
droneTrack.addEventListener('click',()=>{const r=crowdOf(view.stage)?.drone;if(r?.visible){setInterior(0);followingCast=false;view.setCamera({target:[r.x,r.y/.8,r.z],zoom:8,pitch:40});closeTownSheet();}});
labBody.append(labStatus,labProgress,labResearch,labDispatch,labTrack,droneDispatch,droneTrack,labFeedback);labPanel.append(labTitle,labBody);landmarkLayer.append(labPanel);
let labText='';
function updateLab():void{
 const lab=crowdOf(view.stage)?.lab;if(!lab)return;

 const drone=crowdOf(view.stage)?.drone;
 const droneLabels={ready:'待命',takeoff:'起飞',patrol:'空中巡检',return:'返航',landing:'降落',charging:'充电'};
 const text=lab.phase+'\n研发完成 '+lab.projects+' 次\n机器人：'+lab.robot.status+'\n地面巡检 '+lab.trips+' 次'+(drone?.visible?'\n无人机：'+droneLabels[drone.phase]+' · '+Math.round(drone.battery)+'%\n空中巡检 '+drone.trips+' 次':'');
 droneDispatch.disabled=!lab.open||!lab.ready||!drone?.visible||drone.phase!=='ready';droneTrack.disabled=!drone?.visible;
 if(text!==labText){labText=text;labStatus.textContent=text;}
 labProgress.value=lab.progress;labResearch.disabled=!lab.open||lab.queued;labDispatch.disabled=!lab.open||!lab.ready||lab.queued||lab.robot.moving;labTrack.disabled=!lab.robot.visible;
}
const outdoorPanel=document.createElement('section');
Object.assign(outdoorPanel.style,{padding:'8px 10px',background:'#f3f7e9ee',color:'#3d5e4b',borderRadius:'11px',boxShadow:'0 2px 8px #0002',font:'12px/1.45 system-ui',pointerEvents:'auto'});
const outdoorTitle=document.createElement('button');outdoorTitle.type='button';outdoorTitle.textContent='🌿 Whizwave';
Object.assign(outdoorTitle.style,{border:'0',background:'transparent',padding:0,color:'#336b58',font:'600 12px system-ui',cursor:'pointer'});
const outdoorBody=document.createElement('div');outdoorBody.hidden=true;
const outdoorStatus=document.createElement('div');outdoorStatus.style.whiteSpace='pre-line';
const outdoorProgress=document.createElement('progress');outdoorProgress.max=1;outdoorProgress.style.width='100%';outdoorProgress.style.accentColor='#67967d';
const outdoorGuest=document.createElement('select');outdoorGuest.setAttribute('aria-label','露营同行居民');
for(const name of ['Nini','Pip','Lumi']){const o=document.createElement('option');o.value=name;o.textContent=name;outdoorGuest.append(o);}
const outdoorSport=document.createElement('button');outdoorSport.textContent='篮球练习 · 6 币';
const outdoorBadminton=document.createElement('button');outdoorBadminton.textContent='羽毛球练习 · 8 币';
const outdoorCoffee=document.createElement('input');outdoorCoffee.type='checkbox';outdoorCoffee.checked=true;const outdoorCoffeeLabel=document.createElement('label');outdoorCoffeeLabel.append(outdoorCoffee,' 运动后去 Rustle 喝咖啡（另付咖啡费用）');
const outdoorInvite=document.createElement('button'),outdoorCancel=document.createElement('button'),outdoorCamp=document.createElement('button');
outdoorInvite.textContent='邀请一起露营';outdoorCancel.textContent='取消活动';outdoorCamp.textContent='查看滨水营地';
for(const el of [outdoorGuest,outdoorInvite,outdoorSport,outdoorBadminton,outdoorCancel,outdoorCamp])Object.assign(el.style,{width:'100%',marginTop:'5px',border:'1px solid #b5c6ad',borderRadius:'6px',padding:'5px',color:'#3d5e4b',background:'#f3f7e9',font:'12px system-ui'});
for(const el of [outdoorInvite,outdoorSport,outdoorBadminton,outdoorCancel,outdoorCamp])el.type='button';
const outdoorFeedback=document.createElement('div');outdoorFeedback.setAttribute('aria-live','polite');
outdoorTitle.addEventListener('click',()=>{outdoorBody.hidden=!outdoorBody.hidden;photoBody.hidden=true;rustleBody.hidden=true;labBody.hidden=true;studioBody.hidden=true;followingCast=false;if(!outdoorBody.hidden)view.setCamera({target:[27,1.5,26],zoom:8.5,pitch:35});});
outdoorInvite.addEventListener('click',()=>{const ok=crowdOf(view.stage)?.requestOuting?.(outdoorGuest.value as import('@/life/people/whizwave').Guest);outdoorFeedback.textContent=ok?'已安排，等待两位居民到营地集合。':'暂时无法安排：居民忙碌、天色已晚或道路不通。';});
outdoorSport.addEventListener('click',()=>{const ok=crowdOf(view.stage)?.requestOuting?.(outdoorGuest.value as import('@/life/people/whizwave').Guest,'sport',outdoorCoffee.checked);outdoorFeedback.textContent=ok?'已安排，等待两位居民到运动场集合。':'暂时无法安排：居民忙碌、天色已晚或道路不通。';if(ok){followingCast=false;view.setCamera({target:[25,1,30.5],zoom:7,pitch:40});}});
outdoorBadminton.addEventListener('click',()=>{const ok=crowdOf(view.stage)?.requestOuting?.(outdoorGuest.value as import('@/life/people/whizwave').Guest,'badminton',outdoorCoffee.checked);outdoorFeedback.textContent=ok?'已预约球拍，等待居民集合。':'暂不可预约：余额不足、居民忙碌或道路不通。';if(ok){followingCast=false;view.setCamera({target:[25,1,30.5],zoom:7,pitch:40});}});
outdoorCancel.addEventListener('click',()=>{outdoorFeedback.textContent=crowdOf(view.stage)?.cancelOuting?.()?'活动已取消。':'当前没有活动。';});
outdoorCamp.addEventListener('click',()=>{followingCast=false;view.setCamera({target:[29,1.35,28.4],zoom:8.5,pitch:35});});
outdoorBody.append(outdoorStatus,outdoorProgress,outdoorGuest,outdoorInvite,outdoorSport,outdoorBadminton,outdoorCoffeeLabel,outdoorCancel,outdoorCamp,outdoorFeedback);outdoorPanel.append(outdoorTitle,outdoorBody);
const studioPanel=document.createElement('section');
Object.assign(studioPanel.style,{padding:'8px 10px',background:'#f5eff8ee',color:'#654c72',borderRadius:'11px',boxShadow:'0 2px 8px #0002',font:'12px/1.45 system-ui',pointerEvents:'auto'});
const studioTitle=document.createElement('button');studioTitle.type='button';studioTitle.textContent='🧸 Studio';
Object.assign(studioTitle.style,{border:'0',background:'transparent',padding:0,color:'#825c91',font:'600 12px system-ui',cursor:'pointer'});
const studioBody=document.createElement('div');studioBody.hidden=true;
const studioStatus=document.createElement('div');studioStatus.style.whiteSpace='pre-line';
const studioProgress=document.createElement('progress');studioProgress.max=1;studioProgress.value=0;studioProgress.style.width='100%';studioProgress.style.accentColor='#a48cb4';
const studioSelect=document.createElement('select');studioSelect.setAttribute('aria-label','选择潮玩款式');
for(const [id,t] of Object.entries(TOYS)){const o=document.createElement('option');o.value=id;o.textContent=t.name;studioSelect.append(o);}
const studioOrder=document.createElement('button');studioOrder.type='button';studioOrder.textContent='委托制作';
for(const el of [studioSelect,studioOrder])Object.assign(el.style,{width:'100%',marginTop:'5px',border:'1px solid #c9b7d2',borderRadius:'6px',padding:'5px',color:'#654c72',background:'#f5eff8',font:'12px system-ui'});
const studioFeedback=document.createElement('div');studioFeedback.setAttribute('aria-live','polite');
studioTitle.addEventListener('click',()=>{studioBody.hidden=!studioBody.hidden;photoBody.hidden=true;rustleBody.hidden=true;labBody.hidden=true;outdoorBody.hidden=true;followingCast=false;if(!studioBody.hidden)view.setCamera({target:[24,1.5,20.1],zoom:8.5,pitch:35});});
studioOrder.addEventListener('click',()=>{const ok=crowdOf(view.stage)?.commissionToy?.(studioSelect.value as Toy);studioFeedback.textContent=ok?'已加入委托队列，等待 Pip 制作。':'暂时无法接单：休息中或队列已满。';});
studioBody.append(studioStatus,studioProgress,studioSelect,studioOrder,studioFeedback);studioPanel.append(studioTitle,studioBody);
const photoPanel=document.createElement('section');
Object.assign(photoPanel.style,{padding:'8px 10px',background:'#faf3f5ee',color:'#76566d',borderRadius:'11px',boxShadow:'0 2px 8px #0002',font:'12px/1.45 system-ui',pointerEvents:'auto'});
const photoTitle=document.createElement('button');photoTitle.type='button';photoTitle.textContent='📷 Lumi 相册';
Object.assign(photoTitle.style,{border:'0',background:'transparent',padding:0,color:'#76566d',font:'600 12px system-ui',cursor:'pointer'});
const photoBody=document.createElement('div');photoBody.hidden=true;
const photoStatus=document.createElement('div');photoStatus.style.whiteSpace='pre-line';
const photoProgress=document.createElement('progress');photoProgress.max=1;photoProgress.value=0;photoProgress.style.width='100%';photoProgress.style.accentColor='#b58ca9';
const photoSelect=document.createElement('select');photoSelect.setAttribute('aria-label','摄影取景地点');
for(const [id,site] of Object.entries(PHOTO_SITES)){const o=document.createElement('option');o.value=id;o.textContent=site.label;photoSelect.append(o);}
const photoRequest=document.createElement('button');photoRequest.type='button';photoRequest.textContent='委托拍摄';
Object.assign(photoRequest.style,{width:'100%',marginTop:'5px',border:'1px solid #dbc6d4',borderRadius:'6px',padding:'5px',color:'#76566d',background:'#fff8fc',font:'12px system-ui'});
Object.assign(photoSelect.style,{width:'100%',marginTop:'5px',border:'1px solid #dbc6d4',borderRadius:'6px',padding:'5px',color:'#76566d',background:'#fff8fc',font:'12px system-ui'});
const photoFeedback=document.createElement('div');photoFeedback.setAttribute('aria-live','polite');
const photoList=document.createElement('div');Object.assign(photoList.style,{display:'flex',flexDirection:'column',gap:'8px',marginTop:'8px'});
photoTitle.addEventListener('click',()=>{photoBody.hidden=!photoBody.hidden;rustleBody.hidden=true;labBody.hidden=true;outdoorBody.hidden=true;studioBody.hidden=true;});
photoRequest.addEventListener('click',()=>{const ok=crowdOf(view.stage)?.requestPhoto?.(photoSelect.value as PhotoSite);photoFeedback.textContent=ok?'拍摄已安排，Lumi 将前往取景点。':'暂时无法安排：Lumi 忙碌、道路不通或夜间休息。';});
photoBody.append(photoStatus,photoProgress,photoSelect,photoRequest,photoFeedback,photoList);photoPanel.append(photoTitle,photoBody);
// Photos are captured from a temporary orbit viewpoint and the player's camera is restored before display.
const photoImages=new Map<number,string|null>();let photoOwner:ReturnType<typeof crowdOf>|undefined;
let albumKey='';
function captureAlbum():void{
 if(scn?.name!=='animal-town-v4')return;
 const crowd=crowdOf(view.stage);
 if(!crowd?.photography)return;
 if(animalCheckpoint&&crowd.memorySaved!==true)return;
 if(photoOwner!==crowd){photoOwner=crowd;photoImages.clear();albumKey='';const records=crowd.photography?.records??[];if(animalCheckpoint){for(const rec of records){const img=animalCheckpoint.data.photos?.[String(rec.id)];photoImages.set(rec.id,typeof img==='string'&&img.startsWith('data:image/jpeg;base64,')&&img.length<=250000?img:null);}animalCheckpoint=null;}}
 const journal=crowd?.photography;if(!journal)return;
 const ids=new Set(journal.records.map(r=>r.id));for(const id of photoImages.keys())if(!ids.has(id))photoImages.delete(id);
 const latest=journal.records[0];if(!latest||photoImages.has(latest.id))return;
 if(view.getEyeCamera()||(PHOTO_SITES[latest.site].height&&interiorStyle!==0)){photoImages.set(latest.id,null);return;}
 const site=PHOTO_SITES[latest.site],old=view.getCamera();
 let pic:string|null=null;
 try{if(site.height)view.setLandmarkInterior?.(0);view.setCamera({target:[site.tx,site.height??1.35,site.tz],yaw:site.yaw,pitch:site.pitch??29,zoom:site.zoom??8.5});pic=townPicture(canvas,()=>view.render(signals),640);}
 catch{pic=null;}
 finally{if(site.height)view.setLandmarkInterior?.(renderedInterior);view.setCamera(old);}
 photoImages.set(latest.id,pic);albumKey='';
}
let checkpointElapsed=0;
function saveAnimalNow():boolean{
 if(scn?.name!=='animal-town-v4')return false;
 const crowd=crowdOf(view.stage),lifeData=crowd?.checkpoint?.();if(!lifeData)return false;
 captureAlbum();
 const saved=writeAnimalCheckpoint(storage(),game.world,signals.time.phase,signals.time.seconds,lifeData,photoImages);crowd?.markSaved?.(saved);return saved;
}
function postcard(record:PhotoRecord,url:string):void{
 const img=new Image();
 img.onload=()=>{
   const c=document.createElement('canvas');c.width=960;c.height=720;const g=c.getContext('2d');if(!g)return;
   g.fillStyle='#fff9ef';g.fillRect(0,0,c.width,c.height);g.drawImage(img,24,24,912,570);
   g.fillStyle='#67516a';g.font='600 30px system-ui';g.fillText('Animal Town · '+record.title,30,637);
   g.font='18px system-ui';g.fillText(record.detail.slice(0,43),30,669);g.font='15px system-ui';g.fillText('Lumi · '+record.light+' · #'+record.id,30,697);
   c.toBlob(blob=>{if(blob)download(blob,'animal-town-postcard-'+record.id+'.jpg');},'image/jpeg',.9);
 };
 img.onerror=()=>{photoFeedback.textContent='照片无法读取。';};img.src=url;
}
function updatePhotoAlbum():void{
 const s=crowdOf(view.stage)?.photography;if(!s)return;
 const stages={frame:'取景',focus:'对焦',shoot:'拍摄'};
 const t=(s.stage?stages[s.stage]:s.target?'前往取景点':s.open?'寻找灵感':'夜间休息')+(s.target?' · '+PHOTO_SITES[s.target].label:'')+(s.queued&&s.queued!==s.target?'\n等候委托 '+PHOTO_SITES[s.queued].label:'')+'\n累计记录 '+s.count+' 张';
 if(photoStatus.textContent!==t)photoStatus.textContent=t;
 photoProgress.value=s.progress;photoRequest.disabled=!s.open||!!s.queued;
 if(photoBody.hidden)return;
 const key=s.records.map(r=>r.id+':'+(photoImages.get(r.id)?1:0)).join(',');
 if(key===albumKey)return;albumKey=key;photoList.replaceChildren();
 for(const r of s.records){
   const item=document.createElement('div');Object.assign(item.style,{border:'1px solid #e4d5db',borderRadius:'7px',padding:'5px',background:'#fffafc'});
   const h=document.createElement('div');h.textContent=r.title+' · '+r.light;h.style.fontWeight='600';item.append(h);
   const url=photoImages.get(r.id);
   if(url){const img=document.createElement('img');img.src=url;img.alt=r.title+' 拍摄画面';Object.assign(img.style,{width:'100%',borderRadius:'4px',display:'block',marginTop:'4px'});item.append(img);}
   const note=document.createElement('div');note.textContent=r.detail+(url?'':'（仅文字记录）');item.append(note);
   const go=document.createElement('button');go.type='button';go.textContent='查看取景点';go.addEventListener('click',()=>{const site=PHOTO_SITES[r.site];followingCast=false;if(site.height)setInterior(0);view.setCamera({target:[site.tx,site.height??1.35,site.tz],yaw:site.yaw,pitch:site.pitch??29,zoom:site.zoom??8.5});});item.append(go);
   if(url){const save=document.createElement('button');save.type='button';save.textContent='导出明信片';save.addEventListener('click',()=>postcard(r,url));item.append(save);}
   photoList.append(item);
 }
}
// One floating entry and one contextual sheet. The map stays clear by default.
const townBall=document.createElement('button');townBall.type='button';townBall.textContent='✦';townBall.title='小镇菜单';townBall.setAttribute('aria-label','打开小镇菜单');townBall.setAttribute('aria-expanded','false');
Object.assign(townBall.style,{position:'absolute',right:'max(15px, env(safe-area-inset-right))',bottom:'max(18px, calc(env(safe-area-inset-bottom) + 12px))',width:'52px',height:'52px',borderRadius:'50%',background:'#345b50ee',color:'#fff9e9',border:'1px solid #ffffffb0',boxShadow:'0 4px 16px #0003',font:'27px system-ui',pointerEvents:'auto',cursor:'pointer',touchAction:'none',zIndex:'2'});
const townSheet=document.createElement('section');townSheet.hidden=true;
Object.assign(townSheet.style,{position:'absolute',right:'max(14px, env(safe-area-inset-right))',bottom:'max(82px, calc(env(safe-area-inset-bottom) + 76px))',width:'min(310px, calc(100vw - 28px))',maxHeight:'min(58dvh, 490px)',overflowY:'auto',overscrollBehavior:'contain',padding:'12px',background:'#fffaf2f5',border:'1px solid #e1d8ca',borderRadius:'17px',color:'#345345',boxShadow:'0 6px 28px #0003',font:'13px/1.45 system-ui',pointerEvents:'auto'});
const sheetHeader=document.createElement('div');Object.assign(sheetHeader.style,{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'8px',marginBottom:'10px'});
const sheetBack=document.createElement('button'),sheetClose=document.createElement('button'),sheetTitle=document.createElement('strong');
sheetBack.type=sheetClose.type='button';sheetBack.textContent='‹ 菜单';sheetClose.textContent='×';sheetClose.setAttribute('aria-label','关闭面板');sheetTitle.textContent='Animal Town';
const menuGrid=document.createElement('div');Object.assign(menuGrid.style,{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'7px'});
const content=document.createElement('div');
const journalPanel=document.createElement('section'),journalBody=document.createElement('div');
journalPanel.append(journalBody);
const journalDay=document.createElement('select'),journalPerson=document.createElement('select'),journalKind=document.createElement('select');
journalDay.setAttribute('aria-label','小镇日记日期');journalPerson.setAttribute('aria-label','居民筛选');journalKind.setAttribute('aria-label','事件筛选');
for(const [value,label] of [['all','全部居民'],...RESIDENTS.map(n=>[n,n])]){const o=document.createElement('option');o.value=value!;o.textContent=label!;journalPerson.append(o);}
for(const [value,label] of [['all','全部事件'],...Object.entries(JOURNAL_LABELS)]){const o=document.createElement('option');o.value=value!;o.textContent=label!;journalKind.append(o);}
for(const el of [journalDay,journalPerson,journalKind])Object.assign(el.style,{width:'100%',padding:'7px',marginBottom:'5px',border:'1px solid #d8dfd2',borderRadius:'8px',color:'#345345',background:'#f4f6ee'});
const journalSummary=document.createElement('div'),journalList=document.createElement('div');
Object.assign(journalSummary.style,{padding:'9px',margin:'6px 0',background:'#f5efe3',borderRadius:'10px',lineHeight:'1.6'});
journalList.style.display='grid';journalList.style.gap='7px';
journalBody.append(journalDay,journalPerson,journalKind,journalSummary,journalList);
let journalLast='',journalOwner:unknown=null;
function updateJournal(force=false):void{
 if(journalPanel.hidden&&!force)return;
 const crowd=crowdOf(view.stage);if(!crowd)return;
 const revision=crowd.journalRevision??0;
 const key=[revision,journalDay.value,journalPerson.value,journalKind.value].join('|');
 if(!force&&journalOwner===crowd&&key===journalLast)return;
 const journal=crowd.journal;if(!journal)return;
 journalOwner=crowd;
 const chosen=journalDay.value||'today',dayOptions=['today',...journal.days.filter(d=>d.day!==journal.day).map(d=>String(d.day))];
 if([...journalDay.options].map(o=>o.value).join('|')!==dayOptions.join('|')||journalDay.options[0]?.textContent!=='今天 · 第 '+journal.day+' 天'){
   journalDay.replaceChildren();for(const value of dayOptions){const o=document.createElement('option');o.value=value;o.textContent=value==='today'?'今天 · 第 '+journal.day+' 天':'第 '+value+' 天';journalDay.append(o);}
   journalDay.value=dayOptions.includes(chosen)?chosen:'today';
 }
 const day=journal.days.find(d=>d.day===(journalDay.value==='today'?journal.day:Number(journalDay.value)))??journal.days[0];if(!day)return;
 journalLast=[revision,journalDay.value,journalPerson.value,journalKind.value].join('|');
 journalSummary.textContent=summarizeDay(day);
 journalList.replaceChildren();
 const events=day.events.filter(e=>(journalPerson.value==='all'||e.members.some(n=>n===journalPerson.value))&&(journalKind.value==='all'||e.kind===journalKind.value));
 for(const e of events){const card=document.createElement('article');Object.assign(card.style,{padding:'9px',border:'1px solid #e3ded1',borderRadius:'10px',background:'#fffdf7'});
   const title=document.createElement('strong');title.textContent=JOURNAL_LABELS[e.kind]+' · '+PART_LABELS[e.part];
   const detail=document.createElement('div');detail.textContent=e.members.join('、')+'：'+e.detail;
   const meta=document.createElement('small');meta.textContent=e.site?MEETING_SITES[e.site].label:'小镇生活';meta.style.color='#788c7b';
   card.append(title,detail,meta);
   if(e.site){const site=e.site,go=document.createElement('button');go.type='button';go.textContent='前往事件地点';Object.assign(go.style,{display:'block',marginTop:'5px',border:'1px solid #d8dfd2',borderRadius:'6px',padding:'5px 8px',color:'#345345',background:'#edf3ea'});go.addEventListener('click',()=>{const p=MEETING_SITES[site].spots[0];setInterior(0);followingCast=false;view.setCamera({target:[p.x,1.4,p.z],zoom:8.5,pitch:40});closeTownSheet();});card.append(go);}
   journalList.append(card);
 }
 if(!events.length){const empty=document.createElement('div');empty.textContent='这个筛选条件下暂无记录。';journalList.append(empty);}
 if(day.total>day.events.length){const hint=document.createElement('small');hint.textContent='保留当天最近 '+day.events.length+' 条详情；摘要包含当天全部事件。';journalList.append(hint);}
}
for(const el of [journalDay,journalPerson,journalKind])el.addEventListener('change',()=>updateJournal(true));
const companionPanel=document.createElement('section'),companionBody=document.createElement('div');
companionPanel.append(companionBody);
const companionMode=document.createElement('select'),focusMinutes=document.createElement('select');
companionMode.setAttribute('aria-label','陪伴时间');focusMinutes.setAttribute('aria-label','专注时长');
for(const [value,label] of [['cycle','自然昼夜循环'],['dusk','温暖黄昏'],['night','宁静夜晚']]){const o=document.createElement('option');o.value=value!;o.textContent=label!;companionMode.append(o);}
for(const [value,label] of [['0','自由陪伴 · 不计时'],['15','专注 15 分钟'],['25','专注 25 分钟'],['45','专注 45 分钟'],['60','专注 60 分钟']]){const o=document.createElement('option');o.value=value!;o.textContent=label!;focusMinutes.append(o);}
const tourCheckbox=document.createElement('input');tourCheckbox.type='checkbox';tourCheckbox.checked=!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const tourLabel=document.createElement('label');tourLabel.append(tourCheckbox,' 缓慢自动运镜');
const companionHint=document.createElement('p');companionHint.textContent='安静观察小镇。拖动场景可暂停自动运镜；专注计时按实际时间计算。';
const companionSound=document.createElement('p');companionSound.style.fontSize='12px';
const volumeRow=(label:string,key:string,event:string,fallback:number)=>{const row=document.createElement('label'),input=document.createElement('input');input.type='range';input.min='0';input.max='1';input.step='.05';input.value=String(readVolume(key,fallback));input.setAttribute('aria-label',label);Object.assign(input.style,{width:'100%',display:'block'});row.append(label,input);input.addEventListener('input',()=>writeVolume(key,event,Number(input.value)));window.addEventListener(event,e=>input.value=String((e as CustomEvent<number>).detail));return row;};
const ambienceSlider=volumeRow('环境声音（海浪、风声、鸟鸣、虫鸣）',SOUND_VOLUME_KEY,SOUND_VOLUME_EVENT,SOUND_VOLUME_DEFAULT),musicSlider=volumeRow('背景钢琴',MUSIC_VOLUME_KEY,MUSIC_VOLUME_EVENT,MUSIC_VOLUME_DEFAULT);
const startCompanion=document.createElement('button');startCompanion.type='button';startCompanion.textContent='进入陪伴模式';
for(const el of [companionMode,focusMinutes,startCompanion])Object.assign(el.style,{display:'block',width:'100%',padding:'8px',margin:'6px 0',border:'1px solid #c6d4c7',borderRadius:'8px',background:'#edf3ea',color:'#345345'});
companionBody.append(companionHint,companionMode,focusMinutes,tourLabel,ambienceSlider,musicSlider,companionSound,startCompanion);
const companionTour=createTour(),companionFocus=createFocus(),companionAudio=createCompanionAudio();
let companionActive=false,companionOldTime:TimeHold='run',companionOldCamera:CameraPose|null=null,companionAudible=soundOn(),companionLevel=readVolume(SOUND_VOLUME_KEY,SOUND_VOLUME_DEFAULT);
const companionHUD=document.createElement('div');companionHUD.hidden=true;
Object.assign(companionHUD.style,{position:'fixed',bottom:'max(12px, env(safe-area-inset-bottom))',left:'50%',transform:'translateX(-50%)',zIndex:'30',width:'min(350px, calc(100vw - 24px))',padding:'8px 10px',borderRadius:'14px',background:'#203b38ce',color:'#fff9e9',font:'12px system-ui',textAlign:'center',boxSizing:'border-box',backdropFilter:'blur(8px)'});
const companionCaption=document.createElement('div'),companionControls=document.createElement('div');Object.assign(companionControls.style,{display:'flex',justifyContent:'center',gap:'5px',flexWrap:'wrap',marginTop:'5px'});
const pauseTour=document.createElement('button'),pauseFocus=document.createElement('button'),exitCompanion=document.createElement('button');exitCompanion.textContent='退出陪伴';
for(const b of [pauseTour,pauseFocus,exitCompanion]){b.type='button';Object.assign(b.style,{padding:'6px 9px',border:'1px solid #ffffff70',borderRadius:'8px',background:'#ffffff15',color:'#fff9e9',cursor:'pointer'});companionControls.append(b);}
companionHUD.append(companionCaption,companionControls);document.body.append(companionHUD);
const companionCSS=document.createElement('style');companionCSS.textContent='body.at-companion .lc-ui,body.at-companion .at-town-overlay{display:none!important}';document.head.append(companionCSS);landmarkLayer.classList.add('at-town-overlay');
function stopCompanion(restore=true):void{
 if(!companionActive)return;companionActive=false;companionAudio.enable(false);companionFocus.reset();music.setAtmosphere(1);document.body.classList.remove('at-companion');companionHUD.hidden=true;
 if(restore){signals.hold(companionOldTime);if(companionOldCamera)view.setCamera(companionOldCamera);}companionOldCamera=null;
}
function beginCompanion():void{
 if(scn?.name!=='animal-town-v4'||view.getEyeCamera()||companionActive)return;
 companionOldTime=signals.holding;companionOldCamera=view.getCamera();setInterior(0);followingCast=false;closeTownSheet();
 companionActive=true;document.body.classList.add('at-companion');companionHUD.hidden=false;
 const mode=companionMode.value as CompanionMode;signals.glideTime(mode==='cycle'?'run':mode);
 companionTour.start(view.getCamera());if(!tourCheckbox.checked)companionTour.pause();
 const minutes=Number(focusMinutes.value);companionFocus.reset();if(minutes)companionFocus.start(minutes,Date.now());
 companionAudio.enable(true);companionAudio.setLevel(companionLevel);if(companionAudible)companionAudio.unlock();
}
function stepCompanion(dt:number):void{
 if(!companionActive)return;if(scn?.name!=='animal-town-v4'||view.getEyeCamera()){stopCompanion(false);return;}
 const pose=companionTour.step(dt);if(pose)view.setCamera(pose);
 const focus=companionFocus.update(Date.now()),night=signals.time.isNight||signals.time.isDusk;
 music.setAtmosphere(night?.45:focus.state==='running'?.65:.85);
 const c=view.getCamera();companionAudio.step(dt,night,Math.hypot(c.target[0]-21,c.target[2]-24)<3,companionAudible);
 const secs=Math.ceil(focus.remaining/1000),clock=String(Math.floor(secs/60)).padStart(2,'0')+':'+String(secs%60).padStart(2,'0');
 const title=focus.state==='done'?'专注完成 · 休息一下':focus.state==='idle'?'安静陪伴':(focus.state==='paused'?'已暂停 · ':'专注中 · ')+clock;
 const caption=title+' · '+(companionTour.paused?'自由观察':companionTour.label);if(companionCaption.textContent!==caption)companionCaption.textContent=caption;
 const a=companionTour.paused?'开启运镜':'暂停运镜',b=focus.state==='paused'?'继续专注':'暂停专注';if(pauseTour.textContent!==a)pauseTour.textContent=a;if(pauseFocus.textContent!==b)pauseFocus.textContent=b;pauseFocus.hidden=focus.state==='idle'||focus.state==='done';
}
startCompanion.addEventListener('click',beginCompanion);
pauseTour.addEventListener('click',()=>{if(companionTour.paused)companionTour.resume(view.getCamera());else companionTour.pause();});
pauseFocus.addEventListener('click',()=>{if(companionFocus.update(Date.now()).state==='paused')companionFocus.resume(Date.now());else companionFocus.pause(Date.now());});
exitCompanion.addEventListener('click',()=>stopCompanion());
canvas.addEventListener('pointerdown',()=>{if(companionActive)companionTour.pause();});
canvas.addEventListener('wheel',()=>{if(companionActive)companionTour.pause();},{passive:true});
window.addEventListener('keydown',e=>{if(companionActive&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();stopCompanion();}},true);
window.addEventListener(SOUND_EVENT,e=>{companionAudible=(e as CustomEvent<boolean>).detail===true;if(companionActive&&companionAudible)companionAudio.unlock();companionSound.textContent=companionAudible?'环境声音与背景音乐随设置播放。':'总声音已关闭，请在设置中开启。';});
window.addEventListener(SOUND_VOLUME_EVENT,e=>{companionLevel=(e as CustomEvent<number>).detail;companionAudio.setLevel(companionLevel);});
document.addEventListener('visibilitychange',()=>{if(companionActive)companionAudio.step(0,true,false,companionAudible);});
companionSound.textContent=companionAudible?'环境声音与背景音乐随设置播放。':'总声音已关闭，请在设置中开启。';
type SheetPage='menu'|'cast'|'rustle'|'lab'|'outdoor'|'studio'|'photo'|'journal'|'companion';
const pages:Record<Exclude<SheetPage,'menu'>,{panel:HTMLElement;body:HTMLElement;label:string}>={cast:{panel:castPanel,body:castBody,label:'小镇居民'},rustle:{panel:rustlePanel,body:rustleBody,label:'Rustle 咖啡馆'},lab:{panel:labPanel,body:labBody,label:'AI 创意实验室'},outdoor:{panel:outdoorPanel,body:outdoorBody,label:'Whizwave'},studio:{panel:studioPanel,body:studioBody,label:'潮玩工坊'},photo:{panel:photoPanel,body:photoBody,label:'Lumi 相册'},journal:{panel:journalPanel,body:journalBody,label:'小镇日记'},companion:{panel:companionPanel,body:companionBody,label:'沉浸陪伴'}};
for(const {panel} of Object.values(pages)){Object.assign(panel.style,{position:'relative',top:'auto',right:'auto',left:'auto',width:'auto',maxWidth:'none',boxShadow:'none',padding:'0',background:'transparent'});content.append(panel);}
for(const h of [castHeader,rustleTitle,labTitle,outdoorTitle,studioTitle,photoTitle])h.style.display='none';
let interiorStyle=0, renderedInterior=0;
const interiorButtons=new Map<number,HTMLButtonElement>();
function setInterior(style:number):void{
 const crowd=crowdOf(view.stage);if(style===7&&crowd?.terraceGuest||crowd?.roofActivities?.busy.includes(style))style=0;if(style===9&&crowd?.drone&&!['ready','charging'].includes(crowd.drone.phase))style=0;
 interiorStyle=style;renderedInterior=style;view.setLandmarkInterior?.(style);crowd?.setInteriorStyle?.(style);
 for(const [id,b] of interiorButtons)b.textContent=id===style?'恢复屋顶':'查看室内 · 隐藏屋顶';
}
for(const [page,style,x,z] of [['rustle',7,19,26],['lab',9,27,20.5],['outdoor',8,27,25.5],['studio',10,24,19.5]] as const){
 const b=document.createElement('button');b.type='button';b.textContent='查看室内 · 隐藏屋顶';
 Object.assign(b.style,{width:'100%',padding:'8px',marginBottom:'8px',border:'1px solid #d8dfd2',borderRadius:'8px',background:'#edf3ea',color:'#345345'});
 b.addEventListener('click',()=>{const next=interiorStyle===style?0:style;setInterior(next);if(next){followingCast=false;view.setCamera({target:[x,1.35,z],zoom:9,pitch:65});closeTownSheet();}});
 const roofButton=document.createElement('button');roofButton.type='button';roofButton.textContent=({7:'二层露台咖啡',9:'无人机起降平台',8:'屋顶户外水疗露台',10:'屋顶潮玩展区'} as Record<number,string>)[style]??'观察天台';
 Object.assign(roofButton.style,{width:'100%',padding:'8px',marginBottom:'8px',border:'1px solid #d8dfd2',borderRadius:'8px',background:'#f7f0e3',color:'#345345'});
 roofButton.addEventListener('click',()=>{setInterior(0);followingCast=false;view.setCamera({target:[x,2.45,z],zoom:9,pitch:62});closeTownSheet();});
 pages[page].body.prepend(roofButton,b);interiorButtons.set(style,b);
}
function showTownSheet(page:SheetPage):void{
 townSheet.hidden=false;townBall.setAttribute('aria-expanded','true');townBall.textContent='×';
 sheetTitle.textContent=page==='menu'?'Animal Town':pages[page].label;sheetBack.hidden=page==='menu';
 menuGrid.style.display=page==='menu'?'grid':'none';content.hidden=page==='menu';
 for(const [id,p] of Object.entries(pages)){p.panel.hidden=id!==page;p.body.hidden=id!==page;}
 if(page==='journal')updateJournal(true);
 townSheet.scrollTop=0;
}
function closeTownSheet():void{townSheet.hidden=true;townBall.textContent='✦';townBall.setAttribute('aria-expanded','false');}
function menuButton(label:string,action:()=>void):HTMLButtonElement{
 const b=document.createElement('button');b.type='button';b.textContent=label;Object.assign(b.style,{border:'1px solid #d8dfd2',borderRadius:'10px',background:'#f4f6ee',color:'#345345',padding:'10px 5px',font:'600 12px system-ui',cursor:'pointer',minHeight:'42px'});b.addEventListener('click',action);menuGrid.append(b);return b;
}
menuButton('👥 居民',()=>{showTownSheet('cast');if(!selectedCast)selectCast(CORE_CAST[0]!,false);});
menuButton('⛰ 山坡',()=>{followingCast=false;setInterior(0);view.setCamera({target:[20,1.8,13.5],yaw:25,pitch:45,zoom:6});closeTownSheet();});
menuButton('⚓ 生活码头',()=>{followingCast=false;setInterior(0);view.setCamera({target:[31,1,27.5],yaw:25,pitch:40,zoom:7});closeTownSheet();});
menuButton('☕ 咖啡馆',()=>{openVenue('Rustle');view.setCamera({target:[19.4,1.5,25.8],zoom:8.5,pitch:35});});
menuButton('🤖 AI 实验室',()=>{openVenue('AI Creative Lab');view.setCamera({target:[27,1.5,21.2],zoom:8.5,pitch:35});});
menuButton('🌿 户外生活',()=>{openVenue('WHIZWAVE');view.setCamera({target:[27,1.5,26],zoom:8.5,pitch:35});});
menuButton('🧸 潮玩工坊',()=>{openVenue('Studio');view.setCamera({target:[24,1.5,20.1],zoom:8.5,pitch:35});});
menuButton('📷 小镇相册',()=>showTownSheet('photo'));
menuButton('📖 小镇日记',()=>showTownSheet('journal'));
menuButton('保存小镇进度',()=>{const ok=saveAnimalNow();ui?.feedback.toast(ok?'小镇进度已保存。':'暂时无法保存，请稍后重试。');closeTownSheet();});
menuButton('🌿 沉浸陪伴',()=>showTownSheet('companion'));
const versionNote=document.createElement('small');versionNote.textContent='Animal Town · V5.5 Living Economy (dev)';versionNote.style.gridColumn='1 / -1';versionNote.style.color='#718578';menuGrid.append(versionNote);
const labelsButton=menuButton(landmarksOn?'隐藏地图标识':'显示地图标识',()=>{landmarksOn=!landmarksOn;labelsButton.textContent=landmarksOn?'隐藏地图标识':'显示地图标识';closeTownSheet();});
menuButton('🌙 夜景观察',()=>{setInterior(0);followingCast=false;signals.glideTime('night');view.setCamera(scenarioCamera??homeCamera());closeTownSheet();});
menuButton('🌇 黄昏观察',()=>{setInterior(0);followingCast=false;signals.glideTime('dusk');closeTownSheet();});
menuButton('☀ 恢复昼夜循环',()=>{signals.hold('run');closeTownSheet();});
menuButton('全景观察',()=>{setInterior(0);followingCast=false;view.setCamera(scenarioCamera??homeCamera());closeTownSheet();});
const civicSelect=document.createElement('select');civicSelect.setAttribute('aria-label','观察公共建筑与住宅');civicSelect.style.gridColumn='1 / -1';
const civicPlaceholder=document.createElement('option');civicPlaceholder.value='0';civicPlaceholder.textContent='观察住宅 / 公共建筑室内…';civicSelect.append(civicPlaceholder);
for(const s of CIVIC_SITES){const o=document.createElement('option');o.value=String(s.id);o.textContent=s.name;civicSelect.append(o);}
civicSelect.addEventListener('change',()=>{const s=civicById(Number(civicSelect.value));if(!s)return;followingCast=false;setInterior(s.id);view.setCamera({target:[s.x+s.w/2,1.1,s.z+s.d/2+(s.kind==='home'?.56:0)],pitch:70,zoom:s.kind==='home'?7:9});civicSelect.value='0';closeTownSheet();});
menuGrid.append(civicSelect);
menuButton('恢复建筑屋顶',()=>{followingCast=false;setInterior(0);closeTownSheet();});
menuButton('设置 / 编辑',()=>{setInterior(0);ui?.el.dispatchEvent(new Event('animal-town:tools'));closeTownSheet();});
for(const b of [sheetBack,sheetClose])Object.assign(b.style,{background:'transparent',border:'0',color:'#345345',font:'600 16px system-ui',padding:'5px',cursor:'pointer'});
sheetBack.addEventListener('click',()=>showTownSheet('menu'));sheetClose.addEventListener('click',closeTownSheet);
townBall.addEventListener('click',()=>{if(townSheet.hidden)showTownSheet('menu');else closeTownSheet();});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!townSheet.hidden)closeTownSheet();});
sheetHeader.append(sheetBack,sheetTitle,sheetClose);townSheet.append(sheetHeader,menuGrid,content);landmarkLayer.append(townSheet,townBall);
function openVenue(name:string):void{
 const page=({'Rustle':'rustle','AI Creative Lab':'lab','WHIZWAVE':'outdoor','Studio':'studio'} as Record<string,SheetPage>)[name];
 if(page){followingCast=false;showTownSheet(page);}
}
let outdoorText='';
function updateOutdoor():void{
 const o=crowdOf(view.stage)?.outdoor;if(!o)return;
 const roof=crowdOf(view.stage)?.roofActivities;
 const ledger=crowdOf(view.stage)?.collaboration;
 const text=o.phase+'\n装备套装 '+o.prepared+' · 露营 '+o.outings+' 次 · 篮球 '+o.sports+' 次 · 羽毛球 '+o.badminton+' 次'+(ledger?'\n租赁收入 '+ledger.services.rentalRevenue+' 币 · 预留 '+ledger.rentalEscrow+' 币':'')+(o.guest?'\nKiki & '+o.guest+' · 已到 '+o.arrived+'/2':'')+(roof?'\n天台休闲 '+roof.relax+' 次'+(roof.busy.includes(8)?' · 使用中':''):'');
 if(text!==outdoorText){outdoorText=text;outdoorStatus.textContent=text;}
 outdoorProgress.value=Math.min(1,Math.max(0,o.progress));outdoorInvite.disabled=!o.open||!!o.guest;outdoorSport.disabled=outdoorInvite.disabled;outdoorBadminton.disabled=outdoorInvite.disabled;outdoorCoffee.disabled=!!o.guest;outdoorCancel.disabled=!o.guest;outdoorGuest.disabled=!!o.guest;
}
let studioText='';
function updateStudio():void{
 const s=crowdOf(view.stage)?.studio;if(!s)return;
 const roof=crowdOf(view.stage)?.roofActivities;
 const t=(roof?'天台展览 '+roof.exhibits+' 次'+(roof.last?' · '+TOYS[roof.last].name:'')+(roof.pending?'\n待布展 '+roof.pending+' 件':'')+'\n':'')+s.phase+(s.order?'\n'+TOYS[s.order].name:'')+'\n等候委托 '+s.queued+'/3 · 完成 '+s.completed+'\n'+Object.entries(s.counts).map(([id,n])=>TOYS[id as Toy].name+' × '+n).join('\n');
 if(t!==studioText){studioText=t;studioStatus.textContent=t;}
 studioProgress.value=s.progress;studioProgress.hidden=!s.order;studioOrder.disabled=!s.open||s.queued>=3;
}
function render(): void {
  const crowd=crowdOf(view.stage);
  const followed=followingCast&&selectedCast&&!view.getEyeCamera()?crowd?.people.find(p=>coreProfileOf(p)===selectedCast&&!p.inCloud):undefined;
  const blocked=[...(crowd?.roofActivities?.busy??[])];if(crowd?.terraceGuest)blocked.push(7);if(crowd?.drone&&!['ready','charging'].includes(crowd.drone.phase))blocked.push(9);
  const door=followed?.mode==='home'?crowd?.nav?.doors.find(d=>d.structure===followed.home):followed?.mode==='visit'?followed.inside:null;
  const civic=door?civicAt(keyX(door.cell),keyZ(door.cell)):undefined;
  const auto=civic?.id??(followed?.visible?followCutaway(followed,blocked):0);
  if(civic&&auto&&!interiorStyle&&renderedInterior!==auto)view.setCamera({target:[civic.x+civic.w/2,1.1,civic.z+civic.d/2+(civic.kind==='home'?.56:0)],pitch:70});
  if(followed?.visible&&!auto&&!interiorStyle&&renderedInterior>=11)view.setCamera({pitch:35});
  const effective=interiorStyle||auto;if(renderedInterior!==effective){renderedInterior=effective;view.setLandmarkInterior?.(effective);}
  if(crowd&&crowd.interiorStyle!==effective)crowd.setInteriorStyle?.(effective);
  for(const [style,button] of interiorButtons){button.disabled=!!crowd?.roofActivities?.busy.includes(style)||style===7&&!!crowd?.terraceGuest||style===9&&!!crowd?.drone&&!['ready','charging'].includes(crowd.drone.phase);button.title=button.disabled?'屋顶正在使用，活动结束后可以观察室内。':'';}
  updateStudio();
  updateOutdoor();
  updateLab();
  updateRustle();
  updateCastPanel();
  if(!townSheet.hidden&&!journalPanel.hidden)updateJournal();
  captureAlbum();
  view.render(signals);
  updatePhotoAlbum();
  updateLandmarks();
  updateCastLabels();
}

ui = createInterface({
  view,
  game,
  observe(x,y,pick){
    if(companionActive||scn?.name!=='animal-town-v4')return;
    let best:CoreProfile|undefined,score=26;
    for(const p of crowdOf(view.stage)?.people??[]){
      const profile=coreProfileOf(p);if(!profile||!p.visible||p.inCloud||p.fade<.4)continue;
      const [sx,sy]=view.worldToScreen([p.x+(p.drawX??0),p.y+p.lift+profile.height*.55,p.z+(p.drawZ??0)]);
      const d=Math.hypot(sx-x,sy-y);if(d<score){best=profile;score=d;}
    }
    if(best){selectCast(best,false);return;}
    if(pick?.hit==='block'){
      const site=landmarkSites.find(s=>Math.abs(s.x-pick.point[0])<=1.1&&Math.abs(s.z-pick.point[2])<=1.1);
      if(site){followingCast=false;view.setCamera({target:[site.x,1.5,site.z],zoom:Math.max(7,view.getCamera().zoom),pitch:29});openVenue(site.name);return;}
    }
    closeTownSheet();
  },
  language: {
    current: currentLang,
    // The town is saved, the choice remembered, and the page opened again in the new language (the
    // interface is built once, in one language). A ?lang= in the address would win, so it goes.
    choose(lang: Lang) {
      try {
        storage()?.setItem(LANG_KEY, lang);
      } catch {
        // not remembered: this page still changes
      }
      autosave.flush();
      const url = new URL(location.href);
      url.searchParams.set('lang', lang);
      if (storage()?.getItem(LANG_KEY) === lang) url.searchParams.delete('lang');
      // The same address with a #town in it would only move to the anchor: reload it.
      if (url.toString() === location.href) location.reload();
      else location.replace(url.toString());
    },
  },
  stats: {
    get on() {
      return statsOn;
    },
    set(on) {
      statsOn = on;
      statsStrip?.hide(!on);
      try {
        storage()?.setItem(STATS_KEY, on ? 'on' : 'off');
      } catch {
        // No storage: the choice lasts until the page closes.
      }
    },
  },
  time: {
    get holding() {
      return signals.holding;
    },
    hold: (mode) => signals.hold(mode),
    get phase() {
      return signals.time.phase;
    },
    glide: (mode) => signals.glideTime(mode),
    scrub: (phase) => signals.scrubTime(phase),
  },
  seasons: {
    get seasonHolding() {
      return signals.seasonHolding;
    },
    holdSeason: (mode) => signals.holdSeason(mode),
    get year() {
      return signals.season.year;
    },
    glideSeason: (mode) => signals.glideSeason(mode),
    scrubYear: (year) => signals.scrubYear(year),
    get weatherHolding() {
      return signals.weatherHolding;
    },
    holdWeather: (mode) => signals.holdWeather(mode),
  },
  renderNow: render,
  homeCamera,
  newIsland(seed) {
    leaving();
    keeper.detach();
    leaveSpecialTown();
    // A seed found for a kind of island (src/terrain/kinds.ts) was found on the newest generator.
    open(seed === undefined ? freshIsland(newSeed()) : freshIsland(seed, NEW_ISLAND_GEN));
  },
  openTown(world) {
    leaving();
    keeper.detach();
    leaveSpecialTown();
    open(townOf(world));
    autosave.schedule();
    ui?.feedback.toast(t('Town opened. It is in My towns now too.'));
  },
  growing(name, regrow) {
    // Grown over a town built by hand: that town stays as it was in My towns, and this is a new one.
    if (!regrow && autosave.enabled && game.world !== grownWorld && isTown(game.world)) {
      leaving();
      keeper.detach();
    }
    keeper.suggestName(name);
  },
  grown() {
    grownWorld = game.world;
  },
  towns: {
    async list() {
      leaving();
      const towns = await keeper.list();
      return { towns, current: autosave.enabled ? keeper.current : null };
    },
    open(id) {
      leaving();
      const result = keeper.open(id);
      if (!result.ok) return result.reason;
      leaveSpecialTown();
      open(townOf(result.world));
      return null;
    },
    rename: (id, name) => keeper.rename(id, name),
    remove: (id) => keeper.remove(id),
    download(id) {
      void keeper.list().then((all) => {
        const town = all.find((t) => t.id === id);
        if (town) download(new Blob([town.code], { type: 'text/plain' }), fileName(town.name));
      });
    },
  },
});
if (keeper.savedUnreadable) ui.feedback.toast(t('Your last town could not be opened by this version of Little City. It is kept safe in My towns.'));

// ── analytics (src/app/analytics.ts) ─────────────────────────────────────
const gpu = view.gpu?.() ?? '';
startAnalytics({ scenario: scn !== undefined, gpu });
track('town_opened', { how: shared?.ok ? (visiting ? 'shared_visiting' : 'shared') : saved ? 'saved' : 'new' });
townShown(game.shape, false);

// ── share links ──────────────────────────────────────────────────────────
if (shared && !shared.ok) {
  // A broken link: say so plainly and leave the player's own town as it is (plan Review Focus 2).
  ui.feedback.toast(shared.reason);
  history.replaceState(null, '', location.pathname + location.search);
} else if (shared?.ok && visiting) {
  ui.feedback.banner(t('This is a town someone shared with you.'), [
    {
      label: t('Keep it as mine'),
      primary: true,
      run() {
        track('shared_town_kept');
        keeper.detach();
        leaveSpecialTown();
        autosave.schedule();
      },
    },
    {
      label: t('Back to my town'),
      run() {
        track('shared_town_left');
        leaveSpecialTown();
        const mine = loadTown(storage());
        keeper.current = mine ? storage()?.getItem(ID_KEY) || null : null;
        open(mine ? townOf(mine) : freshIsland(newSeed()));
      },
    },
  ]);
} else if (shared?.ok) {
  // Nobody's town is at stake: the copy simply becomes the player's town.
  leaveSpecialTown();
  autosave.schedule();
}

window.addEventListener('pagehide', () => {saveAnimalNow();autosave.flush();});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {saveAnimalNow();leaving();}
});

// ── how sharp ────────────────────────────────────────────────────────────
const qualityParam = params.get('quality');
const levelCount = view.quality?.().levels.length ?? 1;
const automated = (navigator as { webdriver?: boolean }).webdriver === true;
if (qualityParam !== null && qualityParam !== 'auto') view.setQuality?.(Number(qualityParam) | 0);
const governed = levelCount > 1 && (qualityParam === 'auto' || (qualityParam === null && !automated));
// Where it starts: a big screen that would be drawn at four times its pixels starts a step down
// (startLevel), a device that says it is a weak one lower (deviceLevel), and a browser that has been
// here before where it ended up last time (the governor tries a step up when frames are fast).
// ('lc:quality' remembered levels that a frame-rate cap or a passing stall had sent a device to: not read any more.)
const QUALITY_KEY = 'lc:quality.2';
const qualities = view.quality?.().levels ?? [];
/** Levels differ by screen: a level is remembered for this many of them at this pixel ratio. */
const qualityScreen = `${levelCount}@${window.devicePixelRatio}`;
function rememberedLevel(): number {
  const [screen, level] = (storage()?.getItem(QUALITY_KEY) ?? '').split(':');
  return screen === qualityScreen ? Number(level) | 0 : 0;
}
const firstLevel = governed
  ? Math.max(
      startLevel(qualities, canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight),
      deviceLevel(qualities, { gpu, memory: (navigator as { deviceMemory?: number }).deviceMemory }),
      rememberedLevel(),
    )
  : 0;
if (firstLevel > 0) view.setQuality?.(firstLevel);
if (qualities[firstLevel]?.rough) slowDevice();
const governor = governed ? createGovernor(levelCount, firstLevel, (i) => qualities[i]?.rough === true) : null;
let lastPose = '';

// ── the frame loop ───────────────────────────────────────────────────────
let last = performance.now();
function frame(now: number): void {
  const real = Math.min(0.1, Math.max(0, (now - last) / 1000));
  frameDrawn(now - last, governor?.level ?? 0);
  if (governor) {
    // A change of sharpness waits for the picture to be moving, where it does not show.
    const c = view.getCamera();
    const pose = `${c.yaw}|${c.pitch}|${c.zoom}|${c.target.join(',')}`;
    const moving = pose !== lastPose || (ui?.fly.active ?? false);
    lastPose = pose;
    const next = governor.frame(now - last, moving, busyFrames > 0, townWork);
    if (next !== null) {
      view.setQuality?.(next);
      if (qualities[next]?.rough) slowDevice();
      try {
        storage()?.setItem(QUALITY_KEY, `${qualityScreen}:${next}`);
      } catch {
        // Storage full or refused: it finds its level again next time.
      }
    }
  }
  townWork = 0;
  if (busyFrames > 0) busyFrames--;
  const dt = signals.advance((now - last) / 1000);
  last = now;
  // On a slow device the dressing waits for the piece to be drawn first, and takes only a share of the time;
  // and while a town grows it follows a few times a second, not after every piece.
  const dressFrom = performance.now();
  const ready = pace.due(dressFrom) && dressDue(now, lastDressed, (ui?.growth.active ?? false) || mischief.busy) ? game.poll() : null;
  if (ready) {
    lastDressed = now;
    busyFrames = BUSY_FRAMES;
    view.setDressing(ready.dressing);
    life.sync(ready);
    view.drawSeen?.();
    ui?.dressed(ready.dressing);
    const t = performance.now();
    pace.done(t, t - dressFrom);
    townWork += t - dressFrom;
    // The ghost's shaders are linked once, while idle, not on the first hover over the town.
    if (!ghostQueued) {
      ghostQueued = true;
      const prepare = (): void => view.prepareGhost?.();
      const idle = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (idle) idle(prepare, { timeout: 4000 });
      else setTimeout(prepare, 1500);
    }
  }
  // Fly mode moves the eye on real time (it carries on when the town's clock is held).
  ui?.fly.frame(real);
  // Flames turn to whichever eye draws: fly mode's while flying (its pitch is above the horizon, the
  // orbit camera's below it).
  const eye = view.getEyeCamera();
  const cam = view.getCamera();
  mischief.camera = eye ? { yaw: eye.yaw, pitch: -eye.pitch } : { yaw: cam.yaw, pitch: cam.pitch };
  // A frame that dressed the town makes no mischief edit (the two heavy jobs do not share a frame).
  mischief.holdEdits = ready !== null;
  life.update(dt);
  stepCompanion(real);
  mischief.flush();
  mischief.holdEdits = false;
  ui?.beforeRender();
  // A frame that rebuilds what mischief left waiting says nothing of how fast the page draws either.
  if (view.pending() > 0) busyFrames = Math.max(busyFrames, 1);
  render();
  checkpointElapsed+=real;if(checkpointElapsed>=15){checkpointElapsed=0;saveAnimalNow();}
  // The loading drawing goes when the dressed town is on screen (on Windows the view may still be waiting for its shaders).
  if (ready) loaderDue = true;
  if (loaderDue && view.started?.() !== false) {
    loaderDue = false;
    dismissLoader();
  }
  ui?.frame();
  // L57, L63: a note when a wedding, a beach day or another scene is on (one at a time, now and then).
  if (ui) (note ??= sceneNote(ui)).update(view.stage);
  // The strip at the top right: how many live here, how happy they are, something silly.
  if (ui) {
    const v = statsWatch.update(view.stage, performance.now());
    // (Watched while hidden too: the town's mood goes on, and what has happened is there when it is shown.)
    if (v && statsOn) (statsStrip ??= createStatsStrip(ui.el)).show(v);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

declare global {
  interface Window {
    __lc?: unknown;
  }
}
window.__lc = {
  view,
  get signals() {
    return signals;
  },
  /** Applies an edit if it is legal; returns whether it was. */
  edit: (e: Edit): boolean => game.edit(e).ok,
  world: (): World => game.world,
  terrain: (): Terrain => game.terrain,
  shape: (): ShapePlan => game.shape,
  game,
  ui,
  autosave,
  keeper,
  mischief,
  /** The raid (src/life/raid): `raids.summon({ at, kind })`, `raids.current`. */
  raids: raidsOf(view.stage),
  music,
  /** How sharp the page is drawn: the level in use and the levels (src/render/quality.ts). */
  quality: () => view.quality?.() ?? null,
};
