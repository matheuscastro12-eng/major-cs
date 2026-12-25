// Quem o clube já deixou de lado: cede no preço, aceita conversar, não renova, e ninguém fica com menos de cinco por isso.
import { describe, expect, it } from 'vitest';
import { MARKET_NOW } from '../../../data/marketNow.ts';
import type { BenchedPlayer, BenchReason } from '../../../data/marketNow.ts';
import { REAL_CLUBS } from '../../../data/realTeams.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { startersOf } from '../shared.ts';
import { advance, expectHealthy, pass, patch, quiet, rich } from './testKit.ts';

const at = (rank: number) => REAL_CLUBS.find((c) => c.vrsRank === rank)!;
const USER = at(24).id;
/** Um titular de cada clube logo acima do nosso, um motivo de cada vez. */
const REASONS: BenchReason[] = ['BANCO', 'A_VENDA', 'SAINDO'];
const LIST: BenchedPlayer[] = Array.from({ length: 9 }, (_, i) => ({ playerId: startersOf(at(14 + i))[i % 5].id, since: '2026-12-09', reason: REASONS[i % 3] }));
const plain = rich(F.createFmCareer(USER, { marketNow: [] }), 60000);
const listed = rich(F.createFmCareer(USER, { marketNow: LIST }), 60000);
const find = (s: FmCareerState, id: string) => F.findPlayer(s, id)!;
const target = (s: FmCareerState, id: string) => F.marketTargets(s).find((t) => t.player.id === id)!;
const top = (s: FmCareerState) => F.getDepth(s).tables[0];
const gone = LIST.filter((n) => n.reason === 'SAINDO').map((n) => n.playerId);

/** Senta, aceita o que pedirem e assina. */
function sign(s: FmCareerState, id: string): FmCareerState {
  let next = F.openTable(s, id);
  for (let i = 0; i < 9 && top(next).status === 'ABERTA'; i++) next = top(next).counter ? F.acceptCounter(next, top(next).id) : F.sendTerms(next, top(next).id, F.baseTerms(top(next)));
  expect([top(next).playerNick, top(next).status]).toEqual([top(next).playerNick, 'ACORDO']);
  return F.signTable(next, top(next).id, true);
}

describe('fora dos planos', () => {
  it('a lista de hoje só traz quem está num elenco, uma vez cada, com o dia do anúncio', () => {
    const players = new Set(REAL_CLUBS.flatMap((c) => c.players.map((p) => p.id)));
    expect(MARKET_NOW.filter((n) => !players.has(n.playerId))).toEqual([]);
    expect(new Set(MARKET_NOW.map((n) => n.playerId)).size).toBe(MARKET_NOW.length);
    for (const { playerId, since } of MARKET_NOW) expect([playerId, new Date(`${since}T00:00:00Z`).toISOString().slice(0, 10)]).toEqual([playerId, since]);
  });

  it('o clube aceita menos, o jogador quer mais, e a lista do mercado diz por quê', () => {
    for (const { playerId, reason } of LIST) {
      const [before, after] = [target(plain, playerId), target(listed, playerId)];
      expect([playerId, after.priceK![1] < before.priceK![1] * 0.85]).toEqual([playerId, true]);
      expect([playerId, after.will.score > before.will.score]).toEqual([playerId, true]);
      // O boato com que a carreira abre pode vir na frente.
      expect(after.interests.find((r) => r.code === 'FORA_DOS_PLANOS')).toEqual({ code: 'FORA_DOS_PLANOS', data: { reason, since: '2026-12-09' } });
      expect(after.will.reasons.some((r) => r.code === 'FORA_DOS_PLANOS' && r.delta === 20)).toBe(true);
      expect(F.openTable(listed, playerId)).not.toBe(listed);
    }
    // Quem não está na lista segue igual.
    const other = startersOf(at(30))[0].id;
    expect(target(listed, other)).toEqual(target(plain, other));
  });

  it('estrela encostada aceita descer mais, até onde o clube ainda está perto do topo', () => {
    const star = at(5).players.filter((p) => p.isStarter && p.overall >= 80)[0].id;
    const note: BenchedPlayer = { playerId: star, since: '2026-12-09', reason: 'BANCO' };
    const talks = (rank: number, marketNow: BenchedPlayer[]) => F.tableBlocker(rich(F.createFmCareer(at(rank).id, { marketNow }), 60000), 'COMPRA', star) === null;
    expect([talks(30, []), talks(30, [note])]).toEqual([false, true]);
    expect(talks(100, [note])).toBe(false);
  });

  it('vender quem ainda joga por falta de outro deixa o clube com cinco, e no clube novo ele é um jogador como os outros', () => {
    for (const { playerId } of LIST.slice(0, 3)) {
      const { club } = find(listed, playerId);
      const bought = sign(listed, playerId);
      expectHealthy(bought);
      expect(find(bought, playerId).club?.id).toBe(USER);
      expect(bought.clubs.find((c) => c.id === club!.id)!.players.some((p) => p.id === playerId)).toBe(false);
      expect(F.shelfOf(bought, find(bought, playerId).player)).toBeNull();
    }
  });

  it('quem está de saída fica livre no mês seguinte; no meio de uma conversa nossa, espera ela acabar', () => {
    for (const id of gone) expect(find(listed, id).player.contractMonths).toBe(1);
    const month = advance(listed, 4);
    // Um rival pode ter chegado antes; no clube de onde está saindo, ninguém fica.
    for (const id of gone) expect([id, find(month, id).club?.id]).not.toEqual([id, find(listed, id).club!.id]);
    const [id] = gone.filter((x) => !find(month, x).club);
    expect(month.freeAgents.find((p) => p.id === id)).toMatchObject({ contractMonths: 0, buyoutK: 0 });
    expect(month.news.some((n) => n.title.startsWith(find(month, id).player.nick) && n.body.includes(find(listed, id).club!.name))).toBe(true);
    expectHealthy(month);
    const opened = F.openTable(listed, id);
    const talking = advance(patch(opened, { tables: [{ ...top(opened), dueDay: 1e6 }] }), 4);
    expect([find(talking, id).club?.id, top(talking).status]).toEqual([find(listed, id).club!.id, 'ABERTA']);
  });

  it('o circuito disputa os mesmos nomes, e em seis meses ninguém fica com menos de cinco', () => {
    const reasons = new Set<string>();
    let s = listed;
    for (let week = 0; week < 25; week++) {
      s = advance(s);
      for (const m of F.getDepth(s).moves) if (LIST.some((n) => n.playerId === m.playerId)) reasons.add(m.reason);
      for (const c of s.clubs) expect([week, c.id, startersOf(c).length]).toEqual([week, c.id, 5]);
    }
    expect(reasons.has('FORA_DOS_PLANOS')).toBe(true);
    expectHealthy(s);
    // Na segunda temporada a lista de dezembro não diz mais nada.
    const next = advance(s, 2);
    expect([next.season, next.clubs.flatMap((c) => c.players).filter((p) => F.shelfOf(next, p)).length]).toEqual([2, 0]);
  });

  it('save de antes da lista abre igual: ninguém está fora dos planos', () => {
    const { shelf, ...depth } = F.getDepth(plain);
    expect(shelf).toEqual({});
    const old = F.hydrateDepth({ ...plain, depth } as unknown as FmCareerState);
    expect(F.getDepth(old).shelf).toEqual({});
    expect(F.marketTargets(old).slice(0, 40)).toEqual(F.marketTargets(plain).slice(0, 40));
  });
});

