#!/usr/bin/env python3
"""
构建「我是谁？」小游戏中心轻量题库 public/data/quiz-bank.json。

纯 Python 标准库实现，可重复运行：
- 读取 public/data/pokedex-index.json 与 public/data/pokemon/*.json（1,025 只）
- 清洗 52poke 词条转换残留多余空格与百科脚注引用 [ 5 ] / [5]
- 拆分并精选每只宝可梦至多 3 条高信息量、跨世代优先的常规形态图鉴描述
- 过滤图库说明残片与纯译名/读音/词源/拉丁学名梗，沉淀高质量冷知识题库
- 预生成防剧透打码词表（本体简/繁/英/日名 + 同进化链其他成员，按词长降序不重叠匹配）
- 自带全量防剧透断言校验，确保无自身中文名（简/繁）或英文名裸露泄露
"""

from __future__ import annotations

import json
import re
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "public" / "data"
INDEX_PATH = DATA_DIR / "pokedex-index.json"
POKEMON_DIR = DATA_DIR / "pokemon"
OUTPUT_PATH = DATA_DIR / "quiz-bank.json"

LEGACY_CRY_MAX_ID = 649
MAX_FLAVORS_PER_POKEMON = 3

# 1-to-1 繁转简与全角转半角单字映射表（覆盖全部 1,025 只宝可梦名及常见百科繁体写法）
CHAR_NORM_MAP: dict[str, str] = {
    # 全角符号/字母统一
    "Ｑ": "Q",
    "Ｚ": "Z",
    "：": ":",
    "・": "·",
    # 繁 -> 简（覆盖 1,025 只名中全部有繁体对应的汉字及常见百科繁体字）
    "醜": "丑", "東": "东", "絲": "丝", "豐": "丰", "麗": "丽", "烏": "乌", "樂": "乐",
    "雲": "云", "亞": "亚", "僕": "仆", "優": "优", "傘": "伞", "偉": "伟", "倫": "伦",
    "偽": "伪", "僞": "伪", "偵": "侦", "兒": "儿", "剋": "克", "蘭": "兰", "茲": "兹",
    "獸": "兽", "軍": "军", "農": "农", "衝": "冲", "沖": "冲", "凍": "冻", "幾": "几",
    "鳳": "凤", "凱": "凯", "擊": "击", "剛": "刚", "劍": "剑", "動": "动", "鉤": "钩",
    "單": "单", "盧": "卢", "捲": "卷", "雙": "双", "發": "发", "髮": "发", "變": "变",
    "葉": "叶", "後": "后", "響": "响", "啞": "哑", "嚙": "啮", "噛": "啮", "團": "团",
    "圖": "图", "圓": "圆", "聖": "圣", "壞": "坏", "堅": "坚", "壘": "垒", "牆": "墙",
    "壯": "壮", "聲": "声", "殼": "壳", "壺": "壶", "夠": "够", "頭": "头", "奧": "奥",
    "婦": "妇", "嬰": "婴", "寶": "宝", "實": "实", "宮": "宫", "對": "对", "將": "将",
    "爾": "尔", "塵": "尘", "屬": "属", "巖": "岩", "師": "师", "帶": "带", "龐": "庞",
    "棄": "弃", "彈": "弹", "強": "强", "錄": "录", "徵": "征", "禦": "御", "惡": "恶",
    "驚": "惊", "願": "愿", "懶": "懒", "戰": "战", "戲": "戏", "揚": "扬", "護": "护",
    "擬": "拟", "攔": "拦", "撥": "拨", "揮": "挥", "搗": "捣", "擲": "掷", "搖": "摇",
    "斬": "斩", "無": "无", "時": "时", "曉": "晓", "機": "机", "傑": "杰", "極": "极",
    "槍": "枪", "梟": "枭", "標": "标", "樹": "树", "橋": "桥", "夢": "梦", "櫻": "樱",
    "歡": "欢", "歐": "欧", "氣": "气", "澤": "泽", "淚": "泪", "潔": "洁", "塗": "涂",
    "湧": "涌", "潤": "润", "澀": "涩", "溫": "温", "遊": "游", "滾": "滚", "潛": "潜",
    "燈": "灯", "靈": "灵", "熾": "炽", "燭": "烛", "燒": "烧", "燙": "烫", "熱": "热",
    "愛": "爱", "爺": "爷", "獨": "独", "獅": "狮", "獵": "猎", "豬": "猪", "貓": "猫",
    "獺": "獭", "瑪": "玛", "環": "环", "電": "电", "療": "疗", "鹽": "盐", "蓋": "盖",
    "盜": "盗", "禿": "秃", "種": "种", "籠": "笼", "簡": "简", "籃": "篮", "紅": "红",
    "約": "约", "納": "纳", "紙": "纸", "紋": "纹", "紐": "纽", "組": "组", "紳": "绅",
    "細": "细", "絨": "绒", "結": "结", "綿": "绵", "綠": "绿", "纏": "缠", "網": "网",
    "羅": "罗", "勝": "胜", "膽": "胆", "腦": "脑", "臟": "脏", "腳": "脚", "脫": "脱",
    "騰": "腾", "臉": "脸", "蠟": "蜡", "膠": "胶", "膚": "肤", "豔": "艳", "艷": "艳",
    "節": "节", "蒼": "苍", "蘋": "苹", "繭": "茧", "荊": "荆", "蕩": "荡", "熒": "荧",
    "蓮": "莲", "瑩": "莹", "螢": "萤", "薩": "萨", "蔥": "葱", "藍": "蓝", "薔": "蔷",
    "虛": "虚", "蟲": "虫", "蝦": "虾", "蝕": "蚀", "蟻": "蚁", "蠻": "蛮", "蝸": "蜗",
    "蠑": "蝾", "觸": "触", "詛": "诅", "詐": "诈", "詭": "诡", "請": "请", "諾": "诺",
    "謎": "谜", "謝": "谢", "貝": "贝", "負": "负", "財": "财", "敗": "败", "貪": "贪",
    "貴": "贵", "費": "费", "賀": "贺", "賊": "贼", "賽": "赛", "讚": "赞", "躍": "跃",
    "軀": "躯", "車": "车", "輪": "轮", "轟": "轰", "輕": "轻", "輝": "辉", "轍": "辙",
    "辮": "辫", "邊": "边", "達": "达", "過": "过", "運": "运", "遠": "远", "跡": "迹",
    "裏": "里", "裡": "里", "針": "针", "釘": "钉", "鐘": "钟", "鍾": "钟", "鋼": "钢",
    "鑰": "钥", "鉗": "钳", "鑽": "钻", "鐵": "铁", "鈴": "铃", "銅": "铜", "鋁": "铝",
    "銀": "银", "鋸": "锯", "鍬": "锹", "鍛": "锻", "鏡": "镜", "鐮": "镰", "銃": "铳",
    "鎧": "铠", "長": "长", "門": "门", "閃": "闪", "陽": "阳", "陰": "阴", "陣": "阵",
    "陸": "陆", "隕": "陨", "隨": "随", "隱": "隐", "雛": "雏", "靂": "雳", "霧": "雾",
    "頑": "顽", "頓": "顿", "頸": "颈", "顎": "颚", "顫": "颤", "風": "风", "飄": "飘",
    "飛": "飞", "飯": "饭", "飽": "饱", "馬": "马", "驢": "驴", "駝": "驼", "騎": "骑",
    "駒": "驹", "魚": "鱼", "魯": "鲁", "魷": "鱿", "鯉": "鲤", "鯊": "鲨", "鯨": "鲸",
    "鰓": "鳃", "鱷": "鳄", "鰍": "鳅", "鰭": "鳍", "鱈": "鳕", "鰻": "鳗", "鱗": "鳞",
    "鱸": "鲈", "鯰": "鲶", "鳥": "鸟", "雞": "鸡", "鷄": "鸡", "鳴": "鸣", "鷗": "鸥",
    "鴉": "鸦", "鴨": "鸭", "鴕": "鸵", "鴿": "鸽", "鵝": "鹅", "鶴": "鹤", "鸚": "鹦",
    "鷹": "鹰", "黃": "黄", "點": "点", "鼴": "鼹", "齒": "齿", "龍": "龙", "龜": "龟",
    # 补充任务要求与百科常见繁体字符
    "換": "换", "關": "关", "線": "线", "島": "岛", "嶺": "岭", "嶽": "岳", "淵": "渊",
    "濤": "涛", "嵐": "岚", "燼": "烬", "鬚": "须", "頰": "颊", "額": "额", "脈": "脉",
    "銳": "锐", "鋒": "锋", "錐": "锥", "鎖": "锁", "鏈": "链", "錨": "锚", "錘": "锤",
    "誘": "诱", "騙": "骗", "嚇": "吓", "懼": "惧", "禍": "祸", "災": "灾", "賢": "贤",
    "髏": "髅", "屍": "尸", "禱": "祷", "憂": "忧", "鬱": "郁", "憤": "愤", "睏": "困",
    "爍": "烁", "暉": "晖", "曇": "昙", "澗": "涧", "灘": "滩", "灣": "湾", "濱": "滨",
    "渦": "涡", "轉": "转", "墜": "坠", "貫": "贯", "斷": "断", "毀": "毁", "滅": "灭",
    "鎮": "镇", "壓": "压", "攝": "摄", "釋": "释", "噴": "喷", "撓": "挠", "馳": "驰",
    "嘯": "啸", "體": "体", "恆": "恒", "畫": "画", "計": "计", "評": "评", "譯": "译",
    "說": "说", "話": "话", "詞": "词", "讀": "读", "書": "书", "學": "学", "歲": "岁",
    "萬": "万", "與": "与", "為": "为", "爲": "为", "從": "从", "會": "会", "個": "个",
    "們": "们", "來": "来", "這": "这", "進": "进", "還": "还", "開": "开", "間": "间",
    "問": "问", "見": "见", "覺": "觉", "觀": "观", "視": "视", "現": "现", "產": "产",
    "當": "当", "經": "经", "給": "给", "總": "总", "統": "统", "練": "练", "織": "织",
    "續": "续", "擁": "拥", "據": "据", "損": "损", "數": "数", "處": "处", "號": "号",
    "雖": "虽", "僅": "仅", "傳": "传", "傷": "伤", "價": "价", "儀": "仪", "億": "亿",
    "寫": "写", "決": "决", "準": "准", "別": "别", "創": "创", "區": "区", "協": "协",
    "參": "参", "敘": "叙", "掙": "挣", "攤": "摊", "減": "减", "祕": "秘", "錦": "锦",
    "術": "术", "謬": "谬", "沒": "没", "並": "并", "併": "并", "複": "复", "復": "复",
    "稱": "称",
}

