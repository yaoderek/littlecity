// L31 layered clouds (lifecycle, drift, add/delete, casual freehand normalization) and L30 the balloon.

import { beforeEach, describe, expect, test } from 'vitest';
import { positionOf } from '@/core/mat4';
import { resolveScenario } from '@/scenario';
import scn from '../../../scenarios/rules/L31.sky.scenario';
import { createLife } from '../runtime';
import { createSignals } from '../signals';
import { recordingStage, step } from '../testing/stage';
import balloon, { BALLOON_CROSSING, BALLOON_EVERY } from './balloon.behaviour';
import cloud, { CLOUD_LAYERS } from './cloud.behaviour';
import { cloudDeck, CLOUD_COUNT, MAX_CLOUDS, normalizeFreehandOutline } from './cloud-shapes';

function live() {
  const town = resolveScenario(scn);
  const rec = recordingStage(town);
  const signals = createSignals(scn.seed);
  const life = createLife(rec.stage, signals, { behaviours: [cloud, balloon], systems: [] });
  life.sync(town);
  signals.hold('day');
  return { town, rec, signals, life };
}

beforeEach(() => {
  cloudDeck.reset();
});

describe('layered clouds (L31)', () => {
  test('emits full pool, shows default layered clouds drifting across sky with lateral wander and lifecycle', () => {
    const { town, rec, signals, life } = live();
    const actors = town.dressing.actors.filter((a) => a.type === 'cloud');
    expect(actors).toHaveLength(MAX_CLOUDS);

    step(life, signals, 0.2);
    const active = actors.filter((a) => rec.of(a.id).visible);
    expect(active).toHaveLength(CLOUD_COUNT);

    // Three altitude layers are represented cleanly (low < mid < high).
    const heightsByLayer = new Map<number, number[]>();
    for (const a of active) {
      const layer = Math.floor(rec.of(a.id).params[2]! / 100);
      const y = positionOf(rec.of(a.id).matrix)[1];
      heightsByLayer.set(layer, [...(heightsByLayer.get(layer) ?? []), y]);
    }
    expect(heightsByLayer.get(0)!.every((y) => y < CLOUD_LAYERS[1].yMin)).toBe(true);
    expect(heightsByLayer.get(2)!.every((y) => y > CLOUD_LAYERS[1].yMax)).toBe(true);

    // Over time, clouds travel across the corridor (horizontal drift + wandering) and stay alive via respawn.
    const before = active.map((a) => positionOf(rec.of(a.id).matrix));
    step(life, signals, 8, 20);
    active.forEach((a, i) => {
      const [x, , z] = positionOf(rec.of(a.id).matrix);
      expect(Math.hypot(x - before[i]![0], z - before[i]![2])).toBeGreaterThan(2);
    });

    // Long run: clouds cycle through dissolve and respawn without drifting to infinity.
    for (let k = 0; k < 40; k++) {
      step(life, signals, 5, 5);
      for (const a of active) {
        const [x, , z] = positionOf(rec.of(a.id).matrix);
        expect(Math.hypot(x - 24, z - 24)).toBeLessThan(80);
      }
    }
  });

  test('supports dynamically adding many clouds, switching layers, and deleting clouds with fade-out', () => {
    const { town, rec, signals, life } = live();
    const actors = town.dressing.actors.filter((a) => a.type === 'cloud');

    step(life, signals, 0.2);
    expect(actors.filter((a) => rec.of(a.id).visible)).toHaveLength(CLOUD_COUNT);

    const added1 = cloudDeck.add(2);
    const added2 = cloudDeck.add(0);
    expect(added1).not.toBeNull();
    expect(added2).not.toBeNull();
    expect(cloudDeck.list()).toHaveLength(CLOUD_COUNT + 2);

    step(life, signals, 2, 10);
    expect(actors.filter((a) => rec.of(a.id).visible)).toHaveLength(CLOUD_COUNT + 2);

    // Deleting a cloud fades it out and hides its instance cleanly.
    expect(cloudDeck.remove(added1!.id)).toBe(true);
    step(life, signals, 2, 10);
    expect(actors.filter((a) => rec.of(a.id).visible)).toHaveLength(CLOUD_COUNT + 1);
  });

  test('normalizes casual freehand strokes (open lines, small doodles, wavy arcs) into safe cloud bounds', () => {
    // Open 2-point stroke in a corner still normalizes cleanly.
    const line = normalizeFreehandOutline([
      [0.08, 0.1],
      [0.2, 0.14],
    ]);
    expect(line).not.toBeNull();
    expect(line!).toHaveLength(2);
    for (const [x, y] of line!) {
      expect(x).toBeGreaterThanOrEqual(0.16);
      expect(x).toBeLessThanOrEqual(0.84);
      expect(y).toBeGreaterThanOrEqual(0.16);
      expect(y).toBeLessThanOrEqual(0.84);
    }

    // Open wavy arc is accepted without requiring closure.
    const wave = normalizeFreehandOutline([
      [0.2, 0.5],
      [0.4, 0.6],
      [0.6, 0.45],
      [0.8, 0.55],
    ]);
    expect(wave).not.toBeNull();
    expect(wave!.length).toBe(4);
  });
});

describe('the far balloon (L30)', () => {
  test('hidden most of the time; now and then it crosses, far off the map, and is gone again', () => {
    const { town, rec, signals, life } = live();
    const b = town.dressing.actors.find((a) => a.type === 'balloon')!;
    let shown = 0, frames = 0;
    for (let t = 0; t < BALLOON_EVERY * 2.5; t += 1) {
      step(life, signals, 1, 5);
      frames++;
      const r = rec.of(b.id);
      if (!r.visible) continue;
      shown++;
      const [x, y, z] = positionOf(r.matrix);
      expect(x < 0 || z < 0).toBe(true);
      expect(y).toBeGreaterThan(2.5);
    }
    expect(shown).toBeGreaterThan(BALLOON_CROSSING * 0.8);
    expect(shown).toBeLessThan(frames * 0.6);
  });
});
