// O que se conta de uma negociação de line inteira: a carta na caixa, a notícia no portal, a faixa do circuito e a rede.
// As frases que ficam no save nascem do catálogo (data.line.*): a tela acha a mesma frase no idioma da pessoa.
import { publishArticle } from '../../hltv/hltvEngine.ts';
import { says } from '../../hltv/tale.ts';
import type { TaleCode, TaleWords } from '../../hltv/tale.ts';
import ptBR from '../../../i18n/locales/pt-BR.ts';
import { formatMoneyK } from '../../career.ts';
import { postFan } from '../../immersion/backstagePhone.ts';
import { getDiary } from '../diary.ts';
import { openThread } from '../phone/phone.ts';
import { clubById, getUserClub, pushInbox, pushNews, rngFor } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import type { LineOutcome, LineSale } from './lineDeal.ts';
import type { LineDeal } from './types.ts';

const CATALOG: Record<string, string> = ptBR;
export const lineWord = (key: string, words: Record<string, string | number> = {}): string =>
  CATALOG[`data.line.${key}`].replace(/\{(\w+)\}/g, (_, name: string) => String(words[name]));

type Told = { how: 'VAZA' | 'CAI' } | { how: 'FECHA'; outcome: LineOutcome } | { how: 'RIVAL'; priceK: number } | { how: 'VENDIDA'; priceK: number; sale: LineSale };

function report(state: FmCareerState, code: TaleCode, w: TaleWords, say: string[], clubIds: string[], star: { nick: string; clubId: string }, official: boolean, mood: 'BOM' | 'NEUTRO' | 'RUIM' = 'NEUTRO'): FmCareerState {
  const { day } = getDiary(state);
  return { ...state, hltv: publishArticle(state.hltv, { season: state.season, week: state.week, day }, {
    kind: 'MERCADO', weight: 3, trust: official ? 'OFICIAL' : 'APURACAO', clubIds, star, tale: { code, say, w },
  }, mood) };
}

/** Já há um time aqui para ler a notícia? */
const hasTeam = (state: FmCareerState) => getUserClub(state).players.filter((p) => p.isStarter).length >= 5;
const POSTS = 3;
/** Um torcedor comenta, com uma frase diferente a cada negócio. */
function fanTalk(state: FmCareerState, deal: LineDeal, topic: 'vaza' | 'chega' | 'vende', facts: { n: number }): FmCareerState {
  const rng = rngFor(state, `line-rede-${deal.id}`);
  const body = lineWord(`post.${topic}.${1 + Math.floor(rng() * (topic === 'vaza' && !hasTeam(state) ? POSTS - 1 : POSTS))}`, { club: deal.clubName, us: getUserClub(state).name });
  const posted = { ...state, immersion: { ...state.immersion, phone: postFan(state.immersion.phone, state, body, rng) } };
  return topic === 'vaza' ? posted : openThread(posted, topic === 'chega' ? 'LINE' : 'SOLD', { rival: deal.clubName, rivalId: deal.clubId, ...facts });
}

