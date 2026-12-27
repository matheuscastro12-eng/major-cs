import { findPlay, isOwnPlay } from "../../../data/plays";
import type { Play } from "../../../data/plays";
import { playName } from "../../../engine/plays";
import { t } from "../../../i18n";

/** O nome da jogada na tela: a da casa, traduzido; a do técnico, o que ele escreveu. `own`: as dele, do save ou do quadro da partida. */
export const playTitle = (id: string, own?: readonly Play[]): string => (isOwnPlay(id) ? findPlay(id, own)?.name ?? t("design.gone") : t(playName(id)));
