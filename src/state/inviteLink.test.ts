// O link do amigo no aparelho: vale 30 dias, o primeiro fica, e o próprio link não conta.
import { beforeEach, expect, it, vi } from "vitest";
import { invitedBy, keepMine, noteInvite, readMine } from "./inviteLink";
import { makeInvite, refreshInvite, shareLink, useInvite, withLink } from "./invite";
import type { Mine } from "./inviteLink";

const DAY = 86_400_000,
  mine = (code: string): Mine => ({ code, email: "eu@teste.com", paid: 0, extraSeasons: 0, lifetime: false, readyAt: null, gifts: { left: 0, given: 0, max: 5 } });
beforeEach(() => {
  const disk = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) });
});

it("guarda o primeiro link por 30 dias; depois disso, vale o próximo", async () => {
  vi.resetModules();
  const link = await import("./inviteLink"), now = 1_000 * DAY;
  link.noteInvite("?ref=a-bcd234&utm_source=x", now);
  link.noteInvite("?ref=a-zzz999", now + DAY);
  expect(link.invitedBy(now + 30 * DAY - 1)).toBe("a-bcd234");
  // Outra visita, com a memória da aba zerada.
  vi.resetModules();
  const later = await import("./inviteLink");
  expect(later.invitedBy(now + 30 * DAY)).toBeNull();
  later.noteInvite("?ref=a-zzz999", now + 31 * DAY);
  expect(later.invitedBy(now + 32 * DAY)).toBe("a-zzz999");
});

it("ignora os outros ?ref= do jogo e o link da própria pessoa", () => {
  keepMine(mine("a-eee222"));
  for (const q of ["", "?ref=x-post", "?ref=a-eee222", "?ref=A-EEE222", "?ref=a-toolong9", "?ref=a-0o1il2"]) noteInvite(q);
  expect(invitedBy()).toBeNull();
  localStorage.setItem("rtm-invite-mine-v1", '{"code":"javascript:1"}');
  expect(readMine()).toBeNull();
});

it("o endereço do jogo nos textos leva o link de quem tem um", () => {
  useInvite.setState({ mine: null });
  expect(withLink("Joga: roadtomajor.com.br")).toBe("Joga: roadtomajor.com.br");
  useInvite.setState({ mine: mine("a-eee222") });
  expect(shareLink()).toBe("roadtomajor.com.br/?ref=a-eee222");
  expect(withLink("Joga: roadtomajor.com.br")).toBe("Joga: roadtomajor.com.br/?ref=a-eee222");
  useInvite.setState({ mine: null });
});

it("servidor sem a migration: o convite some, e criar link não inventa um", async () => {
  vi.stubGlobal("fetch", async () => new Response('{"off":true}'));
  useInvite.setState({ mine: null, on: null });
  await refreshInvite();
  expect(useInvite.getState()).toEqual({ mine: null, on: false });
  await expect(makeInvite("eu@teste.com", "tela")).rejects.toThrow();
  expect(readMine()).toBeNull();
});
