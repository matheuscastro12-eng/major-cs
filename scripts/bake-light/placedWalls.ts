// Paredes postas à mão nos rombos que matam. Falta na malha o miolo do prédio entre dois corredores, e por ele se atirava de um
// ao outro: em 20 partidas de cada mapa era uma morte a cada dez rounds, quase sempre entre os lugares de `between`. Pelas outras
// linhas por fora do mapa ninguém morreu, e fechar todas pediria cinco vezes mais parede.
//
// `PANES` entram sem contar linha: o pano fino que só fecha fresta à vista de quem joga, e o corpo do caixote de que a malha só
// tem a tampa.
//
// Tudo em metros da engine, e a sala fica à esquerda de quem segue os pontos. Cada parede fica na boca do rombo e vai de uma
// vizinha à outra, para parecer do mesmo prédio, e só corta linha que sai do mapa. Quem põe na malha é close-walls3d.ts.
import type { MapId } from '../../src/v3/types.ts';
import type { Wall } from './walls.ts';

interface Placed {
  walls: Wall[];
  /** Os pares de lugares das mortes, cada um em ordem alfabética. */
  between: string[];
}

const wall = (low: number, high: number, ...points: [x: number, z: number][]): Wall => ({ points, low, high: points.slice(1).map(() => high), closed: false });

/** As quatro paredes de uma caixa em pé: centro, giro em graus (como Kit.at), largura, fundo, base e topo. */
const body = (x: number, z: number, yaw: number, w: number, d: number, low: number, high: number): Wall => {
  const [c, s] = [Math.cos((yaw * Math.PI) / 180), Math.sin((yaw * Math.PI) / 180)];
  const points = [[-1, 1], [1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, k]): [number, number] => [x + (i * w * c + k * d * s) / 2, z + (k * d * c - i * w * s) / 2]);
  return { points, low, high: [high, high, high, high], closed: true, thick: 0.05 };
};

export const PLACED: Partial<Record<MapId, Placed>> = {
  de_train: {
    walls: [
      // Continua o muro do Connector até a quina do beco. Mais adiante cortaria a mira de verdade do Connector para o bomb B.
      wall(3.45, 8.5, [6.9, 17.4], [8.25, 17.4], [8.25, 12.95], [8.42, 12.95]),
      // A quina do prédio entre o pátio do bomb B e a escada para a base CT: das duas paredes dela, a malha só tem as pontas.
      wall(1.4, 9.95, [45.62, 24.15], [45.62, 13.7]),
      wall(0.8, 9.95, [35.65, 19.53], [41.46, 19.53]),
    ],
    between: ['BombsiteB|CTSpawn', 'Connector|LongDog'],
  },
  de_anubis: {
    walls: [
      // Fundo do nicho das portas do meio.
      wall(4.05, 7.45, [15.16, 1.07], [15.16, 3.07]),
      // O prédio entre o palácio e o meio.
      wall(4.05, 13.4, [0.9, -17.7], [0.9, -11.7], [1.65, -10.9], [1.5, -9.85], [3.9, -9.85], [3.9, -18.7]),
    ],
    between: ['Bricks|Middle', 'Bricks|Walkway', 'MidDoors|PalaceInterior', 'MidDoors|TSideUpper', 'Middle|PalaceInterior', 'PalaceInterior|Walkway'],
  },
  de_inferno: {
    walls: [
      // Atrás do portão da Banana, a mais de 1,25 m da boca: mais perto o vão deixa de ser buraco e fica sem a folha do portão.
      wall(3.6, 8, [-1.4, -2.4], [-1.4, 5.1]),
      // Atrás da porta do alto da Banana e da fresta ao lado dela.
      wall(4.6, 7.5, [12.3, -11.85], [5.9, -11.85]),
      // Atrás da janela e da mureta do meio.
      wall(3.1, 7.1, [3.46, 14.32], [14.46, 14.32]),
    ],
    between: ['Apartments|Banana', 'Arch|Banana', 'Arch|Middle', 'BackAlley|Banana', 'Banana|Library', 'Banana|Middle', 'Banana|SecondMid', 'Banana|TopofMid'],
  },
};

export const PANES: Partial<Record<MapId, Wall[]>> = {
  // Bomb A: entre o alto da parede solta ao lado da casa e a viga por cima dela.
  de_ancient: [{ ...wall(12.15, 12.65, [-20.38, -35.4], [-20.38, -38.9]), thick: 0.05 }],
  // Bomb B, o pé da quina nova: a malha para a um metro dela e deixava um nicho sem fundo.
  de_train: [{ ...wall(0.9, 2.25, [41.43, 19.53], [41.43, 20.62]), thick: 0.05 }],
  // Bomb A, a pilha do meio: da malha só vieram as tampas e os estrados dos dois andares, e o tiro passava por dentro.
  de_mirage: [body(0.767, 31.67, 30, 2.42, 2.38, 3.12, 4.5), body(0.767, 31.67, 30, 2.42, 2.38, 4.51, 5.97)],
};
