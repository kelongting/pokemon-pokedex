#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建宝可梦地区底图资源与清单：public/maps/regions/* + manifest.json

数据来源与核验流程（100% 幂等）：
  1. 读取本地 52poke 离线归档 pages.db（namespace=6）核验全部 21 张底图 File: 存在性并追踪重定向。
  2. 解析 52poke-2026.09.27.xml.gz 中 9 个地区地图模板（关都/七之岛/城都/丰缘/神奥/合众/卡洛斯/阿罗拉/伽勒尔）
     的目标分支 <imagemap> 坐标（rect / circle / poly），确保与所选底图文件名一一对应。
  3. 按 MediaWiki MD5 规则下载原图并缓存至 .cache/region_maps_raw/（带 Referer 与标准浏览器 UA）。
  4. 解析 PNG 图头 IHDR 读取原图精确宽高作为 coordWidth / coordHeight（并用 sips 双重核验），
     逐画布核对 <imagemap> 坐标极值是否落在原图边界内；若越界 > 5% 或文件缺失/下载失败立即中止。
  5. 按 renderMode 与尺寸策略输出至 public/maps/regions/：
     - 像素底图（pixelated）：原图无损保留为 PNG（绝不缩放）。
     - 平滑中小图（smooth）：优先 cwebp -lossless 无损转为 WebP。
     - 平滑大图（smooth）：等比降采样后用 cwebp -q 85 输出 WebP，coordWidth/coordHeight 仍保留原图尺寸。
  6. 强制体积门禁：单图 <= 600 KB，目录全部文件总大小 <= 4.5 MB。

依赖：Python 3 标准库、/opt/homebrew/bin/cwebp、/usr/bin/sips。
用法：
  python3 scripts/build_region_maps.py
  python3 scripts/build_region_maps.py --force-download
  python3 scripts/build_region_maps.py --verify-only
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import json
import os
import re
import shutil
import sqlite3
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "maps" / "regions"
MANIFEST_PATH = OUT_DIR / "manifest.json"
CACHE_DIR = ROOT_DIR / ".cache" / "region_maps_raw"

WIKI_DATA_DIR = Path(
    os.environ.get(
        "POKE_WIKI_DATA_DIR",
        "/Users/mac/Documents/my github/52poke-wiki/data",
    )
)
PAGES_DB_PATH = WIKI_DATA_DIR / "pages.db"
XML_GZ_PATH = WIKI_DATA_DIR / "52poke-2026.09.27.xml.gz"
ARCHIVE_DATE = "2026-09-27"

CWEBP_BIN = Path("/opt/homebrew/bin/cwebp")
SIPS_BIN = Path("/usr/bin/sips")

MAX_SINGLE_BYTES = 600 * 1024
MAX_TOTAL_BYTES = int(4.5 * 1024 * 1024)
MAX_OVERFLOW_RATIO = 0.05

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


@dataclass(frozen=True)
class CanvasSpec:
    id: str
    region_id: str
    label_zh: str
    source_file: str
    out_file: str
    render_mode: str  # "pixelated" | "smooth"
    strategy: str  # "copy_png" | "lossless_webp" | "resize_webp" | "lossy_webp"
    target_max_dim: int | None = None
    target_size: tuple[int, int] | None = None
    quality: int = 85
    parent_canvas_id: str | None = None
    template_name: str | None = None
    template_branch: str | None = None
    crop_rect: tuple[int, int, int, int] | None = None  # (crop_x, crop_y, crop_w, crop_h)


