import { normalizeZhKey } from '../lib/dataLoader.ts'
import { matchPinyinScore } from '../lib/pinyinMatch.ts'

export type PokemonAliasKind = 'nickname' | 'legacy' | 'abbr'

export interface PokemonAliasEntry {
  /** 社区俗称、外号、缩写或港台/民间旧译 */
  alias: string
  /** 全国图鉴编号（1..1025） */
  dexId: number
  /** 可选：精确指向的形态 key（如 rapid-strike / mega-x / therian / wash / shadow / ice） */
  formKey?: string
  /** 别名分类：nickname 俗称外号 / legacy 港台与早期旧译 / abbr 常用缩写 */
  kind: PokemonAliasKind
  /** 同名多宠时的排序优先级（越小越靠前，默认 1） */
  priority?: number
}

export interface AliasMatchResult {
  dexId: number
  formKey?: string
  alias: string
  kind: PokemonAliasKind
  matchType: 'exact' | 'prefix' | 'contains' | 'pinyin'
  /** 越小越靠前 */
  rank: number
}

const EXTRA_TRAD_ALIAS_CHARS: Readonly<Record<string, string>> = {
  噴: '喷',
  盤: '盘',
  凱: '凯',
  陣: '阵',
  鴨: '鸭',
  獸: '兽',
  靈: '灵',
  鋼: '钢',
  電: '电',
  龍: '龙',
  惡: '恶',
  飛: '飞',
  蟲: '虫',
  鬥: '斗',
  達: '达',
  羅: '罗',
  亞: '亚',
  歐: '欧',
  傑: '杰',
  瑪: '玛',
  萊: '莱',
  薩: '萨',
  貝: '贝',
  爾: '尔',
  蘭: '兰',
  葉: '叶',
  蔥: '葱',
  齒: '齿',
  髮: '发',
  鳥: '鸟',
  魚: '鱼',
  龜: '龟',
  鷹: '鹰',
  鶴: '鹤',
  鳳: '凤',
  貓: '猫',
  獅: '狮',
  馬: '马',
  驢: '驴',
  豬: '猪',
  雞: '鸡',
  鵝: '鹅',
  變: '变',
  態: '态',
  樣: '样',
  極: '极',
  熱: '热',
  凍: '冻',
  轉: '转',
  擊: '击',
  連: '连',
  戰: '战',
  斬: '斩',
  賀: '贺',
  梟: '枭',
  蠑: '蝾',
  機: '机',
  爐: '炉',
  鎧: '铠',
  鴉: '鸦',
  劍: '剑',
  謎: '谜',
  擬: '拟',
  衛: '卫',
  雙: '双',
  鐵: '铁',
  鑽: '钻',
  夢: '梦',
  強: '强',
  長: '长',
  樂: '乐',
  綠: '绿',
  單: '单',
  傳: '传',
  調: '调',
  殼: '壳',
}

/** 别名专用文本归一化（与 pokemonSearch 保持一致：NFKC、繁简归一、去标点空格、小写） */
export function normalizeAliasText(raw: string): string {
  if (!raw) return ''
  const nfkc = raw.normalize('NFKC')
  let mapped = ''
  for (const ch of nfkc) {
    mapped += EXTRA_TRAD_ALIAS_CHARS[ch] ?? ch
  }
  return normalizeZhKey(mapped).replace(/[/／、,，.。:：;；+＋~～]/g, '')
}

type AliasGroupTuple = readonly [
  dexId: number,
  formKey: string | undefined,
  kind: PokemonAliasKind,
  aliases: readonly string[],
  priority?: number,
]

