import { I18nProvider, useI18n, td } from "./i18n";
import { useEffect, useState, lazy, Suspense } from "react";
import type { CSSProperties } from "react";
import { Icon } from "./components/CsIcons";
import type { LiveMatchState } from "./types";
import * as P from "./engine/profile";
import * as F from "./engine/career/fmCareer";
import * as S from "./engine/solo/soloCareer";
import * as U from "./engine/ut/utEngine";
import * as V from "./engine/veteran";
import { isDesktopLauncherMode } from "../desktop/tauriBridge";
import { computeHltvPostMatchSummary } from "./engine/liveMatch";
import { VENUE_THEMES } from "./data/tournaments";
import { setMuted } from "./audio/soundEngine";
import LanguageSelector from "./components/LanguageSelector";
import Landing from "./components/LandingPage";
import Hub from "./components/CentralHub";
import Profile from "./components/ProfileScreen";
import Manager from "./components/CareerFmShell";
import Solo from "./components/SoloCareerShell";
import UT from "./components/UltimateTeamShell";
import Portal from "./components/HltvPortalPanel";
import { fmWorld, previewWorld, soloWorld } from "./components/portal/worlds";
import { cardSticker } from "./components/ut/adapters";
import type { LiveLife } from "./components/LiveMatchScreen";
import "./styles/cabine.css";
const Live = lazy(() => import("./components/LiveMatchScreen"));
const VeteranNotice = lazy(() => import("./components/VeteranNotice"));
function earnedBy(s: S.SoloCareerState | null, u: U.UtState | null) {
  const earned = new Set<P.AchievementId>();
  if (s?.contract && s.contract.rolePromise !== "ACADEMIA")
    earned.add("PRIMEIRO_CONTRATO");
  for (const a of s?.awards ?? []) {
    if (a.kind === "MVP_MAJOR") earned.add("MVP_DO_MAJOR");
    if (a.kind === "HLTV_TOP20") {
      earned.add("TOP_20_HLTV");
      if (a.rank === 1) earned.add("NUMERO_1_DO_MUNDO");
    }
  }
  if (u) {
    if (Object.values(u.completedSbcs).some(Boolean))
      earned.add("PRIMEIRO_DME");
    if (U.computeUtChemistry(U.getActiveSquad(u)).total === 33)
      earned.add("QUIMICA_PERFEITA");
    if (u.clubCards.some((c) => c.rarity === "LENDA"))
      earned.add("CARTA_LENDA");
  }
  return [...earned];
}
export default function RoadToMajorV3() {
  return (
    <I18nProvider>
      <Game />
    </I18nProvider>
  );
}
function Game() {
  const { t } = useI18n();
  const [hash, route] = useState(location.hash),
    [p, profile] = useState(() => P.loadProfile()),
    [f, fm] = useState(() => F.loadFmCareer()),
    [s, solo] = useState(() => S.loadSoloCareer()),
    [u, ut] = useState(() => U.loadUtState()),
    [vet, veteran] = useState(() => V.loadVeteran()),
    [vetTry, askAgain] = useState(0),
    [vetFailed, vetFail] = useState(false),
    // Com as duas carreiras salvas, o portal do Hub mostra uma de cada vez.
    [lens, see] = useState<"carreira" | "solo">("carreira");
  const [mode, tab = "hub", sub = ""] = hash.slice(1).split("/");
  useEffect(() => {
    function change() {
      route(location.hash);
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    P.saveProfile(p);
    setMuted(p.audioMuted);
  }, [p]);
  useEffect(() => {
    if (f) F.saveFmCareer(f);
  }, [f]);
  useEffect(() => {
    if (s) S.saveSoloCareer(s);
  }, [s]);
  useEffect(() => {
    if (u) U.saveUtState(u);
  }, [u]);
  // Depois do clube: se a aba fechar aqui, o clube já lembra que recebeu.
  useEffect(() => {
    if (vet) V.saveVeteran(vet);
  }, [vet]);
  const claimId = vet?.pack === "PENDENTE" ? vet.claimId : null;
  useEffect(() => {
    if (!claimId) return;
    let active = true;
    import("./engine/veteranClient")
      .then((m) => m.claimVeteran(claimId))
      .catch(() => ({ kind: "FALHA" }) as const)
      .then((answer) => {
        if (!active) return;
        vetFail(answer.kind === "FALHA");
        veteran((old) => old && V.applyVeteranAnswer(old, answer));
      });
    return () => {
      active = false;
    };
  }, [claimId, vetTry]);
  // O prêmio entra assim que houver clube do Ultimate, no mesmo render.
  if (u && vet) {
    const gift = V.deliverVeteran(u, vet);
    if (gift.ut !== u) ut(gift.ut);
    if (gift.veteran !== vet) veteran(gift.veteran);
  }
  // Conquista vem do save, não de um evento: entra no perfil no mesmo render em que aparece.
  const due = earnedBy(s, u).filter((id) => !p.achievements[id]);
  if (due.length) profile(due.reduce((v, id) => P.unlockAchievement(v, id), p));
  const edit = (v: P.ProfilePatch) => profile(P.updateProfile(p, v));
  const toggleMute = () => edit({ audioMuted: !p.audioMuted });
  const record = (v: P.ProfileMatch) =>
    profile((prev) => P.recordMatchToProfile(prev, v));
  const match = (
    mode === "carreira" ? f : mode === "solo" ? s : mode === "ut" ? u : null
  )?.liveMatch;
  const venue =
    p.venuePreview ??
    match?.venueContext?.venueId ??
    (mode === "carreira" && f ? F.getCurrentVenueTheme(f).id : "rio");
  const soloFixture = s && mode === "solo" ? S.getSoloFixture(s) : null;
  const theme = VENUE_THEMES[venue];
  const nextMode = p.colorMode === "dark" ? "Claro" : "Escuro";
  const controls = (
    <>
      <div
        className="venuePicker"
        title={td(theme.arena) + " · " + td(theme.atmosphere)}
      >
        <Icon name="Local" />
        <span>{td(theme.city)}</span>
        <select
          aria-label={t("app.arena")}
          value={p.venuePreview ?? ""}
          onChange={(e) =>
            edit({
              venuePreview: (e.target.value ||
                null) as P.UserProfile["venuePreview"],
            })
          }
        >
          <option value="">{t("app.auto", { city: td(VENUE_THEMES[venue].city) })}</option>
          {Object.values(VENUE_THEMES).map((v) => (
            <option value={v.id} key={v.id}>
              {td(v.arena)} · {td(v.city)}
            </option>
          ))}
        </select>
      </div>
      <button
        className="tool"
        title={t(nextMode === "Claro" ? "app.usarTemaClaro" : "app.usarTemaEscuro")}
        aria-label={t("app.alternarTema")}
        onClick={() =>
          edit({ colorMode: p.colorMode === "dark" ? "light" : "dark" })
        }
      >
        <Icon name={nextMode} />
        <span>{t(nextMode === "Claro" ? "app.claro" : "app.escuro")}</span>
      </button>
      <button
        className="tool"
        title={p.audioMuted ? t("app.ativarSom") : t("app.silenciar")}
        aria-label={p.audioMuted ? t("app.ativarSom") : t("app.silenciar")}
        aria-pressed={!p.audioMuted}
        onClick={toggleMute}
      >
        <Icon name={p.audioMuted ? "Mudo" : "Som"} />
        <span>{t("app.som", { value: p.audioMuted ? t("app.off") : t("app.on") })}</span>
      </button>
      <LanguageSelector />
    </>
  );
  const pill = (
    <a className="pill" href="#perfil" aria-label={t("app.perfilDe", { nick: p.nick })}>
      <Icon name="Equipe" size={20} />
      <span>
        {p.nick}{" "}
        <small>{t("app.lvXp", { level: p.level, xp: p.xp })}</small>
      </span>
    </a>
  );
  // O Manager tem barra própria: na gestão, o cabeçalho global sai para não empilhar duas barras.
  const managerShell =
    mode === "carreira" && !!f && !["novo", "brasil", "partida"].includes(tab);
  // Na partida a cena ocupa a tela inteira, com o próprio botão de sair.
  const broadcasting = tab === "partida" && !!match;
  function finish(m: LiveMatchState) {
    const lines = computeHltvPostMatchSummary(m).players.filter(
      (l) => l.team === "USER",
    );
    const result = {
      id: m.id,
      won: m.winner === "USER",
      rating: (lines.find((l) => l.id === S.SOLO_PLAYER_ID) ?? lines[0]).rating,
      clutchAgainst: Math.max(
        0,
        ...m.highlights
          .filter((h) => lines.some((l) => l.id === h.playerId))
          .map((h) => Number(h.label.match(/1v(\d)/)?.[1] ?? 0)),
      ),
      ace: m.highlights.some(
        (h) => h.kind === "ACE" && lines.some((l) => l.id === h.playerId),
      ),
    };
    if (mode === "carreira" && f) {
      const n = F.finishFmCareerMatch(f, m);
      fm(n);
      record({
        ...result,
        mode: "MANAGER",
        vrsRank: F.getUserClub(n).vrsRank,
        trophy:
          n.majorStickers.history.length > f.majorStickers.history.length &&
          n.majorStickers.history[0].stage === "CHAMPIONS"
            ? n.majorStickers.history[0].majorName
            : undefined,
      });
    }
    if (mode === "solo" && s) {
      const n = S.finishSoloMatch(s, m);
      solo(n);
      record({
        ...result,
        mode: "SOLO",
        trophy: n.awards.find(
          (a) => a.kind === "TROFEU" && !s.awards.includes(a),
        )?.label,
      });
    }
    if (mode === "ut" && u) {
      const n = U.finishUtMatch(u, m).state;
      ut(n);
      record({ ...result, mode: "UT_SQUAD_BATTLE", utDivision: n.division });
    }
    location.hash = mode + "/hub";
  }
  const world =
    mode === "hltv"
      ? f && (!s || lens === "carreira")
        ? fmWorld(f, fm)
        : s
          ? soloWorld(s, solo)
          : previewWorld(p.favoriteClubId)
      : null;
  const life: LiveLife | null =
    mode === "carreira" && f
      ? {
          grafites: f.immersion.graffiti,
          stickers: f.immersion.stickers,
          pickem: F.getFmMatchPickem(f),
          context: {
            season: f.season,
            week: f.week,
            majorName: match?.stageLabel ?? "Temporada",
          },
          spray: (g) => fm((old) => old && F.addFmGraffiti(old, g)),
        }
      : mode === "solo" && s
        ? {
            grafites: s.immersion.graffiti,
            stickers: s.immersion.stickers,
            pickem: soloFixture && S.getSoloMatchPickem(s, soloFixture),
            context: {
              season: s.season,
              week: s.week,
              majorName: match?.stageLabel ?? "Temporada",
            },
            spray: (g) => solo((old) => old && S.addSoloGraffiti(old, g)),
          }
        : null;
  const home =
    mode === "carreira" && f
      ? F.getUserClub(f)
      : mode === "solo" && s
        ? S.getSoloClub(s)
        : null;
  return (
    <div
      className="rtm"
      data-color-mode={p.colorMode}
      data-venue-theme={venue}
      style={
        {
          "--accent": theme.accent,
          "--secondary": theme.accentSoft,
        } as CSSProperties
      }
    >
      {!managerShell && !(mode === "ut" && u) && !broadcasting && (
        <header>
          <a
            className="brand"
            href="#hub"
            aria-label={t("app.roadToMajorCentralDeJogo")}
          >
            <span aria-hidden="true" />
            RTM
          </a>
          <div className="mastLinks">
            <a href="#hub" aria-current={mode === "hub" ? "page" : undefined}>{t("app.central")}</a>
            <a
              href="#hltv/noticias"
              aria-current={
                mode === "hltv" && tab !== "hall" ? "page" : undefined
              }
            >{t("app.hltvVivo")}</a>
            <a
              href="#hltv/hall"
              aria-current={
                mode === "hltv" && tab === "hall" ? "page" : undefined
              }
            >{t("app.hallDaFama")}</a>
            {["carreira", "solo", "ut"].includes(mode) && (
              <a className="modeLabel" href={"#" + mode}>
                {mode === "carreira" ? t("app.manager") : mode === "solo" ? t("app.solo") : t("app.ultimateTeam")}
              </a>
            )}
          </div>
          {controls}
          {pill}
        </header>
      )}
      {tab === "partida" && match ? (
        <Suspense fallback={t("app.carregandoArena")}>
          <Live
            key={match.id}
            checkpoint={(liveMatch) => {
              if (mode === "carreira")
                fm((old) =>
                  old?.liveMatch?.id === liveMatch.id
                    ? { ...old, liveMatch }
                    : old,
                );
              if (mode === "solo")
                solo((old) =>
                  old?.liveMatch?.id === liveMatch.id
                    ? { ...old, liveMatch }
                    : old,
                );
              if (mode === "ut")
                ut((old) =>
                  old?.liveMatch?.id === liveMatch.id
                    ? { ...old, liveMatch }
                    : old,
                );
            }}
            initial={match}
            manager={mode === "carreira"}
            home={home?.id ?? ""}
            tag={home?.tag ?? (mode === "ut" ? u?.clubTag : "MIX") ?? "UT"}
            solo={mode === "solo" ? s : null}
            saveSolo={solo}
            finish={finish}
            exit={() => {
              location.hash = mode + "/hub";
            }}
            life={life}
            weaponSticker={mode === "ut" && u ? cardSticker(u) : null}
            cosmetics={mode === "ut" && u ? U.viewmodelCosmetics(u) : null}
            muted={p.audioMuted}
            onToggleMute={toggleMute}
          />
        </Suspense>
      ) : mode === "hub" ? (
        <Hub p={p} fm={f} solo={s} ut={u} />
      ) : mode === "perfil" ? (
        <Profile p={p} edit={edit}>
          {controls}
          {!isDesktopLauncherMode() && (
            <button
              onClick={() =>
                veteran((old) => ({
                  ...(old ?? V.createVeteran(false, "LOGIN")),
                  seen: false,
                }))
              }
            >
              {t("veteran.jaJogava")}
            </button>
          )}
        </Profile>
      ) : mode === "carreira" ? (
        <Manager
          s={f}
          set={fm}
          tab={tab}
          sub={sub}
          controls={controls}
          profile={pill}
        />
      ) : mode === "solo" ? (
        <Solo s={s} set={solo} nick={p.nick} tab={tab} sub={sub} />
      ) : mode === "ut" ? (
        <UT
          tools={
            <>
              {controls}
              {pill}
            </>
          }
          s={u}
          set={ut}
          tab={tab}
          record={record}
          muted={p.audioMuted}
          onToggleMute={toggleMute}
        />
      ) : world ? (
        <main>
          {f && s && (
            <div className="flex" role="group" aria-label={t("app.carreiraNoPortal")}>
              {(
                [
                  ["carreira", t("app.manager")],
                  ["solo", t("app.jogadorSolo")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  className={lens === id ? "on" : ""}
                  aria-pressed={lens === id}
                  onClick={() => see(id)}
                >
                  {td(label)}
                </button>
              ))}
            </div>
          )}
          <Portal key={world.id} world={world} base="#hltv/" section={tab} />
        </main>
      ) : (
        <Landing />
      )}
      {vet && !vet.seen && !broadcasting && (
        <Suspense fallback={null}>
          <VeteranNotice
            v={vet}
            hasClub={!!u}
            failed={vetFailed}
            retry={() => {
              vetFail(false);
              askAgain(vetTry + 1);
            }}
            loggedIn={() => {
              vetFail(false);
              veteran((old) => old && { ...old, pack: "PENDENTE" });
            }}
            close={() => veteran((old) => old && { ...old, seen: true })}
          />
        </Suspense>
      )}
    </div>
  );
}
