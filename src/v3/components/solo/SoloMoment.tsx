// A vida fora do jogo na cena da semana: quem fala, o que pede e as saídas. Respondida, a resposta fica no mesmo lugar.
import type { Ref } from "react";
import type { SoloAsk, SoloAskOption } from "../../engine/solo/asks";
import { soloAskOptions } from "../../engine/solo/asks";
import * as S from "../../engine/solo/soloCareer";
import { td, useI18n } from "../../i18n";
import { SOLO_PORTAL } from "../clubHref";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import SceneStage from "./life/SceneStage";
import { MajorMove } from "./SoloRadar";
import { SoloOption } from "./SoloPick";
import { Moved, Notes, SoloEffects } from "./SoloReceipts";
import { askFrom, askTitle, offerLine, roleText, salaryText } from "./soloText";
import { useFresh } from "./useFresh";
import "./solo.css";

export default function SoloMoment({ s, ask, title, choose }: {
  s: S.SoloCareerState;
  ask: SoloAsk;
  title: Ref<HTMLHeadingElement>;
  choose: (option: SoloAskOption) => void;
}) {
  const { t } = useI18n();
  if (ask.kind === "CENA") return <SceneStage key={ask.id} s={s} ask={ask} title={title} choose={choose} />;
  const from = askFrom(ask);
  if (ask.kind === "OFERTA") {
    const { offer } = ask;
    return (
      <>
        <p className="solo-from"><Logo id={offer.clubId} /> <b><ClubLink id={offer.clubId} base={SOLO_PORTAL}>{from}</ClubLink></b> {offerLine(s, offer)}</p>
        <h2 ref={title} tabIndex={-1}>{askTitle(ask)}</h2>
        <p className="solo-deal">{t("solo.kMesMeses", { salaryK: salaryText(offer.salaryK), monthsLeft: offer.monthsLeft, rolePromise: roleText(offer.rolePromise) })}</p>
        <p>{t("solo.offer.onSign")} <SoloEffects rows={S.previewSoloSigning(s, offer.id)} /></p>
        <MajorMove s={s} clubId={offer.clubId} />
      </>
    );
  }
  return (
    <>
      {from && <p className="solo-from">{from}</p>}
      <h2 ref={title} tabIndex={-1}>{askTitle(ask)}</h2>
      {ask.kind === "DILEMA" && <p>{td(ask.event.body)}</p>}
      <div className="solo-picks">
        {soloAskOptions(s, ask).map((o) => <SoloOption key={o.id} s={s} option={o} choose={() => choose(o)} />)}
      </div>
    </>
  );
}

export interface SoloTold {
  from: string;
  /** A saída que ele escolheu e o que veio dela, em pt-BR ou pela chave do catálogo. */
  label: string;
  outcome: string;
  /** O recibo da resposta. */
  n: number;
}

/** A resposta dada, no lugar da pergunta: o que ele fez, o que veio disso e o que mexeu. */
export function SoloAnswered({ s, told }: { s: S.SoloCareerState; told: SoloTold }) {
  const { t } = useI18n();
  const r = s.receipts?.find((x) => x.n === told.n),
    fresh = useFresh(`${s.seed}-${told.n}`);
  return (
    <div role="status">
      {told.from && <p className="solo-from">{told.from}</p>}
      <h2>{td(told.label)}</h2>
      <p>{td(told.outcome)}</p>
      {r && <Moved rows={r.rows} fresh={fresh} points={r.points} />}
      <Notes list={r?.notes} />
      {!r?.rows.length && !r?.points && <p>{t("backstage.nadaMudou")}</p>}
    </div>
  );
}
