import { normalizeZhKey } from '../lib/dataLoader.ts'
import { matchPinyinScore } from '../lib/pinyinMatch.ts'

export type NavGroupId = 'encyclopedia' | 'workshop' | 'collection'

export type NavActionId =
  | 'open-nature-matrix'
  | 'open-backup-restore'
  | 'open-media-cache'
  | 'open-skin-gallery'

export type NavIconKey =
  | 'book-open'
  | 'swords'
  | 'sparkles'
  | 'backpack'
  | 'git-branch'
  | 'grid-3x3'
  | 'shield'
  | 'layers'
  | 'egg'
  | 'git-compare'
  | 'target'
  | 'map'
  | 'gamepad'
  | 'archive-restore'
  | 'database'
  | 'trophy'
  | 'crosshair'
  | 'crown'
  | 'disc'
  | 'box'
  | 'calculator'
  | 'palette'
  | 'compass'
  | 'book-marked'

export interface NavSubLink {
  id: string
  label: string
  shortLabel: string
  to: string
  description: string
  icon: NavIconKey
  /** 用于识别当前子标签是否激活（匹配 pathname + query key/value） */
  matchPath: string
  matchQuery?: { key: string; value: string; defaultWhenMissing?: boolean }
  keywords: readonly string[]
  pinyinHints: readonly string[]
}

export interface NavEntry {
  id: string
  group: NavGroupId
  title: string
  shortLabel: string
  description: string
  icon: NavIconKey
  /** 路由跳转目标（与 actionId 二选一） */
  to?: string
  /** 弹窗/系统动作 ID（与 to 二选一） */
  actionId?: NavActionId
  /** 静态展示徽标（如 "318 项" / "5×5"） */
  badge?: string
  /** 动态徽标标记 */
  dynamicBadge?: 'compareCount' | 'draftMoveCount'
  /** 是否属于「探索」宫格收纳的独立路由页面（用于顶栏「探索」按钮高亮） */
  inLauncherRoutes?: boolean
  /** 路由匹配前缀（默认回退到 to 的 pathname 部分） */
  matchPrefixes?: readonly string[]
  /** 精细匹配 query（用于区分 /moves 与 /moves?tab=combo） */
  matchQuery?: { key: string; value: string; excludeWhenPresent?: boolean }
  /** 附带微胶囊直达（如对战工坊 4 大子板块） */
  subLinks?: readonly NavSubLink[]
  /** 搜索关键词（中文同义词/英文缩写） */
  keywords: readonly string[]
  /** 显式拼音缩写/全拼提示（补充生僻字或口语习惯） */
  pinyinHints: readonly string[]
}

export interface NavGroupMeta {
  id: NavGroupId
  title: string
  subtitle: string
}

export const NAV_GROUPS: readonly NavGroupMeta[] = [
  {
    id: 'encyclopedia',
    title: '百科词典',
    subtitle: '图鉴、招式、特性、道具进化与性格',
  },
  {
    id: 'workshop',
    title: '对战与培育工坊',
    subtitle: '克制配队、反查、培育 EV/IV 与捕获',
  },
  {
    id: 'collection',
    title: '收集与趣味',
    subtitle: '地区图鉴盒位、猜谜与存档备份',
  },
] as const

export const BATTLE_SUB_LINKS: readonly NavSubLink[] = [
  {
    id: 'battle-counter',
    label: '克制打手',
    shortLabel: '克制打手',
    to: '/battle?tab=counter',
    description: '按目标精灵、属性与太晶形态推算最优克制打手',
    icon: 'shield',
    matchPath: '/battle',
    matchQuery: { key: 'tab', value: 'counter', defaultWhenMissing: true },
    keywords: ['克制', '打手', '相克', '太晶', '属性克制', 'counter'],
    pinyinHints: ['kz', 'kzds', 'kezhi', 'dashou', 'xiangke', 'taijing'],
  },
  {
    id: 'battle-boss',
    label: 'Boss 攻坚',
    shortLabel: 'Boss 攻坚',
    to: '/battle?tab=boss',
    description: '全世代馆主、冠军与 7 星太晶坑针对阵容速查',
    icon: 'trophy',
    matchPath: '/battle',
    matchQuery: { key: 'tab', value: 'boss' },
    keywords: ['boss', '馆主', '道馆', '天王', '冠军', '太晶坑', '7星', '攻坚'],
    pinyinHints: ['boss', 'bo', 'gj', 'gongjian', 'guanzhu', 'tianwang', 'taijingkeng'],
  },
  {
    id: 'battle-coverage',
    label: '打击面',
    shortLabel: '打击面',
    to: '/battle?tab=coverage',
    description: '检测招式组合盲点与 18 属性打击面覆盖率',
    icon: 'crosshair',
    matchPath: '/battle',
    matchQuery: { key: 'tab', value: 'coverage' },
    keywords: ['打击面', '盲点', '体检', '覆盖率', 'coverage'],
    pinyinHints: ['djm', 'djmtj', 'dajimian', 'mangdian', 'tijian'],
  },
  {
    id: 'battle-team',
    label: '冠军配队',
    shortLabel: '冠军配队',
    to: '/battle?tab=team',
    description: '6 人联防组队、模板套用与 Showdown 双向导入导出',
    icon: 'crown',
    matchPath: '/battle',
    matchQuery: { key: 'tab', value: 'team' },
    keywords: ['配队', '冠军配队', '组队', '联防', 'showdown', '队伍', 'team'],
    pinyinHints: ['pd', 'gjpd', 'zd', 'peidui', 'guanjunpeidui', 'zudui', 'showdown'],
  },
] as const

