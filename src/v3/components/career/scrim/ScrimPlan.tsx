import * as F from "../../../engine/career/fmCareer";
import { playTitle } from "../plays/playTitle";
import { useI18n } from "../../../i18n";
import type { ScrimText } from "../../../i18n/scrims";
import type { MapId } from "../../../types";
import type { Plan } from "./planDraft";

/** O que treinar, com quem, e se o livro aparece. */
export default function ScrimPlan({ s, x, map, plan, change }: { s: F.FmCareerState; x: ScrimText; map: MapId; plan: Plan; change: (p: Plan) => void }) {
  useI18n();
  const club = F.getUserClub(s),
    five = club.players.filter((p) => p.isStarter),
    book = F.getMapPlaybook(s, map),
    pick = (label: string, value: string, options: { id: string; name: string }[], on: (id: string) => void) => (
      <label key={label}>
        {label}
        <select value={value} onChange={(e) => on(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
      </label>
    ),
    nicks = (list: typeof five) => list.map((p) => ({ id: p.id, name: p.nick }));
  return (
    <div className="sc-plan">
      <fieldset>
        <legend>{x.ui.train}</legend>
        <div className="sc-chips">
          {F.scrimAims(s).map((aim) => (
            <button key={aim} type="button" aria-pressed={plan.aim === aim} onClick={() => change({ aim, open: plan.open })}>{x.aim[aim]}</button>
          ))}
        </div>
        <p>{x.aimNote[plan.aim]}</p>
        {plan.playId && pick(x.ui.play, plan.playId, [...book.plays.TR, ...book.plays.CT].map((id) => ({ id, name: `${playTitle(id, F.ownPlays(s))} · ${Math.round(F.levelOf(book, id))}` })), (playId) => change({ ...plan, playId }))}
        {plan.pair && (
          <div className="sc-two">
            {([0, 1] as const).map((i) => pick(`${x.ui.pair} ${i + 1}`, plan.pair![i], nicks(five.filter((p) => p.id !== plan.pair![1 - i])), (id) => change({ ...plan, pair: i ? [plan.pair![0], id] : [id, plan.pair![1]] })))}
          </div>
        )}
        {plan.bench && (
          <div className="sc-two">
            {pick(x.ui.enters, plan.bench.inId, nicks(F.scrimBench(s)), (inId) => change({ ...plan, bench: { ...plan.bench!, inId } }))}
            {pick(x.ui.leaves, plan.bench.outId, nicks(five), (outId) => change({ ...plan, bench: { ...plan.bench!, outId } }))}
          </div>
        )}
      </fieldset>
      {/* Treinar uma jogada é mostrá-la: não há o que esconder. */}
      {plan.aim !== "PLAY" && (
        <div className="sc-open">
          {([[true, x.ui.show, x.ui.showNote], [false, x.ui.hide, x.ui.hideNote]] as const).map(([open, name, note]) => (
            <button key={name} type="button" aria-pressed={plan.open === open} onClick={() => change({ ...plan, open })}><b>{name}</b><small>{note}</small></button>
          ))}
        </div>
      )}
    </div>
  );
}
