// O corpo por trás da câmera em 1ª pessoa: assenta ao frear, inclina no strafe e leva o tranco do tiro. Puro, sem three.

/** Mola criticamente amortecida que volta a zero. */
class Rebound {
  value = 0;
  speed = 0;
  private readonly rate: number;

  constructor(rate: number) {
    this.rate = rate;
  }

  /** Empurrão que leva a mola a `peak` no auge. */
  push(peak: number): void {
    this.speed += peak * this.rate * Math.E;
  }

  step(dt: number): void {
    const e = Math.exp(-this.rate * dt);
    const slope = this.speed + this.rate * this.value;
    this.value = (this.value + slope * dt) * e;
    this.speed = (slope - this.rate * (this.value / e)) * e;
  }

  settle(): void {
    this.value = this.speed = 0;
  }
}

/** Quanto a cabeça tomba ao cair, em radianos, e em quantos segundos chega lá. */
const DEATH_ROLL = 0.24;
const DEATH_TIP_SEC = 0.15;
/** O tombo de quem morreu há `sec` segundos: bate de uma vez e o mundo já se endireita, para dar para ver quem matou. */
export const deathRoll = (sec: number): number => (sec <= 0 ? 0 : DEATH_ROLL * (sec / DEATH_TIP_SEC) * Math.exp(1 - sec / DEATH_TIP_SEC));

export class CameraBody {
  private readonly dip = new Rebound(11);
  private readonly nod = new Rebound(15);
  private readonly jerk = new Rebound(15);
  private readonly tilt = new Rebound(9);
  private lean = 0;
  private pace: number | null = null;
  private hits = 0;

  /** Metros que a cabeça desceu. */
  get drop(): number { return this.dip.value; }
  get pitch(): number { return this.nod.value + this.dip.value * 0.3; }
  get yaw(): number { return this.jerk.value; }
  get roll(): number { return this.tilt.value - this.lean * 0.016; }

  /** Tomou tiro: a mira sobe, foge para um lado e a cabeça tomba. */
  flinch(damage: number): void {
    const k = Math.min(1, damage / 70);
    const side = this.hits++ % 2 ? -1 : 1;
    this.nod.push(0.014 + 0.024 * k);
    this.jerk.push(side * (0.006 + 0.014 * k));
    this.tilt.push(side * (0.01 + 0.022 * k));
  }

  /** `speed` de 0 a 1, `strafe` de -1 a 1. */
  step(speed: number, strafe: number, dt: number): void {
    if (dt <= 0) return;
    // Freou: o peso desce na perna. Arrancou: a cabeça fica um fio para trás.
    const change = Math.min(0.5, Math.max(-0.5, speed - (this.pace ?? speed)));
    this.pace = speed;
    this.dip.push(change < 0 ? change * 0.034 : -change * 0.012);
    this.lean += (strafe - this.lean) * (1 - Math.exp(-10 * dt));
    for (const spring of [this.dip, this.nod, this.jerk, this.tilt]) spring.step(dt);
  }

  /** Corte de câmera: o corpo novo não herda o tranco do anterior. */
  settle(): void {
    for (const spring of [this.dip, this.nod, this.jerk, this.tilt]) spring.settle();
    this.lean = 0;
    this.pace = null;
  }
}
