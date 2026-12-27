// Peças da vida fora do servidor: o rosto de quem fala e o que um combinado paga ou cobra.
import * as S from "../../../engine/solo/soloCareer";
import { useI18n } from "../../../i18n";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { SoloEffects } from "../SoloReceipts";
import { signedNumber, whoName } from "./lifeText";
import "./life.css";

const initials = (name: string) => name.replace(/[@("“]/g, "").split(/\s+/).slice(0, 2).map((x) => [...x][0] ?? "").join("");

/** Quem joga tem retrato, e torcida tem o escudo do time. Coach, agente e família são gente inventada: ficam com as iniciais. */
export function Face({ name, playerId, clubId, crest, size = "sm" }: { name: string; crest?: string; playerId?: string; clubId?: string | null; size?: "sm" | "lg" }) {
  const drawn = playerId && !playerId.startsWith("coach-") && playerId !== "amigo-lan";
  return (
    <span className="rp-face" data-size={size} aria-hidden="true">
      {crest ? <Logo id={crest} /> : drawn ? <Portrait size={size === "lg" ? "md" : "sm"} nick={name} playerId={playerId} displayClubId={clubId ?? ""} /> : initials(name)}
    </span>
  );
}

export function Tags({ list }: { list: { text: string; tone?: "up" | "down" }[] }) {
  return list.length > 0 && <span className="fm-effects">{list.map(({ text, tone }) => <span key={text} data-tone={tone}>{text}</span>)}</span>;
}

/** O que vem se cumprir e o que vem se quebrar, contados de hoje. */
export function PactStakes({ s, pact }: { s: S.SoloCareerState; pact: Pick<S.SoloPact, "script" | "choice" | "facts"> }) {
  const { t } = useI18n(),
    { kept, broken } = S.previewSoloPact(s, pact),
    terms = S.SOLO_SCENES[pact.script].choices.find((c) => c.id === pact.choice)?.pact,
    bond = (by = 0) => (by ? [{ text: t("rp.life.bond", { name: whoName({ who: S.SOLO_SCENES[pact.script].who, facts: pact.facts }), value: signedNumber(by) }), tone: by > 0 ? "up" as const : "down" as const }] : []);
  return (
    <span className="rp-stakes">
      <span>
        <b>{t("rp.life.ifKept")}</b>{" "}
        <Tags list={[...(pact.script === "TESTE" ? [{ text: t("rp.life.offerKept", { club: pact.facts.club ?? "" }), tone: "up" as const }] : []), ...bond(terms?.kept.bond)]} />
        <SoloEffects rows={kept} />
      </span>
      <span>
        <b>{t("rp.life.ifBroken")}</b>{" "}
        <Tags list={bond(terms?.broken.bond)} />
        <SoloEffects rows={broken} />
      </span>
    </span>
  );
}
