// Pluggable Render Style Module Contract.
// Each visual style is a self-contained descriptor registered in `./index.ts`.

export type RenderStyleShaderMode = 0 | 1 | 2;

export interface RenderStyleVariant {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  /** CSS pixels per low-res render texel (0 = full-res / supersampled quality pipeline). */
  readonly pixelSize?: number;
}

export interface RenderStyleShaderParams {
  /** 0 = hand-drawn watercolor & ink, 1 = real-time 3D pixel art, 2 = clean cel-shaded toon. */
  readonly shaderMode: RenderStyleShaderMode;
  /** CSS pixels per render texel; 0 uses full-resolution / supersampled scene targets. */
  readonly pixelSize: number;
  /** Aligns orthographic camera projection to world texel steps and compensates sub-texel pan on blit. */
  readonly snapOrthoTexels: boolean;
  /** Multipliers applied to LOOK parameters (1 = preserve, 0 = off). */
  readonly pencilScale: number;
  readonly hatchScale: number;
  readonly paperScale: number;
  readonly wobbleScale: number;
  readonly outlineScale: number;
  /** 1-texel / rim convex normal highlight boost (0 = off). */
  readonly normalHighlight: number;
  /** Ordered Bayer 2x2 dither amount on curved pixel-art shadow terminators (0 = off). */
  readonly ditherStrength: number;
  /** Post-grade saturation multiplier (1 = default). */
  readonly saturationScale: number;
}

export interface RenderStyleDefinition {
  readonly id: string;
  readonly icon: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly params: RenderStyleShaderParams;
  readonly variants?: readonly RenderStyleVariant[];
  readonly defaultVariantId?: string;
}

export interface RenderStyleState {
  readonly id?: string;
  readonly styleId: string;
  readonly variantId: string | null;
  readonly definition: RenderStyleDefinition;
  readonly effective: RenderStyleShaderParams;
}
