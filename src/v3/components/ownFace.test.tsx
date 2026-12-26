// Quem a pessoa criou no Solo tem um rosto só, em todo lugar: o que ela escolheu.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { playerPhoto } from "../data/playerPhotos";
import { REAL_CLUBS } from "../data/realTeams";
import { DEFAULT_APPEARANCE, FACE_COUNT, FACIAL_HAIRS, HAIR_COLORS, HAIR_STYLES, HEADSET_STYLES, SKIN_TONES, SOLO_COUNTRIES } from "../engine/solo/content";
import type { SoloAppearance } from "../engine/solo/types";
import AcademyPortraitSvg from "./AcademyPortraitSvg";
import { FACE_PRESETS } from "./academyFace";
import { FLAGS } from "./flags";
import { Face } from "./GotvHud";
import { OwnFace } from "./ownFace";
import type { Own } from "./ownFace";
import Portrait from "./PlayerJerseyPortrait";
import { Photo } from "./portal/bits";

const club = REAL_CLUBS[0],
  star = club.players.find((p) => playerPhoto(p.nick))!,
  look: SoloAppearance = { ...DEFAULT_APPEARANCE, face: 2, hairStyle: "COQUE", skinTone: "NEGRA" },
  own: Own = { id: "solo-player", nick: star.nick, look, club },
  html = (node: React.ReactNode, value: Own | null = own) => renderToStaticMarkup(<OwnFace value={value}>{node}</OwnFace>),
  SKIN = "#5d3a28",
  draw = (extra: Partial<SoloAppearance>, on?: typeof club) => renderToStaticMarkup(<AcademyPortraitSvg nick="x" club={on} look={{ ...look, ...extra }} />);

describe("o rosto de quem a pessoa criou", () => {
  it("nunca é a foto do profissional de mesmo nick, na tela, no placar e no portal", () => {
    const views = [
      <Portrait key="a" nick={star.nick} displayClubId={club.id} />,
      <Portrait key="b" nick={star.nick} playerId="solo-player" displayClubId="" ut />,
      <Face key="c" nick={star.nick} url={playerPhoto(star.nick)} onBad={() => {}} />,
      <Photo key="d" star={{ nick: star.nick } as never} clubId={club.id} clubs={REAL_CLUBS} />,
    ];
    for (const view of views) {
      expect(html(view)).toContain('class="drawn"');
      expect(html(view)).not.toContain("<img");
      // Nem o busto sem rosto, que é de profissional sem foto: aqui está a pele que a pessoa escolheu.
      expect(html(view)).toContain(SKIN);
      expect(html(view, null)).not.toContain(SKIN);
    }
  });

  it("o profissional de mesmo nick continua com a foto dele quando a tela sabe quem é quem", () => {
    expect(html(<Portrait nick={star.nick} playerId={star.id} displayClubId={club.id} originalClubId={club.id} />)).toContain("<img");
    expect(html(<Portrait nick={star.nick} displayClubId={club.id} originalClubId={club.id} />, null)).toContain("<img");
  });

  it("cada escolha muda o desenho, e quem não escolheu rosto continua com o do nick", () => {
    const all = [
      ...Array.from({ length: FACE_COUNT }, (_, face) => draw({ face })), ...SKIN_TONES.map((skinTone) => draw({ skinTone })), ...HAIR_STYLES.map((hairStyle) => draw({ hairStyle })),
      ...HAIR_COLORS.map((hairColor) => draw({ hairColor })), ...FACIAL_HAIRS.map((facialHair) => draw({ facialHair })), ...HEADSET_STYLES.map((headsetStyle) => draw({ headsetStyle })),
    ];
    // A base aparece uma vez em cada uma das seis listas.
    expect(new Set(all).size).toBe(all.length - 5);
    expect(FACE_PRESETS).toHaveLength(FACE_COUNT);
    expect(renderToStaticMarkup(<AcademyPortraitSvg nick="tuiuiu" look={DEFAULT_APPEARANCE} />)).toBe(renderToStaticMarkup(<AcademyPortraitSvg nick="tuiuiu" />));
  });

  it("sem clube ele veste moletom; com clube, a camisa dele", () => {
    expect(draw({})).not.toContain(club.primaryColor);
    expect(draw({}, club)).toContain(club.primaryColor);
  });

  it("todo país da criação tem bandeira desenhada", () => {
    expect(SOLO_COUNTRIES.filter((code) => !FLAGS[code])).toEqual([]);
    expect(Object.keys(FLAGS).filter((code) => !SOLO_COUNTRIES.includes(code))).toEqual([]);
  });
});
