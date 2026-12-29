import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { COMPETITIVE_ITEMS } from '../src/data/competitiveItems.ts'
import { ITEM_ZH_TO_EN } from '../src/lib/showdownCodec.ts'
import { normalizeZhKey } from '../src/lib/dataLoader.ts'

// ---------------------------------------------------------------------------
// 类型定义（对应 public/data/items.json 与 public/data/tm-catalog.json）
// ---------------------------------------------------------------------------

type ItemCategory =
  | 'pokeball'
  | 'berry'
  | 'battle'
  | 'evolution'
  | 'breeding'
  | 'medicine'
  | 'vitamin'
  | 'treasure'
  | 'other'

interface BerryInfo {
  flavors?: string[]
  growthHours?: number
  maxYield?: number
  naturalGiftType?: string
  naturalGiftPower?: number
  confusedNatures?: string[]
}

interface WildHolderRef {
  pokemonId: number
  formKey?: string
  versions: string
  chance: string
}

interface ItemEntry {
  id: string
  nameZh: string
  nameEn: string
  nameJa: string
  aliases?: string[]
  category: ItemCategory
  subCategory?: string
  gen?: number
  desc: string
  battleEffect?: string
  flingPower?: number
  berryInfo?: BerryInfo
  wildHolders?: WildHolderRef[]
  usedByBossCount?: number
}

interface ItemsDataset {
  version: number
  source: string
  archiveDate: string
  itemCount: number
  categoryCounts: Record<ItemCategory, number>
  items: ItemEntry[]
}

type TmKind = 'TM' | 'TR' | 'HM'

interface TmGenerationSummary {
  gen: number
  gameGroup: string
  kinds: TmKind[]
  count: number
}

interface TmCatalogEntry {
  id: string
  gen: number
  gameGroup: string
  kind: TmKind
  code: string
  number: number
  moveId: number
  moveNameZh: string
  obtain: string
  obtainMissing?: boolean
}

interface TmCatalogDataset {
  version: number
  source: string
  archiveDate: string
  entryCount: number
  generations: TmGenerationSummary[]
  entries: TmCatalogEntry[]
}

// ---------------------------------------------------------------------------
// 加载离线 JSON 与交叉引用数据集
// ---------------------------------------------------------------------------

const DATA_DIR = path.resolve(process.cwd(), 'public/data')

const itemsRaw = fs.readFileSync(path.join(DATA_DIR, 'items.json'), 'utf8')
const itemsDataset = JSON.parse(itemsRaw) as ItemsDataset

const tmRaw = fs.readFileSync(path.join(DATA_DIR, 'tm-catalog.json'), 'utf8')
const tmDataset = JSON.parse(tmRaw) as TmCatalogDataset

const movesList = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'moves.json'), 'utf8'),
) as Array<{ id: number; nameZh: string; nameEn: string }>

const pokedexIndex = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'pokedex-index.json'), 'utf8'),
) as Array<{ id: number; nameZh: string; forms?: Array<{ key: string; name: string }> }>

const bossBattles = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'boss-battles.json'), 'utf8'),
) as {
  trainers: Array<{
    battles: Array<{
      team: Array<{ item?: string | null }>
    }>
  }>
}

const naturesDataset = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'natures.json'), 'utf8'),
) as {
  natures: Array<{ nameZh: string; confusedBerry: string | null }>
  mints: Array<{ nameZh: string }>
}

