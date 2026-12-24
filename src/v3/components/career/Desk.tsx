// O mercado que fecha no campeonato: os sete dias da semana, quem espera ele abrir e o botão de falar depois.
import { td, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import Portrait from "../PlayerJerseyPortrait";
import { blockText } from "./deal/dealText";
import { sit } from "./deal/sit";
import { fmHref } from "./fmRoutes";
import { dayFull, dayShort, dayWhen, namesOf, nickOf } from "./fmText";
import { ROLE } from "./roles";
import "./desk.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };

const TURN = { ABERTA: "desk.strip.opens", FECHADA: "desk.strip.closes", TALVEZ: "desk.strip.maybe" } as const satisfies Record<F.DeskDay, string>;
/** De segunda a domingo, quando dá para negociar. Quem não vê lê a frase ao lado, que diz o mesmo. Semana igual do começo ao fim não precisa dele. */
export function DeskStrip({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const week = F.deskWeek(s),
    today = F.getDiary(s).day;
  if (week.every((x) => x === week[0])) return null;
  return (
    <ol className="desk-strip" aria-hidden="true">
      {week.map((x, d) => (
        <li key={d} data-desk={x} data-now={d === today || undefined}>
          <span>{dayShort(d)}</span>
          {d > 0 && x !== week[d - 1] && <small>{t(TURN[x])}</small>}
        </li>
      ))}
    </ol>
  );
}

/** Marca a conversa para o dia em que o mercado abrir, ou desmarca. Numa lista (`short`) o nome vai só para quem ouve. */
export function LaterButton({ s, set, id, main, short }: Props & { id: string; main?: boolean; short?: boolean }) {
  const { t } = useI18n();
  const queued = F.isQueued(s, id);
  return (
    <button type="button" className="fm-choice" data-main={(main && !queued) || undefined} data-queued={queued || undefined}
      aria-label={short ? t(queued ? "desk.unqueueWith" : "desk.laterWith", { nick: nickOf(s, id) }) : undefined}
      onClick={() => set(queued ? F.unqueueTalk(s, id) : F.queueTalk(s, id))}>
      {t(queued ? "desk.unqueue" : short ? "desk.laterShort" : "desk.later")}
    </button>
  );
}

/** Quem espera o mercado, com o que falta e o clique que resolve. Serve à página dele e à carta do dia em que ele abre. */
export function DeskNames({ s, set, letter }: Props & { letter: F.DeskLetter }) {
  return <ul className="desk-names">{namesOf(letter).map((id) => <Name key={id} s={s} set={set} id={id} />)}</ul>;
}

function Name({ s, set, id }: Props & { id: string }) {
  const { t } = useI18n();
  const found = F.findPlayer(s, id);
  if (!found) return null;
  const { player: p, club } = found,
    mine = p.clubId === s.userClubId,
    talk = F.tableFor(s, id),
    blocker = talk ? null : F.tableBlocker(s, F.tableKindOf(s, p), id),
    ends = F.heldContract(s, id) ? F.getDepth(s).heldContracts[id] * F.DAYS_PER_WEEK - 1 : null,
    who = `${td(ROLE[p.role])} · ${mine ? t("career.elenco") : (club?.name ?? t("market.agenteLivre"))}`,
    line = talk ? (talk.heldSince !== undefined ? t("desk.daysLeft", { days: talk.dueDay - talk.heldSince }) : t("mesa.due", { day: dayFull(talk.dueDay) }))
      : ends !== null ? t("desk.contract", { day: dayWhen(s, ends) }) : who;
  return (
    <li>
      <Portrait nick={p.nick} playerId={id} displayClubId={p.clubId} clubs={s.clubs} size="sm" />
      <span>
        <a href={fmHref(mine ? "elenco" : "mercado", id)}>{p.nick}</a>
        <small>{line}</small>
        {blocker && !F.opensLater(blocker) && <small>{blockText(s, blocker, id)}</small>}
      </span>
      {F.opensLater(blocker) ? <LaterButton s={s} set={set} id={id} short />
        : !blocker && <button type="button" className="fm-choice" onClick={() => sit({ s, set }, id)}>{t(talk ? "mesa.sitAgain" : mine ? "roster.renovarContrato" : "mesa.sit")}</button>}
    </li>
  );
}
