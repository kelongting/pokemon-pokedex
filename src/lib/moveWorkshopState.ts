import { normalizeZhKey } from '@/lib/dataLoader'
import { getSpeciesForms } from '@/lib/pokemonSearch'
import type { MoveEntryDict, PokemonIndexItem } from '@/types/pokemon'

export const MOVES_WORKSHOP_DRAFT_KEY = 'pokedex:moves-workshop-draft'
export const MOVES_DRAFT_UPDATED_EVENT = 'pokedex:moves-draft-updated'
export const OPEN_MOVE_DIALOG_EVENT = 'pokedex:open-move-dialog'
export const OPEN_ABILITY_DIALOG_EVENT = 'pokedex:open-ability-dialog'

export const MAX_COMBO_SLOTS = 6

export type MoveSlotMethodFilter = 'all' | 'noEgg' | 'easyOnly'
export type MoveWorkshopSortBy = 'ease' | 'id' | 'total' | 'spe' | 'atk' | 'spa'
export type MoveWorkshopTab = 'catalog' | 'combo'

export interface MoveComboSlot {
  id: string
  moveNames: string[]
  methodFilter: MoveSlotMethodFilter
}

export interface MoveWorkshopDraft {
  gen: number | 'all'
  slots: MoveComboSlot[]
  ability?: string
  type?: string
  eggGroup?: string
  onlyCaught?: boolean
  showSmeargle?: boolean
  sortBy?: MoveWorkshopSortBy
}

export interface EggParentModeState {
  targetId: number
  targetPaddedId: string
  gen: number
  move: string
}

export interface MoveScenePreset {
  id: string
  emoji: string
  label: string
  description: string
  hint?: string
  ability?: string
  slots: Array<{
    moveNames: string[]
    methodFilter?: MoveSlotMethodFilter
  }>
}

export interface QuickMovePack {
  id: string
  label: string
  description: string
  moveNames?: string[]
  dynamic?: 'priorityAttack'
}

/** 标准 15 蛋群展示顺序（与中文玩家常见分类保持一致） */
export const EGG_GROUPS: readonly string[] = [
  '怪兽',
  '水中1',
  '虫',
  '飞行',
  '陆上',
  '妖精',
  '植物',
  '人型',
  '水中3',
  '矿物',
  '不定形',
  '水中2',
  '百变怪',
  '龙',
  '未发现',
]

export const MOVE_SCENE_PRESETS: MoveScenePreset[] = [
  {
    id: 'catch-all',
    emoji: '🎯',
    label: '万能抓宠工具人',
    description: '留 1 血 + 稳定异常控制，野外抓宠首选组合',
    slots: [
      { moveNames: ['点到为止'], methodFilter: 'all' },
      { moveNames: ['蘑菇孢子', '催眠术', '电磁波', '哈欠'], methodFilter: 'all' },
    ],
  },
  {
    id: 'catch-ghost',
    emoji: '👻',
    label: '抓幽灵系特化',
    description: '打破一般系免疫，稳定留 1 血捕捉幽灵系',
    hint: '可叠加胆量特性',
    slots: [
      { moveNames: ['点到为止'], methodFilter: 'all' },
      { moveNames: ['识破', '气味侦测', '浸水', '看破'], methodFilter: 'all' },
    ],
  },
  {
    id: 'catch-damp',
    emoji: '💥',
    label: '防自爆抓宠',
    description: '点到为止搭配湿气特性，彻底封锁自爆 / 大爆炸',
    ability: '湿气',
    slots: [{ moveNames: ['点到为止'], methodFilter: 'all' }],
  },
  {
    id: 'doubles-screens',
    emoji: '🛡️',
    label: '双打辅助开墙',
    description: '双墙减伤搭配控场干扰，稳固队伍防线',
    slots: [
      { moveNames: ['反射壁'], methodFilter: 'all' },
      { moveNames: ['光墙'], methodFilter: 'all' },
      { moveNames: ['挑衅', '顺风', '电磁波', '哈欠'], methodFilter: 'all' },
    ],
  },
  {
    id: 'doubles-speed',
    emoji: '⚡',
    label: '双打控速先手',
    description: '击掌奇袭拖回合，顺风 / 戏法空间 / 冻风夺取先手权',
    slots: [
      { moveNames: ['击掌奇袭'], methodFilter: 'all' },
      { moveNames: ['顺风', '戏法空间', '冻风'], methodFilter: 'all' },
    ],
  },
  {
    id: 'weather-pivot',
    emoji: '☀️',
    label: '天气 / 场地启动',
    description: '手动改天气后立刻中转退场，安全换上核心打手',
    slots: [
      { moveNames: ['大晴天', '求雨', '雪景', '沙暴'], methodFilter: 'all' },
      { moveNames: ['急速折返', '伏特替换', '抛下狠话', '冷笑话'], methodFilter: 'all' },
    ],
  },
]

