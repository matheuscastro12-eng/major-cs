import { td, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { Meter, type Props } from "./Depth";
import { fmHref } from "./fmRoutes";
import { openPressMail } from "./overview";
export function Pressure({ s }: Pick<Props, "s">) {
  const { t } = useI18n();
  const x = F.getExternalPressure(s),
    r = F.getClubRivalries(s),
    mail = openPressMail(s),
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
          {mail && (
            <p>
              <a href={fmHref("inbox", mail.id)}>{t("fm.overview.press")}</a>
            </p>
          )}
        </section>
        <section>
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
      </div>
    </div>
  );
}
