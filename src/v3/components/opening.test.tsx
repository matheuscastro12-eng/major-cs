import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Landing from "./LandingPage";
import Portrait from "./PlayerJerseyPortrait";

const page = readFileSync("index.html", "utf8");

describe("abertura", () => {
  it("o index.html pede antes do tempo os mesmos rostos que a capa mostra", () => {
    const hero = renderToStaticMarkup(<Landing />).split('class="lowerThird"')[0],
      faces = [...hero.matchAll(/src="(\/players\/[^"]+)"/g)].map((m) => m[1]);
    expect(faces).toHaveLength(3);
    for (const face of faces) expect(page).toContain(`"${face}"`);
  });
  it("quem tem foto espera por ela com um busto neutro, e só quem não tem ganha o desenho", () => {
    const waiting = renderToStaticMarkup(<Portrait nick="FalleN" displayClubId="furia" />);
    expect(waiting).toContain("data-late");
    expect(waiting).toContain("/players/");
    const drawn = renderToStaticMarkup(<Portrait nick="Ninguém 1" displayClubId="furia" />);
    expect(drawn).not.toContain("data-late");
    expect(drawn).toContain("<svg");
  });
});