# 2020 官方更名或百科常见异形字别名（仅作对应本体精准补充，避免遗漏遮罩与进化链关联）
EXTRA_ALIASES_BY_ID: dict[int, list[str]] = {
    233: ["多边兽2型", "多边兽II", "多边兽2"],
    474: ["多边兽乙型", "多边兽Z"],
    563: ["迭失棺"],
    675: ["霸道熊猫"],
    778: ["谜拟丘", "谜拟Q"],
    827: ["狡小狐"],
    828: ["猾大狐"],
    848: ["电音婴"],
    867: ["迭失板"],
    983: ["仆斩将军"],
    1017: ["厄鬼椪"],
}

# 中文/全角字符范围（含 CJK、日文假名与全角标点）
CJK_OR_FULL_PUNCT = r"[\u4e00-\u9fff\u3040-\u30ff\u3000-\u303f\uff00-\uffef]"
OPEN_ZH_PUNCT = r"[《〈「『（【“‘]"
CLOSE_ZH_PUNCT = r"[》〉」』）】”’，。！？、；：]"

FOOTNOTE_RE = re.compile(r"\[\s*\d+\s*\]")
CJK_BETWEEN_SPACES_RE = re.compile(rf"(?<={CJK_OR_FULL_PUNCT})\s+(?={CJK_OR_FULL_PUNCT})")
AFTER_OPEN_PUNCT_SPACE_RE = re.compile(rf"(?<={OPEN_ZH_PUNCT})\s+")
BEFORE_CLOSE_PUNCT_SPACE_RE = re.compile(rf"\s+(?={CLOSE_ZH_PUNCT})")
CJK_TO_DIGIT_SPACE_RE = re.compile(r"(?<=[\u4e00-\u9fff])\s+(?=\d)")
DIGIT_TO_CJK_SPACE_RE = re.compile(r"(?<=\d)\s+(?=[\u4e00-\u9fff])")
AFTER_ZH_PUNCT_SPACE_RE = re.compile(r"(?<=[，。！？、；：])\s+")
MULTI_SPACE_RE = re.compile(r"[ \t\u00a0\u3000]+")

