import { useI18n, t, td, tk, formatNumber } from "../i18n";
import { getClubById } from "../data/realTeams";
import { useState, useEffect, useEffectEvent, useLayoutEffect, useRef, useMemo } from "react";
import type {
  CoachChoice,
  LiveMatchState,
  MapMeta,
  CoachTimeoutSpeech,
  HighlightClip,
} from "../types";
import * as E from "../engine/liveMatch";
import * as S from "../engine/solo/soloCareer";
import { advanceReel, nextRecording, prepareReel, REEL_STEP, skippedSeconds } from "../engine/highlightReel";
import type { ReelTick } from "../engine/highlightReel";
import { playerPhoto } from "../data/playerPhotos";
import * as audio from "../audio/soundEngine";
import { Logo } from "./PlayerJerseyPortrait";
import * as I from "./CsIcons";
import { GotvRadar2D } from "./GotvRadar2D";
import { MatchRadarStage } from "./MatchRadarStage";
import { CoachPanel, CoachRecord } from "./CoachPanel";
import CoachDecisionScene from "./CoachDecisionScene";
import MomentScene from "./MomentScene";
import { COACH_CHOICES } from "../engine/coach";
import type { CoachOrder } from "../engine/coach";
import { skipAhead } from "../engine/fastForward";
import type { SkipTarget } from "../engine/fastForward";
import { loadMapAssets } from "../data/maps";
import { readReel, readScreen, saveReel, saveScreen } from "./viewPrefs";
import type { MatchScreen } from "./viewPrefs";
import { MatchViewport3D } from "./MatchViewport3D";
import MatchMinigameModal from "./MatchMinigameModal";
import MatchFinale from "./MatchFinale";
import { MatchEntrance, TrophyScene } from "./MatchStage";
import { hasStage } from "../data/tournaments";
import { matchStory } from "../engine/matchStory";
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
/** Como a partida se liga à carreira: tinta, adesivo e aposta do público. */
export interface LiveLife {
  grafites: CareerGraffiti[];
  stickers: StickerInventory;
  pickem: MatchPickem | null;
  context: { season: number; week: number; majorName: string };
  spray: (g: CareerGraffiti) => void;
}
const IDLE_MS = 3000;
const QUICK_CALLS = [
  ["ROTACIONAR", tk("live.rotacionar")],
  ["FAKE", tk("live.fake")],
  ["SEGURAR_BOMB", tk("live.segurarBomb")],
  ["SAVE", tk("live.salvarArmas")],
] as const;
const SPEECHES = [
  ["ACALMAR", tk("speech.calm")],
  ["COBRAR", tk("speech.demand")],
  ["MOTIVAR", tk("speech.lift")],
  ["AJUSTE_FRIO", tk("speech.cold")],
] as const;
const PRESSURE = { BAIXA: tk("live.baixa"), MÉDIA: tk("live.media"), ALTA: tk("live.alta") } as Record<
  string,
  string
