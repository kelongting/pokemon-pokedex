import type { PokemonFormEntry } from '@/lib/pokemonSearch'
import type { PokemonTypeZh } from '@/types/pokemon'

export type ScanEncounterTier =
  | 'shiny-easter'
  | 'mythical'
  | 'legendary'
  | 'ultra-beast'
  | 'paradox'
  | 'special-form'
  | 'first-seen'
  | 're-encounter'
  | 'already-caught'

export type ScanToastTone = 'warning' | 'success' | 'info'

export interface ScanEncounterOptions {
  wasSeen: boolean
  wasCaught: boolean
  /** 仅用于测试或可控随机，默认使用 Math.random */
  random?: () => number
  /** 可显式控制是否触发闪光彩蛋（省略时按概率判定） */
  forceShinyEasterEgg?: boolean
}

export interface ScanEncounterResult {
  tier: ScanEncounterTier
  tone: ScanToastTone
  title: string
  description: string
  duration: number
  isShinyEasterEgg: boolean
  canQuickCatch: boolean
  catchActionLabel: string
}

export interface ScanCatchFeedback {
  title: string
  description: string
}

/** 随机扫描命中时自动播放叫声的轻柔音量（低于常规自动播放 0.22 与手动播放 0.32） */
export const SCAN_ENCOUNTER_CRY_VOLUME = 0.14

/** 小概率触发“闪光奇遇”文案彩蛋的几率（约 4%） */
export const SHINY_EASTER_EGG_CHANCE = 0.04

const RECENT_TEMPLATE_LIMIT = 6
const recentTemplateKeys: string[] = []

function pickNonRepeating<T>(
  pool: ReadonlyArray<{ key: string; value: T }>,
  rand: () => number,
): { key: string; value: T } {
  const candidates = pool.filter((item) => !recentTemplateKeys.includes(item.key))
  const source = candidates.length > 0 ? candidates : pool
  const index = Math.min(source.length - 1, Math.floor(rand() * source.length))
  const chosen = source[index]
  recentTemplateKeys.push(chosen.key)
  if (recentTemplateKeys.length > RECENT_TEMPLATE_LIMIT) {
    recentTemplateKeys.shift()
  }
  return chosen
}

export function resetScanEncounterHistory(): void {
  recentTemplateKeys.length = 0
}

const TYPE_SCENE_PHRASES: Record<PokemonTypeZh, readonly string[]> = {
  一般: ['前方的草丛轻轻晃动了一下', '路边忽然探出一道灵巧的身影'],
  火: ['空气骤然升温，火星在前方噼啪作响', '一阵滚烫的热浪从草丛边涌来'],
  水: ['水边忽然溅起一圈清脆的水花', '一阵带着水汽的微风拂过面颊'],
  电: ['滋啦一声细微电流划过空气', '图鉴屏幕被突如其来的静电闪了一下'],
  草: ['草丛沙沙作响，猛地钻出一道身影', '枝叶轻颤，飘来一阵清新的草木香'],
  冰: ['周围气温骤降，空气里浮起细碎冰晶', '一阵冷冽的寒风贴着地面掠过'],
  格斗: ['不远处传来干脆利落的破风声', '前方传来一阵充满斗志的脚步声'],
  毒: ['灌木丛里渗出一缕神秘的紫色薄雾', '空气中隐约飘来一丝奇特的气味'],
  地面: ['脚下传来一阵轻微的沙土震动', '沙尘扬起，一道身影从地面钻了出来'],
  飞行: ['头顶掠过一道迅捷的羽翼阴影', '半空中传来清亮的振翅声'],
  超能力: ['空气微微扭曲，似乎有股念力在注视你', '耳边闪过一阵奇妙的共鸣波纹'],
  虫: ['树干旁传来急促的振翅沙沙声', '草叶间敏捷地跃出一道小巧身影'],
  岩石: ['岩壁边滚落几颗碎石，动静就在眼前', '乱石堆里忽然传出沉稳的碰撞声'],
  幽灵: ['背后忽然一阵发凉，好像有谁在偷偷打量你', '阴影里浮现出一道捉摸不透的轮廓'],
  龙: ['远处回荡起一声低沉而震撼的龙吟', '空气中弥漫开一股令人屏息的强悍气息'],
  恶: ['暗处闪过一道狡黠锐利的视线', '风声一紧，一道神秘的身影悄然逼近'],
  钢: ['附近响起金属相击般的清脆回音', '冷冽反光一闪，一道坚硬身影现身眼前'],
  妖精: ['空气中飘落几粒淡淡星尘般的微光', '周围响起清脆梦幻的奇异回响'],
}

