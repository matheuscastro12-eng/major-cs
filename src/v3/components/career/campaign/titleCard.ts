// Card de campeão: 1600×900, no tema em que a pessoa joga. As cores saem das variáveis da tela; o destaque é o da sede do evento.
import { paintCrest } from "../../../data/crest";
import type { CrestClub } from "../../../data/crest";
import { loadPicture } from "../../shareCard";

export interface TitleCard {
  club: CrestClub & { name: string; logoUrl?: string };
  /** "Fui campeão", no idioma da tela. */
  word: string;
  event: string;
  /** Sede e temporada. */
  where: string;
  facts: readonly (readonly [label: string, value: string])[];
  arena: string;
  /** Só de quem ganhou. */
  trophy?: string;
  accent: string;
  link: string;
}

const [W, H, LEFT] = [1600, 900, 72];
/** A inclinação da marca: a mesma da barra do selo e da tela de entrar. */
const LEAN = Math.tan((22 * Math.PI) / 180);
/** Onde a foto começa, na altura y. */
const edge = (y: number) => 1040 - y * LEAN;

export async function drawTitleCard(d: TitleCard): Promise<Blob> {
  const css = getComputedStyle(document.querySelector(".rtm") ?? document.body),
    ink = (name: string, or: string) => css.getPropertyValue(name).trim() || or,
    [back, text, soft, face] = [ink("--bg", "#0b1017"), ink("--text", "#fff"), ink("--muted", "#a9b5c4"), ink("--font-display", "sans-serif")],
    font = (px: number, weight: number) => `${weight} ${px}px ${face}`;
  const [arena, trophy, crest] = await Promise.all([d.arena, d.trophy, d.club.logoUrl].map(loadPicture));
  await Promise.all([600, 700, 800].map((weight) => document.fonts.load(font(80, weight), d.word + d.event + d.club.name).catch(() => [])));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  /** A letra encolhe até caber antes da foto. */
  const write = (s: string, x: number, y: number, px: number, color: string, weight = 800, room = edge(y) - 56 - x) => {
    c.font = font(px, weight);
    const wide = c.measureText(s).width;
    if (wide > room) c.font = font((px * room) / wide, weight);
    c.fillStyle = color;
    c.fillText(s, x, y);
  };
  const slab = (from: number, to: number) => {
    c.beginPath();
    c.moveTo(edge(0) + from, 0);
    c.lineTo(Math.min(W, edge(0) + to), 0);
    c.lineTo(Math.min(W, edge(H) + to), H);
    c.lineTo(edge(H) + from, H);
    c.closePath();
  };
  c.fillStyle = back;
  c.fillRect(0, 0, W, H);

  c.save();
  slab(0, W * 2);
  c.clip();
  c.fillStyle = "#0b1017";
  c.fillRect(0, 0, W, H);
  if (arena) {
    const room = W - edge(H),
      k = Math.max(room / arena.width, H / arena.height);
    c.drawImage(arena, edge(H) + (room - arena.width * k) / 2, (H - arena.height * k) / 2, arena.width * k, arena.height * k);
  }
  c.fillStyle = "#0b101766";
  c.fillRect(0, 0, W, H);
  c.restore();
  slab(-26, -8);
  c.fillStyle = d.accent;
  c.fill();
  if (trophy) {
    const tall = 720;
    c.drawImage(trophy, 1225 - (trophy.width * tall) / trophy.height / 2, 96, (trophy.width * tall) / trophy.height, tall);
  }

  if (crest) {
    c.fillStyle = "#fff";
    c.fillRect(LEFT, 72, 128, 128);
    const k = Math.min(104 / crest.width, 104 / crest.height);
    c.drawImage(crest, LEFT + 64 - (crest.width * k) / 2, 136 - (crest.height * k) / 2, crest.width * k, crest.height * k);
  } else paintCrest(c, d.club, LEFT + 64, 68, 136);
  write(d.club.name, LEFT + 156, 156, 60, text, 700);
  write(d.word, LEFT - 4, 400, 178, text);
  write(d.event, LEFT, 480, 62, text, 700);
  write(d.where, LEFT, 528, 32, soft, 600);
  const step = 190;
  d.facts.forEach(([label, value], i) => {
    write(value, LEFT + i * step, 672, 72, text, 800, step - 24);
    write(label, LEFT + i * step, 710, 28, soft, 600, step - 24);
  });
  write("Road to Major", LEFT, 806, 36, text, 800);
  write(d.link, LEFT, 844, 30, soft, 600);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("canvas vazio"))), "image/png"));
}
