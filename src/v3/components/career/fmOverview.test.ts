import { describe, expect, it } from "vitest";
import * as F from "../../engine/career/fmCareer";
import { career, pass, playSeries, quiet, setPlayers, starters } from "../../engine/career/depth/testKit";
import { bracketLayout, CARD, pathOf, swissPools } from "./bracket";
import { formSlots, nextWindow, priorityItems, suggestionFor } from "./overview";

/** Um campeonato de cada formato que a FURIA disputa nas primeiras semanas, já encerrado. */
let editions: { v: F.FmCompetitionView }[] | null = null;
function seen() {
  if (editions) return editions;
  let s = quiet(career("furia"));
  const byFormat = new Map<string, F.FmCompetitionView>();
  for (let i = 0; i < 80; i++) {
    const id = s.matchHistory[0]?.competitionId,
      v = id ? F.getCompetitionView(s, id) : null;
    if (v?.phase === "CLOSED") byFormat.set(v.formatId, v);
    s = pass(s);
  }
  return (editions = [...byFormat.values()].map((v) => ({ v })));
}

describe("forma e quinteto", () => {
  it("mostra sempre cinco posições, a mais recente à direita", () => {
    expect(formSlots([])).toEqual([null, null, null, null, null]);
    expect(formSlots(["V", "D"])).toEqual([null, null, null, "V", "D"]);
    expect(formSlots(["V", "V", "D", "V", "D", "D"])).toEqual(["V", "D", "V", "D", "D"]);
  });
  it("completa cinco titulares sem mexer num quinteto válido", () => {
    const s = career();
    expect(F.completeLineup(s)).toBe(s);
    const [a, b] = starters(s);
    const short = setPlayers(s, (p) => (p.id === a.id || p.id === b.id ? { isStarter: false } : {}));
    expect(starters(F.completeLineup(short))).toHaveLength(5);
    const full = setPlayers(s, () => ({ isStarter: true }));
    expect(starters(F.completeLineup(full))).toHaveLength(5);
  });
});

describe("prioridades e sugestão", () => {
  it("não repete a carta que já aparece como decisão", () => {
    let s = quiet(career());
    for (let i = 0; i < 25; i++) {
      const keys = priorityItems(s).map((x) => x.key);
      expect(new Set(keys).size).toBe(keys.length);
      const mails = priorityItems(s).flatMap((x) => (x.kind === "MAIL" ? [x.mail.id] : [])),
        refs = F.getAdvanceStops(s).flatMap((x) => (x.ref?.kind === "SALE" ? [x.ref.messageId] : x.ref?.kind === "MAIL" ? [x.ref.sourceId] : []));
      expect(mails.filter((id) => refs.includes(id))).toEqual([]);
      s = pass(s);
    }
  });
  it("pede descanso com o time cansado e estudo ou treino com ele inteiro", () => {
    const s = quiet(career());
    const tired = suggestionFor(s, 90),
      fresh = suggestionFor(s, 10);
    expect(["REST", "STUDY"]).toContain(tired);
    expect(fresh).not.toBe("REST");
  });
  it("a próxima janela fica depois da semana atual", () => {
    const s = career();
    expect(nextWindow(s)!.week).toBeGreaterThan(s.week);
    expect(nextWindow({ ...s, week: 99 })).toBeNull();
  });
});

describe("chave", () => {
  it("o caminho lê o placar do lado do clube e leva até a taça", () => {
    const s = playSeries(quiet(career("furia")), true),
      m = s.matchHistory[0],
      v = F.getCompetitionView(s, m.competitionId!)!,
      path = pathOf(v, s.userClubId);
    expect(path[0]).toMatchObject({ state: "won", opponentId: m.opponentId, score: [m.scoreUser, m.scoreOpponent], matchId: m.id });
    expect(path.filter((x) => x.state === "next").length).toBeLessThanOrEqual(1);
    expect(path.at(-1)!.state).not.toBe("won");
  });
  it("a chave cabe na largura medida, sem cartão em cima de cartão", () => {
    let brackets = 0;
    for (const { v } of seen())
      for (const st of v.stages.filter((x) => x.kind !== "SWISS" && x.nodes.length))
        for (const width of [900, 1180]) {
          const l = bracketLayout(st.nodes, width);
          brackets++;
          expect(l.cards).toHaveLength(st.nodes.length);
          for (const c of l.cards) {
            expect(c.x + l.col).toBeLessThanOrEqual(width);
            expect(c.y + CARD.height).toBeLessThanOrEqual(l.height);
            for (const d of l.cards) if (c !== d && c.x === d.x) expect(Math.abs(c.y - d.y)).toBeGreaterThanOrEqual(CARD.height);
          }
        }
    expect(brackets).toBeGreaterThan(4);
  });
  it("cada equipe do suíço joga uma vez por rodada, contra quem tem a mesma campanha", () => {
    let rounds = 0;
    for (const { v } of seen())
      for (const st of v.stages.filter((x) => x.kind === "SWISS" && x.done))
        swissPools(st).forEach((pools, i) => {
          rounds++;
          const clubs = pools.flatMap((p) => p.nodes.flatMap((n) => n.slots));
          expect(new Set(clubs).size).toBe(clubs.length);
          expect(pools.every((p) => p.wins + p.losses === i && p.wins < 3 && p.losses < 3)).toBe(true);
        });
    expect(rounds).toBeGreaterThanOrEqual(5);
  });
});
