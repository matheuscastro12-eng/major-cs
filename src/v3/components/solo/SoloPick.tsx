// As linhas em que o atleta escolhe: o treino da semana e as saídas de cada momento. Na ponta, quanto a escolha põe na chance.
import type { CSSProperties } from "react";
import type { SoloAskOption } from "../../engine/solo/asks";
import * as S from "../../engine/solo/soloCareer";
import { formatPercent, td, useI18n } from "../../i18n";
import { SoloEffects } from "./SoloReceipts";
import { boldText, byText, gaugeName, nextPoint, noteText, pointsText, signedPoints, skillName } from "./soloText";
import "./solo.css";

function Points({ value }: { value: number }) {
  const { t } = useI18n();
  return value !== 0 && <b className="solo-points" data-bad={value < 0 || undefined}>{signedPoints(value)} <small>{t("solo.pts.unit")}</small></b>;
}

/** O caminho até o próximo ponto, com o que esta sessão anda na ponta da barra. */
function Climb({ rows }: { rows: S.SoloReceiptRow[] }) {
  const { t } = useI18n();
  const next = nextPoint(rows);
  return next && (
    <span className="solo-climb">
      <span aria-hidden="true" style={{ "--from": next.from, "--to": next.to } as CSSProperties} />
      <small>{t(next.left === 1 ? "solo.wk.toNextOne" : "solo.wk.toNext", { name: skillName(next.at), value: next.value, n: next.left })}</small>
    </span>
  );
}

/** Uma sessão: o que ela é, o que mexe e quanto vale no jogo. Feita, vira o próprio recibo e diz o que renderia de novo. */
function Session({ s, action, asked, disabled, choose }: {
  s: S.SoloCareerState;
  action: S.SoloAction;
  /** Está entre as que o coach pede para as sessões que sobram. */
  asked: boolean;
  disabled: boolean;
  choose: () => void;
}) {
  const { t } = useI18n();
  const { label, description } = S.SOLO_ACTIONS[action],
    rows = S.previewSoloAction(s, action),
    after = disabled ? s : S.chooseSoloAction(s, action),
    points = S.soloPoints(s, after),
    /** Com esta sessão a vaga muda, e o jogo da semana passa a ser outro. */
    swap = S.soloGameSwap(s, after),
    done = (s.receipts ?? []).filter((r) => r.action === action && S.soloAbsWeek(r) === S.soloAbsWeek(s));
  return (
    // Clique duplo escolhe uma vez: repetir a sessão é outra decisão, e rende menos.
    <button className="solo-pick" data-done={done.length > 0 || undefined} disabled={disabled} onClick={(e) => e.detail < 2 && choose()}>
      <strong>{td(label)}</strong>
      <Points value={done.length ? done.reduce((sum, r) => sum + (r.points ?? 0), 0) : points} />
      {done.length ? (
        <>
          <em>{t("solo.feito")}</em>
          {!disabled && rows.length > 0 && (
            <small>{t("solo.session.again", { effects: [...(points ? [pointsText(points)] : []), ...rows.map((r) => `${gaugeName(r)} ${byText(r)}`)].join(" · ") })}</small>
          )}
        </>
      ) : (
        <>
          {asked && <em>{t(s.contract ? "solo.wk.asked" : "solo.wk.hint")}</em>}
          <small>{swap ? noteText(swap) : td(description)}</small>
          <Climb rows={rows} />
        </>
      )}
      {/* Na sessão por fazer, a habilidade já está na barra, e XP toda sessão dá. */}
      <SoloEffects rows={done.length ? S.mergeRows(done) : rows.filter((r) => r.gauge !== "ATRIBUTO" && r.gauge !== "XP")} />
    </button>
  );
}

/** O treino da semana: cinco sessões e duas escolhas. skip: quem não quer treinar vai direto para o jogo. */
export function SoloRoutine({ s, set, skip }: { s: S.SoloCareerState; set: (s: S.SoloCareerState) => void; skip?: () => void }) {
  const { t } = useI18n();
  const { fatigue } = s.player,
    asked = S.suggestSoloRoutine(s),
    left = S.ACTIONS_PER_WEEK - s.weekActions.length;
  return (
    <>
      <div className="solo-title">
        <h2 tabIndex={-1}>{t("solo.rotina")}{" "}<small>{t("solo.deAcoes", { count: s.weekActions.length, actionsPerWeek: S.ACTIONS_PER_WEEK })}</small></h2>
        {skip && <button className="solo-quiet" onClick={skip}>{t("solo.wk.skip")}</button>}
      </div>
      {S.hasPlayedSoloWeek(s) && <p>{t("solo.chance.played")}</p>}
      {fatigue >= S.SOLO_TIRED_AT && (
        <p className="solo-warn">{t("solo.tired", { fatigue: formatPercent(fatigue / 100), pct: formatPercent(S.SOLO_TIRED_YIELD), limit: formatPercent(S.SOLO_TIRED_AT / 100) })}</p>
      )}
      <div className="solo-picks">
        {(Object.keys(S.SOLO_ACTIONS) as S.SoloAction[]).map((a) => (
          <Session key={a} s={s} action={a} asked={asked.includes(a)} disabled={!left} choose={() => set(S.chooseSoloAction(s, a))} />
        ))}
      </div>
    </>
  );
}

/** Uma saída do momento. Quem não mexe em nada diz isso, e quem banca o resultado diz o que o jogo vai cobrar. */
export function SoloOption({ s, option, choose }: { s: S.SoloCareerState; option: SoloAskOption; choose: () => void }) {
  const { t } = useI18n();
  const receipt = option.after.receipts?.[0],
    rows = receipt?.rows ?? [],
    points = S.soloPoints(s, option.after),
    swap = S.soloGameSwap(s, option.after);
  return (
    <button className="solo-pick" data-option onClick={choose}>
      <strong>{td(option.label)}</strong>
      <Points value={points} />
      {rows.length || points ? <SoloEffects rows={rows} /> : <small>{t("backstage.nadaMuda")}</small>}
      {swap && <small className="solo-bold">{noteText(swap)}</small>}
      {option.bold && <small className="solo-bold">{boldText(s)}</small>}
    </button>
  );
}
