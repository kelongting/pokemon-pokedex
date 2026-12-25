import type { PokemonFormKind, PokemonTypeZh } from '@/types/pokemon'

export const ALL_TYPES: PokemonTypeZh[] = [
  '一般',
  '火',
  '水',
  '电',
  '草',
  '冰',
  '格斗',
  '毒',
  '地面',
  '飞行',
  '超能力',
  '虫',
  '岩石',
  '幽灵',
  '龙',
  '恶',
  '钢',
  '妖精',
]

export interface GenerationInfo {
  gen: number
  label: string
  shortLabel: string
  region: string
}

export const GENERATIONS: GenerationInfo[] = [
  { gen: 1, label: '第 1 世代 · 关都', shortLabel: '第 1 代', region: '关都' },
  { gen: 2, label: '第 2 世代 · 城都', shortLabel: '第 2 代', region: '城都' },
  { gen: 3, label: '第 3 世代 · 丰缘', shortLabel: '第 3 代', region: '丰缘' },
  { gen: 4, label: '第 4 世代 · 神奥', shortLabel: '第 4 代', region: '神奥' },
  { gen: 5, label: '第 5 世代 · 合众', shortLabel: '第 5 代', region: '合众' },
  { gen: 6, label: '第 6 世代 · 卡洛斯', shortLabel: '第 6 代', region: '卡洛斯' },
  { gen: 7, label: '第 7 世代 · 阿罗拉', shortLabel: '第 7 代', region: '阿罗拉' },
  { gen: 8, label: '第 8 世代 · 伽勒尔 / 洗翠', shortLabel: '第 8 代', region: '伽勒尔' },
  { gen: 9, label: '第 9 世代 · 帕底亚', shortLabel: '第 9 代', region: '帕底亚' },
]

export function getGenLabel(gen: number): string {
  return `第 ${gen} 世代`
}

export function getGenRegion(gen: number): string {
  return GENERATIONS.find((g) => g.gen === gen)?.region ?? ''
}

export interface TypeThemeStyle {
  hex: string
  bgLight: string
  textLight: string
  borderLight: string
  bgDark: string
  textDark: string
  borderDark: string
  softGlow: string
}