CANVAS_SPECS: list[CanvasSpec] = [
    CanvasSpec(
        id="kanto",
        region_id="kanto",
        label_zh="关都地区",
        source_file="关都 LGPE Map.jpg",
        out_file="kanto.webp",
        render_mode="smooth",
        strategy="lossy_webp",
        quality=88,
        template_name="Template:关都地图",
        template_branch="lgpe",
        crop_rect=(44, 20, 1106, 992),
    ),
    CanvasSpec(
        id="kanto-hgss",
        region_id="kanto",
        label_zh="关都·城都边界（HGSS）",
        source_file="关都 HGSS Map.png",
        out_file="kanto-hgss.png",
        render_mode="pixelated",
        strategy="copy_png",
        parent_canvas_id="kanto",
        template_name="Template:关都地图",
        template_branch="hgss",
    ),
    CanvasSpec(
        id="sevii-123",
        region_id="sevii",
        label_zh="七之岛（1-3岛）",
        source_file="七之岛 第一岛 第二岛 第三岛 FRLG Map.png",
        out_file="sevii-123.png",
        render_mode="pixelated",
        strategy="copy_png",
        template_name="Template:七之岛地图",
        template_branch="123",
    ),
    CanvasSpec(
        id="sevii-45",
        region_id="sevii",
        label_zh="七之岛（4-5岛）",
        source_file="七之岛 第四岛 第五岛 FRLG Map.png",
        out_file="sevii-45.png",
        render_mode="pixelated",
        strategy="copy_png",
        template_name="Template:七之岛地图",
        template_branch="45",
    ),
    CanvasSpec(
        id="sevii-67",
        region_id="sevii",
        label_zh="七之岛（6-7岛）",
        source_file="七之岛 第六岛 第七岛 FRLG Map.png",
        out_file="sevii-67.png",
        render_mode="pixelated",
        strategy="copy_png",
        template_name="Template:七之岛地图",
        template_branch="67",
    ),
    CanvasSpec(
        id="johto",
        region_id="johto",
        label_zh="城都地区",
        source_file="城都 HGSS Map.png",
        out_file="johto.png",
        render_mode="pixelated",
        strategy="copy_png",
        template_name="Template:城都地图",
        template_branch="hgss",
    ),
    CanvasSpec(
        id="hoenn",
        region_id="hoenn",
        label_zh="丰缘地区",
        source_file="丰缘 ORAS Map.png",
        out_file="hoenn.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        template_name="Template:丰缘地图",
        template_branch="oras",
    ),
    CanvasSpec(
        id="sinnoh",
        region_id="sinnoh",
        label_zh="神奥地区",
        source_file="神奥 BDSP Map.png",
        out_file="sinnoh.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        template_name="Template:神奥地图",
        template_branch="bdsp",
    ),
    CanvasSpec(
        id="unova",
        region_id="unova",
        label_zh="合众地区",
        source_file="合众 B2W2 Map.png",
        out_file="unova.png",
        render_mode="pixelated",
        strategy="copy_png",
        template_name="Template:合众地图",
        template_branch="b2w2",
    ),
    CanvasSpec(
        id="kalos",
        region_id="kalos",
        label_zh="卡洛斯地区",
        source_file="卡洛斯 XY Map.png",
        out_file="kalos.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        template_name="Template:卡洛斯地图",
        template_branch="xy",
    ),
    CanvasSpec(
        id="alola",
        region_id="alola",
        label_zh="阿罗拉地区",
        source_file="阿羅拉 SM Map.png",
        out_file="alola.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        template_name="Template:阿罗拉地图",
        template_branch="overview",
    ),
    CanvasSpec(
        id="alola-melemele",
        region_id="alola",
        label_zh="美乐美乐岛",
        source_file="美樂美樂島 Map 2.png",
        out_file="alola-melemele.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        parent_canvas_id="alola",
        template_name="Template:阿罗拉地图",
        template_branch="melemele",
    ),
    CanvasSpec(
        id="alola-akala",
        region_id="alola",
        label_zh="阿卡拉岛",
        source_file="阿卡拉岛 Map 2.png",
        out_file="alola-akala.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        parent_canvas_id="alola",
        template_name="Template:阿罗拉地图",
        template_branch="akala",
    ),
    CanvasSpec(
        id="alola-ulaula",
        region_id="alola",
        label_zh="乌拉乌拉岛",
        source_file="烏拉烏拉島 Map.png",
        out_file="alola-ulaula.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        parent_canvas_id="alola",
        template_name="Template:阿罗拉地图",
        template_branch="ulaula",
    ),
    CanvasSpec(
        id="alola-poni",
        region_id="alola",
        label_zh="波尼岛",
        source_file="波尼島 Map.png",
        out_file="alola-poni.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        parent_canvas_id="alola",
        template_name="Template:阿罗拉地图",
        template_branch="poni",
    ),
    CanvasSpec(
        id="alola-aether",
        region_id="alola",
        label_zh="以太乐园",
        source_file="以太乐园 Map 2.png",
        out_file="alola-aether.webp",
        render_mode="smooth",
        strategy="lossless_webp",
        parent_canvas_id="alola",
        template_name="Template:阿罗拉地图",
        template_branch="aether",
    ),
    CanvasSpec(
        id="galar",
        region_id="galar",
        label_zh="伽勒尔地区",
        source_file="伽勒尔 SW Map.png",
        out_file="galar.webp",
        render_mode="smooth",
        strategy="resize_webp",
        target_max_dim=2048,
        quality=85,
        template_name="Template:伽勒尔地图",
        template_branch="sw",
    ),
    CanvasSpec(
        id="hisui",
        region_id="hisui",
        label_zh="洗翠地区",
        source_file="洗翠地区 LA Map.png",
        out_file="hisui.webp",
        render_mode="smooth",
        strategy="lossy_webp",
        quality=85,
    ),
    CanvasSpec(
        id="paldea",
        region_id="paldea",
        label_zh="帕底亚地区",
        source_file="帕底亚 SV Map.png",
        out_file="paldea.webp",
        render_mode="smooth",
        strategy="resize_webp",
        target_max_dim=1600,
        quality=85,
    ),
    CanvasSpec(
        id="kitakami",
        region_id="kitakami",
        label_zh="北上乡",
        source_file="北上乡 SV Map.png",
        out_file="kitakami.webp",
        render_mode="smooth",
        strategy="resize_webp",
        target_max_dim=1600,
        quality=85,
    ),
    CanvasSpec(
        id="blueberry",
        region_id="blueberry",
        label_zh="蓝莓学园",
        source_file="蓝莓学园 SV Map.png",
        out_file="blueberry.webp",
        render_mode="smooth",
        strategy="resize_webp",
        target_max_dim=1600,
        quality=85,
    ),
    CanvasSpec(
        id="lumiose-za",
        region_id="lumiose-za",
        label_zh="密阿雷市",
        source_file="密阿雷市 昼 ZA Map.png",
        out_file="lumiose-za.webp",
        render_mode="smooth",
        strategy="resize_webp",
        target_max_dim=1600,
        quality=85,
    ),
]


