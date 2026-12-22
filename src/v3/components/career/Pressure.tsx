import { t as tr, td, useI18n } from "../../i18n";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import { Meter, type Props } from "./Depth";
/** O motor entrega "#6 de #12": curto demais para o td() reconhecer com segurança. */
function progress(label: string) {
  const m = /^(#?[\d.]+) de (#?[\d.]+)$/.exec(label);
  return m ? tr("common.aDeB", { a: m[1], b: m[2] }) : td(label);
}
export function Press({ s, set }: Props) {
  const { t } = useI18n();
  const [feedback, show] = useState(""),
    open = F.getOpenPress(s);
  if (!open.length && !feedback) return null;
  return (
    <div className="depth">
      <section>
        <h2>{t("press.coletivaDeImprensa")}</h2>
        {feedback && (
          <p role="status">
            {feedback} <button onClick={() => show("")}>{t("backstage.fechar")}</button>
          </p>
        )}
        {open.map((p) => (
          <div key={p.id}>
            <b>
              {p.opponentName} · {td(p.question)}
            </b>
            <div className="dline">
              {p.answers.map((a) => (
                <button
                  key={a.tone}
                  title={td(a.label)}
                  onClick={() => {
                    set(F.answerPressConference(s, p.id, a.tone));
                    show(
                      td(a.outcome) +
                        " · " +
                        Object.entries({
                          [t("career.moral")]: a.morale,
                          [t("hltv.diretoria")]: a.board,
                          [t("press.torcida")]: a.fans,
                          [t("press.rivalidade")]: a.rivalry,
                          [t("career.quimica")]: a.chemistry,
                        })
                          .map(([k, v]) => k + " " + (v > 0 ? "+" : "") + v)
                          .join(" / "),
                    );
                  }}
                >
                  {td(F.PRESS_TONE_LABEL[a.tone])}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
export function Pressure({ s }: Pick<Props, "s">) {
  const { t } = useI18n();
  const x = F.getExternalPressure(s),
    r = F.getClubRivalries(s),
    risk = ["SEGURO", "ATENCAO", "PRESSAO", "ULTIMATO"].indexOf(x.board.risk);
  return (
    <div className="depth">
      <div className="dgrid">
        <section>
          <h2>{t("press.pressaoExterna100", { level: td(x.level), index: x.index })}</h2>
          <Meter label={t("hltv.diretoria")} value={x.board.confidence} />
          <Meter label={t("press.torcida")} value={x.fans.support} />
          <div className="dline">{t("press.demissao")}{" "}<progress aria-label={t("press.nivelDeRisco")} max={4} value={risk + 1} />
            {td(x.board.riskLabel)}
          </div>
          <h2>{t("press.rivalidades")}</h2>
          {!r.length && t("press.nenhumaRivalidadeRegistrada")}
          {r.map((c) => (
            <Meter
              key={c.clubId}
              label={c.name}
              value={c.heat}
              danger={c.classic}
            />
          ))}
        </section>
        <section>
          <h2>{t("board.metasDosPatrocinadores")}</h2>
          {!x.goals.length && t("press.semMetasNoMomento")}
          {x.goals.map((g) => (
            <div key={g.id}>
              <b>
                {g.sponsor} · ${g.rewardK}k
              </b>{" "}
              · {td(g.label)}
              <Meter
                label={progress(g.progressLabel)}
                value={g.progressPct}
                danger={g.atRisk}
              />
              <small>{t("press.sem", { status: td(g.status), weeksLeft: g.weeksLeft })}</small>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
