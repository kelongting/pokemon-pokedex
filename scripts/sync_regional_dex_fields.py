#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
以官方总表 public/data/regional-dexes.json（24 份完整地区图鉴）为唯一真理源，
彻底清洗并同步回写以下历史字段：
1. public/data/pokedex-index.json 中每条物种的 regionalDex
2. public/data/pokemon/*.json 中每份档案的顶层 regionalDex 与 distributions.regionalDexList

彻底根治的历史问题：
- 52poke 信息框阿罗拉岛屿跨行粘连导致 533 个脏键与 333 条详情页粘连条目（如 "美乐美乐 #017（阿卡拉）"）
- 帕底亚/伽勒尔本篇与 DLC 复用宝可梦漏收北上乡/蓝莓学院/铠岛/王冠雪原编号，以及帕底亚本篇混编成 663 只

本模块同时导出 build_canonical_regional_dex_by_pokemon()，供上游 scripts/extract_52poke.py
在全量提取收尾时直接调用对齐，杜绝未来重跑主脚本时回退。

默认安全模式：--dry-run 仅统计不落盘；传入 --apply 时才实际覆写。
"""

from __future__ import annotations

import argparse
import json
import re
import time
from collections import Counter
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"
REGIONAL_DEXES_PATH = DATA_DIR / "regional-dexes.json"
INDEX_PATH = DATA_DIR / "pokedex-index.json"
POKEMON_DIR = DATA_DIR / "pokemon"

# 24 份官方地区图鉴的规范展示顺序（第 1～9 世代正序）与 (region, subRegion) 拆分
REGIONAL_DEX_DISPLAY_SPEC: list[tuple[str, str, str | None]] = [
    ("kanto", "关都", "经典"),
    ("kanto-lgpe", "关都", "Let's Go"),
    ("johto-gsc", "城都", "金银水晶"),
    ("johto-hgss", "城都", "心金魂银"),
    ("hoenn-rse", "丰缘", "红蓝绿宝石"),
    ("hoenn-oras", "丰缘", "ORAS"),
    ("sinnoh-bdsp", "神奥", "珍钻/BDSP"),
    ("sinnoh-pt", "神奥", "白金"),
    ("unova-bw", "合众", "黑白"),
    ("unova-b2w2", "合众", "黑2白2"),
    ("kalos-central", "卡洛斯", "中央"),
    ("kalos-coastal", "卡洛斯", "海岸"),
    ("kalos-mountain", "卡洛斯", "山岳"),
    ("alola-sm", "阿罗拉", "日月"),
    ("alola-usum", "阿罗拉", "究极日月"),
    ("galar", "伽勒尔", None),
    ("isle-of-armor", "伽勒尔", "铠岛"),
    ("crown-tundra", "伽勒尔", "王冠雪原"),
    ("hisui", "洗翠", None),
    ("paldea", "帕底亚", None),
    ("kitakami", "帕底亚", "北上乡"),
    ("blueberry", "帕底亚", "蓝莓学院"),
    ("lumiose", "密阿雷", None),
    ("hyperspace", "密阿雷", "异次元"),
]

_DEX_SPEC_MAP: dict[str, tuple[int, str, str | None]] = {
    dex_id: (order_idx, region, sub_region)
    for order_idx, (dex_id, region, sub_region) in enumerate(REGIONAL_DEX_DISPLAY_SPEC)
}

_DIRTY_KEY_RE = re.compile(r"#|\d{2,}|美乐美乐|阿卡拉|乌拉乌拉|波尼")


def format_dex_number(dex_num: int) -> str:
    return f"#{dex_num:03d}" if dex_num < 1000 else f"#{dex_num}"


def _resolve_dex_label(dex: dict[str, Any]) -> tuple[int, str, str | None]:
    dex_id = str(dex.get("id") or "").strip()
    if dex_id in _DEX_SPEC_MAP:
        return _DEX_SPEC_MAP[dex_id]
    # 兜底兼容未来新增的地区图鉴
    region = str(dex.get("region") or dex.get("name") or dex_id).strip()
    name = str(dex.get("name") or "").strip()
    sub: str | None = None
    m = re.search(r"[（(]([^）)]+)[）)]", name)
    if m:
        sub = m.group(1).strip()
    return (10_000 + int(dex.get("gen") or 99), region, sub)


def build_canonical_regional_dex_by_pokemon(
    regional_dexes_path: Path = REGIONAL_DEXES_PATH,
) -> dict[int, tuple[dict[str, str], list[dict[str, str]]]]:
    """
    读取 public/data/regional-dexes.json，按全国图鉴 pokemonId 聚合生成：
      pokemonId -> (regionalDexDict, regionalDexList)
    """
    raw = json.loads(regional_dexes_path.read_text(encoding="utf-8"))
    dexes: list[dict[str, Any]] = raw.get("dexes") or []

    # 按世代正序排列全部官方地区图鉴
    ordered_dexes = sorted(dexes, key=lambda d: (_resolve_dex_label(d)[0], str(d.get("id") or "")))

    per_pid_map: dict[int, dict[str, str]] = {}
    per_pid_list: dict[int, list[dict[str, str]]] = {}

    for dex in ordered_dexes:
        dex_id = str(dex.get("id") or "").strip()
        _, region, sub_region = _resolve_dex_label(dex)
        map_key = f"{region}（{sub_region}）" if sub_region else region

        for entry in dex.get("entries") or []:
            pid = int(entry["pokemonId"])
            num_str = format_dex_number(int(entry["dexNumber"]))

            rmap = per_pid_map.setdefault(pid, {})
            rlist = per_pid_list.setdefault(pid, [])

            if map_key not in rmap:
                rmap[map_key] = num_str
                item: dict[str, str] = {
                    "dexId": dex_id,
                    "region": region,
                    "number": num_str,
                }
                if sub_region:
                    item["subRegion"] = sub_region
                rlist.append(item)

    return {pid: (per_pid_map[pid], per_pid_list[pid]) for pid in per_pid_map}


def _count_dirty_index_keys(index_items: list[dict[str, Any]]) -> tuple[int, int, Counter[str]]:
    key_counts: Counter[str] = Counter()
    for it in index_items:
        for k in (it.get("regionalDex") or {}).keys():
            key_counts[k] += 1
    dirty = sum(1 for k in key_counts if _DIRTY_KEY_RE.search(k))
    return len(key_counts), dirty, key_counts


def _is_dirty_list_entry(entry: dict[str, Any]) -> bool:
    region = str(entry.get("region") or "")
    sub = str(entry.get("subRegion") or "")
    num = str(entry.get("number") or "")
    if _DIRTY_KEY_RE.search(region) or "#" in sub:
        return True
    if not re.fullmatch(r"#\d{3,4}", num):
        return True
    return False


def main() -> None:
    parser = argparse.ArgumentParser(
        description="基于 public/data/regional-dexes.json 清洗并同步 pokedex-index.json 与 pokemon/*.json 的地区图鉴字段"
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--dry-run",
        action="store_true",
        default=True,
        help="仅预演统计，不修改任何数据文件（默认）",
    )
    mode.add_argument(
        "--apply",
        action="store_true",
        help="将清洗后的地区图鉴字段落盘覆写 pokedex-index.json 与 pokemon/*.json",
    )
    args = parser.parse_args()
    do_apply = bool(args.apply)

    t0 = time.perf_counter()
    if not REGIONAL_DEXES_PATH.exists():
        raise FileNotFoundError(f"缺少官方地区图鉴总表: {REGIONAL_DEXES_PATH}")

    canonical = build_canonical_regional_dex_by_pokemon(REGIONAL_DEXES_PATH)
    index_items: list[dict[str, Any]] = json.loads(INDEX_PATH.read_text(encoding="utf-8"))

    before_key_cnt, before_dirty_keys, before_counts = _count_dirty_index_keys(index_items)

    missing_pids: list[int] = []
    index_changed = 0
    for it in index_items:
        pid = int(it["id"])
        if pid not in canonical:
            missing_pids.append(pid)
            continue
        new_map, _ = canonical[pid]
        if it.get("regionalDex") != new_map:
            index_changed += 1
            it["regionalDex"] = new_map

    after_key_cnt, after_dirty_keys, after_counts = _count_dirty_index_keys(index_items)

    # 扫描与更新 1025 份单精灵文件
    detail_changed = 0
    before_list_total = 0
    before_list_dirty = 0
    after_list_total = 0
    after_list_dirty = 0

    pokemon_files = sorted(POKEMON_DIR.glob("*.json"))
    for fp in pokemon_files:
        data = json.loads(fp.read_text(encoding="utf-8"))
        pid = int(data["id"])
        dist = data.get("distributions") or {}
        old_list = dist.get("regionalDexList") or []
        before_list_total += len(old_list)
        before_list_dirty += sum(1 for e in old_list if _is_dirty_list_entry(e))

        if pid not in canonical:
            after_list_total += len(old_list)
            after_list_dirty += sum(1 for e in old_list if _is_dirty_list_entry(e))
            continue

        new_map, new_list = canonical[pid]
        after_list_total += len(new_list)
        after_list_dirty += sum(1 for e in new_list if _is_dirty_list_entry(e))

        if data.get("regionalDex") != new_map or old_list != new_list:
            detail_changed += 1
            if do_apply:
                data["regionalDex"] = new_map
                dist["regionalDexList"] = new_list
                data["distributions"] = dist
                fp.write_text(
                    json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                    encoding="utf-8",
                )

    if do_apply and index_changed > 0:
        INDEX_PATH.write_text(
            json.dumps(index_items, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    elapsed = time.perf_counter() - t0
    print(f"[sync_regional_dex_fields] 模式: {'APPLY（实际写入）' if do_apply else 'DRY-RUN（仅预演，不写盘）'}")
    print(f"  官方地区图鉴覆盖物种: {len(canonical)}/{len(index_items)} (缺失={missing_pids})")
    print(f"  pokedex-index.json 唯一键数: {before_key_cnt} -> {after_key_cnt} | 脏键数: {before_dirty_keys} -> {after_dirty_keys} | 变更物种: {index_changed}")
    print(f"  pokemon/*.json 地区条目总数: {before_list_total} -> {after_list_total} | 粘连/非法条目: {before_list_dirty} -> {after_list_dirty} | 变更文件: {detail_changed}")
    print("  重点图鉴键物种计数对比:")
    compare_keys = [
        ("帕底亚", "帕底亚"),
        ("帕底亚（北上）", "帕底亚（北上乡）"),
        ("帕底亚（蓝莓）", "帕底亚（蓝莓学院）"),
        ("伽勒尔", "伽勒尔"),
        ("伽勒尔（铠岛）", "伽勒尔（铠岛）"),
        ("伽勒尔（王冠雪原）", "伽勒尔（王冠雪原）"),
        ("洗翠", "洗翠"),
        ("密阿雷", "密阿雷"),
        ("密阿雷（异次元）", "密阿雷（异次元）"),
    ]
    for old_k, new_k in compare_keys:
        print(f"    {old_k} ({before_counts.get(old_k, 0)}) -> {new_k} ({after_counts.get(new_k, 0)})")
    print(f"  完成耗时: {elapsed:.2f}s")


if __name__ == "__main__":
    main()
