// O link de indicação da pessoa e o que ele já rendeu. Quem faz a conta é o servidor (server/referrals.ts).
import { create } from "zustand";
import { AccountError, askAccount, getToken, useAccountStore } from "./account";
import { keepMine, readMine, SITE } from "./inviteLink";
import type { Mine } from "./inviteLink";
import { track } from "./track";

export const useInvite = create<{
  mine: Mine | null;
  /** null: ainda não se sabe. false: a indicação não está ligada neste endereço, e some da tela. */
  on: boolean | null;
}>(() => ({ mine: readMine(), on: null }));

/** Sem a migration, o servidor responde que a indicação está desligada. */
async function ask(body: Parameters<typeof askAccount>[0]): Promise<Record<string, unknown>> {
  const d = await askAccount(body);
  if (d.off) throw new AccountError("", 503, { off: true });
  return d;
}
const payer = () => {
  const { account } = useAccountStore.getState();
  return account?.paid && getToken() ? account.email : null;
};
function hold(mine: Mine | null) {
  keepMine(mine);
  useInvite.setState({ mine, ...(mine && { on: true }) });
}
const take = (d: Record<string, unknown>, email: string, secret?: string): Mine =>
  ({ code: String(d.code), email, ...(secret && { secret }), paid: Number(d.paid), extraSeasons: Number(d.extraSeasons), lifetime: !!d.lifetime, readyAt: typeof d.readyAt === "string" ? d.readyAt : null, gifts: d.gifts as Mine["gifts"] });

/** Pergunta ao servidor como está o link. Quem tem conta ganha o dela aqui; quem não tem, só com o link já criado. */
export async function refreshInvite(): Promise<void> {
  const email = payer(),
    { mine } = useInvite.getState();
  try {
    if (email) return hold(take(await ask({ action: "invite", token: getToken() }), email));
    if (mine?.secret) return hold(take(await ask({ action: "invite", code: mine.code, secret: mine.secret }), mine.email, mine.secret));
    // Link de uma conta que saiu deste aparelho: não é de quem está aqui agora.
    if (mine) hold(null);
    await ask({ action: "invite" });
    useInvite.setState({ on: true });
  } catch (e) {
    if (e instanceof AccountError && e.data.off) useInvite.setState({ on: false });
    // O dono apagou a conta, e o link foi junto.
    else if (e instanceof AccountError && e.data.lost) {
      hold(null);
      useInvite.setState({ on: true });
    }
    // Sem rede: vale o que já se sabia.
  }
}
/** Na abertura: só quem já tem link pergunta. */
export const wakeInvite = () => void (useInvite.getState().mine?.secret && refreshInvite());

export async function makeInvite(email: string, src: string): Promise<void> {
  const to = email.trim().toLowerCase(),
    d = await ask({ action: "invite", email: to });
  hold(take(d, to, String(d.secret)));
  track("invite_link", { src });
}
export async function giveAccount(friend: string): Promise<void> {
  const email = payer();
  if (!email) throw new AccountError("", 401);
  hold(take(await ask({ action: "inviteGift", token: getToken(), email: friend.trim().toLowerCase() }), email));
}

/** Temporadas que os amigos liberaram além da primeira, para quem não tem conta. Quem tem não passa por trava. */
export const useExtraSeasons = (): number => useInvite((s) => (s.mine?.secret ? s.mine.extraSeasons : 0));

/** Os cards que saem do jogo. É o mesmo nome do share_card: compartilhou de um lado, chegou do outro. Não é código de indicação. */
export type CardKind = "card-campeao" | "card-historia" | "card-partida";
/** O endereço do jogo nos textos que saem dele. Com o link da pessoa, quando ela tem um; sem ele, com o card que o levou. */
export const shareLink = (card?: CardKind): string => {
  const ref = useInvite.getState().mine?.code ?? card;
  return ref ? `${SITE}/?ref=${ref}` : SITE;
};
export const withLink = (text: string, card: CardKind): string => text.replace(SITE, shareLink(card));