export const NAV_ENTRIES: readonly NavEntry[] = [
  // 1. 百科词典（8 项）
  {
    id: 'home',
    group: 'encyclopedia',
    title: '全国图鉴',
    shortLabel: '全国图鉴',
    description: '1–9 世代 1,025 只宝可梦与全形态档案',
    icon: 'book-open',
    to: '/',
    keywords: ['首页', '图鉴', '全国图鉴', '大厅', '列表', 'pokedex', 'home'],
    pinyinHints: ['sy', 'tj', 'qgtj', 'shouye', 'tujian', 'quanguotujian'],
  },
  {
    id: 'moves',
    group: 'encyclopedia',
    title: '招式百科',
    shortLabel: '招式百科',
    description: '935 个全世代招式、别名与联动特性检索',
    icon: 'swords',
    to: '/moves',
    matchPrefixes: ['/moves'],
    matchQuery: { key: 'tab', value: 'combo', excludeWhenPresent: true },
    keywords: ['招式', '技能', '招式百科', '技能表', 'moves'],
    pinyinHints: ['zs', 'zsbk', 'jn', 'zhaoshi', 'zhaoshibaike', 'jineng'],
  },
  {
    id: 'abilities',
    group: 'encyclopedia',
    title: '特性百科',
    shortLabel: '特性百科',
    description: '全世代特性筛选、代表持有者与历代变更',
    icon: 'sparkles',
    to: '/abilities',
    badge: '318 项',
    inLauncherRoutes: true,
    matchPrefixes: ['/abilities'],
    keywords: ['特性', '特性百科', '特性总览', '特性目录', 'abilities', 'ability'],
    pinyinHints: ['tx', 'txbk', 'txzl', 'texing', 'texingbaike'],
  },
  {
    id: 'wiki',
    group: 'encyclopedia',
    title: '知识百科',
    shortLabel: '知识百科',
    description: '44 条核心机制速查：梦特、优先度、STAB、能力等级与培育遗传',
    icon: 'book-marked',
    to: '/wiki',
    badge: '44 词条',
    inLauncherRoutes: true,
    matchPrefixes: ['/wiki'],
    keywords: [
      '百科',
      '知识百科',
      '机制',
      '术语',
      '梦特',
      '隐藏特性',
      '优先度',
      'stab',
      '属性一致加成',
      '能力变化',
      '控速',
      '场地',
      '钉子',
      'wiki',
      'glossary',
    ],
    pinyinHints: [
      'bk',
      'zsbk',
      'jz',
      'sy',
      'mt',
      'yxd',
      'stab',
      'baike',
      'zhishibaike',
      'jizhi',
      'shuyu',
    ],
  },
  {
    id: 'items',
    group: 'encyclopedia',
    title: '道具与招式机',
    shortLabel: '道具百科',
    description: '771 道具树果、核心护符与 1,329 条全世代招式机',
    icon: 'backpack',
    to: '/items',
    badge: '771 道具',
    inLauncherRoutes: true,
    matchPrefixes: ['/items'],
    keywords: [
      '道具',
      '物品',
      '道具百科',
      '重要物品',
      '护符',
      '闪耀护符',
      '形态转换',
      '树果',
      '精灵球',
      '招式机',
      '招式学习器',
      '技能机',
      '秘传机',
      'tm',
      'tr',
      'hm',
      'items',
      'berry',
    ],
    pinyinHints: [
      'dj',
      'djbk',
      'wp',
      'sg',
      'zsj',
      'tm',
      'daoju',
      'daojubaike',
      'shuguo',
      'zhaoshiji',
    ],
  },
  {
    id: 'maps',
    group: 'encyclopedia',
    title: '地区地图',
    shortLabel: '地区地图',
    description: '1–9 世代城镇地图脉冲定位、漫步探索与野生/道具反查',
    icon: 'compass',
    to: '/maps',
    badge: '14 地区',
    inLauncherRoutes: true,
    matchPrefixes: ['/maps'],
    keywords: [
      '地图',
      '地区地图',
      '世界地图',
      '城镇地图',
      '地点',
      '地点图鉴',
      '道路',
      '城镇',
      '野外',
      'map',
      'town map',
      'atlas',
    ],
    pinyinHints: ['dt', 'dqdt', 'sjdt', 'czdt', 'dd', 'ddtj', 'ditu', 'diqutu', 'didian', 'daolu'],
  },
  {
    id: 'evolutions',
    group: 'encyclopedia',
    title: '特殊进化总览',
    shortLabel: '特殊进化',
    description: '13 类特殊进化反查、进化道具与免通讯方案',
    icon: 'git-branch',
    to: '/evolutions',
    badge: '206 特殊',
    inLauncherRoutes: true,
    matchPrefixes: ['/evolutions'],
    keywords: [
      '进化',
      '特殊进化',
      '进化条件',
      '通讯进化',
      '通信进化',
      '进化石',
      '亲密度',
      '联系绳',
      '单机进化',
      'evolutions',
      'evo',
    ],
    pinyinHints: [
      'jh',
      'tsjh',
      'jhtj',
      'txjh',
      'jhs',
      'jinhua',
      'teshujinhua',
      'tongxunjinhua',
    ],
  },
  {
    id: 'nature-matrix',
    group: 'encyclopedia',
    title: '性格与薄荷矩阵',
    shortLabel: '性格薄荷',
    description: '25 性格 5×5 反查、21 薄荷与混乱树果避坑',
    icon: 'grid-3x3',
    actionId: 'open-nature-matrix',
    badge: '5×5',
    keywords: ['性格', '薄荷', '性格表', '矩阵', '口味', '混乱果', 'nature', 'mint'],
    pinyinHints: ['xg', 'bh', 'bohe', 'xgb', 'xgbh', 'xgybhjz', 'xingge', 'juzhen', 'kouwei'],
  },

  // 2. 对战与培育工坊（5 项）
  {
    id: 'battle',
    group: 'workshop',
    title: '对战工坊',
    shortLabel: '对战工坊',
    description: '克制打手、Boss 攻坚、打击面体检与冠军配队',
    icon: 'shield',
    to: '/battle',
    matchPrefixes: ['/battle'],
    subLinks: BATTLE_SUB_LINKS,
    keywords: ['对战', '对战工坊', '工坊', 'battle'],
    pinyinHints: ['dz', 'dzgf', 'duizhan', 'duizhangongfang'],
  },
  {
    id: 'moves-combo',
    group: 'workshop',
    title: '多招式反查',
    shortLabel: '多招式反查',
    description: '多技能组合交集筛选、抓宠预设与蛋亲本',
    icon: 'layers',
    to: '/moves?tab=combo',
    dynamicBadge: 'draftMoveCount',
    matchPrefixes: ['/moves'],
    matchQuery: { key: 'tab', value: 'combo' },
    keywords: ['多招式反查', '招式反查', '反查', '组合', '蛋亲本', '遗传', '抓宠工具人', 'combo'],
    pinyinHints: ['zsfc', 'dzsfc', 'fc', 'dqb', 'fancha', 'zhaoshifancha', 'duozhaoshifancha'],
  },
  {
    id: 'breeding',
    group: 'workshop',
    title: '培育与 EV/IV',
    shortLabel: '培育与 EV/IV',
    description: '努力值刷点预算、个体值逆推、孵蛋步数与遗传',
    icon: 'egg',
    to: '/breeding',
    badge: 'EV / IV',
    inLauncherRoutes: true,
    matchPrefixes: ['/breeding'],
    keywords: [
      '培育',
      '孵蛋',
      '生蛋',
      '努力值',
      '基础点数',
      '个体值',
      '个体值逆推',
      '洗点',
      '红线',
      'ev',
      'iv',
      'breeding',
    ],
    pinyinHints: [
      'py',
      'fd',
      'sd',
      'nlz',
      'gtz',
      'ev',
      'iv',
      'peiyu',
      'fudan',
      'nulizhi',
      'getizhi',
    ],
  },
  {
    id: 'compare',
    group: 'workshop',
    title: '双精灵对比',
    shortLabel: '对比',
    description: '两只精灵跨形态种族值、抗性与特性并排对照',
    icon: 'git-compare',
    to: '/compare',
    dynamicBadge: 'compareCount',
    inLauncherRoutes: true,
    matchPrefixes: ['/compare'],
    keywords: ['对比', '双精灵对比', '比较', 'pk', 'compare', 'vs'],
    pinyinHints: ['db', 'sjldb', 'bj', 'duibi', 'bijiao'],
  },
  {
    id: 'catch',
    group: 'workshop',
    title: '捕获率模拟器',
    shortLabel: '捕获率',
    description: '全世代精准公式与 23 种精灵球最优耗球排行',
    icon: 'target',
    to: '/catch',
    badge: '23 球',
    inLauncherRoutes: true,
    matchPrefixes: ['/catch'],
    keywords: ['捕获', '捕获率', '捕获率模拟器', '抓宠', '精灵球', '球种', '捕捉', 'catch'],
    pinyinHints: ['bh', 'bhl', 'bhlmnq', 'zc', 'buhuo', 'buhuolv', 'zhuachong', 'jinglingqiu'],
  },

  // 3. 收集与趣味（3 项）
  {
    id: 'collection',
    group: 'collection',
    title: '地区图鉴与盒位',
    shortLabel: '地区图鉴',
    description: '24 份官方地区图鉴、版本限定换宠与活体盒位',
    icon: 'map',
    to: '/collection',
    badge: '24 地区',
    inLauncherRoutes: true,
    matchPrefixes: ['/collection'],
    keywords: [
      '地区图鉴',
      '版本限定',
      '双版本限定',
      '换宠',
      '换宠清单',
      '活体图鉴',
      '活体盒位',
      '盒位',
      '盒子',
      '闪光',
      '异色',
      '收集中心',
      'collection',
      'box',
      'shiny',
    ],
    pinyinHints: [
      'dqtj',
      'bbxd',
      'hc',
      'hthw',
      'httj',
      'hz',
      'sg',
      'ys',
      'diqutujian',
      'banbenxianding',
      'huanchong',
      'huotihewei',
      'hezi',
      'shanguang',
    ],
  },
  {
    id: 'quiz',
    group: 'collection',
    title: '「我是谁？」猜谜',
    shortLabel: '我是谁？',
    description: '剪影辨宠、听声辨宠与图鉴冷知识三合一挑战',
    icon: 'gamepad',
    to: '/quiz',
    inLauncherRoutes: true,
    matchPrefixes: ['/quiz'],
    keywords: ['猜谜', '我是谁', '小游戏', '剪影', '听声', '冷知识', 'quiz'],
    pinyinHints: ['cm', 'wss', 'xyx', 'caimi', 'woshishui', 'xiaoyouxi', 'jianying'],
  },
  {
    id: 'backup-restore',
    group: 'collection',
    title: '全站存档备份与恢复',
    shortLabel: '存档备份',
    description: '图鉴异色进度、游玩版本、24 支队伍与战绩导出',
    icon: 'archive-restore',
    actionId: 'open-backup-restore',
    keywords: ['备份', '存档', '恢复', '导出', '导入', 'json', '迁移', 'backup', 'restore'],
    pinyinHints: ['bf', 'cd', 'cdbf', 'hf', 'beifen', 'cundang', 'huifu', 'daochu', 'daoru'],
  },
] as const

