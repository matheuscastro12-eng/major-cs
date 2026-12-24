import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { td, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { createCustomClub } from "../../data/realTeams";
import type { RealClub } from "../../data/realTeams";
import type { CustomClubInput } from "../../engine/career/fmCareer";
import { Logo } from "../PlayerJerseyPortrait";
import { moneyK } from "./fmWeek";

/** O que se vê de um clube antes de assumir: ranking, caixa, meta e quinteto. */
export function ClubCard({ club }: { club: RealClub }) {
  const { t } = useI18n();
  return (
    <>
      <small>{t("career.vrsTK", { vrsRank: club.vrsRank, tier: club.tier, region: club.region, balanceK: moneyK(club.balanceK) })}</small>
      <strong>
        <Logo id={club.id} clubs={[club]} />
        {club.name}
      </strong>
      {td(club.boardExpectation)}
      <p>{club.players.filter((p) => p.isStarter).map((p) => p.nick).join(" · ")}</p>
    </>
  );
}

const COLORS: [hex: string, name: TranslationKey][] = [
  ["#ff7a1a", "career.org.orange"], ["#f2c230", "career.org.yellow"], ["#35b06f", "career.org.green"], ["#2aa7c4", "career.org.cyan"],
  ["#3b7ddd", "career.org.blue"], ["#e04848", "career.org.red"], ["#e8ebf0", "career.org.white"], ["#5b6675", "career.org.gray"],
];

/** Parte de baixo do escudo. */
const SHADE = "#12151c";

/** Sigla pelas iniciais. Nome de uma palavra só usa as três primeiras letras. */
function tagFrom(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).map((w) => [...w]);
  return (words.length > 1 ? words.map(([first]) => first) : (words[0] ?? []).slice(0, 3)).join("").toUpperCase().slice(0, 5);
}

/** Organização do jogador. O cartão ao lado mostra com o que ele vai começar enquanto preenche. */
export default function OwnOrg({ brazil, onCreate }: { brazil: boolean; onCreate: (club: CustomClubInput) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [color, setColor] = useState(COLORS[0][0]);
  const ownTag = tag.trim() || tagFrom(name);
  const ghost = t("career.org.name");
  const club = useMemo(
    () => createCustomClub(name.trim() || ghost, ownTag || "?", "BR/SA", { primary: color, secondary: SHADE }, brazil),
    [name, ghost, ownTag, color, brazil],
  );
  return (
    <details className="own-org">
      <summary>{t("career.criarOrgPropria")}</summary>
      <div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onCreate({ name: name.trim(), tag: ownTag, region: "BR/SA", primaryColor: color, secondaryColor: SHADE });
          }}
        >
          <label>
            {ghost}
            <input required name="org" maxLength={24} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            {t("career.org.tag")}
            <input name="tag" maxLength={5} autoComplete="off" placeholder={ownTag} value={tag} onChange={(e) => setTag(e.target.value.toUpperCase())} />
          </label>
          <fieldset>
            <legend>{t("career.org.color")}</legend>
            {COLORS.map(([hex, label]) => (
              <label key={hex} style={{ "--ink": hex } as CSSProperties}>
                <input type="radio" name="swatch" aria-label={t(label)} checked={color === hex} onChange={() => setColor(hex)} />
              </label>
            ))}
            <input type="color" aria-label={t("career.org.other")} title={t("career.org.other")} value={color} onChange={(e) => setColor(e.target.value)} />
          </fieldset>
          <button className="action">{t("career.criarOrg")}</button>
          <p>{t("career.org.start")}</p>
        </form>
        <div className="team"><ClubCard club={club} /></div>
      </div>
    </details>
  );
}
