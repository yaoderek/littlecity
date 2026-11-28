// Hand-drawn layered cloud data model, forgiving freehand normalizer, and dynamic cloud deck.
// Supports arbitrary cloud additions/deletions (up to MAX_CLOUDS = 24), 3 depth layers (low / mid / high),
// forgiving freehand strokes (even open arcs, waves, or tiny scribbles), and localStorage persistence.

import { CLOUD_COUNT, MAX_CLOUDS } from '@/rules/life/L31.sky.rule';

export { CLOUD_COUNT, MAX_CLOUDS };

/** A freehand stroke point in cloud-local coordinates, from bottom-left (0, 0) to top-right (1, 1). */
export type CloudPoint = readonly [number, number];
export type CloudOutline = readonly CloudPoint[];

/** Three distinct altitude & parallax layers: 0 = low, 1 = mid, 2 = high. */
export type CloudLayer = 0 | 1 | 2;

export interface CloudEntry {
  /** Monotonic human-facing number: 1, 2, 3, 4, 5 ... */
  readonly id: number;
  /** Render atlas & actor pool slot index (0 .. MAX_CLOUDS - 1). */
  readonly slot: number;
  /** Altitude / visual depth tier. */
  readonly layer: CloudLayer;
  /** Normalized freehand stroke, or null to use the procedural painted cloud wash. */
  readonly outline: CloudOutline | null;
}

export const CLOUD_DRAW_MARGIN = 0.06;
export const CLOUD_SAFE_MIN = 0.16;
export const CLOUD_SAFE_MAX = 0.84;
export const CLOUD_POINT_LIMIT = 384;
export const CLOUD_DECK_KEY = 'little-city.clouds.v2';
export const CLOUD_SHAPES_KEY = 'little-city.cloud-outlines';

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function isLayer(v: unknown): v is CloudLayer {
  return v === 0 || v === 1 || v === 2;
}

/**
 * Normalizes any casual freehand sketch (>= 2 finite points) into a well-framed cloud stroke:
 * - Accepts open strokes, wavy lines, tiny loops, or full closed outlines.
 * - Gently rescales and centers tiny or off-corner doodles inside [CLOUD_SAFE_MIN, CLOUD_SAFE_MAX]
 *   while preserving aspect ratio, so the SDF feather band never clips against the quad edge.
 */
export function normalizeFreehandOutline(raw: readonly CloudPoint[]): CloudOutline | null {
  const clean: CloudPoint[] = [];
  for (const pt of raw) {
    if (!Array.isArray(pt) || pt.length !== 2) continue;
    const x = pt[0], y = pt[1];
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const cx = clamp(x, 0.01, 0.99);
    const cy = clamp(y, 0.01, 0.99);
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(cx - prev[0], cy - prev[1]) >= 0.004) clean.push([cx, cy]);
  }
  if (clean.length < 2) return null;

  // Decimate uniformly if over the point budget.
  let pts: CloudPoint[] = clean;
  if (pts.length > CLOUD_POINT_LIMIT) {
    const out: CloudPoint[] = [];
    const last = pts.length - 1;
    for (let i = 0; i < CLOUD_POINT_LIMIT; i++) {
      out.push(pts[Math.round((i / (CLOUD_POINT_LIMIT - 1)) * last)]!);
    }
    pts = out;
  }

  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const maxSpan = Math.max(spanX, spanY);
  if (maxSpan < 0.015) return null;

  // Fit inside safe feather box [0.16, 0.84], gently enlarging tiny casual strokes so they read clearly.
  const safeSpan = CLOUD_SAFE_MAX - CLOUD_SAFE_MIN; // 0.68
  const targetSpan = clamp(maxSpan, 0.36, safeSpan);
  const scale = targetSpan / maxSpan;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  return pts.map(([x, y]) => [
    Math.round(clamp(0.5 + (x - cx) * scale, CLOUD_SAFE_MIN, CLOUD_SAFE_MAX) * 10000) / 10000,
    Math.round(clamp(0.5 + (y - cy) * scale, CLOUD_SAFE_MIN, CLOUD_SAFE_MAX) * 10000) / 10000,
  ] as const);
}

export function readCloudOutline(value: unknown): CloudOutline | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > CLOUD_POINT_LIMIT) return null;
  const points: CloudPoint[] = [];
  for (const point of value) {
    if (!Array.isArray(point) || point.length !== 2) return null;
    const [x, y] = point;
    if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) return null;
    if (Math.min(x, y) < CLOUD_DRAW_MARGIN || Math.max(x, y) > 1 - CLOUD_DRAW_MARGIN) return null;
    points.push([x, y]);
  }
  return points;
}

export function defaultCloudEntries(): CloudEntry[] {
  return Array.from({ length: CLOUD_COUNT }, (_, i) => ({
    id: i + 1,
    slot: i,
    layer: (i % 3) as CloudLayer,
    outline: null,
  }));
}

