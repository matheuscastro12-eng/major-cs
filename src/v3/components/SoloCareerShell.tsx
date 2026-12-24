import { useState } from "react";
import type { VetoSides } from "../engine/mapVeto";
import WatchChoice from "./WatchChoice";
import { useI18n, td, tk, formatCurrency, formatDecimal, formatNumber, formatPercent } from "../i18n";
import * as S from "../engine/solo/soloCareer";
import { PLAYER_ROLES } from "../data/realTeams";
import { BackstageButton } from "./BackstageOverlays";
import HltvPortalPanel from "./HltvPortalPanel";
import { go } from "./motion/screen";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import Fill from "./motion/Fill";
import { soloWorld } from "./portal/worlds";
import { mapName } from "./career/fmWeek";
import HouseVeto from "./HouseVeto";
import { dropVeto, readVeto } from "./houseVetoStore";
import SoloReceipts, { SoloAnswer, SoloEffects, SoloMatchReceipt } from "./solo/SoloReceipts";
import { byText, formName, gaugeName, oddsText, perkEffects, roleText, salaryText, skillName } from "./solo/soloText";
import { Bar, ShellHead, Tabs } from "./ui";
type Panel = {
  s: S.SoloCareerState;
  set: (s: S.SoloCareerState) => void;
};
const STATUS: Record<S.SoloSquadStatus, string> = {
  SEM_CLUBE: tk("solo.semClube"),
  ACADEMIA: tk("roster.academia"),
  RESERVA: tk("solo.reserva"),
  TITULAR: tk("solo.titular"),
  ESTRELA: tk("solo.estrela"),
};
const SCOUT: Record<S.ScoutRadarEntry["status"], string> = {
  OBSERVANDO: tk("solo.observando"),
  INTERESSADO: tk("solo.interessado"),
  PRONTO: tk("solo.prontoParaPropor"),
  PROPOSTA: tk("solo.propostaNaMesa"),
};
const ANSWER = {
  ACEITAR: tk("solo.aceitar"),
  NEGOCIAR: tk("solo.negociar"),
  RECUSAR: tk("solo.recusar"),
} as const;
export default function Solo({
  s,
  set,
  nick,
  tab,
  sub,
}: {
  s: S.SoloCareerState | null;
  set: (s: S.SoloCareerState) => void;
  nick: string;
  tab: string;
  /** Seção do portal: #solo/hltv/<sub>. */
  sub: string;
}) {
  const { t } = useI18n();
  if (!s)
    return (
      <main className="enroll" data-screen-in>
        <div className="banner soloArt">
          <small>{t("solo.carreiraSolo")}</small>
          <h1>{t("solo.rumoAoEstrelato")}</h1>
        </div>
        <form
          className="grid"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Object.fromEntries(new FormData(e.currentTarget));
            if (String(v.nick).trim())
              set(
                S.createSoloCareer({
                  nick: String(v.nick),
                  age: +v.age,
                  nationality: String(v.country),
                  city: String(v.city),
                  archetype: v.arch as S.SoloArchetype,
                  role: v.role as S.SoloPlayer["role"],
                  startPath: "ACADEMIA",
                }),
              );
          }}
        >
          <NickField nick={nick} />
          <label>{t("solo.idade")}{" "}<input
              name="age"
              type="number"
              required
              min="16"
              max="19"
              defaultValue={17}
            />
          </label>
          <label>{t("solo.pais")}{" "}<input
              name="country"
              required
              pattern="[a-zA-Z]{2}"
              defaultValue="BR"
            />
          </label>
          <label>{t("profile.cidade")}{" "}<input name="city" required defaultValue="São Paulo" />
          </label>
          <label>{t("solo.funcao")}{" "}<select name="role">
              {PLAYER_ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>{t("solo.arquetipo")}{" "}<select name="arch">
              {Object.entries(S.SOLO_ARCHETYPES).map(([k, a]) => (
                <option key={k} value={k}>
                  {td(a.label)}
                </option>
              ))}
            </select>
          </label>
          <button className="action">{t("solo.entrarNaAcademia")}</button>
        </form>
      </main>
    );
  const world = soloWorld(s, set),
    c = S.getSoloClub(s);
  return (
    <main className="soloShell" data-shell-in>
      <ShellHead
        mark={c ? <Logo id={c.id} /> : s.player.nationality}
        label={`${c?.name ?? t("solo.mix")} · ${td(STATUS[S.getSoloSquadStatus(s)])}`}
        title={s.player.nick}
        stats={[
          [t("app.temporada"), s.season],
          [t("solo.semana"), s.week],
          ["OVR", S.getSoloOverall(s.player)],
        ]}
      >
        {world.life && <BackstageButton life={world.life} />}
      </ShellHead>
      <Tabs
        label={t("solo.carreiraSolo")}
        base="#solo/"
        value={tab}
        items={[
          { id: "hub", label: t("solo.semana"), badge: s.pendingEvent ? 1 : 0 },
          { id: "radar", label: t("solo.radarDeOlheiros"), badge: s.offers.length },
          { id: "jornada", label: t("solo.jornada") },
          { id: "evolucao", label: t("solo.habilidadesEPremios") },
          {
            id: "hltv",
            label: "HLTV",
            badge: s.hltv.interviews.filter((i) => i.status === "ABERTA")
              .length,
          },
        ]}
      />
      <div data-screen-in>
        {tab === "radar" ? (
          <Radar s={s} set={set} />
        ) : tab === "jornada" ? (
          <Journey s={s} />
        ) : tab === "evolucao" ? (
          <Growth s={s} set={set} />
        ) : tab === "hltv" ? (
          <HltvPortalPanel world={world} base="#solo/hltv/" section={sub} />
        ) : (
          <Week s={s} set={set} />
        )}
      </div>
    </main>
  );
}
/** O nick tem limite: a conta aparece ao lado enquanto a pessoa digita. Só espaços conta como campo vazio, com o mesmo aviso. */
function NickField({ nick }: { nick: string }) {
  const { t } = useI18n();
  const [typed, type] = useState(nick.trimStart().slice(0, S.SOLO_NICK_MAX));
  return (
    <label>
      <span className="nick-row">
        {t("profile.nick")}{" "}
        <small id="nick-count" aria-hidden="true" data-full={typed.length >= S.SOLO_NICK_MAX || undefined}>{typed.length}/{S.SOLO_NICK_MAX}</small>
      </span>
      <input required name="nick" maxLength={S.SOLO_NICK_MAX} aria-describedby="nick-count" value={typed} onChange={(e) => type(e.target.value.trimStart())} />
    </label>
  );
}
function Week({ s, set }: Panel) {
  const { t } = useI18n();
  const [veto, openVeto] = useState<VetoSides | null>(null);
  const p = s.player,
    c = S.getSoloClub(s),
    event = s.pendingEvent,
    fixture = S.getSoloFixture(s),
    goal = S.getSoloNextGoal(s),
    played = S.hasPlayedSoloWeek(s),
    crowd = fixture && S.getSoloMatchPickem(s, fixture),
    full = s.weekActions.length >= S.ACTIONS_PER_WEEK,
    interview = s.hltv.interviews.find((i) => i.status === "ABERTA"),
    receipts = s.receipts ?? [],
    // O jogo fica em destaque até a próxima partida: depois de avançar, o que passou ainda conta.
    lastMatch = receipts.find((r) => r.kind === "PARTIDA" && r.matchId === s.history[0]?.id && S.soloAbsWeek(s) - S.soloAbsWeek(r) <= 1),
    form = S.getSoloForm(s),
    trust = S.getSoloTrustGoal(s),
    // O veto vale para jogar e para simular: quem decidiu o mapa e avançou joga nele.
    vetoId = `solo-${s.seed}-${S.soloAbsWeek(s)}`,
    kept = readVeto(vetoId),
    simMap = S.getSoloSimMap(s, kept);
  return (
    <>
      {veto && (
        <HouseVeto
          {...veto}
          id={vetoId}
          close={() => openVeto(null)}
          onReady={(mapId) => go("#solo/partida", () => set({ ...s, liveMatch: S.createSoloMatch(s, mapId) }))}
        />
      )}
      <div className="banner soloArt matchDay">
        <small>
          {fixture ? (fixture.stageLabel.toLowerCase() === fixture.tournamentName.toLowerCase()
            ? [fixture.tournamentName]
            : [fixture.tournamentName, fixture.stageLabel]
          ).map((x) => td(x)).join(" / ") : t("hub.semanaSemPartida")}
        </small>
        <h1>
          {p.nick} <em>{t("solo.ovr", { soloOverall: S.getSoloOverall(p) })}</em>
        </h1>
        <p>
          {fixture ? played ? t("solo.partidaDaSemanaJaJogada") : t("solo.contra", { opponentName: td(fixture.opponentName), value: crowd ? t("solo.publicoEmVoce", { userPct: crowd.userPct }) : "" }) : t("solo.useAsDuasAcoesDaRotina")}
        </p>
        {fixture && !played && <WatchChoice />}
        <div className="flex">
          <button
            className="action"
            disabled={played || !fixture}
            onClick={() => {
              if (s.liveMatch) go("#solo/partida");
              else openVeto(S.getSoloVetoSides(s));
            }}
          >
            {s.liveMatch ? t("career.retomarPartida") : t("landing.jogar")}
          </button>
          <button
            disabled={!!s.liveMatch}
            onClick={() => {
              set(S.advanceSoloWeek(s, kept));
              dropVeto(vetoId);
            }}
          >
            {s.liveMatch ? t("solo.termineAPartidaParaAvancar") : simMap ? t("solo.avancarSemanaSimulaAPartida", { map: mapName(simMap) }) : t("solo.avancarSemana")}
          </button>
        </div>
      </div>
      {lastMatch && <SoloMatchReceipt key={lastMatch.n} s={s} r={lastMatch} />}
      {goal && (
        <section className="mine nextGoal">
          <small>{t("solo.proximoDegrauXp", { xp: goal.xp })}</small>
          <h2>
            {td(goal.label)} <a href="#solo/jornada">{t("solo.verJornada")}</a>
          </h2>
          <p>{td(goal.hint)}</p>
        </section>
      )}
      <div className="split">
        <section className="athlete">
          <h2>{t("solo.anos", { role: p.role, age: p.age })}</h2>
          <div className="flex playerHead">
            <Portrait
              size="lg"
              nick={p.nick}
              displayClubId={c?.id ?? ""}
              showOrgBadge={!!c}
            />
            <div>
              {S.getSoloAttributes(p).map((v, i) => (
                <div key={i} className="row skill">
                  {skillName(i)} <b>{v}</b>
                  {v < 99 && <Fill value={p.progress[i]} max={1} label={t("solo.skill.next", { name: skillName(i), value: v + 1, pct: formatPercent(p.progress[i]) })} />}
                </div>
              ))}
            </div>
          </div>
          <small className="bar-note">{t("solo.skill.legend")}</small>
          <Bar
            label={t("solo.confiancaDoCoach")}
            value={s.coachTrust}
            tone={s.coachTrust < 35 ? "bad" : undefined}
          />
          {trust && <small className="bar-note">{t(`solo.trust.${trust.kind}`, { pct: formatPercent(trust.pct / 100) })}</small>}
          <Bar label={t("career.quimica")} value={s.chemistry} />
          <Bar label={t("solo.hype")} value={s.mediaHype} />
          <Bar
            label={t("career.moral")}
            value={p.morale}
            tone={p.morale < 40 ? "bad" : undefined}
          />
          <Bar
            label={t("roster.fadiga")}
            value={p.fatigue}
            tone={p.fatigue > 65 ? "bad" : undefined}
          />
          <div className="solo-form">
            <b>{formatDecimal(form.total, 1)}</b>
            <span>{t("solo.form.title")}</span>
            <span className="fm-effects">
              {form.parts.filter((x) => Math.abs(x.value) >= 0.05).map(({ key, value }) => (
                <span key={key} data-tone={key === "OVR" ? undefined : value > 0 ? "up" : "down"}>
                  {formName(key)} {key === "OVR" ? value : (value > 0 ? "+" : "−") + formatDecimal(Math.abs(value), 1)}
                </span>
              ))}
            </span>
          </div>
          <p>{t("solo.seguidores", { followers: formatNumber(s.followers), wealth: formatCurrency(s.wealth), contract: s.contract && (" " + t("solo.contratoDeKPorMeses", { salaryK: salaryText(s.contract.salaryK), monthsLeft: s.contract.monthsLeft })) })}</p>
        </section>
        <div>
          <section className="routine">
            <h2>{t("solo.rotina")}{" "}<small>{t("solo.deAcoes", { count: s.weekActions.length, actionsPerWeek: S.ACTIONS_PER_WEEK })}</small>
            </h2>
            {p.fatigue >= S.SOLO_TIRED_AT && (
              <p className="solo-warn">{t("solo.tired", { fatigue: formatPercent(p.fatigue / 100), pct: formatPercent(S.SOLO_TIRED_YIELD), limit: formatPercent(S.SOLO_TIRED_AT / 100) })}</p>
            )}
            <div className="choices">
              {(Object.keys(S.SOLO_ACTIONS) as S.SoloAction[]).map((a) => (
                <button
                  key={a}
                  className={s.weekActions.includes(a) ? "on" : ""}
                  disabled={full || !!s.liveMatch}
                  onClick={() => set(S.chooseSoloAction(s, a))}
                >
                  {td(S.SOLO_ACTIONS[a].label)}
                  <small>{td(S.SOLO_ACTIONS[a].description)}</small>
                  <Session s={s} action={a} />
                </button>
              ))}
            </div>
            {full && <p>{t("solo.rotinaFechadaJogueOuAvanceA")}</p>}
          </section>
          {event && (
            <section className="mine">
              <h2>{td(event.title)}</h2>
              <p>{td(event.body)}</p>
              <div className="choices">
                {event.choices.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => set(S.answerSoloEvent(s, a.id))}
                  >
                    {td(a.label)}
                    <SoloEffects rows={S.previewSoloEvent(s, a.id)} />
                  </button>
                ))}
              </div>
            </section>
          )}
          <SoloReceipts s={s} list={receipts.filter((r) => r !== lastMatch)} empty={t("solo.rc.empty")} />
          {interview && (
            <section>
              <small>
                {td(interview.outlet)} / {interview.reporter}
              </small>
              <h2>{td(interview.question)}</h2>
              <a href="#solo/hltv/entrevistas">{t("solo.responder")}</a>
            </section>
          )}
          <section>
            <h2>{t("solo.ultimasPartidas")}</h2>
            {!s.history.length && <p>{t("solo.nenhumaAinda")}</p>}
            {s.history.slice(0, 5).map((h) => (
              <div className="row line" key={h.id}>
                <span>
                  <span className={h.result}>{td(h.result)}</span>{" "}
                  {td(h.fixture.opponentName)}
                </span>
                <b>
                  {h.scoreUser} × {h.scoreOpponent} / {formatDecimal(h.rating, 2)}
                </b>
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
/** O que a sessão mexe agora e quantas faltam para a habilidade principal virar ponto. */
function Session({ s, action }: { s: S.SoloCareerState; action: S.SoloAction }) {
  const { t } = useI18n();
  const rows = S.previewSoloAction(s, action),
    [main] = rows,
    done = (s.receipts ?? []).filter((r) => r.action === action && S.soloAbsWeek(r) === S.soloAbsWeek(s));
  // Quem clicou lê a resposta no próprio botão. Duas sessões iguais entram somadas.
  if (done.length) return (
    <>
      <em data-done>{t("solo.session.done")}</em>
      <SoloEffects rows={S.mergeRows(done)} />
      {rows.length > 0 && <em>{t("solo.session.again", { effects: rows.map((r) => `${gaugeName(r)} ${byText(r)}`).join(" · ") })}</em>}
    </>
  );
  if (!rows.length) return null;
  const by = main.gauge === "ATRIBUTO" ? main.to - main.from! : 0,
    point = Math.floor(main.from ?? 0) + 1,
    left = by && Math.ceil((point - main.from!) / by);
  return (
    <>
      <SoloEffects rows={rows} />
      {action === "ESTUDO_DEMO" && <em>{t("solo.session.study", { value: formatDecimal(1.5, 1) })}</em>}
      {left > 0 && <em>{t(left === 1 ? "solo.session.now" : "solo.session.left", { name: skillName(main.at!), value: point, n: left })}</em>}
    </>
  );
}
const HAGGLED: S.SoloReceipt["kind"][] = ["NEGOCIOU_MELHOR", "NEGOCIOU_IGUAL"],
  CLOSED: S.SoloReceipt["kind"][] = ["NEGOCIOU_PERDEU", "RECUSOU", "ASSINOU", "RENOVOU"];
/** As três saídas de pedir mais, com a chance que o motor usa. */
function OfferOdds({ s, offer }: { s: S.SoloCareerState; offer: S.SoloOffer }) {
  const { t } = useI18n();
  const deal = S.getSoloNegotiation(s, offer),
    outcomes = [
      ["better", t("solo.odds.better", { salary: salaryText(deal.salaryK), bonus: formatCurrency(deal.signingBonus), role: roleText(deal.rolePromise) })],
      ["same", t("solo.odds.same")],
      ["lose", t("solo.odds.lose")],
    ] as const;
  return (
    <div className="offer-odds">
      <h3>{t("solo.odds.title")}</h3>
      <div aria-hidden="true">
        {outcomes.map(([key]) => <i key={key} data-odds={key} style={{ flexGrow: deal[key] }} />)}
      </div>
      <ul>
        {outcomes.map(([key, text]) => (
          <li key={key} data-odds={key}>
            <b>{oddsText(deal[key])}</b> {text}
          </li>
        ))}
      </ul>
      <p>{t("solo.odds.why", { hype: deal.because.hype, rating: formatDecimal(deal.because.rating, 2), rivals: deal.because.rivals })}</p>
    </div>
  );
}
function Radar({ s, set }: Panel) {
  const { t } = useI18n();
  const radar = S.getScoutRadar(s),
    talks = (s.receipts ?? []).filter((r) => HAGGLED.includes(r.kind) || CLOSED.includes(r.kind)),
    // A proposta que sai da mesa deixa a resposta no lugar dela: nada some nem sobe embaixo do cursor.
    [atOpen] = useState(s.offers),
    cards = [...atOpen, ...s.offers.filter((o) => !atOpen.some((x) => x.id === o.id))].flatMap((old) => {
      const offer = s.offers.find((o) => o.id === old.id),
        answer = talks.find((r) => r.name === old.clubName && (offer ? offer.negotiated && HAGGLED.includes(r.kind) : CLOSED.includes(r.kind) && S.soloAbsWeek(r) === S.soloAbsWeek(s)));
      return offer || answer ? [{ o: offer ?? old, open: !!offer, answer }] : [];
    });
  return (
    <>
      <h1>{t("solo.radarDeOlheiros")}</h1>
      <p>
        <span className="tag">{t("solo.reputacao", { soloReputation: Math.round(S.getSoloReputation(s)) })}</span>{" "}{t("solo.com100DeInteresseENada")}</p>
      {s.offers.length > 1 && <p>{t("solo.offer.dropsOthers")}</p>}
      {cards.map(({ o, open, answer }) => !open ? (
        <section className="mine" key={o.id}>
          <h2>
            <span>
              <Logo id={o.clubId} /> {o.clubName}
            </span>
          </h2>
          <SoloAnswer s={s} r={answer!} lead />
        </section>
      ) : (
        <section className="mine" key={o.id}>
          <small>{t(o.expiresAbsWeek > S.soloAbsWeek(s) ? "solo.tierRespondeEmAteSem" : "solo.tierUltimaSemana", { value: o.kind === "RENOVACAO" ? t("solo.renovacao") : t("solo.proposta"), tier: o.tier, region: o.region, value2: o.expiresAbsWeek - S.soloAbsWeek(s) })}</small>
          <h2>
            <span>
              <Logo id={o.clubId} /> {o.clubName}
            </span>
            <small>{t("solo.kMesMeses", { salaryK: salaryText(o.salaryK), monthsLeft: o.monthsLeft, rolePromise: roleText(o.rolePromise) })}</small>
          </h2>
          <p>
            {td(S.soloOfferPitch(o))}
            {o.signingBonus > 0 && (" " + t("solo.luvasDe", { signingBonus: formatCurrency(o.signingBonus) }))}
          </p>
          {!s.liveMatch && (
            <p>
              {t("solo.offer.onSign")} <SoloEffects rows={S.previewSoloSigning(s, o.id)} />
            </p>
          )}
          {s.majorSpot && o.clubId !== s.contract?.clubId && <p className="solo-warn">{t("solo.offer.losesMajor")}</p>}
          {answer ? <SoloAnswer s={s} r={answer} /> : !s.liveMatch && !o.negotiated && <OfferOdds s={s} offer={o} />}
          <div className="flex">
            {(["ACEITAR", "NEGOCIAR", "RECUSAR"] as const).map((k) => (
              <button
                key={k}
                className={k === "ACEITAR" ? "action" : ""}
                disabled={!!s.liveMatch || (k === "NEGOCIAR" && o.negotiated)}
                onClick={() => set(S.respondSoloOffer(s, o.id, k))}
              >
                {k === "NEGOCIAR" && o.negotiated ? t("solo.jaNegociada") : td(ANSWER[k])}
              </button>
            ))}
          </div>
          {s.liveMatch && <p>{t("solo.termineAPartidaAbertaParaResponder")}</p>}
        </section>
      ))}
      <SoloReceipts s={s} list={talks.filter((r) => !cards.some((c) => c.answer === r))} />
      <div className="grid scouting">
        {radar.map((r) => (
          <section
            key={r.clubId}
            className={r.status === "PRONTO" ? "mine" : ""}
          >
            <small>{t("solo.vrsTier", { vrsRank: r.vrsRank, tier: r.tier, region: r.region })}</small>
            <h2>
              <span>
                <Logo id={r.clubId} /> {r.clubName}
              </span>
            </h2>
            <Bar
              label={td(SCOUT[r.status])}
              value={r.interestPct}
              tone={r.interestPct >= 100 ? "good" : undefined}
            />
            <ul className="checks">
              {r.requirements.map((q) => (
                <li key={q.id} className={q.done ? "done" : ""}>
                  {td(q.label)}
                </li>
              ))}
            </ul>
            <p>
              {r.missing ? t("solo.falta", { missing: td(r.missing) }) : r.status === "PROPOSTA" ? t("solo.respondaAcima") : t("solo.tudoCertoSoFaltaAProposta")}
            </p>
          </section>
        ))}
      </div>
    </>
  );
}
function Journey({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const goal = S.getSoloNextGoal(s),
    done = (step: S.SoloLadderStep) =>
      s.milestones.includes(step.id) || step.done(s),
    count = S.SOLO_LADDER.filter(done).length;
  return (
    <>
      <h1>{t("solo.doMixAoTopoDoMundo")}</h1>
      <Bar
        label={t("solo.degrausDaJornada")}
        value={count}
        max={S.SOLO_LADDER.length}
        text={`${count}/${S.SOLO_LADDER.length}`}
      />
      <ol className="ladder tall">
        {S.SOLO_LADDER.map((step) => (
          <li
            key={step.id}
            className={done(step) ? "done" : step.id === goal?.id ? "now" : ""}
          >
            <b>{td(step.label)}</b>
            <p>{t("solo.xp", { value: done(step) ? t("solo.feito") : td(step.hint), xp: step.xp })}</p>
          </li>
        ))}
      </ol>
      <section>
        <h2>{t("solo.oRivalDaSuaGeracao")}</h2>
        <div className="flex playerHead">
          <Portrait
            nick={s.nemesis.nick}
            displayClubId={s.nemesis.clubId ?? ""}
            showOrgBadge={!!s.nemesis.clubId}
          />
          <div>
            <strong>{s.nemesis.nick}</strong>
            <p>{t("solo.ovrContraOsSeusSobeJunto", { overall: s.nemesis.overall, soloOverall: S.getSoloOverall(s.player) })}</p>
          </div>
        </div>
      </section>
    </>
  );
}
function Growth({ s, set }: Panel) {
  const { t } = useI18n();
  const p = s.player,
    race = S.computeHltvRace(s),
    xp = S.getSoloAvailableXp(s);
  return (
    <>
      <SoloReceipts s={s} list={(s.receipts ?? []).filter((r) => r.kind === "PERK")} />
      <h2>{t("solo.habilidades")}{" "}<small>{t("solo.xpParaGastar", { soloAvailableXp: formatNumber(xp) })}</small>
      </h2>
      <div className="grid">
        {S.SOLO_PERKS.map((a) => {
          const owned = p.perks.includes(a.id),
            before =
              a.requires && S.SOLO_PERKS.find((b) => b.id === a.requires);
          return (
            <button
              key={a.id}
              className={"perk " + (owned ? "on" : "")}
              disabled={!S.canUnlockSoloPerk(s, a.id)}
              onClick={() => set(S.unlockSoloPerk(s, a.id))}
            >
              <strong>{td(a.name)}</strong>
              {td(a.description)}
              <span className="fm-effects">
                {perkEffects(a).map((text) => <span key={text}>{text}</span>)}
                {!owned && S.soloPerkOverall(s, a.id) > 0 && <span data-tone="up">OVR +{S.soloPerkOverall(s, a.id)}</span>}
              </span>
              <small>
                {owned ? t("solo.ativa") : before && !p.perks.includes(before.id) ? t("solo.precisaDe", { name: td(before.name) })
                  : xp < a.cost ? t("solo.perk.missing", { cost: formatNumber(a.cost), missing: formatNumber(a.cost - xp) }) : formatNumber(a.cost) + " XP"}
              </small>
            </button>
          );
        })}
      </div>
      <div className="split">
        {[race.top20, S.computeMajorMvpRace(s)].map((rows, i) => (
          <section key={i} className="ranked">
            <h2>{i ? t("solo.mvpDoMajor") : t("solo.hltvTop20")}</h2>
            {!i && <p>{t(race.basis === "CARREIRA" ? "hltv.aTemporadaAindaTemPoucosMapas" : "solo.ordemDoTop20")}</p>}
            {!i && !race.eligible && (
              <p>{t("solo.voceEntraNaContaQuandoJogar")}</p>
            )}
            {!i && race.eligible && race.gapToTop20 > 0 && (
              <p>{t("solo.faltamPontosParaO20Lugar", { gapToTop20: formatDecimal(race.gapToTop20, 1) })}</p>
            )}
            {!rows.length && <p>{t("solo.aguardandoOPrimeiroMajorDaTemporada")}</p>}
            <ol>
              {rows.map((r) => (
                <li key={r.playerId} className={r.isUser ? "mine" : ""}>
                  <b>#{r.rank}</b>
                  <Portrait
                    size="sm"
                    nick={r.nick}
                    displayClubId={r.clubId ?? ""}
                  />
                  <span className="who">
                    <b>{r.nick}</b>
                  </span>
                  <b>{formatDecimal(r.rating, 2)}</b>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <section>
        <h2>{t("solo.estante")}</h2>
        {!s.awards.length && <p>{t("solo.nenhumPremioAinda")}</p>}
        {s.awards.map((a, i) => (
          <p key={i}>
            <b className="orange">{td(a.label)}</b>{" "}{t("solo.sSemana", { season: a.season, week: a.week })}</p>
        ))}
      </section>
    </>
  );
}
