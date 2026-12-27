/**
 * 全世代（1–9 世代）宝可梦正统游玩版本元数据真理源
 *
 * 供全局游玩版本上下文开关、首页地区图鉴筛选、详情页分布联动、
 * 双版本限定对照与收集中心共用，并与以下离线数据保持 100% ID 对齐：
 * - public/data/regional-dexes.json
 * - public/data/version-exclusives.json
 */

export interface GameVersionInfo {
  /** 稳定英文键，如 'scarlet' / 'violet' / 'sword' / 'legends-arceus' */
  id: string
  /** 完整官方简体中文游戏名 */
  name: string
  /** 适合胶囊徽标与筛选按钮的精简短名 */
  shortName: string
  /** 所属世代（1–9） */
  gen: number
  /** 对应的主线双版本限定对照组 ID（version-exclusives.json -> pairs[].id）；单版本作品省略 */
  pairId?: string
  /** 若该版本有 DLC 扩展版本限定对照组（如朱紫碧之假面/蓝之圆盘、剑盾铠岛/雪原），列出对应 pairId */
  dlcPairIds?: readonly string[]
  /** 对应的另一版本 ID（用于“我的版本 vs 对方版本”快捷对照）；第三版本或单版本作品省略 */
  counterpartVersionId?: string
  /** 关联的官方地区图鉴 ID 列表（regional-dexes.json -> dexes[].id），按本体在前、DLC 在后排序 */
  dexIds: readonly string[]
  /** 用于匹配详情页 distributions.availabilityByGen 中行版本文本的精确关键词列表 */
  availabilityKeywords: readonly string[]
  /** 版本主题强调色（Hex） */
  accentColor: string
}

export interface RegionalDexEntry {
  dexNumber: number
  pokemonId: number
  formKey?: string
}

export interface RegionalDexInfo {
  id: string
  name: string
  region: string
  gen: number
  gameVersionIds: string[]
  totalCount: number
  entries: RegionalDexEntry[]
}

export interface RegionalDexDataset {
  generatedAt: string
  source: string
  archiveDate: string
  dexes: RegionalDexInfo[]
}

export interface VersionOption {
  id: string
  name: string
  color: string
}

export interface VersionExclusiveEntry {
  pokemonId: number
  formKey?: string
  note?: string
}

export interface VersionExclusivePair {
  id: string
  gen: number
  title: string
  dexId: string
  versions: VersionOption[]
  exclusivesByVersion: Record<string, VersionExclusiveEntry[]>
}

export interface VersionExclusivesDataset {
  generatedAt: string
  source: string
  archiveDate: string
  pairs: VersionExclusivePair[]
}

/**
 * 全世代游玩版本列表（按世代由新到旧排列，方便玩家优先选择当前在玩的作品）
 */
