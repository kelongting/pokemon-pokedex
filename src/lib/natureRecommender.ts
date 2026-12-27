import type { PokemonDetail, PokemonFormProfile, PokemonGenMoves } from '@/types/pokemon'

export interface RecommendedNatureItem {
  /** 性格中文名（严格对应 25 性格标准中文名） */
  natureName: string
  /** 是否为第 1 顺位首选 */
  isPrimary: boolean
  /** 简短流派标签（3~6 字，如“高速物攻”“极限爆发”“补足物防”） */
  roleTag: string
  /** 一句话精炼说明 */
  reason: string
}

export interface NatureRecommendationPlan {
  /** 整体定位简述（显示在“推荐性格”旁） */
  archetype: string
  /** 推荐列表（1~3 项，已去重，第 1 项为主推荐） */
  recommendations: RecommendedNatureItem[]
  /** 产出路径：curated 精校表 / rule 动态规则引擎 */
  source: 'curated' | 'rule'
}

export interface NatureRecommendInput {
  dexId: number
  nameZh: string
  formKey?: string
  formName?: string
  statSetLabel?: string
  stats: {
    hp: number
    atk: number
    def: number
    spa: number
    spd: number
    spe: number
  }
  types?: readonly string[]
  abilities?: readonly string[]
  movesByGen?: Record<string, PokemonGenMoves>
}

interface CuratedRule {
  archetype: string
  items: ReadonlyArray<{
    natureName: string
    roleTag: string
    reason: string
  }>
}

function makePlan(
  archetype: string,
  rawItems: ReadonlyArray<{ natureName: string; roleTag: string; reason: string }>,
  source: 'curated' | 'rule',
): NatureRecommendationPlan {
  const seen = new Set<string>()
  const recommendations: RecommendedNatureItem[] = []
  for (const item of rawItems) {
    if (seen.has(item.natureName)) continue
    seen.add(item.natureName)
    recommendations.push({
      natureName: item.natureName,
      isPrimary: recommendations.length === 0,
      roleTag: item.roleTag,
      reason: item.reason,
    })
    if (recommendations.length >= 3) break
  }
  return { archetype, recommendations, source }
}

/**
 * 第一层：高人气与反直觉机制精校表
 * - 精准处理单靠种族值容易误判的物种（幸福蛋物防短板、大力士、脱壳忍者、坚盾剑怪、壶壶、形态分化等）
 * - 支持通过形态关键词区分同一编号下的不同战斗流派（如超级喷火龙 X/Y、超级超梦 X/Y、月月熊赫月等）
 */
