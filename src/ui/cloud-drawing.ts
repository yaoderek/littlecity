import { t } from '@/i18n';
import {
  CLOUD_POINT_LIMIT,
  MAX_CLOUDS,
  type CloudEntry,
  type CloudLayer,
  type CloudOutline,
  type CloudPoint,
} from '@/life/sky/cloud-shapes';
import { el } from './dom';
import './cloud-drawing.css';

export interface CloudDrawingHost {
  list(): readonly CloudEntry[];
  add(layer?: CloudLayer): CloudEntry | null;
  remove(id: number): boolean;
  setLayer(id: number, layer: CloudLayer): boolean;
  setOutline(id: number, outline: CloudOutline | null): boolean;
}

function layerLabel(layer: CloudLayer): string {
  if (layer === 0) return t('Low layer');
  if (layer === 1) return t('Mid layer');
  return t('High layer');
}

/** Freehand multi-cloud editor living in the weather paper card. */
export function createCloudDrawing(host: CloudDrawingHost): HTMLElement {
  const board = el('canvas', {
    attrs: { width: '640', height: '240', 'data-ui': 'cloud-canvas', 'aria-label': t('Draw a cloud outline') },
  });
  const pen = board.getContext('2d');
  const picker = el('select', { attrs: { 'data-ui': 'cloud-choice', 'aria-label': t('Choose a cloud') } });
  const layerPicker = el(
    'select',
    { attrs: { 'data-ui': 'cloud-layer', 'aria-label': t('Cloud layer') } },
    ([0, 1, 2] as const).map((idx) => el('option', { text: layerLabel(idx), attrs: { value: String(idx) } })),
  );
  const addBtn = el('button', {
    class: 'lc-cloud-btn lc-cloud-add',
    text: t('Add cloud'),
    attrs: { type: 'button', 'data-ui': 'cloud-add' },
  });
  const restoreBtn = el('button', {
    class: 'lc-cloud-btn',
    text: t('Restore cloud'),
    attrs: { type: 'button', 'data-ui': 'cloud-restore' },
  });
  const deleteBtn = el('button', {
    class: 'lc-cloud-btn lc-cloud-delete',
    text: t('Delete cloud'),
    attrs: { type: 'button', 'data-ui': 'cloud-delete' },
  });
  const countBadge = el('span', { class: 'lc-cloud-count', attrs: { 'data-ui': 'cloud-count' } });
  const prompt = t('Sketch any stroke or loop to shape this cloud.');
  const hint = el('p', { class: 'lc-cloud-hint', text: prompt, attrs: { 'aria-live': 'polite' } });

  const panel = el('details', { class: 'lc-cloud-drawing', attrs: { 'data-ui': 'cloud-drawing' } }, [
    el('summary', {}, [el('span', { text: t('Draw clouds') }), countBadge]),
    el('div', { class: 'lc-cloud-controls' }, [picker, layerPicker]),
    el('div', { class: 'lc-cloud-actions' }, [addBtn, restoreBtn, deleteBtn]),
    board,
    hint,
  ]);

  let selectedId: number | null = host.list()[0]?.id ?? null;
  let activePointer: number | null = null;
  let stroke: CloudPoint[] = [];

  function currentEntry(): CloudEntry | undefined {
    const items = host.list();
    if (items.length === 0) {
      selectedId = null;
      return undefined;
    }
    const found = selectedId !== null ? items.find((e) => e.id === selectedId) : undefined;
    if (found) return found;
    selectedId = items[0]!.id;
    return items[0]!;
  }

  function syncControls(): void {
    const items = host.list();
    countBadge.textContent = `(${items.length}/${MAX_CLOUDS})`;
    const cur = currentEntry();
    picker.replaceChildren(
      ...items.map((item) => {
        const layerText = layerLabel(item.layer);
        const drawnMark = item.outline ? ' ✎' : '';
        return el('option', {
          text: `${t('Cloud {number}', { number: item.id })} · ${layerText}${drawnMark}`,
          attrs: { value: String(item.id) },
        });
      }),
    );
    if (cur) {
      picker.value = String(cur.id);
      layerPicker.value = String(cur.layer);
    }
    picker.disabled = items.length === 0;
    layerPicker.disabled = !cur;
    addBtn.disabled = items.length >= MAX_CLOUDS;
    restoreBtn.disabled = !cur?.outline;
    deleteBtn.disabled = !cur;
  }

  function paint(): void {
    syncControls();
    if (!panel.open || !pen) return;
    const { width, height } = board;
    pen.clearRect(0, 0, width, height);

    const cur = currentEntry();
    const points = activePointer === null ? cur?.outline ?? null : stroke;
    if (!points?.length) return;

    pen.save();
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    pen.beginPath();
    pen.moveTo(points[0]![0] * width, (1 - points[0]![1]) * height);
    for (let i = 1; i < points.length; i++) {
      pen.lineTo(points[i]![0] * width, (1 - points[i]![1]) * height);
    }

    if (activePointer === null) {
      // Soft watercolour preview mirroring the feathered SDF cloud body.
      pen.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      pen.lineWidth = Math.round(height * 0.24);
      pen.stroke();
      if (points.length >= 3) {
        pen.closePath();
        pen.fillStyle = 'rgba(255, 255, 255, 0.86)';
        pen.fill('evenodd');
      }
      pen.strokeStyle = 'rgba(83, 108, 128, 0.55)';
      pen.lineWidth = 2.5;
      pen.stroke();
    } else {
      pen.strokeStyle = 'rgba(255, 255, 255, 0.52)';
      pen.lineWidth = Math.round(height * 0.16);
      pen.stroke();
      pen.strokeStyle = '#536c80';
      pen.lineWidth = 3;
      pen.stroke();
    }
    pen.restore();
  }

  function sample(event: PointerEvent): void {
    if (stroke.length >= CLOUD_POINT_LIMIT) {
      stroke = stroke.filter((_, i) => i % 2 === 0);
    }
    const rect = board.getBoundingClientRect();
    const clamp = (value: number) => Math.min(0.96, Math.max(0.04, value));
    const p: CloudPoint = [
      clamp((event.clientX - rect.left) / rect.width),
      clamp(1 - (event.clientY - rect.top) / rect.height),
    ];
    const last = stroke.at(-1);
    if (!last || Math.hypot((p[0] - last[0]) * rect.width, (p[1] - last[1]) * rect.height) >= 1.5) {
      stroke.push(p);
    }
  }

  board.addEventListener('pointerdown', (event) => {
    if (activePointer !== null || event.button !== 0) return;
    // If all clouds were deleted, sketching immediately spawns a fresh cloud for the stroke.
    if (!currentEntry()) {
      const created = host.add();
      if (!created) return;
      selectedId = created.id;
    }
    activePointer = event.pointerId;
    board.setPointerCapture(activePointer);
    hint.textContent = prompt;
    stroke = [];
    sample(event);
    paint();
  });

  board.addEventListener('pointermove', (event) => {
    if (activePointer !== event.pointerId) return;
    sample(event);
    paint();
  });

  board.addEventListener('pointerup', (event) => {
    if (activePointer !== event.pointerId) return;
    sample(event);
    activePointer = null;
    const cur = currentEntry();
    const ok = Boolean(cur && stroke.length >= 2 && host.setOutline(cur.id, stroke));
    hint.textContent = ok ? prompt : t('Draw a slightly longer stroke.');
    stroke = [];
    paint();
  });

  board.addEventListener('lostpointercapture', () => {
    if (activePointer === null) return;
    activePointer = null;
    stroke = [];
    paint();
  });

  picker.addEventListener('change', () => {
    const id = Number(picker.value);
    if (Number.isFinite(id)) selectedId = id;
    hint.textContent = prompt;
    paint();
  });

  layerPicker.addEventListener('change', () => {
    const cur = currentEntry();
    const nextLayer = Number(layerPicker.value);
    if (cur && (nextLayer === 0 || nextLayer === 1 || nextLayer === 2)) {
      host.setLayer(cur.id, nextLayer);
    }
    paint();
  });

  addBtn.addEventListener('click', () => {
    const created = host.add();
    if (created) selectedId = created.id;
    hint.textContent = prompt;
    paint();
  });

  restoreBtn.addEventListener('click', () => {
    const cur = currentEntry();
    if (cur) host.setOutline(cur.id, null);
    hint.textContent = prompt;
    paint();
  });

  deleteBtn.addEventListener('click', () => {
    const cur = currentEntry();
    if (!cur) return;
    const before = host.list();
    const idx = before.findIndex((e) => e.id === cur.id);
    host.remove(cur.id);
    const after = host.list();
    selectedId = after[Math.min(idx, after.length - 1)]?.id ?? null;
    hint.textContent = prompt;
    paint();
  });

  panel.addEventListener('toggle', paint);
  syncControls();
  return panel;
}
