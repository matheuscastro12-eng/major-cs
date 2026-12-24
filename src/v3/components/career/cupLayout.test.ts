import { describe, expect, it } from "vitest";
import type { FormatId } from "../../data/tournaments";
import { currentStage, FORMATS, isAlive, nodesOf, pendingNode, playOut, settleNode, stageTeams, swissTable } from "../../engine/career/formats";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import type { FmCompetition, FmNode } from "../../engine/career/types";
import { aheadCards, boardStage, focusStage, stageRecord, wholeCup } from "./cupLayout";
import type { Board, BoardStage, Box } from "./cupLayout";
import { beatsOf, freshIn, MOMENT_MS } from "./cupMoment";

const IDS = Object.keys(FORMATS) as FormatId[];
const open = (formatId: FormatId): FmCompetition => ({
  id: "ed", season: 1, eventIds: ["x"], formatId, nodes: [], phase: "ENTRY",
  field: Array.from({ length: FORMATS[formatId].size }, (_, i) => ({ clubId: `c${i}`, seed: i + 1, points: 2000 - i * 40 })),
});
/** Só o que a chave lê da edição. */
const viewOf = (e: FmCompetition, me: string) =>
  ({
    formatId: e.formatId, field: e.field, stage: currentStage(e), status: pendingNode(e, me) ? "UPCOMING" : isAlive(e, me) ? "QUALIFIED" : "ELIMINATED",
    stages: FORMATS[e.formatId!].stages.map((spec, i) => {
      const nodes = nodesOf(e.nodes, i),
        teams = nodes.length ? stageTeams(e, i) : [];
      return { ...spec, nodes, teams, table: spec.kind === "SWISS" && teams.length ? swissTable(teams, nodes) : null, done: false };
    }),
  }) as unknown as FmCompetitionView;

interface Moment { e: FmCompetition; v: FmCompetitionView; me: string }
/** A campanha de um clube, foto a foto: antes de cada jogo, depois do último e com o evento encerrado. */
function campaign(formatId: FormatId, seed: number, wins: boolean[]): Moment[] {
  const me = `c${seed}`,
    out: Moment[] = [];
  let e = open(formatId),
    played = 0;
  const shoot = () => out.push({ e, v: viewOf(e, me), me });
  for (const part of [0, 1] as const) {
    e = playOut(e, me, part, "sal");
    shoot();
    for (let node = pendingNode(e, me); node; node = pendingNode(e, me)) {
      const winnerId = wins[played++ % wins.length] ? me : node.slots.find((x) => x !== me)!;
      e = playOut(settleNode(e, node.id, { winnerId, score: winnerId === node.slots[0] ? [2, 0] : [0, 2], matchId: `m${played}`, origin: "CAREER" }), me, part, "sal");
      shoot();
    }
  }
  return out;
}
const PATTERNS = [[true], [false], [true, false], [false, true], [true, true, false]];
const moments = (id: FormatId) =>
  [0, FORMATS[id].size / 2, FORMATS[id].size - 1].flatMap((seed) => PATTERNS.flatMap((wins) => campaign(id, seed, wins)));

const boxes = (b: Board): Box[] => [...b.rounds.flatMap((r) => [...r.cards, ...r.pools]), ...b.ends, ...(b.cup ? [b.cup] : [])];
const clash = (a: Box, b: Box) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
/** Onde uma linha começa e termina. */
const ends = (path: string) => {
  const n = path.match(/-?[\d.]+/g)!.map(Number);
  return { from: n[0], to: n.at(-1)! };
};

