import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react'
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom'
import { AlertTriangle, ArchiveRestore, RefreshCw } from 'lucide-react'
import { AbilityDialogProvider } from '@/components/AbilityDetailDialog'
import { ItemDialogProvider } from '@/components/ItemDetailDialog'
import { LocationDialogProvider } from '@/components/LocationPeekDrawer'
import { MoveDialogProvider } from '@/components/MoveDetailDialog'
import { NatureDialogProvider } from '@/components/NatureMatrixDialog'
import { WikiDialogProvider } from '@/components/WikiPeekDrawer'
import { OPEN_BACKUP_DIALOG_EVENT, PokedexFrame } from '@/components/PokedexFrame'
import { usePokedexIndex } from '@/hooks/usePokedexData'
import { useTheme } from '@/hooks/useTheme'
import {
  getAndroidWindowInsets,
  minimizeAndroidApp,
  setAndroidSystemBars,
  subscribeAndroidAudioFocusLost,
  subscribeAndroidHardwareBack,
  subscribeAndroidPackUpdated,
  subscribeAndroidWindowInsets,
  type AndroidWindowInsets,
} from '@/lib/androidNative'
import { subscribeAndroidPrefs, syncAndroidGlassDomAttributes } from '@/lib/androidPrefs'
import { dispatchHardwareBack } from '@/lib/backHandler'
import { syncAndroidMediaPackVersion } from '@/lib/mediaCache'
import { isAndroidApp } from '@/lib/platform'
import type { SkinId } from '@/lib/skins'
import { stopAllAudio, stopSpeaking } from '@/lib/speech'
import { HomePage } from '@/pages/HomePage'
import { ComparePage } from '@/pages/ComparePage'

// 由 detail-builder 负责实现并默认导出 PokemonDetailPage
const PokemonDetailPage = lazy(() => import('@/pages/PokemonDetailPage'))
const QuizPage = lazy(() => import('@/pages/QuizPage'))
const MovesWorkshopPage = lazy(() => import('@/pages/MovesWorkshopPage'))
const BattleWorkshopPage = lazy(() => import('@/pages/BattleWorkshopPage'))
const AbilitiesPage = lazy(() => import('@/pages/AbilitiesPage'))
const CatchCalculatorPage = lazy(() => import('@/pages/CatchCalculatorPage'))
const ItemsPage = lazy(() => import('@/pages/ItemsPage'))
const WorldMapPage = lazy(() => import('@/pages/WorldMapPage'))
const WikiPage = lazy(() => import('@/pages/WikiPage'))
const CollectionHubPage = lazy(() => import('@/pages/CollectionHubPage'))
const BreedingWorkshopPage = lazy(() => import('@/pages/BreedingWorkshopPage'))
const EvolutionsPage = lazy(() => import('@/pages/EvolutionsPage'))
const AndroidToolsPage = lazy(() => import('@/pages/AndroidToolsPage'))
const AndroidSettingsPage = lazy(() => import('@/pages/AndroidSettingsPage'))

const SKIN_HEADER_HEX: Readonly<Record<SkinId, string>> = {
  'kanto-heritage': '#c01a28',
  'obsidian-night': '#1a2130',
  'premier-porcelain': '#e8edf4',
  'hisui-washi': '#18302f',
  'terastal-prism': '#13182a',
  'luxury-obsidian': '#1a1715',
}

function applyWindowInsetsToCss(insets: AndroidWindowInsets): void {
  if (typeof document === 'undefined' || !document.documentElement) return
  const style = document.documentElement.style
  const top = Math.max(0, Math.round(insets.top))
  const bottom = Math.max(0, Math.round(insets.bottom))
  const left = Math.max(0, Math.round(insets.left))
  const right = Math.max(0, Math.round(insets.right))
  const ime = insets.imeVisible ? Math.max(0, Math.round(insets.imeBottom)) : 0

  style.setProperty('--safe-area-top', top > 0 ? `${top}px` : 'env(safe-area-inset-top, 0px)')
  style.setProperty(
    '--safe-area-bottom',
    bottom > 0 ? `${bottom}px` : 'env(safe-area-inset-bottom, 0px)',
  )
  style.setProperty('--safe-area-left', left > 0 ? `${left}px` : 'env(safe-area-inset-left, 0px)')
  style.setProperty('--safe-area-right', right > 0 ? `${right}px` : 'env(safe-area-inset-right, 0px)')
  style.setProperty('--keyboard-inset', `${ime}px`)
}

