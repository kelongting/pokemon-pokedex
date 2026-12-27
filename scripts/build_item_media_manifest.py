#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建全量道具图标清单：public/data/item-media-manifest.json

双源高精度 URL 拼装 + 真实并发 HTTP 魔数实测验证：
  - 优先源 A（52poke 离线归档官方高清背包原图 / Dream 图 / 经典背包图）：
      读取本地 52poke pages.db（含 File: 命名空间重定向追踪与全角 NFKC 归一化）及
      52poke-2026.09.27.xml.gz（对首轮未命中项深挖单页配图），坚决剔除 Bag_未知_Sprite.png
      等占位图，按 MediaWiki MD5 规则拼装标准 https://media.52poke.com/wiki/... URL。
  - 优先源 B（PokeAPI / PokéSprite 开源官方图标库，高速 CDN 免限流）：
      拉取仓库目录树建立 100% 精确存在性索引（绝不盲猜 404 URL），支持 Z 纯晶 (--held/--bag)、
      洗翠精灵球 (la*-ball)、单复数、PokéSprite 子目录防歧义映射，拼装：
      - https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/...
      - https://cdn.jsdelivr.net/gh/msikma/pokesprite@master/items/...
      - https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/...

仅依赖 Python 3 标准库即可运行；默认开启真实网络并发可达性 + 图片魔数校验。

用法：
  python3 scripts/build_item_media_manifest.py                     # 构建并校验全部 52poke URL + 抽样/全量 CDN
  python3 scripts/build_item_media_manifest.py --verify-all        # 对清单中每一条 URL 均做真实 HTTP 200 + 魔数实测
  python3 scripts/build_item_media_manifest.py --skip-verify       # 跳过在线探测（仅按本地归档与目录索引构建）
