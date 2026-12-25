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

    print("-" * 68)
    # 校验 abilities.json
    abilities_path = DATA_DIR / "abilities.json"
    forms_media_path = DATA_DIR / "forms-media-ids.json"
    catalog_path = ROOT_DIR / "scripts" / "pokeapi_forms_catalog.json"
    ab_map: dict[str, dict] = {}
    if not abilities_path.exists():
        errors.append("缺少 public/data/abilities.json")
    else:
        abilities = json.loads(abilities_path.read_text(encoding="utf-8"))
        ab_junk = scan_junk(abilities, "abilities")
        if ab_junk:
            errors.append(f"abilities.json 含模板残渣: {ab_junk[:5]}")
        no_desc = [a["nameZh"] for a in abilities if not a.get("shortDesc") and not a.get("battleEffects")]
        no_holders = [a["nameZh"] for a in abilities if not a.get("holders")]
        ab_map = {a["nameZh"]: a for a in abilities}
        print(f"特性百科 (abilities.json): {len(abilities)} 项 | 无简述与详述={len(no_desc)} | 无 holders={len(no_holders)}")
        if len(abilities) < 310:
            errors.append(f"abilities.json 数量过少: {len(abilities)}")
        if no_desc:
            errors.append(f"特性缺描述: {no_desc[:10]}")
        if no_holders:
            print(f"  提示: 无 holders 特性 ({len(no_holders)}): {no_holders[:12]}")

    # 校验 forms-media-ids.json 与未映射清单
    valid_cat_ids = set()
    if catalog_path.exists():
        valid_cat_ids = {r["id"] for r in json.loads(catalog_path.read_text(encoding="utf-8"))}

    multi_species = 0
    extra_forms = 0
    mapped_extra = 0
    unmapped_forms: list[str] = []
    if not forms_media_path.exists():
        errors.append("缺少 public/data/forms-media-ids.json")
    else:
        fm = json.loads(forms_media_path.read_text(encoding="utf-8"))
        fm_ids = fm.get("mediaIds", [])
        if valid_cat_ids:
            bad_fm = [x for x in fm_ids if x not in valid_cat_ids]
            if bad_fm:
                errors.append(f"forms-media-ids.json 含无效 PokeAPI ID: {bad_fm[:10]}")
        print(f"多形态媒体映射 (forms-media-ids.json): {fm.get('count')} 个独立 mediaId (id>1025)")

    for item in index_data:
        pid = item["paddedId"]
        d = json.loads((POKEMON_DIR / f"{pid}.json").read_text(encoding="utf-8"))
        forms = d.get("forms") or []
        if len(forms) > 1:
            multi_species += 1
            for f in forms[1:]:
                extra_forms += 1
                if f.get("hasDistinctMedia") and f.get("mediaId", 0) > 1025:
                    mapped_extra += 1
                else:
                    unmapped_forms.append(f"#{pid} {d['nameZh']} - {f.get('name')} ({f.get('kind')})")
    unmapped_rate = (len(unmapped_forms) / max(1, extra_forms)) * 100
    print(f"多形态统计: 物种={multi_species}, 额外形态={extra_forms}, 已映射独立 mediaId={mapped_extra} ({100 - unmapped_rate:.2f}%), 未映射={len(unmapped_forms)} ({unmapped_rate:.2f}%)")
    if unmapped_forms:
        print(f"  未映射清单 ({len(unmapped_forms)}): {', '.join(unmapped_forms)}")

    # 重点多形态与特性断言
    print("-" * 68)
    print("重点多形态/特性断言:")

    def _load(pid_str: str) -> dict:
        return json.loads((POKEMON_DIR / f"{pid_str}.json").read_text(encoding="utf-8"))

    def _assert(cond: bool, msg: str) -> None:
        if cond:
            print(f"  [OK] {msg}")
        else:
            errors.append(f"断言失败: {msg}")
            print(f"  [FAIL] {msg}")

    # #0706 黏美龙
    d706 = _load("0706")
    f706_def = next((f for f in d706.get("forms", []) if f["key"] == "default"), {})
    f706_h = next((f for f in d706.get("forms", []) if f.get("mediaId") == 10242), {})
    _assert(
        bool(f706_def) and f706_def.get("types") == ["龙"] and "龙宝可梦" in f706_def.get("category", "")
        and f706_def.get("height") == "2.0m" and f706_def.get("weight") == "150.5kg"
        and {"食草", "湿润之躯", "黏滑"}.issubset({a["name"] for a in f706_def.get("abilitiesDetail", [])}),
        f"#0706 默认黏美龙: {f706_def.get('types')} / {f706_def.get('category')} / {f706_def.get('height')} / {f706_def.get('weight')}",
    )
    _assert(
        bool(f706_h) and f706_h.get("types") == ["钢", "龙"] and "窝壳" in f706_h.get("category", "")
        and f706_h.get("height") == "1.7m" and f706_h.get("weight") == "334.1kg"
        and {"食草", "硬壳盔甲", "黏滑"}.issubset({a["name"] for a in f706_h.get("abilitiesDetail", [])}),
        f"#0706 洗翠黏美龙(10242): {f706_h.get('types')} / {f706_h.get('category')} / {f706_h.get('height')} / {f706_h.get('weight')} / {[a['name'] for a in f706_h.get('abilitiesDetail', [])]}",
    )

    # #0006 喷火龙
    d006 = _load("0006")
    m006 = {f.get("mediaId"): f for f in d006.get("forms", [])}
    _assert(
        6 in m006 and 10034 in m006 and 10035 in m006 and 10196 in m006
        and m006[10034]["types"] == ["火", "龙"] and "硬爪" in [a["name"] for a in m006[10034]["abilitiesDetail"]]
        and m006[10035]["types"] == ["火", "飞行"] and "日照" in [a["name"] for a in m006[10035]["abilitiesDetail"]],
        f"#0006 喷火龙 4 形态: {[(f['name'], f['mediaId'], f['types']) for f in d006.get('forms', [])]}",
    )

    # #0037 六尾
    d037 = _load("0037")
    m037 = {f.get("mediaId"): f for f in d037.get("forms", [])}
    _assert(
        37 in m037 and 10103 in m037
        and m037[37]["types"] == ["火"] and {"引火", "日照"}.issubset({a["name"] for a in m037[37]["abilitiesDetail"]})
        and m037[10103]["types"] == ["冰"] and {"雪隐", "降雪"}.issubset({a["name"] for a in m037[10103]["abilitiesDetail"]}),
        f"#0037 六尾 2 形态: {[(f['name'], f['mediaId'], f['types'], [a['name'] for a in f['abilitiesDetail']]) for f in d037.get('forms', [])]}",
    )

    # #0479 洛托姆
    d479 = _load("0479")
    ids479 = {f.get("mediaId") for f in d479.get("forms", [])}
    _assert(
        len(d479.get("forms", [])) == 6 and {479, 10008, 10009, 10010, 10011, 10012}.issubset(ids479),
        f"#0479 洛托姆 6 形态 mediaIds={sorted(ids479)}",
    )

    # #1017 厄诡椪
    d1017 = _load("1017")
    ids1017 = {f.get("mediaId") for f in d1017.get("forms", [])}
    _assert(
        len(d1017.get("forms", [])) == 4 and {1017, 10273, 10274, 10275}.issubset(ids1017),
        f"#1017 厄诡椪 4 形态 mediaIds={sorted(ids1017)}",
    )

    # #1024 太乐巴戈斯
    d1024 = _load("1024")
    ids1024 = {f.get("mediaId") for f in d1024.get("forms", [])}
    _assert(
        len(d1024.get("forms", [])) == 3 and {1024, 10276, 10277}.issubset(ids1024),
        f"#1024 太乐巴戈斯 3 形态 mediaIds={sorted(ids1024)}",
    )

    # #0697 怪颚龙 + 特性详述
    d697 = _load("0697")
    abs697 = {(a["name"], a["isHidden"]) for a in d697.get("profile", {}).get("abilitiesDetail", [])}
    ab_sj = ab_map.get("强壮之颚", {})
    ab_rh = ab_map.get("坚硬脑袋", {})
    _assert(
        ("强壮之颚", False) in abs697 and ("坚硬脑袋", True) in abs697
        and bool(ab_sj.get("battleEffects")) and bool(ab_rh.get("battleEffects")),
        f"#0697 怪颚龙特性={sorted(abs697)} | 强壮之颚详述={len(ab_sj.get('battleEffects', []))}段, 坚硬脑袋详述={len(ab_rh.get('battleEffects', []))}段",
    )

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