function pickTypeScene(types: readonly PokemonTypeZh[], rand: () => number): string {
  const primary = types[0] ?? '一般'
  const phrases = TYPE_SCENE_PHRASES[primary] ?? TYPE_SCENE_PHRASES['一般']
  const idx = Math.min(phrases.length - 1, Math.floor(rand() * phrases.length))
  return phrases[idx]
}

function formatSpeciesHint(entry: PokemonFormEntry): string {
  const parts: string[] = []
  if (entry.originRegion) parts.push(entry.originRegion)
  const category = entry.species.category?.trim()
  if (category) {
    parts.push(category.endsWith('宝可梦') ? category : `${category}宝可梦`)
  } else if (entry.types.length > 0) {
    parts.push(`${entry.types.join('/')}属性`)
  }
  return parts.join(' · ')
}

function getSpecialBadgeHint(tags: readonly string[]): string | null {
  if (tags.includes('最初的伙伴')) return '难得一见的初始伙伴'
  if (tags.includes('准传说')) return '潜力惊人的准传说物种'
  if (tags.includes('化石宝可梦')) return '宛如穿越远古的化石物种'
  return null
}

function resolveBaseTier(
  entry: PokemonFormEntry,
  wasSeen: boolean,
  wasCaught: boolean,
): Exclude<ScanEncounterTier, 'shiny-easter'> {
  const tags = entry.species.tags ?? []
  if (tags.includes('幻之宝可梦')) return 'mythical'
  if (tags.includes('传说的宝可梦')) return 'legendary'
  if (tags.includes('究极异兽')) return 'ultra-beast'
  if (tags.includes('悖谬宝可梦')) return 'paradox'
  if (
    entry.formKind === 'regional' ||
    entry.formKind === 'mega' ||
    entry.formKind === 'gmax' ||
    entry.formKind === 'primal'
  ) {
    return 'special-form'
  }
  if (wasCaught) return 'already-caught'
  if (wasSeen) return 're-encounter'
  return 'first-seen'
}

