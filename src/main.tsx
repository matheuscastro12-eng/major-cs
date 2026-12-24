import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { isDesktopLauncherMode } from './desktop/tauriBridge.ts'
import { openLocale } from './v3/i18n/core.ts'
import App from './App.tsx'
import Opened from './Opened.tsx'

const DesktopLauncherGate = lazy(() => import('./desktop/DesktopLauncherGate.tsx'))
const AdminCrmRoute = lazy(() => import('./desktop/AdminCrmRoute.tsx'))

const isAdminCrmRoute = /^\/admin(\/(receita|acessos|financeiro))?\/?$/.test(location.pathname)

const start = () =>
  createRoot(document.getElementById('root')!, {
    // Quebrou sem tela de pé: a abertura do index.html troca a espera por "tentar de novo".
    onUncaughtError: (error) => {
      reportError(error)
      dispatchEvent(new Event('rtm:fail'))
    },
  }).render(
    <StrictMode>
      <Suspense fallback={null}>
        {isAdminCrmRoute ? <AdminCrmRoute /> : isDesktopLauncherMode() ? <DesktopLauncherGate /> : <App />}
        <Opened />
      </Suspense>
    </StrictMode>,
  )

void openLocale().then(start)
