import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { isDesktopLauncherMode } from './desktop/tauriBridge.ts'
import App from './App.tsx'

const DesktopLauncherGate = lazy(() => import('./desktop/DesktopLauncherGate.tsx'))
const AdminCrmRoute = lazy(() => import('./desktop/AdminCrmRoute.tsx'))

const isAdminCrmRoute = /^\/admin(\/(receita|acessos|financeiro))?\/?$/.test(location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAdminCrmRoute ? (
      <Suspense fallback={null}>
        <AdminCrmRoute />
      </Suspense>
    ) : isDesktopLauncherMode() ? (
      <Suspense fallback={null}>
        <DesktopLauncherGate />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
