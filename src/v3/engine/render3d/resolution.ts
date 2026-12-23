// Resolução do canvas: parte de um teto de pixels e desce quando a placa de vídeo não acompanha.
// Só números, sem WebGL: a cena mede o quadro e aplica o que isto devolver.

/** Uns 2300x1300. Acima disso o serrilhado já não muda, mas o custo do sombreador cresce junto com a área. */
export const PIXEL_BUDGET = { high: 3.0e6, low: 1.3e6 } as const;
const STEPS = [1, 0.86, 0.74, 0.64, 0.55] as const;
const WINDOW = 40;
/** Abaixo de uns 52 quadros por segundo a cena perde resolução. */
const SLOW_MS = 19;
const FAST_MS = 17.6;
/**
 * Folga contínua antes de tentar subir. Cada troca realoca o canvas e trava um quadro: uma subida que não se sustenta
 * encerra as subidas da partida, senão a resolução fica indo e voltando e a tela engasga a cada volta.
 */
const RAISE_AFTER_SEC = 8;

/** Perder pixels tem que encurtar o quadro pelo menos isto; senão o limite é outro (processador, bateria, monitor). */
const WORTH = 0.92;
/** Depois de uma queda inútil, quanto tempo sem tentar de novo. Na segunda queda inútil o governador desiste da partida. */
const GIVE_UP_SEC = 30;

const median = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1];

/** Proporção de pixels do canvas para esta tela, sem passar do orçamento. */
export function basePixelRatio(width: number, height: number, device: number, quality: 'low' | 'high'): number {
  const cap = Math.min(device, quality === 'high' ? 2 : 1.5);
  return Math.min(cap, Math.max(Math.min(1, cap), Math.sqrt(PIXEL_BUDGET[quality] / Math.max(1, width * height))));
}

export class ResolutionGovernor {
  private step = 0;
  private gaps: number[] = [];
  private work: number[] = [];
  private calm = 0;
  private wait = RAISE_AFTER_SEC;
  private raised = false;
  /** Quadro típico antes da última descida, à espera da prova de que ela valeu. */
  private before: number | null = null;
  private rest = 0;
  private useless = 0;

  get scale(): number {
    return STEPS[this.step];
  }

  /** Um quadro: intervalo desde o anterior e quanto dele foi JavaScript, em ms. true quando a escala mudou. */
  frame(gapMs: number, workMs: number): boolean {
    // Aba voltando do fundo ou travada isolada: não diz nada sobre a placa.
    if (gapMs > 250) return false;
    this.gaps.push(gapMs);
    this.work.push(workMs);
    if (this.gaps.length < WINDOW) return false;
    const span = this.gaps.reduce((a, b) => a + b, 0) / 1000;
    const [gap, work] = [median(this.gaps), median(this.work)];
    this.gaps = [];
    this.work = [];
    this.rest = Math.max(0, this.rest - span);
    if (this.before !== null) {
      const helped = gap <= SLOW_MS || gap < this.before * WORTH;
      this.before = null;
      if (!helped) {
        this.rest = this.useless++ ? Infinity : GIVE_UP_SEC;
        this.step--;
        return true;
      }
    }
    if (gap > SLOW_MS) {
      this.calm = 0;
      if (this.rest > 0) return false;
      // Com o tempo indo embora em JavaScript, menos pixels não resolvem nada.
      if (work > gap * 0.6 || this.step === STEPS.length - 1) return false;
      if (this.raised) this.wait = Infinity;
      this.raised = false;
      this.before = gap;
      this.step++;
      return true;
    }
    this.calm = gap <= FAST_MS ? this.calm + span : 0;
    if (this.step === 0 || this.calm < this.wait) return false;
    this.calm = 0;
    this.raised = true;
    this.step--;
    return true;
  }
}
