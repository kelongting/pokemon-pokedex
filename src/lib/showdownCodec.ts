import type { BattleRosterEntry } from '../types/battle.ts'
import type { PokemonTypeZh } from '../types/pokemon.ts'
import type { TeamMemberSlot } from '../types/team.ts'

// ---------------------------------------------------------------------------
// 类型定义
// ---------------------------------------------------------------------------

export interface ShowdownSpeciesInfo {
  id: number
  nameZh: string
  nameEn: string
  slug?: string
  forms?: Array<{
    key: string
    name: string
    kind?: string
    slug?: string
  }>
}

export interface ShowdownMoveInfo {
  id?: number
  nameZh: string
  nameEn?: string
  aliases?: string[]
  type?: string
}

export interface ShowdownAbilityInfo {
  id?: number
  nameZh: string
  nameEn?: string
}

export interface ShowdownCodeLookups {
  /** battle-roster 精确映射（entryKey -> BattleRosterEntry） */
  rosterMap: ReadonlyMap<string, BattleRosterEntry>
  /** 可选完整列表（不传时从 rosterMap.values() 推导） */
  rosterList?: readonly BattleRosterEntry[]
  /** 全国图鉴索引（用于解析物种英文名与形态 pokeapiSlug） */
  speciesList?: readonly ShowdownSpeciesInfo[] | null
  /** 招式字典（Map 或数组，需含 nameZh / nameEn） */
  moves?: ReadonlyMap<string, ShowdownMoveInfo> | readonly ShowdownMoveInfo[] | null
  /** 特性字典（Map 或数组，需含 nameZh / nameEn） */
  abilities?: ReadonlyMap<string, ShowdownAbilityInfo> | readonly ShowdownAbilityInfo[] | null
}

export interface ShowdownExportSlot extends TeamMemberSlot {
  /** 可选太晶属性（中文或英文，例如 '火' 或 'Fire'） */
  teraType?: PokemonTypeZh | string | null
  /** 可选昵称 */
  nickname?: string | null
  /** 可选性别 */
  gender?: 'M' | 'F' | null
  /** 可选等级（100 时默认省略） */
  level?: number | null
  /** 可选闪光标记 */
  shiny?: boolean
}

export interface ShowdownParsedMeta {
  slotIndex: number
  entryKey: string
  speciesDisplay: string
  nickname?: string
  gender?: 'M' | 'F'
  level?: number
  shiny?: boolean
  teraType?: PokemonTypeZh | null
  teraTypeRaw?: string
  nature?: string
  evs?: string
  ivs?: string
}

export interface ParseShowdownResult {
  ok: boolean
  members: Array<TeamMemberSlot | null>
  parsedCount: number
  warnings: string[]
  meta: ShowdownParsedMeta[]
  error?: string
}

// ---------------------------------------------------------------------------
// 文本归一化与简繁兜底
// ---------------------------------------------------------------------------

const BASIC_TRAD_TO_SIMP: Record<string, string> = {
  體: '体', 氣: '气', 護: '护', 靈: '灵', 電: '电', 龍: '龙', 鋼: '钢', 惡: '恶',
  飛: '飞', 蟲: '虫', 鬥: '斗', 濕: '湿', 潤: '润', 軀: '躯', 強: '强', 葉: '叶',
  變: '变', 換: '换', 機: '机', 關: '关', 靜: '静', 療: '疗', 鐵: '铁', 擊: '击',
  雙: '双', 壓: '压', 覺: '觉', 適: '适', 應: '应', 傷: '伤', 速: '速', 轉: '转',
  連: '连', 鎖: '锁', 銳: '锐', 殼: '壳', 龜: '龟', 鳥: '鸟', 魚: '鱼', 獸: '兽',
  風: '风', 雲: '云', 霧: '雾', 場: '场', 陽: '阳', 陰: '阴', 鏡: '镜', 網: '网',
  絲: '丝', 針: '针', 觸: '触', 劍: '剑', 險: '险', 衝: '冲', 鋒: '锋', 鳴: '鸣',
  聲: '声', 響: '响', 隱: '隐', 術: '术', 師: '师', 聖: '圣', 災: '灾', 寶: '宝',
  驚: '惊', 嚇: '吓', 夢: '梦', 時: '时', 間: '间', 動: '动', 勢: '势', 輪: '轮',
  迴: '回', 擲: '掷', 瘋: '疯', 斬: '斩', 淵: '渊', 嵐: '岚', 燼: '烬', 煉: '炼',
  熾: '炽', 輝: '辉', 閃: '闪', 墜: '坠', 滾: '滚', 渦: '涡', 滅: '灭', 轟: '轰',
  彈: '弹', 導: '导', 凍: '冻', 蝕: '蚀', 纏: '缠', 縛: '缚', 線: '线', 絕: '绝',
  斷: '断', 躍: '跃', 噴: '喷', 詛: '诅', 鑽: '钻', 錘: '锤', 鏈: '链', 鐮: '镰',
  拋: '抛', 搖: '摇', 掃: '扫', 捲: '卷', 揮: '挥', 擋: '挡', 擴: '扩', 湧: '涌',
  淨: '净', 灑: '洒', 潛: '潜', 瀾: '澜', 濺: '溅', 澤: '泽', 濁: '浊', 濃: '浓',
  濤: '涛', 燒: '烧', 燈: '灯', 燃: '燃', 燦: '灿', 燭: '烛', 環: '环', 癱: '瘫',
  盡: '尽', 盤: '盘', 礎: '础', 萬: '万', 種: '种', 類: '类', 級: '级', 終: '终',
  經: '经', 綠: '绿', 維: '维', 緊: '紧', 織: '织', 繞: '绕', 續: '续', 腳: '脚',
  膚: '肤', 膽: '胆', 臉: '脸', 臨: '临', 舉: '举', 蘇: '苏', 襲: '袭', 視: '视',
  觀: '观', 記: '记', 設: '设', 話: '话', 說: '说', 調: '调', 謎: '谜', 證: '证',
  識: '识', 讓: '让', 輕: '轻', 運: '运', 過: '过', 達: '达', 遠: '远', 選: '选',
  還: '还', 邊: '边', 開: '开', 陣: '阵', 難: '难', 離: '离', 順: '顺', 頭: '头',
  顆: '颗', 願: '愿', 顯: '显', 飲: '饮', 驅: '驱', 騎: '骑', 髮: '发', 鬆: '松',
  齒: '齿', 點: '点', 齊: '齐', 黃: '黄', 麗: '丽', 鹽: '盐', 愛: '爱', 廣: '广',
  奧: '奥', 勝: '胜', 單: '单', 國: '国', 圖: '图', 圓: '圆', 極: '极', 殺: '杀',
  滿: '满', 溫: '温', 熱: '热', 亂: '乱', 亞: '亚', 後: '后', 裡: '里', 裏: '里',
  發: '发', 隻: '只', 週: '周', 乾: '干', 幹: '干', 麵: '面', 專: '专', 錯: '错',
  銀: '银', 銅: '铜', 鎮: '镇', 長: '长', 門: '门', 閉: '闭', 劇: '剧', 創: '创',
  剛: '刚', 數: '数', 標: '标', 樣: '样', 檢: '检', 權: '权', 條: '条', 樂: '乐',
  歐: '欧', 歸: '归', 決: '决', 沒: '没', 淺: '浅', 潔: '洁', 潑: '泼', 演: '演',
  烏: '乌', 煙: '烟', 煩: '烦', 熟: '熟', 犧: '牺', 獵: '猎', 畫: '画', 當: '当',
  異: '异', 監: '监', 研: '研', 碎: '碎', 禦: '御', 稱: '称', 穩: '稳', 紅: '红',
  納: '纳', 細: '细', 統: '统', 給: '给', 緩: '缓', 練: '练', 總: '总', 縫: '缝',
  縮: '缩', 羅: '罗', 耀: '耀', 脈: '脉', 興: '兴', 艦: '舰', 藥: '药', 蠻: '蛮',
  裝: '装', 覆: '覆', 見: '见', 規: '规', 親: '亲', 誇: '夸', 詳: '详', 語: '语',
  誤: '误', 課: '课', 談: '谈', 請: '请', 論: '论', 謝: '谢', 負: '负', 質: '质',
  賞: '赏', 贏: '赢', 趨: '趋', 車: '车', 進: '进', 這: '这', 違: '违', 遙: '遥',
  隨: '随', 預: '预', 領: '领', 額: '额', 飢: '饥', 飯: '饭', 鮮: '鲜', 鯨: '鲸',
  鱷: '鳄', 鳳: '凤', 鴉: '鸦', 鴨: '鸭', 鷹: '鹰', 鶴: '鹤', 貓: '猫', 帶: '带',
  圍: '围', 鎧: '铠',
}

