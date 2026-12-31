import { useI18n, t, td, tk, formatNumber, getLocale } from "../i18n";
import { useClubs } from "./saveClubs";
import type { CSSProperties } from "react";
import { useState, useEffect, useEffectEvent, useLayoutEffect, useRef, useMemo } from "react";
import type {
  CoachChoice,
  LiveMatchState,
  MapMeta,
  CoachTimeoutSpeech,
  HighlightClip,
  GuideDuty,
} from "../types";
import * as E from "../engine/liveMatch";
import * as S from "../engine/solo/soloCareer";
import { advanceReel, nextRecording, prepareReel, REEL_STEP, skippedSeconds } from "../engine/highlightReel";
import type { ReelTick } from "../engine/highlightReel";
import { reopened } from "../engine/proof";
import { isWaiting } from "../engine/matchLoad";
import { playerPhoto } from "../data/playerPhotos";
import * as audio from "../audio/soundEngine";
import { hasMoved } from "./jersey";
import { Logo } from "./PlayerJerseyPortrait";
import * as I from "./CsIcons";
import { KillFeed, Seat, Watched } from "./GotvHud";
import { adrOf, bareLine, justFell, roundStreaks } from "./gotvView";
import { GotvRadar2D } from "./GotvRadar2D";
import { MatchRadarStage } from "./MatchRadarStage";
import { CoachPanel, CoachRecord } from "./CoachPanel";
import { MomentCard, MomentRecord } from "./MomentCard";
import { answerMoment, askOpen, MOMENT_SPEED, momentOf, openMoment } from "../engine/roundDecision";
import { CallStatus, PauseButton } from "./ut/OnlineHud";
import { canPause } from "./ut/onlineText";
import type { OnlineRoom } from "./ut/onlineText";
import { CallShout, CallsPanel, GuidePanel, NextRound, SimulateRest } from "./CallsPanel";
import { NextPlay, OwnPlay } from "./NextPlay";
import { pickOf } from "./nextPlayView";
import { RoundPanel } from "./RoundPanel";
import { ClubWipe } from "./ClubWipe";
import { RoundFeat } from "./RoundFeat";
import { aloneFeat, featOf } from "./featOf";
import { useClimax } from "./useClimax";
import type { Leap } from "./RoundPanel";
import { readLeap } from "../engine/roundRead";
import { callsView, guideView } from "./callsView";
import { actionOf, GUIDE_KEYS, loadKeys } from "./callKeys";
import { CallKeysDialog } from "./CallKeysDialog";
import { GUIDE_DUTIES } from "../engine/guide";
import { roundPts, SPEECHES } from "./coachText";
import NumberShift from "./motion/NumberShift";
import { PrepStrip } from "./PrepStrip";
import { prepRows } from "./prepRows";
import { benchCalls, openCall } from "../engine/calls";
import { heldPlay, nextPlays } from "../engine/nextPlay";
import { playRows } from "../engine/playRead";
import { playIn } from "../engine/plays";
import { callTag } from "../engine/callStory";
import CoachDecisionScene from "./CoachDecisionScene";
import MomentScene from "./MomentScene";
import { COACH_CHOICES } from "../engine/coach";
import type { CoachOrder } from "../engine/coach";
import { skipAhead } from "../engine/fastForward";
import type { SkipTarget } from "../engine/fastForward";
import { loadStagedMeta } from "../engine/cs/stage";
import { advanceAhead, AHEAD_STEP } from "../engine/lookAhead";
import { BUILD } from "../build";
import { openReport } from "./report/trouble";
import SceneNote, { LightNote } from "./SceneNote";
import { useScene3d } from "./useScene3d";
import { useFlatAsked, useMatchOpen } from "./useMatchLoad";
import { noteHeavy, readEncore, readGraphics, readMoments, readReel, readXray, saveEncore, saveGraphics, saveMoments, saveReel, saveScreen, saveXray, sceneQuality, screenOf, type Xray } from "./viewPrefs";
import type { Graphics, MatchScreen } from "./viewPrefs";
import type { ClubBadge } from "../engine/render3d/clubKit";
import { MatchViewport3D } from "./MatchViewport3D";
import MatchMinigameModal from "./MatchMinigameModal";
import MatchFinale from "./MatchFinale";
import { stageName } from "./stageName";
import { MatchEntrance, TrophyScene } from "./MatchStage";
import { hasStage } from "../data/tournaments";
import { matchStory } from "../engine/matchStory";
import { livePlanFacts, zebraSize } from "../engine/planRead";
import { tallyRounds } from "../engine/matchCauses";
import { mapDisplayName } from "../engine/simulation";
import { sprayHighlight, canSpray } from "../engine/immersion/graffiti";
import type { CareerGraffiti } from "../engine/immersion/graffiti";
import {
  getArenaAccentColor,
  getArenaChat,
} from "../engine/immersion/pickemArena";
import type { MatchPickem } from "../engine/immersion/pickemArena";
import { getEquippedSticker } from "../engine/immersion/stickers";
import type { StickerInventory } from "../engine/immersion/stickers";
import * as M from "../engine/minigames/matchMinigames";
import * as B from "../engine/render3d/broadcast";
import { holdHits, releaseHit, stepHeld } from "../engine/render3d/heldHits";
import type { HeldHit } from "../engine/render3d/heldHits";
import type { DirectorSnapshot } from "../engine/render3d/broadcastDirector";
import type { ViewportHandle } from "../engine/render3d/matchScene";
import type { ViewmodelCosmetics } from "../engine/render3d/cosmeticSkins";
import type { WeaponSticker } from "../engine/render3d/stickers";
import Board from "./TacticsBoardModal";
import { Frozen } from "./HudFreeze";
import { roundsToWin } from "../engine/overtime";
import "../styles/gotv.css";
/** Como a partida se liga à carreira: tinta, adesivo e aposta do público. */
export interface LiveLife {
  grafites: CareerGraffiti[];
  stickers: StickerInventory;
  pickem: MatchPickem | null;
  context: { season: number; week: number; majorName: string };
  spray: (g: CareerGraffiti) => void;
  /** Combinado com alguém do time: até quantas chamadas saem do banco neste mapa. */
  pledge?: { nick: string; limit: number };
}
const IDLE_MS = 3000;
/** Segundos depois do fim do round em que a tecla ainda era para a chamada dele. */
const PICK_AFTER = 0.4;
/** Segundos de round em que ainda se diz que a jogada é a que o banco escolheu. */
const OWN_PLAY_SEC = 6;
/** Quem sobrou sozinho fica na tela antes de o mini-game abrir. */
const BRACE_MS = 1700;
/** Quem aparece através da parede. O padrão mostra só o próprio time. */
const XRAYS = [["OFF", "live.xray.off"], ["TEAM", "live.xray.team"], ["ALL", "live.xray.all"]] as const;
const GRAPHICS = [
  ["AUTO", tk("live.graphics.auto")],
  ["HIGH", tk("live.graphics.high")],
  ["LIGHT", tk("live.graphics.light")],
] as const;
const PRESSURE = { BAIXA: tk("live.baixa"), MÉDIA: tk("live.media"), ALTA: tk("live.alta") } as Record<
  string,
  string
