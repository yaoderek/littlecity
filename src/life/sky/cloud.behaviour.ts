// L31: Multi-layer hand-drawn clouds with full lifecycle (fade-in -> horizontal drift + lateral wander
// -> fade-out -> respawn) and dynamic add/delete driven by cloudDeck.

import { SIZE_X, SIZE_Z } from '@/core/grid';
import { compose, scaling, translation } from '@/core/mat4';
import { defineBehaviour } from '../api';
import { cloudDeck, type CloudLayer } from './cloud-shapes';

/** Half-span of a cloud's crossing across the island sky (world units from centre). */
export const CLOUD_SPAN = 40;
/** Maximum lateral spread across the island corridor (world units from centre). */
export const CLOUD_LATERAL = 25;

interface LayerSpec {
  readonly yMin: number;
  readonly yMax: number;
  readonly wMin: number;
  readonly wMax: number;
  readonly hMin: number;
  readonly hMax: number;
  readonly speedMul: number;
  readonly opacityMul: number;
  readonly wanderAmp: number;
}

/** Three distinct depth layers: 0 = low fluffy deck, 1 = mid deck, 2 = high airy cirrus deck. */
export const CLOUD_LAYERS: readonly [LayerSpec, LayerSpec, LayerSpec] = [
  { yMin: 7.4, yMax: 8.6, wMin: 5.8, wMax: 7.6, hMin: 3.8, hMax: 5.0, speedMul: 0.78, opacityMul: 0.94, wanderAmp: 2.2 },
  { yMin: 9.8, yMax: 11.4, wMin: 5.4, wMax: 7.4, hMin: 3.4, hMax: 4.6, speedMul: 1.12, opacityMul: 0.86, wanderAmp: 3.1 },
  { yMin: 12.2, yMax: 14.2, wMin: 6.2, wMax: 8.6, hMin: 3.0, hMax: 4.1, speedMul: 1.52, opacityMul: 0.72, wanderAmp: 4.2 },
];

