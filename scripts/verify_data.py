#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 public/data/ 下抽取的 1025 只全国图鉴 JSON 数据质量与契约一致性。"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"
POKEMON_DIR = DATA_DIR / "pokemon"
INDEX_PATH = DATA_DIR / "pokedex-index.json"
META_PATH = DATA_DIR / "meta.json"

STANDARD_TYPES = {
    "一般", "火", "水", "电", "草", "冰",
    "格斗", "毒", "地面", "飞行", "超能力", "虫",
    "岩石", "幽灵", "龙", "恶", "钢", "妖精",
}
JUNK_RE = re.compile(r"(\{\{\{|\}\}\}|表达式错误|表達式錯誤|#invoke:|UNIQ--)")
SPOT_CHECK_IDS = ["0001", "0025", "0037", "0133", "0384", "0658", "1025"]
EXPECTED_TOTAL = 1025


def scan_junk(obj, path="") -> list[str]:
    hits = []
    if isinstance(obj, str):
        if JUNK_RE.search(obj):
            hits.append(f"{path}: {obj[:80]!r}")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            hits.extend(scan_junk(v, f"{path}.{k}"))
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            hits.extend(scan_junk(item, f"{path}[{idx}]"))
    return hits


def main() -> int:
    errors: list[str] = []

    if not META_PATH.exists():
        print("FAIL: meta.json 不存在")
        return 1
    meta = json.loads(META_PATH.read_text(encoding="utf-8"))
    if meta.get("total") != EXPECTED_TOTAL:
        errors.append(f"meta.total={meta.get('total')} != {EXPECTED_TOTAL}")
    if meta.get("archiveDate") != "2026-09-27":
        errors.append(f"meta.archiveDate={meta.get('archiveDate')}")

    if not INDEX_PATH.exists():
        print("FAIL: pokedex-index.json 不存在")
        return 1
    index_data = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    if len(index_data) != EXPECTED_TOTAL:
        errors.append(f"pokedex-index.json 数量={len(index_data)} != {EXPECTED_TOTAL}")

    ids = [item.get("id") for item in index_data]
    expected_ids = list(range(1, EXPECTED_TOTAL + 1))
    if ids != expected_ids:
        missing = sorted(set(expected_ids) - set(ids))
        dups = len(ids) - len(set(ids))
        errors.append(f"id 不连续或重复: missing={missing[:10]}, dups={dups}")

    gens = {item.get("generation") for item in index_data}
    if gens != set(range(1, 10)):
        errors.append(f"世代未全覆盖: {sorted(gens)}")

    json_files = sorted(POKEMON_DIR.glob("*.json"))
    if len(json_files) != EXPECTED_TOTAL:
        errors.append(f"public/data/pokemon/*.json 数量={len(json_files)} != {EXPECTED_TOTAL}")

    # 字段覆盖率统计
    fields = [
        "baseStats",
        "typeEffectiveness",
        "availability",
        "flavorTexts",
        "moves",
        "abilities",
        "category",
        "height",
        "weight",
        "bodyShape",
        "genderRatio",
        "regionalDex",
        "eggGroups",
        "evolutionNodes",
        "loreNames",
        "loreOrigin",
        "loreTrivia",
        "loreAnime",
        "loreSpinOff",
    ]
    present = {f: 0 for f in fields}
    missing_samples: dict[str, list[str]] = {f: [] for f in fields}
    bad_types: list[str] = []
    bad_slugs: list[str] = []
    bad_eff_keys: list[str] = []
    bad_lore_names: list[str] = []
    junk_hits: list[str] = []
    total_evo_nodes = 0
    resolved_evo_nodes = 0
    total_moves = 0
    total_bytes = INDEX_PATH.stat().st_size + META_PATH.stat().st_size
    regional_forms_total = 0

    for item in index_data:
        pid = item["paddedId"]
        label = f"#{pid} {item['nameZh']}"
        for t in item.get("types", []):
            if t not in STANDARD_TYPES:
                bad_types.append(f"{label}: {t!r}")
        if not item.get("types"):
            bad_types.append(f"{label}: empty types")
        slug = item.get("slug", "")
        if not slug or not re.fullmatch(r"[a-z0-9]+", slug):
            bad_slugs.append(f"{label}: {slug!r}")
        regional_forms_total += len(item.get("regionalForms", []))
        for rf in item.get("regionalForms", []):
            for t in rf.get("types", []):
                if t not in STANDARD_TYPES:
                    bad_types.append(f"{label} ({rf.get('name')}): {t!r}")

        pfile = POKEMON_DIR / f"{pid}.json"
        if not pfile.exists():
            errors.append(f"缺少单精灵文件: {pfile.name}")
            continue
        total_bytes += pfile.stat().st_size
        detail = json.loads(pfile.read_text(encoding="utf-8"))

        # 扫描模板残渣
        jh = scan_junk(detail, pid)
        if jh:
            junk_hits.extend(jh[:3])

        checks = {
            "baseStats": detail.get("baseStats", {}).get("total", 0) > 0 and bool(detail.get("battle", {}).get("baseStatsSets")),
            "typeEffectiveness": bool(detail.get("battle", {}).get("typeEffectivenessSets")),
            "availability": bool(detail.get("distributions", {}).get("availabilityByGen")),
            "flavorTexts": bool(detail.get("distributions", {}).get("flavorTextsByGen")),
            "moves": bool(detail.get("movesByGen")),
            "abilities": bool(detail.get("abilities")),
            "category": bool(detail.get("category")),
            "height": bool(detail.get("profile", {}).get("height")),
            "weight": bool(detail.get("profile", {}).get("weight")),
            "bodyShape": bool(detail.get("profile", {}).get("bodyShape")),
            "genderRatio": bool(detail.get("profile", {}).get("genderRatio")),
            "regionalDex": bool(detail.get("regionalDex")),
            "eggGroups": bool(detail.get("profile", {}).get("eggGroups")),
            "evolutionNodes": bool(detail.get("evolution", {}).get("nodes")),
            "loreNames": bool(detail.get("lore", {}).get("names")),
            "loreOrigin": bool(detail.get("lore", {}).get("origin")),
            "loreTrivia": bool(detail.get("lore", {}).get("trivia")),
            "loreAnime": bool(detail.get("lore", {}).get("anime")),
            "loreSpinOff": bool(detail.get("lore", {}).get("spinOff")),
        }
        for f, ok in checks.items():
            if ok:
                present[f] += 1
            elif len(missing_samples[f]) < 15:
                missing_samples[f].append(label)

        # 检查属性相性键与取值
        for es in detail.get("battle", {}).get("typeEffectivenessSets", []):
            mkeys = set(es.get("multipliers", {}).keys())
            if mkeys != STANDARD_TYPES:
                if len(bad_eff_keys) < 10:
                    bad_eff_keys.append(f"{label} [{es.get('label')}]: 缺 {STANDARD_TYPES - mkeys} 多 {mkeys - STANDARD_TYPES}")
            for k, v in es.get("multipliers", {}).items():
                # 允许基础倍率以及干燥皮肤/厚脂肪/坚硬岩石/过滤/毛茸茸等特性修正后的合法倍率
                valid_mults = (0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 8)
                if not isinstance(v, (int, float)) or v not in valid_mults:
                    if len(bad_eff_keys) < 10:
                        bad_eff_keys.append(f"{label} [{es.get('label')}]: {k}={v!r}")

        # 检查多语言命名表是否有错位/折叠按钮残渣/繁简重复
        for nm in detail.get("lore", {}).get("names", []):
            lg = nm.get("language", "")
            nv = nm.get("name", "")
            if not lg or not nv or nv == lg or (nv.endswith("文") and lg.endswith("文") and len(nv) <= 6):
                if len(bad_lore_names) < 12:
                    bad_lore_names.append(f"{label}: name==lang ({lg!r}/{nv!r})")
            elif any(tok in lg or tok in nv for tok in ("显示更多", "顯示更多", "▼", "▲")):
                if len(bad_lore_names) < 12:
                    bad_lore_names.append(f"{label}: fold-junk ({lg!r}/{nv!r})")
            elif lg.startswith("中文"):
                ps = nv.split()
                if len(ps) == 2 and (ps[0] == ps[1] or ps[0].replace("種", "种").replace("寶", "宝").replace("夢", "梦").replace("龜", "龟").replace("龍", "龙").replace("鳥", "鸟").replace("電", "电").replace("鐵", "铁").replace("雙", "双").replace("頭", "头").replace("魚", "鱼").replace("貓", "猫") == ps[1]):
                    if len(bad_lore_names) < 12:
                        bad_lore_names.append(f"{label}: dup-zh ({lg!r}/{nv!r})")

        # 统计进化节点 targetId 命中
        for n in detail.get("evolution", {}).get("nodes", []):
            total_evo_nodes += 1
            tid = n.get("targetId")
            if isinstance(tid, int) and 1 <= tid <= 1025:
                resolved_evo_nodes += 1

        # 统计招式数量
        for g_obj in detail.get("movesByGen", {}).values():
            for bucket in ("levelUp", "tm", "egg", "tutor"):
                total_moves += len(g_obj.get(bucket, []))

    print("=" * 68)
    print(f"数据集总览: 索引={len(index_data)}, 文件={len(json_files)}, 地区形态={regional_forms_total}")
    print(f"总体积: {total_bytes / (1024 * 1024):.2f} MB (index={INDEX_PATH.stat().st_size / 1024:.1f} KB)")
    print(f"世代分布: {meta.get('countsByGen')}")
    print(f"进化节点总数: {total_evo_nodes}, targetId 命中: {resolved_evo_nodes} ({resolved_evo_nodes / max(1, total_evo_nodes) * 100:.2f}%)")
    print(f"招式条目总计（含分世代/多游戏）: {total_moves}")
    print("-" * 68)
    print("字段覆盖率:")
    core_fields = {"baseStats", "typeEffectiveness", "availability", "flavorTexts", "moves"}
    for f in fields:
        cnt = present[f]
        rate = cnt / EXPECTED_TOTAL * 100
        miss = EXPECTED_TOTAL - cnt
        flag = ""
        if f in core_fields and rate < 95.0:
            flag = "  [FAIL <95%]"
            errors.append(f"核心字段 {f} 覆盖率过低: {rate:.2f}% ({cnt}/{EXPECTED_TOTAL})")
        print(f"  {f:<20} {cnt:>4}/{EXPECTED_TOTAL} ({rate:>6.2f}%)  缺失={miss}{flag}")
        if miss > 0 and (f in core_fields or miss <= 15 or f in ("bodyShape", "genderRatio", "abilities")):
            print(f"      缺失样本: {', '.join(missing_samples[f][:10])}")

    print("-" * 68)
    if bad_types:
        errors.append(f"非法属性 ({len(bad_types)}): {bad_types[:8]}")
        print(f"非法属性样本: {bad_types[:10]}")
    if bad_slugs:
        errors.append(f"非法 slug ({len(bad_slugs)}): {bad_slugs[:8]}")
        print(f"非法 slug 样本: {bad_slugs[:10]}")
    if bad_eff_keys:
        print(f"属性相性键/值告警 ({len(bad_eff_keys)}): {bad_eff_keys[:8]}")
    if bad_lore_names:
        errors.append(f"多语言命名表异常 ({len(bad_lore_names)}): {bad_lore_names[:8]}")
        print(f"多语言命名表异常样本: {bad_lore_names[:10]}")
    else:
        print("多语言命名表检查: 0 异常（无 name==lang / 折叠残渣 / 中文重复）")
    if junk_hits:
        errors.append(f"发现模板残渣 ({len(junk_hits)}): {junk_hits[:8]}")
        print(f"模板残渣样本: {junk_hits[:10]}")
    else:
        print("模板残渣扫描: 0 处")

    print("-" * 68)
    print("重点样本抽检:")
    for pid in SPOT_CHECK_IDS:
        pfile = POKEMON_DIR / f"{pid}.json"
        if not pfile.exists():
            print(f"  #{pid}: 缺失!")
            continue
        d = json.loads(pfile.read_text(encoding="utf-8"))
        bs = d["baseStats"]
        mv_gens = sorted(d["movesByGen"].keys(), key=int)
        mv_cnt = sum(
            len(g[b]) for g in d["movesByGen"].values() for b in ("levelUp", "tm", "egg", "tutor")
        )
        evo_str = " -> ".join(
            f"{n['name']}[id={n.get('targetId')},s={n['stage']}{',' + n['form'] if n.get('form') else ''}]"
            for n in d["evolution"]["nodes"]
        )
        print(f"  #{pid} {d['nameZh']} ({d['nameJa']} / {d['nameEn']} / slug={d['slug']}) Gen{d['generation']} {d['types']}")
        print(f"     分类={d['category']} 特性={d['abilities']} 标签={d['tags']}")
        print(f"     地区形态={[(rf['name'], rf['types']) for rf in d['regionalForms']]}")
        print(f"     种族值={bs['hp']}/{bs['atk']}/{bs['def']}/{bs['spa']}/{bs['spd']}/{bs['spe']} (总{bs['total']}, 共{len(d['battle']['baseStatsSets'])}组)")
        print(f"     属性相性={len(d['battle']['typeEffectivenessSets'])}组, 携带物品={len(d['battle']['heldItems'])}条, 地区图鉴={len(d['distributions']['regionalDexList'])}条")
        print(f"     身高={d['profile']['height']} 体重={d['profile']['weight']} 体形={d['profile']['bodyShape']} 性别={d['profile']['genderRatio']} 蛋群={d['profile']['eggGroups']}")
        print(f"     获得方式={len(d['distributions']['availabilityByGen'])}世代, 图鉴介绍={len(d['distributions']['flavorTextsByGen'])}世代, 招式表={mv_gens} (共{mv_cnt}条)")
        print(f"     进化={evo_str[:160]}")
        print(f"     百科: 动画={len(d['lore']['anime'])}, 旁支={len(d['lore']['spinOff'])}, 命名={len(d['lore']['names'])}, 原型={len(d['lore']['origin'])}, 细节={len(d['lore']['trivia'])}")

    print("=" * 68)
    if errors:
        print("校验结果: FAIL")
        for e in errors:
            print(f"  - {e}")
        return 1
    print("校验结果: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
