import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import App from './App'
import { applyTheme, readTheme } from './lib/theme'
import { reloadForNewVersion } from './lib/staleBuild'

applyTheme(readTheme())

// Vite tells us when a file from an older build can't be loaded after a deploy.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewVersion()) event.preventDefault()
})

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
