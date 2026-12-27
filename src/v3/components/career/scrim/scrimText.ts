// As frases do grupo e do treino, já com clube, mapa, dia e hora no lugar.
import * as F from "../../../engine/career/fmCareer";
import { getLocale } from "../../../i18n";
import { fillScrim } from "../../../i18n/scrims";
import type { ScrimText } from "../../../i18n/scrims";
import { clubOf, dayFull } from "../fmText";
import { mapName } from "../fmWeek";

/** "20h" em português, "20:00" nos outros. */
export const hourText = (hour: number): string => (getLocale().startsWith("pt") ? `${hour}h` : `${hour}:00`);
export const clockText = (minute: number): string => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
export const clubName = (s: F.FmCareerState, id: string): string => clubOf(s, id)?.name ?? id;

export function chatLine(x: ScrimText, s: F.FmCareerState, m: F.ScrimMsg): string {
  const [map, map2] = (m.maps ?? []).map(mapName),
    lines: readonly string[] = x.chat[m.kind],
    aim = m.aim ? x.aim[m.aim] : "";
  return fillScrim(lines[m.v % lines.length], {
    them: m.them ? clubName(s, m.them) : "", map: map ?? "", map2: map2 ?? "", day: m.on === undefined ? "" : dayFull(m.on), hour: m.hour === undefined ? "" : hourText(m.hour),
    score: m.score ? `${m.score[0]}–${m.score[1]}` : "", aim: getLocale() === "de" ? aim : aim.toLocaleLowerCase(getLocale()),
  });
}

type Said = { text: string; tone?: "good" | "bad" };
/** Uma frase curta da comissão sobre o que está dando certo ou errado até aqui. */
export function staffLine(x: ScrimText, rounds: readonly F.ScrimRound[], calls: readonly F.ScrimCall[]): Said {
  const n = rounds.length,
    say = (key: keyof ScrimText["staff"], tone?: Said["tone"], params?: Record<string, number>): Said => ({ text: fillScrim(x.staff[key], params), tone });
  if (!n) return say("start");
  const call = calls.at(-1);
  if (call && n - call.after < 2) return say(call.kind === "STOP" ? "stop" : "repeat");
  const run = (won: boolean) => rounds.slice(-3).every((r) => r.won === won) && n >= 3,
    mine = rounds.filter((r) => r.won).length,
    [ok, total] = F.repsOf(rounds);
  if (n === 12 || n === 13) return say("half");
  if (Math.max(mine, n - mine) >= 13 && n < 24 && n % 4 === 0) return say("done");
  if (run(false)) return say("losing", "bad");
  if (run(true)) return say("winning", "good");
  if (n % 3 === 0 && total >= 3) return ok / total >= 0.6 ? say("aimGood", "good", { ok, total }) : say("aimBad", "bad", { ok, total });
  const held = rounds.filter((r) => r.side === "CT"),
    onA = held.filter((r) => r.site === "A").length;
  if (rounds.at(-1)!.side === "CT" && held.length >= 5 && Math.abs(onA / held.length - 0.5) >= 0.2) return say(onA * 2 > held.length ? "siteA" : "siteB");
  const rate = (list: readonly F.ScrimRound[]) => (list.length ? list.filter((r) => r.won).length / list.length : 0);
  if (n > 16) {
    const [atk, def] = [rate(rounds.filter((r) => r.side === "TR")), rate(held)];
    if (Math.abs(atk - def) >= 0.25) return say(atk > def ? "attack" : "defense");
  }
  return Math.abs(mine * 2 - n) <= 2 ? say("even") : total ? say(ok / total >= 0.5 ? "aimGood" : "aimBad", undefined, { ok, total }) : say("start");
}
