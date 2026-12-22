import { useI18n, td, tk, formatNumber } from "../../i18n";
import { Report } from "./Depth";
import { Deals, Offer } from "./Deals";
import { useState } from "react";
import type { RealClub, RealPlayer, RegionId } from "../../data/realTeams";
import * as F from "../../engine/career/fmCareer";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };
const PAGE = 18;
const REGIONS: RegionId[] = ["BR/SA", "EU", "CIS", "NA", "ASIA"];
const OFFER: Record<F.TransferOfferType, string> = {
  COMPRA: tk("market.compra"),
  TROCA: tk("market.troca"),
  EMPRESTIMO: tk("market.emprestimo"),
};

export default function MarketPanel({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  const [query, search] = useState(""),
    [role, only] = useState(""),
    [shown, more] = useState(PAGE),
    club = F.getUserClub(s),
    frozen = F.isMarketFrozen(s),
    full = club.players.length >= F.MAX_ROSTER,
    text = query.trim().toLowerCase(),
    list = [
      ...s.freeAgents.map((p) => ({
        p,
        seller: undefined as RealClub | undefined,
      })),
      ...s.clubs
        .filter((c) => c.id !== club.id)
        .flatMap((seller) => seller.players.map((p) => ({ p, seller }))),
    ].filter(
      ({ p, seller }) =>
        (!role || p.role === role) &&
        `${p.nick} ${seller?.name ?? "livre"}`.toLowerCase().includes(text),
    );
  return (
    <>
      <h1>{t("career.mercado")}</h1>
      <Deals s={s} set={set} focusId={focusId} />
      {frozen && (
        <section className="warning" role="alert">
          <h2>{t("market.mercadoFechado")}</h2>
          <p>{t("market.aDiretoriaDeuUmUltimatoContratacoes")}</p>
          <a href="#carreira/diretoria">{t("market.verOUltimato")}</a>
        </section>
      )}
      <p>{t("market.caixaKElencoDe", { balanceK: formatNumber(club.balanceK), count: club.players.length, maxRoster: F.MAX_ROSTER, full: full && t("market.elencoCheioSoEntraAlguemPor") })}</p>
      {s.negotiations.length > 0 && (
        <section>
          <h2>{t("market.negociacoes")}</h2>
          {s.negotiations.slice(0, 4).map((n) => (
            <p key={n.id}>
              <b
                className={
                  n.status === "ACEITA"
                    ? "good"
                    : n.status === "RECUSADA"
                      ? "bad"
                      : "orange"
                }
              >
                {n.playerNick}
              </b>{" "}
              {td(n.message)}
              {n.counterK !== null && (" " + t("market.pedemK", { counterK: n.counterK }))}
            </p>
          ))}
        </section>
      )}
      <div className="flex marketSearch">
        <input
          type="search"
          aria-label={t("depth.buscarJogador")}
          value={query}
          onChange={(e) => {
            search(e.target.value);
            more(PAGE);
          }}
          placeholder={t("market.nickClubeOuLivre")}
        />
        <select
          aria-label={t("solo.funcao")}
          value={role}
          onChange={(e) => {
            only(e.target.value);
            more(PAGE);
          }}
        >
          <option value="">{t("market.todasAsFuncoes")}</option>
          {["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <small>{t("market.jogadores", { count: list.length })}</small>
      </div>
      <div className="grid squadGrid transfers">
        {list.slice(0, shown).map(({ p, seller }) => (
          <Target
            key={p.id}
            p={p}
            seller={seller}
            s={s}
            set={set}
            frozen={frozen}
            full={full}
          />
        ))}
      </div>
      {!list.length && (
        <p>{t("market.ninguemComEsseNomeTenteO")}</p>
      )}
      {list.length > shown && (
        <button onClick={() => more(shown + PAGE)}>{t("market.mostrarMais")}</button>
      )}
      <Academy s={s} set={set} full={full} />
    </>
  );
}
function Target({
  p,
  seller,
  s,
  set,
  frozen,
  full,
}: Props & {
  p: RealPlayer;
  seller?: RealClub;
  frozen: boolean;
  full: boolean;
}) {
  const { t } = useI18n();
  const club = F.getUserClub(s),
    [type, pick] = useState<F.TransferOfferType>("COMPRA"),
    [cash, offer] = useState<number | null>(null),
    [swap, trade] = useState(club.players[0]?.id ?? ""),
    mate = club.players.find((a) => a.id === swap),
    asked = seller
      ? type === "EMPRESTIMO"
        ? F.loanFeeK(p)
        : Math.max(
            0,
            F.transferAskK(seller, p) -
              (type === "TROCA" && mate ? F.swapValueK(mate) : 0),
          )
      : F.renewalAskK(p, 24),
    noRoom = full && !(seller && type === "TROCA"),
    starterLoan = type === "EMPRESTIMO" && p.isStarter;
  return (
    <section>
      <small>
        {seller ? <Logo id={seller.id} clubs={s.clubs} /> : null}{" "}
        {seller?.name ?? t("market.agenteLivre")}
      </small>
      <div className="flex playerHead">
        <span className="originKit" title={t("market.clubeDeOrigem")}>
          <Portrait nick={p.nick} displayClubId={p.clubId} size="sm" />
        </span>
        <Portrait nick={p.nick} displayClubId={club.id} showOrgBadge />
        <div>
          <strong>{p.nick}</strong>
          <strong className="orange">{t("market.ovr", { formatScoutedRange: F.formatScoutedRange(F.getScoutedPlayerView(s, p).overall) })}</strong>
          <small>{t("solo.anos", { role: p.role, age: p.age })}</small>
        </div>
      </div>
      <p>{t("market.kMes", { salaryK: p.salaryK, contractMonths: p.contractMonths > 0 && (" " + t("market.mesesDeContrato", { contractMonths: p.contractMonths })) })}</p>
      <Report s={s} set={set} p={p} />
      {F.canTrial(s, p.id) && (
        <button onClick={() => set(F.startPlayerTrial(s, p.id))}>{t("market.convidarParaTrial2SemK", { trialCostK: F.TRIAL_COST_K })}</button>
      )}
      <Offer s={s} set={set} p={p} seller={seller} />
      <form
        className="flex"
        onSubmit={(e) => {
          e.preventDefault();
          const value = cash ?? asked;
          set(
            seller
              ? F.submitTransferBid(s, seller.id, p.id, {
                  cashK: value,
                  type,
                  swapPlayerId: type === "TROCA" ? swap : undefined,
                })
              : F.signFreeAgent(s, p.id, value, 24),
          );
        }}
      >
        {seller && (
          <select
            aria-label={t("market.tipoDeProposta")}
            value={type}
            onChange={(e) => {
              pick(e.target.value as F.TransferOfferType);
              offer(null);
            }}
          >
            {Object.entries(OFFER).map(([id, label]) => (
              <option key={id} value={id}>
                {td(label)}
              </option>
            ))}
          </select>
        )}
        {seller && type === "TROCA" && (
          <select
            aria-label={t("market.quemVaiNaTroca")}
            value={swap}
            onChange={(e) => {
              trade(e.target.value);
              offer(null);
            }}
          >
            {club.players.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nick} ({a.overall})
              </option>
            ))}
          </select>
        )}
        <label>
          {seller ? t("market.mil") : t("market.salarioMil")}
          <input
            type="number"
            min="0"
            required
            value={cash ?? asked}
            onChange={(e) => offer(Number(e.target.value))}
          />
        </label>
        <button disabled={frozen || noRoom || starterLoan}>
          {frozen ? t("market.mercadoFechado") : noRoom ? t("market.elencoCheio") : starterLoan ? t("market.titularNaoEEmprestado") : t("roster.propor")}
        </button>
      </form>
    </section>
  );
}
function Academy({ s, set, full }: Props & { full: boolean }) {
  const { t } = useI18n();
  const cash = F.getUserClub(s).balanceK;
  return (
    <section>
      <h2>{t("market.academiaSub19")}{" "}<small>{t("market.missaoDeOlheiroK", { scoutingCostK: F.SCOUTING_COST_K })}</small>
      </h2>
      <div className="flex">
        {REGIONS.map((r) => {
          const mission = s.scoutingMissions.find((m) => m.region === r),
            next = F.launchScoutingMission(s, r);
          return (
            <button key={r} disabled={next === s} onClick={() => set(next)}>
              {r}{" "}
              {mission ? t("market.voltaEmSem", { weeksLeft: mission.weeksLeft }) : next !== s ? t("market.enviarOlheiro") : cash < F.SCOUTING_COST_K ? t("market.semCaixa") : s.scoutingMissions.length ? t("market.olheirosOcupados") : t("market.jaMapeada")}
            </button>
          );
        })}
      </div>
      {!s.academy.length && <p>{t("market.nenhumProspectoReveladoAinda")}</p>}
      <div className="grid">
        {s.academy.map((a) => (
          <div className="flex playerHead" key={a.id}>
            <Portrait nick={a.nick} displayClubId={s.userClubId} />
            <div>
              <strong>{a.nick}</strong>
              <small>{t("market.anosOvrPotencial", { role: a.role, age: a.age, overall: a.overall, potential: a.potential })}</small>
              <button
                disabled={full || !!F.getAcademyLoan(s, a.id)}
                onClick={() => set(F.promoteAcademyProspect(s, a.id))}
              >
                {full ? t("market.elencoCheio") : t("roster.promover")}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
