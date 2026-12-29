import type {
  LocationIndexItem,
  LocationSpan,
  LocationsIndexDataset,
  MapShape,
  PooledLocationSpan,
  RegionId,
} from '../types/location.ts'

export interface LocationMatchContext {
  gen?: number
  versions?: string
  versionId?: string
  dlcName?: string
}

const TRAD_TO_SIMP_LOCATION_CHARS: Readonly<Record<string, string>> = {
  // 题目与数据审计明确指出的 25 个高频漏字
  闖: '闯',
  漣: '涟',
  蔭: '荫',
  烏: '乌',
  蔥: '葱',
  鬱: '郁',
  塵: '尘',
  窪: '洼',
  鱗: '鳞',
  關: '关',
  區: '区',
  鎮: '镇',
  號: '号',
  園: '园',
  館: '馆',
  宮: '宫',
  門: '门',
  學: '学',
  藍: '蓝',
  綠: '绿',
  飛: '飞',
  雲: '云',
  奧: '奥',
  樂: '乐',
  慶: '庆',
  // 其他常见地点繁简对照字
  島: '岛',
  灣: '湾',
  橋: '桥',
  驛: '驿',
  場: '场',
  遺: '遗',
  跡: '迹',
  廣: '广',
  華: '华',
  麗: '丽',
  寶: '宝',
  圖: '图',
  書: '书',
  鐵: '铁',
  電: '电',
  風: '风',
  葉: '叶',
  紅: '红',
  黃: '黄',
  銀: '银',
  鑽: '钻',
  邊: '边',
  點: '点',
  間: '间',
  內: '内',
  裡: '里',
  裏: '里',
  雙: '双',
  連: '连',
  過: '过',
  遠: '远',
  險: '险',
  靜: '静',
  聖: '圣',
  龍: '龙',
  鳳: '凤',
  靈: '灵',
  萬: '万',
  億: '亿',
  眾: '众',
  羅: '罗',
  瑪: '玛',
  達: '达',
  爾: '尔',
  亞: '亚',
  蘭: '兰',
  歐: '欧',
  絲: '丝',
  繩: '绳',
  線: '线',
  網: '网',
  鐘: '钟',
  鈴: '铃',
  廠: '厂',
  庫: '库',
  處: '处',
  機: '机',
  構: '构',
  莊: '庄',
  嶺: '岭',
  峽: '峡',
  澤: '泽',
  淵: '渊',
  濱: '滨',
  瀨: '濑',
  灘: '滩',
  潟: '泻',
  湧: '涌',
  溫: '温',
  熱: '热',
  凍: '冻',
  霧: '雾',
  煙: '烟',
  礫: '砾',
  巖: '岩',
  崗: '岗',
  巔: '巅',
  階: '阶',
  層: '层',
  閘: '闸',
  廳: '厅',
  樓: '楼',
  閣: '阁',
  廟: '庙',
  墳: '坟',
  獵: '猎',
  漁: '渔',
  農: '农',
  礦: '矿',
  鍛: '锻',
  爐: '炉',
  藥: '药',
  醫: '医',
  療: '疗',
  鬥: '斗',
  競: '竞',
  賽: '赛',
  東: '东',
  進: '进',
  長: '长',
  開: '开',
  閉: '闭',
  圓: '圆',
  陽: '阳',
  陰: '阴',
  戰: '战',
  對: '对',
  團: '团',
  體: '体',
  會: '会',
  國: '国',
  際: '际',
  遊: '游',
  戲: '戏',
  夢: '梦',
  極: '极',
  輝: '辉',
  閃: '闪',
  鳴: '鸣',
  聲: '声',
  響: '响',
  隱: '隐',
  獸: '兽',
  鳥: '鸟',
  魚: '鱼',
  蟲: '虫',
  龜: '龟',
  鋼: '钢',
  惡: '恶',
  鏡: '镜',
  樹: '树',
  頂: '顶',
  頭: '头',
  側: '侧',
  毀: '毁',
  壞: '坏',
  舊: '旧',
  傳: '传',
  說: '说',
  記: '记',
  錄: '录',
  營: '营',
  車: '车',
  艦: '舰',
  總: '总',
  動: '动',
  貝: '贝',
  紺: '绀',
  蒼: '苍',
  銅: '铜',
  鉛: '铅',
  錫: '锡',
  鈦: '钛',
  鉑: '铂',
}

