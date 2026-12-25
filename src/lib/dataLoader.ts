import type { AbilityEntry, PokedexMeta, PokemonDetail, PokemonIndexItem } from '@/types/pokemon'

let indexCache: PokemonIndexItem[] | null = null
let indexPromise: Promise<PokemonIndexItem[]> | null = null
let metaCache: PokedexMeta | null = null
let abilitiesListCache: AbilityEntry[] | null = null
let abilitiesMapCache: Map<string, AbilityEntry> | null = null
let abilitiesPromise: Promise<AbilityEntry[]> | null = null
const detailCache = new Map<string, PokemonDetail>()
const detailPromises = new Map<string, Promise<PokemonDetail>>()

// 常见特性繁简与异体字容错映射
const TRAD_TO_SIMP_CHARS: Record<string, string> = {
  體: '体', 氣: '气', 護: '护', 靈: '灵', 電: '电', 龍: '龙', 鋼: '钢', 惡: '恶',
  飛: '飞', 蟲: '虫', 鬥: '斗', 濕: '湿', 潤: '润', 軀: '躯', 強: '强', 壯: '壮',
  顎: '颚', 堅: '坚', 腦: '脑', 袋: '袋', 黏: '黏', 粘: '黏', 葉: '叶', 變: '变',
  換: '换', 機: '机', 關: '关', 靜: '静', 蓄: '蓄', 療: '疗', 癒: '愈', 鐵: '铁',
  擊: '击', 雙: '双', 壓: '压', 迫: '迫', 感: '感', 覺: '觉', 適: '适', 應: '应',
  傷: '伤', 害: '害', 速: '速', 轉: '转', 連: '连', 鎖: '锁', 銳: '锐', 利: '利',
  殼: '壳', 龜: '龟', 鳥: '鸟', 魚: '鱼', 獸: '兽', 風: '风', 雲: '云', 霧: '雾',
  場: '场', 陽: '阳', 陰: '阴', 鏡: '镜', 網: '网', 絲: '丝', 毒: '毒', 針: '针',
  觸: '触', 角: '角', 翼: '翼', 羽: '羽', 劍: '剑', 盾: '盾', 險: '险', 衝: '冲',
  鋒: '锋', 鳴: '鸣', 聲: '声', 音: '音', 響: '响', 隱: '隐', 藏: '藏', 術: '术',
  師: '师', 聖: '圣', 魔: '魔', 災: '灾', 禍: '祸', 寶: '宝', 珠: '珠', 玉: '玉',
  顏: '颜', 驚: '惊', 嚇: '吓', 誘: '诱', 惑: '惑', 魅: '魅', 夢: '梦',
  遊: '游', 戲: '戏', 時: '时', 間: '间', 動: '动', 勢: '势', 輪: '轮',
  輻: '辐', 射: '射', 磁: '磁', 礦: '矿', 礫: '砾', 沙: '沙', 砂: '砂',
}

function normalizeAbilityKey(raw: string): string {
  const cleaned = raw
    .replace(/[\s\u3000·・•（）()\[\]【】]/g, '')
    .trim()
  let out = ''
  for (const ch of cleaned) {
    out += TRAD_TO_SIMP_CHARS[ch] ?? ch
  }
  return out.toLowerCase()
}

export function padPokemonId(idOrPadded: number | string): string {
  const digits = String(idOrPadded).replace(/\D+/g, '')
  const num = Number.parseInt(digits, 10)
  if (!Number.isFinite(num) || num < 1 || num > 10000) {
    throw new Error(`无效的宝可梦编号：${idOrPadded}`)
  }
  return String(num).padStart(4, '0')
}

async function fetchJson<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  const contentType = res.headers.get('content-type') ?? ''
  if (!res.ok) {
    throw new Error(`${label}暂未就绪（HTTP ${res.status}）。请等待离线数据抽取完成或检查 public/data 目录。`)
  }
  if (!contentType.includes('json')) {
    throw new Error(`${label}返回了非 JSON 内容，可能是离线数据文件尚未生成。`)
  }
  return (await res.json()) as T
}

