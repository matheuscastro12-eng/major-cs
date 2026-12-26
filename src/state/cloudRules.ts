// Quem fica quando o save do aparelho e o da conta não batem. Aqui só se decide: quem lê, grava e pergunta é o cloudSync.

/** De que história o save faz parte, e até onde ela foi. */
export interface Mark {
  /** A mesma do primeiro ao último dia da carreira. Começar outra troca. */
  story: string;
  /** Números que só crescem, do que pesa mais para o que pesa menos: temporada, semana, lançamentos. */
  reach: readonly number[];
}

export interface Version extends Mark {
  /** Marca do texto: dois saves iguais têm a mesma. */
  print: string;
}

/** A última versão que este aparelho e a conta tiveram em comum. */
export interface Base extends Version {
  /** Versão no servidor. */
  at: number;
  /** Marca da mesma versão depois de aberta e regravada pelo jogo, que completa campos de saves antigos. */
  opened?: string;
}

export type Move =
  /** Não há save em lugar nenhum. */
  | "none"
  | "same"
  /** O do aparelho sobe. */
  | "up"
  /** O da conta desce. */
  | "down"
  /** Os dois têm algo que o outro não tem: a pessoa escolhe. */
  | "ask"
  /** O save saiu deste aparelho e a conta continua com ele. Só volta se a pessoa pedir. */
  | "rest";

/** a vem depois de b na mesma história, ou no mesmo ponto dela. */
export function follows(a: Mark, b: Mark): boolean {
  if (a.story !== b.story) return false;
  for (let i = 0; i < Math.max(a.reach.length, b.reach.length); i++) {
    const step = (a.reach[i] ?? 0) - (b.reach[i] ?? 0);
    if (step) return step > 0;
  }
  return true;
}

/** Ninguém mexeu no save desde a última vez que ele e a conta estavam iguais. */
export const untouched = (here: Version, base: Base) => here.print === base.print || here.print === base.opened;

/**
 * here: o save deste aparelho. there: o da conta, com a versão dele no servidor. Só anda sozinho quem descende do que
 * vai substituir; em qualquer outra dúvida a resposta é "ask".
 */
export function decide(here: Version | null, base: Base | null, there: (Version & { at: number }) | null): Move {
  if (!there) return here ? "up" : "none";
  const still = base?.at === there.at;
  if (!here) return still ? "rest" : "down";
  if (here.print === there.print) return "same";
  if (!base) return "ask";
  if (still) return untouched(here, base) ? "same" : follows(here, base) ? "up" : "ask";
  return untouched(here, base) && follows(there, here) ? "down" : "ask";
}