/** 绝不允许在纯文本兜底中被误判为地点的噪声词黑名单 */
const NON_LOCATION_BLACKLIST = new Set<string>([
  '朋友狩猎',
  '朋友狩猎区',
  '★结晶',
  '结晶',
  '太晶团体战',
  '极巨团体战',
  '道具打印机',
  '进化',
  '孵蛋',
  '孵化',
  '生蛋',
  '通信交换',
  '奇迹交换',
  '配布',
  '神秘礼物',
  '活动赠送',
  '友好商店',
  '宝可梦中心',
  '宝可梦巢穴',
  '道路',
  '水道',
  '海路',
  '城镇',
  '森林',
  '洞窟',
  '山脉',
  '全部',
  '其他',
  '常规',
  '默认',
  '未知',
])

const VERSION_ID_TO_REGIONS: Readonly<Record<string, readonly RegionId[]>> = {
  scarlet: ['paldea', 'kitakami', 'blueberry'],
  violet: ['paldea', 'kitakami', 'blueberry'],
  'legends-za': ['lumiose-za'],
  'legends-arceus': ['hisui'],
  sword: ['galar'],
  shield: ['galar'],
  'brilliant-diamond': ['sinnoh'],
  'shining-pearl': ['sinnoh'],
  diamond: ['sinnoh'],
  pearl: ['sinnoh'],
  platinum: ['sinnoh'],
  heartgold: ['johto', 'kanto'],
  soulsilver: ['johto', 'kanto'],
  gold: ['johto', 'kanto'],
  silver: ['johto', 'kanto'],
  crystal: ['johto', 'kanto'],
  'omega-ruby': ['hoenn'],
  'alpha-sapphire': ['hoenn'],
  ruby: ['hoenn'],
  sapphire: ['hoenn'],
  emerald: ['hoenn'],
  firered: ['kanto', 'sevii'],
  leafgreen: ['kanto', 'sevii'],
  red: ['kanto'],
  green: ['kanto'],
  blue: ['kanto'],
  yellow: ['kanto'],
  'lets-go-pikachu': ['kanto'],
  'lets-go-eevee': ['kanto'],
  black: ['unova'],
  white: ['unova'],
  'black-2': ['unova'],
  'white-2': ['unova'],
  x: ['kalos'],
  y: ['kalos'],
  sun: ['alola'],
  moon: ['alola'],
  'ultra-sun': ['alola'],
  'ultra-moon': ['alola'],
}

const DLC_TO_REGIONS: Readonly<Record<string, readonly RegionId[]>> = {
  碧之假面: ['kitakami'],
  北上乡: ['kitakami'],
  蓝之圆盘: ['blueberry'],
  蓝莓学园: ['blueberry'],
  铠之孤岛: ['galar'],
  冠之雪原: ['galar'],
  异次元密阿雷: ['lumiose-za'],
}

const GEN_TO_REGIONS: Readonly<Record<number, readonly RegionId[]>> = {
  1: ['kanto'],
  2: ['johto', 'kanto'],
  3: ['hoenn', 'kanto', 'sevii'],
  4: ['sinnoh', 'johto', 'kanto'],
  5: ['unova'],
  6: ['kalos', 'hoenn'],
  7: ['alola', 'kanto'],
  8: ['galar', 'sinnoh', 'hisui'],
  9: ['paldea', 'kitakami', 'blueberry', 'lumiose-za'],
}

interface ExactRegionMatcher {
  entries: Array<{ key: string; id: string }>
}

const regionMatcherCache = new WeakMap<
  LocationsIndexDataset,
  Map<RegionId, ExactRegionMatcher>
>()

function foldTradToSimp(input: string): string {
  let out = ''
  for (const ch of input) {
    out += TRAD_TO_SIMP_LOCATION_CHARS[ch] ?? ch
  }
  return out
}

