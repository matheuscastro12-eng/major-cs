// O relógio da tela contra gente. A rede entrega o round em pedaços, ora cedo, ora tarde; a tela anda no compasso do servidor, com
// o atraso mais curto que aquela rede aguenta. Puro: quem tem hora e fila é o cliente (onlineClient.ts).

/** De quanto em quanto tempo o servidor manda um pedaço, em ms. */
export const PACKET_MS = 200;
/** Folga, em ms, entre um pedaço chegar e a tela precisar dele. */
export const ROOM_MS = 120;
/** Com esta folga não foi a rede que adiantou: ela travou e entregou tudo junto. A tela salta para o agora. */
export const JUMP_MS = 700;
/**
 * Pedaços que têm de chegar com folga sobrando antes de o atraso encolher, e quanto da sobra sai a cada um, em ms: a tela
 * nunca corre mais que 8% além do normal.
 */
const WATCHED = 25;
const EASE = 0.05;
const LEAST_EASE_MS = 6;
const MOST_EASE_MS = 16;

/** Um por round: o que ainda está na tela segue o relógio dele enquanto o próximo já chega. */
export class Pacer {
  /** Hora em que a tela mostra o instante zero do round. */
  private zero = -Infinity;
  private rooms: number[] = [];
  /** Segundos de jogo por segundo. */
  private speed = 1;

  /** O mesmo compasso, para o registro que recomeça. */
  fork(): Pacer {
    const next = new Pacer();
    return Object.assign(next, { zero: this.zero, rooms: this.rooms, speed: this.speed });
  }

  /** Chegou em `now` o pedaço que vai de `from` a `to`, em segundos do round. Devolve a hora em que a tela chega ao fim dele. */
  due(now: number, from: number, to: number, speed: number): number {
    this.speed = speed;
    const [start, end] = [from, to].map((t) => (t * 1000) / speed);
    const room = this.zero + start - now;
    if (room < 0 || room > JUMP_MS) {
      // Chegou depois da hora: a tela já parou à espera dele. Round novo e volta de uma pausa caem aqui também. O fim deste
      // pedaço, curto ou comprido, fica para quando o próximo já tiver chegado com folga.
      this.zero = now + PACKET_MS + ROOM_MS - end;
      this.rooms = [];
    } else {
      this.rooms = [...this.rooms, room].slice(-WATCHED);
      const spare = Math.min(...this.rooms) - ROOM_MS;
      if (this.rooms.length === WATCHED && spare > LEAST_EASE_MS) {
        const step = Math.min(MOST_EASE_MS, Math.max(LEAST_EASE_MS, spare * EASE));
        this.zero -= step;
        this.rooms = this.rooms.map((r) => r - step);
      }
    }
    return this.zero + end;
  }

  /** Segundo do round que a tela mostra em `now`. Pode passar do que já chegou: quem toca para no último quadro. */
  at(now: number): number {
    return ((now - this.zero) * this.speed) / 1000;
  }
}
