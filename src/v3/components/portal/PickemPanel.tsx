import { useI18n, td, tk } from "../../i18n";
import { useState } from "react";
import {
  canStillPick,
  challengersWeekOf,
  draftBoard,
  isBoardFull,
  isHit,
  lockBoard,
  MAX_PICK_POINTS,
  PICK_BUCKETS,
  PICK_RULES,
  saveBoard,
  scoreBoard,
  togglePick,
} from "../../engine/immersion/pickemBoard";
import type {
  PickBucket,
  PickemBoard,
} from "../../engine/immersion/pickemBoard";
import { computeMajorPickem } from "../../engine/immersion/pickemArena";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import { Bar } from "../ui";
import type { PortalLife, PortalWorld } from "./worlds";

const MEDAL = {
  OURO: tk("pickem.medalhaDeOuro"),
  PRATA: tk("pickem.medalhaDePrata"),
  BRONZE: tk("pickem.medalhaDeBronze"),
};
export default function PickemPanel({
  life,
  world,
  base,
}: {
  life: PortalLife;
  world: PortalWorld;
  base: string;
}) {
  const { t } = useI18n();
  const boards = life.immersion.pickem.boards ?? [],
    done = boards.filter((b) => b.standings),
    draft = draftBoard(boards, life.pickem),
    crowd = computeMajorPickem(world.clubs, world.clubId).slice(0, 6),
    history = life.immersion.pickem.history;
  return (
    <>
      {done.map((b) => (
        <Result
          key={b.season + b.cycle}
          board={b}
          world={world}
          open={() =>
            life.setPickem(saveBoard(boards, { ...b, checked: true }))
          }
        />
      ))}
      {draft && !draft.standings ? (
        <Draft
          board={draft}
          world={world}
          canPick={canStillPick(life.pickem)}
          save={(b) => life.setPickem(saveBoard(boards, b))}
        />
      ) : (
        <section>
          <p>{t("pickem.osMajorsDestaTemporadaAcabaramA")}</p>
        </section>
      )}
      <div className="split">
        <section>
          <h2>{t("pickem.palpiteDoPublico")}{" "}<small>{t("pickem.tituloDoMajor")}</small>
          </h2>
          {crowd.map((r) => (
            <Bar
              key={r.clubId}
              label={
                <span className={r.isUser ? "orange" : ""}>
                  <Logo id={r.clubId} clubs={world.clubs} /> <ClubLink id={r.clubId} clubs={world.clubs} base={base}>{r.name}</ClubLink>
                </span>
              }
              value={r.titlePct}
              text={r.titlePct + "%"}
            />
          ))}
        </section>
        <section>
          <h2>{t("pickem.quemApostouEmVoce")}</h2>
          {!history.length && (
            <p>{t("pickem.depoisDeCadaPartidaOPalpite")}</p>
          )}
          {history.slice(0, 8).map((h) => (
            <div className="row line" key={h.matchId}>
              <span>
                <span className={h.won ? "V" : "D"}>{h.won ? "V" : "D"}</span>{" "}
                {h.opponentName}
                {h.upset && <b className="orange">{" "}{t("pickem.zebra")}</b>}
              </span>
              <b>{h.userPct}%</b>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
function Draft({
  board,
  world,
  canPick,
  save,
}: {
  board: PickemBoard;
  world: PortalWorld;
  canPick: boolean;
  save: (b: PickemBoard) => void;
}) {
  const { t } = useI18n();
  const [bucket, aim] = useState<PickBucket>("INVICTO"),
    frozen = board.locked || !canPick,
    rule = PICK_RULES[bucket],
    left = PICK_BUCKETS.reduce(
      (sum, b) => sum + PICK_RULES[b].size - board.picks[b].length,
      0,
    ),
    name = (id: string) => world.clubs.find((c) => c.id === id)?.name ?? id;
  return (
    <section className="pickem">
      <h2>{t("pickem.pickEm", { majorName: board.majorName })}{" "}<small>{t("pickem.faseChallengersNaSemana", { challengersWeekOf: challengersWeekOf(board.cycle) })}</small>
      </h2>
      <p>
        {board.locked ? t("pickem.cartelaTravadaOResultadoSaiQuando") : canPick ? t("pickem.escolhaUmaColunaEToqueNos") : t("pickem.aSuaPartidaDaFaseJa")}
      </p>
      <div className="buckets">
        {PICK_BUCKETS.map((b) => (
          <div key={b} className={b === bucket && !frozen ? "aimed" : ""}>
            <button
              disabled={frozen}
              aria-pressed={b === bucket}
              className={b === bucket && !frozen ? "on" : ""}
              onClick={() => aim(b)}
            >
              {td(PICK_RULES[b].label)} {board.picks[b].length}/{PICK_RULES[b].size}
              <small>{t("pickem.porAcerto", { points: PICK_RULES[b].points, value: PICK_RULES[b].points > 1 ? t("pickem.pontos") : t("pickem.ponto") })}</small>
            </button>
            <div className="slots" aria-hidden="true">
              {Array.from({ length: PICK_RULES[b].size }, (_, i) => (
                <span
                  key={i}
                  className={i < board.picks[b].length ? "filled" : ""}
                />
              ))}
            </div>
            {board.picks[b].map((id) => (
              <button
                key={id}
                disabled={frozen}
                aria-label={t("pickem.tirar", { name: name(id) })}
                onClick={() => save(togglePick(board, b, id))}
              >
                <Logo id={id} clubs={world.clubs} /> {name(id)}
              </button>
            ))}
          </div>
        ))}
      </div>
      {!frozen && (
        <>
          <div className="pool">
            {board.field.map((id) => {
              const at = PICK_BUCKETS.find((b) => board.picks[b].includes(id)),
                full = at !== bucket && board.picks[bucket].length >= rule.size;
              return (
                <button
                  key={id}
                  disabled={full}
                  className={at ? "on" : ""}
                  aria-pressed={at === bucket}
                  onClick={() => save(togglePick(board, bucket, id))}
                >
                  <Logo id={id} clubs={world.clubs} />
                  {name(id)}
                  <small>{at ? td(PICK_RULES[at].label) : t("pickem.livre")}</small>
                </button>
              );
            })}
          </div>
          <button
            className="action"
            disabled={!isBoardFull(board)}
            onClick={() => save(lockBoard(board))}
          >
            {left ? t("pickem.faltamPalpites", { left }) : t("pickem.travarPalpites")}
          </button>
        </>
      )}
    </section>
  );
}
function Result({
  board,
  world,
  open,
}: {
  board: PickemBoard;
  world: PortalWorld;
  open: () => void;
}) {
  const { t } = useI18n();
  const score = scoreBoard(board);
  if (!score) return null;
  if (!board.checked)
    return (
      <section>
        <h2>{t("pickem.saiuOResultado", { majorName: board.majorName })}</h2>
        <button className="action" onClick={open}>{t("pickem.conferirPontos")}</button>
      </section>
    );
  return (
    <section>
      <h2>
        {board.majorName} <small>{t("pickem.temporada", { season: board.season })}</small>
      </h2>
      <strong className="orange">{t("pickem.resultado", { points: score.points, maxPickPoints: MAX_PICK_POINTS, value: score.medal ? td(MEDAL[score.medal]) : t("pickem.semMedalhaDestaVez") })}</strong>
      <div className="buckets">
        {PICK_BUCKETS.map((b) => (
          <div key={b}>
            <small>{td(PICK_RULES[b].label)}</small>
            {board.picks[b].map((id) => {
              const row = board.standings?.find((s) => s.clubId === id),
                hit = isHit(b, row);
              return (
                <p key={id} className={hit ? "hit" : "miss"}>
                  <Logo id={id} clubs={world.clubs} />{" "}
                  {world.clubs.find((c) => c.id === id)?.name ?? id}{" "}
                  <b>
                    {row?.wins}-{row?.losses} {hit ? t("pickem.acertou") : t("pickem.errou")}
                  </b>
                </p>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
