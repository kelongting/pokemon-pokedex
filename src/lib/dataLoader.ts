import type {
  AbilityEntry,
  EggParentsMap,
  MoveEntryDict,
  MoveLearnsetData,
  PokedexMeta,
  PokemonDetail,
  PokemonIndexItem,
} from '@/types/pokemon'
import type {
  BattleMediaManifest,
  BattleRosterDataset,
  BossBattlesDataset,
} from '@/types/battle'

let indexCache: PokemonIndexItem[] | null = null
let indexPromise: Promise<PokemonIndexItem[]> | null = null
let metaCache: PokedexMeta | null = null
let abilitiesListCache: AbilityEntry[] | null = null
let abilitiesMapCache: Map<string, AbilityEntry> | null = null
let abilitiesPromise: Promise<AbilityEntry[]> | null = null
let movesListCache: MoveEntryDict[] | null = null
let movesMapCache: Map<string, MoveEntryDict> | null = null
let movesPromise: Promise<MoveEntryDict[]> | null = null
let moveLearnsetsCache: MoveLearnsetData | null = null
let moveLearnsetsPromise: Promise<MoveLearnsetData> | null = null
let eggParentsCache: EggParentsMap | null = null
let eggParentsPromise: Promise<EggParentsMap> | null = null
let battleRosterCache: BattleRosterDataset | null = null
let battleRosterPromise: Promise<BattleRosterDataset> | null = null
let bossBattlesCache: BossBattlesDataset | null = null
let bossBattlesPromise: Promise<BossBattlesDataset> | null = null
let battleMediaManifestCache: BattleMediaManifest | null = null
let battleMediaManifestPromise: Promise<BattleMediaManifest> | null = null
const detailCache = new Map<string, PokemonDetail>()
const detailPromises = new Map<string, Promise<PokemonDetail>>()

// 常见特性与招式繁简及异体字容错映射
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
  // 招式高频繁体补全
  迴: '回', 擲: '掷', 瘋: '疯', 斬: '斩', 甦: '苏', 淵: '渊', 嵐: '岚', 燼: '烬',
  煉: '炼', 熾: '炽', 輝: '辉', 閃: '闪', 墜: '坠', 滾: '滚', 渦: '涡', 滅: '灭',
  獄: '狱', 蠱: '蛊', 轟: '轰', 頂: '顶', 幣: '币', 彈: '弹', 導: '导', 砲: '炮',
  凍: '冻', 蝕: '蚀', 纏: '缠', 縛: '缚', 線: '线', 絕: '绝', 斷: '断', 鬧: '闹',
  躍: '跃', 噴: '喷', 謠: '谣', 詛: '诅', 鑽: '钻', 錘: '锤', 鏈: '链', 鐮: '镰',
  拋: '抛', 搖: '摇', 掃: '扫', 捲: '卷', 揮: '挥', 擋: '挡', 擴: '扩', 昇: '升',
  湧: '涌', 淨: '净', 灑: '洒', 潛: '潜', 瀾: '澜', 濺: '溅', 澤: '泽', 濁: '浊',
  濃: '浓', 濤: '涛', 燒: '烧', 燈: '灯', 燃: '燃', 燦: '灿', 燭: '烛', 爆: '爆',
  貓: '猫', 獻: '献', 環: '环', 癱: '瘫', 盡: '尽', 盪: '荡', 盤: '盘', 礎: '础',
  萬: '万', 種: '种', 穫: '获', 竄: '窜', 類: '类', 級: '级', 終: '终', 經: '经',
  綠: '绿', 維: '维', 緊: '紧', 織: '织', 繞: '绕', 續: '续', 罰: '罚', 聽: '听',
  腳: '脚', 膚: '肤', 膨: '膨', 膽: '胆', 臉: '脸', 臨: '临', 舉: '举', 蘇: '苏',
  蘋: '苹', 處: '处', 襲: '袭', 視: '视', 觀: '观', 記: '记', 設: '设', 試: '试',
  話: '话', 說: '说', 調: '调', 謎: '谜', 證: '证', 識: '识', 讓: '让', 貴: '贵',
  費: '费', 賣: '卖', 賽: '赛', 載: '载', 輕: '轻', 輸: '输', 運: '运', 過: '过',
  達: '达', 遠: '远', 選: '选', 遺: '遗', 還: '还', 邊: '边', 開: '开', 陣: '阵',
  難: '难', 雜: '杂', 離: '离', 順: '顺', 頭: '头', 顆: '颗', 題: '题',
  願: '愿', 顯: '显', 飲: '饮', 飽: '饱', 餘: '余', 驅: '驱', 騎: '骑', 騷: '骚',
  髮: '发', 鬆: '松', 齒: '齿', 點: '点', 齊: '齐', 黃: '黄', 麗: '丽', 鹽: '盐',
  愛: '爱', 廣: '广', 奧: '奥', 勝: '胜', 單: '单', 國: '国', 圖: '图', 圓: '圆',
  極: '极', 殺: '杀', 滿: '满', 溫: '温', 熱: '热', 亂: '乱', 亞: '亚',
  後: '后', 裡: '里', 裏: '里', 發: '发', 隻: '只', 週: '周', 乾: '干', 幹: '干',
  麵: '面', 牠: '它', 區: '区', 專: '专', 錯: '错', 銀: '银', 銅: '铜', 鎮: '镇',
  長: '长', 門: '门', 閉: '闭', 劇: '剧', 創: '创', 剛: '刚',
  數: '数', 標: '标', 樣: '样', 檢: '检', 權: '权', 條: '条', 樂: '乐', 歐: '欧',
  歸: '归', 決: '决', 沒: '没', 淺: '浅', 潔: '洁', 潑: '泼', 演: '演',
  烏: '乌', 煙: '烟', 煩: '烦', 熊: '熊', 熟: '熟', 犧: '牺', 獵: '猎',
  畫: '画', 當: '当', 異: '异', 監: '监', 研: '研', 碎: '碎', 禦: '御',
  禱: '祷', 稱: '称', 穩: '稳', 競: '竞', 簡: '简', 紅: '红', 納: '纳', 紫: '紫',
  細: '细', 統: '统', 給: '给', 緩: '缓', 練: '练', 總: '总', 縫: '缝', 縮: '缩',
  羅: '罗', 耀: '耀', 聚: '聚', 脈: '脉', 髒: '脏', 興: '兴', 艦: '舰',
  草: '草', 藥: '药', 蛇: '蛇', 蠻: '蛮', 裝: '装', 覆: '覆', 見: '见', 規: '规',
  親: '亲', 誇: '夸', 詳: '详', 語: '语', 誤: '误', 誰: '谁', 課: '课', 談: '谈',
  請: '请', 論: '论', 謝: '谢', 負: '负', 質: '质', 賞: '赏', 贏: '赢', 趨: '趋',
  車: '车', 進: '进', 這: '这', 違: '违', 遙: '遥',
  隨: '随', 預: '预', 領: '领', 額: '额',
  飢: '饥', 飯: '饭', 鮮: '鲜', 鯨: '鲸', 鱷: '鳄', 鳳: '凤', 鴉: '鸦', 鴨: '鸭',
  鷹: '鹰', 鶴: '鹤', 麻: '麻',
}