function matchCuratedRule(input: NatureRecommendInput): CuratedRule | null {
  const primaryFormText = `${input.formKey ?? ''} ${input.formName ?? ''}`.toLowerCase()
  const statLabelText = `${input.statSetLabel ?? ''}`.toLowerCase()
  const canUseStatLabel =
    (!input.formKey || input.formKey === 'default') &&
    !statLabelText.includes('／') &&
    !statLabelText.includes('/')
  const formText = canUseStatLabel ? `${primaryFormText} ${statLabelText}` : primaryFormText
  const isMegaX =
    formText.includes('mega-x') ||
    (formText.includes('x') && (formText.includes('超级') || formText.includes('mega')))
  const isMegaY =
    formText.includes('mega-y') ||
    (formText.includes('y') && (formText.includes('超级') || formText.includes('mega')))
  const isMega = formText.includes('mega') || formText.includes('超级')

  switch (input.dexId) {
    case 6: // 喷火龙
      if (isMegaX) {
        return {
          archetype: '硬爪物攻',
          items: [
            { natureName: '爽朗', roleTag: '高速龙舞', reason: '超级喷火龙 X 转为硬爪物攻，100 速线优先抢速' },
            { natureName: '固执', roleTag: '极限爆发', reason: '追求闪焰冲锋与逆鳞最大一击力度' },
          ],
        }
      }
      return {
        archetype: isMegaY ? '日照特攻' : '高速特攻',
        items: [
          { natureName: '胆小', roleTag: '抢速特攻', reason: '100 速线优先保证先手压制' },
          { natureName: '内敛', roleTag: '极限火力', reason: '晴天/太阳之力下追求极致热风与过热伤害' },
        ],
      }

    case 9: // 水箭龟（常规 / 超级水箭龟）
      if (isMega) {
        return {
          archetype: '超级发射器',
          items: [
            { natureName: '内敛', roleTag: '波导爆发', reason: '超级发射器大幅强化波导与水炮威力，特攻火力惊人' },
            { natureName: '胆小', roleTag: '抢速破壳', reason: '78 速线提速压制中速盾牌与攻手' },
          ],
        }
      }
      return {
        archetype: '破壳特攻/盾',
        items: [
          { natureName: '内敛', roleTag: '破壳特攻', reason: '破壳强化后以冲浪、冰冻光束与波导清场最主流' },
          { natureName: '胆小', roleTag: '破壳提速', reason: '破壳一段后确保反超大量高速围巾手' },
          { natureName: '大胆', roleTag: '物耐除钉', reason: '利用 100/105 优秀双防走高速旋转与哈欠辅助路线' },
        ],
      }

    case 36: // 皮可西
      return {
        archetype: '魔防盾辅',
        items: [
          { natureName: '大胆', roleTag: '物耐联防', reason: '魔法防守/纯朴常驻物耐端，兼顾冥想清场' },
          { natureName: '温和', roleTag: '特耐消耗', reason: '针对特攻轴强化抗压与站场续航' },
        ],
      }

    case 113: // 吉利蛋
    case 242: // 幸福蛋
      return {
        archetype: '特耐巨盾',
        items: [
          { natureName: '大胆', roleTag: '补足物防', reason: '物防种族极低，+防性格收益远大于继续堆特防' },
          { natureName: '温和', roleTag: '极限特盾', reason: '专职硬接顶级特攻爆发与冥想消耗' },
        ],
      }

    case 130: // 暴鲤龙
      return {
        archetype: '威吓龙舞',
        items: [
          { natureName: '爽朗', roleTag: '龙舞抢速', reason: '一段龙舞即可反超大量 130+ 高速手' },
          { natureName: '固执', roleTag: '重装爆发', reason: '最大化攀瀑与冰冻牙压制力' },
          { natureName: '慎重', roleTag: '威吓耐久', reason: '配合威吓与电磁波走辅助中转路线' },
        ],
      }

    case 131: // 拉普拉斯
      return {
        archetype: '极光幕特攻盾',
        items: [
          { natureName: '内敛', roleTag: '冷干特攻', reason: '冷冻干燥打击水系极佳，配合水炮/冲浪以特攻输出为主' },
          { natureName: '温和', roleTag: '极光特盾', reason: '130 HP + 95 特防配合极光幕与突击背心站场极稳' },
          { natureName: '大胆', roleTag: '物耐联防', reason: '补足 80 偏弱物防应对物攻先手集火' },
        ],
      }

    case 132: // 百变怪（单推荐：呈现为固定一键）
      return {
        archetype: '变身复刻',
        items: [
          { natureName: '悠闲', roleTag: '变身兜底', reason: '变身直接复制对手五维，仅保留 HP 与低速防空间意外' },
        ],
      }

    case 134: // 水伊布
      return {
        archetype: '祈愿水盾',
        items: [
          { natureName: '大胆', roleTag: '物耐祈愿', reason: '130 高 HP 下补足 60 物防短板，配合祈愿/守住联防极稳' },
          { natureName: '温和', roleTag: '极限特盾', reason: '搭配储水特性硬接特攻火力与热水消耗' },
          { natureName: '内敛', roleTag: '储水输出', reason: '发挥 110 不俗特攻兼顾正面打击力度' },
        ],
      }

    case 143: // 卡比兽
      return {
        archetype: '厚脂肪巨兽',
        items: [
          { natureName: '慎重', roleTag: '诅咒特耐', reason: '160 HP + 110 特防配合诅咒补物防，单打最经典流派' },
          { natureName: '固执', roleTag: '腹鼓重炮', reason: '配合贪吃鬼果子腹鼓后拉满物理压制力' },
          { natureName: '勇敢', roleTag: '空间核弹', reason: '30 极低速度完美适配戏法空间先手输出' },
        ],
      }

    case 149: // 快龙
      return {
        archetype: '多鳞核心',
        items: [
          { natureName: '固执', roleTag: '神速爆发', reason: '配合多重鳞片与太晶一般神速拉满收割斩杀线' },
          { natureName: '爽朗', roleTag: '龙舞提速', reason: '龙舞一段即可超车更多中高速打手' },
        ],
      }

    case 150: // 超梦
      if (isMegaX) {
        return {
          archetype: '极速物攻',
          items: [
            { natureName: '爽朗', roleTag: '130速物攻', reason: '超级超梦 X 物攻高达 190，优先守住 130 速线' },
            { natureName: '固执', roleTag: '极限破盾', reason: '近身战/吸取拳伤害拉满' },
          ],
        }
      }
      return {
        archetype: '极速特攻',
        items: [
          { natureName: '胆小', roleTag: '抢速压制', reason: '守住 130～140 黄金高速度线压制神战对手' },
          { natureName: '内敛', roleTag: '极限精神击破', reason: '追求精神击破最高一击爆发' },
        ],
      }

    case 184: // 玛力露丽
      return {
        archetype: '大力士物攻',
        items: [
          { natureName: '固执', roleTag: '大力士重炮', reason: '大力士使物攻实数翻倍，+攻性格收益极其夸张' },
          { natureName: '勇敢', roleTag: '空间主力', reason: '50 低速可兼顾戏法空间先手输出' },
        ],
      }

    case 201: // 未知图腾（单推荐：呈现为固定一键）
      return {
        archetype: '纯特攻手',
        items: [
          { natureName: '内敛', roleTag: '觉醒爆发', reason: '仅习得单一特殊招式觉醒力量，直接拉满特攻' },
        ],
      }

    case 202: // 果然翁
    case 360: // 小果然
      return {
        archetype: '双反陷阱',
        items: [
          { natureName: '大胆', roleTag: '物耐双反', reason: '高 HP 下补强物防承受双倍奉还' },
          { natureName: '温和', roleTag: '特耐镜反', reason: '提升特耐接下特攻后镜面反射反杀' },
        ],
      }

    case 212: // 巨钳螳螂
      return {
        archetype: '技师先制',
        items: [
          { natureName: '固执', roleTag: '子弹拳重炮', reason: '技师子弹拳自带先制，优先拉满物攻斩杀线' },
          { natureName: '淘气', roleTag: '物耐剑舞', reason: '高抗性配合羽栖站场强化' },
        ],
      }

    case 213: // 壶壶
      return {
        archetype: '极限双盾',
        items: [
          { natureName: '悠闲', roleTag: '物耐撒钉', reason: '230 极致物防配合低速稳妥撒黏黏网/隐形岩' },
          { natureName: '自大', roleTag: '特耐干扰', reason: '兼顾 230 特防扛住特攻集火' },
        ],
      }

    case 233: // 多边兽Ⅱ
      return {
        archetype: '奇石双耐盾',
        items: [
          { natureName: '大胆', roleTag: '奇石物盾', reason: '携带进化奇石双防暴涨，配合自我再生与电磁波稳如泰山' },
          { natureName: '温和', roleTag: '奇石特盾', reason: '面向特攻轴强化持久战与戏法空间开启容错' },
          { natureName: '冷静', roleTag: '空间特攻', reason: '下载提特攻后在戏法空间下打出惊人反杀力度' },
        ],
      }

    case 235: // 图图犬
      return {
        archetype: '写生辅助',
        items: [
          { natureName: '爽朗', roleTag: '高速控场', reason: '优先抢出蘑菇孢子、顺风或场地招先手' },
          { natureName: '胆小', roleTag: '零攻防欺诈', reason: '纯辅助配招时降低混乱与欺诈自伤' },
        ],
      }

    case 248: // 班基拉斯
      return {
        archetype: '扬沙重装',
        items: [
          { natureName: '固执', roleTag: '重装强攻', reason: '沙暴自带特防 1.5×，直接拉满物攻压制力' },
          { natureName: '慎重', roleTag: '沙暴特盾', reason: '配合扬沙把特防拉至恐怖铁壁水准' },
          { natureName: '爽朗', roleTag: '龙舞提速', reason: '龙舞流优先争取一段后超车关键速线' },
        ],
      }

    case 257: // 火焰鸡
      return {
        archetype: '加速爆发',
        items: [
          { natureName: '固执', roleTag: '加速重炮', reason: '每回合加速自动提速，+攻性格最大化爆发力' },
          { natureName: '爽朗', roleTag: '首回合抢速', reason: '确保一段加速后稳超主流高速围巾手' },
        ],
      }

    case 292: // 脱壳忍者
      return {
        archetype: '神奇守护',
        items: [
          { natureName: '固执', roleTag: '极限物攻', reason: 'HP 恒定为 1 且双防无意义，全力拉满先制影袭伤害' },
          { natureName: '爽朗', roleTag: '先手鬼火', reason: '抢在同速段之前出手施加异常或攻击' },
        ],
      }

    case 302: // 勾魂眼
      if (isMega) {
        return {
          archetype: '魔反铁盾',
          items: [
            { natureName: '大胆', roleTag: '物耐冥想', reason: '魔法镜免疫变化干扰，物耐端站场冥想最稳' },
            { natureName: '温和', roleTag: '特耐联防', reason: '针对特攻手拉高特防配合自我再生' },
          ],
        }
      }
      return {
        archetype: '恶作剧辅助',
        items: [
          { natureName: '慎重', roleTag: '特耐干扰', reason: '恶作剧之心先制鬼火已补物防，优先堆特耐' },
          { natureName: '淘气', roleTag: '物耐辅助', reason: '硬扛物攻轴并先手控场' },
        ],
      }

    case 303: // 大嘴娃
      return {
        archetype: '大力士爆发',
        items: [
          { natureName: '固执', roleTag: '大力士重炮', reason: '超级大嘴娃大力士物攻爆炸，突袭+嬉闹一击清场' },
          { natureName: '勇敢', roleTag: '空间核弹', reason: '50 低速契合戏法空间打出绝望先手' },
        ],
      }

    case 308: // 恰雷姆
      return {
        archetype: '瑜伽物攻',
        items: [
          { natureName: '爽朗', roleTag: '高速破盾', reason: '瑜伽之力已将物攻翻倍，优先抢先手踢出飞膝踢' },
          { natureName: '固执', roleTag: '极限威力', reason: '追求击掌奇袭+子弹拳与格斗技极限斩杀' },
        ],
      }

    case 324: // 煤炭龟
      return {
        archetype: '晴天空间核',
        items: [
          { natureName: '冷静', roleTag: '空间喷火', reason: '20 极低速度在戏法空间下先手满血晴天喷火' },
          { natureName: '大胆', roleTag: '日照物盾', reason: '140 物防开晴天、撒钉并清除钉子' },
        ],
      }

    case 350: // 美纳斯
      return {
        archetype: '鳞片/好胜水盾',
        items: [
          { natureName: '大胆', roleTag: '鳞片物盾', reason: '补足 79 物防短板，配合自我再生与热水极难突破' },
          { natureName: '温和', roleTag: '极限特盾', reason: '125 顶级特防专克各类特攻重炮' },
          { natureName: '内敛', roleTag: '好胜反威吓', reason: '双打好胜特性吃威吓特攻 +2 后打出毁灭输出' },
        ],
      }

    case 445: // 烈咬陆鲨
      if (isMega) {
        return {
          archetype: '沙之力重炮',
          items: [
            { natureName: '爽朗', roleTag: '高速物攻', reason: '弥补超进化略降的速度线，配合剑舞压制' },
            { natureName: '天真', roleTag: '双刀破盾', reason: '双攻 170/120，携带大字爆炎/流星群破物盾' },
          ],
        }
      }
      return {
        archetype: '高速物攻',
        items: [
          { natureName: '爽朗', roleTag: '102黄金速线', reason: '稳压 100 速线热门众生，烈咬陆鲨最经典选择' },
          { natureName: '固执', roleTag: '剑舞爆发', reason: '鳞射提速或围巾流拉满地震与逆鳞力度' },
          { natureName: '淘气', roleTag: '粗皮撒钉', reason: '粗糙皮肤+凹凸头盔反伤物攻手并撒隐形岩' },
        ],
      }

    case 448: // 路卡利欧
      return {
        archetype: '双轴速攻',
        items: [
          { natureName: '爽朗', roleTag: '剑舞物攻', reason: '近身战、彗星拳与神速的高速物攻主力' },
          { natureName: '胆小', roleTag: '诡计特攻', reason: '诡计强化波导弹、加农光炮与真空波' },
          { natureName: '天真', roleTag: '双刀破盾', reason: '110/115 双攻均衡，兼容双轴招式打击盲点' },
        ],
      }

    case 472: // 天蝎王
      return {
        archetype: '毒疗消耗盾',
        items: [
          { natureName: '慎重', roleTag: '毒疗特耐', reason: '125 高物防已够硬，毒疗配合剧毒/替身/守住堆特防最难缠' },
          { natureName: '淘气', roleTag: '毒疗物盾', reason: '强化物理耐久专职联防物攻主力并撒钉' },
          { natureName: '爽朗', roleTag: '高速剑舞', reason: '95 速线走高速挑衅或剑舞强攻路线' },
        ],
      }

    case 479: // 洛托姆（区分清洗/加热/其他形态）
      if (formText.includes('wash') || formText.includes('清洗')) {
        return {
          archetype: '物耐鬼火游击',
          items: [
            { natureName: '大胆', roleTag: '物耐中转', reason: '水电+漂浮仅弱草，大胆配鬼火与伏特替换是经典物盾游击核心' },
            { natureName: '温和', roleTag: '特耐联防', reason: '针对特攻轴强化承伤并保持电磁波/鬼火干扰' },
            { natureName: '内敛', roleTag: '火力输出', reason: '强化水炮与十万伏特压血或配戏法眼镜' },
          ],
        }
      }
      if (formText.includes('heat') || formText.includes('加热')) {
        return {
          archetype: '火电抗性中转',
          items: [
            { natureName: '大胆', roleTag: '物耐中转', reason: '火电+漂浮抗性极佳，物耐端游击反制钢/妖/草系' },
            { natureName: '温和', roleTag: '特耐过热', reason: '接下特攻招后用过热与伏特替换打节奏' },
            { natureName: '胆小', roleTag: '高速戏法', reason: '86 速线配讲究围巾/诡计抢先手压制' },
          ],
        }
      }
      return null

    case 497: // 君主蛇（单推荐：呈现为固定一键）
      return {
        archetype: '唱反调速攻',
        items: [
          { natureName: '胆小', roleTag: '极速飞叶风暴', reason: '113 速线先手飞叶风暴自加特攻 2 阶，速度高于一切' },
        ],
      }

    case 547: // 风妖精
      return {
        archetype: '恶作剧顺风',
        items: [
          { natureName: '胆小', roleTag: '极速辅助', reason: '116 极速抢先手挑衅对手辅助并输出月亮之力' },
          { natureName: '温和', roleTag: '特耐顺风', reason: '舍弃部分输出换取更高站场轮转容错' },
        ],
      }

    case 591: // 败露球菇
      return {
        archetype: '孢子联防盾',
        items: [
          { natureName: '悠闲', roleTag: '空间物盾', reason: '30 低速压制空间对手并提升物耐接招' },
          { natureName: '自大', roleTag: '空间特盾', reason: '针对特攻轴吸收伤害并再生力轮转' },
          { natureName: '大胆', roleTag: '常规物耐', reason: '非空间队保持常规速度压制更慢对手' },
        ],
      }

    case 645: // 土地云（区分灵兽 vs 化身形态）
      if (formText.includes('therian') || formText.includes('灵兽')) {
        return {
          archetype: '威吓全能轴',
          items: [
            { natureName: '固执', roleTag: '威吓重炮', reason: '145 顶级物攻配合围巾或突击背心打出高额地震与折返' },
            { natureName: '爽朗', roleTag: '抢速游击', reason: '91 速线争取内战与中高速段的先手压制权' },
            { natureName: '淘气', roleTag: '物耐撒钉', reason: '威吓加物耐堆叠成为单打最稳健的物理中转撒钉手' },
          ],
        }
      }
      return {
        archetype: '强行特攻炮',
        items: [
          { natureName: '胆小', roleTag: '101速强行', reason: '化身形态核心为强行+生命宝珠大地之力与污泥波，101 速压制力极强' },
          { natureName: '内敛', roleTag: '极限爆破', reason: '追求强行特性下极致特攻破盾能力' },
        ],
      }

    case 658: // 甲贺忍蛙
      return {
        archetype: '变幻速攻',
        items: [
          { natureName: '胆小', roleTag: '极速特攻', reason: '122 高速线压制全场，特攻打击面广' },
          { natureName: '天真', roleTag: '高速双刀', reason: '变幻自如兼顾垃圾射击、急速折返等高威力物攻招' },
        ],
      }

    case 681: // 坚盾剑怪
      return {
        archetype: '战斗切换',
        items: [
          { natureName: '冷静', roleTag: '后手特攻', reason: '刻意压低速度以盾形态后手接招，再切剑态反击' },
          { natureName: '勇敢', roleTag: '后手物攻', reason: '剑舞与影袭流派，盾态吃招后爆发反杀' },
          { natureName: '内敛', roleTag: '常规特攻', reason: '需要快过慢速盾牌时保留标准速度' },
        ],
      }

    case 727: // 炽焰咆哮虎
      return {
        archetype: '威吓全能辅',
        items: [
          { natureName: '慎重', roleTag: '威吓特耐', reason: '威吓已削弱物攻端，堆特防可做到双耐极稳' },
          { natureName: '淘气', roleTag: '物耐轮转', reason: '对抗高爆发物攻手强化物理耐久' },
          { natureName: '固执', roleTag: '重装反打', reason: '强化闪焰冲锋与拍落的压血能力' },
        ],
      }

    case 778: // 谜拟丘
      return {
        archetype: '画皮剑舞',
        items: [
          { natureName: '爽朗', roleTag: '抢速强化', reason: '96 速线配合画皮稳开剑舞后抢先手收割' },
          { natureName: '固执', roleTag: '影袭爆发', reason: '拉满剑舞+影袭与嬉闹斩杀线' },
        ],
      }

    case 785: // 卡璞・鸣鸣
      return {
        archetype: '电场极速特攻',
        items: [
          { natureName: '胆小', roleTag: '130速特攻', reason: '虽物攻种族略高但缺少优质物理本招，电场十万伏特+魔法闪耀最为主流' },
          { natureName: '爽朗', roleTag: '高速物攻', reason: '偏向疯狂伏特、勇鸟猛攻与急速折返的物理奇袭流' },
          { natureName: '天真', roleTag: '极速双刀', reason: '兼顾高速特攻压制与高威力物理补盲招' },
        ],
      }

    case 812: // 轰擂金刚猩
      return {
        archetype: '草场先制',
        items: [
          { natureName: '固执', roleTag: '滑梯重炮', reason: '草场青草滑梯自带先制，全力堆物攻收益最高' },
          { natureName: '慎重', roleTag: '背心中转', reason: '突击背心+击掌奇袭+折返走高耐节奏轴' },
        ],
      }

    case 823: // 钢铠鸦
      return {
        archetype: '铁壁物盾',
        items: [
          { natureName: '淘气', roleTag: '铁壁扑击', reason: '105 物防叠加铁壁大幅拉高扑击威力并稳接物攻' },
          { natureName: '慎重', roleTag: '特耐中转', reason: '钢飞优秀抗性走特耐联防与除雾/折返' },
        ],
      }

    case 861: // 长毛巨魔
      return {
        archetype: '恶作剧双墙',
        items: [
          { natureName: '慎重', roleTag: '双墙特耐', reason: '恶作剧先手开双墙/电磁波，特耐站场更久' },
          { natureName: '淘气', roleTag: '双墙物耐', reason: '强化物耐端硬扛物攻压制' },
          { natureName: '固执', roleTag: '魂击重攻', reason: '120 物攻走灵魂冲击与突袭输出流' },
        ],
      }

    case 887: // 多龙巴鲁托
      return {
        archetype: '极速幽龙',
        items: [
          { natureName: '胆小', roleTag: '142极速特攻', reason: '讲究眼镜暗影球+流星群+折返，压制绝大多数非围巾手' },
          { natureName: '爽朗', roleTag: '龙舞物攻', reason: '120 物攻发挥龙箭爆发与鬼火/潜灵奇袭' },
          { natureName: '天真', roleTag: '极速双刀', reason: '兼容龙箭与大字爆炎/十万伏特破除物盾' },
        ],
      }

    case 888: // 苍响
      return {
        archetype: '不挠极速王',
        items: [
          { natureName: '爽朗', roleTag: '148极速压制', reason: '特性自带物攻 +1，优先守住 148 顶级速度线' },
          { natureName: '固执', roleTag: '极限巨兽斩', reason: '追求一击贯通高耐久盾牌' },
        ],
      }

    case 892: // 武道熊师
      return {
        archetype: '必中强攻',
        items: [
          { natureName: '爽朗', roleTag: '97速强攻', reason: '配合气势披带或生命宝珠稳压大量中高速手' },
          { natureName: '固执', roleTag: '围巾/爆发', reason: '讲究围巾或顺风下必中水流连打/暗冥强击伤害拉满' },
        ],
      }

    case 898: // 蕾冠王
      if (formText.includes('ice') || formText.includes('白马')) {
        return {
          archetype: '空间雪矛王',
          items: [
            { natureName: '勇敢', roleTag: '空间极慢核', reason: '50 低速在戏法空间下先手雪矛毁天灭地' },
            { natureName: '固执', roleTag: '常规重炮', reason: '非纯空间阵容保持正常速度线' },
          ],
        }
      }
      if (formText.includes('shadow') || formText.includes('黑马')) {
        return {
          archetype: '150极速星碎',
          items: [
            { natureName: '胆小', roleTag: '极速压制', reason: '守住 150 顶尖速线抢先手星碎叠漆黑嘶鸣' },
            { natureName: '内敛', roleTag: '极限爆发', reason: '顺风或围巾下追求一击清场' },
          ],
        }
      }
      return null

    case 901: // 月月熊
      if (formText.includes('bloodmoon') || formText.includes('赫月')) {
        return {
          archetype: '血月空间炮',
          items: [
            { natureName: '冷静', roleTag: '空间血月', reason: '52 低速配合心眼血月在空间下无视幽灵免疫' },
            { natureName: '内敛', roleTag: '重装特攻', reason: '常规联防与顺风阵容下保持最高特攻' },
          ],
        }
      }
      return {
        archetype: '毅力核弹',
        items: [
          { natureName: '勇敢', roleTag: '空间毅力', reason: '50 低速在空间内配合火焰宝珠硬撑摧毁一切' },
          { natureName: '固执', roleTag: '常规重炮', reason: '常规节奏下最大化突飞猛扑与硬撑力度' },
        ],
      }

    case 911: // 骨纹巨声鳄
      return {
        archetype: '纯朴高歌盾',
        items: [
          { natureName: '大胆', roleTag: '物耐强化', reason: '纯朴无视对手强化，物耐站场靠闪焰高歌滚雪球' },
          { natureName: '温和', roleTag: '特耐消耗', reason: '面向特攻轴强化持久战能力' },
        ],
      }

    case 934: // 盐石巨灵
      return {
        archetype: '洁净铁壁盾',
        items: [
          { natureName: '慎重', roleTag: '特耐铁壁', reason: '靠铁壁补物防、性格补特防，双端近乎铜墙铁壁' },
          { natureName: '淘气', roleTag: '纯物耐盐腌', reason: '极限物防增强扑击威力与物理抗压' },
        ],
      }

    case 977: // 吃吼霸
      return {
        archetype: '纯朴巨盾/合体',
        items: [
          { natureName: '淘气', roleTag: '纯朴物盾', reason: '150 HP + 115 物防配合纯朴与诅咒/睡觉，单打近乎不可撼动' },
          { natureName: '慎重', roleTag: '特耐补强', reason: '弥补 65 偏低特防，扩大对特攻手的站场容错' },
          { natureName: '固执', roleTag: '合体强攻', reason: '双打配米立龙合体全能力 +2 后最大化波动冲斩杀力度' },
        ],
      }

    case 980: // 土王
      return {
        archetype: '储水/纯朴特盾',
        items: [
          { natureName: '慎重', roleTag: '特耐毒钉', reason: '130 HP + 100 特防专克特攻手并稳撒钉子' },
          { natureName: '淘气', roleTag: '物耐补强', reason: '弥补 60 偏低物防增强联防面' },
        ],
      }

    case 987: // 振翼发
      return {
        archetype: '135极速妖灵',
        items: [
          { natureName: '胆小', roleTag: '极速先手', reason: '135 极速线压制众神并触发驱劲能量提速' },
          { natureName: '内敛', roleTag: '极限妖灵炮', reason: '眼镜或晴天提特攻时月亮之力爆发惊人' },
        ],
      }

    case 992: // 铁臂膀
      return {
        archetype: '重装背心手',
        items: [
          { natureName: '固执', roleTag: '重装输出', reason: '140 物攻+击掌奇袭+吸取拳兼顾耐久与爆发' },
          { natureName: '勇敢', roleTag: '空间主力', reason: '50 低速完美适配戏法空间先手输出' },
        ],
      }

    case 1002: // 古剑豹
      return {
        archetype: '135极速灾剑',
        items: [
          { natureName: '爽朗', roleTag: '极速压制', reason: '灾祸之剑降防输出极高，135 速线先手优势决定胜负' },
          { natureName: '固执', roleTag: '极限破防', reason: '冰砾与突袭双先制斩杀线拉满' },
        ],
      }

    case 1004: // 古玉鱼
      return {
        archetype: '灾玉特攻核',
        items: [
          { natureName: '胆小', roleTag: '100速抢攻', reason: '稳压 100 速线并在单打/双打先手打出热风与恶之波动' },
          { natureName: '内敛', roleTag: '核爆输出', reason: '讲究围巾或顺风下灾祸之玉伤害拉至极限' },
        ],
      }

    case 1007: // 故勒顿
      return {
        archetype: '晴天135速王',
        items: [
          { natureName: '爽朗', roleTag: '极速主攻', reason: '绯红脉动已提物攻，135 极速先手拼速至关重要' },
          { natureName: '固执', roleTag: '围巾核弹', reason: '讲究围巾流下全速碰撞与闪焰冲锋威力爆炸' },
        ],
      }

    case 1008: // 密勒顿
      return {
        archetype: '电场135速王',
        items: [
          { natureName: '胆小', roleTag: '极速主攻', reason: '强子引擎已提特攻，135 极速线压制全局' },
          { natureName: '内敛', roleTag: '眼镜极限炮', reason: '顺风/围巾下闪电猛冲打穿几乎所有抗性' },
        ],
      }

    case 1017: // 厄诡椪
      return {
        archetype: '110速棘藤核',
        items: [
          { natureName: '爽朗', roleTag: '110速抢攻', reason: '抢在众多 100～108 速手之前挥出高暴击棘藤棒' },
          { natureName: '固执', roleTag: '极限爆发', reason: '面具增伤与剑舞下追求最大突破力度' },
        ],
      }

    default:
      return null
  }
}

