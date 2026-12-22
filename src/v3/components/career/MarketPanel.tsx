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
  COMPRA: "Compra",
  TROCA: "Troca",
  EMPRESTIMO: "Empréstimo",
};

export default function MarketPanel({ s, set }: Props) {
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
      <h1>Mercado</h1>
      <Deals s={s} set={set} />
      {frozen && (
        <section className="warning" role="alert">
          <h2>Mercado fechado</h2>
          <p>
            A diretoria deu um ultimato. Contratações voltam quando ele cair.
          </p>
          <a href="#carreira/diretoria">Ver o ultimato</a>
        </section>
      )}
      <p>
        Caixa ${club.balanceK.toLocaleString("pt-BR")}k / Elenco{" "}
        {club.players.length} de {F.MAX_ROSTER}
        {full && ". Elenco cheio: só entra alguém por troca."}
      </p>
      {s.negotiations.length > 0 && (
        <section>
          <h2>Negociações</h2>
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
              {n.message}
              {n.counterK !== null && ` Pedem $${n.counterK}k.`}
            </p>
          ))}
        </section>
      )}
      <div className="flex marketSearch">
        <input
          type="search"
          aria-label="Buscar jogador"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            more(PAGE);
          }}
          placeholder="Nick, clube ou livre"
        />
        <select
          aria-label="Função"
          value={role}
          onChange={(e) => {
            only(e.target.value);
            more(PAGE);
          }}
        >
          <option value="">Todas as funções</option>
          {["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <small>{list.length} jogadores</small>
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
        <p>Ninguém com esse nome. Tente o clube ou limpe a busca.</p>
      )}
      {list.length > shown && (
        <button onClick={() => more(shown + PAGE)}>Mostrar mais</button>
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
        {seller?.name ?? "Agente livre"}
      </small>
      <div className="flex playerHead">
        <span className="originKit" title="Clube de origem">
          <Portrait nick={p.nick} displayClubId={p.clubId} size="sm" />
        </span>
        <Portrait nick={p.nick} displayClubId={club.id} showOrgBadge />
        <div>
          <strong>{p.nick}</strong>
          <strong className="orange">
            {F.formatScoutedRange(F.getScoutedPlayerView(s, p).overall)} OVR
          </strong>
          <small>
            {p.role} / {p.age} anos
          </small>
        </div>
      </div>
      <p>
        ${p.salaryK}k/mês
        {p.contractMonths > 0 && ` / ${p.contractMonths} meses de contrato`}
      </p>
      <Report s={s} set={set} p={p} />
      {F.canTrial(s, p.id) && (
        <button onClick={() => set(F.startPlayerTrial(s, p.id))}>
          Convidar para trial (2 sem) · ${F.TRIAL_COST_K}k
        </button>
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
            aria-label="Tipo de proposta"
            value={type}
            onChange={(e) => {
              pick(e.target.value as F.TransferOfferType);
              offer(null);
            }}
          >
            {Object.entries(OFFER).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        )}
        {seller && type === "TROCA" && (
          <select
            aria-label="Quem vai na troca"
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
          {seller ? "$ mil" : "Salário, $ mil"}
          <input
            type="number"
            min="0"
            required
            value={cash ?? asked}
            onChange={(e) => offer(Number(e.target.value))}
          />
        </label>
        <button disabled={frozen || noRoom || starterLoan}>
          {frozen
            ? "Mercado fechado"
            : noRoom
              ? "Elenco cheio"
              : starterLoan
                ? "Titular não é emprestado"
                : "Propor"}
        </button>
      </form>
    </section>
  );
}
function Academy({ s, set, full }: Props & { full: boolean }) {
  const cash = F.getUserClub(s).balanceK;
  return (
    <section>
      <h2>
        Academia sub-19 <small>Missão de olheiro: ${F.SCOUTING_COST_K}k</small>
      </h2>
      <div className="flex">
        {REGIONS.map((r) => {
          const mission = s.scoutingMissions.find((m) => m.region === r),
            next = F.launchScoutingMission(s, r);
          return (
            <button key={r} disabled={next === s} onClick={() => set(next)}>
              {r}{" "}
              {mission
                ? `volta em ${mission.weeksLeft} sem.`
                : next !== s
                  ? "enviar olheiro"
                  : cash < F.SCOUTING_COST_K
                    ? "sem caixa"
                    : s.scoutingMissions.length
                      ? "olheiros ocupados"
                      : "já mapeada"}
            </button>
          );
        })}
      </div>
      {!s.academy.length && <p>Nenhum prospecto revelado ainda.</p>}
      <div className="grid">
        {s.academy.map((a) => (
          <div className="flex playerHead" key={a.id}>
            <Portrait nick={a.nick} displayClubId={s.userClubId} />
            <div>
              <strong>{a.nick}</strong>
              <small>
                {a.role} / {a.age} anos / {a.overall} OVR / potencial{" "}
                {a.potential}
              </small>
              <button
                disabled={full || !!F.getAcademyLoan(s, a.id)}
                onClick={() => set(F.promoteAcademyProspect(s, a.id))}
              >
                {full ? "Elenco cheio" : "Promover"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
