// O card de compartilhar sai do navegador de quem joga: nada nele pode depender de um arquivo que uma imagem não abre.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { REAL_CLUBS } from "../data/realTeams";
import AcademyPortraitSvg from "./AcademyPortraitSvg";
import NoPhoto from "./NoPhoto";
import { portraitFile } from "./shareCard";

it("quem não tem foto leva para o card o retrato desenhado, sem nada que o navegador precise buscar", () => {
  for (const club of [undefined, ...REAL_CLUBS.slice(0, 12)]) {
    const drawn = renderToStaticMarkup(<AcademyPortraitSvg nick="tuiuiu" club={club} />);
    if (club) expect(drawn).toContain("</text>");
    if (club?.logoUrl) expect(drawn).toContain("<image");
    const file = portraitFile(drawn);
    expect(file.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    const svg = decodeURIComponent(file.slice(file.indexOf(",") + 1));
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="640" height="768" /);
    expect(svg).not.toMatch(/<image|<text|href=|var\(/);
    // Só o peito sai: o rosto, o cabelo, o headset e a camisa na cor do clube continuam.
    expect(svg.match(/<path/g)!.length).toBe(drawn.match(/<path/g)!.length);
    expect(svg.match(/<rect/g)!.length).toBe(3);
    if (club) expect(svg).toContain(club.primaryColor);
  }
});

it("pessoa de verdade sem foto vai para o card com a camisa do clube e sem rosto inventado", () => {
  const club = REAL_CLUBS.find((c) => c.id === "100thieves")!,
    svg = decodeURIComponent(portraitFile(renderToStaticMarkup(<NoPhoto nick="poiii" club={club} />)));
  expect(svg).toContain(club.primaryColor);
  expect(svg).toMatch(/viewBox="0 0 120 134"/);
  expect(svg).not.toMatch(/<image|<text|href=/);
  expect(renderToStaticMarkup(<NoPhoto nick="bjarkn" club={club} />)).toMatch(/viewBox="0 0 160 192"/);
});
