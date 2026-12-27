// O clube no uniforme: a cor das faixas e o escudo costurado no braço e nas costas. É detalhe de perto: quem diz o lado é a roupa.
import * as THREE from 'three';
import { paintCrest } from '../../data/crest.ts';
import type { ClubInfo, Side } from '../../types.ts';
import { tryCanvas } from './textures.ts';
import type { CanvasSurface } from './textures.ts';

/** O que o uniforme precisa saber do clube. Sem `logoUrl`, vai o escudo desenhado, o mesmo do placar. */
export type ClubBadge = Pick<ClubInfo, 'tag' | 'primaryColor' | 'secondaryColor' | 'accentColor' | 'crest'> & { id?: string; logoUrl?: string };
/** Os dois clubes da partida: o do usuário e o rival. Sem o clube, a faixa fica cinza e o remendo, liso. */
export interface MatchClubs { home: ClubBadge | null; rival: ClubBadge | null }

/** Lado do remendo em pixels: de perto ele tem uns 130 na tela, e o nick precisa do dobro para se ler. */
const PATCH = 256;
/** Costura na cor do clube em volta do escudo. */
const HEM = 14;
/** Altura da tarja do nick, embaixo do escudo. */
const NAME = 74;
/** Jogadores de um time. */
const FIVE = 5;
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

/** Desenha o remendo: o escudo e, embaixo, o nick de quem veste. Escudo escuro ganha pano claro, e o claro, pano escuro: qualquer arquivo se lê. */
function sew(surface: CanvasSurface, club: ClubBadge, band: THREE.Color, logo: HTMLImageElement | null, nick = ''): void {
  const { ctx } = surface;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, PATCH, PATCH);
  const room = PATCH - HEM * 2 - 16;
  const high = nick ? room - NAME + 8 : room;
  let ground = '#16191e';
  if (logo) {
    const fit = Math.min(room / logo.naturalWidth, high / logo.naturalHeight);
    const [w, h] = [logo.naturalWidth * fit, logo.naturalHeight * fit];
    const [left, top] = [(PATCH - w) / 2, HEM + 8 + (high - h) / 2];
    ctx.drawImage(logo, left, top, w, h);
    const { data } = ctx.getImageData(0, 0, PATCH, PATCH);
    let [sum, n] = [0, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) { sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++; }
    if (n > 0 && sum / n < 78) ground = '#cfcabd';
    // Arquivo com fundo próprio: o fundo dele segue até a costura, senão sobram duas tiras escuras.
    const corner = ((Math.round(top) + 3) * PATCH + Math.round(left) + 3) * 4;
    if (data[corner + 3] > 250) ground = `rgb(${data[corner]} ${data[corner + 1]} ${data[corner + 2]})`;
  } else paintCrest(ctx, club, PATCH / 2, HEM + 9, high - 4);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, PATCH, PATCH);
  ctx.globalCompositeOperation = 'source-over';
  if (nick) {
    // A tarja é da cor da costura, e a letra, a que se lê nela.
    ctx.fillStyle = `#${band.getHexString()}`;
    ctx.fillRect(0, PATCH - NAME, PATCH, NAME);
    ctx.fillStyle = luma(band) > 0.18 ? '#0b0e13' : '#ffffff';
    ctx.font = '800 56px "Barlow Condensed", "Roboto Condensed", "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(nick, PATCH / 2, PATCH - NAME / 2 - 5, PATCH - 24);
  }
  ctx.strokeStyle = `#${band.getHexString()}`;
  ctx.lineWidth = HEM;
  ctx.strokeRect(HEM / 2, HEM / 2, PATCH - HEM, PATCH - HEM);
}

/** A marca de um clube, pronta para os cinco dele: a cor da faixa e o remendo de cada um, com o nick. */
export class ClubKit {
  readonly band: THREE.Color;
  /** Um remendo por jogador, na ordem do time. */
  readonly crests: readonly THREE.Texture[];
  private gone = false;

