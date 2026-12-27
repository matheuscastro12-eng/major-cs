// Escudo e cores do clube. Qualquer um desenha e vê como fica; vestir o clube com ele é da conta vitalícia.
import { useState } from "react";
import type { CSSProperties } from "react";
import { CREST_FIGURES, CREST_PARTS, CREST_SHAPES, CREST_TONES, crestLook } from "../../../data/crest";
import type { CrestLook } from "../../../data/crest";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import PerkOffer from "../../account/PerkOffer";
import { usePerk } from "../../account/plan";
import { ClubCrest } from "../../CsIcons";
import { Logo } from "../../PlayerJerseyPortrait";
import { ORG_COLORS } from "../pick/pickText";
import { dropDraft, keepDraft, readDraft } from "./draft";
import "./look.css";

const INKS = [["primaryColor", "look.first"], ["secondaryColor", "look.second"], ["accentColor", "look.third"]] as const satisfies readonly (readonly [keyof F.ClubDress, TranslationKey])[];

export default function ClubLook({ s, set }: { s: F.FmCareerState; set: (next: F.FmCareerState) => void }) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    today: F.ClubDress = { primaryColor: club.primaryColor, secondaryColor: club.secondaryColor, accentColor: club.accentColor, crest: crestLook(club) },
    /** Clube que já tem logo fica com ela: só as cores mudam. */
    logo = !!F.ownLogo(club.id),
    [left] = useState(() => readDraft(club.id)),
    [d, draw] = useState<F.ClubDress>(left ?? today),
    [said, say] = useState<"" | "look.worn" | "look.back">(""),
    { open, price } = usePerk("dress"),
    face = F.toClubInfo({ ...club, ...d }),
    inks = (c: Omit<F.ClubDress, "crest">) => INKS.map(([key]) => c[key]).join(),
    was = F.getUserClub(F.undressClub(s)),
    changed = !!club.crest || inks(club) !== inks(was),
    same = logo ? inks(d) === inks(today) : !!club.crest && JSON.stringify(d) === JSON.stringify(today),
    mark = (size: number) => (logo ? <Logo id={club.id} clubs={s.clubs} /> : <ClubCrest club={face} size={size} />),
    edit = (next: Partial<F.ClubDress>) => { say(""); draw({ ...d, ...next }); },
    look = (next: Partial<CrestLook>) => edit({ crest: { ...d.crest, ...next } }),
    wear = () => { set(F.dressClub(s, d)); dropDraft(); say("look.worn"); },
    undo = () => {
      const next = F.undressClub(s), c = F.getUserClub(next);
      set(next);
      dropDraft();
      draw({ primaryColor: c.primaryColor, secondaryColor: c.secondaryColor, accentColor: c.accentColor, crest: crestLook(c) });
      say("look.back");
    },
    /** Uma fileira de escolhas: cada botão é o escudo inteiro com aquela troca. */
    row = <K extends keyof CrestLook>(key: K, title: TranslationKey, options: readonly CrestLook[K][], size: number) => (
      <fieldset className="lk-row" data-key={key}>
        <legend>{t(title)}</legend>
        <div>
          {options.map((x, i) => (
            <button type="button" key={String(x)} aria-pressed={d.crest[key] === x} aria-label={x === null ? t("look.letters") : t("look.option", { n: i + 1 })} onClick={() => look({ [key]: x })}>
              <ClubCrest club={{ ...face, crest: { ...d.crest, [key]: x } }} size={size} />
            </button>
          ))}
        </div>
      </fieldset>
    ),
    loose = d.crest.shape === "solto";
  return (
    <div className="lk">
      <h1 data-fm-focus tabIndex={-1}>{t("look.title")}</h1>
      <p className="fm-lede">{t(logo ? "look.ledeLogo" : "look.lede", { club: club.name })}</p>
      <div className="lk-body">
        <section className="lk-now" aria-label={t("look.preview")} style={{ "--club": d.primaryColor, "--edge": d.secondaryColor } as CSSProperties}>
          <div className="lk-big">{mark(196)}</div>
          <div className="lk-uses">
            <figure>
              <div className="lk-score">{mark(34)}<b>{club.tag}</b><strong>13</strong></div>
              <figcaption>{t("look.score")}</figcaption>
            </figure>
            <figure>
              <div className="lk-patch">{mark(52)}<b>{club.players[0]?.nick ?? club.tag}</b></div>
              <figcaption>{t("look.patch")}</figcaption>
            </figure>
          </div>
          <div className="lk-act">
            {open ? (
              <>
                <button type="button" className="fm-cta" disabled={same} onClick={wear}>{t("look.wear")}</button>
                {changed && <button type="button" className="fm-textlink" onClick={undo}>{t("look.undo")}</button>}
              </>
            ) : <PerkOffer src="v3-escudo" text={t("look.locked")} act={t("look.buy")} price={price} onLeave={() => keepDraft(club.id, d)} />}
            <p role="status">{said && t(said)}</p>
          </div>
          {!logo && !club.crest && <p className="lk-today"><Logo id={club.id} clubs={s.clubs} /> {t("look.today")}</p>}
        </section>
        <div className="lk-tools">
          <fieldset className="lk-inks">
            <legend>{t("look.colors")}</legend>
            {INKS.map(([key, label]) => (
              <label key={key}><input type="color" value={d[key]} onChange={(e) => edit({ [key]: e.target.value })} /> {t(label)}</label>
            ))}
            <div>
              {ORG_COLORS.map(([hex, label]) => (
                <button type="button" key={hex} aria-label={t(label)} aria-pressed={d.primaryColor === hex} style={{ background: hex }} onClick={() => edit({ primaryColor: hex })} />
              ))}
            </div>
          </fieldset>
          {!logo && <>
          {row("shape", "look.shape", CREST_SHAPES, 52)}
          {!loose && row("part", "look.part", CREST_PARTS, 52)}
          {!loose && row("tone", "look.tone", CREST_TONES, 52)}
          {row("figure", "look.figure", loose ? CREST_FIGURES : [null, ...CREST_FIGURES], 44)}
          </>}
        </div>
      </div>
    </div>
  );
}