const PHYS_SETUP_MOVES = new Set([
  '剑舞', '龙之舞', '健美', '腹鼓', '盘蜷', '磨爪', '胜利之舞', '蓄能焰袭', '诅咒',
])
const SPEC_SETUP_MOVES = new Set([
  '诡计', '冥想', '蝶舞', '萤火', '充电光束', '大地掌控', '闪焰高歌', '酸液炸弹',
])
const PRIORITY_PHYS_MOVES = new Set([
  '神速', '子弹拳', '音速拳', '水流喷射', '突袭', '冰砾', '影袭', '青草滑梯', '迎头一击',
])
const RECOVERY_MOVES = new Set([
  '自我再生', '羽栖', '偷懒', '晨光', '月光', '光合作用', '祈愿', '吸取力量', '生蛋', '喝牛奶', '睡觉',
])
const SIGNATURE_SPEC_MOVES = new Set([
  '冷冻干燥', '水炮', '冲浪', '热水', '十万伏特', '伏特替换', '精神强念', '精神冲击',
  '月亮之力', '暗影球', '冰冻光束', '喷射火焰', '热风', '大地之力', '能量球', '流星群', '波导弹', '恶之波动',
])
const SIGNATURE_PHYS_MOVES = new Set([
  '地震', '近身战', '闪焰冲锋', '勇鸟猛攻', '逆鳞', '攀瀑', '水流裂破', '岩崩',
  '尖石攻击', '铁头', '拍落', '急速折返', '嬉闹', '吸取拳', '突飞猛扑',
])

