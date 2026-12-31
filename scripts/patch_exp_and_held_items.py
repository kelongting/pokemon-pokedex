#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
修复既有 public/data/pokemon/*.json 中的两项历史源数据问题：
1. 补齐缺失的 100 级经验值（profile.expAt100 及 forms[].expAt100）
   - 根因：52poke 信息框中仅有单一特性（无隐藏特性）的宝可梦将「特性」与「100级时经验值」放在同一外层行，
     旧版提取脚本 elif 顺序导致 167 只物种（覆盖率 83.71%）漏提取；
   - 修复：直接从本地 52poke ZIM 归档精确解析内层「100级时经验值」行，将覆盖率提升至 100%（1025/1025），
     并同步补齐多形态条目缺失的 expAt100。
2. 清洗并重抽 battle.heldItems 野生携带道具
   - 根因：旧版脚本误将同一版本行的第 2 个道具单元格（如 50% 橙橙果）当作第 1 个道具的 chance 字段，
     导致 5%/50% 双列错位、rowspan 多行串列，且混入了「活动赠送」「传说 阿尔宙斯」「宝可计步器」
     与「在对应版本中，XX可能没有野生出现，仅代表游戏数据。」免责声明脏行；
   - 修复：从本地 52poke ZIM 宝可梦单页的「携带物品」表重新解析（先 strip_hidden 再 expand_table_grid），
     剔除非正作/配信/阿尔宙斯掉落/第1世代时空胶囊占位/免责声明脏行，将每个道具单元格拆分为规范的
     { versions, item, chance } 记录，统一简繁与全半角字符。

默认安全模式：支持 --dry-run 预演统计（不修改任何 pokemon/*.json）；
传入 --apply 时才实际落盘覆写。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Any

# 可选通过环境变量 POKE_WIKI_VENV_PYTHON 指定虚拟环境自动切换
_venv_python_env = os.environ.get("POKE_WIKI_VENV_PYTHON", "").strip()
_DEFAULT_VENV_PYTHON = Path(_venv_python_env) if _venv_python_env else None
try:
    from bs4 import BeautifulSoup, Tag
    from libzim.reader import Archive
except ImportError:
    if (
        _DEFAULT_VENV_PYTHON is not None
        and _DEFAULT_VENV_PYTHON.exists()
        and Path(sys.executable).resolve() != _DEFAULT_VENV_PYTHON.resolve()
        and os.environ.get("_PATCH_EXP_HELD_REEXEC") != "1"
    ):
        env = dict(os.environ)
        env["_PATCH_EXP_HELD_REEXEC"] = "1"
        os.execve(str(_DEFAULT_VENV_PYTHON), [str(_DEFAULT_VENV_PYTHON), *sys.argv], env)
    raise

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))
from build_items_tm_data import (  # noqa: E402
    FORBIDDEN_TRAD_CHARS,
    WIKI_DATA_DIR,
    find_zim_path,
    has_junk,
    to_clean_simp,
)
from extract_52poke import expand_table_grid, strip_hidden  # noqa: E402

POKEMON_DIR = ROOT_DIR / "public" / "data" / "pokemon"

# 非正作野生携带来源关键词（必须过滤）
_EXCLUDED_VERSION_KEYWORDS = (
    "活动赠送",
    "传说 阿尔宙斯",
    "传说阿尔宙斯",
    "阿尔宙斯",
    "宝可计步器",
    "对战变革",
    "牧场",
    "竞技场",
    "圆形竞技场",
    "暗之旋风",
    "可能没有",
    "仅代表游戏数据",
    "不可思议迷宫",
    "宝可梦盒",
    "整理箱",
    "Pokémon GO",
    "GO",
    "大集结",
    "大师",
    "红 绿 蓝 皮卡丘",
    "红绿蓝皮卡丘",
    "红 绿 蓝",
    "红绿蓝",
    "皮卡丘",
)

# 合法正作版本标识词（Gen 2–9 野生携带）
_VALID_MAINLINE_VER_TOKENS = (
    "金", "银", "水晶",
    "红宝石", "蓝宝石", "绿宝石", "火红", "叶绿",
    "钻石", "珍珠", "白金", "心金", "魂银",
    "黑", "白", "黑2", "白2",
    "X", "Y", "欧米加", "阿尔法",
    "太阳", "月亮", "究极之日", "究极之月",
    "剑", "盾", "晶灿钻石", "明亮珍珠",
    "朱", "紫", "传说 Z-A", "Z-A",
)

# 版本文本规范化（清晰可读且紧凑）
_VERSION_CLEAN_REPL: list[tuple[str, str]] = [
    ("红宝石 蓝宝石 绿宝石", "红宝石/蓝宝石/绿宝石"),
    ("红宝石蓝宝石绿宝石", "红宝石/蓝宝石/绿宝石"),
    ("红宝石 蓝宝石", "红宝石/蓝宝石"),
    ("红宝石蓝宝石", "红宝石/蓝宝石"),
    ("火红 叶绿", "火红/叶绿"),
    ("火红叶绿", "火红/叶绿"),
    ("金 银 水晶版", "金/银/水晶"),
    ("金银水晶版", "金/银/水晶"),
    ("金 银", "金/银"),
    ("金银", "金/银"),
    ("钻石 珍珠 白金 心金 魂银", "钻石/珍珠/白金/心金/魂银"),
    ("钻石珍珠白金心金魂银", "钻石/珍珠/白金/心金/魂银"),
    ("钻石 珍珠 白金", "钻石/珍珠/白金"),
    ("钻石珍珠白金", "钻石/珍珠/白金"),
    ("钻石 珍珠", "钻石/珍珠"),
    ("钻石珍珠", "钻石/珍珠"),
    ("心金 魂银", "心金/魂银"),
    ("心金魂银", "心金/魂银"),
    ("黑 白 黑2 白2", "黑/白/黑2/白2"),
    ("黑白黑2 白2", "黑/白/黑2/白2"),
    ("黑白黑2白2", "黑/白/黑2/白2"),
    ("黑 白", "黑/白"),
    ("黑白", "黑/白"),
    ("黑2 白2", "黑2/白2"),
    ("黑2白2", "黑2/白2"),
    ("X Y 欧米加红宝石 阿尔法蓝宝石", "X/Y/欧米加红宝石/阿尔法蓝宝石"),
    ("X Y 欧米加红宝石阿尔法蓝宝石", "X/Y/欧米加红宝石/阿尔法蓝宝石"),
    ("XY 欧米加红宝石阿尔法蓝宝石", "X/Y/欧米加红宝石/阿尔法蓝宝石"),
    ("XY欧米加红宝石阿尔法蓝宝石", "X/Y/欧米加红宝石/阿尔法蓝宝石"),
    ("X Y", "X/Y"),
    ("XY", "X/Y"),
    ("欧米加红宝石 阿尔法蓝宝石", "欧米加红宝石/阿尔法蓝宝石"),
    ("欧米加红宝石阿尔法蓝宝石", "欧米加红宝石/阿尔法蓝宝石"),
    ("太阳 月亮 究极之日 究极之月", "太阳/月亮/究极之日/究极之月"),
    ("太阳月亮究极之日究极之月", "太阳/月亮/究极之日/究极之月"),
    ("太阳 月亮", "太阳/月亮"),
    ("太阳月亮", "太阳/月亮"),
    ("究极之日 究极之月", "究极之日/究极之月"),
    ("究极之日究极之月", "究极之日/究极之月"),
    ("剑 盾", "剑/盾"),
    ("剑盾", "剑/盾"),
    ("晶灿钻石 明亮珍珠", "晶灿钻石/明亮珍珠"),
    ("晶灿钻石明亮珍珠", "晶灿钻石/明亮珍珠"),
    ("朱 紫", "朱/紫"),
    ("朱紫", "朱/紫"),
]


def read_pokemon_soup(zim: Archive, name_zh: str) -> BeautifulSoup | None:
    for cand in (name_zh, name_zh.replace(" ", "_")):
        try:
            entry = zim.get_entry_by_path(cand)
            if entry.is_redirect:
                entry = entry.get_redirect_entry()
            html = bytes(entry.get_item().content).decode("utf-8", errors="replace")
            soup = BeautifulSoup(html, "lxml")
            strip_hidden(soup)
            return soup
        except KeyError:
            continue
    return None


def extract_exp_at_100_from_soup(soup: BeautifulSoup) -> str:
    """精确提取 infobox 中「100级时经验值」，兼容单特性宝可梦合并行布局。"""
    # 1. 优先匹配独立内层 tr（干净无多余前缀）
    for tr in soup.find_all("tr"):
        txt = to_clean_simp(tr.get_text(" ", strip=True))
        m = re.match(r"^100级时?经验值\s*([0-9,，]+(?:\s*[（(][^）)]+[）)])?)$", txt)
        if m:
            val = m.group(1).replace("，", ",").strip()
            val = re.sub(r"\s*([（(])", r"（", val).replace(")", "）")
            if not has_junk(val):
                return val

    # 2. 回退正则：处理与「特性」位于同一行的情况
    for tr in soup.find_all("tr"):
        txt = to_clean_simp(tr.get_text(" ", strip=True))
        if "100级" not in txt or "经验值" not in txt or len(txt) > 120:
            continue
        m = re.search(r"100级时?经验值\s*([0-9,，]+\s*(?:[（(][^）)]+[）)])?)", txt)
        if m:
            val = m.group(1).replace("，", ",").strip()
            val = re.sub(r"\s*([（(])", r"（", val).replace(")", "）")
            if not has_junk(val):
                return val
    return ""


def _normalize_versions(raw: str) -> str:
    s = to_clean_simp(raw).replace("／", "/").strip()
    s = re.sub(r"\s*\*\s*", "", s).strip()
    for src, dst in _VERSION_CLEAN_REPL:
        if s == src:
            return dst
    return s


def _is_excluded_version(ver_raw: str) -> bool:
    s = to_clean_simp(ver_raw).strip()
    if not s or has_junk(s):
        return True
    if s in ("游戏版本", "版本", "携带物品", "携带道具"):
        return True
    for kw in _EXCLUDED_VERSION_KEYWORDS:
        if kw in s:
            # 注意：“Let's Go! 皮卡丘” 或 “皮卡丘版” 均非野生携带，直接排除；
            # 但避免误杀可能带其他字的正作（上述词均不会出现在 Gen 2-9 正常版本串中）
            return True
    # 必须至少包含一个 Gen 2–9 正作版本词
    return not any(tok in s for tok in _VALID_MAINLINE_VER_TOKENS)


def _parse_item_chance_cell(cell: Tag) -> list[tuple[str, str]]:
    """
    从单个携带物品 <td> 中解析出一条或多条 (item_name, chance_pct)。
    示例：
      '电气球 （5%）' -> [('电气球', '5%')]
      '橙橙果 （50%）' -> [('橙橙果', '50%')]
      '电气球 （1%） *' -> [('电气球', '1%')]
      '幸运蛋 （5%）' -> [('幸运蛋', '5%')]
    """
    txt = to_clean_simp(cell.get_text(" ", strip=True))
    if not txt or txt in ("无", "無", "—", "-", "没有") or has_junk(txt):
        return []
    # 排除免责声明、招式学习器配信、经验糖果/精通种子掉落等异常项
    if any(k in txt for k in ("可能没有", "仅代表游戏数据", "招式学习器", "经验糖果", "精通种子", "活动赠送")):
        return []

    # 按 “道具名（XX%）” 模式提取，支持同一格内含多个道具的情况
    matches = list(re.finditer(r"([^\s（()）*•、]+?)\s*[（(]\s*(\d+%)\s*[）)]", txt))
    if matches:
        out: list[tuple[str, str]] = []
        for m in matches:
            it_name = m.group(1).strip(" *·•、，")
            pct = m.group(2).strip()
            if it_name and it_name not in ("无", "没有", "果实", "苦涩的果实"):
                out.append((it_name, pct))
        return out
    return []


def extract_clean_held_items_from_soup(soup: BeautifulSoup) -> list[dict[str, str]]:
    """
    从宝可梦页面的「携带物品」小节精准提取清洗后的正作野生携带列表：
    - 彻底消除 5%/50% 双列错位、rowspan 串行；
    - 彻底清除免责声明、活动赠送、传说阿尔宙斯、旁支游戏、第 1 世代时空胶囊占位行；
    - 若单页含多张携带物品表（例如普通形态与地区形态分表），按表头/小标题标注形态后一并收入。
    """
    target_h = None
    for h in soup.find_all(["h2", "h3"]):
        ht = to_clean_simp(h.get_text(" ", strip=True))
        if ht == "携带物品" or "携带物品" in ht:
            target_h = h
            break
    if target_h is None:
        return []

    # 收集该小节下的全部表格（支持多形态分表，如有）
    tables_with_form: list[tuple[str, Tag]] = []
    cur_form_label = ""
    sib = target_h.find_next_sibling()
    while sib and sib.name not in ("h2", "h3"):
        if sib.name in ("h4", "h5", "p"):
            st = to_clean_simp(sib.get_text(" ", strip=True))
            if st and len(st) <= 20 and any(k in st for k in ("样子", "形态", "阿罗拉", "伽勒尔", "洗翠", "帕底亚", "普通")):
                cur_form_label = st
        elif sib.name == "table":
            tables_with_form.append((cur_form_label, sib))
        elif sib.name == "div":
            # 某些页面使用 tab 容器放置普通/地区形态表
            sub_tables = sib.find_all("table")
            for stbl in sub_tables:
                if "游戏版本" in to_clean_simp(stbl.get_text(" ", strip=True)[:80]):
                    # 尝试识别是否属于地区形态 tab
                    form_hint = cur_form_label
                    p_prev = stbl.find_previous(["h4", "h5", "b"])
                    if p_prev and p_prev.find_parent("div") == sib:
                        pt = to_clean_simp(p_prev.get_text(" ", strip=True))
                        if any(k in pt for k in ("阿罗拉", "伽勒尔", "洗翠", "帕底亚", "形态", "样子")):
                            form_hint = pt
                    tables_with_form.append((form_hint, stbl))
        sib = sib.find_next_sibling()

    if not tables_with_form:
        return []

    results: list[dict[str, str]] = []
    seen_keys: set[tuple[str, str, str]] = set()

    for form_label, tbl in tables_with_form:
        grid = expand_table_grid(tbl)
        if len(grid) < 2:
            continue
        for _tr, cells in grid[1:]:
            if len(cells) < 2 or cells[0] is None:
                continue
            ver_cell = cells[0]
            ver_raw = to_clean_simp(ver_cell.get_text(" ", strip=True))
            if _is_excluded_version(ver_raw):
                continue

            ver_clean = _normalize_versions(ver_raw)
            if form_label and form_label not in ver_clean and not form_label.startswith("普通"):
                short_form = form_label.replace("的样子", "").strip()
                ver_display = f"{ver_clean}（{short_form}）"
            else:
                ver_display = ver_clean

            # 严格去重单元格对象（避免 colspan=2 的同一单元格被重复处理，同时绝不跳过独立的第 2 列道具！）
            seen_cell_ids = {id(ver_cell)}
            for c in cells[1:]:
                if c is None or id(c) in seen_cell_ids:
                    continue
                seen_cell_ids.add(id(c))
                parsed_pairs = _parse_item_chance_cell(c)
                for item_nm, chance_pct in parsed_pairs:
                    # 再做一次防串行校验：item_nm 不能是版本串
                    if item_nm == ver_raw or item_nm == ver_clean:
                        continue
                    dedup_key = (ver_display, item_nm, chance_pct)
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)
                    results.append({
                        "versions": ver_display,
                        "item": item_nm,
                        "chance": chance_pct,
                    })

    return results


def is_dirty_held_row(row: dict[str, Any]) -> str | None:
    """诊断既有 heldItems 中的单行是否脏行，返回脏行原因类别（干净返回 None）。"""
    v = str(row.get("versions") or "")
    it = str(row.get("item") or "")
    ch = str(row.get("chance") or "")
    if "可能没有" in v or "仅代表游戏数据" in v or (v and v == it):
        return "disclaimer"
    if "活动赠送" in v or "活动赠送" in it:
        return "event_gift"
    if "阿尔宙斯" in v or "经验糖果" in it or "精通种子" in it:
        return "legends_arceus"
    if any(k in v for k in ("计步器", "对战变革", "牧场", "竞技场", "暗之旋风")):
        return "spinoff"
    if ch and not re.match(r"^\d+%$", ch.strip()):
        return "column_shift"
    if re.search(r"[（(]\d+%[）)]", it):
        return "unparsed_chance_in_item"
    if "红 绿 蓝" in v or v.strip() == "皮卡丘":
        return "gen1_time_capsule"
    if not ch:
        return "missing_chance"
    return None


def main() -> None:
    parser = argparse.ArgumentParser(
        description="修复 public/data/pokemon/*.json 中的 expAt100 缺漏与 battle.heldItems 脏行/错位"
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--dry-run",
        action="store_true",
        default=True,
        help="仅预演分析并输出修复报告，不写入任何 pokemon/*.json（默认模式）",
    )
    mode.add_argument(
        "--apply",
        action="store_true",
        help="将修复结果落盘覆写 public/data/pokemon/*.json",
    )
    args = parser.parse_args()
    do_apply = bool(args.apply)

    t0 = time.time()
    zim_path = find_zim_path(WIKI_DATA_DIR)
    print(f"[patch_exp_and_held_items] 模式: {'APPLY（实际写入）' if do_apply else 'DRY-RUN（仅预演，不写盘）'}")
    print(f"[patch_exp_and_held_items] 离线归档: {zim_path}")
    zim = Archive(str(zim_path))

    files = sorted(POKEMON_DIR.glob("*.json"))
    total_species = len(files)

    # 统计指标
    before_exp_ok = 0
    after_exp_ok = 0
    exp_fixed_species: list[tuple[int, str, str]] = []
    exp_still_missing: list[tuple[int, str]] = []
    forms_exp_before_missing = 0
    forms_exp_fixed = 0
    forms_exp_still_missing = 0

    before_held_species = 0
    before_held_rows = 0
    before_dirty_by_kind: Counter[str] = Counter()

    after_held_species = 0
    after_held_rows = 0
    after_dirty_rows = 0
    after_trad_or_junk = 0
    held_changed_species = 0
    held_diff_samples: list[dict[str, Any]] = []

    files_modified = 0

    for fp in files:
        data = json.loads(fp.read_text(encoding="utf-8"))
        pid = data["id"]
        name_zh = data["nameZh"]
        profile = data.get("profile") or {}
        forms = data.get("forms") or []
        battle = data.get("battle") or {}

        old_exp = (profile.get("expAt100") or "").strip()
        old_held: list[dict[str, Any]] = battle.get("heldItems") or []

        if old_exp:
            before_exp_ok += 1
        for fm in forms:
            if not (fm.get("expAt100") or "").strip():
                forms_exp_before_missing += 1

        if old_held:
            before_held_species += 1
            before_held_rows += len(old_held)
            for row in old_held:
                reason = is_dirty_held_row(row)
                if reason:
                    before_dirty_by_kind[reason] += 1

        # 仅在需要修 expAt100、forms expAt100 或重抽 heldItems 时读取该宝可梦 ZIM 页
        need_exp = not old_exp
        need_held = bool(old_held) or (pid <= 1025)
        soup = read_pokemon_soup(zim, name_zh) if (need_exp or need_held) else None

        changed = False

        # --- 1. 修复 profile.expAt100 & forms[].expAt100 ---
        new_exp = old_exp
        if need_exp and soup is not None:
            recovered = extract_exp_at_100_from_soup(soup)
            if recovered:
                new_exp = recovered
                exp_fixed_species.append((pid, name_zh, new_exp))
                changed = True
        if new_exp:
            after_exp_ok += 1
        else:
            exp_still_missing.append((pid, name_zh))

        for fm in forms:
            fm_exp = (fm.get("expAt100") or "").strip()
            if not fm_exp:
                if new_exp:
                    forms_exp_fixed += 1
                    changed = True
                else:
                    forms_exp_still_missing += 1

        # --- 2. 清洗并重抽 battle.heldItems ---
        new_held = extract_clean_held_items_from_soup(soup) if soup is not None else []
        if new_held:
            after_held_species += 1
            after_held_rows += len(new_held)
        for row in new_held:
            if is_dirty_held_row(row) is not None:
                after_dirty_rows += 1
            for val in (row["versions"], row["item"], row.get("chance", "")):
                if has_junk(val) or (set(val) & FORBIDDEN_TRAD_CHARS):
                    after_trad_or_junk += 1

        if new_held != old_held:
            held_changed_species += 1
            changed = True
            if pid in (1, 4, 20, 25, 52, 81, 113, 132):
                held_diff_samples.append({
                    "id": pid,
                    "nameZh": name_zh,
                    "beforeCount": len(old_held),
                    "afterCount": len(new_held),
                    "beforeSample": old_held[:4],
                    "afterSample": new_held[:5],
                })

        if changed:
            files_modified += 1
            if do_apply:
                if new_exp and not old_exp:
                    profile["expAt100"] = new_exp
                for fm in forms:
                    if not (fm.get("expAt100") or "").strip() and new_exp:
                        fm["expAt100"] = new_exp
                battle["heldItems"] = new_held
                fp.write_text(
                    json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                    encoding="utf-8",
                )

    elapsed = time.time() - t0
    before_dirty_total = sum(before_dirty_by_kind.values())

    print("\n================ 修复验证报告 ================")
    print(f"扫描物种总数: {total_species} 只（耗时 {elapsed:.1f}s）")
    print(f"\n[1] expAt100（100级经验值）覆盖率：")
    print(
        f"  - 修复前: {before_exp_ok}/{total_species} ({before_exp_ok / total_species * 100:.2f}%), "
        f"缺漏 {total_species - before_exp_ok} 只；forms 缺漏 {forms_exp_before_missing} 个"
    )
    print(
        f"  - 修复后: {after_exp_ok}/{total_species} ({after_exp_ok / total_species * 100:.2f}%), "
        f"新增修复 {len(exp_fixed_species)} 只，仍缺漏 {len(exp_still_missing)} 只；"
        f"forms 同步修复 {forms_exp_fixed} 个（仍缺漏 {forms_exp_still_missing} 个）"
    )
    if exp_fixed_species:
        print("  - 修复抽样（前 10 只）:")
        for pid, nm, val in exp_fixed_species[:10]:
            print(f"      #{pid:04d} {nm}: {val}")
    if exp_still_missing:
        print(f"  - 仍缺漏列表: {exp_still_missing[:20]}")

    print(f"\n[2] battle.heldItems（野生携带道具）清洗：")
    print(f"  - 修复前: {before_held_species} 物种 / {before_held_rows} 行，其中脏行/错位行共 {before_dirty_total} 行：")
    for k, v in before_dirty_by_kind.most_common():
        print(f"      · {k}: {v} 行")
    print(
        f"  - 修复后: {after_held_species} 物种 / {after_held_rows} 行（变更涉及 {held_changed_species} 物种），"
        f"剩余脏行={after_dirty_rows}，繁体/模板残渣={after_trad_or_junk}"
    )

    print("\n  - 典型物种修复前后对比抽样:")
    shown = 0
    for s in held_diff_samples:
        if shown >= 8:
            break
        print(f"      #{s['id']:04d} {s['nameZh']}: {s['beforeCount']} 行 -> {s['afterCount']} 行")
        print(f"        修复前: {s['beforeSample']}")
        print(f"        修复后: {s['afterSample']}")
        shown += 1

    print(f"\n[3] 影响文件数: {files_modified}/{total_species}（{'已写盘' if do_apply else 'DRY-RUN 未修改任何磁盘文件'}）")
    print("==============================================")

    # 严格断言修复质量
    assert after_exp_ok == total_species, f"expAt100 未达 100%: {after_exp_ok}/{total_species}"
    assert forms_exp_still_missing == 0, f"forms expAt100 仍有缺漏: {forms_exp_still_missing}"
    assert after_dirty_rows == 0, f"修复后仍有 heldItems 脏行: {after_dirty_rows}"
    assert after_trad_or_junk == 0, f"修复后仍有繁体或模板残渣: {after_trad_or_junk}"


if __name__ == "__main__":
    main()