export interface NavCommandEntry {
  id: string
  label: string
  description: string
  groupLabel: string
  icon: NavIconKey
  to?: string
  actionId?: NavActionId
  keywords: readonly string[]
  pinyinHints: readonly string[]
}

/** 高频子板块快捷直达命令（支持搜索「招式机 / 个体值 / 努力值 / 活体盒位 / 版本限定 / 通讯进化」一步到达对应子视图） */
const EXTRA_SUB_COMMANDS: readonly NavCommandEntry[] = [
  {
    id: 'wiki-hidden-ability',
    label: '知识百科 · 隐藏特性',
    description: '梦特判定、获取途径与特性膏药切换机制速查',
    groupLabel: '百科词典直达',
    icon: 'book-marked',
    to: '/wiki/hidden-ability',
    keywords: ['隐藏特性', '梦特', '梦世界特性', '特性膏药', 'hidden ability', 'ha'],
    pinyinHints: ['yctx', 'mt', 'msjtx', 'txgy', 'yincangtexing', 'mengte'],
  },
  {
    id: 'wiki-priority',
    label: '知识百科 · 优先度',
    description: '从 +5 到 -7 的先制/后手阶梯与挡先制规则',
    groupLabel: '百科词典直达',
    icon: 'book-marked',
    to: '/wiki/priority',
    keywords: ['优先度', '先制', '先制招式', '后手', '精神场地', '挡先制', 'priority'],
    pinyinHints: ['yxd', 'xz', 'xzzs', 'hs', 'youxiandu', 'xianzhi'],
  },
  {
    id: 'wiki-stab',
    label: '知识百科 · 属性一致加成 (STAB)',
    description: '1.5× 本系加成、适应力与太晶一致 2.0× 倍率规则',
    groupLabel: '百科词典直达',
    icon: 'book-marked',
    to: '/wiki/stab',
    keywords: ['属性一致加成', '本系加成', '本系', 'stab', '适应力', '太晶一致'],
    pinyinHints: ['sxyzjc', 'bxjc', 'bx', 'stab', 'shuxingyizhi', 'benxi'],
  },
  {
    id: 'items-tm',
    label: '道具与招式机 · 招式机总库',
    description: '全世代 1,329 条 TM / TR / HM 编号、对应招式与获取地点',
    groupLabel: '百科词典直达',
    icon: 'disc',
    to: '/items?tab=tm',
    keywords: ['招式机', '招式学习器', '技能机', '秘传机', '招式记录', 'tm', 'tr', 'hm'],
    pinyinHints: ['zsj', 'tm', 'tr', 'hm', 'zsxxq', 'jnj', 'zhaoshiji'],
  },
  {
    id: 'items-berry',
    label: '道具与招式机 · 树果大全',
    description: '73 种树果口味、自然之恩属性与半血混乱性格避坑',
    groupLabel: '百科词典直达',
    icon: 'backpack',
    to: '/items?tab=items&cat=berry',
    keywords: ['树果', '果子', '半血果', '降努力值果', '混乱果', 'berry'],
    pinyinHints: ['sg', 'shuguo', 'guozi', 'banxueguo'],
  },
  {
    id: 'evolutions-single-player',
    label: '特殊进化 · 单机免通讯替代',
    description: '联系绳、阿尔宙斯直用道具与美纳斯美丽度免联机进化汇总',
    groupLabel: '百科词典直达',
    icon: 'git-branch',
    to: '/evolutions?singlePlayer=1',
    keywords: ['通讯进化', '通信进化', '联机进化', '单机进化', '联系绳', '免通讯'],
    pinyinHints: ['txjh', 'ljjh', 'djjh', 'lxs', 'tongxunjinhua', 'danji'],
  },
  {
    id: 'breeding-ev',
    label: '培育工坊 · 刷努力值（EV）地点',
    description: '按 6 维精准筛选纯产出刷点与各版本代表出没地',
    groupLabel: '培育工坊直达',
    icon: 'egg',
    to: '/breeding?tab=ev',
    keywords: ['努力值', '刷努力值', '努力值刷点', '基础点数', 'ev', 'ev刷点'],
    pinyinHints: ['nlz', 'snlz', 'ev', 'jcds', 'nulizhi', 'shuadian'],
  },
  {
    id: 'breeding-plan',
    label: '培育工坊 · 努力值预算与洗点',
    description: '营养饮料+羽毛省钱配比、力量护具+宝可病毒战次与树果洗点',
    groupLabel: '培育工坊直达',
    icon: 'calculator',
    to: '/breeding?tab=plan',
    keywords: ['洗点', '洗努力值', '营养饮料', '羽毛', '力量护具', '宝可病毒', '努力值预算'],
    pinyinHints: ['xd', 'xnlz', 'yyyl', 'llhj', 'xidian', 'nulizhiyusuan'],
  },
  {
    id: 'breeding-iv',
    label: '培育工坊 · 个体值（IV）逆推',
    description: '输入等级、性格、努力值与实数面板，秒算六维个体值区间',
    groupLabel: '培育工坊直达',
    icon: 'calculator',
    to: '/breeding?tab=iv',
    keywords: ['个体值', '个体值逆推', '逆推', 'iv', 'iv计算器', '31v', '6v', '王冠'],
    pinyinHints: ['gtz', 'gtznt', 'iv', 'nt', 'getizhi', 'nitui'],
  },
  {
    id: 'breeding-hatch',
    label: '培育工坊 · 孵蛋步数与遗传速查',
    description: 'Gen 2–9 孵化周期步数、火焰之躯提速与红线/不变之石遗传规则',
    groupLabel: '培育工坊直达',
    icon: 'egg',
    to: '/breeding?tab=hatch',
    keywords: ['孵蛋', '生蛋', '孵化步数', '火焰之躯', '红线', '不变之石', '遗传规则'],
    pinyinHints: ['fd', 'sd', 'fhbs', 'hyzq', 'hx', 'fudan', 'shengdan'],
  },
  {
    id: 'collection-exclusives',
    label: '收集中心 · 双版本限定与换宠清单',
    description: '20 组双版本及 DLC 限定对照与一键复制发群换宠清单',
    groupLabel: '收集中心直达',
    icon: 'map',
    to: '/collection?tab=exclusives',
    keywords: ['版本限定', '双版本限定', '限定宝可梦', '换宠', '换宠清单', '朱紫限定', '剑盾限定'],
    pinyinHints: ['bbxd', 'sbbxd', 'hc', 'hcqd', 'banbenxianding', 'huanchong'],
  },
  {
    id: 'collection-boxes',
    label: '收集中心 · 活体图鉴盒位与闪光',
    description: '30 格 6×5 盒位规划（Box 1–35）、常规与异色闪光视图一键打卡',
    groupLabel: '收集中心直达',
    icon: 'box',
    to: '/collection?tab=boxes',
    keywords: ['活体图鉴', '活体盒位', '盒位', '盒子', '箱子', '闪光', '异色', '刷闪', 'box', 'shiny'],
    pinyinHints: ['ht', 'httj', 'hthw', 'hw', 'hz', 'sg', 'ys', 'huoti', 'hewei', 'hezi', 'shanguang', 'yise'],
  },
] as const

