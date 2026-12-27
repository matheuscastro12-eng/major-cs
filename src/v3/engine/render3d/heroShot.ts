/** Retrato do jogador na hora da decisão: lente fechada, de frente, com a cabeça inteira na tela e ninguém entre os dois. Tudo em metros. */
export const HERO_FOV = 34;
/** Do pé ao topo do capacete, com folga para boné e fone. */
export const HERO_TOP_M = 1.9;
/** Distâncias e ângulos tentados, do melhor enquadramento para o que couber no canto apertado. */
const RANGES_M = [3.1, 2.5, 1.9, 1.4];
const TURNS = [0.55, -0.55, 0.95, -0.95, 0.15, 1.4, -1.4, 2.1, -2.1, 2.8];
/** Meio corpo com a arma na mão. */
const BODY_M = 0.5;
/** Quem está mais perto que isto da lente ocupa a tela inteira. */
const LENS_CLEAR_M = 0.9;
/** Quanto pesa chegar perto, sair da frente do rosto e tirar um companheiro da cena. */
const COST = { range: 1, turn: 0.9, body: 1.4 };

const HALF = Math.tan((HERO_FOV * Math.PI) / 360);
/** Onde fica o topo da cabeça, de -1 a 1. Em pé só o quarto de cima da tela é cena: o título e as escolhas vêm logo abaixo. */
const PLACE_TOP = 0.86;

/** O lugar que as escolhas deixam para o jogador, conforme a tela. */
export interface HeroFrame {
  aspect: number;
  /** Onde ele fica de um lado ao outro, de -1 a 1. */
  x: number;
  /** Quanto a lente recua para caber. */
  reach: number;
}

/** Computador: à direita do título, com as escolhas embaixo. Celular em pé: no meio. Celular deitado: à esquerda, porque as escolhas descem pela direita. */
export function heroFrame(aspect: number, height: number): HeroFrame {
  if (aspect <= 1) return { aspect, x: 0, reach: 1.6 };
  return height <= 480 ? { aspect, x: -0.6, reach: 1.25 } : { aspect, x: 0.42, reach: 1 };
}

export interface HeroSpot {
  /** Direção da lente vista do jogador, em radianos. */
  angle: number;
  range: number;
  /** Quem sai da cena por estar entre a lente e o jogador. */
  hide: number[];
}

/** Quem aparece na tela mais perto da lente do que o jogador, com a lente em (lx, lz) e o jogador na origem. */
export function inFront(lx: number, lz: number, { aspect, x }: HeroFrame, others: readonly ({ x: number; z: number } | null)[]): number[] {
  const far = Math.hypot(lx, lz), yaw = Math.atan(HALF * aspect * x), side = Math.atan(HALF * aspect);
  return others.flatMap((o, i) => {
    if (!o) return [];
    // No referencial da lente: para a frente é o caminho até o jogador, e o ângulo cresce para a direita da tela.
    const dx = o.x - lx, dz = o.z - lz, d = Math.hypot(dx, dz);
    if (d < LENS_CLEAR_M) return [i];
    const ahead = -(dx * lx + dz * lz) / far, across = (dx * lz - dz * lx) / far;
    if (ahead <= 0 || ahead > far - 0.15) return [];
    return Math.abs(Math.atan2(across, ahead) + yaw) < side + Math.asin(Math.min(1, BODY_M / d)) ? [i] : [];
  });
}

/**
 * De frente para o jogador, na diagonal, no melhor ponto sem parede no meio. Entre dois pontos parecidos ganha o que não tem
 * companheiro na frente; quando os cinco estão colados, quem atrapalha sai da cena.
 */
export function findHeroSpot(yaw: number, frame: HeroFrame, others: readonly ({ x: number; z: number } | null)[], clear: (dx: number, dz: number) => boolean): HeroSpot {
  const { reach } = frame;
  let best: HeroSpot | null = null, least = Infinity;
  RANGES_M.forEach((range, i) => TURNS.forEach((turn) => {
    const cost = i * COST.range + Math.max(0, Math.abs(turn) - 0.55) * COST.turn;
    if (cost >= least) return;
    const angle = yaw + turn, dx = Math.sin(angle), dz = Math.cos(angle), at = range * reach;
    // Com folga, para a lente não encostar na parede.
    if (!clear(dx * (at + 0.2), dz * (at + 0.2))) return;
    const hide = inFront(dx * at, dz * at, frame, others), total = cost + hide.length * COST.body;
    if (total < least) [best, least] = [{ angle, range, hide }, total];
  }));
  if (best) return best;
  const angle = yaw + TURNS[0], range = RANGES_M[RANGES_M.length - 1];
  return { angle, range, hide: inFront(Math.sin(angle) * range * reach, Math.cos(angle) * range * reach, frame, others) };
}

/**
 * Altura da lente e para onde ela olha, a partir de "de frente para o jogador, na horizontal". Quem manda é o topo da cabeça: de longe
 * aparece até a cintura, de perto só o rosto, e nunca um corpo sem cabeça. `top` é a altura do topo, já com o agachar.
 */
export function heroPose(range: number, top: number, { aspect, x }: HeroFrame): { height: number; pitch: number; yaw: number } {
  const yaw = Math.atan(HALF * aspect * x);
  // De longe a lente fica no peito; de perto sobe para a altura do queixo.
  const height = top - 0.36 - 0.24 * Math.min(1, Math.max(0, (range - 1.3) / 1.5));
  return { height, yaw, pitch: Math.atan((top - height) / (range * Math.cos(yaw))) - Math.atan(HALF * PLACE_TOP) };
}
