// Na partida, quem trocou de clube aparece com a camisa de agora: cartão da câmera, laterais, tarja do lance e fim do round.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { playerPhoto } from "../data/playerPhotos";
import { Face } from "./GotvHud";
import { shirtPhoto } from "./jersey";

const face = (nick: string, movedTo?: string) => renderToStaticMarkup(<Face nick={nick} url={playerPhoto(nick)} movedTo={movedTo} onBad={() => {}} />);

describe("a foto na partida", () => {
  it("o donk na FURIA veste a camisa da FURIA, sem o escudo que explicava a foto antiga", () => {
    const html = face("donk", "furia");
    expect(html).toContain(`class="torso"`);
    expect(html).toContain(shirtPhoto("furia")!);
    expect(html).not.toContain(`class="crest"`);
  });

  it("em clube sem ninguém com a camisa, fica a foto dele com o escudo", () => {
    const html = face("donk", "sharks");
    expect(html).not.toContain("torso");
    expect(html).toContain(`class="crest"`);
  });

  it("quem não trocou de clube continua com a própria foto", () => {
    expect(face("donk")).not.toMatch(/torso|crest/);
  });
});