export const QUICK_MOVE_PACKS: QuickMovePack[] = [
  {
    id: 'sleep',
    label: '睡眠控场',
    description: '主动令对手陷入睡眠的招式',
    moveNames: ['蘑菇孢子', '催眠粉', '催眠术', '暗黑洞', '恶魔之吻', '草笛', '唱歌', '哈欠', '古老之歌'],
  },
  {
    id: 'paralysis',
    label: '麻痹控场',
    description: '稳定施加麻痹减速的招式',
    moveNames: ['电磁波', '麻痹粉', '大蛇瞪眼', '蹭蹭脸颊', '电磁炮'],
  },
  {
    id: 'one-hp',
    label: '留 1 血',
    description: '点到为止 / 手下留情',
    moveNames: ['点到为止', '手下留情'],
  },
  {
    id: 'screens',
    label: '双墙 / 极光幕',
    description: '反射壁 / 光墙 / 极光幕',
    moveNames: ['反射壁', '光墙', '极光幕'],
  },
  {
    id: 'priority-atk',
    label: '先制攻击',
    description: '优先度 > 0 的攻击招式（不含变化/Z/极巨）',
    dynamic: 'priorityAttack',
  },
  {
    id: 'weather',
    label: '天气招式',
    description: '晴天 / 求雨 / 沙暴 / 雪景 / 冰雹',
    moveNames: ['大晴天', '求雨', '沙暴', '雪景', '冰雹'],
  },
  {
    id: 'pivot',
    label: '中转替换',
    description: '急速折返 / 伏特替换 / 抛下狠话等',
    moveNames: ['急速折返', '伏特替换', '快速折返', '抛下狠话', '冷笑话', '接棒', '断尾'],
  },
]

let slotSeq = 0

export function createSlotId(): string {
  slotSeq += 1
  return `slot-${Date.now().toString(36)}-${slotSeq}`
}

export function createEmptySlot(methodFilter: MoveSlotMethodFilter = 'all'): MoveComboSlot {
  return {
    id: createSlotId(),
    moveNames: [],
    methodFilter,
  }
}

export function createDefaultDraft(): MoveWorkshopDraft {
  return {
    gen: 9,
    slots: [createEmptySlot(), createEmptySlot()],
    sortBy: 'ease',
    onlyCaught: false,
    showSmeargle: false,
  }
}

/**
 * 通过已构建的 movesMap 将任意中文规范名、旧译别名、英/日名或编号归一到规范中文名。
 * 若 movesMap 中未找到则返回 null。
 */
export function resolveCanonicalMoveName(
  raw: string,
  movesMap: Map<string, MoveEntryDict>,
): string | null {
  const cleaned = raw.trim()
  if (!cleaned) return null
  const hit =
    movesMap.get(cleaned) ??
    movesMap.get(normalizeZhKey(cleaned))
  return hit ? hit.nameZh : null
}