const ALIAS_GROUPS: readonly AliasGroupTuple[] = [
  // === 第一世代：关都 ===
  [1, undefined, 'nickname', ['蒜头王八', '蒜头蛤蟆']],
  [1, undefined, 'legacy', ['奇异种子']],
  [2, undefined, 'legacy', ['奇异草']],
  [3, undefined, 'legacy', ['奇异花']],
  [6, undefined, 'nickname', ['老喷']],
  [6, 'mega-x', 'nickname', ['老喷X', 'X喷', '黑喷', '喷火龙X']],
  [6, 'mega-y', 'nickname', ['老喷Y', 'Y喷', '喷火龙Y']],
  [6, 'gmax', 'abbr', ['超极巨老喷']],
  [7, undefined, 'legacy', ['车厘龟']],
  [8, undefined, 'legacy', ['卡美龟']],
  [9, undefined, 'nickname', ['老龟']],
  [12, undefined, 'legacy', ['巴大蝴', '巴他蝶']],
  [18, undefined, 'legacy', ['比雕']],
  [18, undefined, 'nickname', ['家门鸟'], 2],
  [18, 'mega', 'legacy', ['超级比雕', 'M比雕']],
  [23, undefined, 'legacy', ['阿伯蛇']],
  [24, undefined, 'legacy', ['阿伯怪']],
  [25, undefined, 'nickname', ['皮神', '皮卡', '电气鼠']],
  [25, undefined, 'legacy', ['比卡超']],
  [26, undefined, 'legacy', ['雷超']],
  [26, 'alola', 'nickname', ['冲浪雷丘', 'A雷丘']],
  [36, undefined, 'legacy', ['皮克西']],
  [36, undefined, 'nickname', ['粉红恶魔'], 2],
  [37, 'alola', 'nickname', ['冰六尾', '白六尾']],
  [38, 'alola', 'nickname', ['冰九尾', '白九尾', '雪九尾', 'A九尾']],
  [39, undefined, 'legacy', ['波波球']],
  [40, undefined, 'legacy', ['肥波球']],
  [52, undefined, 'legacy', ['喵喵怪']],
  [54, undefined, 'legacy', ['傻鸭']],
  [55, undefined, 'legacy', ['高超鸭']],
  [57, undefined, 'legacy', ['火爆猴']],
  [58, undefined, 'legacy', ['护主犬']],
  [59, undefined, 'nickname', ['疯狗', '风速']],
  [59, undefined, 'legacy', ['奉神犬']],
  [59, 'hisui', 'nickname', ['洗翠疯狗', '岩疯狗', 'H风速狗']],
  [62, undefined, 'legacy', ['快泳蛙']],
  [63, undefined, 'legacy', ['卡斯']],
  [64, undefined, 'legacy', ['勇吉拉']],
  [65, undefined, 'nickname', ['汤匙怪']],
  [78, 'galar', 'nickname', ['彩虹小马']],
  [79, undefined, 'legacy', ['小呆兽', '傻瓜兽']],
  [80, undefined, 'legacy', ['呆河马', '大呆兽']],
  [80, 'mega', 'legacy', ['超级呆河马', 'M呆河马']],
  [80, 'galar', 'nickname', ['毒呆', '伽勒尔呆河马']],
  [91, undefined, 'legacy', ['铁甲贝']],
  [94, undefined, 'nickname', ['老耿']],
  [96, undefined, 'legacy', ['素利普']],
  [97, undefined, 'legacy', ['素利拍']],
  [100, undefined, 'legacy', ['雷电球']],
  [101, undefined, 'legacy', ['顽皮弹']],
  [103, 'alola', 'nickname', ['长颈鹿椰蛋树', '脖子哥']],
  [104, undefined, 'legacy', ['可拉可拉']],
  [105, 'alola', 'nickname', ['鬼嘎啦', '火嘎啦']],
  [106, undefined, 'legacy', ['沙瓦郎']],
  [107, undefined, 'legacy', ['艾比郎']],
  [110, 'galar', 'nickname', ['绅士瓦斯']],
  [111, undefined, 'legacy', ['铁甲犀牛']],
  [112, undefined, 'legacy', ['铁甲暴龙']],
  [113, undefined, 'nickname', ['小蛋', '辉石蛋']],
  [115, undefined, 'legacy', ['袋龙']],
  [115, 'mega', 'legacy', ['超级袋龙', 'M袋龙']],
  [121, undefined, 'abbr', ['海星']],
  [122, undefined, 'legacy', ['吸盘魔偶']],
  [122, 'galar', 'legacy', ['伽勒尔吸盘魔偶']],
  [123, undefined, 'nickname', ['螳螂'], 2],
  [126, undefined, 'legacy', ['鸭嘴火龙']],
  [127, undefined, 'legacy', ['大甲']],
  [127, 'mega', 'legacy', ['超级大甲', 'M大甲']],
  [128, 'paldea-blaze-breed', 'nickname', ['火牛', '火肯泰罗']],
  [128, 'paldea-aqua-breed', 'nickname', ['水牛', '水肯泰罗']],
  [129, undefined, 'nickname', ['咸鱼王', '大鲤鱼']],
  [130, undefined, 'nickname', ['暴鲤', '红暴']],
  [131, undefined, 'legacy', ['乘龙', '背背龙']],
  [132, undefined, 'abbr', ['百变']],
  [133, undefined, 'legacy', ['伊贝']],
  [134, undefined, 'legacy', ['水精灵']],
  [134, undefined, 'abbr', ['水布']],
  [135, undefined, 'legacy', ['雷精灵']],
  [135, undefined, 'abbr', ['雷布']],
  [136, undefined, 'legacy', ['火精灵']],
  [136, undefined, 'nickname', ['唯一王', '火布']],
  [137, undefined, 'legacy', ['3D龙', '立方兽']],
  [143, undefined, 'abbr', ['卡比']],
  [144, undefined, 'nickname', ['冰鸟']],
  [145, undefined, 'nickname', ['电鸟', '雷鸟']],
  [145, 'galar', 'nickname', ['走地鸡', 'G闪电鸟']],
  [146, undefined, 'nickname', ['火鸟', '烧鸡']],
  [149, undefined, 'nickname', ['肥大']],
  [149, undefined, 'legacy', ['启暴龙']],
  [150, undefined, 'legacy', ['超梦梦']],
  [150, 'mega-x', 'abbr', ['超梦X', 'X超梦']],
  [150, 'mega-y', 'abbr', ['超梦Y', 'Y超梦']],
  [151, undefined, 'legacy', ['梦梦']],

  // === 第二世代：城都 ===
  [154, undefined, 'legacy', ['大菊花']],
  [157, undefined, 'legacy', ['火爆兽']],
  [157, 'hisui', 'nickname', ['洗翠火爆兽', '鬼火爆兽']],
  [172, undefined, 'legacy', ['比超']],
  [175, undefined, 'legacy', ['小刺蛋']],
  [181, 'mega', 'nickname', ['飘柔电龙', '洗发水电龙']],
  [183, undefined, 'legacy', ['马里露', '玛丽露']],
  [184, undefined, 'nickname', ['水兔', '大力士兔']],
  [184, undefined, 'legacy', ['玛丽露丽']],
  [185, undefined, 'legacy', ['胡说树']],
  [186, undefined, 'legacy', ['牛蛙君']],
  [194, 'paldea', 'nickname', ['毒乌波', '巧克力乌波']],
  [196, undefined, 'legacy', ['太阳精灵']],
  [196, undefined, 'abbr', ['光布']],
  [197, undefined, 'legacy', ['月精灵']],
  [197, undefined, 'abbr', ['月布']],
  [199, undefined, 'legacy', ['河马王']],
  [199, 'galar', 'nickname', ['伽勒尔河马王', '毒呆王']],
  [202, undefined, 'nickname', ['果神']],
  [205, undefined, 'abbr', ['核果']],
  [208, undefined, 'abbr', ['钢蛇']],
  [212, undefined, 'nickname', ['螳螂', '红螳螂']],
  [212, 'mega', 'nickname', ['M螳螂', '超级螳螂']],
  [214, undefined, 'abbr', ['赫拉']],
  [227, undefined, 'nickname', ['钢鸟']],
  [229, undefined, 'nickname', ['地狱犬']],
  [233, undefined, 'legacy', ['3D龙2', '多边兽2']],
  [233, undefined, 'nickname', ['辉石鸭', '多边2']],
  [235, undefined, 'nickname', ['画家狗', '画狗']],
  [235, undefined, 'legacy', ['图图狗']],
  [236, undefined, 'legacy', ['巴尔郎']],
  [237, undefined, 'legacy', ['柯波朗']],
  [242, undefined, 'nickname', ['大蛋', '蛋神', '粉红恶魔']],
  [243, undefined, 'legacy', ['雷皇']],
  [244, undefined, 'nickname', ['唯一神']],
  [246, undefined, 'legacy', ['由基拉']],
  [247, undefined, 'legacy', ['沙基拉']],
  [248, undefined, 'nickname', ['老班', '沙暴哥']],
  [248, undefined, 'legacy', ['班吉拉', '班吉拉斯']],
  [248, 'mega', 'nickname', ['M老班', '超级班吉拉']],
  [249, undefined, 'legacy', ['利基亚']],
  [249, undefined, 'nickname', ['海神']],
  [250, undefined, 'nickname', ['凤凰']],
  [251, undefined, 'legacy', ['雪拉比']],

  // === 第三世代：丰缘 ===
  [254, 'mega', 'nickname', ['圣诞树']],
  [257, undefined, 'nickname', ['火鸡', '加速鸡']],
  [257, 'mega', 'abbr', ['M火鸡']],
  [260, undefined, 'nickname', ['水狗']],
  [260, 'mega', 'nickname', ['兄贵巨沼', 'M巨沼']],
  [272, undefined, 'nickname', ['荷叶鸭']],
  [279, undefined, 'nickname', ['雨天鸥']],
  [280, undefined, 'legacy', ['拉鲁拉斯']],
  [282, undefined, 'legacy', ['超能女皇']],
  [282, 'mega', 'legacy', ['超级超能女皇']],
  [286, undefined, 'legacy', ['蘑菇袋鼠']],
  [292, undefined, 'nickname', ['鬼蝉']],
  [297, undefined, 'legacy', ['超力王']],
  [308, undefined, 'legacy', ['洽雷姆']],
  [324, undefined, 'nickname', ['煤龟', '晴天龟']],
  [330, undefined, 'nickname', ['假准神']],
  [334, 'mega', 'nickname', ['棉花糖']],
  [350, undefined, 'legacy', ['美丽龙']],
  [356, undefined, 'legacy', ['夜巨人']],
  [359, undefined, 'nickname', ['灾兽']],
  [373, undefined, 'legacy', ['血翼飞龙', '暴蝾螈']],
  [373, 'mega', 'nickname', ['M血翼', '超级血翼飞龙']],
  [376, undefined, 'nickname', ['钢螃蟹', '螃蟹']],
  [376, undefined, 'legacy', ['合金十字']],
  [376, 'mega', 'abbr', ['M巨金']],
  [377, undefined, 'nickname', ['岩神柱', '岩柱']],
  [378, undefined, 'nickname', ['冰神柱', '冰柱']],
  [379, undefined, 'nickname', ['钢神柱', '钢柱']],
  [380, undefined, 'nickname', ['红水都']],
  [380, undefined, 'legacy', ['拉迪亚斯']],
  [381, undefined, 'nickname', ['蓝水都']],
  [381, undefined, 'legacy', ['拉迪欧斯']],
  [382, undefined, 'legacy', ['海皇牙']],
  [382, undefined, 'nickname', ['胖头鱼']],
  [382, 'primal', 'legacy', ['原始海皇牙', 'P盖欧卡']],
  [383, undefined, 'legacy', ['古拉顿']],
  [383, undefined, 'nickname', ['不会飞']],
  [383, 'primal', 'legacy', ['原始古拉顿', 'P固拉多']],
  [384, undefined, 'legacy', ['裂空座']],
  [384, undefined, 'nickname', ['天空龙', '绿龙']],
  [384, 'mega', 'legacy', ['超级裂空座', 'M裂空座']],
  [385, undefined, 'legacy', ['吉拉祈']],
  [385, undefined, 'nickname', ['许愿星']],
  [386, undefined, 'legacy', ['迪奥西斯']],
  [386, undefined, 'abbr', ['代欧']],
  [386, 'attack', 'abbr', ['攻代']],
  [386, 'defense', 'abbr', ['防代']],
  [386, 'speed', 'abbr', ['速代']],

  // === 第四世代：神奥 ===
  [389, undefined, 'nickname', ['草龟']],
  [392, undefined, 'nickname', ['大师兄', '火猴']],
  [395, undefined, 'nickname', ['钢企鹅']],
  [398, undefined, 'nickname', ['家门鸟'], 3],
  [409, undefined, 'legacy', ['战锤龙']],
  [417, undefined, 'nickname', ['白色恶魔']],
  [423, undefined, 'abbr', ['海兔']],
  [423, undefined, 'legacy', ['海牛兽']],
  [428, 'mega', 'nickname', ['M兔子', '黑丝兔']],
  [437, undefined, 'abbr', ['铜钟']],
  [442, undefined, 'legacy', ['鬼盆栽']],
  [445, undefined, 'nickname', ['地龙', '烈咬']],
  [445, 'mega', 'nickname', ['M地龙', '超级地龙']],
  [448, undefined, 'abbr', ['路卡']],
  [448, 'mega', 'abbr', ['M路卡']],
  [450, undefined, 'nickname', ['沙暴河马']],
  [462, undefined, 'nickname', ['磁铁']],
  [464, undefined, 'legacy', ['超铁暴龙']],
  [467, undefined, 'legacy', ['鸭嘴炎龙']],
  [468, undefined, 'nickname', ['飞机', '波克飞机']],
  [470, undefined, 'legacy', ['叶精灵']],
  [470, undefined, 'abbr', ['叶布']],
  [471, undefined, 'legacy', ['冰精灵']],
  [471, undefined, 'abbr', ['冰布']],
  [472, undefined, 'nickname', ['毒疗天蝎', '蝎王']],
  [473, undefined, 'nickname', ['冰猪']],
  [474, undefined, 'legacy', ['3D龙Z', '多边兽Z']],
  [475, undefined, 'legacy', ['超能斗士']],
  [477, undefined, 'legacy', ['夜黑魔人']],
  [478, undefined, 'abbr', ['雪女']],
  [479, undefined, 'nickname', ['电鬼']],
  [479, 'wash', 'nickname', ['洗衣机', '水电鬼', '水洛托姆']],
  [479, 'heat', 'nickname', ['微波炉', '烤箱', '火电鬼', '火洛托姆']],
  [479, 'frost', 'nickname', ['冰箱', '电冰箱', '冰电鬼', '冰洛托姆']],
  [479, 'fan', 'nickname', ['电风扇', '风扇', '飞电鬼']],
  [479, 'mow', 'nickname', ['割草机', '除草机', '草电鬼']],
  [480, undefined, 'nickname', ['黄菇']],
  [481, undefined, 'nickname', ['红菇']],
  [482, undefined, 'nickname', ['蓝菇']],
  [483, undefined, 'nickname', ['时间神', '钢龙']],
  [483, undefined, 'legacy', ['迪亚卢卡']],
  [484, undefined, 'nickname', ['空间神', '水龙']],
  [484, undefined, 'legacy', ['帕鲁奇亚']],
  [485, undefined, 'nickname', ['火钢', '火钢兽']],
  [486, undefined, 'nickname', ['马桶王', '神柱王']],
  [487, undefined, 'legacy', ['冥王龙']],
  [487, undefined, 'nickname', ['鬼龙']],
  [487, 'origin', 'nickname', ['起源冥王龙', '起源鬼龙']],
  [488, undefined, 'nickname', ['美梦神', '梦神']],
  [491, undefined, 'nickname', ['噩梦神']],
  [492, undefined, 'legacy', ['洁咪']],
  [492, 'sky', 'nickname', ['天空洁咪', '空咪']],
  [493, undefined, 'nickname', ['创世神', '羊驼', '创世羊驼']],

  // === 第五世代：合众 ===
  [494, undefined, 'nickname', ['胜利之星', 'V仔']],
  [497, undefined, 'nickname', ['草蛇']],
  [500, undefined, 'nickname', ['二师兄', '火猪']],
  [503, 'hisui', 'nickname', ['H大剑鬼', '恶大剑鬼']],
  [530, undefined, 'nickname', ['鼹鼠', '沙暴鼹鼠']],
  [534, undefined, 'nickname', ['民工', '老匠']],
  [547, undefined, 'nickname', ['棉花']],
  [549, 'hisui', 'nickname', ['H裙儿小姐', '格斗裙儿']],
  [555, 'galar-standard', 'nickname', ['冰狒狒', 'G达摩狒狒']],
  [571, 'hisui', 'nickname', ['H索罗亚克', '白狐狸']],
  [576, undefined, 'abbr', ['哥德', '踩影姐']],
  [591, undefined, 'nickname', ['盾菇', '大蘑菇']],
  [593, undefined, 'nickname', ['鬼水母']],
  [598, undefined, 'nickname', ['草钢', '铁蒺藜']],
  [609, undefined, 'nickname', ['鬼灯', '水晶灯']],
  [625, undefined, 'nickname', ['钢兵']],
  [635, undefined, 'legacy', ['三头龙']],
  [635, undefined, 'abbr', ['三首龙']],
  [637, undefined, 'legacy', ['火神虫']],
  [637, undefined, 'abbr', ['火蛾']],
  [638, undefined, 'nickname', ['钢羊']],
  [639, undefined, 'nickname', ['岩牛']],
  [640, undefined, 'nickname', ['草鹿']],
  [641, undefined, 'nickname', ['风神']],
  [641, 'therian', 'nickname', ['灵兽龙卷云', '灵兽风神']],
  [642, undefined, 'nickname', ['雷神', '电云']],
  [642, 'therian', 'nickname', ['灵兽雷电云', '灵兽雷神']],
  [643, undefined, 'nickname', ['白龙']],
  [644, undefined, 'nickname', ['黑龙']],
  [645, undefined, 'nickname', ['土猫']],
  [645, 'default', 'nickname', ['化身土猫']],
  [645, 'therian', 'nickname', ['灵兽土猫', '灵兽土地云', '土猫灵兽']],
  [646, undefined, 'nickname', ['冰龙']],
  [646, 'black', 'nickname', ['黑冰', '黑酋雷姆']],
  [646, 'white', 'nickname', ['白冰', '白酋雷姆']],
  [647, undefined, 'nickname', ['水马']],
  [648, undefined, 'nickname', ['歌姬']],
  [649, undefined, 'nickname', ['钢虫神']],

  // === 第六世代：卡洛斯 ===
  [658, undefined, 'abbr', ['忍蛙', '忍者蛙']],
  [658, 'battle-bond', 'nickname', ['智蛙', '小智忍蛙', '羁绊忍蛙']],
  [658, 'mega', 'abbr', ['M忍蛙']],
  [663, undefined, 'nickname', ['火隼', '家门鸟']],
  [663, undefined, 'legacy', ['烈箭雀']],
  [681, undefined, 'nickname', ['鬼剑', '盾剑']],
  [700, undefined, 'abbr', ['仙布']],
  [700, undefined, 'legacy', ['仙子精灵']],
  [706, undefined, 'legacy', ['黏美露龙']],
  [706, undefined, 'nickname', ['黏龙', '鼻涕龙']],
  [706, 'hisui', 'nickname', ['H黏美龙', '钢黏龙']],
  [707, undefined, 'nickname', ['钥匙圈']],
  [713, undefined, 'nickname', ['冰桌']],
  [713, 'hisui', 'nickname', ['岩桌']],
  [716, undefined, 'nickname', ['X鹿', 'X神']],
  [717, undefined, 'nickname', ['Y鸟', 'Y神', '培根鸟']],
  [718, undefined, 'nickname', ['Z神']],
  [718, '10', 'nickname', ['Z狗', '十狗']],
  [718, 'complete', 'nickname', ['高达', '高达Z神', '完全体Z神']],
  [719, undefined, 'nickname', ['钻石公主']],
  [720, 'unbound', 'nickname', ['大胡帕']],
  [721, undefined, 'nickname', ['火水', '蒸汽神']],

  // === 第七世代：阿罗拉 ===
  [722, undefined, 'nickname', ['南小鸟', '球枭']],
  [727, undefined, 'nickname', ['咆哮虎', '火猫', '宇宙第一咆哮虎', '威吓虎']],
  [730, undefined, 'abbr', ['西狮']],
  [745, 'dusk', 'nickname', ['黄昏狼']],
  [748, undefined, 'nickname', ['坏星', '毒海星']],
  [760, undefined, 'legacy', ['穿着熊']],
  [763, undefined, 'abbr', ['美后']],
  [773, undefined, 'nickname', ['小羊驼']],
  [778, undefined, 'legacy', ['谜拟丘', '迷拟Q', '迷拟丘']],
  [778, undefined, 'nickname', ['画皮怪']],
  [785, undefined, 'abbr', ['鸣鸣', '电神']],
  [786, undefined, 'abbr', ['蝶蝶', '超神']],
  [787, undefined, 'abbr', ['哞哞', '草牛']],
  [788, undefined, 'abbr', ['鳍鳍', '水神']],
  [791, undefined, 'nickname', ['日神', '太阳神']],
  [792, undefined, 'nickname', ['月神']],
  [795, undefined, 'nickname', ['蟑螂', '美螂']],
  [796, undefined, 'nickname', ['电线杆']],
  [797, undefined, 'nickname', ['辉夜', '大竹子']],
  [798, undefined, 'nickname', ['纸剑']],
  [800, undefined, 'abbr', ['奈克']],
  [800, 'dusk', 'nickname', ['日奈克', '黄昏奈克']],
  [800, 'dawn', 'nickname', ['月奈克', '拂晓奈克']],
  [800, 'ultra', 'nickname', ['究极奈克', '光辉大神']],
  [807, undefined, 'nickname', ['电猫']],
  [809, undefined, 'nickname', ['螺母王']],

  // === 第八世代：伽勒尔 & 洗翠 ===
  [812, undefined, 'nickname', ['大猩猩', '草猩猩', '猩猩']],
  [815, undefined, 'nickname', ['火兔', '球兔']],
  [818, undefined, 'nickname', ['水蜥蜴']],
  [823, undefined, 'nickname', ['钢鸦', '铁乌鸦']],
  [823, undefined, 'nickname', ['家门鸟'], 4],
  [841, undefined, 'nickname', ['苹果龙']],
  [842, undefined, 'nickname', ['苹果派']],
  [845, undefined, 'nickname', ['傻鸟']],
  [858, undefined, 'nickname', ['魔女', '空间魔女']],
  [861, undefined, 'nickname', ['巨魔', '墙魔']],
  [865, undefined, 'nickname', ['大葱骑士']],
  [876, undefined, 'nickname', ['女仆', '超场女仆']],
  [876, 'female', 'nickname', ['母爱管侍']],
  [882, undefined, 'nickname', ['鱼龙', '鳃鱼']],
  [884, undefined, 'nickname', ['打火机']],
  [887, undefined, 'abbr', ['多龙', '轰炸机']],
  [888, undefined, 'nickname', ['剑狗', '狗王']],
  [888, 'crowned', 'nickname', ['剑王苍响', '冠苍响']],
  [889, undefined, 'nickname', ['盾狗']],
  [889, 'crowned', 'nickname', ['盾王藏玛然特']],
  [890, undefined, 'abbr', ['无极']],
  [892, undefined, 'nickname', ['熊师']],
  [892, 'default', 'nickname', ['恶熊', '一击熊', '一击流武道熊师']],
  [892, 'rapid-strike', 'nickname', ['水熊', '连击熊', '水熊师', '连击流武道熊师']],
  [894, undefined, 'nickname', ['电柱', '电神柱']],
  [895, undefined, 'nickname', ['龙柱', '龙神柱']],
  [896, undefined, 'nickname', ['白马', '冰马']],
  [897, undefined, 'nickname', ['黑马', '鬼马']],
  [898, undefined, 'nickname', ['大头菜', '菜头']],
  [898, 'shadow', 'nickname', ['黑马王', '骑黑马', '黑蕾冠王']],
  [898, 'ice', 'nickname', ['白马王', '骑白马', '白蕾冠王']],
  [900, undefined, 'nickname', ['斧螳螂']],
  [901, undefined, 'nickname', ['泥巴熊']],
  [901, 'bloodmoon', 'nickname', ['赫月熊', '血月熊', '血月', '赫月月月熊']],
  [902, undefined, 'abbr', ['玄鱼']],
  [903, undefined, 'nickname', ['毒猫']],
  [905, undefined, 'nickname', ['爱神', '粉云']],
  [905, 'therian', 'nickname', ['灵兽眷恋云', '乌龟云']],

  // === 第九世代：帕底亚 & 零之秘宝 ===
  [906, undefined, 'nickname', ['草猫'], 2],
  [908, undefined, 'nickname', ['草猫', '假面喵', '魔术猫']],
  [911, undefined, 'nickname', ['火鳄', '骨纹鳄']],
  [914, undefined, 'nickname', ['水鸭', '跳舞鸭']],
  [925, undefined, 'nickname', ['鼠鼠', '全家鼠']],
  [930, undefined, 'nickname', ['橄榄树']],
  [934, undefined, 'nickname', ['盐巨灵', '大盐块', '腌渍哥']],
  [936, undefined, 'abbr', ['红莲', '火铠']],
  [937, undefined, 'abbr', ['刃鬼', '剑鬼']],
  [939, undefined, 'nickname', ['电蛙', '大肚蛙']],
  [959, undefined, 'nickname', ['锤子妹', '大锤']],
  [964, undefined, 'nickname', ['超人海豚', '英雄海豚']],
  [964, 'hero', 'nickname', ['全能海豚']],
  [967, undefined, 'nickname', ['绿摩托']],
  [968, undefined, 'nickname', ['大蚯蚓']],
  [970, undefined, 'nickname', ['毒花', '撒钉花']],
  [973, undefined, 'nickname', ['火烈鸟']],
  [977, undefined, 'nickname', ['大鲶鱼', '巨鲶鱼', '吃吼']],
  [978, undefined, 'nickname', ['寿司', '寿司鱼', '小寿司']],
  [979, undefined, 'nickname', ['死猴', '鬼猴', '气死猴']],
  [980, undefined, 'nickname', ['土沼王', '大巧克力']],
  [983, undefined, 'nickname', ['大将军', '将军', '刀将军', '大将']],
  [984, undefined, 'nickname', ['古代顿甲', '古顿甲', '土牙']],
  [985, undefined, 'nickname', ['古代胖丁', '古胖丁']],
  [986, undefined, 'nickname', ['古代盾菇', '古盾菇']],
  [987, undefined, 'nickname', ['古代梦妖', '古梦妖', '发姐', '头发']],
  [988, undefined, 'nickname', ['古代火神蛾', '古火蛾', '爬地蛾']],
  [989, undefined, 'nickname', ['古代三合一磁怪', '古磁怪']],
  [990, undefined, 'nickname', ['未来顿甲', '铁顿甲']],
  [991, undefined, 'nickname', ['未来信使鸟', '铁企鹅', '铁鸟', '包袱']],
  [992, undefined, 'nickname', ['未来铁掌力士', '相扑机器人', '铁掌', '臂膀', '太晶坑战神']],
  [993, undefined, 'nickname', ['未来三首恶龙', '未来三头龙', '铁三头']],
  [994, undefined, 'nickname', ['未来火神蛾', '铁火蛾']],
  [995, undefined, 'nickname', ['未来班基拉斯', '铁老班', '铁班吉拉']],
  [998, undefined, 'nickname', ['哥斯拉']],
  [1000, undefined, 'nickname', ['黄金人', '金人', '小金人', '冲浪金人', '金币人']],
  [1001, undefined, 'nickname', ['草蜗牛', '蜗牛']],
  [1002, undefined, 'nickname', ['冰豹', '剑豹', '雪豹']],
  [1003, undefined, 'nickname', ['大鹿', '鼎鹿', '土鹿']],
  [1004, undefined, 'nickname', ['火鱼', '玉鱼', '大金鱼', '眼镜鱼']],
  [1005, undefined, 'nickname', ['古代暴飞龙', '古暴飞龙', '古血翼', '大月牙']],
  [1006, undefined, 'nickname', ['未来艾路雷朵', '未来沙奈朵', '铁沙奈朵', '铁骑士']],
  [1007, undefined, 'nickname', ['朱神', '红摩托']],
  [1008, undefined, 'nickname', ['紫神', '紫摩托']],
  [1009, undefined, 'nickname', ['古代水君', '古水君']],
  [1010, undefined, 'nickname', ['未来毕力吉翁', '铁草鹿']],
  [1013, undefined, 'nickname', ['抹茶', '粗茶']],
  [1014, undefined, 'nickname', ['毒狗']],
  [1015, undefined, 'nickname', ['毒猴']],
  [1016, undefined, 'nickname', ['毒鸡']],
  [1017, undefined, 'nickname', ['面具鬼', '椪椪']],
  [1017, 'default', 'nickname', ['草椪', '碧草椪']],
  [1017, undefined, 'legacy', ['厄诡碰', '厄鬼碰']],
  [1017, 'wellspring-mask', 'nickname', ['水椪', '水厄诡椪', '水井椪']],
  [1017, 'hearthflame-mask', 'nickname', ['火椪', '火厄诡椪', '火灶椪']],
  [1017, 'cornerstone-mask', 'nickname', ['岩椪', '岩厄诡椪', '础石椪']],
  [1018, undefined, 'nickname', ['大桥', '桥龙', '钢桥龙']],
  [1019, undefined, 'nickname', ['苹果蛇']],
  [1020, undefined, 'nickname', ['古代炎帝', '古炎帝']],
  [1021, undefined, 'nickname', ['古代雷公', '古雷公', '长颈鹿雷公']],
  [1022, undefined, 'nickname', ['未来代拉基翁', '铁岩牛']],
  [1023, undefined, 'nickname', ['未来勾帕路翁', '铁钢羊']],
  [1024, undefined, 'nickname', ['龟龟', '太晶龟', '大乌龟', '星晶龟']],
  [1025, undefined, 'nickname', ['毒桃', '大桃子']],
  [1025, undefined, 'legacy', ['桃太郎']],
]

