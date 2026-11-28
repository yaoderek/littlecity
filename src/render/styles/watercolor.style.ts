import type { RenderStyleDefinition } from './types';

export const WATERCOLOR_STYLE: RenderStyleDefinition = {
  id: 'watercolor',
  icon: '🎨',
  label: '🎨 手绘水彩',
  shortLabel: '水彩',
  description: '原版手绘水彩晕染、铅笔排线阴影、钢笔抖动墨线与水彩纸肌理',
  params: {
    shaderMode: 0,
    pixelSize: 0,
    snapOrthoTexels: false,
    pencilScale: 1,
    hatchScale: 1,
    paperScale: 1,
    wobbleScale: 1,
    outlineScale: 1,
    normalHighlight: 0,
    ditherStrength: 0,
    saturationScale: 1,
  },
};
