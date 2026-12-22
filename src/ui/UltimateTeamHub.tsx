import { useMemo, useState } from 'react';
import {
  Award,
  Coins,
  Crown,
  Flame,
  Layers,
  PackageOpen,
  Play,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { Broadcast3DViewer } from '../fm/arena3d/Broadcast3DViewer';
import {
  COSMETIC_SHOP,
  PACK_CATALOG,
  RARITY_LABELS,
  SBC_CATALOG,
  SEASON_PASS_LEVELS,
  UT_SLOTS,
  assignCardToSlot,
  buyCosmetic,
  buyMarketListing,
  calculateUTChemistry,
  claimSeasonReward,
  claimWeekendLeagueReward,
  createCheckoutIntent,
  equipCosmetic,
  evaluateSBC,
  getUTCardById,
  openUTPack,
  placeBid,
  playWeekendLeagueMatch,
  quickSellCard,
  refreshMarketListings,
  resetWeekendLeague,
  saveUTState,
  submitSBC,
  type CheckoutIntent,
  type UTCard,
  type UTPackOpenResult,
  type UTRole,
  type UTState,
  type UTWeekendMatch,
} from '../fm/ultimateTeam';
import { UTCardView } from './UTCardView';

export type UTTab = 'squad' | 'packs' | 'sbc' | 'weekend' | 'market' | 'pass';

interface Props {
  state: UTState;
  onChange: (next: UTState) => void;
  onBackHome: () => void;
  /** Aba aberta ao entrar (ex.: 'packs' no link ?view=ut-packs). */
  initialTab?: UTTab;
}

const LINK_COLOR: Record<string, string> = {
  perfect: '#C8FF2E',
  strong: '#22C55E',
  weak: '#F59E0B',
  dead: '#FF8C9E',
};

export function UltimateTeamHub({ state, onChange, onBackHome, initialTab = 'squad' }: Props) {
  const [tab, setTab] = useState<UTTab>(initialTab);
  const [activeSlot, setActiveSlot] = useState<UTRole>('IGL');
  const [walkout, setWalkout] = useState<UTPackOpenResult | null>(null);
  const [walkoutStep, setWalkoutStep] = useState(6);
  const [selectedSbcId, setSelectedSbcId] = useState<string>(SBC_CATALOG[0]!.id);
  const [sbcSelection, setSbcSelection] = useState<string[]>([]);
  const [marketQuery, setMarketQuery] = useState('');
  const [marketRarity, setMarketRarity] = useState<string>('all');
  const [active3DMatch, setActive3DMatch] = useState<UTWeekendMatch | null>(null);
  const [checkoutModal, setCheckoutModal] = useState<CheckoutIntent | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const commit = (next: UTState, msg?: string) => {
    saveUTState(next);
    onChange(next);
    if (msg) {
      setToast(msg);
      setTimeout(() => setToast(null), 3200);
    }
  };

  const chem = useMemo(() => calculateUTChemistry(state.lineup), [state.lineup]);
  const ownedCards = useMemo(
    () =>
      state.ownedCardIds
        .map((id) => getUTCardById(id))
        .filter((c): c is UTCard => Boolean(c))
        .sort((a, b) => b.ovr - a.ovr),
    [state.ownedCardIds]
  );

  const handleOpenPack = (packId: (typeof PACK_CATALOG)[number]['id']) => {
    const res = openUTPack(state, packId);
    if (!res) {
      setToast('Coins insuficientes para abrir este pack.');
      return;
    }
    commit(res.state);
    setWalkout(res);
    setWalkoutStep(1);
    // Progressive cinematic walkout steps
    for (let s = 2; s <= 6; s++) {
      setTimeout(() => setWalkoutStep(s), (s - 1) * 340);
    }
  };

  const activeSbc = SBC_CATALOG.find((s) => s.id === selectedSbcId) ?? SBC_CATALOG[0]!;
  const sbcEval = useMemo(() => evaluateSBC(activeSbc, sbcSelection), [activeSbc, sbcSelection]);

  const handleAutoFillSbc = () => {
    let pool = [...ownedCards];
    if (activeSbc.requiredRegion) {
      const reg = pool.filter((c) => c.region === activeSbc.requiredRegion);
      if (reg.length >= (activeSbc.minRegionCount ?? 0)) pool = [...reg, ...pool.filter((c) => c.region !== activeSbc.requiredRegion)];
    }
    if (activeSbc.maxRarity === 'silver') {
      pool = pool.filter((c) => c.rarity === 'bronze' || c.rarity === 'silver');
    }
    setSbcSelection(pool.slice(0, 5).map((c) => c.id));
  };

  const handleSubmitSbc = () => {
    const res = submitSBC(state, activeSbc.id, sbcSelection);
    if (!res) return;
    commit(res.state, `SBC "${activeSbc.title}" concluído! Recompensa entregue.`);
    setSbcSelection([]);
    if (res.packResult) {
      setWalkout(res.packResult);
      setTab('packs');
      setWalkoutStep(6);
    }
  };

  const handlePlayWL = () => {
    const res = playWeekendLeagueMatch(state);
    if (!res) {
      setToast('Complete os 5 titulares ou reinicie a Weekend League.');
      return;
    }
    commit(
      res.state,
      res.match.won
        ? `Vitória ${res.match.userScore}:${res.match.oppScore} vs ${res.match.opponentTag}! +${res.match.coinsEarned} Coins`
        : `Derrota ${res.match.userScore}:${res.match.oppScore} vs ${res.match.opponentTag} · +${res.match.coinsEarned} Coins`
    );
  };

  const filteredMarket = useMemo(() => {
    return state.marketListings
      .map((l) => ({ listing: l, card: getUTCardById(l.cardId) }))
      .filter((x): x is { listing: typeof x.listing; card: UTCard } => Boolean(x.card))
      .filter(({ card }) => {
        if (marketRarity !== 'all' && card.rarity !== marketRarity) return false;
        if (marketQuery.trim()) {
          const q = marketQuery.toLowerCase();
          return (
            card.nick.toLowerCase().includes(q) ||
            card.teamName.toLowerCase().includes(q) ||
            card.role.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [state.marketListings, marketQuery, marketRarity]);

  return (
    <div className="rtm-root">
      {/* Top Broadcast Bar */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: 'rgba(7, 9, 14, 0.94)',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          backdropFilter: 'blur(12px)',
          padding: '10px 20px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src="/brand/rtm-v2-logo.jpg"
            alt="Road to Major v2"
            style={{ width: 40, height: 40, borderRadius: 9, objectFit: 'cover', border: '1px solid rgba(200,255,46,0.45)' }}
          />
          <div>
            <div className="rtm-display" style={{ fontSize: 22, fontWeight: 900, lineHeight: 1 }}>
              ULTIMATE TEAM <span style={{ color: '#C8FF2E' }}>v2</span>
            </div>
            <div className="rtm-mono" style={{ fontSize: 11, color: '#94A3B8' }}>
              {state.clubName} [{state.clubTag}] · HLTV 2026 + Era Icons
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="rtm-pill" style={{ borderColor: 'rgba(251,191,36,0.45)', color: '#FBBF24' }}>
            <Coins size={13} /> {state.coins.toLocaleString('pt-BR')} COINS
          </span>
          <span className="rtm-pill" style={{ borderColor: 'rgba(56,189,248,0.45)', color: '#38BDF8' }}>
            <Sparkles size={13} /> PASS LVL {state.seasonLevel} ({state.xp} XP)
          </span>
          <span className="rtm-pill" style={{ borderColor: 'rgba(200,255,46,0.45)', color: '#C8FF2E' }}>
            OVR {chem.teamOvr} · QUÍM {chem.score}/100
          </span>
          <button type="button" className="rtm-btn" onClick={onBackHome}>
            ← Hub Principal
          </button>
        </div>
      </header>

      {/* Sub-navigation */}
      <nav
        style={{
          display: 'flex',
          gap: 8,
          padding: '12px 20px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          background: '#0A0E16',
          overflowX: 'auto',
        }}
      >
        {(
          [
            ['squad', 'Quinteto & Química', Users],
            ['packs', 'Packs & Walkout', PackageOpen],
            ['sbc', 'SBCs (Desafios)', Layers],
            ['weekend', 'Weekend League (15J)', Trophy],
            ['market', 'Mercado', ShoppingBag],
            ['pass', 'Season Pass & Loja', Crown],
          ] as [UTTab, string, typeof Users][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={tab === id ? 'rtm-btn rtm-btn-lime' : 'rtm-btn'}
            style={{ whiteSpace: 'nowrap' }}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </nav>

      {toast && (
        <div
          style={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            zIndex: 60,
            background: '#111827',
            border: '1px solid #C8FF2E',
            color: '#F8FAFC',
            padding: '10px 16px',
            borderRadius: 10,
            fontWeight: 700,
            fontSize: 13,
            boxShadow: '0 12px 30px rgba(0,0,0,0.55)',
          }}
        >
          {toast}
        </div>
      )}

      <main style={{ maxWidth: 1360, margin: '0 auto', padding: '20px' }}>
        {/* ═══════════════ TAB 1: SQUAD BUILDER & QUÍMICA REAL CS2 ═══════════════ */}
        {tab === 'squad' && (
          <div style={{ display: 'grid', gap: 20 }}>
            {/* Chemistry Telemetry Header */}
            <div className="rtm-panel" style={{ padding: 18, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
              <div>
                <div className="rtm-display" style={{ fontSize: 26, fontWeight: 900 }}>
                  QUINTETO TITULAR · QUÍMICA REAL DE CS2
                </div>
                <div style={{ fontSize: 13, color: '#94A3B8', marginTop: 2 }}>
                  Sinergia por função tática ({chem.rolePoints}/35), região/idioma ({chem.regionPoints}/35) e clube/era ({chem.clubEraPoints}/30).
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <div className="rtm-panel-2" style={{ padding: '8px 14px', textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: '#94A3B8' }}>OVR MÉDIO</div>
                  <div className="rtm-display rtm-mono" style={{ fontSize: 28, fontWeight: 900, color: '#FBBF24' }}>{chem.teamOvr}</div>
                </div>
                <div className="rtm-panel-2" style={{ padding: '8px 14px', textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: '#94A3B8' }}>QUÍMICA</div>
                  <div className="rtm-display rtm-mono" style={{ fontSize: 28, fontWeight: 900, color: chem.score >= 80 ? '#C8FF2E' : chem.score >= 60 ? '#F59E0B' : '#FF3B5C' }}>
                    {chem.score}/100
                  </div>
                </div>
                <div className="rtm-panel-2" style={{ padding: '8px 14px', textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: '#94A3B8' }}>FORÇA EFETIVA</div>
                  <div className="rtm-display rtm-mono" style={{ fontSize: 28, fontWeight: 900, color: '#38BDF8' }}>{chem.effectiveRating}</div>
                </div>
              </div>
            </div>

            {chem.warnings.length > 0 && (
              <div
                style={{
                  background: 'rgba(255,59,92,0.12)',
                  border: '1px solid rgba(255,59,92,0.5)',
                  borderRadius: 10,
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  color: '#FDA4AF',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                <ShieldAlert size={18} />
                <span>{chem.warnings.join(' · ')}</span>
              </div>
            )}

            {/* 5 Tactical Slots */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: 14 }}>
              {UT_SLOTS.map((slot) => {
                const cid = state.lineup[slot];
                const card = cid ? getUTCardById(cid) : undefined;
                const isSelected = activeSlot === slot;
                return (
                  <div key={slot} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="rtm-mono" style={{ fontSize: 11, fontWeight: 800, color: isSelected ? '#C8FF2E' : '#94A3B8' }}>
                        SLOT · {slot}
                      </span>
                      {card && card.role === slot && (
                        <span className="rtm-mono" style={{ fontSize: 10, color: '#22C55E', fontWeight: 700 }}>✓ NATIVO</span>
                      )}
                    </div>
                    {card ? (
                      <UTCardView
                        card={card}
                        slotLabel={slot}
                        selected={isSelected}
                        onClick={() => setActiveSlot(slot)}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveSlot(slot)}
                        className="rtm-panel-2"
                        style={{
                          minHeight: 265,
                          border: isSelected ? '2px dashed #C8FF2E' : '1px dashed rgba(255,255,255,0.2)',
                          color: '#94A3B8',
                          cursor: 'pointer',
                          fontWeight: 700,
                        }}
                      >
                        + Escalar {slot}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Chemistry Links Visual Bar */}
            <div className="rtm-panel-2" style={{ padding: 14, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <span className="rtm-mono" style={{ fontSize: 11, fontWeight: 800, color: '#94A3B8' }}>LINKS DE QUÍMICA:</span>
              {chem.links.map((lk) => (
                <span
                  key={`${lk.fromSlot}-${lk.toSlot}`}
                  className="rtm-pill"
                  style={{ borderColor: LINK_COLOR[lk.strength], color: LINK_COLOR[lk.strength] }}
                >
                  {lk.fromSlot} ↔ {lk.toSlot} · {lk.reason}
                </span>
              ))}
            </div>

            {/* Club Inventory Swapper */}
            <div className="rtm-panel" style={{ padding: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div className="rtm-display" style={{ fontSize: 22, fontWeight: 900 }}>
                  CLUBE ({ownedCards.length} CARTAS) — CLIQUE PARA ESCALAR EM <span style={{ color: '#C8FF2E' }}>{activeSlot}</span>
                </div>
                {state.duplicateCardIds.length > 0 && (
                  <span className="rtm-pill" style={{ color: '#F59E0B' }}>
                    {state.duplicateCardIds.length} duplicatas prontas p/ venda rápida
                  </span>
                )}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: 12 }}>
                {ownedCards.slice(0, 20).map((card) => {
                  const inLineup = Object.values(state.lineup).includes(card.id);
                  return (
                    <UTCardView
                      key={card.id}
                      card={card}
                      compact
                      selected={state.lineup[activeSlot] === card.id}
                      onClick={() => commit(assignCardToSlot(state, activeSlot, card.id), `${card.nick} escalado como ${activeSlot}!`)}
                      actionLabel={inLineup ? 'Titular' : `Escalar ${activeSlot}`}
                      onAction={() => commit(assignCardToSlot(state, activeSlot, card.id), `${card.nick} escalado como ${activeSlot}!`)}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 2: PACKS & WALKOUT CINEMATOGRÁFICO ═══════════════ */}
        {tab === 'packs' && (
          <div style={{ display: 'grid', gap: 20 }}>
            {walkout && (
              <div
                className="rtm-panel ut-walkout-stage"
                style={{
                  padding: 24,
                  background: 'radial-gradient(circle at 50% 0%, rgba(245,158,11,0.22), #0A0E16 70%)',
                  border: '1.5px solid #F59E0B',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <div>
                    <span className="rtm-pill" style={{ background: '#C8FF2E', color: '#07090E', fontWeight: 900 }}>
                      WALKOUT
                    </span>
                    <div className="rtm-display" style={{ fontSize: 32, fontWeight: 900, marginTop: 6 }}>
                      {walkout.pack.name}
                    </div>
                  </div>
                  <button type="button" className="rtm-btn" onClick={() => setWalkout(null)}>
                    Fechar Walkout ✕
                  </button>
                </div>

                {/* 6-step progressive reveal strip */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, marginBottom: 18 }}>
                  {walkout.walkoutSteps.map((st) => {
                    const revealed = st.step <= walkoutStep;
                    return (
                      <div
                        key={st.step}
                        className="rtm-panel-2"
                        style={{
                          padding: '10px 12px',
                          borderColor: revealed ? '#C8FF2E' : 'rgba(255,255,255,0.08)',
                          opacity: revealed ? 1 : 0.35,
                        }}
                      >
                        <div className="rtm-mono" style={{ fontSize: 9, color: '#94A3B8' }}>0{st.step} · {st.label}</div>
                        <div className="rtm-display" style={{ fontSize: 20, fontWeight: 900, color: revealed ? '#F8FAFC' : '#475569' }}>
                          {revealed ? st.value : '???'}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: 14 }}>
                  {walkout.cards.map((c, idx) => (
                    <UTCardView key={`${c.id}-${idx}`} card={c} selected={c.id === walkout.walkoutCard.id} />
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
              {PACK_CATALOG.map((pack) => (
                <div
                  key={pack.id}
                  className="rtm-panel"
                  style={{
                    padding: 20,
                    borderTop: `3px solid ${pack.accent}`,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 14,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="rtm-mono" style={{ fontSize: 11, fontWeight: 800, color: pack.accent }}>
                        {pack.cardCount} CARTAS · GARANTIA {RARITY_LABELS[pack.guaranteedMinRarity].toUpperCase()}
                      </span>
                      <PackageOpen size={18} color={pack.accent} />
                    </div>
                    <div className="rtm-display" style={{ fontSize: 28, fontWeight: 900, marginTop: 6 }}>
                      {pack.name}
                    </div>
                    <p style={{ fontSize: 13, color: '#94A3B8', margin: '4px 0 12px' }}>{pack.subtitle}</p>
                    <div className="rtm-mono" style={{ fontSize: 11, color: '#CBD5E1', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                      <span>Era Icon: <strong style={{ color: '#FBBF24' }}>{pack.odds.era_icon}%</strong></span>
                      <span>Major MVP: <strong style={{ color: '#FF3B5C' }}>{pack.odds.major_mvp}%</strong></span>
                      <span>HLTV Top 20: <strong style={{ color: '#60A5FA' }}>{pack.odds.hltv_top20}%</strong></span>
                      <span>Live Form: <strong style={{ color: '#38BDF8' }}>{pack.odds.live_form}%</strong></span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="rtm-btn rtm-btn-lime"
                    disabled={state.coins < pack.costCoins}
                    onClick={() => handleOpenPack(pack.id)}
                    style={{ width: '100%' }}
                  >
                    <Coins size={15} /> Abrir por {pack.costCoins.toLocaleString('pt-BR')} Coins
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 3: SBCs (SQUAD BUILDING CHALLENGES) ═══════════════ */}
        {tab === 'sbc' && (
          <div className="rtm-sbc-grid">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {SBC_CATALOG.map((sbc) => {
                const done = state.completedSbcs.includes(sbc.id);
                return (
                  <button
                    key={sbc.id}
                    type="button"
                    onClick={() => {
                      setSelectedSbcId(sbc.id);
                      setSbcSelection([]);
                    }}
                    className="rtm-panel-2"
                    style={{
                      padding: 14,
                      textAlign: 'left',
                      cursor: 'pointer',
                      borderColor: selectedSbcId === sbc.id ? '#C8FF2E' : undefined,
                      opacity: done ? 0.65 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 14, color: '#F8FAFC' }}>{sbc.title}</strong>
                      {done && <span className="rtm-mono" style={{ fontSize: 10, color: '#22C55E' }}>✓ FEITO</span>}
                    </div>
                    <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 4 }}>{sbc.description}</div>
                    <div className="rtm-mono" style={{ fontSize: 11, color: '#FBBF24', marginTop: 6 }}>
                      Prêmio: {sbc.rewardLabel}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rtm-panel" style={{ padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div className="rtm-display" style={{ fontSize: 28, fontWeight: 900 }}>{activeSbc.title}</div>
                  <div style={{ fontSize: 13, color: '#94A3B8' }}>{activeSbc.description}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="rtm-btn" onClick={handleAutoFillSbc}>
                    Auto-Preencher 5 Cartas
                  </button>
                  <button
                    type="button"
                    className="rtm-btn rtm-btn-lime"
                    disabled={!sbcEval.valid || state.completedSbcs.includes(activeSbc.id)}
                    onClick={handleSubmitSbc}
                  >
                    Entregar SBC
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '14px 0' }}>
                {sbcEval.checks.map((ch) => (
                  <span
                    key={ch.label}
                    className="rtm-pill"
                    style={{
                      borderColor: ch.ok ? '#22C55E' : 'rgba(255,255,255,0.14)',
                      color: ch.ok ? '#4ADE80' : '#94A3B8',
                    }}
                  >
                    {ch.ok ? '✓' : '○'} {ch.label}
                  </span>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10, marginTop: 14 }}>
                {ownedCards.slice(0, 15).map((card) => {
                  const chosen = sbcSelection.includes(card.id);
                  return (
                    <UTCardView
                      key={card.id}
                      card={card}
                      compact
                      selected={chosen}
                      onClick={() => {
                        setSbcSelection((prev) =>
                          prev.includes(card.id)
                            ? prev.filter((x) => x !== card.id)
                            : prev.length < 5
                              ? [...prev, card.id]
                              : prev
                        );
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 4: WEEKEND LEAGUE (15 JOGOS + 3D HIGHLIGHT) ═══════════════ */}
        {tab === 'weekend' && (
          <div style={{ display: 'grid', gap: 18 }}>
            <div
              className="rtm-panel"
              style={{
                padding: 22,
                background: 'linear-gradient(120deg, rgba(13,18,27,0.92), rgba(245,158,11,0.14)), url(/brand/rtm-v2-trophy-stage.jpg) center/cover',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 16,
              }}
            >
              <div>
                <span className="rtm-pill" style={{ borderColor: '#F59E0B', color: '#F59E0B' }}>
                  <Flame size={12} /> MATCHMAKING POR FAIXA DE OVR (ZERO P2W)
                </span>
                <div className="rtm-display" style={{ fontSize: 34, fontWeight: 900, marginTop: 6 }}>
                  MAJOR CHAMPIONS · WEEKEND LEAGUE (T{state.weekendLeague.season})
                </div>
                <div className="rtm-mono" style={{ fontSize: 13, color: '#E2E8F0', marginTop: 4 }}>
                  {state.weekendLeague.wins}V – {state.weekendLeague.losses}D ({state.weekendLeague.played}/15 jogos) ·{' '}
                  <strong style={{ color: '#C8FF2E' }}>{state.weekendLeague.rankLabel}</strong>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {state.weekendLeague.played < 15 ? (
                  <button type="button" className="rtm-btn rtm-btn-lime" onClick={handlePlayWL}>
                    <Play size={15} /> Jogar Partida #{state.weekendLeague.played + 1}
                  </button>
                ) : !state.weekendLeague.rewardClaimed ? (
                  <button
                    type="button"
                    className="rtm-btn rtm-btn-amber"
                    onClick={() => {
                      const r = claimWeekendLeagueReward(state);
                      if (r) {
                        commit(r.state, 'Premiação da Weekend League resgatada!');
                        if (r.packResult) {
                          setWalkout(r.packResult);
                          setTab('packs');
                          setWalkoutStep(6);
                        }
                      }
                    }}
                  >
                    <Award size={15} /> Resgatar Prêmios
                  </button>
                ) : (
                  <button type="button" className="rtm-btn" onClick={() => commit(resetWeekendLeague(state), 'Nova Weekend League iniciada!')}>
                    Iniciar Nova Weekend League
                  </button>
                )}
              </div>
            </div>

            {active3DMatch && (
              <Broadcast3DViewer
                mapId={active3DMatch.mapId}
                round={active3DMatch.highlightRound}
                teamAName={state.clubName}
                teamBName={active3DMatch.opponentName}
                teamATag={state.clubTag}
                teamBTag={active3DMatch.opponentTag}
                arenaTheme={state.equippedArenaTheme}
                highlightLabel={`Weekend League #${active3DMatch.matchNumber} · MVP ${active3DMatch.mvpNick}`}
                onClose={() => setActive3DMatch(null)}
              />
            )}

            <div className="rtm-panel" style={{ padding: 18 }}>
              <div className="rtm-display" style={{ fontSize: 22, fontWeight: 900, marginBottom: 12 }}>
                HISTÓRICO DA CAMPANHA ({state.weekendLeague.matches.length}/15)
              </div>
              {state.weekendLeague.matches.length === 0 ? (
                <div style={{ color: '#94A3B8', fontSize: 13 }}>
                  Clique em "Jogar Partida #1" para estrear na Weekend League e desbloquear replays 3D dos melhores rounds.
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {state.weekendLeague.matches.map((m) => (
                    <div
                      key={m.matchNumber}
                      className="rtm-panel-2"
                      style={{
                        padding: '10px 14px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span
                          className="rtm-mono"
                          style={{
                            padding: '2px 8px',
                            borderRadius: 4,
                            fontSize: 11,
                            fontWeight: 800,
                            background: m.won ? 'rgba(34,197,94,0.2)' : 'rgba(255,59,92,0.2)',
                            color: m.won ? '#4ADE80' : '#FDA4AF',
                          }}
                        >
                          {m.won ? 'VITÓRIA' : 'DERROTA'} {m.userScore}:{m.oppScore}
                        </span>
                        <strong>vs {m.opponentName}</strong>
                        <span className="rtm-mono" style={{ fontSize: 11, color: '#94A3B8' }}>
                          {m.mapId.toUpperCase()} · OVR {m.opponentOvr} · MVP {m.mvpNick}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="rtm-btn rtm-btn-cyan"
                        style={{ padding: '5px 10px', fontSize: 11 }}
                        onClick={() => setActive3DMatch(m)}
                      >
                        Ver highlight em 3D
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 5: MERCADO DE TRANSFERÊNCIAS ═══════════════ */}
        {tab === 'market' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="rtm-panel" style={{ padding: 14, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', flex: 1 }}>
                <input
                  value={marketQuery}
                  onChange={(e) => setMarketQuery(e.target.value)}
                  placeholder="Buscar jogador, time ou função..."
                  style={{
                    background: '#0A0E16',
                    border: '1px solid rgba(255,255,255,0.16)',
                    color: '#F8FAFC',
                    borderRadius: 8,
                    padding: '8px 12px',
                    minWidth: 230,
                    fontSize: 13,
                  }}
                />
                <select
                  value={marketRarity}
                  onChange={(e) => setMarketRarity(e.target.value)}
                  style={{
                    background: '#0A0E16',
                    border: '1px solid rgba(255,255,255,0.16)',
                    color: '#F8FAFC',
                    borderRadius: 8,
                    padding: '8px 12px',
                    fontSize: 13,
                  }}
                >
                  <option value="all">Todas as Raridades</option>
                  {Object.entries(RARITY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="rtm-btn"
                onClick={() =>
                  commit(
                    { ...state, marketListings: refreshMarketListings((state.rngSeed + 9973) >>> 0, 24), rngSeed: (state.rngSeed + 9973) >>> 0 },
                    'Mercado atualizado com novos leilões!'
                  )
                }
              >
                <RefreshCw size={14} /> Atualizar Listagens
              </button>
            </div>

            {state.duplicateCardIds.length > 0 && (
              <div className="rtm-panel-2" style={{ padding: 12, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <span className="rtm-mono" style={{ fontSize: 11, color: '#F59E0B', fontWeight: 700 }}>
                  DUPLICATAS ({state.duplicateCardIds.length}):
                </span>
                {state.duplicateCardIds.slice(0, 6).map((cid, i) => {
                  const c = getUTCardById(cid);
                  if (!c) return null;
                  return (
                    <button
                      key={`${cid}-${i}`}
                      type="button"
                      className="rtm-btn"
                      style={{ padding: '4px 10px', fontSize: 11 }}
                      onClick={() => {
                        const n = quickSellCard(state, cid, true);
                        if (n) commit(n, `${c.nick} vendido por +${c.quickSellValue} Coins!`);
                      }}
                    >
                      Vender {c.nick} (+{c.quickSellValue})
                    </button>
                  );
                })}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 14 }}>
              {filteredMarket.slice(0, 16).map(({ listing, card }) => (
                <div key={listing.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <UTCardView card={card} compact />
                  <div className="rtm-panel-2" style={{ padding: 10, display: 'grid', gap: 6 }}>
                    <div className="rtm-mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                      <span style={{ color: '#94A3B8' }}>Lance ({listing.bids}):</span>
                      <strong style={{ color: '#38BDF8' }}>{listing.currentBid.toLocaleString('pt-BR')}</strong>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button
                        type="button"
                        className="rtm-btn"
                        style={{ padding: '5px 8px', fontSize: 11 }}
                        onClick={() => {
                          const n = placeBid(state, listing.id);
                          if (n) commit(n, `Lance enviado em ${card.nick}!`);
                          else setToast('Coins insuficientes para cobrir o lance.');
                        }}
                      >
                        Dar Lance
                      </button>
                      <button
                        type="button"
                        className="rtm-btn rtm-btn-lime"
                        style={{ padding: '5px 8px', fontSize: 11 }}
                        disabled={state.coins < listing.buyNow}
                        onClick={() => {
                          const n = buyMarketListing(state, listing.id);
                          if (n) commit(n, `${card.nick} contratado no mercado!`);
                        }}
                      >
                        {listing.buyNow.toLocaleString('pt-BR')}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 6: SEASON PASS & LOJA COSMÉTICA (MONETIZAÇÃO LIMPA) ═══════════════ */}
        {tab === 'pass' && (
          <div style={{ display: 'grid', gap: 20 }}>
            <div
              className="rtm-panel"
              style={{
                padding: 24,
                background: 'linear-gradient(115deg, rgba(13,18,27,0.95), rgba(200,255,46,0.12)), url(/brand/rtm-v2-trophy-stage.jpg) center/cover',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 16,
              }}
            >
              <div>
                <span className="rtm-pill" style={{ background: '#C8FF2E', color: '#07090E', fontWeight: 900 }}>
                  MONETIZAÇÃO LIMPA · ZERO PAY-TO-WIN
                </span>
                <div className="rtm-display" style={{ fontSize: 34, fontWeight: 900, marginTop: 6 }}>
                  SEASON PASS T1 · ROAD TO MAJOR 2026
                </div>
                <p style={{ fontSize: 13, color: '#CBD5E1', maxWidth: 620, margin: '4px 0 0' }}>
                  Trilha Gratuita completa + Trilha Premium (R$ 19,90) com Arenas 3D exclusivas, Walkout VFX e Packs balanceados. Matchmaking da Weekend League sempre por faixa de OVR.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {!state.premiumPassUnlocked ? (
                  <button
                    type="button"
                    className="rtm-btn rtm-btn-lime"
                    onClick={() => setCheckoutModal(createCheckoutIntent('season_pass_s1'))}
                  >
                    <Crown size={15} /> Desbloquear Premium (R$ 19,90)
                  </button>
                ) : (
                  <span className="rtm-pill" style={{ borderColor: '#C8FF2E', color: '#C8FF2E', padding: '8px 14px' }}>
                    ✓ SEASON PASS PREMIUM ATIVO
                  </span>
                )}
                {!state.founderPassUnlocked && (
                  <button
                    type="button"
                    className="rtm-btn rtm-btn-amber"
                    onClick={() => setCheckoutModal(createCheckoutIntent('founder_pro_pass'))}
                  >
                    Founder Vitalício (R$ 79,90)
                  </button>
                )}
              </div>
            </div>

            {/* 10 Season Pass Levels */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(225px, 1fr))', gap: 12 }}>
              {SEASON_PASS_LEVELS.map((lvl) => {
                const unlocked = state.seasonLevel >= lvl.level;
                const freeClaimed = state.claimedFreeLevels.includes(lvl.level);
                const premClaimed = state.claimedPremiumLevels.includes(lvl.level);
                return (
                  <div
                    key={lvl.level}
                    className="rtm-panel-2"
                    style={{ padding: 14, borderColor: unlocked ? 'rgba(200,255,46,0.4)' : undefined }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <span className="rtm-display" style={{ fontSize: 22, fontWeight: 900 }}>NÍVEL {lvl.level}</span>
                      <span className="rtm-mono" style={{ fontSize: 10, color: '#94A3B8' }}>{lvl.xpRequired} XP</span>
                    </div>
                    <div style={{ fontSize: 12, color: '#CBD5E1', marginBottom: 6 }}>
                      <strong>Free:</strong> {lvl.freeReward.label}
                    </div>
                    <button
                      type="button"
                      className="rtm-btn"
                      style={{ width: '100%', padding: '5px 8px', fontSize: 11, marginBottom: 10 }}
                      disabled={!unlocked || freeClaimed}
                      onClick={() => {
                        const r = claimSeasonReward(state, lvl.level, 'free');
                        if (!r) return;
                        commit(r.state, `Nível ${lvl.level} (Free) resgatado!`);
                        if (r.packResult) {
                          setWalkout(r.packResult);
                          setWalkoutStep(6);
                          setTab('packs');
                        }
                      }}
                    >
                      {freeClaimed ? '✓ Resgatado' : unlocked ? 'Resgatar Free' : 'Bloqueado'}
                    </button>

                    <div style={{ fontSize: 12, color: '#FBBF24', marginBottom: 6 }}>
                      <strong>Premium:</strong> {lvl.premiumReward.label}
                    </div>
                    <button
                      type="button"
                      className="rtm-btn rtm-btn-amber"
                      style={{ width: '100%', padding: '5px 8px', fontSize: 11 }}
                      disabled={!unlocked || !state.premiumPassUnlocked || premClaimed}
                      onClick={() => {
                        const r = claimSeasonReward(state, lvl.level, 'premium');
                        if (!r) return;
                        commit(r.state, `Nível ${lvl.level} (Premium) resgatado!`);
                        if (r.packResult) {
                          setWalkout(r.packResult);
                          setWalkoutStep(6);
                          setTab('packs');
                        }
                      }}
                    >
                      {premClaimed ? '✓ Resgatado' : state.premiumPassUnlocked ? (unlocked ? 'Resgatar Premium' : 'Falta XP') : 'Requer Premium'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Cosmetic Store */}
            <div className="rtm-panel" style={{ padding: 20 }}>
              <div className="rtm-display" style={{ fontSize: 24, fontWeight: 900, marginBottom: 12 }}>
                LOJA COSMÉTICA · ARENAS 3D, WALKOUT VFX, CAMISAS & STICKERS
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 14 }}>
                {COSMETIC_SHOP.map((item) => {
                  const owned = state.ownedCosmetics.includes(item.id);
                  const equipped =
                    item.arenaTheme === state.equippedArenaTheme ||
                    item.id === state.equippedWalkoutVfx ||
                    item.id === state.equippedJersey;
                  return (
                    <div key={item.id} className="rtm-panel-2" style={{ padding: 16, borderTop: `3px solid ${item.accent}` }}>
                      <div className="rtm-mono" style={{ fontSize: 10, color: item.accent, textTransform: 'uppercase' }}>
                        {item.category.replace('_', ' ')}
                      </div>
                      <div className="rtm-display" style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>{item.name}</div>
                      <p style={{ fontSize: 12, color: '#94A3B8', margin: '4px 0 12px' }}>{item.description}</p>
                      {owned ? (
                        <button
                          type="button"
                          className={equipped ? 'rtm-btn rtm-btn-lime' : 'rtm-btn'}
                          style={{ width: '100%' }}
                          onClick={() => commit(equipCosmetic(state, item.id), `${item.name} equipado!`)}
                        >
                          {equipped ? '✓ Equipado' : 'Equipar'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="rtm-btn rtm-btn-lime"
                          style={{ width: '100%' }}
                          disabled={state.coins < item.priceCoins}
                          onClick={() => {
                            const n = buyCosmetic(state, item.id);
                            if (n) commit(n, `${item.name} adquirido e equipado!`);
                          }}
                        >
                          Comprar por {item.priceCoins.toLocaleString('pt-BR')} Coins
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Stripe / PIX Checkout Preview Modal */}
      {checkoutModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(0,0,0,0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div className="rtm-panel" style={{ maxWidth: 460, width: '100%', padding: 24 }}>
            <div className="rtm-mono" style={{ fontSize: 11, color: '#C8FF2E' }}>CHECKOUT PRONTO PARA PIX / STRIPE</div>
            <div className="rtm-display" style={{ fontSize: 28, fontWeight: 900, marginTop: 4 }}>{checkoutModal.title}</div>
            <div className="rtm-mono" style={{ fontSize: 24, fontWeight: 900, color: '#FBBF24', margin: '10px 0' }}>
              R$ {checkoutModal.amountBrl.toFixed(2).replace('.', ',')}
            </div>
            <p style={{ fontSize: 13, color: '#94A3B8', marginBottom: 16 }}>
              Ambiente de demonstração: nenhuma cobrança real é efetuada. Você pode ativar o modo Preview abaixo para testar todas as recompensas Premium imediatamente.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="rtm-btn rtm-btn-lime"
                style={{ flex: 1 }}
                onClick={() => {
                  const next: UTState =
                    checkoutModal.sku === 'founder_pro_pass'
                      ? { ...state, premiumPassUnlocked: true, founderPassUnlocked: true, coins: state.coins + 10000 }
                      : { ...state, premiumPassUnlocked: true };
                  commit(next, 'Modo Preview ativado! Trilha Premium liberada.');
                  setCheckoutModal(null);
                }}
              >
                Ativar Preview Grátis
              </button>
              <button type="button" className="rtm-btn" onClick={() => setCheckoutModal(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
