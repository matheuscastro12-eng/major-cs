// O post do X que o jogo pede para apoiar. O número mora em rtm_settings (key 'support_tweet_id'), para trocar sem deploy.
// Sem a tabela, sem a linha ou com outra coisa no lugar do número, o pedido não aparece.
type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Record<string, unknown>[]>;

export const tweetId = (v: unknown): string | null => /^\d{5,25}$/.exec(String(v ?? '').trim())?.[0] ?? null;

/** Só SELECT, e nunca lança. */
export async function readSupportTweet(sql: Sql): Promise<string | null> {
  try {
    return tweetId((await sql`SELECT value FROM rtm_settings WHERE key = 'support_tweet_id' LIMIT 1`)[0]?.value);
  } catch {
    return null;
  }
}
