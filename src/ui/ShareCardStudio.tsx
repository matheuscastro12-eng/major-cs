import { useEffect, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { exportShareCardData } from '../fm/careerStore';
import type { CareerState, ShareCardKind } from '../fm/types';

interface Props {
  career: CareerState;
}

const KINDS: { id: ShareCardKind; label: string; accent: string; badge: string }[] = [
  { id: 'breaking_news', label: 'HLTV Breaking News', accent: '#38BDF8', badge: 'HLTV // BREAKING NEWS' },
  { id: 'major_champion', label: 'Campeão / MVP Major', accent: '#FBBF24', badge: 'MAJOR CHAMPIONSHIP // MVP' },
  { id: 'locker_room_drama', label: 'Drama no Vestiário', accent: '#FF3B5C', badge: 'SOURCES SAY // LOCKER ROOM' },
  { id: 'weekly_challenge', label: 'Desafio Semanal (Seed)', accent: '#C8FF2E', badge: 'WEEKLY SEED CHALLENGE' },
];

export function ShareCardStudio({ career }: Props) {
  const [kind, setKind] = useState<ShareCardKind>('breaking_news');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const data = exportShareCardData(career, kind);
  const spec = KINDS.find((k) => k.id === kind) ?? KINDS[0]!;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1200;
    const H = 630;
    canvas.width = W;
    canvas.height = H;

    const draw = (logoImg?: HTMLImageElement) => {
      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#07090E');
      bg.addColorStop(0.6, '#0F172A');
      bg.addColorStop(1, '#1A140A');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Accent top bar & tactical grid lines
      ctx.fillStyle = spec.accent;
      ctx.fillRect(0, 0, W, 10);
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 60) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }

      // Badge
      ctx.fillStyle = spec.accent;
      ctx.font = '800 18px "JetBrains Mono", monospace';
      ctx.fillRect(64, 58, ctx.measureText(spec.badge).width + 32, 38);
      ctx.fillStyle = '#07090E';
      ctx.fillText(spec.badge, 80, 83);

      // Logo top-right
      if (logoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(W - 170, 48, 106, 106, 16);
        ctx.clip();
        ctx.drawImage(logoImg, W - 170, 48, 106, 106);
        ctx.restore();
      }

      // Main Headline
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 58px "Barlow Condensed", sans-serif';
      const words = data.headline.toUpperCase().split(' ');
      let line = '';
      let y = 180;
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (ctx.measureText(test).width > 920) {
          ctx.fillText(line, 64, y);
          line = w;
          y += 64;
        } else {
          line = test;
        }
      }
      if (line) ctx.fillText(line, 64, y);

      // Subhead
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '500 24px "Space Grotesk", sans-serif';
      ctx.fillText(data.subline.slice(0, 95), 64, y + 48);

      // Stats Strip
      const cardY = 415;
      data.stats.slice(0, 4).forEach((st, idx) => {
        const bx = 64 + idx * 272;
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(bx, cardY, 250, 118);
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.strokeRect(bx, cardY, 250, 118);
        ctx.fillStyle = '#94A3B8';
        ctx.font = '700 15px "JetBrains Mono", monospace';
        ctx.fillText(st.label.toUpperCase(), bx + 18, cardY + 36);
        ctx.fillStyle = spec.accent;
        ctx.font = '900 40px "Barlow Condensed", sans-serif';
        ctx.fillText(st.value, bx + 18, cardY + 90);
      });

      // Footer
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 16px "JetBrains Mono", monospace';
      ctx.fillText(`ROAD TO MAJOR v2 · SEED ${data.seedCode}`, 64, 585);
    };

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => draw(img);
    img.onerror = () => draw();
    img.src = '/brand/rtm-v2-logo.jpg';
  }, [data, spec]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `road-to-major-${kind}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const shareText = encodeURIComponent(`${data.shareText} ${data.hashtags.map((h) => `#${h}`).join(' ')}`);

  return (
    <div className="rtm-panel" style={{ padding: 20, display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <div className="rtm-display" style={{ fontSize: 28, fontWeight: 900 }}>
            ESTÚDIO DE CARDS VIRAIS · HLTV & X
          </div>
          <div style={{ fontSize: 13, color: '#94A3B8' }}>
            Gere capas em alta resolução (1200×630 PNG) prontas para postar no X, Instagram ou Discord em 1 clique.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="rtm-btn rtm-btn-lime" onClick={handleDownload}>
            <Download size={15} /> Baixar PNG
          </button>
          <a
            href={`https://x.com/intent/tweet?text=${shareText}`}
            target="_blank"
            rel="noreferrer"
            className="rtm-btn rtm-btn-cyan"
            style={{ textDecoration: 'none' }}
          >
            <Share2 size={15} /> Postar no X
          </a>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            className={kind === k.id ? 'rtm-btn rtm-btn-amber' : 'rtm-btn'}
            onClick={() => setKind(k.id)}
          >
            {k.label}
          </button>
        ))}
      </div>

      <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.14)' }}>
        <canvas ref={canvasRef} style={{ width: '100%', height: 'auto', display: 'block' }} />
      </div>
    </div>
  );
}