function toSimplified(raw: string): string {
  let out = ''
  for (const ch of raw) {
    out += BASIC_TRAD_TO_SIMP[ch] ?? ch
  }
  return out
}

export function normalizeLookupKey(raw: string): string {
  const pre = raw
    .replace(/♀/g, 'f')
    .replace(/♂/g, 'm')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFKC')
  const simp = toSimplified(pre)
  return simp
    .toLowerCase()
    .replace(/[\s\u3000\-_.'’`´:：,，;；/\\()（）\[\]【】!！?？·・•–—~～%％]/g, '')
    .trim()
}

// ---------------------------------------------------------------------------
// 18 属性中英文双向映射
// ---------------------------------------------------------------------------

export const TYPE_ZH_TO_EN: Readonly<Record<PokemonTypeZh, string>> = {
  一般: 'Normal',
  火: 'Fire',
  水: 'Water',
  电: 'Electric',
  草: 'Grass',
  冰: 'Ice',
  格斗: 'Fighting',
  毒: 'Poison',
  地面: 'Ground',
  飞行: 'Flying',
  超能力: 'Psychic',
  虫: 'Bug',
  岩石: 'Rock',
  幽灵: 'Ghost',
  龙: 'Dragon',
  恶: 'Dark',
  钢: 'Steel',
  妖精: 'Fairy',
}

export const TYPE_EN_TO_ZH: ReadonlyMap<string, PokemonTypeZh> = (() => {
  const map = new Map<string, PokemonTypeZh>()
  for (const [zh, en] of Object.entries(TYPE_ZH_TO_EN) as Array<[PokemonTypeZh, string]>) {
    map.set(normalizeLookupKey(en), zh)
    map.set(normalizeLookupKey(zh), zh)
  }
  // 常见简称容错
  map.set('普通', '一般')
  map.set('普', '一般')
  map.set('格', '格斗')
  map.set('地', '地面')
  map.set('飞', '飞行')
  map.set('超能', '超能力')
  map.set('超', '超能力')
  map.set('岩', '岩石')
  map.set('鬼', '幽灵')
  map.set('幽', '幽灵')
  map.set('仙', '妖精')
  map.set('妖', '妖精')
  return map
})()

export function translateTypeZhToEn(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed in TYPE_ZH_TO_EN) {
    return TYPE_ZH_TO_EN[trimmed as PokemonTypeZh]
  }
  const norm = normalizeLookupKey(trimmed)
  if (norm === 'stellar' || norm === '星晶') return 'Stellar'
  const zh = TYPE_EN_TO_ZH.get(norm)
  return zh ? TYPE_ZH_TO_EN[zh] : null
}

export function translateTypeEnToZh(raw: string): PokemonTypeZh | null {
  const norm = normalizeLookupKey(raw)
  return TYPE_EN_TO_ZH.get(norm) ?? null
}

// ---------------------------------------------------------------------------
// 携带道具中英文双向映射表（全覆盖 COMPETITIVE_ITEMS + 18 抗性果 + 高频对战道具）
// ---------------------------------------------------------------------------

const ITEM_PAIRS: ReadonlyArray<readonly [string, string, (readonly string[])?]> = [
  // —— 输出类（COMPETITIVE_ITEMS 全覆盖） ——
  ['生命宝珠', 'Life Orb'],
  ['讲究头带', 'Choice Band'],
  ['讲究眼镜', 'Choice Specs'],
  ['讲究围巾', 'Choice Scarf'],
  ['达人带', 'Expert Belt'],
  ['丝绸围巾', 'Silk Scarf'],
  ['黑色眼镜', 'Black Glasses', ['BlackGlasses']],
  ['木炭', 'Charcoal'],
  ['神秘水滴', 'Mystic Water'],
  ['磁铁', 'Magnet'],
  ['奇迹种子', 'Miracle Seed'],
  ['不融冰', 'Never-Melt Ice', ['NeverMeltIce']],
  ['金属膜', 'Metal Coat'],
  ['咒术之符', 'Spell Tag'],
  ['机变骰子', 'Loaded Dice'],
  ['爽喉喷雾', 'Throat Spray'],
  ['弱点保险', 'Weakness Policy'],
  ['驱劲能量', 'Booster Energy'],
  ['力量头带', 'Muscle Band'],
  ['博识眼镜', 'Wise Glasses'],
  // 补齐其余属性增伤道具
  ['黑带', 'Black Belt'],
  ['锐利鸟嘴', 'Sharp Beak'],
  ['毒针', 'Poison Barb'],
  ['柔软沙子', 'Soft Sand'],
  ['硬石头', 'Hard Stone'],
  ['银粉', 'Silver Powder', ['SilverPowder']],
  ['弯曲的汤匙', 'Twisted Spoon', ['TwistedSpoon']],
  ['龙之牙', 'Dragon Fang'],
  ['妖精之羽', 'Fairy Feather'],
  ['拳击手套', 'Punching Glove'],
  ['焦点镜', 'Scope Lens'],
  ['锐利之爪', 'Razor Claw'],
  ['广角镜', 'Wide Lens'],
  ['对焦镜', 'Zoom Lens'],
  ['节拍器', 'Metronome'],
  ['王者之证', "King's Rock"],
  ['电气球', 'Light Ball'],
  ['粗骨头', 'Thick Club'],
  ['大葱', 'Leek', ['Stick']],
  ['心之水滴', 'Soul Dew'],

  // —— 耐久与联防类（COMPETITIVE_ITEMS 全覆盖） ——
  ['吃剩的东西', 'Leftovers', ['剩饭']],
  ['厚底靴', 'Heavy-Duty Boots'],
  ['突击背心', 'Assault Vest'],
  ['气势披带', 'Focus Sash', ['气腰']],
  ['凸凸头盔', 'Rocky Helmet'],
  ['进化奇石', 'Eviolite', ['辉石']],
  ['气球', 'Air Balloon'],
  ['贝壳之铃', 'Shell Bell'],
  ['黑色污泥', 'Black Sludge'],
  ['大根茎', 'Big Root'],
  ['特性护具', 'Ability Shield'],
  ['美丽空壳', 'Shed Shell'],

  // —— 控场与战术类（COMPETITIVE_ITEMS 全覆盖） ——
  ['密探斗篷', 'Covert Cloak'],
  ['清净坠饰', 'Clear Amulet'],
  ['防尘护目镜', 'Safety Goggles'],
  ['光之黏土', 'Light Clay'],
  ['炽热岩石', 'Heat Rock'],
  ['潮湿岩石', 'Damp Rock'],
  ['沙沙岩石', 'Smooth Rock'],
  ['冰冷岩石', 'Icy Rock'],
  ['精神种子', 'Psychic Seed'],
  ['电气种子', 'Electric Seed'],
  ['青草种子', 'Grassy Seed'],
  ['薄雾种子', 'Misty Seed'],
  ['剧毒宝珠', 'Toxic Orb'],
  ['火焰宝珠', 'Flame Orb'],
  ['红牌', 'Red Card'],
  ['逃脱按键', 'Eject Button'],
  ['避难背包', 'Eject Pack'],
  ['心灵香草', 'Mental Herb'],
  ['白色香草', 'White Herb'],
  ['强力香草', 'Power Herb'],
  ['模仿香草', 'Mirror Herb'],
  ['大地膜', 'Terrain Extender'],
  ['客房服务', 'Room Service'],
  ['黑色铁球', 'Iron Ball'],
  ['后攻之尾', 'Lagging Tail'],
  ['附着针', 'Sticky Barb'],
  ['紧绑束带', 'Binding Band'],
  ['护具', 'Protective Pads'],
  ['万能伞', 'Utility Umbrella'],
  ['速度粉', 'Quick Powder'],
  ['先制之爪', 'Quick Claw'],
  ['光粉', 'Bright Powder', ['BrightPowder']],
  ['气势头带', 'Focus Band'],
  ['球根', 'Bulb'],
  ['充电电池', 'Cell Battery'],
  ['雪球', 'Snowball'],
  ['光苔', 'Luminous Moss'],
  ['棱镜', 'Prism Scale'],
  ['失误保险', 'Blunder Policy'],

  // —— 专属形态道具 ——
  ['水井面具', 'Wellspring Mask'],
  ['火灶面具', 'Hearthflame Mask'],
  ['础石面具', 'Cornerstone Mask'],
  ['腐朽的剑', 'Rusted Sword'],
  ['腐朽的盾', 'Rusted Shield'],
  ['大金刚宝玉', 'Adamant Crystal'],
  ['金刚宝珠', 'Adamant Orb'],
  ['大白宝玉', 'Lustrous Globe'],
  ['白玉宝珠', 'Lustrous Orb'],
  ['大白金宝玉', 'Griseous Core'],
  ['白金宝珠', 'Griseous Orb'],
  ['朱红色宝珠', 'Red Orb'],
  ['靛蓝色宝珠', 'Blue Orb'],
  // 石板
  ['火球石板', 'Flame Plate'],
  ['水滴石板', 'Splash Plate'],
  ['雷电石板', 'Zap Plate'],
  ['碧绿石板', 'Meadow Plate'],
  ['冰柱石板', 'Icicle Plate'],
  ['拳头石板', 'Fist Plate'],
  ['剧毒石板', 'Toxic Plate'],
  ['大地石板', 'Earth Plate'],
  ['蓝天石板', 'Sky Plate'],
  ['神奇石板', 'Mind Plate'],
  ['玉虫石板', 'Insect Plate'],
  ['岩石石板', 'Stone Plate'],
  ['妖怪石板', 'Spooky Plate'],
  ['龙之石板', 'Draco Plate'],
  ['恶颜石板', 'Dread Plate'],
  ['钢铁石板', 'Iron Plate'],
  ['妖精石板', 'Pixie Plate'],

  // —— 常用 Mega 石 ——
  ['喷火龙进化石X', 'Charizardite X'],
  ['喷火龙进化石Y', 'Charizardite Y'],
  ['妙蛙花进化石', 'Venusaurite'],
  ['水箭龟进化石', 'Blastoisinite'],
  ['超梦进化石X', 'Mewtwonite X'],
  ['超梦进化石Y', 'Mewtwonite Y'],
  ['胡地进化石', 'Alakazite'],
  ['耿鬼进化石', 'Gengarite'],
  ['袋兽进化石', 'Kangaskhanite'],
  ['凯罗斯进化石', 'Pinsirite'],
  ['暴鲤龙进化石', 'Gyaradosite'],
  ['化石翼龙进化石', 'Aerodactylite'],
  ['电龙进化石', 'Ampharosite'],
  ['巨钳螳螂进化石', 'Scizorite'],
  ['赫拉克罗斯进化石', 'Heracronite'],
  ['黑鲁加进化石', 'Houndoominite'],
  ['班基拉斯进化石', 'Tyranitarite'],
  ['火焰鸡进化石', 'Blazikenite'],
  ['沙奈朵进化石', 'Gardevoirite'],
  ['大嘴娃进化石', 'Mawilite'],
  ['波士可多拉进化石', 'Aggronite'],
  ['恰雷姆进化石', 'Medichamite'],
  ['雷电兽进化石', 'Manectite'],
  ['诅咒娃娃进化石', 'Banettite'],
  ['阿勃梭鲁进化石', 'Absolite'],
  ['烈咬陆鲨进化石', 'Garchompite'],
  ['路卡利欧进化石', 'Lucarionite'],
  ['暴雪王进化石', 'Abomasite'],
  ['蜥蜴王进化石', 'Sceptilite'],
  ['巨沼怪进化石', 'Swampertite'],
  ['勾魂眼进化石', 'Sablenite'],
  ['巨牙鲨进化石', 'Sharpedonite'],
  ['喷火驼进化石', 'Cameruptite'],
  ['七夕青鸟进化石', 'Altarianite'],
  ['冰鬼护进化石', 'Glalitite'],
  ['暴飞龙进化石', 'Salamencite'],
  ['巨金怪进化石', 'Metagrossite'],
  ['拉帝亚斯进化石', 'Latiasite'],
  ['拉帝欧斯进化石', 'Latiosite'],
  ['长耳兔进化石', 'Lopunnite'],
  ['艾路雷朵进化石', 'Galladite'],
  ['差不多娃娃进化石', 'Audinite'],
  ['蒂安希进化石', 'Diancite'],
  ['大针蜂进化石', 'Beedrillite'],
  ['大比鸟进化石', 'Pidgeotite'],
  ['呆壳兽进化石', 'Slowbronite'],
  ['大钢蛇进化石', 'Steelixite'],

  // —— 常用树果与 18 种抗性果 ——
  ['文柚果', 'Sitrus Berry'],
  ['木子果', 'Lum Berry'],
  ['零余果', 'Chesto Berry'],
  ['苹野果', 'Leppa Berry'],
  ['橙橙果', 'Oran Berry'],
  ['樱子果', 'Cheri Berry'],
  ['桃桃果', 'Pecha Berry'],
  ['莓莓果', 'Rawst Berry'],
  ['利木果', 'Aspear Berry'],
  ['柿仔果', 'Persim Berry'],
  ['勿花果', 'Figy Berry'],
  ['异奇果', 'Wiki Berry'],
  ['芒芒果', 'Mago Berry'],
  ['乐芭果', 'Aguav Berry'],
  ['芭亚果', 'Iapapa Berry'],
  ['枝荔果', 'Liechi Berry'],
  ['龙睛果', 'Ganlon Berry'],
  ['沙鳞果', 'Salac Berry'],
  ['龙火果', 'Petaya Berry'],
  ['杏仔果', 'Apicot Berry'],
  ['兰萨果', 'Lansat Berry'],
  ['星桃果', 'Starf Berry'],
  ['释陀果', 'Custap Berry'],
  ['嘉珍果', 'Jaboca Berry'],
  ['雾莲果', 'Rowap Berry'],
  ['亚开果', 'Kee Berry'],
  ['香罗果', 'Maranga Berry'],
  ['巧可果', 'Occa Berry'],
  ['千香果', 'Passho Berry'],
  ['烛木果', 'Wacan Berry'],
  ['罗子果', 'Rindo Berry'],
  ['番荔果', 'Yache Berry'],
  ['莲蒲果', 'Chople Berry'],
  ['通通果', 'Kebia Berry'],
  ['腰木果', 'Shuca Berry'],
  ['棱瓜果', 'Coba Berry'],
  ['福禄果', 'Payapa Berry'],
  ['扁樱果', 'Tanga Berry'],
  ['草蚕果', 'Charti Berry'],
  ['佛柑果', 'Kasib Berry'],
  ['莓榴果', 'Haban Berry'],
  ['刺耳果', 'Colbur Berry'],
  ['霹霹果', 'Babiri Berry'],
  ['灯浆果', 'Chilan Berry'],
  ['洛玫果', 'Roseli Berry'],
]

export const ITEM_ZH_TO_EN: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const [zh, en] of ITEM_PAIRS) {
    if (!map.has(zh)) map.set(zh, en)
    const normZh = normalizeLookupKey(zh)
    if (normZh && !map.has(normZh)) map.set(normZh, en)
  }
  return map
})()

