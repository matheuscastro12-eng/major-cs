// Depois da demissão: o que ficou para trás e quem procura o técnico. Toma a tela inteira até ele assinar com outro clube.
import { useDeferredValue, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { Icon } from "../../CsIcons";
import { go } from "../../motion/screen";
import { Logo } from "../../PlayerJerseyPortrait";
import { arrivalHref, JOB_STEPS, jobHref, pickHref } from "../fmRoutes";
import type { JobStep } from "../fmRoutes";
import ClubSheet from "../pick/ClubSheet";
import { DIFFICULTY, REGION } from "../pick/pickText";
import { twoSides, useTwoSides } from "../pick/sides";
import StepShell from "../StepShell";
import PastClubs from "./PastClubs";
import "../pick/pick.css";
import "./job.css";

const NAME = { fim: "job.fired", propostas: "job.offers" } as const satisfies Record<JobStep, string>;

function Fact({ label, note, children }: { label: string; note: ReactNode; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
      <dd>{note}</dd>
    </div>
  );
}

/** Etapa 1: por que acabou, e o que ele fez no clube. */
function End({ s, fired }: { s: F.FmCareerState; fired: F.FmFiring }) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    stint = F.currentStint(s),
    at = (...levels: F.BondLevel[]) => club.players.filter((p) => levels.includes(F.bondLevel(F.bondOf(s, p.id)))).map((p) => p.nick),
    close = at("FECHADO", "BEM"),
    cold = at("FRIO", "ROMPIDO");
  return (
    <div className="arr-club job-end">
      <img src="/art/mode-manager.webp" alt="" width={1280} height={720} />
      <div className="arr-club-head">
        <span className="fm-crest" data-travel={`escudo-${club.id}`}><Logo id={club.id} clubs={s.clubs} /></span>
        <h1 data-fm-focus tabIndex={-1} data-long={club.name.length > 12 || undefined}>{club.name}</h1>
        <p><b>{t("job.headline")}</b> {t("job.asked", { needed: fired.needed, wins: fired.wins })}</p>
        <p>{t("job.keeps")}</p>
        {close.length > 0 && <p>{t("job.close", { nicks: close.join(", ") })}</p>}
        {cold.length > 0 && <p>{t("job.cold", { nicks: cold.join(", ") })}</p>}
        <PastClubs s={s} />
      </div>
      <dl className="arr-facts">
        <Fact label={t("job.deadline")} note={t("job.deadlineSeries", { series: fired.series })}>{t("job.of", { a: fired.wins, b: fired.needed })}</Fact>
        <Fact label={t("job.rank")} note={t("job.rankNote")}>#{stint.fromRank} → #{stint.toRank}</Fact>
        <Fact label={t("job.record")} note={t("job.weeks", { weeks: stint.to - stint.from })}>{t("job.of", { a: stint.wins, b: stint.series })}</Fact>
        <Fact label={t("job.cups")} note={stint.titles.length ? stint.titles.map((name) => td(name)).join(", ") : t("job.noCups")}>{stint.titles.length}</Fact>
      </dl>
    </div>
  );
}

/** Etapa 2: cada convite com o motivo dele, e a ficha do clube marcado, lida da carreira que vai continuar ali. */
function Offers({ s, offers, marked, opened, next, pick }: {
  s: F.FmCareerState; offers: F.JobOffer[]; marked: string; opened: boolean; next: F.FmCareerState; pick: (id: string) => void;
}) {
  const { t } = useI18n(),
    old = F.getUserClub(s).name,
    chosen = offers.find((x) => x.club.id === F.getUserClub(next).id);
  return (
    <div className="job-offers" data-open={opened || undefined}>
      <div className="job-list">
        <h1 data-fm-focus tabIndex={-1}>{t("job.who")}</h1>
        <p>{t("job.world", { week: s.week })}</p>
        <div role="radiogroup" aria-label={t("job.who")}>
          {offers.map(({ club, why, fact, difficulty }) => (
            <label className="job-offer" key={club.id}>
              {/* No celular a ficha é outro passo: tocar no clube já marcado também abre. */}
              <input type="radio" name="convite" checked={marked === club.id} onChange={() => pick(club.id)} />
              <Logo id={club.id} clubs={s.clubs} />
              <b>{club.name}</b>
              <span>#{club.vrsRank} · {t(REGION[club.region])} · {t(DIFFICULTY[difficulty])}</span>
              <span>{t(`job.why.${why}`, { fact: td(fact), club: old })}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="job-sheet">
        <ClubSheet s={next}>{chosen && <p className="job-why">{t(`job.why.${chosen.why}`, { fact: td(chosen.fact), club: old })}</p>}</ClubSheet>
      </div>
    </div>
  );
}

/** A carreira como ela segue no clube marcado. A marca anda na hora; a ficha, logo atrás. */
function useNext(s: F.FmCareerState, clubId: string): F.FmCareerState {
  const late = useDeferredValue(clubId);
  return useMemo(() => (late ? F.takeJob(s, late) : s), [s, late]);
}

export default function Fired({ s, fired, set, step, clubId }: { s: F.FmCareerState; fired: F.FmFiring; set: (next: F.FmCareerState) => void; step: JobStep; clubId: string }) {
  const { t } = useI18n(),
    offers = F.jobOffers(s),
    asked = offers.find((x) => x.club.id === clubId)?.club,
    wide = useTwoSides(),
    club = asked ?? offers[0].club,
    next = useNext(s, step === "propostas" ? club.id : ""),
    root = useRef<HTMLDivElement>(null),
    choosing = step === "propostas" && (!!asked || wide);
  useEffect(() => {
    if (asked && !twoSides()) root.current?.querySelector<HTMLElement>(".job-sheet [data-fm-focus]")?.focus({ preventScroll: true });
  }, [asked]);
  return (
    <div className="job" ref={root}>
      <StepShell
        s={s} set={set} step={step} label={t("job.steps")}
        steps={JOB_STEPS.map((id) => ({ id, name: t(NAME[id]), href: jobHref(id) }))}
        back={asked && !wide ? jobHref("propostas") : undefined}
        leaveLabel={t("job.restart")} onLeave={() => go(pickHref(false))}
        command={step === "fim"
          ? <a className="fm-cta" href={jobHref("propostas")}>{t("job.see", { count: offers.length })} <Icon name="Avançar" size={20} /></a>
          : choosing && <button type="button" className="fm-cta" onClick={() => go(arrivalHref("clube"), () => set(F.takeJob(s, club.id)))}>{t("pick.take", { club: club.name })} <Icon name="Avançar" size={20} /></button>}
      >
        {step === "fim" ? <End s={s} fired={fired} /> : (
          <Offers s={s} offers={offers} marked={asked || wide ? club.id : ""} opened={!!asked} next={next} pick={(id) => go(jobHref("propostas", id), undefined, { instead: twoSides() })} />
        )}
      </StepShell>
    </div>
  );
}
