// Pós-processamento da partida: a cena é desenhada em luz linear (sem teto) e só no fim vira cor de tela.
// Ordem: mundo → oclusão de contato e luz no ar, em resolução menor → arma na mão → brilho → cor → tela.
// O alvo da cena tem resolução própria, com teto de pontos; a última passada leva a imagem ao tamanho do canvas.
// Sem alvo em ponto flutuante, ou em qualidade baixa, tudo vai direto para o canvas com a mesma curva.
import * as THREE from 'three';
import type { LightUniforms, Quality } from './environment.ts';
import { LAYER_HAND, LAYER_HEAD, LAYER_TAP, LAYER_TAP_READ, LAYER_WORLD } from './fx/composite.ts';
import { NOISE_HEAD } from './noise.ts';
import type { Rehearsal } from './rehearsal.ts';
import { EYE_OPEN, TONE_CURVE } from './tone.ts';

const VERTEX = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DShadow;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
`;

/** A arma na mão ocupa esta fatia do começo da profundidade: passa na frente do mundo sem apagar a dele. */
const HAND_DEPTH = 0.04;

/** Profundidade em unidades da cena, na metade da resolução. A arma na mão conta como fundo: não escurece a parede ao lado dela. */
const LINEAR_DEPTH = /* glsl */ `${HEAD}
uniform sampler2D uDepth;
uniform vec2 uRange;
uniform float uHand;
void main() {
  float d = texelFetch(uDepth, min(ivec2(gl_FragCoord.xy) * 2, textureSize(uDepth, 0) - 1), 0).r;
  if (uHand > 0.5 && d <= ${HAND_DEPTH.toFixed(3)}) d = 1.0;
  outColor = vec4(uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x)), 0.0, 0.0, 1.0);
}`;

const SCREEN = /* glsl */ `
uniform sampler2D uZ;
uniform vec2 uTan;
uniform float uMetre;
const float PI = 3.14159265;
float tile(ivec2 p) {
  // Matriz de Bayer 4x4: cada bloco usa as 16 fases uma vez, e a média de 4x4 seguinte cancela o ruído por inteiro.
  const float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[(p.x & 3) + (p.y & 3) * 4] + 0.5) / 16.0;
}
`;

/** Oclusão de contato (GTAO), na metade da resolução: oclusão em r, profundidade em g. */
const OCCLUSION = /* glsl */ `${HEAD}${SCREEN}
#define TAPS 5
uniform float uPixels;
vec3 at(ivec2 p, vec2 size) {
  p = clamp(p, ivec2(0), ivec2(size) - 1);
  float z = texelFetch(uZ, p, 0).r;
  return vec3(((vec2(p) + 0.5) / size * 2.0 - 1.0) * uTan * z, -z);
}
float near(float len, float reach) { return min(1.0, max(0.0, 1.0 - len / reach) * 1.35); }
float occlusion(ivec2 px, vec2 size, vec3 P) {
  float reach = 0.75 * uMetre;
  float radius = min(reach / -P.z * uPixels, 72.0);
  if (radius < 1.5) return 1.0;
  vec3 r = at(px + ivec2(1, 0), size) - P, l = P - at(px - ivec2(1, 0), size);
  vec3 u = at(px + ivec2(0, 1), size) - P, d = P - at(px - ivec2(0, 1), size);
  // Na borda da tela só existe um dos vizinhos.
  vec3 dx = px.x == 0 || (abs(r.z) < abs(l.z) && px.x < int(size.x) - 1) ? r : l;
  vec3 dy = px.y == 0 || (abs(u.z) < abs(d.z) && px.y < int(size.y) - 1) ? u : d;
  vec3 N = normalize(cross(dx, dy));
  vec3 V = normalize(-P);
  float start = tile(px.yx + ivec2(1, 2));
  float phi = tile(px) * PI;
  vec2 w = vec2(cos(phi), sin(phi));
  vec3 D = vec3(w, 0.0);
  vec3 ortho = D - dot(D, V) * V;
  vec3 axis = normalize(cross(ortho, V));
  vec3 flatN = N - axis * dot(N, axis);
  float len = max(length(flatN), 1e-4);
  float cosN = clamp(dot(flatN, V) / len, 0.0, 1.0);
  float n = sign(dot(ortho, flatN)) * acos(cosN);
  // Horizonte de cada lado, em cosseno contra a direção do olho. Começa no plano da própria superfície.
  float lowA = cos(n + PI * 0.5), lowB = cos(n - PI * 0.5);
  float hA = lowA, hB = lowB;
  for (int i = 0; i < TAPS; i++) {
    float k = (float(i) + start) / float(TAPS);
    ivec2 o = ivec2(round(w * (1.0 + radius * k * k)));
    vec3 a = at(px + o, size) - P;
    vec3 b = at(px - o, size) - P;
    float la = max(length(a), 1e-4), lb = max(length(b), 1e-4);
    hA = max(hA, mix(lowA, dot(a, V) / la, near(la, reach)));
    hB = max(hB, mix(lowB, dot(b, V) / lb, near(lb, reach)));
  }
  float a0 = -acos(clamp(hB, -1.0, 1.0));
  float a1 = acos(clamp(hA, -1.0, 1.0));
  return clamp(len * 0.25 * ((cosN + 2.0 * a0 * sin(n) - cos(2.0 * a0 - n)) + (cosN + 2.0 * a1 * sin(n) - cos(2.0 * a1 - n))), 0.0, 1.0);
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec2 size = vec2(textureSize(uZ, 0));
  vec3 P = at(px, size);
  float fade = smoothstep(62.0 * uMetre, 30.0 * uMetre, -P.z);
  outColor = vec4(fade > 0.0 ? mix(1.0, occlusion(px, size, P), fade) : 1.0, -P.z, 0.0, 1.0);
}`;

/** Luz do sol e do céu espalhada na poeira do ar, em um quarto da resolução: cor em rgb, profundidade em a. */
const DUST = /* glsl */ `${HEAD}${SCREEN}
#define STEPS 14
uniform mat4 uCamera;
uniform sampler2DShadow uShadow;
uniform mat4 uShadowMatrix;
uniform sampler3D uLightTex;
uniform vec3 uLightMin;
uniform vec3 uLightSize;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uHaze;
uniform float uDust;
uniform float uFloor;
uniform float uTime;
${NOISE_HEAD}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 fine = textureSize(uZ, 0);
  ivec2 q = min(px * 2 + 1, fine - 1);
  float z = texelFetch(uZ, q, 0).r;
  vec3 eye = uCamera[3].xyz;
  vec3 ray = (uCamera * vec4(((vec2(q) + 0.5) / vec2(fine) * 2.0 - 1.0) * uTan * z, -z, 0.0)).xyz;
  float len = length(ray);
  ray /= len;
  float far = min(len, 42.0 * uMetre);
  float c = dot(ray, uSunDir);
  // Espalha para a frente (contra o sol o ar acende) com um fundo igual para todo lado.
  float g = 0.72;
  float phase = 0.55 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.25 + 0.22;
  float start = tile(px);
  vec3 sum = vec3(0.0);
  float last = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float k = (float(i) + start) / float(STEPS);
    float t = far * k * (0.35 + 0.65 * k);
    float next = float(i + 1) / float(STEPS);
    next = far * next * (0.35 + 0.65 * next);
    vec3 p = eye + ray * t;
    vec4 s = uShadowMatrix * vec4(p, 1.0);
    vec3 m = s.xyz / s.w;
    float lit = any(lessThan(m, vec3(0.0))) || any(greaterThan(m, vec3(1.0))) ? 1.0 : textureLod(uShadow, vec3(m.xy, m.z - 0.0006), 0.0);
    float sky = texture(uLightTex, (p - uLightMin) / uLightSize).r;
    // Lugar fechado tem poeira parada; a céu aberto o vento leva.
    float shut = 1.0 - smoothstep(0.12, 0.8, sky);
    float body = 0.22 + 1.7 * shut;
    body *= exp(-max(0.0, p.y - uFloor) / (9.0 * uMetre));
    if (shut > 0.05) body *= 0.55 + 0.9 * vnoise(p * (0.8 / uMetre) + vec3(uTime * 0.05, uTime * 0.02, uTime * 0.035));
    sum += (uSun * lit * phase + uHaze * sky * 0.16) * body * (next - last);
    last = next;
  }
  outColor = vec4(sum * uDust / uMetre, z);
}`;

/** Média das 16 fases do ruído, só entre pontos da mesma superfície. `deep` diz em que canal está a profundidade. */
const smoothPass = (deep: 'g' | 'a') => /* glsl */ `${HEAD}
uniform sampler2D uFrom;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(uFrom, 0) - 1;
  float z = texelFetch(uFrom, px, 0).${deep};
  vec4 sum = vec4(0.0);
  float w = 0.0;
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec4 s = texelFetch(uFrom, clamp(px + ivec2(x, y), ivec2(0), top), 0);
    float k = max(1e-3, 1.0 - abs(s.${deep} - z) / (0.05 * z + 0.02));
    sum += s * k;
    w += k;
  }
  outColor = sum / w;
  outColor.${deep} = z;
}`;

const BLOOM_DOWN = /* glsl */ `${HEAD}
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uFirst;
vec3 tap(vec2 o) { return min(texture(uFrom, vUv + o * uTexel).rgb, vec3(48.0)); }
float weight(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 group(vec3 a, vec3 b, vec3 c, vec3 d) {
  if (uFirst < 0.5) return (a + b + c + d) * 0.25;
  // No primeiro nível, um ponto muito claro pesa menos: sem isto a faísca vira quadrado piscando.
  vec4 w = vec4(weight(a), weight(b), weight(c), weight(d));
  return (a * w.x + b * w.y + c * w.z + d * w.w) / (w.x + w.y + w.z + w.w);
}
void main() {
  vec3 a = tap(vec2(-2, 2)), b = tap(vec2(0, 2)), c = tap(vec2(2, 2));
  vec3 d = tap(vec2(-2, 0)), e = tap(vec2(0)), f = tap(vec2(2, 0));
  vec3 g = tap(vec2(-2, -2)), h = tap(vec2(0, -2)), i = tap(vec2(2, -2));
  vec3 j = tap(vec2(-1, 1)), k = tap(vec2(1, 1)), l = tap(vec2(-1, -1)), m = tap(vec2(1, -1));
  outColor = vec4(group(j, k, l, m) * 0.5 + (group(a, b, d, e) + group(b, c, e, f) + group(d, e, g, h) + group(e, f, h, i)) * 0.125, 1.0);
}`;

const BLOOM_UP = /* glsl */ `${HEAD}
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uGain;
vec3 tap(float x, float y) { return texture(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = tap(0.0, 0.0) * 4.0;
  c += (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0;
  c += tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  outColor = vec4(c / 16.0 * uGain, 1.0);
}`;

/**
 * Claridade média do quadro, em log2, com mais peso no centro. O alvo tem um ponto só e guarda a medida anterior:
 * o alfa diz quanto da nova entra, e o olho se acostuma aos poucos.
 */
const METER = /* glsl */ `${HEAD}
uniform sampler2D uFrom;
uniform float uRate;
void main() {
  vec2 sum = vec2(0.0);
  for (int y = 0; y < 8; y++) for (int x = 0; x < 12; x++) {
    vec2 p = (vec2(x, y) + 0.5) / vec2(12.0, 8.0);
    vec2 d = p - 0.5;
    float w = exp(-dot(d, d) * 3.5);
    sum += vec2(log2(max(dot(textureLod(uFrom, p, 0.0).rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3)), 1.0) * w;
  }
  outColor = vec4(vec3(sum.x / sum.y), uRate);
}`;

const LEVELS = 6;
/** Peso de cada nível do brilho ao subir, e a soma deles: o borrão final tem a mesma energia da imagem. */
const RISE = 0.85;
const TOTAL = Array.from({ length: LEVELS }, (_, i) => RISE ** i).reduce((a, b) => a + b);


/**
 * Luz linear → cor de tela, no tamanho da cena. Aqui entram oclusão e poeira, que não tocam a arma na mão.
 * O alfa da cena diz quanto da cor é luz direta, que a oclusão não escurece. Sai a claridade em a.
 */
const COLOR = /* glsl */ `${HEAD}
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform sampler2D uShade;
uniform sampler2D uDust;
uniform sampler2D uBloom;
uniform sampler2D uMeter;
uniform vec2 uRange;
uniform float uHand;
uniform float uBloomMix;
uniform float uExposure;
uniform vec3 uTint;
${TONE_CURVE}
vec3 encode(vec3 c) { return mix(1.055 * pow(max(c, vec3(1e-6)), vec3(0.41666)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
/** Amostra uma imagem menor sem misturar superfícies: quem está em outra profundidade quase não conta. */
#define SPREAD(tex, ratio, deep, result) { \\
  ivec2 top = textureSize(tex, 0) - 1; \\
  vec2 h = gl_FragCoord.xy * ratio - 0.5; \\
  ivec2 b = ivec2(floor(h)); \\
  vec2 f = fract(h); \\
  vec4 sum = vec4(0.0); \\
  float w = 0.0; \\
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) { \\
    vec4 s = texelFetch(tex, clamp(b + ivec2(x, y), ivec2(0), top), 0); \\
    float k = ((x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) + 0.02) / (0.004 + abs(s.deep - z) / z); \\
    sum += s * k; \\
    w += k; \\
  } \\
  result = sum / w; \\
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 scene = texelFetch(uScene, px, 0);
  vec3 c = max(scene.rgb, vec3(0.0));
  float d = texelFetch(uDepth, px, 0).r;
  float eye = ${EYE_OPEN};
  // A arma tem luz própria, já dosada pelo lugar: o olho mexe pouco nela.
  if (uHand > 0.5 && d <= ${HAND_DEPTH.toFixed(3)}) eye = pow(eye, 0.35);
  else {
    float z = uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x));
    vec4 shade, dust;
    SPREAD(uShade, 0.5, g, shade)
    SPREAD(uDust, 0.25, a, dust)
    c = c * mix(shade.r, 1.0, clamp(scene.a, 0.0, 1.0)) + dust.rgb;
  }
  c = mix(c, texture(uBloom, vUv).rgb / ${TOTAL.toFixed(4)}, uBloomMix);
  c = encode(rtmTone(c * uExposure * eye * uTint));
  outColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}`;

/** Leva a imagem ao tamanho do canvas: bicúbica, borda dura alisada, nitidez no resto, vinheta e grão. */
const SCREEN_OUT = /* glsl */ `${HEAD}
uniform sampler2D uImage;
uniform float uTime;
void main() {
  vec2 size = vec2(textureSize(uImage, 0));
  vec2 texel = 1.0 / size;
  // Catmull-Rom com 5 leituras: as pontas do quadrado quase não pesam e ficam de fora.
  vec2 at = vUv * size;
  vec2 mid = floor(at - 0.5) + 0.5;
  vec2 f = at - mid;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 p0 = (mid - 1.0) * texel, p3 = (mid + 2.0) * texel, p12 = (mid + w2 / w12) * texel;
  vec4 c = texture(uImage, p12) * (w12.x * w12.y);
  c += texture(uImage, vec2(p12.x, p0.y)) * (w12.x * w0.y) + texture(uImage, vec2(p12.x, p3.y)) * (w12.x * w3.y);
  c += texture(uImage, vec2(p0.x, p12.y)) * (w0.x * w12.y) + texture(uImage, vec2(p3.x, p12.y)) * (w3.x * w12.y);
  c /= w12.x * w12.y + w12.x * w0.y + w12.x * w3.y + w0.x * w12.y + w3.x * w12.y;
  vec4 m = texture(uImage, vUv);
  vec4 n = texture(uImage, vUv + vec2(0.0, texel.y)), s = texture(uImage, vUv - vec2(0.0, texel.y));
  vec4 e = texture(uImage, vUv + vec2(texel.x, 0.0)), w = texture(uImage, vUv - vec2(texel.x, 0.0));
  vec4 low = min(m, min(min(n, s), min(e, w))), high = max(m, max(max(n, s), max(e, w)));
  float range = high.a - low.a;
  if (range > max(0.05, high.a * 0.16)) {
    // Borda dura entre claro e escuro (a média do multiamostrado acontece antes da curva): mistura ao longo dela.
    vec2 dir = vec2(s.a - n.a, e.a - w.a);
    dir /= max(max(abs(dir.x), abs(dir.y)), 1e-4);
    vec4 along = (texture(uImage, vUv + dir * texel * 0.5) + texture(uImage, vUv - dir * texel * 0.5)) * 0.5;
    c = along.a > low.a && along.a < high.a ? mix(clamp(c, low, high), along, 0.7) : clamp(c, low, high);
  } else {
    // Longe da borda, um pouco de nitidez, sem passar do que já existe em volta.
    c = clamp(c + (c - (n + s + e + w) * 0.25) * 0.6, low - 0.012, high + 0.012);
  }
  float r = length((vUv - 0.5) * vec2(1.1, 1.0));
  c.rgb *= 1.0 - 0.16 * smoothstep(0.42, 0.86, r);
  // Grão fino: esconde os degraus de 8 bits no céu e na parede lisa.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * floor(fract(uTime) * 24.0), vec2(0.06711056, 0.00583715)))) - 0.5;
  c.rgb += grain * (0.006 + 0.012 * (1.0 - smoothstep(0.0, 0.7, c.a)));
  outColor = vec4(c.rgb, 1.0);
}`;

type Uniforms = Record<string, THREE.IUniform>;

/** Troca um trecho do shader e reclama se ele mudou de forma. */
const swap = (shader: string, from: string, to: string): string => {
  if (!shader.includes(from)) throw new Error(`post.ts: falta "${from}" no shader`);
  return shader.replace(from, to);
};
/** Cor e primeiro nível do brilho com fumaça, fogo e partículas por cima do mundo (fx/composite.ts). */
const COLOR_LAYER = swap(swap(swap(COLOR, 'void main() {', `${LAYER_HEAD}\nvoid main() {`), '+ dust.rgb;', `+ dust.rgb;${LAYER_WORLD}`), 'eye = pow(eye, 0.35);', LAYER_HAND);
const DOWN_LAYER = swap(swap(BLOOM_DOWN, 'vec3 tap(vec2 o) { return min(texture(uFrom, vUv + o * uTexel).rgb, vec3(48.0)); }', LAYER_TAP), 'void main() {\n', `void main() {\n${LAYER_TAP_READ}`);

/** O que o pós entrega para desenhar por cima do mundo. */
export interface ScreenView {
  camera: THREE.PerspectiveCamera;
  /** Profundidade em unidades da cena, na metade da resolução. */
  z: THREE.Texture;
  /** Profundidade crua, no tamanho da cena. */
  depth: THREE.Texture | null;
  tan: THREE.Vector2;
  /** Claridade média da tela, que o olho segue. */
  meter: THREE.Texture;
}

/** Efeitos desenhados entre o mundo e a cor. Sem nada na tela, nenhum passo a mais roda. */
export interface PostLayer {
  /** Vale depois de `draw`: há algo para juntar neste quadro. */
  readonly on: boolean;
  readonly uniforms: Uniforms;
  /** `scale` abaixo de 1: a placa de vídeo não acompanha, e o que tiver versão leve usa a leve. */
  setSize(width: number, height: number, scale?: number): void;
  draw(view: ScreenView): void;
  /** Pede já cada programa, e devolve como desenhar cada um uma vez em miniatura, atrás da tela de carregamento. */
  rehearse(rehearsal: Rehearsal): () => Promise<void>;
}

export interface PostOptions {
  quality: Quality;
  metre: number;
  sun: THREE.DirectionalLight;
  light: LightUniforms;
  /** Cor do ar do mapa. */
  haze: THREE.ColorRepresentation;
  /** Quanta poeira há no ar; 0 desliga o passo. */
  dust: number;
  /** Altura do piso mais baixo: a poeira fica perto do chão. */
  floor: number;
}

/** Pontos da cena em luz linear: 4 amostras de 8 bytes cada um, então é a banda da placa que manda. */
const SCENE_BUDGET = 1.9e6;
const SAMPLES = 4;

export class PostPipeline {
  /** Falso: desenho direto no canvas. */
  readonly enabled: boolean;
  /** Quanto do brilho espalhado entra na imagem. */
  bloom = 0.055;
  readonly tint = new THREE.Vector3(1, 1, 1);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly options: PostOptions;
  private readonly scene = new THREE.Scene();
  private readonly lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private hdr: THREE.WebGLRenderTarget | null = null;
  private z: THREE.WebGLRenderTarget | null = null;
  private shade: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private dust: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private image: THREE.WebGLRenderTarget | null = null;
  private mips: THREE.WebGLRenderTarget[] = [];
  private meter: THREE.WebGLRenderTarget | null = null;
  private readonly materials: Record<'depth' | 'shade' | 'shadeSmooth' | 'dust' | 'dustSmooth' | 'down' | 'up' | 'meter' | 'color' | 'screen', THREE.RawShaderMaterial>;
  private layer: { draw: PostLayer; color: THREE.RawShaderMaterial; down: THREE.RawShaderMaterial } | null = null;

  constructor(renderer: THREE.WebGLRenderer, options: PostOptions) {
    this.renderer = renderer;
    this.options = options;
    this.enabled = options.quality === 'high' && renderer.extensions.has('EXT_color_buffer_float');
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const make = (fragmentShader: string, uniforms: Uniforms, extra: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
    });
    const { light, metre } = options;
    const range = { value: new THREE.Vector2(0.1, 1000) };
    const eye = { uZ: { value: null }, uTan: { value: new THREE.Vector2() }, uMetre: { value: metre } };
    this.materials = {
      depth: make(LINEAR_DEPTH, { uDepth: { value: null }, uRange: range, uHand: { value: 0 } }),
      shade: make(OCCLUSION, { ...eye, uPixels: { value: 400 } }),
      shadeSmooth: make(smoothPass('g'), { uFrom: { value: null } }),
      dust: make(DUST, {
        ...eye, uCamera: { value: new THREE.Matrix4() }, uShadow: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() },
        uLightTex: light.uLightTex, uLightMin: light.uLightMin, uLightSize: light.uLightSize, uNoise: light.uNoise,
        uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Color(options.haze) },
        uDust: { value: 0 }, uFloor: { value: options.floor }, uTime: { value: 0 },
      }),
      dustSmooth: make(smoothPass('a'), { uFrom: { value: null } }),
      down: make(BLOOM_DOWN, { uFrom: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }),
      up: make(BLOOM_UP, { uFrom: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, {
        transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
      meter: make(METER, { uFrom: { value: null }, uRate: { value: 1 } }, {
        transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
      color: make(COLOR, {
        uScene: { value: null }, uDepth: { value: null }, uShade: { value: null }, uDust: { value: null }, uBloom: { value: null }, uMeter: { value: null },
        uRange: range, uHand: { value: 0 }, uBloomMix: { value: 0 }, uExposure: { value: 1 }, uTint: { value: this.tint },
      }),
      screen: make(SCREEN_OUT, { uImage: { value: null }, uTime: { value: 0 } }),
    };
    this.quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, this.materials.screen);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.scene.matrixWorldAutoUpdate = false;
  }

  /** Onde a cena é desenhada: os programas precisam ser compilados com este alvo ligado. */
  get target(): THREE.WebGLRenderTarget | null {
    return this.hdr;
  }

  /** Liga a camada de efeitos. Antes de `rehearse`. */
  attach(draw: PostLayer): void {
    const version = (from: THREE.RawShaderMaterial, fragmentShader: string) => {
      const m = from.clone();
      m.fragmentShader = fragmentShader;
      // Os mesmos uniformes da versão sem efeitos: quem escreve em um escreve no outro.
      m.uniforms = { ...from.uniforms, ...draw.uniforms };
      return m;
    };
    this.layer = { draw, color: version(this.materials.color, COLOR_LAYER), down: version(this.materials.down, DOWN_LAYER) };
    if (this.hdr) draw.setSize(this.hdr.width, this.hdr.height);
  }

  /** `width` e `height` são os do canvas; `scale` é o que o governador de resolução tira da cena. */
  setSize(width: number, height: number, scale = 1): void {
    if (!this.enabled) return;
    const fit = Math.min(1, Math.sqrt(SCENE_BUDGET / Math.max(1, width * height))) * scale;
    const [w, h] = [Math.max(16, Math.round(width * fit)), Math.max(16, Math.round(height * fit))];
    if (this.hdr?.width === w && this.hdr.height === h) return;
    if (!this.hdr) {
      const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type);
      depthTexture.format = THREE.DepthStencilFormat;
      this.hdr = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: SAMPLES, stencilBuffer: true, depthTexture, resolveStencilBuffer: false });
      const plain = { depthBuffer: false, type: THREE.HalfFloatType } as const;
      const exact = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
      this.z = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, type: THREE.FloatType, format: THREE.RedFormat, ...exact });
      this.shade = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { ...plain, ...exact, format: THREE.RGFormat })) as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
      this.dust = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { ...plain, ...exact })) as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
      this.image = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
      this.mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, plain));
      this.meter = new THREE.WebGLRenderTarget(1, 1, { ...plain, ...exact });
    }
    const part = (k: number): [number, number] => [Math.max(2, Math.ceil(w / k)), Math.max(2, Math.ceil(h / k))];
    // As amostras não mudam com a escala: baixar para 2 poupava 1 ms e fazia a placa remontar todos os desenhos, uns 370 ms de tela parada.
    this.hdr.setSize(w, h);
    this.image!.setSize(w, h);
    this.z!.setSize(...part(2));
    this.shade!.forEach((t) => t.setSize(...part(2)));
    this.dust!.forEach((t) => t.setSize(...part(4)));
    this.mips.forEach((t, i) => t.setSize(...part(2 ** (i + 1))));
    this.layer?.draw.setSize(w, h, scale);
  }

  /** Liga o alvo da cena só durante `work`: compilar para o canvas gera outro programa, e o certo nasceria no meio do jogo. */
  through<T>(work: () => T): T {
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.hdr);
    try {
      return work();
    } finally {
      this.renderer.setRenderTarget(before);
    }
  }

  private pass(material: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.lens);
  }

  /**
   * Começo do quadro: tudo que for desenhado a seguir vai para o alvo em luz linear. Com `handNext`, a arma na mão vem logo depois do
   * mundo: o three junta as amostras no fim de todo render(), e fazer isso uma vez só, depois dela, poupa uns 10% do quadro.
   */
  begin(handNext = false): void {
    const { hdr } = this;
    if (hdr) hdr.samples = SAMPLES;
    this.renderer.setRenderTarget(hdr);
    this.renderer.clear();
    this.materials.color.uniforms.uHand.value = this.materials.depth.uniforms.uHand.value = 0;
    if (hdr && handNext) hdr.samples = 0;
  }

  /** Depois do mundo e da arma na mão: oclusão e poeira usam a profundidade do mundo. */
  atmosphere(camera: THREE.PerspectiveCamera, time: number): void {
    if (!this.hdr) return;
    const { hdr, z, shade, dust, materials, options } = this;
    const depth = materials.depth.uniforms;
    depth.uDepth.value = hdr.depthTexture;
    depth.uRange.value.set(camera.near, camera.far);
    this.pass(materials.depth, z);
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const o = materials.shade.uniforms;
    o.uZ.value = z!.texture;
    o.uTan.value.set(tan * camera.aspect, tan);
    o.uPixels.value = z!.height / (2 * tan);
    this.pass(materials.shade, shade![0]);
    materials.shadeSmooth.uniforms.uFrom.value = shade![0].texture;
    this.pass(materials.shadeSmooth, shade![1]);
    const u = materials.dust.uniforms;
    u.uZ.value = z!.texture;
    u.uTan.value.set(tan * camera.aspect, tan);
    u.uCamera.value.copy(camera.matrixWorld);
    const { sun } = options;
    const map = sun.shadow.map;
    u.uShadow.value = map?.depthTexture ?? null;
    u.uShadowMatrix.value.copy(sun.shadow.matrix);
    u.uSun.value.copy(sun.color).multiplyScalar(sun.intensity);
    u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    u.uDust.value = map ? options.dust : 0;
    u.uTime.value = time;
    this.pass(materials.dust, dust![0]);
    materials.dustSmooth.uniforms.uFrom.value = dust![0].texture;
    this.pass(materials.dustSmooth, dust![1]);
    this.layer?.draw.draw({ camera, z: z!.texture, depth: hdr.depthTexture, tan: u.uTan.value, meter: this.meter!.texture });
  }

  /** Desenha a arma na mão por cima do mundo, no mesmo alvo e logo depois dele. */
  hand(draw: () => void): void {
    if (!this.hdr) {
      this.renderer.clearDepth();
      draw();
      return;
    }
    const gl = this.renderer.getContext();
    this.materials.color.uniforms.uHand.value = this.materials.depth.uniforms.uHand.value = 1;
    this.hdr.samples = SAMPLES;
    this.renderer.setRenderTarget(this.hdr);
    // A faixa do começo da profundidade é só dela: o mundo mais perto que o olho alcança começa depois.
    gl.depthRange(0, HAND_DEPTH);
    draw();
    gl.depthRange(0, 1);
  }

  /** Brilho e curva de cor, do alvo para o canvas. `settle` é quanto o olho se acostuma neste quadro: 1 num corte de câmera. */
  finish(time: number, settle = 1): void {
    if (!this.hdr) return;
    const { hdr, mips, materials } = this;
    const layer = this.layer?.draw.on ? this.layer : null;
    const down = materials.down.uniforms;
    let from = hdr;
    mips.forEach((mip, i) => {
      down.uFrom.value = from.texture;
      down.uTexel.value.set(1 / from.width, 1 / from.height);
      down.uFirst.value = i ? 0 : 1;
      this.pass(i || !layer ? materials.down : layer.down, mip);
      from = mip;
    });
    materials.meter.uniforms.uFrom.value = from.texture;
    materials.meter.uniforms.uRate.value = settle;
    this.pass(materials.meter, this.meter);
    const up = materials.up.uniforms;
    for (let i = mips.length - 1; i > 0; i--) {
      up.uFrom.value = mips[i].texture;
      up.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height);
      up.uGain.value = RISE;
      this.pass(materials.up, mips[i - 1]);
    }
    const c = materials.color.uniforms;
    c.uScene.value = hdr.texture;
    c.uDepth.value = hdr.depthTexture;
    c.uShade.value = this.shade![1].texture;
    c.uDust.value = this.dust![1].texture;
    c.uBloom.value = mips[0].texture;
    c.uMeter.value = this.meter!.texture;
    c.uBloomMix.value = this.bloom;
    c.uExposure.value = this.renderer.toneMappingExposure;
    this.pass(layer ? layer.color : materials.color, this.image);
    const f = materials.screen.uniforms;
    f.uImage.value = this.image!.texture;
    f.uTime.value = time;
    this.pass(materials.screen, null);
  }

  /** Pede já todos os passos, que não dependem de nada da cena, e devolve como desenhar cada um uma vez em miniatura. */
  rehearse(rehearsal: Rehearsal): () => Promise<void> {
    if (!this.hdr) return async () => {};
    const { hdr, materials: m, renderer, layer } = this;
    const ask = (material: THREE.Material) => rehearsal.request(hdr, () => {
      this.quad.material = material;
      return renderer.compile(this.scene, this.lens);
    });
    const steps: (readonly [THREE.RawShaderMaterial, THREE.WebGLRenderTarget | null])[] = [
      [m.depth, this.z], [m.shade, this.shade![0]], [m.shadeSmooth, this.shade![1]], [m.dust, this.dust![0]], [m.dustSmooth, this.dust![1]], [m.down, this.mips[0]], [m.meter, this.meter], [m.up, this.mips[0]], [m.color, this.image],
      ...(layer ? [[layer.down, this.mips[0]], [layer.color, this.image]] as const : []),
    ];
    const acts = steps.map(([material, target]) => ({ asked: ask(material), draw: (into: THREE.WebGLRenderTarget) => this.pass(material, into), target: target! }));
    // Este desenha no canvas, e o canvas estreia nos quadros inteiros do fim.
    void ask(m.screen);
    const effects = layer?.draw.rehearse(rehearsal);
    return async () => {
      for (const { asked, draw, target } of acts) await rehearsal.pass(asked, draw, target);
      await effects?.();
      renderer.setRenderTarget(null);
    };
  }

  dispose(): void {
    this.quad.geometry.dispose();
    Object.values(this.materials).forEach((m) => m.dispose());
    this.layer?.color.dispose();
    this.layer?.down.dispose();
    this.hdr?.depthTexture?.dispose();
    [this.hdr, this.z, this.image, ...(this.shade ?? []), ...(this.dust ?? []), ...this.mips, this.meter].forEach((t) => t?.dispose());
    this.hdr = null;
  }
}
