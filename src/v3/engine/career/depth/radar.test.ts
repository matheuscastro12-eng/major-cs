import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import { advance, career, patch, setPlayers, starters } from './testKit.ts';

const know = (s: F.FmCareerState, value: number) => patch(s, { knowledge: Object.fromEntries(s.clubs.flatMap((c) => c.players).concat(s.freeAgents).map((p) => [p.id, value])) });
const world = advance(career('mibr'), 7);

describe('o que falta no time', () => {
  it('função vazia vem antes de tudo; contrato no fim e elo fraco dizem de quem e quanto', () => {
    const s = career('mibr');
    const awp = starters(s).find((p) => p.role === 'AWP')!;
    const [first] = F.squadNeeds(setPlayers(s, (p) => (p.id === awp.id ? { role: 'ENTRY' } : {})));
    expect(first).toEqual({ code: 'VAGA', role: 'AWP', player: null, value: 0 });
    const ending = F.squadNeeds(setPlayers(s, (p) => ({ contractMonths: p.id === awp.id ? 3 : 24 })));
    expect(ending.find((n) => n.code === 'CONTRATO')).toEqual({ code: 'CONTRATO', role: 'AWP', player: { id: awp.id, nick: awp.nick }, value: 3 });
    const weak = F.squadNeeds(setPlayers(s, (p) => ({ contractMonths: 24, age: 22, ...(p.id === awp.id ? { overall: 60 } : { overall: 95, potential: 95 }) })));
    expect(weak).toHaveLength(1);
    expect(weak[0]).toMatchObject({ code: 'ELO_FRACO', role: 'AWP', player: { id: awp.id } });
    expect(weak[0].value).toBeGreaterThan(10);
  });

  it('no máximo três, uma por jogador, e nada a pedir de um time completo', () => {
    for (const id of ['mibr', 'furia', 'vitality', 'imperial', 'sharks']) {
      const needs = F.squadNeeds(advance(career(id), 5));
      expect(needs.length).toBeLessThanOrEqual(3);
      const people = needs.flatMap((n) => n.player?.id ?? []);
      expect(new Set(people).size).toBe(people.length);
    }
    expect(F.squadNeeds(setPlayers(career('mibr'), () => ({ contractMonths: 24, age: 22, overall: 97, potential: 97 })))).toEqual([]);
  });
});

describe('a lista', () => {
  const list = F.marketTargets(world);

  it('traz todo mundo de fora uma vez só, e a mesma semente dá a mesma ordem', () => {
    const mine = new Set(F.getUserClub(world).players.map((p) => p.id));
    expect(list.length).toBeGreaterThan(200);
    expect(new Set(list.map((t) => t.player.id)).size).toBe(list.length);
    expect(list.some((t) => mine.has(t.player.id) || t.player.loan)).toBe(false);
    expect(F.marketTargets({ ...world }).map((t) => t.player.id)).toEqual(list.map((t) => t.player.id));
  });

  it('lê o save uma vez, e a conta é a mesma de quem pergunta por um jogador só', () => {
    expect(F.marketTargets(world)).toBe(list);
    for (const { player, view, priceK, salaryK, will, blocker } of list) {
      // A lista só leva as faixas; a ficha completa sai com as mesmas.
      expect(F.getScoutedPlayerView(world, player), player.nick).toMatchObject(view);
      expect({ nick: player.nick, priceK, salaryK, will, blocker }).toEqual({
        nick: player.nick, priceK: F.priceRange(world, player), salaryK: F.salaryRange(world, player),
        will: F.getPlayerWill(world, player), blocker: F.tableBlocker(world, F.tableKindOf(world, player), player.id),
      });
    }
  });

  it('a faixa da lista é a faixa com que a mesa abre', () => {
    let checked = 0;
    for (const t of list.filter((x) => !x.blocker)) {
      const view = F.getTableView(...at(F.openTable(world, t.player.id)))!;
      expect([t.player.nick, view.range]).toEqual([t.player.nick, t.priceK ?? t.salaryK]);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('todo motivo mostrado é verdade no mundo, e potencial só aparece com relatório', () => {
    const seen = new Set<string>();
    for (const { player, club, interests, view } of list) {
      for (const { code } of interests) {
        seen.add(code);
        const truth: Record<F.InterestCode, boolean> = {
          RUMOR: F.activeRumors(world).some((m) => m.playerId === player.id), LIVRE: !club, FIM_CONTRATO: !!club && player.contractMonths <= 6, CRISE: !!club && F.isInCrisis(club),
          RESERVA: !!club && !player.isStarter, FORA_DOS_PLANOS: !!F.shelfOf(world, player), INSATISFEITO: player.morale < 66, JOVEM: player.age <= 21 && view.potential !== null, EM_ALTA: player.stats.rating >= 1.12,
        };
        expect([player.nick, code, truth[code]]).toEqual([player.nick, code, true]);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(6);
    for (const t of F.marketTargets(know(world, 0)).filter((x) => x.view.level === 'DESCONHECIDO')) expect(t.interests.some((x) => x.code === 'JOVEM')).toBe(false);
  });

  it('o efeito em campo fica dentro da faixa mostrada, e saber mais só estreita', () => {
    const sure = know(world, 100);
    for (const t of list.slice(0, 60)) {
      const [low, high] = F.arrivalRange(world, t.player, 8);
      const real = F.arrivalImpact(world, t.player, 8, true).fieldPp;
      expect([t.player.nick, low <= real && real <= high]).toEqual([t.player.nick, true]);
      expect(F.arrivalRange(sure, t.player, 8)).toEqual([real, real]);
    }
  });

  it('conta três histórias diferentes, só de quem cabe no bolso e aceita conversar', () => {
    for (const s of [world, advance(career('imperial'), 12), advance(career('vitality'), 3)]) {
      const all = F.marketTargets(s);
      const stories = F.marketStories(all);
      expect(stories.length).toBeGreaterThan(0);
      expect(stories.length).toBeLessThanOrEqual(3);
      expect(new Set(stories.map((t) => t.interests[0].code)).size).toBe(stories.length);
      expect(new Set(stories.map((t) => t.player.role)).size).toBe(stories.length);
      for (const t of stories) expect([t.blocker, t.fits, F.openTable(s, t.player.id) !== s]).toEqual([null, true, true]);
    }
  });
});

it('o que se mexe no circuito mostra primeiro o rumor que ainda dá para atravessar', () => {
  const s = advance(career('mibr'), 4);
  const now = (s.season - 1) * 26 + s.week;
  const feed = F.marketFeed(s, now);
  const open = feed.findIndex((m) => m.status !== 'RUMOR');
  expect(feed.length).toBeGreaterThan(2);
  expect(feed.slice(open < 0 ? feed.length : open).every((m) => m.status !== 'RUMOR' && now - m.dueAbsWeek <= 8)).toBe(true);
});

const at = (s: F.FmCareerState): [F.FmCareerState, string] => [s, F.getDepth(s).tables[0].id];
