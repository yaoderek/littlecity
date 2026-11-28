// Multi-layer hand-drawn watercolour cloud shader.
// - Smooth multi-stage wet-on-wet feathering eliminates hard borders on both painted and hand-drawn clouds.
// - Layer-aware depth shading (0 = low plush belly, 1 = mid balanced, 2 = high airy sunlit veil).

import { MAX_CLOUDS } from '@/life/sky/cloud-shapes';

export const CLOUD_FRAGMENT = /* glsl */ `
uniform float uCloudOverview;
uniform sampler2D tCloudShapes;
uniform float uCloudShapes[${MAX_CLOUDS}];
uniform float uCloudShapeSize;
uniform float uCloudFlash;

float cloudLobe(vec2 p, vec2 center, vec2 radius){
  return length((p - center) / radius);
}

float paintedCloud(vec2 p, float seed, float layer){
  // Low clouds are fuller and taller; high clouds are wider and airier.
  float stretch = mix(0.95, 1.18, layer * 0.5);
  vec2 q = vec2(p.x / stretch, p.y);
  float shape = cloudLobe(q, vec2(0.0, -0.08), vec2(0.66, 0.28));
  shape = min(shape, cloudLobe(q, vec2(-0.54, -0.15), vec2(0.35, 0.28)));
  shape = min(shape, cloudLobe(q, vec2(-0.28, 0.04 + seed * 0.11), vec2(0.36, 0.39)));
  shape = min(shape, cloudLobe(q, vec2(0.03 + seed * 0.14, 0.17), vec2(0.41, 0.48 - seed * 0.09)));
  shape = min(shape, cloudLobe(q, vec2(0.41, -0.02 - seed * 0.11), vec2(0.35, 0.33)));
  shape = min(shape, cloudLobe(q, vec2(0.61, -0.15), vec2(0.26, 0.23)));
  return 1.0 - smoothstep(0.42, 1.05, shape);
}

float drawnCloud(vec2 p, int index, float feather){
  vec2 uv = clamp(p * 0.5 + 0.5, 0.5 / uCloudShapeSize, 1.0 - 0.5 / uCloudShapeSize);
  uv.y = (uv.y + float(index)) / float(${MAX_CLOUDS});
  float sdf = texture(tCloudShapes, uv).r;
  // Wide feather edge so freehand strokes melt smoothly like wet watercolour pigment on paper.
  return smoothstep(0.16 - feather * 0.06, 0.78 + feather * 0.06, sdf);
}

vec4 cloudWash(vec2 p, float time, vec3 pigment, vec4 params, float grain){
  // Rounded-box fade keeps every cloud well clear of its quad border.
  float edgeDist = length(max(abs(p) - vec2(0.76), vec2(0.0))) / 0.24;
  float sheetFade = 1.0 - smoothstep(0.0, 1.0, edgeDist);
  if (sheetFade <= 0.001) return vec4(0.0);

  float seed = params.y;
  float layer = clamp(floor(params.z / 100.0), 0.0, 2.0);
  int index = clamp(int(mod(params.z, 100.0) + 0.5) - 1, 0, ${MAX_CLOUDS} - 1);

  // Two-octave watercolour diffusion wobble softens edges organically without tearing fine strokes.
  vec2 flow = p * 2.8 + vec2(seed * 27.0 - time * (0.018 + 0.008 * layer), time * 0.012);
  vec2 wobble = (vec2(n2(flow), n2(flow + 13.5)) - 0.5) * mix(0.13, 0.17, layer * 0.5)
              + (vec2(n2(flow * 2.3 + 5.1), n2(flow * 2.3 + 19.7)) - 0.5) * 0.045;
  vec2 wp = p + wobble;

  float feather = mix(0.35, 0.9, layer * 0.5);
  float soft = uCloudShapes[index] > 0.5 ? drawnCloud(wp, index, feather) : paintedCloud(wp, seed, layer);
  if (soft <= 0.002) return vec4(0.0);

  // Layered cloud body: feathered rim -> soft watercolour pooling band -> plush opaque heart.
  float wispyRim = smoothstep(0.02, 0.55, soft);
  float core = smoothstep(0.56, 0.92, soft);
  float rimPool = smoothstep(0.08, 0.38, soft) * (1.0 - smoothstep(0.42, 0.78, soft));

  float density = n2(flow * 0.72 + 83.0) * 0.68 + n2(flow * 1.95 + 11.0) * 0.32;
  float bodyOpacity = mix(wispyRim * grain * (0.68 + 0.32 * density), mix(0.95, 0.80, layer * 0.5), core);

  // Layer-aware shading: low clouds have deeper cool underbellies; high clouds glow brighter & airier.
  float lit = smoothstep(-0.42, 0.58, wp.y + (density - 0.5) * 0.26 + layer * 0.10);
  vec3 underTint = mix(vec3(0.79, 0.86, 0.95), vec3(0.90, 0.94, 0.99), layer * 0.5);
  vec3 crownTint = mix(vec3(1.035, 1.025, 1.005), vec3(1.06, 1.055, 1.04), layer * 0.5);
  vec3 color = pigment * mix(underTint, crownTint, lit);

  // Subtle watercolour pigment pooling along the feathered rim for a hand-painted silhouette.
  vec3 rimTint = pigment * mix(vec3(0.86, 0.91, 0.97), vec3(0.96, 0.97, 1.0), lit);
  color = mix(color, rimTint, rimPool * mix(0.28, 0.16, layer * 0.5));
  color *= 0.95 + 0.095 * density + 0.026 * (grain - 0.85);

  float belly = smoothstep(0.38, 0.90, soft) * (0.65 + 0.35 * density) * (1.0 - 0.35 * smoothstep(0.25, 0.78, wp.y));
  color += vec3(0.72, 0.80, 0.92) * uCloudFlash * belly;
  return vec4(color, bodyOpacity * params.x * uCloudOverview * sheetFade);
}
`;
