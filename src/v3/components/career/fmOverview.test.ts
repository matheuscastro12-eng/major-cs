import { describe, expect, it } from "vitest";
import * as F from "../../engine/career/fmCareer";
import { career, pass, playWeek, quiet, setPlayers, starters } from "../../engine/career/depth/testKit";
import type { FmNode } from "../../engine/career/types";
import { nodeScore, swissGroups, treeLayout } from "./bracket";
import { formSlots, nextWindow, priorityItems, suggestionFor } from "./overview";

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
  it("lê o placar do lado certo", () => {
    const s = playWeek(career(), true),
      m = s.matchHistory.at(-1)!,
      node = (slots: [string, string]) => ({ id: "x", round: "F", slots, matchId: m.id }) as unknown as FmNode;
    expect(nodeScore(s, node([s.userClubId, m.opponentId]))).toEqual([m.scoreUser, m.scoreOpponent]);
    expect(nodeScore(s, node([m.opponentId, s.userClubId]))).toEqual([m.scoreOpponent, m.scoreUser]);
    expect(nodeScore(s, { ...node(["a", "b"]), matchId: undefined } as unknown as FmNode)).toBeNull();
  });
  it("a árvore cabe na largura medida", () => {
    for (const width of [900, 1100, 1180, 1400]) {
      const l = treeLayout(width);
      expect(l.x[3] + l.title).toBeLessThanOrEqual(width);
    }
  });
  it("os grupos do suíço cobrem cada equipe uma vez por rodada", () => {
    let s = quiet(career("furia"));
    for (let i = 0; i < 200; i++) {
      const id = F.currentCompetitionId(s),
        v = id ? F.getCompetitionView(s, id) : null;
      if (v?.standings && v.nodes.some((n) => n.round === "R5")) {
        for (let round = 1; round <= 5; round++) {
          const clubs = swissGroups(v, round).flatMap((g) => g.clubs);
          expect(new Set(clubs).size).toBe(clubs.length);
          expect(swissGroups(v, round).every((g) => g.wins + g.losses === round && g.wins <= 3 && g.losses <= 3)).toBe(true);
        }
        expect(v.field).toHaveLength(16);
        return;
      }
      s = pass(s);
    }
    throw new Error("nenhum suíço concluído");
  }, 30000);
});
