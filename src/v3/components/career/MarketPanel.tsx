import * as F from "../../engine/career/fmCareer";
import LineScene from "./deal/LineScene";
import TableScene from "./deal/TableScene";
import Dossier from "./market/Dossier";
import Market from "./market/Market";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void; focusId?: string };

/** Mercado: a mesa aberta, um nome de fora, ou a lista. */
export default function MarketPanel({ s, set, focusId = "" }: Props) {
  if (F.findTable(s, focusId)) return <TableScene s={s} set={set} id={focusId} />;
  const club = focusId !== s.userClubId && s.clubs.some((c) => c.id === focusId);
  if (club || F.findLineDeal(s, focusId)) return <LineScene key={focusId} s={s} set={set} id={focusId} />;
  const target = F.findPlayer(s, focusId);
  if (target && target.club?.id !== s.userClubId) return <Dossier key={focusId} s={s} set={set} player={target.player} club={target.club} />;
  return <Market s={s} set={set} focusId={focusId} />;
}
