import { useI18n, tk } from "../i18n";
import type { TranslationKey } from "../i18n";
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { BuyType, CoachChoice, CoachDecision, CoachDecisionKind, LiveMatchState, LiveUnit, WeaponId } from "../types";
import type { RealClub } from "../data/realTeams";
import { COACH_CHOICES, counterOf, rivalRead, tiltAfter } from "../engine/coach";
import type { CoachEffect } from "../engine/coach";
import { MAP_THEMES } from "../engine/render3d/mapThemes";
import { BUYS, CHOICE, MY_CALL, MY_HEAD, roundPts, signed, STYLE_LABEL } from "./coachText";
import { Icon } from "./CsIcons";
import { WeaponIcon } from "./GearIcons";
import Portrait from "./PlayerJerseyPortrait";

const ASK: Record<CoachDecisionKind, [title: TranslationKey, body: TranslationKey]> = {
  SEQUENCIA: [tk("coach.SEQUENCIA.title"), tk("coach.SEQUENCIA.body")],
  PISTOL_PERDIDO: [tk("coach.PISTOL_PERDIDO.title"), tk("coach.PISTOL_PERDIDO.body")],
  INTERVALO: [tk("coach.INTERVALO.title"), tk("coach.INTERVALO.body")],
  POINT_CONTRA: [tk("coach.POINT_CONTRA.title"), tk("coach.POINT_CONTRA.body")],
  POINT_NOSSO: [tk("coach.POINT_NOSSO.title"), tk("coach.POINT_NOSSO.body")],
  ESTRELA: [tk("coach.ESTRELA.title"), tk("coach.ESTRELA.body")],
  APOSTA: [tk("coach.APOSTA.title"), tk("coach.APOSTA.body")],
};

/** O que a escolha faz, em frases curtas tiradas da própria regra. */
function useEffects() {
  const { t } = useI18n();
  const buyLabel = (buy: BuyType) => t(BUYS.find(([b]) => b === buy)![1]);
  return (e: CoachEffect, m: LiveMatchState, nick: string, self: boolean): string[] => {
    const out: string[] = [];
    if (e.pp) out.push(e.rounds === 1 ? t("coach.fx.ppOne", { pp: roundPts(e.pp) }) : t("coach.fx.pp", { pp: roundPts(e.pp), rounds: e.rounds ?? 1 }));
    if (e.plan) out.push(e.plan === "LARGA" ? t("coach.fx.planDrop") : t("coach.fx.planAgain", { chance: Math.round((1 - (e.risk ?? 0)) * 100) }));
    else if (e.risk) out.push(t("coach.fx.risk", { risk: Math.round(e.risk * 100), pp: roundPts(e.backfire ?? 0) }));
    if (e.style) {
      const read = rivalRead(m),
        to = e.style !== "RESPOSTA" ? e.style : read && counterOf(read);
      out.push(to ? t("coach.fx.style", { style: t(STYLE_LABEL[to]) }) : t("coach.fx.answer"));
    }
    if (e.buy) out.push(t("coach.fx.buy", { buy: buyLabel(e.buy) }));
    if (e.tilt) out.push(t(e.tilt === "CALMA" ? "coach.fx.calm" : e.tilt === "FOCO" ? "coach.fx.focus" : "coach.fx.push"));
    if (e.star) out.push(self ? t(e.star === "CALMA" ? "solo.call.me.calm" : "solo.call.me.ease") : t(e.star === "CALMA" ? "coach.fx.starCalm" : "coach.fx.starEase", { nick }));
    if (e.morale) out.push(t("coach.fx.morale", { value: signed(e.morale) }));
    return out.length ? out : [t("coach.fx.none")];
  };
}

/** Compra típica de cada ordem, para a coluna da economia. */
const GUNS: Record<BuyType, WeaponId[]> = { FULL: ["AK-47", "AWP"], FORCE: ["Galil", "MP9"], HALF: ["MP9", "Desert Eagle"], ECO: ["Glock-18"] };
/** Altura de um ponto percentual e do humor cheio, em fração da área do gráfico. */
const PP_SPAN = 18;
const vars = (o: Record<string, number>) => o as CSSProperties;

