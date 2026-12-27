// A cena da mesa: toda fala que o motor produz tem texto, e cada fase desenha o que se pode fazer nela.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { advance, patch, rich } from "../../../engine/career/depth/testKit";
import { cash } from "../spotText";
import { isClubSide, leverDefault, lineKey, ppRange, ppText, signProblemText, theirLine, turnText } from "./dealText";
import type { Voice } from "./dealText";
import { isDeliberate, SETTLE_MS } from "./press";
import TableScene from "./TableScene";

const noop = () => {};
const s0 = rich(advance(F.createFmCareer("mibr"), 2), 60000);
const others = s0.clubs.filter((c) => c.id !== s0.userClubId).flatMap((c) => c.players);
const top = (s: F.FmCareerState) => F.getDepth(s).tables[0];
const html = (s: F.FmCareerState, id = top(s).id) => renderToStaticMarkup(<TableScene s={s} set={noop} id={id} />).replaceAll("&#x27;", "'");
const buy = others.map((p) => F.openTable(s0, p.id, "COMPRA")).find((x) => x !== s0)!;
/** Aceita tudo que pedirem até o aperto de mão. */
function shake(start: F.FmCareerState): F.FmCareerState {
  let s = start;
  for (let i = 0; i < 9 && top(s).status === "ABERTA"; i++) s = top(s).counter ? F.acceptCounter(s, top(s).id) : F.sendTerms(s, top(s).id, F.baseTerms(top(s)));
  return s;
}

const SAID: Record<Voice, readonly F.TableCode[]> = {
  clube: ["ACEITOU", "OFENSA", "QUASE", "PRECO", "QUER_A_VISTA", "QUER_JOGADOR", "QUER_REVENDA", "SEM_REPOSICAO", "RIVAL_NA_MESA", "VAZOU", "BLEFE_COLOU", "BLEFE_PEGO", "PRESSAO_FALHOU", "SEM_PACIENCIA", "LIGOU_DE_VOLTA", "RIVAL_LEVOU", "ESFRIOU"],
  jogador: ["ACEITOU", "OFENSA", "QUASE", "QUER_SALARIO", "QUER_VAGA", "QUER_LUVAS", "QUER_PRAZO", "SALARIO_BAIXO", "VAZOU", "BLEFE_COLOU", "BLEFE_PEGO", "PRESSAO_FALHOU", "SEM_PACIENCIA", "LIGOU_DE_VOLTA", "RIVAL_LEVOU", "ESFRIOU"],
  comprador: ["ACEITOU", "OFENSA", "QUASE", "PRECO", "BLEFE_COLOU", "BLEFE_PEGO", "PRESSAO_FALHOU", "SEM_PACIENCIA", "ESFRIOU"],
};

/** Como o clube abre a conversa sobre quem já deixou de lado. */
const SHELF = ["BANCO", "BANCO_JOGA", "A_VENDA", "SAINDO"] as const;

