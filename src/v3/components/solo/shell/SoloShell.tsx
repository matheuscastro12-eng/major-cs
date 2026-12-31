// A casca do Road to Pro: menu do atleta, barra da semana e a página. É a mesma do Manager, com a vida de um jogador dentro.
import { useEffect, useRef } from "react";
import type { ReactNode, Ref } from "react";
import { getOpponentScore, getUserScore } from "../../../engine/liveMatch";
import * as S from "../../../engine/solo/soloCareer";
import { SEASON_WEEKS } from "../../../data/tournaments";
import { getClubById } from "../../../data/realTeams";
import { td, useI18n } from "../../../i18n";
import { Icon } from "../../CsIcons";
import FmNews from "../../career/FmNews";
import HltvPortalPanel from "../../HltvPortalPanel";
import HouseVeto from "../../HouseVeto";
import { watchSpot } from "../../motion/over";
import WayBack from "../../motion/WayBack";
import Portrait from "../../PlayerJerseyPortrait";
import { portalNameAt } from "../../portal/portalName";
import { soloWorld } from "../../portal/worlds";
import CareerBook from "../glory/CareerBook";
import TrophyRoom from "../glory/TrophyRoom";
import PhoneScreen from "../life/PhoneScreen";
import RoomScreen from "../life/RoomScreen";
import SoloAthlete from "../SoloAthlete";
import SoloGrowth from "../SoloGrowth";
import SoloMoney from "../SoloMoney";
import SoloRadar from "../SoloRadar";
import SoloTurn from "../SoloTurn";
import SoloWeek from "../SoloWeek";
import type { SoloPanel } from "../SoloWeek";
import { soloDays } from "./soloDays";
import SoloNav from "./SoloNav";
import { pageOf, soloPageName } from "./soloPages";
import SoloRuler from "./SoloRuler";
import { useSoloWeek } from "./useSoloWeek";
import type { SoloWeekHand } from "./useSoloWeek";
import "./pro.css";

export type SoloTools = {
  /** Arena, tema, idioma e áudio da raiz: moram no rodapé do menu. */
  controls?: ReactNode;
  profile?: ReactNode;
  account?: ReactNode;
};

/** O que o comando vai fazer, em uma linha: o treino que o coach quer, o adversário, a semana que vem. */
function aboutStep(s: S.SoloCareerState, w: SoloWeekHand, t: ReturnType<typeof useI18n>["t"]): string {
  switch (w.command?.step) {
    case "RESUME": return s.liveMatch ? `${getUserScore(s.liveMatch)}–${getOpponentScore(s.liveMatch)}` : "";
    case "COACH": return S.suggestSoloRoutine(s).map((a) => td(S.SOLO_ACTIONS[a].label)).join(" · ");
    case "PLAY": return td(S.getSoloFixture(s)?.opponentName ?? "");
    case "OFFER": return w.ask?.kind === "OFERTA" ? w.ask.offer.clubName : "";
    case "ADVANCE": return t("rp.week.title", { n: s.week >= SEASON_WEEKS ? 1 : s.week + 1 });
    default: return t("rp.week.title", { n: s.week });
  }
}

/** O comando da semana, sempre no mesmo canto. Na pergunta aberta, a escolha é a própria resposta: aqui só cabe adiar. */
function MainButton({ s, w, main }: { s: S.SoloCareerState; w: SoloWeekHand; main: Ref<HTMLButtonElement> }) {
  const { t } = useI18n(),
    { command } = w;
  if (!command)
    return w.quiet ? (
      <button className="fm-continue" data-wait onClick={(e) => e.detail < 2 && w.press(w.quiet!)}>
        <span>{w.text(w.quiet)}</span>
      </button>
    ) : null;
  return (
    <button
      ref={main}
      className="fm-continue"
      data-command={command.step ?? "GO"}
      // O segundo clique do mesmo gesto e a tecla presa não valem na cena de chegada.
      onClick={(e) => e.detail < 2 && command.run()}
      onKeyDown={(e) => e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault()}
    >
      <span>{command.verb}<span className="fm-subtitle">{aboutStep(s, w, t)}</span></span>
      <span aria-hidden="true"><Icon name="Avançar" size={24} /></span>
    </button>
  );
}

