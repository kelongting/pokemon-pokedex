import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AbilityDialogProvider } from '@/components/AbilityDetailDialog'
import { ItemDialogProvider } from '@/components/ItemDetailDialog'
import { MoveDialogProvider } from '@/components/MoveDetailDialog'
import { NatureDialogProvider } from '@/components/NatureMatrixDialog'
import { PokedexFrame } from '@/components/PokedexFrame'
import { usePokedexIndex } from '@/hooks/usePokedexData'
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
const CollectionHubPage = lazy(() => import('@/pages/CollectionHubPage'))
const BreedingWorkshopPage = lazy(() => import('@/pages/BreedingWorkshopPage'))
const EvolutionsPage = lazy(() => import('@/pages/EvolutionsPage'))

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

export function App() {
  const { items, meta, loading, error, reload } = usePokedexIndex()

  return (
    <BrowserRouter>
      <AbilityDialogProvider>
        <MoveDialogProvider>
          <NatureDialogProvider>
            <ItemDialogProvider>
              <PokedexFrame indexItems={items} isLoadingData={loading}>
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
                        fallback={<RouteFallback message="正在载入培育、努力值与个体值工作台…" />}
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
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </PokedexFrame>
            </ItemDialogProvider>
          </NatureDialogProvider>
        </MoveDialogProvider>
      </AbilityDialogProvider>
    </BrowserRouter>
  )
}

export default App
