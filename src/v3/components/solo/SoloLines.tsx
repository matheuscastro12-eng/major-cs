// O resto da semana, uma linha por assunto: o que mexe nela, com o caminho para a aba de cada um.
import type { ReactNode } from "react";
import { getSoloAsks } from "../../engine/solo/asks";
import type { SoloAsk } from "../../engine/solo/asks";
import * as S from "../../engine/solo/soloCareer";
import { formatCurrency, formatNumber, formatPercent, td, useI18n } from "../../i18n";
import Portrait from "../PlayerJerseyPortrait";
import { askFrom, askTitle } from "./soloText";
import "./solo.css";

/** ask: espera uma resposta, como as perguntas da semana. */
function Line({ to, label, children, note, ask }: { to: string; label: string; children: ReactNode; note?: ReactNode; ask?: boolean }) {
  return (
    <li data-ask={ask || undefined}>
      <a href={to}>
        <small>{label}</small>
        <strong>{children}</strong>
        {note && <span>{note}</span>}
      </a>
    </li>
  );
}

/** A habilidade mais barata que já dá para mirar, e quanto falta para ela. */
function nextPerk(s: S.SoloCareerState) {
  const owned = s.player.perks,
    [perk] = S.SOLO_PERKS.filter((p) => !owned.includes(p.id) && (!p.requires || owned.includes(p.requires))).sort((a, b) => a.cost - b.cost);
  return perk && { perk, missing: Math.max(0, perk.cost - S.getSoloAvailableXp(s)) };
}
/** A compra mais cara que cabe no bolso ou, sem nenhuma, a que falta menos. */
function nextBuy(s: S.SoloCareerState) {
  const all = (Object.keys(S.SOLO_BUYS) as S.SoloBuyId[]).filter((id) => S.soloBuyWait(s, id) === 0).map((id) => ({ id, price: S.soloBuyPrice(s, id) })).sort((a, b) => a.price - b.price),
    can = all.filter((x) => x.price <= s.wealth).at(-1) ?? all[0];
  return can && { ...can, missing: Math.max(0, can.price - s.wealth) };
}

/** O que espera resposta, além do que já está na cena. */
export function SoloAsks({ s, showing, open }: { s: S.SoloCareerState; showing: string | undefined; open: (ask: SoloAsk) => void }) {
  const { t } = useI18n();
  const asks = getSoloAsks(s).filter((a) => a.id !== showing),
    offers = asks.filter((a) => a.kind === "OFERTA");
  if (!asks.length) return null;
  return (
    <section className="solo-asks" aria-labelledby="solo-asks">
      <h2 id="solo-asks">{t("rp.week.waiting")}</h2>
      <ul className="solo-lines">
        {/* As propostas se respondem todas no radar: juntas, são uma linha. */}
        {offers.length > 0 && (
          <Line ask to="#solo/radar" label={t("solo.propostaNaMesa")} note={t("solo.wk.answer")}>
            {offers.length === 1 ? t("solo.wk.waiting", { name: offers[0].offer.clubName }) : t("solo.wk.waitingMany", { count: offers.length })}
          </Line>
        )}
        {asks.map((ask) => ask.kind !== "OFERTA" && (
          <li key={ask.id} data-ask>
            <button onClick={() => open(ask)}>
              {askFrom(ask) && <small>{askFrom(ask)}</small>}
              <strong>{askTitle(ask)}</strong>
              <span>{t("solo.wk.answer")}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** O vestiário em resumo: quem joga com ele, a química e se a conversa da semana já aconteceu. */
export function SoloRoom({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n(),
    club = S.getSoloClub(s),
    five = club?.players.filter((p) => p.isStarter).slice(0, 5) ?? [];
  return (
    <section className="solo-room" aria-labelledby="solo-room">
      <div className="fm-ov-head">
        <h2 id="solo-room">{t("career.vestiario")}</h2>
        {club && <a href="#solo/vestiario">{t("rp.week.room.see")}</a>}
      </div>
      {club && (
        <ul>
          {five.map((p) => (
            <li key={p.id}><Portrait size="sm" nick={p.nick} playerId={p.id} displayClubId={club.id} /><span>{p.nick}</span></li>
          ))}
        </ul>
      )}
      {club && <p><b>{t("career.quimica")}</b> <b>{formatPercent(s.chemistry / 100)}</b></p>}
      <p>{t(!club ? "rp.week.room.none" : s.life?.talkedAbsWeek === S.soloAbsWeek(s) ? "rp.week.room.done" : "rp.week.room.talk")}</p>
    </section>
  );
}

/** O que vem depois desta semana: o degrau, a vaga, a habilidade, a compra e o olheiro mais perto. */
export default function SoloLines({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const goal = S.getSoloNextGoal(s),
    trust = S.getSoloTrustGoal(s),
    perk = nextPerk(s),
    buy = nextBuy(s),
    [scout] = S.getScoutRadar(s);
  return (
    <section className="solo-path" aria-labelledby="solo-path">
      <div className="fm-ov-head"><h2 id="solo-path">{t("rp.week.path")}</h2></div>
      <ul className="solo-lines">
        {goal && <Line to="#solo/jornada" label={t("solo.wk.next")} note={`+${formatNumber(goal.xp)} XP`}>{td(goal.label)}</Line>}
        {trust && (
          <Line to="#solo/atleta" label={t("solo.confiancaDoCoach")} note={formatPercent(s.coachTrust / 100)}>
            {t(trust.maps ? "solo.trust.BASE" : `solo.trust.${trust.kind}`, { pct: formatPercent(trust.pct / 100), ...trust.maps })}
          </Line>
        )}
        {perk && (
          <Line to="#solo/evolucao" label={t("solo.wk.perk")} note={perk.missing ? t("solo.wk.missing", { value: `${formatNumber(perk.missing)} XP` }) : t("solo.wk.perkReady")}>{td(perk.perk.name)}</Line>
        )}
        {buy && (
          <Line to="#solo/dinheiro" label={`${t("solo.g.money")} · ${formatCurrency(s.wealth)}`} note={buy.missing ? t("solo.wk.missing", { value: formatCurrency(buy.missing) }) : t("solo.wk.canBuy")}>{td(S.SOLO_BUYS[buy.id].label)}</Line>
        )}
        {scout && !s.offers.length && (
          <Line to="#solo/radar" label={t("solo.radarDeOlheiros")} note={formatPercent(scout.interestPct / 100)}>{scout.clubName}</Line>
        )}
      </ul>
    </section>
  );
}