interface MovePoolSignals {
  physScore: number
  specScore: number
  hasTrickRoom: boolean
  hasBodyPress: boolean
  hasPriorityPhys: boolean
  hasRecovery: boolean
}

function sumTopN(values: number[], n: number): number {
  return [...values]
    .sort((a, b) => b - a)
    .slice(0, n)
    .reduce((acc, v) => acc + v, 0)
}

/**
 * 招式池质量评估：
 * 不再按全表总和累加（物理技能机数量天然偏多），改为比较各自最强的 Top 5 核心输出招质量 + 专属强化招权重，
 * 彻底消除双攻接近时“物理招数量多导致误推物攻/误扣特攻”的偏置。
 */
function analyzeMovePool(
  movesByGen: Record<string, PokemonGenMoves> | undefined,
  types: readonly string[],
): MovePoolSignals {
  const empty: MovePoolSignals = {
    physScore: 0,
    specScore: 0,
    hasTrickRoom: false,
    hasBodyPress: false,
    hasPriorityPhys: false,
    hasRecovery: false,
  }
  if (!movesByGen) return empty

  const gens = Object.values(movesByGen)
    .filter((g) => g && (g.levelUp.length + g.tm.length + g.egg.length + g.tutor.length) > 0)
    .sort((a, b) => b.gen - a.gen)
  const latest = gens[0]
  if (!latest) return empty

  const typeSet = new Set(types)
  const seen = new Set<string>()
  const all = [...latest.levelUp, ...latest.tm, ...latest.egg, ...latest.tutor]

  const physMoveQualities: number[] = []
  const specMoveQualities: number[] = []
  let physSetupBonus = 0
  let specSetupBonus = 0
  let hasTrickRoom = false
  let hasBodyPress = false
  let hasPriorityPhys = false
  let hasRecovery = false

  for (const mv of all) {
    const name = mv.name?.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)

    if (name === '戏法空间') hasTrickRoom = true
    if (name === '扑击') hasBodyPress = true
    if (PRIORITY_PHYS_MOVES.has(name)) hasPriorityPhys = true
    if (RECOVERY_MOVES.has(name)) hasRecovery = true
    if (PHYS_SETUP_MOVES.has(name)) physSetupBonus = Math.min(physSetupBonus + 2.5, 5)
    if (SPEC_SETUP_MOVES.has(name)) specSetupBonus = Math.min(specSetupBonus + 2.5, 5)

    const power = Number.parseInt(mv.power, 10)
    if (!Number.isFinite(power) || power < 70) continue
    const stabWeight = typeSet.has(mv.type) ? 1.65 : 1
    const powerWeight = power >= 100 ? 1.4 : power >= 85 ? 1.2 : 1
    if (mv.category === '物理') {
      const sigBonus = SIGNATURE_PHYS_MOVES.has(name) ? 0.5 : 0
      physMoveQualities.push(stabWeight * powerWeight + sigBonus)
    } else if (mv.category === '特殊') {
      const sigBonus = SIGNATURE_SPEC_MOVES.has(name) ? 0.5 : 0
      specMoveQualities.push(stabWeight * powerWeight + sigBonus)
    }
  }

  return {
    physScore: sumTopN(physMoveQualities, 5) + physSetupBonus,
    specScore: sumTopN(specMoveQualities, 5) + specSetupBonus,
    hasTrickRoom,
    hasBodyPress,
    hasPriorityPhys,
    hasRecovery,
  }
}

