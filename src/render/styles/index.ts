// Modular Render Style Registry.
// To add a new style: create `<name>.style.ts` and append it to `REGISTERED_RENDER_STYLES`.

import { PIXEL_STYLE } from './pixel.style';
import { TOON_STYLE } from './toon.style';
import type { RenderStyleDefinition, RenderStyleState } from './types';
import { WATERCOLOR_STYLE } from './watercolor.style';

export type {
  RenderStyleDefinition,
  RenderStyleShaderMode,
  RenderStyleShaderParams,
  RenderStyleState,
  RenderStyleVariant,
} from './types';

export const REGISTERED_RENDER_STYLES: readonly RenderStyleDefinition[] = [
  WATERCOLOR_STYLE,
  PIXEL_STYLE,
  TOON_STYLE,
];

export const DEFAULT_RENDER_STYLE_ID = WATERCOLOR_STYLE.id;

export function getRenderStyles(): readonly RenderStyleDefinition[] {
  return REGISTERED_RENDER_STYLES;
}

export function getRenderStyle(styleId: string | null | undefined): RenderStyleDefinition {
  if (styleId) {
    const found = REGISTERED_RENDER_STYLES.find((s) => s.id === styleId);
    if (found) return found;
  }
  return REGISTERED_RENDER_STYLES[0] ?? WATERCOLOR_STYLE;
}

export function resolveRenderStyleState(
  styleId?: string | null,
  variantId?: string | null,
): RenderStyleState {
  const definition = getRenderStyle(styleId);
  const variants = definition.variants ?? [];
  const pickedVariant =
    (variantId ? variants.find((v) => v.id === variantId) : undefined) ??
    (definition.defaultVariantId ? variants.find((v) => v.id === definition.defaultVariantId) : undefined) ??
    variants[0];

  const effective = pickedVariant
    ? {
        ...definition.params,
        ...(pickedVariant.pixelSize !== undefined ? { pixelSize: pickedVariant.pixelSize } : {}),
      }
    : { ...definition.params };

  return {
    styleId: definition.id,
    variantId: pickedVariant?.id ?? null,
    definition,
    effective,
  };
}

export function parseRenderStyleToken(
  raw: string | null | undefined,
): { readonly styleId: string; readonly variantId?: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 48) return null;
  const [stylePart, variantPart] = trimmed.split(':');
  const found = REGISTERED_RENDER_STYLES.find((s) => s.id === stylePart);
  if (!found) return null;
  if (variantPart && found.variants?.some((v) => v.id === variantPart)) {
    return { styleId: found.id, variantId: variantPart };
  }
  return { styleId: found.id };
}

export function formatRenderStyleToken(state: Pick<RenderStyleState, 'styleId' | 'variantId'>): string {
  return state.variantId ? `${state.styleId}:${state.variantId}` : state.styleId;
}
