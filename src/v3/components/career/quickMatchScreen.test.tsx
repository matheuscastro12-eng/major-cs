import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { quiet } from "../../engine/career/depth/testKit";
import FmPreMatchScreen from "./FmPreMatchScreen";
import FmQuickMatch from "./FmQuickMatch";
import FmResultScreen from "./FmResultScreen";
import MatchDialog from "./MatchDialog";
import { fmWeek } from "./fmWeek";
import { ManagerSave } from "./managerSave";

const monday = quiet(F.createFmCareer("furia"));
const game = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>(s => F.stepCareerDay(s).state, monday);
const fixtureKey = F.getDayContext(game).fixture!.key;
const noop = () => {};

describe("pré-jogo e relatório", () => {
  it("só oferece simulação no dia do jogo", () => {
    const preview = (s: F.FmCareerState) => renderToStaticMarkup(
      <FmPreMatchScreen s={s} set={noop} fixtureKey={fixtureKey} w={fmWeek(s)} onAsk={noop} onVeto={noop} />
    );
    expect(preview(monday)).not.toContain(t("fm.sim.title"));
    expect(preview(game)).toContain(t("fm.sim.title"));
    expect(preview(F.delegateCurrentFixture(game, fixtureKey))).not.toContain(t("fm.sim.start"));
  });

  it("as duas saídas perguntam pelo veto parcial antes da confirmação e focam em cancelar", () => {
    function ask(s: F.FmCareerState, kind: "PLAY" | "DELEGATE") {
      const save = new ManagerSave({ load: () => s, save: () => { throw Error("confirmação ausente"); } });
      return renderToStaticMarkup(<MatchDialog s={s} set={noop} save={save} w={fmWeek(s)} ask={kind} close={noop} />);
    }
    const partial = F.stepFmVeto(game, "de_mirage");
    for (const kind of ["PLAY", "DELEGATE"] as const) {
      const first = ask(partial, kind);
      expect(first).toContain(t("fm.match.vetoTitle"));
      expect(first).toContain("#carreira/tatica/de_nuke/veto");
      expect(first).toContain(t("fm.match.useMap", { map: "Nuke" }));
      expect(first).not.toContain(t("fm.sim.start"));
      expect(first).toContain('autofocus="">' + t("depth.cancelar"));
    }
    const final = ask(game, "DELEGATE");
    expect(final).toContain('autofocus="">' + t("depth.cancelar"));
    expect(final).toContain(t("fm.sim.start"));
  });

  it.each(LOCALES.map(l => l.code))("sem antecipar o resultado e com dez jogadores no relatório em %s", (lang) => {
    const previous = getLocale();
    try {
      setLocale(lang);
      const s = F.delegateCurrentFixture(game, fixtureKey), m = s.matchHistory[0];
      const first = renderToStaticMarkup(<FmQuickMatch s={s} m={m} report={s.quickMatch!} close={noop} />);
      expect(first).toContain(t("fm.sim.career"));
      expect(first).toContain("0–0");
      expect(first).not.toContain("13–6");
      expect(first).not.toContain('class="fm-best"');
      expect(first).toContain(t("fm.sim.skip"));
      const final = renderToStaticMarkup(<FmResultScreen s={s} id={m.id} />);
      expect(final).toContain("13–6");
      expect(final).toContain(t("fm.sim.mvp"));
      expect(final).toContain(t("fm.sim.matchStats"));
      expect(final).toContain("#carreira/torneio/");
      expect(final).toContain("#carreira/inbox/");
      expect(final.match(/scope="row"/g)).toHaveLength(10);
      expect(final.match(/data-current="true"/g)).toHaveLength(1);
      expect(final).not.toMatch(/NaN|undefined|fm\.sim\./);
    } finally {
      setLocale(previous);
    }
  });
});