export const GAME_VERSIONS: readonly GameVersionInfo[] = [
  // ---- 第 9 世代 ----
  {
    id: 'scarlet',
    name: '宝可梦 朱',
    shortName: '朱',
    gen: 9,
    pairId: 'sv',
    dlcPairIds: ['sv-teal', 'sv-indigo'],
    counterpartVersionId: 'violet',
    dexIds: ['paldea', 'kitakami', 'blueberry'],
    availabilityKeywords: ['朱', '朱／紫', '零之秘宝'],
    accentColor: '#dc2626',
  },
  {
    id: 'violet',
    name: '宝可梦 紫',
    shortName: '紫',
    gen: 9,
    pairId: 'sv',
    dlcPairIds: ['sv-teal', 'sv-indigo'],
    counterpartVersionId: 'scarlet',
    dexIds: ['paldea', 'kitakami', 'blueberry'],
    availabilityKeywords: ['紫', '朱／紫', '零之秘宝'],
    accentColor: '#7c3aed',
  },
  {
    id: 'legends-za',
    name: '宝可梦传说 Z-A',
    shortName: '传说 Z-A',
    gen: 9,
    dexIds: ['lumiose', 'hyperspace'],
    availabilityKeywords: ['传说 Z-A', 'Z-A'],
    accentColor: '#10b981',
  },

  // ---- 第 8 世代 ----
  {
    id: 'legends-arceus',
    name: '宝可梦传说 阿尔宙斯',
    shortName: '阿尔宙斯',
    gen: 8,
    dexIds: ['hisui'],
    availabilityKeywords: ['传说 阿尔宙斯', '阿尔宙斯'],
    accentColor: '#0f766e',
  },
  {
    id: 'brilliant-diamond',
    name: '宝可梦 晶灿钻石',
    shortName: '晶灿钻石',
    gen: 8,
    pairId: 'bdsp',
    counterpartVersionId: 'shining-pearl',
    dexIds: ['sinnoh-bdsp'],
    availabilityKeywords: ['晶灿钻石'],
    accentColor: '#2563eb',
  },
  {
    id: 'shining-pearl',
    name: '宝可梦 明亮珍珠',
    shortName: '明亮珍珠',
    gen: 8,
    pairId: 'bdsp',
    counterpartVersionId: 'brilliant-diamond',
    dexIds: ['sinnoh-bdsp'],
    availabilityKeywords: ['明亮珍珠'],
    accentColor: '#ec4899',
  },
  {
    id: 'sword',
    name: '宝可梦 剑',
    shortName: '剑',
    gen: 8,
    pairId: 'swsh',
    dlcPairIds: ['swsh-ioa', 'swsh-ct'],
    counterpartVersionId: 'shield',
    dexIds: ['galar', 'isle-of-armor', 'crown-tundra'],
    availabilityKeywords: ['剑', '剑／盾', '扩展票'],
    accentColor: '#0284c7',
  },
  {
    id: 'shield',
    name: '宝可梦 盾',
    shortName: '盾',
    gen: 8,
    pairId: 'swsh',
    dlcPairIds: ['swsh-ioa', 'swsh-ct'],
    counterpartVersionId: 'sword',
    dexIds: ['galar', 'isle-of-armor', 'crown-tundra'],
    availabilityKeywords: ['盾', '剑／盾', '扩展票'],
    accentColor: '#e11d48',
  },

  // ---- 第 7 世代 ----
  {
    id: 'lets-go-pikachu',
    name: "宝可梦 Let's Go！皮卡丘",
    shortName: 'LG皮卡丘',
    gen: 7,
    pairId: 'lgpe',
    counterpartVersionId: 'lets-go-eevee',
    dexIds: ['kanto-lgpe'],
    availabilityKeywords: ["Let's Go！皮卡丘", "Let's Go！皮卡丘／伊布"],
    accentColor: '#eab308',
  },
  {
    id: 'lets-go-eevee',
    name: "宝可梦 Let's Go！伊布",
    shortName: 'LG伊布',
    gen: 7,
    pairId: 'lgpe',
    counterpartVersionId: 'lets-go-pikachu',
    dexIds: ['kanto-lgpe'],
    availabilityKeywords: ["Let's Go！伊布", "Let's Go！皮卡丘／伊布"],
    accentColor: '#a16207',
  },
  {
    id: 'ultra-sun',
    name: '宝可梦 究极之日',
    shortName: '究极之日',
    gen: 7,
    pairId: 'usum',
    counterpartVersionId: 'ultra-moon',
    dexIds: ['alola-usum'],
    availabilityKeywords: ['究极之日'],
    accentColor: '#ea580c',
  },
  {
    id: 'ultra-moon',
    name: '宝可梦 究极之月',
    shortName: '究极之月',
    gen: 7,
    pairId: 'usum',
    counterpartVersionId: 'ultra-sun',
    dexIds: ['alola-usum'],
    availabilityKeywords: ['究极之月'],
    accentColor: '#4f46e5',
  },
  {
    id: 'sun',
    name: '宝可梦 太阳',
    shortName: '太阳',
    gen: 7,
    pairId: 'sm',
    counterpartVersionId: 'moon',
    dexIds: ['alola-sm'],
    availabilityKeywords: ['太阳', '太阳／月亮特别体验版'],
    accentColor: '#f97316',
  },
  {
    id: 'moon',
    name: '宝可梦 月亮',
    shortName: '月亮',
    gen: 7,
    pairId: 'sm',
    counterpartVersionId: 'sun',
    dexIds: ['alola-sm'],
    availabilityKeywords: ['月亮', '太阳／月亮特别体验版'],
    accentColor: '#6366f1',
  },

  // ---- 第 6 世代 ----
  {
    id: 'omega-ruby',
    name: '宝可梦 欧米加红宝石',
    shortName: '欧米加红宝石',
    gen: 6,
    pairId: 'oras',
    counterpartVersionId: 'alpha-sapphire',
    dexIds: ['hoenn-oras'],
    availabilityKeywords: ['欧米加红宝石'],
    accentColor: '#b91c1c',
  },
  {
    id: 'alpha-sapphire',
    name: '宝可梦 阿尔法蓝宝石',
    shortName: '阿尔法蓝宝石',
    gen: 6,
    pairId: 'oras',
    counterpartVersionId: 'omega-ruby',
    dexIds: ['hoenn-oras'],
    availabilityKeywords: ['阿尔法蓝宝石'],
    accentColor: '#1d4ed8',
  },
  {
    id: 'x',
    name: '宝可梦 X',
    shortName: 'X',
    gen: 6,
    pairId: 'xy',
    counterpartVersionId: 'y',
    dexIds: ['kalos-central', 'kalos-coastal', 'kalos-mountain'],
    availabilityKeywords: ['X'],
    accentColor: '#2563eb',
  },
  {
    id: 'y',
    name: '宝可梦 Y',
    shortName: 'Y',
    gen: 6,
    pairId: 'xy',
    counterpartVersionId: 'x',
    dexIds: ['kalos-central', 'kalos-coastal', 'kalos-mountain'],
    availabilityKeywords: ['Y'],
    accentColor: '#dc2626',
  },

  // ---- 第 5 世代 ----
  {
    id: 'black-2',
    name: '宝可梦 黑2',
    shortName: '黑2',
    gen: 5,
    pairId: 'b2w2',
    counterpartVersionId: 'white-2',
    dexIds: ['unova-b2w2'],
    availabilityKeywords: ['黑2'],
    accentColor: '#334155',
  },
  {
    id: 'white-2',
    name: '宝可梦 白2',
    shortName: '白2',
    gen: 5,
    pairId: 'b2w2',
    counterpartVersionId: 'black-2',
    dexIds: ['unova-b2w2'],
    availabilityKeywords: ['白2'],
    accentColor: '#64748b',
  },
  {
    id: 'black',
    name: '宝可梦 黑',
    shortName: '黑',
    gen: 5,
    pairId: 'bw',
    counterpartVersionId: 'white',
    dexIds: ['unova-bw'],
    availabilityKeywords: ['黑'],
    accentColor: '#1e293b',
  },
  {
    id: 'white',
    name: '宝可梦 白',
    shortName: '白',
    gen: 5,
    pairId: 'bw',
    counterpartVersionId: 'black',
    dexIds: ['unova-bw'],
    availabilityKeywords: ['白'],
    accentColor: '#94a3b8',
  },

  // ---- 第 4 世代 ----
  {
    id: 'heartgold',
    name: '宝可梦 心金',
    shortName: '心金',
    gen: 4,
    pairId: 'hgss',
    counterpartVersionId: 'soulsilver',
    dexIds: ['johto-hgss'],
    availabilityKeywords: ['心金'],
    accentColor: '#d97706',
  },
  {
    id: 'soulsilver',
    name: '宝可梦 魂银',
    shortName: '魂银',
    gen: 4,
    pairId: 'hgss',
    counterpartVersionId: 'heartgold',
    dexIds: ['johto-hgss'],
    availabilityKeywords: ['魂银'],
    accentColor: '#64748b',
  },
  {
    id: 'platinum',
    name: '宝可梦 白金',
    shortName: '白金',
    gen: 4,
    pairId: 'dp',
    dexIds: ['sinnoh-pt'],
    availabilityKeywords: ['白金'],
    accentColor: '#475569',
  },
  {
    id: 'diamond',
    name: '宝可梦 钻石',
    shortName: '钻石',
    gen: 4,
    pairId: 'dp',
    counterpartVersionId: 'pearl',
    dexIds: ['sinnoh-bdsp'],
    availabilityKeywords: ['钻石'],
    accentColor: '#3b82f6',
  },
  {
    id: 'pearl',
    name: '宝可梦 珍珠',
    shortName: '珍珠',
    gen: 4,
    pairId: 'dp',
    counterpartVersionId: 'diamond',
    dexIds: ['sinnoh-bdsp'],
    availabilityKeywords: ['珍珠'],
    accentColor: '#f472b6',
  },

  // ---- 第 3 世代 ----
  {
    id: 'firered',
    name: '宝可梦 火红',
    shortName: '火红',
    gen: 3,
    pairId: 'frlg',
    counterpartVersionId: 'leafgreen',
    dexIds: ['kanto'],
    availabilityKeywords: ['火红'],
    accentColor: '#ef4444',
  },
  {
    id: 'leafgreen',
    name: '宝可梦 叶绿',
    shortName: '叶绿',
    gen: 3,
    pairId: 'frlg',
    counterpartVersionId: 'firered',
    dexIds: ['kanto'],
    availabilityKeywords: ['叶绿'],
    accentColor: '#22c55e',
  },
  {
    id: 'emerald',
    name: '宝可梦 绿宝石',
    shortName: '绿宝石',
    gen: 3,
    pairId: 'rs',
    dexIds: ['hoenn-rse'],
    availabilityKeywords: ['绿宝石'],
    accentColor: '#059669',
  },
  {
    id: 'ruby',
    name: '宝可梦 红宝石',
    shortName: '红宝石',
    gen: 3,
    pairId: 'rs',
    counterpartVersionId: 'sapphire',
    dexIds: ['hoenn-rse'],
    availabilityKeywords: ['红宝石'],
    accentColor: '#dc2626',
  },
  {
    id: 'sapphire',
    name: '宝可梦 蓝宝石',
    shortName: '蓝宝石',
    gen: 3,
    pairId: 'rs',
    counterpartVersionId: 'ruby',
    dexIds: ['hoenn-rse'],
    availabilityKeywords: ['蓝宝石'],
    accentColor: '#2563eb',
  },

  // ---- 第 2 世代 ----
  {
    id: 'crystal',
    name: '宝可梦 水晶版',
    shortName: '水晶版',
    gen: 2,
    pairId: 'gs',
    dexIds: ['johto-gsc'],
    availabilityKeywords: ['水晶版', '水晶'],
    accentColor: '#06b6d4',
  },
  {
    id: 'gold',
    name: '宝可梦 金',
    shortName: '金',
    gen: 2,
    pairId: 'gs',
    counterpartVersionId: 'silver',
    dexIds: ['johto-gsc'],
    availabilityKeywords: ['金'],
    accentColor: '#ca8a04',
  },
  {
    id: 'silver',
    name: '宝可梦 银',
    shortName: '银',
    gen: 2,
    pairId: 'gs',
    counterpartVersionId: 'gold',
    dexIds: ['johto-gsc'],
    availabilityKeywords: ['银'],
    accentColor: '#94a3b8',
  },

  // ---- 第 1 世代 ----
  {
    id: 'yellow',
    name: '宝可梦 皮卡丘',
    shortName: '皮卡丘',
    gen: 1,
    pairId: 'rgby',
    dexIds: ['kanto'],
    availabilityKeywords: ['皮卡丘'],
    accentColor: '#eab308',
  },
  {
    id: 'red',
    name: '宝可梦 红',
    shortName: '红',
    gen: 1,
    pairId: 'rgby',
    counterpartVersionId: 'green',
    dexIds: ['kanto'],
    availabilityKeywords: ['红'],
    accentColor: '#dc2626',
  },
  {
    id: 'green',
    name: '宝可梦 绿',
    shortName: '绿',
    gen: 1,
    pairId: 'rgby',
    counterpartVersionId: 'red',
    dexIds: ['kanto'],
    availabilityKeywords: ['绿'],
    accentColor: '#16a34a',
  },
  {
    id: 'blue',
    name: '宝可梦 蓝',
    shortName: '蓝',
    gen: 1,
    pairId: 'rgby',
    counterpartVersionId: 'red',
    dexIds: ['kanto'],
    availabilityKeywords: ['蓝'],
    accentColor: '#2563eb',
  },
]

