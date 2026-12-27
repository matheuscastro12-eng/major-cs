import { useI18n } from "../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../i18n";

/** O relógio dos jogos, em ms. */
export const clock = () => performance.now();
/** Texto de um jogo: a chave só existe no arquivo dele. */
export function useSay(id: string) {
  const { t } = useI18n();
  return (key: string, params?: TranslationParams) => t(`offgame.${id}.${key}` as TranslationKey, params);
}
