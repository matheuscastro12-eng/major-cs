/* eslint-disable react-refresh/only-export-components -- ponto de entrada: mudou aqui, a página recarrega */
import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { isDesktopLauncherMode } from './desktop/tauriBridge.ts'
import { noteTrouble, watchTrouble } from './v3/components/report/trouble.ts'
import { openLocale } from './v3/i18n/core.ts'
import App from './App.tsx'
import { roomCodeOf } from './v3/components/room/address.ts'
import { movedTo } from './oldAddress.ts'
import Opened from './Opened.tsx'

const DesktopLauncherGate = lazy(() => import('./desktop/DesktopLauncherGate.tsx'))
const RoomRoute = lazy(() => import('./v3/components/room/RoomRoute.tsx'))
const AdminCrmRoute = lazy(() => import('./desktop/AdminCrmRoute.tsx'))

// Antes de qualquer tela ler o endereço.
const moved = movedTo(location)
if (moved) history.replaceState(null, '', moved)

const isAdminCrmRoute = /^\/admin(\/|$)/.test(location.pathname)
const isRoom = roomCodeOf(location) !== null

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
        {isAdminCrmRoute ? <AdminCrmRoute /> : isRoom ? <RoomRoute /> : isDesktopLauncherMode() ? <DesktopLauncherGate /> : <App />}
        <Opened />
      </Suspense>
    </StrictMode>,
  )

watchTrouble()
void openLocale().then(start)
