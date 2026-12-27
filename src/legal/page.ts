import { LEGAL_PATHS } from '../legal.ts'
import type { LegalKind } from '../legal.ts'

/** Na ordem dos links. O texto de cada uma está ao lado, em `<endereço>.html`: é o que a produção publica, palavra por palavra. */
const PAGES: Record<LegalKind, { link: string; title: string; description: string }> = {
  terms: { link: 'Termos', title: 'Termos de uso', description: 'Termos de uso do Road to Major.' },
  privacy: { link: 'Privacidade', title: 'Política de privacidade', description: 'Como o Road to Major trata seus dados.' },
  refund: { link: 'Reembolso', title: 'Política de reembolso', description: 'Política de reembolso do Road to Major.' },
}
export const LEGAL_KINDS = Object.keys(PAGES) as LegalKind[]
export const LEGAL_LINKS: Record<LegalKind, string> = { terms: PAGES.terms.link, privacy: PAGES.privacy.link, refund: PAGES.refund.link }

/** O tema escolhido no jogo, antes do primeiro quadro. */
export const LEGAL_SCRIPT = `try { if (JSON.parse(localStorage.getItem("rtm-v3-profile")).colorMode === "light") document.documentElement.dataset.colorMode = "light" } catch { /* sem perfil salvo: escuro */ }`

/** O preço que `accountPriceCents` (server/payments.ts) cobra, lido da mesma variável. */
const price = (env = '') => {
  const cents = Math.round(Number(env.replace(/^\uFEFF/, '').trim()))
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 }).format((cents >= 100 ? cents : 2000) / 100)
}

/** Página pronta, sem o jogo: quem só quer ler não baixa 2 MB, e ela abre com o jogo fora do ar. */
export const legalPage = (kind: LegalKind, text: string, { sheets, site, alpha, cents }: { sheets: string; site: string; alpha: boolean; cents?: string }) => `<!doctype html>
<html lang="pt-BR" class="rtm" data-color-mode="dark" style="--accent: #F2B441; --secondary: #1F8A5B">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/png" href="/favicon.png" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0B1017" />
    <title>${PAGES[kind].title} · Road to Major</title>${alpha ? '\n    <meta name="robots" content="noindex" />' : ''}
    <meta name="description" content="${PAGES[kind].description}" />
    <link rel="canonical" href="https://${site}${LEGAL_PATHS[kind]}" />
    <script>${LEGAL_SCRIPT}</script>
    ${sheets}
  </head>
  <body>
    <header>
      <a class="brand" href="/" aria-label="Road to Major"><span aria-hidden="true"></span>RTM</a>
      <a class="legalBack" href="/">Voltar</a>
    </header>
    <main class="legal">
      <nav aria-label="Informações legais">
        ${LEGAL_KINDS.map((k) => `<a href="${LEGAL_PATHS[k]}"${k === kind ? ' aria-current="page"' : ''}>${PAGES[k].link}</a>`).join('\n        ')}
      </nav>
      <article>
${text.trim().replace('{preço}', price(cents))}
      </article>
    </main>
  </body>
</html>
`
