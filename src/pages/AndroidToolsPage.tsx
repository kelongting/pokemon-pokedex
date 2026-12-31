import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Backpack,
  BookMarked,
  Box,
  Calculator,
  ChevronRight,
  Compass,
  Crosshair,
  Crown,
  Disc3,
  Egg,
  Gamepad2,
  GitBranch,
  GitCompareArrows,
  Grid3x3,
  Layers,
  Map as MapIcon,
  Search,
  Shield,
  Sparkles,
  Swords,
  Target,
  Trophy,
  X,
} from 'lucide-react'
import { useNatureDialog } from '@/components/NatureMatrixDialog'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import { getSharedDraftMoveCount, MOVES_DRAFT_UPDATED_EVENT } from '@/lib/encyclopediaBridge'
import { normalizeZhKey } from '@/lib/dataLoader'
import { matchPinyinScore } from '@/lib/pinyinMatch'
import { isAndroidApp } from '@/lib/platform'

interface ToolCardItem {
  id: string
  title: string
  subtitle: string
  icon: ReactNode
  tintClass: string
  to?: string
  action?: 'nature-matrix'
  badge?: string
  keywords: readonly string[]
}

interface ToolSection {
  id: string
  title: string
  caption: string
  items: readonly ToolCardItem[]
}

export function AndroidToolsPage() {
  const isAndroid = isAndroidApp()
  const navigate = useNavigate()
  const { openNatureMatrix } = useNatureDialog()
  const { compareIds } = useTrainerProgress()
  const [query, setQuery] = useState('')
  const [draftMoveCount, setDraftMoveCount] = useState<number>(() => getSharedDraftMoveCount())

  useEffect(() => {
    const sync = () => setDraftMoveCount(getSharedDraftMoveCount())
    sync()
    window.addEventListener(MOVES_DRAFT_UPDATED_EVENT, sync)
    return () => window.removeEventListener(MOVES_DRAFT_UPDATED_EVENT, sync)
  }, [])

  const sections = useMemo<readonly ToolSection[]>(
    () => [
      {
        id: 'battle',
        title: '对战与配队工坊',
        caption: '克制推算、头目攻坚、打击面联防与 6 人冠军配队',
        items: [
          {
            id: 'battle-counter',
            title: '属性克制打手',
            subtitle: '按目标精灵与太晶属性推算最优打手',
            to: '/battle?tab=counter',
            icon: <Shield className="size-5" />,
            tintClass: 'bg-indigo-500/14 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200',
            keywords: ['对战', '克制', '打手', '太晶', '相克', 'counter'],
          },
          {
            id: 'battle-boss',
            title: 'Boss 攻坚指南',
            subtitle: '馆主、四天王、冠军与 7 星太晶坑',
            to: '/battle?tab=boss',
            icon: <Trophy className="size-5" />,
            tintClass: 'bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200',
            keywords: ['boss', '头目', '馆主', '道馆', '冠军', '太晶坑', '攻坚'],
          },
          {
            id: 'battle-coverage',
            title: '打击面与联防体检',
            subtitle: '排查招式盲点与 18 属性覆盖率',
            to: '/battle?tab=coverage',
            icon: <Crosshair className="size-5" />,
            tintClass: 'bg-cyan-500/14 text-cyan-700 dark:bg-cyan-400/20 dark:text-cyan-200',
            keywords: ['打击面', '盲点', '联防', '体检', 'coverage'],
          },
          {
            id: 'battle-team',
            title: '冠军配队工作台',
            subtitle: '6 人组队联防、模板套用与 Showdown',
            to: '/battle?tab=team',
            icon: <Crown className="size-5" />,
            tintClass: 'bg-rose-500/14 text-rose-700 dark:bg-rose-400/20 dark:text-rose-200',
            keywords: ['配队', '队伍', '组队', '联防', '模板', 'showdown', 'team'],
          },
          {
            id: 'compare',
            title: '双精灵并排对比',
            subtitle: '跨形态种族值、抗性与特性同屏对照',
            to: '/compare',
            badge: compareIds.length > 0 ? `${compareIds.length}/2` : undefined,
            icon: <GitCompareArrows className="size-5" />,
            tintClass: 'bg-sky-500/14 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200',
            keywords: ['对比', '双精灵', 'pk', 'compare', 'vs'],
          },
        ],
      },
      {
        id: 'moves-encyclopedia',
        title: '招式、特性与百科词典',
        caption: '地区地图、全世代招式、多技能反查、特性、道具与进化',
        items: [
          {
            id: 'maps',
            title: '地区地图',
            subtitle: '城镇地图定位、道路漫步与野生/道具反查',
            to: '/maps',
            badge: '14 地区',
            icon: <Compass className="size-5" />,
            tintClass: 'bg-teal-500/14 text-teal-700 dark:bg-teal-400/20 dark:text-teal-200',
            keywords: ['地图', '地区地图', '世界地图', '城镇地图', '地点', '道路', '城镇', '野外', 'map', 'atlas'],
          },
          {
            id: 'moves',
            title: '招式百科',
            subtitle: '935 招式、别名、威力与联动特性',
            to: '/moves',
            icon: <Swords className="size-5" />,
            tintClass: 'bg-orange-500/14 text-orange-700 dark:bg-orange-400/20 dark:text-orange-200',
            keywords: ['招式', '技能', '招式百科', 'moves'],
          },
          {
            id: 'moves-combo',
            title: '多招式组合反查',
            subtitle: '多技能交集筛选、抓宠工具人与蛋亲本',
            to: '/moves?tab=combo',
            badge: draftMoveCount > 0 ? `已选 ${draftMoveCount}` : undefined,
            icon: <Layers className="size-5" />,
            tintClass: 'bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200',
            keywords: ['多招式', '反查', '组合', '蛋亲本', '抓宠', 'combo'],
          },
          {
            id: 'abilities',
            title: '全世代特性百科',
            subtitle: '318 项特性效果、代表持有者与历代变更',
            to: '/abilities',
            badge: '318 项',
            icon: <Sparkles className="size-5" />,
            tintClass: 'bg-sky-500/14 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200',
            keywords: ['特性', '特性百科', '隐藏特性', 'abilities'],
          },
          {
            id: 'wiki',
            title: '机制知识百科',
            subtitle: '44 条核心机制速查：梦特、优先度、STAB 与培育遗传',
            to: '/wiki',
            badge: '44 词条',
            icon: <BookMarked className="size-5" />,
            tintClass: 'bg-indigo-500/14 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200',
            keywords: [
              '百科',
              '知识百科',
              '机制知识百科',
              '机制',
              '术语',
              '梦特',
              '隐藏特性',
              '优先度',
              'stab',
              '属性一致加成',
              '能力变化',
              '努力值',
              '个体值',
              'wiki',
              'glossary',
            ],
          },
          {
            id: 'items',
            title: '道具与树果百科',
            subtitle: '771 件道具树果、对战护符与获取途径',
            to: '/items',
            badge: '771 道具',
            icon: <Backpack className="size-5" />,
            tintClass: 'bg-yellow-500/15 text-yellow-800 dark:bg-yellow-400/20 dark:text-yellow-200',
            keywords: ['道具', '树果', '物品', '精灵球', '护符', 'items'],
          },
          {
            id: 'items-tm',
            title: '招式机总库',
            subtitle: '1,329 条全世代 TM / TR / HM 获取地',
            to: '/items?tab=tm',
            badge: 'TM/TR/HM',
            icon: <Disc3 className="size-5" />,
            tintClass: 'bg-blue-500/14 text-blue-700 dark:bg-blue-400/20 dark:text-blue-200',
            keywords: ['招式机', '技能机', '秘传机', 'tm', 'tr', 'hm'],
          },
          {
            id: 'evolutions',
            title: '特殊进化总览',
            subtitle: '13 类特殊进化反查、进化石与免通讯方案',
            to: '/evolutions',
            badge: '206 特殊',
            icon: <GitBranch className="size-5" />,
            tintClass: 'bg-fuchsia-500/14 text-fuchsia-700 dark:bg-fuchsia-400/20 dark:text-fuchsia-200',
            keywords: ['进化', '特殊进化', '通讯进化', '单机进化', '联系绳', 'evolutions'],
          },
          {
            id: 'nature-matrix',
            title: '性格与薄荷矩阵',
            subtitle: '25 性格 5×5 反查、21 薄荷与混乱树果避坑',
            action: 'nature-matrix',
            badge: '5×5 弹窗',
            icon: <Grid3x3 className="size-5" />,
            tintClass: 'bg-emerald-500/14 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200',
            keywords: ['性格', '薄荷', '矩阵', '口味', '混乱果', 'nature', 'mint'],
          },
        ],
      },
      {
        id: 'breeding-catch-fun',
        title: '培育计算、捕获与趣味挑战',
        caption: '努力值刷点、个体值逆推、孵蛋遗传、精灵球概率与猜谜',
        items: [
          {
            id: 'breeding-ev',
            title: '刷努力值（EV）地点',
            subtitle: '按六维筛选纯产出刷点与预算洗点',
            to: '/breeding?tab=ev',
            icon: <Egg className="size-5" />,
            tintClass: 'bg-lime-500/15 text-lime-800 dark:bg-lime-400/20 dark:text-lime-200',
            keywords: ['培育', '努力值', '刷点', '洗点', 'ev', 'breeding'],
          },
          {
            id: 'breeding-iv',
            title: '个体值（IV）逆推与孵蛋',
            subtitle: '实数逆推个体区间、孵蛋步数与遗传规则',
            to: '/breeding?tab=iv',
            icon: <Calculator className="size-5" />,
            tintClass: 'bg-teal-500/14 text-teal-700 dark:bg-teal-400/20 dark:text-teal-200',
            keywords: ['个体值', '逆推', '孵蛋', '生蛋', '红线', 'iv', 'hatch'],
          },
          {
            id: 'catch',
            title: '捕获率与精灵球模拟器',
            subtitle: '全世代公式与 23 种精灵球最优耗球排行',
            to: '/catch',
            badge: '23 球',
            icon: <Target className="size-5" />,
            tintClass: 'bg-red-500/14 text-red-700 dark:bg-red-400/20 dark:text-red-200',
            keywords: ['捕获', '捕获率', '抓宠', '精灵球', 'catch'],
          },
          {
            id: 'quiz',
            title: '「我是谁？」猜谜中心',
            subtitle: '剪影辨宠、听声辨宠与图鉴冷知识三合一',
            to: '/quiz',
            icon: <Gamepad2 className="size-5" />,
            tintClass: 'bg-violet-500/14 text-violet-700 dark:bg-violet-400/20 dark:text-violet-200',
            keywords: ['猜谜', '我是谁', '剪影', '听声', '冷知识', '小游戏', 'quiz'],
          },
          {
            id: 'collection-exclusives',
            title: '双版本限定与换宠清单',
            subtitle: '20 组双版本限定对照与一键发群清单',
            to: '/collection?tab=exclusives',
            icon: <MapIcon className="size-5" />,
            tintClass: 'bg-blue-500/14 text-blue-700 dark:bg-blue-400/20 dark:text-blue-200',
            keywords: ['限定', '双版本', '换宠', '地区图鉴', 'exclusives'],
          },
          {
            id: 'collection-boxes',
            title: '活体图鉴盒位与闪光',
            subtitle: '30 格 6×5 盒位规划与异色闪光打卡',
            to: '/collection?tab=boxes',
            icon: <Box className="size-5" />,
            tintClass: 'bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200',
            keywords: ['活体', '盒位', '盒子', '闪光', '异色', 'box', 'shiny'],
          },
        ],
      },
    ],
    [compareIds.length, draftMoveCount],
  )

  const filteredSections = useMemo(() => {
    const q = query.trim()
    if (!q) return sections
    const qLower = q.toLowerCase()
    const qNorm = normalizeZhKey(q)
    return sections
      .map((sec) => ({
        ...sec,
        items: sec.items.filter((item) => {
          const hay = `${item.title} ${item.subtitle} ${item.keywords.join(' ')}`
          if (hay.toLowerCase().includes(qLower)) return true
          if (qNorm && normalizeZhKey(hay).includes(qNorm)) return true
          if (matchPinyinScore(q, item.title) >= 40) return true
          return item.keywords.some((kw) => matchPinyinScore(q, kw) >= 40)
        }),
      }))
      .filter((sec) => sec.items.length > 0)
  }, [sections, query])

  const handleOpenItem = (item: ToolCardItem) => {
    if (item.action === 'nature-matrix') {
      openNatureMatrix()
      return
    }
    if (item.to) {
      navigate(item.to)
    }
  }

  return (
    <div className={`flex flex-col ${isAndroid ? 'gap-3' : 'gap-4'}`}>
      {isAndroid ? (
        <div className="dex-android-sticky-bar -mx-2.5 border-b border-[var(--dex-border)]/70 bg-[var(--dex-screen-bg)]/96 px-2.5 py-1.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search className="pointer-events-none absolute left-3 size-4 text-[var(--dex-text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜工具（克制 / Boss / 招式机 / 个体值 / 猜谜）"
                aria-label="筛选工坊与百科工具"
                className="h-11 w-full min-w-0 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] pr-10 pl-9 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空工具筛选"
                  className="absolute right-0 flex size-11 cursor-pointer items-center justify-center rounded-2xl text-[var(--dex-text-muted)] active:text-[var(--dex-text)]"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => openNatureMatrix()}
              className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1 rounded-2xl border border-emerald-400/60 bg-emerald-500/12 px-3 text-xs font-bold whitespace-nowrap text-emerald-800 transition-colors active:scale-95 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-200"
            >
              <Grid3x3 className="size-4" />
              <span>性格矩阵</span>
            </button>
          </div>
        </div>
      ) : (
        <header className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-[var(--dex-text)]">
                全部工坊与百科工具
              </h1>
              <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
                对战配队、招式反查、培育计算与图鉴百科一站直达
              </p>
            </div>
            <button
              type="button"
              onClick={() => openNatureMatrix()}
              className="inline-flex min-h-12 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl border border-emerald-400/60 bg-emerald-500/12 px-3 text-xs font-bold text-emerald-800 transition-colors active:scale-[0.98] dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-200"
            >
              <Grid3x3 className="size-4" />
              <span>性格矩阵</span>
            </button>
          </div>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 size-4 text-[var(--dex-text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="快速筛工具（如 克制 / Boss / 招式机 / 个体值 / 性格 / 猜谜）"
              aria-label="筛选工坊与百科工具"
              className="h-12 w-full rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-12 pl-10 text-sm text-[var(--dex-text)] outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空工具筛选"
                className="absolute right-0 flex size-12 cursor-pointer items-center justify-center rounded-2xl text-[var(--dex-text-muted)] active:text-[var(--dex-text)]"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </header>
      )}

      {filteredSections.length === 0 ? (
        <div className="flex flex-col items-center gap-2.5 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-6 py-12 text-center">
          <p className="text-sm font-semibold text-[var(--dex-text)]">
            未找到与“{query.trim()}”相关的工具入口
          </p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="inline-flex min-h-12 cursor-pointer items-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-5 text-xs font-semibold text-[var(--dex-text)]"
          >
            显示全部工具
          </button>
        </div>
      ) : (
        filteredSections.map((section) => (
          <section key={section.id} className={`flex flex-col ${isAndroid ? 'gap-1.5' : 'gap-2.5'}`}>
            <div className="px-1">
              <h2 className="text-sm font-bold text-[var(--dex-text)]">{section.title}</h2>
              {!isAndroid && (
                <p className="text-[11px] text-[var(--dex-text-muted)]">{section.caption}</p>
              )}
            </div>
            <div className={`grid grid-cols-1 ${isAndroid ? 'gap-1.5' : 'gap-2'} sm:grid-cols-2`}>
              {section.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  className={`flex w-full cursor-pointer items-center rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-left transition-colors active:scale-[0.99] active:border-[var(--dex-accent-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] ${
                    isAndroid ? 'min-h-[58px] gap-2.5 p-2.5' : 'min-h-[68px] gap-3 p-3'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`grid shrink-0 place-items-center ${
                      isAndroid ? 'size-10 rounded-xl' : 'size-11 rounded-2xl'
                    } ${item.tintClass}`}
                  >
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[14px] font-bold text-[var(--dex-text)]">
                        {item.title}
                      </span>
                      {item.badge && (
                        <span className="lg-num shrink-0 rounded-full bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dex-text-muted)]">
                          {item.badge}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block line-clamp-1 text-xs text-[var(--dex-text-muted)]">
                      {item.subtitle}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-[var(--dex-text-muted)] opacity-70"
                  />
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}

export default AndroidToolsPage
