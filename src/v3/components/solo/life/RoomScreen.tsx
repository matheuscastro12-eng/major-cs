// O vestiário: quem divide o servidor com ele, o jeito de cada pessoa, a conversa da semana e o que ficou combinado.
import { useState } from "react";
import * as S from "../../../engine/solo/soloCareer";
import { formatDecimal, td, useI18n } from "../../../i18n";
import { ROLE } from "../../career/roles";
import { Bond } from "../../career/story/parts";
import { personaText } from "../../career/story/storyText";
import { Moved, SoloEffects } from "../SoloReceipts";
import { signedPoints } from "../soloText";
import type { SoloPanel } from "../SoloWeek";
import { useFresh } from "../useFresh";
import { Face, PactStakes, Tags } from "./LifeParts";
import { pactText, sayKey, signedNumber } from "./lifeText";
import { NoteLine } from "./SceneStage";
import "../../career/overview.css";
import "../solo.css";
import "./life.css";

const HEARD = { [-1]: "bad", 0: "flat", 1: "good", 2: "great" } as const;
const NOTES = 8;

/** Os quatro jeitos de puxar conversa, com o que cada um mexe com esta pessoa. */
function Tones({ s, p, set }: { s: S.SoloCareerState; p: S.SoloRoomPerson; set: SoloPanel["set"] }) {
  const { t } = useI18n();
  return (
    <div className="rp-tones" role="group" aria-label={t("rp.life.talked", { name: p.nick })}>
      {S.SOLO_TONES.map((tone) => {
        const { rows, bond, points } = S.getSoloTalkPreview(s, p.id, tone);
        return (
          <button key={tone} className="rp-choice" onClick={(e) => e.detail < 2 && set(S.talkInRoom(s, p.id, tone))}>
            <strong>{t(`rp.room.tone.${tone}`)}</strong>
            <span className="rp-now">
              {p.kind !== "COACH" && bond !== 0 && <Tags list={[{ text: t("rp.life.bond", { name: p.nick, value: signedNumber(bond) }), tone: bond > 0 ? "up" : "down" }]} />}
              <SoloEffects rows={rows} points={points} />
              {!rows.length && !bond && !points && <small>{t("backstage.nadaMuda")}</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Como a pessoa recebeu a conversa desta semana. */
function Heard({ s, p, r }: { s: S.SoloCareerState; p: S.SoloRoomPerson; r: S.SoloReceipt }) {
  const { t } = useI18n(),
    fresh = useFresh(`${s.seed}-${r.n}`);
  return (
    <div className="rp-heard" role="status">
      <p>{t(`rp.room.heard.${HEARD[S.landsAs(p, r.note as S.SoloTone)]}`, { name: p.nick })}</p>
      <Moved rows={r.rows} points={r.points} fresh={fresh} />
    </div>
  );
}

function Person({ s, p, set, open, toggle, told }: SoloPanel & { p: S.SoloRoomPerson; open: boolean; toggle: () => void; told?: S.SoloReceipt }) {
  const { t } = useI18n(),
    id = `rp-${p.id}`,
    free = S.canTalk(s);
  return (
    <li className="rp-person">
      <Face name={p.nick} playerId={p.id} clubId={p.clubId} />
      <div className="rp-name">
        <h3 id={id}>{p.nick}</h3>
        <small>{[t(`rp.life.who.${p.kind}`), ...(p.role && p.kind === "COLEGA" ? [td(ROLE[p.role])] : [])].join(" · ")}</small>
        <p>{personaText(p.person).join(" · ")}</p>
        <p className="rp-wants">{t(`rp.room.wants.${S.wantsOf(p)}`)}</p>
        {p.note && <p>{t(sayKey(p.note.script, "title"))}: {p.note.choice ? t(sayKey(p.note.script, p.note.choice)) : t("rp.life.silent")}</p>}
      </div>
      <Bond value={p.bond} />
      {free && <button className="fm-outline" aria-expanded={open} aria-describedby={id} onClick={toggle}>{t("rp.room.talk")}</button>}
      {free && open && <Tones s={s} p={p} set={set} />}
      {told && <Heard s={s} p={p} r={told} />}
    </li>
  );
}

export default function RoomScreen({ s, set }: SoloPanel) {
  const { t } = useI18n();
  const people = S.getSoloRoom(s),
    life = S.lifeOf(s),
    club = S.getSoloClub(s),
    [open, show] = useState<string | null>(people[0]?.id ?? null),
    points = S.soloRoomPoints(s),
    told = s.receipts?.find((r) => r.kind === "CONVERSA" && S.soloAbsWeek(r) === S.soloAbsWeek(s));
  return (
    <div className="rp-room">
      <div className="fm-ov-title"><h1 data-fm-focus tabIndex={-1}>{t("career.vestiario")}</h1></div>
      <p className="rp-lead">{club ? t("rp.room.with", { club: club.name }) : t("rp.room.alone")}</p>
      <div className="rp-cols">
        <section aria-labelledby="rp-people">
          <h2 id="rp-people" className="fm-sr">{t("career.vestiario")}</h2>
          <p className="rp-once">{t(s.liveMatch ? "rp.room.live" : S.canTalk(s) ? "rp.room.once" : "rp.room.talked")}</p>
          <ul className="rp-people">
            {people.map((p) => (
              <Person key={p.id} s={s} set={set} p={p} open={open === p.id} toggle={() => show(open === p.id ? null : p.id)} told={told?.name === p.nick ? told : undefined} />
            ))}
          </ul>
        </section>
        <div className="rp-side">
          <p>{Math.abs(points) < 0.05 ? t("rp.room.flat") : t("rp.room.worth", { value: signedPoints(points) })}</p>
          <section aria-labelledby="rp-pacts">
            <h2 id="rp-pacts">{t("rp.room.pacts")}</h2>
            {!life.pacts.length && <p>{t("rp.room.noPacts")}</p>}
            <ul className="rp-pacts">
              {life.pacts.map((pact) => (
                <li key={pact.id}>
                  <strong>{t(sayKey(pact.script, "title"))}</strong>
                  <p>{pactText(pact)}</p>
                  <progress max={pact.maps} value={pact.played.length} aria-label={t(sayKey(pact.script, "title"))} />
                  <small>{pact.played.length ? t("rp.room.played", { n: pact.played.length, maps: pact.maps, rating: formatDecimal(S.pactMean(pact), 2) }) : t("rp.room.toPlay")}</small>
                  <PactStakes s={s} pact={pact} />
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="rp-past">
            <h2 id="rp-past">{t("rp.room.past")}</h2>
            {life.notes.length ? <ul className="rp-notes">{life.notes.slice(0, NOTES).map((n) => <NoteLine key={n.id} note={n} />)}</ul> : <p>{t("rp.room.noPast")}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
