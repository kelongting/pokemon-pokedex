import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  Crown,
  Flame,
  Heart,
  Info,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Snowflake,
  Sparkles,
  Swords,
  Target,
  Waves,
  X,
  Zap,
} from 'lucide-react'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { RangeSlider, Switch } from '@/components/liquid-glass-safe-controls'
import { useItemDialog } from '@/components/ItemDetailDialog'
import { MediaImage } from '@/components/MediaImage'
import { TypeBadge } from '@/components/TypeBadge'
import { useTrainerProgress } from '@/hooks/useTrainerProgress'
import {
  CATCH_GEN_OPTIONS,
  POKEDEX_TIER_OPTIONS,
  extractCatchTargetFromDetail,
  findPokedexTierForCount,
  simulateAllPokeballs,
  type BallCatchResult,
  type CatchGenGroup,
  type CatchStatus,
  type CatchTargetInfo,
  type PokeballCategory,
  type PokeballMeta,
} from '@/lib/catchRateEngine'
import { loadPokedexIndex, loadPokemonDetail } from '@/lib/dataLoader'
import { isAndroidApp } from '@/lib/platform'
import {
  buildFormDetailUrl,
  getSpeciesForms,
  searchPokemonForms,
  type PokemonFormEntry,
} from '@/lib/pokemonSearch'
import { getTypeStyle } from '@/lib/typeColors'
import type {
  PokemonDetail,
  PokemonFormProfile,
  PokemonIndexItem,
  PokemonTypeZh,
} from '@/types/pokemon'

export interface CatchCalculatorPageProps {
  /** 可选传入已加载的全图鉴索引；缺省时页面内部会自动懒加载并缓存 */
  items?: PokemonIndexItem[]
}

const DEFAULT_POKEMON_ID = 150 // 超梦：经典高关注捕获率 3 代表

/** 高人气抓宠快捷目标（涵盖传说、究极异兽、重体重、月之石、高速度、易抓对照） */
const FEATURED_CATCH_IDS = [
  150, // 超梦 (CR 3, 速度 130, 无性别)
  384, // 裂空座 (CR 45, 206.5kg)
  382, // 盖欧卡 (CR 3, 352.0kg 沉重球神效)
  797, // 铁火辉夜 (CR 45, 999.9kg 究极异兽)
  793, // 虚吾伊德 (CR 45, 究极异兽)
  143, // 卡比兽 (CR 25, 460.0kg)
  35, // 皮皮 (CR 150, 月之石进化链)
  94, // 耿鬼 (幽灵系抓宠提示)
  133, // 伊布 (多形态/低概率)
  132, // 百变怪 (CR 35)
  149, // 快龙 (CR 45)
  445, // 烈咬陆鲨 (CR 45)
  1006, // 铁武者 (CR 10, 速度 116)
  1007, // 故勒顿 (CR 3)
  1008, // 密勒顿 (CR 3)
  129, // 鲤鱼王 (CR 255, 水系/钓鱼)
]

type WaterEncounterMode = 'land' | 'water' | 'fishing'
type BallCategoryFilter = 'all' | PokeballCategory

const CATEGORY_LABELS: Record<BallCategoryFilter, string> = {
  all: '全部球种',
  tactical: '战术高频',
  apricorn: '柑果球',
  standard: '常规球',
  special: '特殊球',
}

const CATCH_WORKSHOP_PRESETS = [
  {
    id: 'catch-all',
    emoji: '🎯',
    label: '万能抓宠工具人',
    desc: '点到为止留 1 血 + 蘑菇孢子 / 催眠术 / 电磁波',
    to: '/moves?tab=combo&preset=catch-all',
  },
  {
    id: 'catch-ghost',
    emoji: '👻',
    label: '抓幽灵系特化',
    desc: '点到为止 + 识破 / 浸水 / 气味侦测，打破一般系免疫',
    to: '/moves?tab=combo&preset=catch-ghost',
  },
  {
    id: 'catch-damp',
    emoji: '💥',
    label: '防自爆抓宠',
    desc: '湿气特性 + 点到为止，彻底封锁自爆 / 大爆炸',
    to: '/moves?tab=combo&preset=catch-damp',
  },
] as const

function parsePokemonIdParam(raw: string | null): number | null {
  if (!raw) return null
  const digits = raw.replace(/\D+/g, '')
  if (!digits) return null
  const num = Number.parseInt(digits, 10)
  if (!Number.isInteger(num) || num < 1 || num > 1025) return null
  return num
}

function formatChancePercent(prob: number): string {
  if (!Number.isFinite(prob) || prob <= 0) return '0.00%'
  if (prob >= 1) return '100%'
  const pct = prob * 100
  if (pct >= 99.95) return '99.9%'
  if (pct >= 10) return `${pct.toFixed(1)}%`
  if (pct >= 1) return `${pct.toFixed(2)}%`
  return `${pct.toFixed(2)}%`
}

function formatBallCount(n: number): string {
  if (!Number.isFinite(n)) return '—'
  if (n > 999) return '999+'
  return `${n}`
}

function formatExpectedBalls(n: number): string {
  if (!Number.isFinite(n)) return '—'
  if (n >= 1000) return '999+'
  if (n >= 100) return n.toFixed(0)
  return n.toFixed(1)
}

function getHpBarColor(hpPercent: number): string {
  if (hpPercent > 50) return '#22c55e'
  if (hpPercent > 20) return '#eab308'
  return '#ef4444'
}