def wiki_raw_url(filename: str) -> str:
    fn = filename.strip().replace(" ", "_")
    if fn.startswith("File:"):
        fn = fn[5:]
    md5 = hashlib.md5(fn.encode("utf-8")).hexdigest()
    qfn = quote(fn, safe="().-_~")
    return f"https://media.52poke.com/wiki/{md5[0]}/{md5[:2]}/{qfn}"


def detect_magic(data: bytes) -> str | None:
    if len(data) < 12:
        return None
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:3] == b"\xff\xd8\xff":
        return "jpg"
    return None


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
            w = (bits & 0x3FFF) + 1
            h = ((bits >> 14) & 0x3FFF) + 1
            return w, h
        if chunk_type == b"VP8 " and len(payload) >= 10:
            if payload[3:6] == b"\x9d\x01\x2a":
                w = struct.unpack("<H", payload[6:8])[0] & 0x3FFF
                h = struct.unpack("<H", payload[8:10])[0] & 0x3FFF
                return w, h
        pos += 8 + chunk_size + (chunk_size & 1)
    raise ValueError(f"无法解析 WebP 尺寸: {path}")


def read_jpeg_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        raise ValueError(f"非有效 JPEG 文件头: {path}")
    pos = 2
    while pos + 4 <= len(data):
        if data[pos] != 0xFF:
            raise ValueError(f"JPEG 标记异常: {path} @ {pos}")
        marker = data[pos + 1]
        if marker in (0xD8, 0xD9) or (0xD0 <= marker <= 0xD7) or marker == 0x01:
            pos += 2
            continue
        if marker == 0xDA:
            break
        seg_len = struct.unpack(">H", data[pos + 2 : pos + 4])[0]
        if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            h, w = struct.unpack(">HH", data[pos + 5 : pos + 9])
            return int(w), int(h)
        pos += 2 + seg_len
    raise ValueError(f"无法解析 JPEG 尺寸: {path}")


def read_image_size(path: Path) -> tuple[int, int]:
    magic = detect_magic(path.read_bytes()[:16])
    if magic == "png":
        return read_png_size(path)
    if magic == "jpg":
        return read_jpeg_size(path)
    if magic == "webp":
        return read_webp_size(path)
    raise ValueError(f"不支持读取尺寸的图片格式: {magic} ({path})")


