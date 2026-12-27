// Card da partida para postar: 1600×900, desenhado no navegador com os arquivos que o jogo já tem.
import { paintCrest } from "../data/crest";
import type { CrestClub } from "../data/crest";
import { framing, isEventPhoto } from "../data/playerPhotos";
import type { MatchStoryline } from "../engine/matchStory";

export interface CardData {
  tags: [string, string];
  /** Quem não tem arquivo entra com o escudo desenhado. Só vale arquivo do próprio site: de fora, o navegador proíbe salvar a imagem. */
  crests: readonly ((CrestClub & { logoUrl?: string }) | undefined)[];
  photo?: string;
  /** O retrato desenhado que está na tela, para quem não tem foto. */
  avatar?: SVGSVGElement | null;
  mapImage: string;
  mapColor: string;
  word: string;
  headline: string;
  where: string;
  mvp: string;
  mvpStats: string;
  story: MatchStoryline;
}

const [W, H] = [1600, 900];
const ACCENT = "#83bbff";

const read = (src: string) =>
  new Promise<HTMLImageElement | null>((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
/** Só arquivo do próprio site: de fora, o navegador proíbe salvar a imagem. */
export const loadPicture = async (src?: string) => (src?.startsWith("/") ? read(src) : null);

/** O retrato desenhado como arquivo. O escudo e a sigla do peito ficam de fora: dentro de uma imagem o navegador não busca arquivo nem a fonte do site. */
export const portraitFile = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    svg
      .replace(/<rect[^>]*><\/rect><image[^>]*><\/image>|<text[^>]*>[^<]*<\/text>/g, "")
      .replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="768"'),
  )}`;

export async function drawMatchCard(d: CardData): Promise<Blob> {
  const face = getComputedStyle(document.querySelector(".rtm") ?? document.body).getPropertyValue("--font-display").trim() || "sans-serif",
    font = (px: number, weight = 800) => `${weight} ${px}px ${face}`;
  const [picture, map, ...crests] = await Promise.all([d.photo, d.mapImage, ...d.crests.map((club) => club?.logoUrl)].map(loadPicture));
  const photo = picture ?? (d.avatar ? await read(portraitFile(d.avatar.outerHTML)) : null);
  await Promise.all([600, 800].map((weight) => document.fonts.load(font(80, weight), d.word + d.headline).catch(() => [])));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  const write = (text: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign = "left", weight = 800, fit = W) => {
    c.font = font(px, weight);
    const wide = c.measureText(text).width;
    if (wide > fit) c.font = font((px * fit) / wide, weight);
    c.textAlign = align;
    c.fillStyle = color;
    c.fillText(text, x, y);
  };
  c.fillStyle = "#0a0f16";
  c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(W * 0.56, H * 0.36, 40, W * 0.56, H * 0.36, W * 0.72);
  glow.addColorStop(0, d.mapColor);
  glow.addColorStop(1, "#0a0f1600");
  c.globalAlpha = 0.5;
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);
  // A palavra gigante, com a maquete do mapa e o craque na frente.
  c.globalAlpha = 0.3;
  c.font = font(400);
  const size = Math.min(520, (400 * (W - 80)) / c.measureText(d.word).width);
  write(d.word, W / 2, 30 + size * 0.78, size, "#e9f1fb", "center");
  c.globalAlpha = 0.5;
  if (map) c.drawImage(map, 900, 130, 760, (760 * map.height) / map.width);
  c.globalAlpha = 1;
  if (photo) {
    const layer = document.createElement("canvas");
    layer.width = 760;
    layer.height = 760;
    const l = layer.getContext("2d")!,
      keep = (fade: CanvasGradient, from = 0) => {
        fade.addColorStop(from, "#000");
        fade.addColorStop(1, "#0000");
        l.globalCompositeOperation = "destination-in";
        l.fillStyle = fade;
        l.fillRect(0, 0, 760, 760);
      };
    if (picture && d.photo && isEventPhoto(d.photo)) {
      // Foto de evento tem fundo: entra num círculo que esmaece, com o rosto no meio, como na tela.
      const [x, y, r] = [350, 330, 320],
        ratio = photo.width / photo.height,
        at = framing(d.photo, ratio),
        tall = Math.max(230 / at["--face"], 2 * r, (2 * r) / ratio),
        wide = tall * ratio,
        inside = (want: number, middle: number, size: number) => Math.min(middle - r, Math.max(middle + r - size, want));
      l.drawImage(photo, inside(x - at["--x"] * wide, x, wide), inside(y - 30 - at["--y"] * tall, y, tall), wide, tall);
      keep(l.createRadialGradient(x, y, 0, x, y, r), 0.62);
    } else {
      const k = Math.max(720 / photo.height, 640 / photo.width);
      l.drawImage(photo, 380 - (photo.width * k) / 2, 760 - photo.height * k, photo.width * k, photo.height * k);
      keep(l.createLinearGradient(0, 380, 0, 740));
      // Ombro largo não passa por baixo da sigla.
      keep(l.createLinearGradient(590, 0, 700, 0));
    }
    c.drawImage(layer, -20, 110);
  }
  const left = 680;
  const last = d.story.rounds[d.story.rounds.length - 1];
  crests.forEach((img, i) => {
    const x = i ? W - 60 - 110 : left,
      club = d.crests[i];
    if (!img) return club && paintCrest(c, club, x + 55, 296, 118);
    c.fillStyle = "#fff";
    c.fillRect(x, 300, 110, 110);
    const k = Math.min(92 / img.width, 92 / img.height);
    c.drawImage(img, x + 55 - (img.width * k) / 2, 355 - (img.height * k) / 2, img.width * k, img.height * k);
  });
  write(d.tags[0], left, 470, 54, "#fff", "left", 800, 220);
  write(d.tags[1], W - 60, 470, 54, "#fff", "right", 800, 220);
  write(`${last.scoreUser}–${last.scoreOpponent}`, (left + W - 60) / 2, 440, 200, "#fff", "center", 800, 460);
  write(d.headline, left, 580, 72, "#fff", "left", 800, W - 60 - left);
  write(d.where, left, 622, 30, "#d5dfeb", "left", 600, W - 60 - left);
  write(d.mvp, 60, 780, 88, "#fff", "left", 800, 560);
  write(d.mvpStats, 60, 826, 34, "#d5dfeb", "left", 600, 560);
  // Chance de vitória, round a round.
  const box = { x: left, y: 660, w: W - 60 - left, h: 140 };
  const at = (i: number, chance: number): [number, number] => [box.x + (box.w * i) / d.story.rounds.length, box.y + box.h * (1 - chance)];
  c.strokeStyle = "#ffffff40";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(box.x, box.y + box.h / 2);
  c.lineTo(box.x + box.w, box.y + box.h / 2);
  c.stroke();
  c.strokeStyle = ACCENT;
  c.lineWidth = 6;
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(...at(0, 0.5));
  for (const r of d.story.rounds) c.lineTo(...at(r.round, r.chance));
  c.stroke();
  c.fillStyle = "#fff";
  c.beginPath();
  c.arc(...at(d.story.turning.round, d.story.turning.chance), 11, 0, Math.PI * 2);
  c.fill();
  write("Road to Major", 60, 868, 30, "#fff");
  write("roadtomajor.com.br", W - 60, 868, 30, ACCENT, "right", 600);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("canvas vazio"))), "image/png"));
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