export const ITEM_EN_TO_ZH: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const [zh, en, aliases] of ITEM_PAIRS) {
    const normEn = normalizeLookupKey(en)
    if (normEn && !map.has(normEn)) map.set(normEn, zh)
    const normZh = normalizeLookupKey(zh)
    if (normZh && !map.has(normZh)) map.set(normZh, zh)
    if (aliases) {
      for (const alias of aliases) {
        const normAl = normalizeLookupKey(alias)
        if (normAl && !map.has(normAl)) map.set(normAl, zh)
      }
    }
  }
  return map
})()

export function translateItemZhToEn(itemZh: string): string | null {
  const trimmed = itemZh.trim()
  if (!trimmed) return null
  return ITEM_ZH_TO_EN.get(trimmed) ?? ITEM_ZH_TO_EN.get(normalizeLookupKey(trimmed)) ?? null
}

export function translateItemEnToZh(itemRaw: string): string | null {
  const trimmed = itemRaw.trim()
  if (!trimmed) return null
  return ITEM_EN_TO_ZH.get(normalizeLookupKey(trimmed)) ?? null
}

// ---------------------------------------------------------------------------
// 物种与多形态 Showdown 名称映射
// ---------------------------------------------------------------------------

/**
 * 基础物种英文名到 Showdown 规范名的少量特殊转换
 */
