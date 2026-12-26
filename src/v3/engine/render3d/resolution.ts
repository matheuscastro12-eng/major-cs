// Resolução do canvas: parte de um teto de pixels e desce quando a placa de vídeo não acompanha.
// Só números, sem WebGL: a cena mede o quadro e aplica o que isto devolver.

/** Uns 2300x1300. Acima disso o serrilhado já não muda, mas o custo do sombreador cresce junto com a área. */
export const PIXEL_BUDGET = { high: 3.0e6, low: 1.3e6 } as const;
/** O alto pinta num alvo do tamanho dele e só a passada final cobre a tela. O leve pinta direto na tela: num monitor 4K sairia mais caro que o alto. */
const LOW_CEILING = 1920 * 1080;
const STEPS = [1, 0.86, 0.74, 0.64, 0.55] as const;
/** A medida fecha em 60 quadros ou, em placa muito lenta, neste tempo. */
const WINDOW = 60;
const WINDOW_MS = 1200;
const BEAT_MS = 1000 / 60;
/** Um quadro atrasado em cada doze já é tranco numa tela de 60, e a cena perde resolução. Em dia é um em trinta. */
const SLOW_MS = 18;
const FAST_MS = 17.2;
/** Um engasgo sozinho pesa no máximo tantos quadros na média. */
const HITCH = 2.5;
/** Atrás da tela de carregamento, um quadro que ocupa a placa por mais que isto já abre a partida em tamanho menor. */
const START_MS = 24;
/**
 * Folga contínua antes de tentar subir. Cada troca realoca o alvo e atrasa um quadro: depois de uma subida que não se sustenta a
 * próxima espera `PATIENCE` vezes mais, senão a resolução fica indo e voltando e a tela engasga a cada volta.
 */
const RAISE_AFTER_SEC = 8;
const PATIENCE = 16;

/** Do tamanho de onde saiu até o chão, o quadro tem que encurtar pelo menos isto; senão o limite é outro (processador, bateria, monitor). */
const WORTH = 0.92;
/** Folga na conta de até onde descer: o que não depende dos pixels não encolhe junto. */
const NEAR = 1.02;
/** Uma medida só não derruba a imagem inteira de uma vez. */
const LEAP = 2;
/** Precisar abrir abaixo desta escala diz que a placa não é para esta qualidade: uns 17 quadros por segundo no tamanho inteiro. */
const HEAVY_SCALE = 0.64;
/** Menos de 30 quadros por segundo em tantas medidas seguidas, já sem ter o que baixar: a máquina não aguenta esta qualidade. */
const DROWN_MS = 33;
const DROWN_AFTER = 8;
/** Depois de ir até o chão sem ganhar nada, quanto tempo sem tentar de novo; antes disso, só se o quadro piorar tanto assim. */
const GIVE_UP_SEC = 600;
const WORSE = 1.25;

const median = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1];

/** Proporção de pixels do canvas para esta tela, sem passar do orçamento. */
export function basePixelRatio(width: number, height: number, device: number, quality: 'low' | 'high'): number {
  const area = Math.max(1, width * height);
  const cap = Math.min(device, quality === 'high' ? 2 : 1.5);
  const floor = quality === 'high' ? 1 : Math.min(1, Math.sqrt(LOW_CEILING / area));
  return Math.min(cap, Math.max(floor, Math.sqrt(PIXEL_BUDGET[quality] / area)));
}

export class ResolutionGovernor {
  private step = 0;
  private gaps: number[] = [];
  private work: number[] = [];
  /** O mesmo que `gaps`, com o quadro que atrasou sem culpa da placa contado como em dia. */
  private owed: number[] = [];
  private span = 0;
  private calm = 0;
  private wait = RAISE_AFTER_SEC;
  private raised = false;
  /** De onde a descida em curso saiu, e quanto o quadro levava ali. */
  private from: { step: number; cost: number } | null = null;
  private rest = 0;
  /** O quadro de quando descer não adiantou. */
  private stuck = Infinity;
  private under = 0;
  private hopeless = false;
  /** Da última medida fechada. */
  fps: number | null = null;

  /** Travando há uns dez segundos, com a resolução já no chão ou sem que ela resolva. */
  get drowning(): boolean {
    return this.under >= DROWN_AFTER;
  }

