import { useState } from 'react';
import { applyEventChoice, describeEffect, openEvents } from '../../fm/narrative';
import type { CareerState, EventEffect } from '../../fm/types';
import { CATEGORY_LABELS, URGENCY_LABELS } from '../labels';
import { PanelHead, PlayerPhoto } from '../kit';
import type { TabProps } from './shared';

function Effects({ career, effects }: { career: CareerState; effects: EventEffect[] }) {
  if (effects.length === 0) return null;
  return <ul className="ib-effects">{effects.map((effect, i) => <li key={i}>{describeEffect(career, effect)}</li>)}</ul>;
}

export function Inbox({ career, commit }: TabProps) {
  const open = openEvents(career);
  const closed = career.inbox.filter((e) => e.resolvedChoiceId !== undefined);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const event = career.inbox.find((e) => e.id === selectedId) ?? open[0] ?? closed[0];
  if (!event) return <p className="rtm-empty">A caixa de entrada está vazia. Avance a semana e a história chega até você.</p>;

  const subject = event.subjectId ? career.players[event.subjectId] : undefined;
  const isOpen = event.resolvedChoiceId === undefined;
  const chosen = event.choices.find((c) => c.id === event.resolvedChoiceId);
  const item = (e: typeof event) => (
    <li key={e.id}>
      <button type="button" aria-current={e.id === event.id} onClick={() => setSelectedId(e.id)}>
        <small data-urgency={e.resolvedChoiceId === undefined ? e.urgency : undefined}>{CATEGORY_LABELS[e.category]}, semana {e.week}</small>
        <strong>{e.title}</strong>
      </button>
    </li>
  );

  return (
    <div className="ib-grid">
      <nav className="rtm-panel ch-pad ib-list" aria-label="Eventos">
        <h2>Pendentes</h2>
        {open.length > 0 ? <ul className="ch-desk">{open.map(item)}</ul> : <p className="rtm-dim">Tudo respondido.</p>}
        {closed.length > 0 && <><h2>Resolvidos</h2><ul className="ch-desk ib-closed">{closed.slice(0, 20).map(item)}</ul></>}
      </nav>

      <article className="rtm-panel ch-pad ib-event">
        <PanelHead title={event.headline} note={`${event.senderName}, ${event.senderRole}`}>
          {isOpen && <span className="ib-urgency" data-urgency={event.urgency}>{URGENCY_LABELS[event.urgency]}, vence na semana {event.expiresWeek}</span>}
        </PanelHead>
        <div className="ib-body">
          {subject && <PlayerPhoto player={subject} size={96} />}
          <p>{event.body}</p>
        </div>
        {isOpen ? (
          <div className="ib-choices">
            {event.choices.map((choice) => (
              <button key={choice.id} type="button" className="ib-choice"
                onClick={() => { setSelectedId(event.id); commit(applyEventChoice(career, event.id, choice.id)); }}>
                <strong>{choice.label}</strong>
                <span>{choice.hint}</span>
                <Effects career={career} effects={choice.effects} />
                {choice.gamble && (
                  <div className="ib-gamble">
                    <b>Aposta: {Math.round(choice.gamble.chance * 100)}% de chance</b>
                    <div><span>Se der certo</span><Effects career={career} effects={choice.gamble.success} /></div>
                    <div><span>Se der errado</span><Effects career={career} effects={choice.gamble.failure} /></div>
                  </div>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="ib-outcome">
            <strong>{chosen ? `Você decidiu: ${chosen.label}` : 'O prazo passou sem resposta'}</strong>
            {event.outcomeSummary && <p>{event.outcomeSummary}</p>}
          </div>
        )}
      </article>
    </div>
  );
}