# 多形态图鉴标签关键词（含地区形态、超极巨、超级进化、帽子等）
REGIONAL_OR_SPECIAL_TAG_RE = re.compile(
    r"(阿罗拉的样子|伽勒尔的样子|洗翠的样子|帕底亚的样子|超极巨化|超级进化|超级.{1,8}|帽子|戴着|帕底亚)"
)
TRAILING_FORM_PAREN_RE = re.compile(r"\s*（([^（）]{1,28})）\s*$")
FORM_MARKER_PREFIX_RE = re.compile(
    r"(?:^|\n|\s)(?:阿罗拉的样子|伽勒尔的样子|洗翠的样子|帕底亚的样子|超极巨化|戴着.{0,8}帽子)[：:]"
)
# 图鉴多形态拼接特征：句末标点后接空格与后续段落，且后段含括号形态标注
FLAVOR_SEGMENT_SPLIT_RE = re.compile(r"(?<=[。！？!?])\s+(?=[^（])")

# 纯译名/读音/词源/拉丁学名/官方更名梗过滤规则（剔除挖空名字后失去辨识价值或直接泄题的冷知识）
NAMING_ETYMOLOGY_PATTERNS = [
    # 1. 非官方 / 民间常用译名
    re.compile(r"非官方的?常用译名|常见的?非官方的?译名|常用的?非官方译名|民间译名"),
    # 2. 2020 官方更名公告及纯正式译名变更
    re.compile(r"简体中文名称有所变更|正式启用新简体中文名|最早公[布佈].{0,10}正式译名|原中文译名.{0,40}纠正|首次公开了.{0,8}的中文正式译名"),
    # 3. 错写 / 误写 / 误译 / 错拼 / 外挂字幕 / 谐音产品 / 纯文字比喻
    re.compile(r"误写[为作]|错写成了|错拼为|错将.{1,10}作|早期中文.{0,8}误译|外挂字幕中的标识为|取.{1,8}的[谐諧]音|也曾译成|出现了.{1,8}的名字来作为比喻"),
    # 4. 最初设定英文名 / 测试版原名 / 商标罗马字 / 纯读音与发音讨论
    re.compile(r"最初设定的?英文名|原定的?英文名|测试版中的?原名为|测试版中.{0,12}名字为|日语名官方罗马字|关于.{1,8}的读音|日文名字非常相似"),
    # 5. 多语言命名规律 / 音译 / 回文 / 叠字 / 词源 / 名字字面含义辨析 / 英文敏感词过滤
    re.compile(r"所有语言的?译名中|所有语言版本中的?命名|非中文译名没有参考|名称不符|名字与颜色以及属性不相符"),
    re.compile(r"英文名是回文|名字在所有语言中.{0,12}回文|日文名与.{1,8}相同|日文名.{1,30}日文名是一样|英文名.{1,30}旧译名相同|日语名字都取自"),
    re.compile(r"家族的名字.{0,24}结尾|名字里曾经有|中文名包含了.{1,14}原型为|尽管官方译名为.{1,8}但其外形|名字有.{1,6}一词.{0,14}不是"),
    re.compile(r"音译为.{1,20}双关|来源于[XYZ]的法语读音|名字在所有语言中都与.{1,8}相对应"),
    re.compile(r"的分类.{1,10}在日文版中都写作|分类译为.{1,24}正确翻译为|全球贸易中心.{0,40}英文名为|GTS.{0,10}词汇过滤机制"),
    # 6. 现实生物拉丁学名 / 现实物种或蛋白直接以宝可梦英文名命名（拉丁衍生词容易泄题）
    re.compile(r"以.{1,10}的名字命名|以.{1,10}英文名命名|拉丁学名命名为|被以.{1,10}的名字命名|将其命名为[:：]|被命名(?:为)?.{1,16}(?:素|蛛)"),
]


