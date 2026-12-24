import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { isDesktopLauncherMode } from './desktop/tauriBridge.ts'
import { getLocale, loadLocale } from './v3/i18n/core.ts'
import App from './App.tsx'
import Opened from './Opened.tsx'

const DesktopLauncherGate = lazy(() => import('./desktop/DesktopLauncherGate.tsx'))
const AdminCrmRoute = lazy(() => import('./desktop/AdminCrmRoute.tsx'))

const isAdminCrmRoute = /^\/admin(\/(receita|acessos|financeiro))?\/?$/.test(location.pathname)

const start = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Suspense fallback={null}>
        {isAdminCrmRoute ? <AdminCrmRoute /> : isDesktopLauncherMode() ? <DesktopLauncherGate /> : <App />}
        <Opened />
      </Suspense>
    </StrictMode>,
  )

// Sem rede para o idioma, o jogo abre em português: todo texto tem esse reserva.
loadLocale(getLocale()).then(start, start)
