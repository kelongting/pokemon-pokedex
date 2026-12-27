#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从现有离线图鉴数据（public/data/pokemon/*.json、pokedex-index.json、moves.json）
聚合构建两份轻量离线索引：
1. public/data/evolution-index.json（全量进化边结构化索引、分类标签、道具/招式提及与单机替代方案）
2. public/data/ev-yields.json（全量 1,025 只 + 30 个独立产出形态的努力值刷点与孵蛋基础索引）

仅使用 Python 标准库，可随时离线重复执行。
"""

from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"
POKEMON_DIR = DATA_DIR / "pokemon"
POKEDEX_INDEX_PATH = DATA_DIR / "pokedex-index.json"
MOVES_PATH = DATA_DIR / "moves.json"

OUT_EVOLUTION_INDEX_PATH = DATA_DIR / "evolution-index.json"
OUT_EV_YIELDS_PATH = DATA_DIR / "ev-yields.json"

# ---------------------------------------------------------------------------
# 繁简归一与源数据缺失 targetId 修复表
# ---------------------------------------------------------------------------
_TRAD_TO_SIMP = str.maketrans({
    "頑": "顽",
    "釘": "钉",
    "斬": "斩",
    "賀": "贺",
    "梟": "枭",
    "盜": "盗",
    "偵": "侦",
    "蠑": "蝾",
    "納": "纳",
    "灘": "滩",
    "闖": "闯",
    "館": "馆",
    "島": "岛",
    "橋": "桥",
    "園": "园",
    "洞": "洞",
    "濕": "湿",
    "嶺": "岭",
    "鎮": "镇",
    "區": "区",
    "灣": "湾",
    "峽": "峡",
    "處": "处",
    "關": "关",
    "門": "门",
    "廣": "广",
    "場": "场",
    "遺": "遗",
    "跡": "迹",
    "樓": "楼",
    "塔": "塔",
    "館": "馆",
    "宮": "宫",
    "殿": "殿",
    "臺": "台",
    "氣": "气",
    "陽": "阳",
    "陰": "阴",
    "極": "极",
    "寶": "宝",
    "夢": "梦",
    "傳": "传",
    "說": "说",
    "劍": "剑",
    "盾": "盾",
    "鑽": "钻",
    "燦": "灿",
    "歐": "欧",
    "阿": "阿",
    "爾": "尔",
    "藍": "蓝",
    "紅": "红",
    "綠": "绿",
    "黃": "黄",
    "銀": "银",
    "葉": "叶",
    "靈": "灵",
    "鎧": "铠",
    "護": "护",
    "飾": "饰",
    "鱗": "鳞",
    "覺": "觉",
    "鐵": "铁",
    "龍": "龙",
    "惡": "恶",
    "電": "电",
    "鋼": "钢",
    "飛": "飞",
    "蟲": "虫",
    "巖": "岩",
})

# 52poke 进化框中存在的繁体/旧译节点名称 -> 官方全国图鉴编号
NODE_NAME_ALIAS_TO_ID: dict[str, int] = {
    "顽皮雷弹": 101,
    "螺钉地鼠": 529,
    "迭失棺": 563,
    "死神棺": 563,
    "仆斩将军": 983,
    "仆刀将军": 983,
    "甲贺忍蛙": 658,
    "木木枭": 722,
    "夜盗火蜥": 757,
    "索侦虫": 824,
    "颤弦蝾螈": 849,
    "迭失板": 867,
    "死神板": 867,
    "厄鬼椪": 1017,
    "厄诡椪": 1017,
}

# 52poke 进化框中用于区分幼年/亲代的表格标注，不属于形态名
NON_FORM_ANNOTATIONS = {"幼年", "亲代"}

# 规范化顺序的 13 个进化分类标签
EVOLUTION_CATEGORY_ORDER: list[str] = [
    "level",
    "stone",
    "item-use",
    "item-hold",
    "trade",
    "friendship",
    "move",
    "time",
    "weather",
    "location",
    "gender",
    "party",
    "special",
]

# 10 种官方进化石（简体官译）
EVOLUTION_STONES: list[str] = [
    "火之石",
    "水之石",
    "雷之石",
    "叶之石",
    "月之石",
    "日之石",
    "光之石",
    "暗之石",
    "觉醒之石",
    "冰之石",
]

# 所有正作背包中存在的进化相关道具（按长度降序优先匹配，避免短词误截）
DIRECT_USE_ITEMS: list[str] = [
    "伽勒豆蔻手环",
    "伽勒豆蔻花圈",
    "破裂的茶壶",
    "缺损的茶壶",
    "凡作茶碗",
    "杰作茶碗",
    "酸酸苹果",
    "甜甜苹果",
    "蜜汁苹果",
    "咒术之铠",
    "庆祝之铠",
    "复合金属",
    "黑奇石",
    "泥炭块",
    "联系绳",
]

# 场景/重要道具（触发 item-use 分类但不放进 mentionedItems，避免点击 ItemDetailDialog 死链）
KEY_OR_SCENE_USE_ITEMS: list[str] = [
    "恶之挂轴",
    "水之挂轴",
]

HOLD_EVO_ITEMS: list[str] = [
    "电力增幅器",
    "熔岩增幅器",
    "王者之证",
    "龙之鳞片",
    "升级数据",
    "可疑补丁",
    "灵界之布",
    "深海之牙",
    "深海鳞片",
    "美丽鳞片",
    "泡沫奶油",
    "锐利之爪",
    "锐利之牙",
    "浑圆之石",
    "金属膜",
    "护具",
    "香袋",
]

EXTRA_EVO_ITEMS: list[str] = [
    "头领凭证",
    "精灵球",
]

ALCREMIE_SWEETS: list[str] = [
    "草莓糖饰",
    "爱心糖饰",
    "野莓糖饰",
    "幸运草糖饰",
    "花朵糖饰",
    "星星糖饰",
    "蝴蝶结糖饰",
]

ALL_KNOWN_EVO_ITEMS: list[str] = sorted(
    set(EVOLUTION_STONES + DIRECT_USE_ITEMS + HOLD_EVO_ITEMS + EXTRA_EVO_ITEMS),
    key=lambda x: (-len(x), x),
)

# ---------------------------------------------------------------------------
# 努力值与分布常量
# ---------------------------------------------------------------------------
STAT_ORDER: list[str] = ["hp", "atk", "def", "spa", "spd", "spe"]
STAT_ZH_TO_KEY: dict[str, str] = {
    "HP": "hp",
    "攻击": "atk",
    "防御": "def",
    "特攻": "spa",
    "特防": "spd",
    "速度": "spe",
}

# 标准版本词（按长度降序，用于从 availabilityByGen.rows[].versions 提取干净的版本名）
CANONICAL_VERSIONS: list[str] = [
    "Let's Go！皮卡丘",
    "Let's Go！伊布",
    "欧米加红宝石",
    "阿尔法蓝宝石",
    "传说 阿尔宙斯",
    "传说 Z-A",
    "究极之日",
    "究极之月",
    "晶灿钻石",
    "明亮珍珠",
    "红宝石",
    "蓝宝石",
    "绿宝石",
    "水晶版",
    "皮卡丘",
    "火红",
    "叶绿",
    "钻石",
    "珍珠",
    "白金",
    "心金",
    "魂银",
    "太阳",
    "月亮",
    "黑2",
    "白2",
    "X",
    "Y",
    "红",
    "绿",
    "蓝",
    "金",
    "银",
    "黑",
    "白",
    "剑",
    "盾",
    "朱",
    "紫",
]

# 不可野外刷努力值的行关键词（排除“不存在/传入/活动/仅进化/赠送/交换/孵化/复活”）
NON_WILD_NOTE_PATTERNS = (
    "不存在",
    "暂无获得方式",
    "通过其他软件",
    "传入",
    "相关活动",
    "仅可由",
    "孵化获得",
    "连接交换",
    "不可获得",
    "配信",
    "神奇卡片",
    "通过进化",
    "由蛋孵化",
    "最初的伙伴",
    "3选1",
)
NON_WILD_METHOD_SUBSTRINGS = (
    "赠送",
    "交换",
    "复活",
    "成为伙伴",
    "活动",
    "进化",
    "生蛋",
    "孵化",
    "购买",
    "兑换",
    "奖品",
    "获取蛋",
    "领取",
)


def normalize_zh(text: str) -> str:
    return (text or "").translate(_TRAD_TO_SIMP).strip()


def clean_spaces_zh(text: str) -> str:
    """清理中英文混排和全角括号内部多余空白。"""
    s = normalize_zh(text)
    s = re.sub(r"\s+", " ", s).strip()
    # 移除箭头残渣
    s = re.sub(r"\s*[←→]\s*$", "", s).strip()
    # 清理全角括号内首尾多余空格及中文标点附近不必要空格
    s = re.sub(r"（\s+", "（", s)
    s = re.sub(r"\s+）", "）", s)
    s = re.sub(r"\s+([，、。；：？！／])", r"\1", s)
    s = re.sub(r"([，、。；：？！／])\s+", r"\1", s)
    s = re.sub(r"《\s+", "《", s)
    s = re.sub(r"\s+》", "》", s)
    return s.strip()


def tighten_zh_readability(text: str) -> str:
    """去除中文汉字之间及汉字与全角括号之间的 52poke 抓取冗余空格，保留英文短语空格。"""
    s = clean_spaces_zh(text)
    # 反复折叠：中文/数字/全角符号 与 中文/全角括号 之间的多余单空格
    # 保留 '等级 20以上' -> '等级20以上'，'使用 雷之石 （在 阿罗拉地区）' -> '使用雷之石（在阿罗拉地区）'
    for _ in range(4):
        s = re.sub(r"([\u4e00-\u9fff》）])\s+([\u4e00-\u9fff《（])", r"\1\2", s)
        s = re.sub(r"([\u4e00-\u9fff])\s+(\d)", r"\1\2", s)
        s = re.sub(r"(\d)\s+([\u4e00-\u9fff])", r"\1\2", s)
    # 恢复两个独立并列方案间的分隔感（如 '提升等级使用' -> '提升等级 / 使用' 仅在明确双轨时；保持忠实原文只需微隔）
    s = re.sub(r"提升等级(?=使用)", "提升等级 / ", s)
    s = re.sub(r"连接交换(?=使用)", "连接交换 / ", s)
    s = re.sub(r"连接交换(?=携带)", "连接交换 / ", s)
    s = re.sub(r"提升等级(?=携带)", "提升等级 / ", s)
    s = re.sub(r"（夜晚）(?=等级)", "（夜晚） / ", s)
    s = re.sub(r"（夜晚）(?=使用)", "（夜晚） / ", s)
    s = re.sub(r"（白天）(?=使用)", "（白天） / ", s)
    s = re.sub(r"（在其他地区）(?=等级)", "（在其他地区） / ", s)
    s = re.sub(r"（第七世代）(?=使用)", "（第七世代） / ", s)
    s = re.sub(r"查看(恶之挂轴|水之挂轴)使用", r"查看\1 / 使用", s)
    return s.strip()


def clean_evolution_condition(raw: str) -> str:
    """
    清洗 52poke 进化框条件文本：
    - 去除反向生蛋箭头的脏尾（`携带 XX薰香 生蛋 生蛋`、`生蛋`）；
    - 规范繁简与多余空白；
    - 折叠中文内部多余空格并清晰分隔双轨进化方案。
    """
    s = clean_spaces_zh(raw)
    # 剔除反向生蛋尾注（例：'携带 悠闲薰香 生蛋 生蛋'、'生蛋'）
    s = re.sub(r"(?:\s*携带\s*\S+薰香)?(?:\s*生蛋)+$", "", s).strip()
    return tighten_zh_readability(s)


def normalize_form_label(raw_form: str | None) -> str | None:
    if not raw_form:
        return None
    f = clean_spaces_zh(raw_form)
    if not f or f in NON_FORM_ANNOTATIONS:
        return None
    # 统一特殊岩狗狗展示形态名
    if f.startswith("特殊岩狗狗"):
        return "特殊岩狗狗（特性为我行我素）"
    # 清除括号外多余空格，如 '帕底亚的样子 （ 斗战种 ）'
    f = re.sub(r"\s+（", "（", f)
    return f


def resolve_node_identity(
    node: dict[str, Any],
    dex_by_id: dict[int, dict[str, Any]],
    dex_by_name: dict[str, dict[str, Any]],
) -> tuple[int, str, str | None, list[str]]:
    raw_name = clean_spaces_zh(node.get("name", ""))
    target_id = node.get("targetId")
    if isinstance(target_id, int) and target_id in dex_by_id:
        pid = target_id
    elif raw_name in NODE_NAME_ALIAS_TO_ID:
        pid = NODE_NAME_ALIAS_TO_ID[raw_name]
    elif raw_name in dex_by_name:
        pid = int(dex_by_name[raw_name]["id"])
    else:
        raise ValueError(f"无法解析进化节点全国图鉴编号: {node!r}")

    dex_entry = dex_by_id[pid]
    name_zh = dex_entry["nameZh"]
    form = normalize_form_label(node.get("form"))
    types = [normalize_zh(t) for t in (node.get("types") or dex_entry.get("types") or []) if t]
    return pid, name_zh, form, types


def choose_parent_node(
    to_id: int,
    to_form: str | None,
    condition: str,
    prev_nodes: list[dict[str, Any]],
) -> tuple[dict[str, Any], str | None]:
    """
    为多父节点进化层精确匹配父节点（处理全部 36 棵多父节点树，零误连）。
    返回 (matched_parent_node, adjusted_to_form)。
    """
    # 过滤掉 52poke 进化树中错误混入的不能进化占位节点（如 #216 树中的 901 月月熊·赫月）
    valid_prev = [
        p for p in prev_nodes
        if not (p["pid"] == 901 and p["form"] == "赫月")
    ]
    if not valid_prev:
        valid_prev = prev_nodes

    adjusted_to_form = to_form

    def find_by(pid: int, form: str | None = "__ANY__") -> dict[str, Any] | None:
        for p in valid_prev:
            if p["pid"] != pid:
                continue
            if form == "__ANY__" or p["form"] == form:
                return p
        return None

    # 1. 显式特殊分支规则（处理地区形态跨物种进化、多形态分支、多茧进化等）
    if to_id in (80, 199):  # 呆壳兽 / 呆呆王
        if "伽勒豆蔻" in condition:
            adjusted_to_form = "伽勒尔的样子"
            matched = find_by(79, "伽勒尔的样子")
            if matched:
                return matched, adjusted_to_form
        else:
            matched = find_by(79, None)
            if matched:
                return matched, adjusted_to_form

    explicit_parent_map: dict[tuple[int, str | None], tuple[int, str | None]] = {
        (863, None): (52, "伽勒尔的样子"),          # 伽勒尔喵喵 -> 喵头目
        (865, None): (83, "伽勒尔的样子"),          # 伽勒尔大葱鸭 -> 葱游兵
        (866, None): (122, "伽勒尔的样子"),         # 伽勒尔魔墙人偶 -> 踏冰人偶
        (195, None): (194, None),                  # 乌波 -> 沼王
        (980, None): (194, "帕底亚的样子"),         # 帕底亚乌波 -> 土王
        (904, None): (211, "洗翠的样子"),           # 洗翠千针鱼 -> 万针鱼
        (461, None): (215, None),                  # 狃拉 -> 玛狃拉
        (903, None): (215, "洗翠的样子"),           # 洗翠狃拉 -> 大狃拉
        (864, None): (222, "伽勒尔的样子"),         # 伽勒尔太阳珊瑚 -> 魔灵珊瑚
        (862, None): (264, "伽勒尔的样子"),         # 伽勒尔直冲熊 -> 堵拦熊
        (267, None): (266, None),                  # 甲壳茧 -> 狩猎凤蝶
        (269, None): (268, None),                  # 盾甲茧 -> 毒粉蛾
        (563, None): (562, None),                  # 哭哭面具 -> 死神棺
        (867, None): (562, "伽勒尔的样子"),         # 伽勒尔哭哭面具 -> 死神板
        (1019, None): (1011, None),                # 裹蜜虫 -> 蜜集大蛇
        (745, "白昼的样子"): (744, None),
        (745, "黑夜的样子"): (744, None),
        (745, "黄昏的样子"): (744, "特殊岩狗狗（特性为我行我素）"),
        (1013, "凡作的样子"): (1012, "冒牌货的样子"),
        (1013, "杰作的样子"): (1012, "高档货的样子"),
    }

    if (to_id, adjusted_to_form) in explicit_parent_map:
        want_pid, want_form = explicit_parent_map[(to_id, adjusted_to_form)]
        matched = find_by(want_pid, want_form) or find_by(want_pid)
        if matched:
            return matched, adjusted_to_form

    # 野蛮鲈鱼 -> 幽尾玄鱼（仅白条纹的样子可进化）
    if to_id == 902:
        matched = find_by(550, "白条纹的样子")
        if matched:
            return matched, adjusted_to_form

    # 结草儿（任意蓑衣雄性）-> 绅士蛾：统一归并到不限蓑衣的通用结草儿父节点
    if to_id == 414:
        base = dict(valid_prev[0])
        base["form"] = None
        return base, adjusted_to_form

    # 2. 唯一父节点直接返回
    if len(valid_prev) == 1:
        return valid_prev[0], adjusted_to_form

    # 3. 通用形态严格对齐（阿罗拉->阿罗拉、伽勒尔->伽勒尔、洗翠->洗翠、西海->西海、赝品->赝品等）
    for p in valid_prev:
        if p["form"] == adjusted_to_form:
            return p, adjusted_to_form

    # 4. 默认退回到无形态父节点或首个合法父节点
    for p in valid_prev:
        if p["form"] is None:
            return p, adjusted_to_form
    return valid_prev[0], adjusted_to_form


def extract_mentioned_items(condition: str) -> list[str]:
    """精准提取进化条件中提及的背包/进化道具官方简体中文名。"""
    found: list[str] = []
    # 常规进化道具与进化石匹配
    for item_name in ALL_KNOWN_EVO_ITEMS:
        if item_name in condition and item_name not in found:
            found.append(item_name)

    # 小仙奶携带「糖饰」旋转 -> 展开为全部 7 种具体糖饰道具，确保外键精准命中道具百科
    if "糖饰" in condition and not any(sw in found for sw in ALCREMIE_SWEETS):
        found.extend(ALCREMIE_SWEETS)

    return found


def extract_mentioned_moves(condition: str, move_names_sorted: list[str]) -> list[str]:
    """从进化条件中精准提取提及的招式中文名（100% 校验存在于 moves.json）。"""
    found: list[str] = []
    # 仅在明确出现「学会 / 使出」招式语境时匹配，防止普通名词碰撞招式名
    if not any(kw in condition for kw in ("学会", "使出")):
        return found

    # 先截取「学会...时」或「使出...」后的核心片段再按长度降序匹配 moves.json 官方名
    segments: list[str] = []
    for pat in (
        r"学会([^，。、（(]+?)时",
        r"使出(?:20次)?([^，。、（(]+)",
    ):
        for m in re.finditer(pat, condition):
            segments.append(m.group(1))

    for seg in segments:
        if "属性" in seg and "招式" in seg:
            continue
        for mv in move_names_sorted:
            if mv in seg and mv not in found:
                found.append(mv)
                break

    return found


def detect_single_player_alt(
    condition: str,
    categories: list[str],
    mentioned_items: list[str],
) -> str | None:
    """标注通讯进化在单机作品中是否有免通讯替代进化方式。"""
    if "trade" not in categories:
        return None
    if "联系绳" in condition:
        return "在《宝可梦传说 阿尔宙斯》中可直接对其使用「联系绳」单机进化，无需通讯交换。"
    if ("传说阿尔宙斯" in condition or "传说 阿尔宙斯" in condition) and "使用" in condition:
        hold_item = next((it for it in mentioned_items if it in HOLD_EVO_ITEMS), None)
        if hold_item:
            return f"在《宝可梦传说 阿尔宙斯》中可直接对其使用「{hold_item}」单机进化，无需通讯交换。"
    if "美丽度" in condition:
        return "在支持华丽大赛状态的单机作品（如红蓝绿宝石、珍钻白金、ORAS、BDSP）中，将美丽度提升至 170 以上后升级即可进化，无需通讯交换。"
    return None


def classify_evolution_condition(
    condition: str,
    from_form: str | None,
    mentioned_items: list[str],
    mentioned_moves: list[str],
) -> list[str]:
    """将进化条件归类为 13 个正交多标签分类。"""
    cats: set[str] = set()

    # 1. 等级门槛（含明确数字等级如 '等级 16以上' 或 '达到25以上'）
    if re.search(r"等级\s*(?:通过对战达到)?\s*\d+", condition):
        cats.add("level")

    # 2. 进化石
    if any(st in mentioned_items for st in EVOLUTION_STONES):
        cats.add("stone")

    # 3. 道具使用（非进化石的「使用 XX」，含传说阿尔宙斯直用及挂轴/茶壶/苹果/铠甲/联系绳等）
    if re.search(r"使用\s*\S+", condition):
        used_non_stone = any(
            (it in condition and it not in EVOLUTION_STONES)
            for it in (DIRECT_USE_ITEMS + KEY_OR_SCENE_USE_ITEMS + HOLD_EVO_ITEMS)
        )
        if used_non_stone:
            cats.add("item-use")

    # 4. 携带道具（排除“击倒3只携带头领凭证的劈斩司令”这类由对手携带的特例，该类归 special）
    if "携带" in condition and "击倒" not in condition:
        cats.add("item-hold")

    # 5. 通讯交换
    if "连接交换" in condition:
        cats.add("trade")

    # 6. 亲密度 / 友好度
    if "亲密度" in condition or "友好度" in condition:
        cats.add("friendship")

    # 7. 习得 / 使出特定招式（含仙子伊布“学会妖精属性招式”）
    if mentioned_moves or ("学会" in condition and "招式" in condition):
        cats.add("move")

    # 8. 昼夜 / 黄昏 / 满月时间
    if any(kw in condition for kw in ("白天", "夜晚", "黄昏", "满月")):
        cats.add("time")

    # 9. 天气
    if any(kw in condition for kw in ("下雨", "大雨", "雷雨", "雾")):
        cats.add("weather")

    # 10. 特定地点 / 磁场 / 岩石 / 地区差异
    if any(
        kw in condition
        for kw in (
            "苔岩",
            "冻石",
            "特殊磁场",
            "拉纳基拉山",
            "沙尘洼地",
            "库流水路",
            "阿罗拉地区",
            "伽勒尔地区",
            "洗翠地区",
            "究极空间",
            "在其他地区",
        )
    ):
        cats.add("location")

    # 11. 性别限定
    if "雄性" in condition or "雌性" in condition:
        cats.add("gender")

    # 12. 队伍特定成员 / 属性 / 空位
    if "同行" in condition or "空位" in condition:
        cats.add("party")

    # 13. 特殊操作与机制
    special_keywords = (
        "倒置主机",
        "行走1000步",
        "击中要害",
        "受到至少49伤害",
        "反作用力伤害",
        "击倒3只",
        "索财灵的硬币",
        "原地旋转",
        "联机游玩",
        "攻击 < 防御",
        "攻击 = 防御",
        "攻击 > 防御",
        "性格",
        "随机",
        "概率",
        "可能性",
        "美丽度",
        "特定版本",
        "《太阳》",
        "《月亮》",
        "查看",
        "美录坦的糖果",
        "迅疾",
        "累计攻击20个目标",
        "使出20次",
        "包包中有",
        "小嘴蜗",
        "盖盖虫",
    )
    if any(kw in condition for kw in special_keywords) or (
        from_form and "我行我素" in from_form
    ):
        cats.add("special")

    # 兜底：若仍为空且包含提升等级则归 level
    if not cats and "等级" in condition:
        cats.add("level")

    return [c for c in EVOLUTION_CATEGORY_ORDER if c in cats]


def make_edge_id(
    from_id: int,
    from_form: str | None,
    to_id: int,
    to_form: str | None,
) -> str:
    left = f"{from_id}:{from_form}" if from_form else str(from_id)
    right = f"{to_id}:{to_form}" if to_form else str(to_id)
    return f"{left}->{right}"


def score_condition_completeness(cond: str) -> tuple[int, int, int]:
    """同一条进化边在不同文件出现略有差异的文本时，择优保留最完整规范的版本。"""
    # 偏好含“在不陷入濒死”而非“不计造成自己”，偏好“概率”而非“可能性”，偏好更完整无多余括号分段的表述
    score = 0
    if "概率" in cond:
        score += 2
    if "在不陷入" in cond:
        score += 2
    # 毒电婴在 #848 中性格用单个括号列出，比 #849 拆成三个括号更自然
    paren_count = cond.count("（")
    return (score, -paren_count, len(cond))


def build_evolution_index(
    pokemon_files: list[Path],
    dex_by_id: dict[int, dict[str, Any]],
    dex_by_name: dict[str, dict[str, Any]],
    move_names_sorted: list[str],
) -> dict[str, Any]:
    raw_edges: dict[str, dict[str, Any]] = {}
    scanned_nodes = 0

    for fp in pokemon_files:
        data = json.loads(fp.read_text(encoding="utf-8"))
        nodes = (data.get("evolution") or {}).get("nodes") or []
        scanned_nodes += len(nodes)
        if not nodes:
            continue

        # 规范化当前进化树的所有节点并按 stage 分组
        by_stage: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for n in nodes:
            pid, name_zh, form, types = resolve_node_identity(n, dex_by_id, dex_by_name)
            cond_raw = n.get("conditionFromPrev") or ""
            cond_clean = clean_evolution_condition(cond_raw) if cond_raw else ""
            by_stage[int(n["stage"])].append({
                "stage": int(n["stage"]),
                "pid": pid,
                "nameZh": name_zh,
                "form": form,
                "types": types,
                "condition": cond_clean,
            })

        for st in sorted(by_stage.keys()):
            if st <= 0:
                continue
            prev_nodes = by_stage.get(st - 1) or []
            if not prev_nodes:
                continue

            for to_node in by_stage[st]:
                cond = to_node["condition"]
                if not cond:
                    continue
                parent, adjusted_to_form = choose_parent_node(
                    to_node["pid"],
                    to_node["form"],
                    cond,
                    prev_nodes,
                )
                # 防止自环异常
                if parent["pid"] == to_node["pid"] and parent["form"] == adjusted_to_form:
                    continue

                edge_id = make_edge_id(
                    parent["pid"],
                    parent["form"],
                    to_node["pid"],
                    adjusted_to_form,
                )

                # 对伽勒尔呆壳兽/呆呆王若来源文件缺失属性，按形态从 pokedex-index 补齐
                to_types = to_node["types"]
                if adjusted_to_form and to_node["form"] is None:
                    dex_to = dex_by_id[to_node["pid"]]
                    for fm in dex_to.get("forms") or []:
                        if fm.get("name", "").startswith("伽勒尔") and "伽勒尔" in adjusted_to_form:
                            to_types = fm.get("types") or to_types
                            break

                candidate = {
                    "id": edge_id,
                    "fromId": parent["pid"],
                    "fromNameZh": parent["nameZh"],
                    "fromForm": parent["form"],
                    "fromTypes": parent["types"],
                    "toId": to_node["pid"],
                    "toNameZh": to_node["nameZh"],
                    "toForm": adjusted_to_form,
                    "toTypes": to_types,
                    "condition": cond,
                }

                existing = raw_edges.get(edge_id)
                if existing is None:
                    raw_edges[edge_id] = candidate
                else:
                    if score_condition_completeness(cond) > score_condition_completeness(
                        existing["condition"]
                    ):
                        existing["condition"] = cond
                    if not existing["fromTypes"] and candidate["fromTypes"]:
                        existing["fromTypes"] = candidate["fromTypes"]
                    if not existing["toTypes"] and candidate["toTypes"]:
                        existing["toTypes"] = candidate["toTypes"]

    # 补充分类、提及道具、提及招式、单机替代方案与 isSpecial
    edges: list[dict[str, Any]] = []
    category_counts: dict[str, int] = {c: 0 for c in EVOLUTION_CATEGORY_ORDER}
    special_count = 0

    for rec in sorted(
        raw_edges.values(),
        key=lambda e: (e["fromId"], e["fromForm"] or "", e["toId"], e["toForm"] or ""),
    ):
        cond = rec["condition"]
        mentioned_items = extract_mentioned_items(cond)
        mentioned_moves = extract_mentioned_moves(cond, move_names_sorted)
        categories = classify_evolution_condition(
            cond,
            rec["fromForm"],
            mentioned_items,
            mentioned_moves,
        )
        single_player_alt = detect_single_player_alt(cond, categories, mentioned_items)
        # 仅当 categories 为纯 ['level']（不附带时间/地点/性别/道具/特殊条件）时为普通升级进化
        is_special = categories != ["level"]

        for c in categories:
            category_counts[c] += 1
        if is_special:
            special_count += 1

        edge_obj: dict[str, Any] = {
            "id": rec["id"],
            "fromId": rec["fromId"],
            "fromNameZh": rec["fromNameZh"],
            "fromTypes": rec["fromTypes"],
            "toId": rec["toId"],
            "toNameZh": rec["toNameZh"],
            "toTypes": rec["toTypes"],
            "condition": cond,
            "categories": categories,
            "mentionedItems": mentioned_items,
            "mentionedMoves": mentioned_moves,
            "isSpecial": is_special,
        }
        if rec["fromForm"]:
            edge_obj["fromForm"] = rec["fromForm"]
        if rec["toForm"]:
            edge_obj["toForm"] = rec["toForm"]
        if single_player_alt:
            edge_obj["singlePlayerAlt"] = single_player_alt

        edges.append(edge_obj)

    return {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sourceNodesScanned": scanned_nodes,
        "totalEdges": len(edges),
        "specialEdgesCount": special_count,
        "regularLevelEdgesCount": len(edges) - special_count,
        "categoryCounts": category_counts,
        "edges": edges,
    }


# ---------------------------------------------------------------------------
# 2. 培育与刷 EV 轻量离线索引（ev-yields.json）
# ---------------------------------------------------------------------------
def parse_ev_yield(raw: str) -> dict[str, int]:
    res = {k: 0 for k in STAT_ORDER}
    if not raw:
        return res
    text = normalize_zh(raw)
    for m in re.finditer(r"(HP|攻击|防御|特攻|特防|速度)\s*\+\s*(\d+)", text):
        key = STAT_ZH_TO_KEY[m.group(1)]
        res[key] += int(m.group(2))
    return res


def parse_hatch_cycles(raw: str) -> int | None:
    if not raw:
        return None
    m = re.search(r"(\d+)\s*孵化周期", raw)
    return int(m.group(1)) if m else None


def extract_version_tokens(raw_versions: str) -> list[str]:
    """将 '剑 盾 晶灿钻石 明亮珍珠' 这类版本串稳定拆分为标准版本名列表。"""
    s = clean_spaces_zh(raw_versions)
    if not s:
        return []
    found: list[str] = []
    # 按长度降序替换占位，避免 '红宝石' 被 '红' 重复匹配
    remaining = s
    matched_spans: list[tuple[int, str]] = []
    for ver in CANONICAL_VERSIONS:
        idx = remaining.find(ver)
        while idx != -1:
            matched_spans.append((idx, ver))
            remaining = remaining[:idx] + (" " * len(ver)) + remaining[idx + len(ver):]
            idx = remaining.find(ver)
    matched_spans.sort(key=lambda x: x[0])
    for _, ver in matched_spans:
        if ver not in found:
            found.append(ver)
    return found


def simplify_location_snippet(raw_loc: str, raw_note: str) -> str:
    """提取简短可读的代表刷怪地点摘要（最多 1–2 个地点，控制总体积在 110 KB 内）。"""
    src = clean_spaces_zh(raw_loc)
    if not src:
        # 部分剑盾/朱紫表格在 location 为空时将具体地图或结晶写在 note 中
        note = clean_spaces_zh(raw_note)
        if note and not any(p in note for p in NON_WILD_NOTE_PATTERNS):
            src = note

    if not src:
        return ""

    # 去除括号里的冗长注记
    src = re.sub(r"（[^）]*）", "", src)
    src = re.sub(r"\([^)]*\)", "", src)
    src = re.sub(r"\s+", " ", src).strip()

    # 按中文逗号、顿号、分号切分，取前 2 个简洁地点
    parts = [p.strip(" ，、；。·") for p in re.split(r"[，、；/]", src) if p.strip(" ，、；。·")]
    clean_parts: list[str] = []
    for p in parts:
        # 剔除天气/星期/遇敌方式后缀噪音，折叠中文间多余空格
        p = re.sub(
            r"\s+(?:所有天气|晴天|阴天|雨天|雷雨|下雪|暴风雪|日晒|沙暴|大雾|随机|可见|雨|晴|阴|雪|雾|沙|雷|暴|一|二|三|四|五|六|日)(?:\s+(?:晴天|阴天|雨天|雷雨|下雪|暴风雪|日晒|沙暴|大雾|随机|可见|雨|晴|阴|雪|雾|沙|雷|暴))*$",
            "",
            p,
        ).strip()
        p = re.sub(r"([\u4e00-\u9fff])(?:雨|晴|阴|雪|雾|沙)$", r"\1", p) if p.endswith(("湖雪", "洼地沙", "丘陵沙")) else p
        p = re.sub(r"([\u4e00-\u9fff])\s+([\u4e00-\u9fff])", r"\1\2", p)
        if not p:
            continue
        if len(p) > 12:
            p = p[:12]
        if p not in clean_parts:
            clean_parts.append(p)
        if len(clean_parts) >= 2:
            break

    return "、".join(clean_parts)


def is_wild_farmable_row(row: dict[str, Any]) -> bool:
    versions = clean_spaces_zh(row.get("versions", ""))
    location = clean_spaces_zh(row.get("location", ""))
    method = clean_spaces_zh(row.get("method", ""))
    note = clean_spaces_zh(row.get("note", ""))

    if not versions:
        return False
    if any(p in note for p in NON_WILD_NOTE_PATTERNS):
        return False
    if any(p in method for p in NON_WILD_NOTE_PATTERNS):
        return False
    if any(kw in method for kw in NON_WILD_METHOD_SUBSTRINGS):
        return False
    if "霸主宝可梦" in versions:
        return False

    # 至少有明确地点、或 note 中包含可刷场所/巢穴/结晶/区域
    if location:
        return True
    if note and any(
        kw in note for kw in ("区", "山", "湖", "海", "岛", "路", "森", "洞", "原", "湾", "地", "林", "巢穴", "结晶", "狩猎", "小径", "荒野")
    ):
        return True
    return False


def infer_form_min_gen(form_key: str, form_name: str) -> int:
    fk = (form_key or "").lower()
    if "alola" in fk or "阿罗拉" in form_name:
        return 7
    if "galar" in fk or "伽勒尔" in form_name:
        return 8
    if "hisui" in fk or "洗翠" in form_name:
        return 8
    if "paldea" in fk or "帕底亚" in form_name:
        return 9
    return 1


def build_versions_by_gen(
    availability_by_gen: list[dict[str, Any]],
    form_name_hint: str | None = None,
    min_gen: int = 1,
) -> dict[str, list[str]]:
    """
    提取按世代分组的可刷版本与代表地点摘要：
    格式为 `Record<genStr, string[]>`，每项形如 `"朱/紫：东第1区、南第1区"` 或 `"剑/盾"`。
    冒号前严格为 `/` 分隔的标准版本名，便于零误匹配筛选；冒号后为精炼代表地点。
    """
    result: dict[str, list[str]] = {}
    for gen_block in availability_by_gen:
        gen_num = gen_block.get("gen")
        if not isinstance(gen_num, int) or gen_num < min_gen:
            continue
        rows = gen_block.get("rows") or []

        # 按版本组合聚合（优先保留野外明雷/暗雷地点，次选巢穴/结晶）
        # key: tuple(versions) -> (priority, loc_snippet)
        # priority: 0 = 有真实野外 location；1 = note 补充地点；2 = 巢穴/结晶
        ver_groups: dict[tuple[str, ...], tuple[int, str]] = {}

        for r in rows:
            # 若存在形态过滤且行有明确 form 标签，仅在匹配时保留
            row_form = clean_spaces_zh(r.get("form", ""))
            if form_name_hint and row_form:
                if (
                    ("阿罗拉" in form_name_hint and "阿罗拉" not in row_form)
                    or ("伽勒尔" in form_name_hint and "伽勒尔" not in row_form)
                    or ("洗翠" in form_name_hint and "洗翠" not in row_form)
                    or ("帕底亚" in form_name_hint and "帕底亚" not in row_form)
                ):
                    continue

            if not is_wild_farmable_row(r):
                continue

            ver_tokens = extract_version_tokens(r.get("versions", ""))
            if not ver_tokens:
                continue

            raw_loc = clean_spaces_zh(r.get("location", ""))
            raw_note = clean_spaces_zh(r.get("note", ""))
            loc_snip = simplify_location_snippet(raw_loc, raw_note)

            if raw_loc:
                prio = 0
            elif "巢穴" in raw_note or "结晶" in raw_note:
                prio = 2
            else:
                prio = 1

            vkey = tuple(ver_tokens)
            prev = ver_groups.get(vkey)
            if prev is None or prio < prev[0] or (prio == prev[0] and not prev[1] and loc_snip):
                ver_groups[vkey] = (prio, loc_snip)

        if not ver_groups:
            continue

        # 合并同世代里完全覆盖/冗余的低优先级项（若某版本已在更优野外组出现，则不再重复输出它的巢穴/结晶行）
        entries: list[str] = []
        covered_versions: set[str] = set()
        # 优先按 prio 升序、版本数降序处理
        ordered = sorted(ver_groups.items(), key=lambda kv: (kv[1][0], -len(kv[0]), kv[0]))
        for vtuple, (prio, loc_snip) in ordered:
            uncovered = [v for v in vtuple if v not in covered_versions]
            if not uncovered:
                continue
            ver_label = "/".join(uncovered)
            if loc_snip:
                entries.append(f"{ver_label}：{loc_snip}")
            else:
                entries.append(ver_label)
            covered_versions.update(uncovered)
            # 每个世代最多保留 2 条紧凑条目，严格控制索引体积
            if len(entries) >= 2:
                break

        if entries:
            result[str(gen_num)] = entries

    return result


def compute_ev_summary(ev_map: dict[str, int]) -> tuple[int, bool, str]:
    total = sum(ev_map.values())
    non_zero = [k for k in STAT_ORDER if ev_map[k] > 0]
    is_pure = len(non_zero) == 1
    primary = max(STAT_ORDER, key=lambda k: (ev_map[k], -STAT_ORDER.index(k)))
    return total, is_pure, primary


def build_ev_yields_index(
    pokemon_files: list[Path],
    dex_by_id: dict[int, dict[str, Any]],
) -> dict[str, Any]:
    records: list[dict[str, Any]] = []
    pure_count = 0
    form_variant_count = 0

    for fp in pokemon_files:
        data = json.loads(fp.read_text(encoding="utf-8"))
        pid = int(data["id"])
        padded_id = data["paddedId"]
        name_zh = data["nameZh"]
        dex_item = dex_by_id[pid]
        prof = data.get("profile") or {}
        avail = (data.get("distributions") or {}).get("availabilityByGen") or []

        base_ev_str = prof.get("evYield", "")
        base_ev = parse_ev_yield(base_ev_str)
        total_ev, is_pure, primary_stat = compute_ev_summary(base_ev)
        hatch_cycles = parse_hatch_cycles(prof.get("hatchCycles", ""))
        egg_groups = [normalize_zh(g) for g in (prof.get("eggGroups") or dex_item.get("eggGroups") or [])]
        gender_ratio = normalize_zh(prof.get("genderRatio") or dex_item.get("genderRatio") or "")
        versions_by_gen = build_versions_by_gen(avail)

        if is_pure:
            pure_count += 1

        records.append({
            "id": pid,
            "paddedId": padded_id,
            "nameZh": name_zh,
            "mediaId": pid,
            "types": dex_item.get("types") or data.get("types") or [],
            "evYield": base_ev,
            "totalEv": total_ev,
            "isPure": is_pure,
            "primaryStat": primary_stat,
            "hatchCycles": hatch_cycles,
            "eggGroups": egg_groups,
            "genderRatio": gender_ratio,
            "versionsByGen": versions_by_gen,
        })

        # 扫描具有独立努力值产出的非默认形态（30 个）
        for fm in data.get("forms") or []:
            fev_str = fm.get("evYield", "")
            if not fev_str or fev_str == base_ev_str:
                continue
            fev = parse_ev_yield(fev_str)
            if fev == base_ev or sum(fev.values()) == 0:
                continue

            ftotal, fpure, fprimary = compute_ev_summary(fev)
            if fpure:
                pure_count += 1
            form_variant_count += 1

            form_name = clean_spaces_zh(fm.get("name", ""))
            form_min_gen = infer_form_min_gen(fm.get("key", ""), form_name)
            form_versions = build_versions_by_gen(
                avail,
                form_name_hint=form_name,
                min_gen=form_min_gen,
            )
            # 若形态过滤后为空则仅继承 >= form_min_gen 的物种基础分布
            if not form_versions:
                form_versions = {
                    g: v for g, v in versions_by_gen.items() if int(g) >= form_min_gen
                }

            f_hatch = parse_hatch_cycles(fm.get("hatchCycles", ""))
            if f_hatch is None:
                f_hatch = hatch_cycles
            f_egg_groups = [normalize_zh(g) for g in (fm.get("eggGroups") or [])] or egg_groups
            f_gender = normalize_zh(fm.get("genderRatio", "")) or gender_ratio

            records.append({
                "id": pid,
                "paddedId": padded_id,
                "nameZh": name_zh,
                "formKey": fm["key"],
                "formName": form_name,
                "mediaId": int(fm.get("mediaId") or pid),
                "types": fm.get("types") or dex_item.get("types") or [],
                "evYield": fev,
                "totalEv": ftotal,
                "isPure": fpure,
                "primaryStat": fprimary,
                "hatchCycles": f_hatch,
                "eggGroups": f_egg_groups,
                "genderRatio": f_gender,
                "versionsByGen": form_versions,
            })

    return {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "totalRecords": len(records),
        "baseSpeciesCount": len(pokemon_files),
        "formVariantCount": form_variant_count,
        "pureCount": pure_count,
        "records": records,
    }


def write_compact_json(path: Path, payload: dict[str, Any]) -> int:
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))


def main() -> None:
    dex_list = json.loads(POKEDEX_INDEX_PATH.read_text(encoding="utf-8"))
    dex_by_id = {int(item["id"]): item for item in dex_list}
    dex_by_name = {normalize_zh(item["nameZh"]): item for item in dex_list}

    moves_list = json.loads(MOVES_PATH.read_text(encoding="utf-8"))
    move_names_sorted = sorted(
        {normalize_zh(m["nameZh"]) for m in moves_list if m.get("nameZh")},
        key=lambda s: (-len(s), s),
    )

    pokemon_files = sorted(POKEMON_DIR.glob("*.json"))
    assert len(pokemon_files) == 1025, f"期望 1025 份宝可梦详情 JSON，实得 {len(pokemon_files)}"

    evo_dataset = build_evolution_index(pokemon_files, dex_by_id, dex_by_name, move_names_sorted)
    evo_bytes = write_compact_json(OUT_EVOLUTION_INDEX_PATH, evo_dataset)

    ev_dataset = build_ev_yields_index(pokemon_files, dex_by_id)
    ev_bytes = write_compact_json(OUT_EV_YIELDS_PATH, ev_dataset)

    print(
        f"[OK] evolution-index.json -> {evo_bytes / 1024:.2f} KB | "
        f"totalEdges={evo_dataset['totalEdges']} "
        f"(special={evo_dataset['specialEdgesCount']}, regularLevel={evo_dataset['regularLevelEdgesCount']})"
    )
    print(f"     categoryCounts={evo_dataset['categoryCounts']}")
    print(
        f"[OK] ev-yields.json -> {ev_bytes / 1024:.2f} KB | "
        f"totalRecords={ev_dataset['totalRecords']} "
        f"(base={ev_dataset['baseSpeciesCount']}, forms={ev_dataset['formVariantCount']}, pure={ev_dataset['pureCount']})"
    )


if __name__ == "__main__":
    main()
