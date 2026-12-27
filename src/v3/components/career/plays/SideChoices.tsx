import type { ReactNode } from "react";
import * as F from "../../../engine/career/fmCareer";
import { td, useI18n } from "../../../i18n";
import type { MapId, Side } from "../../../types";
import { mapsOf } from "../bracket";
import ChanceWhy from "../ChanceWhy";
import { fmHref, RIVAL } from "../fmRoutes";
import { keys, nickOf } from "../fmText";
import type { FmWeek } from "../fmWeek";
import { tenths } from "../prepText";
import { ROLE } from "../roles";
import { PACES } from "./playText";
import Pop from "./Pop";

/** Quem já segura o outro bomb troca de lugar com quem estava neste. */
const ownersWith = (now: F.MapPlaybook["ctAnchors"], site: "A" | "B", id: string): F.MapPlaybook["ctAnchors"] => {
  const other = site === "A" ? "B" : "A";
  return { ...now, [site]: id, ...(now[other] === id && { [other]: now[site] }) };
};

interface Option { id: string; name: string; note?: string; worth?: number; go: () => void }

/** Uma escolha: o que está valendo na linha, e as outras em cima dela, cada uma com o que rende. `held`: outra decisão já manda nela, e `foot` diz qual. */
function Choice({ label, now, worth, options, foot, held }: { label: string; now: string; worth?: number; options: Option[]; foot?: ReactNode; held?: boolean }) {
  const picked = options.find((o) => o.id === now);
  return (
    <li>
      <Pop
        label={label}
        className="pl-choice"
        face={
          <>
            <small>{label}</small>
            <span>{picked?.name}</span>
            {worth !== undefined && <b data-bad={worth < 0 || undefined}>{tenths(worth)}</b>}
          </>
        }
      >
        <h3>{label}</h3>
        {options.map((o) => (
          <button key={o.id} type="button" className="pl-option" aria-pressed={o.id === now} disabled={held} onClick={o.go}>
            <span>
              {o.name}
              {o.note && <small>{o.note}</small>}
            </span>
            {o.worth !== undefined && <b data-bad={o.worth < 0 || undefined}>{tenths(o.worth)}</b>}
          </button>
        ))}
        {foot}
      </Pop>
    </li>
  );
}

/** O mapa em números: quanto cada um ganha nele e, em cima disso, de onde vem a chance e como foi na temporada. */
function MapRecord({ s, w, map }: { s: F.FmCareerState; w: FmWeek; map: MapId }) {
  const { t } = useI18n(),
    { club, opponent } = w,
    played = s.matchHistory.filter((m) => m.season === s.season).flatMap(mapsOf).filter((m) => m.mapId === map && m.scoreUser !== undefined),
    won = played.filter((m) => m.scoreUser! > m.scoreOpponent!).length;
  return (
    <li>
      <Pop
        label={t("fm.sim.mapRates")}
        className="pl-choice"
        face={
          <>
            <small>{t("fm.sim.mapRates")}</small>
            <span>{club.mapWinrates[map]}%{opponent && ` × ${opponent.mapWinrates[map]}%`}</span>
          </>
        }
      >
        <ChanceWhy s={s} w={w} map={map} />
        {opponent && <p>{t("fm.veto.rates", { mine: club.tag, a: club.mapWinrates[map], theirs: opponent.tag, b: opponent.mapWinrates[map] })}</p>}
        <p>{t("tactics.vitoriasEDerrotasNaTemporada")} <b>{won}–{played.length - won}</b></p>
      </Pop>
    </li>
  );
}

/** O que vale para o lado inteiro, em qualquer jogada: ritmo, pistol, round contra eco e, de CT, quem é dono de cada bomb. */
export default function SideChoices({ s, set, w, map, side }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; w: FmWeek; map: MapId; side: Side }) {
  const { t } = useI18n(),
    rival = F.getNextFmOpponent(s) ?? null,
    book = F.getMapPlaybook(s, map),
    known = !!rival && F.hasStudied(s, rival.id),
    /** O ritmo que vai a campo. Com o plano de bagunçar o jogo, é o dele. */
    pace = rival ? F.matchPace(s, rival.id, map, side) : F.resolveFmSidePlan(s, map, side).pace,
    rushed = F.planWeek(s)?.path === "CHAOS",
    paceWorth = (n: F.FmCareerState) => (rival ? F.styleCards(n, rival, map).find((c) => c.side === side)?.pp : undefined),
    cheap = (n: F.FmCareerState) => (rival ? F.cheapValues(n, rival, map) : null),
    withPistol = (k: F.PistolProtocol) => F.setMapPlaybook(s, map, { pistol: { ...book.pistol, [side]: k } }),
    withEco = (antiEco: F.AntiEcoProtocol) => F.setMapPlaybook(s, map, { antiEco }),
    withOwner = (site: "A" | "B", id: string) => F.setMapPlaybook(s, map, { ctAnchors: ownersWith(book.ctAnchors, site, id) }),
    starters = F.orderedStarters(s);
  return (
    <ul className="pl-choices">
      <Choice
        label={t("tactics.ritmoDeJogo")}
        now={pace}
        worth={known ? paceWorth(s) : undefined}
        options={PACES.map(([id, name, note]) => {
          const next = F.setFmSidePlan(s, map, side, { pace: id });
          return { id, name: td(name), note: td(note), worth: known && !rushed ? paceWorth(next) : undefined, go: () => set(next) };
        })}
        held={rushed}
        foot={rushed
          ? <p>{t("upset.CHAOS.pace")} <a href={fmHref("pre-jogo", F.getDayContext(s).fixture?.key ?? "")}>{t("plays.plan.open")}</a></p>
          : rival && !known && <p>{t("playbook.notStudied", { tag: rival.tag })} <a href={fmHref("sala", RIVAL)}>{t("fm.overview.study", { tag: rival.tag })}</a></p>}
      />
      <Choice
        label={t("playbook.pistol", { side })}
        now={book.pistol[side]}
        worth={cheap(s)?.pistol[side]}
        options={keys(F.PISTOL_PROTOCOLS).map((id) => ({ id, name: td(F.PISTOL_PROTOCOLS[id]), worth: cheap(withPistol(id))?.pistol[side], go: () => set(withPistol(id)) }))}
      />
      <Choice
        label={t("tactics.antiEco")}
        now={book.antiEco}
        worth={cheap(s)?.antiEco}
        options={keys(F.ANTI_ECO_PROTOCOLS).map((id) => ({ id, name: td(F.ANTI_ECO_PROTOCOLS[id]), worth: cheap(withEco(id))?.antiEco, go: () => set(withEco(id)) }))}
      />
      {side === "CT" && (["A", "B"] as const).map((site) => (
        <Choice
          key={site}
          label={t("playbook.owner", { site })}
          now={book.ctAnchors[site] ?? ""}
          worth={F.ownerValues(s, map)[site]}
          options={starters.map((p) => ({
            id: p.id, name: nickOf(s, p.id), note: td(ROLE[p.role]), worth: F.ownerValues(s, map, ownersWith(book.ctAnchors, site, p.id))[site], go: () => set(withOwner(site, p.id)),
          }))}
        />
      ))}
      <MapRecord s={s} w={w} map={map} />
    </ul>
  );
}