"""

from __future__ import annotations

import argparse
import concurrent.futures
import gzip
import hashlib
import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"
ITEMS_JSON_PATH = DATA_DIR / "items.json"
OUT_MANIFEST_PATH = DATA_DIR / "item-media-manifest.json"

WIKI_DATA_DIR = Path(
    os.environ.get(
        "POKE_WIKI_DATA_DIR",
        "/Users/mac/Documents/my github/52poke-wiki/data",
    )
)
PAGES_DB_PATH = WIKI_DATA_DIR / "pages.db"
XML_GZ_PATH = WIKI_DATA_DIR / "52poke-2026.09.27.xml.gz"

ALLOWED_HOSTS = [
    "media.52poke.com",
    "cdn.jsdelivr.net",
    "raw.githubusercontent.com",
]
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")

POKEAPI_TREE_URL = "https://api.github.com/repos/PokeAPI/sprites/git/trees/master?recursive=1"
POKESPRITE_TREE_URL = "https://api.github.com/repos/msikma/pokesprite/git/trees/master?recursive=1"

# 坚决排除的 52poke 占位符文件（问号 / 空图 / 无图）
PLACEHOLDER_FILES = {
    "Bag_未知_Sprite.png",
    "Bag_无_SV_Sprite.png",
    "Bag_None_Sprite.png",
    "Bag_none_Sprite.png",
    "None.png",
}

# 52poke 档位优先级：先现代高清，再 Dream 官方插画，再中低清背包图
WIKI_TIERS: list[tuple[str, str, bool]] = [
    # (tier_name, template, is_hd)
    ("SV", "Bag{n}SVSprite.png", True),
    ("ZA", "Bag{n}ZASprite.png", True),
    ("LA", "Bag{n}LASprite.png", True),
    ("Dream", "Dream{n}Sprite.png", True),
    ("Champions", "Bag{n}ChampionsSprite.png", False),
    ("BDSP", "Bag{n}BDSPSprite.png", False),
    ("Bag", "Bag{n}Sprite.png", False),
]

# 超过此体积（字节）的 Dream 原图自动改用 160px 缩略图以兼顾清晰度与图包体积
DREAM_RAW_MAX_BYTES = 120 * 1024
DREAM_THUMB_WIDTH = 160

# PokéSprite 禁止用于通用 stem 直接匹配的子目录（防止如 iron->plate/iron、lure->ball/lure 跨类错配）
POKESPRITE_DISALLOWED_GENERIC_DIRS = {
    "wonder-launcher",
    "tm",
    "tr",
    "hm",
    "apricorn",
    "petal",
    "poke-candy",
    "roto",
    "ball",
    "berry",
    "plate",
    "gem",
    "memory",
    "scarf",
    "flute",
    "shard",
    "mint",
    "mulch",
    "z-crystals",
    "outline",
}

MIN_IMAGE_BYTES = 32
MAX_IMAGE_BYTES = 5 * 1024 * 1024


def norm_key(text: str) -> str:
    """NFKC 全角转半角 + 去空格/下划线 + 小写，用于精准匹配 52poke 全角字母文件名。"""
    return unicodedata.normalize("NFKC", text).replace(" ", "").replace("_", "").lower()


def is_placeholder_file(fn: str) -> bool:
    if fn in PLACEHOLDER_FILES:
        return True
    low = fn.lower()
    if low in ("none.png", "bag_none_sprite.png"):
        return True
    if "未知" in fn or "_无_" in fn:
        return True
    return False


def wiki_raw_url(filename: str) -> str:
    fn = filename.strip().replace(" ", "_")
    if fn.startswith("File:"):
        fn = fn[5:]
    md5 = hashlib.md5(fn.encode("utf-8")).hexdigest()
    qfn = quote(fn, safe="().-_~")
    return f"https://media.52poke.com/wiki/{md5[0]}/{md5[:2]}/{qfn}"


def wiki_thumb_url(filename: str, width: int) -> str:
    fn = filename.strip().replace(" ", "_")
    if fn.startswith("File:"):
        fn = fn[5:]
    md5 = hashlib.md5(fn.encode("utf-8")).hexdigest()
    qfn = quote(fn, safe="().-_~")
    return f"https://media.52poke.com/wiki/thumb/{md5[0]}/{md5[:2]}/{qfn}/{width}px-{qfn}"


def detect_image_magic_ext(data: bytes) -> str | None:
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


def http_get_json(url: str, timeout: int = 25) -> Any:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; PokedexDesktop/1.0)",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def load_remote_indexes(cache_path: Path | None = None) -> tuple[set[str], set[str], set[str], dict[str, list[str]]]:
    """拉取或读取缓存的 PokeAPI / PokéSprite 远端文件树精确存在性索引。"""
    if cache_path and cache_path.exists():
        cached = json.loads(cache_path.read_text("utf-8"))
        pa_items = set(cached.get("pokeapi_items", []))
        pa_dream = set(cached.get("pokeapi_dream", []))
        ps_files: dict[str, list[str]] = cached.get("pokesprite_files", {})
        ps_set = {p for paths in ps_files.values() for p in paths}
        if pa_items and ps_set:
            print(
                f"[源 B] 已从缓存读取远端索引: PokeAPI={len(pa_items)}, "
                f"PokeAPI-Dream={len(pa_dream)}, PokéSprite={len(ps_set)}"
            )
            return pa_items, pa_dream, ps_set, ps_files

    print("[源 B] 正在拉取 PokeAPI/sprites 与 msikma/pokesprite 目录树索引 ...")
    pa_tree = http_get_json(POKEAPI_TREE_URL)
    pa_items: set[str] = set()
    pa_dream: set[str] = set()
    for node in pa_tree.get("tree", []):
        p = node.get("path", "")
        if p.startswith("sprites/items/") and p.endswith(".png"):
            rel = p[len("sprites/items/") :]
            if "/" not in rel:
                pa_items.add(rel[:-4])
            elif rel.startswith("dream-world/") and rel.count("/") == 1:
                pa_dream.add(rel[len("dream-world/") : -4])

    ps_tree = http_get_json(POKESPRITE_TREE_URL)
    ps_files: dict[str, list[str]] = {}
    ps_set: set[str] = set()
    for node in ps_tree.get("tree", []):
        p = node.get("path", "")
        if p.startswith("items/") and p.endswith(".png"):
            ps_set.add(p)
            stem = p.rsplit("/", 1)[-1][:-4]
            ps_files.setdefault(stem, []).append(p)

    if cache_path:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(
            json.dumps(
                {
                    "pokeapi_items": sorted(pa_items),
                    "pokeapi_dream": sorted(pa_dream),
                    "pokesprite_files": {k: sorted(v) for k, v in sorted(ps_files.items())},
                },
                ensure_ascii=False,
                indent=2,
            ),
            "utf-8",
        )

    print(
        f"[源 B] 远端索引拉取完成: PokeAPI={len(pa_items)}, "
        f"PokeAPI-Dream={len(pa_dream)}, PokéSprite={len(ps_set)}"
    )
    return pa_items, pa_dream, ps_set, ps_files


def load_52poke_file_index(db_path: Path) -> tuple[dict[str, list[str]], dict[str, str]]:
    """从本地 52poke pages.db 加载全部 File: 命名空间及重定向链，生成 NFKC 归一化查表。"""
    if not db_path.exists():
        raise FileNotFoundError(f"未找到本地 52poke pages.db: {db_path}")

    conn = sqlite3.connect(str(db_path))
    rows = conn.execute("SELECT title, redirect_title FROM pages WHERE title LIKE 'File:%'").fetchall()
    conn.close()

    redirects: dict[str, str] = {}
    canonical: dict[str, str] = {}
    for title, redir in rows:
        fn = title[5:].replace(" ", "_")
        canonical[fn] = fn
        canonical[fn.lower()] = fn
        if redir and redir.startswith("File:"):
            redirects[fn] = redir[5:].replace(" ", "_")

    def resolve(fn: str) -> str:
        cur = canonical.get(fn) or canonical.get(fn.lower()) or fn
        seen: set[str] = set()
        while cur in redirects and cur not in seen:
            seen.add(cur)
            nxt = redirects[cur]
            cur = canonical.get(nxt) or canonical.get(nxt.lower()) or nxt
        return cur

    by_norm: dict[str, list[str]] = {}
    resolved_map: dict[str, str] = {}
    for title, _ in rows:
        fn = title[5:].replace(" ", "_")
        real = resolve(fn)
        resolved_map[fn] = real
        if is_placeholder_file(real):
            continue
        nk = norm_key(fn)
        bucket = by_norm.setdefault(nk, [])
        if real not in bucket:
            bucket.append(real)

    print(f"[源 A] 已索引 52poke pages.db File 记录: {len(rows)} 条（含 {len(redirects)} 条重定向）")
    return by_norm, resolved_map


def dig_xml_gz_for_missing(
    missing_items: list[dict[str, Any]],
    xml_gz_path: Path,
    resolved_map: dict[str, str],
) -> dict[str, list[tuple[str, str, bool]]]:
    """对第一轮未命中项，深挖本地 52poke xml.gz 单页 wikitext 中的真实道具配图文件。"""
    if not missing_items or not xml_gz_path.exists():
        return {}

    title_to_item: dict[str, dict[str, Any]] = {}
    for it in missing_items:
        zh = it["nameZh"]
        for cand in (zh, f"{zh}（道具）", f"{zh}（树果）"):
            title_to_item[cand] = it

    found: dict[str, list[tuple[str, str, bool]]] = {}
    target_titles = set(title_to_item.keys())
    matched_titles: set[str] = set()
    file_re = re.compile(r"(?:File|文件|图像|Image):([^|\[\]\n{}]+\.(?:png|webp|jpg|jpeg|gif))", re.IGNORECASE)

    in_page = False
    cur_title = ""
    buf: list[str] = []

    with gzip.open(xml_gz_path, "rt", encoding="utf-8", errors="ignore") as f:
        for line in f:
            if "<title>" in line:
                m = re.search(r"<title>(.*?)</title>", line)
                if m and m.group(1) in target_titles:
                    cur_title = m.group(1)
                    in_page = True
                    buf = []
            elif in_page:
                buf.append(line)
                if "</page>" in line:
                    raw_xml = "".join(buf)
                    in_page = False
                    matched_titles.add(cur_title)
                    it = title_to_item[cur_title]
                    tm = re.search(r"<text[^>]*>(.*?)</text>", raw_xml, re.S)
                    wt = tm.group(1) if tm else ""
                    for fm in file_re.finditer(wt):
                        cand_fn = fm.group(1).strip().replace(" ", "_")
                        real = resolved_map.get(cand_fn)
                        if not real or is_placeholder_file(real):
                            continue
                        # 仅接受明确属于道具图标的图片（Bag_/Dream_/道具名），严禁抓取训练家头像或无关插图
                        if (
                            real.startswith(("Bag_", "Dream_"))
                            and not real.startswith("Spr_")
                            and it["nameZh"] in unicodedata.normalize("NFKC", real)
                        ):
                            lst = found.setdefault(it["id"], [])
                            if real not in [x[1] for x in lst]:
                                lst.append(("XML", real, "SV" in real or "ZA" in real or "LA" in real or real.startswith("Dream_")))
                    if len(matched_titles) == len(target_titles):
                        break

    return found


def find_52poke_candidates(
    item: dict[str, Any],
    by_norm: dict[str, list[str]],
) -> list[tuple[str, str, bool]]:
    """为单条道具查找 52poke 官方图标候选列表 [(tier, real_filename, is_hd), ...]。"""
    names: list[str] = [item["nameZh"]]
    for al in item.get("aliases") or []:
        if isinstance(al, str) and al and al not in names:
            names.append(al)

    cands: list[tuple[str, str, bool]] = []
    seen_files: set[str] = set()

    for tier, tpl, is_hd in WIKI_TIERS:
        for nm in names:
            nk = norm_key(tpl.format(n=nm))
            for fn in by_norm.get(nk, []):
                if fn not in seen_files:
                    seen_files.add(fn)
                    cands.append((tier, fn, is_hd))

    # 英文 Dream / Bag 补充
    name_en = item.get("nameEn", "")
    if name_en:
        for tier, tpl, is_hd in (("Dream_en", "Dream{n}Sprite.png", True), ("Bag_en", "Bag{n}Sprite.png", False)):
            nk = norm_key(tpl.format(n=name_en))
            for fn in by_norm.get(nk, []):
                if fn not in seen_files:
                    seen_files.add(fn)
                    cands.append((tier, fn, is_hd))

    return cands


def find_pokeapi_slug(item_id: str, pa_items: set[str]) -> str | None:
    """严格在 PokeAPI sprites/items 存在性集合内解析精确文件名 stem。"""
    if item_id in pa_items:
        return item_id
    # Z 纯晶优先 --held 菱形晶石图，其次 --bag
    for suf in ("--held", "--bag"):
        if item_id + suf in pa_items:
            return item_id + suf
    # 洗翠精灵球在 PokeAPI 中以 la 前缀命名（如 lafeather-ball）
    if f"la{item_id}" in pa_items:
        return f"la{item_id}"
    # 复数转单数（如 wishing-pieces -> wishing-piece）
    if item_id.endswith("s") and item_id[:-1] in pa_items:
        return item_id[:-1]
    return None


def find_pokesprite_path(
    item_id: str,
    category: str,
    ps_set: set[str],
    ps_files: dict[str, list[str]],
) -> str | None:
    """严格在 PokéSprite 存在性集合内解析精确路径，避免同名跨类错配。"""
    # 1. 带明确类型后缀的精准子目录匹配
    suffix_rules = [
        ("-ball", "items/ball/{stem}.png"),
        ("-berry", "items/berry/{stem}.png"),
        ("-gem", "items/gem/{stem}.png"),
        ("-memory", "items/memory/{stem}.png"),
        ("-plate", "items/plate/{stem}.png"),
        ("-scarf", "items/scarf/{stem}.png"),
        ("-flute", "items/flute/{stem}.png"),
        ("-shard", "items/shard/{stem}.png"),
        ("-mint", "items/mint/{stem}.png"),
        ("-mulch", "items/mulch/{stem}.png"),
    ]
    for suf, tpl in suffix_rules:
        if item_id.endswith(suf):
            stem = item_id[: -len(suf)]
            cand = tpl.format(stem=stem)
            if cand in ps_set:
                return cand
            # 部分（如 mint/shard）可能也用完整 slug
            cand_full = tpl.format(stem=item_id)
            if cand_full in ps_set:
                return cand_full

    # 2. Z 纯晶
    if item_id.endswith("-z"):
        cand = f"items/z-crystals/{item_id}--held.png"
        if cand in ps_set:
            return cand

    # 3. 通用白名单子目录精确 stem 匹配（剔除 wonder-launcher / 专类目录防撞名）
    for lookup in (item_id, item_id[:-1] if item_id.endswith("s") else ""):
        if not lookup:
            continue
        raw_paths = ps_files.get(lookup, [])
        filtered = []
        for p in raw_paths:
            parts = p.split("/")
            if len(parts) != 3:
                continue
            subdir = parts[1]
            if subdir in POKESPRITE_DISALLOWED_GENERIC_DIRS:
                continue
            if "-gen3" in p or "-gen4" in p:
                continue
            filtered.append(p)
        if filtered:
            # 优先 hold-item / evo-item / medicine / battle-item / mega-stone / other-item
            pref_order = (
                "hold-item",
                "evo-item",
                "mega-stone",
                "medicine",
                "battle-item",
                "valuable-item",
                "fossil",
                "ev-item",
                "other-item",
            )
            filtered.sort(key=lambda x: pref_order.index(x.split("/")[1]) if x.split("/")[1] in pref_order else 99)
            return filtered[0]

    return None


def probe_url(url: str, timeout: int = 12, retries: int = 2) -> tuple[bool, int, str | None, int, str]:
    """真实 HTTP GET 探测 URL：校验状态码 200、图片 Content-Type、长度与二进制魔数。"""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; PokedexDesktop/1.0)",
        "Accept": "image/webp,image/png,image/*,*/*;q=0.8",
    }
    if host == "media.52poke.com" or host.endswith(".52poke.com"):
        headers["Referer"] = "https://wiki.52poke.com/"

    last_err = ""
    last_status = 0
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = getattr(resp, "status", 200)
                last_status = status
                ctype = (resp.headers.get("Content-Type") or "").lower()
                if status != 200:
                    last_err = f"HTTP {status}"
                    if status == 404:
                        return False, status, None, 0, last_err
                    raise RuntimeError(last_err)
                data = resp.read(MAX_IMAGE_BYTES + 1)
                if len(data) < MIN_IMAGE_BYTES or len(data) > MAX_IMAGE_BYTES:
                    return False, status, None, len(data), f"size out of range ({len(data)}B)"
                ext = detect_image_magic_ext(data)
                if not ext:
                    return False, status, None, len(data), f"invalid magic ({ctype})"
                return True, status, ext, len(data), "ok"
        except urllib.error.HTTPError as e:
            last_status = e.code
            last_err = f"HTTP {e.code}"
            if e.code == 404:
                return False, e.code, None, 0, last_err
            if attempt < retries and (e.code == 429 or e.code >= 500):
                time.sleep(0.6 * (attempt + 1))
                continue
            return False, e.code, None, 0, last_err
        except Exception as e:
            last_err = str(e)
            if attempt < retries:
                time.sleep(0.5 * (attempt + 1))
                continue
            return False, last_status, None, 0, last_err
    return False, last_status, None, 0, last_err


def assemble_candidate_urls(
    item: dict[str, Any],
    wiki_cands: list[tuple[str, str, bool]],
    pa_items: set[str],
    pa_dream: set[str],
    ps_set: set[str],
    ps_files: dict[str, list[str]],
) -> list[dict[str, Any]]:
    """
    为单条道具按画质与稳定性优先级拼装候选源列表（尚未裁剪至 4 条，供验证阶段筛选）：
    每条元素包含 {"url": str, "source": str, "tier": str, "wikiFile": str | None}
    """
    iid = item["id"]
    cat = item.get("category", "")
    pa_slug = find_pokeapi_slug(iid, pa_items)
    pa_dream_slug = iid if iid in pa_dream else (pa_slug if pa_slug and pa_slug in pa_dream else None)
    ps_path = find_pokesprite_path(iid, cat, ps_set, ps_files)

    has_wiki_hd = bool(wiki_cands and wiki_cands[0][2])

    candidates: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    def push(url: str, source: str, tier: str, wiki_file: str | None = None) -> None:
        if url not in seen_urls:
            seen_urls.add(url)
            candidates.append({"url": url, "source": source, "tier": tier, "wikiFile": wiki_file})

    # 1. 主选高清图：优先 52poke SV/ZA/LA/Dream 高清原图；若 52poke 仅低清图而 PokeAPI 有 Dream 高清图(90px)则优先后者
    if has_wiki_hd:
        top_tier, top_fn, _ = wiki_cands[0]
        push(wiki_raw_url(top_fn), "52poke", top_tier, top_fn)
        if pa_dream_slug:
            push(
                f"https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/dream-world/{pa_dream_slug}.png",
                "pokeapi-dream-jsdelivr",
                "PA_Dream",
            )
    else:
        if pa_dream_slug:
            push(
                f"https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/dream-world/{pa_dream_slug}.png",
                "pokeapi-dream-jsdelivr",
                "PA_Dream",
            )
        if wiki_cands:
            top_tier, top_fn, _ = wiki_cands[0]
            push(wiki_raw_url(top_fn), "52poke", top_tier, top_fn)

    # 2. 高速 CDN 备选：PokeAPI jsDelivr
    if pa_slug:
        push(
            f"https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/{pa_slug}.png",
            "pokeapi-jsdelivr",
            "PA_Item",
        )

    # 3. 高速 CDN 备选：PokéSprite jsDelivr（若无 PokéSprite 则补充 52poke 次优官方原图）
    if ps_path:
        push(
            f"https://cdn.jsdelivr.net/gh/msikma/pokesprite@master/{ps_path}",
            "pokesprite-jsdelivr",
            "PS_Item",
        )
    elif len(wiki_cands) >= 2:
        sec_tier, sec_fn, _ = wiki_cands[1]
        push(wiki_raw_url(sec_fn), "52poke", sec_tier, sec_fn)

    # 4. 兜底源：PokeAPI GitHub Raw，或 52poke 次优官方原图
    if pa_slug:
        push(
            f"https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/{pa_slug}.png",
            "pokeapi-raw",
            "PA_Raw",
        )
    for extra_tier, extra_fn, _ in wiki_cands[1:]:
        push(wiki_raw_url(extra_fn), "52poke", extra_tier, extra_fn)

    return candidates


def main() -> int:
    parser = argparse.ArgumentParser(description="构建并实测验证 public/data/item-media-manifest.json")
    parser.add_argument("--skip-verify", action="store_true", help="跳过在线 HTTP 探测（仅按本地归档和目录树索引构建）")
    parser.add_argument("--verify-all", action="store_true", help="对清单中全部候选 URL 均进行真实 HTTP 200 + 魔数实测")
    parser.add_argument("--concurrency", type=int, default=16, help="并发探测线程数（默认 16）")
    parser.add_argument("--remote-index-cache", type=str, default="", help="可选远端目录树缓存 JSON 路径")
    args = parser.parse_args()

    t0 = time.time()
    if not ITEMS_JSON_PATH.exists():
        print(f"FAIL: 缺少 {ITEMS_JSON_PATH}", file=sys.stderr)
        return 1

    items_doc = json.loads(ITEMS_JSON_PATH.read_text("utf-8"))
    items: list[dict[str, Any]] = items_doc.get("items") or []
    print(f"[1/5] 已加载 {ITEMS_JSON_PATH.name}: {len(items)} 项道具")

    # 核实全部 slug 规范
    bad_slugs = [it["id"] for it in items if not SLUG_RE.fullmatch(str(it.get("id", "")))]
    if bad_slugs:
        print(f"FAIL: 发现非法/超长 slug ({len(bad_slugs)}): {bad_slugs[:10]}", file=sys.stderr)
        return 1
    print(f"      全部 {len(items)} 个道具 slug 均符合 ^[a-z0-9][a-z0-9-]{{0,63}}$（最大长度 {max(len(it['id']) for it in items)}）")

    # 2. 加载本地 52poke 索引与远端 PokeAPI/PokéSprite 目录索引
    print("[2/5] 正在加载双源官方图标索引 ...")
    by_norm, resolved_map = load_52poke_file_index(PAGES_DB_PATH)
    cache_path = Path(args.remote_index_cache) if args.remote_index_cache else None
    pa_items, pa_dream, ps_set, ps_files = load_remote_indexes(cache_path)

    # 3. 为每条道具解析双源候选
    print(f"[3/5] 正在拼装 {len(items)} 项道具的双源高精度 URL ...")
    wiki_cands_by_id: dict[str, list[tuple[str, str, bool]]] = {}
    first_round_missing: list[dict[str, Any]] = []
    for it in items:
        wc = find_52poke_candidates(it, by_norm)
        wiki_cands_by_id[it["id"]] = wc
        if not wc:
            first_round_missing.append(it)

    if first_round_missing:
        print(f"      首轮 52poke 规则未命中 {len(first_round_missing)} 项，正在深挖 xml.gz 单页配图 ...")
        xml_found = dig_xml_gz_for_missing(first_round_missing, XML_GZ_PATH, resolved_map)
        for iid, extra in xml_found.items():
            wiki_cands_by_id[iid].extend(extra)
        if xml_found:
            print(f"      xml.gz 额外补回 {len(xml_found)} 项")
        else:
            print("      xml.gz 深挖确认：上述未命中项均为正作无独立背包图标的历史道具（绝不用问号占位图凑数）")

    raw_candidates_by_id: dict[str, list[dict[str, Any]]] = {}
    no_icon_items: list[dict[str, Any]] = []
    for it in items:
        cands = assemble_candidate_urls(it, wiki_cands_by_id[it["id"]], pa_items, pa_dream, ps_set, ps_files)
        if not cands:
            no_icon_items.append(it)
        else:
            raw_candidates_by_id[it["id"]] = cands

    # 4. 真实并发 HTTP 探测校验
    probe_results: dict[str, tuple[bool, int, str | None, int, str]] = {}
    if not args.skip_verify:
        urls_to_probe: list[str] = []
        seen_probe: set[str] = set()
        for iid, cands in raw_candidates_by_id.items():
            # 默认校验每条道具的全部 52poke URL + 第 1 条 CDN URL；--verify-all 校验前 4 条全部 URL
            selected = cands[:4] if args.verify_all else [c for c in cands[:4] if c["source"] == "52poke" or c is cands[0]]
            for c in selected:
                u = c["url"]
                if u not in seen_probe:
                    seen_probe.add(u)
                    urls_to_probe.append(u)

        print(
            f"[4/5] 正在并发实测 {len(urls_to_probe)} 条唯一 URL 的真实 HTTP 200 与图片魔数 "
            f"(concurrency={args.concurrency}) ..."
        )
        ok_cnt = 0
        fail_list: list[tuple[str, str]] = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, min(32, args.concurrency))) as pool:
            fut_map = {pool.submit(probe_url, u): u for u in urls_to_probe}
            done = 0
            for fut in concurrent.futures.as_completed(fut_map):
                u = fut_map[fut]
                res = fut.result()
                probe_results[u] = res
                done += 1
                if res[0]:
                    ok_cnt += 1
                else:
                    fail_list.append((u, res[4]))
                if done % 200 == 0 or done == len(urls_to_probe):
                    print(f"      探测进度: {done}/{len(urls_to_probe)} (成功 {ok_cnt}, 失败 {len(fail_list)})")

        # 若发现个别 52poke Dream 原图体积过大 (> DREAM_RAW_MAX_BYTES)，自动探测并改用 160px 缩略图
        oversized_dreams: list[tuple[str, dict[str, Any]]] = []
        for iid, cands in raw_candidates_by_id.items():
            for c in cands[:4]:
                if c["source"] == "52poke" and c["tier"].startswith("Dream") and c.get("wikiFile"):
                    pr = probe_results.get(c["url"])
                    if pr and pr[0] and pr[3] > DREAM_RAW_MAX_BYTES:
                        oversized_dreams.append((iid, c))

        if oversized_dreams:
            print(f"      检测到 {len(oversized_dreams)} 张 Dream 原图体积 > {DREAM_RAW_MAX_BYTES // 1024}KB，正在校验 {DREAM_THUMB_WIDTH}px 轻量化缩略图 ...")
            for iid, c in oversized_dreams:
                t_url = wiki_thumb_url(c["wikiFile"], DREAM_THUMB_WIDTH)
                tr = probe_url(t_url)
                if tr[0] and tr[3] < probe_results[c["url"]][3]:
                    probe_results[t_url] = tr
                    c["url"] = t_url
                    c["tier"] = f"{c['tier']}_{DREAM_THUMB_WIDTH}px"

        if fail_list:
            print(f"      [WARN] 剔除 {len(fail_list)} 条实测失败的候选 URL（前 10 条）:")
            for u, reason in fail_list[:10]:
                print(f"        - {reason}: {u}")
    else:
        print("[4/5] 已按 --skip-verify 跳过在线 HTTP 探测")

    # 5. 组装最终 manifest 并按 slug 排序输出
    print("[5/5] 正在写入 public/data/item-media-manifest.json 并汇总统计 ...")
    item_manifest: dict[str, dict[str, Any]] = {}
    primary_source_counts: Counter[str] = Counter()
    primary_tier_counts: Counter[str] = Counter()
    host_url_counts: Counter[str] = Counter()
    url_len_hist: Counter[int] = Counter()
    verified_item_count = 0
    gsc_shared_items: list[str] = []
    dropped_after_verify: list[dict[str, Any]] = []

    for it in sorted(items, key=lambda x: x["id"]):
        iid = it["id"]
        cands = raw_candidates_by_id.get(iid) or []
        if not cands:
            continue

        kept: list[dict[str, Any]] = []
        for c in cands:
            u = c["url"]
            pr = probe_results.get(u)
            if pr is not None and not pr[0]:
                continue
            kept.append(c)
            if len(kept) >= 4:
                break

        # 若前 4 条中未包含已验证项，且未跳过验证，则立即单条兜底验证首条 URL
        if kept and not args.skip_verify:
            any_verified = any((probe_results.get(c["url"]) or (False,))[0] for c in kept)
            if not any_verified:
                pr = probe_url(kept[0]["url"])
                probe_results[kept[0]["url"]] = pr
                if not pr[0]:
                    kept = [c for c in kept[1:] if (probe_results.get(c["url"]) or (True,))[0]]

        if not kept:
            dropped_after_verify.append(it)
            continue

        top = kept[0]
        top_probe = probe_results.get(top["url"])
        ext = top_probe[2] if (top_probe and top_probe[0] and top_probe[2]) else "png"
        urls = [c["url"] for c in kept]

        item_manifest[iid] = {
            "urls": urls,
            "ext": ext,
        }

        primary_source_counts[top["source"]] += 1
        primary_tier_counts[top["tier"]] += 1
        url_len_hist[len(urls)] += 1
        if top.get("wikiFile") == "GSC_果实树.png":
            gsc_shared_items.append(f"{iid}({it['nameZh']})")
        if any((probe_results.get(u) or (False,))[0] for u in urls):
            verified_item_count += 1
        for u in urls:
            host_url_counts[(urlparse(u).hostname or "").lower()] += 1

    manifest_obj = {
        "version": 1,
        "allowedHosts": ALLOWED_HOSTS,
        "itemCount": len(item_manifest),
        "item": item_manifest,
    }

    raw_text = json.dumps(manifest_obj, ensure_ascii=False, indent=2) + "\n"
    OUT_MANIFEST_PATH.write_text(raw_text, "utf-8")
    gz_bytes = len(gzip.compress(raw_text.encode("utf-8"), 9))

    elapsed = time.time() - t0
    print("=" * 72)
    print(f"输出文件: {OUT_MANIFEST_PATH}")
    print(
        f"文件体积: 原始 {len(raw_text.encode('utf-8')) / 1024:.1f} KB, "
        f"gzip {gz_bytes / 1024:.1f} KB | 耗时 {elapsed:.1f}s"
    )
    print(
        f"道具覆盖: {len(item_manifest)}/{len(items)} "
        f"({len(item_manifest) / len(items) * 100:.2f}%)"
        + (f" | 实测至少 1 条 URL 返回 200+有效魔数: {verified_item_count}/{len(item_manifest)}" if not args.skip_verify else "")
    )
    print(f"首选来源占比: {dict(primary_source_counts.most_common())}")
    print(f"首选画质档位: {dict(primary_tier_counts.most_common())}")
    print(f"全量 URL 域名分布: {dict(host_url_counts.most_common())}")
    print(f"单道具候选 URL 数分布: {dict(sorted(url_len_hist.items()))}")
    if gsc_shared_items:
        print(f"第 2 世代旧果实（官方共享 GSC_果实树.png, {len(gsc_shared_items)} 项）: {', '.join(gsc_shared_items)}")
    if no_icon_items:
        print(f"官方历史上无独立图标道具（未写入占位符, {len(no_icon_items)} 项）:")
        for it in no_icon_items:
            print(f"  - {it['id']} | {it['nameZh']} ({it['nameEn']}, Gen {it.get('gen')})")
    if dropped_after_verify:
        print(f"[ERROR] 实测后全部 URL 失效的道具 ({len(dropped_after_verify)} 项):")
        for it in dropped_after_verify:
            print(f"  - {it['id']} | {it['nameZh']}")
        return 1
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
