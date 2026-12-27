import { describe, expect, it } from 'vitest';
import type { FormatId } from '../../data/tournaments.ts';
import { championOf, FORMATS, isAlive, nodesOf, outcomeOf, pendingNode, placeBands, placeOf, playOut, prizeShare, qualified, settleNode, stageTeams, swissTable } from './formats.ts';
import type { FmCompetition, FmNode } from './types.ts';

const IDS = Object.keys(FORMATS) as FormatId[];
const open = (formatId: FormatId): FmCompetition => ({
  id: `t1-${formatId.toLowerCase()}`, season: 1, eventIds: ['x'], formatId, nodes: [], phase: 'ENTRY',
  field: Array.from({ length: FORMATS[formatId].size }, (_, i) => ({ clubId: `c${i}`, seed: i + 1, points: 2000 - i * 40 })),
});
const finish = (e: FmCompetition) => playOut(e, null, 1, 'sal');
/** O clube joga até cair ou levar a taça; `wins` decide cada série. */
function campaign(formatId: FormatId, club: string, wins: (n: FmNode, i: number) => boolean) {
  let e = open(formatId);
  const played: FmNode[] = [];
  for (const part of [0, 1] as const) {
    for (e = playOut(e, club, part, 'sal'); pendingNode(e, club); e = playOut(e, club, part, 'sal')) {
      const node = pendingNode(e, club)!;
      const rival = node.slots.find((x) => x !== club)!;
      played.push(node);
      e = settleNode(e, node.id, { winnerId: wins(node, played.length - 1) ? club : rival, score: [2, 0], matchId: `m${played.length}`, origin: 'CAREER' });
      expect(played.length).toBeLessThan(20);
    }
  }
  return { edition: e, played };
}

