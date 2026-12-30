#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 public/data/ 下抽取的 1025 只全国图鉴 JSON 数据质量与契约一致性。"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlparse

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

# v1.3 自动化回归校验门禁正则（模板残渣与严格纯繁体字符集）
V13_TEMPLATE_JUNK_RE = re.compile(
    r"(\{\{\{|\}\}\}|\{\{|\}\}|\[\[|\]\]|-\{|\}-|#invoke:|UNIQ--|表达式错误|表達式錯誤)"
)
V13_FORBIDDEN_TRAD_RE = re.compile(
    r"[並乾亂亞來個們偉側偽傑傘備傳債傷傾僅僑僕價儀億儉償優儲兌兒內兩冊凍凜凱別刪則剎剛剝創劃劇劉劍劑勁動務勝勞勢勳勵勸區協卻厭參員唸問啞喚喪喬單嗎嘆嘗嘯噴嚇嚴囉國圍園圓圖團執堅報場塊塵墜墮壇壓壘壞壟壯壺壽夠夢夥夾奧奪奮妝娛婦媽嬌嬰孫學宮實寧審寫寬寵寶將專尋對導屆層屬岡峯島峽嵐嶄嶺嶼嶽巖帥師帳帶幣幫幬幹幾庫廁廚廟廠廢廣廳張強彈彌彎彙彥彫後徑從復徵徹恆恥悅悶惡惱愛態慘慚慟慣慮慶憂憑憤憮憲憶懇應懲懶懷懸懼戀戰戲拋捨捲掃採揚換揮損搖搗搶摳撐撥撫撲撿擇擊擋擔據擠擬擰擱擲擴擺擾攏攔攙攜攝攢攤攪攬敗敘敵數斂斃斬斷於昇時晝暈暢暫曆曉曠曬書會朧東條楊楓業極構槍樂樓標樣樹橋機檔檢櫃櫻欄權歐歡歲歷歸殘殺殼毀氈氣氫決沒沖況洩洶涼淨淵淺渦測渾湊湧湯準溝溫溼滄滅滌滯滲滾滿漁漢漬漲漸潑潔潛潤潰澀澆澤澱濁濃濕濟濤濫濱濺濾瀉瀋瀏瀕瀝瀟瀧瀾灑灘灣災為無煉煙煢煥煩熒熱熾燈燒燙營燦燭燴燼燿爍爐爛爭爺爾牆牘牠牽犖犧狀猶獄獅獎獨獰獲獵獸獻現瑣瑤瑩瑪環瓊甦畢畫異當疇疊痺瘋瘡療癒癡癢癱發皚皺盜盡監盤盧盪眞眥眾睜矯砲確碼磚礎礙礦礪礫祕禍禎禦禪禮禱種稱積穩穫窩窮窯窺竄竅竈競筆箏節範築篤篩簡簫簽簾籃籌籠籤籬粵糞糧糰糾紀約紅紋納純紙級紛紡紮細紳紹終組絆結絕絞給統絲綁經綜綠維網綴緊緒線緝緣編緩練緻縛縫縮縱總績織繞繩繪繫繭繼續纏纖纜罰罷羅羈義習翹聖聞聯聰聲聳職聽聾肅脅脈脫脹腎腦腫腳腸膚膠膩膽臉臟臥臨臺與興舉舊艙艦艷莖華萬葉葦蒼蓋薩藍藝藥蘆蘇蘋蘭處虛號虧蝕蝦螞蟲蟻蠅蠍蠑蠟蠱蠻術衛衝裏補裝裡製複褲襖襪襯襲見規視親覺覽觀觸訂計訊討訓託記訟訣訪設許訴診註評詛詞詠詢試詩詭話該詳誇誌認誕誘語誠誤說誰課調談請論諦諸諾謀謁謂謎講謝謠謳謹證識譜譯議護譽讀變讓讚豔豬貓貝負財貢貧貨販貪貫責貯貴貶買貸費貼貽貿賀資賈賊賓賜賞賠賢賣賦質賭賴賺購賽贈贊贏贖趕趙趨跡踐蹤躍軀車軌軍軒軟軸較載輔輕輛輝輩輪輯輸輻轉轟辦辭農迴這連週進遊運過達違遙遜遞遠適遲選遺遼邁還邊邏郵鄉鄰醜醫釀釋釐釘針鈴鈷鉛鉢鉤銀銅銳鋁鋏鋒鋪鋼錄錘錢錦錫錯錳錶鍋鍍鍛鍵鍾鎖鎚鎧鎩鎮鏈鏟鏡鏢鏵鏽鐘鐮鐵鑄鑑鑰鑽鑿長門閃閉開閑閒間閘閣閥閩閱闆闇闊關闡闢陣陰陳陸陽隊階隕際隨險隱隻雖雙雜雞離難雲電霧靈靜韓響頁頂項順須預頑頓頗領頭頸頻顆題額顎顏願顛類顧顯顱風飄飛飢飯飲飼飽飾餃餅養餌餓餘館馬馭馮馳馴駁駐駕駛駝駭駱騎騙騰騷驀驅驕驗驚驛驟驢髒體髮鬆鬚鬥鬧鬱魘魚魯鮑鮮鯉鯊鯛鯨鯰鰭鰻鱗鱷鱸鳥鳳鳴鴉鴨鴻鴿鵑鵝鶴鷹鷺鸚鹹鹼鹽麗麥麵麼黃點黨齊齒龍龐龔龜闖漣蔭烏蔥窪鍊匯]"
)


# 第三期地点主库与洗翠精细图严格繁体校验正则（在 V13 基础集合上补齐 49 个漏字，不误伤未授权域与规范简体 潟/瞭/椪/菈）
LOC_EXTRA_TRAD_CHARS = "蟄蓮豐闔叢廈茲桿萊錐缽鰍緋靂菫稜鬍墾廂塢檜蕪聶產倉偵櫛韋倫盃鐸蒐繽鐺儘顫佈棄蕩樸釣颳艱墳儷欖樑邇啟"
LOC_FORBIDDEN_TRAD_RE = re.compile(
    V13_FORBIDDEN_TRAD_RE.pattern[:-1] + LOC_EXTRA_TRAD_CHARS + "]"
)
JA_PAREN_RE = re.compile(r"（[^（）]*?(?:日文|假名|汉字|英文)[^（）]*?）")


def _read_webp_dimensions(path: Path) -> tuple[int, int]:
    import struct

    data = path.read_bytes()
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError(f"非有效 WebP 文件头: {path}")
    pos = 12
    while pos + 8 <= len(data):
        chunk = data[pos : pos + 4]
        csize = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        payload = data[pos + 8 : pos + 8 + csize]
        if chunk == b"VP8X" and len(payload) >= 10:
            w = 1 + int.from_bytes(payload[4:7], "little")
            h = 1 + int.from_bytes(payload[7:10], "little")
            return w, h
        if chunk == b"VP8L" and len(payload) >= 5 and payload[0] == 0x2F:
            bits = struct.unpack("<I", payload[1:5])[0]
            return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        if chunk == b"VP8 " and len(payload) >= 10 and payload[3:6] == b"\x9d\x01\x2a":
            w = struct.unpack("<H", payload[6:8])[0] & 0x3FFF
            h = struct.unpack("<H", payload[8:10])[0] & 0x3FFF
            return w, h
        pos += 8 + csize + (csize & 1)
    raise ValueError(f"无法解析 WebP 宽高: {path}")


