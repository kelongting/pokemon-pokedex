#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从本地神奇宝贝百科（52poke）官方离线归档提取完整的 25 种性格与 21 种薄荷数据，
并交叉核验 5 种口味与半血混乱树果（勿花果 / 异奇果 / 芒芒果 / 乐芭果 / 芭亚果）对应关系，
输出轻量结构化 JSON 至 public/data/natures.json（目标 < 15 KB）。

仅只读访问本地归档，不发起任何联网请求。
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

# 若当前 Python 环境未安装 libzim / bs4，自动尝试切换至本机 52poke-wiki 的 .venv
_DEFAULT_VENV_PYTHON = Path("/Users/mac/Documents/my github/52poke-wiki/.venv/bin/python")
try:
    from bs4 import BeautifulSoup
    from libzim.reader import Archive
except ImportError:
    if (
        _DEFAULT_VENV_PYTHON.exists()
        and Path(sys.executable).resolve() != _DEFAULT_VENV_PYTHON.resolve()
        and os.environ.get("_NATURES_REEXEC") != "1"
    ):
        env = dict(os.environ)
        env["_NATURES_REEXEC"] = "1"
        os.execve(str(_DEFAULT_VENV_PYTHON), [str(_DEFAULT_VENV_PYTHON), *sys.argv], env)
    raise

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
OUT_NATURES_PATH = ROOT_DIR / "public" / "data" / "natures.json"
ARCHIVE_DATE = "2026-09-27"

STAT_ORDER: list[str] = ["atk", "def", "spa", "spd", "spe"]
STAT_ZH_TO_KEY: dict[str, str] = {
    "攻击": "atk",
    "防御": "def",
    "特攻": "spa",
    "特防": "spd",
    "速度": "spe",
}
STAT_KEY_TO_ZH: dict[str, str] = {v: k for k, v in STAT_ZH_TO_KEY.items()}

# 性格/薄荷/树果条目标格中常见的繁简异体字统一为规范简体
_TRAD_TO_SIMP = str.maketrans({
    "頑": "顽",
    "內": "内",
    "斂": "敛",
    "溫": "温",
    "膽": "胆",
    "靜": "静",
    "樂": "乐",
    "閒": "闲",
    "馬": "马",
    "順": "顺",
    "謹": "谨",
    "執": "执",
    "奮": "奋",
    "澀": "涩",
    "擊": "击",
    "禦": "御",
    "異": "异",
    "亂": "乱",
    "無": "无",
    "響": "响",
    "實": "实",
    "認": "认",
    "眞": "真",
    "氣": "气",
    "開": "开",
    "關": "关",
    "變": "变",
    "長": "长",
    "難": "难",
    "點": "点",
    "這": "这",
    "種": "种",
    "聞": "闻",
    "後": "后",
    "會": "会",
    "於": "于",
    "與": "与",
    "為": "为",
    "樹": "树",
    "寶": "宝",
    "夢": "梦",
    "討": "讨",
    "厭": "厌",
    "則": "则",
})

BERRY_PAGES: list[tuple[str, str]] = [
    ("勿花果", "Figy Berry"),
    ("芭亚果", "Iapapa Berry"),
    ("异奇果", "Wiki Berry"),
    ("乐芭果", "Aguav Berry"),
    ("芒芒果", "Mago Berry"),
]

# 5×5 对角线中性性格在标准 [atk, def, spa, spd, spe] 排序中的固定归位
NEUTRAL_DIAGONAL_ORDER: list[str] = ["勤奋", "坦率", "害羞", "浮躁", "认真"]


def to_simp(text: str) -> str:
    return " ".join(text.translate(_TRAD_TO_SIMP).split()).strip()


def find_zim_path(data_dir: Path) -> Path:
    preferred = data_dir / "wiki-52poke-privileged_zh_all_nopic_2026-09.zim"
    if preferred.exists():
        return preferred
    candidates = sorted(data_dir.glob("*.zim"))
    if not candidates:
        raise FileNotFoundError(f"未在目录 {data_dir} 下找到 52poke .zim 离线归档文件。")
    return candidates[-1]


def read_zim_soup(zim: Archive, title: str) -> BeautifulSoup:
    entry = zim.get_entry_by_path(title)
    if entry.is_redirect:
        entry = entry.get_redirect_entry()
    html = bytes(entry.get_item().content).decode("utf-8", errors="replace")
    return BeautifulSoup(html, "html.parser")


def parse_stat_cell(raw: str) -> str | None:
    cleaned = to_simp(raw)
    if cleaned in ("", "—", "-", "－", "无", "无影响", "無影響"):
        return None
    if cleaned in STAT_ZH_TO_KEY:
        return STAT_ZH_TO_KEY[cleaned]
    raise ValueError(f"无法识别的能力名: {raw!r}")


