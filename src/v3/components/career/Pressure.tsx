import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import { Meter, type Props } from "./Depth";
export function Press({ s, set }: Props) {
  const [feedback, show] = useState(""),
    open = F.getOpenPress(s);
  if (!open.length && !feedback) return null;
  return (
    <div className="depth">
      <section>
        <h2>Coletiva de imprensa</h2>
        {feedback && (
          <p role="status">
            {feedback} <button onClick={() => show("")}>Fechar</button>
          </p>
        )}
        {open.map((p) => (
          <div key={p.id}>
            <b>
              {p.opponentName} · {p.question}
            </b>
            <div className="dline">
              {p.answers.map((a) => (
                <button
                  key={a.tone}
                  title={a.label}
                  onClick={() => {
                    set(F.answerPressConference(s, p.id, a.tone));
                    show(
                      a.outcome +
                        " · " +
                        Object.entries({
                          Moral: a.morale,
                          Diretoria: a.board,
                          Torcida: a.fans,
                          Rivalidade: a.rivalry,
                          Química: a.chemistry,
                        })
                          .map(([k, v]) => k + " " + (v > 0 ? "+" : "") + v)
                          .join(" / "),
                    );
                  }}
                >
                  {F.PRESS_TONE_LABEL[a.tone]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
export function Pressure({ s }: Pick<Props, "s">) {
  const x = F.getExternalPressure(s),
    r = F.getClubRivalries(s),
    risk = ["SEGURO", "ATENCAO", "PRESSAO", "ULTIMATO"].indexOf(x.board.risk);
  return (
    <div className="depth">
      <div className="dgrid">
        <section>
          <h2>
            Pressão externa · {x.level} {x.index}/100
          </h2>
          <Meter label="Diretoria" value={x.board.confidence} />
          <Meter label="Torcida" value={x.fans.support} />
          <div className="dline">
            Demissão{" "}
            <progress aria-label="Nível de risco" max={4} value={risk + 1} />
            {x.board.riskLabel}
          </div>
          <h2>Rivalidades</h2>
          {!r.length && "Nenhuma rivalidade registrada."}
          {r.map((c) => (
            <Meter
              key={c.clubId}
              label={c.name}
              value={c.heat}
              danger={c.classic}
            />
          ))}
        </section>
        <section>
          <h2>Metas dos patrocinadores</h2>
          {!x.goals.length && "Sem metas no momento."}
          {x.goals.map((g) => (
            <div key={g.id}>
              <b>
                {g.sponsor} · ${g.rewardK}k
              </b>{" "}
              · {g.label}
              <Meter
                label={g.progressLabel}
                value={g.progressPct}
                danger={g.atRisk}
              />
              <small>
                {g.status} · {g.weeksLeft} sem
              </small>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
