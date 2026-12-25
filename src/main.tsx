import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { applyGlassTheme, getThemeSnapshot } from '@/lib/theme'
import './index.css'
import App from './App.tsx'

// 启动时同步 html[data-theme]、.dark 与 --glass-surface
applyGlassTheme(getThemeSnapshot())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
