import { expect, test } from "vitest";
import { CODE, roomCodeOf } from "./address";
import { pollDelay } from "./roomClient";
import { EN, PT } from "./roomText";

test("a pergunta repetida espaça sozinha: 5, 15 e 30 segundos", () => {
  expect([0, 59_999, 60_000, 299_999, 300_000, 9e9].map(pollDelay)).toEqual([5_000, 5_000, 15_000, 15_000, 30_000, 30_000]);
});

test("o endereço do convite abre a sala, com qualquer caixa", () => {
  const at = (href: string) => { const { pathname, search } = new URL(href, "https://roadtomajor.com.br"); return roomCodeOf({ pathname, search }); };
  expect(at("/online?sala=ABC234")).toBe("ABC234");
  expect(at("/online/?sala=abc234&utm_source=wa")).toBe("ABC234");
  expect(at("/online?sala=nova")).toBe("");
  expect(at("/online?sala=ABC10")).toBe("");
  expect(at("/online")).toBeNull();
  expect(at("/?sala=ABC234")).toBeNull();
  expect(CODE.test("ABC10O")).toBe(false);
});

test("os dois idiomas têm os mesmos textos", () => {
  const shape = (o: object): unknown => Object.entries(o).map(([k, v]) => [k, v && typeof v === "object" ? shape(v) : typeof v]);
  expect(shape(EN)).toEqual(shape(PT));
});