/**
 * 统一规范化地点检索文本：全角数字/符号转半角、基础繁简归一化、压缩多余空白。
 */
export function normalizeLocationQueryText(raw: string): string {
  if (!raw) return ''
  const nfkc = raw.normalize('NFKC')
  return foldTradToSimp(nfkc).replace(/\s+/g, ' ').trim()
}

/**
 * 解码池化紧凑编码的地点超链接片段：[展示文本, locPool下标] -> [展示文本, locationId]。
 * 越界或非法下标自动安全降级为纯文本。
 */
export function decodePooledSpans(
  spans?: PooledLocationSpan[],
  locPool?: string[],
): LocationSpan[] {
  if (!spans || spans.length === 0) return []
  const out: LocationSpan[] = []
  for (const seg of spans) {
    if (typeof seg === 'string') {
      if (seg.length > 0) out.push(seg)
      continue
    }
    if (Array.isArray(seg) && seg.length === 2) {
      const [label, poolIdx] = seg
      if (typeof label !== 'string' || label.length === 0) continue
      if (
        locPool &&
        typeof poolIdx === 'number' &&
        Number.isInteger(poolIdx) &&
        poolIdx >= 0 &&
        poolIdx < locPool.length
      ) {
        const locId = locPool[poolIdx]
        if (typeof locId === 'string' && locId.length > 0) {
          out.push([label, locId])
          continue
        }
      }
      out.push(label)
    }
  }
  return mergeAdjacentTextSpans(out)
}

function mergeAdjacentTextSpans(spans: LocationSpan[]): LocationSpan[] {
  if (spans.length <= 1) return spans
  const merged: LocationSpan[] = []
  for (const seg of spans) {
    if (typeof seg === 'string') {
      if (!seg) continue
      const prev = merged[merged.length - 1]
      if (typeof prev === 'string') {
        merged[merged.length - 1] = prev + seg
      } else {
        merged.push(seg)
      }
    } else if (seg[0]) {
      merged.push(seg)
    }
  }
  return merged
}

/**
 * 基于 DLC 名称、游戏版本 ID、版本文本或世代编号推断合法地区集合。
 */
