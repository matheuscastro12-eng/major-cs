// O que cada endereço da carreira mostra quando abre por cima da página: o mesmo conteúdo da página dele.
// Endereço novo entra aqui e em `OVER`, em motion/order.ts.
import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { PhonePanel } from "../BackstageOverlays";
import PortalItem from "../portal/PortalItem";
import type { PortalWorld } from "../portal/worlds";
import { Comms } from "./DemoRoomPanel";
import { LockerRoomPanel } from "./Depth";
import FmCalendarScreen from "./FmCalendarScreen";
import FmDecisionFocus from "./FmDecisionFocus";
import { Letter } from "./FmInboxScreen";
import { atStop, itemMissing, parseFmHash, RIVAL } from "./fmRoutes";
import FmResultScreen from "./FmResultScreen";
import FmTournamentScreen from "./FmTournamentScreen";
import MarketPanel from "./MarketPanel";
import PlayerFile from "./PlayerFile";
import RivalStudy from "./RivalStudy";
import PlayPeek from "./plays/PlayPeek";
import WeekStrip from "./plays/WeekStrip";
import "./careerView.css";

export default function CareerView({ href, s, set, world, stops, halted }: {
  href: string;
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  world: PortalWorld;
  /** Fila inteira do dia. */
  stops: FmStop[];
  /** O avanço parou em vez de a pessoa ter aberto o assunto. */
  halted: boolean;
}) {
  const { t } = useI18n();
  const route = parseFmHash(href),
    { page, view, sub, item } = route,
    stop = stops.find((x) => x.kind !== "FIXTURE" && x.kind !== "LIVE" && atStop(s, x, href)),
    body = (): ReactNode => {
      if (itemMissing(s, route)) return <p role="status" className="fm-note">{t("fm.advance.unavailable")}</p>;
      if (view === "torneio") return <FmTournamentScreen s={s} id={sub} />;
      if (view === "resultado") return <FmResultScreen s={s} id={sub} />;
      switch (page) {
        case "elenco":
          return <PlayerFile s={s} set={set} id={sub} />;
        case "inbox":
          return <Letter s={s} set={set} id={sub} stops={stops} halted={halted} />;
        case "vestiario":
          return <LockerRoomPanel s={s} set={set} focusId={sub} />;
        case "tatica":
          return <PlayPeek s={s} set={set} id={item} />;
        case "staff":
          return <WeekStrip s={s} set={set} map={s.selectedMapId} focus={/^\d$/.test(sub) ? (Number(sub) as F.FmWorkday) : null} total />;
        case "calendario":
          return <FmCalendarScreen s={s} set={set} focusWeek={Number(sub) || null} />;
        case "sala":
          return sub === RIVAL ? <RivalStudy s={s} set={set} /> : <Comms s={s} set={set} focusId={sub} />;
        case "mercado":
          return <MarketPanel s={s} set={set} focusId={sub} />;
        case "hltv":
          return sub === "celular"
            ? world.life && <PhonePanel life={world.life} focusId={item} />
            : <div className="hl"><PortalItem world={world} base="#carreira/draft5/" section={sub} id={item} /></div>;
        default:
          return null;
      }
    };
  return (
    <>
      {/* Na carta, a decisão já é a própria resposta. */}
      {page !== "inbox" && <FmDecisionFocus s={s} set={set} stops={stops} stop={stop} halted={halted && stop === stops[0]} />}
      {body()}
    </>
  );
}
