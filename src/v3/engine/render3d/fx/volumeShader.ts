// Shaders do volume: densidade da fumaça e das explosões, luz de dentro numa grade pequena, e o raio que atravessa tudo.
// Medidas em metros a partir do centro de cada nuvem; só a leitura de luz e sombra do mapa usa a posição da cena.
import { GI_HEAD } from '../gi.ts';
import { EYE_OPEN } from '../tone.ts';
import { FILL_BLUR, FILL_CUT, FILL_MAX_DELAY, FILL_RANGE, FILL_SIDE } from './roomFill.ts';
import { SMOKE_DEEP, SMOKE_REACH, SMOKE_RIM, SMOKE_SHELL, SMOKE_SIGMA, SMOKE_SOFT } from './smokeShape.ts';

/** Nuvens ao mesmo tempo: fumaças e explosões dividem as mesmas vagas. */
export const MAX_CLOUDS = 12;
export const MAX_HOLES = 4;
export const MAX_TUNNELS = 10;
export const MAX_LAMPS = 5;
/** Cortes de uma nuvem contra as vizinhas que a encostam. */
export const MAX_CUTS = 2;
/** Lado da grade de luz de cada nuvem. As fatias ficam lado a lado numa textura 2D, uma nuvem por linha. */
export const LIGHT_SIDE = 16;

export const num = (v: number): string => v.toFixed(Number.isInteger(v) ? 1 : 4);

/** Exposição em que o fogo foi acertado, e quanto ele acompanha as outras. */
export const GLARE = { exposure: 0.77, follow: 0.85 };
/** Força do que brilha sozinho. Num lugar escuro a câmera abre: sem isto o fogo e o clarão sairiam quase brancos. */
export const GLARE_HEAD = /* glsl */ `
uniform sampler2D uMeter;
uniform float uExposure;
float glare() { return pow(${num(GLARE.exposure)} / (uExposure * ${EYE_OPEN}), ${num(GLARE.follow)}); }
`;

/** Começo de todo shader de nuvem. */
export const HEAD = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DShadow;
layout(location = 0) out vec4 outColor;
#define MAX_CLOUDS ${MAX_CLOUDS}
uniform float uMetre;
uniform float uTime;
/** Centro na cena e alcance em metros. */
uniform vec4 uBall[MAX_CLOUDS];
/** Fumaça: miolo, borda, véu, idade. As da explosão estão em blastShader.ts e as do fogo em fireShader.ts. */
uniform vec4 uShape[MAX_CLOUDS];
/** Fumaça: buracos, túneis, corte por parede, quanto já se desfez. */
uniform vec4 uMore[MAX_CLOUDS];
uniform vec4 uPlume[MAX_CLOUDS];
/** Fumaça: cor própria. Em w, para todas, meio lado da grade de paredes. */
uniform vec4 uLook[MAX_CLOUDS];
uniform highp sampler3D uFill;
uniform highp sampler3D uCloud;
/** Estica o ruído: usa a borda inteira, do miolo ao gomo mais alto. */
#define SWELL(v) ramp(0.08, 0.82, v)
#define SMOKE_SOFT ${num(SMOKE_SOFT)}
#define SMOKE_REACH ${num(SMOKE_REACH)}

