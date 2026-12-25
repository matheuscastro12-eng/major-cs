// Tática e treino numa página só: os sete mapas, as jogadas dos dois lados, a semana, e o que abre por cima dela.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MAP_IDS, MAP_UNIT_POSITIONS } from "../../../data/maps";
import { PLAY_ROLES, playsOf } from "../../../data/plays";
import { career, quiet, starters } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { playName } from "../../../engine/plays";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import ChanceWhy from "../ChanceWhy";
import { fmWeek, mapName } from "../fmWeek";
import { tenths } from "../prepText";
import DayOptions from "./DayOptions";
import { placesOn, placeText } from "./places";
import PlayPeek from "./PlayPeek";
import PlaysScreen from "./PlaysScreen";
import { planName } from "./playText";
import SideChoices from "./SideChoices";
import { CLOCK, filmOf, stopsOf, throwsOf } from "./ways";
import type { Spots } from "./ways";
import WeekStrip from "./WeekStrip";
import WeekTotal from "./WeekTotal";

const noop = () => {};
/** Só o texto que se lê: sem marcação nem escapes. */
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"').replace(/\s+/g, " ");
const show = (page: React.ReactNode) => renderToStaticMarkup(page);
const screen = (s: F.FmCareerState, map = "", pane = "") => show(<PlaysScreen s={s} set={noop} w={fmWeek(s)} initialMap={map} initialPane={pane} />);
const HOLE = /\{\w+\}|undefined|NaN|plays\.\w|\[object/;
const before = getLocale();
beforeEach(() => {
  setLocale("pt-BR");
  vi.stubGlobal("innerWidth", 1280);
});
afterAll(() => {
  setLocale(before);
  vi.unstubAllGlobals();
});

const s = F.studyRival(quiet(F.completeFmVeto(career("mibr")))),
  rival = F.getNextFmOpponent(s)!;

describe("tática e treino", () => {
  it("nos sete mapas e dos dois lados, cada jogada aparece com o que a conta dá", () => {
    for (const map of MAP_IDS) for (const side of ["TR", "CT"] as const) {
      const plays = F.playsAgainst(s, rival, map).filter((p) => p.play.side === side),
        text = read(screen(s, map, plays[0].play.id));
      expect([map, side, HOLE.exec(text)?.[0]]).toEqual([map, side, undefined]);
      for (const p of plays) expect(text, p.play.id).toContain(`${t(playName(p.play.id))} ${tenths(p.pp)}`);
      for (const p of starters(s)) expect(text, map).toContain(p.nick);
    }
  });

  it("em dez idiomas não falta texto, e cada jogada tem o nome dela", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const text = read(screen(s, "de_nuke", "nuke-ct-retake"));
      expect([code, HOLE.exec(text)?.[0]]).toEqual([code, undefined]);
      for (const p of playsOf("de_nuke", "CT")) expect(text, code).toContain(t(playName(p.id)));
    }
  });

  it("abre no mapa do próximo jogo, na jogada do livro que mais rende", () => {
    const mapId = fmWeek(s).mapId,
      best = F.playsAgainst(s, rival, mapId).filter((p) => p.inBook && p.play.side === "TR").reduce((a, b) => (a.pp >= b.pp ? a : b)),
      html = screen(s);
    expect(html).toMatch(new RegExp(`<h2 id="pl-name">${t(playName(best.play.id))}`));
  });

  it("a chance de cada mapa abre em parcelas que fecham com o número da lista de mapas", () => {
    const strip = read(screen(s));
    for (const map of MAP_IDS) {
      const pct = Math.round(F.explainFmChance(s, map)!.chance * 100),
        why = read(show(<ChanceWhy s={s} w={fmWeek(s)} map={map} />));
      expect(why).toContain(t("chance.title", { pct, map: mapName(map) }));
      expect(strip).toContain(`${mapName(map)} ${t("tactics.chance")} ${pct}%`);
    }
  });

  it("o número do botão de treinar é o total da semana depois menos o de antes, os três como a tela escreve", () => {
    const figure = (text: string) => Number(/[+−]\d+,\d/.exec(text)![0].replace("+", "").replace("−", "-").replace(",", ".")),
      total = (x: F.FmCareerState) => figure(read(show(<WeekTotal s={x} />))),
      button = (html: string) => {
        const [, look, face] = /<button type="button" class="(pl-train[^"]*)">(.*?)<\/button>/.exec(html)!;
        return { main: look.includes("fm-cta"), text: read(face) };
      };
    for (const club of ["legacy", "furia", "m80", "mibr"]) {
      const free = F.studyRival(quiet(F.completeFmVeto(career(club)))),
        kind = F.TOPIC_BLOCK[F.rivalAsk(free, F.getNextFmOpponent(free)!)],
        // Só sobram os dias do assunto que o jogo pede: tirar um deles custa.
        full = F.setWeeklySchedule(free, [{ kind }, { kind }, ...starters(free).slice(0, 3).map((p) => ({ kind: "AIM_DM" as const, playerId: p.id }))]);
      for (const x of [free, full]) {
        const html = screen(x),
          id = F.getMapPlaybook(x, x.selectedMapId).plays.TR.find((p) => html.includes(`<h2 id="pl-name">${t(playName(p))}`))!,
          { day, next, change } = F.bestDay(x, id)!,
          lesson = F.playLessons(x).find((l) => l.day === day),
          { main, text } = button(html);
        expect([club, figure(text)]).toEqual([club, Math.round((total(next) - total(x)) * 10) / 10]);
        // O domínio prometido é o que a agenda mostra depois do toque.
        const learned = F.playLessons(next).filter((l) => l.playId === id);
        if (learned.length === 1) expect(text).toContain(`${learned[0].from} → ${learned[0].to}`);
        expect(text).toContain(t("plays.leaves", { block: lesson ? t(playName(lesson.playId)) : td(F.TRAINING_BLOCKS[F.getWeeklySchedule(x).blocks[day].kind].label) }));
        // A troca que custa perde o destaque, e o botão segue valendo.
        expect([club, main]).toEqual([club, change! >= 0]);
      }
    }
    // Num mapa que não é o do jogo, o número diz em qual a conta foi feita.
    const away = MAP_IDS.find((m) => m !== s.selectedMapId)!;
    expect(button(screen(s, away)).text).toContain(t("plays.inWeekOn", { map: mapName(s.selectedMapId) }));
  });

  it("uma jogada aberta por cima de outra tela mostra o desenho, os cinco e o treino dela", () => {
    const text = read(show(<PlayPeek s={s} set={noop} id="mirage-a-split" />));
    for (const word of [t(playName("mirage-a-split")), t("plays.train"), ...starters(s).map((p) => p.nick)]) expect(text).toContain(word);
    expect(HOLE.test(text)).toBe(false);
  });

  it("save de antes das jogadas abre na tela, com o livro do assistente", () => {
    const file = JSON.stringify({ ...s, depth: { ...s.depth, playbooks: undefined } }),
      old = F.migrateFmCareer(JSON.parse(file)),
      text = read(screen(old, "de_mirage"));
    expect(HOLE.test(text)).toBe(false);
    expect(text).toContain(t("plays.inBook", { n: F.BOOK_SIZE.TR.usual, max: F.BOOK_SIZE.TR.max }));
  });
});