/** 解析并去重槽位招式名数组（兼容旧译别名） */
export function normalizeMoveNamesList(
  names: string[],
  movesMap?: Map<string, MoveEntryDict>,
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of names) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const canonical = movesMap ? (resolveCanonicalMoveName(trimmed, movesMap) ?? trimmed) : trimmed
    if (!seen.has(canonical)) {
      seen.add(canonical)
      out.push(canonical)
    }
  }
  return out
}

/** 解析快捷机制招式包，返回已归一化的规范中文招式名列表 */
export function resolveQuickMovePackNames(
  pack: QuickMovePack,
  movesList: MoveEntryDict[],
  movesMap: Map<string, MoveEntryDict>,
): string[] {
  if (pack.dynamic === 'priorityAttack') {
    return movesList
      .filter(
        (m) =>
          m.priority > 0 &&
          !m.category.includes('变化') &&
          !m.isZMove &&
          !m.isMaxMove &&
          !m.isGmaxMove,
      )
      .map((m) => m.nameZh)
  }
  const names: string[] = []
  const seen = new Set<string>()
  for (const raw of pack.moveNames ?? []) {
    const resolved = resolveCanonicalMoveName(raw, movesMap)
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved)
      names.push(resolved)
    }
  }
  return names
}

function isValidMethodFilter(val: unknown): val is MoveSlotMethodFilter {
  return val === 'all' || val === 'noEgg' || val === 'easyOnly'
}

function isValidSortBy(val: unknown): val is MoveWorkshopSortBy {
  return val === 'ease' || val === 'id' || val === 'total' || val === 'spe' || val === 'atk' || val === 'spa'
}

export function parseGenValue(raw: string | number | null | undefined, fallback: number | 'all' = 9): number | 'all' {
  if (raw === 'all') return 'all'
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 9) return raw
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase()
    if (t === 'all') return 'all'
    const n = Number.parseInt(t, 10)
    if (Number.isInteger(n) && n >= 1 && n <= 9) return n
  }
  return fallback
}

export function normalizeDraft(raw: Partial<MoveWorkshopDraft> | null | undefined): MoveWorkshopDraft {
  const gen = parseGenValue(raw?.gen, 9)
  const rawSlots = Array.isArray(raw?.slots) ? raw.slots : []
  const slots: MoveComboSlot[] = rawSlots.slice(0, MAX_COMBO_SLOTS).map((s) => ({
    id: typeof s?.id === 'string' && s.id.trim() ? s.id.trim() : createSlotId(),
    moveNames: Array.isArray(s?.moveNames)
      ? Array.from(new Set(s.moveNames.map((n) => String(n ?? '').trim()).filter(Boolean)))
      : [],
    methodFilter: isValidMethodFilter(s?.methodFilter) ? s.methodFilter : 'all',
  }))
  if (slots.length === 0) {
    slots.push(createEmptySlot())
  }
  const sortBy = isValidSortBy(raw?.sortBy) ? raw.sortBy : 'ease'
  return {
    gen,
    slots,
    ability: raw?.ability?.trim() || undefined,
    type: raw?.type && raw.type !== 'all' ? raw.type.trim() : undefined,
    eggGroup: raw?.eggGroup && raw.eggGroup !== 'all' ? raw.eggGroup.trim() : undefined,
    onlyCaught: Boolean(raw?.onlyCaught),
    showSmeargle: Boolean(raw?.showSmeargle),
    sortBy,
  }
}

export function readDraftFromStorage(): MoveWorkshopDraft | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(MOVES_WORKSHOP_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MoveWorkshopDraft>
    if (!parsed || typeof parsed !== 'object') return null
    return normalizeDraft(parsed)
  } catch {
    return null
  }
}

export function writeDraftToStorage(draft: MoveWorkshopDraft): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(MOVES_WORKSHOP_DRAFT_KEY, JSON.stringify(draft))
    window.dispatchEvent(new CustomEvent(MOVES_DRAFT_UPDATED_EVENT))
  } catch {
    // 忽略隐私模式或配额异常
  }
}

export interface ParsedWorkshopUrl {
  tab: MoveWorkshopTab
  draft: MoveWorkshopDraft | null
  eggMode: EggParentModeState | null
  presetId: string | null
  hasExplicitFilter: boolean
}

