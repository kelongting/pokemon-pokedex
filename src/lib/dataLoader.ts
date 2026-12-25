import type { PokedexMeta, PokemonDetail, PokemonIndexItem } from '@/types/pokemon'

let indexCache: PokemonIndexItem[] | null = null
let indexPromise: Promise<PokemonIndexItem[]> | null = null
let metaCache: PokedexMeta | null = null
const detailCache = new Map<string, PokemonDetail>()
const detailPromises = new Map<string, Promise<PokemonDetail>>()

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

export function clearDataCache(): void {
  indexCache = null
  indexPromise = null
  metaCache = null
  detailCache.clear()
  detailPromises.clear()
}
