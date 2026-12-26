import type { CompetitiveItemInfo } from '../types/team.ts'

/**
 * 精选常用对战携带道具字典（轻量静态精编，覆盖 15 套冠军模板及常见对战高频道具）
 */
export const COMPETITIVE_ITEMS: readonly CompetitiveItemInfo[] = [
  // —— 输出类 ——
  { nameZh: '生命宝珠', category: '输出', shortDesc: '招式威力 ×1.3，每次攻击扣 1/10 HP' },
  { nameZh: '讲究头带', category: '输出', shortDesc: '物攻 ×1.5，但只能使用同一招', isChoiceLock: true },
  { nameZh: '讲究眼镜', category: '输出', shortDesc: '特攻 ×1.5，但只能使用同一招', isChoiceLock: true },
  { nameZh: '讲究围巾', category: '输出', shortDesc: '速度 ×1.5，但只能使用同一招', isChoiceLock: true },
  { nameZh: '达人带', category: '输出', shortDesc: '效果绝佳时招式威力 ×1.2' },
  { nameZh: '丝绸围巾', category: '输出', shortDesc: '一般属性招式威力 ×1.2' },
  { nameZh: '黑色眼镜', category: '输出', shortDesc: '恶属性招式威力 ×1.2' },
  { nameZh: '木炭', category: '输出', shortDesc: '火属性招式威力 ×1.2' },
  { nameZh: '神秘水滴', category: '输出', shortDesc: '水属性招式威力 ×1.2' },
  { nameZh: '磁铁', category: '输出', shortDesc: '电属性招式威力 ×1.2' },
  { nameZh: '奇迹种子', category: '输出', shortDesc: '草属性招式威力 ×1.2' },
  { nameZh: '不融冰', category: '输出', shortDesc: '冰属性招式威力 ×1.2' },
  { nameZh: '金属膜', category: '输出', shortDesc: '钢属性招式威力 ×1.2' },
  { nameZh: '咒术之符', category: '输出', shortDesc: '幽灵属性招式威力 ×1.2' },
  { nameZh: '机变骰子', category: '输出', shortDesc: '2–5 次连续招式保底命中 4–5 次' },
  { nameZh: '爽喉喷雾', category: '输出', shortDesc: '使用声音类招式后特攻 +1' },
  { nameZh: '弱点保险', category: '输出', shortDesc: '受到效果绝佳招式后双攻 +2' },
  { nameZh: '驱劲能量', category: '输出', shortDesc: '无天气/场地时自动触发古代活性/夸克充能' },
  { nameZh: '力量头带', category: '输出', shortDesc: '物理招式威力 ×1.1，无副作用' },
  { nameZh: '博识眼镜', category: '输出', shortDesc: '特殊招式威力 ×1.1，无副作用' },

  // —— 耐久与联防类 ——
  { nameZh: '吃剩的东西', category: '耐久', shortDesc: '每回合结束回复 1/16 最大 HP' },
  { nameZh: '厚底靴', category: '耐久', shortDesc: '免疫隐形岩、撒菱、毒菱与黏黏网' },
  { nameZh: '突击背心', category: '耐久', shortDesc: '特防 ×1.5，但无法使用变化招式' },
  { nameZh: '气势披带', category: '耐久', shortDesc: '满血时必保留 1 HP，防止被一击秒杀' },
  { nameZh: '凸凸头盔', category: '耐久', shortDesc: '受接触攻击时反伤对手 1/6 HP' },
  { nameZh: '进化奇石', category: '耐久', shortDesc: '未最终进化宝可梦双防 ×1.5' },
  { nameZh: '气球', category: '耐久', shortDesc: '未受击前浮空，免疫地面属性攻击' },
  { nameZh: '贝壳之铃', category: '耐久', shortDesc: '造成伤害时回复本次伤害 1/8 的 HP' },
  { nameZh: '黑色污泥', category: '耐久', shortDesc: '毒系每回合回复 1/16 HP' },

  // —— 控场与战术类 ——
  { nameZh: '密探斗篷', category: '控场', shortDesc: '免疫招式追加效果（如击掌奇袭畏缩）' },
  { nameZh: '清净坠饰', category: '控场', shortDesc: '免疫威吓、冰风等对手降低能力' },
  { nameZh: '防尘护目镜', category: '控场', shortDesc: '免疫粉末类招式（如蘑菇孢子）与沙暴' },
  { nameZh: '光之黏土', category: '控场', shortDesc: '极光幕/光墙/反射壁持续延长至 8 回合' },
  { nameZh: '炽热岩石', category: '控场', shortDesc: '大晴天/日照持续延长至 8 回合' },
  { nameZh: '潮湿岩石', category: '控场', shortDesc: '求雨/降雨持续延长至 8 回合' },
  { nameZh: '沙沙岩石', category: '控场', shortDesc: '沙暴/扬沙持续延长至 8 回合' },
  { nameZh: '冰冷岩石', category: '控场', shortDesc: '雪景/降雪持续延长至 8 回合' },
  { nameZh: '精神种子', category: '控场', shortDesc: '精神场地下自动触发特防 +1' },
  { nameZh: '电气种子', category: '控场', shortDesc: '电气场地下自动触发防御 +1' },
  { nameZh: '青草种子', category: '控场', shortDesc: '青草场地下自动触发防御 +1' },
  { nameZh: '剧毒宝珠', category: '控场', shortDesc: '回合末使自身剧毒（配毒疗回血）' },
  { nameZh: '火焰宝珠', category: '控场', shortDesc: '回合末使自身灼伤（配毅力增伤）' },
  { nameZh: '红牌', category: '控场', shortDesc: '受击后强制将攻击方换下场' },

  // —— 专属形态道具 ——
  { nameZh: '水井面具', category: '专属', shortDesc: '厄诡椪专用：水+草属性，招式威力 ×1.2' },
  { nameZh: '火灶面具', category: '专属', shortDesc: '厄诡椪专用：火+草属性，招式威力 ×1.2' },
  { nameZh: '础石面具', category: '专属', shortDesc: '厄诡椪专用：岩石+草属性，招式威力 ×1.2' },

  // —— 高频树果 ——
  { nameZh: '文柚果', category: '树果', shortDesc: 'HP 降至半血以下回复 1/4 HP' },
  { nameZh: '木子果', category: '树果', shortDesc: '自动解除一次睡眠/灼伤/麻痹/中毒/冰冻' },
  { nameZh: '番荔果', category: '树果', shortDesc: '受到效果绝佳冰属性招式时伤害减半' },
  { nameZh: '腰木果', category: '树果', shortDesc: '受到效果绝佳地面属性招式时伤害减半' },
  { nameZh: '洛玫果', category: '树果', shortDesc: '受到效果绝佳妖精属性招式时伤害减半' },
]

export const COMPETITIVE_ITEM_LIST: readonly CompetitiveItemInfo[] = COMPETITIVE_ITEMS

export const COMPETITIVE_ITEM_MAP: ReadonlyMap<string, CompetitiveItemInfo> = new Map(
  COMPETITIVE_ITEMS.map((item) => [item.nameZh, item]),
)

export function getItemDesc(nameZh: string | null | undefined): string | null {
  if (!nameZh) return null
  return COMPETITIVE_ITEM_MAP.get(nameZh)?.shortDesc ?? null
}
