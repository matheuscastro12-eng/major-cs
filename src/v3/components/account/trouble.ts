// O que dizer quando a conta recusa um pedido. O servidor responde em português: aqui a recusa vira um texto do idioma da
// tela, o campo que precisa mudar e o próximo passo.
import { AccountError } from "../../../state/account";
import { tk } from "../../i18n";
import type { TranslationKey } from "../../i18n";

export type Doing =
  | "login"
  /** Entrar logo depois de trocar a senha pelo código. */
  | "back"
  | "buy"
  | "code"
  | "reset"
  | "password"
  | "nick"
  | "delete"
  | "export"
  | "support";
export type FieldName = "email" | "password" | "code" | "nick";
export type Way = "enter" | "buy" | "reset" | "code" | "support";
export interface Trouble {
  text: TranslationKey;
  field?: FieldName;
  /** Aonde a pessoa vai para resolver. */
  way?: Way;
  /** As outras saídas, depois da primeira. */
  also?: readonly Way[];
  /** A cobrança que o servidor já deixou pronta. */
  pay?: string;
}

const OFFLINE: Trouble = { text: tk("account.offline") },
  DOWN: Trouble = { text: tk("account.down") },
  /** O que cada resposta quer dizer em cada pedido. O que não está aqui é a conta fora do ar. */
  SAID: Record<Doing, Record<number, Trouble>> = {
    login: { 401: { text: tk("account.wrongLogin"), field: "password", way: "reset" }, 403: { text: tk("account.unpaid") } },
    // O código provou que o e-mail é da pessoa: se nem assim ela entra, falta pagar.
    back: { 401: { text: tk("account.unpaid"), way: "buy" }, 403: { text: tk("account.unpaid") } },
    buy: { 400: { text: tk("account.badEmail"), field: "email" }, 409: { text: tk("account.payingElsewhere"), field: "email", way: "code", also: ["support"] }, 500: { text: tk("account.payDown") }, 502: { text: tk("account.payDown") } },
    code: { 400: { text: tk("account.badEmail"), field: "email" }, 502: { text: tk("account.mailFailed") }, 503: { text: tk("account.noMail"), way: "support" } },
    reset: { 400: { text: tk("account.wrongCode"), field: "code" }, 401: { text: tk("account.wrongCode"), field: "code" }, 410: { text: tk("account.oldCode"), field: "code" }, 429: { text: tk("account.oldCode"), field: "code" } },
    password: { 401: { text: tk("account.ended"), way: "enter" }, 403: { text: tk("account.needsCode"), way: "reset" }, 409: { text: tk("account.hasPassword"), way: "enter" } },
    nick: { 400: { text: tk("account.badNick"), field: "nick" }, 401: { text: tk("account.ended"), way: "enter" }, 409: { text: tk("account.takenNick"), field: "nick" }, 429: { text: tk("account.nickLimit"), field: "nick" } },
    delete: { 401: { text: tk("account.ended"), way: "enter" }, 403: { text: tk("account.wrongPassword"), field: "password" } },
    export: { 401: { text: tk("account.ended"), way: "enter" } },
    support: { 401: { text: tk("account.ended"), way: "enter" } },
  };

export function troubleOf(doing: Doing, error: unknown): Trouble {
  if (!(error instanceof AccountError)) return DOWN;
  const { status, data } = error;
  if (!status) return OFFLINE;
  // Conta que existe e não está paga (cobrança devolvida, por exemplo): só ela recebe o link de pagamento pronto.
  if ((doing === "login" || doing === "back") && status === 403 && typeof data.url === "string") return { ...SAID.login[403], pay: data.url };
  if (doing === "buy" && data.login) return { text: tk("account.hasAccount"), field: "email", way: "enter", also: ["reset", "support"] };
  // E-mail já pago e sem conta: a conta nasce pelo código no e-mail (ou pelo suporte), nunca por um cadastro novo.
  if (doing === "buy" && data.reset) return { text: tk("account.hasAccount"), field: "email", way: "reset", also: ["support"] };
  // Criar a senha também recebe o nick.
  if (doing === "password" && data.field === "nick" && status in SAID.nick) return SAID.nick[status];
  return SAID[doing][status] ?? (status === 429 ? { text: tk("account.slowDown") } : DOWN);
}

const CONFLICTS = ["ja-tem-conta", "ja-pago", "pagamento-aberto"];
/** O motivo que vai para a medição. No 409, qual das recusas foi; o servidor de antes do campo reason ainda diz pelos outros. */
export function refusedWhy(error: unknown): string {
  if (!(error instanceof AccountError)) return "falha";
  const { status, data } = error;
  if (status !== 409) return `http ${status}`;
  if (typeof data.reason === "string" && CONFLICTS.includes(data.reason)) return data.reason;
  return data.login ? "ja-tem-conta" : data.reset ? "ja-pago" : "pagamento-aberto";
}

/** Onde a pessoa fala com quem cuida do jogo. */
export const SUPPORT = "https://x.com/castroomath";
export const EMAIL = /^\S+@\S+\.\S+$/;
export const PASSWORD_MIN = 6;