describe("a cena da mesa", () => {
  it("a chance por round sai em pontos, com a unidade do idioma e uma vez só na faixa", () => {
    const previous = getLocale();
    try {
      for (const { code } of LOCALES) {
        setLocale(code);
        const unit = t("solo.pts.unit"), range = ppRange(-0.4, 1.2);
        expect([code, ppText(1.6).endsWith(`\u00a0${unit}`), range.split(unit).length, /\bpp\b|p\.p\./.test(range)]).toEqual([code, true, 2, false]);
      }
    } finally {
      setLocale(previous);
    }
  });

  it.each(LOCALES.map((l) => l.code))("toda fala tem texto em %s", (lang) => {
    const previous = getLocale();
    try {
      setLocale(lang);
      for (const voice of Object.keys(SAID) as Voice[])
        for (const code of ["ABRE" as const, ...(voice === "clube" ? SHELF : []), ...SAID[voice]]) {
          const key = lineKey(voice, code);
          expect([key, t(key) === key]).toEqual([key, false]);
        }
    } finally {
      setLocale(previous);
    }
  });

  it("nenhuma conversa jogada ao acaso produz fala sem texto", () => {
    const seen = new Set<string>();
    for (const [i, p] of others.entries()) {
      let s = F.openTable(s0, p.id);
      if (s === s0) continue;
      for (let round = 0; round < 6 && top(s).status === "ABERTA"; round++) {
        const base = F.baseTerms(top(s)),
          share = [0.4, 0.8, 0.95, 1.05][(i + round) % 4];
        s = (i + round) % 5 === 4 && top(s).round ? F.playBluff(s, top(s).id)
          : F.sendTerms(s, top(s).id, isClubSide(base) ? { ...base, cashK: Math.round(base.cashK * share) } : { ...base, salaryK: Math.max(0.5, Math.round(base.salaryK * share * 2) / 2) });
      }
      for (const turn of top(s).turns) {
        const said = turnText(s, top(s), turn);
        if (turn.by === "ELES") seen.add(turn.code);
        expect([turn.code, said.startsWith("mesa."), /\{\w+\}|undefined|NaN/.test(said)]).toEqual([turn.code, false, false]);
      }
    }
    expect(seen.size).toBeGreaterThan(8);
  });

  it("mesa aberta mostra a faixa, as jogadas e o que a proposta deve causar", () => {
    const page = html(buy),
      { table, range } = F.getTableView(buy, top(buy).id)!;
    expect(page).toContain(theirLine(buy, table, 0));
    for (const key of ["mesa.play.BLEFE", "mesa.play.PRESSAO", "mesa.play.SAIDA", "mesa.send"] as const) expect(page).toContain(t(key));
    expect(range[1]).toBeGreaterThan(range[0]);
    expect(page).not.toContain("NaN");
  });

  it("pedido que soma mais que dinheiro diz que é ao todo", () => {
    const asked = (club: Partial<F.ClubTerms>) => {
      const counter = { ...F.NO_CLUB_TERMS, cashK: 100, ...club },
        s = patch(buy, { tables: [{ ...top(buy), counter }] });
      return { page: html(s), value: cash(F.forecastTerms(s, top(s).id, counter)!.packK) };
    };
    const [plain, mixed] = [asked({}), asked({ laterK: 60 })];
    expect(plain.page).toContain(`>${t("mesa.ruler.ask", { value: plain.value })}<`);
    expect(mixed.page).toContain(`>${t("mesa.ruler.askAll", { value: mixed.value })}<`);
  });

  it("aceitar tem cara e texto próprios, e o clique duplo em Enviar não aceita sozinho", () => {
    const { table } = F.getTableView(buy, top(buy).id)!,
      low = { ...(F.baseTerms(table) as F.ClubTerms), cashK: Math.round(table.limitK * 0.8) },
      answered = F.sendTerms(buy, table.id, low),
      page = html(answered);
    expect(html(buy)).not.toContain("data-accept");
    expect(page).toContain("data-accept");
    expect(page).toContain(t("mesa.send.accept"));
    // O segundo clique do duplo: rápido, ou lento mas contado como duplo pelo sistema.
    expect([isDeliberate(2, 90), isDeliberate(1, 90), isDeliberate(2, 900), isDeliberate(1, SETTLE_MS), isDeliberate(0, 900)]).toEqual([false, false, false, true, true]);
  });

  it("do aperto de mão à apresentação, em cada tipo de conversa", () => {
    const user = F.getUserClub(s0),
      free = s0.freeAgents.map((p) => F.openTable(s0, p.id, "LIVRE")).find((x) => x !== s0)!,
      loan = others.map((p) => F.openTable(s0, p.id, "EMPRESTIMO")).find((x) => x !== s0)!,
      stay = user.players.map((p) => F.openTable(s0, p.id, "RENOVACAO")).find((x) => x !== s0)!;
    for (const start of [buy, free, loan, stay]) {
      const kind = top(start).kind,
        agreed = shake(start);
      expect([kind, top(agreed).status]).toEqual([kind, "ACORDO"]);
      expect(html(agreed)).toContain(t("mesa.sign"));
      const signed = F.signTable(agreed, top(agreed).id, true);
      expect([kind, F.findTable(signed, top(agreed).id)?.status]).toEqual([kind, "ASSINADA"]);
      const page = html(signed, top(agreed).id);
      expect(page).toContain("deal-ink");
      expect(page).not.toMatch(/NaN|undefined/);
    }
  });

  it("proposta recebida abre a conversa de venda e assina com o que ela custa ao time", () => {
    const player = F.orderedStarters(s0)[0],
      // Quem está vivo num campeonato não compra.
      buyer = s0.clubs.find((c) => c.id !== s0.userClubId && c.balanceK > 400 && !F.deskLock(s0, c.id))!,
      today = F.absDay(s0),
      ref = { kind: "SALE" as const, messageId: "m", playerId: player.id, buyerId: buyer.id, priceK: 200 },
      offered = { ...s0, diary: { ...F.getDiary(s0), events: [{ id: "venda", ref, openedDay: today, dueDay: today + 2, status: "OPEN" as const }] } },
      talk = F.openSaleTable(offered, F.pendingSale(offered)!.id);
    expect(top(talk)).toMatchObject({ kind: "VENDA", playerId: player.id });
    expect(html(talk)).toContain(t("mesa.send.acceptSale"));
    // Antes do nosso primeiro pedido a proposta que existe é a deles.
    expect([html(talk).includes(t("mesa.interest.noAsk")), html(talk).includes(t("mesa.interest.none"))]).toEqual([true, false]);
    const agreed = shake(talk),
      closing = html(agreed);
    for (const key of ["mesa.sale.sign", "mesa.close.field", "mesa.close.payroll"] as const) expect(closing).toContain(t(key));
    const sold = F.closeSaleTable(agreed, top(agreed).id);
    expect(F.getUserClub(sold).players.some((p) => p.id === player.id)).toBe(false);
    expect(html(sold, top(agreed).id)).toContain(buyer.name);
  });

  // O potencial fica de fora da conta de propósito: a sugestão não entrega o que o olheiro ainda não viu.
  it("a cláusula sugerida a quem está livre fica perto ou acima do que ele passa a valer", () => {
    let seen = 0;
    for (const p of s0.freeAgents) {
      const open = F.openTable(s0, p.id, "LIVRE");
      // Garoto dispensado, com muito a crescer: o valor dele vem quase todo do potencial, que a sugestão não conta.
      if (open === s0 || p.potential - p.overall > 10) continue;
      const agreed = shake(open),
        table = top(agreed);
      if (table.status !== "ACORDO") continue;
      const clause = Number(leverDefault(agreed, table, p, table.player, "releaseClauseK")),
        signed = F.getUserClub(F.signTable(agreed, table.id)).players.find((x) => x.id === p.id)!;
      expect([p.nick, clause >= signed.buyoutK * 0.95, clause < signed.buyoutK * 1.6]).toEqual([p.nick, true, true]);
      seen++;
    }
    expect(seen).toBeGreaterThan(5);
  });

  it("venda que caiu diz por quê, e quem já saiu do clube não continua com a gente", () => {
    const player = F.getUserClub(s0).players.find((p) => !p.isStarter)!,
      buyer = F.interestedClubs(s0, s0.userClubId, player, Math.round(player.buyoutK * 0.9), 40)[0],
      rung = F.openSaleOffer(s0, { playerId: player.id, buyerId: buyer.id, priceK: Math.round(player.buyoutK * 0.9) }),
      live = F.openSaleTable(rung, F.pendingSale(rung)!.id),
      change = (id: string, to: object): F.FmCareerState => ({ ...live, clubs: live.clubs.map((c) => (c.id === id ? { ...c, ...to } : c)) }),
      stays = t("mesa.over.sale", { nick: player.nick });
    expect(html(F.leaveSaleTable(live, top(live).id))).toContain(`${t("fm.result.declined")} ${stays}`);
    expect(html(F.leaveSaleTable(change(buyer.id, { balanceK: 0 }), top(live).id))).toContain(`${t("fm.offer.withdrawn", { reason: t("fm.reason.buyerFunds") })} ${stays}`);
    const away = change(live.userClubId, { players: F.getUserClub(live).players.filter((p) => p.id !== player.id) }),
      page = html(F.leaveSaleTable({ ...away, freeAgents: [...away.freeAgents, player] }, top(live).id));
    expect(page).toContain(t("fm.reason.playerGone"));
    expect(page).not.toContain(stays);
  });

  it("sem crédito para as parcelas, a mesa combinada diz por quê e não assina", () => {
    const agreed = shake(buy),
      line = F.creditLineK(agreed),
      late = patch(agreed, { tables: F.getDepth(agreed).tables.map((x) => ({ ...x, club: { ...x.club, laterK: line + 5 } })) }),
      problem = F.signProblem(late, top(late));
    expect(problem).toBe("CREDITO");
    const why = signProblemText(late, problem!);
    expect(why).not.toMatch(/\{\w+\}|undefined|NaN/);
    expect(html(late)).toContain(why);
    expect(F.signTable(late, top(late).id)).toBe(late);
  });

  it("conversa que acabou diz quando dá para voltar e quem mais serve", () => {
    const left = F.leaveTable(F.sendTerms(buy, top(buy).id, { ...F.NO_CLUB_TERMS, cashK: 1 }), top(buy).id),
      table = F.findTable(left, top(buy).id)!;
    if (table.status !== "ABERTA") expect(html(left, table.id)).toContain(t("mesa.over"));
  });
});
