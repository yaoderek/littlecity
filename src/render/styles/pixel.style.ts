import type { RenderStyleDefinition } from './types';

export const PIXEL_STYLE: RenderStyleDefinition = {
  id: 'pixel',
  icon: '👾',
  label: '👾 3D 像素',
  shortLabel: '像素',
  description: '实时低分 G-Buffer + 单侧像素暗边 + 法线凸棱提亮 + 正交移镜纹素防闪动',
  defaultVariantId: '3px',
  variants: [
    { id: '2px', label: '精细 2px', shortLabel: '2px', pixelSize: 2 },
    { id: '3px', label: '标准 3px', shortLabel: '3px', pixelSize: 3 },
    { id: '4px', label: '复古 4px', shortLabel: '4px', pixelSize: 4 },
  ],
  params: {
    shaderMode: 1,
    pixelSize: 3,
    snapOrthoTexels: true,
    pencilScale: 0,
    hatchScale: 0,
    paperScale: 0,
    wobbleScale: 0,
    outlineScale: 1,
    normalHighlight: 0.24,
    ditherStrength: 0.26,
    saturationScale: 1.08,
  },
};