describe("chave da Visão Geral", () => {
  it.each(IDS)("%s mostra cada jogo uma vez, dentro da tela e sem cartão em cima de cartão", (id) => {
    for (const { v, me } of moments(id))
      v.stages.forEach((st, i) => {
        const stage = boardStage(v, i, me);
        // Título, faixa do jogo e chave precisam caber em 800 px de altura.
        expect(stage.height).toBeLessThanOrEqual(420);
        if (st.nodes.length) expect(stage.boards.flatMap((b) => b.rounds.flatMap((r) => [...r.cards, ...r.pools.flatMap((p) => p.cards)])).map((c) => c.node.id).sort()).toEqual(st.nodes.map((n) => n.id).sort());
        for (const b of stage.boards) {
          const all = boxes(b);
          for (const box of all) expect([box.x >= 0, box.x + box.w <= 100.01, box.y >= 0, box.y + box.h <= b.height + 0.01]).toEqual([true, true, true, true]);
          all.forEach((box, k) => expect(all.slice(k + 1).some((other) => clash(box, other))).toBe(false));
        }
      });
  });

  it.each(IDS)("%s acende o caminho do clube, jogo a jogo, até a vaga, a queda ou a taça", (id) => {
    for (const { e, v, me } of moments(id))
      v.stages.forEach((st, i) => {
        const board = boardStage(v, i, me).boards[0],
          cards = board.rounds.flatMap((r) => [...r.cards, ...r.pools.flatMap((p) => p.cards)]),
          mine = cards.filter((c) => c.node.slots.includes(me)).sort((a, b) => (a.node.step ?? 0) - (b.node.step ?? 0)),
          lit = board.links.filter((l) => l.tone === "mine"),
          won = mine.at(-1)?.node.winnerId === me;
        if (!mine.length) return expect(lit).toEqual([]);
        mine.slice(1).forEach((to, k) =>
          expect(lit.some((l) => Math.abs(ends(l.path).from - mine[k].x - mine[k].w) < 0.01 && l.path.endsWith(`H${+to.x.toFixed(3)}`))).toBe(true));
        const { round, winnerId } = mine.at(-1)!.node,
          title = !!board.cup && won && round === "F",
          // Campanha fechada numa fase que acaba em lista: a linha vai até ela.
          over = !!winnerId && (st.kind === "SWISS" || (st.kind === "DOUBLE16" && (round === "LB2" || (round === "UB2" && won) || (round === "LB1" && !won))));
        expect(lit).toHaveLength(mine.length - 1 + Number(title || over));
        // Com jogo marcado, a linha tracejada diz para onde a vitória leva: no mata-mata, até a taça.
        if (pendingNode(e, me)?.stage === i) {
          expect(board.links.some((l) => l.tone === "win") || !board.cup).toBe(true);
          if (board.cup) expect(board.links.filter((l) => l.key.endsWith(">cup")).map((l) => l.tone)).toEqual(["win"]);
        }
      });
  });

  it.each(IDS)("%s promete na fase por vir os confrontos que o motor sorteia depois", (id) => {
    const all = moments(id);
    FORMATS[id].stages.forEach((spec, i) => {
      if (!i) return;
      const before = all.filter(({ v }) => !v.stages[i].nodes.length && v.stages[i - 1].nodes.length);
      for (const { v, me } of before) {
        const after = all.find((m) => m.me === me && m.v.stages[i].nodes.length)?.v;
        if (!after) continue;
        const cards = aheadCards(v, i),
          real = after.stages[i].nodes,
          groups = boardStage(after, i - 1, me).boards;
        // Quem fechou a fase anterior em cada colocação, lido da própria tela.
        const owner = ({ place, group }: { place: number; group?: string }) => {
          const from = groups.find((b) => b.group === group)!;
          return after.stages[i - 1].table?.[place - 1].clubId ?? (from.spots.length ? from.spots : from.ends[0].seats)[place - 1];
        };
        expect(cards.map((c) => c.node.round)).toEqual(real.slice(0, cards.length).map((n) => n.round));
        // As campanhas variam entre as fotos; o que não muda é de onde vem cada lado.
        if (spec.kind === "SWISS" || !groups.length) continue;
        cards.forEach((c, k) =>
          c.seats.forEach((seat, side) => {
            if (seat && real[k].slots[side]) expect(owner(seat)).toBe(real[k].slots[side]);
            if (!seat && c.node.slots[side]) expect(c.node.slots[side]).toBe(real[k].slots[side]);
          }));
      }
    });
  });

  it("desenha o suíço inteiro desde o primeiro dia, e a rodada sorteada ocupa o lugar dela", () => {
    for (const { v, me } of moments("SWISS_16")) {
      const [board] = boardStage(v, 0, me).boards;
      expect(board.rounds.map((r) => r.pools.reduce((sum, p) => sum + p.games, 0))).toEqual([8, 8, 8, 6, 3]);
      for (const r of board.rounds) for (const p of r.pools) expect([0, p.games]).toContain(p.cards.length);
      const [through, out] = board.ends;
      expect([through.seats.length, out.seats.length]).toEqual([8, 8]);
      const table = v.stages[0].table!;
      expect(through.seats.filter(Boolean).sort()).toEqual(table.filter((r) => r.wins === 3).map((r) => r.clubId).sort());
      expect(out.seats.filter(Boolean).sort()).toEqual(table.filter((r) => r.losses === 3).map((r) => r.clubId).sort());
    }
  });

  it("no suíço, quem já fechou a campanha fica onde está quando a rodada seguinte acaba", () => {
    for (const wins of PATTERNS) {
      const shots = campaign("SWISS_16", 0, wins).map(({ v, me }) => boardStage(v, 0, me).boards[0].ends.map((end) => end.seats.filter(Boolean)));
      shots.slice(1).forEach((now, i) => now.forEach((seats, k) => expect(seats.slice(0, shots[i][k].length)).toEqual(shots[i][k])));
      expect(shots.at(-1)!.map((seats) => seats.length)).toEqual([8, 8]);
    }
  });

  it("abre na fase do clube: a que ele joga, a que ele espera ou aquela em que caiu", () => {
    const won = campaign("MAJOR", 31, [true]),
      out = campaign("MAJOR", 31, [true, true, true, false]);
    expect(won.map(({ v, me }) => focusStage(v, me))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3]);
    const last = out.at(-1)!;
    expect(last.v.status).toBe("ELIMINATED");
    expect(focusStage(last.v, last.me)).toBe(last.v.stages.findLastIndex((st) => st.teams.includes(last.me)));
    // Quem não foi chamado vê a fase em andamento.
    expect(focusStage({ ...won.at(-1)!.v, status: "ABSENT" }, "fora")).toBe(3);
  });

  it("mostra o evento inteiro só quando ele cabe, e conta a campanha de cada fase", () => {
    const whole = IDS.filter((id) => wholeCup(campaign(id, 0, [true])[0].v, "c0"));
    expect(whole).toEqual(expect.arrayContaining(["RIVALS_8", "GSL_8", "CUP_8"]));
    expect(whole).not.toContain("MAJOR");
    const { v, me } = campaign("SWISS_16", 0, [true, true, false, true]).at(-1)!;
    expect(stageRecord(v.stages[0], me)).toEqual({ wins: 3, losses: 1 });
    expect(stageRecord(v.stages[0], "fora")).toBeNull();
  });
});

