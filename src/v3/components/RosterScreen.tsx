import { useState } from "react";
import type { Props } from "../RoadToMajorV3";
import {
  computeChemistry,
  swapStarterWithCollection,
  openRmrPack,
  sendTransferOffer,
} from "../engine/simulation";
import { ClubCrest, RoleBadgeIcon, Icon } from "./CsIcons";
const colors = {
  "MAJOR FOIL": "#D4AF37",
  "MVP EVENTO": "#E11D74",
  DESTAQUE: "#BFC3C9",
  BASE: "#B0723A",
};
export default function RosterScreen({ s, set }: Props) {
  const [id, S] = useState(s.roster[0].id),
    [role, R] = useState("Todos");
  const p =
    [...s.roster, ...s.collection].find((c) => c.id === id) ?? s.roster[0];
  return (
    <main className="squad">
      <section>
        <h2>
          Quinteto titular{" "}
          <button
            className="cta"
            disabled={!s.unopenedPacks}
            onClick={() => {
              const result = openRmrPack(s);
              set(result.state);
              if (result.revealedCard) S(result.revealedCard.id);
            }}
          >
            <Icon name="MAJOR" /> Pack de recompensa RMR ×{s.unopenedPacks}
          </button>
        </h2>
        {[s.roster, s.collection].map((list, i) => (
          <div key={i}>
            {i === 1 && (
              <h2>
                Coleção <small>{list.length} CARTAS</small>
              </h2>
            )}
            <div className="cards">
              {list.map((c) => (
                <button
                  key={c.id}
                  style={{ color: colors[c.rarity] }}
                  className={"card " + (id === c.id ? "chosen" : "")}
                  onClick={() => S(c.id)}
                >
                  <b>{c.overall}</b>
                  <small>{c.serial}</small>
                  <svg viewBox="0 0 140 145" width="100%">
                    <path
                      fill="currentColor"
                      opacity=".4"
                      d="M0 90L140 20V70L0 140Z"
                    />
                    <path
                      fill="#111419"
                      stroke="currentColor"
                      d="M2 145L9 113L45 94L49 83L38 56L41 29L53 17L84 14L100 27L106 55L95 85L101 96L132 113L140 145Z"
                    />
                    <path
                      fill="#434751"
                      d="M41 51L45 31L56 20L83 17L98 30L101 44L87 36L54 39ZM46 58L65 63L55 65L50 73ZM75 63L96 56L87 71L86 64ZM54 76L69 69L89 75L70 80ZM49 88L72 105L98 86L87 115L70 122L51 114ZM12 114L41 101L26 145H5ZM100 100L129 115L135 145H117Z"
                    />
                    <path
                      fill="currentColor"
                      d="M36 51L43 48L46 71L37 69ZM101 48H108V70H98ZM50 52L91 46L94 50L54 56ZM40 110L48 114L40 143H32Z"
                    />
                  </svg>
                  <ClubCrest club={s.userClub} size={32} />
                  <strong>{c.nick}</strong>
                  <div>
                    <RoleBadgeIcon role={c.role} /> {c.role}
                  </div>
                  <small>{c.rarity}</small>
                </button>
              ))}
            </div>
          </div>
        ))}
        {!p.isStarter && (
          <div className="row">
            <b>Trocar {p.nick} por</b>
            {s.roster.map((c) => (
              <button
                key={c.id}
                onClick={() => set(swapStarterWithCollection(s, c.id, p.id))}
              >
                {c.nick}
              </button>
            ))}
          </div>
        )}
      </section>
      <section>
        <h2>
          Ficha tática{" "}
          <em>
            {p.nick} // {p.role}
          </em>
        </h2>
        <div className="metrics">
          {[...p.attributes, p.fatigue, p.morale].map((v, i) => (
            <div key={i}>
              {
                [
                  "Aim",
                  "Reflexo",
                  "Posicionamento",
                  "Utilitário",
                  "Clutch",
                  "Comunicação",
                  "Liderança",
                  "Consistência",
                  "Mental",
                  "Fadiga",
                  "Moral",
                ][i]
              }
              <meter value={v} max={100} />
              <b>{v}</b>
            </div>
          ))}
        </div>
        <div className="row stats">
          {[
            p.stats.rating,
            p.stats.adr,
            p.stats.kast + "%",
            p.stats.impact,
          ].map((v, i) => (
            <div key={i}>
              <small>{["Rating 2.1", "ADR", "KAST", "Impact"][i]}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <p>
          Contrato {p.contractEnd} / ${p.salaryK}k mês / Buyout ${p.buyoutK}k
        </p>
        <h2>
          Vínculos <small>QUÍMICA</small>
        </h2>
        {computeChemistry(s.roster).links.map((l) => (
          <p className="row" key={l.from}>
            <span>
              <RoleBadgeIcon role={l.from} /> {l.from} ↔ {l.to}
            </span>
            <em>{l.score}%</em>
          </p>
        ))}
      </section>
      <section className="market">
        <h2>
          Mercado de buyout{" "}
          <select
            aria-label="Função"
            value={role}
            onChange={(e) => R(e.target.value)}
          >
            {["Todos", "IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </h2>
        {s.market
          .filter((m) => role === "Todos" || m.role === role)
          .map((m) => (
            <div key={m.id}>
              <strong>{m.overall}</strong>
              <b>{m.nick}</b>
              <span>
                <RoleBadgeIcon role={m.role} /> {m.role}
              </span>
              {m.clubName}
              <b>${m.buyoutK}k</b>
              <button
                disabled={m.buyoutK > s.economy.balanceK}
                onClick={() => set(sendTransferOffer(s, m.id, m.buyoutK))}
              >
                {m.buyoutK > s.economy.balanceK
                  ? "Saldo insuficiente"
                  : "Contratar"}
              </button>
            </div>
          ))}
      </section>
    </main>
  );
}
