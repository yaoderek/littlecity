// L31 · tier 3 · Layered clouds, and L30 · tier 3 · the far balloon (town-wide).
// Emits a pool of up to MAX_CLOUDS cloud slots (active slots are controlled by the
// cloud deck, supporting dynamic add/delete and multi-layer drift lifecycles).

import { key } from '@/core/grid';
import { hash } from '@/core/rand';
import { defineRule } from '@/resolve/engine/api';

/** Maximum simultaneous clouds (slots 0 .. MAX_CLOUDS - 1). */
export const MAX_CLOUDS = 24;
/** Initial active clouds when starting a fresh sky. */
export const CLOUD_COUNT = 6;
export const CLOUDS = CLOUD_COUNT;

export default defineRule<{ kind: 'cloud' | 'balloon'; index: number }>({
  id: 'L31.sky',
  part: 'life',
  tier: 3,
  priority: 690,
  townWide: true,
  about: 'Reads: nothing. Emits: layered cloud pool slots and one far balloon.',
  find() {
    type Sky = { anchor: number; key: string; data: { kind: 'cloud' | 'balloon'; index: number } };
    const out: Sky[] = Array.from({ length: MAX_CLOUDS }, (_, index) => ({
      anchor: key(0, 0, 0),
      key: `c${index}`,
      data: { kind: 'cloud', index },
    }));
    out.push({ anchor: key(0, 0, 0), key: 'balloon', data: { kind: 'balloon', index: 0 } });
    return out;
  },
  apply(c, out, ctx) {
    const look = hash(ctx.seed, 'L31', c.data.kind, c.data.index) % 8;
    if (c.data.kind === 'cloud') out.actor({ type: 'cloud', at: null, params: { index: c.data.index, look } });
    else out.actor({ type: 'balloon', at: null, params: { look } });
  },
});