/** 精致矢量 SVG 精灵球图标（零图包依赖，精准还原 23 种球种标志外观） */
function PokeballIcon({
  meta,
  size = 36,
  className = '',
}: {
  meta: PokeballMeta
  size?: number
  className?: string
}) {
  const clipId = useId()
  const { id, primaryColor, secondaryColor, accentColor, bandColor } = meta

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 drop-shadow-xs ${className}`}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="20" cy="20" r="17.5" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        {/* 下半壳 */}
        <rect x="0" y="20" width="40" height="20" fill={secondaryColor} />
        {/* 上半壳 */}
        <rect x="0" y="0" width="40" height="20" fill={primaryColor} />

        {/* 各球种专属装饰纹路 */}
        {id === 'master' && (
          <>
            <circle cx="9" cy="11" r="5" fill={accentColor} />
            <circle cx="31" cy="11" r="5" fill={accentColor} />
            <path
              d="M15.5 14.5V8.5L20 12.5L24.5 8.5V14.5"
              stroke="#ffffff"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {id === 'great' && (
          <>
            <path d="M5 10L13 15L10 18L3 13Z" fill={accentColor} />
            <path d="M35 10L27 15L30 18L37 13Z" fill={accentColor} />
          </>
        )}
        {id === 'ultra' && (
          <>
            <rect x="10" y="2" width="4.5" height="17" fill={accentColor} />
            <rect x="25.5" y="2" width="4.5" height="17" fill={accentColor} />
            <rect x="10" y="2" width="20" height="4.2" fill={accentColor} />
          </>
        )}
        {id === 'quick' && (
          <>
            <path d="M4 5L36 35" stroke={accentColor} strokeWidth="5.2" />
            <path d="M36 5L4 35" stroke={accentColor} strokeWidth="5.2" />
          </>
        )}
        {id === 'dusk' && (
          <>
            <circle cx="11" cy="11" r="5.5" fill="#18181b" />
            <circle cx="29" cy="11" r="5.5" fill="#18181b" />
            <circle cx="20" cy="10" r="3.2" fill={accentColor} />
          </>
        )}
        {id === 'timer' && (
          <>
            <rect x="17" y="1" width="6" height="14" rx="2" fill={accentColor} />
            <rect x="5" y="10" width="8" height="3.5" rx="1.5" fill="#18181b" />
            <rect x="27" y="10" width="8" height="3.5" rx="1.5" fill="#18181b" />
          </>
        )}
        {id === 'repeat' && (
          <>
            <circle cx="20" cy="11" r="7" stroke={accentColor} strokeWidth="2.8" fill="none" />
            <circle cx="20" cy="11" r="3" fill="#18181b" />
          </>
        )}
        {id === 'net' && (
          <>
            <path d="M10 3L20 19L30 3" stroke={accentColor} strokeWidth="2.4" fill="none" />
            <path d="M4 11H36" stroke={accentColor} strokeWidth="2.2" />
          </>
        )}
        {id === 'dive' && (
          <path
            d="M2 14C8 9 14 17 20 12C26 7 32 15 38 11V20H2Z"
            fill={accentColor}
            opacity="0.85"
          />
        )}
        {id === 'nest' && (
          <>
            <path d="M4 13C12 9 28 9 36 13" stroke={accentColor} strokeWidth="3.5" fill="none" />
            <path d="M6 7C14 4 26 4 34 7" stroke="#fef08a" strokeWidth="2.2" fill="none" />
          </>
        )}
        {id === 'dream' && (
          <>
            <circle cx="20" cy="10" r="6.5" fill={accentColor} opacity="0.82" />
            <circle cx="11" cy="14" r="3.5" fill="#f9a8d4" />
            <circle cx="29" cy="14" r="3.5" fill="#f9a8d4" />
          </>
        )}
        {id === 'heavy' && (
          <>
            <circle cx="11" cy="12" r="3.2" fill={accentColor} />
            <circle cx="20" cy="8" r="3.4" fill={accentColor} />
            <circle cx="29" cy="12" r="3.2" fill={accentColor} />
          </>
        )}
        {id === 'fast' && (
          <>
            <path d="M16 4L24 4L19 11L25 11L15 19L18 12L13 12Z" fill={accentColor} />
            <circle cx="9" cy="14" r="2.6" fill={accentColor} />
            <circle cx="31" cy="14" r="2.6" fill={accentColor} />
          </>
        )}
        {id === 'level' && (
          <>
            <path d="M10 5L20 16L30 5" stroke={accentColor} strokeWidth="4" fill="none" />
            <path d="M5 12H13M27 12H35" stroke="#1c1917" strokeWidth="3" />
          </>
        )}
        {id === 'lure' && (
          <>
            <path d="M8 7C12 13 16 14 20 14C24 14 28 13 32 7" stroke={accentColor} strokeWidth="4" fill="none" />
            <circle cx="20" cy="8" r="2.8" fill="#facc15" />
          </>
        )}
        {id === 'moon' && (
          <path
            d="M23.5 6.5A6.5 6.5 0 1 0 23.5 16.5A4.8 4.8 0 1 1 23.5 6.5Z"
            fill={accentColor}
          />
        )}
        {id === 'love' && (
          <path
            d="M20 16.5C15 13 12 10.6 12 8.2C12 6.5 13.4 5.3 15 5.3C16.5 5.3 17.8 6.2 18.6 7.4C19.2 6.4 20.5 5.3 22 5.3C23.8 5.3 25.2 6.6 25.2 8.3C25.2 10.6 22.3 13 20 16.5Z"
            fill="#ffffff"
          />
        )}
        {id === 'beast' && (
          <>
            <path d="M7 5L14 14L9 17L4 10Z" fill={accentColor} />
            <path d="M33 5L26 14L31 17L36 10Z" fill={accentColor} />
            <path d="M14 4H26L20 13Z" fill="#38bdf8" opacity="0.85" />
          </>
        )}
        {id === 'luxury' && (
          <>
            <rect x="0" y="15.5" width="40" height="2.2" fill={accentColor} />
            <rect x="0" y="22.3" width="40" height="2.2" fill={accentColor} />
          </>
        )}
        {id === 'heal' && (
          <>
            <path d="M4 13C12 10 28 10 36 13" stroke={accentColor} strokeWidth="3.2" fill="none" />
            <path d="M12 6H28" stroke="#fbbf24" strokeWidth="2.5" strokeLinecap="round" />
          </>
        )}
        {id === 'friend' && (
          <>
            <circle cx="12" cy="11" r="2.8" fill={accentColor} />
            <circle cx="20" cy="8" r="2.8" fill="#facc15" />
            <circle cx="28" cy="11" r="2.8" fill={accentColor} />
          </>
        )}

        {/* 中央腰带 */}
        <rect x="0" y="17.8" width="40" height="4.4" fill={bandColor} />

        {/* 顶部光泽 */}
        <ellipse cx="14.5" cy="9.5" rx="6" ry="3.2" fill="#ffffff" opacity="0.22" transform="rotate(-24 14.5 9.5)" />
      </g>

      {/* 外环与中央按钮 */}
      <circle cx="20" cy="20" r="17.5" stroke={bandColor} strokeWidth="2.1" />
      <circle cx="20" cy="20" r="5.6" fill="#ffffff" stroke={bandColor} strokeWidth="2.2" />
      <circle cx="20" cy="20" r="2.4" fill={id === 'luxury' ? '#f59e0b' : '#e2e8f0'} />
    </svg>
  )
}

function getFormPillLabel(form: PokemonFormProfile, speciesName: string, isDefault: boolean): string {
  if (isDefault) return form.name && form.name !== speciesName ? form.name : '默认形态'
  const clean = form.name.trim()
  if (!clean || clean === speciesName) return form.key
  return clean
}

export function CatchCalculatorPage({ items: propItems }: CatchCalculatorPageProps) {
  const isAndroid = isAndroidApp()
  const { openItem } = useItemDialog()
  const [searchParams, setSearchParams] = useSearchParams()
  const { caught, caughtSet } = useTrainerProgress()
  const resultsSectionRef = useRef<HTMLDivElement>(null)

  // 支持从 App 传入 items 或独立运行按需加载
  const [localItems, setLocalItems] = useState<PokemonIndexItem[]>(propItems ?? [])
  const [indexLoading, setIndexLoading] = useState(!propItems || propItems.length === 0)
  const [indexError, setIndexError] = useState<string | null>(null)

  const items = propItems && propItems.length > 0 ? propItems : localItems

  const loadIndex = useCallback(async (force = false) => {
    setIndexLoading(true)
    setIndexError(null)
    try {
      const data = await loadPokedexIndex(force)
      setLocalItems(data)
    } catch (err) {
      setIndexError(err instanceof Error ? err.message : '加载图鉴索引失败，请稍后重试。')
    } finally {
      setIndexLoading(false)
    }
  }, [])

  useEffect(() => {
    if (propItems && propItems.length > 0) {
      setIndexLoading(false)
      return
    }
    void loadIndex(false)
  }, [propItems, loadIndex])

  // 目标宝可梦与形态状态（优先读 URL ?pokemon=&form=，缺省默认 #0150 超梦）
  const [selectedId, setSelectedId] = useState<number>(
    () => parsePokemonIdParam(searchParams.get('pokemon')) ?? DEFAULT_POKEMON_ID,
  )
  const [selectedFormKey, setSelectedFormKey] = useState<string>(
    () => searchParams.get('form')?.trim() || 'default',
  )

  const [detail, setDetail] = useState<PokemonDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // 搜索框状态
  const [searchQuery, setSearchQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const searchBoxRef = useRef<HTMLDivElement>(null)

  // 捕获模拟核心参数
  const [genGroup, setGenGroup] = useState<CatchGenGroup>('gen8-9')
  const [hpPercent, setHpPercent] = useState<number>(100)
  const [isOneHp, setIsOneHp] = useState<boolean>(false)
  const [status, setStatus] = useState<CatchStatus>('none')
  const [turn, setTurn] = useState<number>(1)
  const [targetLevel, setTargetLevel] = useState<number>(50)
  const [playerLevel, setPlayerLevel] = useState<number>(70)
  const [isNightOrCave, setIsNightOrCave] = useState<boolean>(false)
  const [waterMode, setWaterMode] = useState<WaterEncounterMode>('land')
  const [isAlreadyCaught, setIsAlreadyCaught] = useState<boolean>(() =>
    caughtSet.has(parsePokemonIdParam(searchParams.get('pokemon')) ?? DEFAULT_POKEMON_ID),
  )
  const [caughtOverrideDirty, setCaughtOverrideDirty] = useState<boolean>(false)
  const [isOppositeGender, setIsOppositeGender] = useState<boolean>(false)
  const [pokedexCaughtCount, setPokedexCaughtCount] = useState<number>(() => caught.length)
  const [dexCountManual, setDexCountManual] = useState<boolean>(false)
  const [hasCatchingCharm, setHasCatchingCharm] = useState<boolean>(false)

  // 列表筛选
  const [categoryFilter, setCategoryFilter] = useState<BallCategoryFilter>('all')
  const [onlyBoosted, setOnlyBoosted] = useState<boolean>(false)

  // 点击搜索框外自动关闭候选列表
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setSearchFocused(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  // 响应外部导航进入新的 ?pokemon=...&form=...
  const lastSearchRef = useRef<string>(searchParams.toString())
  useEffect(() => {
    const current = searchParams.toString()
    if (current === lastSearchRef.current) return
    lastSearchRef.current = current
    const parsedId = parsePokemonIdParam(searchParams.get('pokemon'))
    if (parsedId !== null) {
      setSelectedId(parsedId)
      setSelectedFormKey(searchParams.get('form')?.trim() || 'default')
      setCaughtOverrideDirty(false)
    }
  }, [searchParams])

  // 将选中宝可梦与形态写回 URL（支持复制分享和刷新留存）
  useEffect(() => {
    const next = new URLSearchParams()
    next.set('pokemon', String(selectedId))
    if (selectedFormKey && selectedFormKey !== 'default') {
      next.set('form', selectedFormKey)
    }
    const nextStr = next.toString()
    if (nextStr !== lastSearchRef.current) {
      lastSearchRef.current = nextStr
      setSearchParams(next, { replace: true })
    }
  }, [selectedId, selectedFormKey, setSearchParams])

  // 切换目标宝可梦时，若未手动覆盖则同步本地已收服状态
  useEffect(() => {
    if (!caughtOverrideDirty) {
      setIsAlreadyCaught(caughtSet.has(selectedId))
    }
  }, [selectedId, caughtSet, caughtOverrideDirty])

  // 未手动调过图鉴档位时，自动随本地已收服数量联动
  useEffect(() => {
    if (!dexCountManual) {
      setPokedexCaughtCount(caught.length)
    }
  }, [caught.length, dexCountManual])

  // 加载当前宝可梦完整离线 JSON（包含真实 catchRate / weight / forms / evolution）
  const loadTargetDetail = useCallback(async (id: number, force = false) => {
    setDetailLoading(true)
    setDetailError(null)
    try {
      const data = await loadPokemonDetail(id, force)
      setDetail(data)
    } catch (err) {
      setDetail(null)
      setDetailError(err instanceof Error ? err.message : '加载宝可梦详细资料失败')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTargetDetail(selectedId, false)
  }, [selectedId, loadTargetDetail])

  const selectedIndexItem = useMemo(
    () => items.find((p) => p.id === selectedId) ?? null,
    [items, selectedId],
  )

  const currentDetail = detail && detail.id === selectedId ? detail : null

  const availableForms = useMemo<PokemonFormProfile[]>(() => {
    if (currentDetail?.forms && currentDetail.forms.length > 0) {
      return currentDetail.forms
    }
    return []
  }, [currentDetail])

  const activeForm = useMemo<PokemonFormProfile | null>(() => {
    if (availableForms.length === 0) return null
    if (!selectedFormKey || selectedFormKey === 'default') return availableForms[0]
    return availableForms.find((f) => f.key === selectedFormKey) ?? availableForms[0]
  }, [availableForms, selectedFormKey])

  const isDefaultForm =
    !activeForm || activeForm.key === 'default' || activeForm.key === availableForms[0]?.key

  // 构建捕获引擎目标参数（详情就绪用完整档案，加载中用索引平滑占位）
  const targetInfo = useMemo<CatchTargetInfo>(() => {
    if (currentDetail) {
      return extractCatchTargetFromDetail(currentDetail, activeForm)
    }
    if (selectedIndexItem) {
      const idxForm =
        getSpeciesForms(selectedIndexItem).find((f) => f.formKey === selectedFormKey) ??
        getSpeciesForms(selectedIndexItem)[0]
      return {
        id: selectedIndexItem.id,
        nameZh: selectedIndexItem.nameZh,
        catchRate: 45,
        weightKg: 50,
        types: idxForm?.types ?? selectedIndexItem.types,
        baseSpeed: idxForm?.baseStats?.spe ?? selectedIndexItem.baseStats.spe,
        baseHp: idxForm?.baseStats?.hp ?? selectedIndexItem.baseStats.hp,
        isUltraBeast: (selectedIndexItem.tags ?? []).some((t) => t.includes('究极异兽')),
        isMoonStoneFamily: false,
        genderless:
          (selectedIndexItem.genderRatio ?? '').includes('无性别') ||
          (selectedIndexItem.genderRatio ?? '').includes('不明'),
      }
    }
    return {
      id: DEFAULT_POKEMON_ID,
      nameZh: '超梦',
      catchRate: 3,
      weightKg: 122,
      types: ['超能力'],
      baseSpeed: 130,
      baseHp: 106,
      isUltraBeast: false,
      isMoonStoneFamily: false,
      genderless: true,
    }
  }, [currentDetail, activeForm, selectedIndexItem, selectedFormKey])

  // 无性别目标自动关闭同种异性开关
  useEffect(() => {
    if (targetInfo.genderless && isOppositeGender) {
      setIsOppositeGender(false)
    }
  }, [targetInfo.genderless, isOppositeGender])

  // 核心捕获模拟运算
  const simulation = useMemo(
    () =>
      simulateAllPokeballs({
        genGroup,
        target: targetInfo,
        hpPercent,
        isOneHp,
        status,
        turn,
        targetLevel,
        playerLevel,
        isNightOrCave,
        isWaterEncounter: waterMode === 'water' || waterMode === 'fishing',
        isFishing: waterMode === 'fishing',
        isAlreadyCaught,
        isOppositeGender: !targetInfo.genderless && isOppositeGender,
        pokedexCaughtCount,
        hasCatchingCharm,
      }),
    [
      genGroup,
      targetInfo,
      hpPercent,
      isOneHp,
      status,
      turn,
      targetLevel,
      playerLevel,
      isNightOrCave,
      waterMode,
      isAlreadyCaught,
      isOppositeGender,
      pokedexCaughtCount,
      hasCatchingCharm,
    ],
  )

  // 搜索联想候选
  const searchMatches = useMemo(() => {
    if (!searchQuery.trim()) return []
    return searchPokemonForms(items, searchQuery, { limit: 12 })
  }, [items, searchQuery])

  // 快捷热门目标下拉选项
  const featuredOptions = useMemo(() => {
    const featured = FEATURED_CATCH_IDS.map((id) => items.find((p) => p.id === id)).filter(
      (p): p is PokemonIndexItem => Boolean(p),
    )
    const pool = featured.length > 0 ? featured : items.slice(0, 16)
    const opts = pool.map((p) => ({
      value: String(p.id),
      label: `${p.dexNumber} ${p.nameZh}`,
    }))
    if (selectedIndexItem && !pool.some((p) => p.id === selectedIndexItem.id)) {
      opts.unshift({
        value: String(selectedIndexItem.id),
        label: `${selectedIndexItem.dexNumber} ${selectedIndexItem.nameZh}`,
      })
    }
    return opts
  }, [items, selectedIndexItem])

  // 过滤后的球种排行列表
  const filteredResults = useMemo(() => {
    return simulation.results.filter((row) => {
      if (categoryFilter !== 'all' && row.meta.category !== categoryFilter) {
        return false
      }
      if (onlyBoosted && !row.isTriggered && row.meta.id !== 'master') {
        return false
      }
      return true
    })
  }, [simulation.results, categoryFilter, onlyBoosted])

  const activeGenMeta = useMemo(
    () => CATCH_GEN_OPTIONS.find((g) => g.value === genGroup) ?? CATCH_GEN_OPTIONS[4],
    [genGroup],
  )

  const currentDexTier = useMemo(
    () => findPokedexTierForCount(pokedexCaughtCount),
    [pokedexCaughtCount],
  )

  const displayName = useMemo(() => {
    const baseName = currentDetail?.nameZh ?? selectedIndexItem?.nameZh ?? targetInfo.nameZh ?? '超梦'
    if (isDefaultForm || !activeForm) return baseName
    if (activeForm.name.includes(baseName)) return activeForm.name
    return `${baseName}（${activeForm.name}）`
  }, [currentDetail, selectedIndexItem, targetInfo.nameZh, isDefaultForm, activeForm])

  const displayDexNumber =
    currentDetail?.dexNumber ??
    selectedIndexItem?.dexNumber ??
    `#${String(selectedId).padStart(4, '0')}`
  const displayPaddedId =
    currentDetail?.paddedId ??
    selectedIndexItem?.paddedId ??
    String(selectedId).padStart(4, '0')
  const displayMediaId =
    activeForm?.mediaId && activeForm.mediaId > 0 ? activeForm.mediaId : selectedId
  const primaryType = (targetInfo.types[0] ?? '一般') as PokemonTypeZh
  const accentHex = getTypeStyle(primaryType).hex
  const hasGhostType = targetInfo.types.includes('幽灵')
  const detailUrl = buildFormDetailUrl(
    displayPaddedId,
    isDefaultForm ? null : activeForm?.key ?? selectedFormKey,
  )

  const handlePickSearchEntry = (entry: PokemonFormEntry) => {
    setSelectedId(entry.id)
    setSelectedFormKey(entry.isDefault ? 'default' : entry.formKey)
    setCaughtOverrideDirty(false)
    setSearchQuery('')
    setSearchFocused(false)
  }

  const handleSelectQuickPokemon = (val: string | null) => {
    if (!val) return
    const id = Number.parseInt(val, 10)
    if (!Number.isInteger(id) || id < 1) return
    setSelectedId(id)
    setSelectedFormKey('default')
    setCaughtOverrideDirty(false)
  }

  const handleHpSliderChange = (nextPct: number) => {
    setIsOneHp(false)
    setHpPercent(Math.min(100, Math.max(1, Math.round(nextPct))))
  }

  const handleApplyHpPreset = (preset: 'one' | 25 | 50 | 100) => {
    if (preset === 'one') {
      setIsOneHp(true)
      setHpPercent(1)
    } else {
      setIsOneHp(false)
      setHpPercent(preset)
    }
  }

  const statusButtons: Array<{
    value: CatchStatus
    label: string
    bonusText: string
    hint?: string
    icon: typeof Sparkles
  }> = [
    {
      value: 'none',
      label: '无异常',
      bonusText: genGroup === 'gen1-2' ? '+0' : '×1.0',
      icon: Compass,
    },
    {
      value: 'sleep',
      label: '睡眠',
      bonusText: genGroup === 'gen1-2' ? '+10' : genGroup === 'gen3-4' ? '×2.0' : '×2.5',
      hint: genGroup === 'gen8-9' ? '梦境球 4×' : undefined,
      icon: Moon,
    },
    {
      value: 'freeze',
      label: '冰冻',
      bonusText: genGroup === 'gen1-2' ? '+10' : genGroup === 'gen3-4' ? '×2.0' : '×2.5',
      icon: Snowflake,
    },
    {
      value: 'paralysis',
      label: '麻 / 灼 / 毒',
      bonusText: genGroup === 'gen1-2' ? '+5' : '×1.5',
      icon: Zap,
    },
  ]

  const displayedHpPct = simulation.effectiveHpPercent
  const hpBarColor = getHpBarColor(displayedHpPct)
  const levelRatio = playerLevel / Math.max(1, targetLevel)
  const levelBallPreview =
    playerLevel >= targetLevel * 4
      ? '等级球 ×8'
      : playerLevel >= targetLevel * 2
        ? '等级球 ×4'
        : playerLevel > targetLevel
          ? '等级球 ×2'
          : '等级球 ×1'

  const bestRec = simulation.topRecommendations[0] ?? simulation.results[0] ?? null
  const currentStatusShortLabel =
    status === 'none'
      ? '无异常'
      : status === 'sleep'
        ? '睡眠'
        : status === 'freeze'
          ? '冰冻'
          : '麻/灼/毒'

  // P03 门控：安卓手机端紧凑单手布局（吸顶捕获率摘要条 + 紧凑操控台），桌面/Web 端零改动
  if (isAndroid) {
    return (
      <div className="flex flex-col gap-2.5">
        {/* 1. 吸顶实时捕获率摘要条：复用 .dex-android-sticky-bar 紧贴安卓顶栏正下方，调参时实时反馈单球概率、期望投球与最优球种 */}
        {bestRec && (
          <div
            aria-label="当前最优捕获率实时摘要"
            className="dex-android-sticky-bar -mx-2.5 -mt-2 border-b border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2.5 py-2 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <PokeballIcon meta={bestRec.meta} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openItem(bestRec.meta.nameZh)}
                      className="truncate text-sm font-extrabold text-[var(--dex-text)] underline decoration-[var(--dex-accent)]/40 decoration-dashed underline-offset-2"
                    >
                      {bestRec.meta.nameZh}
                    </button>
                    <span
                      className={`lg-num shrink-0 rounded-full border px-1.5 py-0 text-[10px] font-bold whitespace-nowrap ${
                        bestRec.isTriggered
                          ? 'border-emerald-400/70 bg-emerald-50 text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {bestRec.modifierText}
                    </span>
                  </div>
                  <p className="lg-num truncate text-[10.5px] text-[var(--dex-text-muted)]">
                    {displayName} · {isOneHp ? '1 HP' : `${Math.round(hpPercent)}%HP`} ·{' '}
                    {currentStatusShortLabel}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="text-right">
                  <div className="lg-num text-lg font-black leading-none tracking-tight text-[var(--dex-accent-text)]">
                    {formatChancePercent(bestRec.totalChance)}
                  </div>
                  <div className="lg-num mt-0.5 text-[10px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)]">
                    均 {formatExpectedBalls(bestRec.expectedBalls)} 球 · 90%带{formatBallCount(bestRec.ballsFor90)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-[11px] font-bold whitespace-nowrap text-[var(--dex-text)] active:scale-95"
                >
                  排行
                  <ChevronDown className="size-3" />
                </button>
              </div>
            </div>

            {bestRec.totalChance < 0.08 && !(isOneHp && status === 'sleep') && (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/80 px-2.5 py-1 text-[10.5px] text-amber-950 dark:border-amber-600/40 dark:bg-amber-950/40 dark:text-amber-100">
                <span className="truncate">当前成功率偏低，试试刀背打留 1 血+睡眠</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsOneHp(true)
                    setHpPercent(1)
                    setStatus('sleep')
                  }}
                  className="shrink-0 cursor-pointer rounded-full bg-amber-600 px-2.5 py-0.5 text-[10.5px] font-bold whitespace-nowrap text-white"
                >
                  一键1HP+睡眠
                </button>
              </div>
            )}
          </div>
        )}

        {/* 2. 单行横向世代公式切换条 */}
        <div className="android-no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pt-0.5">
          {CATCH_GEN_OPTIONS.map((opt) => {
            const active = genGroup === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setGenGroup(opt.value)}
                className={`h-8 shrink-0 cursor-pointer rounded-full border px-3 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                }`}
              >
                {opt.shortLabel}
              </button>
            )
          })}
          {activeGenMeta.supportsCritical && (
            <span className="lg-num ml-auto shrink-0 rounded-full border border-violet-300/70 bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-violet-800 dark:border-violet-500/40 dark:bg-violet-950/50 dark:text-violet-200">
              暴击 ×{simulation.dexCritMultiplier.toFixed(1)}
            </span>
          )}
        </div>

        {indexLoading && items.length === 0 ? (
          <section className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-6 text-center">
            <Target className="size-7 animate-pulse text-red-500/75" />
            <p className="text-xs font-semibold text-[var(--dex-text)]">正在载入全图鉴捕获档案…</p>
          </section>
        ) : indexError && items.length === 0 ? (
          <section className="flex min-h-44 flex-col items-center justify-center gap-2.5 rounded-2xl border border-rose-300/70 bg-rose-50/75 p-6 text-center dark:border-rose-500/40 dark:bg-rose-950/35">
            <p className="text-xs font-bold text-rose-900 dark:text-rose-100">{indexError}</p>
            <GlassButton size="sm" icon={<RefreshCw />} onClick={() => void loadIndex(true)}>
              重新加载
            </GlassButton>
          </section>
        ) : (
          <>
            {/* 3. 目标宝可梦选择紧凑卡 */}
            <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
              {/* 搜索 + 热门快选并排 */}
              <div ref={searchBoxRef} className="relative flex items-center gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value)
                      setSearchFocused(true)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearchQuery('')
                        setSearchFocused(false)
                      } else if (e.key === 'Enter' && searchMatches.length > 0) {
                        e.preventDefault()
                        handlePickSearchEntry(searchMatches[0].entry)
                      }
                    }}
                    placeholder="搜宝可梦 / 编号 / 形态…"
                    aria-label="搜索目标宝可梦或形态"
                    className="h-9.5 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-7 pl-9 text-xs outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:border-[var(--dex-accent)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="清空搜索词"
                      onClick={() => setSearchQuery('')}
                      className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-[var(--dex-text-muted)]"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                <select
                  aria-label="热门目标快捷选"
                  value={String(selectedId)}
                  onChange={(e) => handleSelectQuickPokemon(e.target.value)}
                  className="h-9.5 max-w-[38%] shrink-0 cursor-pointer rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-xs font-semibold text-[var(--dex-text)] outline-none"
                >
                  {featuredOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                {/* 搜索联想浮层 */}
                {searchFocused && searchQuery.trim().length > 0 && (
                  <div className="absolute top-full right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] shadow-xl">
                    {searchMatches.length > 0 ? (
                      <ul className="dex-scroll max-h-64 divide-y divide-[var(--dex-border)]/70 overflow-y-auto">
                        {searchMatches.map(({ entry }) => (
                          <li key={`${entry.id}:${entry.formKey}`}>
                            <button
                              type="button"
                              onClick={() => handlePickSearchEntry(entry)}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs active:bg-black/5 dark:active:bg-white/5"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <MediaImage
                                  id={entry.mediaId}
                                  fallbackId={entry.id}
                                  variant="artwork"
                                  alt={entry.displayName}
                                  className="size-8 shrink-0 rounded-lg bg-[var(--dex-panel-subtle)] p-0.5"
                                  eager
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1">
                                    <span className="lg-num font-mono text-[10.5px] text-[var(--dex-text-muted)]">
                                      {entry.dexNumber}
                                    </span>
                                    <span className="truncate font-bold text-[var(--dex-text)]">
                                      {entry.displayName}
                                    </span>
                                  </div>
                                  <span className="block truncate text-[10px] text-[var(--dex-text-muted)]">
                                    速度 {entry.baseStats.spe}
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                {entry.types.map((t) => (
                                  <TypeBadge key={t} type={t} size="sm" />
                                ))}
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="px-4 py-3 text-center text-xs text-[var(--dex-text-muted)]">
                        未找到匹配宝可梦，换个名字或编号试试。
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 当前目标立绘与三大核心数值 */}
              <div
                className="flex flex-col gap-2 rounded-xl border border-[var(--dex-border)] p-2.5"
                style={{
                  backgroundImage: `radial-gradient(circle at 88% 18%, ${accentHex}20 0%, transparent 62%)`,
                }}
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-1">
                    <MediaImage
                      id={displayMediaId}
                      fallbackId={selectedId}
                      variant="artwork"
                      alt={displayName}
                      className="size-full"
                      eager
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex min-w-0 items-baseline gap-1">
                        <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                          {displayDexNumber}
                        </span>
                        <h3 className="truncate text-sm font-bold text-[var(--dex-text)]">
                          {displayName}
                        </h3>
                      </div>
                      <Link
                        to={detailUrl}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap text-sky-700 dark:text-sky-300"
                      >
                        图鉴
                        <ArrowUpRight className="size-2.5" />
                      </Link>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {targetInfo.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                      {targetInfo.isUltraBeast && (
                        <span className="rounded-full bg-violet-100 px-1.5 py-0 text-[9.5px] font-bold text-violet-900 dark:bg-violet-950/70 dark:text-violet-200">
                          究极异兽
                        </span>
                      )}
                      {targetInfo.isMoonStoneFamily && (
                        <span className="rounded-full bg-indigo-100 px-1.5 py-0 text-[9.5px] font-bold text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-200">
                          月之石链
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {availableForms.length > 1 && (
                  <div className="android-no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-[var(--dex-border)]/70 pt-2">
                    {availableForms.map((form, idx) => {
                      const active = activeForm?.key === form.key
                      return (
                        <button
                          key={form.key}
                          type="button"
                          onClick={() => setSelectedFormKey(idx === 0 ? 'default' : form.key)}
                          className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                            active
                              ? 'border-sky-600 bg-sky-600 text-white'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)]'
                          }`}
                        >
                          {getFormPillLabel(form, currentDetail?.nameZh ?? '', idx === 0)}
                        </button>
                      )
                    })}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-1.5">
                  <div className="rounded-lg border border-[var(--dex-border)]/75 bg-[var(--dex-panel-bg)]/85 px-2 py-1 text-center">
                    <span className="block text-[9.5px] text-[var(--dex-text-muted)]">捕获率</span>
                    <span className="lg-num text-xs font-bold text-[var(--dex-text)]">
                      {targetInfo.catchRate}
                      <span className="text-[9.5px] font-normal text-[var(--dex-text-muted)]">/255</span>
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--dex-border)]/75 bg-[var(--dex-panel-bg)]/85 px-2 py-1 text-center">
                    <span className="block text-[9.5px] text-[var(--dex-text-muted)]">体重</span>
                    <span className="lg-num text-xs font-bold text-[var(--dex-text)]">
                      {targetInfo.weightKg.toFixed(1)}kg
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--dex-border)]/75 bg-[var(--dex-panel-bg)]/85 px-2 py-1 text-center">
                    <span className="block text-[9.5px] text-[var(--dex-text-muted)]">速度</span>
                    <span className="lg-num text-xs font-bold text-[var(--dex-text)]">
                      {targetInfo.baseSpeed}
                      {targetInfo.baseSpeed >= 100 && (
                        <span className="ml-0.5 text-[9.5px] text-amber-600 dark:text-amber-400">4×</span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* 4. 血量滑块与异常状态紧凑卡 */}
            <section className="flex flex-col gap-3 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
              {/* 血量 */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                    <Heart className="size-3.5 text-rose-500" />
                    目标剩余 HP
                  </h2>
                  <span className="lg-num text-xs font-bold text-[var(--dex-text)]">
                    {isOneHp
                      ? `1 / ${simulation.estimatedMaxHp} HP（刀背打）`
                      : `${simulation.currentHp} / ${simulation.estimatedMaxHp} HP（${Math.round(hpPercent)}%）`}
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                  <div
                    className="h-full rounded-full transition-all duration-150"
                    style={{
                      width: `${Math.max(isOneHp ? 2 : displayedHpPct, 2)}%`,
                      backgroundColor: hpBarColor,
                    }}
                  />
                </div>

                <RangeSlider
                  label="血量百分比"
                  min={1}
                  max={100}
                  step={1}
                  value={isOneHp ? 1 : hpPercent}
                  onChange={handleHpSliderChange}
                  color={hpBarColor}
                  showValue={false}
                />

                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { key: 'one', label: '1 HP' },
                      { key: 25, label: '25% 红' },
                      { key: 50, label: '50% 黄' },
                      { key: 100, label: '100% 满' },
                    ] as const
                  ).map((preset) => {
                    const active =
                      preset.key === 'one'
                        ? isOneHp
                        : !isOneHp && hpPercent === preset.key
                    return (
                      <button
                        key={String(preset.key)}
                        type="button"
                        onClick={() => handleApplyHpPreset(preset.key)}
                        aria-pressed={active}
                        className={`h-8 cursor-pointer rounded-xl border px-1 text-xs font-bold whitespace-nowrap transition-colors ${
                          active
                            ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)]'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="h-px bg-[var(--dex-border)]/70" />

              {/* 异常状态 2×2 */}
              <div className="flex flex-col gap-1.5">
                <h2 className="flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                  <Flame className="size-3.5 text-amber-500" />
                  异常状态
                </h2>
                <div className="grid grid-cols-2 gap-1.5">
                  {statusButtons.map((btn) => {
                    const IconComp = btn.icon
                    const active =
                      btn.value === 'paralysis'
                        ? status === 'paralysis' || status === 'burn' || status === 'poison'
                        : status === btn.value
                    return (
                      <button
                        key={btn.value}
                        type="button"
                        onClick={() => setStatus(btn.value)}
                        aria-pressed={active}
                        className={`flex min-h-10 cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 text-left transition-colors ${
                          active
                            ? 'border-sky-600 bg-sky-600/12 text-sky-900 dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text)]'
                        }`}
                      >
                        <span className="flex items-center gap-1 text-xs font-bold whitespace-nowrap">
                          <IconComp className="size-3.5 shrink-0" />
                          {btn.label}
                        </span>
                        <span className="lg-num shrink-0 rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10.5px] font-bold whitespace-nowrap dark:bg-white/[0.1]">
                          {btn.bonusText}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </section>

            {/* 5. 回合数、等级与环境条件紧凑卡 */}
            <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
              {/* 战斗回合 */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold whitespace-nowrap text-[var(--dex-text)]">
                  战斗回合
                </span>
                <div className="android-no-scrollbar flex items-center gap-1 overflow-x-auto">
                  {[
                    { value: 1, label: '1回合' },
                    { value: 5, label: '5回合' },
                    { value: 11, label: '11+(封顶)' },
                  ].map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setTurn(item.value)}
                      className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${
                        turn === item.value
                          ? 'border-sky-600 bg-sky-600 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label="减少回合数"
                    onClick={() => setTurn((t) => Math.max(1, t - 1))}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]"
                  >
                    <Minus className="size-3" />
                  </button>
                  <span className="lg-num w-6 text-center text-xs font-bold text-[var(--dex-text)]">
                    {turn}
                  </span>
                  <button
                    type="button"
                    aria-label="增加回合数"
                    onClick={() => setTurn((t) => Math.min(99, t + 1))}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]"
                  >
                    <Plus className="size-3" />
                  </button>
                </div>
              </div>

              {/* 等级双列 */}
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between gap-1.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 px-2.5 py-1.5">
                  <span className="text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                    目标 Lv
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={targetLevel}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10)
                      if (Number.isFinite(n)) setTargetLevel(Math.min(100, Math.max(1, n)))
                    }}
                    className="lg-num h-7 w-14 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1.5 text-center text-xs font-bold outline-none"
                  />
                </label>
                <label className="flex items-center justify-between gap-1.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 px-2.5 py-1.5">
                  <span className="text-[11px] font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                    我方 Lv
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={playerLevel}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10)
                      if (Number.isFinite(n)) setPlayerLevel(Math.min(100, Math.max(1, n)))
                    }}
                    className="lg-num h-7 w-14 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-1.5 text-center text-xs font-bold outline-none"
                  />
                </label>
              </div>

              {/* 遭遇地形三选一 */}
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { value: 'land', label: '陆地/草丛' },
                    { value: 'water', label: '水面/水下' },
                    { value: 'fishing', label: '钓鱼遭遇' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setWaterMode(opt.value)}
                    aria-pressed={waterMode === opt.value}
                    className={`h-8 cursor-pointer rounded-xl border px-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      waterMode === opt.value
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* 环境与暴击开关 */}
              <div className="flex flex-col gap-2 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-2.5">
                <Switch
                  checked={isNightOrCave}
                  onChange={setIsNightOrCave}
                  label="夜晚 / 洞窟（黑暗球）"
                />
                <div className="h-px bg-[var(--dex-border)]/60" />
                <Switch
                  checked={isAlreadyCaught}
                  onChange={(checked) => {
                    setCaughtOverrideDirty(true)
                    setIsAlreadyCaught(checked)
                  }}
                  label="图鉴已登录（重复球）"
                />
                <div className="h-px bg-[var(--dex-border)]/60" />
                <Switch
                  checked={!targetInfo.genderless && isOppositeGender}
                  disabled={Boolean(targetInfo.genderless)}
                  onChange={setIsOppositeGender}
                  label={targetInfo.genderless ? '同物种异性（无性别不可用）' : '同物种异性（甜蜜球 8×）'}
                />
                {genGroup === 'gen8-9' && (
                  <>
                    <div className="h-px bg-[var(--dex-border)]/60" />
                    <Switch
                      checked={hasCatchingCharm}
                      onChange={setHasCatchingCharm}
                      label="持有捕获护符（暴击 ×2）"
                    />
                  </>
                )}
              </div>

              {/* 暴击图鉴档位紧凑行 */}
              {activeGenMeta.supportsCritical && (
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 text-[11px] font-semibold whitespace-nowrap text-[var(--dex-text-muted)]">
                    图鉴暴击档
                  </span>
                  <select
                    aria-label="已收服图鉴数档位"
                    value={currentDexTier.id}
                    onChange={(e) => {
                      const tier = POKEDEX_TIER_OPTIONS.find((t) => t.id === e.target.value)
                      if (tier) {
                        setDexCountManual(true)
                        setPokedexCaughtCount(tier.representativeCount)
                      }
                    }}
                    className="h-8 min-w-0 flex-1 cursor-pointer rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 text-xs font-semibold text-[var(--dex-text)] outline-none"
                  >
                    {POKEDEX_TIER_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </section>

            {/* 6. 最佳推荐 Top 3 + 全量 23 种球对比排行 */}
            <div ref={resultsSectionRef} className="flex flex-col gap-2.5 scroll-mt-32">
              {targetInfo.isUltraBeast && (
                <div className="flex items-center gap-2 rounded-2xl border border-violet-400/60 bg-violet-50/90 px-3 py-2 text-[11.5px] text-violet-950 dark:border-violet-500/45 dark:bg-violet-950/45 dark:text-violet-100">
                  <Sparkles className="size-3.5 shrink-0 text-violet-600 dark:text-violet-300" />
                  <span>
                    <strong>究极异兽抗性：</strong>除究极球(×5)与大师球外，其余球倍率降至 ×0.1。
                  </span>
                </div>
              )}

              {hasGhostType && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-indigo-300/70 bg-indigo-50/80 px-3 py-2 text-[11.5px] text-indigo-950 dark:border-indigo-500/40 dark:bg-indigo-950/35 dark:text-indigo-100">
                  <span>
                    <strong>幽灵系免疫点到为止</strong>，可搭浸水/识破/胆量。
                  </span>
                  <Link
                    to="/moves?tab=combo&preset=catch-ghost"
                    className="shrink-0 font-bold whitespace-nowrap text-indigo-700 dark:text-indigo-300"
                  >
                    工具人 →
                  </Link>
                </div>
              )}

              {/* Top 3 最佳推荐（横向精简卡片列表） */}
              <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                  <Crown className="size-4 text-amber-500" />
                  Top 3 实战球种推荐
                </h2>
                <div className="flex flex-col gap-2">
                  {simulation.topRecommendations.map((rec, index) => {
                    const isFirst = index === 0
                    return (
                      <article
                        key={rec.meta.id}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border p-2.5 ${
                          isFirst
                            ? 'border-amber-400/80 bg-amber-50/60 dark:border-amber-500/50 dark:bg-amber-950/30'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <PokeballIcon meta={rec.meta} size={32} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-1.5 py-0 text-[9.5px] font-bold whitespace-nowrap ${
                                  isFirst
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-black/10 text-[var(--dex-text-muted)] dark:bg-white/12'
                                }`}
                              >
                                #{index + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => openItem(rec.meta.nameZh)}
                                className="truncate text-xs font-bold text-[var(--dex-text)]"
                              >
                                {rec.meta.nameZh}
                              </button>
                              <span className="lg-num shrink-0 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                                {rec.modifierText}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[10.5px] text-[var(--dex-text-muted)]">
                              {rec.recommendReason}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="lg-num text-base font-extrabold leading-tight text-[var(--dex-text)]">
                            {formatChancePercent(rec.totalChance)}
                          </div>
                          <div className="lg-num text-[10px] whitespace-nowrap text-[var(--dex-text-muted)]">
                            90%带{formatBallCount(rec.ballsFor90)} · 均{formatExpectedBalls(rec.expectedBalls)}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>

              {/* 全量 23 种球横向对比 */}
              <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[var(--dex-text)]">
                    全量精灵球对比（{filteredResults.length}/{simulation.results.length}）
                  </h2>
                </div>

                {/* 单行横向分类筛选条 */}
                <div className="android-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {(Object.keys(CATEGORY_LABELS) as BallCategoryFilter[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'border-sky-600 bg-sky-600 text-white'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setOnlyBoosted((v) => !v)}
                    className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                      onlyBoosted
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                    }`}
                  >
                    仅看加成
                  </button>
                </div>

                <div className="flex flex-col divide-y divide-[var(--dex-border)]/70">
                  {filteredResults.map((row) => (
                    <BallComparisonRow
                      key={row.meta.id}
                      row={row}
                      rank={simulation.results.findIndex((r) => r.meta.id === row.meta.id) + 1}
                      supportsCritical={activeGenMeta.supportsCritical}
                      compact
                    />
                  ))}
                  {filteredResults.length === 0 && (
                    <div className="py-6 text-center text-xs text-[var(--dex-text-muted)]">
                      当前筛选无符合球种，试试切回「全部球种」。
                    </div>
                  )}
                </div>
              </section>

              {/* 底部抓宠工具人联动横向卡 */}
              <section className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3">
                <h2 className="flex items-center gap-1.5 text-xs font-bold text-[var(--dex-text)]">
                  <Swords className="size-3.5 text-sky-600 dark:text-sky-400" />
                  抓宠搭档速配 · 招式工坊
                </h2>
                <div className="android-no-scrollbar flex items-stretch gap-2 overflow-x-auto pb-0.5">
                  {CATCH_WORKSHOP_PRESETS.map((preset) => {
                    const highlightGhost = preset.id === 'catch-ghost' && hasGhostType
                    return (
                      <Link
                        key={preset.id}
                        to={preset.to}
                        className={`flex w-48 shrink-0 flex-col justify-between gap-1 rounded-xl border p-2.5 ${
                          highlightGhost
                            ? 'border-indigo-400/80 bg-indigo-50/75 dark:border-indigo-500/55 dark:bg-indigo-950/40'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-bold text-[var(--dex-text)]">
                            {preset.emoji} {preset.label}
                          </span>
                          <ArrowUpRight className="size-3.5 shrink-0 text-[var(--dex-text-muted)]" />
                        </div>
                        <p className="line-clamp-2 text-[10.5px] leading-snug text-[var(--dex-text-muted)]">
                          {preset.desc}
                        </p>
                      </Link>
                    )
                  })}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部标题与世代口径切换 */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-4 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <GlassButton asChild size="lg" icon={<ArrowLeft />} iconPosition="start">
            <Link to="/">返回图鉴</Link>
          </GlassButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight sm:text-xl">捕获率模拟器</h1>
              <span className="lg-num rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--dex-text-muted)]">
                23 种精灵球 · 全世代官方公式
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--dex-text-muted)]">
              实时核算普通摇晃与暴击捕获综合概率、50% / 90% / 95% 稳抓耗球数及最优球种排行
            </p>
          </div>
        </div>

        <div className="max-w-full overflow-x-auto overflow-y-hidden sm:overflow-visible">
          <GlassTabs<CatchGenGroup>
            aria-label="捕获公式世代切换"
            value={genGroup}
            onValueChange={setGenGroup}
            size="md"
            className="max-w-full [&_[role=radio]]:!px-2.5 sm:[&_[role=radio]]:!px-3.5"
            options={CATCH_GEN_OPTIONS.map((opt) => ({
              value: opt.value,
              label: opt.shortLabel,
              'aria-label': `${opt.label} 捕获公式`,
            }))}
          />
        </div>
      </header>

      {/* 当前世代公式摘要条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 px-4 py-2 text-xs text-[var(--dex-text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <Info className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
          <strong className="font-semibold text-[var(--dex-text)]">{activeGenMeta.label}：</strong>
          <span>{activeGenMeta.formulaSummary}</span>
        </span>
        {activeGenMeta.supportsCritical && (
          <span className="lg-num rounded-full border border-violet-300/70 bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-800 dark:border-violet-500/40 dark:bg-violet-950/50 dark:text-violet-200">
            当前暴击倍率 ×{simulation.dexCritMultiplier.toFixed(1)}
          </span>
        )}
      </div>

      {indexLoading && items.length === 0 ? (
        <section className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/90 p-8 text-center">
          <Target className="size-8 animate-pulse text-red-500/75" />
          <p className="text-sm font-semibold text-[var(--dex-text)]">正在载入全图鉴捕获档案…</p>
        </section>
      ) : indexError && items.length === 0 ? (
        <section className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-rose-300/70 bg-rose-50/75 p-8 text-center dark:border-rose-500/40 dark:bg-rose-950/35">
          <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{indexError}</p>
          <GlassButton icon={<RefreshCw />} onClick={() => void loadIndex(true)}>
            重新加载
          </GlassButton>
        </section>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[400px_minmax(0,1fr)]">
          {/* 左侧：目标选择与战况操控台 */}
          <aside className="flex flex-col gap-4">
            {/* 1. 目标宝可梦卡片与实时搜索 */}
            <section className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                  <Target className="size-4 text-red-500" />
                  目标宝可梦
                </h2>
                <Link
                  to={detailUrl}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold text-sky-700 transition-colors hover:border-sky-400 hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-sky-950/40"
                >
                  查看图鉴档案
                  <ArrowUpRight className="size-3" />
                </Link>
              </div>

              {/* 搜索输入 + 快捷热门下拉 */}
              <div ref={searchBoxRef} className="relative flex flex-col gap-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[var(--dex-text-muted)]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onFocus={() => setSearchFocused(true)}
                      onChange={(e) => {
                        setSearchQuery(e.target.value)
                        setSearchFocused(true)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setSearchQuery('')
                          setSearchFocused(false)
                        } else if (e.key === 'Enter' && searchMatches.length > 0) {
                          e.preventDefault()
                          handlePickSearchEntry(searchMatches[0].entry)
                        }
                      }}
                      placeholder="搜名称 / 编号 / 形态（如 超梦、铁火辉夜）"
                      aria-label="搜索目标宝可梦或形态"
                      className="h-11 w-full rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] pr-8 pl-10 text-sm outline-none placeholder:text-[var(--dex-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        aria-label="清空搜索词"
                        onClick={() => setSearchQuery('')}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--dex-text-muted)] hover:bg-black/5 hover:text-[var(--dex-text)] dark:hover:bg-white/10"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <GlassSelect
                    label="热门目标快捷选"
                    placeholder="热门目标"
                    options={featuredOptions}
                    value={String(selectedId)}
                    onValueChange={handleSelectQuickPokemon}
                    className="w-full sm:w-40 [&>*:first-child]:sr-only [&_button]:!h-11 [&_button]:!text-xs"
                  />
                </div>

                {/* 搜索联想浮层 */}
                {searchFocused && searchQuery.trim().length > 0 && (
                  <div className="absolute top-full right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] shadow-xl">
                    {searchMatches.length > 0 ? (
                      <ul className="dex-scroll max-h-72 divide-y divide-[var(--dex-border)]/70 overflow-y-auto">
                        {searchMatches.map(({ entry }) => (
                          <li key={`${entry.id}:${entry.formKey}`}>
                            <button
                              type="button"
                              onClick={() => handlePickSearchEntry(entry)}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <MediaImage
                                  id={entry.mediaId}
                                  fallbackId={entry.id}
                                  variant="artwork"
                                  alt={entry.displayName}
                                  className="size-9 shrink-0 rounded-xl bg-[var(--dex-panel-subtle)] p-0.5"
                                  eager
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="lg-num font-mono text-[11px] text-[var(--dex-text-muted)]">
                                      {entry.dexNumber}
                                    </span>
                                    <span className="truncate font-semibold text-[var(--dex-text)]">
                                      {entry.displayName}
                                    </span>
                                  </div>
                                  <span className="block truncate text-[11px] text-[var(--dex-text-muted)]">
                                    {entry.nameEn} · 速度 {entry.baseStats.spe}
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                {entry.types.map((t) => (
                                  <TypeBadge key={t} type={t} size="sm" />
                                ))}
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="px-4 py-4 text-center text-xs text-[var(--dex-text-muted)]">
                        未找到匹配宝可梦，试试输入全国编号（如 150）或形态名称。
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 当前目标立绘与真实核心参数 */}
              <div
                className="relative overflow-hidden rounded-2xl border border-[var(--dex-border)] p-3.5"
                style={{
                  backgroundImage: `radial-gradient(circle at 88% 18%, ${accentHex}24 0%, transparent 62%)`,
                }}
              >
                <div className="flex items-center gap-3.5">
                  <div className="relative flex size-22 shrink-0 items-center justify-center rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/85 p-1.5">
                    <MediaImage
                      id={displayMediaId}
                      fallbackId={selectedId}
                      variant="artwork"
                      alt={displayName}
                      className="size-full"
                      eager
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="lg-num font-mono text-xs font-semibold text-[var(--dex-text-muted)]">
                        {displayDexNumber}
                      </span>
                      <h3 className="truncate text-base font-bold text-[var(--dex-text)]">
                        {displayName}
                      </h3>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {targetInfo.types.map((t) => (
                        <TypeBadge key={t} type={t} size="sm" />
                      ))}
                      {targetInfo.isUltraBeast && (
                        <span className="rounded-full border border-violet-400/70 bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-900 dark:border-violet-500/50 dark:bg-violet-950/70 dark:text-violet-200">
                          究极异兽
                        </span>
                      )}
                      {targetInfo.isMoonStoneFamily && (
                        <span className="rounded-full border border-indigo-400/70 bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-900 dark:border-indigo-500/50 dark:bg-indigo-950/70 dark:text-indigo-200">
                          月之石链
                        </span>
                      )}
                      {targetInfo.genderless && (
                        <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)]">
                          无性别
                        </span>
                      )}
                    </div>
                    {detailLoading && (
                      <p className="mt-1.5 text-[11px] text-[var(--dex-text-muted)]">
                        正在同步该物种精确捕获率与体重…
                      </p>
                    )}
                    {detailError && (
                      <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                        {detailError}
                      </p>
                    )}
                  </div>
                </div>

                {/* 多形态切换胶囊 */}
                {availableForms.length > 1 && (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[var(--dex-border)]/70 pt-2.5">
                    {availableForms.map((form, idx) => {
                      const active = activeForm?.key === form.key
                      return (
                        <button
                          key={form.key}
                          type="button"
                          onClick={() => setSelectedFormKey(idx === 0 ? 'default' : form.key)}
                          aria-pressed={active}
                          className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                          }`}
                        >
                          {getFormPillLabel(form, currentDetail?.nameZh ?? '', idx === 0)}
                        </button>
                      )
                    })}
                  </div>
                )}

                {/* 四大核心捕获数值 */}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/80 px-2.5 py-2">
                    <span className="block text-[10px] text-[var(--dex-text-muted)]">基础捕获率</span>
                    <span className="lg-num text-sm font-bold text-[var(--dex-text)]">
                      {targetInfo.catchRate}
                      <span className="ml-1 text-[10px] font-normal text-[var(--dex-text-muted)]">
                        /255
                      </span>
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/80 px-2.5 py-2">
                    <span className="block text-[10px] text-[var(--dex-text-muted)]">
                      体重（沉重球）
                    </span>
                    <span className="lg-num text-sm font-bold text-[var(--dex-text)]">
                      {targetInfo.weightKg.toFixed(1)}
                      <span className="ml-0.5 text-[10px] font-normal text-[var(--dex-text-muted)]">
                        kg
                      </span>
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--dex-border)]/80 bg-[var(--dex-panel-bg)]/80 px-2.5 py-2">
                    <span className="block text-[10px] text-[var(--dex-text-muted)]">
                      速度（速度球）
                    </span>
                    <span className="lg-num text-sm font-bold text-[var(--dex-text)]">
                      {targetInfo.baseSpeed}
                      {targetInfo.baseSpeed >= 100 && (
                        <span className="ml-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          4×
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. 目标剩余血量与异常状态 */}
            <section className="flex flex-col gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs">
              {/* 血量条 + 滑条 + 一键按钮 */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                    <Heart className="size-4 text-rose-500" />
                    目标剩余 HP
                  </h2>
                  <span className="lg-num text-xs font-bold text-[var(--dex-text)]">
                    {isOneHp ? (
                      <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-rose-600 dark:text-rose-300">
                        1 / {simulation.estimatedMaxHp} HP（刀背打）
                      </span>
                    ) : (
                      <span>
                        {simulation.currentHp} / {simulation.estimatedMaxHp} HP（{Math.round(hpPercent)}%）
                      </span>
                    )}
                  </span>
                </div>

                {/* 游戏感血条预览 */}
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${Math.max(isOneHp ? 2 : displayedHpPct, 2)}%`,
                      backgroundColor: hpBarColor,
                    }}
                  />
                </div>

                <RangeSlider
                  label="血量百分比"
                  min={1}
                  max={100}
                  step={1}
                  value={isOneHp ? 1 : hpPercent}
                  onChange={handleHpSliderChange}
                  color={hpBarColor}
                  showValue={false}
                />

                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { key: 'one', label: '1 HP 刀背打' },
                      { key: 25, label: '25% 红血' },
                      { key: 50, label: '50% 黄血' },
                      { key: 100, label: '100% 满血' },
                    ] as const
                  ).map((preset) => {
                    const active =
                      preset.key === 'one'
                        ? isOneHp
                        : !isOneHp && hpPercent === preset.key
                    return (
                      <button
                        key={String(preset.key)}
                        type="button"
                        onClick={() => handleApplyHpPreset(preset.key)}
                        aria-pressed={active}
                        className={`cursor-pointer rounded-xl border px-1.5 py-2 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'border-[var(--dex-accent)] bg-[var(--dex-accent)] text-[var(--dex-accent-contrast)] shadow-xs'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/75 text-[var(--dex-text)] hover:border-red-400/70'
                        }`}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="h-px bg-[var(--dex-border)]/70" />

              {/* 异常状态 */}
              <div className="flex flex-col gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)]">
                  <Flame className="size-4 text-amber-500" />
                  异常状态
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  {statusButtons.map((btn) => {
                    const IconComp = btn.icon
                    const active =
                      btn.value === 'paralysis'
                        ? status === 'paralysis' || status === 'burn' || status === 'poison'
                        : status === btn.value
                    return (
                      <button
                        key={btn.value}
                        type="button"
                        onClick={() => setStatus(btn.value)}
                        aria-pressed={active}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-sky-600 bg-sky-600/12 text-sky-900 dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/65 text-[var(--dex-text)] hover:border-sky-400/70'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold">
                            <IconComp className="size-3.5 shrink-0" />
                            <span>{btn.label}</span>
                          </div>
                          {btn.hint && (
                            <span className="mt-0.5 block text-[10px] text-pink-600 dark:text-pink-300">
                              {btn.hint}
                            </span>
                          )}
                        </div>
                        <span className="lg-num shrink-0 rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-bold dark:bg-white/[0.1]">
                          {btn.bonusText}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </section>

            {/* 3. 回合数、等级与战场场景条件 */}
            <section className="flex flex-col gap-4 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs">
              {/* 战斗回合数 */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[var(--dex-text)]">战斗回合数</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="减少回合数"
                      onClick={() => setTurn((t) => Math.max(1, t - 1))}
                      className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] hover:border-sky-400"
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={turn}
                      aria-label="当前战斗回合数"
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value, 10)
                        if (Number.isFinite(n)) setTurn(Math.min(99, Math.max(1, n)))
                      }}
                      className="lg-num h-7 w-14 rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-center text-xs font-bold outline-none focus-visible:border-sky-500"
                    />
                    <button
                      type="button"
                      aria-label="增加回合数"
                      onClick={() => setTurn((t) => Math.min(99, t + 1))}
                      className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] hover:border-sky-400"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { value: 1, label: '第 1 回合（先机球）' },
                    { value: 5, label: '第 5 回合' },
                    { value: 11, label: '第 11 回合（计时球封顶）' },
                  ].map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setTurn(item.value)}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        turn === item.value
                          ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 目标等级 & 我方等级 */}
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 p-2.5">
                  <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                    目标等级（巢穴球）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--dex-text-muted)]">Lv.</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={targetLevel}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value, 10)
                        if (Number.isFinite(n)) setTargetLevel(Math.min(100, Math.max(1, n)))
                      }}
                      className="lg-num h-8 w-full rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-sm font-bold outline-none focus-visible:border-sky-500"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 p-2.5">
                  <span className="text-[11px] font-medium text-[var(--dex-text-muted)]">
                    我方等级（等级球）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--dex-text-muted)]">Lv.</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={playerLevel}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value, 10)
                        if (Number.isFinite(n)) setPlayerLevel(Math.min(100, Math.max(1, n)))
                      }}
                      className="lg-num h-8 w-full rounded-lg border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] px-2 text-sm font-bold outline-none focus-visible:border-sky-500"
                    />
                  </div>
                </label>
              </div>
              <div className="-mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--dex-text-muted)]">
                <span className="lg-num">
                  等级比 {levelRatio.toFixed(1)}×（{levelBallPreview}）
                </span>
                <span>{targetLevel <= 30 ? `巢穴球生效（Lv.${targetLevel}）` : '巢穴球需目标 ≤ Lv.30'}</span>
              </div>

              <div className="h-px bg-[var(--dex-border)]/70" />

              {/* 环境与图鉴场景条件 */}
              <div className="flex flex-col gap-3">
                <h2 className="text-sm font-bold text-[var(--dex-text)]">场景与图鉴条件</h2>

                {/* 遭遇水域三选一 */}
                <div className="flex flex-col gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--dex-text-muted)]">
                    <Waves className="size-3.5 text-sky-500" />
                    遭遇地点（潜水球 / 诱饵球）
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { value: 'land', label: '陆地 / 草丛' },
                        { value: 'water', label: '水面 / 水下' },
                        { value: 'fishing', label: '钓鱼遭遇' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setWaterMode(opt.value)}
                        aria-pressed={waterMode === opt.value}
                        className={`cursor-pointer rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors ${
                          waterMode === opt.value
                            ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                            : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text)] hover:border-sky-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 开关组 */}
                <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Switch
                      checked={isNightOrCave}
                      onChange={setIsNightOrCave}
                      label="夜晚 / 洞窟场景"
                      description="触发黑暗球（Gen 7+ 为 3×，Gen 4–6 为 3.5×）"
                    />
                  </div>

                  <div className="h-px bg-[var(--dex-border)]/60" />

                  <div className="flex items-center justify-between gap-2">
                    <Switch
                      checked={isAlreadyCaught}
                      onChange={(checked) => {
                        setCaughtOverrideDirty(true)
                        setIsAlreadyCaught(checked)
                      }}
                      label="图鉴已登录该物种"
                      description={
                        !caughtOverrideDirty
                          ? `已自动同步本地收服状态（${caughtSet.has(selectedId) ? '已收服' : '未收服'}）`
                          : '手动模拟中，触发重复球 3.5× / 3×'
                      }
                    />
                  </div>

                  <div className="h-px bg-[var(--dex-border)]/60" />

                  <div className="flex items-center justify-between gap-2">
                    <Switch
                      checked={!targetInfo.genderless && isOppositeGender}
                      disabled={Boolean(targetInfo.genderless)}
                      onChange={setIsOppositeGender}
                      label="己方为同物种异性"
                      description={
                        targetInfo.genderless
                          ? '当前目标无性别，无法触发甜蜜球 8×'
                          : '触发甜蜜球顶格 8× 加成'
                      }
                    />
                  </div>
                </div>

                {/* 已收服图鉴数档位（Gen 5–9 暴击捕获） */}
                <div className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--dex-text)]">
                      暴击捕获图鉴档位
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDexCountManual(false)
                        setPokedexCaughtCount(caught.length)
                      }}
                      className="cursor-pointer text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-300"
                    >
                      同步本地（{caught.length} 只）
                    </button>
                  </div>

                  <GlassSelect
                    label="已收服图鉴数档位"
                    value={currentDexTier.id}
                    onValueChange={(tierId) => {
                      const tier = POKEDEX_TIER_OPTIONS.find((t) => t.id === tierId)
                      if (tier) {
                        setDexCountManual(true)
                        setPokedexCaughtCount(tier.representativeCount)
                      }
                    }}
                    options={POKEDEX_TIER_OPTIONS.map((t) => ({
                      value: t.id,
                      label: t.label,
                    }))}
                    className="w-full [&>*:first-child]:sr-only [&_button]:!h-10 [&_button]:!text-xs"
                  />

                  {genGroup === 'gen8-9' ? (
                    <Switch
                      checked={hasCatchingCharm}
                      onChange={setHasCatchingCharm}
                      label="持有捕获护符（暴击倍率 ×2）"
                      description="剑盾 / 朱紫后期护符，大幅提高单摇暴击概率"
                    />
                  ) : !activeGenMeta.supportsCritical ? (
                    <p className="text-[11px] text-[var(--dex-text-muted)]">
                      当前所选 {activeGenMeta.label} 尚未实装暴击捕获机制（Gen 5 起生效）。
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
          </aside>

          {/* 右侧：Top 3 最佳推荐 + 全量 23 种球对比排行 + 招式工坊语境联动 */}
          <main className="flex min-w-0 flex-col gap-4">
            {/* 特殊战况横幅（究极异兽抗性 / 幽灵系刀背打提示） */}
            {targetInfo.isUltraBeast && (
              <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-violet-400/60 bg-violet-50/90 px-4 py-3 text-xs text-violet-950 dark:border-violet-500/45 dark:bg-violet-950/45 dark:text-violet-100">
                <Sparkles className="size-4 shrink-0 text-violet-600 dark:text-violet-300" />
                <span>
                  <strong className="font-bold">究极异兽抗性已自动生效：</strong>
                  除「究极球（×5）」与「大师球（必中）」外，其他常规及战术球种对究极异兽倍率均强制降至{' '}
                  <strong className="lg-num">×0.1</strong>。
                </span>
              </div>
            )}

            {hasGhostType && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-300/70 bg-indigo-50/80 px-4 py-2.5 text-xs text-indigo-950 dark:border-indigo-500/40 dark:bg-indigo-950/35 dark:text-indigo-100">
                <span>
                  <strong className="font-bold">幽灵系实战提醒：</strong>
                  该目标免疫一般系「点到为止」，建议搭配「浸水 / 识破」或「胆量」特性留 1 血。
                </span>
                <Link
                  to="/moves?tab=combo&preset=catch-ghost"
                  className="inline-flex shrink-0 items-center gap-1 font-bold text-indigo-700 hover:underline dark:text-indigo-300"
                >
                  查抓幽灵系工具人
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            )}

            {/* 1. 最佳推荐 Top 3 球种高亮卡片 */}
            <section className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
                  <Crown className="size-4 text-amber-500" />
                  最佳推荐 Top 3 实战球种
                </h2>
                <span className="text-xs text-[var(--dex-text-muted)]">
                  已排除 1 颗限定的大师球 · 按综合单球捕获率与性价比排序
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {simulation.topRecommendations.map((rec, index) => {
                  const isFirst = index === 0
                  return (
                    <article
                      key={rec.meta.id}
                      className={`relative flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-shadow ${
                        isFirst
                          ? 'border-amber-400/80 bg-gradient-to-br from-amber-50/90 via-[var(--dex-panel-bg)] to-[var(--dex-panel-bg)] shadow-sm dark:border-amber-500/55 dark:from-amber-950/35 dark:via-[var(--dex-panel-bg)] dark:to-[var(--dex-panel-bg)]'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <PokeballIcon meta={rec.meta} size={42} />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                  isFirst
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-black/8 text-[var(--dex-text-muted)] dark:bg-white/12'
                                }`}
                              >
                                TOP {index + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => openItem(rec.meta.nameZh)}
                                title={`点击查看「${rec.meta.nameZh}」效果与获取途径`}
                                className="cursor-pointer text-sm font-bold text-[var(--dex-text)] underline decoration-[var(--dex-accent)]/40 decoration-dashed underline-offset-2 transition-colors hover:text-[var(--dex-accent)]"
                              >
                                {rec.meta.nameZh}
                              </button>
                            </div>
                            <span className="mt-0.5 block text-[11px] text-[var(--dex-text-muted)]">
                              {rec.meta.nameEn}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`lg-num shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold ${
                            rec.isTriggered
                              ? 'border-emerald-400/70 bg-emerald-50 text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200'
                              : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text-muted)]'
                          }`}
                        >
                          {rec.modifierText}
                        </span>
                      </div>

                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs text-[var(--dex-text-muted)]">单球综合概率</span>
                          <span className="lg-num text-2xl font-extrabold tracking-tight text-[var(--dex-text)]">
                            {formatChancePercent(rec.totalChance)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                          <div
                            className="h-full rounded-full transition-[width] duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(rec.totalChance * 100, 1.5))}%`,
                              backgroundColor: isFirst ? '#f59e0b' : '#0284c7',
                            }}
                          />
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                          <span className="text-[var(--dex-text-muted)]">
                            90% 稳抓建议带：
                            <strong className="lg-num ml-1 font-bold text-[var(--dex-text)]">
                              {formatBallCount(rec.ballsFor90)} 颗
                            </strong>
                          </span>
                          <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
                            均值 {formatExpectedBalls(rec.expectedBalls)} 颗
                          </span>
                        </div>
                      </div>

                      <p className="rounded-xl bg-black/[0.035] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--dex-text-muted)] dark:bg-white/[0.04]">
                        {rec.recommendReason}
                      </p>
                    </article>
                  )
                })}
              </div>

              {simulation.topRecommendations[0] &&
                simulation.topRecommendations[0].totalChance < 0.08 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/70 bg-amber-50/75 px-3.5 py-2 text-xs text-amber-950 dark:border-amber-600/40 dark:bg-amber-950/35 dark:text-amber-100">
                    <span>
                      当前条件下常规球成功率较低，推荐点击左侧「1 HP 刀背打」并施加「睡眠」状态，可令单球概率飙升数倍！
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOneHp(true)
                        setHpPercent(1)
                        setStatus('sleep')
                      }}
                      className="cursor-pointer rounded-full bg-amber-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
                    >
                      一键设 1 HP + 睡眠
                    </button>
                  </div>
                )}
            </section>

            {/* 2. 全量 23 种精灵球横向对比排行 */}
            <section className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h2 className="text-base font-bold text-[var(--dex-text)]">
                    全量精灵球横向对比（{filteredResults.length} / {simulation.results.length}）
                  </h2>
                  <p className="text-xs text-[var(--dex-text-muted)]">
                    按单球综合捕获率降序排列，紫色段为暴击捕获带来的额外胜率增益
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(Object.keys(CATEGORY_LABELS) as BallCategoryFilter[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      aria-pressed={categoryFilter === cat}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        categoryFilter === cat
                          ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setOnlyBoosted((v) => !v)}
                    aria-pressed={onlyBoosted}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      onlyBoosted
                        ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                        : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/70 text-[var(--dex-text-muted)] hover:text-[var(--dex-text)]'
                    }`}
                  >
                    仅看已触发加成
                  </button>
                </div>
              </div>

              {/* 桌面端列标题 */}
              <div className="hidden grid-cols-[minmax(170px,1.2fr)_88px_minmax(190px,1.5fr)_196px] items-center gap-3 rounded-2xl bg-[var(--dex-panel-subtle)]/70 px-3.5 py-2 text-[11px] font-semibold text-[var(--dex-text-muted)] lg:grid">
                <span>球种与条件</span>
                <span className="text-center">有效倍率</span>
                <span>单球综合捕获率（普通 + 暴击）</span>
                <span className="text-right">50% / 90% / 95% · 均值</span>
              </div>

              {/* 球种明细列表 */}
              <div className="flex flex-col divide-y divide-[var(--dex-border)]/75">
                {filteredResults.map((row) => (
                  <BallComparisonRow
                    key={row.meta.id}
                    row={row}
                    rank={simulation.results.findIndex((r) => r.meta.id === row.meta.id) + 1}
                    supportsCritical={activeGenMeta.supportsCritical}
                  />
                ))}
                {filteredResults.length === 0 && (
                  <div className="py-10 text-center text-xs text-[var(--dex-text-muted)]">
                    当前筛选条件下没有符合的球种，试试关闭「仅看已触发加成」或切回「全部球种」。
                  </div>
                )}
              </div>
            </section>

            {/* 3. 底部语境化联动条：招式工坊抓宠工具人预设 */}
            <section className="flex flex-col gap-3 rounded-3xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)]/95 p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--dex-text)]">
                  <Swords className="size-4 text-sky-600 dark:text-sky-400" />
                  抓宠搭档速配 · 一键联动招式工坊
                </h2>
                <Link
                  to={detailUrl}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline dark:text-sky-300"
                >
                  前往「{displayName}」详细档案
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                {CATCH_WORKSHOP_PRESETS.map((preset) => {
                  const highlightGhost = preset.id === 'catch-ghost' && hasGhostType
                  return (
                    <Link
                      key={preset.id}
                      to={preset.to}
                      className={`group flex flex-col justify-between gap-1.5 rounded-2xl border p-3.5 transition-colors ${
                        highlightGhost
                          ? 'border-indigo-400/80 bg-indigo-50/75 hover:border-indigo-500 dark:border-indigo-500/55 dark:bg-indigo-950/40'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/55 hover:border-sky-400 hover:bg-sky-50/40 dark:hover:bg-sky-950/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-sm font-bold text-[var(--dex-text)] group-hover:text-sky-700 dark:group-hover:text-sky-300">
                          <span aria-hidden>{preset.emoji}</span>
                          {preset.label}
                        </span>
                        {highlightGhost ? (
                          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            针对幽灵系
                          </span>
                        ) : (
                          <ArrowUpRight className="size-4 shrink-0 text-[var(--dex-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-sky-600 dark:group-hover:text-sky-300" />
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--dex-text-muted)]">
                        {preset.desc}
                      </p>
                    </Link>
                  )
                })}
              </div>
            </section>
          </main>
        </div>
      )}
    </div>
  )
}