describe('formatos', () => {
  it.each(IDS)('%s chega ao campeão com cada fase do tamanho certo e a mesma chave na mesma semente', (id) => {
    const e = finish(open(id));
    expect(e.phase).toBe('CLOSED');
    expect(championOf(e)).toBeTruthy();
    expect(finish(open(id))).toEqual(e);
    FORMATS[id].stages.forEach((stage, i) => {
      const teams = stageTeams(e, i);
      expect(teams).toHaveLength(stage.size);
      expect(new Set(teams).size).toBe(stage.size);
      expect(new Set(qualified(e, i)).size).toBe(stage.advance);
      const nodes = nodesOf(e.nodes, i);
      expect(new Set(nodes.flatMap((n) => n.slots))).toEqual(new Set(teams));
      // Ninguém joga duas vezes na mesma rodada.
      for (const step of new Set(nodes.map((n) => n.step))) {
        const slots = nodes.filter((n) => n.step === step).flatMap((n) => n.slots);
        expect(new Set(slots).size).toBe(slots.length);
      }
      if (stage.kind === 'SWISS') {
        expect(nodes).toHaveLength(33);
        expect(swissTable(teams, nodes).filter((t) => t.wins === 3)).toHaveLength(8);
      }
    });
  });

  it.each(IDS)('%s dá uma colocação a cada inscrito e a premiação cabe no prêmio', (id) => {
    const e = finish(open(id));
    const places = e.field.map((f) => placeOf(e, f.clubId)!);
    expect(places.every(Boolean)).toBe(true);
    for (const [best, worst] of places) expect(places.filter(([b, w]) => b === best && w === worst)).toHaveLength(worst - best + 1);
    expect(places.reduce((sum, p) => sum + prizeShare(p), 0)).toBeLessThanOrEqual(1.001);
    const bands = placeBands(id);
    expect(new Set(places.map(String))).toEqual(new Set(bands.map(String)));
    expect(bands.at(-1)![1]).toBe(e.field.length);
  });

  it('16 times em dois grupos de oito com três vagas cada: os dez que ficam nos grupos dividem o 7–16º', () => {
    // Não há jogo entre quem cai num grupo e quem cai no outro: nada diz quem é o 7º. Vale para o 4º do grupo como para o último.
    const e = finish(open('MASTERS_16')), out = e.field.filter((f) => placeOf(e, f.clubId)![0] === 7);
    expect([out.length, new Set(out.map((f) => String(placeOf(e, f.clubId))))]).toEqual([10, new Set(['7,16'])]);
    expect(placeBands('MASTERS_16')).toEqual([[1, 1], [2, 2], [3, 4], [5, 6], [7, 16]]);
  });

  it.each(IDS)('%s cumpre o que o jogo prometia: quem se classificaria segue, quem cairia sai', (id) => {
    for (const pattern of [[true], [false], [true, false], [false, true], [true, true, false]]) {
      let e = open(id);
      const club = `c${FORMATS[id].size / 2}`;
      for (const part of [0, 1] as const) {
        for (e = playOut(e, club, part, 'sal'); pendingNode(e, club);) {
          const node = pendingNode(e, club)!;
          const won = pattern[e.nodes.filter((n) => n.matchId).length % pattern.length];
          const told = outcomeOf(e, node, club, won);
          e = settleNode(e, node.id, { winnerId: won ? club : node.slots.find((x) => x !== club)!, matchId: node.id, origin: 'CAREER' });
          e = playOut(e, club, part, 'sal');
          const next = pendingNode(e, club);
          if (told.kind === 'TITLE') expect(championOf(e)).toBe(club);
          else expect([told.kind, isAlive(e, club)]).toEqual([told.kind, told.kind !== 'OUT']);
          if (told.kind === 'ROUND' && next) expect(next.round).toBe(told.round);
          if (told.kind === 'RECORD') expect(next!.stage).toBe(node.stage);
          if (told.kind === 'QUALIFIED' && next) expect(next.stage).toBe(node.stage! + 1);
        }
      }
    }
  });

  it.each(IDS)('%s: vencer tudo dá o título e perder tudo elimina', (id) => {
    for (const club of ['c0', `c${FORMATS[id].size - 1}`]) {
      const best = campaign(id, club, () => true);
      expect(championOf(best.edition)).toBe(club);
      expect(placeOf(best.edition, club)).toEqual([1, 1]);
      const worst = campaign(id, club, () => false);
      expect(isAlive(worst.edition, club)).toBe(false);
      expect(worst.played.length).toBe({ SWISS: 3, DOUBLE16: 2, DOUBLE8: 2, GSL: 2, KNOCKOUT: 1, SIX: 1 }[FORMATS[id].stages[best.played[0].stage!].kind]);
    }
  });

  it('o Major é de 32, com três suíços, MD1 fora do jogo decisivo, última fase toda em MD3 e final em MD5', () => {
    const e = finish(open('MAJOR'));
    expect(e.nodes).toHaveLength(33 * 3 + 7);
    const first = nodesOf(e.nodes, 0);
    expect(first.filter((n) => n.step! < 2).every((n) => n.bestOf === 1)).toBe(true);
    expect(first.filter((n) => n.step === 4).every((n) => n.bestOf === 3)).toBe(true);
    expect(nodesOf(e.nodes, 2).every((n) => n.bestOf === 3)).toBe(true);
    expect(e.nodes.filter((n) => n.bestOf === 5).map((n) => n.round)).toEqual(['F']);
    // O 1º do ranking só entra na terceira fase; o 20º começa na primeira.
    expect(campaign('MAJOR', 'c0', () => true).played[0].stage).toBe(2);
    expect(campaign('MAJOR', 'c20', () => true).played[0].stage).toBe(0);
  });

  it('evento de duas semanas para no fim da primeira e guarda os playoffs para a segunda', () => {
    for (const id of ['MAJOR', 'MASTERS_24', 'WORLD_CUP'] as const) {
      const half = playOut(open(id), null, 0, 'sal');
      expect(half.phase).not.toBe('CLOSED');
      expect(half.nodes.some((n) => !n.winnerId)).toBe(true);
      expect(finish(half)).toEqual(finish(open(id)));
    }
  });
});