const BASE_SPECIES_EN_OVERRIDES: Readonly<Record<number, string>> = {
  29: 'Nidoran-F',
  32: 'Nidoran-M',
  669: 'Flabebe',
}

/**
 * 多形态 `${id}:${formKey}` 到 Showdown 规范英文名的精确映射
 * （覆盖 Showdown 与 PokeAPI slug 命名存在差异的全部形态）
 */
const SPECIAL_ENTRY_KEY_TO_SHOWDOWN: Readonly<Record<string, string>> = {
  '25:pop-star': 'Pikachu-Pop-Star',
  '25:original-cap': 'Pikachu-Original',
  '25:starter': 'Pikachu-Starter',
  '128:paldea-combat-breed': 'Tauros-Paldea-Combat',
  '128:paldea-blaze-breed': 'Tauros-Paldea-Blaze',
  '128:paldea-aqua-breed': 'Tauros-Paldea-Aqua',
  '133:starter': 'Eevee-Starter',
  '351:sunny': 'Castform-Sunny',
  '351:rainy': 'Castform-Rainy',
  '351:snowy': 'Castform-Snowy',
  '382:primal': 'Kyogre-Primal',
  '383:primal': 'Groudon-Primal',
  '386:attack': 'Deoxys-Attack',
  '386:defense': 'Deoxys-Defense',
  '386:speed': 'Deoxys-Speed',
  '412:form2': 'Burmy-Sandy',
  '412:form3': 'Burmy-Trash',
  '413:sandy': 'Wormadam-Sandy',
  '413:trash': 'Wormadam-Trash',
  '421:form2': 'Cherrim-Sunshine',
  '422:form2': 'Shellos-East',
  '423:form2': 'Gastrodon-East',
  '479:heat': 'Rotom-Heat',
  '479:wash': 'Rotom-Wash',
  '479:frost': 'Rotom-Frost',
  '479:fan': 'Rotom-Fan',
  '479:mow': 'Rotom-Mow',
  '483:origin': 'Dialga-Origin',
  '484:origin': 'Palkia-Origin',
  '487:origin': 'Giratina-Origin',
  '492:sky': 'Shaymin-Sky',
  '550:blue-striped': 'Basculin-Blue-Striped',
  '550:white-striped': 'Basculin-White-Striped',
  '555:zen': 'Darmanitan-Zen',
  '555:galar-standard': 'Darmanitan-Galar',
  '555:galar-zen': 'Darmanitan-Galar-Zen',
  '585:form2': 'Deerling-Summer',
  '585:form3': 'Deerling-Autumn',
  '585:form4': 'Deerling-Winter',
  '586:form2': 'Sawsbuck-Summer',
  '586:form3': 'Sawsbuck-Autumn',
  '586:form4': 'Sawsbuck-Winter',
  '641:therian': 'Tornadus-Therian',
  '642:therian': 'Thundurus-Therian',
  '645:therian': 'Landorus-Therian',
  '646:black': 'Kyurem-Black',
  '646:white': 'Kyurem-White',
  '647:resolute': 'Keldeo-Resolute',
  '648:pirouette': 'Meloetta-Pirouette',
  '658:battle-bond': 'Greninja-Bond',
  '670:eternal': 'Floette-Eternal',
  '678:female': 'Meowstic-F',
  '678:male-mega': 'Meowstic-Mega',
  '681:blade': 'Aegislash-Blade',
  '710:small': 'Pumpkaboo-Small',
  '710:large': 'Pumpkaboo-Large',
  '710:super': 'Pumpkaboo-Super',
  '711:small': 'Gourgeist-Small',
  '711:large': 'Gourgeist-Large',
  '711:super': 'Gourgeist-Super',
  '718:10': 'Zygarde-10%',
  '718:complete': 'Zygarde-Complete',
  '720:unbound': 'Hoopa-Unbound',
  '741:pom-pom': 'Oricorio-Pom-Pom',
  '741:pau': "Oricorio-Pa'u",
  '741:sensu': 'Oricorio-Sensu',
  '744:own-tempo': 'Rockruff-Dusk',
  '745:midnight': 'Lycanroc-Midnight',
  '745:dusk': 'Lycanroc-Dusk',
  '746:school': 'Wishiwashi-School',
  '774:red': 'Minior-Red',
  '778:busted': 'Mimikyu-Busted',
  '800:dusk': 'Necrozma-Dusk-Mane',
  '800:dawn': 'Necrozma-Dawn-Wings',
  '800:ultra': 'Necrozma-Ultra',
  '801:original': 'Magearna-Original',
  '801:original-mega': 'Magearna-Original-Mega',
  '845:gulping': 'Cramorant-Gulping',
  '845:gorging': 'Cramorant-Gorging',
  '849:low-key': 'Toxtricity-Low-Key',
  '849:amped-gmax': 'Toxtricity-Gmax',
  '875:noice': 'Eiscue-Noice',
  '876:female': 'Indeedee-F',
  '877:hangry': 'Morpeko-Hangry',
  '888:crowned': 'Zacian-Crowned',
  '889:crowned': 'Zamazenta-Crowned',
  '890:eternamax': 'Eternatus-Eternamax',
  '892:rapid-strike': 'Urshifu-Rapid-Strike',
  '892:single-strike-gmax': 'Urshifu-Gmax',
  '892:rapid-strike-gmax': 'Urshifu-Rapid-Strike-Gmax',
  '893:dada': 'Zarude-Dada',
  '898:ice': 'Calyrex-Ice',
  '898:shadow': 'Calyrex-Shadow',
  '901:bloodmoon': 'Ursaluna-Bloodmoon',
  '902:female': 'Basculegion-F',
  '905:therian': 'Enamorus-Therian',
  '916:female': 'Oinkologne-F',
  '925:family-of-three': 'Maushold-Four',
  '931:blue-plumage': 'Squawkabilly-Blue',
  '931:yellow-plumage': 'Squawkabilly-Yellow',
  '931:white-plumage': 'Squawkabilly-White',
  '964:hero': 'Palafin-Hero',
  '978:droopy': 'Tatsugiri-Droopy',
  '978:stretchy': 'Tatsugiri-Stretchy',
  '978:curly-mega': 'Tatsugiri-Mega',
  '978:droopy-mega': 'Tatsugiri-Droopy-Mega',
  '978:stretchy-mega': 'Tatsugiri-Stretchy-Mega',
  '982:three-segment': 'Dudunsparce-Three-Segment',
  '999:roaming': 'Gimmighoul-Roaming',
  '1017:wellspring-mask': 'Ogerpon-Wellspring',
  '1017:hearthflame-mask': 'Ogerpon-Hearthflame',
  '1017:cornerstone-mask': 'Ogerpon-Cornerstone',
  '1024:terastal': 'Terapagos-Terastal',
  '1024:stellar': 'Terapagos-Stellar',
}

/**
 * 导入时额外兼容的 Showdown 别名 -> entryKey
 */