def parse_flavor_cell(raw: str) -> str | None:
    cleaned = to_simp(raw).replace("味", "")
    if cleaned in ("", "—", "-", "－", "无"):
        return None
    if cleaned in ("辣", "酸", "涩", "苦", "甜"):
        return cleaned
    raise ValueError(f"无法识别的口味名: {raw!r}")


def extract_flavor_to_berry_map(zim: Archive) -> tuple[dict[str, dict[str, str]], dict[str, str]]:
    """
    从 52poke 离线归档的「口味」与 5 种半血果条目动态提取：
    - 能力 -> 口味 映射
    - 口味 -> 混乱树果 映射
    """
    flavor_soup = read_zim_soup(zim, "口味")
    flavor_text = to_simp(flavor_soup.get_text(" ", strip=True))
    stat_to_flavor: dict[str, str] = {}
    for zh_stat, key in STAT_ZH_TO_KEY.items():
        m = re.search(rf"{zh_stat}\s*与\s*([辣酸涩苦甜])味", flavor_text)
        if not m:
            raise RuntimeError(f"未能从「口味」条目提取能力 {zh_stat} 对应的口味。")
        stat_to_flavor[key] = m.group(1)

    flavor_to_berry: dict[str, dict[str, str]] = {}
    for berry_zh, berry_en in BERRY_PAGES:
        soup = read_zim_soup(zim, f"{berry_zh}（道具）")
        text = to_simp(soup.get_text(" ", strip=True))
        m = re.search(r"讨厌\s*([辣酸涩苦甜])味[，,]?\s*(?:发动后)?(?:则)?会陷入\s*混乱", text)
        if not m:
            raise RuntimeError(f"未能从「{berry_zh}（道具）」提取混乱口味信息。")
        fl = m.group(1)
        flavor_to_berry[fl] = {
            "flavor": fl,
            "confusedBerry": berry_zh,
            "berryEn": berry_en,
        }

    return flavor_to_berry, stat_to_flavor


def extract_natures(
    zim: Archive,
    flavor_to_berry: dict[str, dict[str, str]],
) -> list[dict[str, Any]]:
    soup = read_zim_soup(zim, "性格")
    target_table = None
    for tbl in soup.find_all("table"):
        first_row = tbl.find("tr")
        if not first_row:
            continue
        headers = [to_simp(c.get_text(" ", strip=True)) for c in first_row.find_all(["th", "td"])]
        if len(headers) >= 7 and "性格" in headers[0] and "提高的能力" in headers[3]:
            target_table = tbl
            break

    if target_table is None:
        raise RuntimeError("未在 52poke「性格」条目中找到 25 性格主表。")

    natures: list[dict[str, Any]] = []
    for tr in target_table.find_all("tr")[1:]:
        cells = [to_simp(c.get_text(" ", strip=True)) for c in tr.find_all(["th", "td"])]
        if len(cells) < 7:
            continue
        name_zh = cells[0]
        name_ja = cells[1]
        name_en = cells[2]
        inc_stat = parse_stat_cell(cells[3])
        dec_stat = parse_stat_cell(cells[4])
        fav_flavor = parse_flavor_cell(cells[5])
        dis_flavor = parse_flavor_cell(cells[6])
        is_neutral = inc_stat is None and dec_stat is None

        confused_berry = (
            flavor_to_berry[dis_flavor]["confusedBerry"]
            if (dis_flavor is not None and dis_flavor in flavor_to_berry)
            else None
        )
        mint_name_zh = "认真薄荷" if is_neutral else f"{name_zh}薄荷"

        natures.append({
            "id": name_en.lower(),
            "nameZh": name_zh,
            "nameJa": name_ja,
            "nameEn": name_en,
            "increasedStat": inc_stat,
            "decreasedStat": dec_stat,
            "isNeutral": is_neutral,
            "favoriteFlavor": fav_flavor,
            "dislikedFlavor": dis_flavor,
            "confusedBerry": confused_berry,
            "mintNameZh": mint_name_zh,
        })

    return natures


def extract_mint_official_desc(
    zim: Archive,
    mint_name_zh: str,
    inc_stat: str | None,
    dec_stat: str | None,
) -> str:
    """从薄荷单页提取官方简明描述，必要时回退为标准规范句式。"""
    try:
        soup = read_zim_soup(zim, f"{mint_name_zh}（道具）")
        for el in soup.find_all(["td", "p", "li"]):
            txt = to_simp(el.get_text(" ", strip=True))
            if "宝可梦闻了这种薄荷之后" in txt and 12 <= len(txt) <= 60:
                return txt
    except KeyError:
        pass

    if inc_stat is None or dec_stat is None:
        return "宝可梦闻了这种薄荷之后，攻击、防御、特攻、特防和速度能均衡成长（无能力修正）。"
    return (
        f"宝可梦闻了这种薄荷之后，{STAT_KEY_TO_ZH[inc_stat]}容易提高（+10%），"
        f"{STAT_KEY_TO_ZH[dec_stat]}难以提高（-10%）。"
    )