/**
 * 解析招式工坊 URL 参数：
 * - 支持 `s` 重复参数（如 `s=点到为止&s=蘑菇孢子|催眠术`）及 `s1`~`s6` 兼容参数
 * - 支持 `mode=egg&target=0001&gen=9&move=剧毒`
 * - 若未提供显式筛选条件，则返回 hasExplicitFilter=false 以便上层回退到 sessionStorage 草稿
 */
export function parseWorkshopSearchParams(searchParams: URLSearchParams): ParsedWorkshopUrl {
  const tabParam = searchParams.get('tab')

  const mode = searchParams.get('mode')
  const targetRaw = searchParams.get('target')
  const eggMove = searchParams.get('move')?.trim() ?? ''
  let eggMode: EggParentModeState | null = null
  if (mode === 'egg' && targetRaw && eggMove) {
    const digits = targetRaw.replace(/\D+/g, '')
    const targetId = Number.parseInt(digits, 10)
    if (Number.isInteger(targetId) && targetId >= 1 && targetId <= 10000) {
      const genVal = parseGenValue(searchParams.get('gen'), 9)
      eggMode = {
        targetId,
        targetPaddedId: String(targetId).padStart(4, '0'),
        gen: genVal === 'all' ? 9 : genVal,
        move: eggMove,
      }
    }
  }

  const presetId = searchParams.get('preset')?.trim() || null
  const sValues = searchParams.getAll('s').filter((v) => v.trim().length > 0)
  const legacySlotValues: string[] = []
  for (let i = 1; i <= MAX_COMBO_SLOTS; i++) {
    const lv = searchParams.get(`s${i}`)
    if (lv && lv.trim()) legacySlotValues.push(lv.trim())
  }
  const combinedSlotParams = sValues.length > 0 ? sValues : legacySlotValues

  const ability = searchParams.get('ability')?.trim() || undefined
  const type = searchParams.get('type')?.trim() || undefined
  const eggGroup = searchParams.get('eggGroup')?.trim() || undefined
  const caught = searchParams.get('caught') === '1'
  const smeargle = searchParams.get('smeargle') === '1'
  const sortRaw = searchParams.get('sort')
  const genParam = searchParams.get('gen')

  const hasComboFilter = Boolean(
    presetId ||
      combinedSlotParams.length > 0 ||
      ability ||
      type ||
      eggGroup ||
      caught ||
      smeargle,
  )
  const tab: MoveWorkshopTab =
    tabParam === 'combo'
      ? 'combo'
      : tabParam === 'catalog'
        ? 'catalog'
        : eggMode || hasComboFilter
          ? 'combo'
          : 'catalog'
  // 纯 mode=egg 跳转（仅携带 target/gen/move）不应覆盖用户既有的反查草稿
  const hasExplicitFilter = hasComboFilter || Boolean(!eggMode && genParam && genParam.trim())

  if (!hasExplicitFilter) {
    return {
      tab,
      draft: null,
      eggMode,
      presetId,
      hasExplicitFilter: false,
    }
  }

  const gen = parseGenValue(genParam, 9)
  let slots: MoveComboSlot[] = []
  if (combinedSlotParams.length > 0) {
    slots = combinedSlotParams.slice(0, MAX_COMBO_SLOTS).map((raw) => {
      // 支持可选 `:noEgg` / `:easyOnly` 后缀写法
      const [namesPart, filterPart] = raw.split(':')
      const moveNames = namesPart
        .split('|')
        .map((x) => x.trim())
        .filter(Boolean)
      const methodFilter: MoveSlotMethodFilter = isValidMethodFilter(filterPart) ? filterPart : 'all'
      return {
        id: createSlotId(),
        moveNames: Array.from(new Set(moveNames)),
        methodFilter,
      }
    })
  } else if (presetId) {
    const preset = MOVE_SCENE_PRESETS.find((p) => p.id === presetId)
    if (preset) {
      slots = preset.slots.map((s) => ({
        id: createSlotId(),
        moveNames: [...s.moveNames],
        methodFilter: s.methodFilter ?? 'all',
      }))
    }
  }

  if (slots.length === 0) {
    slots = [createEmptySlot()]
  }

  const presetAbility =
    !ability && presetId
      ? MOVE_SCENE_PRESETS.find((p) => p.id === presetId)?.ability
      : undefined

  const draft = normalizeDraft({
    gen,
    slots,
    ability: ability ?? presetAbility,
    type,
    eggGroup,
    onlyCaught: caught,
    showSmeargle: smeargle,
    sortBy: isValidSortBy(sortRaw) ? sortRaw : 'ease',
  })

  return {
    tab,
    draft,
    eggMode,
    presetId,
    hasExplicitFilter: true,
  }
}