/**
 * 通用三层推荐性格引擎：
 * 1) 精校表优先拦截特殊机制与热门形态；
 * 2) 特性 + 招式池质量评估自动修正定位与打破双攻平局；
 * 3) 六维种族值决策树兜底全部 1,025 只及任意形态（完整覆盖 56~64 速段与高耐中攻流派）。
 */
export function recommendNaturesForPokemon(
  input: NatureRecommendInput,
): NatureRecommendationPlan {
  const curated = matchCuratedRule(input)
  if (curated) {
    return makePlan(curated.archetype, curated.items, 'curated')
  }

  const { hp, atk, def, spa, spd, spe } = input.stats
  const abilities = input.abilities ?? []
  const types = input.types ?? []
  const moves = analyzeMovePool(input.movesByGen, types)

  const hasHugePower = abilities.some((a) => a === '大力士' || a === '瑜伽之力')
  const hasFurCoat = abilities.includes('毛皮大衣')
  const hasSpeedBoost = abilities.includes('加速')
  const hasPrankster = abilities.includes('恶作剧之心')
  const hasPoisonHeal = abilities.includes('毒疗')
  const hasUnaware = abilities.includes('纯朴')
  const hasDefensiveAbility = abilities.some((a) =>
    [
      '威吓', '再生力', '纯朴', '魔法防守', '厚脂肪', '储水', '引水',
      '结实', '毛茸茸', '毒疗', '神奇鳞片', '洁净之盐', '过滤', '坚硬岩石', '多重鳞片',
    ].includes(a),
  )

  const effAtk = hasHugePower ? Math.round(atk * 1.85) : atk
  const effDef = hasFurCoat ? Math.round(def * 1.55) : def
  const maxOffense = Math.max(effAtk, spa)
  const bulkIndex = hp + (effDef + spd) / 2
  const defenseAvg = (effDef + spd) / 2

  // 决定物特倾向：种族值差 >= 10 直接定调；差距小则引入招式池 Top 质量打破平局
  const physBias =
    effAtk >= spa + 10
      ? 'physical'
      : spa >= effAtk + 10
        ? 'special'
        : moves.physScore >= moves.specScore + 1.8
          ? 'physical'
          : moves.specScore >= moves.physScore + 1.8
            ? 'special'
            : effAtk >= spa
              ? 'physical'
              : 'special'

  // 分支 1：大力士 / 瑜伽之力物攻手
  if (hasHugePower) {
    if (spe >= 85) {
      return makePlan(
        '大力士速攻',
        [
          { natureName: '爽朗', roleTag: '抢速爆发', reason: '特性已将物攻翻倍，优先抢先手扩大压制面' },
          { natureName: '固执', roleTag: '极限火力', reason: '将翻倍后的物攻推向极致一击线' },
        ],
        'rule',
      )
    }
    return makePlan(
      '大力士物攻',
      [
        { natureName: '固执', roleTag: '极限爆发', reason: '大力士/瑜伽之力让 +攻 性格收益近乎翻倍' },
        spe <= 55
          ? { natureName: '勇敢', roleTag: '空间主力', reason: '偏低速度可兼顾戏法空间先手清场' }
          : { natureName: '爽朗', roleTag: '提速抢线', reason: '需要超车同速段对手时的速度方案' },
      ],
      'rule',
    )
  }

  // 分支 2：耐久盾牌 / 毒疗纯朴消耗盾 / 恶作剧辅助（优先于低速空间炮）
  const isPureSupportOrTank =
    (hasPrankster && maxOffense < 105) ||
    (hasPoisonHeal && bulkIndex >= 165 && maxOffense <= 105) ||
    (hasUnaware && bulkIndex >= 200 && maxOffense <= 108) ||
    (bulkIndex >= 195 && maxOffense < 98) ||
    (defenseAvg >= maxOffense + 18 && maxOffense < 105) ||
    (hasDefensiveAbility && bulkIndex >= 180 && maxOffense <= 102 && moves.hasRecovery && spe <= 85)

  if (isPureSupportOrTank) {
    const preferPhysAttack = physBias === 'physical' && effAtk >= 70 && !hasPrankster
    const defNature = preferPhysAttack ? '淘气' : '大胆'
    const spdNature = preferPhysAttack ? '慎重' : '温和'
    const preferPhysBulk = effDef >= spd || (moves.hasBodyPress && effDef >= 85)

    const items: Array<{ natureName: string; roleTag: string; reason: string }> = []
    if (spe <= 48 && moves.hasTrickRoom) {
      items.push({
        natureName: preferPhysBulk ? '悠闲' : '自大',
        roleTag: preferPhysBulk ? '空间物盾' : '空间特盾',
        reason: '低速搭配戏法空间，压低速度同时抬高核心防线',
      })
    }
    if (preferPhysBulk) {
      items.push(
        {
          natureName: defNature,
          roleTag: moves.hasBodyPress ? '物耐扑击' : '物耐联防',
          reason: `物防种族 ${def} 较为突出，优先巩固物理承伤能力`,
        },
        {
          natureName: spdNature,
          roleTag: '特耐补强',
          reason: '依据队内需要改走特耐联防端',
        },
      )
    } else {
      items.push(
        {
          natureName: spdNature,
          roleTag: '特耐盾辅',
          reason: `特防种族 ${spd} 优势明显，专职承接特攻火力`,
        },
        {
          natureName: defNature,
          roleTag: '物耐补强',
          reason: '面对高爆发物攻轴时的防线备选',
        },
      )
    }
    if (hasPrankster && spe >= 90) {
      items.push({
        natureName: preferPhysAttack ? '爽朗' : '胆小',
        roleTag: '先手辅助',
        reason: '高速抢在对手辅助前开挑衅或控速',
      })
    } else if (maxOffense >= 95) {
      items.push({
        natureName: preferPhysAttack ? '固执' : '内敛',
        roleTag: '兼顾输出',
        reason: '利用不俗基础攻击力在反打或强化时拉满伤害',
      })
    }
    return makePlan(
      hasPrankster ? '先制辅助' : hasPoisonHeal ? '毒疗消耗盾' : preferPhysBulk ? '物耐盾牌' : '特耐盾牌',
      items,
      'rule',
    )
  }

  // 分支 3：低速重炮 / 戏法空间主力
  if (spe <= 50 && maxOffense >= 90) {
    if (physBias === 'special') {
      const trickFirst = moves.hasTrickRoom || spe <= 40
      const items: Array<{ natureName: string; roleTag: string; reason: string }> = trickFirst
        ? [
            { natureName: '冷静', roleTag: '空间极慢核', reason: `速度仅 ${spe}，戏法空间下先手打出高额特攻` },
            { natureName: '内敛', roleTag: '常规高爆发', reason: '非空间队伍中保留常规速度并拉满特攻' },
          ]
        : [
            { natureName: '内敛', roleTag: '重装特攻', reason: '优先拉满特攻火力压制盾牌' },
            { natureName: '冷静', roleTag: '空间备选', reason: '进入戏法空间阵容时的极慢输出配置' },
          ]
      if (bulkIndex >= 190) {
        items.push({
          natureName: effDef >= spd ? '大胆' : '温和',
          roleTag: effDef >= spd ? '物耐重装' : '特耐重装',
          reason: '依托高综合耐久改走消耗联防流派',
        })
      }
      return makePlan(trickFirst ? '空间特攻炮' : '重装特攻手', items, 'rule')
    }
    const trickFirst = moves.hasTrickRoom || (spe <= 40 && !moves.hasPriorityPhys)
    const items: Array<{ natureName: string; roleTag: string; reason: string }> = trickFirst
      ? [
          { natureName: '勇敢', roleTag: '空间极慢核', reason: `速度仅 ${spe}，在戏法空间下先手爆发物攻` },
          { natureName: '固执', roleTag: '常规重炮', reason: '非空间队保持常规速度并最大化物攻' },
        ]
      : [
          { natureName: '固执', roleTag: '重装物攻', reason: '低速高物攻，优先拉满正面突破与先制斩杀线' },
          { natureName: '勇敢', roleTag: '空间备选', reason: '搭配戏法空间队时的极低速爆发方案' },
        ]
    if (bulkIndex >= 190) {
      items.push({
        natureName: effDef >= spd ? '淘气' : '慎重',
        roleTag: effDef >= spd ? '物耐重装' : '特耐重装',
        reason: '发挥出色综合耐久走站场强化或联防路线',
      })
    }
    return makePlan(trickFirst ? '空间物攻炮' : '重装物攻手', items, 'rule')
  }

  // 分支 4：高速双刀（双攻均 >= 95 且差值 <= 12，且速度 >= 95）
  if (effAtk >= 95 && spa >= 95 && Math.abs(effAtk - spa) <= 12 && spe >= 95) {
    const mixedNature = def >= spd ? '天真' : '急躁'
    const items: Array<{ natureName: string; roleTag: string; reason: string }> =
      physBias === 'physical'
        ? [
            { natureName: '爽朗', roleTag: '高速物攻', reason: '速度与物攻兼具，纯物攻轴最稳健' },
            { natureName: mixedNature, roleTag: '极速双刀', reason: '不削弱双攻，兼顾特攻补盲破物盾' },
            { natureName: '胆小', roleTag: '高速特攻', reason: '改走特攻招式轴时的速度方案' },
          ]
        : physBias === 'special'
          ? [
              { natureName: '胆小', roleTag: '高速特攻', reason: '速度与特攻兼具，纯特攻轴最稳健' },
              { natureName: mixedNature, roleTag: '极速双刀', reason: '保留双攻数值兼顾物理补盲招' },
              { natureName: '爽朗', roleTag: '高速物攻', reason: '改走物理招式轴时的速度方案' },
            ]
          : [
              { natureName: mixedNature, roleTag: '极速双刀', reason: '双攻几乎持平，提速同时保留物理与特殊双轴' },
              { natureName: '胆小', roleTag: '纯特攻速攻', reason: '只带特攻招时避免降低耐久' },
              { natureName: '爽朗', roleTag: '纯物攻速攻', reason: '只带物攻招时避免降低耐久' },
            ]
    return makePlan('高速双刀', items, 'rule')
  }

  // 分支 5：物攻手（高速 vs 重装/中速耐久/加速）
  if (physBias === 'physical') {
    const preferSpeed =
      !hasSpeedBoost &&
      (spe >= 92 ||
        (spe >= 80 && spe >= effAtk + 10) ||
        (spe >= 80 && spe >= effAtk - 12 && !moves.hasPriorityPhys))

    if (preferSpeed) {
      return makePlan(
        '高速物攻',
        [
          { natureName: '爽朗', roleTag: '抢速压制', reason: `速度 ${spe} 具先手价值，+速性格压制同速段对手` },
          { natureName: '固执', roleTag: '极限爆发', reason: '围巾/顺风/强化流追求最大物攻伤害' },
        ],
        'rule',
      )
    }

    const items: Array<{ natureName: string; roleTag: string; reason: string }> = [
      {
        natureName: '固执',
        roleTag: hasSpeedBoost ? '加速爆发' : '重装物攻',
        reason: hasSpeedBoost
          ? '加速特性自动弥补速度，优先拉满物攻伤害'
          : `物攻 ${atk} 为核心卖点，优先放大每次出手伤害`,
      },
    ]
    if (spe >= 72) {
      items.push({
        natureName: '爽朗',
        roleTag: '提速抢线',
        reason: '配合提速强化或围巾争取关键速度压制',
      })
    } else if (spe <= 55) {
      items.push({
        natureName: '勇敢',
        roleTag: '空间备选',
        reason: '偏低速度也可顺势接入戏法空间体系',
      })
    } else if (bulkIndex >= 150 || Math.max(effDef, spd) >= 88) {
      // 完整覆盖 56~71 速高耐重装段（如巨沼怪等）：补耐久联防备选
      const bulkNature = effDef >= spd ? '淘气' : '慎重'
      items.push({
        natureName: bulkNature,
        roleTag: effDef >= spd ? '物耐重装' : '特耐重装',
        reason: '中低速且耐久扎实，兼顾对攻换血与中转撒钉',
      })
    } else {
      items.push({
        natureName: '爽朗',
        roleTag: '提速备选',
        reason: '在同速中低速段争取先手权时的速度备选',
      })
    }
    if (bulkIndex >= 185 && items.length < 3 && spe >= 72) {
      items.push({
        natureName: effDef >= spd ? '淘气' : '慎重',
        roleTag: effDef >= spd ? '物耐联防' : '特耐联防',
        reason: '兼顾优秀双防走中转联防路线',
      })
    }
    return makePlan(hasSpeedBoost ? '加速物攻' : '物攻主力', items, 'rule')
  }

  // 分支 6：特攻手（高速 vs 重装/中速耐久/加速）
  const preferSpecSpeed =
    !hasSpeedBoost && (spe >= 92 || (spe >= 80 && spe >= spa - 12))

  if (preferSpecSpeed) {
    return makePlan(
      '高速特攻',
      [
        { natureName: '胆小', roleTag: '抢速特攻', reason: `速度 ${spe} 具先手价值，+速性格最大化先手权` },
        { natureName: '内敛', roleTag: '极限特攻', reason: '顺风/围巾/眼镜配置下把特攻伤害拉到极致' },
      ],
      'rule',
    )
  }

  const specItems: Array<{ natureName: string; roleTag: string; reason: string }> = [
    {
      natureName: '内敛',
      roleTag: hasSpeedBoost ? '加速爆发' : '重装特攻',
      reason: hasSpeedBoost
        ? '加速特性弥补速度，+特攻性格火力最大化'
        : `特攻 ${spa} 为主要输出端，优先拉满一击爆发`,
    },
  ]
  if (spe >= 72) {
    specItems.push({
      natureName: '胆小',
      roleTag: '提速抢线',
      reason: '需要抢过同速段对手时的提速备选',
    })
  } else if (spe <= 55) {
    specItems.push({
      natureName: '冷静',
      roleTag: '空间备选',
      reason: '低速段在戏法空间下更易先手输出',
    })
  } else if (bulkIndex >= 150 || Math.max(effDef, spd) >= 88) {
    // 完整覆盖 56~71 速高耐特攻段（如西狮海壬、仙子伊布、自爆磁怪、洗翠黏美龙等）
    const bulkNature = effDef >= spd ? '大胆' : '温和'
    specItems.push({
      natureName: bulkNature,
      roleTag: effDef >= spd ? '物耐重装' : '特耐重装',
      reason: '中低速且耐久出色，强化站场换血与冥想消耗能力',
    })
  } else {
    specItems.push({
      natureName: '胆小',
      roleTag: '提速备选',
      reason: '在同速段争取先手压制时的速度备选',
    })
  }
  if (bulkIndex >= 185 && specItems.length < 3 && spe >= 72) {
    specItems.push({
      natureName: effDef >= spd ? '大胆' : '温和',
      roleTag: effDef >= spd ? '物耐中转' : '特耐中转',
      reason: '依托厚实耐久改走联防与消耗路线',
    })
  }
  return makePlan(hasSpeedBoost ? '加速特攻' : '特攻主力', specItems, 'rule')
}

/** 详情页便捷封装：自动从 PokemonDetail + activeForm + activeStats 组装输入 */
export function recommendNaturesForDetail(
  detail: PokemonDetail,
  activeForm: PokemonFormProfile,
  activeStats: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number; label?: string },
): NatureRecommendationPlan {
  const abilities = (activeForm.abilitiesDetail ?? detail.profile?.abilitiesDetail ?? [])
    .map((a) => a.name)
    .filter(Boolean)
  return recommendNaturesForPokemon({
    dexId: detail.id,
    nameZh: detail.nameZh,
    formKey: activeForm.key,
    formName: activeForm.name,
    statSetLabel: activeStats.label,
    stats: activeStats,
    types: activeForm.types?.length ? activeForm.types : detail.types,
    abilities,
    movesByGen: detail.movesByGen,
  })
}
