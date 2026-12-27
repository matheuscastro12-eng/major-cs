// A semana: o que pede resposta, o próximo jogo, o que aconteceu na última e onde cada um está no ranking.
import type { MatchRow } from "../../engine/career/room/panel";
import { formatMoneyK, td } from "../../i18n";
import { Logo } from "../PlayerJerseyPortrait";
import type { View } from "./view";

export default function RoomWeek({ panel, friend, open, t }: View) {
  const { next, last } = panel;
  const asks = panel.offers.filter((o) => !o.mine && o.status === "ABERTA" && o.kind !== "LANCE" && o.kind !== "LIVRE"),
    challenge = panel.duels.find((d) => d.status === "ABERTO" && !d.mine);
  return (
    <div className="sala-cols">
      <div>
        {(asks.length > 0 || challenge) && (
          <div className="sala-block" data-hot>
            <h2>{t.semana.pending}</h2>
            <ul className="sala-list">
              {asks.map((o) => (
                <li key={o.id}>
                  <p>{o.kind === "MULTA" ? t.semana.raid(o.nick ?? "", formatMoneyK(o.terms.cashK)) : t.semana.trade}</p>
                  <button className="fm-choice" onClick={() => open(o.kind === "MULTA" ? "elenco" : "amigo")}>{o.kind === "MULTA" ? t.semana.renew : t.semana.see}</button>
                </li>
              ))}
              {challenge && <li><p>{t.semana.challenge(challenge.bestOf)}</p><button className="fm-choice" onClick={() => open("classico")}>{t.semana.see}</button></li>}
            </ul>
          </div>
        )}
        <div className="sala-block">
          <h2>{t.semana.next}</h2>
          {next ? (
            <div className="sala-next" data-friend={next.friend || undefined}>
              <span className="sala-crest"><Logo id={next.opponentId} /></span>
              <div>
                <strong>{next.opponentName}</strong>
                <span>{next.friend ? t.semana.against : t.semana.rank(next.opponentRank)}</span>
              </div>
              <dl><dt>{td(next.event)}</dt><dd>{t.semana.bestOf(next.bestOf)}</dd></dl>
              {next.friend && <button className="fm-choice" onClick={() => open("classico")}>{t.semana.orders}</button>}
            </div>
          ) : <p className="sala-empty">{t.semana.noNext}</p>}
        </div>
        <div className="sala-block">
          <h2>{last ? t.semana.last(last.week) : t.semana.last(1)}</h2>
          {last ? (
            <>
              {last.assisted && <p className="sala-note">{t.semana.assisted}</p>}
              <div className="sala-pair">
                <Games title={t.semana.mine} rows={last.mine} rank={last.rank} balance={last.balance} t={t} />
                <Games title={t.semana.theirs(friend.nick)} rows={last.friend} rank={last.friendRank} t={t} />
              </div>
            </>
          ) : <p className="sala-empty">{t.semana.first}</p>}
        </div>
      </div>
      <div>
        <div className="sala-block">
          <h2>{t.semana.table}</h2>
          <table className="sala-table">
            <thead><tr><th scope="col">#</th><th scope="col">{t.semana.club}</th><th scope="col" data-num>{t.semana.points}</th></tr></thead>
            <tbody>
              {panel.ranking.map((r) => (
                <tr key={r.clubId} data-seat={r.seat === null ? undefined : r.clubId === panel.club.id ? "me" : "friend"}>
                  <td>{r.rank}</td><th scope="row"><span className="sala-crest"><Logo id={r.clubId} /></span>{r.name}</th><td data-num>{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sala-block">
          <h2>{t.semana.mail}</h2>
          {panel.mail.length ? (
            <ul className="sala-mail">
              {panel.mail.slice(0, 8).map((m) => <li key={m.id}><details><summary><b>{td(m.subject)}</b><small>{td(m.senderName)}</small></summary><p>{td(m.body)}</p></details></li>)}
            </ul>
          ) : <p className="sala-empty">{t.semana.noMail}</p>}
        </div>
      </div>
    </div>
  );
}

function Games({ title, rows, rank, balance, t }: { title: string; rows: MatchRow[]; rank: [number, number]; balance?: [number, number]; t: View["t"] }) {
  return (
    <div className="sala-games">
      <h3>{title}</h3>
      {rows.length ? (
        <ol>
          {rows.map((m, i) => (
            <li key={i} data-won={m.won || undefined}>
              <span className="sala-crest"><Logo id={m.opponentId} /></span>
              <div><b>{m.opponentName}</b><small>{td(m.event)}</small></div>
              <span className="sala-score"><span className="fm-sr">{m.won ? t.semana.win : t.semana.loss} </span>{m.score[0]}:{m.score[1]}</span>
            </li>
          ))}
        </ol>
      ) : <p className="sala-empty">{t.semana.noGames}</p>}
      <dl>
        <div><dt>{t.semana.ranking}</dt><dd>#{rank[0]} → #{rank[1]}</dd></div>
        {balance && <div><dt>{t.semana.balance}</dt><dd>{formatMoneyK(balance[0])} → {formatMoneyK(balance[1])}</dd></div>}
      </dl>
    </div>
  );
}