def normalize_for_match(text: str) -> str:
    """1-to-1 字符级繁简与全半角归一化，保证返回字符串与原文等长、索引一一对应。"""
    return "".join(CHAR_NORM_MAP.get(ch, ch) for ch in text)


def clean_wiki_text(raw: str, preserve_newline: bool = False) -> str:
    """清理 52poke 百科词条残留的多余空格与脚注引用，保留英文单词间正常空格。"""
    if not raw:
        return ""
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    text = FOOTNOTE_RE.sub("", text)

    lines = text.split("\n") if preserve_newline else [text.replace("\n", " ")]
    cleaned_lines: list[str] = []
    for line in lines:
        s = MULTI_SPACE_RE.sub(" ", line).strip()
        if not s:
            continue
        # 反复去除汉字/全角标点之间的空格（防止相邻单字链式空格只去一半）
        prev = None
        while prev != s:
            prev = s
            s = CJK_BETWEEN_SPACES_RE.sub("", s)
            s = AFTER_OPEN_PUNCT_SPACE_RE.sub("", s)
            s = BEFORE_CLOSE_PUNCT_SPACE_RE.sub("", s)
            s = CJK_TO_DIGIT_SPACE_RE.sub("", s)
            s = DIGIT_TO_CJK_SPACE_RE.sub("", s)
            s = AFTER_ZH_PUNCT_SPACE_RE.sub("", s)
        # 清理紧邻句末英文/中文标点前的游离空格（如 "scolopacacepsps ."）
        s = re.sub(r"\s+([.,!?;:])", r"\1", s)
        # 清理开头或结尾残留的孤立连接符/空白
        s = MULTI_SPACE_RE.sub(" ", s).strip()
        if s:
            cleaned_lines.append(s)

    return "\n".join(cleaned_lines) if preserve_newline else " ".join(cleaned_lines)


def extract_standard_flavor(raw: str) -> tuple[str, bool]:
    """
    从可能包含多形态拼接的图鉴描述中截取常规形态首段。
    返回 (清洗后的文案, 是否仅含地区/特殊形态标签)。
    """
    if not raw:
        return "", False

    text = raw.replace("\r\n", "\n").replace("\r", "\n").strip()
    text = FOOTNOTE_RE.sub("", text)

    # 1. 处理 "旧译。 * 新译。" 并列格式，优先取第一段主文本
    if " * " in text:
        head = text.split(" * ", 1)[0].strip()
        if len(head) >= 10:
            text = head

    # 2. 处理换行或冒号显式分节的多形态文本
    if "\n" in text:
        parts = [p.strip() for p in text.split("\n") if p.strip()]
        if parts:
            text = parts[0]
    m_colon = FORM_MARKER_PREFIX_RE.search(text)
    if m_colon and m_colon.start() >= 10:
        text = text[: m_colon.start()].strip()

    # 3. 处理 52poke 拼接格式："<常规段。> <形态2段。> （阿罗拉的样子） <形态3段。> （超极巨化）"
    #    或 "<形态1段。> （草木蓑衣） <形态2段。> （砂土蓑衣）"
    is_special_only = False
    if "（" in text and "）" in text:
        # 情况 A：按 "句末标点 + 空白" 切分，若存在多段且后段含形态尾括号，判断首段是否常规形态
        segments = FLAVOR_SEGMENT_SPLIT_RE.split(text)
        if len(segments) >= 2:
            first_seg = segments[0].strip()
            rest = " ".join(segments[1:])
            has_form_in_rest = bool(re.search(r"（[^（）]{1,28}）", rest))
            if has_form_in_rest:
                m_first_tag = TRAILING_FORM_PAREN_RE.search(first_seg)
                if not m_first_tag:
                    # 首段不含形态括号，正是常规形态！
                    text = first_seg
                else:
                    tag = m_first_tag.group(1)
                    is_special_only = bool(REGIONAL_OR_SPECIAL_TAG_RE.search(tag))
                    text = first_seg[: m_first_tag.start()].strip()
        else:
            # 单段但带有多组 "。 （形态名）" 串联（例如中间没切开，如结草儿、无壳海兔）
            m_first_paren = re.search(r"（([^（）]{1,28})）", text)
            if m_first_paren:
                prefix = text[: m_first_paren.start()].strip()
                tag = m_first_paren.group(1)
                # 仅当括号位于句末标点之后时，才视为形态标签（避免误裁正常正文括号注释）
                if prefix and prefix[-1] in "。！？!?":
                    is_special_only = bool(REGIONAL_OR_SPECIAL_TAG_RE.search(tag))
                    text = prefix

    # 4. 清理尾部的独立形态标注（例如单条仅洗翠形态的条目）
    m_tail = TRAILING_FORM_PAREN_RE.search(text)
    if m_tail:
        prefix = text[: m_tail.start()].strip()
        tag = m_tail.group(1)
        if prefix and prefix[-1] in "。！？!?":
            is_special_only = is_special_only or bool(REGIONAL_OR_SPECIAL_TAG_RE.search(tag))
            text = prefix

    cleaned = clean_wiki_text(text, preserve_newline=False)
    return cleaned, is_special_only


def is_trivia_fragment(cleaned: str) -> bool:
    """过滤无句末标点（。！？!?）且短于 35 字的图库说明残片。"""
    if len(cleaned) < 35 and not re.search(r"[。！？!?]$", cleaned):
        return True
    return False


