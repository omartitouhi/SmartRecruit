import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './auth/AuthProvider'
import { ToastProvider } from './components/ui/ToastProvider'
import { currentLang } from './i18n/lang'
import { startLang } from './i18n/translate'
import { catchSharedOffer } from './lib/sharedOffer'
import { applyTheme } from './lib/theme'

applyTheme()
catchSharedOffer()
// FE-UI-01: a dictionary is only downloaded for its language; without it the interface stays in French.
const lang = currentLang()
if (lang !== 'fr') await startLang(lang).catch(() => undefined)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)

// FE-UI-03: installable, with an offline page. Not in development, where it would get in the way of reloads.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined))
}