function AndroidAppRuntime() {
  const android = isAndroidApp()
  const location = useLocation()
  const navigate = useNavigate()
  const navType = useNavigationType()
  const { skin } = useTheme()

  const locationRef = useRef(location)
  locationRef.current = location
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate

  // 维护应用内可安全回退的步数，避免历史栈空时 navigate(-1) 失效
  const historyDepthRef = useRef(0)
  const initializedRouteRef = useRef(false)

  useEffect(() => {
    if (!initializedRouteRef.current) {
      initializedRouteRef.current = true
      return
    }
    if (navType === 'PUSH') {
      historyDepthRef.current += 1
    } else if (navType === 'POP') {
      historyDepthRef.current = Math.max(0, historyDepthRef.current - 1)
    }
  }, [location.key, navType])

  // 1. DOM 属性门控（[data-android-app="true"] & [data-glass-mode="lightweight"|"hd"]）
  useEffect(() => {
    syncAndroidGlassDomAttributes()
    if (!android) return
    return subscribeAndroidPrefs(() => {
      syncAndroidGlassDomAttributes()
    })
  }, [android])

  // 2. 系统状态栏与导航栏配色随主题皮肤实时同步
  useEffect(() => {
    if (!android) return
    void setAndroidSystemBars({
      isDark: skin.polarity === 'dark',
      headerBgHex: SKIN_HEADER_HEX[skin.id] ?? skin.chassisDeepHex,
      navBgHex: skin.glassSurfaceHex,
    })
  }, [android, skin])

  // 3. 原生安全区 Insets、硬件返回栈、离线图包更新、音频焦点丢失监听
  useEffect(() => {
    if (!android) return

    let disposed = false
    void getAndroidWindowInsets().then((insets) => {
      if (!disposed) applyWindowInsetsToCss(insets)
    })

    const unsubInsets = subscribeAndroidWindowInsets((insets) => {
      applyWindowInsetsToCss(insets)
    })

    const unsubBack = subscribeAndroidHardwareBack(() => {
      if (dispatchHardwareBack()) return
      const cleanPath = locationRef.current.pathname.replace(/\/+$/, '') || '/'
      if (cleanPath !== '/') {
        if (historyDepthRef.current > 0) {
          navigateRef.current(-1)
        } else {
          navigateRef.current('/', { replace: true })
        }
        return
      }
      void minimizeAndroidApp()
    })

    const unsubPack = subscribeAndroidPackUpdated((evt) => {
      syncAndroidMediaPackVersion(evt.packVersion)
    })

    const unsubAudioFocus = subscribeAndroidAudioFocusLost((evt) => {
      if (evt?.reason === 'background') {
        stopAllAudio()
      } else {
        stopSpeaking()
      }
    })

    return () => {
      disposed = true
      unsubInsets()
      unsubBack()
      unsubPack()
      unsubAudioFocus()
    }
  }, [android])

  return null
}

function RouteFallback({ message }: { message: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-8 text-center">
      <div
        aria-hidden
        className="size-10 animate-spin rounded-full border-3 border-red-500/25 border-t-red-600"
      />
      <p className="text-sm text-[var(--dex-text-muted)]">{message}</p>
    </div>
  )
}

function CoreIndexGuard({
  loading,
  error,
  hasItems,
  onReload,
  children,
}: {
  loading: boolean
  error: string | null
  hasItems: boolean
  onReload: (force?: boolean) => Promise<void>
  children: ReactNode
}) {
  const location = useLocation()
  const cleanPath = location.pathname.replace(/\/+$/, '') || '/'

  // 允许在核心索引异常时仍可进入 /settings 执行备份导出或排查诊断
  if (cleanPath === '/settings' || cleanPath.startsWith('/settings/')) {
    return <>{children}</>
  }

  if (loading && !hasItems) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[58vh] flex-col items-center justify-center gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-6 py-14 text-center"
      >
        <div
          aria-hidden
          className="size-11 animate-spin rounded-full border-3 border-red-500/25 border-t-red-600"
        />
        <div className="flex flex-col gap-1">
          <h1 className="text-base font-bold text-[var(--dex-text)]">正在读取图鉴</h1>
          <p className="text-xs text-[var(--dex-text-muted)]">
            正在载入第 1～9 世代 1,025 只宝可梦离线索引资料，请稍候…
          </p>
        </div>
      </div>
    )
  }

  if (error && !hasItems) {
    return (
      <div
        role="alert"
        className="mx-auto flex min-h-[58vh] max-w-lg flex-col items-center justify-center gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-6 py-12 text-center"
      >
        <span
          aria-hidden
          className="grid size-14 place-items-center rounded-2xl bg-rose-500/14 text-rose-600 dark:bg-rose-400/20 dark:text-rose-300"
        >
          <AlertTriangle className="size-7" />
        </span>

        <div className="flex flex-col gap-1.5">
          <h1 className="text-lg font-extrabold text-[var(--dex-text)]">图鉴资料加载失败</h1>
          <p className="text-sm leading-relaxed text-[var(--dex-text-muted)]">
            未能成功读取内置离线图鉴核心索引数据，可先尝试重新加载。
          </p>
          <p className="rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-3 py-2 text-xs break-all text-[var(--dex-text-muted)]">
            {error}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => void onReload(true)}
            className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[var(--dex-accent)] px-5 text-sm font-bold text-[var(--dex-accent-contrast)] shadow-xs active:scale-[0.98]"
          >
            <RefreshCw className="size-4" />
            <span>重试加载图鉴</span>
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_BACKUP_DIALOG_EVENT))}
            className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-5 text-sm font-semibold text-[var(--dex-text)] active:scale-[0.98]"
          >
            <ArchiveRestore className="size-4" />
            <span>导出 / 恢复存档备份</span>
          </button>
        </div>

        <p className="rounded-2xl border border-amber-400/60 bg-amber-50/85 px-4 py-2.5 text-xs leading-relaxed text-amber-950 dark:border-amber-500/45 dark:bg-amber-950/40 dark:text-amber-200">
          提示：如需卸载或重新安装应用，重新安装前请先导出备份，以防本地收服进度、收藏与自建队伍丢失。
        </p>
      </div>
    )
  }

  return <>{children}</>
}