export function buildScanEncounter(
  entry: PokemonFormEntry,
  options: ScanEncounterOptions,
): ScanEncounterResult {
  const rand = options.random ?? Math.random
  const name = entry.displayName
  const scene = pickTypeScene(entry.types, rand)
  const speciesHint = formatSpeciesHint(entry)
  const specialNote = getSpecialBadgeHint(entry.species.tags ?? [])
  const canQuickCatch = !options.wasCaught

  const shinyTriggered =
    options.forceShinyEasterEgg ?? rand() < SHINY_EASTER_EGG_CHANCE

  if (shinyTriggered) {
    const chosen = pickNonRepeating(
      [
        {
          key: 'shiny-1',
          value: {
            title: `✨ 叮铃——星光一闪！发现闪耀气息的「${name}」！`,
            description: `${scene}！图鉴捕捉到极罕见的异色星芒波动（${speciesHint}），快切到异色看看它发光的样子${canQuickCatch ? '，趁现在丢出精灵球！' : '！'}`,
          },
        },
        {
          key: 'shiny-2',
          value: {
            title: `✨ 洛托？！刺眼的星光！是闪光奇遇「${name}」洛托！`,
            description: `连图鉴镜头都微微发亮了！${speciesHint}，这种千载难逢的好运可别错过${canQuickCatch ? '，准备收服吧！' : '，快去画廊欣赏异色吧！'}`,
          },
        },
      ],
      rand,
    )
    return {
      tier: 'shiny-easter',
      tone: 'warning',
      title: chosen.value.title,
      description: chosen.value.description,
      duration: 7200,
      isShinyEasterEgg: true,
      canQuickCatch,
      catchActionLabel: '扔球收服',
    }
  }

  const tier = resolveBaseTier(entry, options.wasSeen, options.wasCaught)

  if (tier === 'mythical') {
    const chosen = pickNonRepeating(
      [
        {
          key: 'mythical-1',
          value: {
            title: `时空波形异常！幻之宝可梦「${name}」现身了！`,
            description: `${speciesHint}——连图鉴都在微微震动，千载难逢的梦幻邂逅${canQuickCatch ? '，立刻准备精灵球！' : '（已收服）！'}`,
          },
        },
        {
          key: 'mythical-2',
          value: {
            title: `洛托？！不会吧！是幻之宝可梦「${name}」洛托！`,
            description: `${scene}，传闻中的神秘身影竟出现在眼前（${speciesHint}）${canQuickCatch ? '，别让它溜走！' : '，老朋友再次显灵啦！'}`,
          },
        },
      ],
      rand,
    )
    return {
      tier,
      tone: 'warning',
      title: chosen.value.title,
      description: chosen.value.description,
      duration: 6800,
      isShinyEasterEgg: false,
      canQuickCatch,
      catchActionLabel: '扔球收服',
    }
  }

  if (tier === 'legendary') {
    const chosen = pickNonRepeating(
      [
        {
          key: 'legendary-1',
          value: {
            title: `高能警报！传说的「${name}」正注视着你！`,
            description: `${scene}，空气中传来震撼威压（${speciesHint}）${canQuickCatch ? '，高级球和大师球准备好了吗？' : '，不愧是你收服过的传说伙伴！'}`,
          },
        },
        {
          key: 'legendary-2',
          value: {
            title: `磁场骤变！传说的宝可梦「${name}」降临！`,
            description: `图鉴数值飙升！${speciesHint}现身眼前${canQuickCatch ? '，这可是收服传说的绝佳时机！' : '，再次见证它的磅礴气场！'}`,
          },
        },
      ],
      rand,
    )
    return {
      tier,
      tone: 'warning',
      title: chosen.value.title,
      description: chosen.value.description,
      duration: 6800,
      isShinyEasterEgg: false,
      canQuickCatch,
      catchActionLabel: '扔球收服',
    }
  }

  if (tier === 'ultra-beast') {
    const chosen = pickNonRepeating(
      [
        {
          key: 'ub-1',
          value: {
            title: `究极之洞波动！未知异兽「${name}」闯入！`,
            description: `图鉴检测到异世界频段（${speciesHint}）${canQuickCatch ? '，准备好究极球迎接挑战了吗？' : '，幸好你的图鉴已收录它的档案！'}`,
          },
        },
        {
          key: 'ub-2',
          value: {
            title: `警告！高能异次元反应——「${name}」出现！`,
            description: `${scene}，无法按常理解析的究极异兽正在靠近${canQuickCatch ? '，要立刻尝试收服吗？' : '！'}`,
          },
        },
      ],
      rand,
    )
    return {
      tier,
      tone: 'warning',
      title: chosen.value.title,
      description: chosen.value.description,
      duration: 6800,
      isShinyEasterEgg: false,
      canQuickCatch,
      catchActionLabel: '扔球收服',
    }
  }

  if (tier === 'paradox') {
    const chosen = pickNonRepeating(
      [
        {
          key: 'paradox-1',
          value: {
            title: `时间频段错位！悖谬宝可梦「${name}」出现了！`,
            description: `${scene}，宛如来自未知纪元的神秘物种（${speciesHint}）${canQuickCatch ? '，抓紧机会投出精灵球！' : '！'}`,
          },
        },
        {
          key: 'paradox-2',
          value: {
            title: `洛托！书里写过的悖谬宝可梦「${name}」洛托！`,
            description: `雷达捕捉到异常时空特征（${speciesHint}）${canQuickCatch ? '，快趁它还没离开收服它！' : '，再次近距离观察它吧！'}`,
          },
        },
      ],
      rand,
    )
    return {
      tier,
      tone: 'warning',
      title: chosen.value.title,
      description: chosen.value.description,
      duration: 6800,
      isShinyEasterEgg: false,
      canQuickCatch,
      catchActionLabel: '扔球收服',
    }
  }

  if (tier === 'special-form') {
    const formTitle =
      entry.formKind === 'regional'
        ? `发现异域亚种！「${name}」在前方探头！`
        : entry.formKind === 'gmax'
          ? `极巨能量爆表！「${name}」的巨大身影现身！`
          : `超进化共鸣触发！「${name}」绽放耀眼光芒！`
    const formDesc =
      entry.formKind === 'regional'
        ? `${scene}，和常见模样大不相同（${speciesHint}）${canQuickCatch ? '，要顺手收服这只稀有地区形态吗？' : '！'}`
        : `${scene}，图鉴记录下罕见的特殊形态波动（${speciesHint}）${canQuickCatch ? '，要不要顺手将它收入图鉴？' : '！'}`
    return {
      tier,
      tone: 'warning',
      title: formTitle,
      description: formDesc,
      duration: 6600,
      isShinyEasterEgg: false,
      canQuickCatch,
      catchActionLabel: '扔球收服',
    }
  }

  if (tier === 'first-seen') {
    const extra = specialNote ? `，${specialNote}` : ''
    const chosen = pickNonRepeating(
      [
        {
          key: 'first-1',
          value: {
            title: `嘀！未登录的宝可梦「${name}」出现了！`,
            description: `${scene}！${speciesHint}${extra}，新图鉴条目已点亮，要现在扔出精灵球吗？`,
          },
        },
        {
          key: 'first-2',
          value: {
            title: `等等，前方冒出来的那是——「${name}」？！`,
            description: `${scene}！这还是头一回见到它（${speciesHint}${extra}），机会就在眼前！`,
          },
        },
        {
          key: 'first-3',
          value: {
            title: `新图鉴条目点亮！野生「${name}」现身！`,
            description: `${scene}，${speciesHint}${extra}，看起来正警惕地打量着你，准备扔球了吗？`,
          },
        },
        {
          key: 'first-4',
          value: {
            title: `雷达捕捉到未知生命体！「${name}」正在靠近！`,
            description: `${scene}！初次解析完成（${speciesHint}${extra}），趁它还没跑掉快收服吧！`,
          },
        },
        {
          key: 'first-5',
          value: {
            title: `咔嚓！图鉴首次拍到野生的「${name}」！`,
            description: `${scene}！${speciesHint}${extra}，还没盖上收服印章呢，要试试身手吗？`,
          },
        },
        {
          key: 'first-6',
          value: {
            title: `快看！是之前没见过的「${name}」！`,
            description: `${scene}，竟然在这里遇上了${speciesHint}${extra}，精灵球已经蠢蠢欲动了！`,
          },
        },
        {
          key: 'first-roto-1',
          value: {
            title: `洛托！发现未登录的「${name}」洛托！`,
            description: `${scene}！数据库紧急解锁中（${speciesHint}${extra}），快扔球收服它洛托！`,
          },
        },
        {
          key: 'first-roto-2',
          value: {
            title: `滋滋——洛托姆快报：未知宝可梦「${name}」出没！`,
            description: `${scene}！首次目击记录达成（${speciesHint}${extra}），现在出手正是时候！`,
          },
        },
      ],
      rand,
    )
    return {
      tier,
      tone: 'success',
      title: chosen.value.title,
      description: chosen.value.description,
      duration: 6500,
      isShinyEasterEgg: false,
      canQuickCatch: true,
      catchActionLabel: '扔球收服',
    }
  }

  if (tier === 're-encounter') {
    const chosen = pickNonRepeating(
      [
        {
          key: 're-1',
          value: {
            title: `野生的「${name}」再次跳出来了！`,
            description: `${scene}！上次和它擦肩而过（${speciesHint}），这次精灵球带够了吗？`,
          },
        },
        {
          key: 're-2',
          value: {
            title: `又是它！「${name}」就在不远处！`,
            description: `${scene}，图鉴里还没打上收服印章（${speciesHint}），这次别放跑它！`,
          },
        },
        {
          key: 're-3',
          value: {
            title: `雷达重新锁定「${name}」！`,
            description: `${scene}！好久不见的野生目标（${speciesHint}），现在正好一口气收服！`,
          },
        },
        {
          key: 're-roto-1',
          value: {
            title: `洛托！上次错过的「${name}」又出现啦！`,
            description: `${scene}！这次一定要把它收进图鉴洛托（${speciesHint}）！`,
          },
        },
      ],
      rand,
    )
    return {
      tier,
      tone: 'success',
      title: chosen.value.title,
      description: chosen.value.description,
      duration: 6200,
      isShinyEasterEgg: false,
      canQuickCatch: true,
      catchActionLabel: '扔球收服',
    }
  }

  // already-caught
  const chosen = pickNonRepeating(
    [
      {
        key: 'caught-1',
        value: {
          title: `熟悉的气息！又偶遇了「${name}」`,
          description: `${scene}，好像闻到了你身上同伴的味道（已收服 · ${speciesHint}）。`,
        },
      },
      {
        key: 'caught-2',
        value: {
          title: `野生的「${name}」好奇地凑了过来！`,
          description: `这只已经在你的图鉴里收服过啦（${speciesHint}），顺路看看它的配招或异色吧！`,
        },
      },
      {
        key: 'caught-3',
        value: {
          title: `重逢惊喜！草丛里钻出了一只「${name}」`,
          description: `${scene}！已收录的老朋友（${speciesHint}），正精神满满地向你打招呼。`,
        },
      },
      {
        key: 'caught-roto-1',
        value: {
          title: `洛托！是已经收服过的「${name}」洛托！`,
          description: `${scene}！图鉴档案齐全（${speciesHint}），要顺便研究下它的对战配置吗？`,
        },
      },
    ],
    rand,
  )
  return {
    tier,
    tone: 'info',
    title: chosen.value.title,
    description: chosen.value.description,
    duration: 5200,
    isShinyEasterEgg: false,
    canQuickCatch: false,
    catchActionLabel: '扔球收服',
  }
}