export async function loadPokedexIndex(force = false): Promise<PokemonIndexItem[]> {
  if (!force && indexCache) return indexCache
  if (!force && indexPromise) return indexPromise

  indexPromise = fetchJson<PokemonIndexItem[]>('/data/pokedex-index.json', '图鉴索引数据')
    .then((data) => {
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('图鉴索引数据为空或格式不正确。')
      }
      indexCache = data
      return data
    })
    .catch((err) => {
      indexPromise = null
      throw err
    })

  return indexPromise
}

export async function loadPokedexMeta(): Promise<PokedexMeta | null> {
  if (metaCache) return metaCache
  try {
    metaCache = await fetchJson<PokedexMeta>('/data/meta.json', '图鉴元数据')
    return metaCache
  } catch {
    return null
  }
}

export async function loadPokemonDetail(idOrPadded: number | string, force = false): Promise<PokemonDetail> {
  const paddedId = padPokemonId(idOrPadded)
  if (!force && detailCache.has(paddedId)) {
    return detailCache.get(paddedId)!
  }
  if (!force && detailPromises.has(paddedId)) {
    return detailPromises.get(paddedId)!
  }

  const promise = fetchJson<PokemonDetail>(`/data/pokemon/${paddedId}.json`, `宝可梦 #${paddedId} 详情数据`)
    .then((detail) => {
      detailCache.set(paddedId, detail)
      return detail
    })
    .finally(() => {
      detailPromises.delete(paddedId)
    })

  detailPromises.set(paddedId, promise)
  return promise
}

function buildAbilitiesMap(list: AbilityEntry[]): Map<string, AbilityEntry> {
  const map = new Map<string, AbilityEntry>()
  for (const entry of list) {
    if (!entry?.nameZh) continue
    map.set(entry.nameZh, entry)
    map.set(entry.nameZh.trim(), entry)
    map.set(normalizeAbilityKey(entry.nameZh), entry)
    if (entry.nameEn) map.set(normalizeAbilityKey(entry.nameEn), entry)
    if (entry.nameJa) map.set(normalizeAbilityKey(entry.nameJa), entry)
  }
  return map
}

export async function loadAbilitiesList(force = false): Promise<AbilityEntry[]> {
  if (!force && abilitiesListCache) return abilitiesListCache
  if (!force && abilitiesPromise) return abilitiesPromise

  abilitiesPromise = fetchJson<AbilityEntry[]>('/data/abilities.json', '特性百科数据')
    .then((data) => {
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('特性百科数据为空或格式不正确。')
      }
      abilitiesListCache = data
      abilitiesMapCache = buildAbilitiesMap(data)
      return data
    })
    .catch((err) => {
      abilitiesPromise = null
      throw err
    })

  return abilitiesPromise
}

export async function loadAbilitiesMap(force = false): Promise<Map<string, AbilityEntry>> {
  if (!force && abilitiesMapCache) return abilitiesMapCache
  const list = await loadAbilitiesList(force)
  if (!abilitiesMapCache) {
    abilitiesMapCache = buildAbilitiesMap(list)
  }
  return abilitiesMapCache
}

export async function getAbilityDetail(nameZh: string): Promise<AbilityEntry | null> {
  const trimmed = nameZh.trim()
  if (!trimmed) return null
  const map = await loadAbilitiesMap()
  return (
    map.get(trimmed) ??
    map.get(normalizeAbilityKey(trimmed)) ??
    null
  )
}

export function clearDataCache(): void {
  indexCache = null
  indexPromise = null
  metaCache = null
  abilitiesListCache = null
  abilitiesMapCache = null
  abilitiesPromise = null
  detailCache.clear()
  detailPromises.clear()
}