export const GAME_VERSION_MAP: ReadonlyMap<string, GameVersionInfo> = new Map(
  GAME_VERSIONS.map((version) => [version.id, version]),
)

/** 按稳定 ID 查询游玩版本元数据 */
export function getGameVersionById(id: string | null | undefined): GameVersionInfo | undefined {
  if (!id) return undefined
  return GAME_VERSION_MAP.get(id)
}

/** 按世代（1–9）查询该世代所有游玩版本 */
export function getGameVersionsByGen(gen: number): GameVersionInfo[] {
  return GAME_VERSIONS.filter((version) => version.gen === gen)
}

/** 按版本限定对照组 ID（如 'sv' / 'swsh' / 'bdsp'）查询关联版本列表 */
export function getGameVersionsByPairId(pairId: string | null | undefined): GameVersionInfo[] {
  if (!pairId) return []
  return GAME_VERSIONS.filter(
    (version) => version.pairId === pairId || (version.dlcPairIds?.includes(pairId) ?? false),
  )
}

/** 获取指定版本关联的全部限定对照组 ID（含本体 + DLC） */
export function getGameVersionPairIds(version: GameVersionInfo): string[] {
  const ids: string[] = []
  if (version.pairId) ids.push(version.pairId)
  if (version.dlcPairIds) {
    for (const id of version.dlcPairIds) {
      if (!ids.includes(id)) ids.push(id)
    }
  }
  return ids
}

