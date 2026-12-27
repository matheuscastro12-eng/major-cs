// Alvo contínuo de um jogador na transmissão. Puro: sem three, sem DOM.
// A partida chega em estados soltos (15 por segundo no mapa inteiro, 67 e 133 ms alternados nos Melhores Momentos).
// Seguir o estado cru faz o corpo andar aos soquinhos. Aqui um cursor anda em tempo de jogo, um pouco atrás do estado
// mais novo, e entrega o ponto da rota entre dois estados: o alvo desliza na velocidade da simulação.
import type { LanePosition, RouteLeg } from './navPaths.ts';

/** O que o cursor precisa do grafo. */
export interface TrackRoutes {
  route(a: LanePosition, b: LanePosition): RouteLeg[];
}

/** Salto de tempo que vira corte: a cena já usa o mesmo número. */
export const TRACK_SKIP_SECONDS = 2.5;
/** Correção de deriva: o cursor nunca anda mais que 15% mais rápido ou mais devagar que o jogo. */
const MAX_DRIFT = 0.15;
/** Atraso inicial, em segundos de jogo, antes de medir as chegadas. */
const FIRST_DELAY = 0.1;
/** Folga sobre o passo medido, para o cursor não encostar no estado mais novo entre duas chegadas. */
const MARGIN = 0.15;

interface State {
  lane: LanePosition;
  t: number;
  /** Rota do estado anterior até este, calculada na primeira vez que o cursor passa por ele. */
  legs?: RouteLeg[];
  length?: number;
}

export class GoalTrack {
  private states: State[] = [];
  private cursor = 0;
  private round: number | undefined;
  /** Duração de jogo de um passo, média das últimas chegadas. */
  private gap = FIRST_DELAY;
  /** Quanto, no pior caso recente, a chegada atrasou além do passo. */
  private slack = 0;
  /** Tempo de jogo que o cursor andaria desde a última chegada. */
  private waited = 0;
  /** Folga logo depois da chegada, média. */
  private lead = FIRST_DELAY;
  private drift = 1;
  private measured = false;
  private readonly routes: TrackRoutes;

  constructor(routes: TrackRoutes) {
    this.routes = routes;
  }

  /** Atraso que o cursor procura manter atrás do estado mais novo, em segundos de jogo. */
  get delay(): number {
    return (this.gap + this.slack) * (1 + MARGIN);
  }

  /** Corte, round novo ou troca de clipe: recomeça do próximo estado. */
  reset(): void {
    this.states = [];
    this.round = undefined;
  }

  /**
   * Um subpasso: registra o estado se for novo e anda o cursor `dt` segundos de jogo.
   * Chamado várias vezes com o mesmo estado, ele entra uma vez só.
   */
  follow(lane: LanePosition, t: number, dt: number, round?: number): LanePosition {
    this.push(lane, t, round);
    this.waited += dt;
    const newest = this.states[this.states.length - 1];
    this.cursor = Math.min(newest.t, this.cursor + dt * this.drift);
    return this.at();
  }

  private push(lane: LanePosition, t: number, round: number | undefined): void {
    const newest = this.states[this.states.length - 1];
    if (!newest || round !== this.round || t < newest.t - 1e-9 || t - newest.t > TRACK_SKIP_SECONDS) return this.resync(lane, t, round);
    if (t - newest.t < 1e-9) {
      // Mesmo instante: só troca o lugar se a partida trocou.
      if (!same(newest.lane, lane)) Object.assign(newest, { lane: { ...lane }, legs: undefined, length: undefined });
      return;
    }
    const gap = t - newest.t;
    if (this.measured) {
      this.gap += (gap - this.gap) * 0.3;
      this.slack = Math.max(Math.max(0, this.waited - gap), this.slack * 0.97);
    } else {
      this.gap = gap;
      this.measured = true;
    }
    this.waited = 0;
    this.states.push({ lane: { ...lane }, t });
    const delay = this.delay;
    this.lead += (t - this.cursor - this.lead) * 0.2;
    // Atrasado demais anda mais rápido; perto demais do estado novo, segura um pouco. Fica fixo até a próxima chegada.
    this.drift = 1 + Math.min(MAX_DRIFT, Math.max(-MAX_DRIFT, ((this.lead - delay) / Math.max(delay, 0.03)) * 0.5));
    // Pulou para longe do cursor (pausa, aba de volta): reencosta sem andar tudo isso.
    if (t - this.cursor > delay + 1) this.cursor = t - delay;
    while (this.states.length > 2 && this.states[1].t <= this.cursor) this.states.shift();
  }

  private resync(lane: LanePosition, t: number, round: number | undefined): void {
    this.round = round;
    this.states = [{ lane: { ...lane }, t }];
    this.cursor = t - this.delay;
    this.lead = this.delay;
    this.drift = 1;
    this.waited = 0;
  }

  /** Ponto da rota na fração do cursor. Nunca à frente do estado mais novo. */
  private at(): LanePosition {
    const { states, cursor } = this;
    while (states.length > 2 && states[1].t <= cursor) states.shift();
    if (states.length === 1 || cursor <= states[0].t) return { ...states[0].lane };
    const [a, b] = states;
    if (cursor >= b.t) return { ...b.lane };
    if (!b.legs) {
      b.legs = this.routes.route(a.lane, b.lane);
      b.length = b.legs.reduce((s, l) => s + l.length, 0);
    }
    if (!b.length) return { ...b.lane };
    let left = ((cursor - a.t) / (b.t - a.t)) * b.length;
    for (const leg of b.legs) {
      if (leg.length >= left && leg.length > 0) return { from: leg.from, to: leg.to, t: leg.t0 + (leg.t1 - leg.t0) * (left / leg.length) };
      left -= leg.length;
    }
    return { ...b.lane };
  }
}

const same = (a: LanePosition, b: LanePosition) => a.from === b.from && a.to === b.to && Math.abs(a.t - b.t) < 1e-9;
