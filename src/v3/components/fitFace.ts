// Encaixe do rosto de quem chegou no corpo de quem empresta a camisa, pela medida de cada foto (scripts/measure-portraits.py).
import fit from "../data/portraitFit.json" with { type: "json" };

type Point = [x: number, y: number];
type Face = { w: number; h: number; eyes: number; skin: number[]; long: boolean; jaw: Point[] };
const FACES: Record<string, string> = fit.faces,
  NECKS: Record<string, string> = fit.necks;
/** Mesma chave de photoFocus.json: o começo do nome do arquivo. */
const key = (url: string) => url.slice(9, -5).slice(0, 13);
const rgb = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
const pairs = (n: number[]): Point[] => n.flatMap((x, i) => (i % 2 ? [] : [[x, n[i + 1]!] as Point]));

function faceOf(url: string): Face | undefined {
  const row = FACES[key(url)]?.split(" ");
  if (!row) return undefined;
  const [w, h, eyes] = row.map(Number) as [number, number, number];
  return { w, h, eyes, skin: rgb(row[3]!), long: row[4] === "1", jaw: pairs(row.slice(5).map(Number)) };
}

/** Os dois recortes foram medidos: dá para montar. */
export const fits = (body: string, face: string) => !!NECKS[key(body)] && !!FACES[key(body)] && !!FACES[key(face)];

const at = (points: Point[]) => points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L");
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Pontos do queixo: 1 e 9 são os ângulos da mandíbula, 5 é a ponta. */
const LEFT = 1, CHIN = 5, RIGHT = 9;

/** Tudo em pixels da foto do corpo; o rosto entra pela transform. */
export function fitFace(bodyUrl: string, faceUrl: string) {
  const body = faceOf(bodyUrl)!,
    face = faceOf(faceUrl)!;
  const wide = (f: Face) => f.jaw[RIGHT]![0] - f.jaw[LEFT]![0],
    tall = (f: Face) => f.jaw[CHIN]![1] - f.eyes,
    middle = (f: Face) => (f.jaw[LEFT]![0] + f.jaw[RIGHT]![0] + f.jaw[CHIN]![0]) / 3;
  // A largura da mandíbula manda mais que a altura do rosto: é ela que encontra o pescoço.
  const scale = (wide(body) / wide(face)) ** 0.6 * (tall(body) / tall(face)) ** 0.4,
    x = middle(body) - middle(face) * scale,
    y = body.jaw[CHIN]![1] + tall(body) * 0.03 - face.jaw[CHIN]![1] * scale;
  const unit = tall(body),
    chin = body.jaw[CHIN]![1],
    // Folga sob o queixo: a barba e a sombra de quem chegou cobrem as de quem emprestou.
    jaw = face.jaw.slice(LEFT, RIGHT + 1).map(([px, py], i): Point => [px, py + tall(face) * 0.13 * Math.sin((Math.PI * i) / (RIGHT - LEFT))]),
    ear = (jaw[0]![1] + jaw.at(-1)![1]) / 2;
  const [neckTone, ...neck] = NECKS[key(bodyUrl)]!.split(" "),
    under = rgb(neckTone!);
  return {
    w: body.w,
    h: body.h,
    // Cabelo mais alto que a foto do corpo: o quadro cresce para cima.
    long: face.long,
    top: Math.min(0, y),
    transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale.toFixed(3)})`,
    face: { w: face.w, h: face.h, blur: tall(face) * 0.022, ear, chin: face.jaw[CHIN]![1], head: `M${-face.w} ${-face.h}H${2 * face.w}V${jaw.at(-1)![1]}L${at([...jaw].reverse())}L${-face.w} ${jaw[0]![1]}Z` },
    /** Para o cartão da partida: quanto ampliar para o rosto ter o tamanho das fotos ao lado, e onde está o queixo no quadro. */
    close: { zoom: (0.37 * (body.h - Math.min(0, y))) / unit, chin: (chin - Math.min(0, y)) / (body.h - Math.min(0, y)) },
    neck: `M${at(pairs(neck.map(Number)))}Z`,
    /** Do queixo para baixo o corpo aparece inteiro; acima, só o pescoço: cabelo e orelha de quem emprestou somem. */
    chin,
    fade: [chin - unit * 0.42, chin - unit * 0.08],
    blur: unit * 0.02,
    shade: `M${at(jaw.map(([px, py]): Point => [px * scale + x, py * scale + y + unit * 0.1]))}Z`,
    /** Sombra do queixo na cor da pele de quem chegou: cobre a barba de quem emprestou. */
    shadeColor: `rgb(${face.skin.map((v) => Math.round(v * 0.66)).join(" ")})`,
    /** Expoente por cor que leva a pele do pescoço ao tom do rosto, um pouco na sombra. Expoente, e não ganho, para a luz do pescoço não estourar. */
    tone: face.skin.map((v, i) => clamp(Math.log(clamp(v * 0.8, 12, 240) / 255) / Math.log(clamp(under[i]!, 12, 240) / 255), 0.5, 2)),
  };
}
