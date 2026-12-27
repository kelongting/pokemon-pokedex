export type ThemePolarity = 'light' | 'dark'

export type SkinId =
  | 'kanto-heritage'
  | 'obsidian-night'
  | 'premier-porcelain'
  | 'hisui-washi'
  | 'terastal-prism'
  | 'luxury-obsidian'

export type SkinCategory = 'classic' | 'craft' | 'region'

export type SkinBadgeVariant =
  | 'gen1'
  | 'premier'
  | 'hisui'
  | 'terastal'
  | 'luxury'

export type DetailAmbientMode = 'soft' | 'off'

export interface SkinPreviewMeta {
  headerBg: string
  trimColor: string
  screenBg: string
  ambientImage?: string
  patternImage: string
  patternSize: string
  accent: string
  sampleTypes: readonly [string, string]
}

export interface SkinDefinition {
  id: SkinId
  name: string
  englishName: string
  tagline: string
  materialNote: string
  category: SkinCategory
  categoryLabel: string
  polarity: ThemePolarity
  headerInk: 'light' | 'dark'
  badgeVariant: SkinBadgeVariant
  /** 严格 6 位 #rrggbb Hex，供纯 Canvas 玻璃控件 runtime.ts 读取 */
  glassSurfaceHex: `#${string}`
  scrubberSurfaceHex: `#${string}`
  windowBgHex: `#${string}`
  pageBackdropHex: `#${string}`
  chassisDeepHex: `#${string}`
  dialogTintHex: `#${string}`
  searchTintHex: `#${string}`
  accentHex: `#${string}`
  /** glass-sweep 专属四色波峰（深 → 亮 → 浅 → 晕） */
  sweepColors: readonly [`#${string}`, `#${string}`, `#${string}`, `#${string}`]
  preview: SkinPreviewMeta
}

export const DEFAULT_LIGHT_SKIN: SkinId = 'kanto-heritage'
export const DEFAULT_DARK_SKIN: SkinId = 'obsidian-night'

