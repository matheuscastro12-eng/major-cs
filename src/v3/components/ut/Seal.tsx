// Os selos que a carta ganhou jogando: o mesmo desenho na frente dela, no verso e no recibo da partida.
import type * as U from "../../engine/ut/utEngine";
import { useI18n } from "../../i18n";
import { SEAL_NAME } from "./adapters";

/** Três divisas, um contra quantos vierem, a estrela da partida. */
const GLYPH: Record<U.UtSealId, string> = {
  VETERAN: "M4.6 8.6L12 4.2l7.4 4.4v2.8L12 7l-7.4 4.4zM4.6 13.6L12 9.2l7.4 4.4v2.8L12 12l-7.4 4.4zM4.6 18.6L12 14.2l7.4 4.4v2.8L12 17l-7.4 4.4z",
  CLUTCH: "M3 8.4L5.2 6.8h1.7v10.4H4.6V9.9L3 10.8zM7.7 9.9h2.2l1.1 4.4 1.1-4.4h2l-2.1 7.3H9.8zM14.6 6.8H17l1.2 3.3 1.1-3.3h2.3l-2.2 5.1 2.3 5.3h-2.4l-1.2-3.4-1.2 3.4h-2.4l2.3-5.3z",
  MVP: "M12 3l2.4 6.2 6.6.3-5.2 4.2 1.8 6.4L12 16.4l-5.6 3.7 1.8-6.4L3 9.5l6.6-.3z",
};
export const SealIcon = ({ id }: { id: U.UtSealId }) => (
  <svg className="ut-seal" viewBox="0 0 24 24" aria-hidden="true">
    <path d={GLYPH[id]} />
  </svg>
);

/** O alto da foto, do lado que o número não usa. */
export default function Seals({ seals }: { seals: U.UtSeal[] }) {
  const { t } = useI18n(),
    label = t("ut.log.seals", { list: seals.map((s) => t(SEAL_NAME[s.id])).join(", ") });
  return (
    <span className="ut-seals" role="img" aria-label={label} title={label}>
      {seals.map((s) => <SealIcon key={s.id} id={s.id} />)}
    </span>
  );
}
