import { t } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { FmCampaignStatus } from "../../engine/career/fmCareer";

const STATUS: Record<FmCampaignStatus, TranslationKey> = {
  UPCOMING: "fm.status.upcoming",
  QUALIFIED: "fm.status.qualified",
  ELIMINATED: "fm.status.eliminated",
  RUNNER_UP: "fm.status.runnerUp",
  CHAMPION: "fm.status.champion",
  WON: "ut.vitoria",
  LOST: "ut.derrota",
  ABSENT: "fm.status.absent",
};
export const statusText = (status: FmCampaignStatus) => t(STATUS[status]);