export const TYPE_STYLE_MAP: Record<PokemonTypeZh, TypeThemeStyle> = {
  一般: {
    hex: '#919AA2',
    bgLight: '#ECEFF1',
    textLight: '#374151',
    borderLight: '#CBD2D9',
    bgDark: '#2E343B',
    textDark: '#E5E7EB',
    borderDark: '#4B5563',
    softGlow: 'rgba(145, 154, 162, 0.24)',
  },
  火: {
    hex: '#EA580C',
    bgLight: '#FFEDD5',
    textLight: '#9A3412',
    borderLight: '#FDBA74',
    bgDark: '#431D0B',
    textDark: '#FED7AA',
    borderDark: '#9A3412',
    softGlow: 'rgba(234, 88, 12, 0.26)',
  },
  水: {
    hex: '#2563EB',
    bgLight: '#DBEAFE',
    textLight: '#1E40AF',
    borderLight: '#93C5FD',
    bgDark: '#12264A',
    textDark: '#BFDBFE',
    borderDark: '#1D4ED8',
    softGlow: 'rgba(37, 99, 235, 0.25)',
  },
  电: {
    hex: '#CA8A04',
    bgLight: '#FEF9C3',
    textLight: '#854D0E',
    borderLight: '#FDE047',
    bgDark: '#3A2B07',
    textDark: '#FEF08A',
    borderDark: '#A16207',
    softGlow: 'rgba(234, 179, 8, 0.27)',
  },
  草: {
    hex: '#16A34A',
    bgLight: '#DCFCE7',
    textLight: '#166534',
    borderLight: '#86EFAC',
    bgDark: '#10311F',
    textDark: '#BBF7D0',
    borderDark: '#15803D',
    softGlow: 'rgba(22, 163, 74, 0.25)',
  },
  冰: {
    hex: '#0891B2',
    bgLight: '#CFFAFE',
    textLight: '#155E75',
    borderLight: '#67E8F9',
    bgDark: '#0C2E38',
    textDark: '#A5F3FC',
    borderDark: '#0E7490',
    softGlow: 'rgba(6, 182, 212, 0.26)',
  },
  格斗: {
    hex: '#C2410C',
    bgLight: '#FEE2E2',
    textLight: '#991B1B',
    borderLight: '#FCA5A5',
    bgDark: '#3E1515',
    textDark: '#FECACA',
    borderDark: '#B91C1C',
    softGlow: 'rgba(194, 65, 12, 0.25)',
  },
  毒: {
    hex: '#9333EA',
    bgLight: '#F3E8FF',
    textLight: '#6B21A8',
    borderLight: '#D8B4FE',
    bgDark: '#2E1445',
    textDark: '#E9D5FF',
    borderDark: '#7E22CE',
    softGlow: 'rgba(147, 51, 234, 0.25)',
  },
  地面: {
    hex: '#B45309',
    bgLight: '#FEF3C7',
    textLight: '#92400E',
    borderLight: '#FCD34D',
    bgDark: '#36210B',
    textDark: '#FDE68A',
    borderDark: '#B45309',
    softGlow: 'rgba(180, 83, 9, 0.25)',
  },
  飞行: {
    hex: '#4F46E5',
    bgLight: '#E0E7FF',
    textLight: '#3730A3',
    borderLight: '#A5B4FC',
    bgDark: '#1C1E4A',
    textDark: '#C7D2FE',
    borderDark: '#4338CA',
    softGlow: 'rgba(99, 102, 241, 0.25)',
  },
  超能力: {
    hex: '#DB2777',
    bgLight: '#FCE7F3',
    textLight: '#9D174D',
    borderLight: '#F9A8D4',
    bgDark: '#40142C',
    textDark: '#FBCFE8',
    borderDark: '#BE185D',
    softGlow: 'rgba(219, 39, 119, 0.25)',
  },
  虫: {
    hex: '#65A30D',
    bgLight: '#ECFCCB',
    textLight: '#3F6212',
    borderLight: '#BEF264',
    bgDark: '#23310A',
    textDark: '#D9F99D',
    borderDark: '#4D7C0F',
    softGlow: 'rgba(101, 163, 13, 0.26)',
  },
  岩石: {
    hex: '#78716C',
    bgLight: '#F5F5F4',
    textLight: '#44403C',
    borderLight: '#D6D3D1',
    bgDark: '#2A2623',
    textDark: '#E7E5E4',
    borderDark: '#57534E',
    softGlow: 'rgba(120, 113, 108, 0.25)',
  },
  幽灵: {
    hex: '#5B21B6',
    bgLight: '#EDE9FE',
    textLight: '#4C1D95',
    borderLight: '#C4B5FD',
    bgDark: '#22153D',
    textDark: '#DDD6FE',
    borderDark: '#6D28D9',
    softGlow: 'rgba(91, 33, 182, 0.26)',
  },
  龙: {
    hex: '#1D4ED8',
    bgLight: '#E0E7FF',
    textLight: '#1E3A8A',
    borderLight: '#93C5FD',
    bgDark: '#13204F',
    textDark: '#BFDBFE',
    borderDark: '#2563EB',
    softGlow: 'rgba(29, 78, 216, 0.28)',
  },
  恶: {
    hex: '#334155',
    bgLight: '#E2E8F0',
    textLight: '#1E293B',
    borderLight: '#94A3B8',
    bgDark: '#1E2430',
    textDark: '#CBD5E1',
    borderDark: '#475569',
    softGlow: 'rgba(51, 65, 85, 0.28)',
  },
  钢: {
    hex: '#475569',
    bgLight: '#E2E8F0',
    textLight: '#334155',
    borderLight: '#CBD5E1',
    bgDark: '#222A35',
    textDark: '#E2E8F0',
    borderDark: '#64748B',
    softGlow: 'rgba(100, 116, 139, 0.25)',
  },
  妖精: {
    hex: '#E11D48',
    bgLight: '#FFE4E6',
    textLight: '#9F1239',
    borderLight: '#FDA4AF',
    bgDark: '#3E1420',
    textDark: '#FECDD3',
    borderDark: '#BE123C',
    softGlow: 'rgba(225, 29, 72, 0.24)',
  },
}