const EXTRA_SPECIES_ALIASES: Readonly<Record<string, string>> = {
  'urshifu-single-strike': '892:default',
  'landorus-t': '645:therian',
  'landorus-i': '645:default',
  'landorus-incarnate': '645:default',
  'tornadus-t': '641:therian',
  'tornadus-i': '641:default',
  'tornadus-incarnate': '641:default',
  'thundurus-t': '642:therian',
  'thundurus-i': '642:default',
  'thundurus-incarnate': '642:default',
  'enamorus-t': '905:therian',
  'enamorus-i': '905:default',
  'enamorus-incarnate': '905:default',
  'calyrex-ice-rider': '898:ice',
  'calyrex-shadow-rider': '898:shadow',
  'greninja-ash': '658:battle-bond',
  'greninja-battle-bond': '658:battle-bond',
  'aegislash-shield': '681:default',
  'meowstic-m': '678:default',
  'meowstic-male': '678:default',
  'meowstic-female': '678:female',
  'indeedee-m': '876:default',
  'indeedee-male': '876:default',
  'indeedee-female': '876:female',
  'basculegion-m': '902:default',
  'basculegion-male': '902:default',
  'basculegion-female': '902:female',
  'oinkologne-m': '916:default',
  'oinkologne-male': '916:default',
  'oinkologne-female': '916:female',
  'giratina-altered': '487:default',
  'shaymin-land': '492:default',
  'deoxys-normal': '386:default',
  'zygarde-50': '718:default',
  'zygarde-50%': '718:default',
  'zygarde-10': '718:10',
  'oricorio-baile': '741:default',
  'oricorio-pau': '741:pau',
  'lycanroc-midday': '745:default',
  'wishiwashi-solo': '746:default',
  'minior-meteor': '774:default',
  'minior-core': '774:red',
  'mimikyu-disguised': '778:default',
  'necrozma-dusk': '800:dusk',
  'necrozma-dawn': '800:dawn',
  'toxtricity-amped': '849:default',
  'eiscue-ice': '875:default',
  'morpeko-full-belly': '877:default',
  'zacian-hero': '888:default',
  'zamazenta-hero': '889:default',
  'darmanitan-standard': '555:default',
  'darmanitan-g': '555:galar-standard',
  'darmanitan-galar-standard': '555:galar-standard',
  'maushold-three': '925:default',
  'maushold-family-of-four': '925:family-of-three',
  'maushold-family-of-three': '925:family-of-three',
  'squawkabilly-green': '931:default',
  'palafin-zero': '964:default',
  'tatsugiri-curly': '978:default',
  'dudunsparce-two-segment': '982:default',
  'gimmighoul-chest': '999:default',
  'ogerpon-teal': '1017:default',
  'ogerpon-teal-mask': '1017:default',
  'ogerpon-wellspring-mask': '1017:wellspring-mask',
  'ogerpon-hearthflame-mask': '1017:hearthflame-mask',
  'ogerpon-cornerstone-mask': '1017:cornerstone-mask',
  'tauros-paldea-combat-breed': '128:paldea-combat-breed',
  'tauros-paldea-blaze-breed': '128:paldea-blaze-breed',
  'tauros-paldea-aqua-breed': '128:paldea-aqua-breed',
  'gastrodon-west': '423:default',
  'shellos-west': '422:default',
  'basculin-red-striped': '550:default',
  'rockruff-own-tempo': '744:own-tempo',
  'charizard-mega': '6:mega-x',
}

function toTitleHyphen(slugPart: string): string {
  return slugPart
    .split('-')
    .filter(Boolean)
    .map((token) => {
      if (token.length === 1) return token.toUpperCase()
      return token[0].toUpperCase() + token.slice(1).toLowerCase()
    })
    .join('-')
}

function buildSpeciesByIdMap(
  speciesList?: readonly ShowdownSpeciesInfo[] | null,
): Map<number, ShowdownSpeciesInfo> {
  const map = new Map<number, ShowdownSpeciesInfo>()
  if (!speciesList) return map
  for (const item of speciesList) {
    if (item && typeof item.id === 'number') {
      map.set(item.id, item)
    }
  }
  return map
}

function getBaseSpeciesEn(
  entry: BattleRosterEntry,
  speciesById: ReadonlyMap<number, ShowdownSpeciesInfo>,
): string {
  if (BASE_SPECIES_EN_OVERRIDES[entry.id]) {
    return BASE_SPECIES_EN_OVERRIDES[entry.id]
  }
  const sp = speciesById.get(entry.id)
  if (sp?.nameEn) return sp.nameEn
  return entry.speciesName
}

export function resolveShowdownSpeciesName(
  entry: BattleRosterEntry,
  lookups: Pick<ShowdownCodeLookups, 'speciesList'>,
): string {
  const special = SPECIAL_ENTRY_KEY_TO_SHOWDOWN[entry.key]
  if (special) return special

  const speciesById = buildSpeciesByIdMap(lookups.speciesList)
  const baseEn = getBaseSpeciesEn(entry, speciesById)

  if (entry.isDefault || entry.formKey === 'default') {
    return baseEn
  }

  const fk = entry.formKey.toLowerCase()
  if (fk === 'mega') return `${baseEn}-Mega`
  if (fk === 'mega-x') return `${baseEn}-Mega-X`
  if (fk === 'mega-y') return `${baseEn}-Mega-Y`
  if (fk === 'mega-z') return `${baseEn}-Mega-Z`
  if (fk === 'primal') return `${baseEn}-Primal`
  if (fk === 'gmax') return `${baseEn}-Gmax`
  if (fk === 'alola') return `${baseEn}-Alola`
  if (fk === 'galar') return `${baseEn}-Galar`
  if (fk === 'hisui') return `${baseEn}-Hisui`
  if (fk === 'paldea') return `${baseEn}-Paldea`
  if (fk === 'therian') return `${baseEn}-Therian`
  if (fk === 'female') return `${baseEn}-F`

  // 若物种信息里有 pokeapiSlug，提取其形态后缀并转为 Title-Hyphen
  const sp = speciesById.get(entry.id)
  const formSummary = sp?.forms?.find((f) => f.key === entry.formKey)
  if (formSummary?.slug && sp?.slug && formSummary.slug.startsWith(`${sp.slug}-`)) {
    const suffix = formSummary.slug.slice(sp.slug.length + 1)
    if (suffix) {
      return `${baseEn}-${toTitleHyphen(suffix)}`
    }
  }

  return `${baseEn}-${toTitleHyphen(entry.formKey)}`
}

// ---------------------------------------------------------------------------
// 字典索引工具（招式 / 特性）
// ---------------------------------------------------------------------------

function iterateDict<T>(
  source?: ReadonlyMap<string, T> | readonly T[] | null,
): T[] {
  if (!source) return []
  if (Array.isArray(source)) return [...source]
  const seen = new Set<T>()
  const out: T[] = []
  for (const val of (source as ReadonlyMap<string, T>).values()) {
    if (!seen.has(val)) {
      seen.add(val)
      out.push(val)
    }
  }
  return out
}

interface MoveIndexes {
  zhToEn: Map<string, string>
  anyToZh: Map<string, string>
}

function buildMoveIndexes(
  moves?: ReadonlyMap<string, ShowdownMoveInfo> | readonly ShowdownMoveInfo[] | null,
): MoveIndexes {
  const zhToEn = new Map<string, string>()
  const anyToZh = new Map<string, string>()
  const list = iterateDict(moves)

  // 第一轮优先注册规范简体名与英文名
  for (const mv of list) {
    if (!mv?.nameZh) continue
    if (mv.nameEn) {
      if (!zhToEn.has(mv.nameZh)) zhToEn.set(mv.nameZh, mv.nameEn)
      const normZh = normalizeLookupKey(mv.nameZh)
      if (normZh && !zhToEn.has(normZh)) zhToEn.set(normZh, mv.nameEn)
      const normEn = normalizeLookupKey(mv.nameEn)
      if (normEn && !anyToZh.has(normEn)) anyToZh.set(normEn, mv.nameZh)
    }
    const normZh = normalizeLookupKey(mv.nameZh)
    if (normZh && !anyToZh.has(normZh)) anyToZh.set(normZh, mv.nameZh)
  }

  // 第二轮补充中文别名
  for (const mv of list) {
    if (!mv?.nameZh || !mv.aliases) continue
    for (const al of mv.aliases) {
      const normAl = normalizeLookupKey(al)
      if (normAl && !anyToZh.has(normAl)) anyToZh.set(normAl, mv.nameZh)
      if (normAl && mv.nameEn && !zhToEn.has(normAl)) zhToEn.set(normAl, mv.nameEn)
    }
  }

  return { zhToEn, anyToZh }
}

