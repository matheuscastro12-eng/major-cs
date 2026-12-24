import { Component } from "react";
import type { ReactNode } from "react";
import { BUILD } from "../../build";
import { t } from "../../i18n";
import { saveBlob } from "../shareCard";
import ReportDialog from "./ReportDialog";
import { savedColorMode, savesFile, setSavesAside } from "./reportText";
import { isStale, openReport } from "./trouble";
import "./report.css";

/** Uma tela que quebra vira esta, em vez de uma página em branco. O jogo volta dos saves, que já estão gravados. */
export default class CrashGuard extends Component<{ children: ReactNode }, { error: unknown; broken: boolean; times: number }> {
  state = { error: null, broken: false, times: 0 };
  static getDerivedStateFromError = (error: unknown) => ({ error, broken: true });
  /** O endereço em que quebrou. */
  private at = "";
  componentDidMount() {
    addEventListener("hashchange", this.leave);
  }
  componentWillUnmount() {
    removeEventListener("hashchange", this.leave);
  }
  componentDidCatch() {
    this.at = location.hash;
    this.setState(({ times }) => ({ times: times + 1 }));
  }
  /** O Voltar do navegador também sai daqui: endereço novo, tela nova. */
  private leave = () => {
    if (this.state.broken && location.hash !== this.at) this.setState({ broken: false });
  };
  private toHub = () => {
    location.hash = "#hub";
    this.setState({ broken: false });
  };
  private startClean = () => {
    saveBlob(savesFile(), "road-to-major-save.json");
    setSavesAside();
    location.hash = "#hub";
    // O arquivo precisa de um instante para sair antes de a página ir embora.
    setTimeout(() => location.reload(), 600);
  };
  render() {
    if (!this.state.broken) return this.props.children;
    const { error, times } = this.state,
      stale = isStale(error);
    return (
      <div className="rtm crash" data-color-mode={savedColorMode()}>
        <main role="alert">
          <h1>{t(stale ? "crash.stale" : "crash.title")}</h1>
          <p>{t(stale ? "crash.staleText" : "crash.text")}</p>
          <div>
            {!stale && <button className="action" onClick={this.toHub}>{t("crash.hub")}</button>}
            <button className={stale ? "action" : undefined} onClick={() => location.reload()}>{t("crash.reload")}</button>
            {BUILD.alpha && !stale && <button onClick={openReport}>{t("report.open")}</button>}
          </div>
          {times > 1 && !stale && (
            <section>
              <p>{t("crash.again")}</p>
              <button onClick={this.startClean}>{t("crash.clean")}</button>
            </section>
          )}
        </main>
        <ReportDialog />
      </div>
    );
  }
}