describe("um nome só por lugar", () => {
  const SIDES = ["TR", "CT"] as const,
    sites = () => ["A", "B"].map((site) => t("plays.site", { site }));

  it("todo ponto que a tela cita tem nome, e é a palavra que a partida usa", () => {
    for (const map of MAP_IDS) {
      const cited = SIDES.flatMap((side) => [...F.sideSpots(map, side), ...playsOf(map, side).flatMap((p) => [...Object.values(p.men).flat(), ...p.nades.map((n) => n.at)])]);
      for (const id of new Set(cited)) {
        const name = placeText(map, id);
        expect([map, id, sites().includes(name) || placesOn(map, [id]).some((p) => p.said && p.text === name)]).toEqual([map, id, true]);
      }
    }
    setLocale("en");
    for (const map of MAP_IDS) for (const [id, label] of MAP_UNIT_POSITIONS[map].calloutLabels) {
      if (!label.startsWith("SITE")) expect(`${map} ${placeText(map, id).toLowerCase()}`).toBe(`${map} ${td(label).toLowerCase()}`);
    }
  });

  it("o que a lista dos cinco diz está escrito no mapa", () => {
    for (const map of MAP_IDS) for (const side of SIDES) for (const { id } of playsOf(map, side)) {
      const html = show(<PlayPeek s={s} set={noop} id={id} />).replaceAll("<!-- -->", ""),
        written = [...html.matchAll(/class="fm-callout"[^>]*>([^<]+)</g)].map((m) => m[1]),
        paths = [...html.matchAll(/<small>[^<]* · ([^<]+)<\/small>/g)].map((m) => m[1]);
      expect([id, paths.length]).toEqual([id, 5]);
      expect([id, paths.flatMap((p) => p.split(" → ")).filter((name) => !written.includes(name) && !sites().includes(name))]).toEqual([id, []]);
    }
  });
});

