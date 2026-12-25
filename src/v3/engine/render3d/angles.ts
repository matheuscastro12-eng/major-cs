// Ângulos em radianos: diferença pelo lado curto e a mola usada em mira e câmera.

export const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Mola criticamente amortecida para um ângulo: acelera e freia, sem giro linear e sem passar do alvo. */
export class AngleSpring {
  value = 0;
  velocity = 0;

  snap(value: number): void {
    this.value = value;
    this.velocity = 0;
  }

  /** `time` é quanto ela leva para quase chegar, em segundos. */
  step(target: number, time: number, dt: number): number {
    const omega = 2 / Math.max(1e-3, time);
    const change = -angleDelta(this.value, target);
    const e = Math.exp(-omega * dt);
    const temp = (this.velocity + omega * change) * dt;
    this.velocity = (this.velocity - omega * temp) * e;
    this.value += -change + (change + temp) * e;
    return this.value;
  }
}
