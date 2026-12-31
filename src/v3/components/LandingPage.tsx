import { useI18n, td, tk } from "../i18n";
import { useState } from "react";
import { REAL_CLUBS, getClubById } from "../data/realTeams";
import { LEGAL_PATHS } from "../../legal";
import { isOpen, oneMode } from "../openModes";
import type { GameMode } from "../openModes";
import { Icon } from "./CsIcons";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import "../../legal/legal.css";

const modes = ([
  [
    "carreira",
    "manager",
    tk("app.manager"),
    tk("landing.comandeUmClubeDoCircuitoMundial"),
    "Tática",
    tk("landing.carreiraDeTecnico"),
  ],
  [
    "solo",
    "solo",
    tk("app.jogadorSolo"),
    tk("landing.daAcademiaBrasileiraAoTier1"),
    "AWP",
    tk("landing.carreiraDeAtleta"),
  ],
  [
    "ut",
    "ut",
    tk("app.ultimateTeam"),
    tk("landing.colecioneCartasEDisputeAArena"),
    "Cartas",
    tk("landing.online"),
  ],
] as const).filter(([url]) => isOpen(url));
export function Modes({ saves }: { saves?: Record<GameMode, boolean> }) {
  const { t } = useI18n();
  return (
    <div className="modes" data-one={oneMode || undefined}>
      {modes.map(([url, art, name, desc, icon, type], i) => (
        <article key={url} className={art + "Mode"}>
          <img src={"/art/mode-" + art + ".webp"} alt="" />
          <a href={"#" + url}>
            <span className="modeIndex">
              <Icon name={icon} size={22} /> {!oneMode && `0${i + 1}`}
            </span>
            <small>{td(type)}</small>
            <h3>{td(name)}</h3>
            <span>{td(desc)}</span>
            <b>
              {saves ? (saves[url] ? t("career.continuarSave") : t("landing.novoSave")) : t("landing.jogar")}{" "}
              <Icon name="Avançar" />
            </b>
          </a>
          {url === "carreira" && (
            <a className="journey" href="#carreira/brasil">{t("career.jornadaBrasilMajor")}</a>
          )}
        </article>
      ))}
    </div>
  );
}

/** As páginas do site existem em português, inglês e espanhol (src/site/words). Quem joga em outro idioma lê a em inglês. */
const ABOUT = {
  pt: { lang: "pt-BR", career: "/carreira", teams: "/times", cups: "/campeonatos" },
  es: { lang: "es", career: "/es/carrera", teams: "/es/equipos", cups: "/es/torneos" },
  en: { lang: "en", career: "/en/career", teams: "/en/teams", cups: "/en/tournaments" },
};
const aboutIn = (locale: string) => ABOUT[locale.slice(0, 2) as keyof typeof ABOUT] ?? ABOUT.en;

// Recortes de capa independentes dos elencos salvos.
const covers = [
  ["furia", "KSCERATO", "yuurih", "FalleN"],
  ["vitality", "apEX", "ropz", "ZywOo"],
  ["spirit", "zont1x", "sh1ro", "donk"],
  ["falcons", "NiKo", "karrigan", "m0NESY"],
];
function Spotlight() {
  const { t } = useI18n();
  const [index, select] = useState(0);
  const [id, ...players] = covers[index];
  const club = getClubById(id)!;
  return (
    <div className="spotlight" aria-label={t("landing.clubesEmDestaque")}>
      <div className="cast" key={id}>
        {players.map((nick) => (
          <Portrait key={nick} nick={nick} displayClubId={id} size="lg" />
        ))}
      </div>
      <div className="lowerThird">
        <Logo id={id} />
        <div aria-live="polite">
          <small>{t("landing.emDestaque")}</small>
          <strong>
            {club.name} <span>{t("landing.vrs", { vrsRank: club.vrsRank })}</span>
          </strong>
        </div>
        <button
          aria-label={t("landing.clubeAnterior")}
          onClick={() => select((index + covers.length - 1) % covers.length)}
        >
          <Icon name="Voltar" />
        </button>
        <button
          aria-label={t("landing.proximoClube")}
          onClick={() => select((index + 1) % covers.length)}
        >
          <Icon name="Avançar" />
        </button>
      </div>
    </div>
  );
}
export default function LandingPage() {
  const { t, locale } = useI18n(),
    about = aboutIn(locale);
  return (
    <>
      <div className="hero">
        <div className="heroCopy">
          <small><bdi lang="en">{t("landing.counterStrike2")}</bdi>{" "}<span>/</span>{" "}{t("landing.temporada2026")}</small>
          <h1>
            Road to
            <br />
            <em>Major</em>
          </h1>
          <p>{t("landing.doPrimeiroVetoAoUltimoClutch")}<br />{t("landing.escrevaSeuNomeNaHistoriaDo")}</p>
          <a className="action" href="#hub">{t("landing.jogar")}{" "}<Icon name="Avançar" size={20} />
          </a>
        </div>
        <Spotlight />
      </div>
      <a className="ticker" href="#draft5/ranking">
        <strong>{t("landing.circuito")}{" "}<em>2026</em>
        </strong>
        <span>
          {REAL_CLUBS.slice(0, 12).map((c) => (
            <Logo key={c.id} id={c.id} />
          ))}
        </span>
        <b>{t("landing.clubes", { count: REAL_CLUBS.length })}{" "}<Icon name="Avançar" />
        </b>
      </a>
      <main data-screen-in>
        <h2 className="division">{oneMode ? t("landing.carreiraDeTecnico") : <>{t("landing.escolhaSeuModo")}{" "}<small>{t("landing.03SavesIndependentes")}</small></>}
        </h2>
        <Modes />
        <h2 className="division">{t("landing.foraDoServidor")}{" "}<small>{t("landing.acessoLivre")}</small>
        </h2>
        <div className="grid shortcuts">
          {[
            [
              "#draft5/noticias",
              t("app.hltvVivo"),
              t("landing.manchetesRankingMundialELideresEm"),
              "Rede",
            ],
            [
              "#draft5/hall",
              t("app.hallDaFama"),
              t("landing.seusMaioresLancesEmReplay3d"),
              "MAJOR",
            ],
            [
              "#perfil",
              t("career.perfil"),
              t("landing.credencialClubeFavoritoTemaETrofeus"),
              "Equipe",
            ],
          ].map(([href, name, text, icon]) => (
            <a key={href} href={href}>
              <strong>
                <Icon name={icon} size={22} />
                {name}
              </strong>
              {td(text)}
            </a>
          ))}
        </div>
        <div className="capFoot">
          <p className="credits">{t("landing.creditos")}</p>
          <nav aria-label={t("landing.informacoesLegais")}>
            <a href={about.career} hrefLang={about.lang}>{t("landing.sobreCarreira")}</a>
            <a href={about.teams} hrefLang={about.lang}>{t("landing.times")}</a>
            <a href={about.cups} hrefLang={about.lang}>{t("landing.campeonatos")}</a>
            <a href={LEGAL_PATHS.terms} hrefLang="pt-BR">{t("landing.termos")}</a>
            <a href={LEGAL_PATHS.privacy} hrefLang="pt-BR">{t("landing.privacidade")}</a>
            <a href={LEGAL_PATHS.refund} hrefLang="pt-BR">{t("landing.reembolso")}</a>
          </nav>
        </div>
      </main>
    </>
  );
}