describe("depois do jogo", () => {
  /** Cada foto com a anterior e a partida do clube que as separa. */
  const steps = (id: FormatId) =>
    [0, FORMATS[id].size / 2, FORMATS[id].size - 1].flatMap((seed) => PATTERNS.flatMap((wins) => {
      const shots = campaign(id, seed, wins);
      return shots.slice(1).flatMap((now, i) => {
        const was = shots[i],
          last = now.e.nodes.find((n) => n.matchId && !was.e.nodes.some((x) => x.id === n.id && x.matchId));
        return last ? [{ was, now, last }] : [];
      });
    }));

  it.each(IDS)("%s: entra em cena exatamente o que a partida mudou", (id) => {
    for (const { was, now, last } of steps(id)) {
      const old = new Map(was.e.nodes.map((n) => [n.id, n])),
        nodes = new Map(now.e.nodes.map((n) => [n.id, n]));
      for (const n of now.e.nodes) {
        const before = old.get(n.id),
          changed = [n.slots[0] && !before?.slots[0] && "side0", n.slots[1] && !before?.slots[1] && "side1", n.winnerId && !before?.winnerId && "score"].filter(Boolean);
        expect([n.id, freshIn(n, last, nodes)]).toEqual([n.id, changed]);
      }
    }
  });

  it.each(IDS)("%s: o placar do clube abre, a rodada dele vem antes das seguintes, as vagas novas entram e tudo cabe no tempo", (id) => {
    const owners = (stages: BoardStage[]) => stages.flatMap((st) => st.boards.flatMap((b) => [...b.spots, ...b.ends.flatMap((end) => end.seats)].filter(Boolean).map((club) => `${st.stage} ${club}`)));
    for (const { was, now: { v, me }, last } of steps(id)) {
      const stages = wholeCup(v, me) ?? [boardStage(v, focusStage(v, me), me)],
        beats = beatsOf(stages, last, me),
        at = (step: (n: FmNode) => boolean) => beats.filter((b) => b.part !== "seat" && b.id !== last.id && step(v.stages.flatMap((st) => st.nodes).find((n) => n.id === b.id)!)).map((b) => b.at),
        others = (n: FmNode) => !n.slots.includes(me);
      for (const b of beats) expect(b.at + 160).toBeLessThanOrEqual(MOMENT_MS);
      const own = beats.find((b) => b.id === last.id && b.part === "score");
      // Trocou de fase: o jogo que acabou já não está no desenho, e a campanha dele aparece na aba.
      if (stages.some((st) => st.stage === last.stage)) expect(own!.at).toBe(Math.min(...beats.map((b) => b.at)));
      else expect(own).toBeUndefined();
      const round = at((n) => others(n) && n.stage === last.stage && n.step === last.step),
        after = at((n) => others(n) && (n.stage! > last.stage! || n.step! > last.step!));
      if (round.length && after.length) expect(Math.max(...round)).toBeLessThanOrEqual(Math.min(...after));
      // Vaga que já tinha dono fica parada.
      const had = owners(stages.map((st) => boardStage(was.v, st.stage, me)));
      expect(beats.filter((b) => b.part === "seat").map((b) => b.id).sort()).toEqual(owners(stages).filter((x) => !had.includes(x)).map((x) => x.split(" ")[1]).sort());
    }
  });
});
