// Uma matéria, uma partida, um time ou um jogador, sem o resto do portal em volta: é o que abre por cima de outra tela.
import ArticlePage from "./ArticlePage";
import MatchPage from "./MatchPage";
import PlayerPage from "./PlayerPage";
import TeamPage from "./TeamPage";
import type { PortalWorld } from "./worlds";
import "./hltv.css";

export default function PortalItem(at: { world: PortalWorld; base: string; section: string; id: string }) {
  switch (at.section) {
    case "noticia":
      return <ArticlePage {...at} />;
    case "partida":
      return <MatchPage {...at} />;
    case "time":
      return <TeamPage {...at} />;
    case "jogador":
      return <PlayerPage {...at} />;
    default:
      return null;
  }
}
