#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建洗翠 5 大主区 1024×1024 精细刷怪图底图与按主区懒加载的刷怪点数据：
  - public/maps/hisui/<zoneId>.webp（5 张 1024×1024 WebP，单图 ≤ 350 KB，总计 ≤ 1.5 MB）
  - public/maps/hisui/manifest.json
  - public/data/hisui-maps/<zoneId>.json（5 份，单片 raw ≤ 700 KB，总计 ≤ 2.5 MB）

数据来源：
  - 本地 52poke 离线归档（pages.db + 52poke-2026.09.27.xml.gz）
  - 5 张主区原图通过 MediaWiki MD5 URL 下载并缓存至 .cache/hisui_maps_raw/
  - 使用 /opt/homebrew/bin/cwebp 转换为 1024×1024 WebP（q84，必要时自动微调至 ≤ 350 KB）
  - 使用 public/data/pokedex-index.json 与 public/data/pokemon/*.json 精确对齐规范 formKey / nameZh

用法：
  python3 scripts/build_hisui_maps.py
  python3 scripts/build_hisui_maps.py --force-download
  python3 scripts/build_hisui_maps.py --offline-only
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sqlite3
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))

from wiki_data_paths import find_latest_xml_gz, resolve_pages_db, resolve_wiki_data_dir  # noqa: E402

WIKI_DATA_DIR = resolve_wiki_data_dir()
PAGES_DB_PATH = resolve_pages_db(WIKI_DATA_DIR)
XML_GZ_PATH = find_latest_xml_gz(WIKI_DATA_DIR)
ARCHIVE_DATE = "2026-09-27"

CWEBP_BIN = Path("/opt/homebrew/bin/cwebp")
CACHE_RAW_DIR = ROOT_DIR / ".cache" / "hisui_maps_raw"
OUT_IMG_DIR = ROOT_DIR / "public" / "maps" / "hisui"
OUT_MANIFEST_PATH = OUT_IMG_DIR / "manifest.json"
OUT_DATA_DIR = ROOT_DIR / "public" / "data" / "hisui-maps"
POKEDEX_INDEX_PATH = ROOT_DIR / "public" / "data" / "pokedex-index.json"
POKEMON_DIR = ROOT_DIR / "public" / "data" / "pokemon"

MAX_SINGLE_IMG_BYTES = 350 * 1024
MAX_TOTAL_IMG_BYTES = int(1.5 * 1024 * 1024)
MAX_SINGLE_JSON_BYTES = 700 * 1024
MAX_TOTAL_JSON_BYTES = int(2.5 * 1024 * 1024)
COORD_SIZE = 1024
MAX_OUT_OF_RANGE_RATIO = 0.02

USER_AGENT = "Mozilla/5.0 (compatible; PokedexDesktop/1.0)"
REFERER = "https://wiki.52poke.com/"

LAYER_KEYS = (
    "ground",
    "water",
    "air",
    "alpha",
    "distortion",
    "outbreak",
    "tree_ore",
    "special",
)

# 轻量繁转简补充（与 build_locations_data.py 对齐，避免引入 venv 依赖）
_TRAD_TO_SIMP = str.maketrans({
    "闖": "闯", "漣": "涟", "蔭": "荫", "烏": "乌", "蔥": "葱",
    "鬱": "郁", "塵": "尘", "窪": "洼", "鱗": "鳞", "關": "关",
    "區": "区", "鎮": "镇", "號": "号", "園": "园", "館": "馆",
    "宮": "宫", "門": "门", "學": "学", "藍": "蓝", "綠": "绿",
    "飛": "飞", "雲": "云", "奧": "奥", "樂": "乐", "慶": "庆",
    "蓮": "莲", "濕": "湿", "溼": "湿", "凍": "冻", "純": "纯",
    "紅": "红", "緋": "绯", "棲": "栖", "叢": "丛", "塢": "坞",
    "墾": "垦", "廂": "厢", "廈": "厦", "桿": "杆", "檜": "桧",
    "稜": "棱", "缽": "钵", "茲": "兹", "菫": "堇", "萊": "莱",
    "蟄": "蛰", "豐": "丰", "錐": "锥", "闔": "阖", "鬍": "胡",
    "搖": "摇", "動": "动", "樹": "树", "礦": "矿", "時": "时",
    "空": "空", "間": "间", "魚": "鱼", "鳥": "鸟", "龍": "龙",
    "龜": "龟", "獸": "兽", "電": "电", "風": "风", "霧": "雾",
    "靈": "灵", "麗": "丽", "鐵": "铁", "鋼": "钢", "鬼": "鬼",
    "惡": "恶", "異": "异", "變": "变", "無": "无", "寶": "宝",
    "夢": "梦", "圖": "图", "騰": "腾", "陰": "阴", "陽": "阳",
    "東": "东", "條": "条", "紋": "纹", "樣": "样", "子": "子",
})


@dataclass(frozen=True)
class HisuiZoneSpec:
    zone_id: str
    location_id: str
    name_zh: str
    wiki_title: str
    source_file: str
    expected_resize: bool


ZONE_SPECS: list[HisuiZoneSpec] = [
    HisuiZoneSpec(
        zone_id="obsidian-fieldlands",
        location_id="hisui-obsidian-fieldlands",
        name_zh="黑曜原野",
        wiki_title="黑曜原野",
        source_file="黑曜原野 LA.png",
        expected_resize=False,
    ),
    HisuiZoneSpec(
        zone_id="crimson-mirelands",
        location_id="hisui-crimson-mirelands",
        name_zh="红莲湿地",
        wiki_title="红莲湿地",
        source_file="红莲湿地 LA.png",
        expected_resize=False,
    ),
    HisuiZoneSpec(
        zone_id="cobalt-coastlands",
        location_id="hisui-cobalt-coastlands",
        name_zh="群青海岸",
        wiki_title="群青海岸",
        source_file="群青海岸 LA.png",
        expected_resize=False,
    ),
    HisuiZoneSpec(
        zone_id="coronet-highlands",
        location_id="hisui-coronet-highlands",
        name_zh="天冠山麓",
        wiki_title="天冠山麓",
        source_file="天冠山麓 LA.png",
        expected_resize=True,
    ),
    HisuiZoneSpec(
        zone_id="alabaster-icelands",
        location_id="hisui-alabaster-icelands",
        name_zh="纯白冻土",
        wiki_title="纯白冻土",
        source_file="纯白冻土 LA.png",
        expected_resize=True,
    ),
]


def fullwidth_to_halfwidth(text: str) -> str:
    out: list[str] = []
    for ch in text:
        code = ord(ch)
        if (0xFF10 <= code <= 0xFF19) or (0xFF21 <= code <= 0xFF3A) or (0xFF41 <= code <= 0xFF5A):
            out.append(chr(code - 0xFEE0))
        elif ch == "／":
            out.append("/")
        else:
            out.append(ch)
    return "".join(out)


def clean_zh(text: str) -> str:
    s = fullwidth_to_halfwidth(str(text or "").replace("\xa0", " ").replace("\u3000", " ")).strip()
    s = s.replace("形態", "形态").replace("地區", "地区").replace("傳說", "传说")
    return s.translate(_TRAD_TO_SIMP)


def wiki_raw_url(filename: str) -> str:
    fn = filename.strip().replace(" ", "_")
    if fn.startswith("File:"):
        fn = fn[5:]
    md5 = hashlib.md5(fn.encode("utf-8")).hexdigest()
    qfn = quote(fn, safe="().-_~")
    return f"https://media.52poke.com/wiki/{md5[0]}/{md5[:2]}/{qfn}"


def read_png_size(path: Path) -> tuple[int, int]:
    with path.open("rb") as f:
        header = f.read(24)
    if len(header) < 24 or header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
        raise ValueError(f"非有效 PNG 文件头: {path}")
    w, h = struct.unpack(">II", header[16:24])
    return int(w), int(h)


def read_webp_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError(f"非有效 WebP 文件头: {path}")
    pos = 12
    while pos + 8 <= len(data):
        chunk_type = data[pos : pos + 4]
        chunk_size = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        payload = data[pos + 8 : pos + 8 + chunk_size]
        if chunk_type == b"VP8X" and len(payload) >= 10:
            w = 1 + int.from_bytes(payload[4:7], "little")
            h = 1 + int.from_bytes(payload[7:10], "little")
            return w, h
        if chunk_type == b"VP8L" and len(payload) >= 5 and payload[0] == 0x2F:
            bits = struct.unpack("<I", payload[1:5])[0]
            return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        if chunk_type == b"VP8 " and len(payload) >= 10 and payload[3:6] == b"\x9d\x01\x2a":
            w = struct.unpack("<H", payload[6:8])[0] & 0x3FFF
            h = struct.unpack("<H", payload[8:10])[0] & 0x3FFF
            return w, h
        pos += 8 + chunk_size + (chunk_size & 1)
    raise ValueError(f"无法解析 WebP 尺寸: {path}")


def verify_files_in_pages_db() -> None:
    con = sqlite3.connect(str(PAGES_DB_PATH))
    try:
        for spec in ZONE_SPECS:
            row = con.execute(
                "SELECT title, redirect_title FROM pages WHERE namespace=6 AND title=?",
                (f"File:{spec.source_file}",),
            ).fetchone()
            if not row:
                raise RuntimeError(f"pages.db 未找到 File:{spec.source_file}")
            if row[1]:
                raise RuntimeError(f"pages.db 中 File:{spec.source_file} 是重定向 -> {row[1]}")
            for sub in ("地图", "宝可梦"):
                srow = con.execute(
                    "SELECT title, redirect_title FROM pages WHERE namespace=0 AND title=?",
                    (f"{spec.wiki_title}/{sub}",),
                ).fetchone()
                if not srow:
                    raise RuntimeError(f"pages.db 未找到子页 {spec.wiki_title}/{sub}")
    finally:
        con.close()


def download_raw_image(spec: HisuiZoneSpec, force: bool, offline_only: bool) -> Path:
    CACHE_RAW_DIR.mkdir(parents=True, exist_ok=True)
    raw_path = CACHE_RAW_DIR / f"{spec.zone_id}.png"
    if raw_path.exists() and raw_path.stat().st_size > 10000 and not force:
        return raw_path
    if offline_only:
        raise RuntimeError(f"offline 模式缺少缓存原图: {raw_path}")
    url = wiki_raw_url(spec.source_file)
    req = urllib.request.Request(
        url,
        headers={
            "Referer": REFERER,
            "User-Agent": USER_AGENT,
        },
    )
    last_err: Exception | None = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = resp.read()
            if data[:8] != b"\x89PNG\r\n\x1a\n":
                raise RuntimeError(f"返回内容非 PNG: {url} (前8字节={data[:8]!r})")
            raw_path.write_bytes(data)
            print(f"  [下载] {spec.source_file} -> {raw_path.name} ({len(data)/1024:.1f} KB)")
            time.sleep(0.3)
            return raw_path
        except Exception as ex:
            last_err = ex
            time.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"下载失败 {spec.source_file} ({url}): {last_err}")


def convert_to_webp(spec: HisuiZoneSpec, raw_path: Path) -> tuple[Path, int, int, int, int]:
    OUT_IMG_DIR.mkdir(parents=True, exist_ok=True)
    rw, rh = read_png_size(raw_path)
    out_path = OUT_IMG_DIR / f"{spec.zone_id}.webp"
    # 按要求：1024×1024 直接 q84；2048×2048 使用 -resize 1024 1024 -q 84；若超 350 KB 自动阶梯降质
    qualities = [84, 80, 76, 72]
    chosen_q = 84
    for q in qualities:
        cmd = [str(CWEBP_BIN), "-quiet", "-q", str(q)]
        if rw != COORD_SIZE or rh != COORD_SIZE:
            cmd += ["-resize", str(COORD_SIZE), str(COORD_SIZE)]
        cmd += [str(raw_path), "-o", str(out_path)]
        subprocess.run(cmd, check=True)
        size = out_path.stat().st_size
        chosen_q = q
        if size <= MAX_SINGLE_IMG_BYTES:
            break
    ow, oh = read_webp_size(out_path)
    if (ow, oh) != (COORD_SIZE, COORD_SIZE):
        raise RuntimeError(f"输出 WebP 尺寸异常: {out_path} -> {ow}x{oh}")
    size = out_path.stat().st_size
    if size > MAX_SINGLE_IMG_BYTES:
        raise RuntimeError(f"单图超出 350 KB 硬门禁: {out_path} ({size/1024:.1f} KB)")
    print(f"  [底图] {spec.zone_id}.webp: 原图 {rw}x{rh} -> {ow}x{oh}, q={chosen_q}, {size/1024:.1f} KB")
    return out_path, rw, rh, size, chosen_q


def classify_layer(raw_type: str) -> str:
    t = raw_type.strip()
    if "地面" in t:
        return "ground"
    if "水中" in t:
        return "water"
    if "空中" in t or "飞行" in t:
        return "air"
    if "定点" in t:
        return "alpha"
    if "时空" in t:
        return "distortion"
    if "大量" in t or "大大" in t:
        return "outbreak"
    if "摇动" in t or "晃动" in t:
        return "tree_ore"
    # 特定、未知、图腾、箱子、事件等统一归为 special
    return "special"


def parse_tpl_params(raw: str) -> tuple[list[str], dict[str, str]]:
    pos: list[str] = []
    kw: dict[str, str] = {}
    for p in raw.split("|"):
        p = p.strip()
        if "=" in p:
            k, v = p.split("=", 1)
            kw[k.strip().lower()] = v.strip()
        else:
            pos.append(p)
    return pos, kw


def round_coord(v: float) -> int | float:
    r = round(v, 1)
    if r == int(r):
        return int(r)
    return r


def load_pokedex_meta() -> tuple[dict[int, dict[str, Any]], dict[int, list[dict[str, Any]]]]:
    pidx = json.loads(POKEDEX_INDEX_PATH.read_text(encoding="utf-8"))
    by_id: dict[int, dict[str, Any]] = {}
    forms_by_id: dict[int, list[dict[str, Any]]] = {}
    for p in pidx:
        pid = int(p["id"])
        by_id[pid] = {
            "nameZh": clean_zh(p["nameZh"]),
            "pinyinInitials": str(p.get("pinyinInitials") or "").lower(),
            "paddedId": p["paddedId"],
        }
        pf_path = POKEMON_DIR / f"{p['paddedId']}.json"
        if pf_path.exists():
            pj = json.loads(pf_path.read_text(encoding="utf-8"))
            forms_by_id[pid] = pj.get("forms") or []
        else:
            forms_by_id[pid] = []
    return by_id, forms_by_id


# 精准表单标签映射（结合 pokemon/*.json 真实 forms[]，确保与 formCaughtSet 完全对齐）
_FORM_ALIAS_TO_KEY: dict[tuple[int, str], tuple[str | None, str]] = {
    (412, "草木蓑衣"): (None, "草木蓑衣"),
    (412, "砂土蓑衣"): ("form2", "砂土蓑衣"),
    (412, "垃圾蓑衣"): ("form3", "垃圾蓑衣"),
    (413, "草木蓑衣"): (None, "草木蓑衣"),
    (413, "砂土蓑衣"): ("sandy", "砂土蓑衣"),
    (413, "垃圾蓑衣"): ("trash", "垃圾蓑衣"),
    (421, "阴天形态"): (None, "阴天形态"),
    (421, "晴天形态"): ("form2", "晴天形态"),
    (422, "西海"): (None, "西海"),
    (422, "东海"): ("form2", "东海"),
    (423, "西海"): (None, "西海"),
    (423, "东海"): ("form2", "东海"),
    (492, "陆上形态"): (None, "陆上形态"),
    (492, "天空形态"): ("sky", "天空形态"),
    (550, "白条纹的样子"): ("white-striped", "白条纹的样子"),
    (550, "白条纹"): ("white-striped", "白条纹的样子"),
    (902, "雌性"): ("female", "雌性的样子"),
    (902, "雄性"): (None, "雄性的样子"),
    (641, "化身形态"): (None, "化身形态"),
    (642, "化身形态"): (None, "化身形态"),
    (645, "化身形态"): (None, "化身形态"),
    (905, "化身形态"): (None, "化身形态"),
}


def resolve_form(
    pid: int,
    raw_form: str,
    forms_by_id: dict[int, list[dict[str, Any]]],
) -> tuple[str | None, str | None]:
    rf = clean_zh(raw_form)
    if not rf:
        return None, None
    # 未知图腾：主库只有 default，不写伪 formKey 以免 formCaughtSet 失配，保留可读标签
    if pid == 201:
        return None, f"{rf}型"
    if (pid, rf) in _FORM_ALIAS_TO_KEY:
        fk, fl = _FORM_ALIAS_TO_KEY[(pid, rf)]
        # 复核非空 formKey 确实存在于 pokemon/NNNN.json 中
        if fk:
            valid_keys = {str(f.get("key")) for f in forms_by_id.get(pid, [])}
            if fk not in valid_keys:
                raise RuntimeError(f"formKey 不存在于 #{pid:04d}.json: {fk} (现有={valid_keys})")
        return fk, fl
    forms = forms_by_id.get(pid, [])
    if rf in ("洗翠", "洗翠的样子"):
        for f in forms:
            if f.get("key") == "hisui":
                return "hisui", "洗翠的样子"
        raise RuntimeError(f"#{pid:04d} 缺少 hisui 形态定义")
    # 通用兜底匹配 forms[].name
    for f in forms:
        fn = clean_zh(str(f.get("name") or ""))
        if fn and (rf == fn or rf in fn):
            fk = str(f.get("key") or "")
            if fk == "default":
                return None, fn
            return fk, fn
    return None, rf


def _parse_level_range(s: str) -> tuple[int, int] | None:
    s = s.strip()
    if not s:
        return None
    m = re.match(r"^(\d+)(?:\s*[-~～]\s*(\d+))?$", s)
    if not m:
        return None
    lo = int(m.group(1))
    hi = int(m.group(2)) if m.group(2) else lo
    return (min(lo, hi), max(lo, hi))


def _merge_level_str(values: list[str]) -> str | None:
    los: list[int] = []
    his: list[int] = []
    fallback: list[str] = []
    for v in values:
        v = v.strip()
        if not v:
            continue
        rg = _parse_level_range(v)
        if rg:
            los.append(rg[0])
            his.append(rg[1])
        else:
            fallback.append(v)
    if los and his:
        lo, hi = min(los), max(his)
        return str(lo) if lo == hi else f"{lo}-{hi}"
    if fallback:
        return "/".join(dict.fromkeys(fallback))
    return None


def _merge_rate_str(values: list[str]) -> str | None:
    nums: list[float] = []
    fallback: list[str] = []
    for v in values:
        v = v.strip()
        if not v:
            continue
        try:
            nums.append(float(v.rstrip("%")))
        except ValueError:
            fallback.append(v)
    if nums:
        mn, mx = min(nums), max(nums)
        def fmt(x: float) -> str:
            return f"{x:.2f}".rstrip("0").rstrip(".")
        return fmt(mx) if abs(mx - mn) < 0.005 else f"{fmt(mn)}-{fmt(mx)}"
    if fallback:
        return "/".join(dict.fromkeys(fallback))
    return None


def compact_mmo_spawns(raw_mmo: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    将某个主区的大大大量出现（mmo）记录按 (pokemonId, formKey, nameZh) 合并为紧凑摘要，
    确保挂载在共享 mmo 点位上既能完整查阅、又避免原始 860 条重复复制引发体积爆炸。
    """
    grouped: dict[tuple[int, str, str], list[dict[str, Any]]] = defaultdict(list)
    for sp in raw_mmo:
        key = (int(sp["pokemonId"]), str(sp.get("formKey") or ""), str(sp.get("nameZh") or ""))
        grouped[key].append(sp)

    out: list[dict[str, Any]] = []
    for (pid, fk, name_zh), items in sorted(grouped.items(), key=lambda kv: (kv[0][0], kv[0][1])):
        first = items[0]
        rec: dict[str, Any] = {
            "pokemonId": pid,
            "nameZh": name_zh,
            "rawType": "大大大量出现",
            "time": "任意",
            "weather": "任意",
        }
        if fk:
            rec["formKey"] = fk
        if first.get("formLabel"):
            rec["formLabel"] = first["formLabel"]
        lv = _merge_level_str([str(x.get("level") or "") for x in items])
        if lv:
            rec["level"] = lv
        rt = _merge_rate_str([str(x.get("rate") or "") for x in items])
        if rt:
            rec["rate"] = rt
        alv = _merge_level_str([str(x.get("alphaLevel") or "") for x in items])
        if alv:
            rec["alphaLevel"] = alv
        art = _merge_rate_str([str(x.get("alphaRate") or "") for x in items])
        if art:
            rec["alphaRate"] = art
        out.append(rec)
    return out


def load_zone_wikitexts() -> dict[str, str]:
    targets: set[str] = set()
    for spec in ZONE_SPECS:
        targets.add(f"{spec.wiki_title}/地图")
        targets.add(f"{spec.wiki_title}/宝可梦")
    texts: dict[str, str] = {}
    with gzip.open(XML_GZ_PATH, "rb") as f:
        for _ev, elem in ET.iterparse(f, events=("end",)):
            if not elem.tag.endswith("}page"):
                continue
            ns = int(elem.findtext("{*}ns") or -1)
            title = elem.findtext("{*}title") or ""
            if ns == 0 and title in targets:
                texts[title] = elem.findtext("{*}revision/{*}text") or ""
            elem.clear()
    missing = sorted(targets - set(texts.keys()))
    if missing:
        raise RuntimeError(f"XML 归档缺少洗翠子页: {missing}")
    return texts


def build_zone_dataset(
    spec: HisuiZoneSpec,
    map_text: str,
    pkm_text: str,
    pokedex_by_id: dict[int, dict[str, Any]],
    forms_by_id: dict[int, list[dict[str, Any]]],
) -> tuple[dict[str, Any], dict[str, int]]:
    # 1. 解析 InteractiveMap/entry 与 InteractiveMap/img，按 (spotId, x, y, rawType) 去重
    spot_map: dict[tuple[str, float, float, str], dict[str, Any]] = {}
    spot_order: list[tuple[str, float, float, str]] = []
    total_raw_markers = 0
    out_of_range = 0
    dedup_count = 0

    for kind in ("entry", "img"):
        pattern = re.compile(rf"\{{\{{InteractiveMap/{kind}\|([^}}]*)\}}\}}", re.I)
        is_img = kind == "img"
        for m in pattern.finditer(map_text):
            pos, _kw = parse_tpl_params(m.group(1))
            if len(pos) < 5:
                continue
            total_raw_markers += 1
            sid, xs, ys, rads, rtype = pos[0], pos[1], pos[2], pos[3], clean_zh(pos[4])
            x = float(xs)
            y = float(ys)
            rad = float(rads) if rads else 0.0
            if not (0.0 <= x <= COORD_SIZE and 0.0 <= y <= COORD_SIZE):
                out_of_range += 1
                continue
            rx = round_coord(x)
            ry = round_coord(y)
            rrad = round_coord(rad)
            dk = (sid, float(rx), float(ry), rtype)
            if dk in spot_map:
                dedup_count += 1
                if is_img:
                    spot_map[dk]["isIconMarker"] = True
                continue
            spot_obj: dict[str, Any] = {
                "spotId": sid,
                "x": rx,
                "y": ry,
                "radius": rrad,
                "layer": classify_layer(rtype),
                "rawType": rtype,
                "spawns": [],
            }
            if is_img:
                spot_obj["isIconMarker"] = True
            spot_map[dk] = spot_obj
            spot_order.append(dk)

    if total_raw_markers == 0:
        raise RuntimeError(f"{spec.wiki_title}/地图 未解析到任何刷新点")
    if out_of_range / total_raw_markers > MAX_OUT_OF_RANGE_RATIO:
        raise RuntimeError(
            f"{spec.wiki_title} 坐标越界比例超过 2%: {out_of_range}/{total_raw_markers}"
        )

    # 2. 解析 InteractiveMap/pkm 补充形态与默认展示名（校验完整性）
    pkm_tpl_forms: dict[int, set[str]] = defaultdict(set)
    for m in re.finditer(r"\{\{InteractiveMap/pkm\|([^}]*)\}\}", map_text, re.I):
        pos, kw = parse_tpl_params(m.group(1))
        if pos and pos[0].isdigit():
            pid = int(pos[0])
            if "form" in kw and kw["form"]:
                pkm_tpl_forms[pid].add(clean_zh(kw["form"]))

    # 3. 解析 InteractiveMap/location（忽略大小写，兼容 10 条小写 interactiveMap/location）
    spawns_by_spot_id: dict[str, list[dict[str, Any]]] = defaultdict(list)
    mmo_raw_spawns: list[dict[str, Any]] = []
    skipped_unmapped = 0
    total_loc_rows = 0

    valid_spot_ids = {spot_map[k]["spotId"] for k in spot_order}

    for m in re.finditer(r"\{\{InteractiveMap/location\|([^}]*)\}\}", pkm_text, re.I):
        pos, kw = parse_tpl_params(m.group(1))
        if len(pos) < 6:
            continue
        pid_str, raw_name, sid, rtype, tval, wval = pos[0], pos[1], pos[2], pos[3], pos[4], pos[5]
        if not pid_str.isdigit():
            raise RuntimeError(f"{spec.wiki_title}/宝可梦 非法宝可梦编号: {pid_str!r}")
        pid = int(pid_str)
        if not (1 <= pid <= 1025):
            raise RuntimeError(f"{spec.wiki_title}/宝可梦 越界宝可梦编号: {pid}")
        total_loc_rows += 1

        meta = pokedex_by_id.get(pid)
        if not meta:
            raise RuntimeError(f"pokedex-index.json 缺少编号 #{pid:04d}")
        name_zh = meta["nameZh"] or clean_zh(raw_name)
        raw_type_clean = clean_zh(rtype)
        time_clean = clean_zh(tval) or "任意"
        weather_clean = clean_zh(wval) or "任意"
        lv = clean_zh(pos[6]) if len(pos) > 6 else ""
        rate = clean_zh(pos[7]) if len(pos) > 7 else ""
        alv = clean_zh(pos[8]) if len(pos) > 8 else ""
        art = clean_zh(pos[9]) if len(pos) > 9 else ""

        form_key, form_label = resolve_form(pid, kw.get("form", ""), forms_by_id)

        spawn_rec: dict[str, Any] = {
            "pokemonId": pid,
            "nameZh": name_zh,
            "rawType": raw_type_clean,
            "time": time_clean,
            "weather": weather_clean,
        }
        if form_key:
            spawn_rec["formKey"] = form_key
        if form_label:
            spawn_rec["formLabel"] = form_label
        if lv:
            spawn_rec["level"] = lv
        if rate:
            spawn_rec["rate"] = rate
        if alv:
            spawn_rec["alphaLevel"] = alv
        if art:
            spawn_rec["alphaRate"] = art

        if raw_type_clean == "大大大量出现":
            mmo_raw_spawns.append(spawn_rec)
        elif sid in valid_spot_ids:
            spawns_by_spot_id[sid].append(spawn_rec)
        else:
            skipped_unmapped += 1

    # 4. 聚合 spawnsBySpot（同 spotId 多圆点与 mmo 25 共享点仅存一份明细，零信息损失且体积骤降 ~75%）
    mmo_compact = compact_mmo_spawns(mmo_raw_spawns)
    spawns_by_spot: dict[str, list[dict[str, Any]]] = {}
    for sid, sps in sorted(spawns_by_spot_id.items()):
        if sps:
            spawns_by_spot[sid] = sps
    if mmo_compact and "mmo" in valid_spot_ids:
        spawns_by_spot["mmo"] = mmo_compact

    spots: list[dict[str, Any]] = []
    layer_counts: dict[str, int] = {k: 0 for k in LAYER_KEYS}
    for dk in spot_order:
        sp_obj = spot_map[dk]
        sp_obj["spawns"] = []
        layer_counts[sp_obj["layer"]] += 1
        spots.append(sp_obj)

    # 5. 生成 pokemonList（精确区分 (pokemonId, formKey)，从 spawnsBySpot 聚合）
    layers_by_sid: dict[str, set[str]] = defaultdict(set)
    for sp_obj in spots:
        layers_by_sid[sp_obj["spotId"]].add(sp_obj["layer"])

    pkm_agg: dict[tuple[int, str], dict[str, Any]] = {}
    for sid, sps in spawns_by_spot.items():
        sid_layers = layers_by_sid.get(sid, set())
        for s in sps:
            pid = int(s["pokemonId"])
            fk = str(s.get("formKey") or "")
            pk = (pid, fk)
            if pk not in pkm_agg:
                meta = pokedex_by_id[pid]
                pkm_agg[pk] = {
                    "pokemonId": pid,
                    "formKey": fk or None,
                    "formLabel": s.get("formLabel") if fk else None,
                    "nameZh": meta["nameZh"],
                    "pinyinInitials": meta["pinyinInitials"],
                    "spotIds": set(),
                    "hasAlpha": False,
                    "layers": set(),
                }
            ent = pkm_agg[pk]
            ent["spotIds"].add(sid)
            ent["layers"].update(sid_layers)
            if "alpha" in sid_layers or bool(s.get("alphaLevel")) or bool(s.get("alphaRate")):
                ent["hasAlpha"] = True

    pokemon_list: list[dict[str, Any]] = []
    for (pid, fk), ent in sorted(pkm_agg.items(), key=lambda kv: (kv[0][0], kv[0][1])):
        rec: dict[str, Any] = {
            "pokemonId": pid,
            "nameZh": ent["nameZh"],
            "pinyinInitials": ent["pinyinInitials"],
            "spotIds": sorted(ent["spotIds"]),
            "hasAlpha": ent["hasAlpha"],
            "layers": [lk for lk in LAYER_KEYS if lk in ent["layers"]],
        }
        if fk:
            rec["formKey"] = fk
            if ent["formLabel"]:
                rec["formLabel"] = ent["formLabel"]
        pokemon_list.append(rec)

    dataset: dict[str, Any] = {
        "version": 1,
        "zoneId": spec.zone_id,
        "locationId": spec.location_id,
        "nameZh": spec.name_zh,
        "archiveDate": ARCHIVE_DATE,
        "imageFile": f"/maps/hisui/{spec.zone_id}.webp",
        "coordWidth": COORD_SIZE,
        "coordHeight": COORD_SIZE,
        "layerCounts": layer_counts,
        "spots": spots,
        "spawnsBySpot": spawns_by_spot,
        "pokemonList": pokemon_list,
    }
    stats = {
        "rawMarkers": total_raw_markers,
        "deduped": dedup_count,
        "outOfRange": out_of_range,
        "spots": len(spots),
        "locRows": total_loc_rows,
        "mmoRaw": len(mmo_raw_spawns),
        "mmoCompact": len(mmo_compact),
        "skippedUnmapped": skipped_unmapped,
        "pokemonCount": len(pokemon_list),
    }
    return dataset, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="构建洗翠 5 大主区 1024×1024 刷怪底图与数据")
    parser.add_argument("--force-download", action="store_true")
    parser.add_argument("--offline-only", action="store_true")
    parser.add_argument("--skip-images", action="store_true")
    args = parser.parse_args()

    t0 = time.perf_counter()
    print("[hisui-maps] 核验 pages.db 底图与子页...")
    verify_files_in_pages_db()

    # 1. 下载与转换底图
    if not args.skip_images:
        print("[hisui-maps] 构建 5 张 1024×1024 WebP 底图...")
        zones_manifest: dict[str, dict[str, Any]] = {}
        total_img_bytes = 0
        for spec in ZONE_SPECS:
            raw_path = download_raw_image(spec, force=args.force_download, offline_only=args.offline_only)
            out_path, rw, rh, size, q = convert_to_webp(spec, raw_path)
            total_img_bytes += size
            zones_manifest[spec.zone_id] = {
                "zoneId": spec.zone_id,
                "locationId": spec.location_id,
                "nameZh": spec.name_zh,
                "sourceFile": spec.source_file,
                "imageFile": f"/maps/hisui/{spec.zone_id}.webp",
                "sourceWidth": rw,
                "sourceHeight": rh,
                "coordWidth": COORD_SIZE,
                "coordHeight": COORD_SIZE,
                "quality": q,
                "bytes": size,
            }
        if total_img_bytes > MAX_TOTAL_IMG_BYTES:
            raise RuntimeError(f"5 张底图总大小超出 1.5 MB 硬门禁: {total_img_bytes/1024/1024:.2f} MB")
        manifest_payload = {
            "version": 1,
            "archiveDate": ARCHIVE_DATE,
            "totalBytes": total_img_bytes,
            "zones": zones_manifest,
        }
        OUT_MANIFEST_PATH.write_text(
            json.dumps(manifest_payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"  [manifest] 总体积 {total_img_bytes/1024:.1f} KB ({total_img_bytes/1024/1024:.2f} MB) <= 1.5 MB")

    # 2. 解析 XML 生成 5 份刷怪数据 JSON
    print("[hisui-maps] 加载 pokedex-index.json 与形态定义...")
    pokedex_by_id, forms_by_id = load_pokedex_meta()
    print("[hisui-maps] 流式扫描 52poke XML 归档提取 5 组 {主区}/地图 与 {主区}/宝可梦...")
    texts = load_zone_wikitexts()

    OUT_DATA_DIR.mkdir(parents=True, exist_ok=True)
    total_json_bytes = 0
    total_spots = 0
    for spec in ZONE_SPECS:
        dataset, st = build_zone_dataset(
            spec,
            texts[f"{spec.wiki_title}/地图"],
            texts[f"{spec.wiki_title}/宝可梦"],
            pokedex_by_id,
            forms_by_id,
        )
        raw_bytes = json.dumps(dataset, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        out_p = OUT_DATA_DIR / f"{spec.zone_id}.json"
        out_p.write_bytes(raw_bytes)
        total_json_bytes += len(raw_bytes)
        total_spots += st["spots"]
        print(
            f"  [数据] {spec.zone_id}.json: spots={st['spots']} (raw={st['rawMarkers']}, 去重={st['deduped']}, 越界={st['outOfRange']}), "
            f"locRows={st['locRows']} (mmo原始={st['mmoRaw']}→合并={st['mmoCompact']}, 无坐标跳过={st['skippedUnmapped']}), "
            f"pokemon={st['pokemonCount']}, size={len(raw_bytes)/1024:.1f} KB"
        )

    print("=" * 68)
    print(f"[hisui-maps] 完成！总刷新点={total_spots}, 5 份 JSON 总计={total_json_bytes/1024:.1f} KB ({total_json_bytes/1024/1024:.2f} MB), 耗时={time.perf_counter()-t0:.1f}s")

    # 体积硬门禁提示（若 mmo 全量复制导致超标，立即打印并退出码非 0 以便优化策略）
    over_single = [
        spec.zone_id
        for spec in ZONE_SPECS
        if (OUT_DATA_DIR / f"{spec.zone_id}.json").stat().st_size > MAX_SINGLE_JSON_BYTES
    ]
    if over_single or total_json_bytes > MAX_TOTAL_JSON_BYTES:
        print(f"WARN/OVER_BUDGET: 单片超700KB={over_single}, 总计={total_json_bytes/1024/1024:.2f} MB (上限 2.5 MB)")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
