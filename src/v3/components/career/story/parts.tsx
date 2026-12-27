// Peças das histórias: rosto, relação em degraus e a lista do que uma resposta faz.
import type { ReactNode } from "react";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import Portrait from "../../PlayerJerseyPortrait";
import type { DeedGroup } from "./storyText";
import "./story.css";

const LEVELS: F.BondLevel[] = ["ROMPIDO", "FRIO", "NEUTRO", "BEM", "FECHADO"];

/** Cinco degraus e a palavra ao lado: a cor nunca fala sozinha. */
export function Bond({ value, bare = false }: { value: number; /** Sem o rótulo, quando a coluna já diz. */ bare?: boolean }) {
  const { t } = useI18n(),
    level = F.bondLevel(value),
    at = LEVELS.indexOf(level);
  return (
    <span className="st-bond" data-level={level}>
      <span className={bare ? "fm-sr" : undefined}>{t("story.ui.relation")}</span>
      <span className="st-steps" aria-hidden="true">
        {LEVELS.map((l, i) => <i key={l} data-on={i <= at || undefined} />)}
      </span>
      <b>{t(`story.bond.${level}`)}</b>
    </span>
  );
}

/** Quem é: rosto pequeno e nome, com o que vier depois. */
export function Face({ s, id, nick, children }: { s: F.FmCareerState; id: string; nick: string; children?: ReactNode }) {
  return (
    <span className="st-face">
      <span aria-hidden="true">
        <Portrait nick={nick} playerId={id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
      </span>
      <b>{nick}</b>
      {children}
    </span>
  );
}

/** Ganha, custa, promete, risco: um rótulo por grupo, uma linha por efeito. */
export function Deeds({ groups, id }: { groups: DeedGroup[]; id?: string }) {
  return (
    <dl className="st-deeds" id={id}>
      {groups.map((g) => (
        <div key={g.tone} data-tone={g.tone}>
          <dt>{g.label}</dt>
          {g.lines.map((line) => <dd key={line}>{line}</dd>)}
        </div>
      ))}
    </dl>
  );
}
