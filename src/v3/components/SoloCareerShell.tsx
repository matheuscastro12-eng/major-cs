import { useState } from "react";
import { flushSync } from "react-dom";
import * as S from "../engine/solo/soloCareer";
import { td, tk, useI18n } from "../i18n";
import { BackstageButton } from "./BackstageOverlays";
import FmNews from "./career/FmNews";
import Flag from "./Flag";
import HltvPortalPanel from "./HltvPortalPanel";
import { arrive, travel } from "./motion/screen";
import { titleOf } from "./motion/title";
import WayBack from "./motion/WayBack";
import { Logo } from "./PlayerJerseyPortrait";
import { portalNameAt } from "./portal/portalName";
import { soloWorld } from "./portal/worlds";
import Creation from "./solo/create/Creation";
import Signing from "./solo/create/Signing";
import SoloAthlete from "./solo/SoloAthlete";
import SoloGrowth from "./solo/SoloGrowth";
import SoloJourney from "./solo/SoloJourney";
import SoloMoney from "./solo/SoloMoney";
import SoloRadar from "./solo/SoloRadar";
import SoloWeek from "./solo/SoloWeek";
import { ShellHead, Tabs } from "./ui";

const STATUS: Record<S.SoloSquadStatus, string> = {
  SEM_CLUBE: tk("solo.semClube"),
  ACADEMIA: tk("roster.academia"),
  RESERVA: tk("solo.reserva"),
  TITULAR: tk("solo.titular"),
  ESTRELA: tk("solo.estrela"),
};

/** Do contrato para a primeira semana: o escudo sobe para o cabeçalho, e a semana entra em ordem. */
function enterWeek(change: () => void) {
  const main = () => document.querySelector("main");
  travel(main(), main, () => {
    flushSync(change);
    window.scrollTo(0, 0);
    const week = document.querySelector("[data-screen-in]");
    arrive(week, "in");
    titleOf(week)?.focus({ preventScroll: true });
  });
}

export default function Solo({
  s,
  set,
  nick,
  tab,
  sub,
  item,
}: {
  s: S.SoloCareerState | null;
  set: (s: S.SoloCareerState) => void;
  nick: string;
  tab: string;
  /** Seção do portal e o que ela abre: #solo/hltv/<sub>/<item>. */
  sub: string;
  item?: string;
}) {
  const { t } = useI18n(),
    /** A carreira que acabou de nascer: já está gravada, e a tela mostra o contrato até a pessoa começar. */
    [signing, hold] = useState<number | null>(null);
  if (!s) return <Creation nick={nick} sign={(born) => { hold(born.seed); set(born); }} />;
  if (signing === s.seed) return <Signing s={s} begin={() => enterWeek(() => hold(null))} />;
  const world = soloWorld(s, set),
    c = S.getSoloClub(s),
    tabs = [
      { id: "hub", label: t("solo.semana"), badge: s.pendingEvent ? 1 : 0 },
      { id: "atleta", label: t("roster.jogador") },
      { id: "evolucao", label: t("solo.habilidadesEPremios") },
      { id: "dinheiro", label: t("solo.g.money") },
      { id: "radar", label: t("solo.radarDeOlheiros"), badge: s.offers.length },
      { id: "jornada", label: t("solo.jornada") },
      { id: "hltv", label: "HLTV", badge: s.hltv.interviews.filter((i) => i.status === "ABERTA").length },
    ],
    nameOf = (href: string) => {
      const page = href.split("/")[1];
      return page === "hltv" ? portalNameAt(world, href) : (tabs.find((x) => x.id === page) ?? tabs[0]).label;
    };
  return (
    <main className="soloShell" data-shell-in>
      <ShellHead
        mark={c ? <Logo id={c.id} /> : <Flag code={s.player.nationality} />}
        label={`${c?.name ?? t("solo.mix")} · ${td(STATUS[S.getSoloSquadStatus(s)])}`}
        title={s.player.nick}
        stats={[
          [t("app.temporada"), s.season],
          [t("solo.semana"), s.week],
          ["OVR", S.getSoloOverall(s.player)],
        ]}
      >
        {world.life && <BackstageButton life={world.life} />}
      </ShellHead>
      <Tabs label={t("solo.carreiraSolo")} base="#solo/" value={tab} items={tabs} />
      <WayBack name={nameOf} />
      <div data-screen-in>
        {tab === "atleta" ? (
          <SoloAthlete s={s} />
        ) : tab === "evolucao" ? (
          <SoloGrowth s={s} set={set} />
        ) : tab === "dinheiro" ? (
          <SoloMoney s={s} set={set} />
        ) : tab === "radar" ? (
          <SoloRadar s={s} set={set} />
        ) : tab === "jornada" ? (
          <SoloJourney s={s} />
        ) : tab === "hltv" ? (
          <HltvPortalPanel world={world} base="#solo/hltv/" section={sub} itemId={item} />
        ) : (
          <>
            <SoloWeek s={s} set={set} />
            <FmNews world={world} />
          </>
        )}
      </div>
    </main>
  );
}