export const POKEMON_ALIAS_ENTRIES: readonly PokemonAliasEntry[] = ALIAS_GROUPS.flatMap(
  ([dexId, formKey, kind, aliases, priority]) =>
    aliases.map((alias) => ({
      alias,
      dexId,
      ...(formKey ? { formKey } : {}),
      kind,
      ...(priority && priority > 1 ? { priority } : {}),
    })),
)

interface IndexedAliasEntry extends PokemonAliasEntry {
  norm: string
}

const INDEXED_ALIASES: readonly IndexedAliasEntry[] = POKEMON_ALIAS_ENTRIES.map((entry) => ({
  ...entry,
  norm: normalizeAliasText(entry.alias),
}))

/** 物种默认形态全部别名索引（含物种级 + 仅默认形态专属，dexId -> entries） */
const SPECIES_ALIAS_MAP = new Map<number, PokemonAliasEntry[]>()
/** 仅物种级共享别名索引（formKey === undefined，供子形态顺带继承） */
const SPECIES_SHARED_ALIAS_MAP = new Map<number, PokemonAliasEntry[]>()
/** 非默认形态专属别名索引（`${dexId}:${formKey}` -> entries） */
const FORM_ALIAS_MAP = new Map<string, PokemonAliasEntry[]>()

for (const entry of POKEMON_ALIAS_ENTRIES) {
  if (entry.formKey && entry.formKey !== 'default') {
    const k = `${entry.dexId}:${entry.formKey}`
    const bucket = FORM_ALIAS_MAP.get(k)
    if (bucket) bucket.push(entry)
    else FORM_ALIAS_MAP.set(k, [entry])
  } else {
    const bucket = SPECIES_ALIAS_MAP.get(entry.dexId)
    if (bucket) bucket.push(entry)
    else SPECIES_ALIAS_MAP.set(entry.dexId, [entry])

    if (!entry.formKey) {
      const shared = SPECIES_SHARED_ALIAS_MAP.get(entry.dexId)
      if (shared) shared.push(entry)
      else SPECIES_SHARED_ALIAS_MAP.set(entry.dexId, [entry])
    }
  }
}

