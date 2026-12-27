import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { formatNumber } from "../../i18n";
import "./numberShift.css";

type Props = {
  /** Valor de agora. Mudou com a peça na tela: ela sai do valor que estava à vista. */
  value: number;
  /** Valor de antes, quando a mudança foi em outro lugar: recibo, resultado, contrato. A diferença fica na tela. */
  from?: number;
  /** O que causou: o treino, o jogo, a conversa. Já traduzido. */
  cause?: ReactNode;
  /** Como o número é escrito: moneyK, (n) => `${n}%`. */
  format?: (n: number) => string;
  /** Como a diferença é escrita, sem o sinal: (d) => `${d} pp`. Sem isto, igual ao número. */
  formatDiff?: (n: number) => string;
  /** Casas decimais do valor e da diferença. */
  digits?: number;
  /** Lado bom. Fadiga, preço e pressão melhoram para baixo; "none" deixa sem cor. */
  good?: "up" | "down" | "none";
  /** Posição em ranking: do 12º ao 9º sobe três. */
  rank?: boolean;
  /** Nome deste número neste save: quem volta à tela vê a conta do último valor que viu até o de agora. */
  memory?: string;
  /** Espera antes de correr, em ms: uma linha depois da outra. */
  delay?: number;
  /** Lado da diferença. Com `from`, "below" a põe sempre na linha de baixo. Sem `from`, ela flutua ali por instantes e não empurra nada. */
  place?: "end" | "above" | "below";
  /** Só o número corre, sem a diferença: placar. */
  bare?: boolean;
  className?: string;
};

interface Run {
  /** De onde os algarismos partem e onde param. */
  shown: number;
  to: number;
  /** De onde a diferença é contada enquanto está à vista: três dias seguidos somam uma conta só. */
  base: number;
  leaving: boolean;
  name?: string;
  turn: number;
}

/** Ao abrir a tela, o valor velho fica à vista este tempo antes de correr. */
const READ_MS = 200,
  ROLL_MS = 640,
  HOLD_MS = 2800,
  LEAVE_MS = 200;
/** Último valor que o jogador viu, por nome. Vale até fechar o jogo. */
const lastSeen = new Map<string, number>();

/**
 * Número que muda: vai do valor velho ao novo, com a direção e a causa ao lado.
 * Trocou de pessoa, clube ou save na mesma tela? Dê uma `key` ou um `memory` diferente, senão ele conta de um para o outro.
 */
export default function NumberShift({
  value, from, cause, format, formatDiff, digits = 0, good = "up", rank, memory, delay = 0, place = "end", bare, className,
}: Props) {
  const root = className ? `shift ${className}` : "shift",
    unit = 10 ** digits,
    // O "+ 0" apaga o zero negativo, que sairia escrito "-0".
    cut = (n: number) => Math.round(n * unit) / unit + 0,
    to = cut(value),
    open = (): Run => {
      const shown = cut(from ?? (memory === undefined ? undefined : lastSeen.get(memory)) ?? value);
      return { shown, to, base: shown, leaving: false, name: memory, turn: 0 };
    };
  const [run, move] = useState(open);
  const now = run.name !== memory
    ? open()
    : Object.is(run.to, to) ? run : { ...run, shown: run.to, to, leaving: false, turn: run.turn + 1 };
  if (now !== run) move(now);

  const keep = from !== undefined,
    diff = cut(to - (keep ? cut(from) : now.base)),
    rolling = now.shown !== to,
    busy = rolling || (!keep && diff !== 0),
    wait = delay + (now.turn ? 0 : READ_MS);
  useEffect(() => {
    if (!busy) return;
    const rest = () => move((r) => ({ ...r, shown: r.to, base: r.to, leaving: false }));
    if (keep || bare) {
      const end = setTimeout(rest, wait + ROLL_MS);
      return () => clearTimeout(end);
    }
    const leave = setTimeout(() => move((r) => ({ ...r, leaving: true })), wait + HOLD_MS),
      end = setTimeout(rest, wait + HOLD_MS + LEAVE_MS);
    return () => {
      clearTimeout(leave);
      clearTimeout(end);
    };
  }, [busy, now.turn, keep, bare, wait]);
  useEffect(() => {
    if (memory !== undefined) lastSeen.set(memory, to);
  }, [memory, to]);

  const write = format ?? ((n: number) => formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits })),
    text = write(to),
    note = !bare && diff !== 0;
  if (!rolling && !note) return <span className={root}>{text}</span>;

  const rising = to > now.shown,
    gain = rank ? -diff : diff,
    by = (rank ? (gain > 0 ? "↑" : "↓") : diff > 0 ? "+" : "−") + (formatDiff ?? (rank ? formatNumber : write))(Math.abs(diff));
  return (
    <span
      className={root}
      data-on={keep ? "stay" : "float"}
      data-place={place}
      style={{ "--shift-wait": `${wait}ms` } as CSSProperties}
    >
      <span className="shift-sr">
        {text}
        {note && `, ${by}`}
        {note && cause && <>, {cause}</>}
      </span>
      <span key={now.turn} className="shift-fig" aria-hidden="true">
        {rolling ? wheels(write(now.shown), text, rising, rank ? !rising : rising) : text}
      </span>
      {note && (
        <span
          className="shift-note"
          aria-hidden="true"
          data-tone={good === "none" ? undefined : gain > 0 === (good === "up") ? "good" : "bad"}
          data-dir={gain > 0 ? "up" : "down"}
          data-leaving={now.leaving || undefined}
        >
          <span className="shift-by">{by}</span>
          {cause && <span className="shift-why">{cause}</span>}
        </span>
      )}
    </span>
  );
}

/**
 * Cada algarismo que muda vira um rolo com os números que passam na janela, no sentido da mudança.
 * O rolo é conteúdo de CSS: o texto da página é sempre o valor final.
 */
function wheels(old: string, text: string, rising: boolean, up: boolean): ReactNode[] {
  const reel = (pass: string[], shows: string, nth: number, whole?: boolean) => {
    const far = `${(-100 * (pass.length - 1)) / pass.length}%`;
    return (
      <span
        key={nth}
        className="shift-d"
        data-whole={whole}
        data-pass={(up ? pass : pass.reverse()).join("\n")}
        style={{ "--shift-go": up ? "0%" : far, "--shift-rest": up ? far : "0%", "--shift-nth": nth } as CSSProperties}
      >
        <span>{shows}</span>
      </span>
    );
  };
  // Sobra só algarismo na frente (99 → 100) e o resto casa. Senão ("US$ 1,24 mi" → "US$ 980 mil"), algarismo
  // por algarismo passaria por um valor que nunca existiu: aí o número troca inteiro.
  const room = text.length - old.length,
    digit = (c?: string) => !!c && /\d/.test(c),
    fits = room >= 0 && !/\D/.test(text.slice(0, room)) &&
      [...old].every((c, i) => c === text[room + i] || (digit(c) && digit(text[room + i])));
  if (!fits) return [reel([old, text], text, 0, true)];
  const out: ReactNode[] = [];
  let nth = text.replace(/\D/g, "").length;
  [...text].forEach((ch, i) => {
    const was = old[i - room];
    if (digit(ch)) nth--;
    if (was === ch) {
      const last = out.length - 1;
      if (typeof out[last] === "string") out[last] += ch;
      else out.push(ch);
      return;
    }
    const pass = [was ?? "\u2007"];
    if (was === undefined) pass.push(ch);
    else for (let d = +was; d !== +ch; ) pass.push(String((d = (d + (rising ? 1 : 9)) % 10)));
    out.push(reel(pass, ch, nth));
  });
  return out;
}
