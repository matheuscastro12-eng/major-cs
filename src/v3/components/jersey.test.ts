// Quem empresta o corpo a um reforço veste a camisa do clube. Onde não há ninguém com ela, a foto de quem chega fica inteira.
import { describe, expect, it } from "vitest";
import { playerPhoto } from "../data/playerPhotos";
import { REAL_CLUBS } from "../data/realTeams";
import { dressesUp, shirtPhoto } from "./jersey";

const NO_SHIRT = ["sharks", "3dmax", "magic", "jijiehao"];

describe("a camisa do reforço", () => {
  it("existe em 101 clubes, e em todos os grandes que têm foto com ela", () => {
    const ready = REAL_CLUBS.filter((c) => shirtPhoto(c.id)).map((c) => c.id);
    expect(ready).toHaveLength(101);
    expect(ready).toEqual(expect.arrayContaining(["mibr", "faze", "falcons", "legacy", "liquid", "astralis", "heroic", "big", "furia", "vitality", "spirit", "navi", "mouz", "g2"]));
    expect(ready.filter((id) => NO_SHIRT.includes(id))).toEqual([]);
  });

  it("no MIBR sai do venomzera, na Falcons do m0NESY e na FaZe do jcobbb", () => {
    expect(["mibr", "falcons", "faze"].map((id) => shirtPhoto(id))).toEqual(["venomzera", "m0NESY", "jcobbb"].map((nick) => playerPhoto(nick)));
  });

  it("veste quem chega e quem sai de qualquer um desses clubes", () => {
    for (const [nick, to] of [["donk", "furia"], ["donk", "mibr"], ["m0NESY", "vitality"], ["frozen", "falcons"], ["s1mple", "faze"], ["nqz", "legacy"]]) expect(dressesUp(nick, to), `${nick} em ${to}`).toBe(true);
  });

  it("não mexe em quem está em casa, em quem vai para clube sem camisa nem em nick que não é de profissional", () => {
    expect([dressesUp("donk", "spirit"), dressesUp("donk", "sharks"), dressesUp("recém-chegado", "furia")]).toEqual([false, false, false]);
  });
});