export const SKIN_DEFINITIONS: readonly SkinDefinition[] = [
  {
    id: 'kanto-heritage',
    name: '初代赤瓷',
    englishName: 'Kanto Heritage',
    tagline: '关都经典红漆顶栏与暖瓷白屏',
    materialNote: '绯红烤漆金属 · 36px 精密工程格',
    category: 'classic',
    categoryLabel: '经典传承',
    polarity: 'light',
    headerInk: 'light',
    badgeVariant: 'gen1',
    glassSurfaceHex: '#f7f4f1',
    scrubberSurfaceHex: '#faf8f5',
    windowBgHex: '#f5f1ec',
    pageBackdropHex: '#f5f1ec',
    chassisDeepHex: '#941120',
    dialogTintHex: '#fcfaf7',
    searchTintHex: '#ffffff',
    accentHex: '#c81e2d',
    sweepColors: ['#7f0d1b', '#c81e2d', '#ef4444', '#ffe4e6'],
    preview: {
      headerBg: 'linear-gradient(135deg, #d92638 0%, #c01a28 56%, #99121f 100%)',
      trimColor: '#720c16',
      screenBg: '#f7f4f1',
      ambientImage:
        'radial-gradient(140px 64px at 8% 0%, rgba(200, 30, 45, 0.08) 0%, transparent 74%), radial-gradient(120px 64px at 92% 0%, rgba(217, 119, 6, 0.06) 0%, transparent 76%)',
      patternImage:
        'linear-gradient(to right, rgba(28, 25, 23, 0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(28, 25, 23, 0.09) 1px, transparent 1px)',
      patternSize: '18px 18px, 18px 18px',
      accent: '#c81e2d',
      sampleTypes: ['#ee8130', '#6390f0'],
    },
  },
  {
    id: 'obsidian-night',
    name: '黑曜夜航',
    englishName: 'Obsidian Night',
    tagline: '零色偏冷炭黑暗黑基准',
    materialNote: '冷炭黑哑光壳 · 36px 精密银格',
    category: 'classic',
    categoryLabel: '经典传承',
    polarity: 'dark',
    headerInk: 'light',
    badgeVariant: 'gen1',
    glassSurfaceHex: '#14171f',
    scrubberSurfaceHex: '#202634',
    windowBgHex: '#10151f',
    pageBackdropHex: '#10151f',
    chassisDeepHex: '#0d111a',
    dialogTintHex: '#1a202c',
    searchTintHex: '#293349',
    accentHex: '#38bdf8',
    sweepColors: ['#0f172a', '#2563eb', '#38bdf8', '#e0f2fe'],
    preview: {
      headerBg: 'linear-gradient(135deg, #242d40 0%, #1a2130 55%, #121723 100%)',
      trimColor: '#3b4963',
      screenBg: '#14171f',
      ambientImage:
        'radial-gradient(140px 64px at 14% 0%, rgba(56, 189, 248, 0.12) 0%, transparent 74%), radial-gradient(120px 60px at 88% 0%, rgba(148, 163, 184, 0.09) 0%, transparent 74%)',
      patternImage:
        'linear-gradient(to right, rgba(243, 244, 246, 0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(243, 244, 246, 0.09) 1px, transparent 1px)',
      patternSize: '18px 18px, 18px 18px',
      accent: '#38bdf8',
      sampleTypes: ['#6390f0', '#a98ff3'],
    },
  },
  {
    id: 'premier-porcelain',
    name: '纪念白瓷',
    englishName: 'Premier Porcelain',
    tagline: '唯一浅银顶栏 · 画廊白盒天花板',
    materialNote: '珠光冷瓷釉面 · 40px 银灰画廊格',
    category: 'craft',
    categoryLabel: '器物高定',
    polarity: 'light',
    headerInk: 'dark',
    badgeVariant: 'premier',
    glassSurfaceHex: '#f4f6f9',
    scrubberSurfaceHex: '#eef2f6',
    windowBgHex: '#eef1f6',
    pageBackdropHex: '#eef1f6',
    chassisDeepHex: '#dce2eb',
    dialogTintHex: '#fafbfd',
    searchTintHex: '#ffffff',
    accentHex: '#d62839',
    sweepColors: ['#94a3b8', '#d62839', '#cbd5e1', '#f8fafc'],
    preview: {
      headerBg: 'linear-gradient(135deg, #f3f6fa 0%, #e9eef5 58%, #e1e7f0 100%)',
      trimColor: '#d62839',
      screenBg: '#f4f6f9',
      ambientImage:
        'radial-gradient(140px 60px at 50% 0%, rgba(148, 163, 184, 0.12) 0%, transparent 74%), radial-gradient(110px 56px at 94% 4%, rgba(214, 40, 57, 0.06) 0%, transparent 76%)',
      patternImage:
        'linear-gradient(to right, rgba(30, 41, 59, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(30, 41, 59, 0.08) 1px, transparent 1px)',
      patternSize: '20px 20px, 20px 20px',
      accent: '#d62839',
      sampleTypes: ['#7ac74c', '#d685ad'],
    },
  },
  {
    id: 'hisui-washi',
    name: '洗翠古卷',
    englishName: 'Hisui Washi',
    tagline: '古宣纸配现代冰透琉璃镇纸',
    materialNote: '墨松青古漆 · 宣纸菱纤纹 · 印泥朱红',
    category: 'region',
    categoryLabel: '地区质感',
    polarity: 'light',
    headerInk: 'light',
    badgeVariant: 'hisui',
    glassSurfaceHex: '#f8f5ee',
    scrubberSurfaceHex: '#f2ede2',
    windowBgHex: '#f3efe6',
    pageBackdropHex: '#f3efe6',
    chassisDeepHex: '#162928',
    dialogTintHex: '#fcfaf4',
    searchTintHex: '#fdfbf6',
    accentHex: '#b93b2a',
    sweepColors: ['#162c2b', '#2b5954', '#c96a4b', '#f7f1e3'],
    preview: {
      headerBg: 'linear-gradient(135deg, #21403e 0%, #18302f 56%, #122423 100%)',
      trimColor: '#b5945b',
      screenBg: '#f8f5ee',
      ambientImage:
        'radial-gradient(140px 64px at 10% 0%, rgba(37, 72, 69, 0.1) 0%, transparent 74%), radial-gradient(120px 60px at 90% 0%, rgba(181, 148, 91, 0.11) 0%, transparent 76%)',
      patternImage:
        "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 48 48' fill='none'%3E%3Cpath d='M24 0L48 24L24 48L0 24Z' stroke='%232a241a' stroke-opacity='0.15' stroke-width='1.2'/%3E%3Cpath d='M6 10Q13 8 19 13M31 29Q37 26 43 32M10 38Q16 41 21 36' stroke='%236c5d45' stroke-opacity='0.14' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E\")",
      patternSize: '24px 24px',
      accent: '#b93b2a',
      sampleTypes: ['#7ac74c', '#e2bf65'],
    },
  },
  {
    id: 'terastal-prism',
    name: '星晶第零',
    englishName: 'Terastal Prism',
    tagline: '幽暗晶窟上的微棱镜色散光晕',
    materialNote: '矿洞深蓝黑 · 48px 六边形晶格',
    category: 'region',
    categoryLabel: '地区质感',
    polarity: 'dark',
    headerInk: 'light',
    badgeVariant: 'terastal',
    glassSurfaceHex: '#0f131d',
    scrubberSurfaceHex: '#1b2133',
    windowBgHex: '#0b0e17',
    pageBackdropHex: '#0b0e17',
    chassisDeepHex: '#090b14',
    dialogTintHex: '#151b2b',
    searchTintHex: '#232d45',
    accentHex: '#22d3ee',
    sweepColors: ['#1e1b4b', '#22d3ee', '#a78bfa', '#f5d0fe'],
    preview: {
      headerBg: 'linear-gradient(135deg, #1b223b 0%, #13182a 55%, #1d1633 100%)',
      trimColor: '#48c6e0',
      screenBg: '#0f131d',
      ambientImage:
        'radial-gradient(130px 64px at 8% 0%, rgba(34, 211, 238, 0.16) 0%, transparent 74%), radial-gradient(120px 60px at 92% 2%, rgba(167, 139, 250, 0.15) 0%, transparent 76%), radial-gradient(100px 50px at 50% 100%, rgba(244, 114, 182, 0.09) 0%, transparent 76%)',
      patternImage:
        "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='42' viewBox='0 0 48 84' fill='none'%3E%3Cpath d='M24 0L48 14M24 0L0 14V42L24 56L48 42M24 56V84' stroke='%2393d5ff' stroke-opacity='0.24' stroke-width='1.35'/%3E%3Cpath d='M24 0V28L48 42M24 28L0 42' stroke='%23c4b5fd' stroke-opacity='0.11' stroke-width='0.9'/%3E%3Ccircle cx='24' cy='56' r='1.7' fill='%2367e8f9' fill-opacity='0.34'/%3E%3C/svg%3E\")",
      patternSize: '24px 42px',
      accent: '#22d3ee',
      sampleTypes: ['#96d9d6', '#f95587'],
    },
  },
  {
    id: 'luxury-obsidian',
    name: '豪华鎏金',
    englishName: 'Luxury Obsidian',
    tagline: '哑光曜石黑漆与克制拉丝香槟金',
    materialNote: '豪华球黑金漆面 · 鎏金星点格',
    category: 'craft',
    categoryLabel: '器物高定',
    polarity: 'dark',
    headerInk: 'light',
    badgeVariant: 'luxury',
    glassSurfaceHex: '#141312',
    scrubberSurfaceHex: '#22201d',
    windowBgHex: '#0d0c0b',
    pageBackdropHex: '#0d0c0b',
    chassisDeepHex: '#0a0908',
    dialogTintHex: '#1c1a18',
    searchTintHex: '#2c2823',
    accentHex: '#c9a96e',
    sweepColors: ['#1c1917', '#9c783d', '#d6bc8b', '#fef3c7'],
    preview: {
      headerBg: 'linear-gradient(135deg, #27231f 0%, #1a1715 56%, #12100e 100%)',
      trimColor: '#c9a96e',
      screenBg: '#141312',
      ambientImage:
        'radial-gradient(140px 64px at 14% 0%, rgba(201, 169, 110, 0.14) 0%, transparent 74%), radial-gradient(110px 56px at 90% 0%, rgba(168, 42, 52, 0.08) 0%, transparent 76%)',
      patternImage:
        "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 40 40' fill='none'%3E%3Ccircle cx='20' cy='20' r='1.7' fill='%23c9a96e' fill-opacity='0.42'/%3E%3Cpath d='M0 20H40M20 0V40' stroke='%23c9a96e' stroke-opacity='0.12' stroke-width='1.1'/%3E%3C/svg%3E\")",
      patternSize: '20px 20px',
      accent: '#c9a96e',
      sampleTypes: ['#f7d02c', '#c22e28'],
    },
  },
] as const

export const SKIN_MAP: ReadonlyMap<SkinId, SkinDefinition> = new Map(
  SKIN_DEFINITIONS.map((skin) => [skin.id, skin]),
)

export function isValidSkinId(value: unknown): value is SkinId {
  return typeof value === 'string' && SKIN_MAP.has(value as SkinId)
}

export function getDefaultSkinForPolarity(polarity: ThemePolarity): SkinId {
  return polarity === 'dark' ? DEFAULT_DARK_SKIN : DEFAULT_LIGHT_SKIN
}

export function getSkinDefinition(id: SkinId | null | undefined): SkinDefinition {
  if (id && SKIN_MAP.has(id)) {
    return SKIN_MAP.get(id)!
  }
  return SKIN_MAP.get(DEFAULT_LIGHT_SKIN)!
}

export function getSkinsByPolarity(polarity: ThemePolarity): readonly SkinDefinition[] {
  return SKIN_DEFINITIONS.filter((skin) => skin.polarity === polarity)
}
