// Quem empresta o corpo a um reforço veste a camisa do clube. Nos outros, a foto de quem chega fica inteira.
import { describe, expect, it } from "vitest";
import { playerPhoto } from "../data/playerPhotos";
import { REAL_CLUBS } from "../data/realTeams";
import { dressesUp, keepsOwnPhoto, shirtPhoto } from "./jersey";

/** Clube e dono do corpo, com a camisa conferida foto a foto em 25/12/2026. Mudou o corpo, olhe a foto antes de mudar aqui. */
const LENT: Record<string, string> = {
  mouz: "xertioN", furia: "FalleN", vitality: "ZywOo", spirit: "donk", aurora: "woxic", navi: "Aleksib", mongolz: "bLitz", g2: "huNter-", nemiga: "khaN",
  parivision: "zweih", b8: "npl", flyquest: "INS", m80: "s1n", virtuspro: "b1st", imperial: "VINI", gamerlegion: "Tauson", wildcard: "nEMANHA", "9z": "max",
  lynnvision: "Westmelon", bestia: "buda", pain: "biguzera", tyloo: "Mercury",
};

describe("a camisa do reforço", () => {
  it("só sai de um corpo que veste a do próprio clube", () => {
    const lenders = REAL_CLUBS.filter((c) => !keepsOwnPhoto("recém-chegado", c.id) && shirtPhoto(c.id)),
      owner = (c: (typeof lenders)[number]) => c.players.find((p) => playerPhoto(p.nick) === shirtPhoto(c.id))?.nick;
    expect(Object.fromEntries(lenders.map((c) => [c.id, owner(c)]))).toEqual(LENT);
  });

  it("no MIBR, quem chega fica com a própria foto, e quem sai de lá também", () => {
    const [mine] = REAL_CLUBS.find((c) => c.id === "mibr")!.players;
    expect([keepsOwnPhoto("ZywOo", "mibr"), keepsOwnPhoto(mine.nick, "furia"), keepsOwnPhoto("ZywOo", "furia")]).toEqual([true, true, false]);
  });

  it("veste quem chegou de outro clube, e só onde há corpo para emprestar", () => {
    const [home] = REAL_CLUBS.find((c) => c.id === "furia")!.players;
    expect([dressesUp("donk", "furia"), dressesUp("ZywOo", "spirit")]).toEqual([true, true]);
    // Em casa a foto já é a certa; no MIBR não há corpo com a camisa dele; nick criado não tem clube de origem.
    expect([dressesUp(home.nick, "furia"), dressesUp("donk", "mibr"), dressesUp("recém-chegado", "furia")]).toEqual([false, false, false]);
  });
});
