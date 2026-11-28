import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENDER_STYLE_ID,
  formatRenderStyleToken,
  getRenderStyle,
  getRenderStyles,
  parseRenderStyleToken,
  resolveRenderStyleState,
} from './index';

describe('modular render style registry', () => {
  it('registers watercolor, pixel, and toon with default watercolor first', () => {
    const styles = getRenderStyles();
    expect(styles.map((s) => s.id)).toEqual(['watercolor', 'pixel', 'toon']);
    expect(styles[0]?.id).toBe(DEFAULT_RENDER_STYLE_ID);
  });

  it('resolves variants and effective pixelSize cleanly', () => {
    const wc = resolveRenderStyleState('watercolor');
    expect(wc.styleId).toBe('watercolor');
    expect(wc.variantId).toBeNull();
    expect(wc.effective.pixelSize).toBe(0);
    expect(wc.effective.shaderMode).toBe(0);

    const pxDefault = resolveRenderStyleState('pixel');
    expect(pxDefault.styleId).toBe('pixel');
    expect(pxDefault.variantId).toBe('3px');
    expect(pxDefault.effective.pixelSize).toBe(3);
    expect(pxDefault.effective.snapOrthoTexels).toBe(true);

    expect(resolveRenderStyleState('pixel', '2px').effective.pixelSize).toBe(2);
    expect(resolveRenderStyleState('pixel', '4px').effective.pixelSize).toBe(4);

    const fallback = getRenderStyle('non-existent-style');
    expect(fallback.id).toBe(DEFAULT_RENDER_STYLE_ID);
  });

  it('parses and formats compact style tokens for URL and storage', () => {
    expect(parseRenderStyleToken('pixel')).toEqual({ styleId: 'pixel' });
    expect(parseRenderStyleToken('PIXEL:2px')).toEqual({ styleId: 'pixel', variantId: '2px' });
    expect(parseRenderStyleToken('pixel:99px')).toEqual({ styleId: 'pixel' });
    expect(parseRenderStyleToken('toon')).toEqual({ styleId: 'toon' });
    expect(parseRenderStyleToken('diorama')).toBeNull();
    expect(parseRenderStyleToken('')).toBeNull();

    expect(formatRenderStyleToken(resolveRenderStyleState('pixel', '4px'))).toBe('pixel:4px');
    expect(formatRenderStyleToken(resolveRenderStyleState('watercolor'))).toBe('watercolor');
  });
});