>;
const SkipIcon = ({ end = false }: { end?: boolean }) => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
    <path fill="currentColor" d={end ? "M1 2.5 7 8l-6 5.500zM7 2.500 13 8l-6 5.500zM13 2.500h2v11h-2z" : "M3 2.500 10.500 8 3 13.500zM11 2.500h2.200v11H11z"} />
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
const Skull = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M12 2a9 9 0 0 0-6 15.700V21h3v-2h2v2h2v-2h2v2h3v-3.300A9 9 0 0 0 12 2ZM8.500 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"
    />
  </svg>
);
/** Pular e simular andam em fatias deste tamanho por quadro, para a tela continuar respondendo. */
const SKIP_BUDGET_MS = 12;
/** Milissegundos de simulação do próximo round por passo da tela, com o round atual passando. */
const REEL_AHEAD_MS = 4;
/** O mesmo, com a tela parada esperando o rolo. */
const REEL_HOLD_MS = 10;
/** A partida espera uma decisão do usuário: o rolo dos melhores momentos não passa daqui. */
const needsUser = (m: LiveMatchState) => !!m.solo?.pending || !!m.coach?.pending || !!M.clutchOffer(m);
/** O que o banco responde sozinho enquanto a partida é pulada. null = isto é com a pessoa. */
const settleFor = (target: SkipTarget) => (m: LiveMatchState): LiveMatchState | null => {
  if (m.solo?.pending) return null;
  if (m.coach?.pending)
    return target === "ROUND" ? null : E.answerCoachDecision(m, COACH_CHOICES[m.coach.pending.kind].assistant, "ASSISTENTE");
  return M.clutchOffer(m) ? M.closeClutchOffer(m) : m;
};
/** Quem está com as mãos na bomba agora, e quanto falta. */
function bombWork(m: LiveMatchState) {
  if (m.roundPhase === "ended") return null;
  if (m.c4State === "carried" && m.plantProgressSec > 0) {
    const unit = m.units.find((u) => u.alive && u.hasC4);
    return unit ? { side: "TR" as const, nick: unit.nick, done: Math.min(1, m.plantProgressSec / E.PLANT_SECONDS), left: Math.max(0, E.PLANT_SECONDS - m.plantProgressSec) } : null;
  }
  const unit = m.c4State === "planted" && m.defuseProgressSec > 0 ? m.units.find((u) => u.id === m.defuserId) : undefined;
  if (!unit) return null;
  const total = unit.hasKit ? E.DEFUSE_SECONDS.kit : E.DEFUSE_SECONDS.bare;
  return { side: "CT" as const, nick: unit.nick, done: Math.min(1, m.defuseProgressSec / total), left: Math.max(0, total - m.defuseProgressSec) };
}
export default function Live({
  initial,
  online,
  checkpoint,
  home,
  tag,
  solo,
  saveSolo,
  manager,
  finish,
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
    timeout: boolean;
  };
  checkpoint: (m: LiveMatchState) => void;
  home: string;
  tag: string;
  solo: S.SoloCareerState | null;
  saveSolo: (s: S.SoloCareerState) => void;
  manager: boolean;
  finish: (m: LiveMatchState) => void;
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
  const [local, set] = useState(initial),
    [timeout, board] = useState(false),
    [speech, speak] = useState<CoachTimeoutSpeech>("ACALMAR"),
    // A partida abre na transmissão: o observador automático corta para onde está a trocação.
    [view, look] = useState<B.CameraView>("BROADCAST"),
    [director, setDirector] = useState<DirectorSnapshot | null>(null),
    [xray, setXray] = useState(true),
    [replay, play] = useState<HighlightClip | null>(null),
    [recording, record] = useState(false),
    [notice, tell] = useState(""),
    [cue, air] = useState<audio.CasterCue | null>(null),
    [voice, setVoice] = useState(audio.isCasterVoiceEnabled),
    [volume, setLevel] = useState(audio.getVolume),
    [shots, count] = useState({ key: "", fired: 0, spent: 0 }),
    [choice, choose] = useState<string | null>(null),
    // Escolha do momento-chave já resolvida: a tela mostra a sorte cair antes de a partida andar.
    [fate, seal] = useState<{ choiceId: string; r: S.ResolvedMoment; result: S.SoloMomentResult } | null>(null),
    [chatOn, showChat] = useState(false),
    [idle, rest] = useState(false),
    [teams, showTeams] = useState(false),
    [asking, ask] = useState(false),
    // Os melhores momentos são o padrão; a escolha de ver o mapa inteiro fica guardada.
    [reel, setReel] = useState(readReel),
    // 3D ou só o minimapa. A escolha vem do pré-jogo ou da última partida.
    [screen, setScreen] = useState<MatchScreen>(readScreen),
    [fast, skip] = useState<{ target: SkipTarget; from: number } | null>(null),
    [passed, pass] = useState<{ round: number; mine: number; theirs: number } | null>(null),
    [broken, breakPhoto] = useState<string[]>([]);
  const live = online ? initial : local;
  // Entrada dos times na arena, só no começo de uma partida com público; e a taça, quando o jogo valia título.
  const [entering, enter] = useState(() => !online && hasStage(initial.venueContext) && (initial.venueContext.series?.map ?? 1) === 1 && initial.round === 1 && !initial.roundLog.length && initial.roundElapsedSec === 0),
    [celebrated, celebrate] = useState(false);
  // A tela mostra o dano quando a bala chega na cena, e não quando a simulação decide.
  const [drawing, draw] = useState(false),
    [held, hold] = useState<readonly HeldHit[]>([]),
    [stepped, track] = useState(live),
    // Último salto do relógio nos melhores momentos: quanto pulou e em que instante caiu.
    [leap, setLeap] = useState({ sec: 0, at: "" });
  if (stepped !== live) {
    track(live);
    const skipped = skippedSeconds(stepped, live);
    if (skipped > 2.5) setLeap({ sec: Math.round(skipped), at: `${live.round}:${live.roundElapsedSec}` });
    // No salto dos melhores momentos nenhuma bala ficou no ar.
    if (drawing) hold(skipped > 2.5 ? [] : stepHeld(held, stepped, live));
  }
  const m = useMemo(() => holdHits(live, held), [live, held]);
  const [pov, watch] = useState(() => B.defaultPov(m));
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
  const clip = m.highlights[0],
    // Na transmissão quem está na tela é a escolha do diretor, não a última câmera manual.
    flat = screen === "RADAR",
    onAir = (!flat && view === "BROADCAST" && !replay && director?.focusPlayerId) || pov,
    star = m.units.find((u) => u.id === onAir) ?? m.units[0],
    clubColor = (own: boolean) =>
      (own ? getClubById(home)?.primaryColor : m.opponent.primaryColor) ??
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
    // No mini-game, a cena é o que essa pessoa está vendo.
    gaming = !!clutcher || !!choice,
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
    bomb = bombWork(m),
    clock = Math.max(0, Math.ceil(planted ? m.c4TimerSec : m.roundClockSec)),
    clockLabel = m.finished
      ? t("live.fimDeJogo")
      : m.roundPhase === "ended"
        ? t("live.fimDoRound")
        : m.paused
          ? t("live.pausado")
          : t("live.round", { round: m.round }),
    result = m.finished ? E.computeHltvPostMatchSummary(m) : null,
    story = m.finished ? matchStory(m.roundLog.map((r) => ({ ...r, mine: r.winner === "USER" }))) : null;
  // Em série, a taça só sobe no mapa que fecha a conta.
  const series = m.venueContext?.series,
    lastMap = !series || series.user + 1 > series.bestOf / 2;
  const cup = story?.won && !celebrated && m.venueContext?.stakes === "FINAL" && lastMap && hasStage(m.venueContext) ? m.venueContext : null;
  const patch = (data: Partial<LiveMatchState>) =>
    set((x) => ({ ...x, ...data }));
  const latest = useRef({ checkpoint, m: live });
  useEffect(() => {
    latest.current = { checkpoint, m: live };
  }, [checkpoint, live]);
  // O próximo round dos melhores momentos é gravado no tempo ocioso entre os quadros, que é a maior parte de cada um.
  useEffect(() => {
    if (!reel || online) return;
    const idle = window.requestIdleCallback?.bind(window);
    // Os números de setTimeout e de requestIdleCallback são contagens separadas: cada um no seu.
    let [timer, idler] = [0, 0];
    const work = (left: number) => {
      const tick = reelTick.current;
      const done = !tick || prepareReel(nextRecording(latest.current.m), tick, left, needsUser);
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
  }, [reel, online]);
  useEffect(() => {
    const save = () => latest.current.checkpoint(latest.current.m);
    const timer = setInterval(save, 5000);
    return () => {
      clearInterval(timer);
      save();
    };
  }, []);
  const { venueId, arenaLabel, city, stakes } = m.venueContext ?? {};
  useEffect(() => {
    audio.startArenaAmbience(
      audio.resolveArenaTheme({ venueId, arenaLabel, city }),
      crowd,
    );
    audio.setArenaStakes(stakes === "FINAL" ? 1 : stakes ? 0.5 : 0);
    return audio.stopBroadcastAudio;
  }, [venueId, arenaLabel, city, crowd, stakes]);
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
      if (
        scene.current.view !== "GOTV_FPS" ||
        kill?.killerId === scene.current.pov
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
      if (next.started && next.cue) audio.playCasterCue(next.cue);
      air(next.cue);
    }, 200);
    return () => clearInterval(id);
  }, []);
  const still = entering || m.paused || asking || timeout || !!online?.timeout || !!moment || !!offer || !!decision || !!fast,
    pulse = still ? 0 : Math.round(heartbeat * 10) / 10;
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
    look("GOTV_FPS");
    watch(next.playerId);
    play(next);
  }
  function pickReel(on: boolean) {
    setReel(on);
    saveReel(on);
  }
  function pickScreen(next: MatchScreen) {
    if (next === screen) return;
    if (next === "RADAR") {
      // Sem a cena não há bala no ar nem replay em 1ª pessoa.
      endReplay();
      if (recording) void stopClip();
      watch(onAir);
      setDirector(null);
      draw(false);
      hold([]);
    }
    setScreen(next);
    saveScreen(next);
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
    loadMapAssets(now.mapId).then(
      ({ meta }) => {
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
    if (last && risky) tell(t(last.failed ? "coach.failed" : "coach.worked", { pp: (last.pp < 0 ? "−" : "+") + Math.abs(last.pp) }));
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
  // Esc fecha o menu aberto; sem menu, pausa. Clique fora também fecha.
  useEffect(() => {
    const openMenu = () =>
      root.current?.querySelector<HTMLDetailsElement>(".gotv-menu[open]");
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "x" || e.key === "X") && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLElement && e.target.closest("input,select,textarea"))) {
        setXray((v) => !v);
        return;
      }
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (fast) return land.current(ahead.current);
      const menu = openMenu();
      if (menu) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      } else if (teams) showTeams(false);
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
  }, [online, teams, fast]);
  const step = (way: 1 | -1) => {
      watch(B.stepPov(m.units, onAir, way) ?? onAir);
      if (view === "BROADCAST") look("GOTV_FPS");
    },
    nextOf = <T,>(list: readonly T[], now: T) =>
      list[(list.indexOf(now) + 1) % list.length],
    viewLabel = B.CAMERA_VIEWS.find((v) => v.id === view)?.label,
    clubOf = (own: boolean) =>
      own ? (getClubById(home)?.name ?? tag) : m.opponent.name;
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
    skipTo: startSkip,
    order: (o: CoachOrder) => set((x) => E.applyCoachOrder(x, o)),
    screenTo: pickScreen,
    tactic: () => (online ? online.client.requestTimeout() : board(true)),
    quick: (k: (typeof QUICK_CALLS)[number][0]) =>
      online
        ? online.client.quickCall(k)
        : set(E.applyLiveQuickCall(live, m.userSide, k)),
    clip: () => void (recording ? stopClip() : startClip()),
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
  const shownMatch = timeout || moment || offer || decision || fast || asking ? { ...live, paused: true } : live;
  const onAdvance = online
    ? undefined
    : (dt: number, meta: MapMeta) => {
                const advance = (x: LiveMatchState, sec: number) =>
                  solo
                    ? S.tickSoloMatch(x, solo.player, sec, meta)
                    : E.tickLiveMatch(x, sec, meta);
                if (!reel) return entering ? undefined : set((x) => advance(x, dt));
                // A velocidade já está nos passos: o rolo anda em segundos de jogo.
                const tick = (y: LiveMatchState, sec: number) => advance(y, sec / y.speed);
                reelTick.current = tick;
                // O próximo round é gravado aos poucos enquanto este passa na tela; de uma vez, travava o quadro.
                const upcoming = nextRecording(local);
                const holding = upcoming === local;
                // Sem rolo nenhum (começo da partida, volta de uma escolha), a tela espera a gravação em vez de travar.
                if (!prepareReel(upcoming, tick, holding ? REEL_HOLD_MS : REEL_AHEAD_MS, needsUser) && holding) return;
                // A entrada dos times é o tempo de gravar o primeiro round.
                if (entering) return;
                owed.current += dt * m.speed;
                const ticks = Math.floor(owed.current / REEL_STEP + 1e-6);
                if (!ticks) return;
                owed.current -= ticks * REEL_STEP;
                set((x) => advanceReel(x, ticks, tick, needsUser));
              };
  const unitsKey = m.units
      .map((u) =>
        [u.id, u.nick, u.side, u.alive, u.hp, u.weapon, u.armor, u.money, u.kills, u.deaths, u.utilities.join("."), u.hasKit, u.hasC4].join(","),
      )
      .join("|"),
    // O painel do técnico muda com as ordens, o placar por estilo e a leitura do rival.
    coachKey = m.coach && JSON.stringify([m.coach.plans, m.coach.buy, m.coach.record, m.coach.rivalStyle, m.coach.rivalSince, m.round, m.roundPhase === "ended", m.userSide]),
    slotsKey = m.units.map((u) => [u.id, u.nick, u.side, u.alive].join(",")).join("|"),
    feedKey = m.killFeed.slice(0, 5).map((k) => k.id).join("|");
  return (
    <div
      className="gotv"
      ref={root}
      data-idle={(idle && !still) || undefined}
      data-teams={teams || undefined}
      data-screen={flat ? "radar" : undefined}
    >
      {flat ? (
        <MatchRadarStage ref={viewport} match={shownMatch} onAdvance={onAdvance} onPovChange={watch} />
      ) : (
      <MatchViewport3D
        ref={viewport}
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
        arenaAccentColor={accent}
        heartbeatIntensity={heartbeat}
        replay={replay}
        onReplayEnd={endReplay}
        xray={!hero && xray}
        hideCrosshair={gaming}
        photoOf={(nick) => playerPhoto(nick, !life, broken)}
        onPhotoError={(url) => breakPhoto((list) => (list.includes(url) ? list : [...list, url]))}
        onDirectorChange={setDirector}
        match={shownMatch}
        onImpact={(id, hp) => hold((h) => (!h.length ? h : id ? releaseHit(h, id, hp) : []))}
        onSceneChange={(on) => {
          draw(on);
          if (!on) hold([]);
        }}
        onAdvance={onAdvance}
      />
      )}
      <GotvRadar2D
        match={m}
        pov={onAir}
        viewport={viewport}
        replaying={replay !== null}
        big={flat}
      />
      <div className="gotv-top">
        <Frozen
          deps={[t, m.userSide, m.opponent, home, tag, m.scoreTR, m.scoreCT, planted, m.c4Site, clockLabel, clock, leap.sec, leap.at, !replay]}
          render={() => (
        <div className="gotv-score" data-planted={planted || undefined}>
          {(["TR", "CT"] as const).map((side) => {
            const c = m.userSide === side ? null : m.opponent;
            return (
              <div key={side} className={side}>
                {c && !getClubById(c.id)?.logoUrl ? (
                  <I.ClubCrest club={c} size={32} />
                ) : c || home ? (
                  <Logo id={c?.id ?? home} />
                ) : null}
                <span>{c?.tag ?? tag}</span>
                <b>{side === "TR" ? m.scoreTR : m.scoreCT}</b>
                {series && (
                  <em className="gotv-maps" role="img" aria-label={t("cup.map", { map: series.map, bestOf: series.bestOf }) + " · " + (c ? series.opponent : series.user)}>
                    {Array.from({ length: Math.ceil(series.bestOf / 2) }, (_, i) => <em key={i} data-on={i < (c ? series.opponent : series.user) || undefined} />)}
                  </em>
                )}
              </div>
            );
          })}
          <div className="gotv-clock">
            <small>{planted ? t("live.c4NoSite", { c4Site: m.c4Site }) : clockLabel}</small>
            <strong>{minutes(clock)}</strong>
            {leap.sec > 0 && !replay && <span key={leap.at} className="gotv-leap" aria-hidden="true">+{leap.sec} s</span>}
          </div>
        </div>
          )}
        />
        {m.paused && !m.finished && (
          <p className="gotv-pause">{t("live.pressaoChanceDaNoRound", { arenaLabel: m.venueContext?.arenaLabel ?? t("landing.online"), crowd: crowd > 0 && t("live.pessoas", { crowd: formatNumber(crowd) }), pressure: td(PRESSURE[m.venueContext?.pressure ?? "BAIXA"]) ?? m.venueContext?.pressure.toLowerCase(), tag, roundWinProbability: E.estimateRoundWinProbability(m) })}</p>
        )}
        {notice && (
          <p className="gotv-notice" role="status">
            {notice}
          </p>
        )}
      </div>
      {!flat && view === "BROADCAST" && !replay && !still && (
        <div className="gotv-broadcast" role="status" aria-live="polite">
          <span className="gotv-broadcast-live">
            <i aria-hidden="true" />
            {reel && !online ? t("live.melhoresMomentos") : t("live.aoVivo")}
          </span>
          {series && <span className="gotv-series">{t("cup.map", { map: series.map, bestOf: series.bestOf })}</span>}
          <span className="gotv-broadcast-cam" data-side={director?.focusSide ?? undefined}>
            {director?.cameraLabel || "Câmera de transmissão"}
          </span>
          {director?.reason && <small>{director.reason}</small>}
        </div>
      )}
      <Frozen
        deps={[t, !online, m.round]}
        render={() => (
          <>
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
        deps={[feedKey]}
        render={() => (
      <div className="gotv-kills">
        {m.killFeed.slice(0, 5).map((k) => (
          <div key={k.id}>
            <b className={k.killerSide}>{k.killer}</b>
            <I.WeaponIcon weapon={k.weapon} />
            {k.headshot && <I.HeadshotIcon />}
            {k.wallbang && <I.WallbangIcon />}
            {k.throughSmoke && <I.SmokeKillIcon />}
            <b className={k.victimSide}>{k.victim}</b>
          </div>
        ))}
      </div>
        )}
      />
      <Frozen
        deps={[t, teams, onAir, !replay, m.solo?.playerId, unitsKey]}
        render={() => (
          <>
      <button
        className="gotv-alive"
        aria-expanded={teams}
        aria-label={t("live.verOsDezJogadores")}
        onClick={() => showTeams(!teams)}
      >
        {(["TR", "CT"] as const).map((side) => (
          <span key={side} className={side}>
            {side === "TR" ? "T" : "CT"}{" "}
            <b>{m.units.filter((u) => u.side === side && u.alive).length}</b>
          </span>
        ))}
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
              <button
                key={u.id}
                className="gotv-unit"
                aria-pressed={u.id === onAir}
                aria-label={t("live.abatesEMortesVerCamera", { nick: u.nick, value: u.alive ? t("live.deVida", { hp: u.hp }) : t("live.eliminado"), kills: u.kills, deaths: u.deaths })}
                data-dead={!u.alive || undefined}
                disabled={!u.alive && !replay && u.id !== onAir}
                onClick={() => {
                  watch(u.id);
                  look("GOTV_FPS");
                  showTeams(false);
                }}
              >
                <span className="gotv-unit-main">
                  <span className="gotv-slot-n">{(i + 1) % 10}</span>
                  <b data-you={u.id === m.solo?.playerId || undefined}>
                    {u.nick}
                  </b>
                  {u.alive && <I.WeaponIcon weapon={u.weapon} />}
                  <strong>{u.alive ? Math.round(u.hp) : <Skull />}</strong>
                </span>
                <span className="gotv-hp">
                  <span
                    data-low={u.hp <= 25 || undefined}
                    style={{
                      width: `${u.alive ? Math.min(100, Math.max(0, u.hp)) : 0}%`,
                    }}
                  />
                </span>
                <span className="gotv-unit-sub">
                  <span className="gotv-armor">
                    <I.ArmorIcon armor={u.armor} />
                  </span>
                  <span className="gotv-money">
                    ${formatNumber(u.money)}
                  </span>
                  <span className="gotv-kd">
                    {u.kills}/{u.deaths}
                  </span>
                  <span className="gotv-nades">
                    {u.utilities.map((type, n) => (
                      <I.UtilityIcon key={n} type={type} size={14} />
                    ))}
                    {u.hasKit && <I.DefuseKitIcon />}
                    {u.hasC4 && <I.C4Icon />}
                  </span>
                </span>
              </button>
            ),
          )}
        </div>
      ))}
          </>
        )}
      />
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
        {bomb && !replay && (
          <div className={"gotv-bomb " + bomb.side} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bomb.done * 100)} aria-label={t(bomb.side === "TR" ? "live.plantando" : "live.desarmando", { nick: bomb.nick })}>
            {bomb.side === "TR" ? <I.C4Icon /> : <I.DefuseKitIcon />}
            <span>{t(bomb.side === "TR" ? "live.plantando" : "live.desarmando", { nick: bomb.nick })}</span>
            <b>{bomb.left.toFixed(1)}</b>
            <em style={{ transform: `scaleX(${bomb.done})` }} />
          </div>
        )}
        {(replay || cue || comm) && !m.finished && (
          <p className="gotv-caption" data-hype={replay ? undefined : cue?.hype}>
            <b>{replay ? t("live.replay") : cue ? t("live.caster") : td(comm?.speaker)}</b>{" "}
            {replay ? /round \d/i.test(replay.label) ? replay.label.replace(/^replay /i, "") : t("live.round2", { label: td(replay.label), round: replay.round }) : (td(cue?.text) ?? td(comm?.text))}
          </p>
        )}
        {!flat && (view === "GOTV_FPS" || (view === "BROADCAST" && director?.mode === "POV")) && !m.finished && !replay && (
          <Frozen
            deps={[t, star.side, star.nick, star.hp, star.armor, star.weapon, sticker.nick, sticker.tier, clubOf(ownTeam), ammo.fired, ammo.spent]}
            render={() => (
          <div
            className={"gotv-card " + star.side}
            role="group"
            aria-label={t("live.naCamera", { nick: star.nick })}
          >
            <div className="gotv-vitals">
              <span>
                <b data-low={star.hp <= 25 || undefined}>
                  {Math.max(0, Math.round(star.hp))}
                </b>
                <small>{t("live.hp")}</small>
              </span>
              <span>
                <b>{star.armor === "none" ? 0 : 100}</b>
                {star.armor === "none" ? (
                  <small>{t("live.semColete")}</small>
                ) : (
                  <I.ArmorIcon armor={star.armor} />
                )}
              </span>
            </div>
            <div className="gotv-who">
              <strong>{star.nick}</strong>
              <small title={t("live.sticker", { nick: sticker.nick, tier: td(sticker.tier) })}>
                {clubOf(ownTeam)}
              </small>
            </div>
            <div className="gotv-ammo">
              <span>
                <b>{B.bulletsLeft(star.weapon, ammo.fired)}</b>
                <small>
                  / {Math.max(0, B.RESERVE[star.weapon] - ammo.spent)}
                </small>
              </span>
              <span className="gotv-gun">
                <I.WeaponIcon weapon={star.weapon} />
                <small>{star.weapon}</small>
              </span>
            </div>
          </div>
            )}
          />
        )}
        <Frozen
          deps={[t, !online, m.paused, reel, m.speed, view, flat, !!fast, m.finished, coachKey, xray, ownTeam, slotsKey, onAir, !replay, star.nick, viewLabel, m.quickCall?.side === m.userSide ? m.quickCall?.call : null, (m.replayBuffer?.length ?? 0) > 1, clip, paintJob?.id, paintJob?.title, !life, painted, recording, muted, volume, chatOn, voice, audio.isCasterVoiceAvailable()]}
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
              <div className="gotv-screen" role="group" aria-label={t("live.tela")}>
                {(["3D", "RADAR"] as const).map((k) => (
                  <button key={k} aria-pressed={screen === k} onClick={() => act.current.screenTo(k)}>
                    {k === "3D" ? "3D" : t("live.minimapa")}
                  </button>
                ))}
              </div>
              <hr />
              <div className="gotv-reel" role="group" aria-label={t("live.oQueVer")}>
                {[true, false].map((on) => (
                  <button key={String(on)} aria-pressed={reel === on} onClick={() => pickReel(on)}>
                    {on ? t("live.melhoresMomentos") : t("live.mapaInteiro")}
                  </button>
                ))}
              </div>
              <hr />
              <div className="gotv-wide" role="group" aria-label={t("live.velocidade")}>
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
                className="gotv-slim"
                aria-label={t("live.velocidadeXTrocar", { speed: m.speed })}
                onClick={() =>
                  patch({ speed: nextOf([1, 2, 4] as const, m.speed) })
                }
              >
                {m.speed}x
              </button>
              <button className="gotv-skip" disabled={!!fast || m.finished} title={t("live.pularRound")} onClick={() => act.current.skipTo("ROUND")}>
                <SkipIcon />
                <span>{t("live.pularRound")}</span>
              </button>
              <button className="gotv-skip" data-wide disabled={!!fast || m.finished} title={t("live.simularResto")} onClick={() => act.current.skipTo("END")}>
                <SkipIcon end />
                <span>{t("live.simularResto")}</span>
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
            aria-pressed={xray}
            title="X-Ray (X)"
            onClick={() => setXray((v) => !v)}
          >
            X-Ray
          </button>
          <hr />
            </>
          )}
          <div className="gotv-wide" role="group" aria-label={t("live.jogadorNaCamera")}>
            <button aria-label={t("live.jogadorAnterior")} onClick={() => act.current.step(-1)}>
              ‹
            </button>
            {m.units.map((u, i) =>
              i < 5 === ownTeam ? (
                <button
                  key={u.id}
                  className={"gotv-slot " + u.side}
                  title={u.nick}
                  aria-label={t("live.tecla", { nick: u.nick, value: (i + 1) % 10 })}
                  aria-pressed={u.id === onAir}
                  disabled={!u.alive && !replay && u.id !== onAir}
                  onClick={() => {
                    watch(u.id);
                    look("GOTV_FPS");
                  }}
                >
                  {(i + 1) % 10}
                </button>
              ) : null,
            )}
            <button aria-label={t("live.proximoJogador")} onClick={() => act.current.step(1)}>
              ›
            </button>
          </div>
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
              {m.coach && <h3>{t("coach.calls")}</h3>}
              <div className="gotv-calls">
              {QUICK_CALLS.map(([k, label]) => (
                <button
                  key={k}
                  aria-pressed={
                    m.quickCall?.side === m.userSide && m.quickCall.call === k
                  }
                  onClick={() => act.current.quick(k)}
                >
                  {td(label)}
                </button>
              ))}
              </div>
              <button className="gotv-timeout"
                onClick={() => act.current.tactic()}
              >{t("live.timeoutPranchetaDoIgl")}</button>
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
              {!online && !m.finished && (
                <button className="gotv-screen-menu" onClick={() => act.current.skipTo("END")}>{t("live.simularResto")}</button>
              )}
              {!online && !replay && [true, false].map((on) => (
                <button key={String(on)} className="gotv-reel-menu" aria-pressed={reel === on} onClick={() => pickReel(on)}>
                  {on ? t("live.melhoresMomentos") : t("live.mapaInteiro")}
                </button>
              ))}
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
              {!online && (
                <button aria-pressed={chatOn} onClick={() => showChat(!chatOn)}>{t("live.chatDaTorcida", { value: chatOn ? t("live.ligado") : t("live.desligado") })}</button>
              )}
              {audio.isCasterVoiceAvailable() && (
                <button
                  aria-pressed={voice}
                  onClick={() => setVoice(audio.setCasterVoiceEnabled(!voice))}
                >{t("live.vozDoCaster", { value: voice ? t("live.ligada") : t("live.desligada") })}</button>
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
      {(timeout || online?.timeout) && (
        <Board
          m={live}
          close={() => (online ? online.client.resumeTimeout() : board(false))}
          apply={(next) => {
            if (online) online.client.resumeTimeout(next.activePlanId);
            else {
              set(manager ? E.applyCoachSpeech(next, speech) : next);
              board(false);
            }
          }}
        >
          {manager && (
            <div className="speech" role="group" aria-label={t("live.discurso")}>
              {SPEECHES.map(([id, label]) => {
                const [morale, pp, rounds] = E.SPEECH_EFFECT[id];
                return (
                  <button key={id} aria-pressed={speech === id} onClick={() => speak(id)}>
                    <b>{t(label)}</b>
                    <small>{t("coach.fx.pp", { pp: `+${formatNumber(pp)}`, rounds })}{morale !== 0 && `, ${t("coach.fx.morale", { value: (morale < 0 ? "−" : "+") + Math.abs(morale) })}`}</small>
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
      {offer && clutcher && (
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
      {entering && hasStage(live.venueContext) && (
        <MatchEntrance m={live} venue={live.venueContext} sides={[{ id: home, tag }, { id: live.opponent.id, tag: live.opponent.tag }]} onDone={() => enter(false)} />
      )}
      {result && story && cup && (
        <TrophyScene five={live.units.slice(0, 5)} venue={cup} side={{ id: home, tag }} mvp={result.mvp.nick} onDone={() => celebrate(true)} />
      )}
      {result && story && !cup && (
        <MatchFinale
          m={{
            mapId: m.mapId,
            event: [td(m.stageLabel), series && t("cup.map", { map: series.map, bestOf: series.bestOf })].filter(Boolean).join(" · "),
            sides: [{ id: home, tag }, { id: m.opponent.id, tag: m.opponent.tag }],
            story,
            lines: result.players.map((l) => ({ id: l.id, nick: l.nick, mine: l.team === "USER", rating: l.rating, adr: l.adr, kast: l.kast, impact: l.impact, kd: `${l.kills}/${l.deaths}` })),
            mvpId: result.mvp.id,
            tallies: tallyRounds(m.roundLog),
          }}
          clips={m.highlights}
          onReplay={flat ? undefined : startReplay}
          onDone={() => finish(live)}
          doneLabel={t(online ? "live.voltarAoHub" : "hall.continuar")}
          hidden={!!replay}
        >
          <CoachRecord m={m} />
        </MatchFinale>
      )}
    </div>
  );
}