def is_naming_or_etymology_trivia(cleaned: str) -> bool:
    """过滤纯译名/读音/词源/拉丁学名/官方更名梗。"""
    return any(pat.search(cleaned) for pat in NAMING_ETYMOLOGY_PATTERNS)


def build_evolution_families(
    index_items: list[dict[str, Any]],
    details_by_id: dict[int, dict[str, Any]],
) -> dict[int, set[int]]:
    """
    基于单只 JSON 的 evolution.nodes 构建全图鉴进化链无向连通分量。
    同时对缺失 targetId 的繁体/异名节点做繁简归一化与别名反查补齐，
    确保同进化链所有成员互相关联，且绝不纳入非进化链宝可梦。
    """
    norm_name_to_id: dict[str, int] = {}
    for item in index_items:
        pid = int(item["id"])
        norm_name_to_id[normalize_for_match(item["nameZh"])] = pid
        for alias in EXTRA_ALIASES_BY_ID.get(pid, []):
            norm_name_to_id[normalize_for_match(alias)] = pid

    adj: dict[int, set[int]] = {int(item["id"]): set() for item in index_items}

    for pid, detail in details_by_id.items():
        evo = detail.get("evolution") or {}
        nodes = evo.get("nodes") or []
        chain_ids: set[int] = {pid}
        for node in nodes:
            tid = node.get("targetId")
            if isinstance(tid, int) and tid in adj:
                chain_ids.add(tid)
                continue
            raw_name = str(node.get("name") or "").strip()
            if raw_name:
                mapped = norm_name_to_id.get(normalize_for_match(raw_name))
                if mapped is not None:
                    chain_ids.add(mapped)

        for other in chain_ids:
            if other != pid:
                adj[pid].add(other)
                adj[other].add(pid)

    # 求无向连通分量，确保分支进化（如土居忍士/铁面忍者/脱壳忍者、伊布家族等）完整覆盖
    families: dict[int, set[int]] = {}
    visited: set[int] = set()
    for pid in adj:
        if pid in visited:
            continue
        comp: set[int] = set()
        queue = deque([pid])
        visited.add(pid)
        while queue:
            cur = queue.popleft()
            comp.add(cur)
            for nxt in adj[cur]:
                if nxt not in visited:
                    visited.add(nxt)
                    queue.append(nxt)
        for member in comp:
            families[member] = comp - {member}

    return families


def is_ascii_word(term: str) -> bool:
    """判断是否属于应启用英文词边界匹配的拉丁名。"""
    return bool(re.search(r"[A-Za-z]", term)) and not bool(
        re.search(r"[\u4e00-\u9fff\u3040-\u30ff]", term)
    )


def build_candidate_terms(
    pid: int,
    by_id: dict[int, dict[str, Any]],
    evo_ids: set[int],
) -> list[dict[str, Any]]:
    """
    收集某宝可梦的防剧透候选词（本体 + 同进化链其他成员）：
    - 中文名（含简繁/全半角归一化匹配）与官方异名别名
    - 英文名（大小写不敏感 + 词边界匹配）
    - 日文名（精确 + 全半角归一化匹配）
    """
    candidates: list[dict[str, Any]] = []

    def add_species(target_id: int, kind: str) -> None:
        item = by_id[target_id]
        zh = str(item.get("nameZh") or "").strip()
        en = str(item.get("nameEn") or "").strip()
        ja = str(item.get("nameJa") or "").strip()

        zh_terms = [zh] + EXTRA_ALIASES_BY_ID.get(target_id, [])
        for term in zh_terms:
            if not term:
                continue
            norm_term = normalize_for_match(term)
            candidates.append(
                {
                    "kind": kind,
                    "mode": "norm_zh",
                    "needle": norm_term,
                    "length": len(norm_term),
                }
            )

        if ja:
            norm_ja = normalize_for_match(ja)
            candidates.append(
                {
                    "kind": kind,
                    "mode": "norm_ja",
                    "needle": norm_ja,
                    "length": len(norm_ja),
                }
            )

        if en:
            # 构建词边界正则：首尾若是 ASCII 字母/数字才加字母边界，兼容 Nidoran♀ / Mr. Mime / Farfetch'd
            escaped = re.escape(en)
            prefix = r"(?<![A-Za-z0-9])" if en[0].isascii() and en[0].isalnum() else ""
            suffix = r"(?![A-Za-z0-9])" if en[-1].isascii() and en[-1].isalnum() else ""
            candidates.append(
                {
                    "kind": kind,
                    "mode": "en_regex",
                    "regex": re.compile(f"{prefix}{escaped}{suffix}", re.IGNORECASE),
                    "needle": en,
                    "length": len(en),
                }
            )

    add_species(pid, "self")
    for other_id in sorted(evo_ids):
        add_species(other_id, "evolution")

    # 按词长降序优先匹配；同等词长优先 self，避免短词截断长词
    candidates.sort(key=lambda c: (-c["length"], 0 if c["kind"] == "self" else 1, c["needle"]))
    return candidates