def extract_mints(zim: Archive, natures: list[dict[str, Any]]) -> list[dict[str, Any]]:
    soup = read_zim_soup(zim, "薄荷")
    target_table = None
    for tbl in soup.find_all("table"):
        first_row = tbl.find("tr")
        if not first_row:
            continue
        headers = [to_simp(c.get_text(" ", strip=True)) for c in first_row.find_all(["th", "td"])]
        if len(headers) >= 5 and "薄荷" in headers[0] and "提高的能力" in headers[3]:
            target_table = tbl
            break

    if target_table is None:
        raise RuntimeError("未在 52poke「薄荷」条目中找到 21 种薄荷主表。")

    natures_by_mint: dict[str, list[str]] = {}
    for n in natures:
        natures_by_mint.setdefault(n["mintNameZh"], []).append(n["nameZh"])

    mints: list[dict[str, Any]] = []
    for tr in target_table.find_all("tr")[1:]:
        cells = [to_simp(c.get_text(" ", strip=True)) for c in tr.find_all(["th", "td"])]
        if len(cells) < 5:
            continue
        name_zh = cells[0]
        name_ja = cells[1]
        name_en = cells[2]
        inc_stat = parse_stat_cell(cells[3])
        dec_stat = parse_stat_cell(cells[4])
        corresponding = natures_by_mint.get(name_zh, [])
        desc = extract_mint_official_desc(zim, name_zh, inc_stat, dec_stat)

        mints.append({
            "nameZh": name_zh,
            "nameJa": name_ja,
            "nameEn": name_en,
            "increasedStat": inc_stat,
            "decreasedStat": dec_stat,
            "correspondingNatures": corresponding,
            "description": desc,
        })

    return mints


def validate_dataset(dataset: dict[str, Any], stat_to_flavor: dict[str, str]) -> None:
    """严格自检断言：25 性格、21 薄荷、5×5 全覆盖、口味与混乱果完全一致。"""
    natures: list[dict[str, Any]] = dataset["natures"]
    mints: list[dict[str, Any]] = dataset["mints"]
    flavors: list[dict[str, Any]] = dataset["flavors"]

    # 1. 数量与唯一性
    assert len(natures) == 25, f"期望 25 种性格，实际 {len(natures)}"
    assert len(mints) == 21, f"期望 21 种薄荷，实际 {len(mints)}"
    assert len(flavors) == 5, f"期望 5 种口味，实际 {len(flavors)}"

    assert len({n["id"] for n in natures}) == 25, "性格 id 存在重复"
    assert len({n["nameZh"] for n in natures}) == 25, "性格中文名存在重复"
    assert len({n["nameJa"] for n in natures}) == 25, "性格日文名存在重复"
    assert len({n["nameEn"] for n in natures}) == 25, "性格英文名存在重复"
    assert len({m["nameZh"] for m in mints}) == 21, "薄荷中文名存在重复"
    assert len({m["nameEn"] for m in mints}) == 21, "薄荷英文名存在重复"

    # 严防繁体字符残留
    forbidden_trad = set("頑內斂溫膽靜樂閒馬順謹執奮澀擊禦異亂無響")
    for n in natures:
        assert not (set(n["nameZh"]) & forbidden_trad), f"性格名存在繁体残留: {n['nameZh']}"
    for m in mints:
        assert not (set(m["nameZh"]) & forbidden_trad), f"薄荷名存在繁体残留: {m['nameZh']}"

    # 2. 5 中性 + 20 修正，5×5 全覆盖无缺漏
    neutrals = [n for n in natures if n["isNeutral"]]
    modified = [n for n in natures if not n["isNeutral"]]
    assert len(neutrals) == 5, f"期望 5 种中性性格，实际 {len(neutrals)}"
    assert len(modified) == 20, f"期望 20 种修正性格，实际 {len(modified)}"
    assert [n["nameZh"] for n in neutrals] == NEUTRAL_DIAGONAL_ORDER, (
        f"5 种中性性格顺序异常: {[n['nameZh'] for n in neutrals]}"
    )

    for n in neutrals:
        assert n["increasedStat"] is None
        assert n["decreasedStat"] is None
        assert n["favoriteFlavor"] is None
        assert n["dislikedFlavor"] is None
        assert n["confusedBerry"] is None
        assert n["mintNameZh"] == "认真薄荷"

    expected_pairs = {(up, down) for up in STAT_ORDER for down in STAT_ORDER if up != down}
    actual_pairs: set[tuple[str, str]] = set()
    flavor_berry_lookup = {f["flavor"]: f["confusedBerry"] for f in flavors}

    expected_berry_by_flavor = {
        "辣": "勿花果",
        "涩": "异奇果",
        "甜": "芒芒果",
        "苦": "乐芭果",
        "酸": "芭亚果",
    }
    assert flavor_berry_lookup == expected_berry_by_flavor, (
        f"混乱果映射异常: {flavor_berry_lookup}"
    )

    for n in modified:
        up = n["increasedStat"]
        down = n["decreasedStat"]
        assert up in STAT_ORDER and down in STAT_ORDER and up != down, f"异常修正能力: {n}"
        pair = (up, down)
        assert pair not in actual_pairs, f"重复的 5×5 能力组合: {pair}"
        actual_pairs.add(pair)

        assert n["favoriteFlavor"] == stat_to_flavor[up], f"喜好口味不匹配: {n}"
        assert n["dislikedFlavor"] == stat_to_flavor[down], f"讨厌口味不匹配: {n}"
        assert n["confusedBerry"] == expected_berry_by_flavor[n["dislikedFlavor"]], (
            f"混乱树果不匹配: {n}"
        )
        assert n["mintNameZh"] == f"{n['nameZh']}薄荷", f"对应薄荷名不匹配: {n}"

    assert actual_pairs == expected_pairs, f"5×5 修正组合缺漏: {expected_pairs - actual_pairs}"

    # 3. 21 种薄荷与 25 种性格双向引用一致
    mint_map = {m["nameZh"]: m for m in mints}
    for n in natures:
        m = mint_map.get(n["mintNameZh"])
        assert m is not None, f"性格 {n['nameZh']} 对应的薄荷缺失: {n['mintNameZh']}"
        assert n["nameZh"] in m["correspondingNatures"], (
            f"薄荷 {m['nameZh']} 未反链性格 {n['nameZh']}"
        )
        assert m["increasedStat"] == n["increasedStat"], f"薄荷提升能力与性格不一致: {m}"
        assert m["decreasedStat"] == n["decreasedStat"], f"薄荷降低能力与性格不一致: {m}"

    serious_mint = mint_map["认真薄荷"]
    assert serious_mint["increasedStat"] is None and serious_mint["decreasedStat"] is None
    assert set(serious_mint["correspondingNatures"]) == set(NEUTRAL_DIAGONAL_ORDER)
    assert len(serious_mint["correspondingNatures"]) == 5

    for m in mints:
        assert m["nameZh"] and m["nameJa"] and m["nameEn"] and m["description"]
        if m["nameZh"] != "认真薄荷":
            assert len(m["correspondingNatures"]) == 1, f"修正薄荷应仅对应 1 种性格: {m}"


