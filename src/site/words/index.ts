// Os idiomas das páginas do site, e o que elas pegam dos textos do jogo.
import { en } from './en.ts'
import { es } from './es.ts'
import { pt } from './pt.ts'
import type { Words } from './pt.ts'

export type { Words } from './pt.ts'
export const LANGS: Words[] = [pt, en, es]

const keys = new Map(Object.entries(pt.catalog).map(([key, text]) => [text, key]))
/** O mesmo texto do jogo, no idioma da página. Nome próprio não tem tradução e fica como está. */
export function said(w: Words, text: string): string {
  const key = keys.get(text)
  if (key) return w.catalog[key]
  const goal = /^Atingir o top (\d+) do VRS$/.exec(text)
  if (goal) return w.boardTop(goal[1])
  // "Corte do VRS • Major Austin": o começo tem tradução, e o nome do evento não.
  const [head, event] = text.split(' • '), cal = event && keys.get(`${head} • {a}`)
  return cal ? w.catalog[cal].replace('{a}', event) : text
}
export const countryIn = (w: Words, code: string) => new Intl.DisplayNames([w.lang], { type: 'region' }).of(code) ?? code
