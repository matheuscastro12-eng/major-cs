// O clube no uniforme: a cor das faixas e o escudo costurado no braço e nas costas. É detalhe de perto: quem diz o lado é a roupa.
import * as THREE from 'three';
import { CREST, crestInitials } from '../../data/crest.ts';
import type { ClubInfo, Side } from '../../types.ts';
import { tryCanvas } from './textures.ts';
import type { CanvasSurface } from './textures.ts';

/** O que o uniforme precisa saber do clube. Sem `logoUrl`, vai o escudo desenhado, o mesmo do placar. */
export type ClubBadge = Pick<ClubInfo, 'tag' | 'primaryColor' | 'secondaryColor' | 'accentColor'> & { logoUrl?: string };
/** Os dois clubes da partida: o do usuário e o rival. Sem o clube, a faixa fica cinza e o remendo, liso. */
export interface MatchClubs { home: ClubBadge | null; rival: ClubBadge | null }

/** Lado do remendo em pixels: de perto ele tem uns 130 na tela. */
const PATCH = 128;
/** Costura na cor do clube em volta do escudo. */
const HEM = 7;
const PLAIN = 0x4b4e54;
/** Abaixo deste destaque a faixa some no pano de baixo. */
const READS = 0.16;

const luma = (c: THREE.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** Clareza e os dois eixos de cor, em escala parecida com a do olho. */
const eye = (c: THREE.Color): [number, number, number] => [
  Math.cbrt(luma(c)), (Math.cbrt(c.r) - Math.cbrt(c.g)) * 1.6, (Math.cbrt(c.g) - Math.cbrt(c.b)) * 0.9,
];
/** O quanto uma cor se destaca da outra. */
export function contrast(a: THREE.Color, b: THREE.Color): number {
  const [p, q] = [eye(a), eye(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
/** O quanto a faixa se lê no pano em que ela menos aparece. */
export const reads = (c: THREE.Color, cloths: readonly number[]): number => Math.min(...cloths.map((hex) => contrast(c, new THREE.Color(hex))));

/** Branco de pano: mais que isto a faixa acende no sol. */
const WHITE_CLOTH = 0.8;

/** A cor da tela tingida em pano: a viva fecha um pouco, e o cinza claro vai até o branco, senão some na camisa azul do CT. */
function dyed(hex: string): THREE.Color {
  const color = new THREE.Color(hex);
  const [grey, most] = [luma(color), Math.max(color.r, color.g, color.b, 1e-6)];
  const pure = 1 - Math.min(color.r, color.g, color.b) / most;
  const tone = grey > 0.4 && pure < 0.3 ? WHITE_CLOTH / grey : Math.min(1 - 0.14 * pure, WHITE_CLOTH / Math.max(grey, 0.1));
  return color.lerp(new THREE.Color(grey, grey, grey), 0.1).multiplyScalar(tone);
}

/**
 * A cor do clube que vai na braçadeira, no capacete e na alça: a principal. Se ela some em algum dos panos (preto no colete, areia
 * na camisa do TR), vai a outra cor do clube que mais aparece, e o branco se nenhuma servir.
 */
export function bandColor(club: ClubBadge, cloths: readonly number[]): THREE.Color {
  const first = dyed(club.primaryColor);
  if (reads(first, cloths) > READS) return first;
  const best = [club.secondaryColor, club.accentColor].map(dyed).reduce((a, b) => (reads(b, cloths) > reads(a, cloths) ? b : a));
  return reads(best, cloths) > READS ? best : dyed('#ffffff');
}

/** O escudo desenhado, com `h` pixels de altura e o meio em `x`. */
function drawCrest({ ctx }: CanvasSurface, club: ClubBadge, x: number, y: number, h: number): void {
  const fill = (path: string, color: string, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
  };
  ctx.save();
  ctx.translate(x - (h * 50) / 108, y);
  ctx.scale(h / 108, h / 108);
  fill(CREST.frame, CREST.ink);
  ctx.strokeStyle = '#b9bdc6';
  ctx.lineWidth = 5;
  ctx.stroke(new Path2D(CREST.frame));
  fill(CREST.field, club.primaryColor);
  fill(CREST.half, club.secondaryColor);
  fill(CREST.shine, '#fff', 0.24);
  fill(CREST.plate, CREST.board);
  const { text } = CREST;
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff';
  ctx.font = `${text.weight} ${text.size}px Inter, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(crestInitials(club.tag), text.x, text.y);
  fill(CREST.top, club.accentColor);
  ctx.restore();
}

/** Desenha o remendo. Escudo escuro ganha pano claro, e o claro, pano escuro: qualquer arquivo se lê. */
function sew(surface: CanvasSurface, club: ClubBadge, band: THREE.Color, logo: HTMLImageElement | null): void {
  const { ctx } = surface;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, PATCH, PATCH);
  const room = PATCH - HEM * 2 - 8;
  let light = false;
  if (logo) {
    const fit = Math.min(room / logo.naturalWidth, room / logo.naturalHeight);
    const [w, h] = [logo.naturalWidth * fit, logo.naturalHeight * fit];
    ctx.drawImage(logo, (PATCH - w) / 2, (PATCH - h) / 2, w, h);
    const { data } = ctx.getImageData(0, 0, PATCH, PATCH);
    let [sum, n] = [0, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) { sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++; }
    light = n > 0 && sum / n < 78;
  } else drawCrest(surface, club, PATCH / 2, HEM + 5, room - 2);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = light ? '#cfcabd' : '#16191e';
  ctx.fillRect(0, 0, PATCH, PATCH);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = `#${band.getHexString()}`;
  ctx.lineWidth = HEM;
  ctx.strokeRect(HEM / 2, HEM / 2, PATCH - HEM, PATCH - HEM);
}

/** A marca de um clube, pronta para os cinco dele: a cor da faixa e a imagem do remendo. */
export class ClubKit {
  readonly band: THREE.Color;
  readonly crest: THREE.Texture;
  private gone = false;

  constructor(club: ClubBadge | null, cloths: readonly number[] = []) {
    this.band = club ? bandColor(club, cloths) : new THREE.Color(PLAIN);
    const surface = club && tryCanvas(PATCH, PATCH);
    if (!club || !surface) {
      const [r, g, b] = this.band.clone().convertLinearToSRGB().toArray().map((x) => Math.round(x * 255));
      this.crest = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
      this.crest.colorSpace = THREE.SRGBColorSpace;
      this.crest.needsUpdate = true;
      return;
    }
    sew(surface, club, this.band, null);
    const crest = new THREE.CanvasTexture(surface.canvas);
    crest.colorSpace = THREE.SRGBColorSpace;
    crest.flipY = false;
    crest.anisotropy = 4;
    this.crest = crest;
    // Enquanto o arquivo não chega, ou se ele falhar, fica o escudo desenhado.
    if (club.logoUrl) {
      new THREE.ImageLoader().load(club.logoUrl, (logo) => {
        if (this.gone) return;
        sew(surface, club, this.band, logo);
        crest.needsUpdate = true;
      }, undefined, () => {});
    }
  }

  dispose(): void {
    this.gone = true;
    this.crest.dispose();
  }
}

interface ClubUniforms { uClub: { value: THREE.Color }; uCrest: { value: THREE.Texture } }

/** Os dois clubes em campo. O tecido de cada lado lê daqui a cor e o escudo de quem joga nele agora. */
export class ClubWear {
  private kits: [home: ClubKit, rival: ClubKit] = [new ClubKit(null), new ClubKit(null)];
  private clubs: MatchClubs | null = null;
  private names = ['', ''];
  readonly sides: Record<Side, ClubUniforms>;
  /** Os panos em que a faixa encosta, dos dois lados: no intervalo o clube troca de roupa e fica com a mesma cor. */
  private readonly cloths: readonly number[];

  constructor(cloths: readonly number[] = []) {
    this.cloths = cloths;
    const plain = (kit: ClubKit): ClubUniforms => ({ uClub: { value: kit.band }, uCrest: { value: kit.crest } });
    this.sides = { TR: plain(this.kits[0]), CT: plain(this.kits[1]) };
  }

  /** Chamado a cada quadro: no intervalo, e em lance gravado antes dele, os clubes estão no outro lado. */
  dress(clubs: MatchClubs | null, homeSide: Side): void {
    if (clubs !== this.clubs) {
      this.clubs = clubs;
      [clubs?.home ?? null, clubs?.rival ?? null].forEach((club, i) => {
        const name = club ? [club.tag, club.primaryColor, club.secondaryColor, club.accentColor, club.logoUrl].join() : '';
        if (name === this.names[i]) return;
        this.names[i] = name;
        this.kits[i].dispose();
        this.kits[i] = new ClubKit(club, this.cloths);
      });
    }
    const [home, rival] = this.kits;
    this.put(homeSide, home);
    this.put(homeSide === 'TR' ? 'CT' : 'TR', rival);
  }

  private put(side: Side, kit: ClubKit): void {
    this.sides[side].uClub.value = kit.band;
    this.sides[side].uCrest.value = kit.crest;
  }

  dispose(): void {
    for (const kit of this.kits) kit.dispose();
  }
}
