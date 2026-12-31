#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建地点媒体清单：public/data/location-media-manifest.json

设计要点：
1. 仅使用 Python 3 标准库做核心解析、URL 生成、HTTP 实测与 PNG/APNG/GIF/WebP 魔数与动画探测；
   若本地存在 52poke ZIM 归档及配套 venv（含 libzim），自动使用 libzim 做 ZIM HTML 交叉核验
   （否则降级为纯 XML + pages.db 核验）。
2. 遍历 public/data/locations-index.json 全部正作地点，交叉核验两类受控资产：
   - location-map（百科原版定位动图 / 高亮图）：始终使用 MediaWiki 原图直链，严禁 /thumb/，
     结合 File: 描述页 {{Anipng}} 与真实字节头探测（acTL / GIF 多帧 / WebP ANIM）记录 animated 与 format。
   - location-scene（地点游戏实景图）：提取 Infobox 主实景图（时间/季节 switch 优先白天/春季），
     优先提供 800px 缩略图主链 + 原图回退；若 800px 缩略图不可用则直接以原图作为主/唯一链。
3. 所有候选文件名 100% 在 pages.db（namespace=6）中核验存在性并追踪重定向，剔除 none.png 等占位图。
4. 并发 HTTP 实测带 Referer + 限流降级保护，缓存到 .cache/location_media_probe.json；
   同时将传统世代 region_only 且命中 location-map 的原图落盘至 .cache/pixel_diff_maps/ 供像素差分脚本复用。
