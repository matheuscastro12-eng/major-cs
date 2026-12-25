// Luz apagada não custa nada: o three calcula o brilho completo de cada luz da cena em cada ponto da tela, mesmo da que está
// com intensidade zero ou longe demais. Clarão, fogo e bomba passam quase a partida inteira apagados.
import * as THREE from 'three';

const CALL = 'RE_Direct( directLight,';
let installed = false;

/** Só o texto do shader muda, antes de qualquer compilação. O resultado é o mesmo: a conta pulada soma zero. */
export function skipDarkLights(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (!chunk.includes(CALL)) throw new Error('lights_fragment_begin mudou de forma no three');
  THREE.ShaderChunk.lights_fragment_begin = chunk.replaceAll(CALL, `if ( directLight.color != vec3( 0.0 ) ) ${CALL}`);
}
