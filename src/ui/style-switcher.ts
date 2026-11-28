// Modular Plug-and-Play Render Style Switcher matching Little City's paper-card aesthetic.
// Driven entirely by `getRenderStyles()` from `@/render/styles`.

import { t } from '@/i18n';
import type { TownView } from '@/render/api';
import {
  formatRenderStyleToken,
  getRenderStyles,
  parseRenderStyleToken,
  type RenderStyleState,
} from '@/render/styles';
import { el } from './dom';

export const RENDER_STYLE_STORAGE_KEY = 'little-city.render-style';

const STYLE_SWITCHER_CSS_ID = 'lc-style-switcher-css';

const STYLE_SWITCHER_CSS = `
.lc-style-bar {
  position: fixed;
  top: max(12px, env(safe-area-inset-top));
  left: max(68px, calc(64px + env(safe-area-inset-left)));
  z-index: 12;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 6px;
  border-radius: 999px;
  background: var(--lc-card, rgba(250, 245, 235, 0.94));
  border: 1.5px solid var(--lc-ink, #3a2f2a);
  box-shadow: 0 4px 14px rgba(48, 36, 28, 0.12);
  font-family: var(--lc-font, system-ui, sans-serif);
}
.lc-style-btn {
  appearance: none;
  border: 1.2px solid transparent;
  background: transparent;
  color: var(--lc-ink, #3a2f2a);
  font: 600 12px/1.2 inherit;
  padding: 5px 9px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: background-color 110ms ease, border-color 110ms ease, transform 80ms ease;
}
.lc-style-btn:hover {
  background: rgba(58, 47, 42, 0.08);
}
.lc-style-btn:active {
  transform: scale(0.97);
}
.lc-style-btn[aria-pressed="true"] {
  background: rgba(246, 206, 118, 0.85);
  border-color: rgba(58, 47, 42, 0.45);
  font-weight: 700;
}
.lc-style-variants {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding-left: 5px;
  margin-left: 2px;
  border-left: 1px solid rgba(58, 47, 42, 0.22);
}
.lc-style-variants[hidden] {
  display: none !important;
}
.lc-style-var-btn {
  appearance: none;
  border: 1px solid transparent;
  background: rgba(255, 255, 255, 0.6);
  color: rgba(43, 37, 32, 0.8);
  font: 600 11px/1.15 inherit;
  padding: 3px 7px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
}
.lc-style-var-btn:hover {
  background: rgba(255, 255, 255, 0.95);
  color: #2b2520;
}
.lc-style-var-btn[aria-pressed="true"] {
  background: #2b2520;
  color: #fffdf8;
  font-weight: 700;
}
@media (max-width: 640px) {
  .lc-style-bar {
    top: auto;
    bottom: max(84px, calc(76px + env(safe-area-inset-bottom)));
    max-width: calc(100vw - 20px);
    overflow-x: auto;
  }
}
`;

function ensureStyleSwitcherCss(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_SWITCHER_CSS_ID)) return;
  const tag = document.createElement('style');
  tag.id = STYLE_SWITCHER_CSS_ID;
  tag.textContent = STYLE_SWITCHER_CSS;
  document.head.appendChild(tag);
}

export interface StyleSwitcherOptions {
  readonly storage?: Storage | null;
  readonly persist?: boolean;
  readonly onChange?: (state: RenderStyleState) => void;
}

export interface StyleSwitcherHandle {
  readonly element: HTMLElement;
  sync(): void;
  setStyle(styleId: string, variantId?: string | null): RenderStyleState | undefined;
  dispose(): void;
}

