import { Icon } from "./CsIcons";
import * as F from "../engine/career/fmCareer";
import * as S from "../engine/solo/soloCareer";
import type { UtState } from "../engine/ut/types";
import { Modes } from "./LandingPage";
import { Logo } from "./PlayerJerseyPortrait";

/** Três saves separados, e um caminho curto para o que continua de onde parou. */
export default function HubScreen({
  fm,
  solo,
  ut,
}: {
  fm: F.FmCareerState | null;
  solo: S.SoloCareerState | null;
  ut: UtState | null;
}) {
  const club = fm && F.getUserClub(fm),
    rival = fm && F.getNextFmOpponent(fm),
    soloClub = solo && S.getSoloClub(solo),
    goal = solo && S.getSoloNextGoal(solo),
    // O Hall mora na carreira. Sem nenhuma, o portal explica como abrir uma.
    portal = [
      {
        href: "#hltv/noticias",
        name: "HLTV Vivo",
        text:
          (fm ?? solo)?.hltv.articles[0]?.headline ??
          "Notícias, ranking mundial e líderes do circuito.",
      },
      {
        href: "#hltv/pickem",
        name: "Pick'Em",
        text: "Monte a cartela do próximo Major.",
      },
      {
        href: "#hltv/hall",
        name: "Hall da Fama",
        text: "Replays, grafites e stickers da carreira.",
      },
      {
        href: "#perfil",
        name: "Perfil",
        text: "Credencial, títulos e conquistas.",
      },
    ];
  return (
    <>
      <h2 className="division">
        Modos de jogo <small>Três saves independentes</small>
      </h2>
      <Modes saves={[!!fm, !!solo, !!ut]} />
      {(fm || solo || ut) && (
        <div className="grid resume">
          {fm && club && (
            <a href={fm.liveMatch ? "#carreira/partida" : "#carreira/hub"}>
              <small>
                Manager / S{fm.season} semana {fm.week}
              </small>
              <strong>
                <Logo id={club.id} clubs={fm.clubs} /> {club.name}
              </strong>
              {fm.liveMatch
                ? "Partida aberta. Retomar."
                : rival
                  ? `Próximo: ${rival.name}`
                  : "Semana sem partida"}
            </a>
          )}
          {solo && (
            <a href={solo.liveMatch ? "#solo/partida" : "#solo/hub"}>
              <small>
                Jogador solo / S{solo.season} semana {solo.week}
              </small>
              <strong>
                {soloClub && <Logo id={soloClub.id} />} {solo.player.nick}
              </strong>
              {solo.liveMatch
                ? "Partida aberta. Retomar."
                : goal
                  ? `Próximo degrau: ${goal.label}`
                  : "Jornada completa"}
            </a>
          )}
          {ut && (
            <a href={ut.liveMatch ? "#ut/partida" : "#ut/hub"}>
              <small>Ultimate Team</small>
              <strong>{ut.clubName}</strong>
              {ut.liveMatch
                ? "Partida aberta. Retomar."
                : `${ut.utCoins.toLocaleString("pt-BR")} moedas / ${ut.arena?.elo ?? ut.elo} ELO`}
            </a>
          )}
        </div>
      )}
      <h2 className="division">O mundo do CS</h2>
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
            {l.text}
          </a>
        ))}
      </div>
    </>
  );
}
