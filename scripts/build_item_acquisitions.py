#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从本地神奇宝贝百科（52poke）官方离线 ZIM 归档提取全量核心道具的获取途径数据：
输出：public/data/item-acquisitions.json

特性：
1. 严格对齐 src/data/gameVersions.ts 的精确 39 个正作版本 ID 白名单；
2. DOM 层按 <br>/<li>/<p> 拆条防止多地点粘连，DOM 层拆分行内 <sup> 版本上标保证双版对比精确；
3. 兼容《传说 Z-A》16 个漏写 <h2>获得方式</h2> 的新超级石（提取主线 h3:一次性获得/重复获得）；
4. 隔离旁支/外设（宝可计步器/梦境世界/圆形竞技场等）与活动赠送（仅计入 eventSummaryCount）；
5. 解析 <h2>包包信息</h2> 购入/售出价格表，严格遵循“仅该版本存在 method=='shop' 条目时才回填购入价”铁律；
6. 捡拾（拾荒特性）表先 expand_table_grid() 后严格按 29 列索引映射（避开 3 个同名 S 列）；
7. 双向合并 public/data/pokemon/*.json 与 items.json 的野生携带道具，补齐 Gen 2 老树果等漏项并全量归一化为 39 版本白名单；
8. 通过 versionGroups 字典压缩版本数组，目标原始体积 <= 1,100 KB。

仅只读访问本地归档，不发起任何联网请求。
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

_venv_python_env = os.environ.get("POKE_WIKI_VENV_PYTHON", "").strip()
_DEFAULT_VENV_PYTHON = Path(_venv_python_env) if _venv_python_env else None
try:
    from bs4 import BeautifulSoup, NavigableString, Tag
    from libzim.reader import Archive
except ImportError:
    if (
        _DEFAULT_VENV_PYTHON is not None
        and _DEFAULT_VENV_PYTHON.exists()
        and Path(sys.executable).resolve() != _DEFAULT_VENV_PYTHON.resolve()
        and os.environ.get("_ACQ_REEXEC") != "1"
    ):
        env = dict(os.environ)
        env["_ACQ_REEXEC"] = "1"
        os.execve(str(_DEFAULT_VENV_PYTHON), [str(_DEFAULT_VENV_PYTHON), *sys.argv], env)
    raise

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))

from build_items_tm_data import (  # noqa: E402
    ARCHIVE_DATE,
    INDEX_JSON_PATH,
    OUT_ITEMS_PATH,
    WIKI_DATA_DIR,
    find_zim_path,
    read_zim_soup,
    to_clean_simp,
)
from extract_52poke import (  # noqa: E402
    expand_table_grid,
    load_location_link_context,
    resolve_wiki_location_id,
)

# ---------------------------------------------------------------------------
# 地点锚点池辅助函数（与 src/lib/itemAcquisitions.ts hydrateItemAcquisitionsDataset 严格对齐）
# ---------------------------------------------------------------------------
_NON_LOC_LINK_TEXTS = {
    "进化", "交换", "赠送", "孵化", "生蛋", "朋友狩猎", "道具打印机",
    "结晶", "★结晶", "极巨团体战", "太晶团体战", "友好商店", "宝可梦中心",
    "百货公司", "商店", "小卖部", "BP", "LP", "W",
}


class LocPoolInterner:
    def __init__(self) -> None:
        self.pool: list[str] = []
        self._idx: dict[str, int] = {}

    def intern(self, loc_id: str) -> int:
        if loc_id in self._idx:
            return self._idx[loc_id]
        idx = len(self.pool)
        self._idx[loc_id] = idx
        self.pool.append(loc_id)
        return idx


def _build_spans_from_links(
    text: str,
    links: list[tuple[str, str]],
    pool: LocPoolInterner,
) -> list[str | list[Any]] | None:
    if not text or not links:
        return None
    spans: list[str | list[Any]] = []
    pos = 0
    matched = False
    for disp, lid in links:
        if not disp or disp in _NON_LOC_LINK_TEXTS:
            continue
        idx = text.find(disp, pos)
        if idx < 0:
            continue
        if idx > pos:
            spans.append(text[pos:idx])
        spans.append([disp, pool.intern(lid)])
        pos = idx + len(disp)
        matched = True
    if not matched:
        return None
    if pos < len(text):
        spans.append(text[pos:])
    merged: list[str | list[Any]] = []
    for sp in spans:
        if isinstance(sp, str) and merged and isinstance(merged[-1], str):
            merged[-1] += sp
        else:
            merged.append(sp)
    return merged


def _merge_span_lists(
    group: list[dict[str, Any]],
    sep: str = "、",
) -> list[str | list[Any]] | None:
    if not any(g.get("locSpans") for g in group):
        return None
    merged: list[str | list[Any]] = []
    seen_locs: set[str] = set()
    first = True
    for g in group:
        loc_s = g["location"]
        if loc_s in seen_locs:
            continue
        seen_locs.add(loc_s)
        if not first:
            if merged and isinstance(merged[-1], str):
                merged[-1] += sep
            else:
                merged.append(sep)
        first = False
        sp = g.get("locSpans")
        if sp:
            for item in sp:
                if isinstance(item, str) and merged and isinstance(merged[-1], str):
                    merged[-1] += item
                else:
                    merged.append(item)
        else:
            if merged and isinstance(merged[-1], str):
                merged[-1] += loc_s
            else:
                merged.append(loc_s)
    return merged if any(isinstance(x, list) for x in merged) else None


def _build_cond_spans_from_links(
    cond_text: str | None,
    links: list[tuple[str, str]],
    pool: LocPoolInterner,
    loc_display: str,
    loc_ctx: dict[str, Any] | None,
    unique_name_to_id: dict[str, str] | None = None,
) -> list[str | list[Any]] | None:
    if not cond_text:
        return None
    sp = _build_spans_from_links(cond_text, links, pool)
    if sp:
        return sp
    if unique_name_to_id:
        found: list[tuple[int, str, str]] = []
        for nm, lid in unique_name_to_id.items():
            if len(nm) >= 3 and nm in cond_text and nm != loc_display and nm not in _NON_LOC_LINK_TEXTS:
                found.append((cond_text.find(nm), nm, lid))
        if found:
            found.sort(key=lambda x: (x[0], -len(x[1])))
            chosen: list[tuple[str, str]] = []
            last_end = -1
            for start, nm, lid in found:
                if start >= last_end:
                    chosen.append((nm, lid))
                    last_end = start + len(nm)
            return _build_spans_from_links(cond_text, chosen, pool)
    return None

OUT_ACQ_PATH = ROOT_DIR / "public" / "data" / "item-acquisitions.json"
POKEMON_DATA_DIR = ROOT_DIR / "public" / "data" / "pokemon"

# ---------------------------------------------------------------------------
# 精确 39 个正作版本 ID 白名单（严格对齐 src/data/gameVersions.ts）
# ---------------------------------------------------------------------------
GAME_VERSION_IDS: tuple[str, ...] = (
    # Gen 9 (3)
    "scarlet", "violet", "legends-za",
    # Gen 8 (5)
    "legends-arceus", "brilliant-diamond", "shining-pearl", "sword", "shield",
    # Gen 7 (6)
    "lets-go-pikachu", "lets-go-eevee", "ultra-sun", "ultra-moon", "sun", "moon",
    # Gen 6 (4)
    "omega-ruby", "alpha-sapphire", "x", "y",
    # Gen 5 (4)
    "black-2", "white-2", "black", "white",
    # Gen 4 (5)
    "heartgold", "soulsilver", "platinum", "diamond", "pearl",
    # Gen 3 (5)
    "firered", "leafgreen", "emerald", "ruby", "sapphire",
    # Gen 2 (3)
    "crystal", "gold", "silver",
    # Gen 1 (4)
    "yellow", "red", "green", "blue",
)
VALID_VERSION_SET = frozenset(GAME_VERSION_IDS)
VERSION_ORDER_INDEX = {vid: idx for idx, vid in enumerate(GAME_VERSION_IDS)}

VERSION_GEN: dict[str, int] = {
    "scarlet": 9, "violet": 9, "legends-za": 9,
    "legends-arceus": 8, "brilliant-diamond": 8, "shining-pearl": 8, "sword": 8, "shield": 8,
    "lets-go-pikachu": 7, "lets-go-eevee": 7, "ultra-sun": 7, "ultra-moon": 7, "sun": 7, "moon": 7,
    "omega-ruby": 6, "alpha-sapphire": 6, "x": 6, "y": 6,
    "black-2": 5, "white-2": 5, "black": 5, "white": 5,
    "heartgold": 4, "soulsilver": 4, "platinum": 4, "diamond": 4, "pearl": 4,
    "firered": 3, "leafgreen": 3, "emerald": 3, "ruby": 3, "sapphire": 3,
    "crystal": 2, "gold": 2, "silver": 2,
    "yellow": 1, "red": 1, "green": 1, "blue": 1,
}

# 捡拾（拾荒特性）固定 29 列顺序（第 0 列为等级，1..28 为版本列，避开 3 个同名 S 列）
PICKUP_COL_VERSIONS: list[str] = [
    "ruby", "sapphire", "firered", "leafgreen", "emerald",
    "diamond", "pearl", "platinum", "heartgold", "soulsilver",
    "black", "white", "black-2", "white-2",
    "x", "y", "omega-ruby", "alpha-sapphire",
    "sun", "moon", "ultra-sun", "ultra-moon",
    "sword", "shield", "brilliant-diamond", "shining-pearl",
    "scarlet", "violet",
]

# 高频版本组合命名表（可读且压缩体积）
NAMED_VERSION_GROUPS: dict[tuple[str, ...], str] = {
    ("scarlet", "violet"): "sv",
    ("scarlet",): "s",
    ("violet",): "v",
    ("legends-za",): "za",
    ("scarlet", "violet", "legends-za"): "gen9",
    ("legends-arceus",): "pla",
    ("brilliant-diamond", "shining-pearl"): "bdsp",
    ("brilliant-diamond",): "bd",
    ("shining-pearl",): "sp",
    ("sword", "shield"): "swsh",
    ("sword",): "sw",
    ("shield",): "sh",
    ("sword", "shield", "brilliant-diamond", "shining-pearl"): "swsh-bdsp",
    ("lets-go-pikachu", "lets-go-eevee"): "lgpe",
    ("lets-go-pikachu",): "lgp",
    ("lets-go-eevee",): "lge",
    ("ultra-sun", "ultra-moon"): "usum",
    ("ultra-sun",): "us",
    ("ultra-moon",): "um",
    ("sun", "moon"): "sm",
    ("sun",): "sun",
    ("moon",): "moon",
    ("sun", "moon", "ultra-sun", "ultra-moon"): "sm-usum",
    ("omega-ruby", "alpha-sapphire"): "oras",
    ("omega-ruby",): "or",
    ("alpha-sapphire",): "as",
    ("x", "y"): "xy",
    ("x",): "x",
    ("y",): "y",
    ("omega-ruby", "alpha-sapphire", "x", "y"): "xy-oras",
    ("black-2", "white-2"): "b2w2",
    ("black-2",): "b2",
    ("white-2",): "w2",
    ("black", "white"): "bw",
    ("black",): "b",
    ("white",): "w",
    ("black-2", "white-2", "black", "white"): "bw-b2w2",
    ("heartgold", "soulsilver"): "hgss",
    ("heartgold",): "hg",
    ("soulsilver",): "ss",
    ("platinum",): "pt",
    ("diamond", "pearl"): "dp",
    ("diamond",): "d",
    ("pearl",): "p",
    ("platinum", "diamond", "pearl"): "dpt",
    ("heartgold", "soulsilver", "platinum", "diamond", "pearl"): "gen4",
    ("firered", "leafgreen"): "frlg",
    ("firered",): "fr",
    ("leafgreen",): "lg",
    ("emerald",): "e",
    ("ruby", "sapphire"): "rs",
    ("ruby",): "r",
    ("sapphire",): "sa",
    ("emerald", "ruby", "sapphire"): "rse",
    ("firered", "leafgreen", "emerald", "ruby", "sapphire"): "gen3",
    ("crystal",): "c",
    ("gold", "silver"): "gs",
    ("gold",): "g",
    ("silver",): "si",
    ("crystal", "gold", "silver"): "gsc",
    ("yellow",): "yel",
    ("red", "green", "blue"): "rgb",
    ("red", "green"): "rg",
    ("red", "blue"): "rb",
    ("blue",): "blu",
    ("yellow", "red", "green", "blue"): "rgby",
}

# 旁支 / 外设关键词（隔离出正作表）
SPINOFF_ROW_KEYWORDS = (
    "宝可计步器", "计步器", "梦境世界", "圆形竞技场", "暗之旋风", "里程俱乐部",
    "AR搜寻器", "AR搜索器", "宝可梦箱", "牧场", "连接", "斗技场", "大乱斗",
    "Pokéwalker", "Dream World", "信长的野望", "消消乐", "不可思议的迷宫",
    "Pokémon GO", "Pokémon Sleep", "Pokémon UNITE", "Pokémon Masters",
    "特别体验版", "体验版", "PokePark", "宝可梦乐园", "护林员", "探险寻宝",
    "皮卡丘元气", "体育场", "Battle Revolution", "对战革命", "随乐拍",
    "拳击", "弹珠", "方块", "Café", "咖啡",
)

# 旁支 h2 章节（整章跳过）
SPINOFF_H2_KEYWORDS = (
    "旁支", "信长的野望", "不可思议的迷宫", "动画中", "漫画中", "集换式卡牌",
    "其他游戏", "名字", "细节", "形象", "参见", "注释", "外部链接",
    "Pokémon GO", "Pokémon Sleep", "Pokémon UNITE", "Pokémon Masters",
    "特别篇", "效果变更", "宝可梦消消乐", "消消乐", "护林员", "对战革命",
    "宝可梦随乐拍", "宝可梦大师",
)

# 中文版本名精确映射（长词优先）
ZH_VERSION_TOKENS: list[tuple[str, list[str]]] = [
    ("Let's Go! 皮卡丘", ["lets-go-pikachu"]),
    ("Let's Go! 伊布", ["lets-go-eevee"]),
    ("Let's Go！皮卡丘", ["lets-go-pikachu"]),
    ("Let's Go！伊布", ["lets-go-eevee"]),
    ("欧米加红宝石", ["omega-ruby"]),
    ("阿尔法蓝宝石", ["alpha-sapphire"]),
    ("究极之日", ["ultra-sun"]),
    ("究极之月", ["ultra-moon"]),
    ("晶灿钻石", ["brilliant-diamond"]),
    ("明亮珍珠", ["shining-pearl"]),
    ("传说 阿尔宙斯", ["legends-arceus"]),
    ("传说阿尔宙斯", ["legends-arceus"]),
    ("阿尔宙斯", ["legends-arceus"]),
    ("传说 Z-A", ["legends-za"]),
    ("传说Z-A", ["legends-za"]),
    ("Z-A", ["legends-za"]),
    ("皮卡丘", ["yellow"]),
    ("水晶版", ["crystal"]),
    ("水晶", ["crystal"]),
    ("红宝石", ["ruby"]),
    ("蓝宝石", ["sapphire"]),
    ("绿宝石", ["emerald"]),
    ("火红", ["firered"]),
    ("叶绿", ["leafgreen"]),
    ("钻石", ["diamond"]),
    ("珍珠", ["pearl"]),
    ("白金", ["platinum"]),
    ("心金", ["heartgold"]),
    ("魂银", ["soulsilver"]),
    ("黑2", ["black-2"]),
    ("白2", ["white-2"]),
    ("太阳", ["sun"]),
    ("月亮", ["moon"]),
    ("零之秘宝", ["scarlet", "violet"]),
    ("碧之假面", ["scarlet", "violet"]),
    ("蓝之圆盘", ["scarlet", "violet"]),
    ("扩展票", ["sword", "shield"]),
    ("铠之孤岛", ["sword", "shield"]),
    ("冠之雪原", ["sword", "shield"]),
    ("朱", ["scarlet"]),
    ("紫", ["violet"]),
    ("剑", ["sword"]),
    ("盾", ["shield"]),
    ("黑", ["black"]),
    ("白", ["white"]),
    ("金", ["gold"]),
    ("银", ["silver"]),
    ("红", ["red"]),
    ("绿", ["green"]),
    ("蓝", ["blue"]),
    ("X", ["x"]),
    ("Y", ["y"]),
]

# 行内 <sup> 版本缩写 → 对应 versionId（须配合该行所在候选版本集消歧义）
SUP_ABBR_TO_VERSIONS: dict[str, tuple[str, ...]] = {
    "R": ("red", "ruby"),
    "G": ("green", "gold"),
    "B": ("blue", "black"),
    "Y": ("yellow", "y"),
    "S": ("silver", "sapphire", "sun", "scarlet"),
    "C": ("crystal",),
    "RS": ("ruby", "sapphire"),
    "E": ("emerald",),
    "FR": ("firered",),
    "LG": ("leafgreen",),
    "FRLG": ("firered", "leafgreen"),
    "RSE": ("ruby", "sapphire", "emerald"),
    "D": ("diamond",),
    "P": ("pearl",),
    "Pt": ("platinum",),
    "PT": ("platinum",),
    "DP": ("diamond", "pearl"),
    "DPPt": ("diamond", "pearl", "platinum"),
    "DPt": ("diamond", "pearl", "platinum"),
    "HG": ("heartgold",),
    "SS": ("soulsilver",),
    "HGSS": ("heartgold", "soulsilver"),
    "W": ("white",),
    "B2": ("black-2",),
    "W2": ("white-2",),
    "BW": ("black", "white"),
    "B2W2": ("black-2", "white-2"),
    "X": ("x",),
    "XY": ("x", "y"),
    "OR": ("omega-ruby",),
    "AS": ("alpha-sapphire",),
    "ΩR": ("omega-ruby",),
    "αS": ("alpha-sapphire",),
    "ORAS": ("omega-ruby", "alpha-sapphire"),
    "ΩRαS": ("omega-ruby", "alpha-sapphire"),
    "M": ("moon",),
    "SM": ("sun", "moon"),
    "US": ("ultra-sun",),
    "UM": ("ultra-moon",),
    "USUM": ("ultra-sun", "ultra-moon"),
    "LGP": ("lets-go-pikachu",),
    "LGE": ("lets-go-eevee",),
    "LGPE": ("lets-go-pikachu", "lets-go-eevee"),
    "SW": ("sword",),
    "Sw": ("sword",),
    "SH": ("shield",),
    "Sh": ("shield",),
    "SWSH": ("sword", "shield"),
    "SwSh": ("sword", "shield"),
    "BD": ("brilliant-diamond",),
    "SP": ("shining-pearl",),
    "BDSP": ("brilliant-diamond", "shining-pearl"),
    "LA": ("legends-arceus",),
    "PLA": ("legends-arceus",),
    "V": ("violet",),
    "SV": ("scarlet", "violet"),
    "ZA": ("legends-za",),
    "LZA": ("legends-za",),
}

# 英文野生持有物缩写 → 标准 versionId
EN_ABBR_TO_VERSIONS: dict[str, list[str]] = {
    "R": ["ruby"], "RS": ["ruby", "sapphire"], "RSE": ["ruby", "sapphire", "emerald"],
    "E": ["emerald"], "FR": ["firered"], "LG": ["leafgreen"], "FRLG": ["firered", "leafgreen"],
    "D": ["diamond"], "P": ["pearl"], "Pt": ["platinum"], "DP": ["diamond", "pearl"],
    "DPt": ["diamond", "pearl", "platinum"], "DPPt": ["diamond", "pearl", "platinum"],
    "HG": ["heartgold"], "SS": ["soulsilver"], "HGSS": ["heartgold", "soulsilver"],
    "B": ["black"], "W": ["white"], "BW": ["black", "white"],
    "B2": ["black-2"], "W2": ["white-2"], "B2W2": ["black-2", "white-2"],
    "X": ["x"], "Y": ["y"], "XY": ["x", "y"],
    "OR": ["omega-ruby"], "AS": ["alpha-sapphire"], "ORAS": ["omega-ruby", "alpha-sapphire"],
    "SM": ["sun", "moon"], "US": ["ultra-sun"], "UM": ["ultra-moon"], "USUM": ["ultra-sun", "ultra-moon"],
    "SW": ["sword"], "SH": ["shield"], "SwSh": ["sword", "shield"], "SWSH": ["sword", "shield"],
    "BD": ["brilliant-diamond"], "SP": ["shining-pearl"], "BDSP": ["brilliant-diamond", "shining-pearl"],
    "SV": ["scarlet", "violet"], "ZA": ["legends-za"], "LZA": ["legends-za"], "LA": ["legends-arceus"],
    "TM": ["scarlet", "violet"],  # Teal Mask 碧之假面
    "ID": ["scarlet", "violet"],  # Indigo Disk 蓝之圆盘
}

# DLC 地点/机制词典（5 枚举，严格对齐评审契约）
DLC_RULES: list[tuple[str, tuple[str, ...], frozenset[str]]] = [
    (
        "碧之假面",
        (
            "碧之假面", "北上乡", "北上中心", "翠绿镇", "晶光池", "鬼山", "永久森林",
            "起舞之地", "打鬼祭", "藤萝", "乐园荒原", "苹果丘陵", "映辉池",
            "鬼面", "野餐椅", "水池边", "北上", "罗汉", "角峰",
        ),
        frozenset({"scarlet", "violet"}),
    ),
    (
        "蓝之圆盘",
        (
            "蓝之圆盘", "蓝莓学院", "生态巨蛋", "联盟社", "道具打印机", "蓝莓小卖部",
            "蓝莓商店", "蓝莓校内", "草原区", "峡谷区", "海岸区", "极地区", "中央广场",
            "蓝莓", "特别讲师", "蓝乐活", "蓝莓点数", "学园商店", "零区地下",
        ),
        frozenset({"scarlet", "violet"}),
    ),
    (
        "铠之孤岛",
        (
            "铠之孤岛", "铠岛", "马师傅道场", "机器鹕", "挖洞兄弟", "挖洞夫妻",
            "挖洞师傅", "极巨菇菇", "双拳塔", "挑战滩", "清凉湿原", "专注森林",
            "揖礼原野", "战斗法院", "圆环海湾", "列岛海域", "沙尘洼地", "窝心海滩",
            "训练低地", "锅底沙漠", "锻炼平原", "蜂巢海", "群岛", "铠甲矿石", "密探",
            "蜜汁", "道场", "极矿石", "掘掘", "挖洞",
        ),
        frozenset({"sword", "shield"}),
    ),
    (
        "冠之雪原",
        (
            "冠之雪原", "冻凝村", "雪中溪谷", "极巨巢穴", "极巨冒险", "滑冰",
            "王冠神殿", "巨人睡榻", "远古墓地", "三岔平原", "巨树丘陵", "雪原",
            "海鸣洞窟", "球湖湖畔", "极冠", "伽勒尔明星赛", "冰点雪原", "极巨矿石",
            "蕾冠王", "马", "地下", "冻凝",
        ),
        frozenset({"sword", "shield"}),
    ),
    (
        "异次元密阿雷",
        (
            "异次元密阿雷", "异次元", "扭洞", "超次元", "Hyperspace", "次元",
        ),
        frozenset({"legends-za"}),
    ),
]

# 标志性商店/设施归一化关键词（先匹配长词）
SHOP_KEY_RULES: list[tuple[str, str]] = [
    ("信使鸟包包", "信使鸟包包"),
    ("吉利蛋蛋", "吉利蛋蛋"),
    ("蓝莓小卖部", "蓝莓小卖部"),
    ("蓝莓商店", "蓝莓小卖部"),
    ("道具打印机", "道具打印机"),
    ("渍沁市场", "渍沁市场"),
    ("拍卖", "渍沁市场"),
    ("机器鹕", "机器鹕"),
    ("瓦特商店", "瓦特商店"),
    ("对战开拓区", "对战开拓区"),
    ("对战地铁", "对战地铁"),
    ("对战庄园", "对战庄园"),
    ("对战树", "对战树"),
    ("对战塔", "对战塔"),
    ("皇家巨蛋", "皇家巨蛋"),
    ("宝可全能竞技赛", "全能竞技赛"),
    ("世界锦标赛", "世界锦标赛"),
    ("PWT", "世界锦标赛"),
    ("圆庆广场", "圆庆广场"),
    ("百货大楼", "百货大楼"),
    ("百货公司", "百货大楼"),
    ("百货", "百货大楼"),
    ("石头屋", "石头屋"),
    ("草药店", "草药店"),
    ("中药店", "草药店"),
    ("香薰店", "香薰店"),
    ("市场", "市场"),
    ("友好商店", "友好商店"),
    ("联盟商店", "联盟商店"),
    ("宝可梦中心商店", "友好商店"),
    ("宝可梦中心", "友好商店"),
    ("商店", "友好商店"),
    ("挖掘", "化石挖掘"),
    ("挖洞兄弟", "挖洞兄弟"),
    ("挖洞夫妻", "挖洞夫妻"),
    ("地下大洞窟", "地下大洞窟"),
    ("地下世界", "地下大洞窟"),
    ("打鬼祭", "打鬼祭"),
    ("易物所", "易物所"),
    ("交易站", "交易站"),
]

# ---------------------------------------------------------------------------
# 辅助工具函数
# ---------------------------------------------------------------------------
_NOISE_TAIL_RE = re.compile(r"\[[0-9a-zA-Z]+\]")
_WS_COLLAPSE_RE = re.compile(r"\s+")
_ZERO_WIDTH_RE = re.compile(r"[\u200b\u200c\u200d\u200e\u200f\ufeff]")
_PURE_NUM_RE = re.compile(r"[\d,]+")

# 非版本上标（星期/标注/注释）
_WEEKDAY_CHARS = frozenset("一二三四五六日周")

def _ascii_to_fullwidth(s: str) -> str:
    out = []
    for ch in s:
        o = ord(ch)
        if 0x21 <= o <= 0x7E:
            out.append(chr(o + 0xFEE0))
        else:
            out.append(ch)
    return "".join(out)


_ACQ_EXTRA_TRAD = str.maketrans({
    "匯": "汇",
    "韋": "韦",
    "烏": "乌",
})


def _clean_frag(text: str) -> str:
    if not text:
        return ""
    s = _ZERO_WIDTH_RE.sub("", text)
    s = _NOISE_TAIL_RE.sub("", s)
    s = to_clean_simp(s).translate(_ACQ_EXTRA_TRAD)
    s = s.replace("“", "\"").replace("”", "\"") if False else s
    s = re.sub(r"\s*([（(])\s*", r"（", s)
    s = re.sub(r"\s*([）)])\s*", r"）", s)
    # 若括号不配对，保留原样规避过度替换
    s = s.replace("（）", "")
    # 清洗价格符号（全站统一 ₽）
    s = re.sub(r"(?:\$|￥|¥|₽)\s*(?=\d)", "₽", s)
    s = re.sub(r"(\d[\d,]*)\s*元(?![宝素])", r"₽\1", s)
    s = _WS_COLLAPSE_RE.sub(" ", s).strip("、，；;, ")
    return s


def _parse_version_ids_from_cell(cell: Tag | None, fallback_gen: int | None = None) -> list[str]:
    """从版本单元格（可含多个 <a> / <span> / 纯文本）解析精确正作 versionId 列表。"""
    if cell is None:
        return []
    raw_txt = to_clean_simp(cell.get_text(" ", strip=True))
    if not raw_txt:
        return []
    # 检查是否整行属于旁支/外设
    for kw in SPINOFF_ROW_KEYWORDS:
        if kw in raw_txt:
            return []

    found: list[str] = []

    def _add_ids(ids: list[str]) -> None:
        for vid in ids:
            if vid in VALID_VERSION_SET and vid not in found:
                found.append(vid)

    # 先按内部 <span class="t-..."> 或 <a> 的精确文本逐个解析
    spans = cell.find_all(["span", "a"])
    token_texts: list[str] = []
    if spans:
        for el in spans:
            if el.find(["span", "a"]):
                continue
            t = to_clean_simp(el.get_text(" ", strip=True))
            if t:
                token_texts.append(t)

    def _match_text(txt: str) -> None:
        s = txt.replace("／", "/").replace("！", "!")
        s = re.sub(r"\s+", " ", s).strip()
        if not s:
            return
        # 逐个匹配长词并抹去，先彻底剥离 Let's Go，防止误配 Gen 1 皮卡丘
        rem = s
        if "Let's Go" in rem or "let's go" in rem.lower():
            if "皮卡丘" in rem:
                _add_ids(["lets-go-pikachu"])
            if "伊布" in rem:
                _add_ids(["lets-go-eevee"])
            rem = re.sub(r"Let's\s*Go!\s*(?:皮卡丘)?(?:\s*/\s*(?:Let's\s*Go!\s*)?伊布)?", " ", rem, flags=re.IGNORECASE)
            rem = rem.replace("皮卡丘", " ").replace("伊布", " ")
        for kw, vids in ZH_VERSION_TOKENS:
            if kw in rem:
                # 防止单字“红/绿/蓝/金/银/黑/白/朱/紫/剑/盾/X/Y”误撞英文或复合词
                if len(kw) == 1 and kw in ("X", "Y"):
                    if re.search(rf"(?<![A-Za-z]){kw}(?![A-Za-z])", rem):
                        _add_ids(vids)
                        rem = re.sub(rf"(?<![A-Za-z]){kw}(?![A-Za-z])", " ", rem)
                elif len(kw) == 1:
                    if kw == "黑" and ("黑2" in s or "漆黑" in s):
                        continue
                    if kw == "白" and ("白2" in s or "洁白" in s):
                        continue
                    if kw == "红" and ("火红" in s or "红宝石" in s):
                        continue
                    if kw == "绿" and ("叶绿" in s or "绿宝石" in s):
                        continue
                    if kw == "蓝" and ("蓝宝石" in s or "蓝之" in s or "蓝莓" in s):
                        continue
                    if kw == "金" and ("心金" in s or "白金" in s):
                        continue
                    if kw == "银" and ("魂银" in s):
                        continue
                    _add_ids(vids)
                    rem = rem.replace(kw, " ")
                else:
                    _add_ids(vids)
                    rem = rem.replace(kw, " ")

    # 优先读取 <a> 完整文本（避免拆散 Let's Go！皮卡丘 的内层 <span>）
    anchors = cell.find_all("a")
    if anchors:
        for a in anchors:
            t = to_clean_simp(a.get_text(" ", strip=True))
            if t:
                _match_text(t)
    if not found:
        _match_text(raw_txt)

    if fallback_gen is not None:
        filtered = [v for v in found if VERSION_GEN[v] == fallback_gen]
        if filtered:
            found = filtered

    found.sort(key=lambda v: VERSION_ORDER_INDEX[v])
    return found


def _parse_version_ids_from_row_tds(version_tds: list[Tag]) -> tuple[list[str], bool]:
    """解析地点表左侧版本区（全部 td 合并），返回 (versionIds, isSpinoff)。"""
    all_raw = " ".join(to_clean_simp(td.get_text(" ", strip=True)) for td in version_tds)
    for kw in SPINOFF_ROW_KEYWORDS:
        if kw in all_raw:
            return [], True

    found: list[str] = []
    for td in version_tds:
        vids = _parse_version_ids_from_cell(td)
        for v in vids:
            if v not in found:
                found.append(v)
    found.sort(key=lambda v: VERSION_ORDER_INDEX[v])
    return found, False


def _resolve_sup_version_ids(sup: Tag, row_versions: list[str]) -> tuple[list[str] | None, str | None]:
    """
    识别 <sup> 标签是「版本限定上标」还是「星期/注释」。
    返回 (resolved_version_ids_or_None, non_version_note_or_None)。
    """
    # 检查是否有悬停注释（tt）
    title_attrs = [to_clean_simp(el.get("title") or "") for el in [sup, *sup.find_all(True)] if el.get("title")]
    sup_text = to_clean_simp(sup.get_text("", strip=True)).strip()
    if not sup_text:
        return None, None

    # 纯注释标记 *
    if sup_text in ("*", "※", "†", "‡"):
        for t in title_attrs:
            if t and t != "*":
                return None, t
        return None, None

    # 星期标记（如 <sup>五</sup> / <sup>一、三</sup>）
    clean_wd = re.sub(r"[、，,/\s]", "", sup_text)
    if clean_wd and all(c in _WEEKDAY_CHARS for c in clean_wd):
        if len(clean_wd) <= 7 and sup_text not in ("S", "M", "B", "W"):
            # 若内部链接 title 含宝可梦版本名则不是星期
            if not any("宝可梦" in t for t in title_attrs):
                if clean_wd == "日" and any("太阳" in t for t in title_attrs):
                    pass
                else:
                    return None, f"周{sup_text}"

    # 优先依据 <a> 的 title（如 "宝可梦 太阳"）精确匹配
    matched_from_title: list[str] = []
    for a in sup.find_all("a"):
        at = to_clean_simp(a.get("title") or "")
        atxt = to_clean_simp(a.get_text("", strip=True))
        if at.startswith("宝可梦"):
            if atxt in SUP_ABBR_TO_VERSIONS:
                cands = [v for v in SUP_ABBR_TO_VERSIONS[atxt] if v in row_versions]
                if cands:
                    for v in cands:
                        if v not in matched_from_title:
                            matched_from_title.append(v)
                    continue
            # 兜底用 title 文本解析
            sub_vids = _parse_version_ids_from_cell(a)
            # 若 title 是“宝可梦 太阳／月亮”但文字只有 S，按缩写消歧
            if atxt in SUP_ABBR_TO_VERSIONS:
                narrowed = [v for v in SUP_ABBR_TO_VERSIONS[atxt] if v in row_versions]
                if narrowed:
                    sub_vids = narrowed
            else:
                sub_vids = [v for v in sub_vids if v in row_versions]
            for v in sub_vids:
                if v not in matched_from_title:
                    matched_from_title.append(v)

    if matched_from_title:
        matched_from_title.sort(key=lambda v: VERSION_ORDER_INDEX[v])
        return matched_from_title, None

    # 纯文本上标按缩写匹配（必须落在 row_versions 内）
    tokens = [t.strip() for t in re.split(r"[/／、,，\s]+", sup_text) if t.strip()]
    if tokens and all(t in SUP_ABBR_TO_VERSIONS for t in tokens):
        res: list[str] = []
        for t in tokens:
            for v in SUP_ABBR_TO_VERSIONS[t]:
                if v in row_versions and v not in res:
                    res.append(v)
        if res:
            res.sort(key=lambda v: VERSION_ORDER_INDEX[v])
            return res, None

    # 如果是“宝可梦...”以外的其他说明上标（例如版本活动短标）
    for t in title_attrs:
        if t and len(t) <= 30 and not t.startswith("宝可梦"):
            return None, t
    return None, sup_text if len(sup_text) <= 8 and not sup_text.isdigit() else None


def _split_dom_cell_into_segments(
    td: Tag,
    row_versions: list[str],
    loc_ctx: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """
    在 DOM 层把单元格拆成独立途径片段（先按 <br>/<li>/<p> 切块，再按逗号分条并处理行内 <sup>），
    同时无损保留每个 <a> 锚点用于构建期注入 locSpans / condLocSpans。
    """
    blocks: list[list[Any]] = [[]]

    def _walk(node: Any) -> None:
        if isinstance(node, NavigableString):
            txt = str(node)
            if "\n" in txt:
                parts = txt.split("\n")
                for idx, p in enumerate(parts):
                    if idx > 0:
                        blocks.append([])
                    if p:
                        blocks[-1].append(p)
            else:
                blocks[-1].append(txt)
        elif isinstance(node, Tag):
            if node.name == "br":
                blocks.append([])
            elif node.name in ("li", "p", "div"):
                if blocks[-1]:
                    blocks.append([])
                for ch in node.children:
                    _walk(ch)
                blocks.append([])
            elif node.name == "sup":
                blocks[-1].append(node)
            elif node.name == "a":
                # 保留单行地点锚点标签（避免丢 href/title）
                if node.find("br") is None:
                    blocks[-1].append(node)
                else:
                    for ch in node.children:
                        _walk(ch)
            else:
                classes = node.get("class") or []
                if "explain" in classes or (node.get("title") and node.get_text("", strip=True) == "*"):
                    blocks[-1].append(node)
                else:
                    for ch in node.children:
                        _walk(ch)

    for child in td.children:
        _walk(child)

    results: list[dict[str, Any]] = []

    for blk in blocks:
        if not blk:
            continue
        sub_items: list[list[Any]] = [[]]
        paren_depth = 0
        for token in blk:
            if isinstance(token, str):
                buf = ""
                for ch in token:
                    if ch in ("(", "（"):
                        paren_depth += 1
                        buf += ch
                    elif ch in (")", "）"):
                        paren_depth = max(0, paren_depth - 1)
                        buf += ch
                    elif ch in ("，", "；", ";", "\u3001") and paren_depth == 0:
                        if buf:
                            sub_items[-1].append(buf)
                            buf = ""
                        sub_items.append([])
                    else:
                        buf += ch
                if buf:
                    sub_items[-1].append(buf)
            else:
                if isinstance(token, Tag) and token.name == "a":
                    atxt = token.get_text("", strip=True)
                    paren_depth += atxt.count("(") + atxt.count("（") - atxt.count(")") - atxt.count("）")
                    paren_depth = max(0, paren_depth)
                sub_items[-1].append(token)

        for parts in sub_items:
            text_buf = ""
            seg_versions: list[str] = []
            notes: list[str] = []
            seg_links: list[tuple[str, str]] = []
            has_spinoff = False

            for tok in parts:
                if isinstance(tok, str):
                    text_buf += tok
                elif isinstance(tok, Tag) and tok.name == "sup":
                    vids, note = _resolve_sup_version_ids(tok, row_versions)
                    if vids:
                        for v in vids:
                            if v not in seg_versions:
                                seg_versions.append(v)
                    elif note:
                        notes.append(note)
                elif isinstance(tok, Tag) and tok.name == "a":
                    t_inner = tok.get_text("", strip=True)
                    if t_inner:
                        text_buf += t_inner
                        if loc_ctx:
                            cand = (tok.get("title") or "").strip() or (tok.get("href") or "")
                            if cand and not cand.startswith(("http", "#", "File:", "Category:")):
                                lid = resolve_wiki_location_id(cand, loc_ctx)
                                disp = to_clean_simp(t_inner).strip()
                                if lid and disp and disp not in _NON_LOC_LINK_TEXTS:
                                    seg_links.append((disp, lid))
                elif isinstance(tok, Tag):
                    t_attr = to_clean_simp(tok.get("title") or "")
                    t_inner = tok.get_text("", strip=True)
                    if t_attr and t_inner in ("*", "※"):
                        notes.append(t_attr)
                    elif t_inner:
                        text_buf += t_inner

            cleaned = _clean_frag(text_buf)
            if not cleaned or cleaned in ("—", "-", "无", "未知", "不明", "暂无", "N/A"):
                continue
            for kw in SPINOFF_ROW_KEYWORDS:
                if kw in cleaned:
                    has_spinoff = True
                    break
            if has_spinoff:
                continue

            final_vers = sorted(seg_versions, key=lambda v: VERSION_ORDER_INDEX[v]) if seg_versions else list(row_versions)
            clean_notes = [to_clean_simp(n) for n in notes if n and to_clean_simp(n)]
            dedup_notes: list[str] = []
            for n in clean_notes:
                if n not in dedup_notes and n not in cleaned:
                    dedup_notes.append(n)

            results.append({
                "versions": final_vers,
                "text": cleaned,
                "notes": dedup_notes,
                "links": seg_links,
            })

    return results


def _parse_price_token(raw: str) -> tuple[int | None, str | None]:
    """从单元格或括注提取 (正整数价格, 合法货币枚举)。"""
    s = to_clean_simp(raw).replace(",", "").replace(" ", "")
    if not s or s in ("—", "-", "无", "不明", "无法购买", "无法出售", "不能出售", "不可出售", "不可购买", "非卖品"):
        return None, None

    # 优先匹配具体特殊货币（长词优先）
    patterns = [
        (r"(\d+)BP", "BP"),
        (r"(\d+)LP", "LP"),
        (r"(\d+)FP", "FP"),
        (r"(\d+)(?:瓦特|W)(?![A-Za-z])", "W"),
        (r"(\d+)个?(?:铠甲|极)矿石", "矿石"),
        (r"(\d+)个?矿石", "矿石"),
        (r"(\d+)个?(?:红色|蓝色|黄色|绿色)?碎片", "碎片"),
        (r"(\d+)枚?代币", "代币"),
        (r"(\d+)P(?![A-Za-z])", "P"),
        (r"(?:\$|￥|¥|₽)(\d+)", "₽"),
        (r"(\d+)元", "₽"),
    ]
    for pat, cur in patterns:
        m = re.search(pat, s, re.IGNORECASE)
        if m:
            val = int(m.group(1))
            if val > 0:
                return val, cur
    return None, None


def _parse_bag_prices(soup: BeautifulSoup) -> list[dict[str, Any]]:
    """解析 <h2>/<h3> 包包信息 中的 购入 | 售出 价格表（兼容 精灵球 等双形态页面）。"""
    prices: list[dict[str, Any]] = []
    for heading in soup.find_all(["h2", "h3"]):
        ht = to_clean_simp(heading.get_text(" ", strip=True))
        if "包包信息" not in ht:
            continue
        if heading.name == "h3":
            prev_h2 = heading.find_previous("h2")
            if prev_h2 is not None:
                pht = to_clean_simp(prev_h2.get_text(" ", strip=True))
                if "教学" in pht or any(kw in pht for kw in SPINOFF_H2_KEYWORDS):
                    continue
        stop_names = ("h2",) if heading.name == "h2" else ("h2", "h3")
        for sib in heading.find_next_siblings():
            if not isinstance(sib, Tag):
                continue
            if sib.name in stop_names:
                break
            if sib.name != "table":
                continue
            grid = expand_table_grid(sib)
            if len(grid) < 2:
                continue
            hdr = [to_clean_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[0][1]]
            ver_col = 0
            buy_col = -1
            sell_col = -1
            for ci, htxt in enumerate(hdr):
                if "版本" in htxt:
                    ver_col = ci
                elif "购入" in htxt or "买入" in htxt or "购买" in htxt:
                    buy_col = ci
                elif "售出" in htxt or "卖出" in htxt or "出售" in htxt:
                    sell_col = ci
            if buy_col == -1 and sell_col == -1:
                continue

            for _tr, cells in grid[1:]:
                if ver_col >= len(cells) or cells[ver_col] is None:
                    continue
                vids = _parse_version_ids_from_cell(cells[ver_col])
                if not vids:
                    continue
                buy_txt = cells[buy_col].get_text(" ", strip=True) if 0 <= buy_col < len(cells) and cells[buy_col] else ""
                sell_txt = cells[sell_col].get_text(" ", strip=True) if 0 <= sell_col < len(cells) and cells[sell_col] else ""

                buy_val, buy_cur = _parse_price_token(buy_txt)
                sell_val, sell_cur = _parse_price_token(sell_txt)
                if buy_val is None and sell_val is None:
                    continue

                # 若购入和售出属于同一货币，合并一条；否则按版本拆记
                if buy_val is not None and sell_val is not None and buy_cur == sell_cur:
                    by_gen: dict[int, list[str]] = defaultdict(list)
                    for v in vids:
                        by_gen[VERSION_GEN[v]].append(v)
                    for g, gv in sorted(by_gen.items(), reverse=True):
                        prices.append({
                            "gen": g,
                            "versions": gv,
                            "buy": buy_val,
                            "sell": sell_val,
                            "currency": buy_cur,
                        })
                else:
                    by_gen = defaultdict(list)
                    for v in vids:
                        by_gen[VERSION_GEN[v]].append(v)
                    for g, gv in sorted(by_gen.items(), reverse=True):
                        if buy_val is not None:
                            prices.append({
                                "gen": g,
                                "versions": gv,
                                "buy": buy_val,
                                "currency": buy_cur or "₽",
                            })
                        if sell_val is not None:
                            prices.append({
                                "gen": g,
                                "versions": gv,
                                "sell": sell_val,
                                "currency": sell_cur or "₽",
                            })
    return prices


def _detect_dlc(text: str, versions: list[str]) -> str | None:
    vset = frozenset(versions)
    for dlc_name, keywords, allowed_vers in DLC_RULES:
        if not (vset & allowed_vers):
            continue
        for kw in keywords:
            if kw in text:
                return dlc_name
    return None


def _detect_shop_key(text: str) -> str | None:
    for kw, key in SHOP_KEY_RULES:
        if kw in text:
            return key
    return None


def _classify_method(
    text: str,
    repeatable_default: bool | None,
    has_price: bool,
    price_currency: str | None,
    shop_key: str | None,
    item_has_buy_price: bool = True,
) -> tuple[str, bool | None]:
    """将单条获得方式映射到 10 值 method 枚举，并返回 (method, repeatable)。"""
    t = text

    # 1. 团体战
    if any(k in t for k in ("团体战", "太晶团体战", "极巨团体战", "极巨冒险", "极巨巢穴", "★", "星级")):
        return "raid", True

    # 2. 制作 / 合成 / 打印机
    if any(k in t for k in ("道具打印机", "机器鹕", "制作", "合成", "招式学习器机")):
        return "craft", True

    # 3. 对战设施 / BP 兑换
    if (
        price_currency == "BP"
        or any(k in t for k in ("对战塔", "对战开拓区", "对战树", "对战地铁", "对战庄园", "皇家巨蛋", "世界锦标赛", "PWT", "对战宫殿", "对战工厂", "对战屋", "对战巨蛋", "对战金字塔", "对战管道", "对战竞技场", "对战城堡", "对战轮盘", "对战舞台"))
    ):
        return "battle_facility", True

    # 无价抽奖/赠送/无售价非卖品守卫：避免「百货抽奖」「宝可梦中心/花店赠送」「店员对话」「垂钓者」等被误标为商店直购
    is_non_shop_gift = (
        not has_price
        and (
            not item_has_buy_price
            or repeatable_default is False
            or any(
                k in t
                for k in (
                    "赠送", "赠予", "送给", "对话", "奖励", "报酬", "领取",
                    "给予", "给与", "垂钓者", "店员", "接待员",
                )
            )
        )
        and not any(k in t for k in ("购买", "购入", "出售", "贩卖", "售价", "杂货店"))
    )

    # 3.5 无价抽奖（优先于常规百货商店，避免水静百货抽奖等被抢跑为 shop）
    if (
        not has_price
        and any(k in t for k in ("抽奖", "ID抽奖"))
        and not any(k in t for k in ("购买", "购入"))
    ):
        return "minigame", True

    # 4. 商店直购（优先识别明确常规商店，避免把信使鸟包包/吉利蛋蛋误归其他）
    if not is_non_shop_gift and any(k in t for k in ("信使鸟包包", "吉利蛋蛋", "友好商店", "百货大楼", "百货公司", "百货", "石头屋", "草药店", "中药店", "香薰店", "联盟商店", "蓝莓小卖部", "蓝莓商店", "学园商店", "购买", "购入", "杂货", "药店", "花店")):
        # 区分 BP / LP / 瓦特 兑换商店
        if price_currency in ("LP", "W", "FP", "P", "代币", "矿石", "碎片") or any(k in t for k in ("瓦特商店", "代币", "矿石", "碎片兑换", "蓝莓小卖部", "BP")):
            return "exchange", True
        return "shop", True

    # 5. 点数 / 拍卖 / 代币 / 碎片兑换
    if (
        price_currency in ("LP", "W", "FP", "P", "代币", "矿石", "碎片")
        or any(k in t for k in ("兑换", "拍卖", "渍沁市场", "瓦特商店", "游戏城", "全能竞技赛", "圆庆广场", "易物所", "商店特卖", "交易站", "FP", "矿石"))
    ):
        return "exchange", True

    # 6. 玩法 / 小游戏 / 挖掘 / 抽奖
    if any(k in t for k in ("打鬼祭", "抽奖", "ID抽奖", "挖掘", "挖洞", "地下大洞窟", "地下世界", "捉虫大会", "华丽大赛", "竞赛", "气球", "冲浪", "飞翔", "钓鱼", "碎岩", "捡拾", "宝可度假地", "调查", "扭洞", "沙坑")):
        return "minigame", True

    # 7. 种植 / 树果树 / 采摘
    if any(k in t for k in ("树果", "种植", "采摘", "摇树", "果树", "浇水", "田地")):
        return "farm", True

    # 8. NPC 赠送 / 剧情 / 任务 / 奖励
    if any(k in t for k in ("赠送", "赠予", "送给", "给予", "给与", "报酬", "奖励", "任务", "副任务", "主任务", "图鉴", "博士", "馆主", "四天王", "冠军", "劲敌", "母亲", "妈妈", "爷爷", "奶奶", "老翁", "老妇", "青年", "少女", "研究员", "管理员", "店主", "员工", "侍者", "接待员", "垂钓者", "保安", "警官", "交换", "对话", "答谢", "委托")):
        if repeatable_default is True or any(k in t for k in ("每天", "每日", "每周", "重新", "随机", "每次")):
            return "npc", True
        return "npc", False if repeatable_default is False else None

    # 9. 若带了明确商店价格或商店归一化键
    if not is_non_shop_gift and shop_key in ("友好商店", "百货大楼", "信使鸟包包", "吉利蛋蛋", "石头屋", "草药店"):
        return "shop", True
    if has_price and price_currency == "₽":
        return "shop", True
    if not is_non_shop_gift and shop_key is not None:
        return "exchange", True

    # 10. 地点拾取（默认为 pickup）
    if repeatable_default is False:
        return "pickup", False
    if repeatable_default is True:
        return "pickup", True
    return "pickup", None


def _extract_condition_from_text(text: str, extra_notes: list[str]) -> str | None:
    parts: list[str] = []
    # 从括注提取条件/门槛/刷新周期/隐藏/概率
    for m in re.finditer(r"（([^）]+)）", text):
        inner = m.group(1).strip()
        if not inner:
            continue
        # 纯价格括注已单独提取，不重复进 condition
        p_val, p_cur = _parse_price_token(inner)
        if p_val is not None and len(inner) <= 14 and re.fullmatch(r"[\d,$\￥¥₽\sA-Za-z个枚元瓦特矿石碎片代币]+", inner):
            continue
        parts.append(inner)
    for n in extra_notes:
        if n not in parts:
            parts.append(n)
    if not parts:
        return None
    joined = " · ".join(parts)
    if len(joined) > 80:
        joined = joined[:79].rstrip(" ·、，") + "…"
    return joined


def _parse_pickup_ability_tables(tables: list[Tag]) -> list[dict[str, Any]]:
    """
    严格按 29 列索引解析捡拾（拾荒特性）表，避开 3 个同名 S 列：
    列 0 = 等级范围；列 1..28 = PICKUP_COL_VERSIONS。
    """
    by_key: dict[tuple[int, str, str], list[str]] = defaultdict(list)

    for tb in tables:
        grid = expand_table_grid(tb)
        if len(grid) < 2:
            continue
        hdr_len = len(grid[0][1])
        if hdr_len < 20:
            continue
        for _tr, cells in grid[1:]:
            if not cells or cells[0] is None:
                continue
            lvl_raw = to_clean_simp(cells[0].get_text(" ", strip=True))
            m_lvl = re.search(r"(\d+)\s*[–—\-~～]\s*(\d+)", lvl_raw)
            if not m_lvl:
                continue
            level_range = f"{m_lvl.group(1)}-{m_lvl.group(2)}"

            max_cols = min(len(PICKUP_COL_VERSIONS), len(cells) - 1)
            for idx in range(max_cols):
                vid = PICKUP_COL_VERSIONS[idx]
                c = cells[idx + 1]
                if c is None:
                    continue
                ct = to_clean_simp(c.get_text(" ", strip=True)).replace(" ", "")
                if not ct or ct in ("—", "-", "×", "无"):
                    continue
                m_pct = re.search(r"(\d+(?:\.\d+)?%)", ct)
                if not m_pct:
                    continue
                chance = m_pct.group(1)
                key = (VERSION_GEN[vid], level_range, chance)
                if vid not in by_key[key]:
                    by_key[key].append(vid)

    out: list[dict[str, Any]] = []
    for (gen, lvl, chance), vids in sorted(
        by_key.items(),
        key=lambda kv: (-kv[0][0], int(kv[0][1].split("-")[0]), -float(kv[0][2].rstrip("%"))),
    ):
        vids.sort(key=lambda v: VERSION_ORDER_INDEX[v])
        out.append({
            "gen": gen,
            "versions": vids,
            "levelRange": lvl,
            "chance": chance,
        })
    return out


def _parse_time_capsule(tables: list[Tag], pokedex_by_name: dict[str, int]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen: set[int] = set()
    for tb in tables:
        for tr in tb.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if not tds:
                continue
            txt = to_clean_simp(tr.get_text(" ", strip=True))
            pid: int | None = None
            for a in tr.find_all("a"):
                title = to_clean_simp(a.get("title") or "")
                atxt = to_clean_simp(a.get_text("", strip=True))
                if title in pokedex_by_name:
                    pid = pokedex_by_name[title]
                    break
                if atxt in pokedex_by_name:
                    pid = pokedex_by_name[atxt]
                    break
            if pid is None or pid in seen:
                continue
            seen.add(pid)
            vids = _parse_version_ids_from_cell(tr, fallback_gen=1)
            if not vids:
                vids = ["red", "green", "blue", "yellow"]
            # 时光胶囊为 Gen 1 传至 Gen 2
            if "金" in txt or "银" in txt or "水晶" in txt:
                pass
            out.append({"pokemonId": pid, "versions": vids})
    return out


def _is_location_table(tb: Tag) -> bool:
    trs = tb.find_all("tr", recursive=False)
    if not trs:
        tb_body = tb.find("tbody", recursive=False)
        trs = tb_body.find_all("tr", recursive=False) if tb_body else tb.find_all("tr")
    if not trs:
        return False
    hdr = to_clean_simp(trs[0].get_text(" ", strip=True))
    return ("版本" in hdr and "地点" in hdr) or ("版本" in hdr and "方法" in hdr)


def _is_pickup_table(tb: Tag) -> bool:
    grid = expand_table_grid(tb)
    if not grid or len(grid[0][1]) < 20:
        return False
    c0 = grid[0][1][0]
    hdr0 = to_clean_simp(c0.get_text(" ", strip=True)) if c0 else ""
    return "等级" in hdr0


def _parse_location_table(
    tb: Tag,
    repeatable_default: bool | None,
    item_has_buy_price: bool = True,
    loc_ctx: dict[str, Any] | None = None,
    loc_pool: LocPoolInterner | None = None,
    unique_name_to_id: dict[str, str] | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """解析主版本/地点表，返回 (entries, spinoff_skipped_count)。"""
    entries: list[dict[str, Any]] = []
    skipped = 0

    tbody = tb.find("tbody", recursive=False)
    trs = tbody.find_all("tr", recursive=False) if tbody else tb.find_all("tr", recursive=False)
    if len(trs) < 2:
        return entries, skipped

    for tr in trs[1:]:
        tds = tr.find_all(["td", "th"], recursive=False)
        if len(tds) < 2:
            continue
        loc_td = tds[-1]
        ver_tds = tds[:-1]
        row_versions, is_spinoff = _parse_version_ids_from_row_tds(ver_tds)
        if is_spinoff or not row_versions:
            if is_spinoff:
                skipped += 1
            continue

        segs = _split_dom_cell_into_segments(loc_td, row_versions, loc_ctx)
        for seg in segs:
            seg_vers: list[str] = seg["versions"]
            seg_text: str = seg["text"]
            seg_notes: list[str] = seg["notes"]
            seg_links: list[tuple[str, str]] = seg.get("links") or []
            if not seg_vers or not seg_text:
                continue

            by_gen: dict[int, list[str]] = defaultdict(list)
            for v in seg_vers:
                by_gen[VERSION_GEN[v]].append(v)

            price_val, price_cur = _parse_price_token(seg_text)
            shop_key = _detect_shop_key(seg_text)
            method, repeatable = _classify_method(
                seg_text, repeatable_default, price_val is not None, price_cur, shop_key, item_has_buy_price
            )
            cond = _extract_condition_from_text(seg_text, seg_notes)

            loc_display = seg_text
            if price_val is not None:
                loc_display = re.sub(
                    r"（\s*(?:售价|价格|购入)?\s*(?:₽|\$|￥|¥)?[\d,]+\s*(?:BP|LP|FP|W|P|元|瓦特|个?(?:铠甲|极)?矿石|个?(?:红色|蓝色|黄色|绿色)?碎片|枚?代币)?\s*）$",
                    "",
                    loc_display,
                    flags=re.IGNORECASE,
                ).strip()
            if cond:
                stripped = re.sub(r"（[^）]+）$", "", loc_display).strip("，；、 ")
                if stripped and stripped != loc_display and loc_display.endswith(f"（{cond}）"):
                    loc_display = stripped
                elif stripped and len(stripped) >= 2:
                    m_tail = re.search(r"（([^）]+)）$", loc_display)
                    if m_tail and m_tail.group(1).strip() in cond:
                        loc_display = stripped
            loc_display = loc_display.strip("，；、 ") or seg_text

            loc_spans = _build_spans_from_links(loc_display, seg_links, loc_pool) if loc_pool else None
            cond_spans = _build_cond_spans_from_links(cond, seg_links, loc_pool, loc_display, loc_ctx, unique_name_to_id) if (loc_pool and cond) else None

            confidence = 1 if (method != "other" and len(seg_text) <= 80) else 2

            for g, gv in sorted(by_gen.items(), reverse=True):
                dlc_name = _detect_dlc(seg_text, gv)
                entry: dict[str, Any] = {
                    "gen": g,
                    "versions": gv,
                    "method": method,
                    "repeatable": repeatable,
                    "location": loc_display,
                    "rawText": seg_text,
                    "confidence": confidence,
                }
                if shop_key:
                    entry["shopKey"] = shop_key
                if price_val is not None and price_cur:
                    entry["price"] = price_val
                    entry["currency"] = price_cur
                if dlc_name:
                    entry["isDlc"] = True
                    entry["dlcName"] = dlc_name
                if cond:
                    entry["condition"] = cond
                if loc_spans:
                    entry["locSpans"] = loc_spans
                if cond_spans:
                    entry["condLocSpans"] = cond_spans
                entries.append(entry)

    return entries, skipped


def _extract_item_page_acquisition(
    soup: BeautifulSoup,
    pokedex_by_name: dict[str, int],
    loc_ctx: dict[str, Any] | None = None,
    loc_pool: LocPoolInterner | None = None,
    unique_name_to_id: dict[str, str] | None = None,
) -> dict[str, Any]:
    """从单个道具 ZIM HTML 页面提取完整获取途径原始结构。"""
    prices = _parse_bag_prices(soup)
    entries: list[dict[str, Any]] = []
    pickup_tables: list[Tag] = []
    time_capsule_tables: list[Tag] = []
    event_count = 0
    plain_text_notes: list[str] = []

    def _consume_section_elements(elements: list[Tag], sub_name: str) -> None:
        nonlocal event_count
        if "活动赠送" in sub_name:
            for el in elements:
                if el.name == "table" and _is_location_table(el):
                    tbody = el.find("tbody", recursive=False)
                    trs = tbody.find_all("tr", recursive=False) if tbody else el.find_all("tr", recursive=False)
                    event_count += max(0, len(trs) - 1)
            return
        if "野生" in sub_name or "训练家" in sub_name:
            # 野生携带由统一数据源合并，不混入普通地点条目；训练家携带暂不污染常规途径
            return
        if "捡拾" in sub_name:
            for el in elements:
                if el.name == "table" and _is_pickup_table(el):
                    pickup_tables.append(el)
            return
        if "时光胶囊" in sub_name:
            for el in elements:
                if el.name == "table":
                    time_capsule_tables.append(el)
            return

        rep_default: bool | None = None
        if "一次性" in sub_name:
            rep_default = False
        elif any(k in sub_name for k in ("重复", "商店", "购买", "挖掘", "兑换")):
            rep_default = True

        found_table = False
        for el in elements:
            if el.name == "table":
                if _is_pickup_table(el):
                    pickup_tables.append(el)
                    found_table = True
                elif _is_location_table(el):
                    sub_entries, _ = _parse_location_table(
                        el, rep_default, any(p.get("buy") is not None for p in prices),
                        loc_ctx=loc_ctx, loc_pool=loc_pool, unique_name_to_id=unique_name_to_id,
                    )
                    entries.extend(sub_entries)
                    found_table = True
            elif el.name in ("p", "ul") and not found_table:
                txt = _clean_frag(el.get_text(" ", strip=True))
                if txt and len(txt) >= 4:
                    plain_text_notes.append(txt)

    # 1. 查找全部主线 <h2>/<h3> 获得方式（兼容 精灵球/超级球/高级球/沉重球/要害攻击/精通种子 的（现代）+（洗翠）二级标题）
    obtain_headings: list[Tag] = []
    for h in soup.find_all(["h2", "h3"]):
        ht = to_clean_simp(h.get_text(" ", strip=True))
        if "获得方式" not in ht:
            continue
        if h.name == "h3":
            prev_h2 = h.find_previous("h2")
            if prev_h2 is not None:
                pht = to_clean_simp(prev_h2.get_text(" ", strip=True))
                if "教学" in pht or any(kw in pht for kw in SPINOFF_H2_KEYWORDS):
                    continue
        obtain_headings.append(h)

    if obtain_headings:
        for oh in obtain_headings:
            stop_names = ("h2",) if oh.name == "h2" else ("h2", "h3")
            sub_names = ("h3", "h4") if oh.name == "h2" else ("h4", "h5")
            cur_sub = ""
            cur_els: list[Tag] = []
            for sib in oh.find_next_siblings():
                if not isinstance(sib, Tag):
                    continue
                if sib.name in stop_names:
                    break
                if sib.name in sub_names:
                    if cur_els:
                        _consume_section_elements(cur_els, cur_sub)
                    cur_sub = to_clean_simp(sib.get_text(" ", strip=True))
                    cur_els = []
                else:
                    cur_els.append(sib)
            if cur_els:
                _consume_section_elements(cur_els, cur_sub)
    else:
        # 2. 兼容《传说 Z-A》16 个漏写 <h2>获得方式</h2> 的新超级石：
        # 位于 <h2>包包信息</h2> 之后且不在旁支 <h2> 下的 <h3>一次性获得/重复获得</h3>
        in_spinoff = False
        after_bag = False
        cur_sub = ""
        cur_els = []
        for el in soup.find_all(["h2", "h3", "table", "p", "ul"]):
            if el.name == "h2":
                if cur_sub and cur_els and after_bag and not in_spinoff:
                    _consume_section_elements(cur_els, cur_sub)
                cur_sub = ""
                cur_els = []
                ht = to_clean_simp(el.get_text(" ", strip=True))
                if "包包信息" in ht:
                    after_bag = True
                    in_spinoff = False
                elif any(kw in ht for kw in SPINOFF_H2_KEYWORDS):
                    in_spinoff = True
                else:
                    in_spinoff = False
                continue
            if not after_bag or in_spinoff:
                continue
            if el.name == "h3":
                if cur_sub and cur_els:
                    _consume_section_elements(cur_els, cur_sub)
                ht3 = to_clean_simp(el.get_text(" ", strip=True))
                if any(k in ht3 for k in ("一次性获得", "重复获得", "商店购买", "捡拾", "挖掘")):
                    cur_sub = ht3
                    cur_els = []
                else:
                    cur_sub = ""
                    cur_els = []
            elif cur_sub and el.find_parent("table") is None:
                cur_els.append(el)
        if cur_sub and cur_els and after_bag and not in_spinoff:
            _consume_section_elements(cur_els, cur_sub)

    pickup_ability = _parse_pickup_ability_tables(pickup_tables)
    time_capsule = _parse_time_capsule(time_capsule_tables, pokedex_by_name)

    # ------------------------------------------------------------------
    # 「包包信息」购入价回填铁律：
    # 仅当该版本在 entries 中明确存在 method == "shop" 且自身无价格时才回填 buyPrice！
    # ------------------------------------------------------------------
    buy_price_by_ver: dict[str, tuple[int, str]] = {}
    for pr in prices:
        if "buy" in pr and pr["buy"] > 0:
            for v in pr["versions"]:
                if v not in buy_price_by_ver:
                    buy_price_by_ver[v] = (pr["buy"], pr["currency"])

    final_entries: list[dict[str, Any]] = []
    for e in entries:
        if e["method"] == "shop" and "price" not in e:
            # 按该条目版本查购入价；若不同版本价格不同，拆分条目
            by_price: dict[tuple[int, str] | None, list[str]] = defaultdict(list)
            for v in e["versions"]:
                by_price[buy_price_by_ver.get(v)].append(v)
            if len(by_price) == 1:
                p_info = next(iter(by_price.keys()))
                if p_info is not None:
                    e["price"], e["currency"] = p_info
                final_entries.append(e)
            else:
                for p_info, p_vers in by_price.items():
                    clone = dict(e)
                    clone["versions"] = sorted(p_vers, key=lambda v: VERSION_ORDER_INDEX[v])
                    if p_info is not None:
                        clone["price"], clone["currency"] = p_info
                    final_entries.append(clone)
        else:
            final_entries.append(e)

    # 去重完全相同的条目，并合并同（gen, vg, method, repeatable, shopKey, price, currency, dlcName, condition）的纯地点列表
    # （大幅降低体积并消除同一版本几十条道路刷屏；仅在 rawText != location 时保留 rawText）
    merged_groups: dict[tuple[Any, ...], list[dict[str, Any]]] = defaultdict(list)
    for e in final_entries:
        # 有不同条件或价格/商店的条目严格分桶，仅合并纯地点
        group_key = (
            e["gen"],
            tuple(e["versions"]),
            e["method"],
            e["repeatable"],
            e.get("shopKey"),
            e.get("price"),
            e.get("currency"),
            e.get("dlcName"),
            e.get("condition"),
        )
        merged_groups[group_key].append(e)

    dedup_entries: list[dict[str, Any]] = []
    for _gk, group in merged_groups.items():
        if len(group) == 1:
            dedup_entries.append(group[0])
            continue
        # 去重保留顺序
        locs: list[str] = []
        raws: list[str] = []
        for item in group:
            if item["location"] not in locs:
                locs.append(item["location"])
            if item["rawText"] not in raws:
                raws.append(item["rawText"])
        base = dict(group[0])
        base["location"] = "、".join(locs)
        base["rawText"] = "、".join(raws)
        base["confidence"] = min(g["confidence"] for g in group)
        merged_sp = _merge_span_lists(group, sep="、")
        if merged_sp:
            base["locSpans"] = merged_sp
        else:
            base.pop("locSpans", None)
        cond_sp = next((g["condLocSpans"] for g in group if g.get("condLocSpans")), None)
        if cond_sp:
            base["condLocSpans"] = cond_sp
        dedup_entries.append(base)

    dedup_entries.sort(
        key=lambda x: (-x["gen"], VERSION_ORDER_INDEX[x["versions"][0]]),
    )

    fallback_note = None
    if not dedup_entries and not pickup_ability and not time_capsule and plain_text_notes:
        fallback_note = "；".join(dict.fromkeys(plain_text_notes))

    return {
        "prices": prices,
        "entries": dedup_entries,
        "pickupAbility": pickup_ability,
        "timeCapsule": time_capsule,
        "eventSummaryCount": event_count,
        "fallbackNote": fallback_note,
    }


def _build_wiki_title_map(zim: Archive) -> dict[str, str]:
    """从 ZIM「道具列表」建立中文名 → 精确 wiki 页面标题映射（避开招式撞名/全角差异）。"""
    mapping: dict[str, str] = {}
    soup = read_zim_soup(zim, "道具列表", do_strip_hidden=True)
    if soup is None:
        return mapping
    for a in soup.find_all("a"):
        href = a.get("href") or ""
        title = (a.get("title") or "").strip()
        txt = to_clean_simp(a.get_text(" ", strip=True))
        if not txt or not title or not href:
            continue
        if href.startswith("File:") or href.startswith("http"):
            continue
        # 优先记录带（道具）后缀的精确标题
        if txt not in mapping or ("（道具）" in title and "（道具）" not in mapping[txt]):
            mapping[txt] = title
    return mapping


def _find_item_soup(zim: Archive, name_zh: str, wiki_map: dict[str, str]) -> tuple[str | None, BeautifulSoup | None]:
    """按精确优先级查找道具 ZIM 页面（确保全量命中，兼容全角字母与诅咒之符重定向）。"""
    alias_titles = {
        "诅咒之符": ["咒术之符（道具）", "咒术之符"],
    }
    candidates: list[str] = []
    if name_zh in wiki_map:
        candidates.append(wiki_map[name_zh])
    candidates.extend([f"{name_zh}（道具）", name_zh])

    fw = _ascii_to_fullwidth(name_zh)
    if fw != name_zh:
        candidates.extend([f"{fw}（道具）", fw])

    # 处理 ZIM 中个别繁体/全角组合
    extra_cands = alias_titles.get(name_zh, [])
    candidates.extend(extra_cands)

    # 额外常见半角全角替换变体（如 PP / X / Y / Z）
    for src, dst in [("PP", "ＰＰ"), ("XS", "ＸＳ"), ("XL", "ＸＬ"), ("X", "Ｘ"), ("Y", "Ｙ"), ("Z", "Ｚ"), ("S", "Ｓ"), ("M", "Ｍ"), ("L", "Ｌ")]:
        if src in name_zh:
            v = name_zh.replace(src, dst)
            candidates.extend([f"{v}（道具）", v])

    seen: set[str] = set()
    for cand in candidates:
        if not cand or cand in seen:
            continue
        seen.add(cand)
        s = read_zim_soup(zim, cand, do_strip_hidden=True)
        if s is not None:
            # 确认不是误命中的纯招式页（招式页无“包包信息”也无“获得方式”），除非是唯一命中
            body_txt = s.get_text(" ", strip=True)
            if "包包信息" in body_txt or "获得方式" in body_txt or "一次性获得" in body_txt or "道具" in cand:
                return cand, s
    # 最后兜底允许直接命中
    for cand in seen:
        s = read_zim_soup(zim, cand, do_strip_hidden=True)
        if s is not None:
            return cand, s
    return None, None


def _parse_pokemon_held_version_str(ver_str: str) -> tuple[list[str], str | None]:
    """解析 pokemon/*.json 中的中文版本串为 39 版本 ID 与可选 DLC 名。"""
    s = to_clean_simp(ver_str).replace("／", "/")
    dlc_name = None
    if "碧之假面" in s or "北上" in s:
        dlc_name = "碧之假面"
    elif "蓝之圆盘" in s or "蓝莓" in s:
        dlc_name = "蓝之圆盘"
    elif "铠之孤岛" in s or "铠岛" in s:
        dlc_name = "铠之孤岛"
    elif "冠之雪原" in s or "雪原" in s:
        dlc_name = "冠之雪原"

    found: list[str] = []
    # 先按 / 切分；无斜杠时使用长词剥离法处理“珍珠白金”“珍珠心金魂银”等连写串
    rem = s
    for kw, vids in ZH_VERSION_TOKENS:
        if kw in rem:
            if len(kw) == 1:
                if kw == "黑" and "黑2" in s:
                    continue
                if kw == "白" and "白2" in s:
                    continue
                if kw == "红" and ("火红" in s or "红宝石" in s):
                    continue
                if kw == "绿" and ("叶绿" in s or "绿宝石" in s):
                    continue
                if kw == "蓝" and ("蓝宝石" in s or "蓝之" in s or "蓝莓" in s):
                    continue
                if kw == "金" and ("心金" in s or "白金" in s):
                    continue
                if kw == "银" and "魂银" in s:
                    continue
            if kw in ("X", "Y") and not re.search(rf"(?<![A-Za-z]){kw}(?![A-Za-z])", rem):
                continue
            for v in vids:
                if v not in found:
                    found.append(v)
            rem = rem.replace(kw, " ")

    found.sort(key=lambda v: VERSION_ORDER_INDEX[v])
    return found, dlc_name


def _parse_en_abbr_versions(abbr_str: str) -> tuple[list[str], str | None]:
    """解析 items.json wildHolders[].versions 英文缩写为标准 versionId 与可选 DLC。"""
    s = abbr_str.strip()
    dlc_name = None
    if "碧之假面" in s or s == "TM":
        dlc_name = "碧之假面"
    elif "蓝之圆盘" in s or s == "ID":
        dlc_name = "蓝之圆盘"

    # 剥离括注
    s_clean = re.sub(r"[（(][^）)]*[）)]", "", s)
    # 拆解已知粘连词
    s_clean = s_clean.replace("PHGSS", "P/HGSS").replace("DPPt", "DPt")
    found: list[str] = []
    for tok in re.split(r"[/,、\s]+", s_clean):
        tok = tok.strip()
        if not tok:
            continue
        if tok in EN_ABBR_TO_VERSIONS:
            for v in EN_ABBR_TO_VERSIONS[tok]:
                if v not in found:
                    found.append(v)
        else:
            # 兜底尝试中文版本词
            sub_v, sub_dlc = _parse_pokemon_held_version_str(tok)
            if sub_dlc and not dlc_name:
                dlc_name = sub_dlc
            for v in sub_v:
                if v not in found:
                    found.append(v)
    found.sort(key=lambda v: VERSION_ORDER_INDEX[v])
    return found, dlc_name


def _collect_merged_wild_holders(
    items_list: list[dict[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    """
    双向合并 public/data/pokemon/*.json 的 battle.heldItems（141 种）与 items.json 的 wildHolders（126 种），
    输出按 (item_id -> [{ pokemonId, formKey?, versions, chance, isDlc?, dlcName? }]) 规范化列表。
    """
    name_to_id: dict[str, str] = {}
    for it in items_list:
        name_to_id[to_clean_simp(it["nameZh"])] = it["id"]
        for al in it.get("aliases") or []:
            name_to_id.setdefault(to_clean_simp(al), it["id"])

    # item_id -> (pid, formKey, chance, dlcName) -> set[versionId]
    merged: dict[str, dict[tuple[int, str | None, str, str | None], set[str]]] = defaultdict(
        lambda: defaultdict(set)
    )

    # 1. 读取 pokemon/*.json（补全 Gen 2 老树果、破坏基因与定点自带道具，且修复脏词元）
    for pk_path in sorted(POKEMON_DATA_DIR.glob("*.json")):
        if not pk_path.stem.isdigit():
            continue
        pk = json.loads(pk_path.read_text(encoding="utf-8"))
        pid = int(pk["id"])
        for hi in (pk.get("battle") or {}).get("heldItems") or []:
            it_nm = to_clean_simp(hi.get("item") or "")
            it_id = name_to_id.get(it_nm)
            if not it_id:
                continue
            chance = str(hi.get("chance") or "").strip()
            if not chance:
                continue
            raw_fk = hi.get("formKey") or None
            vids, dlc_name = _parse_pokemon_held_version_str(hi.get("versions") or "")
            if not vids:
                continue
            merged[it_id][(pid, raw_fk, chance, dlc_name)].update(vids)

    # 2. 合并 items.json wildHolders（补充 ZIM 总表覆盖而单页可能略过的记录，但跳过与 pokemon 矛盾的 TM 误标）
    for it in items_list:
        it_id = it["id"]
        for wh in it.get("wildHolders") or []:
            pid = int(wh["pokemonId"])
            raw_fk = wh.get("formKey") or None
            chance = str(wh.get("chance") or "").strip()
            ver_raw = str(wh.get("versions") or "").strip()
            if not chance or not ver_raw:
                continue
            # 对电力增幅器 / 熔岩增幅器孤立 "P" 等已由 pokemon/*.json 精确给出的物种，
            # 仅合并 pokemon/*.json 中尚未包含的新版本（避免覆盖 50%/5% 的精准对应）
            vids, dlc_name = _parse_en_abbr_versions(ver_raw)
            if not vids:
                continue
            if it_id in ("electirizer", "magmarizer") and ver_raw in ("P", "Pearl") and pid in (125, 126, 239, 240, 466, 467):
                continue
            existing_vers_for_pk = set()
            for (ep, efk, _ech, _edlc), evs in merged[it_id].items():
                if ep == pid and efk == raw_fk:
                    existing_vers_for_pk.update(evs)
            missing_vids = [v for v in vids if v not in existing_vers_for_pk]
            if missing_vids:
                merged[it_id][(pid, raw_fk, chance, dlc_name)].update(missing_vids)

    # 3. 整形与按 pokemonId 升序、概率降序排列
    out: dict[str, list[dict[str, Any]]] = {}
    for it_id, rows_map in merged.items():
        rows: list[dict[str, Any]] = []
        for (pid, fk, chance, dlc_name), vid_set in sorted(
            rows_map.items(),
            key=lambda kv: (
                kv[0][0],
                kv[0][1] or "",
                -float(re.sub(r"[^\d.]", "", kv[0][2]) or 0),
                min(VERSION_ORDER_INDEX[v] for v in kv[1]),
            ),
        ):
            vids = sorted(vid_set, key=lambda v: VERSION_ORDER_INDEX[v])
            row: dict[str, Any] = {
                "pokemonId": pid,
                "versions": vids,
                "chance": chance,
            }
            if fk:
                row["formKey"] = fk
            if dlc_name:
                row["isDlc"] = True
                row["dlcName"] = dlc_name
            rows.append(row)
        out[it_id] = rows
    return out


class VersionGroupInterner:
    """将 versionId 列表 intern 为紧凑的 versionGroups 键名，显著降低 JSON 体积。"""

    def __init__(self) -> None:
        self.groups: dict[str, list[str]] = {}
        self._tuple_to_key: dict[tuple[str, ...], str] = {}
        self._auto_idx = 0

    def intern(self, versions: list[str]) -> str:
        clean = sorted(
            {v for v in versions if v in VALID_VERSION_SET},
            key=lambda v: VERSION_ORDER_INDEX[v],
        )
        if not clean:
            raise ValueError(f"空或非法的 versionId 列表: {versions}")
        tup = tuple(clean)
        if tup in self._tuple_to_key:
            return self._tuple_to_key[tup]
        name = NAMED_VERSION_GROUPS.get(tup)
        if not name:
            self._auto_idx += 1
            name = f"vg{self._auto_idx}"
        self._tuple_to_key[tup] = name
        self.groups[name] = list(tup)
        return name


def main() -> None:
    t0 = time.time()
    items_data = json.loads(OUT_ITEMS_PATH.read_text(encoding="utf-8"))
    items_list: list[dict[str, Any]] = items_data["items"]
    pokedex_list: list[dict[str, Any]] = json.loads(INDEX_JSON_PATH.read_text(encoding="utf-8"))
    pokedex_by_name: dict[str, int] = {to_clean_simp(p["nameZh"]): int(p["id"]) for p in pokedex_list}

    zim_path = find_zim_path(WIKI_DATA_DIR)
    print(f"读取离线归档：{zim_path}")
    zim = Archive(str(zim_path))
    wiki_map = _build_wiki_title_map(zim)
    print(f"道具列表映射：{len(wiki_map)} 条")

    merged_wild = _collect_merged_wild_holders(items_list)
    print(f"野生携带双向合并完成：{len(merged_wild)} 种道具")

    interner = VersionGroupInterner()
    loc_ctx = load_location_link_context()
    loc_pool = LocPoolInterner() if loc_ctx else None
    unique_name_to_id: dict[str, str] = {}
    if loc_ctx:
        loc_idx_path = ROOT_DIR / "public" / "data" / "locations-index.json"
        if loc_idx_path.exists():
            loc_idx = json.loads(loc_idx_path.read_text(encoding="utf-8"))
            nm_counts = Counter(l["nameZh"] for l in loc_idx.get("locations") or [])
            for l in loc_idx.get("locations") or []:
                if nm_counts[l["nameZh"]] == 1:
                    unique_name_to_id[l["nameZh"]] = l["id"]
        print(f"已加载地点锚点映射：titleToId={len(loc_ctx['titleToId'])}, uniqueNames={len(unique_name_to_id)}")
    out_items: dict[str, dict[str, Any]] = {}

    hit_count = 0
    covered_count = 0
    text_only_count = 0
    unobtainable_count = 0
    missing_pages: list[str] = []
    method_counter: Counter[str] = Counter()
    total_entries = 0

    for it in items_list:
        it_id: str = it["id"]
        name_zh: str = it["nameZh"]

        page_title, soup = _find_item_soup(zim, name_zh, wiki_map)
        if soup is None:
            missing_pages.append(name_zh)
            parsed = {
                "prices": [],
                "entries": [],
                "pickupAbility": [],
                "timeCapsule": [],
                "eventSummaryCount": 0,
                "fallbackNote": None,
            }
        else:
            hit_count += 1
            parsed = _extract_item_page_acquisition(soup, pokedex_by_name, loc_ctx, loc_pool, unique_name_to_id)

        # 合并同（gen, buy, sell, currency）价格行，并以紧凑数组行输出 [gen, vg, buy, sell, currency]
        merged_prices: dict[tuple[Any, ...], set[str]] = defaultdict(set)
        for pr in parsed["prices"]:
            pkey = (pr["gen"], pr.get("buy"), pr.get("sell"), pr["currency"])
            merged_prices[pkey].update(pr["versions"])
        prices_out: list[list[Any]] = []
        for (p_gen, p_buy, p_sell, p_cur), p_vers in sorted(
            merged_prices.items(),
            key=lambda kv: (-kv[0][0], min(VERSION_ORDER_INDEX[v] for v in kv[1])),
        ):
            prices_out.append([
                p_gen,
                interner.intern(sorted(p_vers, key=lambda v: VERSION_ORDER_INDEX[v])),
                p_buy,
                p_sell,
                p_cur,
            ])

        # 紧凑数组行输出（裁剪尾部 null）：
        # [gen, vg, method, rep(1/0/null), location, shopKey, price, currency, dlcName, condition, rawText, confidence, locSpans, condLocSpans]
        entries_out: list[list[Any]] = []
        for e in parsed["entries"]:
            rep_val = 1 if e["repeatable"] is True else (0 if e["repeatable"] is False else None)
            raw_opt = e["rawText"] if (e["rawText"] != e["location"] and not e.get("condition")) else None
            conf_opt = e["confidence"] if e["confidence"] != 1 else None
            row: list[Any] = [
                e["gen"],
                interner.intern(e["versions"]),
                e["method"],
                rep_val,
                e["location"],
                e.get("shopKey"),
                e.get("price"),
                e.get("currency"),
                e.get("dlcName"),
                e.get("condition"),
                raw_opt,
                conf_opt,
                e.get("locSpans"),
                e.get("condLocSpans"),
            ]
            while row and row[-1] is None:
                row.pop()
            entries_out.append(row)
            method_counter[e["method"]] += 1
            total_entries += 1

        pickup_out: list[dict[str, Any]] = []
        for pa in parsed["pickupAbility"]:
            pickup_out.append({
                "gen": pa["gen"],
                "vg": interner.intern(pa["versions"]),
                "levelRange": pa["levelRange"],
                "chance": pa["chance"],
            })

        wild_out: list[dict[str, Any]] = []
        for wh in merged_wild.get(it_id, []):
            wr: dict[str, Any] = {
                "pokemonId": wh["pokemonId"],
                "vg": interner.intern(wh["versions"]),
                "chance": wh["chance"],
            }
            if "formKey" in wh:
                wr["formKey"] = wh["formKey"]
            if wh.get("isDlc"):
                wr["isDlc"] = True
                wr["dlcName"] = wh["dlcName"]
            wild_out.append(wr)

        tc_out: list[dict[str, Any]] = []
        for tc in parsed["timeCapsule"]:
            tc_out.append({
                "pokemonId": tc["pokemonId"],
                "vg": interner.intern(tc["versions"]),
            })

        has_structured = bool(entries_out or pickup_out or wild_out or tc_out)
        fallback_note = parsed["fallbackNote"]
        if has_structured:
            status = "available"
            covered_count += 1
        elif fallback_note:
            status = "text_only"
            text_only_count += 1
        else:
            status = "unobtainable"
            unobtainable_count += 1

        item_record: dict[str, Any] = {"status": status}
        if prices_out:
            item_record["prices"] = prices_out
        if entries_out:
            item_record["entries"] = entries_out
        if pickup_out:
            item_record["pickupAbility"] = pickup_out
        if wild_out:
            item_record["wildHolders"] = wild_out
        if tc_out:
            item_record["timeCapsule"] = tc_out
        if parsed["eventSummaryCount"] > 0:
            item_record["eventSummaryCount"] = parsed["eventSummaryCount"]
        if fallback_note and not has_structured:
            item_record["fallbackNote"] = fallback_note

        out_items[it_id] = item_record

    payload = {
        "version": 1,
        "format": "compact-v1",
        "source": "52poke-wiki",
        "archiveDate": ARCHIVE_DATE,
        "itemCount": len(items_list),
        "coveredCount": covered_count,
        "entryFields": [
            "gen", "vg", "method", "repeatable", "location",
            "shopKey", "price", "currency", "dlcName", "condition",
            "rawText", "confidence", "locSpans", "condLocSpans",
        ],
        "priceFields": ["gen", "vg", "buy", "sell", "currency"],
        "versionGroups": interner.groups,
        "locPool": loc_pool.pool if loc_pool else [],
        "items": out_items,
    }

    OUT_ACQ_PATH.parent.mkdir(parents=True, exist_ok=True)
    raw_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    OUT_ACQ_PATH.write_text(raw_json, encoding="utf-8")

    size_kb = len(raw_json.encode("utf-8")) / 1024
    print(f"\n=== 构建完成 ({time.time() - t0:.2f}s) ===")
    print(f"页面命中：{hit_count}/{len(items_list)}，缺失：{missing_pages}")
    print(f"结构化覆盖：{covered_count}/{len(items_list)} ({covered_count/len(items_list)*100:.2f}%)")
    print(f"纯文本降级：{text_only_count}，无常规途径：{unobtainable_count}")
    print(f"总获取条目：{total_entries}，versionGroups 数：{len(interner.groups)}")
    print(f"方法分布：{dict(method_counter.most_common())}")
    print(f"输出文件：{OUT_ACQ_PATH} ({size_kb:.1f} KB)")

    non_avail = [(k, v["status"], v.get("fallbackNote")) for k, v in out_items.items() if v["status"] != "available"]
    if non_avail:
        print(f"非 available 道具 ({len(non_avail)}): {non_avail}")


if __name__ == "__main__":
    main()
