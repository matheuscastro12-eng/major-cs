// Etapa 2, o elenco: o que o analista leu, os cinco e o banco. Cada um contra o nível que a meta pede, com a resposta ao lado.
import { useMemo } from "react";
import type { CSSProperties } from "react";
import { ageText } from "../../../data/realTeams";
import type { RealPlayer } from "../../../data/realTeams";
import { formatNumber, td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import Portrait from "../../PlayerJerseyPortrait";
import { toneOf } from "../deal/dealText";
import { fmHref } from "../fmRoutes";
import { monthsText, signed, termText } from "../fmText";
import { ROLE } from "../roles";
import { answersFor, callNote, findingText, leftMark, levelLine, onRuler } from "./arrivalText";
import type { Call } from "./arrivalText";

const BEST = {
  CLUTCH: "chegada.rende.CLUTCH", TRADE: "chegada.rende.TRADE", ENTER: "chegada.rende.ENTER", HOLD: "chegada.rende.HOLD", OPEN: "chegada.rende.OPEN",
} as const satisfies Record<F.SquadRead["best"]["in"], string>;
const RISK = ["risk", "chegada.risco"] as const;
const READS = [["strength", "chegada.forca"], ["weak", "chegada.fraco"]] as const;

type Props = { s: F.FmCareerState; calls: F.SquadCalls; onCall: (id: string, call: Call) => void };

/** Uma resposta por jogador, com o que cada uma vale antes de escolher. */
function Answers({ s, player, call, onCall }: { s: F.FmCareerState; player: RealPlayer; call: Call; onCall: Props["onCall"] }) {
  const { t } = useI18n();
  return (
    <fieldset className="arr-answers">
      <legend className="fm-sr">{t("chegada.sobre", { nick: player.nick })}</legend>
      {answersFor(s, player).map((x) => (
        <label key={x.call}>
          <input type="radio" name={`resposta-${player.id}`} checked={call === x.call} disabled={x.off} onChange={() => onCall(player.id, x.call)} />
          <b>{x.label}</b>
          <span>{x.worth}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** O nível dele, o que a meta pede da função e até onde sobe: os três números na mesma régua. */
function Level({ read: { player: p, asked, gap, growth } }: { read: F.SquadRead }) {
  const { t } = useI18n();
  return (
    <>
      <p className="arr-level">
        <span className="fm-sr">{t("mkt.col.level")} </span>
        <b>{p.overall}</b> <span data-tone={toneOf(gap)}>{signed(gap)}</span>
      </p>
      <span className="arr-rule" aria-hidden="true" style={{ "--at": onRuler(p.overall), "--top": onRuler(p.potential), "--ask": onRuler(asked) } as CSSProperties} />
      <p className="arr-scale">
        <span>{t("chegada.pede", { asked })}</span> <span>{growth ? t("chegada.sobe", { potential: p.potential }) : t("chegada.teto")}</span>
      </p>
    </>
  );
}

/** Quem não fica leva a marca na foto, com o que isso custa ou traz. */
function Face({ s, player, call, small }: { s: F.FmCareerState; player: RealPlayer; call: Call; small?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="arr-photo">
      <Portrait nick={player.nick} playerId={player.id} displayClubId={player.clubId} clubs={s.clubs} size={small ? "sm" : "lg"} />
      {call !== "FICA" && !small && (
        <p>
          <b>{t(F.hasLeft(player) ? "chegada.jaSaiu" : call === "VENDA" ? "chegada.venda" : "chegada.outro")}</b>
          <span>{callNote(s, player, call)}</span>
        </p>
      )}
    </div>
  );
}

/** Salário e prazo. O contrato curto leva a cor do risco e a semana em que acaba. */
const Terms = ({ s, player: p }: { s: F.FmCareerState; player: RealPlayer }) => {
  const { t } = useI18n(),
    short = !p.loan && p.contractMonths <= F.SHORT_CONTRACT;
  return (
    <p className="arr-terms">
      <span>{t("roster.usMilMes", { salaryK: formatNumber(p.salaryK) })}</span>{" "}
      <span data-tone={short ? "down" : undefined}>{p.loan ? t("roster.nSemanas", { weeks: p.loan.weeksLeft }) : short ? termText(s, p.contractMonths, F.contractEnd(s, p)) : monthsText(p.contractMonths)}</span>
    </p>
  );
};

function Starter({ s, read, call, onCall }: { s: F.FmCareerState; read: F.SquadRead; call: Call; onCall: Props["onCall"] }) {
  const { t } = useI18n(),
    { player: p, best } = read,
    note = F.hasLeft(p) ? null : F.inheritedNote(s, p);
  return (
    <li className="arr-player" data-call={call === "FICA" ? undefined : call}>
      <Face s={s} player={p} call={call} />
      <div className="arr-who">
        <h2><a href={fmHref("elenco", p.id)}>{p.nick}</a></h2>
        <p>{td(ROLE[p.role])} · {t("chegada.idade", { age: ageText(p) })}</p>
        <Level read={read} />
      </div>
      <div className="arr-bits">
        <p>{note ? leftMark(note.reason) : t(BEST[best.in])}</p>
        <Terms s={s} player={p} />
      </div>
      <Answers s={s} player={p} call={call} onCall={onCall} />
    </li>
  );
}

function Reserve({ s, read: { player: p }, call, onCall }: { s: F.FmCareerState; read: F.SquadRead; call: Call; onCall: Props["onCall"] }) {
  const { t } = useI18n();
  return (
    <li className="arr-reserve" data-call={call === "FICA" ? undefined : call}>
      <Face s={s} player={p} call={call} small />
      <div className="arr-who">
        <h3><a href={fmHref("elenco", p.id)}>{p.nick}</a> <span>{td(ROLE[p.role])}</span></h3>
        <p>{t("mkt.col.level")} {p.overall} · {t("chegada.idade", { age: ageText(p) })}</p>
        <Terms s={s} player={p} />
      </div>
      {F.hasLeft(p) ? <p className="arr-gone" data-tone="down">{t("chegada.jaSaiu")}</p> : <Answers s={s} player={p} call={call} onCall={onCall} />}
    </li>
  );
}

export default function SquadStep({ s, calls, onCall }: Props) {
  const { t } = useI18n(),
    report = useMemo(() => F.squadReport(s), [s]),
    { goal, level, starters, bench } = report,
    // Titular que já foi embora vem antes de qualquer outra leitura.
    findings = report.risk.code === "SAIDA" ? [RISK, ...READS] : [...READS, RISK];
  return (
    <div className="arr-squad">
      <div className="arr-read">
        <div>
          <h1 data-fm-focus tabIndex={-1}>{t("chegada.contraMeta")}</h1>
          <p>{levelLine(goal, level)}</p>
        </div>
        <ul>
          {findings.map(([of, label]) => {
            const { who, figure, note, tone } = findingText(s, report[of]);
            return (
              <li key={of}>
                <span>{t(label)}</span>
                <b>{who} {figure && <em data-tone={tone}>{figure}</em>}</b>
                <small>{note}</small>
              </li>
            );
          })}
        </ul>
      </div>
      <ul className="arr-five">
        {starters.map((read) => <Starter key={read.player.id} s={s} read={read} call={calls[read.player.id]} onCall={onCall} />)}
      </ul>
      <div className="arr-bench">
        <h2>{t("roster.banco")}</h2>
        {bench.length ? <ul>{bench.map((read) => <Reserve key={read.player.id} s={s} read={read} call={calls[read.player.id]} onCall={onCall} />)}</ul> : <p>{t("chegada.bancoVazio")}</p>}
      </div>
    </div>
  );
}