export default function SoloShell({ s, set, tab, sub, item, controls, profile, account }: SoloPanel & SoloTools & { tab: string; sub: string; item?: string }) {
  const { t } = useI18n(),
    page = pageOf(tab),
    world = soloWorld(s, set),
    w = useSoloWeek(s, set, { hub: page === "hub", radar: page === "radar" }),
    { refs: { title, asked, main } } = w,
    work = useRef<HTMLElement>(null),
    drawer = useRef<HTMLDialogElement>(null),
    fixture = S.getSoloFixture(s),
    played = S.hasPlayedSoloWeek(s) ? s.history.at(0)?.fixture : undefined,
    rival = getClubById((played ?? fixture)?.opponentId ?? "")?.tag,
    { now, days } = soloDays(s, w.beat, w.ask);
  // Escolheu no menu: ele sai antes de a página trocar.
  useEffect(() => watchSpot(() => drawer.current?.close()), []);
  // A partida acabou, e a mesma tela virou o resultado: ele começa pelo alto.
  const last = s.history[0]?.id;
  useEffect(() => void work.current?.scrollTo(0, 0), [last]);
  const nameOf = (href: string) => {
      const to = pageOf(href.split("/")[1]);
      return to === "hltv" ? portalNameAt(world, href) : soloPageName(to);
    },
    counts = {
      hub: s.pendingEvent ? 1 : 0,
      celular: world.life?.immersion.phone.messages.filter((m) => !m.read).length ?? 0,
      radar: s.offers.length,
      hltv: s.hltv.interviews.filter((i) => i.status === "ABERTA").length,
    },
    nav = <SoloNav s={s} page={page} counts={counts} controls={controls} profile={profile} account={account} />,
    event = (played ?? fixture)?.tournamentName;
  return (
    <div className="fm-shell pro-shell" data-shell-in data-page={page}>
      <a className="fm-skip" href="#fm-work" onClick={(e) => { e.preventDefault(); work.current?.focus(); }}>{t("career.irParaOConteudo")}</a>
      <aside className="fm-sidebar" aria-label={t("rp.shell.menu")}>{nav}</aside>
      <div className="fm-topbar" role="banner" aria-label={t("career.barraDaSemana")}>
        <button className="fm-menu" aria-label={t("career.abrirMenu")} onClick={() => drawer.current?.showModal()}><Icon name="Menu" size={22} /></button>
        <WayBack name={nameOf} />
        <div className="fm-when">
          <span className="fm-compact-crest pro-face" aria-hidden="true"><Portrait size="sm" nick={s.player.nick} displayClubId={s.contract?.clubId ?? ""} /></span>
          <small>{t("app.temporada")} {s.season} · {t("rp.week.title", { n: s.week })}</small>
          <b>{event ? td(event) : t("hub.semanaSemPartida")}</b>
        </div>
        <SoloRuler week={S.soloAbsWeek(s)} now={now} days={days} rival={rival} />
        <MainButton s={s} w={w} main={main} />
      </div>
      <main className="fm-work soloShell" id="fm-work" ref={work} tabIndex={-1} data-screen-in>
        {page === "celular" ? <PhoneScreen s={s} set={set} />
          : page === "atleta" ? <SoloAthlete s={s} set={set} />
          : page === "evolucao" ? <SoloGrowth s={s} set={set} />
          : page === "dinheiro" ? <SoloMoney s={s} set={set} />
          : page === "vestiario" ? <RoomScreen s={s} set={set} />
          : page === "radar" ? <SoloRadar s={s} set={set} />
          : page === "jornada" ? <CareerBook s={s} />
          : page === "trofeus" ? <TrophyRoom s={s} />
          : page === "hltv" ? <HltvPortalPanel world={world} base="#solo/draft5/" section={sub} itemId={item} />
          : <SoloWeek s={s} w={w} title={title} asked={asked}><FmNews world={world} /></SoloWeek>}
      </main>
      <dialog ref={drawer} className="sheet fm-drawer" aria-label={t("rp.shell.menu")} onClick={(e) => e.target === drawer.current && drawer.current?.close()}>
        <button className="fm-drawer-close" aria-label={t("career.fecharMenu")} onClick={() => drawer.current?.close()}><Icon name="Fechar" size={20} /></button>
        {nav}
      </dialog>
      {w.past && <SoloTurn s={s} from={w.past} onDone={w.arrive} />}
      {w.veto && <HouseVeto {...w.veto} id={w.week} close={w.closeVeto} onReady={w.play} />}
    </div>
  );
}