const TYPE_ALIAS: Record<string, PokemonTypeZh> = {
  一般: '一般',
  普通: '一般',
  normal: '一般',
  火: '火',
  fire: '火',
  水: '水',
  water: '水',
  电: '电',
  電: '电',
  electric: '电',
  草: '草',
  grass: '草',
  冰: '冰',
  ice: '冰',
  格斗: '格斗',
  格鬥: '格斗',
  斗: '格斗',
  鬥: '格斗',
  fighting: '格斗',
  毒: '毒',
  poison: '毒',
  地面: '地面',
  地: '地面',
  ground: '地面',
  飞行: '飞行',
  飛行: '飞行',
  飞: '飞行',
  飛: '飞行',
  flying: '飞行',
  超能力: '超能力',
  超能: '超能力',
  超: '超能力',
  psychic: '超能力',
  虫: '虫',
  蟲: '虫',
  bug: '虫',
  岩石: '岩石',
  岩: '岩石',
  rock: '岩石',
  幽灵: '幽灵',
  幽靈: '幽灵',
  ghost: '幽灵',
  龙: '龙',
  龍: '龙',
  dragon: '龙',
  恶: '恶',
  惡: '恶',
  dark: '恶',
  钢: '钢',
  鋼: '钢',
  steel: '钢',
  妖精: '妖精',
  fairy: '妖精',
}

export function normalizeTypeZh(raw: string | null | undefined): PokemonTypeZh | null {
  if (!raw) return null
  const cleaned = raw.trim().replace(/（属性）|\(属性\)|属性$/g, '').trim()
  if (!cleaned || cleaned.includes('{{{')) return null
  return TYPE_ALIAS[cleaned] ?? TYPE_ALIAS[cleaned.toLowerCase()] ?? null
}

export function getTypeStyle(rawType: string): TypeThemeStyle {
  const normalized = normalizeTypeZh(rawType)
  return normalized ? TYPE_STYLE_MAP[normalized] : TYPE_STYLE_MAP['一般']
}

export function getCategoryStyle(category: string): string {
  if (category.includes('物理') && category.includes('特殊')) {
    return 'bg-purple-100 text-purple-900 border-purple-300 dark:bg-purple-950/70 dark:text-purple-200 dark:border-purple-700'
  }
  if (category.includes('物理')) {
    return 'bg-orange-100 text-orange-900 border-orange-300 dark:bg-orange-950/70 dark:text-orange-200 dark:border-orange-700'
  }
  if (category.includes('特殊')) {
    return 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/70 dark:text-sky-200 dark:border-sky-700'
  }
  if (category.includes('变化')) {
    return 'bg-stone-100 text-stone-700 border-stone-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600'
  }
  return 'bg-transparent text-[var(--dex-text-muted)] border-[var(--dex-border)]'
}

