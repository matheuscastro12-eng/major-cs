// O álbum: páginas certas, contagem honesta e a página fechada em campo.
import { describe, expect, it } from 'vitest';
import { PLAYER_ROLES, REAL_CLUBS } from '../../data/realTeams.ts';
import { createUtCard } from './cards.ts';
import * as U from './utEngine.ts';

const club = U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed: 7 });
const give = (state: U.UtState, ids: string[]): U.UtState => ({ ...state, clubCards: [...state.clubCards, ...ids.map((id, i) => createUtCard(U.getUtTemplate(id)!, i + 1, `x${i}`))] });
const pageOf = (state: U.UtState, id: string) => U.albumPages(state).find((p) => p.club.id === id)!;
const empty: U.UtState = { ...club, clubCards: [] };
const five = pageOf(empty, 'furia').slots.map((s) => s.base.templateId);

describe('álbum', () => {
  it('cada clube tem uma página com uma vaga por função', () => {
    const pages = U.albumPages(empty);
    expect(pages).toHaveLength(REAL_CLUBS.length);
    for (const p of pages) expect(p.slots.map((s) => s.role), p.club.id).toEqual(PLAYER_ROLES);
    expect(pages.every((p) => p.have === 0)).toBe(true);
  });

  it('repetida e outra edição não contam duas vezes, e fica a melhor carta', () => {
    const player = pageOf(empty, 'furia').slots.find((s) => U.getUtTemplate(`foil-${s.base.playerId}`))!.base;
    const page = pageOf(give(empty, [player.templateId, player.templateId, `foil-${player.playerId}`]), 'furia');
    expect(page.have).toBe(1);
    expect(page.slots.find((s) => s.mine)!.mine!.rarity).toBe('MAJOR FOIL');
  });

  it('a mais perto de fechar vem primeiro e a fechada vai para o fim', () => {
    expect(U.albumPages(give(empty, five.slice(0, 4)))[0]).toMatchObject({ club: { id: 'furia' }, have: 4 });
    expect(U.albumPages(give(empty, five)).at(-1)).toMatchObject({ club: { id: 'furia' }, have: 5 });
  });

  it('lenda e agente livre não entram em página', () => {
    expect(U.albumPageOf(club, U.UT_CARD_CATALOG.find((t) => t.rarity === 'LENDA')!)).toBeNull();
    expect(U.albumPageOf(club, U.UT_CARD_CATALOG.find((t) => t.realClubId === 'free-agent')!)).toBeNull();
  });

  it('só a página fechada vira quinteto, e o número da tela é o que o quinteto ganha', () => {
    const almost = give(club, five.slice(0, 4)), whole = give(club, five);
    if (pageOf(almost, 'furia').have < 5) expect(U.fieldAlbumPage(almost, 'furia').ok).toBe(false);
    const worth = U.albumWorth(whole, pageOf(whole, 'furia')), done = U.fieldAlbumPage(whole, 'furia');
    expect(done.ok).toBe(true);
    expect(U.getActiveSquad(done.state).every((c) => c.realClubId === 'furia')).toBe(true);
    expect(U.getSquadChemistry(done.state).total).toBe(worth.chemistry);
    expect(worth.points).toBeCloseTo(U.evenPoints(U.clubPower(done.state) - U.clubPower(whole)), 6);
    expect(done.state.utCoins).toBe(whole.utCoins);
  });

  it('nenhuma frase do quinteto mostra o código da função', () => {
    const squad = PLAYER_ROLES.map((role, i) => createUtCard(U.UT_CARD_CATALOG.find((t) => t.role === (role === 'IGL' ? 'ANCHOR' : role))!, 1, i));
    const said = [...U.computeLineupChemistry(squad).roleWarnings.map((w) => w.message), ...U.SBC_CHALLENGES.map((c) => JSON.stringify(U.evaluateSbcSubmission(club, c.id, []))),
      ...U.EVO_TRACKS.flatMap((x) => club.clubCards.map((c) => U.evoProblem(c, x) ?? ''))].join(' ');
    expect(said).toContain('Support');
    expect(said.replace(/"(role|roles|code|id)":("[^"]*"|\[[^\]]*\])/g, '')).not.toMatch(/\b(ANCHOR|ENTRY|LURKER)\b/);
  });
});