interface State {
  slot: number;
  layer: CloudLayer;
  seed: number;
  cycle: number;
  /** Progress along the wind axis: 0 = upwind spawn edge, 1 = downwind dissolve edge. */
  progress: number;
  /** Base lateral offset across the wind corridor. */
  lateral: number;
  /** Smoothed altitude (eases when the user switches a cloud's layer). */
  y: number;
  targetY: number;
  width: number;
  height: number;
  /** Independent slight heading offset so clouds never march in rigid parallel rails. */
  headingOffset: number;
  /** Random wandering phase & speed. */
  wanderPhase: number;
  wanderRate: number;
  /** Age in seconds for smooth breathing and lateral meandering. */
  age: number;
  /** Soft alpha multiplier for dynamic add/delete (0 = hidden, 1 = active). */
  presence: number;
  /** Last known smooth wind heading (radians). */
  windAngle: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mixHash(seed: number, cycle: number, salt: number): number {
  let h = (Math.imul(Math.floor(seed * 1e6) | 0, 0x27d4eb2d) ^ Math.imul(cycle + 1, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function rollCycle(state: State, startProgress: number): void {
  const spec = CLOUD_LAYERS[state.layer];
  const r1 = mixHash(state.seed, state.cycle, 1);
  const r2 = mixHash(state.seed, state.cycle, 2);
  const r3 = mixHash(state.seed, state.cycle, 3);
  const r4 = mixHash(state.seed, state.cycle, 4);
  const r5 = mixHash(state.seed, state.cycle, 5);
  const r6 = mixHash(state.seed, state.cycle, 6);
  state.progress = startProgress;
  state.lateral = (r1 * 2 - 1) * CLOUD_LATERAL;
  state.targetY = spec.yMin + (spec.yMax - spec.yMin) * r2;
  state.width = spec.wMin + (spec.wMax - spec.wMin) * r3;
  state.height = spec.hMin + (spec.hMax - spec.hMin) * r4;
  state.headingOffset = (r5 - 0.5) * 0.34;
  state.wanderPhase = r6 * Math.PI * 2;
  state.wanderRate = 0.14 + 0.16 * mixHash(state.seed, state.cycle, 7);
}

/** Packs layer (0..2) and 1-based slot (1..24) into params.z for the cloud shader. */
export function packCloudSlotParam(slot: number, layer: CloudLayer): number {
  return layer * 100 + (slot + 1);
}

export default defineBehaviour({
  actor: 'cloud',
  create(item, ctx): State {
    const slot = item.params?.index ?? 0;
    const seed = ctx.rand('shape');
    const entry = cloudDeck.bySlot(slot);
    const layer: CloudLayer = entry?.layer ?? ((slot % 3) as CloudLayer);
    // Distribute initial clouds across different phases of their crossing so the sky starts alive.
    const initialProgress = (slot * 0.61803398875 + ctx.rand('prog') * 0.25) % 0.84 + 0.08;
    const state: State = {
      slot,
      layer,
      seed,
      cycle: 0,
      progress: initialProgress,
      lateral: 0,
      y: CLOUD_LAYERS[layer].yMin,
      targetY: CLOUD_LAYERS[layer].yMin,
      width: 12,
      height: 6.5,
      headingOffset: 0,
      wanderPhase: 0,
      wanderRate: 0.2,
      age: ctx.rand('age') * 20,
      presence: entry ? 1 : 0,
      windAngle: 0.45,
    };
    rollCycle(state, initialProgress);
    state.y = state.targetY;
    ctx.instance.setVisible(Boolean(entry));
    ctx.instance.setParams(0, seed, packCloudSlotParam(slot, layer), 0);
    return state;
  },
  update(state, dt, signals, ctx) {
    const entry = cloudDeck.bySlot(state.slot);
    const active = Boolean(entry);

    if (entry) {
      if (cloudDeck.takeFresh(state.slot)) {
        // Newly added cloud appears near the upwind side of the island and softly fades in.
        state.layer = entry.layer;
        state.cycle++;
        rollCycle(state, 0.24 + mixHash(state.seed, state.cycle, 9) * 0.22);
        state.y = state.targetY;
        state.presence = 0;
      } else if (entry.layer !== state.layer) {
        state.layer = entry.layer;
        const spec = CLOUD_LAYERS[state.layer];
        const r = mixHash(state.seed, state.cycle, 2);
        state.targetY = spec.yMin + (spec.yMax - spec.yMin) * r;
        state.width = spec.wMin + (spec.wMax - spec.wMin) * mixHash(state.seed, state.cycle, 3);
        state.height = spec.hMin + (spec.hMax - spec.hMin) * mixHash(state.seed, state.cycle, 4);
      }
    }

    // Smooth presence fade-in on add (1.4s) and fade-out on delete (0.9s).
    if (active) {
      state.presence = Math.min(1, state.presence + dt / 1.4);
    } else {
      state.presence = Math.max(0, state.presence - dt / 0.9);
      if (state.presence <= 0.001) {
        ctx.instance.setVisible(false);
        return;
      }
    }
    ctx.instance.setVisible(true);

    const spec = CLOUD_LAYERS[state.layer];
    const wind = signals.wind(SIZE_X / 2, SIZE_Z / 2);
    const targetAngle = Math.atan2(wind.dirZ, wind.dirX);
    let deltaAngle = targetAngle - state.windAngle;
    while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
    while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
    state.windAngle += deltaAngle * Math.min(1, dt * 0.25);

    state.age += dt;
    state.y += (state.targetY - state.y) * Math.min(1, dt * 1.8);

    // Advance along the crossing corridor; respawn cleanly at the upwind edge when dissolved.
    const speedUnitsPerSec = (0.72 + 0.95 * wind.strength) * spec.speedMul;
    state.progress += (dt * speedUnitsPerSec) / (CLOUD_SPAN * 2);
    if (state.progress >= 1) {
      state.cycle++;
      rollCycle(state, 0);
      state.y = state.targetY;
    }

    // Lifecycle alpha & gentle scale breathing: fade-in on birth, cruise, dissolve & expand on exit.
    const fadeIn = smoothstep(0.0, 0.16, state.progress);
    const fadeOut = 1 - smoothstep(0.82, 1.0, state.progress);
    const lifeAlpha = fadeIn * fadeOut;
    const birthScale = 0.88 + 0.12 * fadeIn + 0.06 * (1 - fadeOut);

    const heading = state.windAngle + state.headingOffset;
    const dx = Math.cos(heading), dz = Math.sin(heading);
    const px = -dz, pz = dx;

    const along = (state.progress * 2 - 1) * CLOUD_SPAN;
    const wander =
      Math.sin(state.age * state.wanderRate + state.wanderPhase) * spec.wanderAmp +
      Math.cos(state.age * state.wanderRate * 0.57 + state.wanderPhase * 1.7) * (spec.wanderAmp * 0.45);
    const lateral = state.lateral + wander;

    const x = SIZE_X / 2 + dx * along + px * lateral;
    const z = SIZE_Z / 2 + dz * along + pz * lateral;

    const breath = Math.sin(state.age * 0.21 + state.seed * Math.PI * 2);
    const y = state.y + breath * 0.22;
    const w = state.width * birthScale * (1 + breath * 0.045);
    const h = state.height * birthScale * (1 - breath * 0.025);
    const opacity = lifeAlpha * state.presence * spec.opacityMul * (0.86 + 0.14 * signals.time.light);

    ctx.instance.setMatrix(compose(translation(x, y, z), scaling(w, h, 1)));
    ctx.instance.setParams(opacity, state.seed, packCloudSlotParam(state.slot, state.layer), 0);
  },
});
