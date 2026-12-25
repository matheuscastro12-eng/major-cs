// A entrada do modo: com quem o clube começa. Cada trio diz como joga e que chance tem no primeiro jogo. Nome e sigla já vêm
// escritos: um toque começa.
import { useId, useState } from "react";
import type { CSSProperties } from "react";
import { randomSeed } from "../../../engine/rng";
import { playerPhoto } from "../../data/playerPhotos";
import { getClubById } from "../../data/realTeams";
import * as U from "../../engine/ut/utEngine";
import { formatPercent, getLocale, t, tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { StyleHabit } from "../../types";
import { habitText, STYLE_LABEL } from "../coachText";
import { Logo } from "../PlayerJerseyPortrait";
import { Lineup } from "./Casa";
import "./enroll.css";

/** De onde vem o estilo: o que um deles faz a mais na vida real. Granada é a cada dez rounds, para o número não ser quebrado. */
const LEAD: Record<StyleHabit, [text: TranslationKey, rounds: number]> = {
  OPENING: [tk("ut.enroll.lead.OPENING"), 1], TRADE: [tk("ut.enroll.lead.TRADE"), 1], NADE: [tk("ut.enroll.lead.NADE"), 10],
};
function leadText({ nick, habit, value, usual }: U.StarterCore["lead"]): string {
  const [text, rounds] = LEAD[habit];
  return t(text, { nick, n: habitText(habit, value * rounds), usual: habitText(habit, usual * rounds) });
}

/** As iniciais do nome, ou o começo dele quando é uma palavra só. */
function tagOf(name: string): string {
  const words = name.trim().split(/\s+/),
    tag = words.length > 1 ? words.map((w) => (/^\d+$/.test(w) ? w : [...w][0])).join("") : [...words[0]].slice(0, 4).join("");
  return tag.toUpperCase().slice(0, U.CLUB_TAG_MAX);
}

/** Os três trios da vez, cada um já em campo contra o primeiro rival do clube. */
function draw() {
  const seed = randomSeed(),
    cores = U.starterCores(seed, { speaks: getLocale().slice(0, 2).toUpperCase(), shows: (nick) => !!playerPhoto(nick, true) });
  return {
    seed,
    options: cores.map((core) => {
      const club = U.createUtState({ clubName: "", clubTag: "", seed, core }),
        { rival } = U.rivalsFixture(club);
      return { core, rival, chance: U.utChance(U.clubFixture(club, rival))!, pp: U.styleEdge(core.coach, rival) };
    }),
  };
}

/** Campo com o limite à vista: o que não cabe não entra, em vez de sumir depois. */
function Field({ label, max, value, set }: { label: string; max: number; value: string; set: (value: string) => void }) {
  const count = useId();
  return (
    <label className="ut-field">
      <span>
        {label} <small id={count} aria-hidden="true" data-full={value.length >= max || undefined}>{value.length}/{max}</small>
      </span>
      <input required maxLength={max} aria-describedby={count} value={value} onChange={(e) => set(e.target.value.trimStart())} onFocus={(e) => e.target.select()} />
    </label>
  );
}

export default function Enroll({ create }: { create: (club: U.UtState) => void }) {
  const { t } = useI18n(),
    id = useId(),
    [{ seed, options }] = useState(draw),
    [at, choose] = useState(0),
    names = t("ut.enroll.names").split("|"),
    [name, rename] = useState(names[seed % names.length]),
    [typed, type] = useState<string | null>(null),
    tag = typed ?? tagOf(name),
    { rival } = options[0];
  return (
    <main className="ute" data-screen-in>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create(U.createUtState({ clubName: name, clubTag: tag, seed, core: options[at].core }));
        }}
      >
        <div className="ute-head">
          <h1 id={id}>{t("ut.enroll.title")}</h1>
          <p>{t("ut.enroll.first", { rival: rival.name, style: t(STYLE_LABEL[U.readSquad(rival.squad).style]) })}</p>
        </div>
        <div className="ute-cores" role="radiogroup" aria-labelledby={id}>
          {options.map(({ core, chance, pp }, i) => {
            const club = getClubById(core.clubId)!;
            return (
              <div key={core.clubId} className="ute-core" style={{ "--club": club.primaryColor } as CSSProperties}>
                <Lineup label={club.name} five={core.cards} color={club.primaryColor} />
                <p className="ute-club">
                  <Logo id={core.clubId} /> {club.name}
                </p>
                {/* A área do toque é a faixa inteira. */}
                <label>
                  <input type="radio" name="core" checked={i === at} onChange={() => choose(i)} />
                  <b>{t(STYLE_LABEL[core.coach.style])}</b> <span>{t("ut.read.with", { coach: core.coach.nick })}</span>
                </label>
                <p>{leadText(core.lead)}</p>
                <p className="ute-chance">
                  <b>{formatPercent(chance)}</b>
                  <span>
                    {t("ut.enroll.chance")}
                    <small data-tone={pp > 0 ? "up" : pp < 0 ? "down" : undefined}>{t(pp > 0 ? "ut.enroll.beats" : pp < 0 ? "ut.enroll.loses" : "ut.enroll.even")}</small>
                  </span>
                </p>
              </div>
            );
          })}
        </div>
        <div className="ute-go">
          <Field label={t("ut.clube")} max={U.CLUB_NAME_MAX} value={name} set={rename} />
          <Field label={t("ut.sigla")} max={U.CLUB_TAG_MAX} value={tag} set={type} />
          <button className="action">{t("ut.criarClube")}</button>
        </div>
      </form>
    </main>
  );
}
