import { describe, expect, it } from "vitest";
import { makeRng } from "../../../engine/rng";
import { decide, follows } from "../../../state/cloudRules";
import { print, SAVE_LIMIT, sizeOf, unwrap, wrap } from "../../../state/cloudWire";
import * as F from "../../engine/career/fmCareer";
import * as P from "../../engine/profile";
import * as S from "../../engine/solo/soloCareer";
import * as U from "../../engine/ut/utEngine";
import { isBlank, joinProfiles, noteOf } from "./profileJoin";
import { cardOf, markOf, openProfile, reopened } from "./slots";

const text = (v: unknown) => JSON.stringify(v);
const career = (club = "furia", matchSalt = "um") => F.createFmCareer(club, { matchSalt });
const player = (seed = 7) => S.createSoloCareer({ nick: "faísca", age: 17, city: "Recife", role: "ENTRY", archetype: "AGRO_ENTRY", seed });
const club = (seed = 7) => U.createUtState({ clubName: "Faísca", clubTag: "FSC", seed });
const pack = (u: U.UtState) => {
  const r = U.openUtPack({ ...u, utCoins: 900_000 }, "BRONZE");
  expect(r.ok).toBe(true);
  return r.state;
};
const forward = {
  manager: [career(), F.advanceCareerWeek(career())],
  solo: [player(), S.advanceSoloWeek(S.runSoloWeek(player(), ["DM_AIM", "ESTUDO_DEMO"]))],
  ut: [club(), pack(club())],
} as const;
const other = { manager: career("furia", "dois"), solo: player(21), ut: club(21) };

describe("de que história é o save", () => {
  it.each(["manager", "solo", "ut"] as const)("%s: a mesma carreira anda para a frente, e outra carreira é outra história", (slot) => {
    const [was, now] = forward[slot].map((s) => markOf(slot, text(s))!),
      else_ = markOf(slot, text(other[slot]))!;
    expect(now.story).toBe(was.story);
    expect([follows(now, was), follows(was, now)]).toEqual([true, false]);
    expect(else_.story).not.toBe(was.story);
    // Uma carreira nova no mesmo clube nunca passa por cima da antiga sem perguntar.
    const base = { ...was, print: "a", at: 1 };
    expect(decide({ ...else_, print: "b" }, base, { ...was, print: "a", at: 1 })).toBe("ask");
  });

  it("carreira antiga, sem sorteio próprio, ainda tem história", () => {
    const { matchSalt, ...old } = career();
    expect(matchSalt).toBe("um");
    expect(markOf("manager", text(old))?.story).toBe("antes:furia");
  });

  it("a quantidade de clubes não entra na conta", () => {
    const s = career(),
      fewer = { ...s, clubs: s.clubs.slice(0, 40) };
    expect(s.clubs.length).toBeGreaterThan(40);
    expect(markOf("manager", text(fewer))).toEqual(markOf("manager", text(s)));
  });

  it("save que este jogo não abre, ou não saberia gravar, não tem marca", () => {
    const s = career();
    for (const bad of ["", "{", "null", "[]", '{"version":2}']) for (const slot of ["profile", "manager", "solo", "ut"] as const) expect(markOf(slot, bad), `${slot} ${bad}`).toBeNull();
    expect(markOf("manager", text({ ...s, diary: { ...s.diary, version: 2 } }))).toBeNull();
    expect(openProfile(text({ ...P.createProfile(), version: 2, xp: 9_000 }))).toBeNull();
    expect(cardOf("manager", "{")).toBeNull();
  });

  it("abrir e gravar um save em dia não muda uma letra, e ele cabe na conta", () => {
    for (const slot of ["manager", "solo", "ut"] as const) {
      const now = text(forward[slot][1]);
      expect(reopened(slot, now) === now, slot).toBe(true);
      const sent = wrap({ device: "Chrome 143, Windows", when: 1 }, now),
        got = unwrap(sent);
      expect(got !== "newer" && got?.save === now, slot).toBe(true);
      expect(print(now)).toBe(print(reopened(slot, now)));
      // 551 KB na 1ª semana com 160 clubes × 2,6 (dez temporadas e uma partida longa aberta) = 1.433, e o servidor recusa acima de 2.000. Nascendo com 667, daria 1.733: passou daqui, enxugue o save, não suba o número.
      expect(sizeOf(sent), slot).toBeLessThan(SAVE_LIMIT / 3);
    }
  });

  it("o cartão traz o que a pessoa reconhece", () => {
    expect(cardOf("manager", text(career()))).toMatchObject({ name: "FURIA", crest: { id: "furia" }, season: 1, week: 1, day: 0, titles: 0 });
    expect(cardOf("solo", text(player()))).toMatchObject({ name: "faísca", season: 1, titles: 0 });
    expect(cardOf("ut", text(club()))).toMatchObject({ name: "Faísca", record: { wins: 0, losses: 0 }, cards: club().clubCards.length });
    expect(cardOf("profile", text(P.createProfile()))).toBeNull();
  });
});