describe("a jogada tocando no mapa", () => {
  it("o relógio de cada boneco só anda para a frente, e a mesma mão solta uma granada de cada vez", () => {
    for (const map of MAP_IDS) for (const play of [...playsOf(map, "TR"), ...playsOf(map, "CT")]) for (const mastery of ["RAW", "DRILLED", "SHARP"] as const) {
      // No lugar de cada um, e com os cinco trocados entre eles.
      for (const turn of [0, 1, 2]) {
        const spots = Object.fromEntries(PLAY_ROLES.map((slot, i) => [slot, play.men[PLAY_ROLES[(i + turn) % PLAY_ROLES.length]][0]])) as Spots,
          throws = throwsOf(play, spots, mastery),
          stops = stopsOf(play, spots, "A");
        for (const slot of PLAY_ROLES) {
          const at = filmOf(map, stops[slot], slot, mastery, throws).map((f) => f.at),
            mine = throws.filter((x) => x.nade.by === slot).map((x) => x.at).sort((a, b) => a - b),
            who = [play.id, mastery, turn, slot];
          // O navegador recusa quadro fora de ordem, e a tela inteira cai.
          expect([...who, at.findIndex((ms, i) => ms < (at[i - 1] ?? 0) || ms > CLOCK.TOTAL)]).toEqual([...who, -1]);
          expect([...who, mine.some((ms, i) => i > 0 && ms - mine[i - 1] < 300)]).toEqual([...who, false]);
        }
      }
    }
  });
});

