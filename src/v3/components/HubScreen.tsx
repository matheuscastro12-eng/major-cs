import { useI18n, td, formatNumber } from "../i18n";
import HubNotes from "./account/HubNotes";
import { Icon } from "./CsIcons";
import * as F from "../engine/career/fmCareer";
import * as S from "../engine/solo/soloCareer";
import { pickCover } from "../engine/hltv/hltvEngine";
import type { UtState } from "../engine/ut/types";
import { oneMode } from "../openModes";
import { Modes } from "./LandingPage";
import { Logo } from "./PlayerJerseyPortrait";
import { headlineOf } from "./portal/tale";

/** Os saves dos modos abertos, e um caminho curto para o que continua de onde parou. */
export default function HubScreen({
  fm,
  solo,
  ut,
}: {
  fm: F.FmCareerState | null;
  solo: S.SoloCareerState | null;
  ut: UtState | null;
}) {
  const { t } = useI18n();
  const club = fm && F.getUserClub(fm),
    rival = fm && F.getNextFmOpponent(fm),
    played = fm && F.getDayContext(fm).record,
    soloClub = solo && S.getSoloClub(solo),
    goal = solo && S.getSoloNextGoal(solo),
    story = fm ? pickCover(fm.hltv.articles, F.absWeek(fm)) : solo && pickCover(solo.hltv.articles, S.soloAbsWeek(solo)),
    // O Hall mora na carreira. Sem nenhuma, o portal explica como abrir uma.
    portal = [
      {
        href: "#draft5/noticias",
        name: t("app.hltvVivo"),
        text: story ? headlineOf(story) : t("hub.noticiasRankingMundialELideresDo"),
      },
      {
        href: "#draft5/pickem",
        name: t("hltv.pickEm"),
        text: t("hub.monteACartelaDoProximoMajor"),
      },
      {
        href: "#draft5/hall",
        name: t("app.hallDaFama"),
        text: t("hub.replaysGrafitesEStickersDaCarreira"),
      },
      {
        href: "#perfil",
        name: t("career.perfil"),
        text: t("hub.credencialTitulosEConquistas"),
      },
    ];
  return (
    <>
      <h2 className="division">{oneMode ? t("landing.carreiraDeTecnico") : <>{t("hub.modosDeJogo")}{" "}<small>{t("hub.tresSavesIndependentes")}</small></>}
        {fm && <a className="saves-link" href="#carreira/saves">{t("saves.menu")}</a>}
        {fm && <a className="saves-link" href="#carreira/novo">{t("saves.new")}</a>}
      </h2>
      <Modes saves={{ carreira: !!fm, solo: !!solo, ut: !!ut }} />
      {(fm || solo || ut) && (
        <div className="grid resume">
          {fm && club && (
            <a href={fm.liveMatch ? "#carreira/partida" : "#carreira/hub"}>
              <small>{t("hub.managerSSemana", { season: fm.season, week: fm.week })}</small>
              <strong>
                <span className="hub-crest" data-travel={`escudo-${club.id}`}><Logo id={club.id} clubs={fm.clubs} /></span> {club.name}
              </strong>
              {fm.liveMatch ? t("hub.partidaAbertaRetomar") : played ? `${club.tag} ${played.scoreUser}–${played.scoreOpponent} ${played.opponentName}` : rival ? t("hub.proximo", { name: rival.name }) : t("hub.semanaSemPartida")}
            </a>
          )}
          {solo && (
            <a href={solo.liveMatch ? "#solo/partida" : "#solo/hub"}>
              <small>{t("hub.jogadorSoloSSemana", { season: solo.season, week: solo.week })}</small>
              <strong>
                {soloClub && <Logo id={soloClub.id} />} {solo.player.nick}
              </strong>
              {solo.liveMatch ? t("hub.partidaAbertaRetomar") : goal ? t("hub.proximoDegrau", { label: td(goal.label) }) : t("hub.jornadaCompleta")}
            </a>
          )}
          {ut && (
            <a href={ut.liveMatch ? "#ut/partida" : "#ut/hub"}>
              <small>{t("app.ultimateTeam")}</small>
              <strong>{ut.clubName}</strong>
              {ut.liveMatch ? t("hub.partidaAbertaRetomar") : t("hub.moedasElo", { utCoins: formatNumber(ut.utCoins), elo: ut.arena?.elo ?? ut.elo })}
            </a>
          )}
        </div>
      )}
      <HubNotes has={!!(fm || solo || ut)} />
      <h2 className="division">{t("hub.oMundoDoCs")}</h2>
      <div className="grid shortcuts">
        {portal.map((l, index) => (
          <a key={l.href} href={l.href}>
            <strong>
              <Icon
                name={["Rede", "RMR", "MAJOR", "Equipe"][index]}
                size={22}
              />
              {l.name}
            </strong>
            {td(l.text)}
          </a>
        ))}
      </div>
    </>
  );
}
