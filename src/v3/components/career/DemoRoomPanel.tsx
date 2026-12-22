import { useI18n, td, formatNumber } from "../../i18n";
import { Logo } from "../PlayerJerseyPortrait";
import * as F from "../../engine/career/fmCareer";
import { ACTIVE_DUTY_MAPS, MAP_IDS } from "../../data/maps";
import type { HiddenVice, LegacyRole } from "../../engine/career/types";
import { Bar } from "../ui";
type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };
const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
const signed = (n: number) => (n > 0 ? "+" : "") + n;

export default function DemoRoomPanel({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  const leak = s.comms.some((c) => c.id === focusId),
    rival = F.getNextFmOpponent(s),
    left = F.demoSessionsLeft(s),
    review = s.demoReview ?? F.openDemoReview(s).demoReview,
    known = F.getRevealedVices(s, "ADVERSARIO"),
    total = rival ? F.getHiddenVices(rival, s.season).length : 0,
    active = rival && F.getActiveCounter(s, rival.id, s.selectedMapId);
  return (
    <>
      <h1>{t("demo.salaDeDemo")}</h1>
      {leak && <Comms s={s} set={set} focusId={focusId} />}
      <p>
        {left ? t("demo.deAnaliseNestaSemana", { left, value: left > 1 ? t("demo.sessoes") : t("demo.sessao") }) : t("demo.asSessoesDestaSemanaAcabaramVoltam")}
      </p>
      <section className="demoFocus">
        <small className="tag">{t("demo.antiStrat")}</small>
        <h2>
          {rival && <Logo id={rival.id} clubs={s.clubs} />}
          {rival ? t("demo.viciosDe", { name: rival.name }) : t("demo.viciosDoAdversario")}{" "}
          <small>{t("demo.descobertos", { count: known.length, total })}</small>
        </h2>
        {rival ? (
          <>
            <button
              className="action"
              disabled={!left || known.length >= total}
              onClick={() => set(F.analyzeDemo(s, "ADVERSARIO"))}
            >
              {known.length >= total ? t("demo.demoEsgotada") : left ? t("demo.assistirDemoDe", { tag: rival.tag }) : t("demo.semSessoes")}
            </button>
            {active && (
              <p className="good">{t("demo.contraTaticaProntaParaPorRound", { selectedMapId: mapName(s.selectedMapId), bonusPct: active.bonusPct })}</p>
            )}
            {s.demoRoom.activeCounterId && !active && (
              <p className="bad">{t("demo.aContraTaticaEnsaiadaValeEm", { selectedMapId: mapName(s.selectedMapId) })}</p>
            )}
            <div className="grid">
              {known.map((v) => (
                <Vice key={v.id} v={v}>
                  <b className="orange">{t("demo.porRound", { counterLabel: td(v.counterLabel), counterBonusPct: F.counterBonusPct(s, v) })}</b>
                  <p>{v.counterPlan}</p>
                  <button
                    className={s.demoRoom.activeCounterId === v.id ? "on" : ""}
                    aria-pressed={s.demoRoom.activeCounterId === v.id}
                    onClick={() =>
                      set(
                        F.prepareCounter(
                          s,
                          s.demoRoom.activeCounterId === v.id ? null : v.id,
                        ),
                      )
                    }
                  >
                    {s.demoRoom.activeCounterId === v.id ? t("demo.ensaiadaDesfazer") : t("demo.ensaiarContraTatica")}
                  </button>
                </Vice>
              ))}
            </div>
          </>
        ) : (
          <p>{t("demo.semPartidaNestaSemanaAproveitePara")}</p>
        )}
      </section>
      {rival && review && (
        <section>
          <h2>{t("demo.mapaDeCalor")}{" "}<small>{t("demo.confiancaDe", { confidencePct: review.confidencePct })}</small>
          </h2>
          <div className="flex">
            {MAP_IDS.map((id) => (
              <button
                key={id}
                className={id === review.mapId ? "on" : ""}
                aria-pressed={id === review.mapId}
                onClick={() => set(F.openDemoReview(s, id))}
              >
                {mapName(id)}
              </button>
            ))}
          </div>
          <div className="split">
            <svg
              viewBox="0 0 100 100"
              role="img"
              aria-label={t("demo.radarComAsPosicoesDoAdversario")}
            >
              <image
                href={"/maps3d/" + review.mapId + "_radar.png"}
                width="100"
                height="100"
              />
              {review.points.map((p, i) => (
                <circle
                  key={i}
                  cx={p.rx * 100}
                  cy={p.ry * 100}
                  r="3"
                  className={p.side}
                  fill="currentColor"
                  opacity={p.weight * 0.6}
                />
              ))}
            </svg>
            <div>
              {(["A", "MID", "B"] as const).map((z) => (
                <div key={z}>
                  <Bar
                    label={t("demo.ataque", { value: z === "MID" ? t("demo.peloMeio") : z })}
                    value={review.attackRates[z]}
                  />
                  <Bar
                    label={t("demo.defesa", { value: z === "MID" ? t("demo.noMeio") : z })}
                    value={review.defenseRates[z]}
                  />
                </div>
              ))}
              <p>{t("demo.forcaCompraEmDosEcosRush", { forceBuyPct: review.forceBuyPct, ecoRushPct: review.ecoRushPct })}</p>
              <div className="choices">
                {review.options.map((a) => (
                  <button
                    key={a.id}
                    className={review.selectedAntiStratId === a.id ? "on" : ""}
                    aria-pressed={review.selectedAntiStratId === a.id}
                    onClick={() =>
                      set(F.selectAntiStrat({ ...s, demoReview: review }, a.id))
                    }
                  >
                    {td(a.label)} +{a.bonusPct}%<small>{td(a.description)}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
      <OwnVices s={s} set={set} left={left} />
      <Patch s={s} />
      {!leak && <Comms s={s} set={set} />}
      <Staff s={s} set={set} />
    </>
  );
}
function Vice({ v, children }: { v: HiddenVice; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="vice">
      <small>{v.mapId ? mapName(v.mapId) : t("demo.qualquerMapa")}</small>
      <strong>{td(v.title)}</strong>
      <p>{v.tell}</p>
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
          const fixed = s.demoRoom.corrected.includes(v.id);
          return (
            <Vice key={v.id} v={v}>
              <button
                disabled={fixed || !left}
                onClick={() => set(F.correctOwnVice(s, v.id))}
              >
                {fixed ? t("demo.corrigido") : left ? t("demo.corrigirUsa1Sessao") : t("demo.corrigirNaProximaSemana")}
              </button>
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
              <span>{r.role}</span>
              <b className={r.delta > 0 ? "good" : r.delta < 0 ? "bad" : ""}>
                {r.delta ? signed(r.delta) : t("demo.semMudanca")}
              </b>
            </div>
          ))}
          <p>{t("demo.oSeuQuintetoGanhaDeForca", { clubMetaEdge: F.clubMetaEdge(F.getUserClub(s), patch).toFixed(1) })}</p>
        </div>
      </div>
    </section>
  );
}
function Comms({ s, set, focusId = "" }: Props & { focusId?: string }) {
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
function Staff({ s, set }: Props) {
  const { t } = useI18n();
  const cash = F.getUserClub(s).balanceK;
  return (
    <section>
      <small className="tag">{t("demo.staff")}</small>
      <h2>{t("demo.comissaoTecnica")}{" "}<small>{t("demo.caixaK", { cash: formatNumber(cash) })}</small>
      </h2>
      <div className="grid">
        {(Object.keys(F.STAFF_CATALOG) as F.StaffRole[]).map((r) => {
          const level = s.staff.find((a) => a.role === r)?.level ?? 0,
            cost = F.staffCostK(level + 1),
            top = level >= F.MAX_STAFF_LEVEL;
          return (
            <div className="vice" key={r}>
              <small>{t("demo.nivel", { label: td(F.STAFF_CATALOG[r].label), level })}</small>
              <strong>{F.STAFF_CATALOG[r].name}</strong>
              <p>{td(F.STAFF_CATALOG[r].effect)}</p>
              <button
                disabled={top || cash < cost}
                onClick={() => set(F.hireOrUpgradeStaff(s, r))}
              >
                {top ? t("demo.nivelMaximo") : cash < cost ? t("demo.faltamK", { cost: Math.ceil(cost - cash) }) : t("demo.porK", { value: (level ? t("demo.subirDeNivel") : t("demo.contratar")), cost })}
              </button>
            </div>
          );
        })}
      </div>
      <h2>{t("demo.exJogadoresNaComissao")}</h2>
      {(Object.keys(F.LEGACY_CATALOG) as LegacyRole[]).map((role) => {
        const info = F.LEGACY_CATALOG[role],
          hired = s.legacy.hired.find((m) => m.role === role);
        return (
          <div key={role}>
            <h3>{td(info.label)}</h3>
            <p>{td(info.effect)}</p>
            <div className="grid">
              {(hired
                ? [hired]
                : s.legacy.pool.filter((m) => m.role === role)
              ).map((m) => {
                const cost = F.legacyHireCostK(m);
                return (
                  <div className="vice legend" key={m.id}>
                    <small>{t("demo.exNivel", { nationality: m.nationality, formerClub: m.formerClub, level: m.level, alumni: m.alumni && (" " + t("demo.prataDaCasa")) })}</small>
                    <strong>{m.nick}</strong>
                    <p>{t("demo.kPorMes", { salaryK: m.salaryK })}</p>
                    {hired ? (
                      <button
                        onClick={() => set(F.dismissLegacyStaff(s, m.id))}
                      >{t("demo.encerrarContrato")}</button>
                    ) : (
                      <button
                        disabled={cash < cost}
                        onClick={() => set(F.hireLegacyStaff(s, m.id))}
                      >
                        {cash < cost ? t("demo.faltamK", { cost: Math.ceil(cost - cash) }) : t("demo.contratarPorK", { cost })}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
