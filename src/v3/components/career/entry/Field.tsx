// Os inscritos de um evento do mais forte ao mais fraco, com o clube no lugar dele.
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import { Logo } from "../../PlayerJerseyPortrait";
import { clubOf } from "../fmText";

export default function Field({ s, read }: { s: F.FmCareerState; read: F.EventForecast }) {
  const { t } = useI18n(),
    above = F.seedAmong(read) - 1,
    order = [...read.rivals.slice(0, above).map((r) => r.clubId), s.userClubId, ...read.rivals.slice(above).map((r) => r.clubId)];
  return (
    <div className="en-field">
      <ol aria-hidden="true" data-size={order.length > 12 ? "many" : undefined}>
        {order.map((id) => (
          <li key={id} data-me={id === s.userClubId || undefined} title={clubOf(s, id)?.name}><Logo id={id} clubs={s.clubs} /></li>
        ))}
      </ol>
      <p>{t("entry.field", { above, below: read.rivals.length - above })}</p>
    </div>
  );
}