def read_sips_size(path: Path) -> tuple[int, int] | None:
    if not SIPS_BIN.exists():
        return None
    res = subprocess.run(
        [str(SIPS_BIN), "-g", "pixelWidth", "-g", "pixelHeight", str(path)],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        return None
    mw = re.search(r"pixelWidth:\s*(\d+)", res.stdout)
    mh = re.search(r"pixelHeight:\s*(\d+)", res.stdout)
    if mw and mh:
        return int(mw.group(1)), int(mh.group(1))
    return None


def verify_file_in_pages_db(db_path: Path, filenames: list[str]) -> dict[str, str]:
    """核验 File: 文件名在本地 pages.db 中存在并追踪重定向。"""
    if not db_path.exists():
        raise FileNotFoundError(f"未找到本地 52poke pages.db: {db_path}")

    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        resolved: dict[str, str] = {}
        missing: list[str] = []
        for fn in filenames:
            cur = f"File:{fn}"
            seen: set[str] = set()
            ok = False
            while cur not in seen:
                seen.add(cur)
                row = conn.execute(
                    "SELECT title, redirect_title FROM pages WHERE namespace=6 AND title=?",
                    (cur,),
                ).fetchone()
                if not row:
                    # 尝试下划线与空格互换
                    alt = cur.replace(" ", "_") if " " in cur else cur.replace("_", " ")
                    row = conn.execute(
                        "SELECT title, redirect_title FROM pages WHERE namespace=6 AND title=?",
                        (alt,),
                    ).fetchone()
                if not row:
                    break
                title, redir = row
                if redir and redir.startswith("File:"):
                    cur = redir
                    continue
                resolved[fn] = title[5:]
                ok = True
                break
            if not ok:
                missing.append(fn)
    finally:
        conn.close()

    if missing:
        raise RuntimeError(f"以下底图在 pages.db (namespace=6) 中不存在: {missing}")
    return resolved


def load_template_texts(xml_gz_path: Path, template_names: set[str]) -> dict[str, str]:
    if not xml_gz_path.exists():
        raise FileNotFoundError(f"未找到本地 52poke XML 归档: {xml_gz_path}")
    found: dict[str, str] = {}
    in_page = False
    cur_title = ""
    buf: list[str] = []
    with gzip.open(xml_gz_path, "rt", encoding="utf-8", errors="ignore") as f:
        for line in f:
            if "<title>" in line:
                m = re.search(r"<title>(.*?)</title>", line)
                if m and m.group(1) in template_names:
                    cur_title = m.group(1)
                    in_page = True
                    buf = []
            elif in_page:
                buf.append(line)
                if "</page>" in line:
                    raw = "".join(buf)
                    tm = re.search(r"<text[^>]*>(.*?)</text>", raw, re.S)
                    found[cur_title] = html.unescape(tm.group(1)) if tm else ""
                    in_page = False
                    if len(found) == len(template_names):
                        break
    missing = sorted(template_names - set(found.keys()))
    if missing:
        raise RuntimeError(f"XML 归档中未找到以下地图模板: {missing}")
    return found


def extract_branch_wikitext(template_name: str, branch: str, text: str) -> str:
    """精确切片到目标地图模板分支，避免混入其他世代/版本坐标。"""
    if template_name == "Template:关都地图" and branch == "hgss":
        marker = "File:关都 HGSS Map.png"
        idx = text.find(marker)
        if idx < 0:
            raise ValueError(f"{template_name} 未找到 {marker}")
        end = text.find("desc none", idx)
        return text[idx : end if end > idx else len(text)]

    if template_name == "Template:关都地图" and branch == "lgpe":
        marker = "|LGPE|LPLE="
        idx = text.find(marker)
        if idx < 0:
            raise ValueError(f"{template_name} 未找到 {marker}")
        end = text.find("desc none", idx)
        return text[idx : end if end > idx else len(text)]

    if template_name == "Template:七之岛地图":
        markers = {
            "123": ("|第一岛|第二岛|第三岛=", "|第四岛|第五岛="),
            "45": ("|第四岛|第五岛=", "|第六岛|第七岛="),
            "67": ("|第六岛|第七岛=", "</noinclude>"),
        }
        start_m, end_m = markers[branch]
        i = text.find(start_m)
        if i < 0:
            raise ValueError(f"{template_name} 未找到分支 {branch}")
        j = text.find("desc none", i)
        if j < 0:
            j = text.find(end_m, i)
        return text[i : j if j > i else len(text)]

    if template_name == "Template:城都地图":
        end = text.find("desc none")
        return text[: end if end > 0 else len(text)]

    if template_name == "Template:丰缘地图" and branch == "oras":
        marker = "|ORAS="
        idx = text.find(marker)
        if idx < 0:
            raise ValueError(f"{template_name} 未找到 {marker}")
        end = text.find("desc none", idx)
        return text[idx : end if end > idx else len(text)]

    if template_name == "Template:神奥地图" and branch == "bdsp":
        marker = "<!--第八世代开始"
        idx = text.find(marker)
        if idx < 0:
            raise ValueError(f"{template_name} 未找到 {marker}")
        end = text.find("desc none", idx)
        return text[idx : end if end > idx else len(text)]

    if template_name == "Template:合众地图" and branch == "b2w2":
        marker = "|B2W2="
        idx = text.find(marker)
        if idx < 0:
            raise ValueError(f"{template_name} 未找到 {marker}")
        end = text.find("desc none", idx)
        return text[idx : end if end > idx else len(text)]

    if template_name == "Template:卡洛斯地图":
        end = text.find("desc none")
        return text[: end if end > 0 else len(text)]

    if template_name == "Template:阿罗拉地图":
        markers = {
            "overview": "|Or=",
            "melemele": "|美樂美樂島=",
            "akala": "|阿卡拉岛=",
            "ulaula": "|烏拉烏拉島=",
            "poni": "|波尼島=",
            "aether": "|以太乐园=",
        }
        start_m = markers[branch]
        idx = text.find(start_m)
        if idx < 0:
            raise ValueError(f"{template_name} 未找到分支 {start_m}")
        end = text.find("desc none", idx)
        return text[idx : end if end > idx else len(text)]

    if template_name == "Template:伽勒尔地图":
        end = text.find("desc none")
        return text[: end if end > 0 else len(text)]

    raise ValueError(f"未支持的模板分支: {template_name} / {branch}")


def parse_imagemap_bounds(branch_text: str) -> dict[str, Any]:
    """解析 imagemap 中 rect/circle/poly 全部坐标并统计极值。"""
    shape_count = 0
    min_x: int | None = None
    max_x: int | None = None
    min_y: int | None = None
    max_y: int | None = None
    samples_out: list[str] = []

    def update(x: int, y: int) -> None:
        nonlocal min_x, max_x, min_y, max_y
        min_x = x if min_x is None else min(min_x, x)
        max_x = x if max_x is None else max(max_x, x)
        min_y = y if min_y is None else min(min_y, y)
        max_y = y if max_y is None else max(max_y, y)

    for raw_ln in branch_text.splitlines():
        ln = raw_ln.strip()
        # 去掉 {{!}} 或 {{#switch:...}} 前缀干扰
        m_shape = re.search(r"\b(rect|circle|poly)\s+([0-9\s]+)(?=\[\[|\{\{)", ln)
        if not m_shape:
            continue
        kind = m_shape.group(1)
        nums = [int(n) for n in m_shape.group(2).split()]
        if kind == "rect" and len(nums) >= 4:
            x1, y1, x2, y2 = nums[:4]
            update(min(x1, x2), min(y1, y2))
            update(max(x1, x2), max(y1, y2))
            shape_count += 1
        elif kind == "circle" and len(nums) >= 3:
            cx, cy, r = nums[:3]
            update(cx - r, cy - r)
            update(cx + r, cy + r)
            shape_count += 1
        elif kind == "poly" and len(nums) >= 4:
            for i in range(0, len(nums) - 1, 2):
                update(nums[i], nums[i + 1])
            shape_count += 1
        else:
            samples_out.append(ln[:80])

    if shape_count == 0 or min_x is None or max_x is None or min_y is None or max_y is None:
        raise RuntimeError(f"未在模板分支中解析到任何 imagemap 形状（异常行={samples_out[:3]}）")

    return {
        "shapeCount": shape_count,
        "minX": min_x,
        "maxX": max_x,
        "minY": min_y,
        "maxY": max_y,
    }


def download_raw_image(filename: str, dest: Path, force: bool = False) -> Path:
    allowed_magics = {"jpg", "jpeg"} if dest.suffix.lower() in (".jpg", ".jpeg") else {"png"}
    if dest.exists() and not force:
        magic = detect_magic(dest.read_bytes()[:16])
        if magic in allowed_magics:
            return dest

    url = wiki_raw_url(filename)
    headers = {
        "User-Agent": USER_AGENT,
        "Referer": "https://wiki.52poke.com/",
        "Accept": "image/jpeg,image/png,image/*;q=0.8",
    }
    dest.parent.mkdir(parents=True, exist_ok=True)
    last_err = ""
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=30) as resp:
                status = getattr(resp, "status", 200)
                if status != 200:
                    raise RuntimeError(f"HTTP {status}")
                data = resp.read()
            magic = detect_magic(data[:16])
            if magic not in allowed_magics:
                raise RuntimeError(f"返回内容格式不符（magic={magic}, expect={allowed_magics}, size={len(data)}B）")
            tmp = dest.with_suffix(dest.suffix + ".tmp")
            tmp.write_bytes(data)
            tmp.replace(dest)
            return dest
        except urllib.error.HTTPError as e:
            last_err = f"HTTP {e.code} for {url}"
            if e.code == 404:
                break
            time.sleep(0.8 * (attempt + 1))
        except Exception as e:
            last_err = f"{e} for {url}"
            time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"下载底图失败：{filename} -> {last_err}")