/** 标准 18 属性进攻克制表（第 6 世代及以后规则）：attackType -> { defendType: multiplier } */
export const ATTACK_TYPE_CHART: Record<PokemonTypeZh, Partial<Record<PokemonTypeZh, number>>> = {
  一般: { 岩石: 0.5, 钢: 0.5, 幽灵: 0 },
  火: { 草: 2, 冰: 2, 虫: 2, 钢: 2, 火: 0.5, 水: 0.5, 岩石: 0.5, 龙: 0.5 },
  水: { 火: 2, 地面: 2, 岩石: 2, 水: 0.5, 草: 0.5, 龙: 0.5 },
  电: { 水: 2, 飞行: 2, 电: 0.5, 草: 0.5, 龙: 0.5, 地面: 0 },
  草: { 水: 2, 地面: 2, 岩石: 2, 火: 0.5, 草: 0.5, 毒: 0.5, 飞行: 0.5, 虫: 0.5, 龙: 0.5, 钢: 0.5 },
  冰: { 草: 2, 地面: 2, 飞行: 2, 龙: 2, 火: 0.5, 水: 0.5, 冰: 0.5, 钢: 0.5 },
  格斗: { 一般: 2, 冰: 2, 岩石: 2, 恶: 2, 钢: 2, 毒: 0.5, 飞行: 0.5, 超能力: 0.5, 虫: 0.5, 妖精: 0.5, 幽灵: 0 },
  毒: { 草: 2, 妖精: 2, 毒: 0.5, 地面: 0.5, 岩石: 0.5, 幽灵: 0.5, 钢: 0 },
  地面: { 火: 2, 电: 2, 毒: 2, 岩石: 2, 钢: 2, 草: 0.5, 虫: 0.5, 飞行: 0 },
  飞行: { 草: 2, 格斗: 2, 虫: 2, 电: 0.5, 岩石: 0.5, 钢: 0.5 },
  超能力: { 格斗: 2, 毒: 2, 超能力: 0.5, 钢: 0.5, 恶: 0 },
  虫: { 草: 2, 超能力: 2, 恶: 2, 火: 0.5, 格斗: 0.5, 毒: 0.5, 飞行: 0.5, 幽灵: 0.5, 钢: 0.5, 妖精: 0.5 },
  岩石: { 火: 2, 冰: 2, 飞行: 2, 虫: 2, 格斗: 0.5, 地面: 0.5, 钢: 0.5 },
  幽灵: { 超能力: 2, 幽灵: 2, 恶: 0.5, 一般: 0 },
  龙: { 龙: 2, 钢: 0.5, 妖精: 0 },
  恶: { 超能力: 2, 幽灵: 2, 格斗: 0.5, 恶: 0.5, 妖精: 0.5 },
  钢: { 冰: 2, 岩石: 2, 妖精: 2, 火: 0.5, 水: 0.5, 电: 0.5, 钢: 0.5 },
  妖精: { 格斗: 2, 龙: 2, 恶: 2, 火: 0.5, 毒: 0.5, 钢: 0.5 },
}

export interface AttackTypeMatchups {
  superEffective: PokemonTypeZh[]
  notVeryEffective: PokemonTypeZh[]
  noEffect: PokemonTypeZh[]
}

export function getAttackTypeMatchups(attackType: string): AttackTypeMatchups {
  const norm = normalizeTypeZh(attackType)
  const result: AttackTypeMatchups = {
    superEffective: [],
    notVeryEffective: [],
    noEffect: [],
  }
  if (!norm) return result
  const chart = ATTACK_TYPE_CHART[norm]
  for (const defType of ALL_TYPES) {
    const mult = chart[defType] ?? 1
    if (mult === 0) result.noEffect.push(defType)
    else if (mult >= 2) result.superEffective.push(defType)
    else if (mult < 1) result.notVeryEffective.push(defType)
  }
  return result
}

export type TypeEffectivenessChart = Record<PokemonTypeZh, Partial<Record<PokemonTypeZh, number>>>

export function getTypeMultiplier(
  attackType: string,
  defendTypes: readonly string[],
  chart: TypeEffectivenessChart = ATTACK_TYPE_CHART,
): number {
  const atkNorm = normalizeTypeZh(attackType)
  if (!atkNorm) return 1
  const row = chart[atkNorm]
  if (!row) return 1
  const uniqueDef = new Set<PokemonTypeZh>()
  for (const raw of defendTypes) {
    const norm = normalizeTypeZh(raw)
    if (norm) uniqueDef.add(norm)
  }
  let mult = 1
  for (const defType of uniqueDef) {
    mult *= row[defType] ?? 1
  }
  return mult
}

export interface SimpleDefenseMatchups {
  multipliers: Record<PokemonTypeZh, number>
  buckets: {
    '4x': PokemonTypeZh[]
    '2x': PokemonTypeZh[]
    '1x': PokemonTypeZh[]
    '0.5x': PokemonTypeZh[]
    '0.25x': PokemonTypeZh[]
    '0x': PokemonTypeZh[]
  }
}

export function getDefenseMatchups(
  defendTypes: readonly string[],
  chart: TypeEffectivenessChart = ATTACK_TYPE_CHART,
): SimpleDefenseMatchups {
  const multipliers = {} as Record<PokemonTypeZh, number>
  const buckets: SimpleDefenseMatchups['buckets'] = {
    '4x': [],
    '2x': [],
    '1x': [],
    '0.5x': [],
    '0.25x': [],
    '0x': [],
  }
  for (const atkType of ALL_TYPES) {
    const mult = getTypeMultiplier(atkType, defendTypes, chart)
    multipliers[atkType] = mult
    if (mult === 0) buckets['0x'].push(atkType)
    else if (mult >= 4) buckets['4x'].push(atkType)
    else if (mult >= 2) buckets['2x'].push(atkType)
    else if (mult <= 0.25) buckets['0.25x'].push(atkType)
    else if (mult < 1) buckets['0.5x'].push(atkType)
    else buckets['1x'].push(atkType)
  }
  return { multipliers, buckets }
}