>;
const EyeIcon = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M1.5 9s2.8-4.8 7.5-4.8S16.5 9 16.5 9s-2.8 4.8-7.5 4.8S1.5 9 1.5 9Z" />
    <circle cx="9" cy="9" r="2.3" />
    {off && <path d="M2.5 15.5 15.5 2.5" />}
  </svg>
);
const SkipIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
    <path fill="currentColor" d="M3 2.500 10.500 8 3 13.500zM11 2.500h2.200v11H11z" />
  </svg>
);
const minutes = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
/** Um clipe esquecido ligado encheria a memória. */
const MAX_CLIP_MS = 60_000;
function clutchReward(r: M.MinigameResult): string {
  if (r.kind === "DEFUSE_NINJA")
    return r.success ? t("live.c4Desarmada") : t("live.oKitEscapouABombaContinua");
  if (r.kind === "POP_FLASH") {
    const pct = Math.round((r.quality - 0.5) * 24);
    return t("live.deForcaNesteRound", { value: pct >= 0 ? "+" : "−", pct: Math.abs(pct) });
  }
  if (r.kills) return r.kills > 1 ? t("live.abatesN", { kills: r.kills }) : t("live.1Abate");
  return r.quality < 0.35
    ? t("live.oAdversarioAtirouPrimeiro")
    : t("live.ninguemCaiuODueloContinua");
}
/** Pular e simular andam em fatias deste tamanho por quadro, para a tela continuar respondendo. */
const SKIP_BUDGET_MS = 12;
/** Milissegundos de simulação do próximo round por passo da tela, com o round atual passando. */
const REEL_AHEAD_MS = 4;
/** O mesmo, com a tela parada esperando o rolo. */
const REEL_HOLD_MS = 10;
/** O mesmo, com a tela de carregamento parada na frente: não há quadro para travar. */
const REEL_COVERED_MS = 40;
/** A partida espera uma decisão do usuário: o rolo dos melhores momentos não passa daqui. */
const needsUser = (m: LiveMatchState) => !!m.solo?.pending || !!m.coach?.pending || !!M.clutchOffer(m);
/** O mesmo, com as perguntas do round ligadas. */
const needsCoach = (m: LiveMatchState) => needsUser(m) || !!momentOf(m);
/** O que o banco responde sozinho enquanto a partida é pulada. null = isto é com a pessoa. */
const settleFor = (target: SkipTarget) => (m: LiveMatchState): LiveMatchState | null => {
  if (m.solo?.pending) return null;
  if (m.coach?.pending)
    return target === "ROUND" ? null : E.answerCoachDecision(m, COACH_CHOICES[m.coach.pending.kind].assistant, "ASSISTENTE");
  return M.clutchOffer(m) ? M.closeClutchOffer(m) : m;
};
/** Quanto do plant ou do defuse em andamento já foi, de 0 a 1. */
function bombWork(m: LiveMatchState): number | null {
  if (m.roundPhase === "ended") return null;
  if (m.c4State === "carried") return m.plantProgressSec > 0 ? Math.min(1, m.plantProgressSec / E.PLANT_SECONDS) : null;
  const unit = m.c4State === "planted" && m.defuseProgressSec > 0 ? m.units.find((u) => u.id === m.defuserId) : undefined;
  return unit ? Math.min(1, m.defuseProgressSec / (unit.hasKit ? E.DEFUSE_SECONDS.kit : E.DEFUSE_SECONDS.bare)) : null;
}
export default function Live({
  initial,
  online,
  checkpoint,
  home,
  club,
  tag,
  solo,
  saveSolo,
  manager,
  finish,
  leadsTo,
  exit,
  life,
  weaponSticker,
  cosmetics,
  muted,
  onToggleMute,
}: {
  initial: LiveMatchState;
  online?: {
    client: import("../engine/ut/onlineClient").UtOnlineClient;
    room: OnlineRoom;
  };
  checkpoint: (m: LiveMatchState) => void;
  home: string;
  /** O clube do usuário, com as cores do save. A org própria não está no banco: sem isto, o uniforme dela sairia com a cor da casa. */
  club?: ClubBadge | null;
  tag: string;
  solo: S.SoloCareerState | null;
  saveSolo: (s: S.SoloCareerState) => void;
  manager: boolean;
  /** `plan`: em vez de abrir o próximo mapa da série, volta ao pré-jogo. */
  finish: (m: LiveMatchState, plan?: boolean) => void;
  /** O nome da tela que vem depois da partida, para o botão do placar final. */
  leadsTo?: (m: LiveMatchState) => string | undefined;
  /** Sai da transmissão sem encerrar a partida. */
  exit: () => void;
  /** null no Ultimate Team: não há mural nem apostas. */
  life: LiveLife | null;
  /** Sem sticker equipado, a arma leva o autógrafo de quem está na câmera. */
  weaponSticker?: WeaponSticker | null;
  /** Luvas e faca do Ultimate Team. Só visual. */
  cosmetics?: ViewmodelCosmetics | null;
  muted: boolean;
  onToggleMute: () => void;
}) {
  const { t } = useI18n();
  // Quem volta para a partida volta do save: o round segue do que ele guarda, e o registro anota isso.
  const [local, set] = useState(() => reopened(initial)),
    [timeout, board] = useState(false),
    [speech, speak] = useState<CoachTimeoutSpeech>("ACALMAR"),
    // A partida abre na transmissão: o observador automático corta para onde está a trocação.
    [view, look] = useState<B.CameraView>("BROADCAST"),
    [director, setDirector] = useState<DirectorSnapshot | null>(null),
    [xrayPick, setXray] = useState(readXray),
    [replay, play] = useState<HighlightClip | null>(null),
    [recording, record] = useState(false),
    [notice, tell] = useState(""),
    [cue, air] = useState<audio.CasterCue | null>(null),
    [voice, setVoice] = useState(audio.isCasterVoiceEnabled),
    [volume, setLevel] = useState(audio.getVolume),
    [uiVolume, setUiLevel] = useState(() => audio.getCategoryVolume("interface")),
    [matchVolume, setMatchLevel] = useState(() => audio.getCategoryVolume("match")),
    [shots, count] = useState({ key: "", fired: 0, spent: 0 }),
    [choice, choose] = useState<string | null>(null),
    // Escolha do momento-chave já resolvida: a tela mostra a sorte cair antes de a partida andar.
    [fate, seal] = useState<{ choiceId: string; r: S.ResolvedMoment; result: S.SoloMomentResult } | null>(null),
    [chatOn, showChat] = useState(false),
    [idle, rest] = useState(false),
    [teams, showTeams] = useState(false),
    [callsOpen, showCalls] = useState(false),
    [cleanHud, setCleanHud] = useState(false),
    [asking, ask] = useState(false),
    // Os melhores momentos são o padrão; a escolha de ver o mapa inteiro fica guardada.
    [reel, setReel] = useState(readReel),
    // O lance que decide um round nosso passa de novo, de fora e devagar.
    [encores, setEncores] = useState(readEncore),
    // O jogo pergunta ao técnico quando algo muda no round.
    [asks, setAsks] = useState(readMoments),
    // Round em que quem sobrou sozinho já foi apresentado.
    [braced, brace] = useState(0),
    // 3D ou só o minimapa. A escolha vem do pré-jogo ou da última partida.
    [screen, setScreen] = useState<MatchScreen>(() => screenOf(initial.id)),
    [stage3d, sendScene] = useScene3d(),
    [graphics, setGraphics] = useState<Graphics>(readGraphics),
    [drowning, drown] = useState(false),
    [fast, skip] = useState<{ target: SkipTarget; from: number } | null>(null),
    [passed, pass] = useState<{ round: number; mine: number; theirs: number } | null>(null),
    [broken, breakPhoto] = useState<string[]>([]);
  // Cansou de esperar pelo 3D na tela de carregamento: esta partida segue no minimapa.
  const open = useMatchOpen(),
    flatAsked = useFlatAsked(),
    [flattened, heed] = useState(false);
  if (flatAsked && !flattened) {
    heed(true);
    setScreen("RADAR");
  }
  const live = online ? initial : local;
  // Entrada dos times na arena, só no começo de uma partida com público; e a taça, quando o jogo valia título.
  const [entering, enter] = useState(() => !online && hasStage(initial.venueContext) && (initial.venueContext.series?.map ?? 1) === 1 && initial.round === 1 && !initial.roundLog.length && initial.roundElapsedSec === 0),
    [celebrated, celebrate] = useState(false);
  // A tela mostra o dano quando a bala chega na cena, e não quando a simulação decide.
  const [drawing, draw] = useState(false),
    [held, hold] = useState<readonly HeldHit[]>([]),
    [stepped, track] = useState(live),
    // Último salto do relógio nos melhores momentos: em que instante caiu e o que se passou até ali.
    [leap, setLeap] = useState<Leap | null>(null);
  if (stepped !== live) {
    track(live);
    const skipped = skippedSeconds(stepped, live);
    if (skipped > 2.5) setLeap({ round: live.round, at: live.roundElapsedSec, read: readLeap(stepped, live) });
    // No salto dos melhores momentos nenhuma bala ficou no ar.
    // Com a engine a bala e o dano já têm a mesma hora: nada a segurar.
    if (drawing) hold(skipped > 2.5 || live.sim || live.tape ? [] : stepHeld(held, stepped, live));
  }
  const m = useMemo(() => holdHits(live, held), [live, held]);
  const [pov, watch] = useState(() => B.defaultPov(m));
  /** Quem o painel de orientação está ouvindo, quando a pessoa escolheu. */
  const [guided, guideTo] = useState<string | null>(null);
  /** O round em que o livro de chamadas está aberto (no seguinte ele começa fechado), as teclas da pessoa, e a tela de trocar elas. */
  const [booked, bookRound] = useState(0),
    [keys, setKeys] = useState(loadKeys),
    [rekeying, rekey] = useState(false);
  const viewport = useRef<ViewportHandle>(null),
    beforeReplay = useRef({ view, pov }),
    caster = useRef(new audio.CasterQueue()),
    // Segundos de jogo que ainda não viraram um passo do rolo.
    owed = useRef(0),
    // Como a partida anda, para gravar o próximo rolo no tempo livre do navegador. Chega com o primeiro passo.
    reelTick = useRef<ReelTick | null>(null),
    // Onde a simulação rápida já chegou, e se ela continua depois de um momento da carreira solo.
    ahead = useRef<LiveMatchState | null>(null),
    keepGoing = useRef(false),
    leapt = useRef(false),
    root = useRef<HTMLDivElement>(null),
    leaving = useRef<HTMLDialogElement>(null);
  const findClub = useClubs();
  const clip = m.highlights[0],
    // Na transmissão quem está na tela é a escolha do diretor, não a última câmera manual.
    // Enquanto a cena 3D cai, volta ou troca de gráfico, a partida segue no minimapa.
    flat = screen === "RADAR" || stage3d.phase !== "ON",
    onAir = (!flat && view === "BROADCAST" && !replay && director?.focusPlayerId) || pov,
    star = m.units.find((u) => u.id === onAir) ?? m.units[0],
    clubColor = (own: boolean) =>
      (own ? findClub(home)?.primaryColor : m.opponent.primaryColor) ??
      "#ff6a1a",
    ownTeam = m.units.indexOf(star) < 5,
    stickerOf = (unit: (typeof m.units)[number]) => {
      // Na solo o adesivo é do seu jogador; no técnico, do time inteiro.
      const team = m.units.indexOf(unit) < 5,
        mine = m.solo ? unit.id === m.solo.playerId : team;
      return (
        (mine && life
          ? getEquippedSticker(life.stickers, unit.weapon)
          : weaponSticker) ??
        B.defaultSticker(
          unit,
          clubColor(team),
          m.venueContext?.arenaLabel ?? "Road to Major",
        )
      );
    },
    sticker = useMemo(
      () => stickerOf(star),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a partida muda 15x por segundo; o sticker só muda com o jogador, a arma e o inventário
      [weaponSticker, life?.stickers, star.id, star.weapon],
    ),
    // Os adesivos de todos: a cena prepara cada um antes de a câmera chegar no jogador.
    armory = m.units.map((u) => u.id + u.weapon).join(),
    stickerPool = useMemo(
      () => m.units.map(stickerOf),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- mesmo motivo: só muda com quem joga, as armas e o inventário
      [weaponSticker, life?.stickers, armory],
    ),
    // Cor e escudo no uniforme. O Ultimate não tem clube: joga de laranja, com a sigla dele.
    clubs = useMemo(
      () => ({
        home: club ?? findClub(home) ?? { tag, primaryColor: "#ff6a1a", secondaryColor: "#14181f", accentColor: "#ffffff" },
        rival: { ...m.opponent, logoUrl: findClub(m.opponent.id)?.logoUrl },
      }),
      [club, home, tag, m.opponent, findClub],
    ),
    comeback = B.underdogComeback(m),
    heartbeat = replay ? 0 : B.clutchIntensity(m, onAir),
    crowd = m.venueContext?.crowdSize ?? 0,
    comm = E.currentComm(m),
    moment = m.solo?.pending,
    decision = replay || timeout || fast ? null : (m.coach?.pending ?? null),
    offer = online || replay || timeout || fast ? null : M.clutchOffer(m),
    clutcher = offer && m.units.find((u) => u.id === offer.unitId),
    // Na hora da decisão a câmera é de quem decide.
    hero = moment ? m.solo!.playerId : clutcher?.id,
    bracing = !!clutcher && braced !== m.round,
    // No mini-game, a cena é o que essa pessoa está vendo.
    gaming = (!!clutcher && !bracing) || !!choice,
    // Sem cena 3D, a maquete do mapa fica no lugar do jogador.
    backdrop = flat ? `/maps/table/${m.mapId}.webp` : undefined,
    accent =
      getArenaAccentColor(
        m,
        { user: clubColor(true), opponent: clubColor(false) },
        life?.pickem,
      ) ??
      (comeback && clubColor(comeback === "USER")),
    chat =
      chatOn && !online ? getArenaChat(m, life?.pickem).lines.slice(0, 3) : [],
    mine = (id: string) =>
      m.solo
        ? id === m.solo.playerId
        : m.units.findIndex((u) => u.id === id) < 5,
    // Só o lance mais recente que ainda não virou tinta.
    paint = life && m.highlights.find((h) => mine(h.playerId) && canSpray(h)),
    paintJob =
      life && paint
        ? sprayHighlight(m, paint, { ...life.context, color: clubColor(true) })
        : null,
    painted = !!paintJob && !!life?.grafites.some((g) => g.id === paintJob.id),
    // Pente e reserva são de quem está na câmera, neste round.
    magKey = `${star.id}|${m.round}`,
    ammo = shots.key === magKey ? shots : { fired: 0, spent: 0 },
    planted = m.c4State === "planted",
    clock = Math.max(0, Math.ceil(planted ? m.c4TimerSec : m.roundClockSec)),
    clockLabel = m.finished
      ? t("live.fimDeJogo")
      : m.roundPhase === "ended"
        ? t("live.fimDoRound")
        : m.paused
          ? t("live.pausado")
          : t("live.round", { round: m.round }),
    result = m.finished ? E.computeHltvPostMatchSummary(m) : null,
    phase = stageName(m.venueContext?.event, m.stageLabel),
    story = m.finished ? matchStory(m.roundLog.map((r) => ({ ...r, mine: r.winner === "USER" }))) : null;
  // Em série, a taça só sobe no mapa que fecha a conta.
  const series = m.venueContext?.series,
    lastMap = !series || series.user + 1 > series.bestOf / 2;
  const cup = story?.won && !celebrated && m.venueContext?.stakes === "FINAL" && lastMap ? m.venueContext : null;
  const patch = (data: Partial<LiveMatchState>) =>
    set((x) => ({ ...x, ...data }));
  const latest = useRef({ checkpoint, m: live });
  useEffect(() => {
    latest.current = { checkpoint, m: live };
  }, [checkpoint, live]);
  const checkpointNow = useRef(() => {});
  const stop = asks ? needsCoach : needsUser;
  // O próximo round dos melhores momentos é gravado no tempo ocioso entre os quadros, que é a maior parte de cada um.
  useEffect(() => {
    if (!reel || online) return;
    const idle = window.requestIdleCallback?.bind(window);
    // Os números de setTimeout e de requestIdleCallback são contagens separadas: cada um no seu.
    let [timer, idler] = [0, 0];
    const work = (left: number) => {
      const tick = reelTick.current;
      const done = !tick || prepareReel(asks ? openMoment(nextRecording(latest.current.m)) : nextRecording(latest.current.m), tick, left, asks ? needsCoach : needsUser);
      // Pronto, espera um pouco antes de olhar de novo; gravando, volta no próximo intervalo livre.
      if (done) timer = window.setTimeout(next, 250);
      else next();
    };
    const next = () => {
      if (idle) idler = idle((d) => work(Math.max(1, d.timeRemaining() - 2)), { timeout: 250 });
      else timer = window.setTimeout(() => work(3), 16);
    };
    next();
    return () => {
      window.clearTimeout(timer);
      if (idler) window.cancelIdleCallback(idler);
    };
  }, [reel, online, asks]);
  useEffect(() => {
    let kept: LiveMatchState | null = null;
    const save = () => {
      const { m, checkpoint } = latest.current;
      // Pausada, a partida é a mesma: não há o que gravar de novo.
      if (m === kept) return;
      kept = m;
      checkpoint(m);
    };
    checkpointNow.current = save;
    const timer = setInterval(save, 3000);
    // Recarregar ou fechar a aba não desmonta a tela: sem isto, a partida voltava alguns rounds.
    const hidden = () => document.visibilityState === "hidden" && save();
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", hidden);
      save();
    };
  }, []);
  // Round fechado é round guardado: se o navegador cair, a volta é dentro do round que estava em jogo. Na simulação corrida, quem grava é o relógio.
  const played = live.roundLog.length;
  useEffect(() => {
    if (played && !fast) checkpointNow.current();
  }, [played, fast]);
  const { venueId, arenaLabel, city, stakes } = m.venueContext ?? {};
  useEffect(() => {
    // Tiros, passos e torcida: o primeiro clique só trouxe os sons de menu.
    audio.preloadMatchAudio();
    audio.startArenaAmbience(
      audio.resolveArenaTheme({ venueId, arenaLabel, city }),
      crowd,
    );
    audio.setArenaStakes(stakes === "FINAL" ? 1 : stakes ? 0.5 : 0);
    return audio.stopBroadcastAudio;
  }, [venueId, arenaLabel, city, crowd, stakes]);
  const still = entering || m.paused || asking || timeout || !!moment || !!offer || !!decision || !!fast,
    pulse = still ? 0 : Math.round(heartbeat * 10) / 10;
  // O abate cujo estalo já tocou na hora exata, pela cena.
  const rungRef = useRef<{ round: number; t: number } | null>(null);
  const climax = useClimax({
    m: live, reel, off: !!online || !!fast || entering, flat, watching: view === "BROADCAST" ? null : pov, still, auto: encores, replay, rungRef,
    onReplay: (next) => startReplay(next),
  });
  const previous = useRef(m),
    beep = useRef(0),
    scene = useRef({ view, pov });
  useEffect(() => {
    scene.current = { view, pov };
  }, [view, pov]);
  useEffect(() => {
    const last = previous.current;
    previous.current = m;
    if (last.round !== m.round || (last === m && m.roundElapsedSec === 0))
      audio.playRoundStart();
    const kills = m.roundKills ?? [],
      kill = kills[kills.length - 1];
    if (m.killFeed[0] && last.killFeed[0]?.id !== m.killFeed[0].id) {
      // Em 1ª pessoa o estalo é só de quem está na câmera, como na GOTV.
      const rang = !!kill && rungRef.current?.round === m.round && Math.abs(rungRef.current.t - kill.t) < 0.05;
      if (
        !rang &&
        (scene.current.view !== "GOTV_FPS" || kill?.killerId === scene.current.pov)
      )
        audio.playKillDink(m.killFeed[0].headshot);
      const streak = kills.filter((k) => k.killerId === kill?.killerId).length;
      audio.reactArena(streak >= 5 ? "ACE" : "KILL", crowd);
    }
    if (m.c4State !== last.c4State) {
      if (m.c4State === "planted") audio.reactArena("PLANT", crowd);
      if (m.c4State === "defused") audio.reactArena("DEFUSE", crowd);
      if (m.c4State === "exploded") audio.reactArena("EXPLOSION", crowd);
    }
    if (m.roundLog.length > last.roundLog.length) {
      audio.playRoundEnd(E.getUserScore(m) > E.getUserScore(last));
      const best = m.highlights[0];
      audio.reactArena(
        B.underdogComeback(m)
          ? "UNDERDOG"
          : best?.kind === "CLUTCH" && best.id !== last.highlights[0]?.id
            ? "CLUTCH"
            : "ROUND",
        crowd,
      );
    }
    audio.setArenaTension(B.clutchIntensity(m, m.clutch?.unitId ?? null));
    if (m.c4State === "planted" && performance.now() > beep.current) {
      audio.playC4Beep(m.c4TimerSec);
      beep.current =
        performance.now() + 1000 * audio.c4BeepIntervalSec(m.c4TimerSec);
    }
    // Quem pulou não quer ouvir a narração do que não viu.
    if (leapt.current) leapt.current = false;
    else
      B.casterCuesBetween(last, m, Date.now()).forEach((c) =>
        caster.current.push(c),
      );
  }, [m, crowd]);
  useEffect(() => {
    const id = setInterval(() => {
      const next = caster.current.tick(Date.now());
      if (next.started && next.cue) audio.playCasterCue({ ...next.cue, text: td(next.cue.text) }, getLocale());
      air(next.cue);
    }, 200);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!pulse) return;
    audio.playHeartbeat(pulse);
    const id = setInterval(
      () => audio.playHeartbeat(pulse),
      1000 * audio.heartbeatIntervalSec(pulse),
    );
    return () => clearInterval(id);
  }, [pulse]);
  // Na carreira solo, cada round volta para os olhos do seu jogador.
  const [seenRound, seeRound] = useState(m.round);
  if (seenRound !== m.round) {
    seeRound(m.round);
    if (m.solo && !replay) watch(m.solo.playerId);
  }
  function startReplay(next: HighlightClip | null) {
    if (!next) return;
    if (!replay) beforeReplay.current = { view, pov };
    look(next.outside ? "BROADCAST" : "GOTV_FPS");
    watch(next.playerId);
    play(next);
  }
  function pickEncores(on: boolean) {
    setEncores(on);
    saveEncore(on);
  }
  // Contra gente ninguém vê o outro time pela parede.
  const xrays = XRAYS.filter(([k]) => !online || k !== "ALL");
  const xray: Xray = online && xrayPick === "ALL" ? "TEAM" : xrayPick,
    xrayText = `X-Ray: ${t(XRAYS.find(([k]) => k === xray)![1])}`;
  function pickXray(next: Xray) {
    setXray(next);
    saveXray(next);
    tell(`X-Ray: ${t(XRAYS.find(([k]) => k === next)![1])}`);
  }
  function pickAsks(on: boolean) {
    setAsks(on);
    saveMoments(on);
  }
  // Quem sobrou sozinho aparece na tela antes de a pessoa decidir por ele.
  useEffect(() => {
    // Com a pergunta de sair aberta, o lance espera a resposta: ele abria por cima dela.
    if (!bracing || asking) return;
    audio.playSlowIn();
    const id = setTimeout(() => brace(m.round), BRACE_MS);
    return () => clearTimeout(id);
  }, [bracing, asking, m.round]);
  function pickReel(on: boolean) {
    setReel(on);
    saveReel(on);
  }
  /** Sem a cena não há bala no ar nem replay em 1ª pessoa. */
  function toRadar() {
    endReplay();
    if (recording) void stopClip();
    watch(onAir);
    setDirector(null);
    draw(false);
    hold([]);
    drown(false);
  }
  function pickScreen(next: MatchScreen) {
    if (next === screen && stage3d.phase !== "OFF") return;
    if (next === "3D") sendScene({ kind: "ASK", quality: sceneQuality() });
    else toRadar();
    setScreen(next);
    saveScreen(next);
  }
  function pickGraphics(next: Graphics) {
    setGraphics(next);
    saveGraphics(next);
    const quality = sceneQuality();
    if (screen === "RADAR" || quality === stage3d.quality) return;
    toRadar();
    sendScene({ kind: "ASK", quality });
  }
  function startSkip(target: SkipTarget) {
    if (online || fast || live.finished) return;
    endReplay();
    pass({ round: live.round, mine: E.getUserScore(live), theirs: E.getOpponentScore(live) });
    skip({ target, from: live.round });
  }
  /** Fecha o pulo no ponto em que ele chegou. */
  function landSkip(m: LiveMatchState | null) {
    if (m) {
      leapt.current = true;
      hold([]);
      set(m);
      if (m.finished) climax.closeNow();
    }
    ahead.current = null;
    pass(null);
    skip(null);
  }
  const land = useRef(landSkip);
  useLayoutEffect(() => {
    land.current = landSkip;
  });
  const career = solo?.player;
  useEffect(() => {
    if (!fast) return;
    let [gone, frame] = [false, 0];
    const settle = settleFor(fast.target);
    let now = latest.current.m;
    keepGoing.current = false;
    loadStagedMeta(now.mapId, false).then(
      (meta) => {
        const tick = (y: LiveMatchState, sec: number) =>
          career ? S.tickSoloMatch(y, career, sec / y.speed, meta) : E.tickLiveMatch(y, sec / y.speed, meta);
        const work = () => {
          if (gone) return;
          const r = skipAhead(now, fast.target, fast.from, tick, SKIP_BUDGET_MS, settle);
          now = ahead.current = r.match;
          if (r.status !== "MORE") {
            keepGoing.current = r.status === "ASK" && fast.target === "END";
            return land.current(now);
          }
          pass((p) => (p?.round === now.round && p.mine + p.theirs === now.roundLog.length ? p : { round: now.round, mine: E.getUserScore(now), theirs: E.getOpponentScore(now) }));
          frame = requestAnimationFrame(work);
        };
        work();
      },
      () => !gone && land.current(null),
    );
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, [fast, career]);
  function decideBench(choiceId: CoachChoice, assistant: boolean) {
    const next = E.answerCoachDecision(live, choiceId, assistant ? "ASSISTENTE" : "TECNICO"),
      last = next.coach?.log.at(-1);
    set(next);
    const risky = m.coach?.pending && COACH_CHOICES[m.coach.pending.kind].options.find(([id]) => id === choiceId)?.[1].risk;
    if (last && risky) tell(t(last.failed ? "coach.failed" : "coach.worked", { pp: roundPts(last.pp) }));
  }
  function endReplay() {
    if (!replay) return;
    look(beforeReplay.current.view);
    watch(beforeReplay.current.pov);
    play(null);
  }
  /** Resolve o momento-chave da carreira solo, com ou sem a nota do mini-game. */
  function decide(choiceId: string, performance?: M.MinigameResult) {
    if (!moment || !solo) return;
    const r = S.resolveSoloKeyMoment(live, solo, moment.id, choiceId, performance);
    choose(null);
    if (r.result) seal({ choiceId, r, result: r.result });
    else set(r.match);
  }
  function settleMoment() {
    if (!fate) return;
    const { r } = fate;
    seal(null);
    set(r.match);
    saveSolo({ ...r.state, liveMatch: r.match });
    if (keepGoing.current && !r.match.finished) startSkip("END");
  }
  async function stopClip() {
    record(false);
    try {
      await viewport.current?.stopClip();
      tell(t("live.clipeSalvoNosDownloads"));
    } catch {
      tell(t("live.aGravacaoFalhouTenteDeNovo"));
    }
  }
  async function startClip() {
    try {
      const kind = await viewport.current?.startClip();
      record(kind === "video");
      tell(
        kind === "video"
          ? ""
          : kind === "photo"
            ? t("live.esteNavegadorNaoGravaVideoFoto")
            : t("live.aCena3dAindaNaoAbriu"),
      );
    } catch {
      tell(t("live.esteNavegadorNaoConseguiuGravar"));
    }
  }
  const clipFull = useEffectEvent(() => void stopClip());
  useEffect(() => {
    if (!recording) return;
    const id = setTimeout(() => clipFull(), MAX_CLIP_MS);
    return () => clearTimeout(id);
  }, [recording]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => tell(""), 5000);
    return () => clearTimeout(id);
  }, [notice]);
  // Sem mexer em nada por 3 s, os controles saem da frente. Pausa, menu aberto e foco de teclado seguram (CSS).
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      rest(false);
      clearTimeout(timer);
      timer = window.setTimeout(() => rest(true), IDLE_MS);
    };
    wake();
    const events = ["pointermove", "pointerdown", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, []);
  const step = (way: 1 | -1) => {
      watch(B.stepPov(m.units.map(({ id }, i) => ({ id, alive: B.canWatch(m, i) })), onAir, way) ?? onAir);
      if (view === "BROADCAST") look("GOTV_FPS");
    },
    nextOf = <T,>(list: readonly T[], now: T) =>
      list[(list.indexOf(now) + 1) % list.length],
    viewLabel = B.CAMERA_VIEWS.find((v) => v.id === view)?.label,
    // Quem trocou de clube leva a camisa ou o escudo novo. Carta do Ultimate fica só com a foto.
    movedTo = (u?: LiveMatchState["units"][number]) => {
      if (!u) return undefined;
      const club = m.units.indexOf(u) < 5 ? home : m.opponent.id;
      return life && club && hasMoved(u.nick, club, findClub(club)) ? club : undefined;
    },
    clubOf = (own: boolean) =>
      own ? (findClub(home)?.name ?? tag) : m.opponent.name;
  const timeouts = E.pausesLeft(live),
    prep = replay ? [] : prepRows(m),
    verdict = m.roundPhase === "ended" ? (m.roundLog[m.roundLog.length - 1]?.winner === "USER" ? "won" : "lost") : null;
  // Entre um round e outro, o lugar das chamadas é da próxima jogada. Ela fica na tela durante o replay do lance.
  const upNext = useMemo(
      () => (online ? null : nextPlays(live)),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a partida muda 15x por segundo; no intervalo, só o que o banco mexe
      [online, live.round, live.roundPhase, live.finished, live.coach?.play, live.activePlanId, live.board, live.plan, live.prep],
    ),
    choosing = fast || entering || (replay && !climax.encore) ? null : upNext,
    marked = choosing?.picked ? { play: playIn(live, choosing.picked)!, spots: live.board?.plays?.find((p) => p.id === choosing.picked)?.spots } : null;
  const waits = online ? null : heldPlay(live),
    own = waits ?? (live.play?.picked ? live.play.id : null),
    called = benchCalls(live),
    orders = callsView(live, !!replay || entering || (still && !live.paused), booked === live.round, !live.solo, online ? ["Z", "C", "V", "B", "G", "BOOK"].map((id) => keys.MAIN[id]).concat("P") : undefined),
    tags = m.units.map((u) => {
      const tag = replay ? null : callTag(live, u);
      return tag && { tone: tag.tone, text: t(tag.key, tag.params) };
    });
  const feat = bracing && clutcher ? aloneFeat(clutcher, m.clutch?.against ?? 1) : climax.feat && featOf(live, climax.feat);
  const badPhoto = (url: string) => breakPhoto((list) => (list.includes(url) ? list : [...list, url])),
    streaks = roundStreaks(m),
    soloNick = m.solo && m.units.find((u) => u.id === m.solo!.playerId)?.nick;
  const guiding = guideView(live, guided, !!online || !!replay || entering || (still && !live.paused));
  const openBook = (on: boolean) => bookRound(on ? live.round : 0);
  // A gaveta fecha quando as chamadas saem da tela: na próxima jogada, no replay e no fim. Senão ela voltaria aberta no round seguinte.
  const callsUp = callsOpen && !choosing && !m.finished && !replay;
  if (callsOpen && !callsUp) showCalls(false);
  // Os blocos congelados (Frozen) chamam por aqui: o clique sempre vê a partida de agora.
  const handlers = {
    step,
    startReplay,
    endReplay,
    exit,
    onToggleMute,
    roundReplay: () => startReplay(B.buildRoundClip(m)),
    clipReplay: () => startReplay(clip),
    leave: () => {
      if (m.finished) return exit();
      ask(true);
      leaving.current?.showModal();
    },
    // N: no replay da transmissão volta para a partida; fora dele, vai ao próximo round.
    next: () => (climax.encore ? climax.leave(endReplay) : startSkip("ROUND")),
    leaveEncore: () => {
      if (climax.encore) climax.leave(endReplay);
      return climax.encore;
    },
    order: (o: CoachOrder) => set((x) => E.applyCoachOrder(x, o)),
    screenTo: pickScreen,
    graphicsTo: pickGraphics,
    xrayNext: () => pickXray(nextOf(xrays.map(([k]) => k), xray)),
    tactic: () => (online ? canPause(online.room) && online.client.requestTimeout() : timeouts > 0 && board(true)),
    pick: (id: string | null) => {
      audio.playRadio();
      set((x) => E.applyCoachOrder(x, { play: id }));
    },
    // Pela tecla ou pelo botão, a chamada é a que o painel mostra agora.
    call: (key: string) => {
      if (choosing) {
        const id = pickOf(choosing, key);
        if (id === undefined) return false;
        // Quem apertou no último segundo do round queria a chamada, e não a jogada do próximo.
        if (live.paused || E.INTERMISSION_SECONDS - live.intermissionSec >= PICK_AFTER) act.current.pick(id);
        return true;
      }
      const page = [...(orders.book ?? []), ...orders.direct].find((x) => x.id === key);
      if (page) {
        if (!page.ready) return true;
        audio.playRadio();
        openBook(false);
        if (online) online.client.quickCall(page.call, page.site);
        else set((x) => E.applyLiveQuickCall(x, x.userSide, page.call, page.site));
        return true;
      }
      const o = orders.options.find((x) => x.key === key);
      if (!o?.ready) return false;
      audio.playRadio();
      if (online) online.client.quickCall(o.call, o.wanted);
      else set((x) => E.applyLiveQuickCall(x, x.userSide, o.call, o.wanted));
      return true;
    },
    // A letra vale pelo que a pessoa escolheu para ela: no livro aberto, só as do livro.
    press: (letter: string) => {
      if (choosing) return act.current.call(letter);
      if (orders.book) {
        if (letter === keys.MAIN.BOOK && !actionOf(keys, live.userSide, letter)) openBook(false);
        else act.current.call(actionOf(keys, live.userSide, letter) ?? "");
        return true;
      }
      if (online && letter === "P") {
        act.current.tactic();
        return true;
      }
      const near = orders.direct.find((x) => x.key === letter);
      if (near) return act.current.call(near.id);
      const id = actionOf(keys, "MAIN", letter);
      if (!id) return false;
      if (id === "BOOK") {
        if (orders.more) openBook(true);
        return orders.more > 0;
      }
      const order = GUIDE_DUTIES.find((d) => GUIDE_KEYS[d] === id);
      if (!order) return act.current.call(id);
      if (guiding?.options.find((o) => o.duty === order)?.ready) act.current.guide(guiding.id, order);
      return !!guiding;
    },
    /** O número leva a câmera e a ordem para o mesmo jogador. */
    number: (index: number) => {
      const u = live.units[index];
      if (u?.alive && u.side === live.userSide) guideTo(u.id);
    },
    book: openBook,
    shutBook: () => {
      if (orders.book) openBook(false);
      return !!orders.book;
    },
    guide: (id: string, duty: GuideDuty) => {
      audio.playRadio();
      set((x) => E.applyGuide(x, id, duty));
    },
    answer: (index: number | null) => {
      if (index !== null) audio.playRadio();
      set((x) => answerMoment(x, index));
    },
    clip: () => void (recording ? stopClip() : startClip()),
    report: () => {
      if (!online) set((x) => (x.finished ? x : { ...x, paused: true }));
      openReport();
    },
    spray: () => {
      if (!paintJob || !life) return;
      life.spray(paintJob);
      tell(
        t("live.dePintadoEm", { title: td(paintJob.title), playerNick: paintJob.playerNick, mapId: mapDisplayName(m.mapId) }),
      );
    },
  };
  const act = useRef(handlers);
  useLayoutEffect(() => {
    act.current = handlers;
  });
  // Esc fecha o menu aberto; sem menu, pausa. Clique fora também fecha.
  useEffect(() => {
    const openMenu = () =>
      root.current?.querySelector<HTMLDetailsElement>(".gotv-menu[open]");
    const onKey = (e: KeyboardEvent) => {
      const letter = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !(e.target instanceof HTMLElement && e.target.closest("input,select,textarea")) ? e.key.toUpperCase() : "";
      if (letter === "X" && !document.querySelector("dialog[open]")) {
        return act.current.xrayNext();
      }
      if (letter && !document.querySelector("dialog[open]")) {
        if (letter === "N") return act.current.next();
        const seat = B.povIndexFromKey(letter);
        if (seat !== null) return act.current.number(seat);
        if (act.current.press(letter)) return;
      }
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (fast) return land.current(ahead.current);
      if (act.current.leaveEncore() || act.current.shutBook()) return;
      const menu = openMenu();
      if (menu) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      } else if (callsUp) showCalls(false);
      else if (teams) showTeams(false);
      else if (cleanHud) setCleanHud(false);
      else if (!online)
        set((x) => (x.finished ? x : { ...x, paused: !x.paused }));
    };
    const onDown = (e: PointerEvent) => {
      const menu = openMenu();
      if (menu && !menu.contains(e.target as Node)) menu.open = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [online, teams, callsUp, cleanHud, fast]);
  const question = asks && !online && !replay && !fast && !entering && !timeout ? askOpen(live) : null,
    // Com a pergunta aberta a partida anda em câmera lenta: ninguém perde o lance, e dá tempo de ler.
    pace = question ? MOMENT_SPEED : m.speed;
  const shownMatch = timeout || moment || offer || decision || fast || asking || rekeying ? { ...live, paused: true } : question ? { ...live, speed: pace as LiveMatchState["speed"] } : live;
  const onAdvance = online
    ? undefined
    : (dt: number, meta: MapMeta) => {
                const advance = (x: LiveMatchState, sec: number) => {
                  const next = solo ? S.tickSoloMatch(x, solo.player, sec, meta) : E.tickLiveMatch(x, sec, meta);
                  return next.finished && !x.finished ? E.playEpilogue(next, meta) : next;
                };
                // A velocidade já está nos passos: o rolo anda em segundos de jogo.
                const tick = (y: LiveMatchState, sec: number) => advance(y, sec / y.speed);
                // O rolo para na virada do round, e o mesmo instante segue com a pergunta aberta.
                const asked = (x: LiveMatchState) => (asks ? openMoment(x) : x);
                if (!reel) {
                  if (entering) return;
                  if (!meta.stage) return set((x) => advance(x, dt));
                  owed.current += dt * pace;
                  const ticks = Math.floor(owed.current / AHEAD_STEP + 1e-6);
                  owed.current -= ticks * AHEAD_STEP;
                  if (ticks) set((x) => asked(advanceAhead(x, ticks, tick, stop)));
                  return;
                }
                reelTick.current = tick;
                // O próximo round é gravado aos poucos enquanto este passa na tela; de uma vez, travava o quadro.
                const upcoming = asked(nextRecording(local));
                const holding = upcoming === local;
                // Sem rolo nenhum (começo da partida, volta de uma escolha), a tela espera a gravação em vez de travar.
                const budget = !holding ? REEL_AHEAD_MS : isWaiting() ? REEL_COVERED_MS : REEL_HOLD_MS;
                if (!prepareReel(upcoming, tick, budget, needsUser) && holding) return;
                // A entrada dos times é o tempo de gravar o primeiro round.
                if (entering) return;
                owed.current += dt * pace;
                const ticks = Math.floor(owed.current / REEL_STEP + 1e-6);
                if (!ticks) return;
                owed.current -= ticks * REEL_STEP;
                set((x) => asked(advanceReel(x, ticks, tick, stop)));
              };
  const unitsKey = m.units
      .map((u) =>
        [u.id, u.nick, u.side, u.alive, u.hp, u.weapon, u.armor, u.money, u.kills, u.deaths, u.utilities.join("."), u.hasKit, u.hasC4, streaks[u.id], !u.alive && adrOf(m, u), !u.alive && justFell(m, u.id)].join(","),
      )
      .join("|"),
    // O painel do técnico muda com as ordens, o placar por estilo e a leitura do rival.
    coachKey = m.coach && JSON.stringify([m.coach.plans, m.coach.buy, m.coach.record, m.coach.rivalStyle, m.coach.rivalSince, m.round, m.roundPhase === "ended", m.userSide]),
    feedKey = m.killFeed.slice(0, 5).map((k) => k.id).join("|");
  return (
    <div
      className="gotv"
      ref={root}
      data-idle={(idle && !still) || undefined}
      data-teams={teams || undefined}
      data-calls={callsUp || undefined}
      data-clean={cleanHud || undefined}
      data-screen={flat ? "radar" : undefined}
      data-cine={climax.cine || bracing || undefined}
      data-asking={question ? "" : undefined}
    >
      {flat && <MatchRadarStage ref={viewport} match={shownMatch} onAdvance={onAdvance} onPovChange={watch} />}
      {screen === "3D" && (stage3d.phase === "ON" || stage3d.phase === "BACK") && (
      <MatchViewport3D
        key={stage3d.build}
        ref={flat ? undefined : viewport}
        quality={stage3d.quality}
        // A cartela final também tampa tudo; o replay pedido nela acorda a cena.
        resting={!!fast || (!!climax.over && !cup && !replay)}
        style={flat ? { position: "absolute", inset: 0, visibility: "hidden" } : undefined}
        onDown={(why, opening) => {
          toRadar();
          sendScene(why === "FELL" ? { kind: why, opening } : { kind: why });
        }}
        onDrowning={() => {
          if (stage3d.quality !== "high") return;
          drown(true);
          // No automático, a próxima partida já abre leve.
          noteHeavy();
        }}
        onHeavy={graphics === "AUTO" && stage3d.quality === "high" ? () => sendScene({ kind: "HEAVY" }) : undefined}
        view={!hero ? view : gaming ? "GOTV_FPS" : "HERO"}
        povPlayerId={hero ?? pov}
        onPovChange={(id) => {
          watch(id);
          // Escolher um jogador pelo teclado tira a tela do diretor.
          if (view === "BROADCAST") look("GOTV_FPS");
        }}
        grafites={life?.grafites}
        onShots={(n) =>
          count((x) => {
            const same = x.key === magKey;
            return {
              key: magKey,
              fired: n,
              // Contador que volta a zero é recarga: o que saiu do pente veio da reserva.
              spent: same ? x.spent + (n < x.fired ? x.fired : 0) : 0,
            };
          })
        }
        weaponSticker={sticker}
        stickerPool={stickerPool}
        cosmetics={cosmetics}
        clubs={clubs}
        arenaAccentColor={accent}
        heartbeatIntensity={heartbeat}
        replay={replay}
        onReplayEnd={climax.encore ? () => climax.leave(endReplay) : endReplay}
        climax={climax.lit}
        onClimax={climax.strike}
        xray={!hero && xray !== "OFF" && !climax.encore}
        xrayRivals={xray === "ALL"}
        hideCrosshair={gaming}
        photoOf={(nick) => playerPhoto(nick, broken)}
        tagOf={(index) => tags[index] ?? undefined}
        onPhotoError={badPhoto}
        onDirectorChange={setDirector}
        match={shownMatch}
        onImpact={(id, hp) => hold((h) => (!h.length ? h : id ? releaseHit(h, id, hp) : []))}
        onSceneChange={(on) => {
          draw(on);
          if (on) sendScene({ kind: "UP" });
          else hold([]);
        }}
        onAdvance={flat ? undefined : onAdvance}
      />
      )}
      <div className="gotv-bars" aria-hidden="true" />
      <div className="gotv-mapbox">
        <div className="gotv-map-head">
          <b>{m.venueContext?.event ? td(m.venueContext.event) : t("landing.online")}</b>
          {phase && <span>{phase}</span>}
        </div>
        <GotvRadar2D
          match={m}
          pov={onAir}
          viewport={viewport}
          replaying={replay !== null}
          ahead={marked}
          big={flat}
        />
        <div className="gotv-map-foot" data-live={(!replay && !m.paused && !m.finished) || undefined}>
          <b>{mapDisplayName(m.mapId)}</b>
          <span>{replay ? t("live.replay") : series ? t("cup.map", { map: series.map, bestOf: series.bestOf }) : online ? t("landing.online") : t(reel ? "live.melhoresMomentos" : "live.mapaInteiro")}</span>
        </div>
      </div>
      <Frozen
        deps={[t, prep.map((r) => [r.id, r.pp, r.live, r.counted, r.total, r.won, r.left].join()).join("|"), verdict]}
        render={() => <PrepStrip rows={prep} result={verdict} />}
      />
      <div className="gotv-top">
        <Frozen
          deps={[t, m.userSide, m.opponent, home, tag, m.scoreTR, m.scoreCT, planted, m.c4Site, clockLabel, clock, leap, !replay]}
          render={() => (
        <div className="gotv-score" data-planted={planted || undefined}>
          {(["TR", "CT"] as const).map((side) => {
            const c = m.userSide === side ? null : m.opponent;
            return (
              <div key={side} className={side} data-own={!c || undefined}>
                {c && !findClub(c.id)?.logoUrl ? (
                  <I.ClubCrest club={c} size={32} />
                ) : c || home ? (
                  <Logo id={c?.id ?? home} />
                ) : null}
                <span className="gotv-club">
                  <strong>{c?.tag ?? tag}</strong>
                  {series && (
                    <span className="gotv-maps" role="img" aria-label={t("cup.map", { map: series.map, bestOf: series.bestOf }) + " · " + (c ? series.opponent : series.user)}>
                      {Array.from({ length: Math.ceil(series.bestOf / 2) }, (_, i) => <em key={i} data-on={i < (c ? series.opponent : series.user) || undefined} />)}
                    </span>
                  )}
                </span>
                <b><NumberShift key={c?.id ?? "nos"} value={side === "TR" ? m.scoreTR : m.scoreCT} bare /></b>
              </div>
            );
          })}
          <div className="gotv-clock">
            <strong>{minutes(clock)}</strong>
            <small>
              {planted ? t("live.c4NoSite", { c4Site: m.c4Site }) : clockLabel}
              {leap && !replay && <span key={`${leap.round}:${leap.at}`} className="gotv-leap" aria-hidden="true">+{leap.read.sec} s</span>}
            </small>
          </div>
        </div>
          )}
        />
        {(!m.finished || !climax.over) && !entering && (!replay || replay.round === m.round) && (
          <RoundPanel m={m} leap={leap} work={bombWork(m)} photoOf={(nick) => playerPhoto(nick, broken)} movedTo={movedTo} kits={clubs} onBad={badPhoto} />
        )}
        {m.paused && !m.finished && (
          <p className="gotv-pause">{t("live.pressaoChanceDaNoRound", { arenaLabel: m.venueContext?.arenaLabel ?? t("landing.online"), crowd: crowd > 0 && t("live.pessoas", { crowd: formatNumber(crowd) }), pressure: td(PRESSURE[m.venueContext?.pressure ?? "BAIXA"]) ?? m.venueContext?.pressure.toLowerCase(), tag, roundWinProbability: E.estimateRoundWinProbability(m) })}</p>
        )}
        {notice && (
          <p className="gotv-notice" role="status">
            {notice}
          </p>
        )}
        {screen === "3D" && stage3d.phase !== "ON" && <SceneNote phase={stage3d.phase} retry={() => pickScreen("3D")} />}
        {open && !entering && !flat && drawing && stage3d.quality === "low" && graphics !== "LIGHT" && <LightNote />}
        {drowning && (
          <p className="gotv-notice" role="status">
            {t("live.scene.slow")}
            <button onClick={() => pickGraphics("LIGHT")}>{t("live.scene.goLight")}</button>
          </p>
        )}
      </div>
      <Frozen
        deps={[t, !online, m.round, cleanHud]}
        render={() => (
          <>
      <button
        type="button"
        className="gotv-clean-toggle"
        aria-label={t(cleanHud ? "live.cleanShow" : "live.cleanHide")}
        title={t(cleanHud ? "live.cleanShow" : "live.cleanHide")}
        onClick={() => {
          showTeams(false);
          showCalls(false);
          setCleanHud(!cleanHud);
        }}
      >
        <EyeIcon off={cleanHud} />
      </button>
      <button
        className="gotv-exit"
        aria-label={t("live.sairDaPartida")}
        onClick={() => act.current.leave()}
      >
        <span>{t("live.sair")}</span>
        <I.Icon name="Fechar" size={14} />
      </button>
      <dialog
        className="gotv-leave"
        ref={leaving}
        aria-label={t("live.sairDaPartida")}
        onClose={() => ask(false)}
      >
        <h2>{t("live.sairDaPartida2")}</h2>
        <p>
          {online ? t("live.sairAgoraEncerraASuaConexao") : t("live.elaFicaSalvaNoRoundVoce", { round: m.round })}
        </p>
        <div>
          <button autoFocus onClick={() => leaving.current?.close()}>{t("live.continuarNaPartida")}</button>
          <button className="on" onClick={() => act.current.exit()}>{t("live.sair")}</button>
        </div>
      </dialog>
          </>
        )}
      />
      {recording && (
        <span className="gotv-rec" role="status">
          REC
        </span>
      )}
      <Frozen
        deps={[feedKey, m.round, m.paused, soloNick]}
        render={() => <KillFeed feed={m.killFeed} round={m.round} still={m.paused} you={soloNick} />}
      />
      <Frozen
        deps={[t, teams, onAir, !replay, m.solo?.playerId, unitsKey, tags.map((x) => x?.text).join(), broken]}
        render={() => (
          <>
      <button
        className="gotv-alive"
        aria-expanded={teams}
        aria-label={t("live.verOsDezJogadores")}
        onClick={() => {
          showCalls(false);
          showTeams(!teams);
        }}
      >
        {(["TR", "CT"] as const).map((side) => {
          const squad = m.units.filter((u) => u.side === side);
          const aliveCount = squad.filter((u) => u.alive).length;
          return (
            <span key={side} className={side}>
              <span className="gotv-alive-num">
                {side === "TR" ? "T" : "CT"} <b>{aliveCount}</b>
              </span>
              <span className="gotv-alive-pips" aria-hidden="true">
                {squad.map((u) => (
                  <i
                    key={u.id}
                    data-dead={!u.alive || undefined}
                    data-low={(u.alive && u.hp <= 25) || undefined}
                    style={{ "--hp": u.alive ? Math.max(0.12, u.hp / 100) : 0 } as CSSProperties}
                  />
                ))}
              </span>
            </span>
          );
        })}
      </button>
      {(["TR", "CT"] as const).map((side) => (
        <div
          className={"gotv-team " + side}
          key={side}
          role="group"
          aria-label={side === "TR" ? t("live.terroristas") : t("live.contraterroristas")}
        >
          {m.units.map((u, i) =>
            u.side !== side ? null : (
              <Seat
                key={u.id}
                u={u}
                n={(i + 1) % 10}
                photo={playerPhoto(u.nick, broken)}
                kit={i < 5 ? clubs.home : clubs.rival}
                movedTo={movedTo(u)}
                onBad={badPhoto}
                on={u.id === onAir}
                you={u.id === m.solo?.playerId}
                target={u.id === m.plan?.starId}
                tag={tags[i]}
                streak={streaks[u.id] ?? 0}
                adr={adrOf(m, u)}
                fell={!u.alive && justFell(m, u.id)}
                off={!B.canWatch(m, i) && !replay && u.id !== onAir}
                onPick={(id) => {
                  watch(id);
                  if (u.side === m.userSide) guideTo(id);
                  look("GOTV_FPS");
                  showTeams(false);
                }}
              />
            ),
          )}
        </div>
      ))}
          </>
        )}
      />
      {choosing && (
        <Frozen
          deps={[t, choosing, called, life?.pledge?.nick, life?.pledge?.limit]}
          render={() => <NextPlay view={choosing} own={live.board?.own} pledge={life?.pledge && { ...life.pledge, used: called }} onPick={(id) => act.current.pick(id)} />}
        />
      )}
      {!choosing && !m.finished && !replay && (
        <>
          <button
            type="button"
            className={"gotv-calls-toggle " + m.userSide}
            aria-expanded={callsUp}
            aria-label={t("live.calls")}
            data-waiting={orders.wait > 0 || undefined}
            onClick={() => {
              showTeams(false);
              showCalls((v) => !v);
            }}
          >
            <I.Icon name="Tática" size={16} />
            <span>{t("live.callsShort")}</span>
            {orders.wait > 0 && <small>{orders.wait}s</small>}
          </button>
          <Frozen
            deps={[t, m.userSide, JSON.stringify(orders), JSON.stringify(guiding), online && JSON.stringify([online.room.opening, online.room.sent]), keys, called, life?.pledge?.nick, life?.pledge?.limit]}
            render={() => (
              <CallsPanel
                view={orders}
                side={m.userSide}
                pledge={life?.pledge && { ...life.pledge, used: called }}
                keys={keys}
                onCall={(key) => {
                  act.current.call(key);
                  showCalls(false);
                }}
                onBook={(on) => act.current.book(on)}
                onKeys={() => rekey(true)}
                onClose={() => showCalls(false)}
              >
                {online && <CallStatus room={online.room} m={live} />}
                {guiding && (
                  <GuidePanel
                    view={guiding}
                    keys={keys.MAIN}
                    onPick={guideTo}
                    onGuide={(id, duty) => {
                      act.current.guide(id, duty);
                      showCalls(false);
                    }}
                  />
                )}
              </CallsPanel>
            )}
          />
        </>
      )}
      {question && <MomentCard key={question.round} m={live} ask={question} onPick={(index) => act.current.answer(index)} />}
      {rekeying && <CallKeysDialog keys={keys} onChange={setKeys} onClose={() => rekey(false)} />}
      {!replay && !fast && !entering && <CallShout m={live} call={openCall(live, live.userSide)} />}
      {!replay && !fast && own && live.roundPhase !== "ended" && live.roundElapsedSec < OWN_PLAY_SEC && !openCall(live, live.userSide) && <OwnPlay key={live.round} id={own} own={live.board?.own} mastery={live.play?.mastery ?? live.board?.plays?.find((p) => p.id === own)?.mastery} side={live.userSide} held={own === waits} />}
      {online && !m.finished && !replay && <PauseButton room={online.room} onPause={() => act.current.tactic()} />}
      {!online && !m.finished && !replay && <NextRound m={live} busy={!!fast || entering} onNext={() => startSkip("ROUND")} />}
      {!online && !m.finished && !replay && <SimulateRest busy={!!fast || entering} onGo={() => startSkip("END")} />}
      {climax.encore && (
        <button className="gotv-next" aria-label={t("live.skipReplay")} aria-keyshortcuts="N" onClick={() => act.current.next()}>
          <kbd aria-hidden="true">N</kbd>
          <span>{t("live.skipReplay")}</span>
          <SkipIcon />
        </button>
      )}
      <div className="gotv-bottom">
        {chat.length > 0 && !replay && !m.finished && (
          <div className="gotv-chat" aria-hidden>
            {chat.map((l) => (
              <p key={l.id}>
                <b>{l.user}</b> {td(l.text)}
              </p>
            ))}
          </div>
        )}
        {(replay || cue || comm) && !m.finished && (
          <p className="gotv-caption" data-hype={replay ? undefined : cue?.hype}>
            <b>{replay ? t("live.replay") : cue || comm?.speaker === "CASTER" ? t("live.caster") : comm?.speaker === "TORCIDA" ? t("press.torcida") : comm?.speaker}</b>{" "}
            {replay ? /round \d/i.test(replay.label) ? replay.label.replace(/^replay /i, "") : t("live.round2", { label: td(replay.label), round: replay.round }) : (td(cue?.text) ?? td(comm?.text))}
          </p>
        )}
        {feat && <RoundFeat key={feat.nick + feat.big} feat={feat} hold={bracing} photo={playerPhoto(feat.nick, broken)} kit={feat.side === m.userSide ? clubs.home : clubs.rival} movedTo={movedTo(m.units.find((u) => u.nick === feat.nick && u.side === feat.side))} onBad={badPhoto} onGone={climax.clearTitle} />}
        {!feat && !flat && (view === "GOTV_FPS" || (view === "BROADCAST" && !!director && (director.mode === "POV" || director.shot === "CHASE"))) && star.alive && !m.finished && !replay && (
          <Frozen
            deps={[t, star.id, star.side, star.nick, star.hp, star.armor, star.weapon, sticker.nick, sticker.tier, clubOf(ownTeam), view === "BROADCAST" && director?.reason, ammo.fired, ammo.spent, streaks[star.id], broken]}
            render={() => (
              <Watched
                u={star}
                photo={playerPhoto(star.nick, broken)}
                kit={ownTeam ? clubs.home : clubs.rival}
                movedTo={movedTo(star)}
                onBad={badPhoto}
                rival={!ownTeam}
                line={(view === "BROADCAST" && !!director?.reason && bareLine(td(director.reason), star.nick, m.units.map((u) => u.nick))) || clubOf(ownTeam)}
                note={t("live.sticker", { nick: sticker.nick, tier: td(sticker.tier) })}
                bullets={B.bulletsLeft(star.weapon, ammo.fired)}
                reserve={Math.max(0, B.RESERVE[star.weapon] - ammo.spent)}
                streak={streaks[star.id] ?? 0}
              />
            )}
          />
        )}
        <Frozen
          deps={[t, !online, m.paused, reel, encores, asks, m.speed, view, flat, screen, graphics, !!fast, m.finished, coachKey, xray, onAir, !replay, star.nick, viewLabel, (m.replayBuffer?.length ?? 0) > 1, clip, paintJob?.id, paintJob?.title, !life, painted, recording, muted, volume, uiVolume, matchVolume, chatOn, voice, audio.isCasterVoiceAvailable(), timeouts, E.timeoutsOf(m), stage3d.quality]}
          render={() => (
        <div
          className="gotv-bar"
          role="toolbar"
          aria-label={t("live.controlesDaTransmissao")}
        >
          {!online && (
            <>
              <button
                className="gotv-play"
                aria-label={m.paused ? t("live.retomar") : t("live.pausar")}
                onClick={() => patch({ paused: !m.paused })}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                  <path
                    fill="currentColor"
                    d={m.paused ? "M3 1.5 14 8 3 14.5Z" : "M3 2h3.5v12H3zM9.5 2H13v12H9.5z"}
                  />
                </svg>
              </button>
              <button className="gotv-reel" aria-pressed={reel} title={t(reel ? "live.melhoresMomentos" : "live.mapaInteiro")} onClick={() => pickReel(!reel)}>{t("live.melhoresMomentos")}</button>
              <div className="gotv-speeds" role="group" aria-label={t("live.velocidade")}>
                {([1, 2, 4] as const).map((speed) => (
                  <button
                    key={speed}
                    aria-pressed={speed === m.speed}
                    onClick={() => patch({ speed })}
                  >
                    {speed}x
                  </button>
                ))}
              </div>
              <button
                className="gotv-speed"
                aria-label={t("live.velocidadeXTrocar", { speed: m.speed })}
                onClick={() =>
                  patch({ speed: nextOf([1, 2, 4] as const, m.speed) })
                }
              >
                {m.speed}x
              </button>
              <hr />
            </>
          )}
          {!flat && (
            <>
          <div className="gotv-wide" role="group" aria-label={t("live.camera")}>
            {B.CAMERA_VIEWS.map((v) => (
              <button
                key={v.id}
                aria-pressed={view === v.id}
                onClick={() => look(v.id)}
              >
                {td(v.label)}
              </button>
            ))}
          </div>
          <button
            className="gotv-slim"
            aria-label={t("live.cameraTrocar", { viewLabel })}
            onClick={() =>
              look(
                nextOf(
                  B.CAMERA_VIEWS.map((v) => v.id),
                  view,
                ),
              )
            }
          >
            <I.Icon name="Filme" size={18} />
          </button>
          <button
            type="button"
            className="gotv-xray"
            aria-pressed={xray !== "OFF"}
            aria-label={xrayText}
            title={`${xrayText} (X)`}
            onClick={() => act.current.xrayNext()}
          >
            <span>X-Ray<span className="gotv-xray-who">: {xrayText.slice(7)}</span></span>
          </button>
          <hr />
            </>
          )}
          {!online && !replay && (
            <button className="gotv-screen" aria-pressed={screen === "RADAR"} title={t("live.tela")} onClick={() => act.current.screenTo(screen === "RADAR" ? "3D" : "RADAR")}>{t("live.minimapa")}</button>
          )}
          <button
            className="gotv-slim"
            aria-label={t("live.naCameraProximoJogador", { nick: star.nick })}
            onClick={() => act.current.step(1)}
          >
            <I.Icon name="Equipe" size={18} />
          </button>
          <hr />
          <details className="gotv-menu" name="gotv-menu">
            <summary aria-label={t("live.tatica")}>
              <span>{t("live.tatica")}</span>
              <I.Icon name="Tática" size={18} />
            </summary>
            <div data-coach={m.coach ? "" : undefined}>
              <CoachPanel m={m} order={(o) => act.current.order(o)} />
              {!online && (
                <button className="gotv-timeout" disabled={!timeouts} onClick={() => act.current.tactic()}>
                  {t("live.timeoutPranchetaDoIgl")}
                  <small>{t("live.pausesLeft", { left: timeouts, total: E.timeoutsOf(m) })}</small>
                </button>
              )}
            </div>
          </details>
          <details className="gotv-menu" name="gotv-menu">
            <summary aria-label={t("live.maisReplayClipeSomEChat")}>
              <span>{t("live.mais")}</span>
              <I.Icon name="Menu" size={18} />
            </summary>
            <div>
              {!online && !replay && (["3D", "RADAR"] as const).map((k) => (
                <button key={k} className="gotv-screen-menu" aria-pressed={screen === k} onClick={() => act.current.screenTo(k)}>
                  {k === "3D" ? "3D" : t("live.minimapa")}
                </button>
              ))}
              {!online && !replay && [true, false].map((on) => (
                <button key={String(on)} className="gotv-reel-menu" aria-pressed={reel === on} onClick={() => pickReel(on)}>
                  {on ? t("live.melhoresMomentos") : t("live.mapaInteiro")}
                </button>
              ))}
              <button onClick={() => rekey(true)}>{t("calls.keys")}</button>
              {!online && !m.solo && (
                <button aria-pressed={asks} onClick={() => pickAsks(!asks)}>{t("moment.setting")}</button>
              )}
              {!online && screen === "3D" && (
                <button aria-pressed={encores} onClick={() => pickEncores(!encores)}>{t("live.autoReplay")}</button>
              )}
              {!flat && !replay && (m.replayBuffer?.length ?? 0) > 1 && (
                <button onClick={() => act.current.roundReplay()}>{t("live.replayDoRound")}</button>
              )}
              {!flat && !replay && clip && (
                <button onClick={() => act.current.clipReplay()}>{t("live.replay2", { label: td(clip.label) })}</button>
              )}
              {!flat && (
              <button
                aria-pressed={recording}
                onClick={() => act.current.clip()}
              >
                {recording ? t("live.pararESalvarClipe") : t("live.gravarClipe")}
              </button>
              )}
              {paintJob && life && !replay && (
                <button
                  disabled={painted}
                  onClick={() => act.current.spray()}
                >
                  {painted ? t("live.lanceGrafitado") : t("live.grafitarO", { title: td(paintJob.title) })}
                </button>
              )}
              {screen === "3D" && !replay && (
                <>
                  <h3>X-Ray</h3>
                  {xrays.map(([k, label]) => (
                    <button key={k} aria-pressed={xray === k} onClick={() => pickXray(k)}>{t(label).replace(/^./u, (c) => c.toUpperCase())}</button>
                  ))}
                  <h3>{t("live.graphics")}</h3>
                  {GRAPHICS.map(([k, label]) => (
                    <button key={k} aria-pressed={graphics === k} onClick={() => act.current.graphicsTo(k)}>
                      {t(label)}
                      {/* O automático não diz em qual está, e quem escolheu o alto pode ter caído para o leve. */}
                      {graphics === k && !flat && k !== "LIGHT" && (k === "AUTO" || stage3d.quality === "low") && <small>{t(stage3d.quality === "high" ? "live.graphics.nowHigh" : "live.graphics.nowLight")}</small>}
                    </button>
                  ))}
                </>
              )}
              <h3>{t("live.somEChat")}</h3>
              <button aria-pressed={!muted} onClick={() => act.current.onToggleMute()}>
                {muted ? t("live.ligarSom") : t("app.silenciar")}
              </button>
              <label>{t("live.volume", { volume: Math.round(volume * 100) })}<input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={volume}
                  disabled={muted}
                  onChange={(e) => {
                    audio.setVolume(Number(e.target.value));
                    setLevel(audio.getVolume());
                  }}
                />
              </label>
              {([
                ["interface", "live.volumeInterface", uiVolume, setUiLevel],
                ["match", "live.volumePartida", matchVolume, setMatchLevel],
              ] as const).map(([category, label, level, setTo]) => (
                <label key={category}>{t(label, { volume: Math.round(level * 100) })}<input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={level}
                    disabled={muted}
                    onChange={(e) => {
                      audio.setCategoryVolume(category, Number(e.target.value));
                      setTo(audio.getCategoryVolume(category));
                    }}
                  />
                </label>
              ))}
              {!online && (
                <button aria-pressed={chatOn} onClick={() => showChat(!chatOn)}>{t("live.chatDaTorcida", { value: chatOn ? t("live.ligado") : t("live.desligado") })}</button>
              )}
              {audio.isCasterVoiceAvailable() && (
                <button
                  aria-pressed={voice}
                  onClick={() => setVoice(audio.setCasterVoiceEnabled(!voice))}
                >{t("live.vozDoCaster", { value: voice ? t("live.ligada") : t("live.desligada") })}</button>
              )}
              {BUILD.alpha && (
                <>
                  <h3>{t("alpha.tag")}</h3>
                  <button onClick={() => act.current.report()}>{t("report.open")}</button>
                </>
              )}
            </div>
          </details>
          {replay && (
            <button className="gotv-play" onClick={() => act.current.endReplay()}>{t("live.sairDoReplay")}</button>
          )}
        </div>
          )}
        />
      </div>
      {timeout && (
        <Board
          m={live}
          close={() => board(false)}
          apply={(next) => {
            set(manager ? E.applyCoachSpeech(next, speech) : next);
            board(false);
          }}
        >
          {manager && (
            <div className="speech" role="group" aria-label={t("live.discurso")}>
              {SPEECHES.map(([id, label]) => {
                const [morale, pp, rounds] = E.SPEECH_EFFECT[id];
                return (
                  <button key={id} aria-pressed={speech === id} onClick={() => speak(id)}>
                    <b>{t(label)}</b>
                    <small>{t("coach.fx.pp", { pp: roundPts(pp), rounds })}{morale !== 0 && `, ${t("coach.fx.morale", { value: (morale < 0 ? "−" : "+") + Math.abs(morale) })}`}</small>
                  </button>
                );
              })}
            </div>
          )}
        </Board>
      )}
      {fast && passed && (
        <section className="gotv-fast" role="status">
          <small>{t("live.simulando", { round: passed.round })}</small>
          <strong>{passed.mine} × {passed.theirs}</strong>
          <span className="gotv-fast-track" aria-hidden="true">
            <i style={{ transform: `scaleX(${Math.max(passed.mine, passed.theirs) / roundsToWin(passed.mine, passed.theirs)})` }} />
          </span>
          {fast.target === "END" && m.coach && <p>{t("live.simularNota")}</p>}
          <button autoFocus onClick={() => landSkip(ahead.current)}>{t("live.pararAqui")}</button>
        </section>
      )}
      {decision && (
        <CoachDecisionScene key={decision.kind + decision.round} m={m} decision={decision} home={home} answer={decideBench} />
      )}
      {offer && clutcher && !bracing && (
        <MatchMinigameModal
          key={m.round}
          backdrop={backdrop}
          foe={m.userSide === "TR" ? "CT" : "TR"}
          title={t("live.sozinhoContra", { nick: clutcher.nick, against: m.clutch?.against ?? 1 })}
          make={(pointer) => M.createClutchChallenge(live, offer, pointer)}
          skipLabel={t("live.deixarComOTime")}
          onSkip={() => set(M.closeClutchOffer(live))}
          bonus={(r) => clutchReward(r)}
          onDone={(r) =>
            set(M.closeClutchOffer(M.applyMinigameResult(live, offer.unitId, r)))
          }
        />
      )}
      {moment && solo && choice && (
        <MatchMinigameModal
          key={moment.id + choice}
          backdrop={backdrop}
          foe={m.userSide === "TR" ? "CT" : "TR"}
          doneLabel={t("moment.see")}
          title={td(moment.title)}
          make={(pointer) =>
            S.createMomentMinigame(live, solo.player, moment, choice, pointer)
          }
          skipLabel={t("live.decidirSemMiniGame")}
          onSkip={() => decide(choice)}
          bonus={(r) => {
            const swing = Math.round((r.quality - 0.5) * S.GESTURE_SWING_PCT);
            return t("live.pontosNaChanceDaJogada", { value: swing >= 0 ? "+" : "−", swing: Math.abs(swing) });
          }}
          onDone={(r) => decide(choice, r)}
        />
      )}
      {moment && solo && !choice && (
        <MomentScene
          key={moment.id}
          m={live}
          moment={moment}
          player={solo.player}
          backdrop={backdrop}
          fate={fate}
          onPick={(id) => (S.minigameForChoice(m, moment, id) ? choose(id) : decide(id))}
          onSettled={settleMoment}
        />
      )}
      {climax.wipe > 0 && <ClubWipe key={climax.wipe} id={home} />}
      {entering && hasStage(live.venueContext) && (
        <MatchEntrance m={live} venue={live.venueContext} sides={[{ id: home, tag }, { id: live.opponent.id, tag: live.opponent.tag }]} onDone={() => enter(false)} />
      )}
      {climax.over && result && story && cup && (
        <TrophyScene five={live.units.slice(0, 5)} venue={cup} side={{ id: home, tag }} mvp={result.mvp.nick} onDone={() => celebrate(true)} />
      )}
      {climax.over && result && story && !cup && (
        <MatchFinale
          m={{
            mapId: m.mapId,
            // Sem fase, o rótulo é só o campeonato em maiúsculas: entra o nome dele.
            event: [td(phase ? m.stageLabel : m.venueContext?.event ?? m.stageLabel), series && t("cup.map", { map: series.map, bestOf: series.bestOf })].filter(Boolean).join(" · "),
            sides: [{ id: home, tag }, { id: m.opponent.id, tag: m.opponent.tag }],
            story,
            lines: result.players.map((l) => ({ id: l.id, nick: l.nick, mine: l.team === "USER", rating: l.rating, adr: l.adr, kast: l.kast, impact: l.impact, board: { kills: l.kills, assists: l.assists, deaths: l.deaths, hs: l.hsPercent } })),
            mvpId: m.solo?.playerId ?? result.mvp.id,
            ...(m.solo && solo && { you: { best: result.mvp.id === m.solo.playerId, duel: S.getSoloDuel(solo, m, result) } }),
            tallies: tallyRounds(m.roundLog), plays: playRows(m.roundLog), own: m.board?.own,
            plan: livePlanFacts(m, result.players), odds: m.odds,
            // Em série, a zebra só se fecha no último mapa: quem conta é o resultado da carreira.
            ...(!series && zebraSize(m.odds, story.won) > 0 && { zebra: m.odds!.without }),
          }}
          clips={m.highlights}
          onReplay={flat ? undefined : startReplay}
          onDone={() => finish(live)}
          doneLabel={t(online ? "live.voltarAoHub" : "hall.continuar")}
          doneTo={leadsTo?.(live)}
          aside={manager && series && Math.max(series.user + Number(story.won), series.opponent + Number(!story.won)) <= series.bestOf / 2 ? { label: t("finale.plan"), go: () => finish(live, true) } : null}
          series={series && series.bestOf > 1 ? { user: series.user + Number(story.won), opponent: series.opponent + Number(!story.won), bestOf: series.bestOf } : undefined}
          hidden={!!replay}
          cut={climax.over === "cut"}
        >
          <MomentRecord m={m} />
          <CoachRecord m={m} />
        </MatchFinale>
      )}
    </div>
  );
}