"""

from __future__ import annotations

import argparse
import concurrent.futures
import gzip
import hashlib
import html as html_lib
import json
import os
import re
import sqlite3
import struct
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urlparse

# 若系统 python 无 libzim，可选通过环境变量 POKE_WIKI_VENV_PYTHON 指定虚拟环境以启用 ZIM HTML 交叉核验
_venv_python_env = os.environ.get("POKE_WIKI_VENV_PYTHON", "").strip()
_DEFAULT_VENV_PYTHON = Path(_venv_python_env) if _venv_python_env else None
try:
    from libzim.reader import Archive as ZimArchive  # type: ignore
except ImportError:
    if (
        _DEFAULT_VENV_PYTHON is not None
        and _DEFAULT_VENV_PYTHON.exists()
        and Path(sys.executable).resolve() != _DEFAULT_VENV_PYTHON.resolve()
        and os.environ.get("_LOC_MEDIA_REEXEC") != "1"
    ):
        env = dict(os.environ)
        env["_LOC_MEDIA_REEXEC"] = "1"
        os.execve(str(_DEFAULT_VENV_PYTHON), [str(_DEFAULT_VENV_PYTHON), *sys.argv], env)
    ZimArchive = None  # type: ignore

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"
LOCATIONS_INDEX_PATH = DATA_DIR / "locations-index.json"
OUT_MANIFEST_PATH = DATA_DIR / "location-media-manifest.json"
CACHE_DIR = ROOT_DIR / ".cache"
PROBE_CACHE_PATH = CACHE_DIR / "location_media_probe.json"
PIXEL_DIFF_MAPS_DIR = CACHE_DIR / "pixel_diff_maps"
EXTRACTION_REPORT_PATH = CACHE_DIR / "location_media_extract_report.json"

from wiki_data_paths import (
    find_latest_xml_gz,
    find_latest_zim,
    resolve_pages_db,
    resolve_wiki_data_dir,
)

WIKI_DATA_DIR = resolve_wiki_data_dir()
PAGES_DB_PATH = resolve_pages_db(WIKI_DATA_DIR)
XML_GZ_PATH = find_latest_xml_gz(WIKI_DATA_DIR)
ZIM_PATH = find_latest_zim(WIKI_DATA_DIR)

ALLOWED_HOST = "media.52poke.com"
ALLOWED_HOSTS = [ALLOWED_HOST]
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
ARCHIVE_DATE = "2026-09-27"

MIN_IMAGE_BYTES = 64
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_MANIFEST_BYTES = int(1.5 * 1024 * 1024)
SCENE_THUMB_WIDTH = 800

TRADITIONAL_REGIONS = {
    "kanto", "sevii", "johto", "hoenn", "sinnoh", "unova", "kalos", "alola", "galar",
}

INFOBOX_NAMES = {
    "地点信息框", "地點信息框",
    "道路信息框",
    "城镇信息框", "城鎮信息框",
    "对战设施信息框", "對戰設施信息框",
}

# 明确排除的占位图 / 非地点图片
PLACEHOLDER_LOWERS = {
    "none.png", "none.gif", "none.jpg", "unknown.png",
    "bag_none_sprite.png", "bag_未知_sprite.png", "bag_无_sv_sprite.png",
    "no_image.png", "placeholder.png",
}

# 明确属于地区总览底图的文件（禁止误当成单个地点的独立定位图）
OVERVIEW_MAP_KEYS: set[str] = set()
for _ov in (
    "关都 HGSS Map.png", "關都 HGSS Map.png", "关都 FRLG Map.png", "关都 RSE Map.png",
    "关都 LGPE Map.png", "关都 GSC Map.png", "关都 RBY Map.png",
    "城都 HGSS Map.png", "城都 GSC Map.png",
    "七之岛 第一岛 第二岛 第三岛 FRLG Map.png",
    "七之岛 第四岛 第五岛 FRLG Map.png",
    "七之岛 第六岛 第七岛 FRLG Map.png",
    "丰缘 ORAS Map.png", "豐緣 ORAS Map.png", "丰缘 RSE Map.png", "豐緣 RSE Map.png",
    "神奥 BDSP Map.png", "神奧 BDSP Map.png", "神奥 DPPt Map.png", "神奥 DP Map.png", "神奥 Pt Map.png",
    "合众 B2W2 Map.png", "合衆 B2W2 Map.png", "合众 BW Map.png", "合衆 BW Map.png",
    "卡洛斯 XY Map.png",
    "阿羅拉 SM Map.png", "阿罗拉 SM Map.png", "阿羅拉 USUM Map.png", "阿罗拉 USUM Map.png",
    "美樂美樂島 Map.png", "美樂美樂島 Map 2.png", "美乐美乐岛 Map.png", "美乐美乐岛 Map 2.png",
    "阿卡拉岛 Map.png", "阿卡拉岛 Map 2.png", "阿卡拉島 Map.png", "阿卡拉島 Map 2.png",
    "烏拉烏拉島 Map.png", "乌拉乌拉岛 Map.png", "烏拉烏拉島 Map 2.png",
    "波尼島 Map.png", "波尼岛 Map.png", "波尼島 Map 2.png",
    "以太乐园 Map.png", "以太乐园 Map 2.png", "以太樂園 Map.png", "以太樂園 Map 2.png",
    "伽勒尔 SW Map.png", "伽勒爾 SW Map.png", "伽勒尔 SWSH Map.png", "伽勒爾 SWSH Map.png",
    "伽勒尔 Map.png", "伽勒爾 Map.png",
    "洗翠地区 LA Map.png", "洗翠地區 LA Map.png",
    "帕底亚 SV Map.png", "帕底亞 SV Map.png",
    "北上乡 SV Map.png", "北上鄉 SV Map.png",
    "蓝莓学园 SV Map.png", "藍莓學園 SV Map.png",
):
    OVERVIEW_MAP_KEYS.add(unicodedata.normalize("NFKC", _ov).replace(" ", "").replace("_", "").lower())

# 道路编号全角映射（与 Template:道路信息框 对齐）
FULLWIDTH_TRANS = str.maketrans("0123456789", "０１２３４５６７８９")
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
FILE_LINK_RE = re.compile(r"\[\[\s*(?:File|Image|文件|檔案|图像|圖像)\s*:\s*([^|\]]+)", re.I)
ANIPNG_RE = re.compile(r"\{\{\s*anipng\b", re.I)
IMAGE_EXT_RE = re.compile(r"\.(png|gif|jpe?g|webp)$", re.I)
MAP_FILE_RE = re.compile(
    r"(?:^|[\s_])map(?:[\s_][a-z0-9]+|\s*\d+)?\.(png|gif|jpe?g|webp)$|(?:地图|地圖)\.(png|gif|jpe?g|webp)$",
    re.I,
)
NON_SCENE_ICON_RE = re.compile(
    r"(^bag[_ ]|^vs[_ ]|badge\.png$|symbol(?:silver)?\.png$|sprite\.png$|_icon\.png$|^hm[_ ]|^tm[_ ]|"
    r"地图|地圖|_map\.(png|gif|jpe?g|webp)$|\smap\.(png|gif|jpe?g|webp)$|_map_\d+\.(png|gif|jpe?g|webp)$|"
    r"\smap\s+\d+\.(png|gif|jpe?g|webp)$|map\.gif$|map\.png$|^none\.|^unknown\.)",
    re.I,
)

# 常见简繁互转（仅用于 pages.db 查表候选生成，不会篡改 sourceFile 真实规范名）
_TRAD_SIMP_PAIRS = [
    ("關", "关"), ("區", "区"), ("鎮", "镇"), ("號", "号"), ("園", "园"), ("館", "馆"),
    ("宮", "宫"), ("門", "门"), ("學", "学"), ("藍", "蓝"), ("綠", "绿"), ("飛", "飞"),
    ("雲", "云"), ("奧", "奥"), ("樂", "乐"), ("慶", "庆"), ("島", "岛"), ("嶺", "岭"),
    ("灣", "湾"), ("灘", "滩"), ("濱", "滨"), ("澤", "泽"), ("淵", "渊"), ("湧", "涌"),
    ("邊", "边"), ("達", "达"), ("遠", "远"), ("隱", "隐"), ("陽", "阳"), ("陰", "阴"),
    ("隊", "队"), ("廣", "广"), ("廠", "厂"), ("廳", "厅"), ("寶", "宝"), ("夢", "梦"),
    ("雙", "双"), ("會", "会"), ("開", "开"), ("間", "间"), ("東", "东"), ("樹", "树"),
    ("橋", "桥"), ("樓", "楼"), ("機", "机"), ("極", "极"), ("歸", "归"), ("戰", "战"),
    ("點", "点"), ("黃", "黄"), ("龍", "龙"), ("龜", "龟"), ("魚", "鱼"), ("鳥", "鳥"),
    ("馬", "马"), ("風", "风"), ("電", "电"), ("霧", "雾"), ("靈", "灵"), ("靜", "静"),
    ("頭", "头"), ("紅", "红"), ("線", "线"), ("緣", "缘"), ("羅", "罗"), ("聖", "圣"),
    ("華", "华"), ("萬", "万"), ("葉", "叶"), ("藥", "药"), ("蘭", "兰"), ("蟲", "虫"),
    ("裝", "装"), ("觀", "观"), ("謎", "谜"), ("護", "护"), ("變", "变"), ("貝", "贝"),
    ("買", "买"), ("賣", "卖"), ("賽", "赛"), ("車", "车"), ("輪", "轮"), ("連", "连"),
    ("進", "进"), ("遊", "游"), ("運", "运"), ("遺", "遗"), ("鄉", "乡"), ("銀", "银"),
    ("鐵", "铁"), ("鋼", "钢"), ("鐘", "钟"), ("鏡", "镜"), ("長", "长"), ("閃", "闪"),
    ("閉", "闭"), ("閣", "阁"), ("陸", "陆"), ("難", "难"), ("頂", "顶"), ("顏", "颜"),
    ("麗", "丽"), ("豐", "丰"), ("眾", "众"), ("烏", "乌"), ("亞", "亚"), ("場", "场"),
    ("對", "对"), ("為", "为"), ("無", "无"), ("與", "与"), ("發", "发"), ("後", "后"),
    ("來", "来"), ("將", "将"), ("從", "从"), ("當", "当"), ("單", "单"), ("國", "国"),
    ("圍", "围"), ("圓", "圆"), ("實", "实"), ("寬", "宽"), ("層", "层"), ("導", "导"),
    ("帶", "带"), ("師", "师"), ("幣", "币"), ("幾", "几"), ("張", "张"), ("彈", "弹"),
    ("愛", "爱"), ("總", "总"), ("惡", "恶"), ("擊", "击"), ("擴", "扩"), ("數", "数"),
    ("斷", "断"), ("條", "条"), ("樣", "样"), ("歐", "欧"), ("氣", "气"), ("滿", "满"),
    ("漁", "渔"), ("漢", "汉"), ("潛", "潜"), ("潔", "洁"), ("濱", "滨"), ("燈", "灯"),
    ("灰", "灰"), ("繪", "绘"), ("圖", "图"), ("塔", "塔"), ("嶺", "岭"), ("峽", "峡"),
    ("嶽", "岳"), ("崗", "岗"), ("廢", "废"), ("庫", "库"), ("異", "异"), ("階", "阶"),
]
_T2S = str.maketrans({t: s for t, s in _TRAD_SIMP_PAIRS if t != s})
_S2T = str.maketrans({s: t for t, s in _TRAD_SIMP_PAIRS if t != s})


def norm_key(text: str) -> str:
    return unicodedata.normalize("NFKC", text).replace(" ", "").replace("_", "").lower()


def is_placeholder_file(fn: str) -> bool:
    clean = fn.strip().replace(" ", "_")
    low = clean.lower()
    if low in PLACEHOLDER_LOWERS:
        return True
    if "未知" in clean or "_无_" in clean or "_無_" in clean:
        return True
    if not IMAGE_EXT_RE.search(clean):
        return True
    return False


def is_overview_map(fn: str) -> bool:
    return norm_key(fn) in OVERVIEW_MAP_KEYS


def wiki_raw_url(filename: str) -> str:
    fn = filename.strip().replace(" ", "_")
    if fn.startswith("File:"):
        fn = fn[5:]
    md5 = hashlib.md5(fn.encode("utf-8")).hexdigest()
    qfn = quote(fn, safe="().-_~")
    return f"https://{ALLOWED_HOST}/wiki/{md5[0]}/{md5[:2]}/{qfn}"


def wiki_thumb_url(filename: str, width: int = SCENE_THUMB_WIDTH) -> str:
    fn = filename.strip().replace(" ", "_")
    if fn.startswith("File:"):
        fn = fn[5:]
    md5 = hashlib.md5(fn.encode("utf-8")).hexdigest()
    qfn = quote(fn, safe="().-_~")
    return f"https://{ALLOWED_HOST}/wiki/thumb/{md5[0]}/{md5[:2]}/{qfn}/{width}px-{qfn}"


class FileIndex:
    """基于 pages.db（namespace=6）的 File: 存在性核验与重定向追踪索引。"""

    def __init__(self, db_path: Path) -> None:
        if not db_path.exists():
            raise FileNotFoundError(f"未找到 pages.db: {db_path}")
        conn = sqlite3.connect(str(db_path))
        rows = conn.execute("SELECT title, redirect_title FROM pages WHERE namespace = 6").fetchall()
        conn.close()

        self.canonical: dict[str, str] = {}
        self.redirects: dict[str, str] = {}
        self.by_norm: dict[str, list[str]] = {}
        self.total_files = len(rows)

        for title, redir in rows:
            fn = title[5:].replace(" ", "_") if title.startswith("File:") else title.replace(" ", "_")
            self.canonical[fn] = fn
            self.canonical[fn.lower()] = fn
            if redir:
                rfn = redir[5:].replace(" ", "_") if redir.startswith("File:") else redir.replace(" ", "_")
                self.redirects[fn] = rfn

        for title, _ in rows:
            fn = title[5:].replace(" ", "_") if title.startswith("File:") else title.replace(" ", "_")
            real = self._follow(fn)
            if real and not is_placeholder_file(real):
                nk = norm_key(fn)
                bucket = self.by_norm.setdefault(nk, [])
                if real not in bucket:
                    bucket.append(real)
                rnk = norm_key(real)
                rbucket = self.by_norm.setdefault(rnk, [])
                if real not in rbucket:
                    rbucket.append(real)

    def _follow(self, fn: str) -> str | None:
        cur = self.canonical.get(fn) or self.canonical.get(fn.lower())
        if not cur:
            return None
        seen: set[str] = set()
        while cur in self.redirects and cur not in seen:
            seen.add(cur)
            nxt = self.redirects[cur]
            nxt_c = self.canonical.get(nxt) or self.canonical.get(nxt.lower())
            if not nxt_c:
                return None
            cur = nxt_c
        return cur

    def resolve(self, raw_fn: str) -> str | None:
        if not raw_fn:
            return None
        s = html_lib.unescape(unquote(raw_fn)).strip()
        s = re.sub(r"^(?:File|Image|文件|檔案|图像|圖像)\s*:\s*", "", s, flags=re.I)
        s = s.replace("\u3000", " ").strip()
        s = re.sub(r"\s+", " ", s)
        s = s.replace(" ", "_")
        if not s or is_placeholder_file(s):
            return None

        # 1. 精确与大小写不敏感匹配
        direct = self._follow(s)
        if direct and not is_placeholder_file(direct):
            return direct

        # 2. NFKC + 去空格/下划线 + 简繁变体精确查表
        for variant in (s, s.translate(_T2S), s.translate(_S2T)):
            nk = norm_key(variant)
            hits = self.by_norm.get(nk)
            if hits:
                return hits[0]
        return None


def extract_infobox_params(wikitext: str) -> tuple[str | None, dict[str, str]]:
    """剥离 HTML 注释后解析首个地点/道路/城镇/对战设施信息框参数。"""
    cleaned = HTML_COMMENT_RE.sub("", wikitext)
    for m in re.finditer(r"\{\{\s*([^|\n}{]+)", cleaned):
        tname = m.group(1).strip()
        if tname not in INFOBOX_NAMES:
            continue
        start = m.start()
        depth = 0
        i = start
        n = len(cleaned)
        while i < n - 1:
            two = cleaned[i : i + 2]
            if two == "{{":
                depth += 1
                i += 2
            elif two == "}}":
                depth -= 1
                i += 2
                if depth == 0:
                    block = cleaned[start:i]
                    inner = block[2:-2]
                    parts: list[str] = []
                    cur: list[str] = []
                    dc = 0
                    ds = 0
                    j = 0
                    m_len = len(inner)
                    while j < m_len:
                        t2 = inner[j : j + 2]
                        if t2 == "{{":
                            dc += 1
                            cur.append("{{")
                            j += 2
                        elif t2 == "}}":
                            dc = max(0, dc - 1)
                            cur.append("}}")
                            j += 2
                        elif t2 == "[[":
                            ds += 1
                            cur.append("[[")
                            j += 2
                        elif t2 == "]]":
                            ds = max(0, ds - 1)
                            cur.append("]]")
                            j += 2
                        elif inner[j] == "|" and dc == 0 and ds == 0:
                            parts.append("".join(cur))
                            cur = []
                            j += 1
                        else:
                            cur.append(inner[j])
                            j += 1
                    parts.append("".join(cur))
                    params: dict[str, str] = {}
                    for p in parts[1:]:
                        if "=" in p:
                            k, v = p.split("=", 1)
                            params[k.strip()] = v.strip()
                    return tname, params
            else:
                i += 1
    return None, {}


def clean_param_filename(val: str) -> str:
    """清洗 infobox 的 map/image 参数值（去除 {{!}}300px、管道参数、[[File:...]] 包裹等）。"""
    if not val:
        return ""
    s = HTML_COMMENT_RE.sub("", val).strip()
    m_fl = FILE_LINK_RE.search(s)
    if m_fl:
        s = m_fl.group(1)
    s = s.split("{{!}}", 1)[0]
    s = s.split("|", 1)[0]
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace("\u3000", " ").strip()
    return s


def expand_time_season_switches(expr: str) -> list[str]:
    """将 MediaWiki {{#switch: ...}}（时间/季节/版本）展开为优先候选文件名列表。"""
    if "{{#switch:" not in expr and "{{" not in expr:
        return [clean_param_filename(expr)] if expr.strip() else []

    # 查找 {{#switch:...}} 块（支持单层或简单嵌套）
    m_idx = expr.find("{{#switch:")
    if m_idx == -1:
        return [clean_param_filename(expr)]
    depth = 0
    end_idx = -1
    i = m_idx
    while i < len(expr) - 1:
        two = expr[i : i + 2]
        if two == "{{":
            depth += 1
            i += 2
        elif two == "}}":
            depth -= 1
            i += 2
            if depth == 0:
                end_idx = i
                break
        else:
            i += 1
    if end_idx == -1:
        return [clean_param_filename(expr)]

    prefix = expr[:m_idx]
    suffix = expr[end_idx:]
    sw_inner = expr[m_idx + len("{{#switch:") : end_idx - 2]

    # 按顶层 | 拆分 switch 分支
    branches: list[str] = []
    cur: list[str] = []
    dc = 0
    j = 0
    while j < len(sw_inner):
        t2 = sw_inner[j : j + 2]
        if t2 == "{{":
            dc += 1
            cur.append("{{")
            j += 2
        elif t2 == "}}":
            dc = max(0, dc - 1)
            cur.append("}}")
            j += 2
        elif sw_inner[j] == "|" and dc == 0:
            branches.append("".join(cur))
            cur = []
            j += 1
        else:
            cur.append(sw_inner[j])
            j += 1
    branches.append("".join(cur))

    vals: list[str] = []
    for br in branches[1:]:
        if "=" in br:
            _, v = br.split("=", 1)
            v = v.strip()
            if v not in vals:
                vals.append(v)

    priority = ["白天", "清晨", "黄昏", "春", "夏", "秋", "冬", "", "B2", "W2", "夜晚"]
    def rank(v: str) -> tuple[int, int]:
        try:
            return (priority.index(v), 0)
        except ValueError:
            return (len(priority), len(v))

    vals.sort(key=rank)
    out: list[str] = []
    for v in vals:
        cand = clean_param_filename(prefix + v + suffix)
        if cand and cand not in out:
            out.append(cand)
    return out


def parse_map_alt_candidates(map_alt: str, params: dict[str, str], wiki_title: str) -> list[str]:
    """从 map_alt 精准提取该地点的独立定位图候选（严禁混入地区总览图）。"""
    if not map_alt:
        return []
    s = HTML_COMMENT_RE.sub("", map_alt).strip()
    if s.lower() in ("none.png", "none.gif", "none"):
        return []

    out: list[str] = []
    # 1. 显式 [[File:...]]
    for m in FILE_LINK_RE.finditer(s):
        fn = clean_param_filename(m.group(1))
        if fn and fn not in out:
            out.append(fn)

    base_name = re.sub(r"（[^）]+）$", "", params.get("name") or wiki_title).strip()
    # 2. 模板调用：{{城都地图}}、{{七之岛地图}}、{{丰缘地图}}、{{神奥地图}}、{{合众地图}} 等
    for tm in re.finditer(r"\{\{\s*([^|\n}{]+地图)\s*(?:\|([^}{]*))?\}\}", s):
        tname = tm.group(1).strip()
        args = [a.strip() for a in (tm.group(2) or "").split("|")] if tm.group(2) is not None else []
        arg0 = args[0] if len(args) >= 1 else ""
        arg1 = args[1] if len(args) >= 2 else ""
        arg2 = args[2] if len(args) >= 3 else ""

        if tname == "城都地图":
            if arg0 == "HGSS":
                continue
            target = arg0 or wiki_title
            out.append(f"城都 {target} Map.gif")
            out.append(f"城都 {base_name} Map.gif")
            out.append(f"城都 {target} Map.png")
        elif tname == "七之岛地图":
            if arg2:
                out.append(arg2)
            elif arg1 and arg1 != "Or":
                out.append(f"七之岛 {arg1} FRLG Map.gif")
                out.append(f"七之岛 {arg1} Map.png")
            elif arg0 and arg1 != "Or":
                out.append(f"七之岛 {base_name} FRLG Map.gif")
                out.append(f"七之岛 {arg0} Map.png")
        elif tname == "丰缘地图":
            if arg1 == "Or":
                continue
            loc_n = arg1 or wiki_title
            if arg0 == "ORAS":
                out.append(f"豐緣 {loc_n} ORAS Map.png")
                out.append(f"丰缘 {loc_n} ORAS Map.png")
                out.append(f"丰缘 {base_name} ORAS Map.png")
            elif arg0 == "RSE":
                out.append(f"丰缘 {loc_n} RSE Map.png")
                out.append(f"丰缘 {loc_n} Map.png")
        elif tname == "神奥地图":
            if arg1:
                m_f = FILE_LINK_RE.search(arg1)
                if m_f:
                    out.append(clean_param_filename(m_f.group(1)))
                elif arg1.startswith("File:"):
                    out.append(clean_param_filename(arg1))
            if arg0 and arg0 not in ("BDSP", "DPPt", "DP", "Pt", "Or"):
                out.append(f"神奥 {arg0} Map.png")
                out.append(f"神奥 {arg0} Map.gif")
        elif tname == "合众地图":
            if arg1 == "Or":
                continue
            loc_n = arg1 or wiki_title
            out.append(f"合众 {loc_n} Map.png")
            out.append(f"合众 {base_name} Map.png")
            out.append(f"合众 {loc_n} B2W2 Map.png")
        elif tname == "关都地图":
            if arg0 and arg0 not in ("HGSS", "FRLG", "RSE", "LGPE", "Or"):
                out.append(f"关都 {arg0} Map.png")
                out.append(f"关都 {arg0} Map.gif")
    return out


def xml_default_map_candidates(tpl_name: str | None, params: dict[str, str], wiki_title: str) -> list[str]:
    """还原 52poke 信息框默认 map 文件名推导规则（仅当 map 未显式声明时作为候选）。"""
    region = re.sub(r"[\[\]{}]", "", params.get("region") or "").strip()
    region2 = re.sub(r"[\[\]{}]", "", params.get("region2") or "").strip()
    name = re.sub(r"[\[\]{}]", "", params.get("name") or "").strip()
    base_wt = re.sub(r"（[^）]+）$", "", wiki_title).strip()
    cands: list[str] = []

    if tpl_name == "道路信息框":
        num = (params.get("number") or "").strip()
        rtype = "水路" if (params.get("type") or "").strip() == "海洋" else "道路"
        gen = (params.get("generation") or "").strip()
        if region == "七之岛" and name:
            cands.extend([f"七之岛 {name} FRLG Map.gif", f"七之岛 {name} FRLG Map.png"])
        elif num.isdigit() and region:
            fw_num = num.translate(FULLWIDTH_TRANS)
            rname = f"{fw_num}号{rtype}"
            rname_hw = f"{num}号{rtype}"
            if gen == "3":
                cands.extend([f"{region} {rname} ORAS Map.png", f"{region} {rname} ORAS Map.gif"])
            cands.extend([
                f"{region} {rname} Map.png",
                f"{region} {rname} Map.gif",
                f"{region} {rname_hw} Map.png",
                f"{region} {rname_hw} Map.gif",
            ])
        return cands

    if region:
        for nm in (name, base_wt):
            if not nm:
                continue
            cands.extend([
                f"{region}{region2} {nm} Map.png",
                f"{region}{region2} {nm} Map.gif",
                f"{region} {nm} Map.png",
                f"{region} {nm} Map.gif",
                f"{region} {nm} ORAS Map.png",
                f"{region} {nm} FRLG Map.gif",
                f"{region} {nm} B2W2 Map.png",
            ])
    return cands


class InfoboxImageHTMLParser(HTMLParser):
    """纯标准库 HTML 解析器：仅提取首个信息框 table 内的 <a class="mw-file-description"> 图片与尺寸。"""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.table_depth = 0
        self.in_infobox = False
        self.infobox_depth = 0
        self.done = False
        self.current_href: str | None = None
        self.current_dims: tuple[int, int] = (0, 0)
        self.files: list[tuple[str, int, int]] = []

    def _attr(self, attrs: list[tuple[str, str | None]], key: str) -> str:
        for k, v in attrs:
            if k == key and v is not None:
                return v
        return ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self.done:
            return
        if tag == "table":
            self.table_depth += 1
            if not self.in_infobox:
                cls = self._attr(attrs, "class")
                if "roundy" in cls and ("a-r" in cls or "align-right" in cls or self.table_depth == 1):
                    self.in_infobox = True
                    self.infobox_depth = self.table_depth
        elif self.in_infobox and tag == "a":
            cls = self._attr(attrs, "class")
            if "mw-file-description" in cls:
                href = unquote(self._attr(attrs, "href"))
                m = re.search(r"File:([^?#]+)", href)
                if m:
                    self.current_href = m.group(1)
                    self.current_dims = (0, 0)
        elif self.in_infobox and self.current_href and tag == "img":
            src = self._attr(attrs, "src")
            mw = re.search(r"width(?:=|%3D)(?:%22|\")?(\d+)", src)
            mh = re.search(r"height(?:=|%3D)(?:%22|\")?(\d+)", src)
            w = int(mw.group(1)) if mw else 0
            h = int(mh.group(1)) if mh else 0
            self.current_dims = (w, h)

    def handle_endtag(self, tag: str) -> None:
        if self.done:
            return
        if tag == "a" and self.current_href:
            self.files.append((self.current_href, self.current_dims[0], self.current_dims[1]))
            self.current_href = None
        elif tag == "table":
            if self.in_infobox and self.table_depth == self.infobox_depth:
                self.in_infobox = False
                self.done = True
            self.table_depth = max(0, self.table_depth - 1)


def get_zim_infobox_files(zim: Any, wiki_title: str) -> list[tuple[str, int, int]]:
    if zim is None:
        return []
    for p in (wiki_title, f"A/{wiki_title}", wiki_title.replace(" ", "_"), f"A/{wiki_title.replace(' ', '_')}"):
        if zim.has_entry_by_path(p):
            ent = zim.get_entry_by_path(p)
            if ent.is_redirect:
                ent = ent.get_redirect_entry()
            html = bytes(ent.get_item().content).decode("utf-8", "ignore")
            parser = InfoboxImageHTMLParser()
            parser.feed(html)
            return parser.files
    return []


def detect_image_format_and_animation(data: bytes) -> tuple[str | None, bool, str]:
    """根据真实字节流精准检测图片扩展名、是否动态与格式（apng / gif / static）。"""
    n = len(data)
    if n < 12:
        return None, False, "static"

    if data[:8] == b"\x89PNG\r\n\x1a\n":
        pos = 8
        has_actl = False
        while pos + 8 <= n:
            length = struct.unpack(">I", data[pos : pos + 4])[0]
            ctype = data[pos + 4 : pos + 8]
            if ctype == b"acTL":
                if pos + 12 <= n:
                    num_frames = struct.unpack(">I", data[pos + 8 : pos + 12])[0]
                    has_actl = num_frames > 1
                else:
                    has_actl = True
                break
            if ctype in (b"IDAT", b"IEND"):
                # APNG 规范要求 acTL 位于首个 IDAT 之前
                break
            pos += 12 + length
        return "png", has_actl, ("apng" if has_actl else "static")

    if data[:6] in (b"GIF87a", b"GIF89a"):
        frame_count = _count_gif_frames(data)
        animated = frame_count > 1
        return "gif", animated, ("gif" if animated else "static")

    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        animated = _is_animated_webp(data)
        return "webp", animated, ("static" if not animated else "webp")

    if data[:3] == b"\xff\xd8\xff":
        return "jpg", False, "static"

    return None, False, "static"


def _skip_gif_subblocks(data: bytes, pos: int) -> int:
    n = len(data)
    while pos < n:
        bsz = data[pos]
        pos += 1
        if bsz == 0:
            return pos
        pos += bsz
    return n


def _count_gif_frames(data: bytes) -> int:
    n = len(data)
    if n < 14:
        return 0
    packed = data[10]
    pos = 13
    if packed & 0x80:
        gct_size = 3 * (1 << ((packed & 0x07) + 1))
        pos += gct_size
    frames = 0
    while pos < n:
        intro = data[pos]
        pos += 1
        if intro == 0x3B:  # Trailer
            break
        elif intro == 0x2C:  # Image Descriptor
            frames += 1
            if frames >= 2:
                return frames
            if pos + 9 > n:
                break
            ipacked = data[pos + 8]
            pos += 9
            if ipacked & 0x80:
                lct_size = 3 * (1 << ((ipacked & 0x07) + 1))
                pos += lct_size
            if pos >= n:
                break
            pos += 1  # LZW minimum code size
            pos = _skip_gif_subblocks(data, pos)
        elif intro == 0x21:  # Extension
            if pos >= n:
                break
            pos += 1  # label
            pos = _skip_gif_subblocks(data, pos)
        else:
            break
    return frames


def _is_animated_webp(data: bytes) -> bool:
    n = len(data)
    pos = 12
    while pos + 8 <= n:
        ctype = data[pos : pos + 4]
        clen = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        if ctype == b"VP8X" and pos + 12 <= n:
            flags = data[pos + 8]
            if flags & 0x02:
                return True
        if ctype == b"ANIM":
            return True
        pos += 8 + clen + (clen & 1)
    return False


class RateLimitedState:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.status_429_503 = 0
        self.total_probed = 0
        self.hard_failures = 0


def probe_http_url(
    url: str,
    save_path: Path | None = None,
    timeout: int = 25,
    max_retries: int = 3,
) -> dict[str, Any]:
    """发起真实 HTTP GET，校验状态 200、魔数与体积上限 <= 5 MiB，并探测动画特征。"""
    last_err = ""
    last_status = 0
    for attempt in range(max_retries):
        req = urllib.request.Request(
            url,
            headers={
                "Referer": "https://wiki.52poke.com/",
                "User-Agent": "Mozilla/5.0 (compatible; PokedexDesktop/1.0)",
                "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = getattr(resp, "status", 200)
                last_status = status
                if status != 200:
                    last_err = f"HTTP {status}"
                    continue
                cl_header = resp.headers.get("Content-Length")
                if cl_header and cl_header.isdigit() and int(cl_header) > MAX_IMAGE_BYTES:
                    return {
                        "ok": False, "status": status, "bytes": int(cl_header),
                        "error": f"too_large:{cl_header}",
                    }
                chunks: list[bytes] = []
                total = 0
                while True:
                    buf = resp.read(65536)
                    if not buf:
                        break
                    total += len(buf)
                    if total > MAX_IMAGE_BYTES:
                        return {
                            "ok": False, "status": status, "bytes": total,
                            "error": f"too_large:>{MAX_IMAGE_BYTES}",
                        }
                    chunks.append(buf)
                data = b"".join(chunks)
                if total < MIN_IMAGE_BYTES:
                    return {
                        "ok": False, "status": status, "bytes": total,
                        "error": f"too_small:{total}",
                    }
                ext, animated, fmt = detect_image_format_and_animation(data)
                if not ext:
                    return {
                        "ok": False, "status": status, "bytes": total,
                        "error": f"bad_magic:{data[:8].hex()}",
                    }
                if save_path is not None:
                    save_path.parent.mkdir(parents=True, exist_ok=True)
                    save_path.write_bytes(data)
                return {
                    "ok": True,
                    "status": status,
                    "bytes": total,
                    "ext": ext,
                    "animated": animated,
                    "format": fmt,
                    "saved": bool(save_path is not None),
                }
        except urllib.error.HTTPError as e:
            last_status = e.code
            last_err = f"HTTP {e.code}"
            if e.code in (429, 500, 502, 503, 504):
                backoff = (1.5 ** attempt) * (2.0 if e.code == 429 else 1.0)
                time.sleep(min(backoff, 8.0))
                continue
            return {"ok": False, "status": e.code, "bytes": 0, "error": last_err}
        except Exception as e:  # noqa: BLE001
            last_err = f"{type(e).__name__}: {e}"
            time.sleep(1.0 + attempt)
            continue
    return {"ok": False, "status": last_status, "bytes": 0, "error": last_err}


def scan_xml_for_locations_and_anipng(
    target_titles: set[str],
) -> tuple[dict[str, tuple[str | None, dict[str, str]]], set[str]]:
    """流式扫描 XML 归档：提取全部目标地点的 Infobox 参数与含 {{Anipng}} 的 File: 页集合。"""
    infobox_by_title: dict[str, tuple[str | None, dict[str, str]]] = {}
    anipng_files: set[str] = set()

    with gzip.open(XML_GZ_PATH, "rb") as f:
        for _ev, el in ET.iterparse(f, events=("end",)):
            if not el.tag.endswith("page"):
                continue
            ns = el.findtext("{*}ns")
            title = el.findtext("{*}title") or ""
            if ns == "0" and title in target_titles:
                txt = el.findtext("{*}revision/{*}text") or ""
                infobox_by_title[title] = extract_infobox_params(txt)
            elif ns == "6":
                txt = el.findtext("{*}revision/{*}text") or ""
                if ANIPNG_RE.search(txt):
                    fn = title[5:].replace(" ", "_") if title.startswith("File:") else title.replace(" ", "_")
                    anipng_files.add(fn)
                    anipng_files.add(norm_key(fn))
            el.clear()
    return infobox_by_title, anipng_files


def pick_location_assets(
    loc: dict[str, Any],
    tpl_name: str | None,
    params: dict[str, str],
    zim_files: list[tuple[str, int, int]],
    file_index: FileIndex,
) -> tuple[str | None, str | None, str, str]:
    """
    交叉核验 XML 与 ZIM，选出该地点的唯一受控 (map_file, scene_file, map_reason, scene_reason)。
    """
    wt = loc["wikiTitle"]

    # 1. 先解析 ZIM 信息框图片列表（已展开模板与 #switch）
    zim_map_files: list[str] = []
    zim_scene_files: list[tuple[str, int, int]] = []
    for raw_fn, w, h in zim_files:
        resolved = file_index.resolve(raw_fn)
        if not resolved:
            continue
        if MAP_FILE_RE.search(resolved):
            if not is_overview_map(resolved) and resolved not in zim_map_files:
                zim_map_files.append(resolved)
        elif not NON_SCENE_ICON_RE.search(resolved):
            # 排除明显小图标（除非没有尺寸信息）
            if (w == 0 and h == 0) or w >= 100 or h >= 100:
                zim_scene_files.append((resolved, w, h))

    # 2. 解析 location-map（严格还原信息框寻图优先级，并防止误选总览图）
    map_file: str | None = None
    map_reason = "none"

    raw_map = params.get("map", "")
    raw_map_clean = clean_param_filename(raw_map)
    if raw_map_clean and raw_map_clean.lower() in ("none.png", "none.gif", "none"):
        # 若显式声明 map=none.png 且没有 map_alt，不强行猜图
        raw_map_clean = ""
        explicit_none = True
    else:
        explicit_none = False

    if raw_map_clean:
        for cand in expand_time_season_switches(raw_map):
            r = file_index.resolve(cand)
            if r and not is_overview_map(r) and MAP_FILE_RE.search(r):
                map_file = r
                map_reason = "xml_map"
                break

    if not map_file and params.get("map_alt"):
        for cand in parse_map_alt_candidates(params["map_alt"], params, wt):
            r = file_index.resolve(cand)
            if r and not is_overview_map(r):
                map_file = r
                map_reason = "xml_map_alt"
                break

    if not map_file and zim_map_files and not explicit_none:
        map_file = zim_map_files[0]
        map_reason = "zim_infobox"

    if not map_file and not explicit_none:
        for cand in xml_default_map_candidates(tpl_name, params, wt):
            r = file_index.resolve(cand)
            if r and not is_overview_map(r):
                map_file = r
                map_reason = "xml_default"
                break

    # 若 ZIM 信息框给的 map 与 xml_default 不同（如模板选了 .png 而非 .gif），优先采信 ZIM 实际渲染结果
    if map_reason == "xml_default" and zim_map_files:
        map_file = zim_map_files[0]
        map_reason = "zim_infobox_override"

    # 若仍为空但显式 map=none.png，检查是否真的在 ZIM 信息框里有非总览 Map（例如模板绕过）
    if not map_file and explicit_none and zim_map_files:
        map_file = zim_map_files[0]
        map_reason = "zim_infobox_after_none"

    # 3. 解析 location-scene（优先 XML image，对时间/季节 switch 优先白天/春季，交叉 ZIM 首图）
    scene_file: str | None = None
    scene_reason = "none"

    raw_img = params.get("image", "")
    raw_img_clean = clean_param_filename(raw_img)
    if raw_img_clean and raw_img_clean.lower() not in ("none.png", "none.gif", "none"):
        cands = expand_time_season_switches(raw_img)
        for cand in cands:
            r = file_index.resolve(cand)
            if r and not NON_SCENE_ICON_RE.search(r):
                scene_file = r
                scene_reason = "xml_image_switch" if "{{" in raw_img else "xml_image"
                break

    # image_alt 兜底
    if not scene_file and params.get("image_alt"):
        for m in FILE_LINK_RE.finditer(HTML_COMMENT_RE.sub("", params["image_alt"])):
            r = file_index.resolve(m.group(1))
            if r and not NON_SCENE_ICON_RE.search(r):
                scene_file = r
                scene_reason = "xml_image_alt"
                break

    # ZIM 信息框首图兜底（尤其当 XML image 有复杂模板表达式时）
    if not scene_file and zim_scene_files:
        scene_file = zim_scene_files[0][0]
        scene_reason = "zim_infobox"

    # 严防 scene_file 误撞 map_file
    if scene_file and map_file and scene_file == map_file:
        alt = next((x[0] for x in zim_scene_files if x[0] != map_file), None)
        scene_file = alt
        scene_reason = "zim_infobox_dedup" if alt else "none"

    return map_file, scene_file, map_reason, scene_reason


def run_probe_batch(
    tasks: list[tuple[str, Path | None]],
    probe_cache: dict[str, dict[str, Any]],
    concurrency: int,
    force_refresh: bool,
) -> tuple[int, int, int]:
    """批量并发探测 URL，若 429/503 持续偏高则降并发至 3 并在失败率 >10% 时返回警示计数。"""
    pending: list[tuple[str, Path | None]] = []
    for url, save_p in tasks:
        cached = probe_cache.get(url)
        need_save = save_p is not None and not save_p.exists()
        if not force_refresh and cached is not None and not need_save:
            continue
        pending.append((url, save_p))

    if not pending:
        print(f"      全部 {len(tasks)} 条待测 URL 均已命中缓存且所需原图就绪")
        return 0, 0, 0

    print(f"      需实测 {len(pending)}/{len(tasks)} 条 URL（并发={concurrency}）...")
    state = RateLimitedState()
    workers = max(1, min(6, concurrency))
    throttled = False
    done = 0

    def run_chunk(chunk: list[tuple[str, Path | None]], max_w: int) -> list[tuple[str, Path | None]]:
        nonlocal done, throttled
        retry_429: list[tuple[str, Path | None]] = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=max_w) as pool:
            futs = {pool.submit(probe_http_url, u, sp): (u, sp) for u, sp in chunk}
            for fut in concurrent.futures.as_completed(futs):
                u, sp = futs[fut]
                res = fut.result()
                probe_cache[u] = res
                done += 1
                with state.lock:
                    state.total_probed += 1
                    st = res.get("status", 0)
                    if st in (429, 503):
                        state.status_429_503 += 1
                        retry_429.append((u, sp))
                    elif not res.get("ok"):
                        state.hard_failures += 1
                if done % 150 == 0 or done == len(pending):
                    print(
                        f"      探测进度 {done}/{len(pending)} "
                        f"(429/503={state.status_429_503}, 失败={state.hard_failures})"
                    )
                    # 周期落盘缓存防中断重跑
                    PROBE_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
                    PROBE_CACHE_PATH.write_text(
                        json.dumps(probe_cache, ensure_ascii=False, separators=(",", ":")),
                        encoding="utf-8",
                    )
        return retry_429

    # 分批探测以便出现 429/503 时立刻降并发至 3
    batch_size = 180
    for start in range(0, len(pending), batch_size):
        chunk = pending[start : start + batch_size]
        cur_w = 3 if throttled else workers
        retry_items = run_chunk(chunk, cur_w)
        if retry_items:
            throttled = True
            print(f"      [WARN] 检测到 {len(retry_items)} 条 429/503，降并发至 3 并等待 5s 后重试...")
            time.sleep(5.0)
            still_bad = run_chunk(retry_items, 3)
            # 修正 total_probed 中重复计数（仅保留最新缓存状态统计）
            if still_bad:
                print(f"      [WARN] 降并发重试后仍有 {len(still_bad)} 条 429/503")

    PROBE_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    PROBE_CACHE_PATH.write_text(
        json.dumps(probe_cache, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return state.total_probed, state.status_429_503, state.hard_failures


def main() -> int:
    parser = argparse.ArgumentParser(description="构建并实测校验 public/data/location-media-manifest.json")
    parser.add_argument("--dry-run", action="store_true", help="仅做本地 XML+ZIM+pages.db 提取并输出报告，不发 HTTP")
    parser.add_argument("--concurrency", type=int, default=5, help="并发上限（强制 <= 6）")
    parser.add_argument("--force-refresh", action="store_true", help="忽略探测缓存重新校验")
    args = parser.parse_args()

    t0 = time.perf_counter()
    if not LOCATIONS_INDEX_PATH.exists():
        print(f"FAIL: 缺少 {LOCATIONS_INDEX_PATH}", file=sys.stderr)
        return 1

    idx_data = json.loads(LOCATIONS_INDEX_PATH.read_text(encoding="utf-8"))
    locations: list[dict[str, Any]] = idx_data["locations"]
    print(f"[1/5] 已加载 {len(locations)} 个正作地点 (archiveDate={idx_data.get('archiveDate')})")

    bad_slugs = [l["id"] for l in locations if not SLUG_RE.fullmatch(l["id"])]
    if bad_slugs:
        print(f"FAIL: 发现非法 slug: {bad_slugs[:10]}", file=sys.stderr)
        return 1

    print("[2/5] 加载 pages.db (namespace=6) 文件索引...")
    file_index = FileIndex(PAGES_DB_PATH)
    print(f"      File 记录={file_index.total_files}, 重定向={len(file_index.redirects)}")

    print("[3/5] 流式扫描 XML 信息框 + {{Anipng}} 标记...")
    target_titles = {l["wikiTitle"] for l in locations}
    infobox_by_title, anipng_files = scan_xml_for_locations_and_anipng(target_titles)
    print(f"      命中地点={len(infobox_by_title)}/{len(locations)}, {{Anipng}} 文件={len(anipng_files)//2}")

    zim = None
    if ZimArchive is not None and ZIM_PATH.exists():
        zim = ZimArchive(str(ZIM_PATH))
        print(f"      已启用 ZIM HTML 交叉核验: {ZIM_PATH.name}")
    else:
        print("      [WARN] 未加载 libzim，将仅依赖 XML + pages.db")

    map_candidates: dict[str, str] = {}
    scene_candidates: dict[str, str] = {}
    map_reasons: Counter[str] = Counter()
    scene_reasons: Counter[str] = Counter()
    by_region_stats: dict[str, Counter[str]] = {}
    anipng_hint_by_slug: dict[str, bool] = {}

    for loc in locations:
        slug = loc["id"]
        rid = loc["regionId"]
        wt = loc["wikiTitle"]
        tpl_name, params = infobox_by_title.get(wt, (None, {}))
        zim_files = get_zim_infobox_files(zim, wt)
        mfile, sfile, mr, sr = pick_location_assets(loc, tpl_name, params, zim_files, file_index)
        map_reasons[mr] += 1
        scene_reasons[sr] += 1
        rc = by_region_stats.setdefault(rid, Counter())
        rc["total"] += 1
        if mfile:
            map_candidates[slug] = mfile
            rc["map"] += 1
            anipng_hint_by_slug[slug] = (mfile in anipng_files) or (norm_key(mfile) in anipng_files)
        if sfile:
            scene_candidates[slug] = sfile
            rc["scene"] += 1

    print(f"      提取完成: location-map={len(map_candidates)}, location-scene={len(scene_candidates)} ({time.perf_counter()-t0:.1f}s)")
    print(f"      map 来源分布: {dict(map_reasons.most_common())}")
    print(f"      scene 来源分布: {dict(scene_reasons.most_common())}")
    for rid, rc in by_region_stats.items():
        print(f"        {rid:<12} total={rc['total']:>3} map={rc['map']:>3} scene={rc['scene']:>3}")

    # 检查黄金样本
    for gslug in ("sinnoh-route-221", "johto-national-park"):
        print(
            f"      [黄金样本] {gslug}: map={map_candidates.get(gslug)!r} "
            f"(anipng_hint={anipng_hint_by_slug.get(gslug)}), scene={scene_candidates.get(gslug)!r}"
        )

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    EXTRACTION_REPORT_PATH.write_text(
        json.dumps(
            {
                "locationCount": len(locations),
                "mapCount": len(map_candidates),
                "sceneCount": len(scene_candidates),
                "mapReasons": dict(map_reasons),
                "sceneReasons": dict(scene_reasons),
                "golden": {
                    s: {"map": map_candidates.get(s), "scene": scene_candidates.get(s)}
                    for s in ("sinnoh-route-221", "johto-national-park")
                },
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    if args.dry_run:
        print(f"[DRY-RUN] 报告已写入 {EXTRACTION_REPORT_PATH}，跳过在线探测。")
        return 0

    # 4. 真实 HTTP 并发探测（先探测 location-map 原图直链，再探测 location-scene 800px + 回退）
    print("[4/5] 启动受控并发 HTTP 魔数与动画探测...")
    probe_cache: dict[str, dict[str, Any]] = {}
    if PROBE_CACHE_PATH.exists() and not args.force_refresh:
        try:
            probe_cache = json.loads(PROBE_CACHE_PATH.read_text(encoding="utf-8"))
            print(f"      已加载缓存 {len(probe_cache)} 条探测记录")
        except Exception:  # noqa: BLE001
            probe_cache = {}

    loc_by_id = {l["id"]: l for l in locations}
    # 收集需要探测的唯一 URL（location-map 始终用原图直链，严禁 /thumb/）
    map_url_to_save: dict[str, Path | None] = {}
    for slug, fn in map_candidates.items():
        u = wiki_raw_url(fn)
        loc = loc_by_id[slug]
        need_save = (
            loc["regionId"] in TRADITIONAL_REGIONS
            and loc.get("coordinateType") == "region_only"
        )
        save_p = (PIXEL_DIFF_MAPS_DIR / f"{hashlib.md5(fn.encode('utf-8')).hexdigest()}{Path(fn).suffix.lower()}") if need_save else None
        if u not in map_url_to_save or (save_p is not None and map_url_to_save[u] is None):
            map_url_to_save[u] = save_p

    scene_thumb_urls: list[str] = list({wiki_thumb_url(fn, SCENE_THUMB_WIDTH) for fn in scene_candidates.values()})

    all_phase1: list[tuple[str, Path | None]] = [(u, sp) for u, sp in map_url_to_save.items()]
    all_phase1.extend((tu, None) for tu in scene_thumb_urls)

    run_probe_batch(all_phase1, probe_cache, min(6, max(1, args.concurrency)), args.force_refresh)

    # 若 scene 800px 缩略图返回 404/403/400 或失败，回退探测原图 URL
    fallback_raw_tasks: list[tuple[str, Path | None]] = []
    seen_fb: set[str] = set()
    for slug, fn in scene_candidates.items():
        tu = wiki_thumb_url(fn, SCENE_THUMB_WIDTH)
        pr = probe_cache.get(tu)
        if not pr or not pr.get("ok"):
            ru = wiki_raw_url(fn)
            if ru not in seen_fb:
                seen_fb.add(ru)
                fallback_raw_tasks.append((ru, None))
    if fallback_raw_tasks:
        print(f"      检测到 {len(fallback_raw_tasks)} 条 scene 800px 缩略图需回退原图 URL 探测...")
        run_probe_batch(fallback_raw_tasks, probe_cache, min(6, max(1, args.concurrency)), args.force_refresh)

    # 统计 429/503 与最终失败率
    unique_primary_checks = list(map_url_to_save.keys()) + scene_thumb_urls
    bad_429_503_map = sum(1 for u in map_url_to_save if (probe_cache.get(u) or {}).get("status") in (429, 503))
    bad_429_503_scene = sum(1 for u in scene_thumb_urls if (probe_cache.get(u) or {}).get("status") in (429, 503))
    total_429_503 = bad_429_503_map + bad_429_503_scene
    fail_rate_429 = total_429_503 / max(1, len(unique_primary_checks)) * 100.0
    if fail_rate_429 > 10.0:
        print(
            f"ABORT: 持续 429/503 导致失败率 {fail_rate_429:.2f}% > 10% "
            f"({total_429_503}/{len(unique_primary_checks)})，请立即上报 @coordinator！",
            file=sys.stderr,
        )
        return 2

    # 5. 组装并写入 public/data/location-media-manifest.json
    print("[5/5] 组装并校验 location-media-manifest.json...")
    map_manifest: dict[str, dict[str, Any]] = {}
    scene_manifest: dict[str, dict[str, Any]] = {}
    fmt_counts: Counter[str] = Counter()
    map_dropped: list[tuple[str, str, str]] = []
    scene_dropped: list[tuple[str, str, str]] = []
    anipng_mismatch: list[str] = []
    thumb_ok_cnt = 0
    raw_fallback_cnt = 0

    for loc in sorted(locations, key=lambda x: x["id"]):
        slug = loc["id"]
        if slug in map_candidates:
            fn = map_candidates[slug]
            ru = wiki_raw_url(fn)
            assert "/thumb/" not in ru, f"严禁 /thumb/: {ru}"
            pr = probe_cache.get(ru) or {}
            if pr.get("ok"):
                ext = pr["ext"]
                animated = bool(pr.get("animated"))
                fmt = pr.get("format", "static")
                if anipng_hint_by_slug.get(slug) and not animated:
                    anipng_mismatch.append(f"{slug}:{fn}")
                map_manifest[slug] = {
                    "urls": [ru],
                    "ext": ext,
                    "animated": animated,
                    "format": fmt,
                    "sourceFile": fn.replace("_", " "),
                }
                fmt_counts[fmt] += 1
            else:
                map_dropped.append((slug, fn, str(pr.get("error") or pr.get("status"))))

        if slug in scene_candidates:
            fn = scene_candidates[slug]
            tu = wiki_thumb_url(fn, SCENE_THUMB_WIDTH)
            ru = wiki_raw_url(fn)
            tpr = probe_cache.get(tu) or {}
            if tpr.get("ok"):
                scene_manifest[slug] = {
                    "urls": [tu, ru],
                    "ext": tpr["ext"],
                    "sourceFile": fn.replace("_", " "),
                }
                thumb_ok_cnt += 1
            else:
                rpr = probe_cache.get(ru) or {}
                if rpr.get("ok"):
                    scene_manifest[slug] = {
                        "urls": [ru],
                        "ext": rpr["ext"],
                        "sourceFile": fn.replace("_", " "),
                    }
                    raw_fallback_cnt += 1
                else:
                    scene_dropped.append((slug, fn, str(rpr.get("error") or rpr.get("status"))))

    payload = {
        "version": 1,
        "source": "52poke",
        "archiveDate": ARCHIVE_DATE,
        "allowedHosts": ALLOWED_HOSTS,
        "location-map": map_manifest,
        "location-scene": scene_manifest,
    }
    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(raw_bytes) > MAX_MANIFEST_BYTES:
        print(
            f"ABORT: location-media-manifest.json raw 体积 {len(raw_bytes)/1024/1024:.2f} MiB "
            f"> 1.50 MiB，请立即上报 @coordinator！",
            file=sys.stderr,
        )
        return 3
    OUT_MANIFEST_PATH.write_bytes(raw_bytes)

    gz_bytes = len(gzip.compress(raw_bytes, 9))
    print("=" * 72)
    print(f"输出: {OUT_MANIFEST_PATH}")
    print(f"体积: raw={len(raw_bytes)/1024:.1f} KB ({len(raw_bytes)/1024/1024:.3f} MiB), gzip={gz_bytes/1024:.1f} KB")
    print(f"location-map: {len(map_manifest)}/{len(map_candidates)} (剔除={len(map_dropped)}) | 格式分布={dict(fmt_counts)}")
    print(f"location-scene: {len(scene_manifest)}/{len(scene_candidates)} (800px主链={thumb_ok_cnt}, 原图回退={raw_fallback_cnt}, 剔除={len(scene_dropped)})")
    print(f"429/503 终态数: {total_429_503} ({fail_rate_429:.2f}%), 总耗时={time.perf_counter()-t0:.1f}s")
    if anipng_mismatch:
        print(f"[INFO] 标有 {{{{Anipng}}}} 但探测非多帧 ({len(anipng_mismatch)}): {anipng_mismatch[:10]}")
    if map_dropped:
        print(f"[WARN] location-map 实测剔除样本: {map_dropped[:10]}")
    if scene_dropped:
        print(f"[WARN] location-scene 实测剔除样本: {scene_dropped[:10]}")
    for gslug in ("sinnoh-route-221", "johto-national-park"):
        print(f"[黄金样本] {gslug}: map={map_manifest.get(gslug)} | scene={scene_manifest.get(gslug)}")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