interface AbilityIndexes {
  zhToEn: Map<string, string>
  anyToZh: Map<string, string>
}

function buildAbilityIndexes(
  abilities?: ReadonlyMap<string, ShowdownAbilityInfo> | readonly ShowdownAbilityInfo[] | null,
): AbilityIndexes {
  const zhToEn = new Map<string, string>()
  const anyToZh = new Map<string, string>()
  const list = iterateDict(abilities)

  for (const ab of list) {
    if (!ab?.nameZh) continue
    const normZh = normalizeLookupKey(ab.nameZh)
    if (ab.nameEn) {
      if (!zhToEn.has(ab.nameZh)) zhToEn.set(ab.nameZh, ab.nameEn)
      if (normZh && !zhToEn.has(normZh)) zhToEn.set(normZh, ab.nameEn)
      const normEn = normalizeLookupKey(ab.nameEn)
      if (normEn && !anyToZh.has(normEn)) anyToZh.set(normEn, ab.nameZh)
    }
    if (normZh && !anyToZh.has(normZh)) anyToZh.set(normZh, ab.nameZh)
  }

  return { zhToEn, anyToZh }
}

// ---------------------------------------------------------------------------
// 导出：TeamMemberSlot[] -> Pokémon Showdown 纯文本
// ---------------------------------------------------------------------------

export function exportTeamToShowdown(
  slots: ReadonlyArray<ShowdownExportSlot | null>,
  lookups: ShowdownCodeLookups,
): string {
  const moveIdx = buildMoveIndexes(lookups.moves)
  const abilityIdx = buildAbilityIndexes(lookups.abilities)
  const blocks: string[] = []

  for (const slot of slots) {
    if (!slot) continue
    const entry = lookups.rosterMap.get(slot.entryKey)
    if (!entry) continue

    const speciesEn = resolveShowdownSpeciesName(entry, lookups)
    const lines: string[] = []

    // 首行：[Nickname (]Species-Form[)] [(M|F)] [@ Item]
    let header = speciesEn
    if (slot.nickname && slot.nickname.trim() && slot.nickname.trim() !== speciesEn) {
      header = `${slot.nickname.trim()} (${speciesEn})`
    }
    if (slot.gender === 'M' || slot.gender === 'F') {
      header += ` (${slot.gender})`
    }
    if (slot.item && slot.item.trim()) {
      const rawItem = slot.item.trim()
      const itemEn = translateItemZhToEn(rawItem) ?? rawItem
      header += ` @ ${itemEn}`
    }
    lines.push(header)

    // 特性行
    if (slot.ability && slot.ability.trim()) {
      const rawAb = slot.ability.trim()
      const abilityEn =
        abilityIdx.zhToEn.get(rawAb) ??
        abilityIdx.zhToEn.get(normalizeLookupKey(rawAb)) ??
        rawAb
      lines.push(`Ability: ${abilityEn}`)
    }

    // 可选等级 / 闪光
    if (
      typeof slot.level === 'number' &&
      Number.isInteger(slot.level) &&
      slot.level >= 1 &&
      slot.level < 100
    ) {
      lines.push(`Level: ${slot.level}`)
    }
    if (slot.shiny) {
      lines.push('Shiny: Yes')
    }

    // 可选太晶属性
    if (slot.teraType && String(slot.teraType).trim()) {
      const teraEn = translateTypeZhToEn(String(slot.teraType)) ?? String(slot.teraType).trim()
      lines.push(`Tera Type: ${teraEn}`)
    }

    // 招式行（1–4 招）
    const uniqueMoves = Array.from(
      new Set(
        slot.moves
          .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
          .map((m) => m.trim()),
      ),
    ).slice(0, 4)

    for (const mv of uniqueMoves) {
      const moveEn =
        moveIdx.zhToEn.get(mv) ??
        moveIdx.zhToEn.get(normalizeLookupKey(mv)) ??
        mv
      lines.push(`- ${moveEn}`)
    }

    blocks.push(lines.join('\n'))
  }

  return blocks.join('\n\n')
}

// ---------------------------------------------------------------------------
// 导入：Showdown 纯文本（中/英/带昵称） -> TeamMemberSlot[]
// ---------------------------------------------------------------------------

function buildSpeciesLookupMap(lookups: ShowdownCodeLookups): Map<string, BattleRosterEntry> {
  const map = new Map<string, BattleRosterEntry>()
  const entries = lookups.rosterList ?? Array.from(lookups.rosterMap.values())
  const speciesById = buildSpeciesByIdMap(lookups.speciesList)

  const register = (alias: string, entry: BattleRosterEntry, overwrite = false) => {
    const key = normalizeLookupKey(alias)
    if (!key) return
    if (overwrite || !map.has(key)) {
      map.set(key, entry)
    }
  }

  // 第一轮：先注册所有规范 Showdown 英文名与默认形态基础名（高优先级）
  for (const entry of entries) {
    const showdownName = resolveShowdownSpeciesName(entry, lookups)
    register(showdownName, entry, true)

    const sp = speciesById.get(entry.id)
    if (entry.isDefault) {
      register(entry.speciesName, entry, true)
      if (sp?.nameEn) register(sp.nameEn, entry, true)
      if (sp?.slug) register(sp.slug, entry, true)
    }
  }

  // 第二轮：注册多形态 pokeapiSlug、中文形态名、各种常见中英文组合
  for (const entry of entries) {
    const sp = speciesById.get(entry.id)
    const baseEn = getBaseSpeciesEn(entry, speciesById)

    if (entry.formName) {
      register(entry.formName, entry)
      if (!entry.formName.includes(entry.speciesName)) {
        register(`${entry.speciesName}${entry.formName}`, entry)
        register(`${entry.speciesName}-${entry.formName}`, entry)
        register(`${entry.formName}${entry.speciesName}`, entry)
      }
    }

    if (!entry.isDefault) {
      const formSummary = sp?.forms?.find((f) => f.key === entry.formKey)
      if (formSummary?.slug) register(formSummary.slug, entry)
      register(`${baseEn}-${entry.formKey}`, entry)
      register(`${entry.speciesName}-${entry.formKey}`, entry)

      // 常见中文地区与形态简写（如 九尾-阿罗拉 / 土地云-灵兽 / 喷火龙-Mega-X）
      const fk = entry.formKey.toLowerCase()
      if (fk === 'alola') {
        register(`${entry.speciesName}-阿罗拉`, entry)
        register(`阿罗拉${entry.speciesName}`, entry)
        register(`${entry.speciesName}阿罗拉的样子`, entry)
      } else if (fk === 'galar') {
        register(`${entry.speciesName}-伽勒尔`, entry)
        register(`伽勒尔${entry.speciesName}`, entry)
        register(`${entry.speciesName}伽勒尔的样子`, entry)
      } else if (fk === 'hisui') {
        register(`${entry.speciesName}-洗翠`, entry)
        register(`洗翠${entry.speciesName}`, entry)
        register(`${entry.speciesName}洗翠的样子`, entry)
      } else if (fk === 'paldea') {
        register(`${entry.speciesName}-帕底亚`, entry)
        register(`帕底亚${entry.speciesName}`, entry)
        register(`${entry.speciesName}帕底亚的样子`, entry)
      } else if (fk === 'therian') {
        register(`${entry.speciesName}-灵兽`, entry)
        register(`灵兽${entry.speciesName}`, entry)
      } else if (fk === 'mega') {
        register(`Mega${entry.speciesName}`, entry)
        register(`${entry.speciesName}-Mega`, entry)
        register(`M${entry.speciesName}`, entry)
      } else if (fk === 'mega-x') {
        register(`Mega${entry.speciesName}X`, entry)
        register(`${entry.speciesName}-Mega-X`, entry)
      } else if (fk === 'mega-y') {
        register(`Mega${entry.speciesName}Y`, entry)
        register(`${entry.speciesName}-Mega-Y`, entry)
      } else if (fk === 'mega-z') {
        register(`Mega${entry.speciesName}Z`, entry)
        register(`${entry.speciesName}-Mega-Z`, entry)
      } else if (fk === 'female') {
        register(`${entry.speciesName}-雌性`, entry)
        register(`${entry.speciesName}-F`, entry)
        register(`${entry.speciesName}♀`, entry)
      } else if (fk === 'rapid-strike') {
        register(`${entry.speciesName}-连击流`, entry)
        register(`连击流${entry.speciesName}`, entry)
      } else if (fk === 'wellspring-mask') {
        register(`${entry.speciesName}-水井`, entry)
        register(`${entry.speciesName}-水井面具`, entry)
      } else if (fk === 'hearthflame-mask') {
        register(`${entry.speciesName}-火灶`, entry)
        register(`${entry.speciesName}-火灶面具`, entry)
      } else if (fk === 'cornerstone-mask') {
        register(`${entry.speciesName}-础石`, entry)
        register(`${entry.speciesName}-础石面具`, entry)
      }
    }
  }

  // 第三轮：注册显式 Showdown 兼容别名
  for (const [alias, entryKey] of Object.entries(EXTRA_SPECIES_ALIASES)) {
    const entry = lookups.rosterMap.get(entryKey)
    if (entry) register(alias, entry)
  }

  return map
}

