import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BookOpen, LayoutGrid, Map as MapIcon, Settings } from 'lucide-react'
import { getAndroidWindowInsets, subscribeAndroidWindowInsets } from '@/lib/androidNative'
import { isAndroidApp } from '@/lib/platform'

type BottomTabId = 'home' | 'tools' | 'collection' | 'settings'

interface BottomTabDef {
  id: BottomTabId
  label: string
  to: string
  icon: typeof BookOpen
}

const BOTTOM_TABS: readonly BottomTabDef[] = [
  { id: 'home', label: '图鉴', to: '/', icon: BookOpen },
  { id: 'tools', label: '工具', to: '/tools', icon: LayoutGrid },
  { id: 'collection', label: '收集', to: '/collection', icon: MapIcon },
  { id: 'settings', label: '设置', to: '/settings', icon: Settings },
]

function resolveActiveTab(pathname: string): BottomTabId {
  const clean = pathname.replace(/\/+$/, '') || '/'
  if (clean === '/' || clean.startsWith('/pokemon/')) return 'home'
  if (clean === '/collection' || clean.startsWith('/collection/')) return 'collection'
  if (clean === '/settings' || clean.startsWith('/settings/')) return 'settings'
  return 'tools'
}

export function AndroidBottomNav() {
  const location = useLocation()
  const navigate = useNavigate()
  const [imeVisible, setImeVisible] = useState(false)

  useEffect(() => {
    if (!isAndroidApp()) return
    let active = true
    void getAndroidWindowInsets().then((insets) => {
      if (active) setImeVisible(Boolean(insets.imeVisible))
    })
    const unsubscribe = subscribeAndroidWindowInsets((insets) => {
      setImeVisible(Boolean(insets.imeVisible))
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  // P03 铁律：仅在安卓 App 环境下挂载底部导航栏，Web/macOS 绝不渲染
  if (!isAndroidApp()) return null
  // 软键盘弹出时自动收起底栏，避免遮挡输入区
  if (imeVisible) return null

  const activeTab = resolveActiveTab(location.pathname)

  return (
    <nav
      aria-label="底部主导航"
      className="dex-android-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-[var(--dex-border)] bg-[var(--dex-panel-bg)] shadow-[0_-4px_20px_rgba(15,23,42,0.08)]"
    >
      <div className="mx-auto grid max-w-2xl grid-cols-4">
        {BOTTOM_TABS.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                const cleanCurrent = location.pathname.replace(/\/+$/, '') || '/'
                if (cleanCurrent === tab.to) {
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                  return
                }
                navigate(tab.to)
              }}
              className={`relative flex min-h-14 min-w-12 cursor-pointer flex-col items-center justify-center gap-0.5 px-2 py-1.5 transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF] ${
                isActive
                  ? 'text-[var(--dex-accent-text)]'
                  : 'text-[var(--dex-text-muted)] active:text-[var(--dex-text)]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden
                  className="absolute top-0 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-full bg-[var(--dex-accent)]"
                />
              )}
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                  isActive ? 'bg-[var(--dex-accent-soft)]' : ''
                }`}
              >
                <Icon className={`size-5 ${isActive ? 'stroke-[2.25]' : 'stroke-[1.9]'}`} />
              </span>
              <span className={`text-[11px] leading-none ${isActive ? 'font-bold' : 'font-medium'}`}>
                {tab.label}
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}

export default AndroidBottomNav