export function getEffectivenessStyle(multiplier: number): {
  label: string
  className: string
} {
  if (multiplier >= 4) {
    return {
      label: '4×',
      className:
        'bg-rose-600 text-white border border-rose-700 dark:bg-rose-500 dark:text-white dark:border-rose-400',
    }
  }
  if (multiplier >= 2) {
    return {
      label: '2×',
      className:
        'bg-orange-100 text-orange-900 border border-orange-300 dark:bg-orange-950/70 dark:text-orange-200 dark:border-orange-700',
    }
  }
  if (multiplier === 0) {
    return {
      label: '0×',
      className:
        'bg-slate-800 text-slate-100 border border-slate-900 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-600',
    }
  }
  if (multiplier <= 0.25) {
    return {
      label: '¼×',
      className:
        'bg-emerald-700 text-white border border-emerald-800 dark:bg-emerald-600 dark:text-white dark:border-emerald-500',
    }
  }
  if (multiplier < 1) {
    return {
      label: '½×',
      className:
        'bg-emerald-100 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-700',
    }
  }
  return {
    label: '1×',
    className:
      'bg-stone-100 text-stone-700 border border-stone-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700',
  }
}

export interface SpecialTagOption {
  value: string
  label: string
  keywords: string[]
}

export const SPECIAL_TAG_OPTIONS: SpecialTagOption[] = [
  { value: 'all', label: '全部分类', keywords: [] },
  { value: 'starter', label: '最初的伙伴', keywords: ['最初的伙伴', '御三家', '初始'] },
  { value: 'regional', label: '地区形态', keywords: ['地区形态', '有地区形态'] },
  { value: 'mega', label: '超级进化', keywords: ['超级进化', '有超级进化', 'Mega'] },
  { value: 'gmax', label: '超极巨化', keywords: ['超极巨化', '有超极巨化'] },
  { value: 'primal', label: '原始回归', keywords: ['原始回归'] },
  { value: 'legendary', label: '传说的宝可梦', keywords: ['传说', '传说的宝可梦'] },
  { value: 'mythical', label: '幻之宝可梦', keywords: ['幻之', '幻之宝可梦'] },
  { value: 'ub', label: '究极异兽', keywords: ['究极异兽'] },
  { value: 'paradox', label: '悖谬宝可梦', keywords: ['悖谬', '悖谬宝可梦'] },
]

export function isFormSpecificTag(selectedValue: string): boolean {
  return (
    selectedValue === 'regional' ||
    selectedValue === 'mega' ||
    selectedValue === 'gmax' ||
    selectedValue === 'primal'
  )
}

export function matchesSpecialTag(
  tags: string[],
  regionalFormsCount: number,
  selectedValue: string,
): boolean {
  if (selectedValue === 'all') return true
  if (selectedValue === 'regional' && regionalFormsCount > 0) return true
  const option = SPECIAL_TAG_OPTIONS.find((item) => item.value === selectedValue)
  if (!option) return true
  return tags.some((tag) => option.keywords.some((kw) => tag.includes(kw)))
}

export function matchesSpecialTagForForm(
  tags: string[],
  formKind: PokemonFormKind,
  selectedValue: string,
): boolean {
  if (selectedValue === 'all') return true
  if (selectedValue === 'regional') return formKind === 'regional'
  if (selectedValue === 'mega') return formKind === 'mega'
  if (selectedValue === 'gmax') return formKind === 'gmax'
  if (selectedValue === 'primal') return formKind === 'primal'
  const option = SPECIAL_TAG_OPTIONS.find((item) => item.value === selectedValue)
  if (!option) return true
  return tags.some((tag) => option.keywords.some((kw) => tag.includes(kw)))
}