export function inferRegionsFromContext(ctx?: LocationMatchContext): RegionId[] {
  if (!ctx) return []

  if (ctx.dlcName) {
    const cleanDlc = normalizeLocationQueryText(ctx.dlcName)
    for (const [key, regions] of Object.entries(DLC_TO_REGIONS)) {
      if (cleanDlc.includes(key)) {
        return [...regions]
      }
    }
  }

  if (ctx.versionId) {
    const mapped = VERSION_ID_TO_REGIONS[ctx.versionId.trim().toLowerCase()]
    if (mapped) return [...mapped]
  }

  if (ctx.versions) {
    const v = normalizeLocationQueryText(ctx.versions)
    const found = new Set<RegionId>()

    const addAll = (list: readonly RegionId[]) => {
      for (const r of list) found.add(r)
    }

    if (v.includes('碧之假面') || v.includes('北上乡')) addAll(['kitakami'])
    if (v.includes('蓝之圆盘') || v.includes('蓝莓学园')) addAll(['blueberry'])
    if (v.includes('Z-A') || v.includes('z-a') || v.includes('密阿雷')) addAll(['lumiose-za'])
    if (v.includes('阿尔宙斯') || v.includes('洗翠')) addAll(['hisui'])
    if (v.includes('帕底亚') || /(?:^|[\s/／、,，(（])(?:朱|紫)(?:$|[\s/／、,，)）])/.test(v) || v.includes('朱/紫') || v.includes('零之秘宝')) {
      if (found.size === 0) addAll(['paldea', 'kitakami', 'blueberry'])
      else addAll(['paldea'])
    }
    if (v.includes('铠之孤岛') || v.includes('冠之雪原') || v.includes('伽勒尔') || /(?:^|[\s/／、,，(（])(?:剑|盾)(?:$|[\s/／、,，)）])/.test(v) || v.includes('剑/盾')) {
      addAll(['galar'])
    }
    if (v.includes('晶灿钻石') || v.includes('明亮珍珠') || v.includes('BDSP') || v.includes('钻石') || v.includes('珍珠') || v.includes('白金') || v.includes('DPPt') || v.includes('神奥')) {
      addAll(['sinnoh'])
    }
    if (v.includes('心金') || v.includes('魂银') || v.includes('HGSS')) {
      addAll(['johto', 'kanto'])
    } else if (/(?:^|[\s/／、,，(（])(?:金|银|水晶)(?:$|[\s/／、,，)）])/.test(v) || v.includes('城都')) {
      addAll(['johto', 'kanto'])
    }
    if (v.includes('欧米伽') || v.includes('阿尔法') || v.includes('ORAS') || v.includes('红宝石') || v.includes('蓝宝石') || v.includes('绿宝石') || v.includes('丰缘')) {
      addAll(['hoenn'])
    }
    if (v.includes('火红') || v.includes('叶绿') || v.includes('FRLG')) {
      addAll(['kanto', 'sevii'])
    }
    if (v.includes('七之岛')) {
      addAll(['sevii'])
    }
    if (v.includes("Let's Go") || v.includes('皮卡丘') || v.includes('伊布') || v.includes('关都')) {
      addAll(['kanto'])
    } else if (
      !v.includes('红宝石') &&
      !v.includes('蓝宝石') &&
      !v.includes('火红') &&
      !v.includes('叶绿') &&
      /(?:^|[\s/／、,，(（])(?:红|绿|蓝|黄)(?:$|[\s/／、,，)）])/.test(v)
    ) {
      addAll(['kanto'])
    }
    if (v.includes('黑2') || v.includes('白2') || v.includes('B2W2') || v.includes('BW') || v.includes('合众') || /(?:^|[\s/／、,，(（])(?:黑|白)(?:$|[\s/／、,，)）])/.test(v)) {
      addAll(['unova'])
    }
    if (v.includes('卡洛斯') || v.includes('X/Y') || v.includes('XY') || /(?:^|[\s/／、,，(（])(?:X|Y)(?:$|[\s/／、,，)）])/.test(v)) {
      addAll(['kalos'])
    }
    if (v.includes('究极太阳') || v.includes('究极月亮') || v.includes('究极日月') || v.includes('太阳') || v.includes('月亮') || v.includes('日月') || v.includes('USUM') || v.includes('SM') || v.includes('阿罗拉')) {
      addAll(['alola'])
    }

    if (found.size > 0) {
      return Array.from(found)
    }
  }

  if (typeof ctx.gen === 'number' && Number.isInteger(ctx.gen)) {
    const byGen = GEN_TO_REGIONS[ctx.gen]
    if (byGen) return [...byGen]
  }

  return []
}

function verifyLocationId(
  rawId: string,
  dataset: LocationsIndexDataset | null,
  byId: Map<string, LocationIndexItem> | null,
): string | null {
  const clean = rawId.trim()
  if (!clean) return null
  if (!dataset || !byId) return clean
  if (byId.has(clean)) return clean
  const mappedParent = dataset.subPageToParent?.[clean]
  if (mappedParent && byId.has(mappedParent)) return mappedParent
  return null
}

function buildDatasetById(dataset: LocationsIndexDataset): Map<string, LocationIndexItem> {
  const map = new Map<string, LocationIndexItem>()
  for (const loc of dataset.locations) {
    map.set(loc.id, loc)
  }
  return map
}