export function tellLine(state: FmCareerState, deal: LineDeal, told: Told): FmCareerState {
  const us = getUserClub(state);
  const captain = deal.captainId && [...state.clubs].flatMap((c) => c.players).find((p) => p.id === deal.captainId);
  const nick = captain ? captain.nick : deal.seats[0]?.nick ?? '';
  const n = deal.came ?? deal.playerIds.length;
  const w: TaleWords = { club: deal.clubName, us: us.name, n, nick };
  const ids = [us.id, deal.clubId];
  const star = { nick, clubId: captain ? captain.clubId : deal.clubId };
  switch (told.how) {
    case 'VAZA': {
      const next = report(state, 'LINE_VAZA', w, says([deal.stage === 'CLUBE' ? 'lineClube' : 'lineContratos'], ['lineCapitao', deal.rival && 'lineBriga']), ids, star, false);
      return fanTalk(pushInbox(next, { from: 'IMPRENSA', senderName: 'Assessoria do clube', subject: lineWord('vaza.assunto', { club: deal.clubName }), body: lineWord(`vaza.${deal.stage === 'CLUBE' ? 'clube' : 'jogadores'}${hasTeam(state) ? '' : 'Novo'}`), link: 'MERCADO', choices: [] }), deal, 'vaza', { n });
    }
    case 'CAI': return report(state, 'LINE_CAI', w, says([deal.stage === 'CLUBE' ? 'lineSemPreco' : 'lineSemContrato'], ['lineSegue']), ids, star, false);
    case 'FECHA': {
      const { outcome: { exits, rebuilt, cashK, laterK } } = told;
      const priceK = cashK + laterK;
      let next = report(state, n >= 4 ? 'LINE_FECHA' : 'LINE_NUCLEO', { ...w, priceK, out: exits.length }, says(['lineChega'], [priceK > 0 && 'lineCustou', laterK > 0 && 'lineParcelas', exits.length > 0 && 'lineSaem']), ids, star, true, 'BOM');
      const heir = clubById(state, deal.clubId)!.players.filter((p) => p.isStarter).sort((a, b) => b.overall - a.overall)[0];
      next = report(next, 'LINE_VAZIO', { ...w, free: rebuilt.free, youth: rebuilt.youth, nick: heir.nick }, says(['lineRefaz'], [rebuilt.free > 0 && 'lineLivres', rebuilt.youth > 0 && 'lineBase', 'linePontos']), [deal.clubId, us.id], { nick: heir.nick, clubId: deal.clubId }, true, 'RUIM');
      next = pushNews(next, { category: 'Mercado', title: lineWord('faixa.titulo', { us: us.name, club: deal.clubName }), body: lineWord('faixa.corpo', { n, price: formatMoneyK(priceK) }) });
      return fanTalk(next, deal, 'chega', { n });
    }
    case 'RIVAL': {
      const name = deal.rival!.name;
      const next = report(state, 'LINE_RIVAL', { ...w, to: name, ...(told.priceK > 0 && { priceK: told.priceK }) }, says(['lineRival'], [told.priceK > 0 && 'lineCustou', 'lineTroca']), [deal.rival!.clubId, deal.clubId, us.id], star, true);
      return pushInbox(next, { from: 'IMPRENSA', senderName: 'Assessoria do clube', subject: lineWord('perdeu.assunto', { club: deal.clubName, rival: name }), body: lineWord('perdeu.corpo', { rival: name }), link: 'HLTV', choices: [] });
    }
    case 'VENDIDA': {
      const next = report(state, 'LINE_VENDIDA', { ...w, priceK: told.priceK, back: told.sale.back.length }, says(['lineVende'], [told.priceK > 0 && 'lineCustou', 'lineVolta']), ids, star, true, 'RUIM');
      return fanTalk(pushNews(next, { category: 'Mercado', title: lineWord('faixa.vende', { us: us.name, club: deal.clubName }), body: lineWord('faixa.corpo', { n, price: formatMoneyK(told.priceK) }) }), deal, 'vende', { n });
    }
  }
}

const OFFER_KEY = { CRISE: 'crise', RELAMPAGO: 'relampago', RIVAL: 'briga', VENDA: 'querem' } as const;
/** A ligação do outro clube, como carta na caixa. */
export function tellLineOffer(state: FmCareerState, deal: LineDeal, kind: keyof typeof OFFER_KEY): FmCareerState {
  const key = OFFER_KEY[kind];
  const words = { club: deal.clubName, rival: deal.rival?.name ?? '', price: formatMoneyK(kind === 'RIVAL' ? deal.rival!.bidK : deal.counter?.cashK ?? deal.terms.cashK) };
  return pushInbox(state, { from: 'DIRETORIA', senderName: deal.clubName, subject: lineWord(`${key}.assunto`, words), body: lineWord(`${key}.corpo`, words), link: 'MERCADO', choices: [] });
}