export function buildWorkshopSearchParams(
  draft: MoveWorkshopDraft,
  tab: MoveWorkshopTab,
  eggMode: EggParentModeState | null,
): URLSearchParams {
  const params = new URLSearchParams()
  if (tab === 'catalog') {
    return params
  }
  params.set('tab', 'combo')
  if (eggMode) {
    params.set('mode', 'egg')
    params.set('target', eggMode.targetPaddedId)
    params.set('gen', String(eggMode.gen))
    params.set('move', eggMode.move)
  } else {
    params.set('gen', String(draft.gen))
  }
  for (const slot of draft.slots) {
    if (slot.moveNames.length === 0) continue
    const names = slot.moveNames.join('|')
    params.append('s', slot.methodFilter !== 'all' ? `${names}:${slot.methodFilter}` : names)
  }
  if (draft.ability) params.set('ability', draft.ability)
  if (draft.type && draft.type !== 'all') params.set('type', draft.type)
  if (draft.eggGroup && draft.eggGroup !== 'all') params.set('eggGroup', draft.eggGroup)
  if (draft.onlyCaught) params.set('caught', '1')
  if (draft.showSmeargle) params.set('smeargle', '1')
  if (draft.sortBy && draft.sortBy !== 'ease') params.set('sort', draft.sortBy)
  return params
}

export function dispatchOpenMoveDialog(payload: {
  name?: string
  id?: number
  gen?: number | 'all'
}): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(OPEN_MOVE_DIALOG_EVENT, { detail: payload }))
}

export function dispatchOpenAbilityDialog(name: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(OPEN_ABILITY_DIALOG_EVENT, { detail: { name } }))
}

export function collectSortedEggGroups(items: PokemonIndexItem[]): string[] {
  const present = new Set<string>()
  for (const item of items) {
    for (const eg of item.eggGroups ?? []) {
      const cleaned = eg.trim()
      if (cleaned) present.add(cleaned)
    }
  }
  const ordered: string[] = []
  for (const eg of EGG_GROUPS) {
    if (present.has(eg) || present.size === 0) {
      ordered.push(eg)
      present.delete(eg)
    }
  }
  const rest = Array.from(present).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  return [...ordered, ...rest]
}

export function collectSortedAbilities(items: PokemonIndexItem[]): string[] {
  const set = new Set<string>()
  for (const item of items) {
    for (const form of getSpeciesForms(item)) {
      for (const ab of form.allAbilities) {
        const cleaned = ab.trim()
        if (cleaned && cleaned !== '未知') set.add(cleaned)
      }
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}

export function buildDraftSignature(draft: MoveWorkshopDraft): string {
  return JSON.stringify({
    gen: draft.gen,
    slots: draft.slots.map((s) => ({
      moveNames: s.moveNames,
      methodFilter: s.methodFilter,
    })),
    ability: draft.ability ?? '',
    type: draft.type ?? '',
    eggGroup: draft.eggGroup ?? '',
    onlyCaught: Boolean(draft.onlyCaught),
    showSmeargle: Boolean(draft.showSmeargle),
    sortBy: draft.sortBy ?? 'ease',
  })
}