describe("a semana", () => {
  const strip = (x: F.FmCareerState) => read(show(<WeekStrip s={x} set={noop} map={x.selectedMapId} total />));

  it("diz quanto vale, por dia e no total, e o que eles treinaram", () => {
    const w = F.weekWorth(s)!;
    for (const { code } of LOCALES) {
      setLocale(code);
      const text = strip(s);
      expect([code, HOLE.exec(text)?.[0]]).toEqual([code, undefined]);
      for (const n of [w.points, w.theirs.points, ...w.days.map((d) => d.points)]) expect(text, code).toContain(tenths(n));
    }
  });

  it("na segunda diz a chance de hoje e a de sábado, a troca de treino muda a de sábado, e no sábado sobra a do jogo", () => {
    const pct = (n: number) => `${Math.round(n * 100)}%`,
      total = (x: F.FmCareerState) => read(show(<WeekTotal s={x} />)),
      line = (x: F.FmCareerState) => {
        const { mapId, to } = F.weekWorth(x)!;
        return t("training.worth.saturday", { map: mapName(mapId), now: pct(F.explainFmChance(x, mapId)!.chance), then: pct(to) });
      },
      idle = ([0, 1, 2, 3, 4] as const).reduce((x, d) => F.setTrainingBlock(x, d, { kind: "DESCANSO" }), s),
      saturday = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((x) => F.stepCareerDay(x).state, s);
    expect(line(idle)).not.toBe(line(s));
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const x of [s, idle]) expect(total(x), code).toContain(line(x));
      const w = F.weekWorth(saturday)!;
      expect(total(saturday), code).toContain(t("training.worth.chance", { map: mapName(w.mapId), from: pct(w.from), to: pct(w.to) }));
    }
  });

  it("o dia mostra as jogadas do livro, com o domínio que cada uma ganha e o que muda na semana", () => {
    const text = read(show(<DayOptions s={s} set={noop} day={1} map="de_mirage" />)),
      now = F.weekWorth(s)!;
    for (const playId of [...F.getMapPlaybook(s, "de_mirage").plays.TR, ...F.getMapPlaybook(s, "de_mirage").plays.CT]) {
      const next = F.setTrainingBlock(s, 1, { kind: "UTILITARIO", mapId: "de_mirage", playId }),
        lesson = F.playLessons(next).find((l) => l.day === 1)!;
      expect(text).toContain(`${t(playName(playId))} ${t("playbook.level", { from: lesson.from, to: lesson.to })} ${tenths(F.weekChange(now, F.weekWorth(next)!))}`);
    }
    expect(text).toContain(td(F.TRAINING_BLOCKS.RETAKE.label));
  });

  it("encerrada ou sem jogo, abre sem número inventado", () => {
    const done = F.runWeeklySchedule(s),
      idle = { ...s, nextOpponentId: null as unknown as string };
    expect(strip(done)).toContain(t("training.done"));
    for (const x of [done, idle]) expect(HOLE.test(strip(x) + read(screen(x)))).toBe(false);
  });
});

describe("com o plano contra o favorito", () => {
  it("a semana marca os dias dele, conta os ensaios e leva até o plano, em dez idiomas", () => {
    for (const path of F.UPSET_PATHS) {
      const x = F.chooseUpset(s, path),
        plan = F.planWeek(x)!;
      for (const { code } of LOCALES) {
        setLocale(code);
        const html = show(<WeekStrip s={x} set={noop} map={x.selectedMapId} />),
          text = read(html);
        expect([path, code, HOLE.exec(text)?.[0], html.match(/data-reserved/g)?.length]).toEqual([path, code, undefined, plan.need]);
        for (const word of [planName(plan), t("plays.plan.title", { tag: rival.tag }), t("plays.plan.done", { n: 0, need: plan.need })]) expect(text, `${path} ${code}`).toContain(word);
      }
    }
    expect(show(<WeekStrip s={s} set={noop} map={s.selectedMapId} />)).not.toContain("data-reserved");
  });

  it("abrir um dia dele avisa o que ele ensaia antes da troca, e os outros dias não avisam nada", () => {
    const x = F.chooseUpset(s, "HOME"),
      { days } = F.planWeek(x)!,
      { blocks } = F.getWeeklySchedule(x);
    for (const day of [0, 1, 2, 3, 4] as const) {
      const text = read(show(<DayOptions s={x} set={noop} day={day} map={x.selectedMapId} />)),
        own = days.some((d) => d.day === day),
        note = t(blocks[day].kind === "UTILITARIO" ? "plays.plan.dayPlay" : "plays.plan.day", { tag: rival.tag });
      expect([day, text.includes(note), HOLE.test(text)]).toEqual([day, own, false]);
    }
  });

  it("na correria o ritmo é o do plano, dos dois lados", () => {
    const pace = (x: F.FmCareerState, side: "TR" | "CT") => read(show(<SideChoices s={x} set={noop} w={fmWeek(x)} map={x.selectedMapId} side={side} />));
    for (const side of ["TR", "CT"] as const) {
      expect(pace(s, side)).toContain(`${t("tactics.ritmoDeJogo")} ${t("tactics.padrao")}`);
      expect(pace(F.chooseUpset(s, "CHAOS"), side)).toContain(`${t("tactics.ritmoDeJogo")} ${t("tactics.agressivo")}`);
    }
  });
});
