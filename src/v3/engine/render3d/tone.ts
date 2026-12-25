// Curva de cor da câmera: transforma a luz da cena (sem teto) no que a tela mostra.
// A mesma função serve ao mundo, no passo final do pós-processamento, e à arma na mão, desenhada direto na tela.
import * as THREE from 'three';

/** Da luz linear, já com a exposição, para a cor linear da tela. AgX com contraste e saturação de filme. */
export const TONE_CURVE = /* glsl */ `
vec3 rtmTone(vec3 color) {
  const mat3 toWide = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
  const mat3 fromWide = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
  const mat3 inset = mat3(
    vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
    vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
    vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
  const mat3 outset = mat3(
    vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
    vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
    vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
  vec3 x = inset * (toWide * max(color, vec3(0.0)));
  x = clamp((log2(max(x, vec3(1e-10))) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  // O AgX puro é lavado de propósito: aqui entram o contraste e a cor.
  x = pow(max(x, vec3(0.0)), vec3(1.22));
  float luma = dot(x, vec3(0.2126, 0.7152, 0.0722));
  x = luma + (x - luma) * 1.26;
  x = pow(max(outset * x, vec3(0.0)), vec3(2.2));
  return clamp(fromWide * x, 0.0, 1.0);
}
`;

/** Claridade média para a qual o olho puxa a imagem, e quanto da diferença ele compensa: lugar escuro continua mais escuro. */
const EYE = { key: 0.2, pull: 0.55, least: 0.8, most: 2.2 };
/** Quanto o olho está aberto. O shader precisa de `uMeter`, a medida de post.ts, e de `uExposure`. */
export const EYE_OPEN = `clamp(pow(${EYE.key.toFixed(3)} / max(exp2(texelFetch(uMeter, ivec2(0), 0).r) * uExposure, 1e-4), ${EYE.pull.toFixed(3)}), ${EYE.least.toFixed(3)}, ${EYE.most.toFixed(3)})`;

let installed = false;

/** Faz o `CustomToneMapping` do three usar a curva acima. Só o texto do shader muda: quem usa ACES continua igual. */
export function installToneCurve(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  const from = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (!chunk.includes(from)) throw new Error('CustomToneMapping mudou de forma no three');
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(from, `${TONE_CURVE}\nvec3 CustomToneMapping( vec3 color ) { return rtmTone( toneMappingExposure * color ); }`);
}