export function resolveInitialStyleToken(
  urlStyleParam: string | null | undefined,
  storage?: Storage | null,
): string | undefined {
  const fromUrl = parseRenderStyleToken(urlStyleParam);
  if (fromUrl) {
    return fromUrl.variantId ? `${fromUrl.styleId}:${fromUrl.variantId}` : fromUrl.styleId;
  }
  if (storage) {
    try {
      const saved = parseRenderStyleToken(storage.getItem(RENDER_STYLE_STORAGE_KEY));
      if (saved) {
        return saved.variantId ? `${saved.styleId}:${saved.variantId}` : saved.styleId;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return undefined;
}

export function mountStyleSwitcher(
  view: TownView,
  opts: StyleSwitcherOptions = {},
): StyleSwitcherHandle {
  ensureStyleSwitcherCss();
  const styles = getRenderStyles();
  const persist = opts.persist !== false;

  const root = el('div', {
    class: 'lc-style-bar',
    attrs: {
      role: 'group',
      'aria-label': t('Render style'),
      'data-ui': 'render-style-switcher',
    },
  });

  if (styles.length <= 1 || !view.setRenderStyle || !view.renderStyle) {
    root.hidden = true;
  }

  const variantsWrap = el('div', {
    class: 'lc-style-variants',
    attrs: { role: 'group', 'aria-label': t('Style resolution'), hidden: '' },
  });

  const styleBtns = styles.map((def) => {
    const btn = el('button', {
      class: 'lc-style-btn',
      text: `${def.icon} ${def.shortLabel}`,
      title: `${def.label} — ${def.description}`,
      attrs: {
        type: 'button',
        'data-style-id': def.id,
        'aria-pressed': 'false',
      },
      on: {
        click: () => {
          applySelection(def.id, undefined);
        },
      },
    });
    root.appendChild(btn);
    return { def, btn };
  });

  root.appendChild(variantsWrap);

  let renderedVariantForStyleId: string | null = null;
  let variantBtns: { readonly id: string; readonly btn: HTMLButtonElement }[] = [];

  function saveIfNeeded(state: RenderStyleState): void {
    if (!persist || !opts.storage) return;
    try {
      opts.storage.setItem(RENDER_STYLE_STORAGE_KEY, formatRenderStyleToken(state));
    } catch {
      // Ignore quota / sandbox errors
    }
  }

  function applySelection(styleId: string, variantId?: string | null): RenderStyleState | undefined {
    const cur = view.renderStyle?.();
    const chosenVariant =
      variantId !== undefined ? variantId : cur?.styleId === styleId ? cur.variantId : undefined;
    const next = view.setRenderStyle?.(styleId, chosenVariant);
    if (next) {
      saveIfNeeded(next);
      sync();
      opts.onChange?.(next);
    }
    return next;
  }

  function sync(): void {
    const cur = view.renderStyle?.();
    if (!cur || styles.length <= 1) {
      root.hidden = true;
      return;
    }
    root.hidden = false;

    for (const { def, btn } of styleBtns) {
      btn.setAttribute('aria-pressed', String(cur.styleId === def.id));
    }

    const variants = cur.definition.variants ?? [];
    if (variants.length === 0) {
      variantsWrap.hidden = true;
      return;
    }

    variantsWrap.hidden = false;
    if (renderedVariantForStyleId !== cur.styleId) {
      renderedVariantForStyleId = cur.styleId;
      variantsWrap.replaceChildren();
      variantBtns = variants.map((v) => {
        const vBtn = el('button', {
          class: 'lc-style-var-btn',
          text: v.shortLabel,
          title: v.label,
          attrs: {
            type: 'button',
            'data-style-variant': v.id,
            'aria-pressed': 'false',
          },
          on: {
            click: () => {
              applySelection(cur.styleId, v.id);
            },
          },
        });
        variantsWrap.appendChild(vBtn);
        return { id: v.id, btn: vBtn };
      });
    }

    for (const { id, btn } of variantBtns) {
      btn.setAttribute('aria-pressed', String(cur.variantId === id));
    }
  }

  sync();

  return {
    element: root,
    sync,
    setStyle: applySelection,
    dispose() {
      root.remove();
    },
  };
}