/**
 * 获取物种级共享别名（不包含仅绑定到 `'default'` 默认形态的专属别名，供非默认形态顺带继承）。
 */
export function getSpeciesSharedAliasRecords(id: number): readonly PokemonAliasEntry[] {
  return SPECIES_SHARED_ALIAS_MAP.get(id) ?? []
}

/**
 * 获取指定宝可梦（或指定形态）对应的全部社区俗称/港台旧译记录（含 kind 与 priority）。
 * - 缺省 `formKey` 或 `formKey === 'default'`：返回该物种/默认形态的别名记录；
 * - 指定非默认 `formKey`：返回该特定形态的专属别名记录。
 */
export function getPokemonAliasRecords(
  id: number,
  formKey?: string,
): readonly PokemonAliasEntry[] {
  const cleanKey = formKey?.trim()
  if (cleanKey && cleanKey !== 'default') {
    return FORM_ALIAS_MAP.get(`${id}:${cleanKey}`) ?? []
  }
  return SPECIES_ALIAS_MAP.get(id) ?? []
}

/**
 * 获取指定宝可梦（或指定形态）对应的全部社区俗称/港台旧译名列表。
 * - `getPokemonAliases(248)` -> `['老班', '沙暴哥', '班吉拉', '班吉拉斯']`
 * - `getPokemonAliases(892, 'rapid-strike')` -> `['水熊', '连击熊', '水熊师', '连击流武道熊师']`
 */