export function normalizeZhKey(raw: string): string {
  const cleaned = raw
    .replace(/[\s\u3000·・•（）()\[\]【】\-—–_'’!！?？]/g, '')
    .trim()
  let out = ''
  for (const ch of cleaned) {
    out += TRAD_TO_SIMP_CHARS[ch] ?? ch
  }
  return out.toLowerCase()
}

function normalizeAbilityKey(raw: string): string {
  return normalizeZhKey(raw)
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

function buildMovesMap(list: MoveEntryDict[]): Map<string, MoveEntryDict> {
  const map = new Map<string, MoveEntryDict>()
  // 第一轮：优先写入规范简体名与 ID，确保不被其他招式别名覆盖
  for (const entry of list) {
    if (!entry?.nameZh) continue
    map.set(String(entry.id), entry)
    map.set(entry.nameZh, entry)
    map.set(entry.nameZh.trim(), entry)
    const normZh = normalizeZhKey(entry.nameZh)
    if (normZh && !map.has(normZh)) map.set(normZh, entry)
  }
  // 第二轮：补充别名、英文名、日文名
  for (const entry of list) {
    if (!entry?.nameZh) continue
    for (const al of entry.aliases ?? []) {
      if (!al) continue
      if (!map.has(al)) map.set(al, entry)
      const normAl = normalizeZhKey(al)
      if (normAl && !map.has(normAl)) map.set(normAl, entry)
    }
    if (entry.nameEn) {
      const normEn = normalizeZhKey(entry.nameEn)
      if (normEn && !map.has(normEn)) map.set(normEn, entry)
    }
    if (entry.nameJa) {
      const normJa = normalizeZhKey(entry.nameJa)
      if (normJa && !map.has(normJa)) map.set(normJa, entry)
    }
  }
  return map
}

export async function loadMovesList(force = false): Promise<MoveEntryDict[]> {
  if (!force && movesListCache) return movesListCache
  if (!force && movesPromise) return movesPromise

  movesPromise = fetchJson<MoveEntryDict[]>('/data/moves.json', '招式百科数据')
    .then((data) => {
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('招式百科数据为空或格式不正确。')
      }
      movesListCache = data
      movesMapCache = buildMovesMap(data)
      return data
    })
    .catch((err) => {
      movesPromise = null
      throw err
    })

  return movesPromise
}

export async function loadMovesMap(force = false): Promise<Map<string, MoveEntryDict>> {
  if (!force && movesMapCache) return movesMapCache
  const list = await loadMovesList(force)
  if (!movesMapCache) {
    movesMapCache = buildMovesMap(list)
  }
  return movesMapCache
}

export async function getMoveDetail(nameOrId: string | number): Promise<MoveEntryDict | null> {
  const raw = String(nameOrId ?? '').trim()
  if (!raw) return null
  const map = await loadMovesMap()
  return (
    map.get(raw) ??
    map.get(normalizeZhKey(raw)) ??
    null
  )
}

export async function loadMoveLearnsets(force = false): Promise<MoveLearnsetData> {
  if (!force && moveLearnsetsCache) return moveLearnsetsCache
  if (!force && moveLearnsetsPromise) return moveLearnsetsPromise

  moveLearnsetsPromise = fetchJson<MoveLearnsetData>('/data/move-learnsets.json', '招式习得倒排索引')
    .then((data) => {
      if (!data || !data.byMove || !Array.isArray(data.formKeys)) {
        throw new Error('招式习得倒排索引格式不正确。')
      }
      moveLearnsetsCache = data
      return data
    })
    .catch((err) => {
      moveLearnsetsPromise = null
      throw err
    })

  return moveLearnsetsPromise
}

export async function loadEggParents(force = false): Promise<EggParentsMap> {
  if (!force && eggParentsCache) return eggParentsCache
  if (!force && eggParentsPromise) return eggParentsPromise

  eggParentsPromise = fetchJson<EggParentsMap>('/data/egg-parents.json', '蛋招式亲代索引')
    .then((data) => {
      if (!data || typeof data !== 'object') {
        throw new Error('蛋招式亲代索引格式不正确。')
      }
      eggParentsCache = data
      return data
    })
    .catch((err) => {
      eggParentsPromise = null
      throw err
    })

  return eggParentsPromise
}

export async function loadBattleRoster(force = false): Promise<BattleRosterDataset> {
  if (!force && battleRosterCache) return battleRosterCache
  if (!force && battleRosterPromise) return battleRosterPromise

  battleRosterPromise = fetchJson<BattleRosterDataset>('/data/battle-roster.json', '对战实战形态索引')
    .then((data) => {
      if (!data || !Array.isArray(data.entries)) {
        throw new Error('对战实战形态索引格式不正确。')
      }
      battleRosterCache = data
      return data
    })
    .catch((err) => {
      battleRosterPromise = null
      throw err
    })

  return battleRosterPromise
}

export async function loadBossBattles(force = false): Promise<BossBattlesDataset> {
  if (!force && bossBattlesCache) return bossBattlesCache
  if (!force && bossBattlesPromise) return bossBattlesPromise

  bossBattlesPromise = fetchJson<BossBattlesDataset>('/data/boss-battles.json', '全世代 Boss 战斗数据')
    .then((data) => {
      if (!data || !Array.isArray(data.trainers)) {
        throw new Error('全世代 Boss 战斗数据格式不正确。')
      }
      bossBattlesCache = data
      return data
    })
    .catch((err) => {
      bossBattlesPromise = null
      throw err
    })

  return bossBattlesPromise
}

export async function loadBattleMediaManifest(force = false): Promise<BattleMediaManifest> {
  if (!force && battleMediaManifestCache) return battleMediaManifestCache
  if (!force && battleMediaManifestPromise) return battleMediaManifestPromise

  battleMediaManifestPromise = fetchJson<BattleMediaManifest>('/data/battle-media-manifest.json', '对战立绘与徽章清单')
    .then((data) => {
      if (!data || typeof data.trainer !== 'object' || typeof data.badge !== 'object') {
        throw new Error('对战立绘与徽章清单格式不正确。')
      }
      battleMediaManifestCache = data
      return data
    })
    .catch((err) => {
      battleMediaManifestPromise = null
      throw err
    })

  return battleMediaManifestPromise
}

export function clearDataCache(): void {
  indexCache = null
  indexPromise = null
  metaCache = null
  abilitiesListCache = null
  abilitiesMapCache = null
  abilitiesPromise = null
  movesListCache = null
  movesMapCache = null
  movesPromise = null
  moveLearnsetsCache = null
  moveLearnsetsPromise = null
  eggParentsCache = null
  eggParentsPromise = null
  battleRosterCache = null
  battleRosterPromise = null
  bossBattlesCache = null
  bossBattlesPromise = null
  battleMediaManifestCache = null
  battleMediaManifestPromise = null
  detailCache.clear()
  detailPromises.clear()
}