/**
 * 判断详情页 `distributions.availabilityByGen` 中某条分布行的 `versions` 文本
 * 是否命中指定游玩版本（精确词法切分，避免“黑”误中“黑2”、“红”误中“红宝石”等误匹配）。
 */
export function matchesAvailabilityVersion(
  versionText: string | null | undefined,
  version: GameVersionInfo,
  rowGen?: number,
): boolean {
  if (!versionText) return false
  if (rowGen !== undefined && rowGen !== version.gen) return false

  const normalized = versionText.replace(/\s+/g, ' ').trim()
  if (!normalized) return false

  // 拆分为独立词元（保留英文短语内部单空格由下面多词短语分支匹配）
  const tokens = normalized.split(/[\s／/、,，]+/).filter(Boolean)
  const tokenSet = new Set(tokens)

  for (const rawKw of version.availabilityKeywords) {
    const kw = rawKw.trim()
    if (!kw) continue

    // 多词或含斜杠的复合标识（如 "Let's Go！皮卡丘"、"传说 阿尔宙斯"、"朱／紫"）
    if (/[\s／/]/.test(kw)) {
      if (normalized.includes(kw)) return true
      continue
    }

    // 单词标识严格按完整词元匹配，防止“黑”误匹配“黑2”、“太阳”误匹配“太阳／月亮特别体验版”之外的串
    if (tokenSet.has(kw)) return true
  }

  return false
}
