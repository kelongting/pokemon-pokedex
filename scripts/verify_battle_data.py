#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
「对战工坊（方案 B）」强门禁离线数据校验脚本（仅依赖 Python 标准库）。
校验范围：
  1. public/data/battle-roster.json（1,025 物种全覆盖、形态特性零串台、6 只特殊进化精准、baseStats/gens 合法）
  2. public/data/boss-battles.json（零模板残留、零隐形“钢”/“招式未知”、跨文件 100% 闭环、单支<=6 只除望罗 6+1、世代相克时代精准）
  3. public/data/battle-media-manifest.json（slug 规范、100% 命中、全部 https://media.52poke.com/wiki/thumb/...）
  4. 显式世界观断言（白金竹兰波克基斯=一般/飞行、BDSP=妖精/飞行+番荔果、青木双身份徽章、亚当雨滴徽章、阿枫虫徽章、53 只 7 星太晶完整）
"""

from __future__ import annotations

import gzip
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"

ROSTER_PATH = DATA_DIR / "battle-roster.json"
BOSS_PATH = DATA_DIR / "boss-battles.json"
MANIFEST_PATH = DATA_DIR / "battle-media-manifest.json"

STANDARD_TYPES = {
    "一般", "火", "水", "草", "电", "冰", "格斗", "毒", "地面",
    "飞行", "超能力", "虫", "岩石", "幽灵", "龙", "恶", "钢", "妖精",
}
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
THUMB_URL_RE = re.compile(r"^https://media\.52poke\.com/wiki/thumb/.+")
TEMPLATE_JUNK_RE = re.compile(r"(\{\{\{|\}\}\}|\[\[|\]\])")


def file_sizes(path: Path) -> tuple[float, float]:
    raw = path.read_bytes()
    gz = gzip.compress(raw, 9)
    return len(raw) / 1024.0, len(gz) / 1024.0


def main() -> int:
    errors: list[str] = []
    warnings: list[str] = []

    def err(msg: str) -> None:
        errors.append(msg)

    def warn(msg: str) -> None:
        warnings.append(msg)

    # 加载既有基础字典
    index_list = json.loads((DATA_DIR / "pokedex-index.json").read_text("utf-8"))
    valid_dex_ids = {x["id"] for x in index_list}
    abilities_list = json.loads((DATA_DIR / "abilities.json").read_text("utf-8"))
    valid_abilities = {a["nameZh"] for a in abilities_list}
    moves_list = json.loads((DATA_DIR / "moves.json").read_text("utf-8"))
    move_map = {m["nameZh"]: m for m in moves_list}
    valid_moves = set(move_map.keys())
    special_move_names = {
        m["nameZh"] for m in moves_list
        if m.get("isZMove") or m.get("isMaxMove") or m.get("isGmaxMove")
    }

    # 1. 校验 battle-roster.json
    if not ROSTER_PATH.exists():
        err("缺少 public/data/battle-roster.json")
        return 1
    roster = json.loads(ROSTER_PATH.read_text("utf-8"))
    entries = roster.get("entries", [])
    if roster.get("version") != 1 or roster.get("count") != len(entries):
        err(f"battle-roster.json version/count 不一致: count={roster.get('count')} vs len={len(entries)}")

    roster_by_key: dict[str, dict[str, Any]] = {}
    species_seen: set[int] = set()
    for e in entries:
        k = e.get("key", "")
        if k in roster_by_key:
            err(f"battle-roster 重复 key: {k}")
        roster_by_key[k] = e
        species_seen.add(e["id"])
        if e["id"] not in valid_dex_ids:
            err(f"battle-roster 非法 dexId: {k}")
        if not (1 <= len(e["types"]) <= 2) or any(t not in STANDARD_TYPES for t in e["types"]):
            err(f"battle-roster 非法属性: {k} {e['types']}")
        bs = e.get("baseStats", {})
        if bs.get("total", 0) <= 0 or bs["total"] != sum(bs[s] for s in ("hp", "atk", "def", "spa", "spd", "spe")):
            err(f"battle-roster 种族值总和异常: {k} {bs}")
        for ab in e["abilities"]["normal"] + e["abilities"]["hidden"]:
            if ab not in valid_abilities:
                err(f"battle-roster 特性未命中 abilities.json: {k} -> {ab!r}")
        if not e.get("gens") or not all(1 <= g <= 9 for g in e["gens"]):
            err(f"battle-roster 非法 gens: {k} {e.get('gens')}")

    if len(species_seen) != 1025:
        err(f"battle-roster 未覆盖全 1025 物种: {len(species_seen)}")

    # 关键形态特性零串台断言
    charizard = roster_by_key.get("6:default")
    if charizard:
        all_ab = charizard["abilities"]["normal"] + charizard["abilities"]["hidden"]
        if "日照" in all_ab or "硬爪" in all_ab:
            err(f"喷火龙默认形态特性串台: {all_ab}")
    else:
        err("缺少 6:default 喷火龙")

    raichu = roster_by_key.get("26:default")
    if raichu and "冲浪之尾" in (raichu["abilities"]["normal"] + raichu["abilities"]["hidden"]):
        err("雷丘默认形态特性串台（含阿罗拉冲浪之尾）")
    raichu_a = roster_by_key.get("26:alola")
    if not raichu_a or raichu_a["types"] != ["电", "超能力"] or "冲浪之尾" not in raichu_a["abilities"]["normal"]:
        err(f"阿罗拉雷丘异常: {raichu_a}")

    # 洛托姆 5 家电独立属性与种族值 520
    for fk, exp_ty in [("heat", "火"), ("wash", "水"), ("frost", "冰"), ("fan", "飞行"), ("mow", "草")]:
        rt = roster_by_key.get(f"479:{fk}")
        if not rt or rt["types"] != ["电", exp_ty] or rt["baseStats"]["total"] != 520:
            err(f"洛托姆 {fk} 异常: {rt}")

    # 原始盖欧卡/固拉多 770 种族值修复断言
    for k in ("382:primal", "383:primal"):
        pr = roster_by_key.get(k)
        if not pr or pr["baseStats"]["total"] != 770:
            err(f"原始回归种族值未修复: {k} -> {pr}")

    # 6 只特殊最终进化判定断言
    expected_final = {
        563: True,   # 死神棺
        824: False,  # 索侦虫
        849: True,   # 颤弦蝾螈
        867: True,   # 死神板
        983: True,   # 仆刀将军
        1017: True,  # 厄诡椪
    }
    for pid, exp in expected_final.items():
        ent = roster_by_key.get(f"{pid}:default")
        if not ent or ent["isFinalEvo"] is not exp:
            err(f"#{pid:04d} isFinalEvo 错误: 实得={ent['isFinalEvo'] if ent else None}, 期望={exp}")
    # 地区形态进化独立性（关都大葱鸭 True，伽勒尔大葱鸭 False）
    if not roster_by_key["83:default"]["isFinalEvo"] or roster_by_key["83:galar"]["isFinalEvo"]:
        err("大葱鸭关都/伽勒尔 isFinalEvo 异常")

    # 2. 校验 battle-media-manifest.json
    if not MANIFEST_PATH.exists():
        err("缺少 public/data/battle-media-manifest.json")
        return 1
    manifest = json.loads(MANIFEST_PATH.read_text("utf-8"))
    if manifest.get("allowedHosts") != ["media.52poke.com"]:
        err(f"manifest allowedHosts 异常: {manifest.get('allowedHosts')}")
    for sec in ("trainer", "badge"):
        bucket = manifest.get(sec, {})
        for slug, info in bucket.items():
            if not SLUG_RE.match(slug):
                err(f"manifest {sec} 非法 slug: {slug!r}")
            urls = info.get("urls", [])
            if not urls:
                err(f"manifest {sec}.{slug} urls 为空")
            for u in urls:
                if not THUMB_URL_RE.match(u):
                    err(f"manifest {sec}.{slug} 非 thumb 合法 URL: {u!r}")
                if " " in u:
                    err(f"manifest {sec}.{slug} URL 含未编码空格: {u!r}")

    # 3. 校验 boss-battles.json
    if not BOSS_PATH.exists():
        err("缺少 public/data/boss-battles.json")
        return 1
    boss = json.loads(BOSS_PATH.read_text("utf-8"))
    trainers = boss.get("trainers", [])
    trainer_by_id = {t["id"]: t for t in trainers}

    if boss.get("trainerCount") != len(trainers):
        err(f"boss trainerCount 不一致: {boss.get('trainerCount')} vs {len(trainers)}")

    battle_count = 0
    special_move_exempt_hits: Counter[str] = Counter()
    unknown_moves: Counter[str] = Counter()
    unknown_abilities: Counter[str] = Counter()
    role_counts: Counter[str] = Counter()
    trainer_role_counts: Counter[str] = Counter()
    missing_portraits = 0
    human_trainers = 0
    seen_battle_ids: set[str] = set()

    for tr in trainers:
        tid = tr["id"]
        if not SLUG_RE.match(tid):
            err(f"训练家非法 id slug: {tid!r}")
        for r in tr["roles"]:
            trainer_role_counts[r] += 1
        if tr["primaryRole"] not in {"raid7", "titan", "noble"}:
            human_trainers += 1
            if tr.get("portraitSlug") is None:
                missing_portraits += 1
        if tr.get("portraitSlug") is not None:
            ps = tr["portraitSlug"]
            if ps not in manifest["trainer"]:
                err(f"训练家 {tid} portraitSlug 未命中 manifest: {ps!r}")
        if tr.get("defaultBadge"):
            bs = tr["defaultBadge"]["slug"]
            if bs not in manifest["badge"]:
                err(f"训练家 {tid} defaultBadge 未命中 manifest: {bs!r}")

        # 检测训练家文本残留
        for fld in ("nameZh", "summary"):
            if TEMPLATE_JUNK_RE.search(tr.get(fld) or ""):
                err(f"训练家 {tid}.{fld} 含模板残留: {tr.get(fld)!r}")

        seen_titles: set[str] = set()
        for b in tr.get("battles", []):
            battle_count += 1
            bid = b["id"]
            if bid in seen_battle_ids:
                err(f"重复 battle.id: {bid}")
            seen_battle_ids.add(bid)
            role_counts[b["role"]] += 1

            # 标题简体、唯一、games 非空校验
            bt = b.get("title", "")
            if any(ch in bt for ch in ("匯", "鬱")):
                err(f"battle {bid} 标题含繁体地名残字: {bt!r}")
            if bt in seen_titles:
                err(f"训练家 {tid} 存在重复 battle.title: {bt!r}")
            seen_titles.add(bt)
            if not b.get("games"):
                err(f"battle {bid} games 为空")

            # 世代相克时代校验
            g = b["gen"]
            exp_era = "gen1" if g <= 1 else ("gen2-5" if g <= 5 else "gen6+")
            if b.get("typeChartEra") != exp_era:
                err(f"battle {bid} typeChartEra 错误: gen={g} era={b.get('typeChartEra')} exp={exp_era}")

            if b.get("badge"):
                bs = b["badge"]["slug"]
                if bs not in manifest["badge"]:
                    err(f"battle {bid} badge未命中 manifest: {bs!r}")
            if b.get("teraBadgeSlug"):
                ts = b["teraBadgeSlug"]
                if ts not in manifest["badge"]:
                    err(f"battle {bid} teraBadgeSlug 未命中 manifest: {ts!r}")

            team = b.get("team", [])
            if not team:
                err(f"battle {bid} team 为空")
            if len(team) > 6 and not b.get("isSequentialBoss"):
                err(f"battle {bid} 单支超过 6 只且未标记 isSequentialBoss: len={len(team)}")

            # 校验 gimmickNotes 零模板残留且不含伴生 ★5 公告
            for nt in b.get("gimmickNotes") or []:
                if TEMPLATE_JUNK_RE.search(nt):
                    err(f"battle {bid} gimmickNotes 含模板残留: {nt!r}")
                if ("★5" in nt or "5星" in nt) and ("太晶团体战" in nt or "更容易遇到" in nt):
                    err(f"battle {bid} gimmickNotes 混入伴生 5 星公告: {nt!r}")

            for m in team:
                did = m["dexId"]
                fk = m["formKey"]
                if did not in valid_dex_ids:
                    err(f"battle {bid} 非法 dexId: {did}")
                rk = f"{did}:{fk}"
                if rk not in roster_by_key:
                    err(f"battle {bid} formKey 未命中 battle-roster: {rk}")
                if not (1 <= len(m["types"]) <= 2) or any(t not in STANDARD_TYPES for t in m["types"]):
                    err(f"battle {bid} {m['nameZh']} 非法属性: {m['types']}")
                if m.get("level", 0) < 1 or m.get("level", 0) > 100:
                    err(f"battle {bid} {m['nameZh']} 非法等级: {m.get('level')}")
                for fld in ("nameZh", "ability", "item"):
                    val = m.get(fld)
                    if val and TEMPLATE_JUNK_RE.search(val):
                        err(f"battle {bid} {m['nameZh']}.{fld} 含模板残留: {val!r}")
                if m.get("item") in ("未知", "招式未知", "—", "-"):
                    err(f"battle {bid} {m['nameZh']} item 含无效占位: {m['item']!r}")
                ab = m.get("ability")
                if ab is not None and ab not in valid_abilities:
                    unknown_abilities[ab] += 1
                    err(f"battle {bid} {m['nameZh']} 特性未命中 abilities.json: {ab!r}")
                if b["gen"] <= 2 and (ab is not None or m.get("item") is not None):
                    err(f"battle {bid} Gen1/2 不应含特性或道具: {m}")
                if b.get("games") == ["传说 阿尔宙斯"] and (ab is not None or m.get("item") is not None):
                    err(f"battle {bid} 传说阿尔宙斯不应含特性或道具: {m}")
                for mv in (m.get("moves") or []) + (m.get("extraMoves") or []):
                    if TEMPLATE_JUNK_RE.search(mv) or mv in ("招式未知", "未知", "—", "-"):
                        err(f"battle {bid} {m['nameZh']} 招式含无效占位/残留: {mv!r}")
                    elif mv not in valid_moves:
                        if mv.startswith(("极巨", "超极巨")) or "Ｚ" in mv:
                            special_move_exempt_hits[mv] += 1
                        else:
                            unknown_moves[mv] += 1
                    elif mv in special_move_names:
                        special_move_exempt_hits[mv] += 1
                if not m.get("moves"):
                    warn(f"battle {bid} {m['nameZh']} moves 为空")

    if unknown_moves:
        err(f"存在未命中 moves.json 的常规招式 ({len(unknown_moves)} 种): {unknown_moves.most_common(20)}")
    if boss.get("battleCount") != battle_count:
        err(f"boss battleCount 不一致: {boss.get('battleCount')} vs {battle_count}")

    # 4. 显式世界观断言
    # 4.1 白金竹兰波克基斯 = 一般/飞行；BDSP = 妖精/飞行 + 烈咬陆鲨带番荔果
    cynthia = trainer_by_id.get("cynthia")
    if not cynthia:
        err("缺少竹兰 cynthia")
    else:
        pt_b = next((b for b in cynthia["battles"] if "白金" in b["games"]), None)
        bdsp_r2 = next((b for b in cynthia["battles"] if "晶灿钻石" in b["games"] and any(m["level"] >= 85 for m in b["team"])), None)
        if not pt_b:
            err("竹兰缺少白金场次")
        else:
            tk_pt = next((m for m in pt_b["team"] if m["dexId"] == 468), None)
            if not tk_pt or tk_pt["types"] != ["一般", "飞行"]:
                err(f"白金竹兰波克基斯属性错误: {tk_pt}")
            if pt_b["typeChartEra"] != "gen2-5":
                err(f"白金竹兰相克时代错误: {pt_b['typeChartEra']}")
        if not bdsp_r2:
            err("竹兰缺少 BDSP 二周目完全体再战")
        else:
            tk_bd = next((m for m in bdsp_r2["team"] if m["dexId"] == 468), None)
            gc_bd = next((m for m in bdsp_r2["team"] if m["dexId"] == 445), None)
            if not tk_bd or tk_bd["types"] != ["妖精", "飞行"]:
                err(f"BDSP 竹兰波克基斯属性错误: {tk_bd}")
            if not gc_bd or gc_bd.get("item") != "番荔果":
                err(f"BDSP 二周目竹兰烈咬陆鲨未带番荔果: {gc_bd}")

    # 4.2 青木双身份徽章
    larry = trainer_by_id.get("larry")
    if not larry:
        err("缺少青木 larry")
    else:
        lg = [b for b in larry["battles"] if b["role"] == "gym"]
        le = [b for b in larry["battles"] if b["role"] == "elite4"]
        if not lg or not lg[0].get("badge") or lg[0]["badge"]["slug"] != "paldea-normal":
            err(f"青木馆主战徽章错误: {lg}")
        if not le or le[0].get("badge") is not None:
            err(f"青木四天王战不应有徽章: {le}")

    # 4.3 阿桔双身份徽章
    koga = trainer_by_id.get("koga")
    if koga:
        kg = [b for b in koga["battles"] if b["role"] == "gym"]
        ke = [b for b in koga["battles"] if b["role"] == "elite4"]
        if not kg or not kg[0].get("badge") or kg[0]["badge"]["slug"] != "kanto-soul":
            err(f"阿桔馆主战徽章错误: {kg}")
        if not ke or ke[0].get("badge") is not None:
            err(f"阿桔四天王战不应有徽章: {ke}")

    # 4.4 丰缘亚当（雨滴徽章）与帕底亚阿枫（虫徽章）补全断言
    juan = trainer_by_id.get("juan")
    if not juan or not juan["defaultBadge"] or juan["defaultBadge"]["slug"] != "hoenn-rain":
        err(f"缺少亚当或雨滴徽章错误: {juan and juan.get('defaultBadge')}")
    katy = trainer_by_id.get("katy")
    if not katy or not katy["defaultBadge"] or katy["defaultBadge"]["slug"] != "paldea-bug":
        err(f"缺少阿枫或虫徽章错误: {katy and katy.get('defaultBadge')}")

    # 4.5 伽勒尔 DLC 无现役徽章
    for dlc_id in ("mustard", "peony", "klara", "avery"):
        dt = trainer_by_id.get(dlc_id)
        if dt and any(b.get("badge") is not None for b in dt["battles"]):
            err(f"伽勒尔 {dlc_id} 不应有现役徽章")

    # 4.6 望罗 6+1 连续战
    volo = trainer_by_id.get("volo")
    if not volo or not any(b.get("isSequentialBoss") and len(b["team"]) >= 7 for b in volo["battles"]):
        err(f"望罗 6+1 连战标记异常: {volo and [(b['title'], b['isSequentialBoss'], len(b['team'])) for b in volo['battles']]}")

    # 4.7 全 53 只 7 星最强太晶团体战
    raid7s = [t for t in trainers if t["primaryRole"] == "raid7"]
    if len(raid7s) != 53:
        err(f"7 星最强太晶数量异常: 实得={len(raid7s)}, 期望=53")
    raid_missing_tera = [t["id"] for t in raid7s if not t["battles"][0]["team"][0].get("teraType")]
    if raid_missing_tera:
        err(f"7 星太晶缺 teraType: {raid_missing_tera}")
    raid_missing_ab = [t["id"] for t in raid7s if not t["battles"][0]["team"][0].get("ability")]
    if raid_missing_ab:
        err(f"7 星太晶缺 ability: {raid_missing_ab}")
    raid_charizard = trainer_by_id.get("raid7-6")
    if raid_charizard:
        cm = raid_charizard["battles"][0]["team"][0]
        if cm.get("teraType") != "龙" or "过热" not in cm.get("extraMoves", []):
            err(f"7 星喷火龙校验失败: {cm}")

    # 4.8 库库伊冠军战 / 马士德宗师战 / 弗拉达利 Z-A 元数据
    kukui = trainer_by_id.get("kukui")
    if not kukui or not any(b["role"] == "champion" and len(b["team"]) == 6 for b in kukui["battles"]):
        err(f"库库伊缺少 6 只主力冠军防卫战: {kukui and [(b['title'], b['role'], len(b['team'])) for b in kukui['battles']]}")
    mustard = trainer_by_id.get("mustard")
    if not mustard or not any(max(m["level"] for m in b["team"]) >= 70 for b in mustard["battles"]):
        err(f"马士德缺少铠岛完全体终战: {mustard and [(b['title'], [m['level'] for m in b['team']]) for b in mustard['battles']]}")
    lys = trainer_by_id.get("lysandre")
    if lys:
        za = [b for b in lys["battles"] if "传说 Z-A" in b.get("games", [])]
        if any(b["gen"] != 9 or not any("不含特性" in n for n in b.get("gimmickNotes", [])) for b in za):
            err(f"弗拉达利 Z-A 元数据异常: {za}")

    # 4.8 土震宝主朱/紫分支
    tground = trainer_by_id.get("titan-ground")
    if not tground or len(tground["battles"]) != 2:
        err(f"土震宝主朱紫分支缺失: {tground and len(tground['battles'])}")

    # 4.9 立绘缺失率阈值 <= 10%
    miss_rate = (missing_portraits / human_trainers) if human_trainers else 0.0
    if miss_rate > 0.10:
        err(f"人物立绘缺失率过高: {missing_portraits}/{human_trainers} ({miss_rate*100:.1f}%)")

    # 输出详细汇总
    print("=" * 64)
    print("对战工坊离线数据校验报告")
    print("=" * 64)
    for label, path in [("battle-roster.json", ROSTER_PATH), ("boss-battles.json", BOSS_PATH), ("battle-media-manifest.json", MANIFEST_PATH)]:
        kb, gkb = file_sizes(path)
        print(f"体积 | {label:28s} : 原始 {kb:6.1f} KB | gzip {gkb:5.1f} KB")
    print("-" * 64)
    print(f"形态库 | 总条目: {len(entries)} | 覆盖物种: {len(species_seen)}/1025 | 最终进化(default): {sum(1 for e in entries if e['isDefault'] and e['isFinalEvo'])}")
    print(f"Boss库 | 训练家/Boss: {len(trainers)} | 总场次: {battle_count} | 人类训练家缺立绘: {missing_portraits}/{human_trainers} ({miss_rate*100:.1f}%)")
    print(f"媒体清单 | 立绘: {len(manifest['trainer'])} 张 | 徽章/信物: {len(manifest['badge'])} 枚")
    print(f"角色分布(按人): {dict(trainer_role_counts.most_common())}")
    print(f"角色分布(按场): {dict(role_counts.most_common())}")
    print(f"特殊招式豁免统计(Z/极巨/超极巨): 种类={len(special_move_exempt_hits)}, 频次={sum(special_move_exempt_hits.values())}")
    if warnings:
        print(f"\nWARNINGS ({len(warnings)}):")
        for w in warnings[:15]:
            print("  !", w)
    if errors:
        print(f"\nERRORS ({len(errors)}):")
        for e in errors[:40]:
            print("  x", e)
        return 1
    print("\nALL CHECKS PASSED (0 errors).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