def main() -> None:
    zim_path = find_zim_path(WIKI_DATA_DIR)
    print(f"[build_natures_data] 读取离线归档: {zim_path}")
    zim = Archive(str(zim_path))

    flavor_to_berry, stat_to_flavor = extract_flavor_to_berry_map(zim)
    natures = extract_natures(zim, flavor_to_berry)
    mints = extract_mints(zim, natures)

    flavors = [
        {
            "flavor": stat_to_flavor[stat],
            "stat": stat,
            "confusedBerry": flavor_to_berry[stat_to_flavor[stat]]["confusedBerry"],
            "berryEn": flavor_to_berry[stat_to_flavor[stat]]["berryEn"],
        }
        for stat in STAT_ORDER
    ]

    dataset: dict[str, Any] = {
        "version": 1,
        "source": "52poke-wiki",
        "archiveDate": ARCHIVE_DATE,
        "statOrder": STAT_ORDER,
        "mintNote": (
            "薄荷仅改变宝可梦能力值的 +10% / -10% 成长修正，不会改变其原本性格；"
            "讨厌的树果口味（半血混乱果判定）与携带不变之石孵蛋遗传仍以最初原生性格为准。"
        ),
        "flavors": flavors,
        "natures": natures,
        "mints": mints,
    }

    validate_dataset(dataset, stat_to_flavor)

    OUT_NATURES_PATH.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(dataset, ensure_ascii=False, separators=(",", ":"))
    OUT_NATURES_PATH.write_text(serialized + "\n", encoding="utf-8")

    size_bytes = OUT_NATURES_PATH.stat().st_size
    assert size_bytes < 15 * 1024, f"输出文件过大: {size_bytes} bytes (目标 < 15 KB)"

    print(
        f"[build_natures_data] 自检全部通过！已写入 {OUT_NATURES_PATH} "
        f"({size_bytes:,} bytes / {size_bytes / 1024:.2f} KB)："
        f"{len(natures)} 种性格（5 中性 + 20 修正），{len(mints)} 种薄荷，{len(flavors)} 种口味与混乱树果。"
    )


if __name__ == "__main__":
    main()