def compute_scaled_size(w: int, h: int, max_dim: int) -> tuple[int, int]:
    """按原图严格等比缩放至最长边不超过 max_dim，不放大。"""
    if max(w, h) <= max_dim:
        return w, h
    if w >= h:
        tw = max_dim
        th = max(1, round(h * max_dim / w))
    else:
        th = max_dim
        tw = max(1, round(w * max_dim / h))
    return tw, th


def run_cwebp(args: list[str]) -> None:
    res = subprocess.run([str(CWEBP_BIN), *args], capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"cwebp 执行失败: {' '.join(args)}\n{res.stderr.strip()}")


def convert_canvas_image(spec: CanvasSpec, raw_path: Path, out_path: Path, orig_w: int, orig_h: int) -> tuple[int, int, int, str]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f".{out_path.name}.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    crop_args: list[str] = []
    if spec.crop_rect:
        cx, cy, cw, ch = spec.crop_rect
        crop_args = ["-crop", str(cx), str(cy), str(cw), str(ch)]

    note = ""
    if spec.strategy == "copy_png":
        shutil.copy2(raw_path, tmp_path)
        tmp_path.replace(out_path)
        pw, ph = read_png_size(out_path)
        note = "无损PNG直拷"
    elif spec.strategy == "lossless_webp":
        run_cwebp(["-quiet", *crop_args, "-lossless", "-z", "9", str(raw_path), "-o", str(tmp_path)])
        size = tmp_path.stat().st_size
        if size > MAX_SINGLE_BYTES:
            # 超限则退回高质量有损 WebP，但保持原分辨率
            for q in (90, 85, 80, 75):
                run_cwebp(["-quiet", *crop_args, "-q", str(q), "-m", "6", str(raw_path), "-o", str(tmp_path)])
                if tmp_path.stat().st_size <= MAX_SINGLE_BYTES:
                    note = f"原分辨率WebP(q={q})"
                    break
            else:
                raise RuntimeError(f"{spec.id} 即使降质至 q=75 仍超过 {MAX_SINGLE_BYTES}B")
        else:
            note = "无损WebP"
        tmp_path.replace(out_path)
        pw, ph = read_webp_size(out_path)
    elif spec.strategy == "lossy_webp":
        chosen_q = spec.quality
        for q in (spec.quality, 80, 75, 70):
            run_cwebp(["-quiet", *crop_args, "-q", str(q), "-m", "6", str(raw_path), "-o", str(tmp_path)])
            chosen_q = q
            if tmp_path.stat().st_size <= MAX_SINGLE_BYTES:
                break
        if tmp_path.stat().st_size > MAX_SINGLE_BYTES:
            raise RuntimeError(f"{spec.id} 体积超限: {tmp_path.stat().st_size}B > {MAX_SINGLE_BYTES}B")
        tmp_path.replace(out_path)
        pw, ph = read_webp_size(out_path)
        note = f"裁切WebP({pw}×{ph}, q={chosen_q})" if spec.crop_rect else f"原分辨率WebP(q={chosen_q})"
    elif spec.strategy == "resize_webp":
        if spec.target_size:
            tw, th = spec.target_size
        elif spec.target_max_dim:
            tw, th = compute_scaled_size(orig_w, orig_h, spec.target_max_dim)
        else:
            tw, th = orig_w, orig_h
        chosen_q = spec.quality
        for q in (spec.quality, 80, 75, 70):
            run_cwebp(
                [
                    "-quiet",
                    *crop_args,
                    "-resize",
                    str(tw),
                    str(th),
                    "-q",
                    str(q),
                    "-m",
                    "6",
                    str(raw_path),
                    "-o",
                    str(tmp_path),
                ]
            )
            chosen_q = q
            if tmp_path.stat().st_size <= MAX_SINGLE_BYTES:
                break
        if tmp_path.stat().st_size > MAX_SINGLE_BYTES:
            raise RuntimeError(f"{spec.id} 降采样后体积仍超限: {tmp_path.stat().st_size}B > {MAX_SINGLE_BYTES}B")
        tmp_path.replace(out_path)
        pw, ph = read_webp_size(out_path)
        note = f"等比缩放WebP({tw}×{th}, q={chosen_q})"
    else:
        raise ValueError(f"未知转换策略: {spec.strategy}")

    sips_sz = read_sips_size(out_path)
    if sips_sz and sips_sz != (pw, ph):
        raise RuntimeError(f"{spec.id} 输出图头与 sips 尺寸不一致: header={(pw, ph)}, sips={sips_sz}")

    return pw, ph, out_path.stat().st_size, note