export interface CloudDeck {
  readonly maxClouds: number;
  list(): readonly CloudEntry[];
  byId(id: number): CloudEntry | undefined;
  bySlot(slot: number): CloudEntry | undefined;
  /** Returns true if this slot was freshly added by the user and consumes the flag. */
  takeFresh(slot: number): boolean;
  /** Adds a new cloud to the first free slot (returns null when at MAX_CLOUDS). */
  add(layer?: CloudLayer): CloudEntry | null;
  /** Removes a cloud by id; returns true if removed. */
  remove(id: number): boolean;
  /** Changes a cloud's altitude layer (low / mid / high). */
  setLayer(id: number, layer: CloudLayer): boolean;
  /** Updates or restores a cloud's hand-drawn outline (normalizing casual strokes). */
  setOutline(id: number, outline: CloudOutline | null): CloudEntry | null;
  /** Resets back to the initial 6 layered default clouds. */
  reset(): void;
  /** Loads saved state from storage (supports legacy outline array too). */
  load(storage: Storage | null): void;
  /** Persists current cloud list to storage. */
  save(storage: Storage | null): void;
  /** Subscribes to any deck change; returns unsubscribe function. */
  subscribe(fn: () => void): () => void;
}

export function createCloudDeck(initial: readonly CloudEntry[] = defaultCloudEntries()): CloudDeck {
  let entries: CloudEntry[] = [...initial];
  let nextId = entries.reduce((m, e) => Math.max(m, e.id), 0) + 1;
  const fresh = new Set<number>();
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const fn of listeners) fn();
  };

  return {
    maxClouds: MAX_CLOUDS,
    list: () => entries,
    byId: (id) => entries.find((e) => e.id === id),
    bySlot: (slot) => entries.find((e) => e.slot === slot),
    takeFresh(slot) {
      if (!fresh.has(slot)) return false;
      fresh.delete(slot);
      return true;
    },
    add(layer) {
      if (entries.length >= MAX_CLOUDS) return null;
      const used = new Set(entries.map((e) => e.slot));
      let slot = -1;
      for (let i = 0; i < MAX_CLOUDS; i++) {
        if (!used.has(i)) {
          slot = i;
          break;
        }
      }
      if (slot < 0) return null;
      const pickedLayer: CloudLayer = layer ?? ((entries.length % 3) as CloudLayer);
      const entry: CloudEntry = { id: nextId++, slot, layer: pickedLayer, outline: null };
      entries = [...entries, entry];
      fresh.add(slot);
      notify();
      return entry;
    },
    remove(id) {
      const idx = entries.findIndex((e) => e.id === id);
      if (idx < 0) return false;
      const removed = entries[idx]!;
      fresh.delete(removed.slot);
      entries = [...entries.slice(0, idx), ...entries.slice(idx + 1)];
      notify();
      return true;
    },
    setLayer(id, layer) {
      const idx = entries.findIndex((e) => e.id === id);
      if (idx < 0) return false;
      const cur = entries[idx]!;
      if (cur.layer === layer) return true;
      entries = entries.map((e, i) => (i === idx ? { ...e, layer } : e));
      notify();
      return true;
    },
    setOutline(id, raw) {
      const idx = entries.findIndex((e) => e.id === id);
      if (idx < 0) return null;
      const normalized = raw === null ? null : normalizeFreehandOutline(raw);
      if (raw !== null && !normalized) return null;
      const updated: CloudEntry = { ...entries[idx]!, outline: normalized };
      entries = entries.map((e, i) => (i === idx ? updated : e));
      notify();
      return updated;
    },
    reset() {
      fresh.clear();
      entries = defaultCloudEntries();
      nextId = entries.reduce((m, e) => Math.max(m, e.id), 0) + 1;
      notify();
    },
    load(storage) {
      try {
        const raw = storage?.getItem(CLOUD_DECK_KEY);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const loaded: CloudEntry[] = [];
            const usedSlots = new Set<number>();
            for (const item of parsed) {
              if (!item || typeof item !== 'object') continue;
              const rec = item as Record<string, unknown>;
              const id = typeof rec.id === 'number' && Number.isInteger(rec.id) && rec.id > 0 ? rec.id : loaded.length + 1;
              const slot = typeof rec.slot === 'number' && Number.isInteger(rec.slot) && rec.slot >= 0 && rec.slot < MAX_CLOUDS ? rec.slot : -1;
              if (slot < 0 || usedSlots.has(slot)) continue;
              usedSlots.add(slot);
              const layer: CloudLayer = isLayer(rec.layer) ? rec.layer : ((loaded.length % 3) as CloudLayer);
              const outline = rec.outline === null || rec.outline === undefined ? null : readCloudOutline(rec.outline);
              loaded.push({ id, slot, layer, outline });
            }
            entries = loaded;
            nextId = entries.reduce((m, e) => Math.max(m, e.id), 0) + 1;
            fresh.clear();
            notify();
            return;
          }
        }
        // Fallback: migrate legacy per-slot outline array if present.
        const legacyRaw = storage?.getItem(CLOUD_SHAPES_KEY);
        if (legacyRaw) {
          const parsed: unknown = JSON.parse(legacyRaw);
          if (Array.isArray(parsed)) {
            entries = defaultCloudEntries().map((e, i) => ({
              ...e,
              outline: readCloudOutline(parsed[i]),
            }));
            nextId = entries.length + 1;
            fresh.clear();
            notify();
          }
        }
      } catch {
        // Keep defaults on inaccessible or corrupted storage.
      }
    },
    save(storage) {
      try {
        storage?.setItem(CLOUD_DECK_KEY, JSON.stringify(entries));
      } catch {
        // Storage unavailable: keep session state in memory.
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/** Shared runtime cloud deck read by both cloud.behaviour and the UI. */
export const cloudDeck: CloudDeck = createCloudDeck();