/** 命令搜索全量注册表（16 主入口 + 4 对战子模块 + 12 百科/培育/收集子直达 + 离线图包、缓存与外观管理） */
export const NAV_COMMAND_ITEMS: readonly NavCommandEntry[] = [
  ...NAV_ENTRIES.map((entry) => {
    const groupMeta = NAV_GROUPS.find((g) => g.id === entry.group)
    return {
      id: entry.id,
      label: entry.title,
      description: entry.description,
      groupLabel: groupMeta?.title ?? '功能直达',
      icon: entry.icon,
      to: entry.to,
      actionId: entry.actionId,
      keywords: [entry.title, entry.shortLabel, ...entry.keywords],
      pinyinHints: entry.pinyinHints,
    }
  }),
  ...BATTLE_SUB_LINKS.map((sub) => ({
    id: sub.id,
    label: `对战工坊 · ${sub.label}`,
    description: sub.description,
    groupLabel: '对战工坊直达',
    icon: sub.icon,
    to: sub.to,
    keywords: [sub.label, sub.shortLabel, ...sub.keywords],
    pinyinHints: sub.pinyinHints,
  })),
  ...EXTRA_SUB_COMMANDS,
  {
    id: 'media-cache',
    label: '离线图包与缓存管理',
    description: '导入全世代 .zip 离线图片包或清理在线按需缓存',
    groupLabel: '系统与存储',
    icon: 'database',
    actionId: 'open-media-cache',
    keywords: ['离线图包', '图片包', '图包', '缓存', '清理缓存', 'zip', 'cache', 'media'],
    pinyinHints: ['tb', 'lxtb', 'hc', 'huancun', 'tubao', 'lixiantubao'],
  },
  {
    id: 'skin-gallery',
    label: '外观与皮肤工坊',
    description: '切换初代赤瓷、黑曜夜航、纪念白瓷、洗翠古卷、星晶第零与豪华鎏金皮肤',
    groupLabel: '系统与存储',
    icon: 'palette',
    actionId: 'open-skin-gallery',
    keywords: [
      '皮肤',
      '主题',
      '外观',
      '换肤',
      '皮肤工坊',
      '初代赤瓷',
      '黑曜夜航',
      '纪念白瓷',
      '洗翠古卷',
      '星晶第零',
      '豪华鎏金',
      '太晶',
      'skin',
      'theme',
    ],
    pinyinHints: [
      'pf',
      'zt',
      'wg',
      'hf',
      'pfgf',
      'chudai',
      'heiyao',
      'jinian',
      'xicui',
      'xingjing',
      'haohua',
      'taijing',
    ],
  },
] as const

