// Luz apagada não custa nada: o three calcula o brilho completo de cada luz da cena em cada ponto da tela, mesmo da que está
// com intensidade zero ou longe demais. Clarão, fogo e bomba passam quase a partida inteira apagados, e o sol não toca a face de costas
// para ele: nela não há por que filtrar a sombra.
import * as THREE from 'three';

const CALL = 'RE_Direct( directLight,';
const POINT = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
const SUN = 'getDirectionalLightInfo( directionalLight, directLight );';
let installed = false;

/** Só o texto do shader muda, antes de qualquer compilação. O resultado é o mesmo: a conta pulada soma zero. */
export function skipDarkLights(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (![CALL, POINT, SUN].every((part) => chunk.includes(part))) throw new Error('lights_fragment_begin mudou de forma no three');
  THREE.ShaderChunk.lights_fragment_begin = chunk
    .replaceAll(CALL, `if ( directLight.color != vec3( 0.0 ) ) ${CALL}`)
    .replace(POINT, `directLight.color = vec3( 0.0 );\n\t\tif ( pointLight.color != vec3( 0.0 ) ) ${POINT}`)
    .replace(SUN, `${SUN}\n\t\tif ( dot( geometryNormal, directLight.direction ) <= 0.0 ) { directLight.color = vec3( 0.0 ); directLight.visible = false; }`);
}
