import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  applySkin,
  getDetailAmbientSnapshot,
  getSkinSnapshot,
  setDetailAmbientMode,
} from '@/lib/theme'
import './index.css'
import App from './App.tsx'

// 启动时同步 html[data-theme]、.dark、data-skin、skin-* 类名、--glass-surface 与详情页氛围偏好
applySkin(getSkinSnapshot())
setDetailAmbientMode(getDetailAmbientSnapshot())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