function getExactRegionMatcher(
  dataset: LocationsIndexDataset,
  regionId: RegionId,
): ExactRegionMatcher {
  let byRegion = regionMatcherCache.get(dataset)
  if (!byRegion) {
    byRegion = new Map<RegionId, ExactRegionMatcher>()
    regionMatcherCache.set(dataset, byRegion)
  }
  const cached = byRegion.get(regionId)
  if (cached) return cached

  const keyToIds = new Map<string, Set<string>>()
  const register = (rawName: string | undefined, locId: string) => {
    if (!rawName) return
    const key = normalizeLocationQueryText(rawName)
    if (key.length < 2 || NON_LOCATION_BLACKLIST.has(key)) return
    let set = keyToIds.get(key)
    if (!set) {
      set = new Set<string>()
      keyToIds.set(key, set)
    }
    set.add(locId)
  }

  for (const loc of dataset.locations) {
    if (loc.regionId !== regionId) continue
    register(loc.fullNameZh, loc.id)
    register(loc.nameZh, loc.id)
    if (loc.aliases) {
      for (const alias of loc.aliases) {
        register(alias, loc.id)
      }
    }
  }

  // 仅保留在当前地区内唯一指向单个地点的精确名称，绝不做歧义猜词
  const entries: Array<{ key: string; id: string }> = []
  for (const [key, ids] of keyToIds.entries()) {
    if (ids.size === 1) {
      const onlyId = ids.values().next().value
      if (onlyId) {
        entries.push({ key, id: onlyId })
      }
    }
  }
  // 长词优先匹配（如“221号道路”优先于“21号道路”）
  entries.sort((a, b) => b.key.length - a.key.length || a.key.localeCompare(b.key, 'zh-Hans-CN'))

  const matcher: ExactRegionMatcher = { entries }
  byRegion.set(regionId, matcher)
  return matcher
}

function isDigitChar(ch: string | undefined): boolean {
  if (!ch) return false
  return ch >= '0' && ch <= '9'
}

/**
 * 解析文本中的核准地点超链接片段：
 * 1. 优先直接消费构建期生成的 spans，并逐段核验 locationId 是否真实存在于 dataset；
 * 2. 若无构建期 spans，仅在唯一目标地区上下文下做核准全名/唯一别名精确匹配，绝不做模糊正则猜词。
 */
export function resolveLocationSpans(
  text: string,
  spans: LocationSpan[] | undefined,
  dataset: LocationsIndexDataset | null,
  ctx?: LocationMatchContext,
): LocationSpan[] {
  const byId = dataset ? buildDatasetById(dataset) : null

  if (spans && spans.length > 0) {
    const verified: LocationSpan[] = []
    for (const seg of spans) {
      if (typeof seg === 'string') {
        if (seg.length > 0) verified.push(seg)
        continue
      }
      if (Array.isArray(seg) && seg.length === 2) {
        const [label, rawId] = seg
        if (typeof label !== 'string' || label.length === 0) continue
        if (typeof rawId === 'string' && rawId.length > 0) {
          const safeId = verifyLocationId(rawId, dataset, byId)
          if (safeId) {
            verified.push([label, safeId])
            continue
          }
        }
        verified.push(label)
      }
    }
    return mergeAdjacentTextSpans(verified)
  }

  if (!text) return []
  if (!dataset) return [text]

  const regions = inferRegionsFromContext(ctx)
  if (regions.length !== 1) {
    return [text]
  }

  const matcher = getExactRegionMatcher(dataset, regions[0])
  if (matcher.entries.length === 0) {
    return [text]
  }

  // 在归一化视图上定位精确区间，再按 1:1 字符下标切回原文（保留原文展示）
  const normChars: string[] = []
  const rawIndices: number[] = []
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    const nfkc = ch.normalize('NFKC')
    const simp = foldTradToSimp(nfkc)
    for (const c of simp) {
      normChars.push(c)
      rawIndices.push(i)
    }
  }
  const normText = normChars.join('')
  if (!normText) return [text]

  const matchedRanges: Array<{ start: number; end: number; rawStart: number; rawEnd: number; id: string }> = []
  let cursor = 0
  while (cursor < normText.length) {
    let bestHit: { key: string; id: string } | null = null
    for (const candidate of matcher.entries) {
      if (!normText.startsWith(candidate.key, cursor)) continue
      // 防止将“2号道路”错误切中“22号道路”或“12号道路”的数字内部
      const startsWithDigit = isDigitChar(candidate.key[0])
      if (startsWithDigit && isDigitChar(normText[cursor - 1])) continue
      const endIdx = cursor + candidate.key.length
      const endsWithDigit = isDigitChar(candidate.key[candidate.key.length - 1])
      if (endsWithDigit && isDigitChar(normText[endIdx])) continue
      bestHit = candidate
      break
    }

    if (bestHit) {
      const endIdx = cursor + bestHit.key.length
      const rawStart = rawIndices[cursor]
      const rawLast = rawIndices[endIdx - 1]
      const rawEnd = rawLast + 1
      matchedRanges.push({ start: cursor, end: endIdx, rawStart, rawEnd, id: bestHit.id })
      cursor = endIdx
    } else {
      cursor += 1
    }
  }

  if (matchedRanges.length === 0) {
    return [text]
  }

  const result: LocationSpan[] = []
  let rawCursor = 0
  for (const r of matchedRanges) {
    if (r.rawStart > rawCursor) {
      result.push(text.slice(rawCursor, r.rawStart))
    }
    const displayLabel = text.slice(r.rawStart, r.rawEnd)
    if (displayLabel) {
      if (NON_LOCATION_BLACKLIST.has(normalizeLocationQueryText(displayLabel))) {
        result.push(displayLabel)
      } else {
        result.push([displayLabel, r.id])
      }
    }
    rawCursor = r.rawEnd
  }
  if (rawCursor < text.length) {
    result.push(text.slice(rawCursor))
  }

  return mergeAdjacentTextSpans(result)
}

