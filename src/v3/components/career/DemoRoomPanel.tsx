import { useI18n, td } from "../../i18n";
import { SEASON_WEEKS } from "../../data/tournaments";
import * as F from "../../engine/career/fmCareer";
import { signed } from "./fmText";
import { mapName } from "./fmWeek";
import { tenths } from "./prepText";
import RivalStudy from "./RivalStudy";
import { ROLE } from "./roles";
import type { HiddenVice } from "../../engine/career/types";
import { Bar } from "../ui";
type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };

export default function DemoRoomPanel({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  const leak = s.comms.some((c) => c.id === focusId),
    left = F.demoSessionsLeft(s);
  return (
    <>
      <h1>{t("demo.salaDeDemo")}</h1>
      {leak && <Comms s={s} set={set} focusId={focusId} />}
      <RivalStudy s={s} set={set} />
      <OwnVices s={s} set={set} left={left} />
      <Patch s={s} />
      {!leak && <Comms s={s} set={set} />}
    </>
  );
}
function Vice({ v, children }: { v: HiddenVice; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="vice">
      <small>{v.mapId ? mapName(v.mapId) : t("demo.qualquerMapa")}</small>
      <strong>{td(v.title)}</strong>
      <p>{td(v.tell)}</p>
      {children}
    </div>
  );
}
function OwnVices({ s, set, left }: Props & { left: number }) {
  const { t } = useI18n();
  const mine = F.getRevealedVices(s, "PROPRIO"),
    total = F.getHiddenVices(F.getUserClub(s), s.season).length;
  return (
    <section>
      <h2>{t("demo.osNossosVicios")}{" "}<small>{t("demo.descobertos", { count: mine.length, total })}</small>
      </h2>
      <button
        disabled={!left || mine.length >= total}
        onClick={() => set(F.analyzeDemo(s, "PROPRIO"))}
      >
        {mine.length >= total ? t("demo.nadaMaisADescobrir") : left ? t("demo.assistirANossaDemo") : t("demo.semSessoes")}
      </button>
      <div className="grid">
        {mine.map((v) => {
          const fixed = s.demoRoom.corrected.includes(v.id),
            gain = F.fixGain(s, v),
            map = v.mapId ? mapName(v.mapId) : "";
          return (
            <Vice key={v.id} v={v}>
              <button
                disabled={fixed || !left || !gain}
                onClick={() => set(F.correctOwnVice(s, v.id))}
              >
                {fixed ? t("demo.corrigido") : left ? t("demo.corrigirUsa1Sessao") : t("demo.corrigirNaProximaSemana")}
              </button>
              {!fixed && <small>{gain ? t(v.mapId ? "demo.fixMap" : "demo.fixAll", { gain, map, fatigue: F.FIX_FATIGUE }) : t("demo.fixFull", { map })}</small>}
            </Vice>
          );
        })}
      </div>
    </section>
  );
}
function Patch({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const patch = s.meta.current,
    weapons = Object.entries(patch.weapons).sort((a, b) => b[1] - a[1]);
  return (
    <section>
      <small className="tag">{t("demo.meta")}</small>
      <h2>{t("demo.patch", { version: patch.version, title: td(patch.title) })}{" "}<small>{t("demo.desdeASemana", { week: patch.week })}</small>
      </h2>
      {patch.notes.map((n) => (
        <p key={n}>{td(n)}</p>
      ))}
      <div className="split">
        <div>
          <h3>{t("demo.armas")}</h3>
          {weapons.slice(0, 6).map(([w, grade]) => {
            const d = patch.weaponDeltas[w as keyof typeof patch.weaponDeltas];
            return (
              <Bar
                key={w}
                label={w}
                value={grade}
                text={
                  d ? `${Math.round(grade)} (${signed(d)})` : Math.round(grade)
                }
                tone={d ? (d > 0 ? "good" : "bad") : undefined}
              />
            );
          })}
        </div>
        <div>
          <h3>{t("demo.funcoes")}</h3>
          {F.rankMetaRoles(patch).map((r) => (
            <div className="row line" key={r.role}>
              <span>{td(ROLE[r.role])}</span>
              <b className={r.delta > 0 ? "good" : r.delta < 0 ? "bad" : ""}>
                {r.delta ? signed(r.delta) : t("demo.semMudanca")}
              </b>
            </div>
          ))}
          <p>{t("demo.oSeuQuintetoGanhaDeForca", { clubMetaEdge: tenths(F.clubMetaEdge(F.getUserClub(s), patch)) })}</p>
        </div>
      </div>
    </section>
  );
}
export function Comms({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  // O caso pedido pelo endereço vem primeiro, mesmo fora do recorte.
  const list = [...s.comms].sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId));
  return (
    <section>
      <small className="tag">{t("demo.comms")}</small>
      <h2>{t("demo.commsVazadas")}</h2>
      {!s.comms.length && (
        <p>{t("demo.nenhumAudioVazouAsVezesAcontece")}</p>
      )}
      {list.slice(0, 4).map((c) => {
        const answer = c.choices.find((a) => a.id === c.answeredId);
        return (
          <div className="leak" key={c.id} data-decide={c.id === focusId || undefined}>
            <small>{t("demo.semana", { week: c.week, value: c.tone === "TENSAO" ? t("demo.tensao") : t("roster.lideranca") })}</small>
            <strong>{td(c.title)}</strong>
            {c.lines.map((l, i) => (
              <p key={i}>
                <b>{l.speaker}:</b> {td(l.text)}
              </p>
            ))}
            {c.status === "ABERTA" && (
              <small>{t(c.tone === "TENSAO" ? "demo.prazoTensao" : "demo.prazoCalmo", { week: ((c.expiresAbsWeek - 1) % SEASON_WEEKS) + 1, by: signed(F.IGNORED_COMMS) })}</small>
            )}
            {c.status === "ABERTA" ? (
              <div className="choices">
                {c.choices.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => set(F.answerLeakedComms(s, c.id, a.id))}
                  >
                    {td(a.label)}
                    <small>{t("demo.moralQuimicaDiretoria", { signed: signed(a.morale), signed2: signed(a.chemistry), signed3: signed(a.board) })}</small>
                  </button>
                ))}
              </div>
            ) : (
              <p className="orange">
                {td(answer?.outcome) ?? t("demo.voceNaoRespondeuATempo")}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
