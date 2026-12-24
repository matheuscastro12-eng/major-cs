import { useEffect, useRef } from "react";
import * as U from "../../engine/ut/utEngine";
import { formatNumber, td, useI18n } from "../../i18n";
import Fill from "../motion/Fill";
import NumberShift from "../motion/NumberShift";
import { calm } from "../motion/tokens";
import { MODE_LABEL, mapName } from "./adapters";

/** Uma partida fechada: o clube de antes e o que a engine devolveu. */
export type UtDone = { before: U.UtState; result: U.UtMatchResult };

/** Cada linha espera a de cima: o olho lê uma conta por vez. */
const STEP_MS = 180;

/** O que a partida rendeu, com o antes e o depois de cada conta do clube. */
export default function UtReceipt({ before, result, close }: UtDone & { close: () => void }) {
  const { t } = useI18n(),
    root = useRef<HTMLElement>(null),
    { state: after, record: r, upgrades } = result;
  // Quem simulou estava lá embaixo, no botão: o recibo abre no alto e a tela vai até ele.
  useEffect(() => {
    // Com chaves de propósito: no Chrome novo a rolagem devolve uma promessa, e o React a chamaria ao sair.
    root.current?.scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" });
  }, []);
  if (!r) return null;
  const won = r.result === "V",
    ladder = U.rivalsLadder(after),
    was = U.rivalsLadder(before),
    climbed = after.division !== before.division,
    pass = U.getSeasonPass(after),
    old = U.getSeasonPass(before),
    level = U.seasonPassLevel(pass),
    raised = level > U.seasonPassLevel(old),
    league = U.squadBattlesStanding(after),
    placed = U.squadBattlesStanding(before),
    missions = U.getMissions(after).filter((m) => m.done && !U.getMissions(before).some((x) => x.id === m.id && x.done));
  const rows = [
    r.coins !== 0 && (
      <><small>{t("ut.moedas2")}</small><b><NumberShift value={after.utCoins} from={before.utCoins} /></b></>
    ),
    after.rivalsPoints !== before.rivalsPoints && (
      <>
        <small>{t("ut.receipt.points")}</small>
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
    league.points !== placed.points && (
      <>
        <small>{t("ut.receipt.league")}</small>
        <b><NumberShift value={league.points} from={placed.points} delay={2 * STEP_MS} /></b>
        <span data-up={league.position < placed.position || undefined}>
          {t(league.position < placed.position ? "ut.receipt.moved" : "ut.receipt.place", { from: placed.position, to: league.position })}
        </span>
      </>
    ),
    pass.xp !== old.xp && (
      <>
        <small>{t("ut.receipt.pass")}</small>
        <b><NumberShift value={pass.xp} from={old.xp} delay={3 * STEP_MS} /></b>
        <Fill value={level >= U.SEASON_PASS_LEVELS ? 1 : (pass.xp % U.XP_PER_LEVEL) / U.XP_PER_LEVEL} from={raised ? 0 : (old.xp % U.XP_PER_LEVEL) / U.XP_PER_LEVEL} max={1} delay={3 * STEP_MS} />
        {raised
          ? <a data-up href="#ut/passe">{t("ut.receipt.passUp", { level })}</a>
          : level < U.SEASON_PASS_LEVELS && <span>{t("ut.receipt.passNext", { level: level + 1, n: formatNumber(U.XP_PER_LEVEL - (pass.xp % U.XP_PER_LEVEL)) })}</span>}
      </>
    ),
  ].filter(Boolean);
  return (
    <section ref={root} className="ut-receipt" data-won={won || undefined} aria-label={t("ut.receipt.title")}>
      <header>
        <h2>{t(won ? "ut.vitoria" : "ut.derrota")} <span>{r.scoreUser} × {r.scoreOpponent}</span></h2>
        <p>{r.opponentName} · {mapName(r.mapId)} · {td(MODE_LABEL[r.mode])}</p>
        <button type="button" onClick={close}>{t("backstage.fechar")}</button>
      </header>
      {/* A campanha tem conta própria, que só a frase da engine conta. */}
      {(r.mode === "WEEKEND_MAJOR" || r.mode === "DRAFT") && <p>{td(result.message)}</p>}
      {rows.length > 0 && <ul>{rows.map((row, i) => <li key={i}>{row}</li>)}</ul>}
      {(upgrades.length > 0 || missions.length > 0) && (
        <ol>
          {upgrades.map((u) => (
            <li key={u.cardId}>
              <small>{t("ut.receipt.evolved")}</small> <b>{u.nick}</b>{" "}
              <NumberShift value={u.overall} from={u.overallBefore} delay={4 * STEP_MS} />
              {u.playStyle && ` · ${td(U.PLAY_STYLES[u.playStyle].name)}`}
            </li>
          ))}
          {missions.map((m) => (
            <li key={m.id}><small>{t("ut.receipt.mission")}</small> <b>{td(m.label)}</b> +{formatNumber(m.xp)} XP</li>
          ))}
        </ol>
      )}
    </section>
  );
}
