// Explosão em volume: jatos de terra retos e pontudos, bola de fogo que esfria de fora para dentro e vira fumaça escura, onda
// de poeira que rola rente ao chão e, na C4, a coluna que fica. A linha do tempo de cada parte está em `blastFrame`; aqui no
// shader, cada parte diz quantos metros o ponto está para dentro dela, e o ruído de nuvem morde a beirada.
import * as THREE from 'three';
import { GLARE_HEAD, HEAD, LIGHT_READ, MARCH_HEAD } from './volumeShader.ts';

export type BlastKind = 'he' | 'c4';

/** `reach`: raio que contém tudo; `rise`: altura do centro da grade de paredes; `size`: escala dos gomos em relação à HE. */
export const BLAST: Record<BlastKind, { reach: number; seconds: number; rise: number; size: number }> = {
  he: { reach: 6.4, seconds: 3.2, rise: 1, size: 1 },
  c4: { reach: 27, seconds: 60, rise: 6, size: 3.3 },
};

export interface BlastParts {
  /** Bola: altura do centro, raio, quanto já se desfez, calor. */
  shape: THREE.Vector4;
  /** Onda de poeira: raio da frente, altura, quanto já se desfez, altura do chão em relação ao estouro. */
  more: THREE.Vector4;
  /** Coluna: topo, largura, quanto já se desfez, inclinação do vento. */
  plume: THREE.Vector4;
  /** Jatos de terra: alcance, quanto já caíram, quanto já se desfizeram, altura do centro da grade de paredes. */
  crown: THREE.Vector4;
  reach: number;
  shade: number;
}

const ease = (rate: number, t: number): number => 1 - Math.exp(-rate * t);
const { smoothstep } = THREE.MathUtils;
/** Acima disto do chão, em metros, o estouro não levanta mais terra. */
const EARTH: readonly [number, number] = [0.8, 2.6];

/** Como a explosão está em `age` segundos. `drop`: metros do estouro até o chão embaixo dele. */
export function blastFrame(kind: BlastKind, age: number, drop: number, out: BlastParts): void {
  const { shape, more, plume, crown } = out;
  const air = smoothstep(drop, ...EARTH);
  if (kind === 'he') {
    const radius = 1.95 * ease(17, age) + 0.95 * ease(0.9, age);
    // A fumaça da granada é pouca: abre em fiapos meio segundo depois e em três some.
    shape.set(0.2 + 1.15 * ease(0.7, age), radius, 0.8 * smoothstep(age, 0.25, 2.2) + 0.2 * smoothstep(age, 1.6, BLAST.he.seconds), 1.35 * Math.exp(-age * 6.4));
    more.set(5.2 * ease(2.7, age), 0.32 + 0.8 * ease(1.7, age), Math.max(air, smoothstep(age, 0.3, 2.7)), -drop);
    crown.set(4.3 * ease(7, age), 3.2 * Math.max(0, age - 0.12) ** 2, Math.max(air, smoothstep(age, 0.28, 1.3)), BLAST.he.rise);
    plume.set(0, 0, 1, 0);
  } else {
    const radius = 7 * ease(5, age) + 4 * ease(0.4, age);
    shape.set(2 + 9 * ease(0.45, age), radius, smoothstep(age, 3, 19), 1.35 * Math.exp(-age * 1.55));
    more.set(18.5 * ease(1.25, age), 1.7 + 4.4 * ease(0.7, age), Math.max(air, smoothstep(age, 2.5, 17)), -drop);
    crown.set(15.5 * ease(2.5, age), 1.6 * Math.max(0, age - 0.4) ** 2, Math.max(air, smoothstep(age, 0.7, 3.6)), BLAST.c4.rise);
    plume.set(2 + 14 * ease(0.45, age), 2.6 + 2.6 * ease(0.3, age), 1 - 0.94 * smoothstep(age, 0.45, 2) * (1 - smoothstep(age, 24, BLAST.c4.seconds)), 3.4 * ease(0.09, age));
  }
  // Uma esfera justa gasta menos raios e dá mais detalhe à grade de luz.
  const wide = shape.x + shape.y * 1.4;
  const wave = more.z < 1 ? more.x * 1.12 + more.y : 0;
  const jets = crown.z < 1 ? crown.x * 1.1 : 0;
  const tower = plume.z < 1 ? plume.x + plume.y : 0;
  out.reach = Math.min(BLAST[kind].reach, Math.max(wide, wave, jets, tower) + 0.3);
  out.shade = shape.y * 0.8 * (1 - shape.z);
}

