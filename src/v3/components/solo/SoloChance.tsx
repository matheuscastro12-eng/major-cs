// A chance do jogo da semana, parcela por parcela, e o que mais está em jogo nele: o rival de geração e a palavra dada.
import type { CSSProperties } from "react";
import { formatPercent, td, useI18n } from "../../i18n";
import * as S from "../../engine/solo/soloCareer";
import type { MapId } from "../../types";
import { mapName } from "../career/fmWeek";
import { SoloEffects } from "./SoloReceipts";
import { partName, signedPoints } from "./soloText";
import "./solo.css";

/** Pontos que enchem meia barra: parcela pequena continua pequena quando o jogo é parelho. */
const FULL = 8;
/** Primeiro o que já está dado; no fim, a semana dos dois lados. */
const ORDER: S.SoloChanceKey[] = ["TIMES", "MAPA", "QUIMICA", "MORAL", "FADIGA", "CELULAR", "EQUIPAMENTO", "MIRA", "ESTUDO", "TATICO", "DELES"];

function Stake({ s, stake, text }: { s: S.SoloCareerState; stake: S.SoloStake; text: string }) {
  const { t } = useI18n();
  const { win, lose } = S.previewSoloStake(s, stake);
  return (
    <div className="solo-stake">
      <p>{text}</p>
      <div>{t("solo.stake.win")} <SoloEffects rows={win} /></div>
      <div>{t("solo.stake.lose")} <SoloEffects rows={lose} /></div>
    </div>
  );
}

export default function SoloChance({ s, mapId }: { s: S.SoloCareerState; mapId: MapId | null }) {
  const { t } = useI18n();
  const chance = S.getSoloChance(s, mapId);
  if (!chance) return null;
  const parts = ORDER.flatMap((key) => chance.parts.filter((p) => p.key === key && Math.abs(p.points) >= 0.05)),
    full = Math.max(FULL, ...parts.map((p) => Math.abs(p.points)));
  return (
    <section className="solo-chance" aria-labelledby="solo-chance-title">
      <h2 id="solo-chance-title">
        <span>{t("solo.chance.title", { map: mapName(chance.mapId) })}</span> <b>{formatPercent(chance.chance)}</b>
      </h2>
      <p>{t("solo.chance.sub")}</p>
      <dl>
        {parts.map(({ key, points }) => (
          <div key={key} data-bad={points < 0 || undefined}>
            <dt>{partName(key)}</dt>
            <dd>{signedPoints(points)}</dd>
            <i aria-hidden="true" style={{ "--to": points / full } as CSSProperties} />
          </div>
        ))}
      </dl>
      {S.getSoloFixture(s)?.duel && <Stake s={s} stake="DUELO" text={t("solo.stake.duel", { name: s.nemesis.nick })} />}
      {s.word && <Stake s={s} stake="PALAVRA" text={t("solo.stake.word", { name: td(s.word) })} />}
    </section>
  );
}
