import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { isDesktopLauncherMode } from './desktop/tauriBridge.ts'
import App from './App.tsx'

const DesktopLauncherGate = lazy(() => import('./desktop/DesktopLauncherGate.tsx'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isDesktopLauncherMode() ? (
      <Suspense fallback={null}>
        <DesktopLauncherGate />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