function getSingleShapeMetrics(shape: MapShape): { cx: number; cy: number; area: number } | null {
  if (shape.type === 'rect') {
    const [x1, y1, x2, y2] = shape.coords
    if (![x1, y1, x2, y2].every((v) => Number.isFinite(v))) return null
    return {
      cx: (x1 + x2) / 2,
      cy: (y1 + y2) / 2,
      area: Math.abs((x2 - x1) * (y2 - y1)),
    }
  }

  if (shape.type === 'circle') {
    const [cx, cy, r] = shape.coords
    if (![cx, cy, r].every((v) => Number.isFinite(v))) return null
    return {
      cx,
      cy,
      area: Math.PI * Math.max(0, r) * Math.max(0, r),
    }
  }

  if (shape.type === 'poly') {
    const coords = shape.coords
    const n = Math.floor(coords.length / 2)
    if (n < 3) {
      if (n === 1 && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
        return { cx: coords[0], cy: coords[1], area: 0 }
      }
      if (n === 2) {
        return {
          cx: (coords[0] + coords[2]) / 2,
          cy: (coords[1] + coords[3]) / 2,
          area: 0,
        }
      }
      return null
    }

    let signedArea2 = 0
    let cxAcc = 0
    let cyAcc = 0
    let minX = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY

    for (let i = 0; i < n; i += 1) {
      const x0 = coords[i * 2]
      const y0 = coords[i * 2 + 1]
      const j = (i + 1) % n
      const x1 = coords[j * 2]
      const y1 = coords[j * 2 + 1]
      if (!Number.isFinite(x0) || !Number.isFinite(y0)) continue
      if (x0 < minX) minX = x0
      if (x0 > maxX) maxX = x0
      if (y0 < minY) minY = y0
      if (y0 > maxY) maxY = y0
      const cross = x0 * y1 - x1 * y0
      signedArea2 += cross
      cxAcc += (x0 + x1) * cross
      cyAcc += (y0 + y1) * cross
    }

    if (Math.abs(signedArea2) > 1e-3) {
      return {
        cx: cxAcc / (3 * signedArea2),
        cy: cyAcc / (3 * signedArea2),
        area: Math.abs(signedArea2) / 2,
      }
    }

    if (Number.isFinite(minX) && Number.isFinite(maxX) && Number.isFinite(minY) && Number.isFinite(maxY)) {
      return {
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
        area: 0,
      }
    }
  }

  return null
}

/**
 * 计算图形数组的几何中心点（多图形时优先取面积最大图形的质心），用于定位脉冲准星与缩放聚焦。
 */
export function getShapeCenter(shapes?: MapShape[]): [number, number] | null {
  if (!shapes || shapes.length === 0) return null
  let best: { cx: number; cy: number; area: number } | null = null
  for (const shape of shapes) {
    const metrics = getSingleShapeMetrics(shape)
    if (!metrics) continue
    if (!best || metrics.area > best.area) {
      best = metrics
    }
  }
  return best ? [best.cx, best.cy] : null
}
