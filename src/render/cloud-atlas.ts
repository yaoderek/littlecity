// Forgiving freehand cloud SDF atlas: turns any casual stroke (closed loop, open arc, wavy line, or doodle)
// into a plush, feather-edged signed distance field packed into an R8 DataTexture (128 x (128 * MAX_CLOUDS)).
// All rasterization and Chamfer distance sweeps run only when the user draws or edits a cloud—zero per-frame CPU cost.

import * as THREE from 'three';
import { MAX_CLOUDS, normalizeFreehandOutline, type CloudOutline } from '@/life/sky/cloud-shapes';

const SIZE = 128;
const DIAGONAL = Math.SQRT2;
/** Wide feather band (in texels) for lush, soft watercolor cloud rims with zero jagged edges. */
const BAND = 22;

/** Two chamfer sweeps compute Euclidean-approximated distance to pixels of `kind` (0 or 1). */
function distances(inside: Uint8Array, kind: number): Float32Array {
  const d = Float32Array.from(inside, (pixel) => (pixel === kind ? 0 : SIZE * 2));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (x > 0) d[i] = Math.min(d[i]!, d[i - 1]! + 1);
      if (y === 0) continue;
      d[i] = Math.min(d[i]!, d[i - SIZE]! + 1);
      if (x > 0) d[i] = Math.min(d[i]!, d[i - SIZE - 1]! + DIAGONAL);
      if (x < SIZE - 1) d[i] = Math.min(d[i]!, d[i - SIZE + 1]! + DIAGONAL);
    }
  }
  for (let y = SIZE - 1; y >= 0; y--) {
    for (let x = SIZE - 1; x >= 0; x--) {
      const i = y * SIZE + x;
      if (x < SIZE - 1) d[i] = Math.min(d[i]!, d[i + 1]! + 1);
      if (y === SIZE - 1) continue;
      d[i] = Math.min(d[i]!, d[i + SIZE]! + 1);
      if (x > 0) d[i] = Math.min(d[i]!, d[i + SIZE - 1]! + DIAGONAL);
      if (x < SIZE - 1) d[i] = Math.min(d[i]!, d[i + SIZE + 1]! + DIAGONAL);
    }
  }
  return d;
}

/** 3x3 Gaussian blur pass on a single 128x128 SDF slice to round off sharp corners into pillowy cloud lobes. */
function smoothSlice(src: Float32Array): Uint8Array {
  const out = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const ym = Math.max(0, y - 1) * SIZE;
    const yc = y * SIZE;
    const yp = Math.min(SIZE - 1, y + 1) * SIZE;
    for (let x = 0; x < SIZE; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(SIZE - 1, x + 1);
      const v =
        src[ym + xm]! * 1 + src[ym + x]! * 2 + src[ym + xp]! * 1 +
        src[yc + xm]! * 2 + src[yc + x]! * 4 + src[yc + xp]! * 2 +
        src[yp + xm]! * 1 + src[yp + x]! * 2 + src[yp + xp]! * 1;
      out[yc + x] = Math.round(Math.max(0, Math.min(1, v / 16)) * 255);
    }
  }
  return out;
}

/** Each cloud slot occupies one 128x128 row of the R8 atlas (128 x 3072 = 384 KB total). */
export function createCloudAtlas() {
  const pixels = new Uint8Array(SIZE * SIZE * MAX_CLOUDS);
  const texture = new THREE.DataTexture(pixels, SIZE, SIZE * MAX_CLOUDS, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  const active = new Float32Array(MAX_CLOUDS);
  let pen: CanvasRenderingContext2D | null = null;

  function set(slot: number, rawOutline: CloudOutline | null): boolean {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_CLOUDS) return false;
    if (rawOutline === null) {
      active[slot] = 0;
      return true;
    }
    const outline = normalizeFreehandOutline(rawOutline);
    if (!outline || outline.length < 2) return false;

    if (!pen) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE;
      pen = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!pen) return false;

    pen.clearRect(0, 0, SIZE, SIZE);
    pen.fillStyle = '#ffffff';
    pen.strokeStyle = '#ffffff';
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    // Thick plush brush guarantees even a casual open wave, arc, or scribble becomes a readable cloud body.
    pen.lineWidth = Math.round(SIZE * 0.145);

    pen.beginPath();
    pen.moveTo(outline[0]![0] * SIZE, outline[0]![1] * SIZE);
    for (let i = 1; i < outline.length; i++) {
      pen.lineTo(outline[i]![0] * SIZE, outline[i]![1] * SIZE);
    }
    // Stroke first so open strokes gain generous puff volume, then fill closed loops too.
    pen.stroke();
    if (outline.length >= 3) {
      pen.closePath();
      pen.fill('evenodd');
    }

    const { data } = pen.getImageData(0, 0, SIZE, SIZE);
    const inside = new Uint8Array(SIZE * SIZE);
    let covered = 0;
    for (let i = 0; i < inside.length; i++) {
      if (data[i * 4 + 3]! > 96) {
        inside[i] = 1;
        covered++;
      }
    }
    if (covered < 16) return false;

    const toInside = distances(inside, 1);
    const toOutside = distances(inside, 0);
    const field = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < inside.length; i++) {
      // Soft radial safety envelope near the quad border so feathering never hits a hard edge.
      const x = (i % SIZE) / (SIZE - 1) * 2 - 1;
      const y = Math.floor(i / SIZE) / (SIZE - 1) * 2 - 1;
      const borderMargin = Math.max(0, 1 - Math.max(Math.abs(x), Math.abs(y))) * (SIZE * 0.5);
      const signed = Math.min(toOutside[i]! - toInside[i]!, borderMargin - 4);
      field[i] = Math.max(0, Math.min(1, 0.5 + signed / (2 * BAND)));
    }

    const blurred = smoothSlice(field);
    pixels.set(blurred, slot * SIZE * SIZE);
    active[slot] = 1;
    texture.needsUpdate = true;
    return true;
  }

  return { texture, active, set, size: SIZE, slots: MAX_CLOUDS };
}