export function buildScanCatchFeedback(
  displayName: string,
  tier: ScanEncounterTier,
  random: () => number = Math.random,
): ScanCatchFeedback {
  const isRare =
    tier === 'shiny-easter' ||
    tier === 'mythical' ||
    tier === 'legendary' ||
    tier === 'ultra-beast' ||
    tier === 'paradox'

  if (isRare) {
    const rarePool = [
      {
        title: `摇晃三下……咔哒！传说级收服「${displayName}」！`,
        description: '精灵球绽放出耀眼星光！这只珍贵宝可梦已正式加入你的图鉴收服清单。',
      },
      {
        title: `洛托！大奇迹洛托！成功收服「${displayName}」！`,
        description: '图鉴已盖上闪亮收服印章，可在图鉴大厅随时筛选查看。',
      },
    ]
    return rarePool[Math.min(rarePool.length - 1, Math.floor(random() * rarePool.length))]
  }

  const normalPool = [
    {
      title: `摇晃三下……咔哒！成功收服「${displayName}」！`,
      description: '精灵球冒出星星！已同步写入你的图鉴收服记录。',
    },
    {
      title: `咚！星星绽放！「${displayName}」收服成功！`,
      description: '太漂亮的一球！已为你点亮已收服与已遇见印章。',
    },
    {
      title: `洛托！收服成功洛托！「${displayName}」入手！`,
      description: '已记入你的训练家图鉴进度，随时可返回大厅检阅。',
    },
  ]
  return normalPool[Math.min(normalPool.length - 1, Math.floor(random() * normalPool.length))]
}
