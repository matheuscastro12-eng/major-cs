import { I18nProvider, useI18n, td } from "./i18n";
import { Suspense, useEffect, useMemo, useRef, useState, lazy } from "react";
import type { CSSProperties } from "react";
import { BUILD } from "./build";
import { Icon } from "./components/CsIcons";
import type { LiveMatchState } from "./types";
import * as P from "./engine/profile";
import * as F from "./engine/career/fmCareer";
import * as S from "./engine/solo/soloCareer";
import * as U from "./engine/ut/utEngine";
import { hydrateUtStateFromServer, isUtAuthenticated, squadBattleOf, syncUtClubBootstrap, syncUtClubRecordSquadBattle, syncUtClubStartSquadBattle } from "./engine/ut/clubSync";
import { computeHltvPostMatchSummary } from "./engine/liveMatch";
import { VENUE_THEMES } from "./data/tournaments";
import { setMuted } from "./audio/soundEngine";
import LanguageSelector from "./components/LanguageSelector";
import Landing from "./components/LandingPage";
import Hub from "./components/CentralHub";
import Profile from "./components/ProfileScreen";
import Manager from "./components/CareerFmShell";
import Solo from "./components/SoloCareerShell";
const UT = lazy(() => import("./components/UltimateTeamShell"));
import Portal from "./components/HltvPortalPanel";
import MatchLoading from "./components/MatchLoading";
import { loadLive } from "./components/matchWarmup";
import CrashGuard from "./components/report/CrashGuard";
import ReportDialog from "./components/report/ReportDialog";
import { openReport } from "./components/report/trouble";
import { go, useScreen } from "./components/motion/screen";
import WayBack from "./components/motion/WayBack";
import { OwnFace } from "./components/ownFace";
import { SaveClubs } from "./components/saveClubs";
import { ORDER, OVER } from "./components/motion/order";
import { afterMatch } from "./components/career/pageName";
import { CareerDesk, useCareerDesk } from "./components/career/careerDesk";
import { useManagerSave } from "./components/career/managerSave";
import type { SaveUpdate } from "./components/career/managerSave";
import { portalNameAt } from "./components/portal/portalName";
import { fmWorld, previewWorld, soloWorld } from "./components/portal/worlds";
import { cardSticker, utHome } from "./components/ut/adapters";
import { serverBattle } from "./components/ut/serverAction";
import { utPageName } from "./components/ut/pages";
import type { UtDone } from "./components/ut/UtReceipt";
import type { LiveLife } from "./components/LiveMatchScreen";
import { wakeInvite } from "../state/invite";
import { isOpen, openHash } from "./openModes";
import { makeRoom } from "../state/saveSpace";
import { noteVisit } from "../state/support";
import AccountDialog from "./components/account/AccountDialog";
import AccountDoor from "./components/account/AccountDoor";
import { settleCard, useCard } from "./components/account/card";
import { settleSupport } from "./components/account/support";
import EnterPage from "./components/account/EnterPage";
import { played, useFunnel } from "./components/account/funnel";
import { useGate } from "./components/account/gate";
import GateStop from "./components/account/GateStop";
import SaveChoice from "./components/account/SaveChoice";
import InvitePage from "./components/invite/InvitePage";
import SaveNotice from "./components/account/SaveNotice";
import { cloud, touched } from "./components/account/cloud";
import { careerSlot } from "./components/account/names";
import { SLOTS, slotKey, slotText } from "./engine/career/careerSlots";
import { cardsOf } from "./components/account/slots";
import { useSaves } from "./components/account/useSaves";
import "./styles/cabine.css";
import "./styles/motion.css";
const Live = lazy(loadLive);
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
      <CrashGuard>
        <Game />
      </CrashGuard>
    </I18nProvider>
  );
}
function Game() {
  const { t } = useI18n();
  const hash = openHash(useScreen(ORDER, OVER)),
    [p, profile] = useState(() => P.loadProfile()),
    [desk] = useState(() => new CareerDesk({
      room: makeRoom,
      touched: (n) => touched(careerSlot(n)),
      erased: (n) => void cloud.forget(careerSlot(n)),
    })),
    careers = useCareerDesk(desk),
    { save, slot } = careers,
    { state: f, status: saveStatus } = useManagerSave(save),
    [soloSave, solo] = useState(() => S.loadSoloCareer()),
    [utSave, ut] = useState(() => U.loadUtState()),
    // O save de um modo fechado fica guardado e não aparece em lugar nenhum.
    s = isOpen("solo") ? soloSave : null,
    u = isOpen("ut") ? utSave : null,
    [utLast, utDone] = useState<UtDone | null>(null),
    // Com as duas carreiras salvas, o portal do Hub mostra uma de cada vez.
    [lens, see] = useState<"carreira" | "solo">("carreira");
  const [mode, tab = "hub", sub = "", item = ""] = hash.slice(1).split("/");
  useEffect(() => setMuted(p.audioMuted), [p.audioMuted]);
  // Todo comando do Manager passa por aqui: concilia as decisões e grava uma vez.
  const fm = (update: SaveUpdate) =>
    void save.commit((old) => {
      const next = typeof update === "function" ? update(old) : update;
      return next && next !== old ? F.syncDecisions(next) : next;
    });
  useEffect(() => {
    // A outra aba já gravou: esta para de escrever até a escolha.
    const on = (e: StorageEvent) => {
      if (e.key === null) return save.external();
      if (!SLOTS.some((n) => slotKey(n) === e.key)) return;
      const { state } = save.read();
      // Outra aba pode só ter compactado o save: o conteúdo é o mesmo, e não há o que escolher.
      if (e.key === slotKey(slot) && !(state && e.newValue && slotText(slot) === JSON.stringify(state))) save.external();
      desk.refresh();
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [save, desk, slot]);
  // Conquista vem do save, não de um evento: entra no perfil no mesmo render em que aparece.
  const due = earnedBy(s, u).filter((id) => !p.achievements[id]);
  if (due.length) profile(due.reduce((v, id) => P.unlockAchievement(v, id), p));
  const edit = (v: P.ProfilePatch) => profile(P.updateProfile(p, v));
  const toggleMute = () => edit({ audioMuted: !p.audioMuted });
  const record = (v: P.ProfileMatch) => {
    played(v);
    profile((prev) => P.recordMatchToProfile(prev, v));
  };
  const match = (
    mode === "carreira" ? f : mode === "solo" ? s : mode === "ut" ? u : null
  )?.liveMatch;
  // Squad Battles com conta joga a partida que o servidor montou, para ele poder refazê-la no fim. O pedido sai daqui, o único ponto
  // por onde passa toda partida: Casa, Jogar, lista e Seleção da Semana. Até ela chegar, a tela espera no carregamento.
  const battleAt = mode === "ut" && match && !match.finished && !match.proof && isUtAuthenticated() && squadBattleOf(match.id) ? match.id : null,
    battleMap = match?.mapId,
    battleSquad = battleAt && u ? U.getActiveSquad(u).map((c) => c.id).join(",") : "";
  useEffect(() => {
    const battle = battleAt && squadBattleOf(battleAt);
    if (!battle || !battleMap) return;
    void syncUtClubStartSquadBattle({ ...battle, matchId: battleAt!, mapId: battleMap, activeSquad: battleSquad.split(",") }).then((res) => {
      const served = res.ok ? res.match : null;
      if (served) return ut((cur) => (cur?.liveMatch?.id === battleAt ? { ...cur, liveMatch: served } : cur));
      // Sem a partida do servidor o resultado não valeria: melhor dizer antes dela do que depois.
      const error = res.ok ? res.message ?? "" : res.error;
      go(utHome(battleAt!), () => {
        ut((cur) => {
          if (cur?.liveMatch?.id !== battleAt) return cur;
          const state = { ...cur, liveMatch: null };
          utDone({ before: cur, result: { state, ok: false, message: error, record: null, upgrades: [] } });
          return state;
        });
      });
    });
  }, [battleAt, battleMap, battleSquad]);
  // De onde a pessoa foi entrar na conta: é para lá que ela volta.
  const carded = useCard((c) => c.from),
    [stop, stopAt] = useState(() => carded ?? "#hub"),
    // Quem sai da carreira para comprar continua nela: a mesma sede e o mesmo clube na tela.
    fromCareer = mode === "entrar" && stop.startsWith("#carreira") ? f : null;
  const venue =
    p.venuePreview ??
    match?.venueContext?.venueId ??
    (mode === "carreira" && f ? F.getCurrentVenueTheme(f).id : fromCareer ? F.getCurrentVenueTheme(fromCareer).id : "rio");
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
      {BUILD.alpha && (
        <button className="tool" data-report title={t("report.open")} aria-label={t("report.open")} onClick={openReport}>
          <Icon name="Relato" />
          <span>{t("report.open")}</span>
        </button>
      )}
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
  // Quem tem barra própria tira o cabeçalho global, para não empilhar duas.
  // O Road to Pro também, menos na criação e na assinatura do primeiro contrato.
  const [signing, hold] = useState<number | null>(null),
    ownBar = (mode === "carreira" || (mode === "solo" && !!s && signing !== s.seed)) && !(tab === "partida" && !!match);
  // Na partida a cena ocupa a tela inteira, com o próprio botão de sair.
  const broadcasting = tab === "partida" && !!match;
  // A partida da carreira se fecha uma vez, quando o placar final entra: é o que diz ao botão para onde ele leva.
  const closed = useRef<{ open: F.FmCareerState; m: LiveMatchState; n: F.FmCareerState } | null>(null);
  function closeFm(m: LiveMatchState) {
    // A versão do save, não a do render: um segundo aviso da mesma partida não encontra mais nada aberto.
    const open = save.read().state;
    if (!open || open.liveMatch?.id !== m.id) return null;
    if (closed.current?.open !== open || closed.current.m !== m) closed.current = { open, m, n: F.finishFmCareerMatch(open, m) };
    const { n } = closed.current;
    return n === open || n.liveMatch ? null : { open, n, next: afterMatch(n) };
  }
  const leadsTo = (m: LiveMatchState) =>
    mode === "solo" ? t("solo.semana") : mode === "ut" ? utPageName(utHome(m.id)) : closeFm(m)?.next.name;
  useSaves({ desk, p, s, u, profile, solo, ut, playing: broadcasting });
  useFunnel({ mode, tab, career: f, solo: s, ut: u, match: broadcasting ? match : null });
  useEffect(() => void settleCard(), []);
  useEffect(() => void settleSupport(), []);
  useEffect(() => {
    wakeInvite();
    noteVisit();
  }, []);
  const gate = useGate({ mode, tab: tab === "partida" && !match ? "" : tab, manager: f, solo: s }),
    cards = cardsOf(careers, f, s, u),
    entering = mode === "entrar";
  // O cartaz do site não é um lugar do jogo, e a central por onde a volta do cartão passa também não conta.
  if (!entering && mode !== "convite" && hash && !carded && stop !== hash) stopAt(hash);
  const door = <AccountDoor here={entering} />;
  function finish(m: LiveMatchState, plan = false) {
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
    if (mode === "carreira") {
      const done = closeFm(m);
      if (!done) return;
      const { open, n, next } = done;
      // No meio da série o próximo mapa abre direto; quem quer mexer no plano passa antes pelo pré-jogo.
      const on = !plan && F.openSeries(n)?.maps.length ? F.playCurrentFixture(n, F.getDayContext(n).fixture?.key ?? "") : n;
      go(on.liveMatch ? "#carreira/partida" : next.href, () => {
        closed.current = null;
        fm(on);
        record({
          ...result,
          mode: "MANAGER",
          vrsRank: F.getUserClub(n).vrsRank,
          trophy:
            n.matchHistory[0] !== open.matchHistory[0] && n.matchHistory[0]?.place?.[1] === 1
              ? n.matchHistory[0].tournamentName
              : undefined,
        });
      });
    }
    if (mode === "solo" && s) {
      const n = S.finishSoloMatch(s, m);
      go("#solo/hub", () => {
        solo(n);
        record({
          ...result,
          mode: "SOLO",
          trophy: n.awards.find(
            (a) => a.kind === "TROFEU" && !s.awards.includes(a),
          )?.label,
        });
      });
    }
    if (mode === "ut" && u) {
      const done = U.finishUtMatch(u, m);
      go(utHome(m.id), () => {
        ut(done.state);
        utDone({ before: u, result: done });
        if (done.record && !done.practice)
          record({ ...result, mode: "UT_SQUAD_BATTLE", utDivision: done.state.division });
        if (done.ok && done.record && done.record.mode === "SQUAD_BATTLE" && isUtAuthenticated()) {
          const battle = squadBattleOf(m.id), { scoreUser, scoreOpponent, mapId } = done.record;
          if (battle && m.proof) void syncUtClubRecordSquadBattle({ ...battle, scoreUser, scoreOpponent, mapId, proof: m.proof }).then(async (srv) => {
            if (srv.ok) {
              ut((cur) => (cur ? hydrateUtStateFromServer(cur, srv.club) : cur));
              const paid = srv.battle?.record;
              // O servidor refez a partida e deu outro placar: o recibo passa a ser o dele.
              if (paid && (paid.scoreUser !== scoreUser || paid.scoreOpponent !== scoreOpponent)) utDone({ before: u, result: { ...serverBattle(u, srv.club, srv.battle!, srv.message), rechecked: true } });
              return;
            }
            // Sem resposta, ela vai de novo na próxima visita. Recusada, o clube volta ao que o servidor tem.
            if (srv.unsure || srv.retryInMs) return;
            const club = await syncUtClubBootstrap(u);
            if (club) ut((cur) => (cur ? hydrateUtStateFromServer(cur, club) : cur));
            utDone({ before: u, result: { state: u, ok: false, message: srv.error, record: null, upgrades: [] } });
          });
        }
      });
    }
  }
  const leaveMatch = () => go(`#${mode}/hub`);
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
          pledge: F.callPledge(f),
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
          : null,
    tag = home?.tag ?? (mode === "ut" ? u?.clubTag : s?.player.nick) ?? "MIX",
    ownWorld = mode === "solo" || world?.id === "solo",
    own = useMemo(
      () => (s && ownWorld ? { id: S.SOLO_PLAYER_ID, nick: s.player.nick, look: s.player.appearance, club: S.getSoloClub(s) ?? undefined } : null),
      [s, ownWorld],
    );
  return (
    <SaveClubs value={mode === "carreira" || mode === "hltv" ? f?.clubs : undefined}>
    <OwnFace value={own}>
    <div
      className="rtm"
      data-color-mode={p.colorMode}
      data-venue-theme={venue}
      style={
        {
          "--accent": theme.accent,
          "--secondary": theme.accentSoft,
          // O Manager redefine --accent em azul; a cor da sede segue por aqui.
          "--fm-venue": theme.accent,
        } as CSSProperties
      }
    >
      {(gate || (!ownBar && !(mode === "ut" && u) && !broadcasting)) && (
        <header>
          <a
            className="brand"
            href="#hub"
            aria-label={t("app.roadToMajorCentralDeJogo")}
          >
            <span aria-hidden="true" />
            RTM
            {BUILD.alpha && <small>{t("alpha.tag")}</small>}
          </a>
          <div className="mastLinks" data-menu>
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
          {door}
          {pill}
        </header>
      )}
      {tab === "partida" && match && battleAt ? (
        <MatchLoading key="sessao" m={match} home="" tag={tag} exit={leaveMatch}>{null}</MatchLoading>
      ) : tab === "partida" && match ? (
        <MatchLoading
          key={match.id}
          m={match}
          home={home?.id ?? ""}
          tag={tag}
          clubs={mode === "carreira" ? f?.clubs : undefined}
          exit={leaveMatch}
        >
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
            club={home}
            tag={tag}
            solo={mode === "solo" ? s : null}
            saveSolo={solo}
            finish={finish}
            leadsTo={leadsTo}
            exit={leaveMatch}
            life={life}
            weaponSticker={mode === "ut" && u ? cardSticker(u) : null}
            cosmetics={mode === "ut" && u ? U.viewmodelCosmetics(u) : null}
            muted={p.audioMuted}
            onToggleMute={toggleMute}
          />
        </MatchLoading>
      ) : entering ? (
        <EnterPage tab={tab} back={stop} cards={cards} nick={p.nick === P.createProfile().nick ? "" : p.nick} career={fromCareer} playing={f} />
      ) : gate ? (
        <GateStop at={gate} cards={cards} career={f} />
      ) : mode === "convite" ? (
        <InvitePage back={stop} cards={cards} />
      ) : mode === "hub" ? (
        <Hub p={p} fm={f} solo={s} ut={u} />
      ) : mode === "perfil" ? (
        <Profile p={p} edit={edit}>
          {controls}
        </Profile>
      ) : mode === "carreira" ? (
        <Manager
          // Outra carreira é outra tela: nada do que a anterior tinha aberto passa para ela.
          key={slot}
          desk={desk}
          s={f}
          set={fm}
          tab={tab}
          hash={hash}
          save={save}
          saveStatus={saveStatus}
          controls={controls}
          profile={pill}
          account={door}
        />
      ) : mode === "solo" ? (
        <Solo s={s} set={solo} nick={p.nick} tab={tab} sub={sub} item={item} birth={{ signing, hold }} controls={controls} profile={pill} account={door} />
      ) : mode === "ut" ? (
        <Suspense fallback={
          <div className="ut-loading-shell" role="status" aria-live="polite" style={{ minHeight: "60vh", display: "grid", placeItems: "center", padding: "3rem 1.5rem", textAlign: "center", color: "var(--ink-soft, #9aa4b2)" }}>
            <div style={{ display: "grid", gap: "0.75rem", justifyItems: "center" }}>
              <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: "50%", border: "2px solid currentColor", borderTopColor: "transparent", animation: "spin 0.8s linear infinite" }} />
              <strong style={{ color: "var(--ink, #f4f6fa)", fontSize: "0.95rem", letterSpacing: "0.02em" }}>{t("app.ultimateTeam")}</strong>
              <span style={{ fontSize: "0.85rem" }}>{t("ut.loading")}</span>
            </div>
          </div>
        }>
          <UT
          tools={
            <>
              {controls}
              {door}
              {pill}
            </>
          }
          s={u}
          set={ut}
          done={utLast}
          onDone={utDone}
          tab={tab}
          sub={sub}
          record={record}
          muted={p.audioMuted}
          onToggleMute={toggleMute}
        />
        </Suspense>
      ) : world ? (
        <main data-shell-in>
          <WayBack name={(href) => portalNameAt(world, href)} />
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
          <Portal key={world.id} world={world} base="#hltv/" section={tab} itemId={sub} />
        </main>
      ) : (
        <Landing />
      )}
      <ReportDialog />
      <AccountDialog cards={cards} renamed={(nick) => edit({ nick })} />
      <SaveChoice cards={cards} playing={broadcasting} />
      <SaveNotice quiet={broadcasting || entering} />
    </div>
    </OwnFace>
    </SaveClubs>
  );
}
