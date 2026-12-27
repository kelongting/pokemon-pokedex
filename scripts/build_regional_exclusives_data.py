#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从本机神奇宝贝百科（52poke）官方离线 XML 归档提取：
1. 全世代（1–9 世代）官方地区图鉴编号总表 -> public/data/regional-dexes.json
2. 全世代主线双版本及 DLC 版本限定宝可梦对照表 -> public/data/version-exclusives.json

数据源（仅只读访问，不发起联网请求）：
- /Users/mac/Documents/my github/52poke-wiki/data/52poke-2026.09.27.xml.gz
- 本项目 public/data/pokedex-index.json（用于 100% 校验 pokemonId 与 formKey 外键）
"""

from __future__ import annotations

import gzip
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# 路径与常量
# ---------------------------------------------------------------------------
ROOT_DIR = Path(__file__).resolve().parent.parent
WIKI_DATA_DIR = Path(
    os.environ.get(
        "POKE_WIKI_DATA_DIR",
        "/Users/mac/Documents/my github/52poke-wiki/data",
    )
)
WIKI_XML_PATH = WIKI_DATA_DIR / "52poke-2026.09.27.xml.gz"
POKEDEX_INDEX_PATH = ROOT_DIR / "public" / "data" / "pokedex-index.json"
OUT_REGIONAL_DEXES_PATH = ROOT_DIR / "public" / "data" / "regional-dexes.json"
OUT_VERSION_EXCLUSIVES_PATH = ROOT_DIR / "public" / "data" / "version-exclusives.json"
ARCHIVE_DATE = "2026-09-27"

TARGET_WIKI_TITLES: set[str] = {
    "版本限定宝可梦",
    "宝可梦列表（按关都图鉴编号）",
    "宝可梦列表（按城都图鉴编号）",
    "宝可梦列表（按丰缘图鉴编号）",
    "宝可梦列表（按神奥图鉴编号）",
    "宝可梦列表（按合众图鉴编号）",
    "宝可梦列表（按新合众图鉴编号）",
    "宝可梦列表（按卡洛斯图鉴编号）",
    "宝可梦列表（按阿罗拉图鉴编号）",
    "宝可梦列表（按新阿罗拉图鉴编号）",
    "宝可梦列表（按伽勒尔图鉴编号）",
    "宝可梦列表（按铠岛图鉴编号）",
    "宝可梦列表（按王冠雪原图鉴编号）",
    "宝可梦列表（按洗翠图鉴编号）",
    "宝可梦列表（按帕底亚图鉴编号）",
    "宝可梦列表（按北上图鉴编号）",
    "宝可梦列表（按蓝莓图鉴编号）",
    "宝可梦列表（按密阿雷图鉴编号）",
    "宝可梦列表（按异次元图鉴编号）",
}

# 繁简字符统一表（覆盖本任务文本中可能出现的繁体字）
_TRAD_CHAR_MAP: dict[str, str] = {
    "寶": "宝",
    "夢": "梦",
    "圖": "图",
    "鑑": "鉴",
    "編": "编",
    "號": "号",
    "豐": "丰",
    "緣": "缘",
    "奧": "奥",
    "眾": "众",
    "羅": "罗",
    "鎧": "铠",
    "島": "岛",
    "異": "异",
    "藍": "蓝",
    "關": "关",
    "雙": "双",
    "單": "单",
    "態": "态",
    "擊": "击",
    "連": "连",
    "條": "条",
    "紋": "纹",
    "樣": "样",
    "頭": "头",
    "蓋": "盖",
    "龍": "龙",
    "戰": "战",
    "護": "护",
    "鋼": "钢",
    "鐵": "铁",
    "蝦": "虾",
    "揮": "挥",
    "擲": "掷",
    "蕩": "荡",
    "葉": "叶",
    "惡": "恶",
    "飛": "飞",
    "貓": "猫",
    "長": "长",
    "馬": "马",
    "電": "电",
    "風": "风",
    "蟲": "虫",
    "鳥": "鸟",
    "獸": "兽",
    "龜": "龟",
    "鶴": "鹤",
    "鱗": "鳞",
    "蔥": "葱",
    "遊": "游",
    "蒼": "苍",
    "響": "响",
    "瑪": "玛",
    "圓": "圆",
    "絲": "丝",
    "蠍": "蝎",
    "頓": "顿",
    "飄": "飘",
    "鴨": "鸭",
    "錄": "录",
    "傳": "传",
    "說": "说",
    "與": "与",
    "僅": "仅",
    "為": "为",
    "點": "点",
    "過": "过",
    "進": "进",
    "還": "还",
    "獲": "获",
    "參": "参",
    "團": "团",
    "體": "体",
    "極": "极",
    "險": "险",
    "貼": "贴",
    "紙": "纸",
    "兌": "兑",
    "換": "换",
}
_TRAD_TRANS = str.maketrans(_TRAD_CHAR_MAP)


def to_simp(text: str) -> str:
    """将常见繁体字符统一转为简体，并清除零宽字符与多余空白。"""
    cleaned = re.sub(r"[\u200e\u200f\ufeff]", "", text)
    return " ".join(cleaned.translate(_TRAD_TRANS).split()).strip()


# ---------------------------------------------------------------------------
# 加载 pokedex-index.json 外键索引
# ---------------------------------------------------------------------------
def load_pokedex_foreign_keys() -> tuple[dict[int, dict[str, Any]], dict[int, set[str]]]:
    items = json.loads(POKEDEX_INDEX_PATH.read_text("utf-8"))
    by_id: dict[int, dict[str, Any]] = {}
    valid_forms: dict[int, set[str]] = {}
    for p in items:
        pid = int(p["id"])
        by_id[pid] = p
        valid_forms[pid] = {f["key"] for f in p.get("forms") or []}
    return by_id, valid_forms


# ---------------------------------------------------------------------------
# 流式读取 52poke XML 归档
# ---------------------------------------------------------------------------
def extract_target_pages(xml_path: Path, target_titles: set[str]) -> dict[str, str]:
    if not xml_path.exists():
        raise FileNotFoundError(f"未找到 52poke XML 归档：{xml_path}")

    pages: dict[str, str] = {}
    with gzip.open(xml_path, "rb") as fh:
        current_title: str | None = None
        for _, elem in ET.iterparse(fh, events=("end",)):
            tag = elem.tag.rsplit("}", 1)[-1]
            if tag == "title":
                current_title = elem.text
            elif tag == "text":
                if current_title in target_titles:
                    pages[current_title] = elem.text or ""
            elif tag == "page":
                current_title = None
                elem.clear()

    missing = target_titles - set(pages.keys())
    if missing:
        raise RuntimeError(f"XML 归档中缺少目标页面：{sorted(missing)}")
    return pages


# ---------------------------------------------------------------------------
# 地区图鉴解析（{{rdex|...}} 与 {{rdex/J|...}}）
# ---------------------------------------------------------------------------
_RDEX_RE = re.compile(r"^\{\{([Rr]dex(?:/J)?)\|(.+?)\}\}$")


def parse_rdex_template(line: str) -> tuple[str, list[str], dict[str, str]] | None:
    m = _RDEX_RE.match(line.strip())
    if not m:
        return None
    tpl = m.group(1).lower()
    raw_params = m.group(2).split("|")
    positional: list[str] = []
    kwargs: dict[str, str] = {}
    for seg in raw_params:
        if "=" in seg:
            k, v = seg.split("=", 1)
            kwargs[to_simp(k)] = to_simp(v)
        else:
            positional.append(to_simp(seg))
    return tpl, positional, kwargs


def resolve_rdex_form_key(
    pokemon_id: int,
    raw_form: str | None,
    valid_forms: dict[int, set[str]],
) -> str | None:
    """将 52poke 地区图鉴中的 形态= 参数精确映射为 pokedex-index.json 的 formKey。"""
    if not raw_form:
        return None
    f = to_simp(raw_form)
    available = valid_forms.get(pokemon_id, set())

    # 默认形态显式省略 formKey
    if f in ("草木", "西海", "一击流", "红条纹", "红条纹的样子", "普通", "通常"):
        return None

    direct_map: dict[str, str] = {
        "阿罗拉": "alola",
        "洗翠": "hisui",
        "白条纹": "white-striped",
        "白条纹的样子": "white-striped",
        "蓝条纹": "blue-striped",
        "蓝条纹的样子": "blue-striped",
        "赫月": "bloodmoon",
        "呼拉呼拉": "pau",
        "啪滋啪滋": "pom-pom",
        "轻盈轻盈": "sensu",
        "连击流": "rapid-strike",
        "东海": "form2",
    }

    if f == "伽勒尔":
        if "galar" in available:
            return "galar"
        if pokemon_id == 555 and "galar-standard" in available:
            return "galar-standard"
    elif f == "帕底亚":
        if "paldea" in available:
            return "paldea"
        if pokemon_id == 128 and "paldea-combat-breed" in available:
            return "paldea-combat-breed"
    elif f == "砂土":
        if "sandy" in available:
            return "sandy"
        if "form2" in available:
            return "form2"
    elif f == "垃圾":
        if "trash" in available:
            return "trash"
        if "form3" in available:
            return "form3"
    elif f in direct_map:
        mapped = direct_map[f]
        if mapped in available:
            return mapped

    raise ValueError(
        f"无法映射地区图鉴形态参数：pokemonId={pokemon_id}, raw_form={raw_form!r}, available={sorted(available)}"
    )


def parse_standard_rdex_entries(
    wikitext: str,
    valid_forms: dict[int, set[str]],
    *,
    only_h2: str | None = None,
    only_h3: str | None = None,
    exclude_h2_prefixes: tuple[str, ...] = (),
) -> list[dict[str, Any]]:
    """
    解析常规 {{rdex|...}} 页面。
    若同一地区图鉴编号存在多形态行（如洗翠 #168/#169/#202、铠岛 #101），
    保留官方图鉴主展示行（首行），确保 dexNumber 严格唯一不撞号。
    """
    cur_h2 = ""
    cur_h3 = ""
    entries: list[dict[str, Any]] = []
    seen_dex_nums: set[int] = set()

    for raw_line in wikitext.splitlines():
        ls = raw_line.strip()
        if ls.startswith("===") and ls.endswith("==="):
            cur_h3 = to_simp(ls.strip("= ").strip())
            continue
        if ls.startswith("==") and ls.endswith("=="):
            cur_h2 = to_simp(ls.strip("= ").strip())
            cur_h3 = ""
            continue

        if only_h2 is not None and cur_h2 != only_h2:
            continue
        if only_h3 is not None and cur_h3 != only_h3:
            continue
        if exclude_h2_prefixes and any(cur_h2.startswith(p) for p in exclude_h2_prefixes):
            continue

        parsed = parse_rdex_template(ls)
        if not parsed:
            continue
        tpl, pos, kw = parsed
        if tpl != "rdex":
            continue
        if len(pos) < 2 or not pos[0].isdigit() or not pos[1].isdigit():
            raise ValueError(f"异常 rdex 行：{ls}")

        dex_num = int(pos[0])
        pokemon_id = int(pos[1])

        if dex_num in seen_dex_nums:
            # 同一编号的次要形态行跳过，保持官方编号 1:1 唯一不撞号
            continue
        seen_dex_nums.add(dex_num)

        form_raw = kw.get("形态") or kw.get("form") or kw.get("f")
        form_key = resolve_rdex_form_key(pokemon_id, form_raw, valid_forms)

        entry: dict[str, Any] = {
            "dexNumber": dex_num,
            "pokemonId": pokemon_id,
        }
        if form_key:
            entry["formKey"] = form_key
        entries.append(entry)

    entries.sort(key=lambda x: x["dexNumber"])
    return entries


def parse_dual_rdex_j_entries(
    wikitext: str,
    valid_forms: dict[int, set[str]],
    *,
    use_new: bool,
) -> list[dict[str, Any]]:
    """解析 {{rdex/J|旧编号|新编号|全国编号|...}}（城都 GSC/HGSS、丰缘 RSE/ORAS）。"""
    entries: list[dict[str, Any]] = []
    seen_dex_nums: set[int] = set()

    for raw_line in wikitext.splitlines():
        parsed = parse_rdex_template(raw_line)
        if not parsed:
            continue
        tpl, pos, kw = parsed
        if tpl != "rdex/j":
            continue
        if len(pos) < 3 or not pos[2].isdigit():
            raise ValueError(f"异常 rdex/J 行：{raw_line}")

        col = pos[1] if use_new else pos[0]
        if not col.isdigit():
            continue

        dex_num = int(col)
        pokemon_id = int(pos[2])
        if dex_num in seen_dex_nums:
            continue
        seen_dex_nums.add(dex_num)

        form_raw = kw.get("形态") or kw.get("form") or kw.get("f")
        form_key = resolve_rdex_form_key(pokemon_id, form_raw, valid_forms)

        entry: dict[str, Any] = {
            "dexNumber": dex_num,
            "pokemonId": pokemon_id,
        }
        if form_key:
            entry["formKey"] = form_key
        entries.append(entry)

    entries.sort(key=lambda x: x["dexNumber"])
    return entries


def build_regional_dexes(
    pages: dict[str, str],
    by_id: dict[int, dict[str, Any]],
    valid_forms: dict[int, set[str]],
) -> list[dict[str, Any]]:
    """按最新世代到经典世代顺序构建全世代官方地区图鉴列表（24 份）。"""
    specs: list[dict[str, Any]] = [
        # ---- 第 9 世代 ----
        {
            "id": "paldea",
            "name": "帕底亚图鉴",
            "region": "帕底亚",
            "gen": 9,
            "gameVersionIds": ["scarlet", "violet"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按帕底亚图鉴编号）"], valid_forms),
            "expected_range": (1, 400),
        },
        {
            "id": "kitakami",
            "name": "北上乡图鉴",
            "region": "北上乡",
            "gen": 9,
            "gameVersionIds": ["scarlet", "violet"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按北上图鉴编号）"], valid_forms),
            "expected_range": (1, 200),
        },
        {
            "id": "blueberry",
            "name": "蓝莓学院图鉴",
            "region": "蓝莓学院",
            "gen": 9,
            "gameVersionIds": ["scarlet", "violet"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按蓝莓图鉴编号）"], valid_forms),
            "expected_range": (1, 243),
        },
        {
            "id": "lumiose",
            "name": "密阿雷图鉴",
            "region": "密阿雷市",
            "gen": 9,
            "gameVersionIds": ["legends-za"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按密阿雷图鉴编号）"], valid_forms),
            "expected_range": (1, 232),
        },
        {
            "id": "hyperspace",
            "name": "异次元图鉴",
            "region": "异次元密阿雷",
            "gen": 9,
            "gameVersionIds": ["legends-za"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按异次元图鉴编号）"], valid_forms),
            "expected_range": (1, 132),
        },
        # ---- 第 8 世代 ----
        {
            "id": "hisui",
            "name": "洗翠图鉴",
            "region": "洗翠",
            "gen": 8,
            "gameVersionIds": ["legends-arceus"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按洗翠图鉴编号）"],
                valid_forms,
                only_h2="宝可梦列表（按洗翠图鉴编号）",
            ),
            "expected_range": (1, 242),
        },
        {
            "id": "galar",
            "name": "伽勒尔图鉴",
            "region": "伽勒尔",
            "gen": 8,
            "gameVersionIds": ["sword", "shield"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按伽勒尔图鉴编号）"], valid_forms),
            "expected_range": (1, 400),
        },
        {
            "id": "isle-of-armor",
            "name": "铠岛图鉴",
            "region": "伽勒尔·铠岛",
            "gen": 8,
            "gameVersionIds": ["sword", "shield"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按铠岛图鉴编号）"], valid_forms),
            "expected_range": (1, 211),
        },
        {
            "id": "crown-tundra",
            "name": "王冠雪原图鉴",
            "region": "伽勒尔·王冠雪原",
            "gen": 8,
            "gameVersionIds": ["sword", "shield"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按王冠雪原图鉴编号）"], valid_forms),
            "expected_range": (1, 210),
        },
        # ---- 第 7 世代 ----
        {
            "id": "kanto-lgpe",
            "name": "关都图鉴（Let's Go）",
            "region": "关都",
            "gen": 7,
            "gameVersionIds": ["lets-go-pikachu", "lets-go-eevee"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按关都图鉴编号）"], valid_forms),
            "expected_range": (1, 153),
        },
        {
            "id": "alola-usum",
            "name": "新阿罗拉图鉴（究极日月）",
            "region": "阿罗拉",
            "gen": 7,
            "gameVersionIds": ["ultra-sun", "ultra-moon"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按新阿罗拉图鉴编号）"],
                valid_forms,
                only_h2="宝可梦列表（按新阿罗拉图鉴编号）",
            ),
            "expected_range": (1, 403),
        },
        {
            "id": "alola-sm",
            "name": "阿罗拉图鉴（太阳/月亮）",
            "region": "阿罗拉",
            "gen": 7,
            "gameVersionIds": ["sun", "moon"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按阿罗拉图鉴编号）"],
                valid_forms,
                only_h2="宝可梦列表（按阿罗拉图鉴编号）",
            ),
            "expected_range": (1, 302),
        },
        # ---- 第 6 世代 ----
        {
            "id": "hoenn-oras",
            "name": "新丰缘图鉴（ORAS）",
            "region": "丰缘",
            "gen": 6,
            "gameVersionIds": ["omega-ruby", "alpha-sapphire"],
            "entries": parse_dual_rdex_j_entries(
                pages["宝可梦列表（按丰缘图鉴编号）"], valid_forms, use_new=True
            ),
            "expected_range": (1, 211),
        },
        {
            "id": "kalos-central",
            "name": "卡洛斯中央图鉴",
            "region": "卡洛斯",
            "gen": 6,
            "gameVersionIds": ["x", "y"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按卡洛斯图鉴编号）"],
                valid_forms,
                only_h3="卡洛斯中央地区",
            ),
            "expected_range": (1, 153),
        },
        {
            "id": "kalos-coastal",
            "name": "卡洛斯海岸图鉴",
            "region": "卡洛斯",
            "gen": 6,
            "gameVersionIds": ["x", "y"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按卡洛斯图鉴编号）"],
                valid_forms,
                only_h3="卡洛斯海岸地区",
            ),
            "expected_range": (1, 153),
        },
        {
            "id": "kalos-mountain",
            "name": "卡洛斯山岳图鉴",
            "region": "卡洛斯",
            "gen": 6,
            "gameVersionIds": ["x", "y"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按卡洛斯图鉴编号）"],
                valid_forms,
                only_h3="卡洛斯山-{岳}-地区",
            ),
            "expected_range": (1, 151),
        },
        # ---- 第 5 世代 ----
        {
            "id": "unova-b2w2",
            "name": "新合众图鉴（黑2/白2）",
            "region": "合众",
            "gen": 5,
            "gameVersionIds": ["black-2", "white-2"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按新合众图鉴编号）"], valid_forms),
            "expected_range": (0, 300),
        },
        {
            "id": "unova-bw",
            "name": "合众图鉴（黑/白）",
            "region": "合众",
            "gen": 5,
            "gameVersionIds": ["black", "white"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按合众图鉴编号）"], valid_forms),
            "expected_range": (0, 155),
        },
        # ---- 第 4 世代 ----
        {
            "id": "johto-hgss",
            "name": "新城都图鉴（心金/魂银）",
            "region": "城都",
            "gen": 4,
            "gameVersionIds": ["heartgold", "soulsilver"],
            "entries": parse_dual_rdex_j_entries(
                pages["宝可梦列表（按城都图鉴编号）"], valid_forms, use_new=True
            ),
            "expected_range": (1, 256),
        },
        {
            "id": "sinnoh-pt",
            "name": "神奥图鉴（白金）",
            "region": "神奥",
            "gen": 4,
            "gameVersionIds": ["platinum"],
            "entries": parse_standard_rdex_entries(pages["宝可梦列表（按神奥图鉴编号）"], valid_forms),
            "expected_range": (1, 210),
        },
        {
            "id": "sinnoh-bdsp",
            "name": "神奥图鉴（珍钻/BDSP）",
            "region": "神奥",
            "gen": 4,
            "gameVersionIds": ["brilliant-diamond", "shining-pearl", "diamond", "pearl"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按神奥图鉴编号）"],
                valid_forms,
                only_h2="宝可梦列表（按神奥图鉴编号）",
            ),
            "expected_range": (1, 151),
        },
        # ---- 第 3 世代 ----
        {
            "id": "hoenn-rse",
            "name": "丰缘图鉴（红蓝绿宝石）",
            "region": "丰缘",
            "gen": 3,
            "gameVersionIds": ["ruby", "sapphire", "emerald"],
            "entries": parse_dual_rdex_j_entries(
                pages["宝可梦列表（按丰缘图鉴编号）"], valid_forms, use_new=False
            ),
            "expected_range": (1, 202),
        },
        # ---- 第 2 世代 ----
        {
            "id": "johto-gsc",
            "name": "城都图鉴（金/银/水晶）",
            "region": "城都",
            "gen": 2,
            "gameVersionIds": ["gold", "silver", "crystal"],
            "entries": parse_dual_rdex_j_entries(
                pages["宝可梦列表（按城都图鉴编号）"], valid_forms, use_new=False
            ),
            "expected_range": (1, 251),
        },
        # ---- 第 1 世代 ----
        {
            "id": "kanto",
            "name": "关都图鉴（经典 151）",
            "region": "关都",
            "gen": 1,
            "gameVersionIds": ["red", "green", "blue", "yellow", "firered", "leafgreen"],
            "entries": parse_standard_rdex_entries(
                pages["宝可梦列表（按关都图鉴编号）"],
                valid_forms,
                only_h2="宝可梦列表（按关都图鉴编号）",
            ),
            "expected_range": (1, 151),
        },
    ]

    result: list[dict[str, Any]] = []
    for spec in specs:
        entries = spec["entries"]
        exp_min, exp_max = spec["expected_range"]
        nums = [e["dexNumber"] for e in entries]
        expected_nums = list(range(exp_min, exp_max + 1))
        if nums != expected_nums:
            missing = sorted(set(expected_nums) - set(nums))
            extra = sorted(set(nums) - set(expected_nums))
            raise AssertionError(
                f"地区图鉴 {spec['id']} 编号不连续！期望 {exp_min}..{exp_max}，"
                f"实际条数={len(nums)}，缺失={missing[:10]}，多余={extra[:10]}"
            )

        # 100% 外键断言
        for e in entries:
            pid = e["pokemonId"]
            if pid not in by_id:
                raise AssertionError(f"地区图鉴 {spec['id']} 包含非法 pokemonId={pid}")
            fk = e.get("formKey")
            if fk is not None and fk not in valid_forms[pid]:
                raise AssertionError(
                    f"地区图鉴 {spec['id']} 包含非法 formKey={fk!r}（pokemonId={pid}）"
                )

        result.append({
            "id": spec["id"],
            "name": spec["name"],
            "region": spec["region"],
            "gen": spec["gen"],
            "gameVersionIds": spec["gameVersionIds"],
            "totalCount": len(entries),
            "entries": entries,
        })

    return result


# ---------------------------------------------------------------------------
# 版本限定宝可梦解析（{{MSPN|...}}）
# ---------------------------------------------------------------------------
_MSPN_RE = re.compile(r"\{\{MSPN\|([^}]+)\}\}")

# MSPN 形态后缀 -> (formKey | None, 自动附注 | None)
def resolve_mspn_suffix(
    pokemon_id: int,
    suffix: str,
    valid_forms: dict[int, set[str]],
) -> tuple[str | None, str | None]:
    if not suffix:
        return None, None

    available = valid_forms.get(pokemon_id, set())

    # 霸主大小（究极日月）：AT 表示阿罗拉形态 + 霸主，T 表示普通形态 + 霸主
    if suffix == "AT":
        if "alola" not in available:
            raise ValueError(f"pokemonId={pokemon_id} 缺少 alola 形态键")
        return "alola", "霸主大小（霸主贴纸兑换）"
    if suffix == "T":
        return None, "霸主大小（霸主贴纸兑换）"

    # Let's Go 搭档宝可梦
    if suffix == "Pa":
        if "starter" not in available:
            raise ValueError(f"pokemonId={pokemon_id} 缺少 starter 形态键")
        return "starter", "最初搭档宝可梦"

    # 帕底亚肯泰罗特殊品种
    if suffix == "PB":
        return "paldea-blaze-breed", "帕底亚火炽种（野生分布）"
    if suffix == "PA":
        return "paldea-aqua-breed", "帕底亚水澜种（野生分布）"

    # 阿罗拉 / 伽勒尔地区形态
    if suffix == "A":
        if "alola" in available:
            return "alola", None
    if suffix == "G":
        if "galar" in available:
            return "galar", None
        if pokemon_id == 555 and "galar-standard" in available:
            return "galar-standard", None

    # 超级进化
    if suffix == "M":
        if "mega" in available:
            return "mega", "超级进化石版本限定"
    if suffix == "MX":
        if "mega-x" in available:
            return "mega-x", "超级进化石版本限定"
    if suffix == "MY":
        if "mega-y" in available:
            return "mega-y", "超级进化石版本限定"

    # 特定宝可梦专属后缀
    specific: dict[tuple[int, str], tuple[str, str | None]] = {
        (386, "A"): ("attack", "攻击形态（诞辰之岛限定）"),
        (386, "D"): ("defense", "防御形态（诞辰之岛限定）"),
        (386, "S"): ("speed", "速度形态（诞辰之岛限定）"),
        (422, "E"): ("form2", "东海的样子（野生分布）"),
        (423, "E"): ("form2", "东海的样子（野生/进化）"),
        (479, "H"): ("heat", "家电形态（秘密钥匙限定）"),
        (479, "W"): ("wash", "家电形态（秘密钥匙限定）"),
        (479, "F"): ("frost", "家电形态（秘密钥匙限定）"),
        (479, "Fa"): ("fan", "家电形态（秘密钥匙限定）"),
        (479, "M"): ("mow", "家电形态（秘密钥匙限定）"),
        (487, "O"): ("origin", "起源形态（毁坏的世界限定）"),
        (550, "B"): ("blue-striped", "蓝条纹的样子"),
        (646, "B"): ("black", "合体形态（需基因之楔与捷克罗姆）"),
        (646, "W"): ("white", "合体形态（需基因之楔与莱希拉姆）"),
        (800, "DM"): ("dusk", "合体形态（需日轮合体器与索尔迦雷欧）"),
        (800, "DW"): ("dawn", "合体形态（需月轮合体器与露奈雅拉）"),
    }
    if (pokemon_id, suffix) in specific:
        fk, auto_note = specific[(pokemon_id, suffix)]
        if fk not in available:
            raise ValueError(f"pokemonId={pokemon_id} 缺少形态键 {fk!r}，现有 {sorted(available)}")
        return fk, auto_note

    raise ValueError(
        f"未识别的 MSPN 形态后缀：pokemonId={pokemon_id}, suffix={suffix!r}, available={sorted(available)}"
    )


def parse_mspn_block(
    mspn_content: str,
    by_id: dict[int, dict[str, Any]],
    valid_forms: dict[int, set[str]],
    *,
    default_note: str | None = None,
) -> list[dict[str, Any]]:
    """解析单个 {{MSPN|...}} 内容为标准条目列表（兼容 \\ 与 | 分隔符）。"""
    out: list[dict[str, Any]] = []
    for raw_item in mspn_content.split(","):
        item = raw_item.strip()
        if not item:
            continue
        # 52poke 原文极少数条目使用 `|` 代替 `\`（如 791|索尔迦雷欧）
        code = re.split(r"[\\|]", item, maxsplit=1)[0].strip()
        m = re.match(r"^(\d+)([A-Za-z0-9]*)$", code)
        if not m:
            raise ValueError(f"无法解析 MSPN 条目：{item!r}")
        pid = int(m.group(1))
        suffix = m.group(2)
        if pid not in by_id:
            raise ValueError(f"MSPN 含非法 pokemonId={pid}（原始条目 {item!r}）")

        form_key, auto_note = resolve_mspn_suffix(pid, suffix, valid_forms)
        if form_key is not None and form_key not in valid_forms[pid]:
            raise ValueError(f"MSPN 外键校验失败：pokemonId={pid}, formKey={form_key!r}")

        entry: dict[str, Any] = {"pokemonId": pid}
        if form_key:
            entry["formKey"] = form_key
        note = auto_note or default_note
        if note:
            entry["note"] = to_simp(note)
        out.append(entry)
    return out


def extract_table_after(wikitext: str, marker: str) -> str:
    """定位标题或标记后的第一张 MediaWiki 表格 `{| ... |}`。"""
    pos = wikitext.find(marker)
    if pos < 0:
        raise ValueError(f"在版本限定宝可梦页面中未找到标记：{marker!r}")
    start = wikitext.find("{|", pos)
    if start < 0:
        raise ValueError(f"标记 {marker!r} 后未找到表格起始符")
    end = wikitext.find("\n|}", start)
    if end < 0:
        raise ValueError(f"标记 {marker!r} 后未找到表格结束符")
    return wikitext[start : end + 3]


def parse_table_rows(table_text: str) -> list[list[str]]:
    """
    将标准 MediaWiki 表格按 `|-` 拆分为数据行（跳过表头 `!` 行），
    每行返回以单元格为单位的原始 wikitext 列表。
    """
    rows_raw = re.split(r"\n\|-[^\n]*\n", table_text)
    data_rows: list[list[str]] = []
    for block in rows_raw[1:]:
        block = block.replace("\n|}", "").strip()
        if not block:
            continue
        cells: list[str] = []
        current: list[str] = []
        for line in block.splitlines():
            s = line.strip()
            if s.startswith("!") and not cells and not current:
                # 行首 th 标签（如金银“日文/韩文版”、“其他地区版”）跳过作为单元格
                continue
            if s.startswith("|") and not s.startswith("|}"):
                if current:
                    cells.append("\n".join(current))
                    current = []
                # 去掉单元格开头的属性（如 |class="roundybl"|）
                body = s[1:]
                # 仅当属性段位于模板之外且以 `|` 分隔时才剥离
                if not body.lstrip().startswith("{{"):
                    pipe_idx = body.find("|")
                    tpl_idx = body.find("{{")
                    if pipe_idx != -1 and (tpl_idx == -1 or pipe_idx < tpl_idx):
                        body = body[pipe_idx + 1 :]
                current.append(body.strip())
            else:
                if current:
                    current.append(s)
        if current:
            cells.append("\n".join(current))
        if cells:
            data_rows.append(cells)
    return data_rows


def parse_cell_mspns(
    cell_text: str,
    by_id: dict[int, dict[str, Any]],
    valid_forms: dict[int, set[str]],
    *,
    block_notes: list[str | None] | None = None,
) -> list[dict[str, Any]]:
    """提取单元格中所有 {{MSPN|...}} 块（可按块附带不同说明，如白森林/超级进化），并去重保序。"""
    blocks = _MSPN_RE.findall(cell_text)
    merged: list[dict[str, Any]] = []
    seen: set[tuple[int, str | None]] = set()
    for i, blk in enumerate(blocks):
        default_note = block_notes[i] if (block_notes and i < len(block_notes)) else None
        for entry in parse_mspn_block(blk, by_id, valid_forms, default_note=default_note):
            key = (entry["pokemonId"], entry.get("formKey"))
            if key in seen:
                continue
            seen.add(key)
            merged.append(entry)
    return merged


def annotate_entries(
    entries: list[dict[str, Any]],
    note_rules: dict[int, str] | None = None,
    form_note_rules: dict[tuple[int, str | None], str] | None = None,
    fallback_note: str | None = None,
) -> list[dict[str, Any]]:
    """为版本限定条目补充精准、可读的中文获取途径说明（不覆盖已有更具体说明）。"""
    for e in entries:
        pid = e["pokemonId"]
        fk = e.get("formKey")
        if form_note_rules and (pid, fk) in form_note_rules:
            e["note"] = form_note_rules[(pid, fk)]
        elif note_rules and pid in note_rules and not e.get("note"):
            e["note"] = note_rules[pid]
        elif fallback_note and not e.get("note"):
            e["note"] = fallback_note
    return entries


def build_version_exclusives(
    pages: dict[str, str],
    by_id: dict[int, dict[str, Any]],
    valid_forms: dict[int, set[str]],
) -> list[dict[str, Any]]:
    """解析 52poke《版本限定宝可梦》全 1–9 世代主线双版本及 DLC（共 20 组）。"""
    vtext = pages["版本限定宝可梦"].split("==动画中==")[0]

    # ---------- 第 9 世代：朱 / 紫 本体 + 碧之假面 + 蓝之圆盘 ----------
    sv_rows = parse_table_rows(extract_table_after(vtext, "==={{game|SV}}==="))
    assert len(sv_rows) == 3, f"SV 表格期望 3 行，实际 {len(sv_rows)}"
    # 每行 3 列：[版本阶段, 朱, 紫]
    sv_base_sc = annotate_entries(
        parse_cell_mspns(sv_rows[0][1], by_id, valid_forms),
        note_rules={
            936: "进化道具「庆祝之铠」限定",
            984: "古代悖谬宝可梦（第零区）",
            985: "古代悖谬宝可梦（第零区）",
            986: "古代悖谬宝可梦（第零区）",
            987: "古代悖谬宝可梦（第零区）",
            988: "古代悖谬宝可梦（第零区）",
            989: "古代悖谬宝可梦（第零区）",
            1005: "古代悖谬宝可梦（第零区）",
            1007: "封面传说宝可梦",
            1009: "活动特设太晶团体战限定（悖谬）",
            483: "活动特设太晶团体战限定",
        },
        fallback_note="野生分布",
    )
    sv_base_vi = annotate_entries(
        parse_cell_mspns(sv_rows[0][2], by_id, valid_forms),
        note_rules={
            937: "进化道具「咒术之铠」限定",
            990: "未来悖谬宝可梦（第零区）",
            991: "未来悖谬宝可梦（第零区）",
            992: "未来悖谬宝可梦（第零区）",
            993: "未来悖谬宝可梦（第零区）",
            994: "未来悖谬宝可梦（第零区）",
            995: "未来悖谬宝可梦（第零区）",
            1006: "未来悖谬宝可梦（第零区）",
            1008: "封面传说宝可梦",
            1010: "活动特设太晶团体战限定（悖谬）",
            484: "活动特设太晶团体战限定",
        },
        fallback_note="野生分布",
    )
    sv_tm_sc = annotate_entries(
        parse_cell_mspns(sv_rows[1][1], by_id, valid_forms),
        note_rules={472: "野生/携带锐利之牙夜间升级进化"},
        fallback_note="北上乡野生分布",
    )
    sv_tm_vi = annotate_entries(
        parse_cell_mspns(sv_rows[1][2], by_id, valid_forms),
        note_rules={424: "野生/习得二连击升级进化"},
        fallback_note="北上乡野生分布",
    )
    _SV_ID_SNACKWORTH_SC = {243, 244, 245, 250, 381, 383, 643, 791, 896}
    _SV_ID_SNACKWORTH_VI = {249, 380, 382, 638, 639, 640, 644, 792, 897}
    sv_id_sc = annotate_entries(
        parse_cell_mspns(sv_rows[2][1], by_id, valid_forms),
        note_rules={
            **{pid: "蓝乐活点心大叔（单人任务）限定" for pid in _SV_ID_SNACKWORTH_SC},
            1020: "第零区定点悖谬宝可梦",
            1021: "第零区定点悖谬宝可梦",
        },
        fallback_note="蓝莓生态巨蛋野生分布",
    )
    sv_id_vi = annotate_entries(
        parse_cell_mspns(sv_rows[2][2], by_id, valid_forms),
        note_rules={
            **{pid: "蓝乐活点心大叔（单人任务）限定" for pid in _SV_ID_SNACKWORTH_VI},
            1022: "第零区定点悖谬宝可梦",
            1023: "第零区定点悖谬宝可梦",
        },
        fallback_note="蓝莓生态巨蛋野生分布",
    )

    # ---------- 第 8 世代：剑 / 盾 本体 + 铠之孤岛 + 冠之雪原 ----------
    swsh_rows = parse_table_rows(extract_table_after(vtext, "==={{game|SWSH}}==="))
    assert len(swsh_rows) == 3, f"SWSH 表格期望 3 行，实际 {len(swsh_rows)}"
    swsh_base_sw = annotate_entries(
        parse_cell_mspns(swsh_rows[0][1], by_id, valid_forms),
        note_rules={
            841: "进化道具「酸酸苹果」限定",
            865: "伽勒尔大葱鸭一战 3 次要害进化",
            888: "封面传说宝可梦",
        },
        fallback_note="野生分布",
    )
    swsh_base_sh = annotate_entries(
        parse_cell_mspns(swsh_rows[0][2], by_id, valid_forms),
        note_rules={
            842: "进化道具「甜甜苹果」限定",
            864: "伽勒尔太阳珊瑚升级进化",
            889: "封面传说宝可梦",
        },
        fallback_note="野生分布",
    )
    swsh_ioa_sw = annotate_entries(
        parse_cell_mspns(swsh_rows[1][1], by_id, valid_forms),
        fallback_note="铠岛野生分布",
    )
    swsh_ioa_sh = annotate_entries(
        parse_cell_mspns(swsh_rows[1][2], by_id, valid_forms),
        fallback_note="铠岛野生分布",
    )
    _CT_DA_SW = {250, 381, 383, 483, 641, 643, 716, 791}
    _CT_DA_SH = {249, 380, 382, 484, 642, 644, 717, 792}
    swsh_ct_sw = annotate_entries(
        parse_cell_mspns(swsh_rows[2][1], by_id, valid_forms),
        note_rules={pid: "极巨大冒险限定路线" for pid in _CT_DA_SW},
        fallback_note="王冠雪原野生分布",
    )
    swsh_ct_sh = annotate_entries(
        parse_cell_mspns(swsh_rows[2][2], by_id, valid_forms),
        note_rules={pid: "极巨大冒险限定路线" for pid in _CT_DA_SH},
        fallback_note="王冠雪原野生分布",
    )

    # ---------- 第 8 世代：晶灿钻石 / 明亮珍珠 ----------
    bdsp_rows = parse_table_rows(extract_table_after(vtext, "==={{game|BDSP}}==="))
    assert len(bdsp_rows) == 1
    bdsp_bd = annotate_entries(
        parse_cell_mspns(bdsp_rows[0][0], by_id, valid_forms),
        note_rules={
            243: "玫瑰公园石板限定",
            244: "玫瑰公园石板限定",
            245: "玫瑰公园石板限定",
            250: "玫瑰公园石板限定",
            408: "地下大洞窟头盖化石复活",
            409: "头盖龙升级进化",
            483: "封面传说宝可梦",
        },
        fallback_note="野生/地下大洞窟分布",
    )
    bdsp_sp = annotate_entries(
        parse_cell_mspns(bdsp_rows[0][1], by_id, valid_forms),
        note_rules={
            144: "玫瑰公园石板限定",
            145: "玫瑰公园石板限定",
            146: "玫瑰公园石板限定",
            249: "玫瑰公园石板限定",
            410: "地下大洞窟盾甲化石复活",
            411: "盾甲龙升级进化",
            484: "封面传说宝可梦",
        },
        fallback_note="野生/地下大洞窟分布",
    )

    # ---------- 第 7 世代：Let's Go！皮卡丘 / 伊布 ----------
    lgpe_rows = parse_table_rows(extract_table_after(vtext, "==={{game|LPLE}}==="))
    assert len(lgpe_rows) == 1
    lgpe_lp = annotate_entries(
        parse_cell_mspns(lgpe_rows[0][0], by_id, valid_forms),
        form_note_rules={
            (27, "alola"): "游戏内 NPC 交换限定（阿罗拉形态）",
            (28, "alola"): "阿罗拉穿山鼠使用冰之石进化",
            (88, "alola"): "游戏内 NPC 交换限定（阿罗拉形态）",
            (89, "alola"): "阿罗拉臭泥升级进化",
        },
        fallback_note="野生分布",
    )
    lgpe_le = annotate_entries(
        parse_cell_mspns(lgpe_rows[0][1], by_id, valid_forms),
        form_note_rules={
            (37, "alola"): "游戏内 NPC 交换限定（阿罗拉形态）",
            (38, "alola"): "阿罗拉六尾使用冰之石进化",
            (52, "alola"): "游戏内 NPC 交换限定（阿罗拉形态）",
            (53, "alola"): "阿罗拉喵喵亲密度进化",
        },
        fallback_note="野生分布",
    )

    # ---------- 第 7 世代：究极之日 / 究极之月 ----------
    usum_rows = parse_table_rows(extract_table_after(vtext, "==={{game|USUM}}==="))
    assert len(usum_rows) == 2
    _USUM_WORMHOLE_US = {243, 250, 381, 383, 483, 485, 641, 643, 716}
    _USUM_WORMHOLE_UM = {244, 249, 380, 382, 484, 486, 642, 644, 717}
    usum_us = annotate_entries(
        parse_cell_mspns(usum_rows[0][1], by_id, valid_forms),
        note_rules={
            **{pid: "究极空间零点限定" for pid in _USUM_WORMHOLE_US},
            550: "红条纹的样子",
            791: "封面传说宝可梦（由科斯莫姆进化）",
            794: "究极异兽版本限定",
            798: "究极异兽版本限定",
            806: "究极异兽版本限定",
        },
        fallback_note="野生分布",
    ) + parse_cell_mspns(usum_rows[1][1], by_id, valid_forms)
    usum_um = annotate_entries(
        parse_cell_mspns(usum_rows[0][2], by_id, valid_forms),
        note_rules={
            **{pid: "究极空间零点限定" for pid in _USUM_WORMHOLE_UM},
            792: "封面传说宝可梦（由科斯莫姆进化）",
            795: "究极异兽版本限定",
            797: "究极异兽版本限定",
            805: "究极异兽版本限定",
        },
        fallback_note="野生分布",
    ) + parse_cell_mspns(usum_rows[1][2], by_id, valid_forms)

    # ---------- 第 7 世代：太阳 / 月亮 ----------
    sm_rows = parse_table_rows(extract_table_after(vtext, "==={{game|SM}}==="))
    assert len(sm_rows) == 1
    sm_s = annotate_entries(
        parse_cell_mspns(sm_rows[0][0], by_id, valid_forms),
        note_rules={
            408: "可霓可市购买头盖化石复活",
            564: "可霓可市购买背盖化石复活",
            791: "封面传说宝可梦（由科斯莫姆进化）",
            794: "究极异兽版本限定",
            798: "究极异兽版本限定",
        },
        fallback_note="野生分布",
    )
    sm_m = annotate_entries(
        parse_cell_mspns(sm_rows[0][1], by_id, valid_forms),
        note_rules={
            410: "可霓可市购买盾甲化石复活",
            566: "可霓可市购买羽毛化石复活",
            792: "封面传说宝可梦（由科斯莫姆进化）",
            795: "究极异兽版本限定",
            797: "究极异兽版本限定",
        },
        fallback_note="野生分布",
    )

    # ---------- 第 6 世代：欧米加红宝石 / 阿尔法蓝宝石 ----------
    oras_rows = parse_table_rows(extract_table_after(vtext, "==={{game|ORAS}}==="))
    assert len(oras_rows) == 1
    oras_or = annotate_entries(
        parse_cell_mspns(oras_rows[0][0], by_id, valid_forms),
        note_rules={
            250: "海紫堇幻影之环限定",
            383: "封面传说宝可梦",
            484: "无限笛高空裂缝限定",
            641: "无限笛高空雷云限定",
            643: "弓形之岛限定",
        },
        fallback_note="野生/幻影场所分布",
    )
    oras_as = annotate_entries(
        parse_cell_mspns(oras_rows[0][1], by_id, valid_forms),
        note_rules={
            249: "海紫堇幻影之环限定",
            382: "封面传说宝可梦",
            483: "无限笛高空裂缝限定",
            642: "无限笛高空雷云限定",
            644: "弓形之岛限定",
        },
        fallback_note="野生/幻影场所分布",
    )

    # ---------- 第 6 世代：X / Y ----------
    xy_rows = parse_table_rows(extract_table_after(vtext, "==={{game|XY}}==="))
    assert len(xy_rows) == 1
    xy_x = annotate_entries(
        parse_cell_mspns(xy_rows[0][0], by_id, valid_forms, block_notes=[None, "超级进化石版本限定"]),
        note_rules={716: "封面传说宝可梦"},
        fallback_note="野生/化石分布",
    )
    xy_y = annotate_entries(
        parse_cell_mspns(xy_rows[0][1], by_id, valid_forms, block_notes=[None, "超级进化石版本限定"]),
        note_rules={717: "封面传说宝可梦"},
        fallback_note="野生/化石分布",
    )

    # ---------- 第 5 世代：黑2 / 白2 ----------
    b2w2_rows = parse_table_rows(extract_table_after(vtext, "==={{game|B2W2}}==="))
    assert len(b2w2_rows) == 1
    b2w2_b2 = annotate_entries(
        parse_cell_mspns(b2w2_rows[0][0], by_id, valid_forms),
        note_rules={
            381: "梦之遗址定点传说",
            443: "黑色摩天楼通关赠送（异色）",
            644: "封面传说宝可梦（龙螺旋之塔）",
        },
        fallback_note="野生分布",
    )
    b2w2_w2 = annotate_entries(
        parse_cell_mspns(b2w2_rows[0][1], by_id, valid_forms),
        note_rules={
            380: "梦之遗址定点传说",
            643: "封面传说宝可梦（龙螺旋之塔）",
        },
        fallback_note="野生分布",
    )

    # ---------- 第 5 世代：黑 / 白 ----------
    bw_rows = parse_table_rows(extract_table_after(vtext, "==={{game|BW}}==="))
    assert len(bw_rows) == 1
    bw_b = annotate_entries(
        parse_cell_mspns(bw_rows[0][0], by_id, valid_forms),
        note_rules={
            641: "合众游走传说宝可梦",
            643: "封面传说宝可梦",
        },
        fallback_note="野生分布",
    )
    bw_w = annotate_entries(
        parse_cell_mspns(bw_rows[0][1], by_id, valid_forms, block_notes=[None, "白森林限定"]),
        note_rules={
            642: "合众游走传说宝可梦",
            644: "封面传说宝可梦",
        },
        fallback_note="野生分布",
    )

    # ---------- 第 4 世代：心金 / 魂银 ----------
    hgss_rows = parse_table_rows(extract_table_after(vtext, "==={{game|HGSS}}==="))
    assert len(hgss_rows) == 1
    hgss_hg = annotate_entries(
        parse_cell_mspns(hgss_rows[0][0], by_id, valid_forms),
        note_rules={382: "埋藏之塔限定传说（蓝色宝珠）"},
        fallback_note="野生/化石分布",
    )
    hgss_ss = annotate_entries(
        parse_cell_mspns(hgss_rows[0][1], by_id, valid_forms),
        note_rules={383: "埋藏之塔限定传说（朱红色宝珠）"},
        fallback_note="野生/化石分布",
    )

    # ---------- 第 4 世代：钻石 / 珍珠 / 白金 ----------
    dp_rows = parse_table_rows(extract_table_after(vtext, "==={{game|DPPt}}==="))
    assert len(dp_rows) == 1
    dp_d = annotate_entries(
        parse_cell_mspns(dp_rows[0][0], by_id, valid_forms),
        note_rules={408: "地下通道头盖化石复活", 483: "封面传说宝可梦"},
        fallback_note="野生分布",
    )
    dp_p = annotate_entries(
        parse_cell_mspns(dp_rows[0][1], by_id, valid_forms),
        note_rules={410: "地下通道盾甲化石复活", 484: "封面传说宝可梦"},
        fallback_note="野生分布",
    )
    dp_pt = annotate_entries(
        parse_cell_mspns(dp_rows[0][2], by_id, valid_forms),
        note_rules={
            483: "枪之柱双神均可捕获",
            484: "枪之柱双神均可捕获",
            491: "活动道具「会员卡」限定",
            492: "活动道具「大木的信」限定",
        },
        fallback_note="白金版可获得",
    )

    # ---------- 第 3 世代：火红 / 叶绿 ----------
    frlg_rows = parse_table_rows(extract_table_after(vtext, "==={{game|FRLG}}==="))
    assert len(frlg_rows) == 1
    frlg_fr = annotate_entries(
        parse_cell_mspns(frlg_rows[0][0], by_id, valid_forms),
        fallback_note="野生分布",
    )
    frlg_lg = annotate_entries(
        parse_cell_mspns(frlg_rows[0][1], by_id, valid_forms),
        fallback_note="野生分布",
    )

    # ---------- 第 3 世代：红宝石 / 蓝宝石 / 绿宝石 ----------
    rs_rows = parse_table_rows(extract_table_after(vtext, "==={{game|RSE}}==="))
    assert len(rs_rows) == 1
    rs_r = annotate_entries(
        parse_cell_mspns(rs_rows[0][0], by_id, valid_forms),
        note_rules={383: "封面传说宝可梦"},
        fallback_note="野生分布",
    )
    rs_s = annotate_entries(
        parse_cell_mspns(rs_rows[0][1], by_id, valid_forms),
        note_rules={382: "封面传说宝可梦"},
        fallback_note="野生分布",
    )
    rs_e = annotate_entries(
        parse_cell_mspns(rs_rows[0][2], by_id, valid_forms),
        note_rules={
            151: "活动道具「古航海图」限定",
            249: "活动道具「神秘船票」限定",
            250: "活动道具「神秘船票」限定",
            382: "海洋之窟可捕获",
            383: "陆地之窟可捕获",
        },
        fallback_note="绿宝石版可获得",
    )

    # ---------- 第 2 世代：金 / 银 / 水晶版 ----------
    # 行 0 为日/韩版（含 rowspan=2 的水晶列），行 1 为其他地区版（国际版）
    gs_rows = parse_table_rows(extract_table_after(vtext, "=={{gen|2}}=="))
    assert len(gs_rows) == 2
    gs_g = annotate_entries(
        parse_cell_mspns(gs_rows[1][0], by_id, valid_forms),
        note_rules={
            216: "国际版限定（日/韩版为银限定）",
            217: "国际版限定（日/韩版为银限定）",
        },
        fallback_note="野生分布",
    )
    gs_s = annotate_entries(
        parse_cell_mspns(gs_rows[1][1], by_id, valid_forms),
        note_rules={
            231: "国际版限定（日/韩版为金限定）",
            232: "国际版限定（日/韩版为金限定）",
        },
        fallback_note="野生分布",
    )
    gs_c = annotate_entries(
        parse_cell_mspns(gs_rows[0][2], by_id, valid_forms),
        note_rules={251: "日文版活动 / 3DS VC 版限定"},
        fallback_note="水晶版可获得",
    )

    # ---------- 第 1 世代：红 / 绿 / 蓝 / 皮卡丘 ----------
    rgby_rows = parse_table_rows(extract_table_after(vtext, "=={{gen|1}}=="))
    assert len(rgby_rows) == 1 and len(rgby_rows[0]) == 4
    rgby_r = annotate_entries(parse_cell_mspns(rgby_rows[0][0], by_id, valid_forms), fallback_note="野生/交换分布")
    rgby_g = annotate_entries(parse_cell_mspns(rgby_rows[0][1], by_id, valid_forms), fallback_note="野生/交换分布")
    rgby_b = annotate_entries(parse_cell_mspns(rgby_rows[0][2], by_id, valid_forms), fallback_note="野生/交换分布")
    rgby_y = annotate_entries(parse_cell_mspns(rgby_rows[0][3], by_id, valid_forms), fallback_note="野生/交换分布")

    pairs: list[dict[str, Any]] = [
        {
            "id": "sv",
            "gen": 9,
            "title": "《宝可梦 朱 / 紫》（帕底亚本体）",
            "dexId": "paldea",
            "versions": [
                {"id": "scarlet", "name": "朱", "color": "#dc2626"},
                {"id": "violet", "name": "紫", "color": "#7c3aed"},
            ],
            "exclusivesByVersion": {"scarlet": sv_base_sc, "violet": sv_base_vi},
        },
        {
            "id": "sv-teal",
            "gen": 9,
            "title": "《宝可梦 朱 / 紫：碧之假面》",
            "dexId": "kitakami",
            "versions": [
                {"id": "scarlet", "name": "朱", "color": "#dc2626"},
                {"id": "violet", "name": "紫", "color": "#7c3aed"},
            ],
            "exclusivesByVersion": {"scarlet": sv_tm_sc, "violet": sv_tm_vi},
        },
        {
            "id": "sv-indigo",
            "gen": 9,
            "title": "《宝可梦 朱 / 紫：蓝之圆盘》",
            "dexId": "blueberry",
            "versions": [
                {"id": "scarlet", "name": "朱", "color": "#dc2626"},
                {"id": "violet", "name": "紫", "color": "#7c3aed"},
            ],
            "exclusivesByVersion": {"scarlet": sv_id_sc, "violet": sv_id_vi},
        },
        {
            "id": "swsh",
            "gen": 8,
            "title": "《宝可梦 剑 / 盾》（伽勒尔本体）",
            "dexId": "galar",
            "versions": [
                {"id": "sword", "name": "剑", "color": "#0284c7"},
                {"id": "shield", "name": "盾", "color": "#e11d48"},
            ],
            "exclusivesByVersion": {"sword": swsh_base_sw, "shield": swsh_base_sh},
        },
        {
            "id": "swsh-ioa",
            "gen": 8,
            "title": "《宝可梦 剑 / 盾：铠之孤岛》",
            "dexId": "isle-of-armor",
            "versions": [
                {"id": "sword", "name": "剑", "color": "#0284c7"},
                {"id": "shield", "name": "盾", "color": "#e11d48"},
            ],
            "exclusivesByVersion": {"sword": swsh_ioa_sw, "shield": swsh_ioa_sh},
        },
        {
            "id": "swsh-ct",
            "gen": 8,
            "title": "《宝可梦 剑 / 盾：冠之雪原》",
            "dexId": "crown-tundra",
            "versions": [
                {"id": "sword", "name": "剑", "color": "#0284c7"},
                {"id": "shield", "name": "盾", "color": "#e11d48"},
            ],
            "exclusivesByVersion": {"sword": swsh_ct_sw, "shield": swsh_ct_sh},
        },
        {
            "id": "bdsp",
            "gen": 8,
            "title": "《宝可梦 晶灿钻石 / 明亮珍珠》",
            "dexId": "sinnoh-bdsp",
            "versions": [
                {"id": "brilliant-diamond", "name": "晶灿钻石", "color": "#2563eb"},
                {"id": "shining-pearl", "name": "明亮珍珠", "color": "#ec4899"},
            ],
            "exclusivesByVersion": {"brilliant-diamond": bdsp_bd, "shining-pearl": bdsp_sp},
        },
        {
            "id": "lgpe",
            "gen": 7,
            "title": "《宝可梦 Let's Go！皮卡丘 / 伊布》",
            "dexId": "kanto-lgpe",
            "versions": [
                {"id": "lets-go-pikachu", "name": "Let's Go！皮卡丘", "color": "#eab308"},
                {"id": "lets-go-eevee", "name": "Let's Go！伊布", "color": "#a16207"},
            ],
            "exclusivesByVersion": {"lets-go-pikachu": lgpe_lp, "lets-go-eevee": lgpe_le},
        },
        {
            "id": "usum",
            "gen": 7,
            "title": "《宝可梦 究极之日 / 究极之月》",
            "dexId": "alola-usum",
            "versions": [
                {"id": "ultra-sun", "name": "究极之日", "color": "#ea580c"},
                {"id": "ultra-moon", "name": "究极之月", "color": "#4f46e5"},
            ],
            "exclusivesByVersion": {"ultra-sun": usum_us, "ultra-moon": usum_um},
        },
        {
            "id": "sm",
            "gen": 7,
            "title": "《宝可梦 太阳 / 月亮》",
            "dexId": "alola-sm",
            "versions": [
                {"id": "sun", "name": "太阳", "color": "#f97316"},
                {"id": "moon", "name": "月亮", "color": "#6366f1"},
            ],
            "exclusivesByVersion": {"sun": sm_s, "moon": sm_m},
        },
        {
            "id": "oras",
            "gen": 6,
            "title": "《宝可梦 欧米加红宝石 / 阿尔法蓝宝石》",
            "dexId": "hoenn-oras",
            "versions": [
                {"id": "omega-ruby", "name": "欧米加红宝石", "color": "#b91c1c"},
                {"id": "alpha-sapphire", "name": "阿尔法蓝宝石", "color": "#1d4ed8"},
            ],
            "exclusivesByVersion": {"omega-ruby": oras_or, "alpha-sapphire": oras_as},
        },
        {
            "id": "xy",
            "gen": 6,
            "title": "《宝可梦 X / Y》",
            "dexId": "kalos-central",
            "versions": [
                {"id": "x", "name": "X", "color": "#2563eb"},
                {"id": "y", "name": "Y", "color": "#dc2626"},
            ],
            "exclusivesByVersion": {"x": xy_x, "y": xy_y},
        },
        {
            "id": "b2w2",
            "gen": 5,
            "title": "《宝可梦 黑2 / 白2》",
            "dexId": "unova-b2w2",
            "versions": [
                {"id": "black-2", "name": "黑2", "color": "#334155"},
                {"id": "white-2", "name": "白2", "color": "#64748b"},
            ],
            "exclusivesByVersion": {"black-2": b2w2_b2, "white-2": b2w2_w2},
        },
        {
            "id": "bw",
            "gen": 5,
            "title": "《宝可梦 黑 / 白》",
            "dexId": "unova-bw",
            "versions": [
                {"id": "black", "name": "黑", "color": "#1e293b"},
                {"id": "white", "name": "白", "color": "#94a3b8"},
            ],
            "exclusivesByVersion": {"black": bw_b, "white": bw_w},
        },
        {
            "id": "hgss",
            "gen": 4,
            "title": "《宝可梦 心金 / 魂银》",
            "dexId": "johto-hgss",
            "versions": [
                {"id": "heartgold", "name": "心金", "color": "#d97706"},
                {"id": "soulsilver", "name": "魂银", "color": "#64748b"},
            ],
            "exclusivesByVersion": {"heartgold": hgss_hg, "soulsilver": hgss_ss},
        },
        {
            "id": "dp",
            "gen": 4,
            "title": "《宝可梦 钻石 / 珍珠 / 白金》",
            "dexId": "sinnoh-bdsp",
            "versions": [
                {"id": "diamond", "name": "钻石", "color": "#3b82f6"},
                {"id": "pearl", "name": "珍珠", "color": "#f472b6"},
                {"id": "platinum", "name": "白金", "color": "#475569"},
            ],
            "exclusivesByVersion": {"diamond": dp_d, "pearl": dp_p, "platinum": dp_pt},
        },
        {
            "id": "frlg",
            "gen": 3,
            "title": "《宝可梦 火红 / 叶绿》",
            "dexId": "kanto",
            "versions": [
                {"id": "firered", "name": "火红", "color": "#ef4444"},
                {"id": "leafgreen", "name": "叶绿", "color": "#22c55e"},
            ],
            "exclusivesByVersion": {"firered": frlg_fr, "leafgreen": frlg_lg},
        },
        {
            "id": "rs",
            "gen": 3,
            "title": "《宝可梦 红宝石 / 蓝宝石 / 绿宝石》",
            "dexId": "hoenn-rse",
            "versions": [
                {"id": "ruby", "name": "红宝石", "color": "#dc2626"},
                {"id": "sapphire", "name": "蓝宝石", "color": "#2563eb"},
                {"id": "emerald", "name": "绿宝石", "color": "#059669"},
            ],
            "exclusivesByVersion": {"ruby": rs_r, "sapphire": rs_s, "emerald": rs_e},
        },
        {
            "id": "gs",
            "gen": 2,
            "title": "《宝可梦 金 / 银 / 水晶版》",
            "dexId": "johto-gsc",
            "versions": [
                {"id": "gold", "name": "金", "color": "#ca8a04"},
                {"id": "silver", "name": "银", "color": "#94a3b8"},
                {"id": "crystal", "name": "水晶版", "color": "#06b6d4"},
            ],
            "exclusivesByVersion": {"gold": gs_g, "silver": gs_s, "crystal": gs_c},
        },
        {
            "id": "rgby",
            "gen": 1,
            "title": "《宝可梦 红 / 绿 / 蓝 / 皮卡丘》",
            "dexId": "kanto",
            "versions": [
                {"id": "red", "name": "红", "color": "#dc2626"},
                {"id": "green", "name": "绿", "color": "#16a34a"},
                {"id": "blue", "name": "蓝", "color": "#2563eb"},
                {"id": "yellow", "name": "皮卡丘", "color": "#eab308"},
            ],
            "exclusivesByVersion": {"red": rgby_r, "green": rgby_g, "blue": rgby_b, "yellow": rgby_y},
        },
    ]

    # 全量去重、非空与外键断言
    for pair in pairs:
        v_ids = [v["id"] for v in pair["versions"]]
        if set(v_ids) != set(pair["exclusivesByVersion"].keys()):
            raise AssertionError(f"pair {pair['id']} versions 与 exclusivesByVersion 键不一致")
        for vid in v_ids:
            items = pair["exclusivesByVersion"][vid]
            if not items:
                raise AssertionError(f"pair {pair['id']} 版本 {vid} 限定列表为空")
            seen_keys: set[tuple[int, str | None]] = set()
            for item in items:
                pid = item["pokemonId"]
                fk = item.get("formKey")
                if pid not in by_id:
                    raise AssertionError(f"pair {pair['id']}.{vid} 含非法 pokemonId={pid}")
                if fk is not None and fk not in valid_forms[pid]:
                    raise AssertionError(f"pair {pair['id']}.{vid} 含非法 formKey={fk!r}（pid={pid}）")
                k = (pid, fk)
                if k in seen_keys:
                    raise AssertionError(f"pair {pair['id']}.{vid} 存在重复条目：{k}")
                seen_keys.add(k)

    return pairs


def _iter_strings(node: Any):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for k, v in node.items():
            if isinstance(k, str):
                yield k
            yield from _iter_strings(v)
    elif isinstance(node, list):
        for item in node:
            yield from _iter_strings(item)


def assert_no_dirty_text(payload: Any, label: str) -> None:
    forbidden_tokens = ("{{", "}}", "[[", "]]", "-{", "}-")
    trad_chars = set(_TRAD_CHAR_MAP.keys())
    for s in _iter_strings(payload):
        for bad in forbidden_tokens:
            if bad in s:
                raise AssertionError(f"{label} 字符串含模板脏串 {bad!r}：{s!r}")
        hit_trad = [ch for ch in s if ch in trad_chars]
        if hit_trad:
            raise AssertionError(f"{label} 字符串含繁体字符 {hit_trad}：{s!r}")


def main() -> int:
    by_id, valid_forms = load_pokedex_foreign_keys()
    print(f"[INFO] 已加载图鉴外键索引：{len(by_id)} 只宝可梦")

    print(f"[INFO] 正在流式扫描 52poke XML 归档：{WIKI_XML_PATH} ...")
    pages = extract_target_pages(WIKI_XML_PATH, TARGET_WIKI_TITLES)
    print(f"[INFO] 成功提取 {len(pages)} 个官方页面")

    dexes = build_regional_dexes(pages, by_id, valid_forms)
    dex_id_set = {d["id"] for d in dexes}
    pairs = build_version_exclusives(pages, by_id, valid_forms)

    # 校验所有 pair.dexId 均存在于 regional-dexes.json
    for pair in pairs:
        if pair["dexId"] not in dex_id_set:
            raise AssertionError(f"pair {pair['id']} 引用的 dexId={pair['dexId']!r} 不存在")

    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    regional_payload = {
        "generatedAt": generated_at,
        "source": "52poke-wiki",
        "archiveDate": ARCHIVE_DATE,
        "dexes": dexes,
    }
    exclusives_payload = {
        "generatedAt": generated_at,
        "source": "52poke-wiki",
        "archiveDate": ARCHIVE_DATE,
        "pairs": pairs,
    }

    assert_no_dirty_text(regional_payload, "regional-dexes.json")
    assert_no_dirty_text(exclusives_payload, "version-exclusives.json")

    OUT_REGIONAL_DEXES_PATH.parent.mkdir(parents=True, exist_ok=True)
    regional_text = json.dumps(regional_payload, ensure_ascii=False, separators=(",", ":"))
    exclusives_text = json.dumps(exclusives_payload, ensure_ascii=False, separators=(",", ":"))

    OUT_REGIONAL_DEXES_PATH.write_text(regional_text, encoding="utf-8")
    OUT_VERSION_EXCLUSIVES_PATH.write_text(exclusives_text, encoding="utf-8")

    # 输出统计摘要
    total_dex_entries = sum(d["totalCount"] for d in dexes)
    total_dex_forms = sum(
        1 for d in dexes for e in d["entries"] if e.get("formKey")
    )
    total_excl_entries = sum(
        len(v) for p in pairs for v in p["exclusivesByVersion"].values()
    )
    total_excl_forms = sum(
        1
        for p in pairs
        for v in p["exclusivesByVersion"].values()
        for e in v
        if e.get("formKey")
    )

    print("\n=== 构建完成摘要 ===")
    print(
        f"regional-dexes.json: {len(dexes)} 份地区图鉴, {total_dex_entries} 条编号 "
        f"(含 {total_dex_forms} 条特定形态), 体积 {len(regional_text.encode('utf-8')) / 1024:.1f} KB"
    )
    for d in dexes:
        first_n = d["entries"][0]["dexNumber"]
        last_n = d["entries"][-1]["dexNumber"]
        print(f"  - [{d['gen']}G] {d['id']:16s} {d['name']:18s} #{first_n:03d}..#{last_n:03d} ({d['totalCount']} 只)")

    print(
        f"\nversion-exclusives.json: {len(pairs)} 组版本对照, {total_excl_entries} 条独占记录 "
        f"(含 {total_excl_forms} 条特定形态), 体积 {len(exclusives_text.encode('utf-8')) / 1024:.1f} KB"
    )
    for p in pairs:
        counts = " / ".join(f"{v['name']}:{len(p['exclusivesByVersion'][v['id']])}" for v in p["versions"])
        print(f"  - [{p['gen']}G] {p['id']:10s} (dex={p['dexId']:14s}) {p['title']} -> {counts}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