export function getPokemonAliases(id: number, formKey?: string): string[] {
  return getPokemonAliasRecords(id, formKey).map((e) => e.alias)
}

/**
 * 在中文俗称/港台旧译词典中按输入词执行检索（支持精确、前缀、包含与 >=3 字符别名拼音精确命中）。
 * 返回按相关度去重排序的匹配结果，供全局搜索与顶栏快捷命令面板复用。
 */
export function findAliasMatches(query: string): AliasMatchResult[] {
  const trimmed = query.trim()
  if (!trimmed) return []

  const normQ = normalizeAliasText(trimmed)
  if (!normQ) return []

  const isAsciiPinyinQuery = /^[a-z0-9]+$/i.test(normQ) && /[a-z]/i.test(normQ) && normQ.length >= 3
  const bestByTarget = new Map<string, AliasMatchResult>()

  const consider = (entry: IndexedAliasEntry, matchType: AliasMatchResult['matchType'], baseRank: number) => {
    const rank = baseRank + ((entry.priority ?? 1) - 1) * 0.5
    const targetKey = `${entry.dexId}:${entry.formKey ?? 'default'}`
    const prev = bestByTarget.get(targetKey)
    if (!prev || rank < prev.rank) {
      bestByTarget.set(targetKey, {
        dexId: entry.dexId,
        ...(entry.formKey ? { formKey: entry.formKey } : {}),
        alias: entry.alias,
        kind: entry.kind,
        matchType,
        rank,
      })
    }
  }

  for (const entry of INDEXED_ALIASES) {
    if (!entry.norm) continue

    if (entry.norm === normQ) {
      consider(entry, 'exact', 1)
      continue
    }

    if (entry.norm.startsWith(normQ)) {
      consider(entry, 'prefix', 10)
      continue
    }

    if (normQ.length >= 2 && entry.norm.includes(normQ)) {
      consider(entry, 'contains', 20)
      continue
    }

    if (isAsciiPinyinQuery) {
      const pyScore = matchPinyinScore(trimmed, entry.alias)
      if (pyScore >= 95) {
        consider(entry, 'pinyin', 15)
      }
    }
  }

  return Array.from(bestByTarget.values()).sort(
    (a, b) => a.rank - b.rank || a.dexId - b.dexId || (a.formKey ?? '').localeCompare(b.formKey ?? ''),
  )
}