def check_bounds_against_canvas(spec: CanvasSpec, bounds: dict[str, Any], coord_w: int, coord_h: int) -> str:
    off_x, off_y = (spec.crop_rect[0], spec.crop_rect[1]) if spec.crop_rect else (0, 0)
    min_x, max_x = bounds["minX"] - off_x, bounds["maxX"] - off_x
    min_y, max_y = bounds["minY"] - off_y, bounds["maxY"] - off_y
    overflow_x = max(0, -min_x, max_x - coord_w)
    overflow_y = max(0, -min_y, max_y - coord_h)
    ratio_x = overflow_x / coord_w if coord_w else 0.0
    ratio_y = overflow_y / coord_h if coord_h else 0.0
    max_ratio = max(ratio_x, ratio_y)
    status = f"shapes={bounds['shapeCount']} x:[{min_x},{max_x}]/{coord_w} y:[{min_y},{max_y}]/{coord_h}"
    if overflow_x > 0 or overflow_y > 0:
        status += f" (越界 dx={overflow_x}px/{ratio_x*100:.2f}%, dy={overflow_y}px/{ratio_y*100:.2f}%)"
    if max_ratio > MAX_OVERFLOW_RATIO:
        raise RuntimeError(
            f"画布 {spec.id} ({spec.source_file}) imagemap 坐标越界超过 5%：{status}"
        )
    return status