/** O que a escolha vale, desenhado: os próximos rounds, o humor dos cinco antes e depois, ou a compra. */
function Effect({ e, team, starId, dips, solo }: { e: CoachEffect; team: LiveUnit[]; starId?: string; dips: boolean; solo: boolean }) {
  const { t } = useI18n();
  if (e.pp) {
    const n = e.rounds ?? 1;
    return (
      <span className="call-plot" data-dips={dips || undefined}>
        <span className="call-sum">{signed(e.pp)}<small>{"\u00a0"}{t("solo.pts.unit")}</small><span>{n > 1 ? t("coach.perRounds", { n }) : t("coach.nextRound")}</span></span>
        <span className="call-rounds">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} data-on={i < n || undefined} style={vars({ "--up": e.pp! / PP_SPAN, "--down": e.risk ? -(e.backfire ?? 0) / PP_SPAN : 0, "--n": i })} />
          ))}
        </span>
      </span>
    );
  }
  if (e.buy) return <span className="call-plot call-guns">{GUNS[e.buy].map((w) => <WeaponIcon key={w} weapon={w} />)}</span>;
  if (!e.tilt && !e.star && !e.morale) return <span className="call-plot call-guns"><Icon name={solo ? "Equipe" : "IGL"} size={64} /></span>;
  return (
    <span className="call-plot" data-dips>
      {!!e.morale && <span className="call-sum">{signed(e.morale)}<span>{t("coach.moraleWord")}</span></span>}
      <span className="call-moods">
        {team.map((u, i) => {
          const after = tiltAfter(u, e, starId);
          return (
            <span key={u.id} style={vars({ "--was": Math.abs(u.tilt) / 100, "--is": Math.abs(after) / 100, "--n": i })} data-was={u.tilt < 0 ? "low" : "high"} data-is={after < 0 ? "low" : "high"}>
              <small>{u.nick}</small>
            </span>
          );
        })}
      </span>
    </span>
  );
}

/** A partida para e o banco decide, com o time na frente. Sai do caminho com um toque: o assistente também sabe responder. */
export default function CoachDecisionScene({ m, decision, home, clubs, answer }: {
  m: LiveMatchState;
  decision: CoachDecision;
  /** Clube do usuário, para a camisa das fotos. */
  home: string;
  clubs?: RealClub[];
  answer: (choice: CoachChoice, assistant: boolean) => void;
}) {
  const { t } = useI18n();
  const effects = useEffects(),
    // Na carreira solo não há técnico na tela: o IGL é quem joga, e às vezes a cabeça quente é a dele.
    me = m.solo?.playerId,
    self = !!me && decision.unitId === me,
    [title, body] = self ? [tk("solo.call.me.title"), tk("solo.call.me.body")] : ASK[decision.kind],
    label = (id: CoachChoice) => t((self && MY_HEAD[id]) || (me && MY_CALL[id]) || CHOICE[id]),
    { options, assistant } = COACH_CHOICES[decision.kind],
    team = m.units.slice(0, 5),
    nick = team.find((u) => u.id === decision.unitId)?.nick ?? "",
    dips = options.some(([, e]) => e.risk),
    [mine, theirs] = m.userSide === "TR" ? [m.scoreTR, m.scoreCT] : [m.scoreCT, m.scoreTR];
  // O foco entra na cena, e não na primeira escolha: um Enter solto não decide nada.
  const scene = useRef<HTMLElement>(null);
  useEffect(() => scene.current?.focus({ preventScroll: true }), []);
  return (
    <section
      ref={scene}
      tabIndex={-1}
      className="call"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coach-ask"
      aria-describedby="coach-why"
      data-kind="coach"
      data-side={m.userSide}
      style={{ "--map": `#${MAP_THEMES[m.mapId].horizon.color.toString(16).padStart(6, "0")}` } as CSSProperties}
    >
      <div className="call-team" data-star={nick ? "" : undefined}>
        {team.map((u) => (
          <figure key={u.id} data-star={u.id === decision.unitId || undefined}>
            <Portrait nick={u.nick} playerId={u.id} displayClubId={home} clubs={clubs} size="lg" />
            <figcaption>
              <b>{u.nick}</b>
              <span>{u.kills}/{u.deaths}</span>
              <span data-mood={u.tilt <= -25 ? "low" : u.tilt >= 25 ? "high" : undefined}>{t(u.tilt <= -25 ? "coach.moodLow" : u.tilt >= 25 ? "coach.moodHigh" : "coach.moodEven")}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="call-head">
        <p className="call-where"><b>{t(me ? "solo.call.where" : "coach.decision")}</b><span>{t("live.round", { round: decision.round })}</span><span>{mine}–{theirs}</span></p>
        <h2 id="coach-ask">{t(title, { nick })}</h2>
        <p id="coach-why">{t(body, { nick })}</p>
      </div>
      <div className="call-options">
        {options.map(([id, e], i) => (
          <button key={id} style={{ "--i": i } as CSSProperties} onClick={() => answer(id, false)}>
            <span className="call-bar" aria-hidden="true"><Effect e={e} team={team} starId={decision.unitId} dips={dips} solo={!!me} /></span>
            <span className="call-text">
              <b>{label(id)}</b>
              {/* O número grande da coluna já diz esta linha; ela fica para o leitor de tela. */}
              {effects(e, m, nick, self).map((line, j, all) => <span key={line} className={(e.pp ? j === 0 : e.morale && j === all.length - 1) ? "fm-sr" : "call-note"}>{line}</span>)}
              {id === assistant && <span className="call-foot"><span>{t(self ? "solo.call.me.pick" : me ? "solo.call.pick" : "coach.assistantPick")}</span></span>}
            </span>
          </button>
        ))}
      </div>
      <button className="call-skip" onClick={() => answer(assistant, true)}>{t(self ? "solo.call.me.leave" : me ? "solo.call.leave" : "coach.leave")}</button>
    </section>
  );
}