function getEntryDisplayName(entry: BattleRosterEntry): string {
  if (entry.isDefault || !entry.formName || entry.formName === entry.speciesName) {
    return entry.speciesName
  }
  if (entry.formName.includes(entry.speciesName)) {
    return entry.formName
  }
  return `${entry.speciesName}（${entry.formName}）`
}

const KNOWN_FIELD_LINE_RE =
  /^(?:ability|trait|特性|tera\s*type|太晶属性|太晶|evs?|努力值|ivs?|个体值|level|lv\.?|等级|shiny|异色|闪光|happiness|亲密度|ball|精灵球|gigantamax|超极巨化|dynamax\s*level|hidden\s*power|觉醒力量|性格)\s*[:：]/i

const NATURE_LINE_RE = /^(?:([A-Za-z]+)\s+Nature|([\u4e00-\u9fa5]{2,4})\s*性格)$/i

const MOVE_LINE_RE = /^[-–—•*]\s*(.+)$/

function isMoveLine(line: string): boolean {
  return MOVE_LINE_RE.test(line)
}

function isFieldOrMetaLine(line: string): boolean {
  return KNOWN_FIELD_LINE_RE.test(line) || NATURE_LINE_RE.test(line)
}

/**
 * 将原始文本切分为单个宝可梦块（兼容标准空行分隔，也兼容粘贴丢失空行的紧邻格式）
 */
function splitShowdownBlocks(rawText: string): string[][] {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return []

  const roughBlocks = normalized.split(/\n\s*\n+/)
  const finalBlocks: string[][] = []

  for (const block of roughBlocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('===') && !l.startsWith('//'))

    if (lines.length === 0) continue

    let current: string[] = []
    let seenMoves = false

    for (const line of lines) {
      if (seenMoves && !isMoveLine(line) && !isFieldOrMetaLine(line)) {
        // 已经出现过招式行，又遇到新的非属性/非招式首行 -> 视为新一只宝可梦开始
        if (current.length > 0) finalBlocks.push(current)
        current = [line]
        seenMoves = false
      } else {
        current.push(line)
        if (isMoveLine(line)) seenMoves = true
      }
    }

    if (current.length > 0) {
      finalBlocks.push(current)
    }
  }

  return finalBlocks
}

interface ParsedHeaderResult {
  entry: BattleRosterEntry | null
  nickname?: string
  gender?: 'M' | 'F'
  rawSpeciesText: string
  rawItemText: string | null
}

function parseHeaderLine(
  headerLine: string,
  speciesLookup: ReadonlyMap<string, BattleRosterEntry>,
): ParsedHeaderResult {
  const normalizedLine = headerLine.replace(/＠/g, '@').trim()

  // 按最后一个 @ 分离道具（兼容含 @ 的极端昵称）
  let left = normalizedLine
  let rawItemText: string | null = null
  const atIdx = normalizedLine.lastIndexOf('@')
  if (atIdx > 0) {
    left = normalizedLine.slice(0, atIdx).trim()
    const candidateItem = normalizedLine.slice(atIdx + 1).trim()
    rawItemText = candidateItem || null
  }

  // 剥离末尾可选性别标记 (M) / (F) / (♂) / (♀)
  let gender: 'M' | 'F' | undefined
  const genderMatch = left.match(/\s*[（(]\s*([MFmf♂♀])\s*[)）]\s*$/)
  if (genderMatch) {
    const g = genderMatch[1].toUpperCase()
    gender = g === 'F' || g === '♀' ? 'F' : 'M'
    left = left.slice(0, genderMatch.index).trim()
  }

  // 1) 优先尝试整段直接查表（如 "武道熊师（连击流）"、"Charizard-Mega-X"、"Mr. Mime-Galar"）
  const direct = speciesLookup.get(normalizeLookupKey(left))
  if (direct) {
    return {
      entry: direct,
      gender,
      rawSpeciesText: left,
      rawItemText,
    }
  }

  // 2) 检查末尾括号：区分「昵称 (物种)」与「物种 (形态)」
  const parenMatch = left.match(/^(.+?)\s*[（(]([^()（）]+)[)）]\s*$/)
  if (parenMatch) {
    const before = parenMatch[1].trim()
    const inside = parenMatch[2].trim()

    // 2a. 括号内是完整物种/形态（标准 Showdown 昵称格式：Fluffy (Garchomp)）
    const insideEntry = speciesLookup.get(normalizeLookupKey(inside))
    if (insideEntry) {
      return {
        entry: insideEntry,
        nickname: before || undefined,
        gender,
        rawSpeciesText: inside,
        rawItemText,
      }
    }

    // 2b. 括号前 + 括号内组合（如 厄诡椪 (水井面具) / 肯泰罗 (火炽种)）
    const combinedEntry = speciesLookup.get(normalizeLookupKey(`${before}${inside}`))
    if (combinedEntry) {
      return {
        entry: combinedEntry,
        gender,
        rawSpeciesText: left,
        rawItemText,
      }
    }

    // 2c. 括号前本身是有效物种且括号内像形态简写
    const beforeEntry = speciesLookup.get(normalizeLookupKey(before))
    if (beforeEntry) {
      return {
        entry: beforeEntry,
        gender,
        rawSpeciesText: left,
        rawItemText,
      }
    }
  }

  return {
    entry: null,
    gender,
    rawSpeciesText: left,
    rawItemText,
  }
}

function resolveMoveZh(
  rawMove: string,
  moveIdx: MoveIndexes,
): string | null {
  // 去掉可选斜杠备选招式（如 "Protect / Detect" 取第一个）
  const primary = rawMove.split('/')[0]?.trim() ?? ''
  if (!primary) return null

  // 直接查表
  const direct = moveIdx.anyToZh.get(normalizeLookupKey(primary))
  if (direct) return direct

  // 兼容 Hidden Power [Ice] / Hidden Power Ice 等写法
  const hpMatch = primary.match(/^hidden\s*power\b/i)
  if (hpMatch) {
    const hp = moveIdx.anyToZh.get('hiddenpower')
    if (hp) return hp
  }

  // 去掉括号注释后再试（如 "Return [Max]"）
  const stripped = primary.replace(/\s*[\[(（].*?[\])）]\s*$/g, '').trim()
  if (stripped && stripped !== primary) {
    const fromStripped = moveIdx.anyToZh.get(normalizeLookupKey(stripped))
    if (fromStripped) return fromStripped
  }

  return null
}

