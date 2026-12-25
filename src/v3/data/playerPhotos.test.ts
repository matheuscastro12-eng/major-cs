import { readdirSync } from "node:fs";
import { expect, it } from "vitest";
import focus from "./photoFocus.json" with { type: "json" };
import { framing } from "./playerPhotos.ts";

const POINTS: Record<string, number[]> = focus;
const files = readdirSync("public/players").filter((f) => f.endsWith(".webp"));
const keyOf = (file: string) => file.slice(0, -5).slice(0, 13);

it("toda foto de jogador diz onde está o rosto; entrou foto nova, rode scripts/photo-focus.swift", () => {
  expect(files.filter((f) => !POINTS[keyOf(f)])).toEqual([]);
  // Dois arquivos com o mesmo começo dividiriam o ponto de um só.
  expect(new Set(files.map(keyOf)).size).toBe(files.length);
  // Ponto de foto que saiu do jogo é peso morto no pacote.
  expect(Object.keys(POINTS).filter((k) => !files.some((f) => keyOf(f) === k))).toEqual([]);
});

it("o rosto fica dentro da foto, e a carta recebe fração, não porcentagem", () => {
  const outside = Object.entries(POINTS).filter(([, [x, y, face]]) => !(x > 0 && x < 100 && y > 0 && y < 100 && face >= 5 && face <= 90));
  expect(outside).toEqual([]);
  const [x, y, face] = POINTS[keyOf(files[0])];
  expect(framing(`/players/${files[0]}`, 1.5)).toEqual({ "--x": x / 100, "--y": y / 100, "--face": face / 100, "--ratio": 1.5 });
});