/**
 * `uLook`: idade, escala, sorteio e meio lado da grade de paredes. `uShape`, `uMore`, `uPlume` e `uCrown` são os de `BlastParts`.
 */
export const BLAST_DENSITY = /* glsl */ `
uniform vec4 uCrown[MAX_CLOUDS];
/** Vinco do ruído na bola, para o fogo saber onde aparecer, e na onda. */
float crease, fold;
/** 1 no meio de cada jato, 0 entre eles. Só olha a direção: por isso eles saem retos do centro. */
float fingers(vec3 dir, float seed) {
  return 1.0 - textureLod(uCloud, dir * 0.3 + seed, 0.0).r * 0.62 - textureLod(uCloud, dir.zxy * 0.47 + seed * 1.7, 0.0).g * 0.38;
}
/** Gomos, de 0 no topo a 1 no vinco. \`q\` em metros da HE. */
float churn(vec3 q, float lod) {
  q += (textureLod(uCloud, q * 0.13, lod).bar - 0.5) * vec3(1.2, 0.9, 1.2);
  vec4 mid = textureLod(uCloud, q.zxy * 0.5, lod);
  return clamp(SWELL(textureLod(uCloud, q * 0.19, lod).r) * 0.62 + mid.r * 0.3 + (mid.g - 0.4) * 0.24, 0.0, 1.0);
}
/** Metros para dentro de cada parte: x bola, y onda, z jatos, w coluna. \`gap\`: quanto dá para andar sem tocar em nenhuma. */
vec4 parts(int s, vec3 p, float lod, out float gap) {
  float age = uLook[s].x, size = uLook[s].y, seed = uLook[s].z;
  vec4 ball = uShape[s], wave = uMore[s], plume = uPlume[s], crown = uCrown[s];
  vec4 e = vec4(-9.0);
  gap = 99.0;
  crease = fold = 0.5;
  float up = p.y - wave.w;
  if (ball.z < 1.0) {
    vec3 q = p - vec3(0.0, ball.x, 0.0);
    float len = length(q), out_ = len - ball.y * 1.4;
    gap = min(gap, out_);
    if (out_ < 0.0) {
      // Nasce espetada, com um braço em cada direção, e aos poucos os braços viram gomos.
      float young = exp(-age * 5.5 / size);
      float edge = ball.y * mix(1.0, 0.42 + 1.05 * fingers(q / max(len, 1e-3), seed), young);
      // O desenho cresce junto com a bola e sobe rolando.
      float n = churn(q * (2.3 / ball.y) + vec3(seed * 9.0, -age * 0.9 / size, 0.0), lod);
      crease = n;
      e.x = edge - len - ball.y * mix(0.62, 0.3, young) * n - ball.y * ball.z * (0.3 + 1.25 * n);
    }
  }
  if (wave.z < 1.0) {
    float r = length(p.xz), thick = wave.y * 1.7;
    // Onde o chão acaba a poeira despenca: quanto mais para trás da frente, mais fundo ela já caiu.
    float low = min(2.6 * size, 0.4 * size + 0.8 * max(0.0, wave.x - r));
    float out_ = max(max(r - wave.x * 1.12 - thick * 0.3, wave.x * 0.62 - thick * 1.6 - r), max(up - wave.y * 1.3, -up - low));
    gap = min(gap, out_);
    if (out_ < 0.0) {
      vec2 dir = p.xz / max(r, 1e-3);
      // Em cada direção a frente corre um pouco mais ou um pouco menos.
      float run = 1.0 - textureLod(uCloud, vec3(dir * 0.4, seed * 3.1).xzy, lod).r;
      float x = r - wave.x * (0.74 + 0.38 * run);
      // Sobe de repente na frente e desce devagar atrás.
      float across = x > 0.0 ? x / (thick * 0.3) : -x / (thick * (1.5 + age / size));
      float tall = wave.y * (0.6 + 0.7 * run) * sqrt(max(0.0, 1.0 - across * across));
      // O desenho viaja com a frente e rola para fora.
      float roll = age * 1.1 / size;
      vec2 turn = mat2(cos(roll), -sin(roll), sin(roll), cos(roll)) * vec2(x, up - wave.y * 0.4);
      float n = churn(vec3(dir.x * (3.4 * size + turn.x), turn.y, dir.y * (3.4 * size + turn.x)) * (2.1 / size), lod);
      fold = n;
      e.y = min(tall - up, up + low) - wave.y * (0.55 * n + wave.z * (0.2 + 1.5 * n));
    }
  }
  if (crown.z < 1.0) {
    vec3 q = vec3(p.x, up + 0.12 * size + crown.y, p.z);
    float len = length(q), out_ = len - crown.x * 1.06;
    gap = min(gap, out_);
    if (out_ < 0.0) {
      vec3 dir = q / max(len, 1e-3);
      float k = len / crown.x;
      // Longe do centro só sobra o meio de cada dedo: é isso que faz a ponta. Deitado não sai nenhum.
      float need = 0.36 + 0.5 * k + 0.34 * (1.0 - ramp(0.16, 0.6, dir.y)) + 0.45 * crown.z;
      float n = churn(vec3(dir.x, dir.y * 0.4, dir.z) * 2.6 + vec3(0.0, len / size * 0.5 - age * 1.4 / size, seed * 5.0), lod);
      e.z = (fingers(dir * 1.25, seed + 0.31) - need) * len * 0.8 - size * (0.1 + 0.5 * crown.z) * n;
    }
  }
  if (plume.z < 1.0) {
    float k = clamp(up / plume.x, 0.0, 1.0);
    vec2 lean = p.xz - vec2(0.8, 0.6) * plume.w * k * k;
    // Alarga no pé, onde a poeira é puxada, e no alto, onde ela se abre.
    float wide = plume.y * (0.72 + 0.4 * k + 0.75 * exp(-k * 7.0)), r = length(lean);
    float out_ = max(r - wide * 1.1, up - plume.x * 1.04);
    gap = min(gap, out_);
    if (out_ < 0.0) {
      float n = churn(vec3(lean.x, p.y - age * 1.5, lean.y) * (1.1 / size) + seed * 4.0, lod);
      e.w = min(wide - r, plume.x - up) - wide * (0.62 * n + plume.z * (0.15 + 0.9 * n));
    }
  }
  return e;
}
/** Metros para dentro da parte que mais contém o ponto. */
float most(vec4 e) { return max(max(e.x, e.y), max(e.z, e.w)); }
/** Densidade por metro da HE de cada parte. A onda e a coluna são ralas na beirada e fecham no miolo. */
vec4 thickness(int s, vec4 e) {
  float size = uLook[s].y;
  vec4 k = 1.0 - vec4(uShape[s].z, uMore[s].z, uCrown[s].z, uPlume[s].z);
  // A onda da C4 passa e o que fica atrás dela rareia: quem está no caminho volta a ver o bomb em poucos segundos.
  float thin = size > 2.0 ? max(0.1, exp(-0.55 * max(0.0, uLook[s].x - 0.9))) : 1.0;
  // Quem está se desfazendo perde também a beirada firme.
  vec4 soft = (vec4(0.18, 0.24, 0.12, 0.3) + vec4(0.9, 0.7, 0.5, 0.5) * (1.0 - k)) * size;
  return vec4(
    ramp(0.0, soft.x, e.x) * 9.0 * k.x * sqrt(k.x),
    ramp(0.0, soft.y, e.y) * 3.4 * k.y * thin,
    ramp(0.0, soft.z, e.z) * 6.5 * k.z,
    ramp(0.0, soft.w, e.w) * 4.4 * k.w) / size;
}
/** O clarão mora dentro da bola: medido dali, ele acende a terra em volta sem lavar o próprio fogo. */
#define LAMP_NEAR(s) (0.5 + 0.8 * uShape[s].y * uShape[s].y)
float walls(int s, vec3 p) { return uLook[s].w > 0.0 ? room(s, p - vec3(0.0, uCrown[s].w, 0.0)).x : 1.0; }
float bulk(int s, vec3 p) {
  float gap;
  vec4 e = parts(s, p, 2.0, gap);
  if (gap > 0.0) return 0.0;
  vec4 d = thickness(s, e);
  // A grade de luz mede em metros de verdade; a conta dela supõe a opacidade da fumaça de granada.
  return min(1.6, (d.x + d.y + d.z + d.w) * 0.35) * walls(s, p);
}
`;