def extract_masks(
    text: str,
    candidates: list[dict[str, Any]],
    non_family_longer_names: list[str],
) -> list[dict[str, str]]:
    """
    在 text 中按词长降序贪心不重叠扫描候选词，输出去重且按词长降序排列的 masks。
    同时保护出现在正文中的“包含自身短名但属于非进化链其他宝可梦”的完整名称不被误截断
    （例如“地鼠”条目若提到“海地鼠”或“螺钉地鼠”）。
    """
    if not text:
        return []

    norm_text = normalize_for_match(text)
    assert len(norm_text) == len(text), "1-to-1 归一化必须保持长度一致"

    occupied = [False] * len(text)

    # 先保护非进化链、但名称包含自身短名的其他宝可梦完整名字区间（避免如把“海地鼠”误挖成“海██”）
    for guard_name in non_family_longer_names:
        start = 0
        while True:
            idx = norm_text.find(guard_name, start)
            if idx == -1:
                break
            end = idx + len(guard_name)
            for pos in range(idx, end):
                occupied[pos] = True
            start = end

    found: dict[tuple[str, str], dict[str, str]] = {}

    for cand in candidates:
        mode = cand["mode"]
        kind = cand["kind"]

        if mode in ("norm_zh", "norm_ja"):
            needle = cand["needle"]
            nlen = len(needle)
            start = 0
            while True:
                idx = norm_text.find(needle, start)
                if idx == -1:
                    break
                end = idx + nlen
                if not any(occupied[idx:end]):
                    for pos in range(idx, end):
                        occupied[pos] = True
                    exact_term = text[idx:end]
                    key = (exact_term, kind)
                    if key not in found:
                        found[key] = {"term": exact_term, "kind": kind}
                start = idx + 1
        else:
            regex: re.Pattern[str] = cand["regex"]
            for m in regex.finditer(text):
                idx, end = m.start(), m.end()
                if not any(occupied[idx:end]):
                    for pos in range(idx, end):
                        occupied[pos] = True
                    exact_term = text[idx:end]
                    # 英文名按小写去重，保留原文出现形式
                    key = (exact_term.lower(), kind)
                    if key not in found:
                        found[key] = {"term": exact_term, "kind": kind}

    result = list(found.values())
    result.sort(key=lambda item: (-len(item["term"]), 0 if item["kind"] == "self" else 1, item["term"]))
    return result


def simulate_mask_text(text: str, masks: list[dict[str, str]]) -> str:
    """模拟前端 segmentMaskedText 逻辑，按词长降序将 masks 替换为占位符，供自检断言使用。"""
    if not masks:
        return text
    ordered = sorted(masks, key=lambda m: -len(m["term"]))
    occupied = [False] * len(text)
    spans: list[tuple[int, int]] = []

    for token in ordered:
        term = token["term"]
        if not term:
            continue
        if is_ascii_word(term):
            escaped = re.escape(term)
            prefix = r"(?<![A-Za-z0-9])" if term[0].isascii() and term[0].isalnum() else ""
            suffix = r"(?![A-Za-z0-9])" if term[-1].isascii() and term[-1].isalnum() else ""
            pattern = re.compile(f"{prefix}{escaped}{suffix}", re.IGNORECASE)
            for m in pattern.finditer(text):
                s, e = m.start(), m.end()
                if not any(occupied[s:e]):
                    for pos in range(s, e):
                        occupied[pos] = True
                    spans.append((s, e))
        else:
            start = 0
            tlen = len(term)
            while True:
                idx = text.find(term, start)
                if idx == -1:
                    break
                end = idx + tlen
                if not any(occupied[idx:end]):
                    for pos in range(idx, end):
                        occupied[pos] = True
                    spans.append((idx, end))
                start = idx + 1

    spans.sort()
    out: list[str] = []
    cursor = 0
    for s, e in spans:
        out.append(text[cursor:s])
        out.append("【████】")
        cursor = e
    out.append(text[cursor:])
    return "".join(out)


def score_flavor(text: str, masks: list[dict[str, str]], is_special_only: bool) -> float:
    """为单条图鉴描述打分，优先常规形态、信息量适中、低遮罩占比的优质描述。"""
    length = len(text)
    score = 0.0

    # 常规形态强烈优先于纯地区/特殊形态描述
    if not is_special_only:
        score += 40.0

    # 适中长度（28~75 字信息量最饱满，既不空洞也不冗长）
    if 28 <= length <= 75:
        score += 25.0
    elif 18 <= length < 28 or 75 < length <= 105:
        score += 15.0
    else:
        score += 5.0

    # 有多句描绘（含逗号/句号细节）略微加分
    score += min(6.0, text.count("。") * 2.0 + text.count("，") * 1.0)

    # 避免遮罩词过多导致挖空后语义破碎
    mask_chars = sum(len(m["term"]) for m in masks)
    mask_ratio = mask_chars / max(length, 1)
    score -= mask_ratio * 35.0
    if any(m["kind"] == "self" for m in masks):
        score -= 3.0

    return score


