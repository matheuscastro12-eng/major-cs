import { money, userTeam } from '../../fm/dynamics';
import { PLANS, isPro } from '../../fm/monetization';
import type { ProTierState } from '../../fm/types';
import { Meter, PanelHead } from '../kit';
import { ShareCardStudio } from '../ShareCardStudio';
import type { TabProps } from './shared';

interface Props extends TabProps {
  tier: ProTierState;
  onTogglePro: () => void;
}

export function Media({ career, tier, onTogglePro }: Props) {
  const team = userTeam(career);
  const plan = PLANS[tier.plan];
  const pro = isPro(tier);
  return (
    <div className="ch-stack">
      <ShareCardStudio career={career} />
      <div className="ch-cols ch-cols-even">
        <div className="ch-stack">
          <section className="rtm-panel ch-pad">
            <PanelHead title="Finanças" note={`Receita de ${money(team.monthlyIncome)} e custo de ${money(team.monthlyBurn)} por mês.`} />
            <p className="me-budget" data-tone={team.budget < 0 ? 'bad' : undefined}>{money(team.budget)}</p>
            <h3 className="mk-sub">Extrato</h3>
            {career.finances.length === 0 ? <p className="rtm-empty">Nenhum lançamento ainda.</p> : (
              <div className="me-ledger" tabIndex={0} role="region" aria-label="Extrato">
                <table className="rtm-table">
                  <tbody>
                    {[...career.finances].sort((a, b) => b.season - a.season || b.week - a.week).slice(0, 30).map((entry, i) => (
                      <tr key={i}><td className="rtm-dim">Sem. {entry.week}</td><td>{entry.label}</td><td className="is-num" style={{ color: entry.amount < 0 ? '#ff8c9e' : '#6ee79a' }}>{money(entry.amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="rtm-panel ch-pad">
            <PanelHead title={`Plano ${plan.name}`} note={plan.pitch} />
            {!pro && <h3 className="mk-sub">O que o Pro Manager inclui</h3>}
            <ul className="se-goals">{(pro ? plan : PLANS.pro_monthly).perks.map((perk) => <li key={perk}>{perk}</li>)}</ul>
            <p className="rtm-dim me-plan">{pro ? 'Prévia ativa só neste navegador. Nada foi cobrado.' : `O Pro Manager vai custar R$ ${PLANS.pro_monthly.priceBRL.toFixed(2).replace('.', ',')} por mês. Ainda não há cobrança: a prévia libera os recursos neste navegador.`}</p>
            <button type="button" className={pro ? 'rtm-btn' : 'rtm-btn rtm-btn-amber'} onClick={onTogglePro}>{pro ? 'Voltar ao plano Free' : 'Ativar prévia do Pro'}</button>
          </section>
        </div>
        <div className="ch-stack">
          <section className="rtm-panel ch-pad">
            <PanelHead title="Patrocínios" note="Se a torcida cair abaixo do mínimo, a paciência acaba e a marca sai." />
            {team.sponsors.length === 0 ? <p className="rtm-empty">Nenhuma marca na camisa. Suba o hype para atrair uma.</p> : (
              <ul className="mk-staff">
                {team.sponsors.map((s) => (
                  <li key={s.id} className="mk-kid"><div><strong>{s.name}</strong><span>{money(s.monthly)} por mês até {s.endSeason}, exige torcida em {s.minFanHype}</span></div><Meter label="Paciência" value={s.patience} /></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