function resolveAbilityZh(
  rawAbility: string,
  entry: BattleRosterEntry,
  abilityIdx: AbilityIndexes,
): string | null {
  const norm = normalizeLookupKey(rawAbility)
  if (!norm) return null

  const fromDict = abilityIdx.anyToZh.get(norm)
  if (fromDict) return fromDict

  // 字典缺失时回退在当前宝可梦自身特性列表中匹配（支持中文名）
  const ownAbilities = [...entry.abilities.normal, ...entry.abilities.hidden]
  for (const ab of ownAbilities) {
    if (normalizeLookupKey(ab) === norm) return ab
  }
  return null
}

export function looksLikeShowdownText(rawText: string): boolean {
  const trimmed = rawText.trim()
  if (!trimmed) return false
  if (/PKT1:[A-Za-z0-9\-_]+/.test(trimmed)) return false
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return false
  const hasAbilityOrField = /(?:^|\n)\s*(?:Ability|特性|Tera Type|太晶属性|EVs|努力值)\s*[:：]/i.test(trimmed)
  const hasMoves = /(?:^|\n)\s*[-–—•*]\s*\S+/.test(trimmed)
  const hasAtItem = /^[^\n]+@[^\n]+/m.test(trimmed)
  return hasAbilityOrField || (hasMoves && (hasAtItem || trimmed.includes('\n')))
}

export function parseShowdownTeam(
  rawText: string,
  lookups: ShowdownCodeLookups,
): ParseShowdownResult {
  const emptyMembers: Array<TeamMemberSlot | null> = [null, null, null, null, null, null]
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return {
      ok: false,
      members: emptyMembers,
      parsedCount: 0,
      warnings: [],
      meta: [],
      error: '请先粘贴 Pokémon Showdown 格式文本（支持英文或中文）。',
    }
  }

  const blocks = splitShowdownBlocks(rawText)
  if (blocks.length === 0) {
    return {
      ok: false,
      members: emptyMembers,
      parsedCount: 0,
      warnings: [],
      meta: [],
      error: '未在输入内容中检测到有效宝可梦配置块。',
    }
  }

  const speciesLookup = buildSpeciesLookupMap(lookups)
  const moveIdx = buildMoveIndexes(lookups.moves)
  const abilityIdx = buildAbilityIndexes(lookups.abilities)

  const members: Array<TeamMemberSlot | null> = [null, null, null, null, null, null]
  const warnings: string[] = []
  const meta: ShowdownParsedMeta[] = []
  let slotCursor = 0

  for (let blockIdx = 0; blockIdx < blocks.length; blockIdx += 1) {
    const lines = blocks[blockIdx]
    const header = parseHeaderLine(lines[0], speciesLookup)

    if (!header.entry) {
      warnings.push(`第 ${blockIdx + 1} 段：未识别宝可梦「${header.rawSpeciesText}」，已跳过。`)
      continue
    }

    if (slotCursor >= 6) {
      warnings.push(`检测到超过 6 只有效宝可梦，已截取前 6 只导入。`)
      break
    }

    const entry = header.entry
    const displayName = getEntryDisplayName(entry)
    const tagPrefix = `第 ${slotCursor + 1} 只（${displayName}）`

    // 道具解析
    let itemZh: string | null = null
    if (header.rawItemText) {
      const resolvedItem = translateItemEnToZh(header.rawItemText)
      if (resolvedItem) {
        itemZh = resolvedItem
      } else {
        warnings.push(`${tagPrefix}：未识别携带道具「${header.rawItemText}」，已留空。`)
      }
    }

    let abilityZh: string | null = null
    const parsedMoves: string[] = []
    const seenMoves = new Set<string>()
    let extraMovesIgnored = false

    const metaItem: ShowdownParsedMeta = {
      slotIndex: slotCursor,
      entryKey: entry.key,
      speciesDisplay: displayName,
      ...(header.nickname ? { nickname: header.nickname } : {}),
      ...(header.gender ? { gender: header.gender } : {}),
    }

    for (let lineIdx = 1; lineIdx < lines.length; lineIdx += 1) {
      const line = lines[lineIdx]

      // 招式行
      const moveMatch = line.match(MOVE_LINE_RE)
      if (moveMatch) {
        const rawMove = moveMatch[1].trim()
        if (!rawMove) continue
        if (parsedMoves.length >= 4) {
          extraMovesIgnored = true
          continue
        }
        const resolvedMove = resolveMoveZh(rawMove, moveIdx)
        if (resolvedMove) {
          if (!seenMoves.has(resolvedMove)) {
            seenMoves.add(resolvedMove)
            parsedMoves.push(resolvedMove)
          }
        } else {
          warnings.push(`${tagPrefix}：未识别招式「${rawMove}」，已忽略。`)
        }
        continue
      }

      // 性格行（例如 Jolly Nature / 爽朗性格）
      const natureMatch = line.match(NATURE_LINE_RE)
      if (natureMatch) {
        metaItem.nature = (natureMatch[1] ?? natureMatch[2] ?? '').trim()
        continue
      }

      // 键值对行
      const colonIdx = line.search(/[:：]/)
      if (colonIdx > 0) {
        const keyRaw = line.slice(0, colonIdx).trim().toLowerCase()
        const value = line.slice(colonIdx + 1).trim()

        if (keyRaw === 'ability' || keyRaw === 'trait' || keyRaw === '特性') {
          if (value) {
            const resolvedAb = resolveAbilityZh(value, entry, abilityIdx)
            if (resolvedAb) {
              abilityZh = resolvedAb
            } else {
              warnings.push(`${tagPrefix}：未识别特性「${value}」，已留空。`)
            }
          }
          continue
        }

        if (keyRaw === 'tera type' || keyRaw === '太晶属性' || keyRaw === '太晶') {
          if (value) {
            metaItem.teraTypeRaw = value
            metaItem.teraType = translateTypeEnToZh(value)
          }
          continue
        }

        if (keyRaw === 'evs' || keyRaw === 'ev' || keyRaw === '努力值') {
          if (value) metaItem.evs = value
          continue
        }

        if (keyRaw === 'ivs' || keyRaw === 'iv' || keyRaw === '个体值') {
          if (value) metaItem.ivs = value
          continue
        }

        if (keyRaw === 'level' || keyRaw === 'lv' || keyRaw === 'lv.' || keyRaw === '等级') {
          const lv = Number.parseInt(value, 10)
          if (Number.isInteger(lv) && lv >= 1 && lv <= 100) {
            metaItem.level = lv
          }
          continue
        }

        if (keyRaw === 'shiny' || keyRaw === '异色' || keyRaw === '闪光') {
          metaItem.shiny = /^(yes|true|1|是)$/i.test(value)
          continue
        }

        if (keyRaw === '性格') {
          if (value) metaItem.nature = value
          continue
        }

        // 其他合法但无需入队的 Showdown 元信息字段（Happiness / Ball / Gigantamax / Hidden Power 等）静默忽略
        if (KNOWN_FIELD_LINE_RE.test(line)) {
          continue
        }
      }
    }

    if (extraMovesIgnored) {
      warnings.push(`${tagPrefix}：招式超过 4 个，已保留前 4 招。`)
    }

    // 整理入队理由附注（保留太晶等关键提示，非强制）
    const metaNotes: string[] = []
    if (metaItem.teraType) metaNotes.push(`太晶${metaItem.teraType}`)
    if (metaItem.nature) metaNotes.push(`${metaItem.nature}性格`)

    members[slotCursor] = {
      entryKey: entry.key,
      ability: abilityZh,
      moves: parsedMoves,
      item: itemZh,
      ...(metaNotes.length > 0 ? { reason: `Showdown 导入（${metaNotes.join(' · ')}）` } : {}),
      locked: false,
    }
    meta.push(metaItem)
    slotCursor += 1
  }

  if (slotCursor === 0) {
    return {
      ok: false,
      members: emptyMembers,
      parsedCount: 0,
      warnings,
      meta: [],
      error: '未能从文本中识别出任何有效宝可梦，请检查物种名称或切换短码/JSON 导入。',
    }
  }

  return {
    ok: true,
    members,
    parsedCount: slotCursor,
    warnings,
    meta,
  }
}
