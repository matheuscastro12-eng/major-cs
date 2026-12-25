import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { getClubById } from "../../data/realTeams";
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

  it("simular pede confirmação e foca em cancelar", () => {
    const save = new ManagerSave({ load: () => game, save: () => { throw Error("confirmação ausente"); } });
    for (const ask of ["DELEGATE", "REST"] as const) {
      const html = renderToStaticMarkup(<MatchDialog s={game} save={save} w={fmWeek(game)} ask={ask} close={noop} />);
      expect(html).toContain('autofocus="">' + t("depth.cancelar"));
      expect(html).toContain(t(ask === "REST" ? "cup.simRest" : "fm.sim.start") + "</button>");
    }
  });

  it.each(LOCALES.map(l => l.code))("sem antecipar o resultado e com dez jogadores no relatório em %s", (lang) => {
    const previous = getLocale();
    try {
      setLocale(lang);
      const s = F.delegateCurrentFixture(game, fixtureKey), m = s.matchHistory[0], score = `${m.scoreUser}–${m.scoreOpponent}`;
      const first = renderToStaticMarkup(<FmQuickMatch s={s} m={m} report={s.quickMatch!} close={noop} />);
      expect(first).toContain(t("fm.sim.career"));
      expect(first).toContain("0–0");
      expect(first).not.toContain(score);
      expect(first).not.toContain('class="fm-best"');
      expect(first).toContain(t("fm.sim.skip"));
      const final = renderToStaticMarkup(<FmResultScreen s={s} id={m.id} />);
      expect(final).toContain(t("cup.playNext", { tag: getClubById(F.getDayContext(s).fixture!.opponentId, s.clubs)!.tag }));
      // Com o evento encerrado, o clássico leva à coletiva.
      const over = F.delegateRestOfWeek(s.clubs.reduce((x, c) => F.shiftRivalry(x, c.id, 60, "teste"), s));
      expect(renderToStaticMarkup(<FmResultScreen s={over} id={over.matchHistory[0].id} />)).toContain("#carreira/inbox/");
      expect(final).toContain(score);
      expect(final).toContain(t("fm.sim.mvp"));
      expect(final).toContain(t("fm.sim.matchStats"));
      expect(final).toContain("#carreira/torneio/");
      expect(final.match(/scope="row"/g)).toHaveLength(10);
      expect(final.match(/data-current="true"/g)).toHaveLength(1);
      expect(final).not.toMatch(/NaN|undefined|fm\.sim\./);
    } finally {
      setLocale(previous);
    }
  });
});
