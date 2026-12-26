// Do pré-jogo ao resultado: o mesmo jogo passa de tela em tela, e cada tela tem um jeito só de seguir.
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { playSeries, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { matchStory } from "../../engine/matchStory";
import { getLocale, setLocale } from "../../i18n";
import MatchFinale from "../MatchFinale";
import MatchLoading from "../MatchLoading";
import FmPreMatchScreen from "./FmPreMatchScreen";
import FmResultScreen from "./FmResultScreen";
import FmVetoStage from "./FmVetoStage";
import { fmHref } from "./fmRoutes";
import { fmWeek } from "./fmWeek";
import { afterMatch } from "./pageName";
import SeriesMaps from "./SeriesMaps";

// Com movimento reduzido, o placar final já entra parado.
vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
const locale = getLocale();
beforeAll(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const noop = () => {},
  html = (page: ReactNode) => renderToStaticMarkup(page),
  /** As peças que a troca de tela leva de uma para a outra. */
  pieces = (page: ReactNode) => [...html(page).matchAll(/data-travel="([^"]+)"/g)].map(([, key]) => key).sort();
const day = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((s) => F.stepCareerDay(s).state, quiet(F.createFmCareer("furia"))),
  { key, opponentId } = F.getDayContext(day).fixture!,
  vetoed = Array.from({ length: 7 }).reduce<F.FmCareerState>((s) => (s.veto.completed ? s : F.stepFmVeto(s, F.suggestVetoMap(s)!)), day),
  crests = [`escudo-${day.userClubId}`, `escudo-${opponentId}`].sort(),
  before = (s: F.FmCareerState) => <FmPreMatchScreen s={s} set={noop} fixtureKey={key} w={fmWeek(s)} onAsk={noop} onVeto={noop} />;
/** O placar final de uma partida que o assistente jogou. */
function Finale({ s, series, to }: { s: F.FmCareerState; series?: { user: number; opponent: number; bestOf: number }; to?: string }) {
  const report = s.quickMatch!;
  return (
    <MatchFinale
      m={{
        mapId: "de_mirage", event: "Evento", story: matchStory(F.quickRounds(report))!, mvpId: report.mvpId,
        sides: [{ id: s.userClubId, tag: "FURIA" }, { id: opponentId, tag: "ELES" }], lines: report.lines.map((l) => ({ ...l, id: l.playerId })),
      }}
      onDone={noop} doneLabel="Continuar" doneTo={to} series={series}
    />
  );
}

describe("do pré-jogo ao resultado", () => {
  it("os escudos estão em todas as telas; o mapa vai do cartaz ao carregamento, e o placar, do fim da partida à série", () => {
    const veto = <FmVetoStage s={day} set={noop} w={fmWeek(day)} next="PLAY" onReady={noop} close={noop} />,
      match = F.playCurrentFixture(vetoed, key).liveMatch!,
      load = <MatchLoading m={match} home="furia" tag="FURIA" exit={noop}>{null}</MatchLoading>,
      s = F.delegateCurrentFixture(day, key),
      finale = <Finale s={s} />;
    expect(pieces(before(day))).toEqual(crests);
    expect(pieces(veto)).toEqual(crests);
    expect(pieces(before(vetoed))).toEqual([...crests, "mapa"]);
    expect(pieces(load)).toEqual([...crests, "mapa"]);
    expect(pieces(finale)).toEqual([...crests, "placar"]);
    expect(pieces(<SeriesMaps bestOf={3} maps={[{ mapId: "de_nuke", scoreUser: 9, scoreOpponent: 13 }, { mapId: "de_mirage", scoreUser: 13, scoreOpponent: 3 }]} order={["de_nuke", "de_mirage", "de_train"]} />)).toEqual(["placar"]);
    // Cada tela diz onde o jogo está nela: é daí que as peças saem e é aí que chegam.
    for (const page of [before(day), load, finale]) expect(html(page).match(/data-travel-from="jogo"/g)).toHaveLength(1);
  });

  it("depois da partida vem o mapa que falta, o outro jogo de hoje, a Visão Geral ou o balanço, e o botão diz qual", () => {
    /** Um mapa ganho na partida aberta. */
    const winMap = (s: F.FmCareerState) => {
      const live = F.startFmCareerMatch(s), m = live.liveMatch!, tr = m.userSide === "TR";
      return F.finishFmCareerMatch(live, { ...m, scoreTR: tr ? 13 : 7, scoreCT: tr ? 7 : 13, finished: true, winner: "USER" });
    };
    let s = vetoed;
    while (F.currentFixtureNode(s)!.bestOf === 1) s = playSeries(s, true);
    const open = winMap(s), now = F.getDayContext(open).fixture!;
    expect(afterMatch(open)).toEqual({ href: fmHref("pre-jogo", now.key), name: "Mapa 2 de 3" });
    const seen = new Set<string>();
    for (let n = 0; n < 12 && !F.hasPlayedThisWeek(s); n++) {
      s = playSeries(s, true);
      const { href, name } = afterMatch(s), next = F.getDayContext(s).fixture;
      // Campeonato encerrado: a Visão Geral abre com o balanço dele, e o botão avisa.
      if (href === "#carreira/hub") expect(name).toBe(F.cupWaits(s) ? "Balanço do campeonato" : "Visão Geral");
      else expect([href, name]).toEqual([fmHref("pre-jogo", next!.key), `Próximo jogo: ${s.clubs.find((c) => c.id === next!.opponentId)!.tag}`]);
      seen.add(name.split(":")[0]);
    }
    expect([...seen].sort()).toEqual(["Balanço do campeonato", "Próximo jogo"]);
  });

  it("série aberta leva o placar do mapa adiante; série fechada, o da série", () => {
    const s = F.delegateCurrentFixture(day, key),
      carries = (page: string) => /data-travel="placar"[^>]*>(?:<span>)?(\d+)/.exec(page)![1],
      open = html(<Finale s={s} series={{ user: 1, opponent: 0, bestOf: 3 }} to="Mapa 2 de 3" />),
      over = html(<Finale s={s} series={{ user: 2, opponent: 1, bestOf: 3 }} to="Visão Geral" />);
    for (const page of [open, over]) expect(page.match(/data-travel="placar"/g)).toHaveLength(1);
    expect(open).toMatch(/<strong[^>]*data-travel="placar"/);
    expect(carries(over)).toBe("2");
    expect(open).toContain("FURIA <span>1–0</span> ELES");
    expect(over).toContain("Continuar<small>Visão Geral</small>");
  });

  it("o pré-jogo não repete o botão da barra, e o cartaz vem antes do caminho no evento", () => {
    for (const s of [day, vetoed]) {
      const page = html(before(s));
      expect(page).not.toContain("fm-cta");
      expect(page.indexOf("fm-hero")).toBeLessThan(page.indexOf("cup-path"));
    }
  });

  it("o resultado marca no caminho a partida que se está lendo, e não a próxima", () => {
    const s = F.delegateRestOfWeek(day),
      cup = s.matchHistory.filter((m) => m.competitionId === s.matchHistory[0].competitionId);
    expect(cup.length).toBeGreaterThan(1);
    for (const m of cup) {
      const here = [...html(<FmResultScreen s={s} id={m.id} />).matchAll(/<a [^>]*aria-current="page"[^>]*>/g)].map(([a]) => a);
      expect(here).toHaveLength(1);
      expect(here[0]).toContain(m.id);
    }
  });
});
