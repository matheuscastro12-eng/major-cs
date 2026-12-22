/** Peças pequenas usadas por todas as telas da v2. */
import { useState, type ReactNode } from 'react';
import { TeamBadge } from '../components/ui';
import type { FMPlayer, FMTeam } from '../fm/types';
import { backupPhotoForNick } from '../data/media';
import { toneOf } from './labels';

export function TeamLogo({ team, size = 32 }: { team: Pick<FMTeam, 'tag' | 'colors' | 'logoUrl'>; size?: number }) {
  return <TeamBadge tag={team.tag} colors={team.colors} logoUrl={team.logoUrl} size={size} />;
}

/** Foto real quando existe; silhueta quando o jogador não tem foto ou ela não carrega. */
export function PlayerPhoto({ player, size = 44 }: { player: Pick<FMPlayer, 'nick' | 'photoUrl'>; size?: number | 'fill' }) {
  const [failed, setFailed] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<string | null>(null);
  // Parte das fotos do bo3.gg já saiu do ar: cai para a da Liquipedia antes da silhueta.
  const url = [player.photoUrl, backupPhotoForNick(player.nick, 240)].find((item) => item && !failed.includes(item));
  return (
    <span className="rtm-photo" style={size === 'fill' ? { width: '100%', aspectRatio: '1' } : { width: size, height: size }}>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="15" r="7.5" />
        <path d="M5 40c0-9 6.5-14.5 15-14.5S35 31 35 40z" />
      </svg>
      {url && <img key={url} src={url} alt="" loading="lazy" data-loaded={loaded === url} onLoad={() => setLoaded(url)} onError={() => setFailed((list) => [...list, url])} />}
    </span>
  );
}

export function Meter({ label, value, invert = false }: { label: string; value: number; invert?: boolean }) {
  const rounded = Math.round(value);
  return (
    <div className="rtm-meter" data-tone={toneOf(value, invert)}>
      <span>{label}</span>
      <b>{rounded}</b>
      <i role="meter" aria-label={label} aria-valuenow={rounded} aria-valuemin={0} aria-valuemax={100}>
        <u style={{ transform: `scaleX(${Math.max(0, Math.min(100, value)) / 100})` }} />
      </i>
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <div className="rtm-field" role="group" aria-label={label}>
      <span className="rtm-field-label">{label}</span>
      <div className="rtm-segmented">
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PanelHead({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="rtm-head">
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      {children && <div className="rtm-head-actions">{children}</div>}
    </div>
  );
}

export function TopBar({ onLogo, section, children }: { onLogo?: () => void; section?: string; children?: ReactNode }) {
  const brand = (
    <>
      <img src="/brand/rtm-v2-logo.jpg" alt="" width={40} height={40} />
      <strong>Road to Major <em>v2</em></strong>
      {section && <span>{section}</span>}
    </>
  );
  return (
    <header className="rtm-topbar">
      {onLogo
        ? <button type="button" className="rtm-brand" onClick={onLogo} aria-label="Voltar ao início">{brand}</button>
        : <div className="rtm-brand">{brand}</div>}
      <div className="rtm-topbar-side">{children}</div>
    </header>
  );
}
