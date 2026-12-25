import { td, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { Meter, type Props } from "./Depth";
import { fmHref } from "./fmRoutes";
import { openPressMail } from "./overview";
/** Rivais de cara. Quem joga toda semana junta dezenas de rixas pequenas, e elas não passam na frente das que pesam. */
const SHOWN = 5;
export function Pressure({ s }: Pick<Props, "s">) {
  const { t } = useI18n();
  const x = F.getExternalPressure(s),
    r = F.getClubRivalries(s),
    mail = openPressMail(s),
    risk = ["SEGURO", "ATENCAO", "PRESSAO", "ULTIMATO"].indexOf(x.board.risk),
    rival = (c: F.RivalryView) => <Meter key={c.clubId} label={c.name} value={c.heat} danger={c.classic} />;
  return (
    <div className="depth">
      <div className="dgrid">
        <section>
          <h2>{t("press.pressaoExterna100", { level: td(x.level), index: x.index })}</h2>
          <Meter label={t("hltv.diretoria")} value={x.board.confidence} />
          <Meter label={t("press.torcida")} value={x.fans.support} />
          <div className="dline">{t("press.demissao")}{" "}<progress aria-label={t("press.nivelDeRisco")} max={3} value={risk} />
            {td(x.board.riskLabel)}
          </div>
          {mail && (
            <p>
              <a href={fmHref("inbox", mail.id)}>{t("fm.overview.press")}</a>
            </p>
          )}
        </section>
        <section>
          <h2>{t("press.rivalidades")}</h2>
          {!r.length && t("press.nenhumaRivalidadeRegistrada")}
          {r.slice(0, SHOWN).map(rival)}
          {r.length > SHOWN && (
            <details>
              <summary>{t("season.more", { n: r.length - SHOWN })}</summary>
              {r.slice(SHOWN).map(rival)}
            </details>
          )}
        </section>
      </div>
    </div>
  );
}