const TEMPLATE_JUNK_RE = /(\{\{\{|\}\}\}|\[\[|\]\]|#invoke:|UNIQ--|表达式错误|表達式錯誤)/
// 严格纯繁体字符集（已排除所有简繁同形字），确保全量离线 JSON 零繁体残余
const FORBIDDEN_TRAD_RE =
  /[並乾亂亞來個們偉側偽傑傘備傳債傷傾僅僑僕價儀億儉償優儲兌兒內兩冊凍凜凱別刪則剎剛剝創劃劇劉劍劑勁動務勝勞勢勳勵勸區協卻厭參員唸問啞喚喪喬單嗎嘆嘗嘯噴嚇嚴囉國圍園圓圖團執堅報場塊塵墜墮壇壓壘壞壟壯壺壽夠夢夥夾奧奪奮妝娛婦媽嬌嬰孫學宮實寧審寫寬寵寶將專尋對導屆層屬岡峯島峽嵐嶄嶺嶼嶽巖帥師帳帶幣幫幬幹幾庫廁廚廟廠廢廣廳張強彈彌彎彙彥彫後徑從復徵徹恆恥悅悶惡惱愛態慘慚慟慣慮慶憂憑憤憮憲憶懇應懲懶懷懸懼戀戰戲拋捨捲掃採揚換揮損搖搗搶摳撐撥撫撲撿擇擊擋擔據擠擬擰擱擲擴擺擾攏攔攙攜攝攢攤攪攬敗敘敵數斂斃斬斷於昇時晝暈暢暫曆曉曠曬書會朧東條楊楓業極構槍樂樓標樣樹橋機檔檢櫃櫻欄權歐歡歲歷歸殘殺殼毀氈氣氫決沒沖況洩洶涼淨淵淺渦測渾湊湧湯準溝溫溼滄滅滌滯滲滾滿漁漢漬漲漸潑潔潛潤潰澀澆澤澱濁濃濕濟濤濫濱濺濾瀉瀋瀏瀕瀝瀟瀧瀾灑灘灣災為無煉煙煢煥煩熒熱熾燈燒燙營燦燭燴燼燿爍爐爛爭爺爾牆牘牠牽犖犧狀猶獄獅獎獨獰獲獵獸獻現瑣瑤瑩瑪環瓊甦畢畫異當疇疊痺瘋瘡療癒癡癢癱發皚皺盜盡監盤盧盪眞眥眾睜矯砲確碼磚礎礙礦礪礫祕禍禎禦禪禮禱種稱積穩穫窩窮窯窺竄竅竈競筆箏節範築篤篩簡簫簽簾籃籌籠籤籬粵糞糧糰糾紀約紅紋納純紙級紛紡紮細紳紹終組絆結絕絞給統絲綁經綜綠維網綴緊緒線緝緣編緩練緻縛縫縮縱總績織繞繩繪繫繭繼續纏纖纜罰罷羅羈義習翹聖聞聯聰聲聳職聽聾肅脅脈脫脹腎腦腫腳腸膚膠膩膽臉臟臥臨臺與興舉舊艙艦艷莖華萬葉葦蒼蓋薩藍藝藥蘆蘇蘋蘭處虛號虧蝕蝦螞蟲蟻蠅蠍蠑蠟蠱蠻術衛衝裏補裝裡製複褲襖襪襯襲見規視親覺覽觀觸訂計訊討訓託記訟訣訪設許訴診註評詛詞詠詢試詩詭話該詳誇誌認誕誘語誠誤說誰課調談請論諦諸諾謀謁謂謎講謝謠謳謹證識譜譯議護譽讀變讓讚豔豬貓貝負財貢貧貨販貪貫責貯貴貶買貸費貼貽貿賀資賈賊賓賜賞賠賢賣賦質賭賴賺購賽贈贊贏贖趕趙趨跡踐蹤躍軀車軌軍軒軟軸較載輔輕輛輝輩輪輯輸輻轉轟辦辭農迴這連週進遊運過達違遙遜遞遠適遲選遺遼邁還邊邏郵鄉鄰醜醫釀釋釐釘針鈴鈷鉛鉢鉤銀銅銳鋁鋏鋒鋪鋼錄錘錢錦錫錯錳錶鍋鍍鍛鍵鍾鎖鎚鎧鎩鎮鏈鏟鏡鏢鏵鏽鐘鐮鐵鑄鑑鑰鑽鑿鑲長門閃閉開閑閒間閘閣閥閩閱闆闇闊關闡闢陣陰陳陸陽隊階隕際隨險隱隻雖雙雜雞離難雲電霧靈靜韓響頁頂項順須預頑頓頗領頭頸頻顆題額顎顏願顛類顧顯顱風飄飛飢飯飲飼飽飾餃餅養餌餓餘館馬馭馮馳馴駁駐駕駛駝駭駱騎騙騰騷驀驅驕驗驚驛驟驢髒體髮鬆鬚鬥鬧鬱魘魚魯鮑鮮鯉鯊鯛鯨鯰鰭鰻鱗鱷鱸鳥鳳鳴鴉鴨鴻鴿鵑鵝鶴鷹鷺鸚鹹鹼鹽麗麥麵麼黃點黨齊齒龍龐龔龜]/

const VALID_CATEGORIES = new Set<ItemCategory>([
  'pokeball',
  'berry',
  'battle',
  'evolution',
  'breeding',
  'medicine',
  'vitamin',
  'treasure',
  'other',
])

// 建立名称/别名查找索引
const itemByKey = new Map<string, ItemEntry>()
for (const item of itemsDataset.items) {
  itemByKey.set(item.nameZh, item)
  itemByKey.set(normalizeZhKey(item.nameZh), item)
  for (const al of item.aliases ?? []) {
    if (!itemByKey.has(al)) itemByKey.set(al, item)
    const normAl = normalizeZhKey(al)
    if (normAl && !itemByKey.has(normAl)) itemByKey.set(normAl, item)
  }
}

function findItem(name: string): ItemEntry | undefined {
  return itemByKey.get(name) ?? itemByKey.get(normalizeZhKey(name))
}

// ---------------------------------------------------------------------------
// 1. public/data/items.json 测试套件
// ---------------------------------------------------------------------------

describe('public/data/items.json 结构、体积与纯净度校验', () => {
  it('文件体积处于轻量目标区间（250–520 KB）且顶层元数据准确', () => {
    const sizeBytes = Buffer.byteLength(itemsRaw, 'utf8')
    const sizeKb = sizeBytes / 1024
    assert.ok(
      sizeKb >= 250 && sizeKb <= 520,
      `items.json 体积超出合理区间: ${sizeKb.toFixed(1)} KB (期望 250–520 KB)`,
    )
    assert.equal(itemsDataset.version, 1)
    assert.equal(itemsDataset.source, '52poke-wiki')
    assert.ok(itemsDataset.archiveDate)
    assert.equal(itemsDataset.itemCount, itemsDataset.items.length)
    assert.ok(itemsDataset.items.length >= 650, `收录道具数量偏少: ${itemsDataset.items.length}`)

    // 验证 categoryCounts 与实际列表完全一致
    const actualCounts: Record<string, number> = {}
    for (const item of itemsDataset.items) {
      actualCounts[item.category] = (actualCounts[item.category] ?? 0) + 1
    }
    for (const cat of VALID_CATEGORIES) {
      assert.equal(
        itemsDataset.categoryCounts[cat],
        actualCounts[cat] ?? 0,
        `分类 ${cat} 计数不一致`,
      )
    }
  })

  it('所有道具 id / nameZh 唯一、字段有效、零模板残渣且零繁体残余', () => {
    const seenIds = new Set<string>()
    const seenNames = new Set<string>()

    for (const item of itemsDataset.items) {
      assert.ok(item.id && !seenIds.has(item.id), `重复或空 id: ${item.id}`)
      seenIds.add(item.id)
      assert.ok(item.nameZh && !seenNames.has(item.nameZh), `重复或空 nameZh: ${item.nameZh}`)
      seenNames.add(item.nameZh)

      assert.ok(item.nameEn && item.nameEn.trim().length > 0, `缺少英文名: ${item.nameZh}`)
      assert.ok(item.desc && item.desc.trim().length > 0, `缺少中文描述: ${item.nameZh}`)
      assert.ok(VALID_CATEGORIES.has(item.category), `非法分类: ${item.nameZh} -> ${item.category}`)
      assert.ok(
        typeof item.gen === 'number' && item.gen >= 1 && item.gen <= 9,
        `缺少或非法引入世代: ${item.nameZh} -> ${item.gen}`,
      )

      for (const field of [item.nameZh, item.desc, item.battleEffect ?? '', item.subCategory ?? '']) {
        assert.ok(!TEMPLATE_JUNK_RE.test(field), `道具 ${item.nameZh} 含模板残渣: ${field}`)
        assert.ok(!FORBIDDEN_TRAD_RE.test(field), `道具 ${item.nameZh} 含繁体残余: ${field}`)
      }
      // 不塞图片链接或 data URI
      assert.ok(!/https?:\/\/|data:image\/|\.png|\.webp/i.test(item.desc), `描述中不应含图片: ${item.nameZh}`)
    }
  })
})

describe('public/data/items.json 全覆盖与跨数据集外键一致性校验', () => {
  it('100% 覆盖 src/data/competitiveItems.ts 全部 51 项实战携带道具', () => {
    assert.equal(COMPETITIVE_ITEMS.length, 51)
    for (const comp of COMPETITIVE_ITEMS) {
      const hit = findItem(comp.nameZh)
      assert.ok(hit, `competitiveItems 道具未收录: ${comp.nameZh}`)
      assert.ok(hit.battleEffect && hit.battleEffect.length > 0, `对战道具缺少 battleEffect: ${comp.nameZh}`)
    }
    // 验证旧译别名映射（咒术之符 -> 诅咒之符）
    assert.equal(findItem('咒术之符')?.nameZh, '诅咒之符')
  })

  it('100% 覆盖 public/data/boss-battles.json 全部 94 项道具且 usedByBossCount 统计精确一致', () => {
    const expectedBossCounts = new Map<string, number>()
    for (const tr of bossBattles.trainers) {
      for (const b of tr.battles) {
        const seenInBattle = new Set<string>()
        for (const m of b.team) {
          const it = (m.item ?? '').trim()
          if (it) seenInBattle.add(it)
        }
        for (const it of seenInBattle) {
          expectedBossCounts.set(it, (expectedBossCounts.get(it) ?? 0) + 1)
        }
      }
    }
    assert.equal(expectedBossCounts.size, 94)

    for (const [itemName, expectedCount] of expectedBossCounts.entries()) {
      const hit = findItem(itemName)
      assert.ok(hit, `boss-battles 道具未收录: ${itemName}`)
      assert.equal(
        hit.usedByBossCount,
        expectedCount,
        `boss-battles 统计次数不一致 (${itemName}): 期望 ${expectedCount}，实际 ${hit.usedByBossCount}`,
      )
    }

    // 重点样本抽查
    assert.equal(findItem('文柚果')?.usedByBossCount, 91)
    assert.equal(findItem('气势披带')?.usedByBossCount, 28)
    assert.equal(findItem('吃剩的东西')?.usedByBossCount, 23)
  })

  it('100% 覆盖 src/lib/showdownCodec.ts 全部携带道具映射', () => {
    const uniqueZhFromShowdown = new Set<string>()
    for (const [k] of ITEM_ZH_TO_EN.entries()) {
      // 只检查原始中文条目（排除已规范化的小写重复键）
      if (/[\u4e00-\u9fff]/.test(k)) {
        uniqueZhFromShowdown.add(k)
      }
    }
    assert.ok(uniqueZhFromShowdown.size >= 200, `showdownCodec 道具数异常: ${uniqueZhFromShowdown.size}`)
    for (const zh of uniqueZhFromShowdown) {
      const hit = findItem(zh)
      assert.ok(hit, `showdownCodec 道具未收录: ${zh}`)
    }
    // 典型简称与别名核查
    assert.equal(findItem('棱镜')?.nameZh, '美丽鳞片')
    assert.equal(findItem('失误保险')?.nameZh, '打空保险')
    assert.equal(findItem('剩饭')?.nameZh, '吃剩的东西')
    assert.equal(findItem('气腰')?.nameZh, '气势披带')
  })

  it('全量覆盖 21 种薄荷、主流精灵球、降努力值 6 果、5 混乱半血果与 18 抗性果（且树果数据无空列偏移）', () => {
    // 21 种薄荷与 natures.json 100% 对齐
    for (const m of naturesDataset.mints) {
      const hit = findItem(m.nameZh)
      assert.ok(hit, `薄荷缺失: ${m.nameZh}`)
      assert.equal(hit.category, 'breeding')
    }

    // 主流精灵球
    const mustHaveBalls = [
      '精灵球', '超级球', '高级球', '大师球', '先机球', '黑暗球', '计时球',
      '重复球', '捕网球', '潜水球', '巢穴球', '豪华球', '治愈球', '纪念球',
      '速度球', '等级球', '诱饵球', '沉重球', '甜蜜球', '友友球', '月亮球',
      '梦境球', '究极球', '狩猎球', '竞赛球',
    ]
    for (const ball of mustHaveBalls) {
      const hit = findItem(ball)
      assert.ok(hit && hit.category === 'pokeball', `精灵球缺失或分类错误: ${ball}`)
    }

    // 降努力值 6 果
    const evBerries = ['榴石果', '藻根果', '比巴果', '哈密果', '萄葡果', '茄番果']
    for (const b of evBerries) {
      const hit = findItem(b)
      assert.ok(hit && hit.category === 'berry', `降努力值树果缺失: ${b}`)
      assert.ok(hit.berryInfo?.flavors && hit.berryInfo.flavors.length > 0, `树果缺口味: ${b}`)
      assert.ok(typeof hit.berryInfo?.growthHours === 'number', `树果缺生长小时: ${b}`)
      assert.ok(hit.berryInfo?.naturalGiftType && hit.berryInfo?.naturalGiftPower, `树果缺自然之恩: ${b}`)
    }

    // 5 种混乱半血果与 natures.json 100% 双向一致
    const expectedConfusedByBerry = new Map<string, string[]>()
    for (const n of naturesDataset.natures) {
      if (n.confusedBerry) {
        const list = expectedConfusedByBerry.get(n.confusedBerry) ?? []
        list.push(n.nameZh)
        expectedConfusedByBerry.set(n.confusedBerry, list)
      }
    }
    assert.equal(expectedConfusedByBerry.size, 5)
    for (const [berryZh, expectedNatures] of expectedConfusedByBerry.entries()) {
      const hit = findItem(berryZh)
      assert.ok(hit && hit.category === 'berry', `混乱半血果缺失: ${berryZh}`)
      assert.deepEqual(
        [...(hit.berryInfo?.confusedNatures ?? [])].sort(),
        [...expectedNatures].sort(),
        `混乱半血果 ${berryZh} 对应混乱性格不一致`,
      )
      assert.equal(hit.berryInfo?.flavors?.length, 1, `混乱半血果 ${berryZh} 应为单一口味`)
    }

    // 18 种抗性果
    const resistBerries = [
      '巧可果', '千香果', '烛木果', '罗子果', '番荔果', '莲蒲果',
      '通通果', '腰木果', '棱瓜果', '福禄果', '扁樱果', '草蚕果',
      '佛柑果', '莓榴果', '刺耳果', '霹霹果', '灯浆果', '洛玫果',
    ]
    for (const b of resistBerries) {
      const hit = findItem(b)
      assert.ok(hit && hit.category === 'berry', `抗性果缺失: ${b}`)
      assert.ok(hit.berryInfo?.flavors && hit.berryInfo.flavors.length > 0, `抗性果缺口味: ${b}`)
      assert.ok(hit.berryInfo?.naturalGiftType, `抗性果缺自然之恩属性: ${b}`)
      assert.ok(Boolean(hit.battleEffect?.trim()), `抗性减伤果缺少 battleEffect: ${b}`)
    }
  })

  it('wildHolders 与 pokedex-index.json 外键 100% 一致，且热门野生刷道具反查准确', () => {
    const speciesById = new Map(pokedexIndex.map((p) => [p.id, p]))
    let totalHolderRefs = 0

    for (const item of itemsDataset.items) {
      for (const wh of item.wildHolders ?? []) {
        totalHolderRefs++
        const sp = speciesById.get(wh.pokemonId)
        assert.ok(sp, `wildHolders pokemonId 不存在: ${item.nameZh} -> #${wh.pokemonId}`)
        if (wh.formKey) {
          const validKeys = new Set((sp.forms ?? []).map((f) => f.key))
          assert.ok(
            validKeys.has(wh.formKey),
            `wildHolders formKey 不存在: ${item.nameZh} -> #${wh.pokemonId}:${wh.formKey}`,
          )
        }
        assert.ok(wh.versions.length > 0 && /^\d+%$/.test(wh.chance), `wildHolders 格式异常: ${JSON.stringify(wh)}`)
        const badToks = wh.versions
          .split('/')
          .map((t) => t.trim())
          .filter((t) => t === 'TM' || t === 'PHGSS' || t === 'P')
        assert.equal(badToks.length, 0, `wildHolders 含异常版本词元: ${item.nameZh} -> ${wh.versions}`)
      }
    }
    assert.ok(totalHolderRefs >= 500, `野生携带反查条目偏少: ${totalHolderRefs}`)

    // 经典刷道具样本核查
    const lightBall = findItem('电气球')
    assert.ok(lightBall?.wildHolders?.some((w) => w.pokemonId === 25), '电气球应反查到 #0025 皮卡丘')
    const luckyEgg = findItem('幸运蛋')
    assert.ok(luckyEgg?.wildHolders?.some((w) => w.pokemonId === 113), '幸运蛋应反查到 #0113 吉利蛋')
    const metalCoat = findItem('金属膜')
    assert.ok(metalCoat?.wildHolders?.some((w) => w.pokemonId === 81), '金属膜应反查到 #0081 小磁怪')
    const leftovers = findItem('吃剩的东西')
    assert.ok(leftovers?.wildHolders?.some((w) => w.pokemonId === 143), '吃剩的东西应反查到 #0143 卡比兽')

    // 投掷威力典型核查
    assert.equal(findItem('黑色铁球')?.flingPower, 130)
    assert.equal(findItem('生命宝珠')?.flingPower, 30)
    assert.equal(findItem('吃剩的东西')?.flingPower, 10)
    assert.equal(findItem('力量护腕')?.flingPower, 70)
  })

  it('全库 battleEffect 覆盖率 ≥95%，此前漏抓的谜语人/双重效果/跨分类重点道具全部精准补齐', () => {
    const byId = new Map(itemsDataset.items.map((i) => [i.id, i]))
    const withEffect = itemsDataset.items.filter((i) => Boolean(i.battleEffect?.trim()))
    const coverage = withEffect.length / itemsDataset.items.length
    assert.ok(
      coverage >= 0.95,
      `battleEffect 覆盖率偏低: ${withEffect.length}/${itemsDataset.items.length} (${(coverage * 100).toFixed(2)}%, 期望 >= 95%)`,
    )

    // 零版本字母尾注残余、零标点撞车、零连字错误
    const verTailRe = /\b(?:R S E|F R L G|D P Pt|H G S S|B W|B 2 W 2|X Y|ΩR αS|S M|U S U M|S W S H|B D S P|L A|S V)\b/
    for (const item of withEffect) {
      const be = item.battleEffect!
      assert.ok(!be.includes('。；'), `battleEffect 含标点撞车（。；）: ${item.id} -> ${be}`)
      assert.ok(!be.includes('：；'), `battleEffect 含标点撞车（：；）: ${item.id} -> ${be}`)
      assert.ok(!be.includes('变成变成'), `battleEffect 含连字错误: ${item.id} -> ${be}`)
      assert.ok(!verTailRe.test(be), `battleEffect 含版本字母尾注: ${item.id} -> ${be}`)
      assert.equal(
        (be.match(/《/g) ?? []).length,
        (be.match(/》/g) ?? []).length,
        `battleEffect 含未闭合书名号截断: ${item.id} -> ${be}`,
      )
      for (const trad of ['匯', '韋', '烏', '鑲']) {
        assert.ok(!be.includes(trad), `battleEffect 含繁体漏字(${trad}): ${item.id}`)
      }
    }

    // oval-charm 不含半角逗号
    const ovalEffect = byId.get('oval-charm')?.battleEffect ?? ''
    assert.ok(ovalEffect.length > 0, '道具缺少 battleEffect: oval-charm')
    assert.ok(!ovalEffect.includes(','), `oval-charm battleEffect 不应含半角逗号: ${ovalEffect}`)

    // 17 项核心黄金回归断言
    const mustContain: Array<[string, string[]]> = [
      ['black-augurite', ['飞天螳螂', '劈斧螳螂']],
      ['auspicious-armor', ['炭小侍', '红莲铠骑']],
      ['malicious-armor', ['炭小侍', '苍炎刃鬼']],
      ['ice-stone', ['冰伊布', '六尾']],
      ['peat-block', ['圈圈熊', '月月熊']],
      ['reaper-cloth', ['彷徨夜灵', '黑夜魔灵']],
      ['deep-sea-tooth', ['特攻', '猎斑鱼']],
      ['razor-fang', ['畏缩', '天蝎王']],
      ['metal-coat', ['钢属性', '大钢蛇', '巨钳螳螂']],
      ['bottle-cap', ['极限特训']],
      ['adamant-mint', ['攻击', '特攻']],
      ['fire-tera-shard', ['50', '太晶属性']],
      ['exp-candy-xl', ['30000']],
      ['bug-memory', ['银伴战兽']],
      ['heart-scale', ['回忆招式']],
      ['armor-fossil', ['盾甲龙']],
      ['feather-ball', ['捕获率']],
    ]
    for (const [id, tokens] of mustContain) {
      const be = byId.get(id)?.battleEffect ?? ''
      assert.ok(be.length > 0, `道具缺少 battleEffect: ${id}`)
      for (const tok of tokens) {
        assert.ok(be.includes(tok), `${id} 的 battleEffect 缺少「${tok}」: ${be}`)
      }
    }
  })

  it('48 项精选高价值常驻功能重要物品与掉落进化物完整收录、分类精确且语义回归通过', () => {
    const byName = new Map(itemsDataset.items.map((i) => [i.nameZh, i]))

    const charms = [
      '闪耀护符',
      '圆形护符',
      '防晃护符',
      '证章护符',
      '经验护符',
      '晶耀护符',
      '红色卡娜莉玩偶',
      '金色卡娜莉玩偶',
      '粉红色卡娜莉玩偶',
      '绿色卡娜莉玩偶',
      '蓝色卡娜莉玩偶',
    ]
    const formItems = [
      '洛托姆型录',
      '基因之楔',
      '奈克洛索尔合体器',
      '奈克洛露奈合体器',
      '牵绊缰绳',
      '现形镜',
      '惩戒之壶',
      '葛拉西蒂亚花',
      '基格尔德多面体',
      '碧草面具',
    ]
    const evolutionItems = ['恶之挂轴', '水之挂轴', '索财灵的硬币']
    const battlePlates = ['净空石板', '传说石板']
    const systemItems = ['超级环', 'Z手环', 'Z强力手环', '极巨腕带', '太晶珠']
    const exploreTools = [
      '学习装置',
      '离洞绳',
      '宝可追踪',
      '对战搜寻器',
      '探宝器',
      '破旧钓竿',
      '好钓竿',
      '厉害钓竿',
      '音速自行车',
      '越野自行车',
      '自行车',
      '洛托姆自行车',
      '球果盒',
      '树果种植盆',
      '无限之笛',
      '同步器',
      '探险套装',
    ]

    assert.equal(charms.length, 11)
    assert.equal(formItems.length, 10)
    assert.equal(evolutionItems.length, 3)
    assert.equal(battlePlates.length, 2)
    assert.equal(systemItems.length, 5)
    assert.equal(exploreTools.length, 17)

    const all48 = [
      ...charms,
      ...formItems,
      ...evolutionItems,
      ...battlePlates,
      ...systemItems,
      ...exploreTools,
    ]
    assert.equal(new Set(all48).size, 48)

    for (const nm of evolutionItems) {
      const hit = byName.get(nm)
      assert.ok(hit, `缺少精选进化类重要物品: ${nm}`)
      assert.equal(hit.category, 'evolution', `${nm} 应归入 evolution，实得: ${hit.category}`)
    }
    for (const nm of battlePlates) {
      const hit = byName.get(nm)
      assert.ok(hit, `缺少精选属性石板: ${nm}`)
      assert.equal(hit.category, 'battle', `${nm} 应归入 battle，实得: ${hit.category}`)
    }
    const otherGroups: Array<[string, string[]]> = [
      ['常驻护符', charms],
      ['形态转换', formItems],
      ['对战系统', systemItems],
      ['探索与实用', exploreTools],
    ]
    for (const [expectedSub, list] of otherGroups) {
      for (const nm of list) {
        const hit = byName.get(nm)
        assert.ok(hit, `缺少精选常驻功能物(${expectedSub}): ${nm}`)
        assert.equal(hit.category, 'other', `${nm} 应归入 other，实得: ${hit.category}`)
        assert.equal(
          hit.subCategory,
          expectedSub,
          `${nm} 的 subCategory 应为「${expectedSub}」，实得: ${hit.subCategory}`,
        )
      }
    }

    // 关键别称检索命中校验
    const aliasChecks: Array<[string, string]> = [
      ['闪符', '闪耀护符'],
      ['捕获护符', '防晃护符'],
      ['洛托姆目录', '洛托姆型录'],
      ['DNA楔子', '基因之楔'],
      ['羁绊缰绳', '牵绊缰绳'],
    ]
    for (const [alias, expectedName] of aliasChecks) {
      assert.equal(findItem(alias)?.nameZh, expectedName, `别名「${alias}」未命中「${expectedName}」`)
    }

    // 关键 battleEffect 语义正确性校验
    const semanticChecks: Array<[string, RegExp[]]> = [
      ['闪耀护符', [/异色/]],
      ['圆形护符', [/蛋/]],
      ['防晃护符', [/捕获|捕捉/]],
      ['红色卡娜莉玩偶', [/经验/]],
      ['基因之楔', [/酋雷姆/]],
      ['恶之挂轴', [/熊徒弟/]],
      ['索财灵的硬币', [/999/, /进化/]],
      ['学习装置', [/经验/]],
      ['离洞绳', [/洞/]],
    ]
    for (const [nm, patterns] of semanticChecks) {
      const be = byName.get(nm)?.battleEffect ?? ''
      assert.ok(be.length > 0, `${nm} 缺少 battleEffect`)
      for (const re of patterns) {
        assert.match(be, re, `${nm} 的 battleEffect 语义不符合预期 (${re}): ${be}`)
      }
    }
  })
})

// ---------------------------------------------------------------------------
// 2. public/data/tm-catalog.json 测试套件
// ---------------------------------------------------------------------------

describe('public/data/tm-catalog.json 全世代招式机完整性与 moves.json 100% 外键一致', () => {
  it('文件体积处于轻量目标区间（160–460 KB，含紧凑锚点池 locPool/locSpans 与传说 Z-A 160 条），世代覆盖 Gen 1–9 且计数汇总准确', () => {
    const sizeBytes = Buffer.byteLength(tmRaw, 'utf8')
    const sizeKb = sizeBytes / 1024
    // 含紧凑锚点池 locPool + entry.locSpans（981/1,329 条带核准地点超链接）
    assert.ok(
      sizeKb >= 160 && sizeKb <= 460,
      `tm-catalog.json 体积超出合理区间: ${sizeKb.toFixed(1)} KB (期望 160–460 KB)`,
    )
    assert.equal(tmDataset.version, 1)
    assert.equal(tmDataset.source, '52poke-wiki')
    assert.equal(tmDataset.entryCount, tmDataset.entries.length)

    const sumCounts = tmDataset.generations.reduce((acc, g) => acc + g.count, 0)
    assert.equal(sumCounts, tmDataset.entries.length)

    // 全部 1–9 世代齐全
    const gensPresent = new Set(tmDataset.generations.map((g) => g.gen))
    for (let g = 1; g <= 9; g++) {
      assert.ok(gensPresent.has(g), `缺少第 ${g} 世代招式机`)
    }

    // 重点版本数量验收
    const svTms = tmDataset.entries.filter(
      (e) => e.gen === 9 && e.gameGroup === '朱/紫' && e.kind === 'TM',
    )
    assert.equal(svTms.length, 229, '《朱/紫》应完整收录 229 号 TM')

    const zaTms = tmDataset.entries.filter(
      (e) => e.gen === 9 && e.gameGroup === '传说 Z-A' && e.kind === 'TM',
    )
    assert.equal(zaTms.length, 160, '《传说 Z-A》应完整收录 160 号 TM')

    const trs = tmDataset.entries.filter((e) => e.kind === 'TR')
    assert.equal(trs.length, 100, '《剑/盾》应完整收录 100 号 TR (TR00–TR99)')

    const hms = tmDataset.entries.filter((e) => e.kind === 'HM')
    assert.ok(hms.length >= 40, `Gen 1–6 HM 数量偏少: ${hms.length}`)
  })

  it('100% 关联 public/data/moves.json 的 moveId 与 moveNameZh，零模板脏串与繁体残余', () => {
    const moveById = new Map(movesList.map((m) => [m.id, m]))
    const seenIds = new Set<string>()
    const validKinds = new Set<TmKind>(['TM', 'TR', 'HM'])

    for (const entry of tmDataset.entries) {
      assert.ok(entry.id && !seenIds.has(entry.id), `重复或空 id: ${entry.id}`)
      seenIds.add(entry.id)
      assert.ok(entry.gen >= 1 && entry.gen <= 9, `非法世代: ${entry.id}`)
      assert.ok(validKinds.has(entry.kind), `非法 kind: ${entry.id} -> ${entry.kind}`)
      assert.ok(/^(TM|TR|HM)\d{2,3}$/.test(entry.code), `code 格式异常: ${entry.id} -> ${entry.code}`)
      assert.ok(typeof entry.number === 'number' && entry.number >= 0, `非法 number: ${entry.id}`)

      // 100% 外键一致性
      const move = moveById.get(entry.moveId)
      assert.ok(move, `moveId 不存在于 moves.json: ${entry.id} -> ${entry.moveId}`)
      assert.equal(
        entry.moveNameZh,
        move.nameZh,
        `moveNameZh 与 moves.json 不一致: ${entry.id} (${entry.moveNameZh} vs ${move.nameZh})`,
      )

      // 零模板残渣（回归 ZIM Gen1-3 [[{{{4}}}招式|{{{4}}}]] 脏串）与零繁体残余
      assert.ok(entry.obtain && entry.obtain.trim().length > 0, `缺少获取方式: ${entry.id}`)
      for (const field of [entry.gameGroup, entry.code, entry.moveNameZh, entry.obtain]) {
        assert.ok(!TEMPLATE_JUNK_RE.test(field), `TM ${entry.id} 含模板残渣: ${field}`)
        assert.ok(!FORBIDDEN_TRAD_RE.test(field), `TM ${entry.id} 含繁体残余: ${field}`)
      }
    }
  })

  it('经典与边界招式机条目抽检全部精确', () => {
    const byId = new Map(tmDataset.entries.map((e) => [e.id, e]))

    const eq = byId.get('gen9-tm149')
    assert.ok(eq)
    assert.equal(eq.code, 'TM149')
    assert.equal(eq.moveNameZh, '地震')
    assert.equal(eq.moveId, 89)
    assert.ok(eq.obtain.includes('玻瓶市') || eq.obtain.includes('帕底亚'))

    const upperHand = byId.get('gen9-tm229')
    assert.ok(upperHand)
    assert.equal(upperHand.code, 'TM229')
    assert.equal(upperHand.moveNameZh, '快手还击')

    // 朱紫 DLC 招式机应具备完整制作材料而非 44 字截断
    const dlcRoar = byId.get('gen9-tm172')
    assert.ok(dlcRoar)
    assert.equal(dlcRoar.moveNameZh, '吼叫')
    assert.ok(dlcRoar.obtain.includes('制作：') && dlcRoar.obtain.includes('LP'))
    assert.ok(!dlcRoar.obtain.endsWith('…'), `gen9-tm172 不应被截断: ${dlcRoar.obtain}`)

    const svTruncated = tmDataset.entries.filter(
      (e) => e.gen === 9 && e.gameGroup === '朱/紫' && e.obtain.length === 44 && e.obtain.endsWith('…'),
    )
    assert.equal(svTruncated.length, 0, `朱/紫 TM 不应再出现 44 字截断: ${svTruncated.map((e) => e.id).join(',')}`)

    // 传说 Z-A 未收录条目标记 obtainMissing
    const zaMissing = tmDataset.entries.filter(
      (e) => e.gen === 9 && e.gameGroup === '传说 Z-A' && e.obtainMissing === true,
    )
    assert.equal(zaMissing.length, 160, '传说 Z-A 160 条暂未收录具体地点的 TM 应显式标 obtainMissing')

    // 剑盾 TR00 与 TM00
    assert.equal(byId.get('gen8-tr00')?.moveNameZh, '剑舞')
    assert.equal(byId.get('gen8-tm00')?.moveNameZh, '百万吨重拳')

    // Gen 6 TM94 版本分歧（XY=碎岩 / ORAS=秘密之力）
    assert.equal(byId.get('gen6-tm94-xy')?.moveNameZh, '碎岩')
    assert.equal(byId.get('gen6-tm94-oras')?.moveNameZh, '秘密之力')

    // Gen 4 HM05 版本分歧（DPPt=清除浓雾 / HGSS=潮旋）
    assert.equal(byId.get('gen4-hm05-dppt')?.moveNameZh, '清除浓雾')
    assert.equal(byId.get('gen4-hm05-hgss')?.moveNameZh, '潮旋')

    // Gen 1 HM01（52poke 规范名「居合劈」，对应 moves.json #15）
    const hm01 = byId.get('gen1-hm01')
    assert.ok(hm01)
    assert.equal(hm01.moveId, 15)
    assert.ok(hm01.obtain.includes('蓝色徽章'))
  })
})