function BallComparisonRow({
  row,
  rank,
  supportsCritical,
  compact = false,
}: {
  row: BallCatchResult
  rank: number
  supportsCritical: boolean
  compact?: boolean
}) {
  const { openItem } = useItemDialog()
  const normalPct = Math.min(100, Math.max(0, row.normalChance * 100))
  const totalPct = Math.min(100, Math.max(0, row.totalChance * 100))
  const critGainPct = Math.max(0, totalPct - normalPct)
  const isMaster = row.meta.id === 'master'

  if (compact) {
    return (
      <div className="flex flex-col gap-1.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="lg-num w-4 shrink-0 text-center font-mono text-[10.5px] font-semibold text-[var(--dex-text-muted)]">
              {rank}
            </span>
            <PokeballIcon meta={row.meta} size={28} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openItem(row.meta.nameZh)}
                  className="truncate text-xs font-bold text-[var(--dex-text)]"
                >
                  {row.meta.nameZh}
                </button>
                <span
                  className={`lg-num shrink-0 rounded-full border px-1.5 py-0 text-[10px] font-bold whitespace-nowrap ${
                    isMaster
                      ? 'border-violet-400/70 bg-violet-50 text-violet-800 dark:border-violet-500/45 dark:bg-violet-950/60 dark:text-violet-200'
                      : row.isUltraBeastPenalized || row.effectiveMultiplier < 1
                        ? 'border-rose-300/70 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200'
                        : row.isTriggered
                          ? 'border-emerald-400/70 bg-emerald-50 text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
                  }`}
                >
                  {row.modifierText}
                </span>
              </div>
              <p className="truncate text-[10.5px] text-[var(--dex-text-muted)]">
                {row.conditionNote}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div className="lg-num text-sm font-extrabold leading-tight text-[var(--dex-text)]">
              {formatChancePercent(row.totalChance)}
            </div>
            <div className="lg-num text-[10px] whitespace-nowrap text-[var(--dex-text-muted)]">
              90%带{formatBallCount(row.ballsFor90)} · 均{formatExpectedBalls(row.expectedBalls)}
            </div>
          </div>
        </div>

        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
          <div
            className="h-full transition-[width] duration-300"
            style={{
              width: `${normalPct}%`,
              backgroundColor: isMaster
                ? '#7c3aed'
                : row.isGuaranteed
                  ? '#10b981'
                  : row.isTriggered
                    ? '#0284c7'
                    : '#64748b',
            }}
          />
          {supportsCritical && critGainPct > 0 && (
            <div
              className="h-full bg-violet-500 transition-[width] duration-300"
              style={{ width: `${critGainPct}%` }}
            />
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 items-center gap-2.5 py-3 lg:grid-cols-[minmax(170px,1.2fr)_88px_minmax(190px,1.5fr)_196px] lg:gap-3">
      {/* 1. 球种与条件说明 */}
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="lg-num mt-2 w-5 shrink-0 text-center font-mono text-[11px] font-semibold text-[var(--dex-text-muted)]">
          {rank}
        </span>
        <PokeballIcon meta={row.meta} size={36} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => openItem(row.meta.nameZh)}
              title={`点击查看「${row.meta.nameZh}」效果与获取途径`}
              className="cursor-pointer text-sm font-bold text-[var(--dex-text)] underline decoration-[var(--dex-accent)]/40 decoration-dashed underline-offset-2 transition-colors hover:text-[var(--dex-accent)]"
            >
              {row.meta.nameZh}
            </button>
            {isMaster && (
              <span className="rounded-full bg-violet-600 px-1.5 py-0 text-[10px] font-bold text-white">
                必中
              </span>
            )}
            {row.isTriggered && !isMaster && (
              <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            {row.meta.extraEffect && (
              <span className="rounded-full border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] px-1.5 py-0 text-[10px] text-[var(--dex-text-muted)]">
                附加效果
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-[var(--dex-text-muted)]">
            {row.conditionNote}
          </p>
        </div>
      </div>

      {/* 2. 有效倍率 */}
      <div className="flex items-center justify-between gap-2 pl-7 lg:justify-center lg:pl-0">
        <span className="text-[11px] text-[var(--dex-text-muted)] lg:hidden">有效倍率</span>
        <span
          className={`lg-num inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
            isMaster
              ? 'border-violet-400/70 bg-violet-50 text-violet-800 dark:border-violet-500/45 dark:bg-violet-950/60 dark:text-violet-200'
              : row.isUltraBeastPenalized || row.effectiveMultiplier < 1
                ? 'border-rose-300/70 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200'
                : row.isTriggered
                  ? 'border-emerald-400/70 bg-emerald-50 text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text-muted)]'
          }`}
        >
          {row.modifierText}
        </span>
      </div>

      {/* 3. 单球综合概率进度条 + 暴击拆解 */}
      <div className="flex flex-col gap-1 pl-7 lg:pl-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className="lg-num text-sm font-extrabold text-[var(--dex-text)]">
            {formatChancePercent(row.totalChance)}
          </span>
          <span className="lg-num text-[11px] text-[var(--dex-text-muted)]">
            {isMaster
              ? '100% 锁球'
              : supportsCritical && critGainPct >= 0.01
                ? `普通 ${formatChancePercent(row.normalChance)} · 暴击 +${critGainPct.toFixed(2)}%`
                : supportsCritical && row.criticalCaptureChance > 0
                  ? `暴击成功 ${formatChancePercent(row.criticalCaptureChance)}`
                  : `普通摇晃 ${formatChancePercent(row.normalChance)}`}
          </span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
          <div
            className="h-full transition-[width] duration-300"
            style={{
              width: `${normalPct}%`,
              backgroundColor: isMaster
                ? '#7c3aed'
                : row.isGuaranteed
                  ? '#10b981'
                  : row.isTriggered
                    ? '#0284c7'
                    : '#64748b',
            }}
          />
          {critGainPct > 0 && (
            <div
              className="h-full bg-violet-500 transition-[width] duration-300"
              style={{ width: `${critGainPct}%` }}
              title={`暴击捕获增益 +${critGainPct.toFixed(2)}%`}
            />
          )}
        </div>
      </div>

      {/* 4. 50% / 90% / 95% 耗球数及期望均值 */}
      <div className="flex items-center justify-between gap-2 pl-7 text-xs lg:justify-end lg:pl-0">
        <span className="text-[11px] text-[var(--dex-text-muted)] lg:hidden">
          50% / 90% / 95% 耗球
        </span>
        <div className="flex items-center gap-1.5">
          <span
            title="达到 50% 累计捕获概率所需球数"
            className="lg-num rounded-lg bg-[var(--dex-panel-subtle)] px-1.5 py-1 text-[11px] font-semibold text-[var(--dex-text)]"
          >
            {formatBallCount(row.ballsFor50)}
          </span>
          <span
            title="达到 90% 累计捕获概率所需球数"
            className="lg-num rounded-lg bg-sky-500/12 px-1.5 py-1 text-[11px] font-bold text-sky-800 dark:bg-sky-500/20 dark:text-sky-200"
          >
            {formatBallCount(row.ballsFor90)}
          </span>
          <span
            title="达到 95% 累计捕获概率所需球数"
            className="lg-num rounded-lg bg-[var(--dex-panel-subtle)] px-1.5 py-1 text-[11px] font-semibold text-[var(--dex-text)]"
          >
            {formatBallCount(row.ballsFor95)}
          </span>
          <span
            title="平均期望耗球数（1 / p）"
            className="lg-num w-12 text-right text-[11px] text-[var(--dex-text-muted)]"
          >
            均 {formatExpectedBalls(row.expectedBalls)}
          </span>
        </div>
      </div>
    </div>
  )
}

export default CatchCalculatorPage
