import * as F from "../../../engine/career/fmCareer";
import { useScrimText } from "../../../i18n/scrims";
import ScrimGroups from "./ScrimGroups";
import ScrimLive from "./ScrimLive";
import ScrimReport from "./ScrimReport";
import "./scrim.css";

const hasReport = (r: F.ScrimResult): r is F.ScrimResult & { report: F.ScrimReport } => !!r.report;

/** Treinos contra outros times: o grupo, o treino de hoje e o relatório de um que já foi. */
export default function Scrims({ s, set, sub }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; sub: string }) {
  const x = useScrimText();
  if (!x) return <div className="sc-page" aria-busy="true" />;
  const past = F.getDepth(s).scrims.filter(hasReport).find((r) => r.id === sub);
  if (past) return <ScrimReport s={s} set={set} x={x} r={past} />;
  return sub === "hoje" ? <ScrimLive s={s} set={set} x={x} /> : <ScrimGroups s={s} set={set} x={x} />;
}