float ramp(float a, float b, float v) { float t = clamp((v - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

/** O que as paredes deixam passar: x = 0 atrás da parede, 1 onde a fumaça chega; y = atraso em segundos de quem deu a volta. */
vec2 room(int s, vec3 p) {
  vec3 c = clamp(p / (2.0 * uLook[s].w) + 0.5, 0.0, 1.0);
  float z = (clamp(c.z * ${num(FILL_SIDE)}, 0.5, ${num(FILL_SIDE - 0.5)}) + float(s) * ${num(FILL_SIDE)}) / ${num(FILL_SIDE * MAX_CLOUDS)};
  vec2 g = textureLod(uFill, vec3(c.xy, z), 0.0).rg;
  float way = g.r * ${num(FILL_RANGE[1] - FILL_RANGE[0])} + ${num(FILL_RANGE[0])};
  return vec2(clamp((way - ${num(FILL_CUT)}) / ${num(FILL_BLUR)} + 0.5, 0.0, 1.0), g.g * ${num(FILL_MAX_DELAY)});
}
`;

/** Fumaça de granada. As contas são as de smokeShape.ts. */
export const SMOKE = /* glsl */ `
uniform vec4 uHole[${MAX_HOLES}];
/** Quanto o centro de um clarão é amaciado, em metros ao quadrado. */
#define LAMP_NEAR(s) 0.3
/** Largura da borda. Na altura dos olhos ela é estreita, para não tapar o que a simulação deixa ver; em cima os gomos crescem. */
float rim(int s, vec3 p) { return uShape[s].y * (${num(SMOKE_RIM[0])} + ${num(SMOKE_RIM[1] - SMOKE_RIM[0])} * ramp(0.2, 2.7, p.y)); }
/** Desvio que torce o desenho, para os gomos não ficarem todos redondos. */
vec3 bend(vec3 q, float lod) { return (textureLod(uCloud, q * 0.083 + vec3(0.0, -uTime * 0.005, uTime * 0.004), lod).bar - 0.5) * vec3(1.7, 1.2, 1.7); }
/** Gomos largos, de 0 no topo a 1 no vinco. \`q\` em metros da cena. */
float lobes(vec3 q, float lod) { return textureLod(uCloud, q * 0.097 + vec3(uTime * 0.003, -uTime * 0.011, 0.0), lod).r; }
/** Metros para dentro do topo dos gomos (negativo = fora). A idade e os buracos contam; a parede vem à parte. */
float inside(int s, vec3 p, vec2 way) {
  vec4 shape = uShape[s];
  // Rente ao chão a nuvem escorre um palmo a mais: assenta no piso em vez de parecer uma bola apoiada nele.
  float low = 1.0 - ramp(0.0, 0.8, p.y + ${num(1.4)});
  float d = shape.x + rim(s, p) + 0.3 * low * min(1.0, shape.x * 0.4) - length(p);
  // A nuvem anda até ali: quem está atrás da quina enche depois.
  d = min(d, (shape.w - way.y) * 9.0);
  int holes = int(uMore[s].x);
  for (int h = 0; h < holes; h++) {
    vec3 away = p - (uHole[h].xyz - uBall[s].xyz) / uMetre;
    d = min(d, length(away) - uHole[h].w);
  }
  return d;
}
/** Densidade só com os gomos largos: serve à grade de luz. */
float bulk(int s, vec3 p) {
  vec2 way = uMore[s].z > 0.5 ? room(s, p) : vec2(1.0, 0.0);
  float d = inside(s, p, way);
  if (d <= 0.0 && uShape[s].z <= 0.0) return 0.0;
  vec3 q = uBall[s].xyz / uMetre + p;
  float dense = ramp(0.0, 0.6, d - rim(s, p) * SWELL(lobes(q + bend(q, 1.0), 1.0)));
  float veil = uShape[s].z * ramp(0.0, 0.9, SMOKE_REACH - length(p) - 0.5);
  return max(uShape[s].x > 0.05 ? dense : 0.0, veil) * way.x;
}
`;

export const LIGHT_READ = /* glsl */ `
uniform sampler2D uGlow;
/** Luz guardada da nuvem \`s\` no ponto: rgb = céu, chão e clarões; a = quanto do sol atravessou a própria nuvem. */
vec4 glow(int s, vec3 p) {
  vec3 c = clamp(p / (2.0 * uBall[s].w) + 0.5, 0.0, 1.0) * ${num(LIGHT_SIDE)};
  c = clamp(c, 0.5, ${num(LIGHT_SIDE - 0.5)});
  float z = c.z - 0.5;
  float k = floor(z);
  vec2 size = vec2(${num(LIGHT_SIDE * LIGHT_SIDE)}, ${num(LIGHT_SIDE * MAX_CLOUDS)});
  float v = c.y + float(s) * ${num(LIGHT_SIDE)};
  vec4 a = textureLod(uGlow, vec2(c.x + k * ${num(LIGHT_SIDE)}, v) / size, 0.0);
  vec4 b = textureLod(uGlow, vec2(c.x + min(k + 1.0, ${num(LIGHT_SIDE - 1)}) * ${num(LIGHT_SIDE)}, v) / size, 0.0);
  return mix(a, b, z - k);
}
`;

const SUN = /* glsl */ `
uniform sampler2DShadow uShadow;
uniform mat4 uShadowMatrix;
uniform vec3 uSun;
uniform vec3 uSunDir;
/** O sol do mapa chega neste ponto da cena? */
float sunlit(vec3 at) {
  vec4 s = uShadowMatrix * vec4(at, 1.0);
  vec3 m = s.xyz / s.w;
  return any(lessThan(m, vec3(0.0))) || any(greaterThan(m, vec3(1.0))) ? 1.0 : textureLod(uShadow, vec3(m.xy, m.z - 0.0006), 0.0);
}
`;

const LAMPS = /* glsl */ `
uniform vec4 uLampAt[${MAX_LAMPS}];
uniform vec3 uLampColor[${MAX_LAMPS}];
uniform int uLamps;
`;

/** Uma casa da grade de luz por ponto da textura. `density` traz `bulk(s, p)`, a densidade grossa daquele tipo de nuvem, e `LAMP_NEAR(s)`. */
export const glowShader = (density: string): string => /* glsl */ `${HEAD}
#define varying in
${GI_HEAD}
${density}${SUN}${LAMPS}
uniform sampler3D uLightTex;
uniform vec3 uLightMin;
uniform vec3 uLightSize;
uniform vec3 uHaze;
/** Esfera que faz sombra: centro na cena e raio em metros, 0 = nenhuma. */
uniform vec4 uVeil[MAX_CLOUDS];
uniform int uVeils;
uniform int uSlot;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  int s = uSlot;
  vec3 v = vec3(px.x % ${LIGHT_SIDE}, px.y % ${LIGHT_SIDE}, px.x / ${LIGHT_SIDE});
  vec3 p = ((v + 0.5) / ${num(LIGHT_SIDE)} * 2.0 - 1.0) * uBall[s].w;
  vec3 at = uBall[s].xyz + p * uMetre;
  float unit = uBall[s].w / 4.3;
  // Caminho até o sol por dentro da própria nuvem, em passos que crescem.
  float deep = 0.0, t = 0.18 * unit, dt = 0.34 * unit;
  for (int i = 0; i < 7; i++) {
    deep += bulk(s, p + uSunDir * t) * dt;
    t += dt;
    dt *= 1.28;
  }
  // As outras nuvens também fazem sombra nesta.
  for (int o = 0; o < uVeils; o++) {
    float r = uVeil[o].w;
    vec3 far = (at - uVeil[o].xyz) / uMetre;
    if (distance(uVeil[o].xyz, uBall[s].xyz) < 0.01) continue;
    float b = dot(far, uSunDir), c = dot(far, far) - b * b;
    if (c < r * r) { float h = sqrt(r * r - c); deep += max(0.0, h - b - max(0.0, -b - h)); }
  }
  // A luz que se espalha muitas vezes vai bem mais fundo que a direta: soma de três ritmos. O último clareia o miolo.
  float through = 0.66 * exp(-1.25 * deep) + 0.2 * exp(-0.34 * deep) + 0.14 * exp(-0.05 * deep);
  // Céu: o que há de fumaça para cima e dos lados.
  float roof = bulk(s, p + vec3(0.0, 0.45, 0.0) * unit) * 0.6 + bulk(s, p + vec3(0.25, 1.2, 0.1) * unit) * 0.9 + bulk(s, p + vec3(-0.2, 2.2, -0.2) * unit) * 1.1;
  float sky = 0.55 + 0.45 * exp(-0.62 * roof * unit);
  vec3 ambient;
  float open;
  if (uGi > 0.5) {
    vec4 l = giLight(at);
    ambient = l.rgb;
    open = l.a;
  } else {
    vec2 baked = texture(uLightTex, (at - uLightMin) / uLightSize).rg;
    ambient = uHaze * (0.10 + 0.5 * baked.r);
    open = baked.r;
  }
  // A gota devolve quase toda a luz que recebe, de todos os lados: em lugar fechado a nuvem segue clara e puxa menos para a cor da parede.
  ambient = mix(vec3(dot(ambient, vec3(0.2126, 0.7152, 0.0722))), ambient, mix(0.5, 0.85, open)) * mix(1.7, 1.0, open);
  vec3 sum = ambient * sky;
  for (int i = 0; i < uLamps; i++) {
    float far = length(uLampAt[i].xyz - at) / uMetre;
    // Dentro da fumaça o clarão não viaja: acende uma bola em volta e morre.
    sum += uLampColor[i] * exp(-far * uLampAt[i].w) / (LAMP_NEAR(s) + far * far);
  }
  // A sombra do mapa entra aqui, larga: dentro da fumaça a luz se espalha e a beirada da sombra amolece.
  float wide = uBall[s].w * uMetre * 0.055;
  float clear = (sunlit(at + vec3(wide, wide, wide)) + sunlit(at + vec3(-wide, -wide, wide)) + sunlit(at + vec3(-wide, wide, -wide)) + sunlit(at + vec3(wide, -wide, -wide))) * 0.25;
  outColor = vec4(sum, through * clear);
}`;

/** Quadrado de 0 a 1 esticado sobre um pedaço da tela: x0, y0, x1, y1 em -1..1. */
export const RECT_VERTEX = /* glsl */ `
in vec3 position;
uniform vec4 uRect;
void main() { gl_Position = vec4(mix(uRect.xy, uRect.zw, position.xy), 0.0, 1.0); }`;

/** Começo de quem anda o raio: `slab` dá o trecho dentro da nuvem e `finish` entrega a cor. */
export const MARCH_HEAD = /* glsl */ `
/** Profundidade em que o raio deixou de importar: opaco, ou fora da nuvem. Superfície atrás disso não separa um ponto do vizinho. */
layout(location = 1) out vec4 outEnd;
uniform sampler2D uZ;
uniform vec2 uTan;
uniform mat4 uCamera;
uniform vec4 uCut[MAX_CLOUDS * ${MAX_CUTS}];
uniform vec3 uFog;
uniform vec2 uFogRange;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform int uSlot;
/** Raios por lado nesta passada: nuvem que toma a tela inteira usa menos deles. */
uniform vec2 uGrid;
/** Quatro fases num quadrado de 2x2: SETTLE as junta sem deixar grão. */
float tile(ivec2 p) { return (float((p.x & 1) * 2 + ((p.x ^ p.y) & 1)) + 0.5) / 4.0; }
/** Raio da tela em metros, a partir do centro da nuvem: devolve o trecho dentro dela, já parado na primeira superfície. */
bool slab(int s, out vec3 eye, out vec3 ray, out vec2 span, out float slant, out float exit) {
  vec2 uv = gl_FragCoord.xy / uGrid;
  vec2 ndc = uv * 2.0 - 1.0;
  ray = mat3(uCamera) * vec3(ndc * uTan, -1.0);
  slant = length(ray);
  ray /= slant;
  eye = (uCamera[3].xyz - uBall[s].xyz) / uMetre;
  float reach = uBall[s].w;
  float b = dot(eye, ray), h = b * b - dot(eye, eye) + reach * reach;
  if (h <= 0.0) return false;
  h = sqrt(h);
  exit = -b + h;
  span = vec2(max(0.0, -b - h), min(exit, texelFetch(uZ, ivec2(uv * vec2(textureSize(uZ, 0))), 0).r * slant / uMetre));
  for (int i = 0; i < ${MAX_CUTS}; i++) {
    vec4 cut = uCut[s * ${MAX_CUTS} + i];
    if (cut.w > 1e5) break;
    // Fica só o lado desta nuvem: cada ponto do encontro pertence a uma delas, e a ordem de desenho sai certa.
    float n = dot(cut.xyz, ray), d = cut.w - dot(cut.xyz, eye);
    if (n > 1e-5) span.y = min(span.y, d / n);
    else if (n < -1e-5) span.x = max(span.x, d / n);
    else if (d < 0.0) return false;
  }
  return span.x < span.y;
}
void finish(vec3 light, float T, float far, float end, float slant) {
  float f = smoothstep(uFogRange.x, uFogRange.y, far * uMetre);
  // O resto de luz do corte cedo some por igual, sem degrau.
  T = max(0.0, (T - 0.03) / 0.97);
  outColor = vec4(mix(light, uFog * (1.0 - T), f), T);
  outEnd = vec4(end * uMetre / slant * (1.0 - T), 0.0, 0.0, T);
}
`;

export const SMOKE_MARCH = /* glsl */ `${HEAD}${MARCH_HEAD}${SMOKE}${LIGHT_READ}
uniform vec4 uTunnelA[${MAX_TUNNELS}];
uniform vec4 uTunnelB[${MAX_TUNNELS}];
/** 1 na placa que não acompanha. */
uniform float uLean;
#define STEPS 46
#define SIGMA ${num(SMOKE_SIGMA)}
/** Até onde a névoa rala passa da superfície. */
#define HAZE 0.26
/** Erosão da borda, de 0 no topo do gomo a 1 no vinco; \`q\` já torcido, \`lod\` corta o detalhe de quem está longe. y = onde a superfície é crespa. */
vec2 billow(vec3 q, float lod) {
  vec4 mid = textureLod(uCloud, q.zxy * 0.27 + vec3(-uTime * 0.017, uTime * 0.006, uTime * 0.011), lod + 0.2);
  // O detalhe não é igual em todo lugar: uns gomos são lisos, outros crespos.
  float curl = ramp(0.25, 0.75, mid.b);
  return vec2(clamp(SWELL(lobes(q, lod)) * 0.72 + (mid.r - 0.1) * (0.14 + 0.36 * curl) + (mid.g - 0.45) * (0.1 + 0.26 * curl), 0.0, 1.0), curl);
}
void main() {
  int s = uSlot;
  vec3 eye, ray;
  vec2 span;
  float slant, exit;
  if (!slab(s, eye, ray, span, slant, exit)) discard;
  vec4 shape = uShape[s];
  float gone = uMore[s].w;
  bool solid = shape.x > 0.05;
  vec3 home = uBall[s].xyz / uMetre;
  // Na abertura o desenho corre para fora junto com a frente e depois assenta.
  float roll = 1.5 * exp(-shape.w * 2.6);
  // Túneis que este raio chega perto: os outros não entram na conta de cada passo.
  int near[3];
  int count = 0;
  int tunnels = int(uMore[s].y);
  for (int i = 0; i < tunnels && count < 3; i++) {
    vec3 a = (uTunnelA[i].xyz - uBall[s].xyz) / uMetre - eye, u = (uTunnelB[i].xyz - uTunnelA[i].xyz) / uMetre;
    vec3 n = cross(ray, u);
    float l = dot(n, n);
    float gap = l > 1e-6 ? abs(dot(a, n)) / sqrt(l) : length(a - ray * dot(a, ray));
    if (gap < uTunnelA[i].w * 1.3) near[count++] = i;
  }
  float lod = clamp(log2(span.x * uTan.y * 0.11) + 0.4, 0.0, 3.0);
  float cosSun = dot(ray, uSunDir);
  // De frente para o sol a borda fina acende.
  float phase = 0.86 + 0.14 * cosSun * cosSun + 1.9 * pow(max(cosSun, 0.0), 9.0);
  float ds = max(mix(0.13, 0.2, uLean), span.x * 0.005);
  float t = span.x + ds * tile(ivec2(gl_FragCoord.xy));
  vec3 light = vec3(0.0);
  float T = 1.0, far = 0.0, weight = 0.0, end = exit, own = 1.0, roofed = 1.0;
  int look = 0, skip = uLean > 0.5 ? 3 : 1;
  for (int i = 0; i < STEPS; i++) {
    if (t >= span.y) break;
    if (T < 0.03) { end = t; break; }
    vec3 p = eye + ray * t;
    vec2 way = uMore[s].z > 0.5 ? room(s, p) : vec2(1.0, 0.0);
    float d = inside(s, p, way);
    float r = length(p);
    if ((d <= -HAZE && shape.z <= 0.0) || way.x <= 0.0) {
      // Vazio: pula até perto da borda seguinte.
      t += max(ds, (-d - HAZE) * 0.8);
      continue;
    }
    float slide = 1.0 - roll * 0.32 / max(r, 0.6), wide = rim(s, p), wisp = 0.5;
    vec3 q = home + p * slide, twist = vec3(0.0);
    vec2 bill = vec2(0.4, 0.5);
    bool deep = d > wide + ${num(SMOKE_DEEP[1])} && shape.z <= 0.0, close = t < 7.0 && T > 0.15;
    if (!deep || close) twist = bend(q, lod);
    // Lá no fundo os gomos não aparecem mais.
    if (!deep) bill = billow(q + twist, lod);
    float n = bill.x, e = d - wide * n;
    if (close) {
      // De perto entra uma escala a mais: é ela que mostra a fumaça passando rente à câmera.
      wisp = ramp(0.2, 0.8, textureLod(uCloud, (q + twist).yzx * 0.46 + vec3(uTime * 0.03, -uTime * 0.02, uTime * 0.013), 0.0).a);
      e += (wisp - 0.5) * 0.26 * (1.0 - ramp(2.5, 7.0, t));
    }
    // Gomo liso tem beirada firme; o crespo se esfiapa.
    float dense = solid ? ramp(0.0, mix(0.1, 0.42, bill.y), e) * mix(${num(SMOKE_SHELL)}, 1.0, ramp(${num(SMOKE_DEEP[0])}, ${num(SMOKE_DEEP[1])}, e)) + 0.045 * n * ramp(-HAZE, 0.0, e) : 0.0;
    // Desfazendo: o ruído come a nuvem por dentro, e o que sobra são farrapos.
    if (shape.z > 0.0) dense = max(dense, shape.z * ramp(0.0, 0.55, 1.35 * (1.0 - r / SMOKE_REACH) + 0.62 - 1.25 * n - 0.75 * gone));
    dense *= way.x;
    for (int k = 0; k < count; k++) {
      vec4 a = uTunnelA[near[k]];
      vec3 w = p - (a.xyz - uBall[s].xyz) / uMetre, u = (uTunnelB[near[k]].xyz - a.xyz) / uMetre;
      dense *= smoothstep(a.w * 0.5, a.w * 1.3, length(w - u * clamp(dot(w, u) / dot(u, u), 0.0, 1.0)));
    }
    // Chegando à superfície o passo encurta: a primeira amostra cai sempre à mesma distância dela, senão aparecem degraus na luz.
    float go = e < 0.0 && shape.z <= 0.0 ? clamp(-e, ds * 0.6, ds) : ds * (1.0 + 1.3 * ramp(0.15, 1.1, e));
    if (dense < 0.004) { t += go; continue; }
    float core = ramp(0.45, 1.3, e);
    vec4 l = glow(s, p);
    if (T > 0.25 && solid && core < 1.0 && e > -0.04 && (look++ & skip) == 0) {
      // Um passo para o sol e outro para cima: o lado do gomo que fica atrás de outro escurece. Vale para dois passos do raio, ou quatro na versão leve.
      vec3 a = p + uSunDir * 0.34, b = p + vec3(0.0, 0.36, 0.0);
      own = l.a > 0.02 ? exp(-2.3 * clamp(shape.x + rim(s, a) * (1.0 - billow(home + a * slide + twist, lod + 0.5).x) - length(a), 0.0, 0.9)) : 1.0;
      roofed = exp(-1.7 * clamp(shape.x + rim(s, b) * (1.0 - billow(home + b * slide + twist, lod + 0.5).x) - length(b), 0.0, 0.9));
    }
    // No miolo não há gomo nem vinco: a luz já vem de todo lado, e só o ruído mostra a fumaça andando.
    float sky = mix(mix(0.52, 1.12, roofed) * (1.0 - 0.42 * n * n), 0.58 + 0.84 * wisp, core);
    dense *= mix(1.0, 0.45 + 1.1 * wisp, core);
    vec3 c = uLook[s].rgb * (l.rgb * sky + uSun * l.a * mix(own * phase * (1.0 - 0.34 * n * n), sky, core) * 0.31831);
    float a = 1.0 - exp(-SIGMA * dense * go);
    light += T * a * c;
    far += T * a * t;
    weight += T * a;
    T *= 1.0 - a;
    t += go;
  }
  if (weight <= 0.0) discard;
  finish(light, T, far / weight / slant, end, slant);
}`;

/** Leva os raios para a metade da resolução e junta as 4 fases do ruído. Só separa vizinhos quando a superfície entre eles está dentro da nuvem, e não atrás dela. */
export const SETTLE = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outEnd;
uniform sampler2D uFrom;
uniform sampler2D uEnd;
uniform sampler2D uZ;
uniform vec2 uGrid;
#define FAR 60000.0
void main() {
  vec2 size = vec2(textureSize(uZ, 0));
  float z = texelFetch(uZ, ivec2(gl_FragCoord.xy), 0).r;
  vec2 at = gl_FragCoord.xy / size * uGrid;
  ivec2 mid = ivec2(at), top = ivec2(uGrid) - 1;
  vec4 sum = vec4(0.0);
  float w = 0.0, end = 0.0, own = 0.0;
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    ivec2 p = clamp(mid + ivec2(x, y), ivec2(0), top);
    vec4 c = texelFetch(uFrom, p, 0);
    // Sem fumaça no raio vizinho, a superfície dele conta sempre: pode estar na frente da nuvem.
    float stop = c.a > 0.995 ? FAR : texelFetch(uEnd, p, 0).r / (1.0 - c.a);
    vec2 off = max(vec2(0.0), 1.0 - abs(vec2(p) + 0.5 - at) * 0.5);
    float k = max(1e-3, 1.0 - abs(min(texelFetch(uZ, ivec2((vec2(p) + 0.5) / uGrid * size), 0).r, stop) - min(z, stop)) / (0.08 * z + 0.04)) * off.x * off.y + 1e-5;
    sum += c * k;
    w += k;
    if (stop < FAR) end = max(end, stop);
    if (x == 0 && y == 0 && stop < FAR) own = stop;
  }
  outColor = sum / w;
  outEnd = vec4(own > 0.0 ? own : end > 0.0 ? end : FAR, 0.0, 0.0, 1.0);
}`;
