import { useState } from "react";
import * as F from "../engine/career/fmCareer";
import type { RealPlayer } from "../data/realTeams";
import { STICKER_SLOTS } from "../engine/immersion/stickers";
import Portrait from "./PlayerJerseyPortrait";
import { Bar } from "./ui";
const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(1);

/** Elenco da carreira de técnico: quem joga, em que estado, e com que contrato. */
export default function RosterScreen({
  s,
  set,
}: {
  s: F.FmCareerState;
  set: (s: F.FmCareerState) => void;
}) {
  const club = F.getUserClub(s),
    starters = club.players.filter((p) => p.isStarter),
    bench = club.players.filter((p) => !p.isStarter),
    { owned, equipped } = s.immersion.stickers,
    morale =
      starters.reduce((sum, p) => sum + p.morale, 0) /
      Math.max(1, starters.length),
    edge = F.clubMetaEdge(club, s.meta.current),
    last = s.negotiations[0],
    card = (p: RealPlayer) => (
      <Player key={p.id} p={p} s={s} set={set} canSwap={bench.length > 0} />
    );
  return (
    <>
      <h1>Elenco</h1>
      <div className="grid metrics">
        <Bar label="Química do time" value={s.chemistry} />
        <Bar
          label="Moral dos titulares"
          value={morale}
          tone={morale < 45 ? "bad" : undefined}
        />
        <Bar
          label="Força do time"
          value={F.computeFmTeamRating(s)}
          text={F.computeFmTeamRating(s).toFixed(1)}
        />
        <Bar
          label={"Encaixe no patch " + s.meta.current.version}
          value={50 + edge * 10}
          text={signed(edge)}
          tone={edge < 0 ? "bad" : edge > 0 ? "good" : undefined}
        />
      </div>
      {last && (last.kind === "RENOVACAO" || last.kind === "AGENTE_LIVRE") && (
        <p role="status">
          {last.playerNick}: {last.message}
          {last.counterK && ` Pede $${last.counterK}k.`}
        </p>
      )}
      <h2>Titulares</h2>
      <div className="grid squadGrid starters">{starters.map(card)}</div>
      <h2>
        Banco{" "}
        <small>
          {club.players.length}/{F.MAX_ROSTER} no elenco
        </small>
      </h2>
      {bench.length ? (
        <div className="grid squadGrid">{bench.map(card)}</div>
      ) : (
        <p>
          Banco vazio. <a href="#carreira/mercado">Buscar reforço no mercado</a>
        </p>
      )}
      <section>
        <h2>Stickers equipados</h2>
        <div className="grid">
          {STICKER_SLOTS.map((slot) => (
            <label key={slot}>
              {slot}
              <select
                value={equipped[slot] ?? ""}
                onChange={(e) =>
                  set(F.equipFmSticker(s, slot, e.target.value || null))
                }
              >
                <option value="">Sem sticker</option>
                {owned.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nick} / {o.majorLabel}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </section>
    </>
  );
}
function Player({
  p,
  s,
  set,
  canSwap,
}: {
  p: RealPlayer;
  s: F.FmCareerState;
  set: (s: F.FmCareerState) => void;
  canSwap: boolean;
}) {
  const [months, term] = useState(24),
    ask = F.renewalAskK(p, months),
    [offer, bid] = useState<number | null>(null),
    delta = F.playerMetaDelta(p, s.meta.current);
  return (
    <section>
      <div className="flex playerHead">
        <Portrait nick={p.nick} displayClubId={p.clubId} showOrgBadge />
        <div>
          <strong>{p.nick}</strong>
          <strong className="orange">{p.overall} OVR</strong>
          <small>
            {p.role} / {p.age} anos / {p.nationality}
          </small>
          <small className={delta > 0 ? "good" : delta < 0 ? "bad" : ""}>
            Patch {signed(delta)}
          </small>
        </div>
      </div>
      <Bar
        label="Moral"
        value={p.morale}
        tone={p.morale < 45 ? "bad" : undefined}
      />
      <Bar
        label="Fadiga"
        value={p.fatigue}
        tone={p.fatigue > 65 ? "bad" : undefined}
      />
      <p>
        ${p.salaryK}k/mês / {p.contractMonths} meses / potencial {p.potential}
        {p.loan && ` / emprestado, ${p.loan.weeksLeft} semanas`}
      </p>
      <button
        disabled={!canSwap && p.isStarter}
        onClick={() => set(F.toggleStarterStatus(s, p.id))}
      >
        {p.isStarter
          ? canSwap
            ? "Mover ao banco"
            : "Sem reserva para entrar"
          : "Escalar"}
      </button>
      {!p.loan && (
        <details>
          <summary>Renovar contrato</summary>
          <form
            className="flex"
            onSubmit={(e) => {
              e.preventDefault();
              set(F.negotiateContractRenewal(s, p.id, offer ?? ask, months));
              bid(null);
            }}
          >
            <label>
              Prazo
              <select
                value={months}
                onChange={(e) => {
                  term(Number(e.target.value));
                  bid(null);
                }}
              >
                {[12, 24, 36].map((m) => (
                  <option key={m} value={m}>
                    {m} meses
                  </option>
                ))}
              </select>
            </label>
            <label>
              Salário em $ mil
              <input
                type="number"
                min="1"
                required
                value={offer ?? ask}
                onChange={(e) => bid(Number(e.target.value))}
              />
            </label>
            <button>Propor</button>
          </form>
          <p>
            A pedida para {months} meses é ${ask}k por mês.
          </p>
        </details>
      )}
    </section>
  );
}
