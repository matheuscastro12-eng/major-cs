/* eslint-disable react-refresh/only-export-components -- ponto de entrada: mudou aqui, a página recarrega */
import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { isDesktopLauncherMode } from './desktop/tauriBridge.ts'
import { noteTrouble, watchTrouble } from './v3/components/report/trouble.ts'
import { sendTrouble } from './v3/components/report/sendTrouble.ts'
import { openLocale } from './v3/i18n/core.ts'
import App from './App.tsx'
import { movedTo } from './oldAddress.ts'
import { showDraft5Address } from './portalAddress.ts'
import { setCheckoutVia } from './state/track.ts'
import Opened from './Opened.tsx'

const DesktopLauncherGate = lazy(() => import('./desktop/DesktopLauncherGate.tsx'))
const AdminCrmRoute = lazy(() => import('./desktop/AdminCrmRoute.tsx'))

// Antes de qualquer tela ler o endereço.
const moved = movedTo(location)
if (moved) history.replaceState(null, '', moved)
// O endereço some da barra: a tela de compra não teria como saber que a pessoa veio de /premium.
if (moved?.endsWith('#entrar/criar')) setCheckoutVia('premium')
// Link antigo do portal, com hltv no endereço, abre o mesmo lugar com draft5.
showDraft5Address()
addEventListener('hashchange', showDraft5Address)

const isAdminCrmRoute = /^\/admin(\/|$)/.test(location.pathname)

const start = () =>
  createRoot(document.getElementById('root')!, {
    // Quebrou sem tela de pé: a abertura do index.html troca a espera por "tentar de novo".
    onUncaughtError: (error) => {
      reportError(error)
      dispatchEvent(new Event('rtm:fail'))
    },
    // Alguma tela segurou o erro e mostrou o aviso dela: o relato ainda precisa dele.
    onCaughtError: (error) => {
      console.error(error)
      noteTrouble(error)
    },
  }).render(
    <StrictMode>
      <Suspense fallback={null}>
        {isAdminCrmRoute ? <AdminCrmRoute /> : isDesktopLauncherMode() ? <DesktopLauncherGate /> : <App />}
        <Opened />
      </Suspense>
    </StrictMode>,
  )

watchTrouble(sendTrouble)
void openLocale().then(start)