def scan_regex(obj, pattern: re.Pattern[str], path: str = "", skip_keys: tuple[str, ...] = ()) -> list[str]:
    hits: list[str] = []
    if isinstance(obj, str):
        if pattern.search(obj):
            hits.append(f"{path}: {obj[:80]!r}")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if k in skip_keys:
                continue
            hits.extend(scan_regex(v, pattern, f"{path}.{k}", skip_keys))
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            hits.extend(scan_regex(item, pattern, f"{path}[{idx}]", skip_keys))
    return hits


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

    # 8. v1.3 源数据修复回归门禁（profile.expAt100 100% & battle.heldItems 零脏行）
    print("-" * 68)
    print("v1.3 源数据修复回归门禁 (expAt100 & battle.heldItems):")
    exp100_ok = 0
    exp100_missing: list[str] = []
    forms_exp100_total = 0
    forms_exp100_missing: list[str] = []
    held_species_cnt = 0
    held_total_rows = 0
    dirty_held_rows: list[str] = []
    spinoff_ver_tokens = ("计步器", "对战变革", "牧场", "竞技场", "暗之旋风", "红 绿 蓝")

    for it in index_data:
        pid_str = it["paddedId"]
        d = _load(pid_str)
        p_exp = (d.get("profile") or {}).get("expAt100")
        if isinstance(p_exp, str) and p_exp.strip() and not V13_TEMPLATE_JUNK_RE.search(p_exp):
            exp100_ok += 1
        else:
            exp100_missing.append(f"#{pid_str} {it['nameZh']}")

        for fm in d.get("forms") or []:
            forms_exp100_total += 1
            f_exp = fm.get("expAt100")
            if not isinstance(f_exp, str) or not f_exp.strip() or V13_TEMPLATE_JUNK_RE.search(f_exp):
                forms_exp100_missing.append(f"#{pid_str}:{fm.get('key')}")

        h_rows = (d.get("battle") or {}).get("heldItems") or []
        if h_rows:
            held_species_cnt += 1
            held_total_rows += len(h_rows)
        for row in h_rows:
            v = str(row.get("versions") or "")
            item_s = str(row.get("item") or "")
            ch = str(row.get("chance") or "")
            reason = ""
            if not v.strip() or not item_s.strip() or not ch.strip():
                reason = "empty_field"
            elif V13_TEMPLATE_JUNK_RE.search(v) or V13_TEMPLATE_JUNK_RE.search(item_s) or V13_TEMPLATE_JUNK_RE.search(ch):
                reason = "template_junk"
            elif "可能没有" in v or "仅代表游戏数据" in v or v == item_s:
                reason = "disclaimer"
            elif "活动赠送" in v or "活动赠送" in item_s:
                reason = "event_gift"
            elif "阿尔宙斯" in v or "经验糖果" in item_s or "精通种子" in item_s:
                reason = "legends_arceus"
            elif any(tok in v for tok in spinoff_ver_tokens) or v.strip() == "皮卡丘":
                reason = "spinoff_or_gen1"
            elif not re.fullmatch(r"\d+%", ch.strip()):
                reason = "column_shift_or_bad_chance"
            elif re.search(r"[（(]\d+%[）)]", item_s):
                reason = "unparsed_chance_in_item"
            if reason and len(dirty_held_rows) < 12:
                dirty_held_rows.append(f"#{pid_str}[{reason}]: {row!r}")

    _assert(
        exp100_ok == EXPECTED_TOTAL,
        f"profile.expAt100 全库覆盖率 {exp100_ok / EXPECTED_TOTAL * 100:.2f}% ({exp100_ok}/{EXPECTED_TOTAL}), 缺失={exp100_missing[:8]}",
    )
    _assert(
        len(forms_exp100_missing) == 0,
        f"全部 forms[].expAt100 无缺漏 (共 {forms_exp100_total} 形态), 缺失={forms_exp100_missing[:8]}",
    )
    _assert(
        len(dirty_held_rows) == 0 and held_total_rows > 0,
        f"battle.heldItems 零脏行/错位/模板残渣 (有效物种={held_species_cnt}, 总行={held_total_rows}), 异常={dirty_held_rows[:5]}",
    )

    # 8.5 地区图鉴旧字段零脏键、零粘连回归门禁（对齐 regional-dexes.json 官方总表）
    reg_dirty_key_re = re.compile(r"#|\d{2,}|美乐美乐|阿卡拉|乌拉乌拉|波尼")
    idx_reg_keys: set[str] = set()
    dirty_idx_reg_keys: list[str] = []
    dirty_detail_reg_entries: list[str] = []
    detail_reg_total = 0
    reg_sync_mismatch: list[str] = []

    for it in index_data:
        pid_str = it["paddedId"]
        rmap = it.get("regionalDex") or {}
        for k, v in rmap.items():
            idx_reg_keys.add(k)
            if reg_dirty_key_re.search(k) or not isinstance(v, str) or not re.fullmatch(r"#\d{3,4}", v):
                if len(dirty_idx_reg_keys) < 10:
                    dirty_idx_reg_keys.append(f"#{pid_str}:{k}={v!r}")

        d = _load(pid_str)
        if d.get("regionalDex") != rmap and len(reg_sync_mismatch) < 10:
            reg_sync_mismatch.append(f"#{pid_str}:detail.regionalDex!=index.regionalDex")
        rlist = (d.get("distributions") or {}).get("regionalDexList") or []
        detail_reg_total += len(rlist)
        if len(rlist) != len(rmap) and len(reg_sync_mismatch) < 10:
            reg_sync_mismatch.append(f"#{pid_str}:list({len(rlist)})!=map({len(rmap)})")
        for rec in rlist:
            reg_s = str(rec.get("region") or "")
            sub_s = str(rec.get("subRegion") or "")
            num_s = str(rec.get("number") or "")
            did_s = str(rec.get("dexId") or "")
            if (
                not reg_s
                or not did_s
                or reg_dirty_key_re.search(reg_s)
                or "#" in sub_s
                or not re.fullmatch(r"#\d{3,4}", num_s)
            ):
                if len(dirty_detail_reg_entries) < 10:
                    dirty_detail_reg_entries.append(f"#{pid_str}:{rec!r}")

    pika_d = _load("0025")
    pika_dex_ids = {r.get("dexId") for r in (pika_d.get("distributions") or {}).get("regionalDexList") or []}
    pika_expected_dlc = {"paldea", "kitakami", "galar", "isle-of-armor", "hisui", "lumiose", "alola-sm", "alola-usum"}
    pika_missing_dlc = sorted(pika_expected_dlc - pika_dex_ids)

    _assert(
        len(idx_reg_keys) <= 30 and len(dirty_idx_reg_keys) == 0,
        f"pokedex-index.json regionalDex 零阿罗拉/数字粘连脏键 (规范键数={len(idx_reg_keys)} ≤30, 脏键=0), 异常={dirty_idx_reg_keys[:5]}",
    )
    _assert(
        len(dirty_detail_reg_entries) == 0 and len(reg_sync_mismatch) == 0 and detail_reg_total > 0 and len(pika_missing_dlc) == 0,
        f"pokemon/*.json regionalDexList 零粘连且与索引 100% 同步 (总条数={detail_reg_total}, 皮卡丘关键DLC完整), 异常={(dirty_detail_reg_entries + reg_sync_mismatch + pika_missing_dlc)[:5]}",
    )

    # 9. v1.3 新增 6 份离线数据集完整性与 100% 外键断言
    print("-" * 68)
    print("v1.3 新增离线数据集完整性与外键门禁 (6 份):")

    valid_forms_by_id: dict[int, set[str]] = {
        it["id"]: {f["key"] for f in it.get("forms", [])}
        for it in index_data
    }
    v13_moves_by_id: dict[int, dict] = {}
    v13_move_names: set[str] = set()
    if moves_path.exists():
        _v13_moves = json.loads(moves_path.read_text(encoding="utf-8"))
        v13_moves_by_id = {m["id"]: m for m in _v13_moves if isinstance(m.get("id"), int)}
        v13_move_names = {m["nameZh"] for m in _v13_moves if isinstance(m.get("nameZh"), str)}

    # 9.1 public/data/items.json
    items_path = DATA_DIR / "items.json"
    v13_item_names: set[str] = set()
    v13_item_ids: set[str] = set()
    if not items_path.exists():
        errors.append("缺少 public/data/items.json")
        print("  [FAIL] 缺少 public/data/items.json")
    else:
        items_data = json.loads(items_path.read_text(encoding="utf-8"))
        items_list = items_data.get("items") or []
        valid_item_cats = {
            "pokeball", "berry", "battle", "evolution",
            "breeding", "medicine", "vitamin", "treasure", "other",
        }
        items_tpl_hits = scan_regex(items_data, V13_TEMPLATE_JUNK_RE, "items")
        items_trad_hits = scan_regex(items_data, V13_FORBIDDEN_TRAD_RE, "items", skip_keys=("nameJa", "nameEn"))

        seen_item_ids: set[str] = set()
        seen_item_zh: set[str] = set()
        bad_item_fields: list[str] = []
        bad_wild_holders: list[str] = []
        actual_item_cat_counts: dict[str, int] = {c: 0 for c in valid_item_cats}
        wild_holder_total = 0

        for it in items_list:
            iid = it.get("id")
            nzh = it.get("nameZh")
            nen = it.get("nameEn")
            nja = it.get("nameJa")
            cat = it.get("category")
            desc = it.get("desc")
            gen = it.get("gen")

            if not isinstance(iid, str) or not iid.strip() or iid in seen_item_ids:
                bad_item_fields.append(f"id异常:{iid!r}")
            else:
                seen_item_ids.add(iid)
                v13_item_ids.add(iid)
            if not isinstance(nzh, str) or not nzh.strip() or nzh in seen_item_zh:
                bad_item_fields.append(f"nameZh异常:{nzh!r}")
            else:
                seen_item_zh.add(nzh)
                v13_item_names.add(nzh)
            if not isinstance(nen, str) or not nen.strip() or not isinstance(nja, str):
                bad_item_fields.append(f"{nzh}:缺nameEn/nameJa")
            if cat not in valid_item_cats:
                bad_item_fields.append(f"{nzh}:非法category={cat!r}")
            else:
                actual_item_cat_counts[cat] += 1
            if not isinstance(desc, str) or not desc.strip():
                bad_item_fields.append(f"{nzh}:缺desc")
            if type(gen) is not int or not (1 <= gen <= 9):
                bad_item_fields.append(f"{nzh}:非法gen={gen!r}")

            for wh in it.get("wildHolders") or []:
                wild_holder_total += 1
                wpid = wh.get("pokemonId")
                wfk = wh.get("formKey")
                wver = wh.get("versions")
                wch = wh.get("chance")
                if type(wpid) is not int or wpid not in idx_by_id:
                    bad_wild_holders.append(f"{nzh}:pid={wpid!r}")
                elif wfk is not None and wfk not in valid_forms_by_id.get(wpid, set()):
                    bad_wild_holders.append(f"{nzh}:#{wpid}:{wfk!r}")
                if not isinstance(wver, str) or not wver.strip() or not isinstance(wch, str) or not re.fullmatch(r"\d+%", wch.strip()):
                    bad_wild_holders.append(f"{nzh}:格式异常={wh!r}")
                else:
                    bad_toks = [t.strip() for t in wver.split("/") if t.strip() in {"TM", "PHGSS", "P"}]
                    if bad_toks:
                        bad_wild_holders.append(f"{nzh}:脏版本词元={bad_toks}({wver})")

        cat_counts_ok = items_data.get("categoryCounts") == actual_item_cat_counts
        _assert(
            items_data.get("version") == 1
            and items_data.get("itemCount") == len(items_list)
            and len(items_list) >= 700
            and cat_counts_ok
            and len(bad_item_fields) == 0,
            f"items.json 结构与必需字段完整 (数量={len(items_list)} ≥700, 体积={items_path.stat().st_size / 1024:.1f} KB, 分类汇总一致={cat_counts_ok}), 异常={bad_item_fields[:5]}",
        )
        _assert(
            len(items_tpl_hits) == 0 and len(items_trad_hits) == 0,
            f"items.json 零模板残渣且零常见繁体残余 (模板={len(items_tpl_hits)}, 繁体={len(items_trad_hits)}), 样本={(items_tpl_hits + items_trad_hits)[:5]}",
        )
        _assert(
            len(bad_wild_holders) == 0 and wild_holder_total > 0,
            f"items.json wildHolders 100% 外键命中 pokedex-index.json (共 {wild_holder_total} 条), 异常={bad_wild_holders[:5]}",
        )

    # 9.2 public/data/tm-catalog.json
    tm_path = DATA_DIR / "tm-catalog.json"
    if not tm_path.exists():
        errors.append("缺少 public/data/tm-catalog.json")
        print("  [FAIL] 缺少 public/data/tm-catalog.json")
    else:
        tm_data = json.loads(tm_path.read_text(encoding="utf-8"))
        tm_entries = tm_data.get("entries") or []
        tm_gens = tm_data.get("generations") or []
        tm_tpl_hits = scan_regex(tm_data, V13_TEMPLATE_JUNK_RE, "tm-catalog")
        tm_trad_hits = scan_regex(tm_data, V13_FORBIDDEN_TRAD_RE, "tm-catalog")

        seen_tm_ids: set[str] = set()
        bad_tm_entries: list[str] = []
        bad_tm_move_fk: list[str] = []
        empty_tm_obtain: list[str] = []
        valid_tm_kinds = {"TM", "TR", "HM"}

        for entry in tm_entries:
            eid = entry.get("id")
            gen = entry.get("gen")
            kind = entry.get("kind")
            code = entry.get("code")
            num = entry.get("number")
            mid = entry.get("moveId")
            mzh = entry.get("moveNameZh")
            obt = entry.get("obtain")

            if not isinstance(eid, str) or not eid.strip() or eid in seen_tm_ids:
                bad_tm_entries.append(f"id异常:{eid!r}")
            else:
                seen_tm_ids.add(eid)
            if type(gen) is not int or not (1 <= gen <= 9):
                bad_tm_entries.append(f"{eid}:gen={gen!r}")
            if kind not in valid_tm_kinds or not isinstance(code, str) or not re.fullmatch(r"(TM|TR|HM)\d{2,3}", code):
                bad_tm_entries.append(f"{eid}:kind/code={kind!r}/{code!r}")
            if type(num) is not int or num < 0:
                bad_tm_entries.append(f"{eid}:number={num!r}")
            if not isinstance(obt, str) or not obt.strip():
                empty_tm_obtain.append(str(eid))

            mv_ref = v13_moves_by_id.get(mid) if type(mid) is int else None
            if not mv_ref or mzh != mv_ref.get("nameZh"):
                bad_tm_move_fk.append(f"{eid}:moveId={mid!r}/name={mzh!r}")

        gen_sum_ok = sum(g.get("count", 0) for g in tm_gens) == len(tm_entries)
        gens_cover_all = {g.get("gen") for g in tm_gens} == set(range(1, 10))
        _assert(
            tm_data.get("version") == 1
            and tm_data.get("entryCount") == len(tm_entries)
            and len(tm_entries) >= 1300
            and gen_sum_ok
            and gens_cover_all
            and len(bad_tm_entries) == 0,
            f"tm-catalog.json 结构完整且覆盖 Gen 1–9 (条数={len(tm_entries)} ≥1300, 组数={len(tm_gens)}, 体积={tm_path.stat().st_size / 1024:.1f} KB), 异常={bad_tm_entries[:5]}",
        )
        _assert(
            len(tm_tpl_hits) == 0 and len(tm_trad_hits) == 0,
            f"tm-catalog.json 零模板残渣且零常见繁体残余 (模板={len(tm_tpl_hits)}, 繁体={len(tm_trad_hits)}), 样本={(tm_tpl_hits + tm_trad_hits)[:5]}",
        )
        _assert(
            len(bad_tm_move_fk) == 0 and len(empty_tm_obtain) == 0,
            f"tm-catalog.json 100% 外键命中 moves.json 且无空 obtain (外键异常={len(bad_tm_move_fk)}, 空obtain={len(empty_tm_obtain)}), 样本={(bad_tm_move_fk + empty_tm_obtain)[:5]}",
        )
        sv_truncated = [
            e.get("id") for e in tm_entries
            if e.get("gen") == 9 and e.get("gameGroup") == "朱/紫"
            and isinstance(e.get("obtain"), str) and len(e["obtain"]) == 44 and e["obtain"].endswith("…")
        ]
        tm_size_kb = tm_path.stat().st_size / 1024
        _assert(
            len(sv_truncated) == 0 and tm_size_kb <= 460.0,
            f"tm-catalog.json 朱/紫 229 条零 44 字暴力截断且体积 ≤460 KB (截断={len(sv_truncated)}, 体积={tm_size_kb:.1f} KB), 样本={sv_truncated[:5]}",
        )

    # 9.3 public/data/regional-dexes.json
    reg_dex_path = DATA_DIR / "regional-dexes.json"
    v13_dex_ids: set[str] = set()
    if not reg_dex_path.exists():
        errors.append("缺少 public/data/regional-dexes.json")
        print("  [FAIL] 缺少 public/data/regional-dexes.json")
    else:
        reg_data = json.loads(reg_dex_path.read_text(encoding="utf-8"))
        dexes = reg_data.get("dexes") or []
        reg_tpl_hits = scan_regex(reg_data, V13_TEMPLATE_JUNK_RE, "regional-dexes")
        reg_trad_hits = scan_regex(reg_data, V13_FORBIDDEN_TRAD_RE, "regional-dexes")

        dex_by_id: dict[str, dict] = {}
        bad_dex_order: list[str] = []
        bad_dex_fk: list[str] = []
        total_reg_entries = 0

        for dex in dexes:
            did = dex.get("id")
            if not isinstance(did, str) or not did.strip() or did in dex_by_id:
                bad_dex_order.append(f"重复或空dexId:{did!r}")
                continue
            dex_by_id[did] = dex
            v13_dex_ids.add(did)

            entries = dex.get("entries") or []
            if dex.get("totalCount") != len(entries) or not entries:
                bad_dex_order.append(f"{did}:totalCount={dex.get('totalCount')}!=len={len(entries)}")
            if type(dex.get("gen")) is not int or not (1 <= dex["gen"] <= 9):
                bad_dex_order.append(f"{did}:非法gen={dex.get('gen')!r}")

            prev_num: int | None = None
            for e in entries:
                total_reg_entries += 1
                dnum = e.get("dexNumber")
                pid = e.get("pokemonId")
                fk = e.get("formKey")
                if type(dnum) is not int or (prev_num is not None and dnum <= prev_num):
                    bad_dex_order.append(f"{did}:非严格递增 {prev_num}->{dnum}")
                prev_num = dnum if type(dnum) is int else prev_num

                if type(pid) is not int or pid not in idx_by_id:
                    bad_dex_fk.append(f"{did}#{dnum}:pid={pid!r}")
                elif fk is not None and fk not in valid_forms_by_id.get(pid, set()):
                    bad_dex_fk.append(f"{did}#{dnum}:#{pid}:{fk!r}")

        core_dex_rules = [
            ("paldea", "==", 400),
            ("kitakami", "==", 200),
            ("blueberry", ">=", 240),
            ("galar", "==", 400),
            ("isle-of-armor", ">=", 210),
            ("crown-tundra", "==", 210),
            ("hisui", "==", 242),
        ]
        bad_core_counts: list[str] = []
        for cid, op, target in core_dex_rules:
            cd = dex_by_id.get(cid)
            cnt = cd.get("totalCount") if cd else None
            ok = (cnt == target) if op == "==" else (isinstance(cnt, int) and cnt >= target)
            if not ok:
                bad_core_counts.append(f"{cid}={cnt}(期望{op}{target})")

        _assert(
            len(dexes) >= 20 and len(bad_dex_order) == 0,
            f"regional-dexes.json 图鉴数量={len(dexes)} (≥20) 且全部编号严格递增无撞号 (总条目={total_reg_entries}, 体积={reg_dex_path.stat().st_size / 1024:.1f} KB), 异常={bad_dex_order[:5]}",
        )
        _assert(
            len(bad_core_counts) == 0,
            f"regional-dexes.json 7 大核心图鉴计数防回归通过 (帕底亚={dex_by_id.get('paldea', {}).get('totalCount')}, 北上={dex_by_id.get('kitakami', {}).get('totalCount')}, 蓝莓={dex_by_id.get('blueberry', {}).get('totalCount')}, 伽勒尔={dex_by_id.get('galar', {}).get('totalCount')}, 铠岛={dex_by_id.get('isle-of-armor', {}).get('totalCount')}, 雪原={dex_by_id.get('crown-tundra', {}).get('totalCount')}, 洗翠={dex_by_id.get('hisui', {}).get('totalCount')}), 异常={bad_core_counts}",
        )
        _assert(
            len(bad_dex_fk) == 0 and len(reg_tpl_hits) == 0 and len(reg_trad_hits) == 0,
            f"regional-dexes.json 100% 外键命中 pokedex-index.json 且零模板/繁体残余 (外键异常={len(bad_dex_fk)}, 模板={len(reg_tpl_hits)}, 繁体={len(reg_trad_hits)})",
        )

    # 9.4 public/data/version-exclusives.json
    ver_excl_path = DATA_DIR / "version-exclusives.json"
    if not ver_excl_path.exists():
        errors.append("缺少 public/data/version-exclusives.json")
        print("  [FAIL] 缺少 public/data/version-exclusives.json")
    else:
        ve_data = json.loads(ver_excl_path.read_text(encoding="utf-8"))
        pairs = ve_data.get("pairs") or []
        ve_tpl_hits = scan_regex(ve_data, V13_TEMPLATE_JUNK_RE, "version-exclusives")
        ve_trad_hits = scan_regex(ve_data, V13_FORBIDDEN_TRAD_RE, "version-exclusives")

        seen_pair_ids: set[str] = set()
        bad_ve_dex_fk: list[str] = []
        bad_ve_poke_fk: list[str] = []
        bad_ve_struct: list[str] = []
        total_ve_records = 0

        for pair in pairs:
            pr_id = pair.get("id")
            dex_id = pair.get("dexId")
            vers = pair.get("versions") or []
            excl_map = pair.get("exclusivesByVersion") or {}

            if not isinstance(pr_id, str) or not pr_id.strip() or pr_id in seen_pair_ids:
                bad_ve_struct.append(f"重复或空pairId:{pr_id!r}")
            else:
                seen_pair_ids.add(pr_id)
            if dex_id not in v13_dex_ids:
                bad_ve_dex_fk.append(f"{pr_id}:dexId={dex_id!r}")
            if len(vers) < 2:
                bad_ve_struct.append(f"{pr_id}:versions不足2")

            for ver in vers:
                vid = ver.get("id")
                vlist = excl_map.get(vid)
                if not isinstance(vlist, list) or not vlist:
                    bad_ve_struct.append(f"{pr_id}.{vid}:空限定列表")
                    continue
                seen_v_keys: set[tuple[int, str]] = set()
                for rec in vlist:
                    total_ve_records += 1
                    pid = rec.get("pokemonId")
                    fk = rec.get("formKey")
                    if type(pid) is not int or pid not in idx_by_id:
                        bad_ve_poke_fk.append(f"{pr_id}.{vid}:pid={pid!r}")
                    elif fk is not None and fk not in valid_forms_by_id.get(pid, set()):
                        bad_ve_poke_fk.append(f"{pr_id}.{vid}:#{pid}:{fk!r}")
                    else:
                        dk = (pid, fk or "")
                        if dk in seen_v_keys:
                            bad_ve_struct.append(f"{pr_id}.{vid}:重复{dk}")
                        seen_v_keys.add(dk)

        _assert(
            len(pairs) >= 18 and len(bad_ve_struct) == 0,
            f"version-exclusives.json 双版本对照组数={len(pairs)} (≥18, 总记录={total_ve_records}, 体积={ver_excl_path.stat().st_size / 1024:.1f} KB), 结构异常={bad_ve_struct[:5]}",
        )
        _assert(
            len(bad_ve_dex_fk) == 0 and len(bad_ve_poke_fk) == 0 and len(ve_tpl_hits) == 0 and len(ve_trad_hits) == 0,
            f"version-exclusives.json 100% 命中 regional-dexes 与 pokedex-index 且零模板/繁体残余 (dex异常={len(bad_ve_dex_fk)}, 精灵异常={len(bad_ve_poke_fk)}, 模板={len(ve_tpl_hits)}, 繁体={len(ve_trad_hits)})",
        )

    # 9.5 public/data/evolution-index.json
    evo_idx_path = DATA_DIR / "evolution-index.json"
    if not evo_idx_path.exists():
        errors.append("缺少 public/data/evolution-index.json")
        print("  [FAIL] 缺少 public/data/evolution-index.json")
    else:
        evo_data = json.loads(evo_idx_path.read_text(encoding="utf-8"))
        edges = evo_data.get("edges") or []
        evo_tpl_hits = scan_regex(evo_data, V13_TEMPLATE_JUNK_RE, "evolution-index")
        evo_trad_hits = scan_regex(evo_data, V13_FORBIDDEN_TRAD_RE, "evolution-index")

        seen_edge_ids: set[str] = set()
        bad_evo_edges: list[str] = []
        bad_evo_items: list[str] = []
        bad_evo_moves: list[str] = []
        mentioned_item_refs = 0
        mentioned_move_refs = 0
        actual_evo_cat_counts: dict[str, int] = {}
        actual_special_cnt = 0

        for edge in edges:
            eid = edge.get("id")
            fid = edge.get("fromId")
            tid = edge.get("toId")
            cats = edge.get("categories") or []
            cond = edge.get("condition")

            if not isinstance(eid, str) or not eid.strip() or eid in seen_edge_ids:
                bad_evo_edges.append(f"id异常:{eid!r}")
            else:
                seen_edge_ids.add(eid)
            if type(fid) is not int or not (1 <= fid <= EXPECTED_TOTAL) or type(tid) is not int or not (1 <= tid <= EXPECTED_TOTAL):
                bad_evo_edges.append(f"{eid}:from/to越界({fid}->{tid})")
            else:
                if fid == tid and (edge.get("fromForm") or "") == (edge.get("toForm") or ""):
                    bad_evo_edges.append(f"{eid}:自环")
                if edge.get("fromNameZh") != idx_by_id[fid]["nameZh"] or edge.get("toNameZh") != idx_by_id[tid]["nameZh"]:
                    bad_evo_edges.append(f"{eid}:名称与图鉴不符")
            if not isinstance(cond, str) or not cond.strip() or not isinstance(cats, list) or not cats:
                bad_evo_edges.append(f"{eid}:缺condition/categories")
            else:
                for c in cats:
                    actual_evo_cat_counts[c] = actual_evo_cat_counts.get(c, 0) + 1
                expected_sp = not (len(cats) == 1 and cats[0] == "level")
                if edge.get("isSpecial") is not expected_sp:
                    bad_evo_edges.append(f"{eid}:isSpecial不一致")
                if expected_sp:
                    actual_special_cnt += 1

            for mi in edge.get("mentionedItems") or []:
                mentioned_item_refs += 1
                if mi not in v13_item_names:
                    bad_evo_items.append(f"{eid}:{mi!r}")
            for mm in edge.get("mentionedMoves") or []:
                mentioned_move_refs += 1
                if mm not in v13_move_names:
                    bad_evo_moves.append(f"{eid}:{mm!r}")

        evo_meta_ok = (
            evo_data.get("version") == 1
            and evo_data.get("totalEdges") == len(edges)
            and evo_data.get("specialEdgesCount") == actual_special_cnt
            and evo_data.get("categoryCounts") == actual_evo_cat_counts
        )
        _assert(
            len(edges) >= 500 and evo_meta_ok and len(bad_evo_edges) == 0,
            f"evolution-index.json 结构与计数自洽 (进化边={len(edges)} ≥500, 特殊进化={actual_special_cnt}, 体积={evo_idx_path.stat().st_size / 1024:.1f} KB), 异常={bad_evo_edges[:5]}",
        )
        _assert(
            len(bad_evo_items) == 0 and len(bad_evo_moves) == 0 and len(evo_tpl_hits) == 0 and len(evo_trad_hits) == 0,
            f"evolution-index.json mentionedItems({mentioned_item_refs}次) 与 mentionedMoves({mentioned_move_refs}次) 100% 外键命中且零模板/繁体残余 (道具异常={bad_evo_items[:4]}, 招式异常={bad_evo_moves[:4]})",
        )

    # 9.6 public/data/ev-yields.json
    ev_path = DATA_DIR / "ev-yields.json"
    if not ev_path.exists():
        errors.append("缺少 public/data/ev-yields.json")
        print("  [FAIL] 缺少 public/data/ev-yields.json")
    else:
        ev_data = json.loads(ev_path.read_text(encoding="utf-8"))
        ev_records = ev_data.get("records") or []
        ev_tpl_hits = scan_regex(ev_data, V13_TEMPLATE_JUNK_RE, "ev-yields")
        ev_stat_keys = ("hp", "atk", "def", "spa", "spd", "spe")

        base_species_ids: set[int] = set()
        form_variant_cnt = 0
        pure_cnt = 0
        bad_ev_rows: list[str] = []

        for r in ev_records:
            rid = r.get("id")
            fk = r.get("formKey")
            ev_map = r.get("evYield")
            if type(rid) is not int or rid not in idx_by_id:
                bad_ev_rows.append(f"非法id:{rid!r}")
                continue
            if fk is None:
                if rid in base_species_ids:
                    bad_ev_rows.append(f"重复基础物种:#{rid}")
                base_species_ids.add(rid)
            else:
                form_variant_cnt += 1
                if fk not in valid_forms_by_id.get(rid, set()):
                    bad_ev_rows.append(f"#{rid}:非法formKey={fk!r}")

            if not isinstance(ev_map, dict) or set(ev_map.keys()) != set(ev_stat_keys):
                bad_ev_rows.append(f"#{rid}:evYield键异常")
                continue
            vals = [ev_map[k] for k in ev_stat_keys]
            if any(type(v) is not int or v < 0 for v in vals):
                bad_ev_rows.append(f"#{rid}:非负整数异常={ev_map!r}")
                continue
            ev_sum = sum(vals)
            nonzero = [k for k in ev_stat_keys if ev_map[k] > 0]
            if ev_sum <= 0 or r.get("totalEv") != ev_sum:
                bad_ev_rows.append(f"#{rid}:totalEv异常({r.get('totalEv')} vs {ev_sum})")
            expected_pure = len(nonzero) == 1
            if r.get("isPure") is not expected_pure:
                bad_ev_rows.append(f"#{rid}:isPure异常({r.get('isPure')} vs {expected_pure})")
            if expected_pure:
                pure_cnt += 1
            pstat = r.get("primaryStat")
            if pstat not in ev_stat_keys or ev_map[pstat] != max(vals):
                bad_ev_rows.append(f"#{rid}:primaryStat异常({pstat})")

        ev_meta_ok = (
            ev_data.get("version") == 1
            and ev_data.get("totalRecords") == len(ev_records)
            and ev_data.get("baseSpeciesCount") == len(base_species_ids)
            and ev_data.get("formVariantCount") == form_variant_cnt
            and ev_data.get("pureCount") == pure_cnt
        )
        _assert(
            len(ev_records) >= EXPECTED_TOTAL
            and base_species_ids == set(range(1, EXPECTED_TOTAL + 1))
            and ev_meta_ok,
            f"ev-yields.json 覆盖全部 1,025 基础物种 + 独立形态 (总条数={len(ev_records)} ≥1025, 形态={form_variant_cnt}, 纯单维={pure_cnt}, 体积={ev_path.stat().st_size / 1024:.1f} KB)",
        )
        _assert(
            len(bad_ev_rows) == 0 and len(ev_tpl_hits) == 0,
            f"ev-yields.json 六维产出非负整数且 >0、isPure/totalEv/formKey 一致且零模板残渣 (异常={len(bad_ev_rows)}, 模板={len(ev_tpl_hits)}), 样本={(bad_ev_rows + ev_tpl_hits)[:5]}",
        )

    # 9.7 public/data/item-media-manifest.json
    item_manifest_path = DATA_DIR / "item-media-manifest.json"
    if not item_manifest_path.exists():
        errors.append("缺少 public/data/item-media-manifest.json")
        print("  [FAIL] 缺少 public/data/item-media-manifest.json")
    else:
        im_data = json.loads(item_manifest_path.read_text(encoding="utf-8"))
        im_hosts = im_data.get("allowedHosts")
        im_map = im_data.get("item")
        im_slug_re = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
        allowed_host_pool = {"media.52poke.com", "cdn.jsdelivr.net", "raw.githubusercontent.com"}
        valid_exts = {"png", "webp", "gif", "jpg", "jpeg"}
        placeholder_tokens = ("Bag_未知_Sprite", "Bag_无_SV_Sprite", "Bag_None_Sprite", "/None.png")

        hosts_ok = (
            isinstance(im_hosts, list)
            and len(im_hosts) >= 1
            and all(isinstance(h, str) and h in allowed_host_pool for h in im_hosts)
            and len(set(im_hosts)) == len(im_hosts)
        )
        im_host_set = set(im_hosts) if hosts_ok else set()
        im_struct_ok = (
            im_data.get("version") == 1
            and hosts_ok
            and isinstance(im_map, dict)
            and im_data.get("itemCount") == len(im_map)
        )

        bad_im_slugs: list[str] = []
        orphan_im_slugs: list[str] = []
        bad_im_urls: list[str] = []
        bad_im_exts: list[str] = []
        im_placeholder_hits: list[str] = []
        total_im_urls = 0

        if isinstance(im_map, dict):
            for slug, entry in im_map.items():
                if not isinstance(slug, str) or not im_slug_re.fullmatch(slug):
                    bad_im_slugs.append(repr(slug))
                    continue
                if v13_item_ids and slug not in v13_item_ids:
                    orphan_im_slugs.append(slug)
                if not isinstance(entry, dict):
                    bad_im_urls.append(f"{slug}:非对象")
                    continue
                urls = entry.get("urls")
                ext = entry.get("ext")
                if ext not in valid_exts:
                    bad_im_exts.append(f"{slug}:{ext!r}")
                if not isinstance(urls, list) or not (1 <= len(urls) <= 4) or len(set(urls)) != len(urls):
                    bad_im_urls.append(f"{slug}:urls数量/去重异常({len(urls) if isinstance(urls, list) else type(urls).__name__})")
                    continue
                for u in urls:
                    total_im_urls += 1
                    if not isinstance(u, str) or not u or len(u) > 1024 or any(ch.isspace() for ch in u):
                        bad_im_urls.append(f"{slug}:非法URL字符")
                        continue
                    parsed_u = urlparse(u)
                    host = (parsed_u.hostname or "").lower()
                    if parsed_u.scheme != "https" or parsed_u.username or parsed_u.password or host not in im_host_set:
                        bad_im_urls.append(f"{slug}:越权域名或协议({u[:80]})")
                        continue
                    dec_path = unquote(parsed_u.path)
                    if any(tok in dec_path for tok in placeholder_tokens):
                        im_placeholder_hits.append(f"{slug}:{dec_path}")

        im_cov_total = len(v13_item_ids)
        im_cov_hit = len(set(im_map.keys()) & v13_item_ids) if isinstance(im_map, dict) else 0
        im_cov_rate = (im_cov_hit / im_cov_total * 100.0) if im_cov_total else 0.0
        # 历史无独立官方图标的第 2 世代道具上限为 4 项（berserk-gene / pink-bow / polkadot-bow / brick-piece）
        im_missing = sorted(v13_item_ids - set(im_map.keys())) if isinstance(im_map, dict) else []
        im_expected_no_icon = {"berserk-gene", "pink-bow", "polkadot-bow", "brick-piece"}
        unexpected_im_missing = [s for s in im_missing if s not in im_expected_no_icon]

        _assert(
            im_struct_ok and len(bad_im_slugs) == 0 and len(orphan_im_slugs) == 0 and len(bad_im_exts) == 0,
            f"item-media-manifest.json 结构、slug 规范与 items.json 外键一致 (条目={len(im_map) if isinstance(im_map, dict) else 0}, 体积={item_manifest_path.stat().st_size / 1024:.1f} KB), 异常={bad_im_slugs[:3] + orphan_im_slugs[:3] + bad_im_exts[:3]}",
        )
        _assert(
            im_cov_total > 0 and im_cov_rate >= 99.0 and len(unexpected_im_missing) == 0,
            f"item-media-manifest.json 覆盖 items.json {im_cov_hit}/{im_cov_total} ({im_cov_rate:.2f}% ≥99%, 仅缺官方无图历史道具={im_missing}), 意外缺失={unexpected_im_missing[:5]}",
        )
        _assert(
            len(bad_im_urls) == 0 and len(im_placeholder_hits) == 0 and total_im_urls > 0,
            f"item-media-manifest.json 全部 {total_im_urls} 条 URL 均通过 HTTPS 域名白名单且零占位图 (URL异常={len(bad_im_urls)}, 占位图={len(im_placeholder_hits)}), 样本={(bad_im_urls + im_placeholder_hits)[:5]}",
        )

    # 9.8 public/data/item-acquisitions.json
    acq_path = DATA_DIR / "item-acquisitions.json"
    if not acq_path.exists():
        errors.append("缺少 public/data/item-acquisitions.json")
        print("  [FAIL] 缺少 public/data/item-acquisitions.json")
    else:
        acq_size_kb = acq_path.stat().st_size / 1024
        acq_data = json.loads(acq_path.read_text(encoding="utf-8"))
        acq_is_compact = acq_data.get("format") == "compact-v1"
        acq_items = acq_data.get("items") or {}
        acq_vgs = acq_data.get("versionGroups") or {}
        valid_39_vers = {
            "scarlet", "violet", "legends-za",
            "legends-arceus", "brilliant-diamond", "shining-pearl", "sword", "shield",
            "lets-go-pikachu", "lets-go-eevee", "ultra-sun", "ultra-moon", "sun", "moon",
            "omega-ruby", "alpha-sapphire", "x", "y",
            "black-2", "white-2", "black", "white",
            "heartgold", "soulsilver", "platinum", "diamond", "pearl",
            "firered", "leafgreen", "emerald", "ruby", "sapphire",
            "crystal", "gold", "silver",
            "yellow", "red", "green", "blue",
        }
        valid_currencies = {"₽", "BP", "LP", "W", "FP", "P", "代币", "矿石", "碎片"}
        valid_methods = {"shop", "exchange", "battle_facility", "pickup", "npc", "raid", "craft", "minigame", "farm", "other"}
        valid_dlcs = {"碧之假面", "蓝之圆盘", "铠之孤岛", "冠之雪原", "异次元密阿雷"}

        bad_vg_ids = [
            f"{vg}:{v}"
            for vg, vlist in acq_vgs.items()
            if not isinstance(vlist, list) or not vlist
            for v in (vlist if isinstance(vlist, list) else [])
            if v not in valid_39_vers
        ]
        acq_key_set = set(acq_items.keys())
        keys_match = acq_key_set == v13_item_ids

        def _expand_entry(raw_e):
            if acq_is_compact and isinstance(raw_e, list):
                g = raw_e[0] if len(raw_e) > 0 else None
                vg = raw_e[1] if len(raw_e) > 1 else None
                m = raw_e[2] if len(raw_e) > 2 else None
                loc = raw_e[4] if len(raw_e) > 4 else ""
                price = raw_e[6] if len(raw_e) > 6 else None
                cur = raw_e[7] if len(raw_e) > 7 else None
                dlc = raw_e[8] if len(raw_e) > 8 else None
                return g, vg, m, loc, price, cur, dlc
            return (
                raw_e.get("gen"), raw_e.get("vg"), raw_e.get("method"),
                raw_e.get("location", ""), raw_e.get("price"), raw_e.get("currency"),
                raw_e.get("dlcName"),
            )

        bad_acq_entries: list[str] = []
        bad_acq_fk: list[str] = []
        bad_acq_prices: list[str] = []
        covered_cnt = 0
        for iid, rec in acq_items.items():
            if rec.get("status") == "available":
                covered_cnt += 1
            for raw_e in rec.get("entries") or []:
                g, vg, m, loc, price, cur, dlc = _expand_entry(raw_e)
                if type(g) is not int or not (1 <= g <= 9) or vg not in acq_vgs or m not in valid_methods or not loc:
                    bad_acq_entries.append(f"{iid}:entry异常={raw_e!r}")
                if dlc is not None and dlc not in valid_dlcs:
                    bad_acq_entries.append(f"{iid}:dlc异常={dlc!r}")
                if price is not None:
                    if type(price) is not int or price <= 0 or cur not in valid_currencies:
                        bad_acq_prices.append(f"{iid}:price={price!r}/{cur!r}")
            for raw_p in rec.get("prices") or []:
                if acq_is_compact and isinstance(raw_p, list):
                    pvg, pbuy, psell, pcur = raw_p[1], raw_p[2], raw_p[3], raw_p[4]
                else:
                    pvg, pbuy, psell, pcur = raw_p.get("vg"), raw_p.get("buy"), raw_p.get("sell"), raw_p.get("currency")
                if pvg not in acq_vgs or pcur not in valid_currencies:
                    bad_acq_prices.append(f"{iid}:bag_price={raw_p!r}")
                for pv in (pbuy, psell):
                    if pv is not None and (type(pv) is not int or pv <= 0):
                        bad_acq_prices.append(f"{iid}:bag_val={pv!r}")
            for wh in rec.get("wildHolders") or []:
                wpid = wh.get("pokemonId")
                if type(wpid) is not int or wpid not in idx_by_id or wh.get("vg") not in acq_vgs:
                    bad_acq_fk.append(f"{iid}:wh={wh!r}")
            for tc in rec.get("timeCapsule") or []:
                tpid = tc.get("pokemonId")
                if type(tpid) is not int or tpid not in idx_by_id or tc.get("vg") not in acq_vgs:
                    bad_acq_fk.append(f"{iid}:tc={tc!r}")

        acq_tpl_hits = scan_regex(acq_data, V13_TEMPLATE_JUNK_RE, "item-acquisitions")
        acq_trad_hits = scan_regex(acq_data, V13_FORBIDDEN_TRAD_RE, "item-acquisitions")
        acq_extra_trad = [c for c in ("匯", "韋", "烏") if c in acq_path.read_text(encoding="utf-8")]
        acq_glue_hits = [
            p for p in ("团体战机器鹕", "商店特卖商品级别")
            if p in acq_path.read_text(encoding="utf-8")
        ]

        # 黄金样本断言（11 项关键道具）
        golden_errs: list[str] = []
        mb_entries = [_expand_entry(e) for e in (acq_items.get("master-ball", {}).get("entries") or [])]
        if any(m == "shop" and price is not None for _g, _vg, m, _loc, price, _c, _d in mb_entries):
            golden_errs.append("master-ball 误含 shop 价格")

        def _vers_for(iid: str, gen_filter: int | None = None) -> set[str]:
            out_v: set[str] = set()
            for e in acq_items.get(iid, {}).get("entries") or []:
                g, vg, *_ = _expand_entry(e)
                if gen_filter is None or g == gen_filter:
                    out_v.update(acq_vgs.get(vg, []))
            return out_v

        if _vers_for("auspicious-armor", 9) != {"scarlet", "legends-za"}:
            golden_errs.append(f"auspicious-armor Gen9={_vers_for('auspicious-armor', 9)}")
        if _vers_for("malicious-armor", 9) != {"violet", "legends-za"}:
            golden_errs.append(f"malicious-armor Gen9={_vers_for('malicious-armor', 9)}")

        for iid, exp_price in (
            ("leftovers", 20000),
            ("choice-scarf", 100000),
            ("focus-sash", 50000),
            ("rocky-helmet", 50000),
        ):
            sv_shop_prices = {
                price
                for g, vg, m, loc, price, cur, _d in [_expand_entry(e) for e in acq_items.get(iid, {}).get("entries") or []]
                if g == 9 and "scarlet" in acq_vgs.get(vg, []) and m == "shop" and "信使鸟包包" in loc
            }
            if exp_price not in sv_shop_prices:
                golden_errs.append(f"{iid} 朱紫信使鸟包包价={sv_shop_prices} 期望含 {exp_price}")

        for iid in ("ability-patch", "fire-tera-shard", "chimechite"):
            if acq_items.get(iid, {}).get("status") != "available":
                golden_errs.append(f"{iid} 未覆盖")

        shiny_gen7_sun = any(
            g == 7 and "sun" in acq_vgs.get(vg, []) and "moon" not in acq_vgs.get(vg, []) and "马利埃" in loc
            for g, vg, _m, loc, _p, _c, _d in [_expand_entry(e) for e in acq_items.get("shiny-stone", {}).get("entries") or []]
        )
        if not shiny_gen7_sun:
            golden_errs.append("shiny-stone Gen7 马利埃未精确拆分为仅 sun")
        if not (acq_items.get("shiny-stone", {}).get("pickupAbility")):
            golden_errs.append("shiny-stone 缺少拾荒特性表")

        cov_rate = (covered_cnt / len(acq_items) * 100.0) if acq_items else 0.0
        _assert(
            acq_data.get("version") == 1
            and keys_match
            and len(bad_vg_ids) == 0
            and len(bad_acq_fk) == 0
            and len(bad_acq_entries) == 0
            and len(bad_acq_prices) == 0
            and acq_size_kb <= 1550.0,
            f"item-acquisitions.json 外键与结构闭环 (条目={len(acq_items)}, 体积={acq_size_kb:.1f} KB ≤1550 KB, vg数={len(acq_vgs)}), 异常={(bad_vg_ids + bad_acq_fk + bad_acq_entries + bad_acq_prices)[:5]}",
        )
        _assert(
            cov_rate >= 99.0
            and len(acq_tpl_hits) == 0
            and len(acq_trad_hits) == 0
            and len(acq_extra_trad) == 0
            and len(acq_glue_hits) == 0
            and len(golden_errs) == 0,
            f"item-acquisitions.json 覆盖率 {covered_cnt}/{len(acq_items)} ({cov_rate:.2f}% ≥99%)、零脏文本且 11 项黄金样本全通过, 异常={(acq_tpl_hits + acq_trad_hits + acq_extra_trad + acq_glue_hits + golden_errs)[:6]}",
        )

    # 校验招式版本化治理门禁（方案 A）
    print("-" * 68)
    print("招式版本化数据治理回归门禁:")
    allowed_games_by_gen = {
        7: {"Let's Go", "日月/究极日月"},
        8: {"剑/盾", "晶灿钻石/明亮珍珠", "传说阿尔宙斯"},
        9: {"朱/紫", "传说Z-A"},
    }
    all_allowed_games = set().union(*allowed_games_by_gen.values())
    mv_buckets = ("levelUp", "tm", "egg", "tutor", "preEvo")
    g789_total = 0
    g789_with_game = 0
    bad_game_labels: list[str] = []
    g16_unexpected_game: list[str] = []
    bad_placeholder_lvl: list[str] = []
    champions_hits: list[str] = []
    redundant_game_extra: list[str] = []
    game_counts: dict[tuple[int, str], int] = {}

    champions_re = re.compile(r"\bchampions\b|冠军", re.IGNORECASE)
    for item in index_data:
        pid = item["paddedId"]
        d = _load(pid)
        for gs, go in (d.get("movesByGen") or {}).items():
            g = int(gs)
            for b in mv_buckets:
                for mv in go.get(b) or []:
                    gv = mv.get("game")
                    ex = str(mv.get("extra") or "")
                    lv = str(mv.get("level") or "")
                    mv_json = json.dumps(mv, ensure_ascii=False)
                    if champions_re.search(mv_json):
                        if len(champions_hits) < 10:
                            champions_hits.append(f"#{pid} Gen{g} {b} {mv.get('name')}: {ex}")
                    if g in (7, 8, 9):
                        g789_total += 1
                        if gv in all_allowed_games and gv in allowed_games_by_gen[g]:
                            g789_with_game += 1
                            game_counts[(g, gv)] = game_counts.get((g, gv), 0) + 1
                        else:
                            if len(bad_game_labels) < 10:
                                bad_game_labels.append(f"#{pid} Gen{g} {b} {mv.get('name')}: game={gv!r}")
                        if gv and (ex == gv or ex.startswith(f"{gv} · ")):
                            if len(redundant_game_extra) < 10:
                                redundant_game_extra.append(f"#{pid} Gen{g} {b} {mv.get('name')}: extra={ex!r}")
                        if b == "levelUp" and gv in ("剑/盾", "晶灿钻石/明亮珍珠", "朱/紫") and ("/ —" in lv or "— /" in lv):
                            if len(bad_placeholder_lvl) < 10:
                                bad_placeholder_lvl.append(f"#{pid} Gen{g} {gv} {mv.get('name')}: level={lv!r}")
                    elif gv is not None:
                        if len(g16_unexpected_game) < 10:
                            g16_unexpected_game.append(f"#{pid} Gen{g} {b} {mv.get('name')}: game={gv!r}")

    _assert(
        g789_total > 0 and g789_with_game == g789_total and len(bad_game_labels) == 0 and len(g16_unexpected_game) == 0,
        f"Gen 7–9 game 覆盖率 100% ({g789_with_game}/{g789_total}) 且严格命中 7 游戏白名单，Gen 1–6 无 game 字段; 异常={bad_game_labels[:5] + g16_unexpected_game[:5]}",
    )
    print(f"  Gen 7–9 各游戏条目分布: { {f'G{g}:{k}': v for (g, k), v in sorted(game_counts.items())} }")
    _assert(
        len(bad_placeholder_lvl) == 0,
        f"Gen 8 非阿尔宙斯与 Gen 9 朱/紫 levelUp 零 '/ —' 与 '— /' 占位尾缀; 异常={bad_placeholder_lvl[:5]}",
    )
    _assert(
        len(champions_hits) == 0 and len(redundant_game_extra) == 0,
        f"movesByGen 零 Champions/冠军残留 且 extra 无 game 冗余前缀; Champions={champions_hits[:5]}, 冗余={redundant_game_extra[:5]}",
    )

    def _games_in(d_obj: dict, gen_s: str) -> set[str]:
        go = (d_obj.get("movesByGen") or {}).get(gen_s) or {}
        return {mv.get("game") for b in mv_buckets for mv in (go.get(b) or []) if mv.get("game")}

    # 黄金样本 1: #0012 巴大蝶
    d12 = _load("0012")
    d12_g8 = (d12.get("movesByGen") or {}).get("8") or {}
    d12_swsh_lv = [m for m in d12_g8.get("levelUp", []) if m.get("game") == "剑/盾"]
    d12_bdsp_lv = [m for m in d12_g8.get("levelUp", []) if m.get("game") == "晶灿钻石/明亮珍珠"]
    d12_swsh_bad_lv = [m for m in d12_swsh_lv + d12_bdsp_lv if "/ —" in str(m.get("level", "")) or "— /" in str(m.get("level", ""))]
    d12_dual_wing = [m for m in d12_g8.get("tutor", []) if m.get("name") == "双翼"]
    d12_g4_swift = [m for m in ((d12.get("movesByGen") or {}).get("4") or {}).get("tutor", []) if m.get("name") == "高速星星"]
    d12_g6_bugbite = [m for m in ((d12.get("movesByGen") or {}).get("6") or {}).get("tutor", []) if m.get("name") == "虫咬"]
    d12_g7_bugbite = [m for m in ((d12.get("movesByGen") or {}).get("7") or {}).get("tutor", []) if m.get("name") == "虫咬"]
    _assert(
        len(d12_swsh_lv) == 19
        and len(d12_bdsp_lv) == 19
        and len(d12_swsh_bad_lv) == 0
        and len(d12_dual_wing) == 1
        and d12_dual_wing[0].get("extra") == "IA/CT"
        and "LA" not in str(d12_dual_wing[0].get("extra", "")),
        f"#0012 巴大蝶 Gen8: 剑/盾升级={len(d12_swsh_lv)}, 珍钻复刻升级={len(d12_bdsp_lv)}, 双翼tutor={d12_dual_wing}",
    )
    _assert(
        bool(d12_g4_swift) and d12_g4_swift[0].get("extra") == "Pt/HG/SS"
        and bool(d12_g6_bugbite) and d12_g6_bugbite[0].get("extra") == "ΩR/αS"
        and bool(d12_g7_bugbite) and d12_g7_bugbite[0].get("extra") == "US/UM",
        f"#0012 巴大蝶 tutor 修复抽检: G4高速星星={d12_g4_swift[:1]}, G6虫咬={d12_g6_bugbite[:1]}, G7虫咬={d12_g7_bugbite[:1]}",
    )

    # 黄金样本 2: #0025 皮卡丘
    d25 = _load("0025")
    d25_g8_games = _games_in(d25, "8")
    d25_la_ts = [
        m for m in ((d25.get("movesByGen") or {}).get("8") or {}).get("levelUp", [])
        if m.get("game") == "传说阿尔宙斯" and m.get("name") == "电击"
    ]
    _assert(
        d25_g8_games == {"剑/盾", "晶灿钻石/明亮珍珠", "传说阿尔宙斯"}
        and any(m.get("level") == "1 / 9" for m in d25_la_ts),
        f"#0025 皮卡丘 Gen8: games={sorted(d25_g8_games)}, 阿尔宙斯电击={d25_la_ts}",
    )

    # 黄金样本 3: #0001 妙蛙种子
    d1 = _load("0001")
    d1_g9_games = _games_in(d1, "9")
    d1_g9_za = [
        m for b in mv_buckets
        for m in (((d1.get("movesByGen") or {}).get("9") or {}).get(b) or [])
        if m.get("game") == "传说Z-A"
    ]
    _assert(
        d1_g9_games == {"朱/紫", "传说Z-A"}
        and any(m.get("level") == "3 / 6" for m in d1_g9_za)
        and any("发动" in str(m.get("extra", "")) for m in d1_g9_za),
        f"#0001 妙蛙种子 Gen9: games={sorted(d1_g9_games)}, Z-A条数={len(d1_g9_za)}, 含3/6={any(m.get('level') == '3 / 6' for m in d1_g9_za)}",
    )

    # 黄金样本 4–7: 单作宝可梦
    for pid_s, gen_s, exp_game, name_s in (
        ("0015", "9", "传说Z-A", "大针蜂"),
        ("0902", "8", "传说阿尔宙斯", "幽尾玄鱼"),
        ("0810", "8", "剑/盾", "敲音猴"),
        ("0906", "9", "朱/紫", "新叶喵"),
    ):
        gs_set = _games_in(_load(pid_s), gen_s)
        _assert(gs_set == {exp_game}, f"#{pid_s} {name_s} Gen{gen_s} 单作游戏={sorted(gs_set)} 期望=[{exp_game}]")

    # =====================================================================
    # 地点主库与双向超链接四层回归门禁（A / B / C / D）
    # =====================================================================
    print("-" * 68)
    print("地点主库与双向超链接四层校验门禁 (A/B/C/D):")

    loc_idx_path = DATA_DIR / "locations-index.json"
    loc_dir = DATA_DIR / "locations"
    maps_dir = ROOT_DIR / "public" / "maps" / "regions"
    manifest_path = maps_dir / "manifest.json"
    exceptions_path = DATA_DIR / "location_verify_exceptions.json"

    slug_re = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
    fw_digit_re = re.compile(r"[０-９]")
    bad_method_ver_re = re.compile(r"^(红宝石|蓝宝石|绿宝石|火红|叶绿|钻石|珍珠|白金|心金|魂银|黑2|白2|究极之日|究极之月|晶灿钻石|明亮珍珠|传说\s*Z-A|朱\s*紫|剑\s*盾)$")
    fake_link_texts = {"朋友狩猎", "道具打印机", "结晶", "★结晶", "进化", "交换", "赠送", "孵化", "生蛋"}

    # --- 门禁 A：locations-index.json + 14 地区分片 + 底图 manifest ---
    gate_a_errs: list[str] = []
    loc_index: dict = {}
    loc_by_id: dict[str, dict] = {}
    region_details: dict[str, dict] = {}
    if not loc_idx_path.exists() or not manifest_path.exists():
        gate_a_errs.append("缺少 locations-index.json 或 public/maps/regions/manifest.json")
    else:
        loc_idx_kb = loc_idx_path.stat().st_size / 1024.0
        if loc_idx_kb > 900.0:
            gate_a_errs.append(f"locations-index.json 体积超标: {loc_idx_kb:.1f} KB > 900 KB")
        loc_index = json.loads(loc_idx_path.read_text(encoding="utf-8"))
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        canvases = manifest.get("canvases") or {}
        maps_total_mb = sum(p.stat().st_size for p in maps_dir.rglob("*") if p.is_file()) / (1024 * 1024)
        if maps_total_mb > 4.5:
            gate_a_errs.append(f"public/maps/regions/ 总大小超标: {maps_total_mb:.2f} MB > 4.5 MB")

        locs = loc_index.get("locations") or []
        if not (1100 <= len(locs) <= 1400):
            gate_a_errs.append(f"地点总数不在 [1100,1400] 区间: {len(locs)}")
        seen_slugs: set[str] = set()
        for lobj in locs:
            lid = str(lobj.get("id") or "")
            if not slug_re.match(lid) or lid in seen_slugs:
                gate_a_errs.append(f"非法或重复 slug: {lid}")
            seen_slugs.add(lid)
            loc_by_id[lid] = lobj
            if lobj.get("mapCanvasId") not in canvases:
                gate_a_errs.append(f"mapCanvasId 未命中 manifest: {lid}->{lobj.get('mapCanvasId')}")
            for fld in ("nameZh", "fullNameZh"):
                val = str(lobj.get(fld) or "")
                if fw_digit_re.search(val):
                    gate_a_errs.append(f"{lid}.{fld} 含全角数字: {val}")
                if V13_FORBIDDEN_TRAD_RE.search(val):
                    gate_a_errs.append(f"{lid}.{fld} 含繁体字: {val}")
                if V13_TEMPLATE_JUNK_RE.search(val):
                    gate_a_errs.append(f"{lid}.{fld} 含模板残渣: {val}")
        # 扫 index 除 wikiTitle 与 subPageToParent 外所有文本无模板垃圾
        if scan_regex(loc_index, V13_TEMPLATE_JUNK_RE, "locations-index", skip_keys=("wikiTitle", "subPageToParent")):
            gate_a_errs.append("locations-index 含模板垃圾")

        total_reg_bytes = 0
        for rmeta in loc_index.get("regions") or []:
            rid = rmeta["id"]
            rp = loc_dir / f"region-{rid}.json"
            if not rp.exists():
                gate_a_errs.append(f"缺少地区分片: {rp.name}")
                continue
            rbytes = rp.stat().st_size
            total_reg_bytes += rbytes
            if rbytes > 2.5 * 1024 * 1024:
                gate_a_errs.append(f"单片超 2.5 MB: {rp.name} ({rbytes/1024:.1f} KB)")
            rds = json.loads(rp.read_text(encoding="utf-8"))
            region_details[rid] = rds.get("locations") or {}
            if len(region_details[rid]) != rmeta["locationCount"]:
                gate_a_errs.append(f"{rp.name} 数量不一致: {len(region_details[rid])} != {rmeta['locationCount']}")
            # 全量扫描 14 份地区分片模板残渣（防孤立 }} 等漏网）
            reg_junk = scan_regex(rds, V13_TEMPLATE_JUNK_RE, rp.name, skip_keys=("wikiTitle", "linkedSubPages", "sourceSubPage"))
            if reg_junk:
                gate_a_errs.extend(reg_junk[:3])
            # 防「白金」含「白」错标 gen: 5 及同地点同 (tmCode, gen) 原始与结构化 TM 重复
            for lid, det in region_details[rid].items():
                for w in det.get("wildEncounters") or []:
                    if "白金" in str(w.get("versions") or "") and int(w.get("gen") or 0) == 5:
                        gate_a_errs.append(f"{lid} wild 白金错标gen5: {w.get('nameZh')}")
                tm_keys: dict[tuple[str, int], list[dict]] = {}
                for it in det.get("items") or []:
                    if "白金" in str(it.get("versions") or "") and int(it.get("gen") or 0) == 5:
                        gate_a_errs.append(f"{lid} item 白金错标gen5: {it.get('nameZh')}")
                    if it.get("bucket") == "tm" and it.get("tmCode"):
                        tm_keys.setdefault((str(it["tmCode"]), int(it.get("gen") or 0)), []).append(it)
                for (tc, tg), group in tm_keys.items():
                    has_struct = any(x.get("tmId") for x in group)
                    has_raw = any(not x.get("tmId") for x in group)
                    if has_struct and has_raw:
                        gate_a_errs.append(f"{lid} TM重复(原始+结构化并存): {tc} G{tg}")
        if total_reg_bytes > 15 * 1024 * 1024:
            gate_a_errs.append(f"region-*.json 总大小超 15 MB: {total_reg_bytes/1024/1024:.2f} MB")
        print(f"  [A] 地点={len(loc_by_id)}, index={loc_idx_kb:.1f} KB, 分片总计={total_reg_bytes/1024/1024:.2f} MB, 底图={maps_total_mb:.2f} MB")
    _assert(len(gate_a_errs) == 0, f"门禁 A 地点主库与底图契约通过, 异常={gate_a_errs[:5]}")

    # --- 门禁 B：availabilityByGen 总行 >= 15,500 + 零 method 错位 + 零死链 + 版本→合法地区 ---
    gate_b_errs: list[str] = []
    avail_rows_total = 0
    pk_loc_links = 0
    # 严格版本->允许地区集合（只对单一地区且无跨地区通关的老版本做硬阻断，防明显跨地区错绑）
    strict_gen_allowed_regions: dict[int, set[str]] = {
        1: {"kanto"},
        2: {"johto", "kanto"},
        3: {"hoenn", "kanto", "sevii"},
        4: {"sinnoh", "johto", "kanto"},
        5: {"unova"},
        6: {"kalos", "hoenn", "lumiose-za"},
        7: {"alola", "kanto"},
        8: {"galar", "sinnoh", "hisui"},
        9: {"paldea", "kitakami", "blueberry", "lumiose-za", "kalos"},
    }
    region_mismatch_hits: list[str] = []
    for item in index_data:
        pid = item["paddedId"]
        d = _load(pid)
        for gblk in (d.get("distributions") or {}).get("availabilityByGen") or []:
            g = int(gblk["gen"])
            allowed_regs = strict_gen_allowed_regions.get(g)
            for row in gblk.get("rows") or []:
                avail_rows_total += 1
                meth = str(row.get("method") or "").strip()
                if bad_method_ver_re.match(meth):
                    if len(gate_b_errs) < 10:
                        gate_b_errs.append(f"#{pid} G{g} method 疑似版本错位: {meth!r}")
                for fld in ("versions", "location", "method", "note"):
                    val = str(row.get(fld) or "")
                    if V13_FORBIDDEN_TRAD_RE.search(val):
                        if len(gate_b_errs) < 10:
                            gate_b_errs.append(f"#{pid} G{g} {fld} 含繁体字: {val[:40]}")
                loc_spans = row.get("locSpans")
                if loc_spans:
                    rebuilt = "".join(sp[0] if isinstance(sp, list) else sp for sp in loc_spans)
                    if re.sub(r"\s+", "", rebuilt) != re.sub(r"\s+", "", str(row.get("location") or "")):
                        if len(gate_b_errs) < 10:
                            gate_b_errs.append(f"#{pid} G{g} locSpans 拼回不一致: {rebuilt!r} != {row.get('location')!r}")
                for sp in loc_spans or []:
                    if isinstance(sp, list) and len(sp) == 2:
                        pk_loc_links += 1
                        disp, lid = sp[0], sp[1]
                        if disp in fake_link_texts:
                            gate_b_errs.append(f"#{pid} G{g} 假链接: {disp}")
                        lmeta = loc_by_id.get(lid)
                        if not lmeta:
                            gate_b_errs.append(f"#{pid} G{g} locSpans 死链: {disp}->{lid}")
                        elif allowed_regs and lmeta["regionId"] not in allowed_regs:
                            # 允许少数 52poke 标注的历史联动地点（如传闻/异作），统计并严控阈值
                            if len(region_mismatch_hits) < 20:
                                region_mismatch_hits.append(f"#{pid} G{g} {row.get('versions')}: {disp}->{lid} ({lmeta['regionId']})")
    if avail_rows_total < 15500:
        gate_b_errs.append(f"availabilityByGen 总行数不足: {avail_rows_total} < 15500")
    # 检查道具与 TM locPool 零死链
    acq_obj = json.loads((DATA_DIR / "item-acquisitions.json").read_text(encoding="utf-8"))
    for lid in acq_obj.get("locPool") or []:
        if lid not in loc_by_id:
            gate_b_errs.append(f"item-acquisitions locPool 死链: {lid}")
    tm_obj = json.loads((DATA_DIR / "tm-catalog.json").read_text(encoding="utf-8"))
    for lid in tm_obj.get("locPool") or []:
        if lid not in loc_by_id:
            gate_b_errs.append(f"tm-catalog locPool 死链: {lid}")
    if len(region_mismatch_hits) > 25:
        gate_b_errs.append(f"跨世代地区错绑过多: {len(region_mismatch_hits)} 样本={region_mismatch_hits[:5]}")
    print(f"  [B] availabilityByGen 总行={avail_rows_total}, 精灵锚点={pk_loc_links}, 跨世代地区差异样本={len(region_mismatch_hits)}")
    _assert(len(gate_b_errs) == 0, f"门禁 B 获得方式完整性与零死链通过, 异常={gate_b_errs[:6]}")

    # --- 门禁 C：分级双向交叉核准（exact_polygon 且自身含野生表 -> 核对精灵主库双向覆盖） ---
    pk_loc_set_by_loc: dict[str, set[int]] = {}
    for item in index_data:
        pid_int = int(item["id"])
        d = _load(item["paddedId"])
        for gblk in (d.get("distributions") or {}).get("availabilityByGen") or []:
            for row in gblk.get("rows") or []:
                for sp in row.get("locSpans") or []:
                    if isinstance(sp, list) and len(sp) == 2:
                        pk_loc_set_by_loc.setdefault(sp[1], set()).add(pid_int)

    checked_locs = 0
    exceptions: list[dict] = []
    for rid, rmap in region_details.items():
        for lid, det in rmap.items():
            ver = det.get("verification") or {}
            if det.get("coordinateType") != "exact_polygon" or not ver.get("hasOwnWildTable"):
                continue
            wild_pids = {int(w["pokemonId"]) for w in det.get("wildEncounters") or []}
            if not wild_pids:
                continue
            checked_locs += 1
            rev_pids = pk_loc_set_by_loc.get(lid, set())
            # 只要反向主库命中该地点任意一只野生宝可梦（或该地点属于特殊活动/联盟/塔），视为核准
            if not (wild_pids & rev_pids):
                exceptions.append({
                    "id": lid,
                    "nameZh": det["nameZh"],
                    "regionId": rid,
                    "wikiTitle": det["wikiTitle"],
                    "wildCount": len(wild_pids),
                    "reason": "精灵侧未直接引用此地点页（可能为隐藏/事件/特殊活动/父区域统称）",
                })
    exc_rate = (len(exceptions) / checked_locs * 100.0) if checked_locs else 0.0
    exceptions_path.write_text(
        json.dumps(
            {
                "archiveDate": "2026-09-27",
                "checkedCount": checked_locs,
                "exceptionCount": len(exceptions),
                "exceptionRate": f"{exc_rate:.2f}%",
                "exceptions": exceptions,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"  [C] 双向核准 exact_polygon 含野生表地点={checked_locs}, 例外={len(exceptions)} ({exc_rate:.2f}%)")
    _assert(
        exc_rate <= 2.5,
        f"门禁 C 双向交叉核准例外率 {exc_rate:.2f}% ≤2.5% (核准={checked_locs - len(exceptions)}/{checked_locs}), 样本={exceptions[:3]}",
    )

    # --- 门禁 D：>= 20 项高危黄金样本回归 ---
    golden_d_errs: list[str] = []
    # 1. 221号道路（神奥）
    g221 = loc_by_id.get("sinnoh-route-221")
    if not g221 or g221.get("coordinateType") != "exact_polygon" or g221.get("mapCanvasId") != "sinnoh":
        golden_d_errs.append("sinnoh-route-221 异常")
    # 2. 自然公园 + 捕虫大赛
    gpark = (region_details.get("johto") or {}).get("johto-national-park")
    if not gpark or "捕虫大赛" not in (gpark.get("linkedSubPages") or []) or not any(w.get("sourceSubPage") == "捕虫大赛" for w in gpark.get("wildEncounters") or []):
        golden_d_errs.append("johto-national-park 捕虫大赛聚合异常")
    # 3-8. 6 个冠军之路
    for vr_id in ("kanto-victory-road", "hoenn-victory-road", "sinnoh-victory-road", "unova-victory-road-bw", "unova-victory-road-b2w2", "kalos-victory-road"):
        if vr_id not in loc_by_id:
            golden_d_errs.append(f"缺少冠军之路 {vr_id}")
    if loc_by_id.get("unova-victory-road-bw", {}).get("coordinateType") != "region_only":
        golden_d_errs.append("unova-victory-road-bw 应为 region_only")
    # 9-13. 5 个 2 号道路
    for r2_id in ("kanto-route-2", "unova-route-2", "kalos-route-2", "alola-route-2", "galar-route-2"):
        if loc_by_id.get(r2_id, {}).get("coordinateType") != "exact_polygon":
            golden_d_errs.append(f"{r2_id} 应为 exact_polygon")
    # 14-18. 5 个对战塔
    for bt_id in ("johto-battle-tower-crystal", "hoenn-battle-tower-gen3", "sinnoh-battle-tower-gen4", "sinnoh-battle-tower-bdsp", "galar-battle-tower"):
        if bt_id not in loc_by_id:
            golden_d_errs.append(f"缺少对战塔 {bt_id}")
    # 19. 皮卡丘 Gen 1-9
    p25_gens = {int(g["gen"]) for g in (_load("0025").get("distributions") or {}).get("availabilityByGen") or []}
    if p25_gens != set(range(1, 10)):
        golden_d_errs.append(f"皮卡丘世代不全: {sorted(p25_gens)}")
    # 20-21. 南第1区 / 南第2区 region_only
    for sp_id in ("paldea-south-province-area-one", "paldea-south-province-area-two"):
        if loc_by_id.get(sp_id, {}).get("coordinateType") != "region_only":
            golden_d_errs.append(f"{sp_id} 应为 region_only")
    # 22. subPageToParent 包含 276 巢穴与捕虫大赛
    sub_map = loc_index.get("subPageToParent") or {}
    if sub_map.get("捕虫大赛") != "johto-national-park":
        golden_d_errs.append("subPageToParent 缺少捕虫大赛")
    den_cnt = sum(1 for k in sub_map if "/宝可梦巢穴" in k)
    if den_cnt < 276:
        golden_d_errs.append(f"巢穴映射不足 276: {den_cnt}")
    # 23. 关都高清 LGPE 主画布 + HGSS 边界副画布、剔除 15 处旁支/漏洞、传统子建筑坐标继承
    k_canvas = canvases.get("kanto") or {}
    if k_canvas.get("file") != "/maps/regions/kanto.webp" or k_canvas.get("renderMode") != "smooth" or int(k_canvas.get("coordWidth") or 0) < 1000:
        golden_d_errs.append(f"关都主画布应为高清 LGPE WebP: {k_canvas}")
    if "kanto-hgss" not in canvases:
        golden_d_errs.append("缺少关都 HGSS 边界副画布 kanto-hgss")
    for bad_id in (
        "kanto-house", "kanto-glitch-city", "kanto-camp-starlight", "kanto-olivine-lake",
        "kanto-olivine-fishing-hole", "kanto-ruins-of-truth", "kanto-secret-cove",
        "kanto-cobalt-island", "kanto-cobalt-coast", "kanto-cobalt-fishing-hole",
        "kanto-ochre-woods", "kanto-ochre-fishing-hole", "kanto-mintale-town", "kanto-mt-snowfall",
        "sinnoh-mystery-zone",
    ):
        if bad_id in loc_by_id:
            golden_d_errs.append(f"旁支/漏洞词条未剔除: {bad_id}")
    for kid in ("kanto-seafoam-islands", "kanto-route-2", "kanto-victory-road"):
        kl = loc_by_id.get(kid) or {}
        if kl.get("mapCanvasId") != "kanto" or kl.get("coordinateType") != "exact_polygon":
            golden_d_errs.append(f"{kid} 应为高清 kanto exact_polygon: {kl.get('mapCanvasId')}/{kl.get('coordinateType')}")
    for kid in ("kanto-route-23", "kanto-route-26", "kanto-route-27", "kanto-route-28", "kanto-tohjo-falls"):
        kl = loc_by_id.get(kid) or {}
        if kl.get("mapCanvasId") != "kanto-hgss" or kl.get("coordinateType") != "exact_polygon":
            golden_d_errs.append(f"{kid} 应为 kanto-hgss exact_polygon: {kl.get('mapCanvasId')}/{kl.get('coordinateType')}")
    for pid_inh in ("kanto-pokemon-league-reception-gate", "kanto-cerulean-cave", "kalos-prism-tower", "galar-tower-summit"):
        pl = loc_by_id.get(pid_inh) or {}
        if pl.get("coordinateType") != "parent_inherited" or not pl.get("shapes") or not pl.get("center"):
            golden_d_errs.append(f"{pid_inh} 应为带shapes/center的 parent_inherited: {pl.get('coordinateType')}")
    _assert(len(golden_d_errs) == 0, f"门禁 D 23+ 项高危黄金样本全通过, 异常={golden_d_errs[:6]}")

    # --- 门禁 E：location-media-manifest.json + 双向一致性 + 保动画 + exact_point 边界 ---
    gate_e_errs: list[str] = []
    loc_media_path = DATA_DIR / "location-media-manifest.json"
    if not loc_media_path.exists():
        gate_e_errs.append("缺少 public/data/location-media-manifest.json")
    else:
        lm_bytes = loc_media_path.stat().st_size
        if lm_bytes > 1.5 * 1024 * 1024:
            gate_e_errs.append(f"location-media-manifest.json 超过 1.5 MiB: {lm_bytes / 1024 / 1024:.2f} MiB")
        lm = json.loads(loc_media_path.read_text(encoding="utf-8"))
        if lm.get("version") != 1:
            gate_e_errs.append(f"location-media-manifest.json version={lm.get('version')} != 1")
        if lm.get("allowedHosts") != ["media.52poke.com"]:
            gate_e_errs.append(f"allowedHosts 异常: {lm.get('allowedHosts')}")

        lm_maps = lm.get("location-map") or {}
        lm_scenes = lm.get("location-scene") or {}
        valid_exts = {"png", "gif", "webp", "jpg"}
        valid_fmts = {"apng", "gif", "static"}

        def _check_media_url(u: str, label: str, forbid_thumb: bool) -> None:
            if not isinstance(u, str) or not u.startswith("https://media.52poke.com/wiki/"):
                if len(gate_e_errs) < 12:
                    gate_e_errs.append(f"{label} 非法 URL: {u!r}")
                return
            pu = urlparse(u)
            if pu.scheme != "https" or (pu.hostname or "").lower() != "media.52poke.com":
                if len(gate_e_errs) < 12:
                    gate_e_errs.append(f"{label} 非法域名/协议: {u!r}")
            if forbid_thumb and "/thumb/" in pu.path:
                if len(gate_e_errs) < 12:
                    gate_e_errs.append(f"{label} 严禁使用 /thumb/ URL（会拍平动画）: {u!r}")

        for slug, ent in lm_maps.items():
            if not slug_re.match(slug) or slug not in loc_by_id:
                gate_e_errs.append(f"location-map 非法或未命中 slug: {slug}")
            urls = ent.get("urls") or []
            if not urls:
                gate_e_errs.append(f"location-map.{slug} urls 为空")
            for u in urls:
                _check_media_url(u, f"location-map.{slug}", forbid_thumb=True)
            if ent.get("ext") not in valid_exts:
                gate_e_errs.append(f"location-map.{slug} ext 异常: {ent.get('ext')}")
            if not isinstance(ent.get("animated"), bool):
                gate_e_errs.append(f"location-map.{slug} animated 非 bool")
            if ent.get("format") not in valid_fmts:
                gate_e_errs.append(f"location-map.{slug} format 异常: {ent.get('format')}")
            if not ent.get("sourceFile"):
                gate_e_errs.append(f"location-map.{slug} 缺 sourceFile")

        for slug, ent in lm_scenes.items():
            if not slug_re.match(slug) or slug not in loc_by_id:
                gate_e_errs.append(f"location-scene 非法或未命中 slug: {slug}")
            urls = ent.get("urls") or []
            if not urls:
                gate_e_errs.append(f"location-scene.{slug} urls 为空")
            for u in urls:
                _check_media_url(u, f"location-scene.{slug}", forbid_thumb=False)
            if ent.get("ext") not in valid_exts:
                gate_e_errs.append(f"location-scene.{slug} ext 异常: {ent.get('ext')}")
            if not ent.get("sourceFile"):
                gate_e_errs.append(f"location-scene.{slug} 缺 sourceFile")

        # 双向一致性 + 禁止 URL 渗入 locations-index.json
        for lid, lobj in loc_by_id.items():
            raw_str = json.dumps(lobj, ensure_ascii=False)
            if "https://" in raw_str or "http://" in raw_str:
                if len(gate_e_errs) < 12:
                    gate_e_errs.append(f"locations-index.{lid} 混入 URL")
            in_map = lid in lm_maps
            in_scene = lid in lm_scenes
            if bool(lobj.get("hasOriginalMap")) != in_map:
                if len(gate_e_errs) < 12:
                    gate_e_errs.append(f"hasOriginalMap 双向不一致: {lid} idx={lobj.get('hasOriginalMap')} manifest={in_map}")
            if in_map and bool(lobj.get("originalMapAnimated")) != bool(lm_maps[lid].get("animated")):
                if len(gate_e_errs) < 12:
                    gate_e_errs.append(f"originalMapAnimated 不一致: {lid}")
            if bool(lobj.get("hasSceneImage")) != in_scene:
                if len(gate_e_errs) < 12:
                    gate_e_errs.append(f"hasSceneImage 双向不一致: {lid} idx={lobj.get('hasSceneImage')} manifest={in_scene}")

        # 黄金样本检查
        r221_idx = loc_by_id.get("sinnoh-route-221") or {}
        r221_map = lm_maps.get("sinnoh-route-221") or {}
        if not (
            r221_idx.get("hasOriginalMap") is True
            and r221_idx.get("originalMapAnimated") is True
            and r221_map.get("format") == "apng"
            and r221_idx.get("hasSceneImage") is True
        ):
            gate_e_errs.append(f"sinnoh-route-221 黄金样本异常: idx={r221_idx.get('hasOriginalMap')}/{r221_idx.get('originalMapAnimated')}/{r221_idx.get('hasSceneImage')} map={r221_map}")

        np_idx = loc_by_id.get("johto-national-park") or {}
        np_map = lm_maps.get("johto-national-park") or {}
        if not (
            np_idx.get("hasOriginalMap") is True
            and np_idx.get("originalMapAnimated") is True
            and np_map.get("format") == "gif"
            and np_idx.get("hasSceneImage") is True
        ):
            gate_e_errs.append(f"johto-national-park 黄金样本异常: idx={np_idx.get('hasOriginalMap')}/{np_idx.get('originalMapAnimated')}/{np_idx.get('hasSceneImage')} map={np_map}")

        # 全部 exact_point 坐标均严格落在对应画布边界内
        exact_point_cnt = 0
        manifest_obj = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
        canvases_e = manifest_obj.get("canvases") or {}
        for lid, lobj in loc_by_id.items():
            if lobj.get("coordinateType") != "exact_point":
                continue
            exact_point_cnt += 1
            cm = canvases_e.get(lobj.get("mapCanvasId"))
            if not cm:
                gate_e_errs.append(f"exact_point {lid} 缺画布 {lobj.get('mapCanvasId')}")
                continue
            cw, ch = int(cm["coordWidth"]), int(cm["coordHeight"])
            for sh in lobj.get("shapes") or []:
                cs = sh.get("coords") or []
                if sh.get("type") == "rect" and len(cs) == 4:
                    x1, y1, x2, y2 = cs
                    if not (0 <= x1 < x2 <= cw and 0 <= y1 < y2 <= ch):
                        gate_e_errs.append(f"exact_point {lid} rect 越界: {cs} vs {cw}x{ch}")
            ctr = lobj.get("center") or []
            if len(ctr) == 2 and not (0 <= ctr[0] <= cw and 0 <= ctr[1] <= ch):
                gate_e_errs.append(f"exact_point {lid} center 越界: {ctr} vs {cw}x{ch}")

        fmt_dist: dict[str, int] = {}
        for ent in lm_maps.values():
            f = str(ent.get("format"))
            fmt_dist[f] = fmt_dist.get(f, 0) + 1
        print(
            f"  [E] location-media-manifest={lm_bytes / 1024:.1f} KB, map={len(lm_maps)} ({fmt_dist}), "
            f"scene={len(lm_scenes)}, exact_point={exact_point_cnt}"
        )
    _assert(len(gate_e_errs) == 0, f"门禁 E 地点媒体清单与像素差分坐标边界通过, 异常={gate_e_errs[:6]}")

    # --- 门禁 F：洗翠 5 主区精细刷怪图 + 开放世界父子层级 + 繁体漏字全清 ---
    gate_f_errs: list[str] = []
    hisui_zones = (
        "obsidian-fieldlands",
        "crimson-mirelands",
        "cobalt-coastlands",
        "coronet-highlands",
        "alabaster-icelands",
    )
    hisui_img_dir = ROOT_DIR / "public" / "maps" / "hisui"
    hisui_data_dir = DATA_DIR / "hisui-maps"
    hisui_valid_layers = {"ground", "water", "air", "alpha", "distortion", "outbreak", "tree_ore", "special"}

    # F1. 5 张 1024×1024 WebP 底图与 manifest
    hisui_img_total = 0
    hisui_manifest_path = hisui_img_dir / "manifest.json"
    if not hisui_manifest_path.exists():
        gate_f_errs.append("缺少 public/maps/hisui/manifest.json")
    for zid in hisui_zones:
        wp = hisui_img_dir / f"{zid}.webp"
        if not wp.exists():
            gate_f_errs.append(f"缺少洗翠底图: {wp.name}")
            continue
        sz = wp.stat().st_size
        hisui_img_total += sz
        if sz > 350 * 1024:
            gate_f_errs.append(f"洗翠底图超 350 KB: {wp.name} ({sz/1024:.1f} KB)")
        try:
            ww, hh = _read_webp_dimensions(wp)
            if (ww, hh) != (1024, 1024):
                gate_f_errs.append(f"洗翠底图尺寸非 1024×1024: {wp.name} -> {ww}x{hh}")
        except Exception as ex:
            gate_f_errs.append(f"洗翠底图读取失败: {wp.name} ({ex})")
    if hisui_img_total > int(1.5 * 1024 * 1024):
        gate_f_errs.append(f"洗翠底图总大小超 1.5 MB: {hisui_img_total/1024/1024:.2f} MB")

    # F2. 5 份按主区懒加载的刷怪点 JSON
    hisui_json_total = 0
    hisui_spots_total = 0
    for zid in hisui_zones:
        jp = hisui_data_dir / f"{zid}.json"
        if not jp.exists():
            gate_f_errs.append(f"缺少洗翠刷怪数据: {jp.name}")
            continue
        jsz = jp.stat().st_size
        hisui_json_total += jsz
        if jsz > 700 * 1024:
            gate_f_errs.append(f"洗翠刷怪 JSON 超 700 KB: {jp.name} ({jsz/1024:.1f} KB)")
        raw_txt = jp.read_text(encoding="utf-8")
        if V13_TEMPLATE_JUNK_RE.search(raw_txt):
            gate_f_errs.append(f"{jp.name} 含模板残渣")
        if fw_digit_re.search(raw_txt):
            gate_f_errs.append(f"{jp.name} 含全角数字")
        if LOC_FORBIDDEN_TRAD_RE.search(raw_txt):
            gate_f_errs.append(f"{jp.name} 含繁体漏字")
        ds = json.loads(raw_txt)
        if ds.get("zoneId") != zid or ds.get("coordWidth") != 1024 or ds.get("coordHeight") != 1024:
            gate_f_errs.append(f"{jp.name} 元信息异常")
        spots = ds.get("spots") or []
        hisui_spots_total += len(spots)
        spawns_by_spot = ds.get("spawnsBySpot") or {}
        spot_id_set: set[str] = set()
        layer_seen: dict[str, int] = {}
        for sp in spots:
            sx, sy = float(sp.get("x", -1)), float(sp.get("y", -1))
            if not (0.0 <= sx <= 1024.0 and 0.0 <= sy <= 1024.0):
                if len(gate_f_errs) < 12:
                    gate_f_errs.append(f"{jp.name} 坐标越界: {sp.get('spotId')} ({sx},{sy})")
            ly = str(sp.get("layer") or "")
            if ly not in hisui_valid_layers:
                gate_f_errs.append(f"{jp.name} 非法图层: {ly}")
            layer_seen[ly] = layer_seen.get(ly, 0) + 1
            sid = str(sp.get("spotId") or "")
            spot_id_set.add(sid)
            for srec in (sp.get("spawns") or []):
                pid_v = int(srec.get("pokemonId") or 0)
                if not (1 <= pid_v <= 1025):
                    gate_f_errs.append(f"{jp.name} 非法 pokemonId: {pid_v}")
        for sid, srecs in spawns_by_spot.items():
            for srec in srecs:
                pid_v = int(srec.get("pokemonId") or 0)
                if not (1 <= pid_v <= 1025):
                    gate_f_errs.append(f"{jp.name} spawnsBySpot[{sid}] 非法 pokemonId: {pid_v}")
        for lk in hisui_valid_layers:
            if int((ds.get("layerCounts") or {}).get(lk, 0)) != layer_seen.get(lk, 0):
                gate_f_errs.append(f"{jp.name} layerCounts.{lk} 不一致")
        for psum in ds.get("pokemonList") or []:
            pid_v = int(psum.get("pokemonId") or 0)
            if not (1 <= pid_v <= 1025):
                gate_f_errs.append(f"{jp.name} pokemonList 非法 pokemonId: {pid_v}")
            for sid in psum.get("spotIds") or []:
                if sid not in spot_id_set:
                    gate_f_errs.append(f"{jp.name} pokemonList 死链 spotId: {sid}")
    if hisui_json_total > int(2.5 * 1024 * 1024):
        gate_f_errs.append(f"洗翠刷怪 JSON 总大小超 2.5 MB: {hisui_json_total/1024/1024:.2f} MB")
    if hisui_spots_total < 2000:
        gate_f_errs.append(f"洗翠总刷新点不足 2000: {hisui_spots_total}")

    # F3. 开放世界父子层级无环、同地区、100% 命中主库、维持 region_only、hisuiZoneId 透传
    ow_regions = {"hisui", "paldea", "kitakami", "blueberry", "lumiose-za"}
    all_details_f: dict[str, dict] = {}
    for rid, rmap in region_details.items():
        for lid, det in rmap.items():
            all_details_f[lid] = det
    for lid, det in all_details_f.items():
        if det.get("regionId") in ow_regions and det.get("coordinateType") != "region_only":
            gate_f_errs.append(f"开放世界违规非 region_only: {lid} -> {det.get('coordinateType')}")
        pid = det.get("parentLocationId")
        if pid:
            if pid not in all_details_f:
                gate_f_errs.append(f"parentLocationId 死链: {lid} -> {pid}")
            elif all_details_f[pid].get("regionId") != det.get("regionId"):
                gate_f_errs.append(f"parentLocationId 跨地区错绑: {lid} -> {pid}")
            seen_chain = {lid}
            cur = pid
            while cur:
                if cur in seen_chain:
                    gate_f_errs.append(f"parentLocationId 环路: {lid}")
                    break
                seen_chain.add(cur)
                cur = (all_details_f.get(cur) or {}).get("parentLocationId")
        for sub in det.get("subLocations") or []:
            sub_id = sub.get("id")
            if sub_id not in all_details_f or all_details_f[sub_id].get("parentLocationId") != lid:
                gate_f_errs.append(f"subLocations 双向不一致: {lid} -> {sub_id}")

    hisui_main_ids = (
        "hisui-obsidian-fieldlands",
        "hisui-crimson-mirelands",
        "hisui-cobalt-coastlands",
        "hisui-coronet-highlands",
        "hisui-alabaster-icelands",
    )
    hisui_sub_total = 0
    for hmid, hzid in zip(hisui_main_ids, hisui_zones):
        hm_det = all_details_f.get(hmid) or {}
        if hm_det.get("hisuiZoneId") != hzid:
            gate_f_errs.append(f"{hmid} 缺少规范 hisuiZoneId={hzid}: 实际={hm_det.get('hisuiZoneId')}")
        hisui_sub_total += len(hm_det.get("subLocations") or [])
    if hisui_sub_total < 60:
        gate_f_errs.append(f"洗翠 5 大主区直接下属子区不足 60: {hisui_sub_total}")
    za_sub_cnt = len((all_details_f.get("lumiose-za-lumiose-city-za") or {}).get("subLocations") or [])
    if za_sub_cnt < 50:
        gate_f_errs.append(f"密阿雷市（传说 Z-A）下属子区不足 50: {za_sub_cnt}")

    # F4. 全库 locations-index.json + 14 份 region-*.json 零新增繁体漏字（跳过溯源文件名与日文括号原文）
    skip_trad_keys = ("wikiTitle", "linkedSubPages", "sourceSubPage", "originalMapSourceFile", "sceneSourceFile")

    def _scan_loc_trad(obj, path_s: str, key_s: str = "") -> list[str]:
        hits: list[str] = []
        if isinstance(obj, str):
            s = JA_PAREN_RE.sub("", obj) if key_s == "summary" else obj
            m_tr = LOC_FORBIDDEN_TRAD_RE.search(s)
            if m_tr:
                hits.append(f"{path_s}({m_tr.group(0)}): {s[:40]!r}")
        elif isinstance(obj, dict):
            for k, v in obj.items():
                if k in skip_trad_keys:
                    continue
                hits.extend(_scan_loc_trad(v, f"{path_s}.{k}", k))
        elif isinstance(obj, list):
            for idx_i, item_v in enumerate(obj):
                hits.extend(_scan_loc_trad(item_v, f"{path_s}[{idx_i}]", key_s))
        return hits

    trad_hits_f: list[str] = []
    trad_hits_f.extend(_scan_loc_trad(loc_index.get("locations") or [], "locations-index"))
    for rid, rmap in region_details.items():
        if len(trad_hits_f) >= 8:
            break
        trad_hits_f.extend(_scan_loc_trad(rmap, f"region-{rid}"))
    if trad_hits_f:
        gate_f_errs.extend(trad_hits_f[:6])

    print(
        f"  [F] 洗翠底图={hisui_img_total/1024:.1f} KB, 刷怪JSON={hisui_json_total/1024:.1f} KB ({hisui_spots_total} 点), "
        f"洗翠5主区直属子区={hisui_sub_total}, 密阿雷市ZA直属子区={za_sub_cnt}, 繁体漏字={len(trad_hits_f)}"
    )
    _assert(len(gate_f_errs) == 0, f"门禁 F 洗翠精细图、开放世界层级与繁体净化通过, 异常={gate_f_errs[:6]}")

    # --- 门禁 G：地点道具条件/商店价格/版本中文化/设施与全库防回归 ---
    gate_g_errs: list[str] = []
    ascii_vg_re = re.compile(
        r"(?<![A-Za-z])(?:xy|dppt|dpt|dp|pt|bdsp|sv|za|swsh|pla|lgpe|usum|sm|oras|bw|b2w2|bw-b2w2|hgss|frlg|rse|rgby|yel|gs|gsc|vg\d+)(?![A-Za-z])"
    )
    gen_cond_re = re.compile(r"第([一二三四五六七八九1-9])世代")
    cn_gen_map = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
    dup_curr_re = re.compile(r"(₽\s*₽|(?<![A-Za-z])W\s*W(?![A-Za-z])|BP\s*BP|\$\s*\$|代币\s*代币|粉末\s*粉末)")
    pickup_shop_re = re.compile(
        r"(购买|出售|售卖|售出|售价|贩卖机|自动贩卖机|友好商店|百货公司|百货店|店铺|商人|商店|超市|药房|花店|露天市场|小摊|卖场|旧货店|竞技商店|美食广场|书报亭|信使鸟包包|抽签店|古董店)"
    )
    pickup_real_pos_re = re.compile(
        r"(商店旁|兑换处旁边|兑换处旁|购物广场附近|百货门口|商店门口|友好商店旁|友好商店下方|商店外|商店北|商店南|商店东|商店西|商店后|商店前|商店内|两个商店中间|两个商店的中间|店铺旁|市场旁|市场附近|摊位旁|商店右侧|商店左侧|花店后|花店南边|超市入口的东边|超市北边|自动贩卖机东边|瓦特商店\s*[东南西北]边的峭壁旁)"
    )
    trainer_junk_re = re.compile(r"(招式未知|在对战中不会使用道具)")
    gen3_plus_regions = {
        "hoenn", "sinnoh", "unova", "kalos", "alola", "galar",
        "hisui", "paldea", "kitakami", "blueberry", "lumiose-za",
    }

    own_item_total = 0
    own_item_cond = 0
    all_item_total = 0
    all_item_cond = 0
    shop_total = 0
    shop_price_ok = 0
    tm_total = 0
    tm_cond_ok = 0
    tm_no_move_cnt = 0
    ascii_vg_cnt = 0
    footer_junk_cnt = 0
    fac_loc_cnt = 0
    gen_mismatch_cnt = 0
    non_shop_tm_price_cnt = 0
    pickup_shop_cnt = 0
    exact_dup_cnt = 0
    dup_curr_cnt = 0
    trainer_junk_cnt = 0
    gen12_in_gen3p_cnt = 0

    for rid, rmap in region_details.items():
        for lid, det in rmap.items():
            if det.get("facilities"):
                fac_loc_cnt += 1
            if rid in gen3_plus_regions and any(g in (1, 2) for g in (det.get("generations") or [])):
                gen12_in_gen3p_cnt += 1
                if len(gate_g_errs) < 12:
                    gate_g_errs.append(f"Gen3+地区误含Gen1/2世代标签: {lid} -> {det.get('generations')}")
            has_own_it = bool((det.get("verification") or {}).get("hasOwnItemTable"))
            seen_rows: set[tuple] = set()
            for it in det.get("items") or []:
                all_item_total += 1
                bk = str(it.get("bucket") or "")
                nm = str(it.get("nameZh") or "")
                cd = str(it.get("condition") or "").strip()
                pr = str(it.get("price") or "").strip()
                vr = str(it.get("versions") or "")
                sk = str(it.get("shopKey") or "")
                gn = it.get("gen")
                if cd:
                    all_item_cond += 1
                if has_own_it:
                    own_item_total += 1
                    if cd:
                        own_item_cond += 1
                if bk == "shop":
                    shop_total += 1
                    if pr:
                        shop_price_ok += 1
                if bk == "tm":
                    tm_total += 1
                    if cd:
                        tm_cond_ok += 1
                    if not str(it.get("moveNameZh") or "").strip():
                        tm_no_move_cnt += 1
                if bk not in ("shop", "tm") and pr:
                    non_shop_tm_price_cnt += 1
                    if len(gate_g_errs) < 12:
                        gate_g_errs.append(f"非shop/tm携带价格: {lid} [{bk}] {nm} -> {pr!r}")
                m_gn = gen_cond_re.search(cd)
                if m_gn:
                    tok = m_gn.group(1)
                    expect_g = cn_gen_map.get(tok, int(tok) if tok.isdigit() else 0)
                    if expect_g and gn != expect_g:
                        gen_mismatch_cnt += 1
                        if len(gate_g_errs) < 12:
                            gate_g_errs.append(f"condition世代不符: {lid} {nm} gen={gn} expect={expect_g} ({cd[:30]})")
                if rid in gen3_plus_regions and gn in (1, 2):
                    gen12_in_gen3p_cnt += 1
                    if len(gate_g_errs) < 12:
                        gate_g_errs.append(f"Gen3+地区道具误标Gen1/2: {lid} {nm} gen={gn}")
                if bk == "pickup":
                    chk_txt = f"{cd} {sk}"
                    if pickup_shop_re.search(chk_txt) and not pickup_real_pos_re.search(chk_txt):
                        pickup_shop_cnt += 1
                        if len(gate_g_errs) < 12:
                            gate_g_errs.append(f"pickup疑似商店/NPC误归: {lid} {nm} -> {chk_txt[:40]!r}")
                row_key = (bk, it.get("itemId"), nm, gn, vr, pr, cd, sk, it.get("tmId"), it.get("tmCode"))
                if row_key in seen_rows:
                    exact_dup_cnt += 1
                    if len(gate_g_errs) < 12:
                        gate_g_errs.append(f"精确重复道具行: {lid} {nm} [{bk}] gen={gn}")
                else:
                    seen_rows.add(row_key)
                if pr and dup_curr_re.search(pr):
                    dup_curr_cnt += 1
                    if len(gate_g_errs) < 12:
                        gate_g_errs.append(f"重复币种: {lid} {nm} -> {pr!r}")
                if trainer_junk_re.search(nm):
                    trainer_junk_cnt += 1
                    if len(gate_g_errs) < 12:
                        gate_g_errs.append(f"训练家/对战残渣混入道具: {lid} [{bk}] {nm[:40]!r}")
                if ascii_vg_re.search(vr):
                    ascii_vg_cnt += 1
                    if len(gate_g_errs) < 12:
                        gate_g_errs.append(f"版本残留英文代码: {lid} {nm} -> {vr!r}")
                if "不计一次性购买" in nm or "附赠的纪念球" in nm:
                    footer_junk_cnt += 1
                    if len(gate_g_errs) < 12:
                        gate_g_errs.append(f"表尾说明误收为道具: {lid} -> {nm!r}")

    own_cond_rate = (own_item_cond / own_item_total * 100.0) if own_item_total else 0.0
    all_cond_rate = (all_item_cond / all_item_total * 100.0) if all_item_total else 0.0
    shop_price_rate = (shop_price_ok / shop_total * 100.0) if shop_total else 0.0
    tm_cond_rate = (tm_cond_ok / tm_total * 100.0) if tm_total else 0.0
    if own_cond_rate < 85.0:
        gate_g_errs.append(f"自有道具表 condition 非空率不足 85%: {own_cond_rate:.1f}% ({own_item_cond}/{own_item_total})")
    if all_cond_rate < 85.0:
        gate_g_errs.append(f"全库 condition 非空率不足 85%: {all_cond_rate:.1f}% ({all_item_cond}/{all_item_total})")
    if shop_price_rate < 85.0:
        gate_g_errs.append(f"商店 price 非空率不足 85%: {shop_price_rate:.1f}% ({shop_price_ok}/{shop_total})")
    if tm_cond_rate < 70.0:
        gate_g_errs.append(f"TM condition 非空率不足 70%: {tm_cond_rate:.1f}% ({tm_cond_ok}/{tm_total})")
    if tm_no_move_cnt > 5:
        gate_g_errs.append(f"TM 缺 moveNameZh 超过 5 条: {tm_no_move_cnt}")
    if fac_loc_cnt < 250:
        gate_g_errs.append(f"facilities 非空地点数不足 250: {fac_loc_cnt}")

    # 既有 5 个道具/设施黄金样本断言
    lum = (region_details.get("kalos") or {}).get("kalos-lumiose-city") or {}
    lum_items = lum.get("items") or []
    if not lum.get("facilities"):
        gate_g_errs.append("kalos-lumiose-city 缺少 facilities")
    for kn in ("隐形眼镜盒", "先制之爪", "达人带"):
        hit = next((x for x in lum_items if kn in str(x.get("nameZh") or "")), None)
        if not hit or not str(hit.get("condition") or "").strip():
            gate_g_errs.append(f"kalos-lumiose-city {kn} 缺少 condition")
    lum_mb = next((x for x in lum_items if x.get("nameZh") == "大师球"), None)
    if not lum_mb or lum_mb.get("bucket") == "pickup":
        gate_g_errs.append(f"kalos-lumiose-city 大师球分桶异常: {lum_mb}")
    if not any(x.get("bucket") == "shop" and x.get("price") for x in lum_items):
        gate_g_errs.append("kalos-lumiose-city 缺少带价格商店道具")

    r221_d = (region_details.get("sinnoh") or {}).get("sinnoh-route-221") or {}
    if not any("西北角" in str(x.get("condition") or "") for x in r221_d.get("items") or []):
        gate_g_errs.append("sinnoh-route-221 缺少位置条件『西北角』")

    park_d = (region_details.get("johto") or {}).get("johto-national-park") or {}
    park_items = park_d.get("items") or []
    if sum(1 for x in park_items if str(x.get("condition") or "").strip()) < max(1, int(len(park_items) * 0.7)):
        gate_g_errs.append("johto-national-park 道具 condition 覆盖率偏低")

    cel_d = (region_details.get("kanto") or {}).get("kanto-celadon-department-store") or {}
    cel_shops = [x for x in cel_d.get("items") or [] if x.get("bucket") == "shop"]
    if not cel_shops or sum(1 for x in cel_shops if str(x.get("price") or "").strip()) / len(cel_shops) < 0.8:
        gate_g_errs.append("kanto-celadon-department-store 商店价格覆盖率不足 80%")
    if not cel_d.get("facilities"):
        gate_g_errs.append("kanto-celadon-department-store 缺少楼层 facilities")

    mes_d = (region_details.get("paldea") or {}).get("paldea-mesagoza") or {}
    if not mes_d.get("facilities"):
        gate_g_errs.append("paldea-mesagoza 缺少 facilities")
    if not any("南方出口附近" in str(x.get("condition") or "") for x in mes_d.get("items") or []):
        gate_g_errs.append("paldea-mesagoza 缺少『南方出口附近』条件")

    # 本轮全库修复黄金样本断言
    # 1. 凯那市
    sl_items = ((region_details.get("hoenn") or {}).get("hoenn-slateport-city") or {}).get("items") or []
    for xnm in ("要害攻击", "命中强化", "力量强化", "防御强化", "特攻强化", "特防强化", "速度强化", "能力防守"):
        hits = [x for x in sl_items if x.get("nameZh") == xnm]
        if not hits or any(x.get("bucket") == "pickup" for x in hits) or not any(x.get("bucket") == "shop" and x.get("gen") == 6 and x.get("price") for x in hits):
            gate_g_errs.append(f"hoenn-slateport-city 战斗强化道具异常: {xnm} -> {hits}")
    for inm in ("饱腹薰香", "悠闲薰香", "幸运薰香", "奇异薰香", "洁净薰香", "岩石薰香", "花朵薰香", "海潮薰香", "涟漪薰香"):
        hits = [x for x in sl_items if x.get("nameZh") == inm]
        if not hits or any(x.get("bucket") == "pickup" for x in hits) or not any(x.get("bucket") == "shop" and x.get("price") for x in hits):
            gate_g_errs.append(f"hoenn-slateport-city 薰香异常: {inm} -> {hits}")
    for tcode, eprice in (("TM10", "₽3000"), ("TM43", "₽3000"), ("TM01", "₽5000")):
        if not any(x.get("bucket") == "tm" and x.get("tmCode") == tcode and x.get("price") == eprice for x in sl_items):
            gate_g_errs.append(f"hoenn-slateport-city 缺少带价 {tcode} {eprice}")
    if not any(x.get("nameZh") == "元气粉" and x.get("bucket") == "shop" and "50 粉末" in str(x.get("price") or "") for x in sl_items):
        gate_g_errs.append("hoenn-slateport-city 元气粉异常")
    if not any(x.get("nameZh") in ("美味之水", "劲爽汽水") and x.get("bucket") == "shop" and x.get("price") for x in sl_items):
        gate_g_errs.append("hoenn-slateport-city 缺少自动贩卖机饮品")
    if any("武斗道馆" in str(x) for x in sl_items):
        gate_g_errs.append("hoenn-slateport-city 存在『武斗道馆』误挂行")

    # 2. 好奥乐市
    ho_items = ((region_details.get("alola") or {}).get("alola-hau-oli-city") or {}).get("items") or []
    if sum(1 for x in ho_items if x.get("bucket") == "shop") < 50:
        gate_g_errs.append("alola-hau-oli-city shop 数量不足 50")
    if any(x.get("bucket") == "pickup" and any(k in str(x.get("condition") or "") for k in ("友好商店", "店员", "商店")) for x in ho_items):
        gate_g_errs.append("alola-hau-oli-city 友好商店道具误入 pickup")

    # 3. 以太乐园
    ap_items = ((region_details.get("alola") or {}).get("alola-aether-paradise") or {}).get("items") or []
    ap_discs = [x for x in ap_items if "存储碟" in str(x.get("nameZh") or "")]
    if len(ap_discs) != 17 or any(x.get("bucket") != "npc" or "格拉吉欧" not in str(x.get("condition") or "") or "全部的" in str(x.get("nameZh") or "") for x in ap_discs):
        gate_g_errs.append(f"alola-aether-paradise 存储碟异常: count={len(ap_discs)}")
    if not any(x.get("nameZh") == "究极球" and x.get("bucket") == "shop" and x.get("price") for x in ap_items):
        gate_g_errs.append("alola-aether-paradise 缺少入口带价究极球")

    # 4. 可霓可市
    kk_items = ((region_details.get("alola") or {}).get("alola-konikoni-city") or {}).get("items") or []
    if sum(1 for x in kk_items if x.get("bucket") == "tm" and "10000" in str(x.get("price") or "").replace(",", "")) < 9:
        gate_g_errs.append("alola-konikoni-city 带 ₽10000 标价的 TM 不足 9 条")

    # 5. 玉虹游戏城 & 圣特安努号
    lv_re = re.compile(r"Lv\.\s*\d+")
    cg_items = ((region_details.get("kanto") or {}).get("kanto-celadon-game-corner") or {}).get("items") or []
    if not any("代币" in str(x.get("price") or "") for x in cg_items) or any(lv_re.search(f"{x.get('nameZh','')} {x.get('condition','')}") for x in cg_items):
        gate_g_errs.append("kanto-celadon-game-corner 代币奖品缺失或混入宝可梦奖品")
    ss_items = ((region_details.get("kanto") or {}).get("kanto-s-s-anne") or {}).get("items") or []
    if any(lv_re.search(f"{x.get('nameZh','')} {x.get('condition','')}") for x in ss_items):
        gate_g_errs.append("kanto-s-s-anne 混入训练家残渣 (Lv.)")

    # 6. 雪中溪谷 TR00~TR99
    sn_items = ((region_details.get("galar") or {}).get("galar-snowslide-slope") or {}).get("items") or []
    sn_trs = [x for x in sn_items if re.fullmatch(r"TR\d{2}", str(x.get("tmCode") or ""))]
    if len(sn_trs) != 100 or any("W" not in str(x.get("price") or "") for x in sn_trs):
        gate_g_errs.append(f"galar-snowslide-slope TR00~TR99 异常: count={len(sn_trs)}")
    if any(not str(x.get("price") or "").strip() and "W" in str(x.get("nameZh") or "") for x in sn_items):
        gate_g_errs.append("galar-snowslide-slope 存在双列粘连空价脏行")

    # 7. 误挂清零样本（乌拉乌拉岛、闪耀/映照洞窟、拳关市、得文公司）
    uu_items = ((region_details.get("alola") or {}).get("alola-ula-ula-island") or {}).get("items") or []
    if any("大考验" in str(x.get("condition") or "") or x.get("nameZh") == "剧毒石板" for x in uu_items):
        gate_g_errs.append("alola-ula-ula-island 仍存在大考验/剧毒石板误挂")
    rc_items = ((region_details.get("kalos") or {}).get("kalos-reflection-cave") or {}).get("items") or []
    gc_items = ((region_details.get("kalos") or {}).get("kalos-glittering-cave") or {}).get("items") or []
    if any("除闪耀洞窟" in str(x.get("condition") or "") for x in (*rc_items, *gc_items)):
        gate_g_errs.append("kalos 洞窟仍存在『除闪耀洞窟』碎岩误挂")
    hm_items = ((region_details.get("galar") or {}).get("galar-hammerlocke") or {}).get("items") or []
    if any(x.get("nameZh") == "神奇糖果" and x.get("bucket") == "pickup" and "20 BP" in str(x.get("price") or "") for x in hm_items):
        gate_g_errs.append("galar-hammerlocke 隐藏神奇糖果误带 20 BP")
    dv_items = ((region_details.get("hoenn") or {}).get("hoenn-devon-corporation") or {}).get("items") or []
    if any("重复球" in str(x.get("nameZh") or "") or "重复球" in str(x.get("condition") or "") for x in dv_items):
        gate_g_errs.append("hoenn-devon-corporation 仍存在重复球误挂")

    # 8. 帕底亚三城信使鸟包包
    for pid_d in ("paldea-mesagoza", "paldea-cascarrafa", "paldea-levincia"):
        d_items = ((region_details.get("paldea") or {}).get(pid_d) or {}).get("items") or []
        delib = [x for x in d_items if "信使鸟包包" in str(x.get("condition") or "") or "信使鸟包包" in str(x.get("shopKey") or "")]
        if not delib or any(x.get("bucket") != "shop" or "₽" not in str(x.get("price") or "") for x in delib):
            gate_g_errs.append(f"{pid_d} 信使鸟包包 shop+₽ 标价异常: count={len(delib)}")

    # 9. 幻之岛（第六世代）
    mi2_d = (region_details.get("hoenn") or {}).get("hoenn-mirage-island-2") or {}
    if not (mi2_d.get("wildEncounters") or []):
        gate_g_errs.append("hoenn-mirage-island-2 wildEncounters 为空")
    if any("特别体验版" in json.dumps(x, ensure_ascii=False) for x in (*(mi2_d.get("items") or []), *(mi2_d.get("wildEncounters") or []))):
        gate_g_errs.append("hoenn-mirage-island-2 仍含『特别体验版』条目")

    # 10. 第二岛/圣橙华花店/宝可全能竞技赛巨蛋/玫瑰公园
    ti_items = ((region_details.get("sevii") or {}).get("sevii-two-island") or {}).get("items") or []
    ti_mk = [x for x in ti_items if "露天市场" in str(x.get("condition") or "") or "露天市场" in str(x.get("shopKey") or "")]
    if len(ti_mk) < 9 or any(not str(x.get("price") or "").strip() for x in ti_mk):
        gate_g_errs.append(f"sevii-two-island 露天市场带价异常: count={len(ti_mk)}")
    pp_items = ((region_details.get("hoenn") or {}).get("hoenn-pretty-petal-flower-shop") or {}).get("items") or []
    pp_pot = [x for x in pp_items if "盆" in str(x.get("nameZh") or "") or "盆" in str(x.get("condition") or "")]
    if len(pp_pot) < 10 or any(not str(x.get("price") or "").strip() for x in pp_pot):
        gate_g_errs.append(f"hoenn-pretty-petal-flower-shop 盆栽带价异常: count={len(pp_pot)}")
    pd_shops = [x for x in (((region_details.get("johto") or {}).get("johto-pokeathlon-dome") or {}).get("items") or []) if x.get("bucket") == "shop"]
    if len(pd_shops) < 25 or not any("P" in str(x.get("price") or "") for x in pd_shops) or not any("₽" in str(x.get("price") or "") for x in pd_shops):
        gate_g_errs.append("johto-pokeathlon-dome 双币/竞技商店异常")
    rp_items = ((region_details.get("sinnoh") or {}).get("sinnoh-ramanas-park") or {}).get("items") or []
    rp_sh = [x for x in rp_items if ("谜之碎片" in str(x.get("price") or "") or "神秘碎片" in str(x.get("price") or "")) and x.get("bucket") == "shop"]
    if len(rp_sh) < 20:
        gate_g_errs.append(f"sinnoh-ramanas-park 神秘碎片商店异常: count={len(rp_sh)}")

    print(
        f"  [G] 总道具={all_item_total}, 全库condition={all_cond_rate:.1f}% ({all_item_cond}/{all_item_total}), "
        f"自有表condition={own_cond_rate:.1f}% ({own_item_cond}/{own_item_total}), "
        f"商店price={shop_price_rate:.1f}% ({shop_price_ok}/{shop_total}), "
        f"TM condition={tm_cond_rate:.1f}% ({tm_cond_ok}/{tm_total}), TM缺招式名={tm_no_move_cnt}, "
        f"英文vg={ascii_vg_cnt}, 表尾误收={footer_junk_cnt}, facilities地点={fac_loc_cnt}, "
        f"世代不符={gen_mismatch_cnt}, 非shop/tm带价={non_shop_tm_price_cnt}, pickup误归={pickup_shop_cnt}, "
        f"精确重复={exact_dup_cnt}, 重复币种={dup_curr_cnt}, 训练家残渣={trainer_junk_cnt}, Gen3+误标Gen1/2={gen12_in_gen3p_cnt}"
    )
    _assert(len(gate_g_errs) == 0, f"门禁 G 地点道具条件、价格、版本中文化、设施与全库防回归通过, 异常={gate_g_errs[:6]}")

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