def verify_existing_manifest() -> int:
    if not MANIFEST_PATH.exists():
        print(f"缺失 manifest.json: {MANIFEST_PATH}", file=sys.stderr)
        return 1
    data = json.loads(MANIFEST_PATH.read_text("utf-8"))
    canvases = data.get("canvases") or {}
    expected_ids = [s.id for s in CANVAS_SPECS]
    missing = [cid for cid in expected_ids if cid not in canvases]
    if missing:
        print(f"manifest 缺失画布: {missing}", file=sys.stderr)
        return 1
    total_bytes = 0
    for f in sorted(OUT_DIR.iterdir()):
        if f.is_file():
            sz = f.stat().st_size
            total_bytes += sz
            if f.name != "manifest.json" and sz > MAX_SINGLE_BYTES:
                print(f"单图超限: {f.name} = {sz}B > {MAX_SINGLE_BYTES}B", file=sys.stderr)
                return 1
    if total_bytes > MAX_TOTAL_BYTES:
        print(f"目录总大小超限: {total_bytes}B > {MAX_TOTAL_BYTES}B", file=sys.stderr)
        return 1
    print(f"校验通过：{len(canvases)} 张画布，总体积 {total_bytes / 1024 / 1024:.2f} MB ({total_bytes} B)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="构建宝可梦地区底图资源与 manifest.json")
    parser.add_argument("--force-download", action="store_true", help="忽略本地原图缓存强制重新下载")
    parser.add_argument("--verify-only", action="store_true", help="仅校验已有输出产物与体积门禁")
    args = parser.parse_args()

    if args.verify_only:
        return verify_existing_manifest()

    if not CWEBP_BIN.exists():
        raise FileNotFoundError(f"未找到 cwebp: {CWEBP_BIN}")

    # 1. 核验全部 File: 在 pages.db 中存在性
    source_files = [s.source_file for s in CANVAS_SPECS]
    resolved_files = verify_file_in_pages_db(PAGES_DB_PATH, source_files)
    print(f"[1/5] pages.db 核验通过：{len(resolved_files)}/{len(source_files)} 个底图文件存在")

    # 2. 解析 9 个地区地图模板的 imagemap 坐标极值
    template_names = {s.template_name for s in CANVAS_SPECS if s.template_name}
    templates = load_template_texts(XML_GZ_PATH, template_names)
    template_bounds: dict[str, dict[str, Any]] = {}
    for s in CANVAS_SPECS:
        if s.template_name and s.template_branch:
            branch_txt = extract_branch_wikitext(s.template_name, s.template_branch, templates[s.template_name])
            template_bounds[s.id] = parse_imagemap_bounds(branch_txt)
    print(f"[2/5] XML 模板解析通过：共核准 {len(template_names)} 套模板 / {len(template_bounds)} 张画布坐标极值")

    # 3. 逐画布下载原图、校验边界、转换输出
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    expected_out_names = {s.out_file for s in CANVAS_SPECS} | {"manifest.json"}
    for stale in OUT_DIR.iterdir():
        if stale.is_file() and stale.name not in expected_out_names:
            stale.unlink()

    canvases: dict[str, dict[str, Any]] = {}
    print("[3/5] 下载原图、核对坐标边界并转码输出：")
    for s in CANVAS_SPECS:
        real_fn = resolved_files[s.source_file]
        if real_fn != s.source_file:
            print(f"  [重定向] {s.id}: {s.source_file} -> {real_fn}")
        raw_ext = ".jpg" if real_fn.lower().endswith((".jpg", ".jpeg")) else ".png"
        raw_path = CACHE_DIR / f"{s.id}{raw_ext}"
        download_raw_image(real_fn, raw_path, force=args.force_download)

        orig_w, orig_h = read_image_size(raw_path)
        sips_orig = read_sips_size(raw_path)
        if sips_orig and sips_orig != (orig_w, orig_h):
            raise RuntimeError(f"{s.id} 原图图头与 sips 尺寸不一致: {(orig_w, orig_h)} vs {sips_orig}")

        coord_w, coord_h = (s.crop_rect[2], s.crop_rect[3]) if s.crop_rect else (orig_w, orig_h)
        if s.id in template_bounds:
            bounds_info = check_bounds_against_canvas(s, template_bounds[s.id], coord_w, coord_h)
        else:
            bounds_info = "无模板 imagemap（直接全图坐标）"

        out_path = OUT_DIR / s.out_file
        pw, ph, out_bytes, note = convert_canvas_image(s, raw_path, out_path, coord_w, coord_h)

        entry: dict[str, Any] = {
            "id": s.id,
            "regionId": s.region_id,
            "labelZh": s.label_zh,
            "file": f"/maps/regions/{s.out_file}",
            "sourceFile": real_fn,
            "coordWidth": coord_w,
            "coordHeight": coord_h,
            "pixelWidth": pw,
            "pixelHeight": ph,
            "renderMode": s.render_mode,
            "bytes": out_bytes,
        }
        if s.crop_rect:
            entry["cropOrigin"] = [s.crop_rect[0], s.crop_rect[1]]
        if s.parent_canvas_id:
            entry["parentCanvasId"] = s.parent_canvas_id
        canvases[s.id] = entry

        print(
            f"  - {s.id:15s} | {real_fn} | coord={orig_w}×{orig_h} | px={pw}×{ph} | "
            f"{out_bytes / 1024:6.1f} KB ({out_bytes}B) | {note} | {bounds_info}"
        )

    # 4. 写入 manifest.json
    manifest = {
        "version": 1,
        "archiveDate": ARCHIVE_DATE,
        "canvases": canvases,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"[4/5] 已写入 {MANIFEST_PATH}")

    # 5. 强制体积门禁
    total_bytes = sum(f.stat().st_size for f in OUT_DIR.iterdir() if f.is_file())
    max_img_name = ""
    max_img_bytes = 0
    for cid, entry in canvases.items():
        if entry["bytes"] > max_img_bytes:
            max_img_bytes = entry["bytes"]
            max_img_name = cid

    print(
        f"[5/5] 门禁汇总：画布 {len(canvases)} 张，"
        f"最大单图 {max_img_name}={max_img_bytes / 1024:.1f} KB（上限 600.0 KB），"
        f"目录总大小 {total_bytes / 1024 / 1024:.2f} MB（{total_bytes} B，上限 4.50 MB）"
    )
    if max_img_bytes > MAX_SINGLE_BYTES:
        raise RuntimeError(f"单图超限: {max_img_name} = {max_img_bytes}B")
    if total_bytes > MAX_TOTAL_BYTES:
        raise RuntimeError(f"目录总大小超限: {total_bytes}B > {MAX_TOTAL_BYTES}B")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
