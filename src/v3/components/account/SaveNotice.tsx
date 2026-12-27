// Uma linha no pé da tela quando a conta precisa da pessoa, ou tem algo a contar. Uma por vez, e nunca durante a partida.
import { useEffect, useState } from "react";
import { useAccount } from "../../../state/account";
import { tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { Icon } from "../CsIcons";
import { go } from "../motion/screen";
import { useCloud } from "./cloud";
import { modeName, MODES } from "./names";
import { saysOf } from "./saveSays";
import { say, useUi } from "./ui";
import type { Said } from "./ui";
import "./account.css";

interface Line {
  /** A mesma linha, fechada, não volta nesta visita. */
  id: string;
  text: string;
  act?: { name: TranslationKey; run: () => void };
  loud?: boolean;
  /** Some sozinha. */
  brief?: boolean;
}
const SAID: Record<Said, TranslationKey> = { ready: tk("account.savesGo"), left: tk("account.left"), erased: tk("account.erased"), slow: tk("supporter.slow") };
const BRIEF = 8_000;

export default function SaveNotice({ quiet }: { /** Partida na tela, ou a própria tela de entrar. */ quiet: boolean }) {
  const { t } = useI18n(),
    { account } = useAccount(),
    { views, stuck, ended } = useCloud(),
    said = useUi((u) => u.said),
    [closed, close] = useState<readonly string[]>([]),
    of = (slot: (typeof MODES)[number]) => {
      // Nenhum destes textos leva a hora.
      const says = saysOf(slot, views[slot], stuck.includes(slot), 0, t);
      return { ...says, text: t("account.about", { mode: modeName(slot, t), text: says.text }) };
    },
    lines: (Line | false | null)[] = [
      ...MODES.filter((slot) => stuck.includes(slot)).map((slot): Line => ({ id: `stuck-${slot}`, ...of(slot) })),
      ended && { id: "ended", text: t("account.endedText"), act: { name: tk("account.enter"), run: () => go("#entrar") }, loud: true },
      ...MODES.filter((slot) => ["ask", "space", "newer", "big"].includes(views[slot].phase)).map((slot): Line => ({ id: `${views[slot].phase}-${slot}`, ...of(slot) })),
      !!account?.paid && !!account.needsPassword && { id: "password", text: t("account.needText"), act: { name: tk("account.makePassword"), run: () => go("#entrar") } },
      ...MODES.filter((slot) => views[slot].brought).map(
        (slot): Line => ({ id: `brought-${slot}-${views[slot].brought!.when}`, text: t("account.brought", { mode: modeName(slot, t), device: views[slot].brought!.device }), brief: true }),
      ),
      said && { id: said, text: t(SAID[said]), brief: true },
    ],
    line = quiet ? null : lines.find((l): l is Line => !!l && !closed.includes(l.id)),
    { id, brief } = line ?? {};
  function shut(gone: string) {
    if (gone in SAID) say(null);
    else close((old) => [...old, gone]);
  }
  useEffect(() => {
    if (!id || !brief) return;
    const timer = setTimeout(() => shut(id), BRIEF);
    return () => clearTimeout(timer);
  }, [id, brief]);
  return (
    // A região existe antes do texto: é assim que o leitor de tela percebe a mudança.
    <div className="save-notice" role="status" data-loud={line?.loud || undefined}>
      {line && (
        <p key={line.id}>
          <span>{line.text}</span>
          {line.act && <button className="second" onClick={line.act.run}>{t(line.act.name)}</button>}
          <button aria-label={t("backstage.fechar")} onClick={() => shut(line.id)}><Icon name="Fechar" size={18} /></button>
        </p>
      )}
    </div>
  );
}
