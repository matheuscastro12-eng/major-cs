import type { ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { RealPlayer } from "../../../data/realTeams";
import { signed } from "../fmText";
import { weekOf } from "../fmWeek";
import { ROLE } from "../roles";
import { cash as moneyK } from "../spotText";
import { ppText, toneOf } from "./dealText";
import "./deal.css";

/** Uma consequência: o que mexe, quanto e por quê. */
export function Effect({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "up" | "down" }) {
  return (
    <li data-tone={tone}>
      <span>{label}</span>
      <b>{value}</b>
      {note && <small>{note}</small>}
    </li>
  );
}

/** Quem ouviu "fica" perde o lugar ou o clube: o que quebrar a palavra custa. */
export function WordEffects({ words }: { words: F.StayToll[] }) {
  const { t } = useI18n();
  return words.map((w) => (
    <Effect key={w.nick} label={t("chegada.suaPalavra")} value={t("chegada.quebrada")} tone="down" note={t("chegada.quebra", { nick: w.nick, week: weekOf(w.until), morale: signed(w.morale), chemistry: signed(w.chemistry) })} />
  ));
}

/** O que muda se ele sair: caixa, campo, folha e quem sente. cashK negativo é a rescisão que o clube paga; laterK é o que vem depois, em parcelas. */
export function SaleEffects({ s, player, cashK, laterK = 0 }: { s: F.FmCareerState; player: RealPlayer; cashK: number; laterK?: number }) {
  const { t } = useI18n();
  const impact = F.saleImpact(s, player.id, Math.max(0, cashK + laterK)),
    { balanceK, players } = F.getUserClub(s),
    { monthlyPayrollK } = s.finances;
  if (!impact) return null;
  const covered = players.some((x) => x.id !== player.id && x.id !== impact.replacement?.id && !x.isStarter && x.role === player.role);
  return (
    <ul className="deal-effects">
      <Effect
        label={t("career.caixa")}
        value={`${moneyK(balanceK)} → ${moneyK(balanceK + cashK - impact.sellOnK)}`}
        tone={toneOf(cashK - impact.sellOnK)}
        note={impact.sellOnK > 0 && t("mesa.sale.share", { club: impact.sellOnClub ?? "", value: moneyK(impact.sellOnK) })}
      />
      <Effect
        label={t("mesa.close.field")}
        value={ppText(impact.fieldPp)}
        tone={toneOf(impact.fieldPp)}
        note={<>
          {impact.replacement ? t(cashK < 0 ? "roster.rescindirEntra" : "fm.offer.steps", { nick: impact.replacement.nick }) : t("fm.offer.same")}{" "}
          {!covered && t("fm.offer.noCover", { role: td(ROLE[player.role]) })}
        </>}
      />
      <Effect label={t("mesa.close.payroll")} value={`${moneyK(monthlyPayrollK)} → ${moneyK(monthlyPayrollK - impact.salaryK)}`} />
      {impact.word && <WordEffects words={[impact.word]} />}
      {impact.chemistry !== 0 && (
        <Effect label={t("career.quimica")} value={signed(impact.chemistry)} tone={toneOf(impact.chemistry)} note={impact.idol && t("mesa.sale.idol", { nick: player.nick })} />
      )}
      {impact.fans !== 0 && <Effect label={t("mesa.close.fans")} value={signed(impact.fans)} tone={toneOf(impact.fans)} />}
      {impact.friends.length > 0 && (
        <Effect label={t("mesa.sale.friends")} value={impact.friends.map((f) => f.nick).join(", ")} tone="down" note={t("mesa.close.morale", { value: signed(impact.friends[0].morale) })} />
      )}
    </ul>
  );
}
