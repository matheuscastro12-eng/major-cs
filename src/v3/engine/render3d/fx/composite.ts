// O que os efeitos acrescentam à passada de cor do pós: sombra da fumaça no chão, a fumaça e as partículas por cima do mundo.
import { MAX_CLOUDS } from './volumeShader.ts';

/** Vai antes do `main` da cor. Usa \`uDepth\` e \`uRange\` de post.ts. */
export const LAYER_HEAD = /* glsl */ `
uniform sampler2D uVolume;
uniform sampler2D uVolumeEnd;
uniform sampler2D uSparks;
uniform sampler2D uHalfZ;
uniform highp sampler3D uCloud;
uniform vec4 uVeil[${MAX_CLOUDS}];
/** Quantas sombras estão em uso, no começo da lista. */
uniform int uVeils;
uniform vec3 uSunDir;
uniform mat4 uCamera;
uniform vec2 uTan;
uniform float uMetre;
uniform float uTime;
uniform vec4 uGhost;
/** Fumaça no ponto da tela, sem vazar de uma superfície para outra. O que está atrás da nuvem não conta como outra superfície. */
vec4 volumeAt(vec2 at, float z) {
  ivec2 top = textureSize(uVolume, 0) - 1;
  // Fora das nuvens, ou atrás de fumaça cheia, a leitura simples basta.
  vec4 quick = texture(uVolume, at * 0.5 / vec2(top + 1));
  if (quick.a > 0.999 || (quick.a < 0.001 && texelFetch(uVolumeEnd, min(ivec2(at * 0.5), top), 0).r < z)) return quick;
  vec2 h = at * 0.5 - 0.5;
  ivec2 b = ivec2(floor(h));
  vec2 f = fract(h);
  vec4 sum = vec4(0.0);
  float w = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    ivec2 p = clamp(b + ivec2(x, y), ivec2(0), top);
    float end = texelFetch(uVolumeEnd, p, 0).r;
    float k = ((x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) + 0.002) / (0.01 + abs(min(texelFetch(uHalfZ, p, 0).r, end) - min(z, end)) / z);
    sum += texelFetch(uVolume, p, 0) * k;
    w += k;
  }
  return sum / w;
}
/** Quanto do sol e do céu a fumaça tira de uma superfície: x sol, y céu. */
vec2 cloudShade(vec3 at) {
  float sun = 1.0, close = 0.0;
  for (int i = 0; i < uVeils; i++) {
    float r = uVeil[i].w;
    vec3 p = (at - uVeil[i].xyz) / uMetre;
    float gap = length(p) - r;
    close = max(close, 1.0 - clamp(gap / 1.8, 0.0, 1.0));
    float b = dot(p, uSunDir), c = sqrt(max(0.0, dot(p, p) - b * b));
    // Só faz sombra em quem está do outro lado dela, ou dentro.
    if (c > r + 1.2 || b > r) continue;
    // A beirada da sombra acompanha os gomos e é larga: a borda da nuvem deixa passar um pouco de sol.
    c += (textureLod(uCloud, (at / uMetre - uSunDir * b) * 0.13, 1.0).b - 0.5) * 1.7;
    sun *= mix(0.06, 1.0, smoothstep(r - 0.55, r + 0.75, c)) + 0.94 * smoothstep(-0.4, 1.0, b / r) * (1.0 - smoothstep(r - 0.55, r + 0.75, c));
  }
  return vec2(min(sun, 1.0), 1.0 - 0.45 * close * close);
}
`;

/** No lugar da cor pronta do mundo: \`c\` já tem oclusão e poeira, \`z\` a profundidade e \`scene.a\` a parte de luz direta. */
export const LAYER_WORLD = /* glsl */ `
  {
    vec4 v = volumeAt(gl_FragCoord.xy, z);
    if (d < 1.0 && v.a > 0.004 && uVeils > 0) {
      vec3 at = (uCamera * vec4((gl_FragCoord.xy / vec2(textureSize(uScene, 0)) * 2.0 - 1.0) * uTan * z, -z, 1.0)).xyz;
      vec2 shade = cloudShade(at);
      float direct = clamp(scene.a, 0.0, 1.0);
      c *= direct * shade.x + (1.0 - direct) * shade.y;
    }
    c = c * v.a + v.rgb;
    vec4 s = texelFetch(uSparks, px, 0);
    c = c * (1.0 - s.a) + s.rgb;
  }
`;

/** Arma na mão: só um véu, para a mira não sumir dentro da fumaça. */
export const LAYER_HAND = /* glsl */ `{
    eye = pow(eye, 0.35);
    c = mix(c, uGhost.rgb, uGhost.w);
  }`;

/** Leitura do primeiro nível do brilho: o clarão e o fogo também brilham, e o que a fumaça tapa não. A camada entra com uma leitura só por ponto. */
export const LAYER_TAP = /* glsl */ `
uniform sampler2D uVolume;
uniform sampler2D uSparks;
vec4 veil, spark;
vec3 tap(vec2 o) { return min((texture(uFrom, vUv + o * uTexel).rgb * veil.a + veil.rgb) * (1.0 - spark.a) + spark.rgb, vec3(48.0)); }`;
/** Vai no começo do \`main\` desse nível. */
export const LAYER_TAP_READ = '  veil = texture(uVolume, vUv);\n  spark = texture(uSparks, vUv);\n';