export function App() {
  const { items, meta, loading, error, reload } = usePokedexIndex()

  return (
    <BrowserRouter>
      <AndroidAppRuntime />
      <AbilityDialogProvider>
        <MoveDialogProvider>
          <NatureDialogProvider>
            <ItemDialogProvider>
              <LocationDialogProvider>
                <WikiDialogProvider>
                <PokedexFrame indexItems={items} isLoadingData={loading}>
                <CoreIndexGuard
                  loading={loading}
                  error={error}
                  hasItems={items.length > 0}
                  onReload={reload}
                >
                  <Routes>
                    <Route
                      path="/"
                      element={
                        <HomePage
                          items={items}
                          meta={meta}
                          loading={loading}
                          error={error}
                          onReload={reload}
                        />
                      }
                    />
                    <Route
                      path="/pokemon/:id"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入宝可梦详细档案…" />}>
                          <PokemonDetailPage />
                        </Suspense>
                      }
                    />
                    <Route path="/compare" element={<ComparePage items={items} />} />
                    <Route
                      path="/battle"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入对战工坊与相克引擎…" />}>
                          <BattleWorkshopPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/moves"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入招式工坊与反查引擎…" />}>
                          <MovesWorkshopPage items={items} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/abilities"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入全世代特性百科…" />}>
                          <AbilitiesPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/items"
                      element={
                        <Suspense
                          fallback={<RouteFallback message="正在载入道具、树果与全世代招式机百科…" />}
                        >
                          <ItemsPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/maps"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入地区地图与地点图鉴…" />}>
                          <WorldMapPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/maps/:locationId"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入地区地图与地点图鉴…" />}>
                          <WorldMapPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/wiki"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入知识百科与核心机制…" />}>
                          <WikiPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/wiki/:slug"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入知识百科与核心机制…" />}>
                          <WikiPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/evolutions"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入特殊进化总览与条件反查…" />}>
                          <EvolutionsPage items={items} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/breeding"
                      element={
                        <Suspense
                          fallback={
                            <RouteFallback message="正在载入培育、努力值与个体值工作台…" />
                          }
                        >
                          <BreedingWorkshopPage items={items} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/collection"
                      element={
                        <Suspense
                          fallback={
                            <RouteFallback message="正在载入地区图鉴、双版本限定与活体盒位中心…" />
                          }
                        >
                          <CollectionHubPage items={items} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/catch"
                      element={
                        <Suspense
                          fallback={<RouteFallback message="正在载入捕获率与精灵球模拟器…" />}
                        >
                          <CatchCalculatorPage items={items} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/quiz"
                      element={
                        <Suspense
                          fallback={<RouteFallback message="正在启动「我是谁？」小游戏中心…" />}
                        >
                          <QuizPage items={items} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/quiz/:mode"
                      element={
                        <Suspense
                          fallback={<RouteFallback message="正在启动「我是谁？」小游戏中心…" />}
                        >
                          <QuizPage items={items} />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/tools"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入全部工坊与百科工具…" />}>
                          <AndroidToolsPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/settings"
                      element={
                        <Suspense fallback={<RouteFallback message="正在载入应用设置与离线资源…" />}>
                          <AndroidSettingsPage />
                        </Suspense>
                      }
                    />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </CoreIndexGuard>
              </PokedexFrame>
                </WikiDialogProvider>
              </LocationDialogProvider>
            </ItemDialogProvider>
          </NatureDialogProvider>
        </MoveDialogProvider>
      </AbilityDialogProvider>
    </BrowserRouter>
  )
}

export default App