def select_best_flavors(
    detail: dict[str, Any],
    candidates: list[dict[str, Any]],
    non_family_longer_names: list[str],
) -> list[dict[str, Any]]:
    """提取、清洗、去重并精选每只宝可梦至多 3 条跨世代优先的优质图鉴描述。"""
    by_gen_raw = detail.get("distributions", {}).get("flavorTextsByGen", []) or []

    dedup: dict[str, dict[str, Any]] = {}
    for gen_block in by_gen_raw:
        gen = int(gen_block.get("gen") or detail.get("generation") or 1)
        for entry in gen_block.get("entries", []) or []:
            raw_text = str(entry.get("text") or "")
            cleaned, is_special_only = extract_standard_flavor(raw_text)
            if len(cleaned) < 10 or len(cleaned) > 150:
                continue
            # 同文本去重，优先保留非特殊标记版本与最早出现世代
            existing = dedup.get(cleaned)
            if existing is None:
                masks = extract_masks(cleaned, candidates, non_family_longer_names)
                dedup[cleaned] = {
                    "gen": gen,
                    "text": cleaned,
                    "masks": masks,
                    "is_special_only": is_special_only,
                    "score": score_flavor(cleaned, masks, is_special_only),
                }
            else:
                if existing["is_special_only"] and not is_special_only:
                    existing["is_special_only"] = False
                    existing["score"] = score_flavor(cleaned, existing["masks"], False)
                if gen < existing["gen"]:
                    existing["gen"] = gen

    if not dedup:
        # 极端兜底：放宽上限重试（避免任何宝可梦 0 条图鉴描述）
        for gen_block in by_gen_raw:
            gen = int(gen_block.get("gen") or detail.get("generation") or 1)
            for entry in gen_block.get("entries", []) or []:
                cleaned, is_special_only = extract_standard_flavor(str(entry.get("text") or ""))
                if len(cleaned) >= 10 and cleaned not in dedup:
                    masks = extract_masks(cleaned, candidates, non_family_longer_names)
                    dedup[cleaned] = {
                        "gen": gen,
                        "text": cleaned,
                        "masks": masks,
                        "is_special_only": is_special_only,
                        "score": score_flavor(cleaned, masks, is_special_only),
                    }

    items = list(dedup.values())
    if not items:
        return []

    # 若存在常规形态文案，则过滤纯地区/特殊形态（除非不足以凑够且非必要）
    standard_items = [it for it in items if not it["is_special_only"]]
    pool = standard_items if standard_items else items

    # 每个世代先挑 1 条最高分代表
    best_per_gen: dict[int, dict[str, Any]] = {}
    for it in pool:
        g = it["gen"]
        if g not in best_per_gen or it["score"] > best_per_gen[g]["score"]:
            best_per_gen[g] = it

    selected: list[dict[str, Any]] = []
    selected_texts: set[str] = set()

    gen_keys = sorted(best_per_gen.keys())
    if len(gen_keys) >= MAX_FLAVORS_PER_POKEMON:
        # 不同世代优先：在所有可用世代中按等距抽样兼顾早/中/近期世代，同时偏向高分
        picked_gens = [
            gen_keys[0],
            gen_keys[len(gen_keys) // 2],
            gen_keys[-1],
        ]
        # 若等距代表与全场最高分世代不同，保留最高分并保证 3 个不同世代
        top_gen = max(gen_keys, key=lambda g: best_per_gen[g]["score"])
        if top_gen not in picked_gens:
            picked_gens[1] = top_gen
        for g in sorted(set(picked_gens)):
            it = best_per_gen[g]
            selected.append(it)
            selected_texts.add(it["text"])
    else:
        for g in gen_keys:
            it = best_per_gen[g]
            selected.append(it)
            selected_texts.add(it["text"])

    # 若不足 3 条，从剩余最高分候选中补足
    if len(selected) < MAX_FLAVORS_PER_POKEMON:
        remaining = sorted(
            [it for it in pool if it["text"] not in selected_texts],
            key=lambda it: (-it["score"], it["gen"], it["text"]),
        )
        for it in remaining:
            if len(selected) >= MAX_FLAVORS_PER_POKEMON:
                break
            selected.append(it)
            selected_texts.add(it["text"])

    selected.sort(key=lambda it: it["gen"])
    return [
        {"gen": it["gen"], "text": it["text"], "masks": it["masks"]}
        for it in selected[:MAX_FLAVORS_PER_POKEMON]
    ]


def build_quiz_bank() -> dict[str, Any]:
    with INDEX_PATH.open("r", encoding="utf-8") as f:
        index_items: list[dict[str, Any]] = json.load(f)

    by_id: dict[int, dict[str, Any]] = {int(item["id"]): item for item in index_items}
    details_by_id: dict[int, dict[str, Any]] = {}

    for item in index_items:
        pid = int(item["id"])
        padded = str(item["paddedId"])
        detail_path = POKEMON_DIR / f"{padded}.json"
        with detail_path.open("r", encoding="utf-8") as f:
            details_by_id[pid] = json.load(f)

    families = build_evolution_families(index_items, details_by_id)
    all_norm_names: list[tuple[int, str]] = [
        (int(item["id"]), normalize_for_match(str(item["nameZh"]))) for item in index_items
    ]

    entries: dict[str, dict[str, Any]] = {}
    trivia_pokemon_count = 0
    trivia_entry_count = 0
    flavor_entry_count = 0
    filtered_fragments = 0
    filtered_naming = 0

    for item in index_items:
        pid = int(item["id"])
        padded = str(item["paddedId"])
        detail = details_by_id[pid]
        profile = detail.get("profile") or {}
        evo_ids = families.get(pid, set())
        family_ids = evo_ids | {pid}

        # 找出所有“非进化链其他宝可梦”但名字包含了本家族成员短名的长名（防误截断）
        family_short_norms = {normalize_for_match(by_id[mid]["nameZh"]) for mid in family_ids}
        non_family_longer_names = sorted(
            {
                other_norm
                for other_id, other_norm in all_norm_names
                if other_id not in family_ids
                and any(short in other_norm and short != other_norm for short in family_short_norms)
            },
            key=len,
            reverse=True,
        )

        candidates = build_candidate_terms(pid, by_id, evo_ids)

        # 1. 清洗与过滤冷知识
        cleaned_trivia: list[dict[str, Any]] = []
        seen_trivia: set[str] = set()
        for raw_t in (detail.get("lore") or {}).get("trivia") or []:
            cleaned = clean_wiki_text(str(raw_t), preserve_newline=False)
            if not cleaned:
                continue
            if is_trivia_fragment(cleaned):
                filtered_fragments += 1
                continue
            if is_naming_or_etymology_trivia(cleaned):
                filtered_naming += 1
                continue
            if cleaned in seen_trivia:
                continue
            seen_trivia.add(cleaned)
            masks = extract_masks(cleaned, candidates, non_family_longer_names)
            cleaned_trivia.append({"text": cleaned, "masks": masks})

        # 2. 精选图鉴描述
        flavors = select_best_flavors(detail, candidates, non_family_longer_names)

        if cleaned_trivia:
            trivia_pokemon_count += 1
            trivia_entry_count += len(cleaned_trivia)
        flavor_entry_count += len(flavors)

        entries[str(pid)] = {
            "id": pid,
            "paddedId": padded,
            "generation": int(item["generation"]),
            "category": clean_wiki_text(str(item.get("category") or "")),
            "height": clean_wiki_text(str(profile.get("height") or "")),
            "weight": clean_wiki_text(str(profile.get("weight") or "")),
            "abilities": [clean_wiki_text(str(ab)) for ab in (item.get("abilities") or []) if str(ab).strip()],
            "hasLegacyCry": pid <= LEGACY_CRY_MAX_ID,
            "trivia": cleaned_trivia,
            "flavors": flavors,
        }

    bank = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "totalPokemon": len(index_items),
        "triviaPokemonCount": trivia_pokemon_count,
        "triviaEntryCount": trivia_entry_count,
        "flavorEntryCount": flavor_entry_count,
        "legacyCryMaxId": LEGACY_CRY_MAX_ID,
        "entries": entries,
    }

    verify_no_spoiler_leaks(bank, by_id, families)
    print(
        f"[quiz-bank] 清洗统计: 碎片过滤={filtered_fragments} 条, "
        f"纯译名/词源/学名梗过滤={filtered_naming} 条"
    )
    return bank


