import { Logo } from "../PlayerJerseyPortrait";
import * as F from "../../engine/career/fmCareer";
import { ACTIVE_DUTY_MAPS, MAP_IDS } from "../../data/maps";
import type { HiddenVice, LegacyRole } from "../../engine/career/types";
import { Bar } from "../ui";
type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };
const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
const signed = (n: number) => (n > 0 ? "+" : "") + n;

export default function DemoRoomPanel({ s, set }: Props) {
  const rival = F.getNextFmOpponent(s),
    left = F.demoSessionsLeft(s),
    review = s.demoReview ?? F.openDemoReview(s).demoReview,
    known = F.getRevealedVices(s, "ADVERSARIO"),
    total = rival ? F.getHiddenVices(rival, s.season).length : 0,
    active = rival && F.getActiveCounter(s, rival.id, s.selectedMapId);
  return (
    <>
      <h1>Sala de demo</h1>
      <p>
        {left
          ? `${left} ${left > 1 ? "sessões" : "sessão"} de análise nesta semana.`
          : "As sessões desta semana acabaram. Voltam na próxima."}
      </p>
      <section className="demoFocus">
        <small className="tag">Anti-strat</small>
        <h2>
          {rival && <Logo id={rival.id} clubs={s.clubs} />}
          {rival ? "Vícios de " + rival.name : "Vícios do adversário"}{" "}
          <small>
            {known.length}/{total} descobertos
          </small>
        </h2>
        {rival ? (
          <>
            <button
              className="action"
              disabled={!left || known.length >= total}
              onClick={() => set(F.analyzeDemo(s, "ADVERSARIO"))}
            >
              {known.length >= total
                ? "Demo esgotada"
                : left
                  ? "Assistir demo de " + rival.tag
                  : "Sem sessões"}
            </button>
            {active && (
              <p className="good">
                Contra-tática pronta para {mapName(s.selectedMapId)}: +
                {active.bonusPct}% por round.
              </p>
            )}
            {s.demoRoom.activeCounterId && !active && (
              <p className="bad">
                A contra-tática ensaiada vale em outro mapa. Em{" "}
                {mapName(s.selectedMapId)} ela não entra.
              </p>
            )}
            <div className="grid">
              {known.map((v) => (
                <Vice key={v.id} v={v}>
                  <b className="orange">
                    {v.counterLabel}: +{F.counterBonusPct(s, v)}% por round
                  </b>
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
                    {s.demoRoom.activeCounterId === v.id
                      ? "Ensaiada, desfazer"
                      : "Ensaiar contra-tática"}
                  </button>
                </Vice>
              ))}
            </div>
          </>
        ) : (
          <p>Sem partida nesta semana. Aproveite para olhar a própria demo.</p>
        )}
      </section>
      {rival && review && (
        <section>
          <h2>
            Mapa de calor <small>Confiança de {review.confidencePct}%</small>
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
              aria-label="Radar com as posições do adversário"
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
                    label={`Ataque ${z === "MID" ? "pelo meio" : z}`}
                    value={review.attackRates[z]}
                  />
                  <Bar
                    label={`Defesa ${z === "MID" ? "no meio" : z}`}
                    value={review.defenseRates[z]}
                  />
                </div>
              ))}
              <p>
                Força compra em {review.forceBuyPct}% dos ecos. Rush em eco:{" "}
                {review.ecoRushPct}%.
              </p>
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
                    {a.label} +{a.bonusPct}%<small>{a.description}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
      <OwnVices s={s} set={set} left={left} />
      <Patch s={s} />
      <Comms s={s} set={set} />
      <Staff s={s} set={set} />
    </>
  );
}
function Vice({ v, children }: { v: HiddenVice; children: React.ReactNode }) {
  return (
    <div className="vice">
      <small>{v.mapId ? mapName(v.mapId) : "Qualquer mapa"}</small>
      <strong>{v.title}</strong>
      <p>{v.tell}</p>
      {children}
    </div>
  );
}
function OwnVices({ s, set, left }: Props & { left: number }) {
  const mine = F.getRevealedVices(s, "PROPRIO"),
    total = F.getHiddenVices(F.getUserClub(s), s.season).length;
  return (
    <section>
      <h2>
        Os nossos vícios{" "}
        <small>
          {mine.length}/{total} descobertos
        </small>
      </h2>
      <button
        disabled={!left || mine.length >= total}
        onClick={() => set(F.analyzeDemo(s, "PROPRIO"))}
      >
        {mine.length >= total
          ? "Nada mais a descobrir"
          : left
            ? "Assistir a nossa demo"
            : "Sem sessões"}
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
                {fixed
                  ? "Corrigido"
                  : left
                    ? "Corrigir (usa 1 sessão)"
                    : "Corrigir na próxima semana"}
              </button>
            </Vice>
          );
        })}
      </div>
    </section>
  );
}
function Patch({ s }: { s: F.FmCareerState }) {
  const patch = s.meta.current,
    weapons = Object.entries(patch.weapons).sort((a, b) => b[1] - a[1]);
  return (
    <section>
      <small className="tag">Meta</small>
      <h2>
        Patch {patch.version}: {patch.title}{" "}
        <small>desde a semana {patch.week}</small>
      </h2>
      {patch.notes.map((n) => (
        <p key={n}>{n}</p>
      ))}
      <div className="split">
        <div>
          <h3>Armas</h3>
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
          <h3>Funções</h3>
          {F.rankMetaRoles(patch).map((r) => (
            <div className="row line" key={r.role}>
              <span>{r.role}</span>
              <b className={r.delta > 0 ? "good" : r.delta < 0 ? "bad" : ""}>
                {r.delta ? signed(r.delta) : "sem mudança"}
              </b>
            </div>
          ))}
          <p>
            O seu quinteto ganha{" "}
            {F.clubMetaEdge(F.getUserClub(s), patch).toFixed(1)} de força neste
            patch.
          </p>
        </div>
      </div>
    </section>
  );
}
function Comms({ s, set }: Props) {
  return (
    <section>
      <small className="tag">Comms</small>
      <h2>Comms vazadas</h2>
      {!s.comms.length && (
        <p>Nenhum áudio vazou. Às vezes acontece depois de uma partida.</p>
      )}
      {s.comms.slice(0, 4).map((c) => {
        const answer = c.choices.find((a) => a.id === c.answeredId);
        return (
          <div className="leak" key={c.id}>
            <small>
              Semana {c.week} / {c.tone === "TENSAO" ? "Tensão" : "Liderança"}
            </small>
            <strong>{c.title}</strong>
            {c.lines.map((l, i) => (
              <p key={i}>
                <b>{l.speaker}:</b> {l.text}
              </p>
            ))}
            {c.status === "ABERTA" ? (
              <div className="choices">
                {c.choices.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => set(F.answerLeakedComms(s, c.id, a.id))}
                  >
                    {a.label}
                    <small>
                      Moral {signed(a.morale)} / Química {signed(a.chemistry)} /
                      Diretoria {signed(a.board)}
                    </small>
                  </button>
                ))}
              </div>
            ) : (
              <p className="orange">
                {answer?.outcome ?? "Você não respondeu a tempo."}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
function Staff({ s, set }: Props) {
  const cash = F.getUserClub(s).balanceK;
  return (
    <section>
      <small className="tag">Staff</small>
      <h2>
        Comissão técnica <small>Caixa ${cash.toLocaleString("pt-BR")}k</small>
      </h2>
      <div className="grid">
        {(Object.keys(F.STAFF_CATALOG) as F.StaffRole[]).map((r) => {
          const level = s.staff.find((a) => a.role === r)?.level ?? 0,
            cost = F.staffCostK(level + 1),
            top = level >= F.MAX_STAFF_LEVEL;
          return (
            <div className="vice" key={r}>
              <small>
                {F.STAFF_CATALOG[r].label} / nível {level}
              </small>
              <strong>{F.STAFF_CATALOG[r].name}</strong>
              <p>{F.STAFF_CATALOG[r].effect}</p>
              <button
                disabled={top || cash < cost}
                onClick={() => set(F.hireOrUpgradeStaff(s, r))}
              >
                {top
                  ? "Nível máximo"
                  : cash < cost
                    ? `Faltam $${Math.ceil(cost - cash)}k`
                    : (level ? "Subir de nível" : "Contratar") +
                      ` por $${cost}k`}
              </button>
            </div>
          );
        })}
      </div>
      <h2>Ex-jogadores na comissão</h2>
      {(Object.keys(F.LEGACY_CATALOG) as LegacyRole[]).map((role) => {
        const info = F.LEGACY_CATALOG[role],
          hired = s.legacy.hired.find((m) => m.role === role);
        return (
          <div key={role}>
            <h3>{info.label}</h3>
            <p>{info.effect}</p>
            <div className="grid">
              {(hired
                ? [hired]
                : s.legacy.pool.filter((m) => m.role === role)
              ).map((m) => {
                const cost = F.legacyHireCostK(m);
                return (
                  <div className="vice legend" key={m.id}>
                    <small>
                      {m.nationality} / ex-{m.formerClub} / nível {m.level}
                      {m.alumni && " / prata da casa"}
                    </small>
                    <strong>{m.nick}</strong>
                    <p>${m.salaryK}k por mês</p>
                    {hired ? (
                      <button
                        onClick={() => set(F.dismissLegacyStaff(s, m.id))}
                      >
                        Encerrar contrato
                      </button>
                    ) : (
                      <button
                        disabled={cash < cost}
                        onClick={() => set(F.hireLegacyStaff(s, m.id))}
                      >
                        {cash < cost
                          ? `Faltam $${Math.ceil(cost - cash)}k`
                          : `Contratar por $${cost}k`}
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