  get scale(): number {
    return STEPS[this.step];
  }

  /** Medida na abertura: nem encolhendo a imagem esta qualidade cabe na placa. */
  get heavy(): boolean {
    return this.hopeless;
  }

  /**
   * Quanto um quadro inteiro ocupou a placa atrás da tela de carregamento, em ms. Placa fraca abre no tamanho dela, sem segundos de
   * engasgo: o custo cai junto com a área. Em jogo a descida é de no máximo dois degraus por medida, e continua enquanto o quadro atrasar.
   * `seen` = a aba esteve na frente: escondida, o navegador segura o relógio em um segundo, e a espera não diz nada sobre a placa.
   */
  start(ms: number, seen = true): void {
    const fits = STEPS.findIndex((s) => ms * s * s <= START_MS);
    this.step = fits < 0 ? STEPS.length - 1 : fits;
    this.hopeless = seen && ms * HEAVY_SCALE ** 2 > START_MS;
  }

  /**
   * Um quadro: intervalo desde o anterior, quanto dele foi JavaScript, em ms, e se a placa ainda devia o quadro anterior quando este
   * começou. true quando a escala mudou.
   */
  frame(gapMs: number, workMs: number, owing = true): boolean {
    // Aba voltando do fundo ou travada isolada: não diz nada sobre a placa.
    if (gapMs > 250) return false;
    this.gaps.push(gapMs);
    this.work.push(workMs);
    this.owed.push(owing ? gapMs : Math.min(gapMs, BEAT_MS));
    this.span += gapMs;
    if (this.gaps.length < WINDOW && this.span < WINDOW_MS) return false;
    const [gap, work, span] = [median(this.gaps), median(this.work), this.span / 1000];
    // Média, porque um quadro atrasado em cada cinco se vê na tela e não mexe na mediana.
    const cost = this.owed.reduce((sum, ms) => sum + Math.min(ms, gap * HITCH), 0) / this.owed.length;
    this.fps = 1000 / gap;
    this.gaps = [];
    this.work = [];
    this.owed = [];
    this.span = 0;
    this.rest = Math.max(0, this.rest - span);
    this.under = cost > DROWN_MS ? this.under + 1 : 0;
    if (cost > SLOW_MS) {
      this.calm = 0;
      // Com o tempo indo embora em JavaScript, menos pixels não resolvem nada.
      if (work > gap * 0.6 || (this.rest > 0 && cost < this.stuck * WORSE)) return false;
      if (this.raised) {
        // A subida não se sustentou: volta para o tamanho que já dava certo.
        this.raised = false;
        this.wait *= PATIENCE;
        this.step++;
        return true;
      }
      if (this.step === STEPS.length - 1) return this.settle(cost);
      this.from ??= { step: this.step, cost };
      // Um degrau sem ganho não prova nada: na tela de 60 o quadro de 18 ms espera tanto quanto o de 30, e o calor ou outro programa na
      // placa encarecem o quadro enquanto ele encolhe. A descida segue.
      const want = this.scale * Math.sqrt(FAST_MS / cost) * NEAR;
      const fits = STEPS.findIndex((x, i) => i > this.step && x <= want);
      this.step = Math.min(fits < 0 ? STEPS.length - 1 : fits, this.step + LEAP);
      return true;
    }
    this.from = null;
    this.calm = cost <= FAST_MS ? this.calm + span : 0;
    if (this.raised && this.calm >= RAISE_AFTER_SEC) {
      // A subida se sustentou: a placa voltou a ter folga, e as próximas não esperam tanto.
      this.raised = false;
      this.wait = Math.max(RAISE_AFTER_SEC, this.wait / PATIENCE);
    }
    if (this.step === 0 || this.calm < this.wait) return false;
    this.calm = 0;
    this.raised = true;
    this.step--;
    return true;
  }

  /** No chão e ainda atrasado. Se a descida inteira não encurtou o quadro, o limite não são os pixels: a imagem volta. */
  private settle(cost: number): boolean {
    const { from } = this;
    this.from = null;
    if (!from || cost < from.cost * WORTH) return false;
    this.step = from.step;
    this.rest = GIVE_UP_SEC;
    this.stuck = cost;
    return true;
  }
}
