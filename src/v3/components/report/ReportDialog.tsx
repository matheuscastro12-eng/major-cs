import { useEffect, useRef, useState } from "react";
import { BUILD } from "../../build";
import { lastLoad } from "../../engine/matchLoad";
import { lastFps, readGpu } from "../../engine/render3d/device";
import { getLocale, tk, useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import { afterExit } from "../motion/afterExit";
import { saveBlob } from "../shareCard";
import { readGraphics, sceneQuality } from "../viewPrefs";
import { KINDS, reportText, savesFile, whatsAppLink } from "./reportText";
import type { ReportKind, Scene } from "./reportText";
import { REPORT_EVENT, steps, troubles } from "./trouble";
import "./report.css";

const KIND_LABEL: Record<ReportKind, ReturnType<typeof tk>> = { BROKE: tk("report.broke"), ODD: tk("report.odd"), UGLY: tk("report.ugly"), IDEA: tk("report.idea") };

const look = (): Scene => ({
  hash: location.hash,
  steps: [...steps()],
  troubles: troubles().map((x) => ({ ...x })),
  sha: BUILD.sha,
  agent: navigator.userAgent,
  gpu: readGpu().name,
  graphics: `${sceneQuality() === "high" ? "alto" : "leve"}${readGraphics() === "AUTO" ? " (automático)" : ""}`,
  fps: lastFps(),
  load: lastLoad(),
  size: `${innerWidth}×${innerHeight}`,
  locale: getLocale(),
});

/** Ouve `openReport()`. A cena é a do momento em que a pessoa pediu, não a de quando ela terminou de escrever. */
export default function ReportDialog() {
  const { t } = useI18n(),
    sheet = useRef<HTMLDialogElement>(null),
    [scene, show] = useState<Scene | null>(null),
    [kind, pick] = useState<ReportKind>("ODD"),
    [words, write] = useState(""),
    [copied, copy] = useState(false);
  useEffect(() => {
    const open = () => {
      const now = look();
      show(now);
      pick(now.troubles.length ? "BROKE" : "ODD");
      copy(false);
    };
    addEventListener(REPORT_EVENT, open);
    return () => removeEventListener(REPORT_EVENT, open);
  }, []);
  useEffect(() => {
    if (scene && !sheet.current?.open) sheet.current?.showModal();
  }, [scene]);
  if (!scene) return null;
  const report = reportText(kind, words, scene);
  return (
    <dialog
      ref={sheet}
      className="sheet report"
      aria-labelledby="report-title"
      onClose={afterExit(() => show(null))}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <div>
        <header>
          <h2 id="report-title">{t("report.title")}</h2>
          <button aria-label={t("backstage.fechar")} onClick={() => sheet.current?.close()}><Icon name="Fechar" /></button>
        </header>
        <div className="report-kinds" role="radiogroup" aria-labelledby="report-title">
          {KINDS.map((k) => (
            <label key={k}>
              <input type="radio" name="report-kind" checked={kind === k} onChange={() => pick(k)} />
              {t(KIND_LABEL[k])}
            </label>
          ))}
        </div>
        <label className="report-words">
          {t("report.text")}
          <textarea
            rows={3}
            maxLength={600}
            placeholder={t("report.sample")}
            value={words}
            onChange={(e) => {
              write(e.target.value);
              copy(false);
            }}
          />
        </label>
        <a className="action" href={whatsAppLink(report)} target="_blank" rel="noreferrer">{t("report.send")}</a>
        <p>{t("report.attach")}</p>
        <div className="report-more">
          <button onClick={() => saveBlob(savesFile(), "road-to-major-save.json")}>{t("report.save")}</button>
          <button onClick={() => void navigator.clipboard.writeText(report).then(() => copy(true), () => {})}>
            <span aria-live="polite">{t(copied ? "report.copied" : "report.copy")}</span>
          </button>
        </div>
        <details>
          <summary>{t("report.details")}</summary>
          <pre>{report}</pre>
          <p>{t("report.private")}</p>
        </details>
      </div>
    </dialog>
  );
}
