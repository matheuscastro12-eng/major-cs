import { useState } from "react";
import { REAL_CLUBS, getClubById } from "../data/realTeams";
import { Icon } from "./CsIcons";
import Portrait, { Logo } from "./PlayerJerseyPortrait";

const modes = [
  [
    "carreira",
    "manager",
    "Manager",
    "Comande um clube do circuito mundial.",
    "Tática",
    "Carreira de técnico",
  ],
  [
    "solo",
    "solo",
    "Jogador solo",
    "Da academia brasileira ao Tier 1.",
    "AWP",
    "Carreira de atleta",
  ],
  [
    "ut",
    "ut",
    "Ultimate Team",
    "Colecione cartas e dispute a Arena PvP.",
    "Cartas",
    "Online",
  ],
];
export function Modes({ saves }: { saves?: boolean[] }) {
  return (
    <div className="modes">
      {modes.map(([url, art, name, desc, icon, type], i) => (
        <article key={url} className={art + "Mode"}>
          <img src={"/art/mode-" + art + ".jpg"} alt="" />
          <a href={"#" + url}>
            <span className="modeIndex">
              <Icon name={icon} size={22} /> 0{i + 1}
            </span>
            <small>{type}</small>
            <h3>{name}</h3>
            <span>{desc}</span>
            <b>
              {saves ? (saves[i] ? "Continuar save" : "Novo save") : "Jogar"}{" "}
              <Icon name="Avançar" />
            </b>
          </a>
          {!i && (
            <a className="journey" href="#carreira/brasil">
              Jornada Brasil → Major
            </a>
          )}
        </article>
      ))}
    </div>
  );
}

// Recortes de capa independentes dos elencos salvos.
const covers = [
  ["furia", "KSCERATO", "yuurih", "FalleN"],
  ["vitality", "apEX", "ropz", "ZywOo"],
  ["spirit", "zont1x", "sh1ro", "donk"],
  ["falcons", "NiKo", "karrigan", "m0NESY"],
];
function Spotlight() {
  const [index, select] = useState(0);
  const [id, ...players] = covers[index];
  const club = getClubById(id)!;
  return (
    <div className="spotlight" aria-label="Clubes em destaque">
      <div className="cast" key={id}>
        {players.map((nick) => (
          <Portrait key={nick} nick={nick} displayClubId={id} size="lg" />
        ))}
      </div>
      <div className="lowerThird">
        <Logo id={id} />
        <div aria-live="polite">
          <small>Em destaque</small>
          <strong>
            {club.name} <span>#{club.vrsRank} VRS</span>
          </strong>
        </div>
        <button
          aria-label="Clube anterior"
          onClick={() => select((index + covers.length - 1) % covers.length)}
        >
          <Icon name="Voltar" />
        </button>
        <button
          aria-label="Próximo clube"
          onClick={() => select((index + 1) % covers.length)}
        >
          <Icon name="Avançar" />
        </button>
      </div>
    </div>
  );
}
export default function LandingPage() {
  return (
    <>
      <div className="hero">
        <div className="heroCopy">
          <small>
            Counter-Strike 2 <span>/</span> Temporada 2026
          </small>
          <h1>
            Road to
            <br />
            <em>Major</em>
          </h1>
          <p>
            Do primeiro veto ao último clutch.
            <br />
            Escreva seu nome na história do Major.
          </p>
          <a className="action" href="#hub">
            Entrar no hub <Icon name="Avançar" size={20} />
          </a>
        </div>
        <Spotlight />
      </div>
      <a className="ticker" href="#hltv/ranking">
        <strong>
          Circuito <em>2026</em>
        </strong>
        <span>
          {REAL_CLUBS.slice(0, 12).map((c) => (
            <Logo key={c.id} id={c.id} />
          ))}
        </span>
        <b>
          {REAL_CLUBS.length} clubes <Icon name="Avançar" />
        </b>
      </a>
      <main>
        <h2 className="division">
          Escolha seu modo <small>03 / Saves independentes</small>
        </h2>
        <Modes />
        <h2 className="division">
          Fora do servidor <small>Acesso livre</small>
        </h2>
        <div className="grid shortcuts">
          {[
            [
              "#hltv/noticias",
              "HLTV Vivo",
              "Manchetes, ranking mundial e líderes em cinco métricas.",
              "Rede",
            ],
            [
              "#hltv/hall",
              "Hall da Fama",
              "Seus maiores lances em replay 3D, grafites e stickers.",
              "MAJOR",
            ],
            [
              "#perfil",
              "Perfil",
              "Credencial, clube favorito, tema e troféus.",
              "Equipe",
            ],
          ].map(([href, name, text, icon]) => (
            <a key={href} href={href}>
              <strong>
                <Icon name={icon} size={22} />
                {name}
              </strong>
              {text}
            </a>
          ))}
        </div>
      </main>
    </>
  );
}