export const BLAST_MARCH = /* glsl */ `${HEAD}${MARCH_HEAD}${GLARE_HEAD}${BLAST_DENSITY}${LIGHT_READ}
uniform vec3 uDustTint;
#define SOOT vec3(0.12, 0.11, 0.1)
/** Cor do fogo pela temperatura: some abaixo de 0, brasa apagada em 0.2, laranja em 0.5, dourado em 0.9 e branco dali para cima. */
vec3 fire(float k) {
  k = max(k, 0.0);
  vec3 c = mix(vec3(0.8, 0.13, 0.008), vec3(1.0, 0.2, 0.006), ramp(0.05, 0.4, k));
  c = mix(c, vec3(1.0, 0.4, 0.04), ramp(0.35, 0.85, k));
  c = mix(c, vec3(1.0, 0.7, 0.32), ramp(0.8, 1.5, k));
  // Já fria, ela só tinge a fuligem: vermelho vivo no meio da fumaça parece tinta.
  return c * (k * 1.7 * ramp(0.0, 0.5, k) + 2.6 * k * k * k);
}
void main() {
  int s = uSlot;
  vec3 eye, ray;
  vec2 span;
  float slant, exit;
  if (!slab(s, eye, ray, span, slant, exit)) discard;
  float age = uLook[s].x, size = uLook[s].y, heat = uShape[s].w;
  float lod = clamp(log2(span.x * uTan.y * 0.2 / size) + 0.4, 0.0, 3.0);
  float ds = max(0.075 * size, span.x * 0.0045);
  float t = span.x + ds * tile(ivec2(gl_FragCoord.xy));
  vec3 home = uBall[s].xyz / uMetre;
  float cosSun = dot(ray, uSunDir);
  float phase = 0.86 + 0.14 * cosSun * cosSun + 1.5 * pow(max(cosSun, 0.0), 8.0);
  // Terra revirada é mais escura que o pó fino que a onda levanta.
  vec3 earth = uDustTint * 0.42, dusty = uDustTint * 0.95;
  // A fumaça clareia: a fuligem se mistura com o pó puxado do chão.
  vec3 smoke = size > 2.0 ? mix(SOOT * 0.6, uDustTint * 0.55, 0.06 + 0.56 * ramp(0.4, 2.6, age / size)) : mix(SOOT, uDustTint * 0.62, 0.16 + 0.62 * ramp(0.12, 1.5, age));
  vec3 light = vec3(0.0);
  float T = 1.0, far = 0.0, weight = 0.0, end = exit, own = 1.0, roofed = 1.0, gain = glare();
  int look = 0;
  for (int i = 0; i < 64; i++) {
    if (t >= span.y) break;
    if (T < 0.03) { end = t; break; }
    vec3 p = eye + ray * t;
    float gap;
    vec4 e = parts(s, p, lod, gap);
    if (gap > 0.0) { t += max(ds, gap * 0.92); continue; }
    float n = crease, m = fold, d = most(e);
    float way = d > 0.0 ? walls(s, p) : 1.0;
    if (e.x > -0.5 * size && T > 0.1) {
      // Gomos pequenos por cima dos grandes. Eles mordem só a beirada, e o vinco deles escurece a cara da nuvem.
      float small = textureLod(uCloud, (p - vec3(0.0, uShape[s].x, 0.0)).yzx * (0.85 / size) + vec3(uLook[s].z * 5.0, 0.0, -age * 0.12 / size), lod + 0.3).g;
      e.x -= (small - 0.35) * 0.85 * size;
      n = clamp(n + (small - 0.42) * 0.7, 0.0, 1.0);
    }
    vec4 part = thickness(s, e) * way;
    // Poeira nunca é lisa por dentro: fiapos mais cheios e mais ralos passam por ela, e de perto é isso que se vê andar.
    if (part.y + part.w > 0.0) part.yw *= 0.3 + 1.5 * ramp(0.12, 0.7, textureLod(uCloud, (home + p).yzx * (0.31 / sqrt(size)) + vec3(age * 0.05, -age * 0.03, 0.0), lod).r);
    // Colada na lente ela só cegaria: o que está a poucos passos fica ralo.
    part *= mix(0.15, 1.0, ramp(0.6, 5.0 * sqrt(size), t));
    float dense = part.x + part.y + part.z + part.w;
    float go = d < 0.0 ? clamp(-d * 0.6, ds, ds * 2.5) : ds * (1.0 + 1.1 * ramp(0.2, 1.2, d / size));
    if (dense < 0.004) { t += go; continue; }
    vec4 l = glow(s, p);
    if (T > 0.2 && (look++ & 1) == 0) {
      // Relevo: quanto de poeira há um passo para o sol e outro para cima.
      float skip;
      own = l.a > 0.02 ? exp(-1.9 * clamp(most(parts(s, p + uSunDir * 0.3 * size, lod + 0.5, skip)) / size, 0.0, 1.0)) : 1.0;
      roofed = exp(-1.5 * clamp(most(parts(s, p + vec3(0.0, 0.32 * size, 0.0), lod + 0.5, skip)) / size, 0.0, 1.0));
    }
    // O vinco recebe menos luz que o topo do gomo, venha ela de onde vier: é o que dá forma à nuvem num lugar sem sol.
    vec3 tint = (smoke * (part.x * mix(1.35, 0.5, n) + part.w) + dusty * part.y * mix(1.25, 0.6, m) + earth * part.z) / dense;
    vec3 c = tint * (l.rgb * mix(0.45, 1.15, roofed) + uSun * l.a * mix(0.12, 1.0, own) * phase * 0.31831);
    if (heat > 0.012 && part.x > 0.0) {
      // A casca esfria primeiro; no vinco se vê o que ainda queima por dentro.
      float deep = clamp(e.x / (uShape[s].y * 0.55), 0.0, 1.0);
      float k = heat * (0.5 + 0.85 * deep) + (n - 0.42) * min(0.95, heat * 2.4) - 0.1;
      c += fire(k) * gain * part.x / dense;
    }
    float a = 1.0 - exp(-dense * go);
    light += T * a * c;
    far += T * a * t;
    weight += T * a;
    T *= 1.0 - a;
    t += go;
  }
  if (weight <= 0.0) discard;
  finish(light, T, far / weight / slant, end, slant);
}`;