export interface ResolvedRouteLocation {
  id: string
  title: string
  shortLabel: string
  subtitleText: string | null
  isHome: boolean
  /** 当前是否处于由「探索」宫格收纳的独立子页面 */
  isLauncherPage: boolean
}

const BATTLE_TAB_TITLES: Record<string, string> = {
  counter: '对战工坊 · 克制打手',
  boss: '对战工坊 · Boss 攻坚',
  coverage: '对战工坊 · 打击面体检',
  team: '对战工坊 · 冠军配队',
}

const BREEDING_TAB_META: Record<string, { title: string; shortLabel: string }> = {
  ev: { title: '培育工坊 · 刷努力值地点', shortLabel: '培育与 EV/IV' },
  plan: { title: '培育工坊 · 努力值预算与洗点', shortLabel: '努力值预算' },
  iv: { title: '培育工坊 · 个体值逆推', shortLabel: '个体值逆推' },
  hatch: { title: '培育工坊 · 孵蛋与遗传速查', shortLabel: '孵蛋与遗传' },
}

const COLLECTION_TAB_META: Record<string, { title: string; shortLabel: string }> = {
  dex: { title: '地区图鉴与盒位', shortLabel: '地区图鉴' },
  exclusives: { title: '双版本限定与换宠', shortLabel: '版本限定' },
  boxes: { title: '活体图鉴盒位', shortLabel: '活体图鉴盒位' },
}