def verify_no_spoiler_leaks(
    bank: dict[str, Any],
    by_id: dict[int, dict[str, Any]],
    families: dict[int, set[int]],
) -> None:
    """全量防剧透自检断言：替换 masks 后，绝不残留自身简/繁体中文名、别名或英文名。"""
    all_norm_names = [(int(pid), normalize_for_match(str(it["nameZh"]))) for pid, it in by_id.items()]
    leaks: list[str] = []

    for pid_str, entry in bank["entries"].items():
        pid = int(pid_str)
        item = by_id[pid]
        self_zh_norms = [normalize_for_match(str(item["nameZh"]))] + [
            normalize_for_match(a) for a in EXTRA_ALIASES_BY_ID.get(pid, [])
        ]
        self_en = str(item.get("nameEn") or "").strip()
        self_ja = normalize_for_match(str(item.get("nameJa") or "").strip())

        family_ids = families.get(pid, set()) | {pid}
        guard_names = [
            other_norm
            for other_id, other_norm in all_norm_names
            if other_id not in family_ids and any(sn in other_norm and sn != other_norm for sn in self_zh_norms)
        ]

        en_re = None
        if self_en:
            escaped = re.escape(self_en)
            prefix = r"(?<![A-Za-z0-9])" if self_en[0].isascii() and self_en[0].isalnum() else ""
            suffix = r"(?![A-Za-z0-9])" if self_en[-1].isascii() and self_en[-1].isalnum() else ""
            en_re = re.compile(f"{prefix}{escaped}{suffix}", re.IGNORECASE)

        for bucket_name in ("trivia", "flavors"):
            for idx_item, row in enumerate(entry[bucket_name]):
                masked_text = simulate_mask_text(row["text"], row["masks"])
                norm_masked = normalize_for_match(masked_text)
                # 先剥离受保护的非进化链其他宝可梦长名（例如“海地鼠”），再检验是否残留自身名
                check_norm = norm_masked
                for gname in guard_names:
                    check_norm = check_norm.replace(gname, "【他宠】")

                for sn in self_zh_norms:
                    if sn and sn in check_norm:
                        leaks.append(
                            f"#{pid} {item['nameZh']} {bucket_name}[{idx_item}] 残留中文名({sn}): {masked_text}"
                        )
                if en_re and en_re.search(masked_text):
                    leaks.append(
                        f"#{pid} {item['nameZh']} {bucket_name}[{idx_item}] 残留英文名({self_en}): {masked_text}"
                    )
                if self_ja and self_ja in norm_masked:
                    leaks.append(
                        f"#{pid} {item['nameZh']} {bucket_name}[{idx_item}] 残留日文名({self_ja}): {masked_text}"
                    )

    if leaks:
        preview = "\n".join(leaks[:20])
        raise AssertionError(f"发现 {len(leaks)} 处防剧透泄露:\n{preview}")


def main() -> None:
    bank = build_quiz_bank()
    assert bank["totalPokemon"] == 1025, f"宝可梦总数应为 1025，实际为 {bank['totalPokemon']}"
    assert len(bank["entries"]) == 1025, f"entries 数量应为 1025，实际为 {len(bank['entries'])}"

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(bank, ensure_ascii=False, separators=(",", ":"))
    OUTPUT_PATH.write_text(serialized, encoding="utf-8")

    size_kb = OUTPUT_PATH.stat().st_size / 1024
    print(
        f"[quiz-bank] 已生成 {OUTPUT_PATH.relative_to(PROJECT_ROOT)} "
        f"({size_kb:.1f} KB) | totalPokemon={bank['totalPokemon']} | "
        f"triviaPokemonCount={bank['triviaPokemonCount']} | "
        f"triviaEntryCount={bank['triviaEntryCount']} | "
        f"flavorEntryCount={bank['flavorEntryCount']} | "
        f"全量防剧透断言通过 (0 泄露)"
    )


if __name__ == "__main__":
    main()
