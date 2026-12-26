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
            for bucket in ("levelUp", "tm", "egg", "tutor", "preEvo"):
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
            len(g.get(b, [])) for g in d["movesByGen"].values() for b in ("levelUp", "tm", "egg", "tutor", "preEvo")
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

    # 校验 moves.json / move-learnsets.json / egg-parents.json / pokedex-index 蛋群与性别比
    print("-" * 68)
    print("招式百科、倒排索引与蛋亲代校验:")
    moves_path = DATA_DIR / "moves.json"
    learnsets_path = DATA_DIR / "move-learnsets.json"
    egg_parents_path = DATA_DIR / "egg-parents.json"
    version_ghost_re = re.compile(r"(ΩR|αS|US\s*UM|HG\s*SS|FR\s*LG|B2\s*W2|X\s*Y|S\s*M|D\s*P|B\s*W|R\s*S|G\s*S|帅气|美丽|可爱|聪明|强壮)$")

    idx_missing_egg = [f"#{i['paddedId']}" for i in index_data if "eggGroups" not in i or "genderRatio" not in i]
    _assert(
        len(idx_missing_egg) == 0,
        f"pokedex-index.json 含 eggGroups 与 genderRatio 字段 (1025/1025), 缺失={len(idx_missing_egg)}",
    )
    idx_egg_nonempty = sum(1 for i in index_data if i.get("eggGroups"))
    idx_gr_nonempty = sum(1 for i in index_data if i.get("genderRatio"))
    print(f"  pokedex-index 蛋群非空={idx_egg_nonempty}/{EXPECTED_TOTAL}, 性别比非空={idx_gr_nonempty}/{EXPECTED_TOTAL}")

    valid_move_ids: set[int] = set()
    if not moves_path.exists():
        errors.append("缺少 public/data/moves.json")
    else:
        moves_data = json.loads(moves_path.read_text(encoding="utf-8"))
        mv_junk = scan_junk(moves_data, "moves")
        if mv_junk:
            errors.append(f"moves.json 含模板残渣 ({len(mv_junk)}): {mv_junk[:5]}")
        mv_names = [m.get("nameZh", "") for m in moves_data]
        dup_names = sorted({n for n in mv_names if mv_names.count(n) > 1})
        valid_move_ids = {m["id"] for m in moves_data if isinstance(m.get("id"), int)}
        official_ids = {m["id"] for m in moves_data if isinstance(m.get("id"), int) and 1 <= m["id"] <= 920}
        # 18 组物理/特殊 Z 招式已合并（每组保留偶数编号 622,624,...,656），检查 920 官方覆盖
        merged_odd_z = set(range(623, 658, 2))
        missing_official = sorted((set(range(1, 921)) - merged_odd_z) - official_ids)
        bad_prio = [m["nameZh"] for m in moves_data if not isinstance(m.get("priority"), int)]
        rel_ab_moves = sum(1 for m in moves_data if m.get("relatedAbilities"))
        ab_linked = sum(1 for a in (json.loads(abilities_path.read_text(encoding="utf-8")) if abilities_path.exists() else []) if a.get("affectedMoves"))
        _assert(len(moves_data) >= 930, f"moves.json 条数={len(moves_data)} (≥930)")
        _assert(len(dup_names) == 0, f"moves.json nameZh 全局唯一, 重复={dup_names[:5]}")
        _assert(len(missing_official) == 0, f"920 官方编号招式覆盖率 100% (合并18组同名Z招式), 缺失={missing_official[:10]}")
        _assert(len(bad_prio) == 0, f"moves.json priority 均为整数, 异常={bad_prio[:5]}")
        _assert(meta.get("movesCount") == len(moves_data), f"meta.movesCount={meta.get('movesCount')} == {len(moves_data)}")
        print(f"  招式关联特性覆盖: 含联动特性招式={rel_ab_moves}/{len(moves_data)}, 含 affectedMoves 特性={ab_linked}")
        # 检查关键旧译别名
        mv_by_zh = {m["nameZh"]: m for m in moves_data}
        alias_checks = [("磷火", "鬼火"), ("空气之刃", "空气斩"), ("咒术", "诅咒"), ("深渊突刺", "地狱突刺"), ("可怕面孔", "鬼面")]
        for canon, old in alias_checks:
            ok = canon in mv_by_zh and old in mv_by_zh[canon].get("aliases", [])
            _assert(ok, f"招式旧译别名映射: {old} -> {canon}")
        throat_chop = mv_by_zh.get("深渊突刺", {})
        no_guard_hits = sum(1 for m in moves_data if "无防守" in m.get("relatedAbilities", []))
        _assert(
            "声音" not in throat_chop.get("tags", [])
            and not ({"隔音", "庞克摇滚", "湿润之声"} & set(throat_chop.get("relatedAbilities", []))),
            f"深渊突刺无声音误标: tags={throat_chop.get('tags')}, relatedAbilities={throat_chop.get('relatedAbilities')}",
        )
        _assert(no_guard_hits == 0, f"moves.json 无 '无防守' 批量噪音关联: 命中={no_guard_hits}")

    if not learnsets_path.exists():
        errors.append("缺少 public/data/move-learnsets.json")
    else:
        ls_data = json.loads(learnsets_path.read_text(encoding="utf-8"))
        by_move = ls_data.get("byMove", {})
        form_keys = ls_data.get("formKeys", [])
        bad_mids = [k for k in by_move.keys() if not k.isdigit() or int(k) not in valid_move_ids]
        bad_tups = 0
        total_tups = 0
        for rows in by_move.values():
            for tup in rows:
                total_tups += 1
                if not (isinstance(tup, list) and len(tup) in (4, 5) and 1 <= tup[0] <= 1025 and 0 <= tup[1] < len(form_keys) and 1 <= tup[2] <= 9 and 1 <= tup[3] <= 31):
                    bad_tups += 1
        _assert(ls_data.get("version") == 1 and form_keys and form_keys[0] == "", f"move-learnsets.json version=1 且 formKeys[0]=='' (共 {len(form_keys)} 个形态键)")
        _assert(len(bad_mids) == 0, f"move-learnsets.json 所有 moveId 均合法, 非法={bad_mids[:5]}")
        _assert(bad_tups == 0, f"move-learnsets.json 元组格式 100% 合法 (总计 {total_tups} 条), 异常={bad_tups}")
        print(f"  move-learnsets.json 体积={learnsets_path.stat().st_size / 1024:.1f} KB")

    # 检查单精灵招式表是否还有带版本后缀的幽灵招式名 & 斗笠菇 preEvo 断言
    ghost_names: list[str] = []
    pre_evo_total = 0
    for item in index_data:
        d = _load(item["paddedId"])
        for g_obj in d.get("movesByGen", {}).values():
            for b in ("levelUp", "tm", "egg", "tutor", "preEvo"):
                for mv in g_obj.get(b, []):
                    if b == "preEvo":
                        pre_evo_total += 1
                    nm = mv.get("name", "")
                    if version_ghost_re.search(nm) and nm not in ("秘密之力",):
                        if len(ghost_names) < 15:
                            ghost_names.append(f"#{item['paddedId']} {nm}")
    _assert(len(ghost_names) == 0, f"单精灵 movesByGen 无版本后缀幽灵招式名, 异常={ghost_names[:10]}")
    d286 = _load("0286")
    g3_pre_286 = [m["name"] for m in d286.get("movesByGen", {}).get("3", {}).get("preEvo", [])]
    _assert("蘑菇孢子" in g3_pre_286, f"斗笠菇 Gen3 preEvo 含蘑菇孢子 (全库 preEvo 总条数={pre_evo_total})")

    if not egg_parents_path.exists():
        errors.append("缺少 public/data/egg-parents.json")
    else:
        ep_data = json.loads(egg_parents_path.read_text(encoding="utf-8"))
        bad_ep = 0
        ep_keys_total = 0
        ep_nonempty = 0
        for pid_s, inner in ep_data.items():
            if not pid_s.isdigit() or not (1 <= int(pid_s) <= 1025):
                bad_ep += 1
                continue
            for gk, rec in inner.items():
                ep_keys_total += 1
                parents = rec.get("parents", [])
                if parents:
                    ep_nonempty += 1
                if any((not isinstance(x, int) or not (1 <= x <= 1025)) for x in parents):
                    bad_ep += 1
        _assert(bad_ep == 0, f"egg-parents.json 所有 pid 与亲代合法 (物种={len(ep_data)}, 招式键={ep_keys_total}, 含亲代={ep_nonempty}), 异常={bad_ep}")
        _assert("1" in ep_data and "133" in ep_data, f"egg-parents.json 含妙蛙种子(#1)与伊布(#133): #1键={len(ep_data.get('1', {}))}, #133键={len(ep_data.get('133', {}))}")
        print(f"  egg-parents.json 体积={egg_parents_path.stat().st_size / 1024:.1f} KB")

    # 校验总索引多形态升级契约与源头数据回归断言
    print("-" * 68)
    print("总索引多形态契约与源头修复回归断言:")
    idx_by_id = {it["id"]: it for it in index_data}
    valid_ab_set = set(ab_map.keys())
    trad_form_re = re.compile(r"[凱陣曉紋晝檔貪飄捨鋒銳腦鰻爭緊癒凍恆淨艷術]")
    valid_form_kinds = {"mega", "gmax", "primal", "regional", "form"}

    # 1. 红线：严禁包含 isFinalEvo
    has_final_evo = [
        it["id"] for it in index_data
        if "isFinalEvo" in it or any("isFinalEvo" in f for f in it.get("forms", []))
    ]
    _assert(len(has_final_evo) == 0, f"pokedex-index.json 不含 isFinalEvo 字段, 命中={has_final_evo[:5]}")

    # 2. 1025 物种 + 224 多形态物种 + 292 额外形态契约完整性、无繁体/无未知特性
    idx_multi_cnt = 0
    idx_extra_forms_cnt = 0
    bad_idx_schema: list[str] = []
    bad_ab_refs: list[str] = []
    unknown_ab_hits: list[str] = []
    trad_name_hits: list[str] = []
    tag_mega_mismatch: list[str] = []

    for it in index_data:
        pid = it["id"]
        d = _load(it["paddedId"])
        d_forms = d.get("forms") or []
        ab_det = it.get("abilitiesDetail")
        if not isinstance(ab_det, dict) or not isinstance(ab_det.get("normal"), list) or not isinstance(ab_det.get("hidden"), list):
            bad_idx_schema.append(f"#{pid} 缺 abilitiesDetail")
        else:
            expected_flat = []
            for a in (*ab_det["normal"], *ab_det["hidden"]):
                if a not in expected_flat:
                    expected_flat.append(a)
            if it.get("abilities") != expected_flat:
                bad_idx_schema.append(f"#{pid} abilities != abilitiesDetail 展平")
            for a in expected_flat:
                if a == "未知":
                    unknown_ab_hits.append(f"#{pid}:default")
                elif valid_ab_set and a not in valid_ab_set:
                    bad_ab_refs.append(f"#{pid}:default:{a}")

        # 核查 defaultFormName
        def_fname = d_forms[0]["name"] if d_forms else it["nameZh"]
        if def_fname != it["nameZh"]:
            if it.get("defaultFormName") != def_fname:
                bad_idx_schema.append(f"#{pid} defaultFormName={it.get('defaultFormName')!r} != {def_fname!r}")
        elif "defaultFormName" in it:
            bad_idx_schema.append(f"#{pid} 多余 defaultFormName")

        # 核查 forms 摘要
        idx_forms = it.get("forms")
        if len(d_forms) > 1:
            idx_multi_cnt += 1
            if not isinstance(idx_forms, list) or len(idx_forms) != len(d_forms) - 1:
                bad_idx_schema.append(f"#{pid} forms 数量不符")
            else:
                idx_extra_forms_cnt += len(idx_forms)
                for f in idx_forms:
                    fk = f.get("key")
                    if not fk or fk == "default" or f.get("kind") not in valid_form_kinds:
                        bad_idx_schema.append(f"#{pid}:{fk} 非法 key/kind")
                    if not f.get("types") or not isinstance(f.get("baseStats"), dict) or f["baseStats"].get("total", 0) <= 0:
                        bad_idx_schema.append(f"#{pid}:{fk} 缺 types/baseStats")
                    fab = f.get("abilities")
                    if not isinstance(fab, dict) or not isinstance(fab.get("normal"), list) or not isinstance(fab.get("hidden"), list):
                        bad_idx_schema.append(f"#{pid}:{fk} 缺 abilities 分组")
                    else:
                        for a in (*fab["normal"], *fab["hidden"]):
                            if a == "未知":
                                unknown_ab_hits.append(f"#{pid}:{fk}")
                            elif valid_ab_set and a not in valid_ab_set:
                                bad_ab_refs.append(f"#{pid}:{fk}:{a}")
                    if trad_form_re.search(f.get("name", "")):
                        trad_name_hits.append(f"#{pid}:{fk}:{f.get('name')}")
        else:
            if idx_forms is not None:
                bad_idx_schema.append(f"#{pid} 单形态不应含 forms")

        for df in d_forms:
            if trad_form_re.search(df.get("name", "")):
                trad_name_hits.append(f"detail#{pid}:{df['key']}:{df['name']}")
            for a in df.get("abilitiesDetail", []):
                an = a.get("name", "")
                if an == "未知":
                    unknown_ab_hits.append(f"detail#{pid}:{df['key']}")
                elif valid_ab_set and an not in valid_ab_set:
                    bad_ab_refs.append(f"detail#{pid}:{df['key']}:{an}")

        has_mega = any(df.get("kind") == "mega" for df in d_forms)
        if has_mega != ("有超级进化" in it.get("tags", [])):
            tag_mega_mismatch.append(f"#{pid} {it['nameZh']}")

    _assert(len(bad_idx_schema) == 0, f"pokedex-index.json 新契约字段完整 (多形态物种={idx_multi_cnt}, 额外形态={idx_extra_forms_cnt}), 异常={bad_idx_schema[:5]}")
    _assert(idx_multi_cnt == 224 and idx_extra_forms_cnt == 292, f"多形态计数准确: 224 物种 / 292 额外形态 (实际 {idx_multi_cnt}/{idx_extra_forms_cnt})")
    _assert(len(unknown_ab_hits) == 0, f"全库无 '未知' 占位特性进入索引与详情, 命中={unknown_ab_hits[:5]}")
    _assert(len(bad_ab_refs) == 0, f"全库特性名 100% 简体归一化并匹配 abilities.json, 异常={bad_ab_refs[:8]}")
    _assert(len(trad_name_hits) == 0, f"全库形态名无繁体残留, 异常={trad_name_hits[:8]}")
    _assert(len(tag_mega_mismatch) == 0 and "有超级进化" not in idx_by_id[382]["tags"] and "有超级进化" not in idx_by_id[383]["tags"], f"标签 '有超级进化' 与实测 Mega 形态 100% 一致（已移除 #382/#383 误标）, 异常={tag_mega_mismatch[:5]}")

    # 3. abilities.json 0 持有者特性仅限 #76 杂音（鲜艳之躯/鳗鳗高升已恢复）
    if abilities_path.exists():
        zero_holder_names = [a["nameZh"] for a in json.loads(abilities_path.read_text(encoding="utf-8")) if not a.get("holders")]
        _assert(
            zero_holder_names == ["杂音"],
            f"abilities.json 无持有者特性仅限 ['杂音']（鲜艳之躯={len(ab_map.get('鲜艳之躯', {}).get('holders', []))}人, 鳗鳗高升={len(ab_map.get('鳗鳗高升', {}).get('holders', []))}人）, 实际={zero_holder_names}",
        )

    # 4. 13 处 baseStatsIndex 与 #710/#711 顶层 baseStats 精准回归断言
    def _form_stats(pid_int: int, fkey: str) -> dict:
        if fkey == "default":
            return idx_by_id[pid_int]["baseStats"]
        return next(f["baseStats"] for f in idx_by_id[pid_int].get("forms", []) if f["key"] == fkey)

    bs_regression_checks = [
        (133, "starter", {"total": 435}),
        (359, "mega-z", {"atk": 154, "spe": 151, "total": 565}),
        (382, "primal", {"total": 770}),
        (383, "primal", {"total": 770}),
        (445, "mega-z", {"spa": 141, "spe": 151, "total": 700}),
        (448, "mega-z", {"spa": 164, "spe": 151, "total": 625}),
        (555, "galar-standard", {"atk": 140, "spe": 95, "total": 480}),
        (658, "battle-bond", {"total": 640}),
        (681, "blade", {"atk": 140, "def": 50, "total": 500}),
        (710, "default", {"hp": 49, "spe": 51, "total": 335}),
        (711, "default", {"hp": 65, "atk": 90, "spe": 84, "total": 494}),
        (800, "dawn", {"spa": 157, "total": 680}),
        (875, "noice", {"def": 70, "spe": 130, "total": 470}),
    ]
    bad_bs_reg = []
    for pid_int, fkey, expect in bs_regression_checks:
        got = _form_stats(pid_int, fkey)
        if not all(got.get(k) == v for k, v in expect.items()):
            bad_bs_reg.append(f"#{pid_int}:{fkey} got={got} expect={expect}")
    _assert(len(bad_bs_reg) == 0, f"13 处多形态种族值回归校验 100% 通过 (含 Z-Mega/伽勒尔达摩狒狒/南瓜精中颗种), 异常={bad_bs_reg[:5]}")

    # 5. 全库 1025/1025 属性相克表覆盖（含 #0408 头盖龙）与多形态 typeEffIndex 精准匹配校验
    _assert(present["typeEffectiveness"] == EXPECTED_TOTAL, f"属性相克表全覆盖 1025/1025 (含 #0408 头盖龙), 实际={present['typeEffectiveness']}")
    te_chart = {
        "一般": {"岩石": 0.5, "幽灵": 0.0, "钢": 0.5},
        "火": {"火": 0.5, "水": 0.5, "草": 2.0, "冰": 2.0, "虫": 2.0, "岩石": 0.5, "龙": 0.5, "钢": 2.0},
        "水": {"火": 2.0, "水": 0.5, "草": 0.5, "地面": 2.0, "岩石": 2.0, "龙": 0.5},
        "电": {"水": 2.0, "电": 0.5, "草": 0.5, "地面": 0.0, "飞行": 2.0, "龙": 0.5},
        "草": {"火": 0.5, "水": 2.0, "草": 0.5, "毒": 0.5, "地面": 2.0, "飞行": 0.5, "虫": 0.5, "岩石": 2.0, "龙": 0.5, "钢": 0.5},
        "冰": {"火": 0.5, "水": 0.5, "草": 2.0, "冰": 0.5, "地面": 2.0, "飞行": 2.0, "龙": 2.0, "钢": 0.5},
        "格斗": {"一般": 2.0, "冰": 2.0, "毒": 0.5, "飞行": 0.5, "超能力": 0.5, "虫": 0.5, "岩石": 2.0, "幽灵": 0.0, "恶": 2.0, "钢": 2.0, "妖精": 0.5},
        "毒": {"草": 2.0, "毒": 0.5, "地面": 0.5, "岩石": 0.5, "幽灵": 0.5, "钢": 0.0, "妖精": 2.0},
        "地面": {"火": 2.0, "电": 2.0, "草": 0.5, "毒": 2.0, "飞行": 0.0, "虫": 0.5, "岩石": 2.0, "钢": 2.0},
        "飞行": {"电": 0.5, "草": 2.0, "格斗": 2.0, "虫": 2.0, "岩石": 0.5, "钢": 0.5},
        "超能力": {"格斗": 2.0, "毒": 2.0, "超能力": 0.5, "恶": 0.0, "钢": 0.5},
        "虫": {"火": 0.5, "草": 2.0, "格斗": 0.5, "毒": 0.5, "飞行": 0.5, "超能力": 2.0, "幽灵": 0.5, "恶": 2.0, "钢": 0.5, "妖精": 0.5},
        "岩石": {"火": 2.0, "冰": 2.0, "格斗": 0.5, "地面": 0.5, "飞行": 2.0, "虫": 2.0, "钢": 0.5},
        "幽灵": {"一般": 0.0, "超能力": 2.0, "幽灵": 2.0, "恶": 0.5},
        "龙": {"龙": 2.0, "钢": 0.5, "妖精": 0.0},
        "恶": {"格斗": 0.5, "超能力": 2.0, "幽灵": 2.0, "恶": 0.5, "妖精": 0.5},
        "钢": {"火": 0.5, "水": 0.5, "电": 0.5, "冰": 2.0, "岩石": 2.0, "钢": 0.5, "妖精": 2.0},
        "妖精": {"火": 0.5, "格斗": 2.0, "毒": 0.5, "龙": 2.0, "恶": 2.0, "钢": 0.5},
    }
    bad_te_idx = []
    for it in index_data:
        d = _load(it["paddedId"])
        te_sets = d.get("battle", {}).get("typeEffectivenessSets", [])
        for df in d.get("forms", []):
            ti = df.get("typeEffIndex", 0)
            if not (0 <= ti < len(te_sets)):
                bad_te_idx.append(f"#{it['id']}:{df['key']} out-of-range")
                continue
            exp = {atk: (te_chart[atk].get(df["types"][0], 1.0) * (te_chart[atk].get(df["types"][1], 1.0) if len(df["types"]) > 1 else 1.0)) for atk in te_chart}
            if te_sets[ti].get("multipliers") != exp:
                bad_te_idx.append(f"#{it['id']}:{df['key']} ({df['types']}) -> {te_sets[ti].get('label')}")
    _assert(len(bad_te_idx) == 0, f"全部 1,317 形态 typeEffIndex 与标准 18x18 属性相克表 100% 匹配, 异常={bad_te_idx[:6]}")

    # 6. 喷火龙 / 六尾特性不再混杂断言
    _assert(
        idx_by_id[6]["abilities"] == ["猛火", "太阳之力"]
        and idx_by_id[6]["abilitiesDetail"] == {"normal": ["猛火"], "hidden": ["太阳之力"]}
        and idx_by_id[37]["abilities"] == ["引火", "日照"]
        and idx_by_id[37]["abilitiesDetail"] == {"normal": ["引火"], "hidden": ["日照"]},
        f"总索引特性按形态严格解耦: 喷火龙={idx_by_id[6]['abilitiesDetail']}, 六尾={idx_by_id[37]['abilitiesDetail']}",
    )

    # 7. 校验 public/data/natures.json（25 性格 / 21 薄荷 / 5×5 唯一覆盖 / 口味与双向引用）
    print("-" * 68)
    print("性格与薄荷矩阵 (natures.json) 校验:")
    natures_path = DATA_DIR / "natures.json"
    if not natures_path.exists():
        errors.append("缺少 public/data/natures.json")
        print("  [FAIL] 缺少 public/data/natures.json")
    else:
        natures_data = json.loads(natures_path.read_text(encoding="utf-8"))
        nat_junk = scan_junk(natures_data, "natures")
        _assert(len(nat_junk) == 0, f"natures.json 无模板残渣, 命中={nat_junk[:5]}")

        expected_stats = ["atk", "def", "spa", "spd", "spe"]
        stat_order = natures_data.get("statOrder")
        mint_note = natures_data.get("mintNote")
        flavors = natures_data.get("flavors") or []
        natures_list = natures_data.get("natures") or []
        mints_list = natures_data.get("mints") or []

        _assert(
            natures_data.get("version") == 1
            and stat_order == expected_stats
            and isinstance(mint_note, str) and len(mint_note.strip()) >= 10,
            f"natures.json 顶层结构完整 (version={natures_data.get('version')}, statOrder={stat_order}, 体积={natures_path.stat().st_size / 1024:.2f} KB)",
        )

        # 5 种口味与混乱树果映射校验
        expected_flavor_names = {"辣", "酸", "涩", "苦", "甜"}
        flavor_by_stat: dict[str, dict] = {}
        bad_flavors: list[str] = []
        for fl in flavors:
            st = fl.get("stat")
            fn = fl.get("flavor")
            cb = fl.get("confusedBerry")
            be = fl.get("berryEn")
            if st not in expected_stats or fn not in expected_flavor_names or not cb or not be:
                bad_flavors.append(repr(fl))
            else:
                flavor_by_stat[st] = fl
        _assert(
            len(flavors) == 5
            and set(flavor_by_stat.keys()) == set(expected_stats)
            and {f["flavor"] for f in flavor_by_stat.values()} == expected_flavor_names
            and len(bad_flavors) == 0,
            f"natures.json 5 种口味与混乱树果全覆盖, 异常={bad_flavors[:5]}",
        )

        # 25 性格结构与 5×5 矩阵唯一覆盖校验
        nat_ids: set[str] = set()
        nat_zh_set: set[str] = set()
        nat_en_set: set[str] = set()
        nat_ja_set: set[str] = set()
        neutral_natures: list[str] = []
        non_neutral_pairs: list[tuple[str, str]] = []
        bad_natures: list[str] = []
        nature_by_zh: dict[str, dict] = {}

        for nat in natures_list:
            nid = nat.get("id")
            nzh = nat.get("nameZh")
            nen = nat.get("nameEn")
            nja = nat.get("nameJa")
            inc = nat.get("increasedStat")
            dec = nat.get("decreasedStat")
            is_neu = nat.get("isNeutral")
            fav = nat.get("favoriteFlavor")
            dis = nat.get("dislikedFlavor")
            cberry = nat.get("confusedBerry")
            mzh = nat.get("mintNameZh")

            if not all(isinstance(x, str) and x.strip() for x in (nid, nzh, nen, nja, mzh)):
                bad_natures.append(f"缺失基础字段: {nat!r}")
                continue
            if nid in nat_ids or nzh in nat_zh_set or nen in nat_en_set or nja in nat_ja_set:
                bad_natures.append(f"重复名称/ID: {nzh}")
            nat_ids.add(nid)
            nat_zh_set.add(nzh)
            nat_en_set.add(nen)
            nat_ja_set.add(nja)
            nature_by_zh[nzh] = nat

            if is_neu is True:
                neutral_natures.append(nzh)
                if inc is not None or dec is not None or fav is not None or dis is not None or cberry is not None or mzh != "认真薄荷":
                    bad_natures.append(f"中性性格字段异常: {nzh}")
            elif is_neu is False:
                if inc not in expected_stats or dec not in expected_stats or inc == dec:
                    bad_natures.append(f"修正性格增减项非法: {nzh} ({inc}/{dec})")
                else:
                    non_neutral_pairs.append((inc, dec))
                    exp_fav = flavor_by_stat.get(inc, {}).get("flavor")
                    exp_dis = flavor_by_stat.get(dec, {}).get("flavor")
                    exp_cb = flavor_by_stat.get(dec, {}).get("confusedBerry")
                    if fav != exp_fav or dis != exp_dis or cberry != exp_cb:
                        bad_natures.append(f"口味/混乱果不匹配: {nzh} ({fav}/{dis}/{cberry})")
            else:
                bad_natures.append(f"isNeutral 非布尔: {nzh}")

        expected_20_pairs = {(u, d) for u in expected_stats for d in expected_stats if u != d}
        _assert(
            len(natures_list) == 25
            and len(neutral_natures) == 5
            and len(non_neutral_pairs) == 20
            and len(set(non_neutral_pairs)) == 20
            and set(non_neutral_pairs) == expected_20_pairs
            and len(bad_natures) == 0,
            f"natures.json 25 性格结构与 5×5 矩阵唯一覆盖 (中性={len(neutral_natures)}, 修正={len(non_neutral_pairs)}), 异常={bad_natures[:5]}",
        )

        # 21 薄荷结构与双向引用校验
        mint_zh_set: set[str] = set()
        mint_pairs: list[tuple[str, str]] = []
        neutral_mints: list[dict] = []
        bad_mints: list[str] = []
        mint_by_zh: dict[str, dict] = {}

        for mt in mints_list:
            mzh = mt.get("nameZh")
            men = mt.get("nameEn")
            mja = mt.get("nameJa")
            mdesc = mt.get("description")
            inc = mt.get("increasedStat")
            dec = mt.get("decreasedStat")
            corr = mt.get("correspondingNatures")

            if not all(isinstance(x, str) and x.strip() for x in (mzh, men, mja, mdesc)):
                bad_mints.append(f"缺失薄荷基础字段: {mt!r}")
                continue
            if mzh in mint_zh_set:
                bad_mints.append(f"重复薄荷名: {mzh}")
            mint_zh_set.add(mzh)
            mint_by_zh[mzh] = mt

            if not isinstance(corr, list) or not corr:
                bad_mints.append(f"薄荷缺 correspondingNatures: {mzh}")
                continue

            if inc is None and dec is None:
                neutral_mints.append(mt)
                if mzh != "认真薄荷" or set(corr) != set(neutral_natures):
                    bad_mints.append(f"中性薄荷覆盖异常: {mzh} -> {corr}")
            elif inc in expected_stats and dec in expected_stats and inc != dec:
                mint_pairs.append((inc, dec))
                if len(corr) != 1 or corr[0] not in nature_by_zh:
                    bad_mints.append(f"修正薄荷对应性格异常: {mzh} -> {corr}")
                else:
                    ref_nat = nature_by_zh[corr[0]]
                    if ref_nat.get("increasedStat") != inc or ref_nat.get("decreasedStat") != dec:
                        bad_mints.append(f"薄荷与性格修正项不一致: {mzh} vs {corr[0]}")
            else:
                bad_mints.append(f"薄荷增减项非法: {mzh} ({inc}/{dec})")

        # 反向校验每个性格的 mintNameZh 都能回查到对应薄荷
        bad_backref: list[str] = []
        for nzh, nat in nature_by_zh.items():
            mzh = nat.get("mintNameZh")
            mt = mint_by_zh.get(mzh)
            if not mt or nzh not in (mt.get("correspondingNatures") or []):
                bad_backref.append(f"{nzh} -> {mzh}")

        _assert(
            len(mints_list) == 21
            and len(neutral_mints) == 1
            and len(mint_pairs) == 20
            and len(set(mint_pairs)) == 20
            and set(mint_pairs) == expected_20_pairs
            and len(bad_mints) == 0
            and len(bad_backref) == 0,
            f"natures.json 21 薄荷结构与性格双向引用 100% 一致 (中性=1, 修正={len(mint_pairs)}), 异常={(bad_mints + bad_backref)[:5]}",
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
