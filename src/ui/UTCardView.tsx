import { Flag } from '../components/ui';
import { PlayerPhoto } from './kit';
import { RARITY_LABELS, type UTCard } from '../fm/ultimateTeam';

interface Props {
  card: UTCard;
  compact?: boolean;
  selected?: boolean;
  slotLabel?: string;
  onClick?: () => void;
  actionLabel?: string;
  onAction?: () => void;
}

const RARITY_ACCENT: Record<UTCard['rarity'], string> = {
  bronze: '#CD8C52',
  silver: '#CBD5E1',
  gold: '#FACC15',
  live_form: '#38BDF8',
  hltv_top20: '#60A5FA',
  major_mvp: '#FF3B5C',
  era_icon: '#FBBF24',
};

export function UTCardView({ card, compact = false, selected = false, slotLabel, onClick, actionLabel, onAction }: Props) {
  const accent = RARITY_ACCENT[card.rarity];
  const displayOvr = card.ovr + card.liveBoost;

  return (
    <div
      onClick={onClick}
      className={`ut-card ut-card-${card.rarity}`}
      style={{
        minHeight: compact ? 205 : 265,
        cursor: onClick ? 'pointer' : 'default',
        outline: selected ? '2px solid #C8FF2E' : 'none',
        outlineOffset: 2,
      }}
    >
      {/* Top Row: OVR + Role + Team Logo */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span className="rtm-display rtm-mono" style={{ fontSize: compact ? 30 : 38, fontWeight: 900, lineHeight: 0.9, color: accent }}>
              {displayOvr}
            </span>
            {card.liveBoost > 0 && (
              <span className="rtm-mono" style={{ fontSize: 11, fontWeight: 800, color: '#C8FF2E' }}>
                +{card.liveBoost}
              </span>
            )}
          </div>
          <div className="rtm-mono" style={{ fontSize: 11, fontWeight: 800, color: '#E2E8F0', marginTop: 2 }}>
            {slotLabel ?? card.role}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4 }}>
            <Flag cc={card.country} />
            <span className="rtm-mono" style={{ fontSize: 10, color: '#94A3B8' }}>{card.region}</span>
          </div>
        </div>

        {/* Player Portrait + Team Logo */}
        <div style={{ position: 'relative', width: compact ? 64 : 84, height: compact ? 64 : 84, flexShrink: 0 }}>
          <PlayerPhoto player={card} size={compact ? 64 : 84} />
          <img
            src={card.teamLogo}
            alt={card.teamName}
            style={{
              position: 'absolute',
              right: -4,
              bottom: -4,
              width: 24,
              height: 24,
              objectFit: 'contain',
              background: '#090D14',
              borderRadius: 6,
              padding: 2,
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          />
        </div>
      </div>

      {/* Player Name & Rarity Tag */}
      <div style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <div className="rtm-display" style={{ fontSize: compact ? 18 : 22, fontWeight: 900, color: '#FFFFFF', lineHeight: 1.05, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {card.nick}
          </div>
          <span
            className="rtm-mono"
            style={{
              fontSize: 9,
              fontWeight: 800,
              color: '#07090E',
              background: accent,
              padding: '2px 5px',
              borderRadius: 4,
              textTransform: 'uppercase',
              flexShrink: 0,
            }}
          >
            {RARITY_LABELS[card.rarity]}
          </span>
        </div>
        <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {card.teamName} · {card.era}
        </div>
      </div>

      {/* 6-Stat Matrix */}
      <div
        className="rtm-mono"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '3px 8px',
          marginTop: 8,
          paddingTop: 8,
          borderTop: '1px solid rgba(255,255,255,0.12)',
          fontSize: compact ? 10 : 11,
        }}
      >
        <div><span style={{ color: '#94A3B8' }}>AIM</span> <strong style={{ color: '#F8FAFC' }}>{card.stats.aim}</strong></div>
        <div><span style={{ color: '#94A3B8' }}>IMP</span> <strong style={{ color: '#F8FAFC' }}>{card.stats.impact}</strong></div>
        <div><span style={{ color: '#94A3B8' }}>CLU</span> <strong style={{ color: '#F8FAFC' }}>{card.stats.clutch}</strong></div>
        <div><span style={{ color: '#94A3B8' }}>UTL</span> <strong style={{ color: '#F8FAFC' }}>{card.stats.utility}</strong></div>
        <div><span style={{ color: '#94A3B8' }}>AWP</span> <strong style={{ color: '#F8FAFC' }}>{card.stats.awp}</strong></div>
        <div><span style={{ color: '#94A3B8' }}>IGL</span> <strong style={{ color: '#F8FAFC' }}>{card.stats.igl}</strong></div>
      </div>

      {actionLabel && onAction && (
        <button
          type="button"
          className="rtm-btn rtm-btn-lime"
          style={{ marginTop: 8, padding: '5px 10px', fontSize: 11, width: '100%' }}
          onClick={(e) => {
            e.stopPropagation();
            onAction();
          }}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
