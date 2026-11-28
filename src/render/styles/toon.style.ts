import type { RenderStyleDefinition } from './types';

export const TOON_STYLE: RenderStyleDefinition = {
  id: 'toon',
  icon: '✨',
  label: '✨ 清爽卡通',
  shortLabel: '卡通',
  description: '全分辨率赛璐璐色阶、无纸纹排线干扰与柔和彩色描边，完整保留精细模型轮廓',
  params: {
    shaderMode: 2,
    pixelSize: 0,
    snapOrthoTexels: false,
    pencilScale: 0,
    hatchScale: 0,
    paperScale: 0,
    wobbleScale: 0,
    outlineScale: 0.88,
    normalHighlight: 0.22,
    ditherStrength: 0,
    saturationScale: 1.16,
  },
};