  constructor(club: ClubBadge | null, cloths: readonly number[] = [], nicks: readonly string[] = []) {
    this.band = club ? bandColor(club, cloths) : new THREE.Color(PLAIN);
    const surfaces = club ? Array.from({ length: FIVE }, () => tryCanvas(PATCH, PATCH, true)).filter((s) => s !== null) : [];
    if (!club || surfaces.length < FIVE) {
      const [r, g, b] = this.band.clone().convertLinearToSRGB().toArray().map((x) => Math.round(x * 255));
      const plain = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
      plain.colorSpace = THREE.SRGBColorSpace;
      plain.needsUpdate = true;
      this.crests = Array.from({ length: FIVE }, () => plain);
      return;
    }
    const paint = (logo: HTMLImageElement | null) => surfaces.forEach((surface, i) => sew(surface, club, this.band, logo, nicks[i]));
    paint(null);
    this.crests = surfaces.map(({ canvas }) => {
      const crest = new THREE.CanvasTexture(canvas);
      crest.colorSpace = THREE.SRGBColorSpace;
      crest.flipY = false;
      crest.anisotropy = 4;
      return crest;
    });
    // Enquanto o arquivo não chega, ou se ele falhar, fica o escudo desenhado.
    if (club.logoUrl) {
      new THREE.ImageLoader().load(club.logoUrl, (logo) => {
        if (this.gone) return;
        paint(logo);
        for (const crest of this.crests) crest.needsUpdate = true;
      }, undefined, () => {});
    }
  }

  dispose(): void {
    this.gone = true;
    for (const crest of new Set(this.crests)) crest.dispose();
  }
}

/** O que o pano de um jogador lê. A cor é a mesma nos cinco; o remendo é de cada um. */
export interface ClubUniforms { uClub: { value: THREE.Color }; uCrest: { value: THREE.Texture } }

/** Os dois clubes em campo. O tecido de cada lado lê daqui a cor e o escudo de quem joga nele agora. */
export class ClubWear {
  private kits: [home: ClubKit, rival: ClubKit] = [new ClubKit(null), new ClubKit(null)];
  private clubs: MatchClubs | null = null;
  private names = ['', ''];
  private nicks: readonly string[] = [];
  readonly sides: Record<Side, readonly ClubUniforms[]>;
  /** Os panos em que a faixa encosta, dos dois lados: no intervalo o clube troca de roupa e fica com a mesma cor. */
  private readonly cloths: readonly number[];

  constructor(cloths: readonly number[] = []) {
    this.cloths = cloths;
    const plain = (kit: ClubKit): ClubUniforms[] => {
      const uClub = { value: kit.band };
      return kit.crests.map((value) => ({ uClub, uCrest: { value } }));
    };
    this.sides = { TR: plain(this.kits[0]), CT: plain(this.kits[1]) };
  }

  /** Chamado a cada quadro: no intervalo, e em lance gravado antes dele, os clubes estão no outro lado. `ten`: os da casa e os do rival. */
  dress(clubs: MatchClubs | null, homeSide: Side, ten: readonly { nick: string }[] = []): void {
    if (clubs !== this.clubs || ten.length !== this.nicks.length || ten.some((u, i) => u.nick !== this.nicks[i])) {
      this.clubs = clubs;
      this.nicks = ten.map((u) => u.nick);
      [clubs?.home ?? null, clubs?.rival ?? null].forEach((club, i) => {
        const nicks = this.nicks.slice(i * FIVE, (i + 1) * FIVE);
        const name = club ? [club.id, club.tag, club.primaryColor, club.secondaryColor, club.accentColor, club.logoUrl, club.crest && Object.values(club.crest).join('/'), ...nicks].join() : '';
        if (name === this.names[i]) return;
        this.names[i] = name;
        this.kits[i].dispose();
        this.kits[i] = new ClubKit(club, this.cloths, nicks);
      });
    }
    const [home, rival] = this.kits;
    this.put(homeSide, home);
    this.put(homeSide === 'TR' ? 'CT' : 'TR', rival);
  }

  private put(side: Side, kit: ClubKit): void {
    this.sides[side].forEach((worn, i) => {
      worn.uClub.value = kit.band;
      worn.uCrest.value = kit.crests[i];
    });
  }

  dispose(): void {
    for (const kit of this.kits) kit.dispose();
  }
}
