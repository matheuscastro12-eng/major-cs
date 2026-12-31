import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as U from "../../engine/ut/utEngine";
import { formatNumber, formatPercent, td, tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import Fill from "../motion/Fill";
import NumberShift from "../motion/NumberShift";
import { calm } from "../motion/tokens";
import { MODE_LABEL, mapName, SEAL_COUNT, SEAL_NAME, signed } from "./adapters";
import { Lineup } from "./Casa";
import { BenchCount } from "./MatchRead";
import { SealIcon } from "./Seal";
import { Message, Phrase } from "./UtParts";

/** Uma partida fechada: o clube de antes e o que a engine devolveu. Sem `record`, ela foi recusada e só há a mensagem. */
export type UtDone = { before: U.UtState; result: U.UtMatchResult };

/** O lance que mais pesou, como quem conta o jogo. */
const DID: Record<U.UtMoment["kind"], TranslationKey> = {
  ACE: tk("ut.receipt.did.ACE"), CLUTCH: tk("ut.receipt.did.CLUTCH"), MULTI: tk("ut.receipt.did.MULTI"), OPEN: tk("ut.receipt.did.OPEN"),
};

/** Cada linha espera a de cima: o olho lê uma conta por vez. */
const STEP_MS = 180;
const delta = (n: number) => (n > 0 ? "+" : "−") + formatNumber(Math.abs(n));

/** Uma conta do clube que a partida mexeu: a diferença fica à vista, e o total, com o que falta, em "Ver as contas". */
type Account = { label: string; gain?: string; total: ReactNode };

/** O que a partida escreveu numa carta: o selo que saiu; sem ele, o recorde; sem recorde, o selo que ficou mais perto. */
function CardNews({ before, after }: { before: U.UtState; after: U.UtState }) {
  const { t } = useI18n(),
    [now] = useState(() => Date.now()),
    { seals, record, next } = U.logNews(before.clubCards, after.clubCards);
  if (seals.length)
    return seals.map((won) => {
      // Carta que já entra no teto da engine não ganha nada com ele.
      const points = U.sealPoints(after, won, now);
      return (
        <li key={won.seal.id} className="ut-won">
          <SealIcon id={won.seal.id} />
          {t("ut.log.new")} <b>{won.cards.map((c) => c.nick).join(", ")}</b> {t(SEAL_NAME[won.seal.id])}
          {points >= 0.05 && `, ${t("ut.casa.star.adds", { points: signed(points) })}`}
        </li>
      );
    });
  if (record) return <li>{t("ut.log.record")} <b>{record.card.nick} <NumberShift value={record.kills} from={record.from} delay={STEP_MS} /></b></li>;
  if (!next) return null;
  const { card, seal, from, count } = next;
  return (
    <li>
      <SealIcon id={seal.id} />
      {t("ut.log.next")} <b>{card.nick}</b> {t(SEAL_COUNT[seal.counts])}{" "}
      <b><NumberShift value={count} from={from} format={(n) => `${n}/${seal.target}`} formatDiff={formatNumber} delay={STEP_MS} /></b>
    </li>
  );
}

/** O que a partida rendeu: quem decidiu, o que mudou em cada conta do clube e, a um toque, os totais. */
export default function UtReceipt({ before, result, close }: UtDone & { close: () => void }) {
  const { t } = useI18n(),
    root = useRef<HTMLElement>(null),
    { state: after, record: r, upgrades, moment } = result;
  // Quem simulou estava lá embaixo, no botão: o recibo abre no alto e a tela vai até ele.
  useEffect(() => {
    // Com chaves de propósito: no Chrome novo a rolagem devolve uma promessa, e o React a chamaria ao sair.
    root.current?.scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" });
  }, []);
  if (!r) return null;
  const won = r.result === "V",
    // No Draft o quinteto é emprestado: a carta não está no clube.
    star = moment && (after.clubCards.find((c) => c.id === moment.cardId) ?? U.cardFromId(moment.cardId)),
    ladder = U.rivalsLadder(after),
    was = U.rivalsLadder(before),
    climbed = after.division !== before.division,
    pass = U.getSeasonPass(after),
    old = U.getSeasonPass(before),
    level = U.seasonPassLevel(pass),
    raised = level > U.seasonPassLevel(old),
    league = U.squadBattlesStanding(after),
    placed = U.squadBattlesStanding(before),
    // A aposta saiu do caixa ao sentar à mesa: a conta parte do que havia antes dela.
    purse = r.mode === "ARENA" ? after.utCoins - r.coins : before.utCoins,
    chem = U.getSquadChemistry(after),
    chemWas = U.getSquadChemistry(before),
    closer = U.getNextSynergy(after),
    weekend = r.mode === "WEEKEND_MAJOR" && after.weekendMajor,
    missions = U.getMissions(after).filter((m) => m.done && !U.getMissions(before).some((x) => x.id === m.id && x.done));
  const accounts: (Account | false | undefined)[] = [
    after.utCoins !== purse && {
      label: t("ut.moedas2"), gain: delta(after.utCoins - purse), total: <b><NumberShift value={after.utCoins} from={purse} /></b>,
    },
    after.rivalsPoints !== before.rivalsPoints && {
      label: t("ut.receipt.points"), gain: delta(after.rivalsPoints - before.rivalsPoints),
      total: (
        <>
          <b><NumberShift value={after.rivalsPoints} from={before.rivalsPoints} delay={STEP_MS} /></b>
          <Fill value={ladder.progress} from={climbed ? 0 : was.progress} max={1} delay={STEP_MS} />
          <span data-up={climbed || undefined}>
            {climbed
              ? t("ut.receipt.up", { division: td(U.divisionLabel(after.division)) })
              : ladder.next
                ? t("ut.receipt.toNext", { n: formatNumber(ladder.toNext), division: td(U.divisionLabel(ladder.next)) })
                : t("ut.receipt.top")}
          </span>
        </>
      ),
    },
    league.points !== placed.points && {
      label: t("ut.receipt.league"), gain: delta(league.points - placed.points),
      total: (
        <>
          <b><NumberShift value={league.points} from={placed.points} delay={2 * STEP_MS} /></b>
          <span data-up={league.position < placed.position || undefined}>
            {t(league.position < placed.position ? "ut.receipt.moved" : "ut.receipt.place", { from: placed.position, to: league.position })}
          </span>
        </>
      ),
    },
    pass.xp !== old.xp && {
      label: t("ut.receipt.pass"), gain: delta(pass.xp - old.xp),
      total: (
        <>
          <b><NumberShift value={pass.xp} from={old.xp} delay={3 * STEP_MS} /></b>
          <Fill value={level >= U.SEASON_PASS_LEVELS ? 1 : (pass.xp % U.XP_PER_LEVEL) / U.XP_PER_LEVEL} from={raised ? 0 : (old.xp % U.XP_PER_LEVEL) / U.XP_PER_LEVEL} max={1} delay={3 * STEP_MS} />
          {!raised && level < U.SEASON_PASS_LEVELS && <span>{t("ut.receipt.passNext", { level: level + 1, n: formatNumber(U.XP_PER_LEVEL - (pass.xp % U.XP_PER_LEVEL)) })}</span>}
        </>
      ),
    },
    after.pairGames !== before.pairGames && {
      label: t("ut.entrosamento2"), gain: chem.boost > chemWas.boost ? t("ut.casa.star.adds", { points: signed(U.evenPoints(chem.boost) - U.evenPoints(chemWas.boost)) }) : undefined,
      total: (
        <>
          <b><NumberShift value={chem.synergyScore} from={chemWas.synergyScore} format={(n) => `${n}/10`} formatDiff={formatNumber} delay={4 * STEP_MS} /></b>
          <Fill value={U.getBondProgress(after)} from={U.getBondProgress(before)} max={1} delay={4 * STEP_MS} />
          <span>{closer ? t("ut.receipt.closer", { games: closer.games, score: closer.score }) : t("ut.receipt.close")}</span>
        </>
      ),
    },
    r.bench && { label: t("ut.receipt.chance"), total: <><b>{formatPercent(r.bench.chance)}</b><BenchCount bench={r.bench} /></> },
  ];
  const open = accounts.filter((a) => !!a);
  return (
    <section ref={root} className="ut-receipt" data-won={won || undefined} aria-label={t("ut.receipt.title")}>
      {star && <Lineup label={star.nick} five={[star]} />}
      <div>
        <header>
          <h2>{t(won ? "ut.vitoria" : "ut.derrota")} <span>{r.scoreUser} × {r.scoreOpponent}</span></h2>
          <p>{[r.opponentName, mapName(r.mapId), td(MODE_LABEL[r.mode]), weekend && t("ut.campanha", { now: `${weekend.wins}–${weekend.losses}` })].filter(Boolean).join(" · ")}</p>
          <button type="button" onClick={close}>{t("backstage.fechar")}</button>
        </header>
        {moment && (
          <p className="ut-did">
            <b>{t(DID[moment.kind], { nick: moment.nick, round: moment.round, n: moment.n })}</b>
            <Phrase text={t("ut.receipt.turn")} parts={{ won: <span>{moment.score.join("–")}</span>, lost: <span>{`${moment.score[0] - 1}–${moment.score[1] + 1}`}</span> }} />
          </p>
        )}
        {/* A fase do mata-mata e o fim da campanha, só a frase da engine conta. */}
        {(["DRAFT", "SUICO"].includes(r.mode) || result.rechecked) && <p><Message text={result.message} /></p>}
      </div>
      <ul className="ut-gains">
        <CardNews before={before} after={after} />
        {upgrades.map((u) => (
          <li key={u.cardId}>
            {t("ut.receipt.evolved")} <b>{u.nick} <NumberShift value={u.overall} from={u.overallBefore} delay={STEP_MS} /></b>
            {u.playStyle && ` · ${td(U.PLAY_STYLES[u.playStyle].name)}`}
          </li>
        ))}
        {raised && <li><a href="#ut/passe">{t("ut.receipt.passUp", { level })}</a></li>}
        {open.map((a) => a.gain && <li key={a.label}>{a.label} <b>{a.gain}</b></li>)}
        {missions.map((m) => <li key={m.id}>{t("ut.receipt.mission")} <b>{td(m.label)}</b> +{formatNumber(m.xp)} XP</li>)}
      </ul>
      {open.length > 0 && (
        <details>
          <summary>{t("ut.receipt.accounts")}</summary>
          <ul>{open.map((a) => <li key={a.label}><small>{a.label}</small>{a.total}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