/**
 * 按当前 pathname（含子路由如 /quiz/*、/pokemon/:id）与 search 解析当前模块信息，
 * 供顶栏动态副标题和「探索」按钮激活态复用。
 */
export function resolveRouteLocation(
  pathname: string,
  search = '',
): ResolvedRouteLocation {
  const cleanPath = pathname.replace(/\/+$/, '') || '/'
  const params = new URLSearchParams(search)

  if (cleanPath === '/') {
    return {
      id: 'home',
      title: '宝可梦全国图鉴',
      shortLabel: '全国图鉴',
      subtitleText: null,
      isHome: true,
      isLauncherPage: false,
    }
  }

  if (cleanPath.startsWith('/pokemon/')) {
    return {
      id: 'pokemon-detail',
      title: '宝可梦详细档案',
      shortLabel: '精灵档案',
      subtitleText: '当前 · 宝可梦详细档案',
      isHome: false,
      isLauncherPage: false,
    }
  }

  if (cleanPath === '/battle' || cleanPath.startsWith('/battle/')) {
    const tab = (params.get('tab') ?? '').trim()
    const title = BATTLE_TAB_TITLES[tab] ?? '对战工坊'
    return {
      id: 'battle',
      title,
      shortLabel: '对战工坊',
      subtitleText: `当前 · ${title}`,
      isHome: false,
      isLauncherPage: false,
    }
  }

  if (cleanPath === '/moves' || cleanPath.startsWith('/moves/')) {
    const isCombo = params.get('tab') === 'combo'
    const title = isCombo ? '多招式反查' : '招式百科'
    return {
      id: isCombo ? 'moves-combo' : 'moves',
      title,
      shortLabel: title,
      subtitleText: `当前 · ${title}`,
      isHome: false,
      isLauncherPage: false,
    }
  }

  if (cleanPath === '/abilities' || cleanPath.startsWith('/abilities/')) {
    return {
      id: 'abilities',
      title: '特性百科',
      shortLabel: '特性百科',
      subtitleText: '当前 · 特性百科',
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/items' || cleanPath.startsWith('/items/')) {
    const isTm = params.get('tab') === 'tm'
    const title = isTm ? '招式机总库' : '道具与招式机'
    const shortLabel = isTm ? '招式机总库' : '道具百科'
    return {
      id: isTm ? 'items-tm' : 'items',
      title,
      shortLabel,
      subtitleText: `当前 · ${title}`,
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/maps' || cleanPath.startsWith('/maps/')) {
    return {
      id: 'maps',
      title: '地区地图',
      shortLabel: '地区地图',
      subtitleText: '当前 · 地区地图',
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/wiki' || cleanPath.startsWith('/wiki/')) {
    return {
      id: 'wiki',
      title: '知识百科',
      shortLabel: '知识百科',
      subtitleText: '当前 · 知识百科',
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/evolutions' || cleanPath.startsWith('/evolutions/')) {
    return {
      id: 'evolutions',
      title: '特殊进化总览',
      shortLabel: '特殊进化',
      subtitleText: '当前 · 特殊进化总览',
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/breeding' || cleanPath.startsWith('/breeding/')) {
    const tab = (params.get('tab') ?? '').trim()
    const meta = BREEDING_TAB_META[tab] ?? {
      title: '培育与 EV/IV 工坊',
      shortLabel: '培育与 EV/IV',
    }
    return {
      id: tab && BREEDING_TAB_META[tab] ? `breeding-${tab}` : 'breeding',
      title: meta.title,
      shortLabel: meta.shortLabel,
      subtitleText: `当前 · ${meta.title}`,
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/collection' || cleanPath.startsWith('/collection/')) {
    const tab = (params.get('tab') ?? '').trim()
    const meta = COLLECTION_TAB_META[tab] ?? COLLECTION_TAB_META.dex
    return {
      id: tab && COLLECTION_TAB_META[tab] ? `collection-${tab}` : 'collection',
      title: meta.title,
      shortLabel: meta.shortLabel,
      subtitleText: `当前 · ${meta.title}`,
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/catch' || cleanPath.startsWith('/catch/')) {
    return {
      id: 'catch',
      title: '捕获率模拟器',
      shortLabel: '捕获率',
      subtitleText: '当前 · 捕获率模拟器',
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/compare' || cleanPath.startsWith('/compare/')) {
    return {
      id: 'compare',
      title: '双精灵对比',
      shortLabel: '对比',
      subtitleText: '当前 · 双精灵对比',
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/quiz' || cleanPath.startsWith('/quiz/')) {
    return {
      id: 'quiz',
      title: '「我是谁？」猜谜',
      shortLabel: '我是谁？',
      subtitleText: '当前 · 「我是谁？」猜谜',
      isHome: false,
      isLauncherPage: true,
    }
  }

  if (cleanPath === '/tools' || cleanPath.startsWith('/tools/')) {
    return {
      id: 'tools',
      title: '全部工具与百科',
      shortLabel: '工具',
      subtitleText: '当前 · 全部工具与百科',
      isHome: false,
      isLauncherPage: false,
    }
  }

  if (cleanPath === '/settings' || cleanPath.startsWith('/settings/')) {
    return {
      id: 'settings',
      title: '应用设置与离线资源',
      shortLabel: '设置',
      subtitleText: '当前 · 设置',
      isHome: false,
      isLauncherPage: false,
    }
  }

  return {
    id: 'unknown',
    title: '宝可梦全国图鉴',
    shortLabel: '全国图鉴',
    subtitleText: null,
    isHome: false,
    isLauncherPage: false,
  }
}

/** 判断某宫格主入口在当前路由下是否处于激活态 */
export function isNavEntryActive(
  entry: NavEntry,
  pathname: string,
  search = '',
): boolean {
  if (!entry.to) return false
  const cleanPath = pathname.replace(/\/+$/, '') || '/'

  if (entry.to === '/') {
    return cleanPath === '/'
  }

  const basePath = entry.to.split('?')[0].replace(/\/+$/, '') || '/'
  const prefixes = entry.matchPrefixes ?? [basePath]
  const pathMatched = prefixes.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  )
  if (!pathMatched) return false

  if (entry.matchQuery) {
    const params = new URLSearchParams(search)
    const val = params.get(entry.matchQuery.key)
    if (entry.matchQuery.excludeWhenPresent) {
      return val !== entry.matchQuery.value
    }
    return val === entry.matchQuery.value
  }

  return true
}

/** 判断微胶囊子入口（如对战工坊 4 个 Tab）是否处于激活态 */
export function isSubLinkActive(
  subLink: NavSubLink,
  pathname: string,
  search = '',
): boolean {
  const cleanPath = pathname.replace(/\/+$/, '') || '/'
  if (cleanPath !== subLink.matchPath && !cleanPath.startsWith(`${subLink.matchPath}/`)) {
    return false
  }
  if (!subLink.matchQuery) return true
  const params = new URLSearchParams(search)
  const val = params.get(subLink.matchQuery.key)
  if (!val && subLink.matchQuery.defaultWhenMissing) return true
  return val === subLink.matchQuery.value
}

export interface NavCommandMatch {
  entry: NavCommandEntry
  score: number
}

/**
 * 检索全站功能直达命令（支持中文、繁简归一化、英文别名、拼音首字母与全拼）。
 * 空查询时返回精选核心入口列表。
 */
export function searchNavCommands(rawQuery: string, limit = 8): NavCommandMatch[] {
  const trimmed = rawQuery.trim()
  if (!trimmed) {
    return NAV_COMMAND_ITEMS.slice(0, limit).map((entry, idx) => ({
      entry,
      score: 50 - idx,
    }))
  }

  const qLower = trimmed.toLowerCase()
  const qCompact = qLower.replace(/[\s\-_./]+/g, '')
  const qNorm = normalizeZhKey(trimmed)
  const isAsciiQuery = /^[a-z0-9]+$/.test(qCompact) && /[a-z]/.test(qCompact)

  const hits: NavCommandMatch[] = []

  for (const entry of NAV_COMMAND_ITEMS) {
    let best = 0
    const labelNorm = normalizeZhKey(entry.label)
    const labelLower = entry.label.toLowerCase()

    // 1. 标题直接匹配
    if (labelNorm === qNorm || labelLower === qLower) {
      best = Math.max(best, 120)
    } else if (
      (qNorm && labelNorm.startsWith(qNorm)) ||
      labelLower.startsWith(qLower)
    ) {
      best = Math.max(best, 108)
    } else if (
      (qNorm && labelNorm.includes(qNorm)) ||
      labelLower.includes(qLower)
    ) {
      best = Math.max(best, 94)
    }

    // 2. 关键词匹配
    for (const kw of entry.keywords) {
      const kwNorm = normalizeZhKey(kw)
      const kwLower = kw.toLowerCase()
      if (kwNorm === qNorm || kwLower === qLower) {
        best = Math.max(best, 114)
      } else if (
        (qNorm && kwNorm.startsWith(qNorm)) ||
        kwLower.startsWith(qLower)
      ) {
        best = Math.max(best, 100)
      } else if (
        (qNorm && kwNorm.includes(qNorm)) ||
        kwLower.includes(qLower)
      ) {
        best = Math.max(best, 84)
      }
    }

    // 3. 拼音匹配（双引擎：显式拼音缩写提示 + 离线拼音引擎）
    if (isAsciiQuery) {
      for (const hint of entry.pinyinHints) {
        if (hint === qCompact) {
          best = Math.max(best, 112)
        } else if (qCompact.length >= 2 && hint.startsWith(qCompact)) {
          best = Math.max(best, 92)
        } else if (qCompact.length >= 3 && hint.includes(qCompact)) {
          best = Math.max(best, 70)
        }
      }

      const labelPy = matchPinyinScore(qCompact, entry.label)
      if (labelPy >= 40) {
        best = Math.max(best, labelPy)
      }

      for (const kw of entry.keywords) {
        const kwPy = matchPinyinScore(qCompact, kw)
        if (kwPy >= 40) {
          best = Math.max(best, kwPy)
        }
      }
    }

    // 4. 简介兜底（仅长度 >= 2 且中文/非单字母）
    if (best === 0 && trimmed.length >= 2) {
      const descNorm = normalizeZhKey(entry.description)
      if (qNorm && descNorm.includes(qNorm)) {
        best = 60
      }
    }

    if (best > 0) {
      hits.push({ entry, score: best })
    }
  }

  hits.sort((a, b) => b.score - a.score)
  return hits.slice(0, limit)
}