describe("dois perfis da mesma pessoa", () => {
  const MODES = ["MANAGER", "SOLO", "UT_PVP", "UT_SQUAD_BATTLE"] as const;
  /** O relógio de quem joga só anda para a frente. */
  let clock = Date.UTC(2026, 11, 1);
  /** n partidas sorteadas, com título e façanha de vez em quando. */
  function play(p: P.UserProfile, n: number, rng: () => number, who: string) {
    for (let i = 0; i < n; i++)
      p = P.recordMatchToProfile(p, {
        id: `${who}-${p.stats.matchesPlayed}-${rng()}`,
        mode: MODES[Math.floor(rng() * 4)],
        won: rng() < 0.6,
        rating: 0.7 + rng() * 1.4,
        ace: rng() < 0.1,
        trophy: rng() < 0.1 ? "Copa" : undefined,
        playedAt: new Date((clock += 1 + rng() * 1e6)).toISOString(),
      });
    return p;
  }

  it("com a última versão em comum: soma o que cada aparelho andou, e nada se perde nem paga duas vezes", () => {
    const rng = makeRng(2026);
    for (let round = 0; round < 150; round++) {
      const [before, a, b] = [0, 0, 0].map(() => Math.floor(rng() * 9)),
        base = play(P.createProfile(), before, rng, "base"),
        here = play(base, a, rng, "pc"),
        there = play(base, b, rng, "celular"),
        both = joinProfiles(here, there, noteOf(base));
      expect(both.stats.matchesPlayed).toBe(before + a + b);
      expect(both.stats.wins).toBe(here.stats.wins + there.stats.wins - base.stats.wins);
      for (const m of MODES) expect(both.winsByMode[m]).toBe(here.winsByMode[m] + there.winsByMode[m] - base.winsByMode[m]);
      expect(Object.keys(both.achievements).sort()).toEqual([...new Set([here, there].flatMap((p) => Object.keys(p.achievements)))].sort());
      expect(new Set(both.trophies.map((x) => x.id))).toEqual(new Set([here, there].flatMap((p) => p.trophies.map((x) => x.id))));
      const twice = P.ACHIEVEMENTS.filter((x) => here.achievements[x.id] && there.achievements[x.id] && !base.achievements[x.id]).reduce((n, x) => n + x.xp, 0);
      expect(both.xp).toBe(here.xp + there.xp - base.xp - twice);
      expect(both.level).toBe(P.levelForXp(both.xp));
      // A ordem não importa para o que foi conquistado.
      expect(joinProfiles(there, here, noteOf(base))).toMatchObject({ xp: both.xp, stats: { matchesPlayed: both.stats.matchesPlayed } });
      // O resultado abre no jogo, e juntar de novo com quem já está dentro não infla nada.
      expect(openProfile(text(both))).toEqual(both);
      expect(joinProfiles(both, there, noteOf(there)).xp).toBe(both.xp);
    }
  });

  it("sem versão em comum: nenhum número diminui", () => {
    const rng = makeRng(7);
    for (let round = 0; round < 60; round++) {
      const here = play(P.createProfile(), Math.floor(rng() * 12), rng, "pc"),
        there = play(P.createProfile(), Math.floor(rng() * 12), rng, "celular"),
        both = joinProfiles(here, there);
      for (const p of [here, there]) {
        expect(both.xp).toBeGreaterThanOrEqual(p.xp);
        expect(both.stats.matchesPlayed).toBeGreaterThanOrEqual(p.stats.matchesPlayed);
        for (const id of Object.keys(p.achievements)) expect(both.achievements).toHaveProperty(id);
      }
      expect(joinProfiles(here, here)).toEqual(here);
    }
  });

  it("vale a preferência que mudou neste aparelho; sem mudança, a da conta", () => {
    const base = P.updateProfile(P.createProfile(), { nick: "faisca" }),
      here = P.updateProfile(base, { colorMode: "light" }),
      there = P.updateProfile(base, { nick: "raio", colorMode: "dark", favoriteClubId: "furia" });
    expect(joinProfiles(here, there, noteOf(base))).toMatchObject({ nick: "raio", colorMode: "light", favoriteClubId: "furia" });
    expect([isBlank(P.createProfile()), isBlank(base)]).toEqual([true, false]);
  });
});
