// Em que idioma a pessoa quer ler a página do Stripe, do preferido ao menos preferido. Quem decide o que o Stripe fala é o
// servidor (stripeLocale, em server/payments.ts).

/** A escolha feita no jogo vem primeiro; sem ela, os idiomas do navegador. Tcheco e polonês o jogo não fala, e o Stripe sim. */
export function payLocales(): string[] {
  let chosen: string | null = null;
  try { chosen = localStorage.getItem('rtm-locale-v3'); } catch { /* sem storage: valem os do navegador */ }
  const browser = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
  return [...new Set([chosen, ...browser])].filter((l): l is string => !!l).slice(0, 8);
}