describe('no clube que a pessoa assume', () => {
  const [left, benched, onSale] = startersOf(at(24)).map((p) => p.id);
  const OURS = [[left, 'SAINDO'], [benched, 'BANCO'], [onSale, 'A_VENDA']].map(([playerId, reason]) => ({ playerId, since: '2026-12-09', reason }) as BenchedPlayer);
  const s = F.openFirstDay(quiet(rich(F.createFmCareer(USER, { marketNow: OURS }))));
  const nick = find(s, left).player.nick;

  it('quem já foi embora joga até o mês fechar: não renova, não se vende, e sai deixando cinco', () => {
    const { player } = find(s, left);
    expect([player.contractMonths, F.tableBlocker(s, 'RENOVACAO', left), F.canList(s, player), F.openTable(s, left) === s]).toEqual([0, 'NAO_QUER', false, true]);
    expect(find(advance(s, 3), left).club?.id).toBe(USER);
    const month = advance(s, 4);
    expect(F.getUserClub(month).players.some((p) => p.id === left)).toBe(false);
    expectHealthy(month);
    // Com os outros dois a porta continua aberta: quem decide agora é a pessoa.
    expect([benched, onSale].map((id) => F.tableBlocker(s, 'RENOVACAO', id))).toEqual([null, null]);
  });

  it('a análise diz isso antes de tudo, já responde por ele, e a decisão encerra o que o clube tinha dito dos outros', () => {
    const { risk, strength, weak } = F.squadReport(s);
    expect(risk).toMatchObject({ code: 'SAIDA', value: 4, player: { id: left } });
    expect([strength.player?.id, weak.player?.id]).not.toContain(left);
    expect(F.inheritedNotes(s).map((x) => [x.player.id, x.note.reason])[0]).toEqual([left, 'SAINDO']);
    const calls = F.currentCalls(s);
    expect([left, benched, onSale].map((id) => calls[id])).toEqual(['OUTRO', 'OUTRO', 'VENDA']);
    const decided = F.decideSquad(s, { ...calls, [left]: 'FICA', [benched]: 'FICA' });
    expect(F.getDepth(decided).firstDay!.calls).toMatchObject({ [left]: 'OUTRO', [benched]: 'FICA', [onSale]: 'VENDA' });
    expect([F.stayUntil(decided, left), F.stayUntil(decided, benched) !== null]).toEqual([null, true]);
    expect(F.inheritedNotes(decided).map((x) => x.player.id)).toEqual([left]);
    // Sair do "fica" já abre a procura: a vaga de quem foi embora e a de quem está à venda.
    expect(F.huntsOf(decided).map((h) => h.id).sort()).toEqual([left, onSale].sort());
    expect(F.squadNeeds(decided)[0]).toMatchObject({ code: 'PROCURA', player: { id: left } });
  });

  it('na véspera da estreia a imprensa pergunta quem fica com a vaga', () => {
    let eve = F.decideSquad(s, F.currentCalls(s));
    while (F.getDiary(eve).day < 4) eve = pass(eve);
    expect(F.getDepth(eve).press.map((x) => x.question)).toContain(`${nick} já foi embora e ainda joga amanhã. Quem fica com a vaga depois?`);
  });
});
