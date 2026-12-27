// Fogo do molotov: o raio anda pela fatia entre o piso de verdade e o topo da fumaça quente, e as línguas saem do ruído de nuvem
// esticado para cima. Medidas em metros a partir do centro da esfera do fogo.
import { GI_HEAD } from '../gi.ts';
import { GROUND_HEAD } from './ground.ts';
import { GLARE_HEAD, HEAD, MARCH_HEAD, num } from './volumeShader.ts';

/** Altura do centro da esfera do fogo sobre o piso. */
export const FIRE_RISE = 1.1;
/** Até onde sobem a chama e a fumaça quente, a partir do piso. */
const FIRE_TOP = 3.1;

/**
 * Molotov. `uShape`: raio, força, idade, semente. `uMore`: linha do piso, meio lado da grade, fumaça quente, estouro da garrafa.
 * `uPlume`: piso mais baixo e mais alto da mancha.
 */
export const FIRE_MARCH = /* glsl */ `${HEAD}${MARCH_HEAD}${GLARE_HEAD}#define varying in
${GI_HEAD}
uniform sampler3D uLightTex;
uniform vec3 uLightMin;
uniform vec3 uLightSize;
uniform vec3 uHaze;
${GROUND_HEAD}/**
 * Cor da chama: vermelho escuro na ponta, laranja no corpo, dourado no coração. A curva da câmera (tone.ts) lava o que passa de
 * uma vez e meia o branco: a força fica baixa no corpo, e só o miolo mais quente estoura.
 */
vec3 flame(float k) {
  vec3 c = mix(vec3(0.95, 0.075, 0.0), vec3(1.0, 0.175, 0.003), ramp(0.03, 0.4, k));
  c = mix(c, vec3(1.0, 0.42, 0.025), ramp(0.36, 0.95, k));
  return c * (0.62 + 1.3 * k + 2.4 * k * k * k * k);
}
void main() {
  int s = uSlot;
  vec3 eye, ray;
  vec2 span;
  float slant, exit;
  if (!slab(s, eye, ray, span, slant, exit)) discard;
  float R = uShape[s].x, power = uShape[s].y, burst = uMore[s].w, sooty = uMore[s].z;
  // O fogo é baixo: o raio só anda na fatia entre o piso e o topo da fumaça quente.
  vec2 lid = uPlume[s].xy - ${num(FIRE_RISE)} + vec2(-0.05, ${num(FIRE_TOP)});
  float a0 = (lid.x - eye.y) / ray.y, b0 = (lid.y - eye.y) / ray.y;
  span = vec2(max(span.x, min(a0, b0)), min(span.y, max(a0, b0)));
  if (span.x >= span.y) discard;
  vec3 home = uBall[s].xyz / uMetre;
  vec3 around = uGi > 0.5 ? giLight(uBall[s].xyz).rgb : uHaze * 0.35;
  float thin = max(0.095, span.x * 0.0065);
  float t = span.x + thin * tile(ivec2(gl_FragCoord.xy));
  vec3 light = vec3(0.0);
  float T = 1.0, far = 0.0, weight = 0.0, end = exit, last = span.x, gain = glare();
  for (int i = 0; i < 46; i++) {
    if (t >= span.y) break;
    if (T < 0.04) { end = t; break; }
    vec3 p = eye + ray * t, w = home + p;
    vec2 g = groundAt(p.xz, uMore[s].x, uMore[s].y);
    float h = p.y + ${num(FIRE_RISE)} - g.x, go = thin;
    // Moitas de fogo: em cada lugar a chama tem uma altura, e ela muda devagar.
    vec4 slow = textureLod(uCloud, vec3(w.x * 0.21, uTime * 0.21, w.z * 0.21), 0.0);
    float base = ramp(0.0, 0.75, R - g.y + (slow.b - 0.5) * 1.1);
    if (base * power < 0.01 || h > ${num(FIRE_TOP)}) { t += thin * 2.5; continue; }
    float clump = ramp(0.2, 0.92, 1.0 - slow.r);
    // Quando a garrafa quebra, a gasolina no ar sobe numa labareda só, mais alta no meio.
    float tall = (0.3 + 0.7 * base) * mix(0.4, 1.0, power) * (0.2 + 1.35 * clump + burst * (0.8 + 2.4 * ramp(1.7, 0.0, g.y)));
    float k = max(h, 0.0) / tall;
    float dense = 0.0, hold = 1.0;
    vec3 c = vec3(0.0);
    if (k < 1.5 && h > -0.12) {
      // Quanto mais alto, mais a língua dança; e ela sobe mais depressa do que o corpo do fogo anda.
      vec2 sway = (textureLod(uCloud, vec3(w.x * 0.27, w.y * 0.17 - uTime * 0.46, w.z * 0.27), 0.0).ba - 0.5) * 0.95 * h;
      vec2 q = w.xz + sway;
      float wide = textureLod(uCloud, vec3(q.x * 0.62, w.y * 0.17 - uTime * 0.6, q.y * 0.62), 0.0).r;
      float fine = textureLod(uCloud, vec3(q.y * 1.3 + 0.3, w.y * 0.36 - uTime * 1.2, q.x * 1.3), 0.0).g;
      float n = 1.0 - wide * 0.64 - fine * 0.36;
      // Entre as moitas e na beirada a chama se parte em línguas soltas, e o chão aparece entre elas.
      // Quando acaba, ele rareia: sobram labaredas soltas aqui e ali, e não uma película no chão.
      float f = n * 1.7 - 0.7 - k * 0.7 + 0.32 * clump + 0.3 * burst - 0.5 * (1.0 - base) - 0.85 * (1.0 - power);
      // Rente ao chão a chama é mais fina e mais vermelha; o coração da língua fica um palmo acima.
      float heart = ramp(-0.05, 0.24, h);
      dense = ramp(0.0, 0.24, f) * (3.6 + 3.8 * heart);
      float heat = clamp(f * (0.7 + 0.5 * heart) - 0.02 - 0.2 * k, 0.0, 1.0);
      c = flame(heat) * gain;
      // A ponta só soma luz; quem tapa o fundo é o corpo da chama.
      hold = mix(0.3, 1.0, ramp(0.02, 0.4, heat));
    } else go = min(thin * 3.0, max(thin, (k - 1.45) * tall));
    // Fuligem em cima das línguas, acesa por baixo.
    float up = ramp(0.45, 1.25, h) * (1.0 - ramp(1.7, ${num(FIRE_TOP)}, h));
    if (up * sooty > 0.01) {
      float puff = textureLod(uCloud, vec3(w.x * 0.2, w.y * 0.15 - uTime * 0.24, w.z * 0.2), 0.0).r;
      float soot = up * sooty * base * power * ramp(0.55, 0.1, puff) * 0.85;
      vec3 lit = vec3(0.075, 0.07, 0.066) * around + vec3(1.0, 0.22, 0.02) * 0.4 * gain * power * exp(-h * 1.7);
      c = (c * dense + lit * soot) / max(1e-4, dense + soot);
      hold = (hold * dense + soot) / max(1e-4, dense + soot);
      dense += soot;
    }
    if (dense > 0.003) {
      float a = 1.0 - exp(-dense * go);
      light += T * a * c;
      far += T * a * t;
      weight += T * a;
      T *= 1.0 - a * hold;
      last = t + go;
    }
    t += go;
  }
  if (weight <= 0.0) discard;
  // Depois da última chama nada mais importa, a não ser que uma superfície tenha cortado o raio no meio dela.
  if (last < span.y) end = min(end, last);
  // Chama nunca tapa de todo: a simulação enxerga através do fogo.
  finish(light, mix(T, 1.0, 0.06), far / weight / slant, end, slant);
}`;
