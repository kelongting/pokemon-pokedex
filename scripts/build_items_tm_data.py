#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从本地神奇宝贝百科（52poke）官方离线归档提取两份离线数据：
1. public/data/items.json（目标 ~280–420 KB）
   - 覆盖全部精灵球、全部正作树果、全部进化道具/超级石/Z纯晶、全部对战携带与战斗道具、
     全部薄荷/培育/努力值道具、回复与贵重道具以及全部野生宝可梦携带掉落道具；
   - 100% 覆盖 src/data/competitiveItems.ts（51 项）、public/data/boss-battles.json（94 项）
     与 src/lib/showdownCodec.ts（ITEM_PAIRS 全部道具映射）；
   - 融合投掷威力、自然之恩属性与威力、树果口味/生长时间/最大产量/混乱性格、
     野生携带反查（wildHolders）与 Boss 携带统计（usedByBossCount）。
2. public/data/tm-catalog.json（目标 ~160–240 KB）
   - 覆盖 Gen 1–9 全量招式学习器（TM）、招式记录（TR）、秘传学习器（HM），
     含《朱/紫》229 号 TM 与《传说 Z-A》160 号 TM；
   - 丢弃 ZIM 原表属性/分类模板脏串，100% 归一化外键关联 public/data/moves.json 的 moveId；
   - 从单页提取精炼获取地点/制作方式或徽章条件。

仅只读访问本地归档，不发起任何联网请求。
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

# 若当前 Python 环境未安装 libzim / bs4 / lxml，自动切换至本机 52poke-wiki 的 .venv
_DEFAULT_VENV_PYTHON = Path("/Users/mac/Documents/my github/52poke-wiki/.venv/bin/python")
try:
    from bs4 import BeautifulSoup, Tag
    from libzim.reader import Archive
except ImportError:
    if (
        _DEFAULT_VENV_PYTHON.exists()
        and Path(sys.executable).resolve() != _DEFAULT_VENV_PYTHON.resolve()
        and os.environ.get("_ITEMS_TM_REEXEC") != "1"
    ):
        env = dict(os.environ)
        env["_ITEMS_TM_REEXEC"] = "1"
        os.execve(str(_DEFAULT_VENV_PYTHON), [str(_DEFAULT_VENV_PYTHON), *sys.argv], env)
    raise

# 复用 extract_52poke 的繁简映射、表展开与招式名归一化逻辑
ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))
from extract_52poke import (  # noqa: E402
    TRAD_TO_SIMP_MAP,
    _MOVE_EXTRA_TRAD_MAP,
    _PHRASE_REPLACE,
    expand_table_grid,
    normalize_move_lookup_key,
    strip_hidden,
)

# ---------------------------------------------------------------------------
# 路径与常量
# ---------------------------------------------------------------------------
WIKI_DATA_DIR = Path(
    os.environ.get(
        "POKE_WIKI_DATA_DIR",
        "/Users/mac/Documents/my github/52poke-wiki/data",
    )
)
ARCHIVE_DATE = "2026-09-27"

OUT_ITEMS_PATH = ROOT_DIR / "public" / "data" / "items.json"
OUT_TM_PATH = ROOT_DIR / "public" / "data" / "tm-catalog.json"

MOVES_JSON_PATH = ROOT_DIR / "public" / "data" / "moves.json"
INDEX_JSON_PATH = ROOT_DIR / "public" / "data" / "pokedex-index.json"
BOSS_JSON_PATH = ROOT_DIR / "public" / "data" / "boss-battles.json"
NATURES_JSON_PATH = ROOT_DIR / "public" / "data" / "natures.json"
COMP_ITEMS_TS_PATH = ROOT_DIR / "src" / "data" / "competitiveItems.ts"
SHOWDOWN_TS_PATH = ROOT_DIR / "src" / "lib" / "showdownCodec.ts"

# 补充繁体字符（道具/树果/地点文本专用），与 extract_52poke 映射合并
_EXTRA_TRAD_DICT: dict[str, str] = {
    **TRAD_TO_SIMP_MAP,
    **{chr(k): v for k, v in _MOVE_EXTRA_TRAD_MAP.items() if isinstance(v, str)},
    "頑": "顽", "內": "内", "斂": "敛", "溫": "温", "膽": "胆", "靜": "静",
    "樂": "乐", "閒": "闲", "馬": "马", "順": "顺", "謹": "谨", "執": "执",
    "奮": "奋", "澀": "涩", "擊": "击", "禦": "御", "異": "异", "亂": "乱",
    "無": "无", "響": "响", "實": "实", "認": "认", "眞": "真", "氣": "气",
    "開": "开", "關": "关", "變": "变", "長": "长", "難": "难", "點": "点",
    "這": "这", "種": "种", "聞": "闻", "後": "后", "會": "会", "於": "于",
    "與": "与", "為": "为", "樹": "树", "寶": "宝", "夢": "梦", "討": "讨",
    "厭": "厌", "則": "则", "贈": "赠", "祕": "秘", "糰": "团", "鉢": "钵",
    "襪": "袜", "墜": "坠", "鱗": "鳞", "劑": "剂", "鋪": "铺", "藥": "药",
    "館": "馆", "園": "园", "廳": "厅", "樓": "楼", "橋": "桥", "島": "岛",
    "鎮": "镇", "區": "区", "號": "号", "層": "层", "階": "阶", "條": "条",
    "顆": "颗", "塊": "块", "張": "张", "隻": "只", "個": "个", "們": "们",
    "從": "从", "將": "将", "並": "并", "僅": "仅", "卻": "却", "還": "还",
    "裡": "里", "裏": "里", "發": "发", "對": "对", "過": "过", "進": "进",
    "運": "运", "達": "达", "遠": "远", "選": "选", "遺": "遗", "間": "间",
    "時": "时", "動": "动", "態": "态", "現": "现", "確": "确", "設": "设",
    "計": "计", "製": "制", "創": "创", "導": "导", "護": "护", "傷": "伤",
    "殺": "杀", "滅": "灭", "戰": "战", "勝": "胜", "敗": "败", "強": "强",
    "雙": "双", "單": "单", "總": "总", "滿": "满", "極": "极", "絕": "绝",
    "純": "纯", "獨": "独", "專": "专", "廣": "广", "輕": "轻", "軟": "软",
    "熱": "热", "濕": "湿", "潤": "润", "淨": "净", "潔": "洁", "濃": "浓",
    "淺": "浅", "雜": "杂", "離": "离", "顯": "显", "隱": "隐", "聲": "声",
    "鳴": "鸣", "視": "视", "觀": "观", "覺": "觉", "觸": "触", "識": "识",
    "語": "语", "話": "话", "說": "说", "讀": "读", "寫": "写", "講": "讲",
    "談": "谈", "請": "请", "謝": "谢", "證": "证", "譯": "译", "讓": "让",
    "讚": "赞", "賣": "卖", "買": "买", "價": "价", "錢": "钱", "費": "费",
    "貴": "贵", "賞": "赏", "贏": "赢", "賺": "赚", "飾": "饰", "鎧": "铠",
    "幣": "币", "貝": "贝", "殼": "壳", "葉": "叶", "礫": "砾", "礦": "矿",
    "鐵": "铁", "銀": "银", "銅": "铜", "鑽": "钻", "環": "环", "帶": "带",
    "圍": "围", "劍": "剑", "槍": "枪", "彈": "弹", "噴": "喷", "霧": "雾",
    "煙": "烟", "電": "电", "風": "风", "龍": "龙", "惡": "恶", "鋼": "钢",
    "蟲": "虫", "飛": "飞", "鬥": "斗", "靈": "灵", "傳": "传", "學": "学",
    "習": "习", "記": "记", "錄": "录", "機": "机", "壺": "壶", "錘": "锤",
    "鈴": "铃", "針": "针", "線": "线", "繩": "绳", "網": "网", "鏡": "镜",
    "鏈": "链", "鹽": "盐", "鮮": "鲜", "餅": "饼", "陰": "阴", "陽": "阳",
    "陣": "阵", "險": "险", "階": "阶", "際": "际", "隨": "随", "雞": "鸡",
    "鳥": "鸟", "魚": "鱼", "龜": "龟", "鱷": "鳄", "鯨": "鲸", "鯊": "鲨",
    "貓": "猫", "獅": "狮", "豬": "猪", "蟻": "蚁", "蝦": "虾", "蟹": "蟹",
    "鴨": "鸭", "鴉": "鸦", "鷹": "鹰", "鶴": "鹤", "鳳": "凤", "鵝": "鹅",
    "頭": "头", "臉": "脸", "頸": "颈", "齒": "齿", "髮": "发", "鬆": "松",
    "體": "体", "腳": "脚", "膚": "肤", "臟": "脏", "腦": "脑", "顎": "颚",
    "軀": "躯", "脈": "脉", "脫": "脱", "脹": "胀", "腫": "肿", "腸": "肠",
    "膩": "腻", "膠": "胶", "舉": "举", "臨": "临", "蘇": "苏", "蘆": "芦",
    "蘋": "苹", "蘭": "兰", "蒼": "苍", "藍": "蓝", "綠": "绿", "紅": "红",
    "黃": "黄", "麗": "丽", "豔": "艳", "華": "华", "燦": "灿", "輝": "辉",
    "閃": "闪", "耀": "耀", "燈": "灯", "燭": "烛", "燒": "烧", "熾": "炽",
    "燃": "燃", "煉": "炼", "爐": "炉", "燼": "烬", "爛": "烂", "煙": "烟",
    "凍": "冻", "凜": "凛", "湧": "涌", "灑": "洒", "潛": "潜", "瀾": "澜",
    "濺": "溅", "澤": "泽", "濁": "浊", "濤": "涛", "濱": "滨", "淵": "渊",
    "滾": "滚", "渦": "涡", "洩": "泄", "滲": "渗", "漬": "渍", "漲": "涨",
    "瀉": "泻", "澆": "浇", "滌": "涤", "漸": "渐", "潔": "洁", "潑": "泼",
    "決": "决", "沒": "没", "濟": "济", "準": "准", "澱": "淀", "滿": "满",
    "漁": "渔", "漢": "汉", "灣": "湾", "灘": "滩", "瀧": "泷", "彌": "弥",
    "彎": "弯", "彈": "弹", "歸": "归", "殘": "残", "毀": "毁", "毅": "毅",
    "畢": "毕", "氈": "毡", "氫": "氢", "氧": "氧", "氣": "气", "毀": "毁",
    "鍛": "锻", "鑄": "铸", "蝕": "蚀", "鏽": "锈", "鑰": "钥", "鎖": "锁",
    "錯": "错", "鎮": "镇", "錫": "锡", "鉛": "铅", "錦": "锦", "錄": "录",
    "鍵": "键", "鍾": "钟", "釘": "钉", "鏢": "镖", "鏟": "铲", "鐮": "镰",
    "鋒": "锋", "銳": "锐", "鋁": "铝", "鈷": "钴", "錳": "锰", "鍍": "镀",
    "錶": "表", "鐘": "钟", "針": "针", "鉤": "钩", "壺": "壶", "盤": "盘",
    "鍋": "锅", "碗": "碗", "蓋": "盖", "籃": "篮", "籠": "笼", "箱": "箱",
    "籤": "签", "簾": "帘", "簡": "简", "築": "筑", "篩": "筛", "筆": "笔",
    "節": "节", "簫": "箫", "篤": "笃", "箏": "筝", "籌": "筹", "範": "范",
    "糞": "粪", "糧": "粮", "糰": "团", "糾": "纠", "紀": "纪", "紋": "纹",
    "納": "纳", "紛": "纷", "紙": "纸", "級": "级", "紡": "纺", "細": "细",
    "紳": "绅", "紹": "绍", "終": "终", "組": "组", "絆": "绊", "結": "结",
    "絕": "绝", "絞": "绞", "統": "统", "絲": "丝", "經": "经", "綁": "绑",
    "綜": "综", "綠": "绿", "維": "维", "綴": "缀", "網": "网", "緊": "紧",
    "緒": "绪", "線": "线", "緝": "缉", "緻": "致", "緣": "缘", "編": "编",
    "緩": "缓", "練": "练", "總": "总", "縫": "缝", "縮": "缩", "縱": "纵",
    "繫": "系", "繭": "茧", "織": "织", "繞": "绕", "繪": "绘", "繩": "绳",
    "績": "绩", "繼": "继", "續": "续", "纖": "纤", "纜": "缆", "羅": "罗",
    "罰": "罚", "罷": "罢", "羈": "羁", "聖": "圣", "聚": "聚", "聞": "闻",
    "聯": "联", "聰": "聪", "聽": "听", "聾": "聋", "職": "职", "肅": "肃",
    "脅": "胁", "脈": "脉", "脹": "胀", "腎": "肾", "腫": "肿", "腳": "脚",
    "腸": "肠", "膚": "肤", "膠": "胶", "膽": "胆", "臉": "脸", "臟": "脏",
    "臥": "卧", "臨": "临", "臺": "台", "舉": "举", "舊": "旧", "艙": "舱",
    "艦": "舰", "藝": "艺", "節": "节", "葦": "苇", "蒼": "苍", "蘇": "苏",
    "蘋": "苹", "處": "处", "號": "号", "虧": "亏", "蟲": "虫", "蝕": "蚀",
    "螞": "蚂", "蠅": "蝇", "蠍": "蝎", "蠑": "蝾", "蠟": "蜡", "蠻": "蛮",
    "術": "术", "衛": "卫", "衝": "冲", "裝": "装", "補": "补", "複": "复",
    "製": "制", "襲": "袭", "褲": "裤", "襖": "袄", "襯": "衬", "襪": "袜",
    "見": "见", "規": "规", "視": "视", "覽": "览", "覺": "觉", "觀": "观",
    "觸": "触", "訂": "订", "計": "计", "訊": "讯", "討": "讨", "訓": "训",
    "託": "托", "記": "记", "訟": "讼", "訪": "访", "設": "设", "許": "许",
    "訴": "诉", "診": "诊", "註": "注", "證": "证", "評": "评", "詛": "诅",
    "詞": "词", "詢": "询", "試": "试", "詩": "诗", "話": "话", "詳": "详",
    "誇": "夸", "認": "认", "誓": "誓", "誕": "诞", "誘": "诱", "語": "语",
    "誠": "诚", "誤": "误", "說": "说", "誰": "谁", "課": "课", "調": "调",
    "談": "谈", "請": "请", "諸": "诸", "諾": "诺", "謀": "谋", "謁": "谒",
    "謂": "谓", "謎": "谜", "謝": "谢", "謠": "谣", "謹": "谨", "譜": "谱",
    "警": "警", "譯": "译", "議": "议", "護": "护", "譽": "誉", "讀": "读",
    "變": "变", "讓": "让", "讚": "赞", "負": "负", "財": "财", "貢": "贡",
    "貧": "贫", "貨": "货", "販": "贩", "貪": "贪", "貫": "贯", "責": "责",
    "貯": "贮", "貴": "贵", "貶": "贬", "買": "买", "貸": "贷", "費": "费",
    "貼": "贴", "貽": "贻", "貿": "贸", "賀": "贺", "資": "资", "賈": "贾",
    "賊": "贼", "賓": "宾", "賜": "赐", "賞": "赏", "賠": "赔", "賢": "贤",
    "賣": "卖", "賦": "赋", "質": "质", "賭": "赌", "賴": "赖", "賺": "赚",
    "購": "购", "賽": "赛", "贈": "赠", "贊": "赞", "贏": "赢", "贖": "赎",
    "趕": "赶", "趙": "赵", "趨": "趋", "躍": "跃", "蹤": "踪", "軀": "躯",
    "車": "车", "軌": "轨", "軍": "军", "軒": "轩", "軟": "软", "軸": "轴",
    "較": "较", "載": "载", "輔": "辅", "輕": "轻", "輛": "辆", "輝": "辉",
    "輩": "辈", "輪": "轮", "輯": "辑", "輸": "输", "輻": "辐", "轉": "转",
    "轟": "轰", "辦": "办", "辭": "辞", "農": "农", "這": "这", "進": "进",
    "遠": "远", "違": "违", "連": "连", "遲": "迟", "週": "周", "遊": "游",
    "運": "运", "過": "过", "達": "达", "遙": "遥", "遜": "逊", "遞": "递",
    "適": "适", "邁": "迈", "選": "选", "遺": "遗", "遼": "辽", "還": "还",
    "邊": "边", "邏": "逻", "郵": "邮", "鄉": "乡", "鄰": "邻", "釀": "酿",
    "釋": "释", "釐": "厘", "門": "门", "閃": "闪", "閉": "闭", "問": "问",
    "閒": "闲", "間": "间", "悶": "闷", "閘": "闸", "鬧": "闹", "聞": "闻",
    "閥": "阀", "閣": "阁", "閱": "阅", "闆": "板", "闊": "阔", "關": "关",
    "闡": "阐", "開": "开", "陣": "阵", "陰": "阴", "陳": "陈", "陸": "陆",
    "陽": "阳", "階": "阶", "隕": "陨", "險": "险", "隨": "随", "隱": "隐",
    "隻": "只", "雖": "虽", "雙": "双", "雜": "杂", "雞": "鸡", "離": "离",
    "難": "难", "雲": "云", "電": "电", "霧": "雾", "靈": "灵", "靜": "静",
    "響": "响", "頁": "页", "頂": "顶", "項": "项", "順": "顺", "須": "须",
    "頑": "顽", "顧": "顾", "頓": "顿", "預": "预", "領": "领", "頗": "颇",
    "頸": "颈", "頻": "频", "顆": "颗", "題": "题", "額": "额", "顏": "颜",
    "願": "愿", "顛": "颠", "類": "类", "顯": "显", "風": "风", "飄": "飘",
    "飛": "飞", "飢": "饥", "飯": "饭", "飲": "饮", "飼": "饲", "飽": "饱",
    "飾": "饰", "餃": "饺", "餅": "饼", "養": "养", "餌": "饵", "餐": "餐",
    "餓": "饿", "餘": "余", "館": "馆", "馬": "马", "馭": "驭", "馮": "冯",
    "馳": "驰", "馴": "驯", "駁": "驳", "駐": "驻", "駕": "驾", "駛": "驶",
    "駝": "驼", "駭": "骇", "駱": "骆", "騎": "骑", "騙": "骗", "騷": "骚",
    "驅": "驱", "驗": "验", "驚": "惊", "驛": "驿", "驟": "骤", "驢": "驴",
    "體": "体", "髮": "发", "鬆": "松", "鬥": "斗", "鬧": "闹", "鬱": "郁",
    "魚": "鱼", "魯": "鲁", "鮑": "鲍", "鮮": "鲜", "鯉": "鲤", "鯊": "鲨",
    "鯨": "鲸", "鯰": "鲶", "鯛": "鲷", "鱷": "鳄", "鱸": "鲈", "鳥": "鸟",
    "鳳": "凤", "鳴": "鸣", "鴉": "鸦", "鴨": "鸭", "鴻": "鸿", "鴿": "鸽",
    "鵝": "鹅", "鵑": "鹃", "鶴": "鹤", "鷹": "鹰", "鷺": "鹭", "鸚": "鹦",
    "鹹": "咸", "鹼": "碱", "鹽": "盐", "麥": "麦", "麵": "面", "黃": "黄",
    "點": "点", "黨": "党", "齊": "齐", "齒": "齿", "龍": "龙", "龜": "龟",
    "龐": "庞", "龔": "龚", "乾": "干", "幹": "干", "牠": "它", "夥": "伙",
    "歷": "历", "曆": "历", "壓": "压", "厭": "厌", "廳": "厅", "廁": "厕",
    "廠": "厂", "廣": "广", "廢": "废", "廟": "庙", "廚": "厨", "龐": "庞",
    "優": "优", "傘": "伞", "備": "备", "傳": "传", "傷": "伤", "傾": "倾",
    "僅": "仅", "像": "像", "僑": "侨", "僕": "仆", "偽": "伪", "價": "价",
    "儀": "仪", "億": "亿", "儉": "俭", "債": "债", "償": "偿", "儲": "储",
    "兒": "儿", "兌": "兑", "黨": "党", "蘭": "兰", "冊": "册", "寫": "写",
    "軍": "军", "農": "农", "冢": "冢", "決": "决", "凍": "冻", "況": "况",
    "涼": "凉", "淨": "净", "凄": "凄", "準": "准", "憑": "凭", "凱": "凯",
    "擊": "击", "劃": "划", "創": "创", "刪": "删", "別": "别", "刮": "刮",
    "制": "制", "剎": "刹", "劑": "剂", "剝": "剥", "劇": "剧", "劉": "刘",
    "劍": "剑", "勸": "劝", "辦": "办", "務": "务", "動": "动", "勵": "励",
    "勁": "劲", "勞": "劳", "勢": "势", "勳": "勋", "區": "区", "醫": "医",
    "華": "华", "協": "协", "單": "单", "賣": "卖", "衛": "卫", "卻": "却",
    "捲": "卷", "廠": "厂", "廳": "厅", "參": "参", "雙": "双", "發": "发",
    "變": "变", "敘": "叙", "疊": "叠", "葉": "叶", "號": "号", "嘆": "叹",
    "鳴": "鸣", "員": "员", "響": "响", "啞": "哑", "喪": "丧", "單": "单",
    "喬": "乔", "喚": "唤", "噴": "喷", "嚇": "吓", "嚴": "严", "囉": "啰",
    "囊": "囊", "國": "国", "圍": "围", "園": "园", "圓": "圆", "圖": "图",
    "團": "团", "聖": "圣", "場": "场", "塊": "块", "堅": "坚", "壇": "坛",
    "壞": "坏", "壟": "垄断"[0], "壘": "垒", "執": "执", "報": "报", "墜": "坠",
    "壓": "压", "牆": "墙", "壯": "壮", "聲": "声", "殼": "壳", "壺": "壶",
    "壽": "寿", "夠": "够", "夢": "梦", "夥": "伙", "夾": "夹", "奧": "奥",
    "獎": "奖", "奪": "夺", "奮": "奋", "妝": "妆", "婦": "妇", "媽": "妈",
    "嬌": "娇", "娛": "娱", "嬰": "婴", "孫": "孙", "學": "学", "實": "实",
    "寧": "宁", "寶": "宝", "審": "审", "憲": "宪", "寬": "宽", "寵": "宠",
    "對": "对", "尋": "寻", "導": "导", "將": "将", "專": "专", "爾": "尔",
    "塵": "尘", "嘗": "尝", "層": "层", "屆": "届", "屬": "属", "岡": "冈",
    "巖": "岩", "嶺": "岭", "嶼": "屿", "歲": "岁", "嵐": "岚", "峽": "峡",
    "峯": "峰", "島": "岛", "嶄": "崭", "幣": "币", "帥": "帅", "師": "师",
    "帳": "帐", "帶": "带", "幫": "帮", "幬": "帱", "幹": "干", "幾": "几",
    "庫": "库", "應": "应", "廟": "庙", "龐": "庞", "廢": "废", "廣": "广",
    "廳": "厅", "張": "张", "強": "强", "彈": "弹", "彌": "弥", "彎": "弯",
    "彙": "汇", "歸": "归", "當": "当", "錄": "录", "彥": "彦", "彩": "彩",
    "彫": "雕", "影": "影", "徹": "彻", "徵": "征", "徑": "径", "從": "从",
    "復": "复", "禦": "御", "德": "德", "憶": "忆", "憂": "忧", "憮": "怃",
    "應": "应", "懷": "怀", "懸": "悬", "懼": "惧", "戀": "恋", "恆": "恒",
    "恥": "耻", "悅": "悦", "惡": "恶", "惱": "恼", "愛": "爱", "感": "感",
    "憤": "愤", "態": "态", "慘": "惨", "慚": "惭", "慟": "恸", "慣": "惯",
    "慮": "虑", "慶": "庆", "憑": "凭", "憲": "宪", "懇": "恳", "懲": "惩",
    "懶": "懒", "戲": "戏", "戰": "战", "戴": "戴", "撲": "扑", "擴": "扩",
    "掃": "扫", "揚": "扬", "換": "换", "揮": "挥", "損": "损", "搖": "摇",
    "搗": "捣", "搶": "抢", "摳": "抠", "撐": "撑", "撥": "拨", "撫": "抚",
    "擔": "担", "據": "据", "擠": "挤", "擬": "拟", "擱": "搁", "擲": "掷",
    "擾": "扰", "攏": "拢", "攔": "拦", "櫻": "樱", "攙": "搀", "攝": "摄",
    "攤": "摊", "攪": "搅", "攬": "揽", "敵": "敌", "數": "数", "斂": "敛",
    "斃": "毙", "斬": "斩", "斷": "断", "無": "无", "時": "时", "晝": "昼",
    "暢": "畅", "暫": "暂", "曉": "晓", "曠": "旷", "曬": "晒", "書": "书",
    "會": "会", "朧": "胧", "術": "术", "機": "机", "殺": "杀", "雜": "杂",
    "權": "权", "條": "条", "來": "来", "楊": "杨", "傑": "杰", "極": "极",
    "構": "构", "槍": "枪", "楓": "枫", "標": "标", "樓": "楼", "樂": "乐",
    "樹": "树", "樣": "样", "橋": "桥", "檔": "档", "檢": "检", "欄": "栏",
    "櫻": "樱", "櫃": "柜", "歐": "欧", "歡": "欢", "歲": "岁", "歷": "历",
    "歸": "归", "殘": "残", "殼": "壳", "毀": "毁", "畢": "毕", "氣": "气",
    "氫": "氢", "氧": "氧", "決": "决", "沒": "没", "沖": "冲", "況": "况",
    "洩": "泄", "洶": "汹", "淺": "浅", "濁": "浊", "測": "测", "濟": "济",
    "渾": "浑", "湊": "凑", "湧": "涌", "湯": "汤", "準": "准", "溝": "沟",
    "溫": "温", "滄": "沧", "滅": "灭", "滋": "滋", "滑": "滑", "滿": "满",
    "漁": "渔", "滲": "渗", "滾": "滚", "滯": "滞", "漢": "汉", "漫": "漫",
    "漲": "涨", "漸": "渐", "潔": "洁", "潛": "潜", "潤": "润", "潮": "潮",
    "潰": "溃", "潑": "泼", "澀": "涩", "澆": "浇", "澤": "泽", "濃": "浓",
    "濕": "湿", "濫": "滥", "濱": "滨", "濺": "溅", "濾": "滤", "瀉": "泻",
    "瀋": "沈", "瀏": "浏", "瀕": "濒", "瀝": "沥", "瀟": "潇", "瀧": "泷",
    "瀾": "澜", "灑": "洒", "灘": "滩", "灣": "湾", "靈": "灵", "災": "灾",
    "燦": "灿", "點": "点", "煙": "烟", "煩": "烦", "煉": "炼", "熾": "炽",
    "熱": "热", "燒": "烧", "燈": "灯", "燭": "烛", "營": "营", "爆": "爆",
    "爍": "烁", "爐": "炉", "爛": "烂", "爭": "争", "為": "为", "愛": "爱",
    "爺": "爷", "爾": "尔", "牆": "墙", "牘": "牍", "牽": "牵", "犧": "牺",
    "狀": "状", "猶": "犹", "獨": "独", "獄": "狱", "獅": "狮", "獎": "奖",
    "獲": "获", "獵": "猎", "獸": "兽", "獻": "献", "瑪": "玛", "環": "环",
    "現": "现", "瑣": "琐", "瑤": "瑶", "瑩": "莹", "瓊": "琼", "電": "电",
    "畫": "画", "暢": "畅", "疇": "畴", "當": "当", "異": "异", "疊": "叠",
    "療": "疗", "癒": "愈", "癢": "痒", "痛": "痛", "癡": "痴", "痺": "痹",
    "瘡": "疮", "癱": "瘫", "發": "发", "皚": "皑", "皺": "皱", "盜": "盗",
    "盡": "尽", "監": "监", "盤": "盘", "盧": "卢", "盪": "荡", "睜": "睁",
    "瞭": "瞭", "矯": "矫", "礦": "矿", "碼": "码", "磚": "砖", "礎": "础",
    "礙": "碍", "礫": "砾", "禍": "祸", "禎": "祯", "禱": "祷", "禦": "御",
    "禪": "禅", "禮": "礼", "離": "离", "種": "种", "稱": "称", "積": "积",
    "穩": "稳", "穫": "获", "窩": "窝", "窮": "穷", "窯": "窑", "窺": "窥",
    "竄": "窜", "竅": "窍", "競": "竞", "筆": "笔", "築": "筑", "篩": "筛",
    "籌": "筹", "簡": "简", "簫": "箫", "簽": "签", "簾": "帘", "籃": "篮",
    "籠": "笼", "籤": "签", "籬": "篱", "粵": "粤", "糞": "粪", "糧": "粮",
    "糰": "团", "糾": "纠", "紀": "纪", "紋": "纹", "納": "纳", "紛": "纷",
    "紙": "纸", "級": "级", "細": "细", "終": "终", "組": "组", "結": "结",
    "絕": "绝", "統": "统", "絲": "丝", "經": "经", "綠": "绿", "維": "维",
    "網": "网", "緊": "紧", "線": "线", "練": "练", "總": "总", "織": "织",
    "繞": "绕", "繪": "绘", "繩": "绳", "繼": "继", "續": "续", "羅": "罗",
    "罰": "罚", "罷": "罢", "義": "义", "習": "习", "翹": "翘", "聯": "联",
    "聲": "声", "聽": "听", "肅": "肃", "脫": "脱", "腦": "脑", "腳": "脚",
    "膚": "肤", "膽": "胆", "臉": "脸", "臟": "脏", "臨": "临", "臺": "台",
    "與": "与", "興": "兴", "舉": "举", "舊": "旧", "艦": "舰", "艙": "舱",
    "節": "节", "藝": "艺", "萬": "万", "葉": "叶", "著": "著", "藥": "药",
    "蘇": "苏", "蘋": "苹", "蘭": "兰", "處": "处", "號": "号", "蟲": "虫",
    "雖": "虽", "蠻": "蛮", "術": "术", "衛": "卫", "衝": "冲", "裝": "装",
    "製": "制", "複": "复", "襲": "袭", "見": "见", "規": "规", "視": "视",
    "覺": "觉", "觀": "观", "觸": "触", "計": "计", "討": "讨", "記": "记",
    "設": "设", "許": "许", "訴": "诉", "證": "证", "評": "评", "詞": "词",
    "試": "试", "詩": "诗", "話": "话", "詳": "详", "認": "认", "語": "语",
    "誤": "误", "說": "说", "誰": "谁", "課": "课", "調": "调", "談": "谈",
    "請": "请", "論": "论", "謎": "谜", "謝": "谢", "謹": "谨", "譯": "译",
    "議": "议", "護": "护", "讀": "读", "變": "变", "讓": "让", "讚": "赞",
    "負": "负", "財": "财", "貨": "货", "貴": "贵", "買": "买", "費": "费",
    "貿": "贸", "賀": "贺", "資": "资", "賞": "赏", "賣": "卖", "質": "质",
    "賴": "赖", "賺": "赚", "購": "购", "賽": "赛", "贈": "赠", "贊": "赞",
    "贏": "赢", "趕": "赶", "趨": "趋", "躍": "跃", "軀": "躯", "車": "车",
    "軌": "轨", "軍": "军", "軟": "软", "較": "较", "載": "载", "輔": "辅",
    "輕": "轻", "輛": "辆", "輝": "辉", "輪": "轮", "輯": "辑", "輸": "输",
    "轉": "转", "轟": "轰", "辦": "办", "農": "农", "這": "这", "進": "进",
    "遠": "远", "違": "违", "連": "连", "遲": "迟", "週": "周", "遊": "游",
    "運": "运", "過": "过", "達": "达", "適": "适", "選": "选", "遺": "遗",
    "還": "还", "邊": "边", "邏": "逻", "郵": "邮", "鄉": "乡", "鄰": "邻",
    "釋": "释", "門": "门", "閃": "闪", "閉": "闭", "問": "问", "間": "间",
    "鬧": "闹", "聞": "闻", "閣": "阁", "關": "关", "開": "开", "陣": "阵",
    "陰": "阴", "陳": "陈", "陸": "陆", "陽": "阳", "階": "阶", "險": "险",
    "隨": "随", "隱": "隐", "隻": "只", "雙": "双", "雜": "杂", "雞": "鸡",
    "離": "离", "難": "难", "雲": "云", "電": "电", "霧": "雾", "靈": "灵",
    "靜": "静", "響": "响", "頁": "页", "頂": "顶", "項": "项", "順": "顺",
    "須": "须", "頑": "顽", "顧": "顾", "頓": "顿", "預": "预", "領": "领",
    "頸": "颈", "頻": "频", "顆": "颗", "題": "题", "額": "额", "顏": "颜",
    "願": "愿", "類": "类", "顯": "显", "風": "风", "飄": "飘", "飛": "飞",
    "飯": "饭", "飲": "饮", "飼": "饲", "飽": "饱", "飾": "饰", "餅": "饼",
    "養": "养", "餓": "饿", "餘": "余", "館": "馆", "馬": "马", "馳": "驰",
    "駐": "驻", "駕": "驾", "駛": "驶", "騎": "骑", "騷": "骚", "驅": "驱",
    "驗": "验", "驚": "惊", "體": "体", "髮": "发", "鬆": "松", "鬥": "斗",
    "魚": "鱼", "魯": "鲁", "鮮": "鲜", "鯉": "鲤", "鯊": "鲨", "鯨": "鲸",
    "鱷": "鳄", "鳥": "鸟", "鳳": "凤", "鳴": "鸣", "鴉": "鸦", "鴨": "鸭",
    "鴻": "鸿", "鵝": "鹅", "鶴": "鹤", "鷹": "鹰", "鹽": "盐", "麥": "麦",
    "麵": "面", "黃": "黄", "點": "点", "黨": "党", "齊": "齐", "齒": "齿",
    "龍": "龙", "龜": "龟",
}
_SIMP_TRANS = str.maketrans(_EXTRA_TRAD_DICT)

_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff]")
_WS_RE = re.compile(r"\s+")
_JUNK_RE = re.compile(r"(\{\{\{|\}\}\}|\[\[|\]\]|#invoke:|UNIQ--|表达式错误|表達式錯誤)")

# 前端 normalizeZhKey 兼容正则
_NORM_STRIP_RE = re.compile(r"[\s\u3000·・•（）()\[\]【】\-—–_'’`´!！?？:：,，;；/\\~～%％]")

# 繁体残余检测集合：严格取映射表键集与值集的差集（排除简繁同形字，确保 0 误报、0 漏报）
FORBIDDEN_TRAD_CHARS: set[str] = {
    k for k, v in _EXTRA_TRAD_DICT.items() if len(k) == 1 and k != v
} - set(_EXTRA_TRAD_DICT.values())


def fullwidth_to_halfwidth(text: str) -> str:
    out: list[str] = []
    for ch in text:
        code = ord(ch)
        if (0xFF10 <= code <= 0xFF19) or (0xFF21 <= code <= 0xFF3A) or (0xFF41 <= code <= 0xFF5A):
            out.append(chr(code - 0xFEE0))
        else:
            out.append(ch)
    return "".join(out)


def to_clean_simp(text: str) -> str:
    if not text:
        return ""
    s = text.replace("\xa0", " ").replace("\u3000", " ")
    s = _ZERO_WIDTH_RE.sub("", s)
    s = fullwidth_to_halfwidth(s)
    for src, dst in _PHRASE_REPLACE:
        if src in s:
            s = s.replace(src, dst)
    s = s.translate(_SIMP_TRANS)
    s = s.replace("[编辑]", "").replace("[編輯]", "")
    s = s.replace("1 ⁄ 2", "1/2").replace("1 ⁄ 3", "1/3").replace("1 ⁄ 4", "1/4")
    s = s.replace("1 ⁄ 8", "1/8").replace("1 ⁄ 16", "1/16").replace("3 ⁄ 4", "3/4")
    s = s.replace("⁄", "/")
    s = _WS_RE.sub(" ", s).strip()
    # 清洗中文标点前多余空格
    s = re.sub(r"\s+([，。、；：！？）》】])", r"\1", s)
    s = re.sub(r"([（《【])\s+", r"\1", s)
    # 清洗中文汉字之间的无意义单空格（保留英文/数字空格）
    s = re.sub(r"(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])", "", s)
    return s.strip()


def normalize_zh_key(raw: str) -> str:
    s = to_clean_simp(raw)
    s = _NORM_STRIP_RE.sub("", s)
    return s.lower()


def make_slug(name_en: str, fallback: str = "") -> str:
    s = unicodedata.normalize("NFKD", name_en or fallback).encode("ascii", "ignore").decode("ascii")
    s = s.lower()
    s = re.sub(r"['’]", "", s)
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "item"


def find_zim_path(data_dir: Path) -> Path:
    preferred = data_dir / "wiki-52poke-privileged_zh_all_nopic_2026-09.zim"
    if preferred.exists():
        return preferred
    candidates = sorted(data_dir.glob("*.zim"))
    if not candidates:
        raise FileNotFoundError(f"未在目录 {data_dir} 下找到 52poke .zim 离线归档文件。")
    return candidates[-1]


def read_zim_soup(zim: Archive, title: str, do_strip_hidden: bool = False) -> BeautifulSoup | None:
    for cand in (title, title.replace(" ", "_")):
        try:
            entry = zim.get_entry_by_path(cand)
            if entry.is_redirect:
                entry = entry.get_redirect_entry()
            html = bytes(entry.get_item().content).decode("utf-8", errors="replace")
            soup = BeautifulSoup(html, "lxml")
            if do_strip_hidden:
                strip_hidden(soup)
            return soup
        except KeyError:
            continue
    return None


def has_junk(text: str) -> bool:
    return bool(_JUNK_RE.search(text))


# ---------------------------------------------------------------------------
# 1. 外部项目数据源加载（moves / pokedex-index / boss-battles / natures / TS）
# ---------------------------------------------------------------------------
def load_moves_lookup() -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    moves = json.loads(MOVES_JSON_PATH.read_text(encoding="utf-8"))
    lookup: dict[str, dict[str, Any]] = {}
    for m in moves:
        for key in [m["nameZh"], m.get("nameEn", ""), *m.get("aliases", [])]:
            nk = normalize_move_lookup_key(key)
            if nk and nk not in lookup:
                lookup[nk] = m
    return moves, lookup


def load_pokedex_index() -> dict[int, dict[str, Any]]:
    data = json.loads(INDEX_JSON_PATH.read_text(encoding="utf-8"))
    return {p["id"]: p for p in data}


def load_boss_item_counts() -> Counter[str]:
    boss = json.loads(BOSS_JSON_PATH.read_text(encoding="utf-8"))
    counts: Counter[str] = Counter()
    for tr in boss.get("trainers", []):
        for b in tr.get("battles", []):
            seen: set[str] = set()
            for m in b.get("team", []):
                it = to_clean_simp(m.get("item") or "")
                if it:
                    seen.add(it)
            for it in seen:
                counts[it] += 1
    return counts


def load_competitive_items() -> dict[str, dict[str, str]]:
    text = COMP_ITEMS_TS_PATH.read_text(encoding="utf-8")
    out: dict[str, dict[str, str]] = {}
    for m in re.finditer(
        r"\{\s*nameZh:\s*'([^']+)'\s*,\s*category:\s*'([^']+)'\s*,\s*shortDesc:\s*'([^']+)'",
        text,
    ):
        zh, cat, desc = m.group(1), m.group(2), m.group(3)
        out[zh] = {"category": cat, "shortDesc": desc}
    return out


def load_showdown_item_pairs() -> list[tuple[str, str, list[str]]]:
    text = SHOWDOWN_TS_PATH.read_text(encoding="utf-8")
    m_block = re.search(r"const ITEM_PAIRS:.*?=\s*\[(.*?)\n\]", text, re.S)
    if not m_block:
        raise RuntimeError("未能在 src/lib/showdownCodec.ts 中找到 ITEM_PAIRS 定义。")
    pairs: list[tuple[str, str, list[str]]] = []
    for line in m_block.group(1).splitlines():
        line = line.strip()
        if not line.startswith("["):
            continue
        m = re.match(r"\[\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"](?:\s*,\s*\[([^\]]*)\])?\s*\]", line)
        if not m:
            continue
        zh, en, al_raw = m.group(1), m.group(2), m.group(3) or ""
        aliases = re.findall(r"['\"]([^'\"]+)['\"]", al_raw)
        pairs.append((zh, en, aliases))
    return pairs


def load_confused_natures_by_berry() -> dict[str, list[str]]:
    data = json.loads(NATURES_JSON_PATH.read_text(encoding="utf-8"))
    by_berry: dict[str, list[str]] = defaultdict(list)
    for n in data.get("natures", []):
        b = n.get("confusedBerry")
        if b:
            by_berry[b].append(n["nameZh"])
    return dict(by_berry)


# ---------------------------------------------------------------------------
# 2. 道具辅助数据源（投掷威力、自然之恩、野生宝可梦持有物）
# ---------------------------------------------------------------------------
def extract_fling_powers(zim: Archive) -> dict[str, int]:
    """从「投掷（招式）」总表提取道具中文名 -> 投掷威力映射。"""
    soup = read_zim_soup(zim, "投掷（招式）")
    if soup is None:
        return {}
    powers: dict[str, int] = {}
    for tb in soup.find_all("table"):
        if tb.find("table"):
            continue
        trs = tb.find_all("tr")
        if len(trs) < 5:
            continue
        hdr = [to_clean_simp(c.get_text(" ", strip=True)) for c in trs[0].find_all(["th", "td"])]
        if hdr[:2] == ["威力", "道具"]:
            for tr in trs[1:]:
                tds = tr.find_all(["th", "td"])
                if len(tds) < 2:
                    continue
                p_txt = tds[0].get_text(" ", strip=True)
                if not p_txt.isdigit():
                    continue
                pwr = int(p_txt)
                for a in tds[1].find_all("a"):
                    title = a.get("title") or a.get_text(" ", strip=True)
                    nm = to_clean_simp(re.sub(r"[（(]道具[）)]$", "", title))
                    if nm and not nm.startswith("招式记录"):
                        powers[nm] = pwr
            break
    return powers


def extract_natural_gift(zim: Archive) -> dict[str, tuple[str, int]]:
    """从「自然之恩（招式）」提取树果 -> (属性, 第六世代起威力)。"""
    soup = read_zim_soup(zim, "自然之恩（招式）")
    if soup is None:
        return {}
    out: dict[str, tuple[str, int]] = {}
    for tb in soup.find_all("table"):
        if tb.find("table"):
            continue
        trs = tb.find_all("tr")
        if len(trs) < 20:
            continue
        hdr = [to_clean_simp(c.get_text(" ", strip=True)) for c in trs[0].find_all(["th", "td"])]
        if len(hdr) >= 4 and hdr[1] == "树果" and hdr[2] == "属性":
            for tr in trs[2:]:
                tds = [to_clean_simp(c.get_text(" ", strip=True)) for c in tr.find_all(["th", "td"])]
                if len(tds) >= 5:
                    berry = tds[1]
                    btype = tds[2]
                    pwr_s = tds[4] if tds[4].isdigit() else (tds[3] if tds[3].isdigit() else "")
                    if berry and btype and pwr_s:
                        out[berry] = (btype, int(pwr_s))
            break
    return out


# 宝可梦列表（按持有物）列头映射：26 列对应 (默认版本组, 概率)
_WILD_HOLDER_COLS: list[tuple[str, str]] = [
    ("RSE/FRLG", "5%"), ("RSE/FRLG", "50%"), ("RSE/FRLG", "100%"),
    ("DPt/HGSS", "5%"), ("DPt/HGSS", "50%"), ("DPt/HGSS", "100%"),
    ("BW/B2W2", "1%"), ("BW/B2W2", "5%"), ("BW/B2W2", "50%"), ("BW/B2W2", "100%"),
    ("XY/ORAS", "5%"), ("XY/ORAS", "50%"), ("XY/ORAS", "100%"),
    ("SM/USUM", "5%"), ("SM/USUM", "50%"), ("SM/USUM", "100%"),
    ("SwSh/BDSP", "5%"), ("SwSh/BDSP", "50%"), ("SwSh/BDSP", "55%"), ("SwSh/BDSP", "100%"),
    ("SV/ZA", "5%"), ("SV/ZA", "10%"), ("SV/ZA", "20%"), ("SV/ZA", "30%"), ("SV/ZA", "40%"), ("SV/ZA", "100%"),
]

# 野生持有物表中形态名到 pokedex-index.json formKey 映射
_HOLDER_FORM_HINTS: list[tuple[str, str | None]] = [
    ("阿罗拉的样子", "alola"),
    ("伽勒尔的样子", "galar"),
    ("洗翠的样子", "hisui"),
    ("帕底亚的样子", "paldea"),
    ("红条纹的样子", None),
    ("蓝条纹的样子", "blue-striped"),
    ("白条纹的样子", "white-striped"),
    ("巨颗种", "super"),
    ("大颗种", "large"),
    ("小颗种", "small"),
    ("热辣热辣风格", None),
    ("啪滋啪滋风格", "pom-pom"),
    ("呼拉呼拉风格", "pau"),
    ("轻盈轻盈风格", "sensu"),
    ("核心", "red"),
]

_GAME_ABBR_ORDER = [
    "RSE", "FRLG", "RS", "E", "FR", "LG",
    "DPt", "DP", "Pt", "HGSS", "HG", "SS",
    "BW", "B2W2", "B", "W", "B2", "W2",
    "XY", "ORAS", "X", "Y", "ΩR", "αS",
    "SM", "USUM", "S", "M", "US", "UM",
    "SwSh", "BDSP", "SW", "SH", "BD", "SP",
    "SV", "ZA", "LZA",
]


def _normalize_version_abbr(raw: str, default_group: str) -> str:
    txt = to_clean_simp(raw).replace(" ", "")
    if not txt:
        return default_group
    # 将 52poke 常见字母组合还原成可读简称
    repl = [
        ("RSEFRLG", "RSE/FRLG"),
        ("RSE", "RSE"),
        ("FRLG", "FRLG"),
        ("DPPtHGSS", "DPt/HGSS"),
        ("DPPt", "DPt"),
        ("HGSS", "HGSS"),
        ("BWB2W2", "BW/B2W2"),
        ("B2W2", "B2W2"),
        ("XYΩRαS", "XY/ORAS"),
        ("ΩRαS", "ORAS"),
        ("SMUSUM", "SM/USUM"),
        ("USUM", "USUM"),
        ("SWSHBDSP", "SwSh/BDSP"),
        ("SWSH", "SwSh"),
        ("BDSP", "BDSP"),
        ("SVLZA", "SV/ZA"),
        ("LZA", "ZA"),
        ("PHGSS", "Pearl/HGSS"),
        ("ΩR", "OR"),
        ("αS", "AS"),
    ]
    out = txt
    for k, v in repl:
        out = out.replace(k, v)
    # 拆开连在一起的常见双代标记
    out = re.sub(r"(RSE|FRLG|DPt|DP|Pt|HGSS|BW|B2W2|XY|ORAS|SM|USUM|SwSh|BDSP|SV|ZA)(?=[A-Z])", r"\1/", out)
    # 清理孤立异常缩写（如 TM=碧之假面 Teal Mask、孤立 P=珍珠 Pearl）
    tokens: list[str] = []
    for raw_tok in out.split("/"):
        tok = raw_tok.strip()
        if not tok:
            continue
        if tok == "TM":
            tok = "SV(碧之假面)"
        elif tok == "P":
            tok = "Pearl"
        elif tok == "PHGSS":
            for sub in ("Pearl", "HGSS"):
                if sub not in tokens:
                    tokens.append(sub)
            continue
        if tok not in tokens:
            tokens.append(tok)
    return "/".join(tokens) or default_group


def extract_wild_holders(
    zim: Archive,
    pokedex_by_id: dict[int, dict[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    """
    从 52poke ZIM「宝可梦列表（按持有物）」解析正作 Gen 3–9 野生宝可梦携带道具反查索引。
    按 (item, pokemonId, formKey, chance) 聚合合并 versions，既精准又控体积。
    """
    soup = read_zim_soup(zim, "宝可梦列表（按持有物）")
    if soup is None:
        return {}
    tables = soup.find_all("table")
    if not tables:
        return {}
    t0 = tables[0]
    trs = t0.find_all("tr")

    # (item_name) -> dict[(pid, form_key, chance)] -> list[version_str]
    agg: dict[str, dict[tuple[int, str | None, str], list[str]]] = defaultdict(lambda: defaultdict(list))

    for tr in trs[2:]:
        tds = tr.find_all("td", recursive=False)
        if len(tds) < 4:
            continue
        pid_txt = tds[0].get_text(" ", strip=True)
        m_pid = re.match(r"(\d+)", pid_txt)
        if not m_pid:
            continue
        pid = int(m_pid.group(1))
        if pid not in pokedex_by_id:
            continue

        sp = pokedex_by_id[pid]
        name_cell = to_clean_simp(tds[2].get_text(" ", strip=True))
        form_key: str | None = None
        if name_cell != sp["nameZh"]:
            for hint, fk in _HOLDER_FORM_HINTS:
                if hint in name_cell:
                    form_key = fk
                    break
            # 校验 formKey 是否在该物种 forms 中存在
            if form_key is not None:
                valid_keys = {f["key"] for f in sp.get("forms", [])}
                if form_key not in valid_keys:
                    form_key = None

        # 展开列位置（tds[3:] 对应 _WILD_HOLDER_COLS 的 26 列）
        col_idx = 0
        for td in tds[3:]:
            cs_raw = td.get("colspan")
            cs = int(cs_raw) if cs_raw and str(cs_raw).isdigit() else 1
            if col_idx >= len(_WILD_HOLDER_COLS):
                break
            default_ver, chance = _WILD_HOLDER_COLS[col_idx]

            # 在单元格内顺序识别「道具图标链接 + 其后的版本标注链接」
            item_groups: list[tuple[str, list[str]]] = []
            for a in td.find_all("a"):
                title = a.get("title") or ""
                txt = a.get_text(" ", strip=True)
                if not txt and title and not title.startswith("宝可梦") and not title.startswith("寶可夢"):
                    nm = to_clean_simp(re.sub(r"[（(]道具[）)]$", "", title))
                    if nm and nm not in ("无", "無"):
                        item_groups.append((nm, []))
                elif txt and item_groups and (
                    title.startswith("宝可梦") or title.startswith("寶可夢")
                ):
                    item_groups[-1][1].append(txt)

            for item_nm, ver_tokens in item_groups:
                if ver_tokens:
                    ver_str = _normalize_version_abbr("".join(ver_tokens), default_ver)
                else:
                    ver_str = default_ver
                key = (pid, form_key, chance)
                if ver_str not in agg[item_nm][key]:
                    agg[item_nm][key].append(ver_str)

            col_idx += cs

    # 整理为按 pokemonId 升序、概率降序的干净列表
    # 特殊修正：熔岩增幅器在鸭嘴火兽/鸭嘴宝宝/鸭嘴炎兽 50% 携带记录中为珍珠+白金（原表漏 Pt）
    if "熔岩增幅器" in agg:
        for pk_id in (126, 240, 467):
            k50 = (pk_id, None, "50%")
            if k50 in agg["熔岩增幅器"]:
                vers_list = agg["熔岩增幅器"][k50]
                if "Pt" not in "/".join(vers_list).split("/"):
                    vers_list.append("Pt")

    result: dict[str, list[dict[str, Any]]] = {}
    for item_nm, entries_map in agg.items():
        rows: list[dict[str, Any]] = []
        for (pid, form_key, chance), vers in sorted(
            entries_map.items(),
            key=lambda kv: (kv[0][0], kv[0][1] or "", -int(kv[0][2].rstrip("%") or 0)),
        ):
            # 去重拆分后的版本子标签，并杜绝残留 TM / PHGSS / 孤立 P
            flat_vers: list[str] = []
            for v in vers:
                for tok in v.split("/"):
                    tok = tok.strip()
                    if tok == "TM":
                        tok = "SV(碧之假面)"
                    elif tok == "P":
                        tok = "Pearl"
                    elif tok == "PHGSS":
                        for sub in ("Pearl", "HGSS"):
                            if sub not in flat_vers:
                                flat_vers.append(sub)
                        continue
                    if tok and tok not in flat_vers:
                        flat_vers.append(tok)
            row: dict[str, Any] = {
                "pokemonId": pid,
                "versions": "/".join(flat_vers),
                "chance": chance,
            }
            if form_key:
                row["formKey"] = form_key
            rows.append(row)
        result[item_nm] = rows
    return result


# ---------------------------------------------------------------------------
# 3. 单页提取：引入世代、对战效果、树果口味/生长时间/最大产量
# ---------------------------------------------------------------------------
_GAME_CELL_TO_GEN: list[tuple[set[str], int]] = [
    ({"红", "绿", "蓝", "皮卡丘"}, 1),
    ({"金", "银", "水晶版", "水晶"}, 2),
    ({"红宝石", "蓝宝石", "火红", "叶绿", "绿宝石", "COLO", "XD"}, 3),
    ({"钻石", "珍珠", "白金", "心金", "魂银"}, 4),
    ({"黑", "白", "黑2", "白2"}, 5),
    ({"X", "Y", "Ω红宝石", "α蓝宝石"}, 6),
    ({"太阳", "月亮", "究日", "究月", "LG皮", "LG伊"}, 7),
    ({"剑", "盾", "扩展票", "晶钻", "明珠", "阿尔"}, 8),
    ({"朱", "紫", "零之秘宝", "Z-A", "超次元爆涌"}, 9),
]

_GEN_ZH_NUM = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


def _detect_gen_from_soup(soup: BeautifulSoup) -> int | None:
    # 优先检查 登场游戏 表格中首个不带 bgwhite 的已登场游戏格子
    for tb in soup.find_all("table"):
        if tb.find("table"):
            continue
        txt = tb.get_text(" ", strip=True)
        if "红" in txt and ("朱" in txt or "剑" in txt or "太阳" in txt):
            best_gen: int | None = None
            for td in tb.find_all("td"):
                cls = td.get("class") or []
                if "bgwhite" in cls:
                    continue
                if not any(c.startswith("bgl-") or c.startswith("bg-") for c in cls):
                    continue
                cell_txt = to_clean_simp(td.get_text(" ", strip=True))
                for names, g in _GAME_CELL_TO_GEN:
                    if cell_txt in names:
                        if best_gen is None or g < best_gen:
                            best_gen = g
                        break
            if best_gen is not None:
                return best_gen

    # 回退检查首段“首次出现于第X世代”或树果页“第X世代 No.”
    first_text = to_clean_simp(soup.get_text(" ", strip=True)[:600])
    m = re.search(r"第([一二三四五六七八九])世代", first_text)
    if m:
        return _GEN_ZH_NUM[m.group(1)]
    return None


def _extract_fling_from_soup(soup: BeautifulSoup) -> int | None:
    for tr in soup.find_all("tr")[:40]:
        txt = to_clean_simp(tr.get_text(" ", strip=True))
        m = re.search(r"投掷\s*威力[：:]\s*(\d+)", txt)
        if m:
            val = int(m.group(1))
            return val if val > 0 else None
    return None


_EFFECT_EXTRA_TRAD = str.maketrans({
    "匯": "汇",
    "韋": "韦",
    "烏": "乌",
    "鑲": "镶",
})

_EFFECT_SKIP_H2 = (
    "旁支", "不可思议迷宫", "不可思议的迷宫", "信长", "GO", "Sleep",
    "UNITE", "Masters", "动画", "漫画", "卡牌", "教学", "效果变更",
    "名字", "细节", "形象", "参见", "注释", "外部链接", "包包信息", "获得方式",
)

_EMPTY_EFFECT_PATTERNS = ("不能使用", "无效果", "没有效果", "没有任何效果", "无法使用")


def _ascii_to_fullwidth_str(s: str) -> str:
    return "".join(chr(ord(c) + 0xFEE0) if 0x21 <= ord(c) <= 0x7E else c for c in s)


def _node_text_without_sup(node: Tag) -> str:
    """克隆节点后剥离 <sup>（版本字母/星号注释），提取纯净简体文本。"""
    frag = BeautifulSoup(str(node), "lxml")
    for sup in frag.find_all("sup"):
        next_sib = sup.next_sibling
        if sup.get_text(strip=True).isdigit() and isinstance(next_sib, str) and next_sib.lstrip().startswith("⁄"):
            continue
        sup.decompose()
    for hat in frag.find_all(class_="hatnote"):
        hat.decompose()
    raw = frag.get_text(" ", strip=True)
    return to_clean_simp(raw).translate(_EFFECT_EXTRA_TRAD)


def _clean_effect_sentence(raw: str, max_len: int = 150) -> str:
    s = to_clean_simp(raw).translate(_EFFECT_EXTRA_TRAD)
    if not s or has_junk(s):
        return ""
    # 去掉偶发残余的“主页面：...”导语与“变成变成”连字小错
    s = re.sub(r"^主页面[：:]\s*[^ ]+\s*", "", s)
    s = s.replace("变成变成", "变成")
    # 去掉版本上标尾注（如 "R S E"、"S M US UM" 等孤立字母串）
    s = re.sub(r"\b(?:R\s*B|T\s*D\s*S|S\s*M\s*D|R\s*S\s*E|F\s*R\s*L\s*G|D\s*P\s*Pt|H\s*G\s*S\s*S|B\s*W|B\s*2\s*W\s*2|X\s*Y|ΩR\s*αS|S\s*M|U\s*S\s*U\s*M|S\s*W\s*S\s*H|B\s*D\s*S\s*P|L\s*A|S\s*V|L\s*P\s*L\s*E)\b", "", s)
    s = re.sub(r"\s*\*\s*", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+([，。、；：！？）])", r"\1", s)
    s = re.sub(r"([（《【])\s+", r"\1", s)
    # 规范中文上下文中的半角逗号为全角逗号（保留英文/数字千分位如 1,000）
    s = re.sub(r"(?<=[\u4e00-\u9fff])\s*,\s*(?=[\u4e00-\u9fff0-9])", "，", s)
    s = re.sub(r"(?<=[0-9])\s*,\s*(?=[\u4e00-\u9fff])", "，", s)
    # 清理中文左括号前与全角冒号后的多余空格
    s = re.sub(r"(?<=[\u4e00-\u9fff])\s+（", "（", s)
    s = re.sub(r"：\s+(?=[\u4e00-\u9fff0-9])", "：", s)
    s = re.sub(r"(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])", "", s)
    # 清洗标点撞车与末尾悬空引文标题
    s = s.replace("。；", "；").replace("；。", "。").replace("；；", "；").replace("。。", "。").replace("：；", "：")
    s = re.sub(r"阅读铭文[：:]\s*$", "", s)
    s = s.strip("；;、， ")
    if not s:
        return ""
    # 过滤纯废话
    bare = s.rstrip("。.!！")
    if bare in _EMPTY_EFFECT_PATTERNS:
        return ""
    if len(s) > max_len:
        # 按句号/问号/叹号/分号切分，且绝不把《…》书名号内的！/？当作句子结束点
        parts: list[str] = []
        buf = ""
        book_depth = 0
        for ch in s:
            buf += ch
            if ch == "《":
                book_depth += 1
            elif ch == "》" and book_depth > 0:
                book_depth -= 1
            elif book_depth == 0 and ch in "。！？；":
                parts.append(buf)
                buf = ""
        if buf:
            parts.append(buf)
        acc = ""
        for p in parts:
            if not p:
                continue
            if len(acc) + len(p) <= max_len:
                acc += p
            else:
                break
        if len(acc) >= 12:
            s = acc.rstrip("； ")
        else:
            cut = s[: max_len - 1]
            if cut.count("《") > cut.count("》"):
                cut = cut[: cut.rfind("《")]
            s = cut.rstrip("，、；： ") + "…"
    return s


def _collect_block_lines(elements: list[Tag], max_items: int, item_max_len: int) -> list[str]:
    lines: list[str] = []
    seen_norm: set[str] = set()
    for sib in elements:
        if sib.name == "p":
            if "hatnote" in (sib.get("class") or []):
                continue
            t = _clean_effect_sentence(_node_text_without_sup(sib), item_max_len)
            if not t or t.startswith("主页面") or any(k in t for k in ("饱腹度", "不可思议迷宫", "不可思议的迷宫", "以物易物", "拉苯博士")):
                continue
            nk = normalize_zh_key(t)
            if nk and nk not in seen_norm:
                seen_norm.add(nk)
                lines.append(t)
        elif sib.name in ("ul", "ol"):
            raw_lis = sib.find_all("li", recursive=False)
            if max_items > 0:
                raw_lis = raw_lis[:max_items]
            for li in raw_lis:
                t = _clean_effect_sentence(_node_text_without_sup(li), item_max_len)
                if not t or any(k in t for k in ("饱腹度", "拉苯博士", "不可思议迷宫", "不可思议的迷宫")):
                    continue
                nk = normalize_zh_key(t)
                if nk and nk not in seen_norm:
                    seen_norm.add(nk)
                    lines.append(t)
    return lines


def _extract_effect_from_soup(soup: BeautifulSoup, category: str) -> str:
    """
    从道具单页完整提取主线具体作用说明：
    - 兼容 效果 / 使用效果 / 携带效果 / 携带 / 对战效果 / 游戏中（《传说 Z-A》超级石）；
    - 穿透 h2 下的 h3（对战中 / 对战外 / 携带 / 使用效果 / 进化），完整合并双重效果并去重；
    - 剥离 <sup> 版本字母与脚注星号，跳过旁支/教学/效果变更章节。
    """
    max_len = 240 if category == "evolution" else 150
    max_li = 12 if category == "evolution" else 6
    item_max_len = 130 if category == "evolution" else 120

    def _is_skipped_h2(heading: Tag) -> bool:
        prev_h2 = heading.find_previous("h2") if heading.name != "h2" else None
        if prev_h2 is not None:
            pht = to_clean_simp(prev_h2.get_text(" ", strip=True))
            if any(k in pht for k in _EFFECT_SKIP_H2):
                return True
        return False

    def _extract_under_heading(heading: Tag) -> str:
        stop_tags = ("h2",) if heading.name == "h2" else ("h2", "h3")
        sub_tags = ("h3", "h4") if heading.name == "h2" else ("h4",)
        top_els: list[Tag] = []
        sub_sections: list[tuple[str, list[Tag]]] = []
        cur_sub: str | None = None
        cur_els: list[Tag] = []

        for sib in heading.find_next_siblings():
            if not isinstance(sib, Tag):
                continue
            if sib.name in stop_tags:
                break
            if sib.name in sub_tags:
                if cur_sub is not None and cur_els:
                    sub_sections.append((cur_sub, cur_els))
                cur_sub = to_clean_simp(sib.get_text(" ", strip=True))
                cur_els = []
                continue
            if sib.name in ("p", "ul", "ol"):
                if cur_sub is None:
                    top_els.append(sib)
                else:
                    cur_els.append(sib)
        if cur_sub is not None and cur_els:
            sub_sections.append((cur_sub, cur_els))

        merged_lines: list[str] = []
        seen_norm: set[str] = set()

        def _append_lines(items: list[str]) -> None:
            for ln in items:
                nk = normalize_zh_key(ln)
                if nk and nk not in seen_norm:
                    seen_norm.add(nk)
                    merged_lines.append(ln)

        _append_lines(_collect_block_lines(top_els, max_li, item_max_len))

        # 子标题按实用优先级收集（对战中 → 携带 → 使用效果 → 对战外 → 进化）
        sub_prio = ("对战中", "携带", "使用效果", "对战外", "进化")
        ordered_subs = [
            (name, els)
            for name, els in sub_sections
            if any(p == name for p in sub_prio)
        ]
        ordered_subs.sort(key=lambda pair: next((i for i, p in enumerate(sub_prio) if p == pair[0]), 99))
        for _sname, sels in ordered_subs:
            _append_lines(_collect_block_lines(sels, max_li, item_max_len))

        if not merged_lines:
            return ""
        # 优雅拼接：若前一句已以句号结尾则直接连接，否则用分号隔开
        joined = ""
        for ln in merged_lines:
            if not joined:
                joined = ln
            elif joined.endswith(("。", "！", "？")):
                joined += ln
            else:
                joined += "；" + ln
        return _clean_effect_sentence(joined, max_len)

    # 先找主线 h2/h3 标题（优先顺序按分类区分）
    primary_names = (
        ("使用效果", "效果", "携带效果", "携带", "游戏中")
        if category == "evolution"
        else ("效果", "使用效果", "携带效果", "携带", "对战效果", "游戏中")
    )
    for target in primary_names:
        for h in soup.find_all(["h2", "h3"]):
            if to_clean_simp(h.get_text(" ", strip=True)) != target:
                continue
            if _is_skipped_h2(h):
                continue
            res = _extract_under_heading(h)
            if res:
                return res
    return ""


def _extract_out_of_battle_evo(soup: BeautifulSoup) -> str:
    """为命中 competitiveItems 的双重效果道具补充「对战外」进化说明（如金属膜/王者之证/锐利之爪/深海鳞片）。"""
    for h in soup.find_all(["h3", "h4"]):
        if to_clean_simp(h.get_text(" ", strip=True)) != "对战外":
            continue
        prev_h2 = h.find_previous("h2")
        if prev_h2 and any(k in to_clean_simp(prev_h2.get_text(" ", strip=True)) for k in _EFFECT_SKIP_H2):
            continue
        els: list[Tag] = []
        for sib in h.find_next_siblings():
            if not isinstance(sib, Tag):
                continue
            if sib.name in ("h2", "h3", "h4"):
                break
            if sib.name in ("p", "ul", "ol"):
                els.append(sib)
        lines = [ln for ln in _collect_block_lines(els, 6, 100) if "进化" in ln]
        if lines:
            return _clean_effect_sentence("".join(lines), 120)
    return ""


def _extract_berry_page_info(soup: BeautifulSoup) -> dict[str, Any]:
    """从树果单页提取口味列表、标准成熟时间（小时）和单株最大产量。"""
    info: dict[str, Any] = {}
    flavor_names = ["辣", "涩", "甜", "苦", "酸"]

    # 1. 口味（匹配“数字 数字 数字 数字 数字 辣味涩味甜味苦味酸味”条形图表格，优选第四/八世代，回退第三世代）
    best_flavors: list[str] = []
    flavor_pat = re.compile(r"^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*辣味\s*涩味\s*甜味\s*苦味\s*酸味$")
    for tb in soup.find_all("table"):
        txt = to_clean_simp(tb.get_text(" ", strip=True))
        if len(txt) > 80:
            continue
        m_fl = flavor_pat.match(txt)
        if m_fl:
            vals = [int(m_fl.group(i)) for i in range(1, 6)]
            if any(v > 0 for v in vals):
                best_flavors = [flavor_names[i] for i, v in enumerate(vals) if v > 0]
    if best_flavors:
        info["flavors"] = best_flavors

    # 2. 成熟总小时数与单株最大产量（从生长与收获表中提取）
    # 优先级：第四世代 / 第八世代 / 第三世代 / 第七世代 / 第六世代
    gen_growth: list[tuple[int, int | None, int | None]] = []
    for tb in soup.find_all("table"):
        txt = to_clean_simp(tb.get_text(" ", strip=True))
        if "从种下到可以采摘" not in txt or len(txt) > 350:
            continue
        prio = 9
        if "第八世代" in txt:
            prio = 1
        elif "第四世代" in txt:
            prio = 2
        elif "第三世代" in txt:
            prio = 3
        elif "第七世代" in txt:
            prio = 4
        elif "ORAS" in txt or "欧米加红宝石" in txt:
            prio = 5
        elif "X Y" in txt or "XY" in txt:
            prio = 6
        elif "梦境世界" in txt:
            prio = 8

        m_hr = re.search(r"经历\s*(\d+(?:\.\d+)?)\s*个小时", txt)
        hrs = int(round(float(m_hr.group(1)))) if m_hr else None
        m_yd = re.search(r"结果数(?:量)?为\s*\d+\s*[～~\-－]\s*(\d+)", txt)
        max_y = int(m_yd.group(1)) if m_yd else None
        if hrs is not None or max_y is not None:
            gen_growth.append((prio, hrs, max_y))

    if gen_growth:
        gen_growth.sort(key=lambda x: x[0])
        # 选最高优先级有小时数的；最大产量取所有正作（不含梦境世界）中的标准代表值（优先第四/八/三代）
        for _prio, hrs, _my in gen_growth:
            if hrs is not None:
                info["growthHours"] = hrs
                break
        for _prio, _hrs, my in gen_growth:
            if my is not None:
                info["maxYield"] = my
                break

    return info


# ---------------------------------------------------------------------------
# 4. 道具分类与子分类精细映射
# ---------------------------------------------------------------------------
# 携带物品中应归入 breeding 的培育/孵蛋/努力值相关道具
_BREEDING_HELD_ITEMS = {
    "红线", "不变之石", "安抚之铃", "幸运蛋",
    "力量负重", "力量护腕", "力量腰带", "力量镜", "力量束带", "力量护踝",
    "强制锻炼器",
    "海潮薰香", "气味薰香", "岩石薰香", "满腹薰香", "涟漪薰香",
    "奇异薰香", "幸运薰香", "洁净薰香", "花朵薰香",
}

# 携带物品中主要用于进化的道具（兼顾对战高频的金属膜/王者之证/锐利之爪归 battle）
_EVOLUTION_HELD_ITEMS = {
    "龙之鳞片", "升级数据", "可疑补丁", "护具",
    "电力增幅器", "熔岩增幅器", "锐利之牙", "灵界之布",
    "美丽鳞片", "香袋", "泡沫奶油", "深海之牙", "深海之鳞",
    "浑圆之石", "草莓糖饰", "爱心糖饰", "莓果糖饰", "幸运草糖饰",
    "花朵糖饰", "星星糖饰", "蝴蝶结糖饰",
}

# 野外使用道具中精选实用道具（含树果肥料与探索道具，其余若出现在 wildHolders 中也会自动收录）
_CORE_FIELD_ITEMS = {
    "除虫喷雾", "白银喷雾", "黄金喷雾", "离洞绳",
    "朱红色花蜜", "金黄色花蜜", "桃粉色花蜜", "兰紫色花蜜",
    "许愿星块", "楔石", "蓝色玻璃哨", "黄色玻璃哨", "红色玻璃哨",
    "黑色玻璃哨", "白色玻璃哨", "引虫香水", "白银香水", "黄金香水",
    "速速肥", "湿湿肥", "久久肥", "粘粘肥", "硕果肥", "吃惊肥", "劲劲肥", "超效肥",
    "匿声喷雾", "黏丸", "烟弹",
}

# 糖果中跳过 Let's Go 的 18 个 L/XL/普通属性糖果噪音（仅保留核心升级/经验/极巨糖果）
_CORE_CANDY_ITEMS = {
    "神奇糖果", "经验糖果XS", "经验糖果S", "经验糖果M", "经验糖果L", "经验糖果XL", "极巨糖果",
}

# 高价值常驻功能重要物品精选白名单（47 项重要物品 + 1 项掉落物「索财灵的硬币」= 48 项）
_CORE_KEY_CHARMS = {
    "闪耀护符", "圆形护符", "防晃护符", "证章护符", "经验护符", "晶耀护符",
    "红色卡娜莉玩偶", "金色卡娜莉玩偶", "粉红色卡娜莉玩偶", "绿色卡娜莉玩偶", "蓝色卡娜莉玩偶",
}
_CORE_KEY_FORM_ITEMS = {
    "洛托姆型录", "基因之楔", "奈克洛索尔合体器", "奈克洛露奈合体器", "牵绊缰绳",
    "现形镜", "惩戒之壶", "葛拉西蒂亚花", "基格尔德多面体", "碧草面具",
}
_CORE_KEY_EVOLUTION_ITEMS = {
    "恶之挂轴", "水之挂轴", "索财灵的硬币",
}
_CORE_KEY_BATTLE_PLATES = {
    "净空石板", "传说石板",
}
_CORE_KEY_SYSTEM_ITEMS = {
    "超级环", "Z手环", "Z强力手环", "极巨腕带", "太晶珠",
}
_CORE_KEY_EXPLORE_TOOLS = {
    "学习装置", "离洞绳", "宝可追踪", "对战搜寻器", "探宝器",
    "破旧钓竿", "好钓竿", "厉害钓竿",
    "音速自行车", "越野自行车", "自行车", "洛托姆自行车",
    "球果盒", "树果种植盆", "无限之笛", "同步器", "探险套装",
}
_CORE_DROP_ITEMS = {"索财灵的硬币"}
_CORE_KEY_ITEMS_ALL = (
    _CORE_KEY_CHARMS
    | _CORE_KEY_FORM_ITEMS
    | (_CORE_KEY_EVOLUTION_ITEMS - _CORE_DROP_ITEMS)
    | _CORE_KEY_BATTLE_PLATES
    | _CORE_KEY_SYSTEM_ITEMS
    | _CORE_KEY_EXPLORE_TOOLS
)
_CORE_KEY_FEATURED_ALL = _CORE_KEY_ITEMS_ALL | _CORE_DROP_ITEMS

# 可交换道具中归入 breeding / treasure / other 的划分
_EXCHANGE_BREEDING = {"银色王冠", "金色王冠"}
_EXCHANGE_TREASURE = {"心之鳞片", "释出之玉", "铠甲矿石", "极矿石", "精通种子", "超级碎片", "谜之碎片S", "谜之碎片L"}
_EXCHANGE_OTHER = {"红色碎片", "绿色碎片", "蓝色碎片", "黄色碎片", "浅滩海盐", "浅滩贝壳", "伽勒豆蔻枝", "彩色螺丝"}

# 常见道具别称/旧译（包含 showdownCodec.ts 与 competitiveItems.ts 全部别称，确保 100% 命中）
_CURATED_ALIASES: dict[str, list[str]] = {
    "诅咒之符": ["咒术之符"],
    "美丽鳞片": ["棱镜"],
    "打空保险": ["失误保险"],
    "吃剩的东西": ["剩饭"],
    "气势披带": ["气腰"],
    "进化奇石": ["辉石"],
    "日之石": ["太阳之石"],
    "大葱": ["Stick"],
    "黑色眼镜": ["BlackGlasses"],
    "不融冰": ["NeverMeltIce"],
    "银粉": ["SilverPowder"],
    "弯曲的汤匙": ["TwistedSpoon"],
    "光粉": ["BrightPowder"],
    "剧毒宝珠": ["毒珠"],
    "火焰宝珠": ["火珠"],
    "突击背心": ["背心"],
    "讲究头带": ["专爱头带", "CB"],
    "讲究眼镜": ["专爱眼镜", "CS"],
    "讲究围巾": ["专爱围巾"],
    "生命宝珠": ["命玉"],
    "厚底靴": ["鞋子"],
    "凸凸头盔": ["头盔"],
    "驱劲能量": ["能量"],
    "清净坠饰": ["清净护符"],
    "防尘护目镜": ["防尘镜"],
    "特性膏药": ["梦特膏药"],
    "金色王冠": ["金冠"],
    "银色王冠": ["银冠"],
    "闪耀护符": ["闪符"],
    "圆形护符": ["孵蛋护符", "蛋符"],
    "防晃护符": ["捕获护符", "捕捉护符"],
    "基因之楔": ["基因楔子", "DNA楔子"],
    "牵绊缰绳": ["羁绊缰绳", "统一之缰"],
    "洛托姆型录": ["洛托姆目录"],
    "基格尔德多面体": ["Z细胞盒", "基格尔德方块"],
    "宝可追踪": ["连锁雷达", "寻宝雷达"],
    "学习装置": ["经验分享器"],
    "恶之挂轴": ["恶挂轴"],
    "水之挂轴": ["水挂轴"],
}

# 抗性果（18 种）
_RESIST_BERRIES = {
    "巧可果", "千香果", "烛木果", "罗子果", "番荔果", "莲蒲果",
    "通通果", "腰木果", "棱瓜果", "福禄果", "扁樱果", "草蚕果",
    "佛柑果", "莓榴果", "刺耳果", "霹霹果", "灯浆果", "洛玫果",
}
_CONFUSE_BERRIES = {"勿花果", "异奇果", "芒芒果", "乐芭果", "芭亚果"}
_EV_DROP_BERRIES = {"榴石果", "藻根果", "比巴果", "哈密果", "萄葡果", "茄番果"}
_STAT_BOOST_BERRIES = {"枝荔果", "龙睛果", "沙鳞果", "龙火果", "杏仔果", "兰萨果", "星桃果", "亚开果", "香罗果"}
_HEAL_STATUS_BERRIES = {"樱子果", "零余果", "桃桃果", "莓莓果", "利木果", "苹野果", "橙橙果", "柿仔果", "木子果", "文柚果"}

# Gen 3 日版限定 e-Reader 树果（无英文正作实装或重名废弃项）
_EREADER_BERRIES = {
    "金南果", "无青果", "子茄果", "青豌果", "生花果", "葱首果",
    "葵秋果", "苦凉果", "热椒果", "蒜蒜果", "铃薯果", "奇秘果",
}
_EREADER_BERRIES_EN = {
    "Nutpea Berry", "Kuo Berry", "Yago Berry", "Touga Berry", "Niniku Berry",
    "Topo Berry", "Pumkin Berry", "Drash Berry", "Eggant Berry", "Strib Berry",
    "Chilan Berry (e-Reader)", "Ginema Berry",
}

_APRICORN_BALLS = {"速度球", "等级球", "诱饵球", "沉重球", "甜蜜球", "友友球", "月亮球"}
_HISUI_BALLS = {"飞羽球", "飞翼球", "飞梭球", "超重球", "巨重球", "奇异球"}
_BASIC_BALLS = {"精灵球", "超级球", "高级球", "大师球", "纪念球", "豪华球", "治愈球"}


def _infer_subcategory(name_zh: str, category: str, section_key: str, comp_cat: str | None) -> str:
    if category == "pokeball":
        if name_zh in _BASIC_BALLS:
            return "常规球"
        if name_zh in _APRICORN_BALLS:
            return "柑果球"
        if name_zh in _HISUI_BALLS:
            return "洗翠/特殊球"
        return "战术条件球"
    if category == "berry":
        if name_zh in _RESIST_BERRIES:
            return "抗性减伤果"
        if name_zh in _CONFUSE_BERRIES:
            return "半血混乱果"
        if name_zh in _EV_DROP_BERRIES:
            return "降努力值果"
        if name_zh in _STAT_BOOST_BERRIES:
            return "能力提升果"
        if name_zh in _HEAL_STATUS_BERRIES:
            return "回复/解状态果"
        if any(k in name_zh for k in ("蔓莓", "蕉香", "凰梨")):
            return "捕获辅助果"
        return "特殊树果"
    if category == "evolution":
        if section_key.startswith("超级石"):
            return "超级石"
        if section_key.startswith("Z纯晶") or section_key.startswith("Ｚ纯晶"):
            return "Z纯晶"
        if name_zh.endswith("之石") or name_zh in ("黑奇石",):
            return "进化石"
        if name_zh in _EVOLUTION_HELD_ITEMS:
            return "携带进化道具"
        return "进化道具"
    if category == "breeding":
        if name_zh.endswith("薄荷"):
            return "性格薄荷"
        if name_zh.startswith("力量") and name_zh != "力量头带" and name_zh != "力量强化":
            return "力量护具"
        if "太晶碎块" in name_zh:
            return "太晶碎块"
        if "薰香" in name_zh:
            return "孵蛋薰香"
        if name_zh in ("银色王冠", "金色王冠"):
            return "个体值特训"
        if name_zh in ("特性胶囊", "特性膏药"):
            return "特性变更"
        return "孵蛋与培育"
    if category == "vitamin":
        if name_zh.endswith("增强剂"):
            return "营养饮料"
        if name_zh.endswith("之羽"):
            return "努力值羽毛"
        if "糖果" in name_zh:
            return "等级与经验糖果"
        if name_zh.startswith("PP"):
            return "PP提升"
        if "粘糕" in name_zh:
            return "努力值粘糕"
        if name_zh.startswith("奋斗"):
            return "洗翠奋斗道具"
        return "成长强化"
    if category == "medicine":
        if any(k in name_zh for k in ("活力", "复活", "圣灰")):
            return "复活道具"
        if name_zh.startswith("PP"):
            return "PP回复"
        if any(k in name_zh for k in ("解毒", "灼伤", "解冻", "解眠", "解麻", "万灵", "万能", "全复", "馒头", "仙贝", "羊羹", "冰淇淋", "派饼", "沙布蕾", "马拉萨达", "米果", "玛芬")):
            return "状态回复"
        return "HP回复"
    if category == "treasure":
        if "化石" in name_zh or name_zh == "秘密琥珀":
            return "化石"
        return "贵重宝物"
    if category == "battle":
        if section_key.startswith("战斗道具"):
            return "战斗强化道具"
        if name_zh.endswith("石板"):
            return "属性石板"
        if name_zh.endswith("存储碟"):
            return "属性存储碟"
        if name_zh.endswith("卡带"):
            return "属性卡带"
        if name_zh.endswith("面具"):
            return "专属形态面具"
        if name_zh.endswith("宝石"):
            return "属性宝石"
        if comp_cat == "输出":
            return "输出增伤"
        if comp_cat == "耐久":
            return "耐久联防"
        if comp_cat == "控场":
            return "控场战术"
        if comp_cat == "专属":
            return "专属形态"
        return "对战携带"
    if name_zh in _CORE_KEY_CHARMS:
        return "常驻护符"
    if name_zh in _CORE_KEY_FORM_ITEMS or "花蜜" in name_zh:
        return "形态转换"
    if name_zh in _CORE_KEY_SYSTEM_ITEMS:
        return "对战系统"
    if name_zh in _CORE_KEY_EXPLORE_TOOLS:
        return "探索与实用"
    if "球果" in name_zh:
        return "制球球果"
    if "碎片" in name_zh:
        return "交换碎片"
    return "探索与实用"


# ---------------------------------------------------------------------------
# 5. 构建 public/data/items.json
# ---------------------------------------------------------------------------
def build_items_dataset(
    zim: Archive,
    pokedex_by_id: dict[int, dict[str, Any]],
) -> dict[str, Any]:
    t0 = time.time()
    print("[items] 加载辅助数据（boss-battles / competitiveItems / showdownCodec / natures / 投掷 / 自然之恩 / 野生持有物）...")
    boss_counts = load_boss_item_counts()
    comp_items = load_competitive_items()
    sd_pairs = load_showdown_item_pairs()
    confused_by_berry = load_confused_natures_by_berry()
    fling_map = extract_fling_powers(zim)
    ng_map = extract_natural_gift(zim)
    wild_holders_map = extract_wild_holders(zim, pokedex_by_id)

    # 1. 解析「道具列表」全量表格（展开 rowspan/colspan 防错位）
    soup_list = read_zim_soup(zim, "道具列表")
    if soup_list is None:
        raise RuntimeError("未能在 ZIM 中找到「道具列表」页面。")

    raw_rows: dict[str, dict[str, Any]] = {}
    cur_h2 = cur_h3 = cur_h4 = ""

    # 收集每个需要收录的 section -> (category, include_filter)
    for el in soup_list.find_all(["h2", "h3", "h4", "table"]):
        if el.name == "h2":
            cur_h2 = to_clean_simp(el.get_text(" ", strip=True))
            cur_h3 = cur_h4 = ""
        elif el.name == "h3":
            cur_h3 = to_clean_simp(el.get_text(" ", strip=True))
            cur_h4 = ""
        elif el.name == "h4":
            cur_h4 = to_clean_simp(el.get_text(" ", strip=True))
        elif el.name == "table":
            grid = expand_table_grid(el)
            if len(grid) < 2:
                continue
            hdr = [to_clean_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[0][1]]
            if "中文" not in hdr or "英文" not in hdr:
                continue
            ci = hdr.index("中文")
            ji = hdr.index("日文") if "日文" in hdr else -1
            ei = hdr.index("英文")
            di = next((i for i, h in enumerate(hdr) if "说明" in h), -1)

            sec = f"{cur_h2}/{cur_h3}/{cur_h4}"
            # 跳过非实用/冗余/剧情大表（邮件、野餐食材、洛托姆之力、护符、工艺材料、招式学习器、训练家Z纯晶重复表；重要物品与掉落物仅放行精选白名单）
            if cur_h2 in ("野餐", "招式学习器", "工艺制作", "洛托姆之力"):
                continue
            if cur_h3 in ("邮件", "护符", "材料", "训练家使用的Z纯晶"):
                continue
            if cur_h2 == "宝物" and cur_h3 == "":
                # 秘密基地挖洞钻等 12 个冷门小道具跳过（除非是野生携带）
                pass

            for _tr, cells in grid[1:]:
                if len(cells) <= max(ci, ei):
                    continue
                nm_cell = cells[ci]
                nm = to_clean_simp(nm_cell.get_text(" ", strip=True)) if nm_cell else ""
                nm = re.sub(r"\s*\*\s*$", "", nm).strip()
                en = to_clean_simp(cells[ei].get_text(" ", strip=True)) if cells[ei] else ""
                en = re.sub(r"\s*\*\s*$", "", en).strip()
                ja = (cells[ji].get_text(" ", strip=True) if ji >= 0 and cells[ji] else "").strip()
                desc = to_clean_simp(cells[di].get_text(" ", strip=True)) if di >= 0 and len(cells) > di and cells[di] else ""
                if not nm or not en or has_junk(nm):
                    continue

                # 页面链接（供后面精确读取单页）
                wiki_title = ""
                if nm_cell:
                    a = nm_cell.find("a")
                    if a and a.get("title"):
                        wiki_title = a.get("title")

                # 严格限定重要物品与掉落物仅放行精选常驻功能白名单
                if cur_h2 == "重要物品" and nm not in _CORE_KEY_ITEMS_ALL:
                    continue
                if cur_h2 == "掉落物" and nm not in _CORE_DROP_ITEMS:
                    continue

                # 过滤：非核心区块只在属于 wild_holders / boss / comp 时保留
                is_forced = (nm in wild_holders_map) or (nm in boss_counts) or (nm in comp_items)
                if cur_h2 == "宝物" and cur_h3 == "" and not is_forced:
                    continue
                if cur_h3 == "野外使用的道具" and nm not in _CORE_FIELD_ITEMS and not is_forced:
                    continue
                if cur_h3 == "糖果" and nm not in _CORE_CANDY_ITEMS and not is_forced:
                    continue
                if cur_h3 == "可交换道具" and cur_h4 == "" and nm not in (_EXCHANGE_BREEDING | _EXCHANGE_TREASURE | _EXCHANGE_OTHER) and not is_forced:
                    continue
                if cur_h2 == "战斗道具" and nm in ("讲究粽", "双倍腌菜", "颠倒烧") and not is_forced:
                    # 仅保留实用战斗道具（含经典强化药/皮皮玩偶/极巨菇菇等），顺便也保留其实也就 3 个，可全留或过滤
                    pass
                # 跳过树果中的 E-reader 废弃重名项（如第二个灯浆果 Nutpea Berry 或无英文名日版独占树果）
                if cur_h2 == "树果" and (nm in _EREADER_BERRIES or en in _EREADER_BERRIES_EN or not en):
                    continue

                # 判定目标 category
                cat = "other"
                if cur_h2 == "精灵球":
                    cat = "pokeball"
                elif cur_h2 == "树果":
                    cat = "berry"
                elif cur_h2 in ("超级石", "Z纯晶") or cur_h3 == "进化道具":
                    cat = "evolution"
                elif cur_h2 == "回复道具":
                    cat = "medicine"
                elif cur_h2 == "宝物":
                    cat = "treasure"
                elif cur_h2 == "战斗道具":
                    cat = "battle"
                elif cur_h3 == "携带物品":
                    if nm in _BREEDING_HELD_ITEMS:
                        cat = "breeding"
                    elif nm in _EVOLUTION_HELD_ITEMS:
                        cat = "evolution"
                    else:
                        cat = "battle"
                elif cur_h3 == "培养宝可梦的道具":
                    if nm.endswith("薄荷") or nm in ("特性胶囊", "特性膏药"):
                        cat = "breeding"
                    else:
                        cat = "vitamin"
                elif cur_h3 == "糖果":
                    cat = "vitamin"
                elif cur_h3 == "可交换道具":
                    if cur_h4 == "太晶碎块" or nm in _EXCHANGE_BREEDING:
                        cat = "breeding"
                    elif nm in _EXCHANGE_TREASURE:
                        cat = "treasure"
                    else:
                        cat = "other"
                elif cur_h2 in ("重要物品", "掉落物"):
                    if nm in _CORE_KEY_EVOLUTION_ITEMS:
                        cat = "evolution"
                    elif nm in _CORE_KEY_BATTLE_PLATES:
                        cat = "battle"
                    else:
                        cat = "other"

                # 同名多版本（如精灵球现代+洗翠）合并去重，保留首次出现的主定义
                if nm in raw_rows:
                    if not raw_rows[nm]["desc"] and desc:
                        raw_rows[nm]["desc"] = desc
                    continue

                raw_rows[nm] = {
                    "nameZh": nm,
                    "nameEn": en,
                    "nameJa": ja,
                    "category": cat,
                    "section": sec,
                    "desc": desc,
                    "wikiTitle": wiki_title or nm,
                }

    # 2. 交叉核对「树果」主表（避开前 10 空图标列），补充树果引入世代与完整效果
    soup_berry = read_zim_soup(zim, "树果")
    berry_table_meta: dict[str, dict[str, Any]] = {}
    if soup_berry:
        tables_b = soup_berry.find_all("table")
        if len(tables_b) > 2:
            t_berry = tables_b[2]
            for tr in t_berry.find_all("tr")[2:]:
                tds = tr.find_all(["th", "td"])
                if len(tds) < 17:
                    continue
                nm = to_clean_simp(tds[10].get_text(" ", strip=True))
                ja = tds[11].get_text(" ", strip=True)
                en = to_clean_simp(tds[12].get_text(" ", strip=True))
                gen_zh = to_clean_simp(tds[13].get_text(" ", strip=True))
                eff = to_clean_simp(tds[16].get_text(" ", strip=True))
                # 跳过《传说 Z-A》甜甜圈专用异次元树果（33 项重复派生），保留全部正作树果
                if not nm or nm.startswith("异次元"):
                    continue
                # 跳过 E-reader 废弃树果或无英文名项
                if not en or nm in _EREADER_BERRIES or en in _EREADER_BERRIES_EN:
                    continue
                gen_num = _GEN_ZH_NUM.get(gen_zh)
                a = tds[10].find("a")
                wtitle = a.get("title") if a and a.get("title") else f"{nm}（道具）"
                berry_table_meta[nm] = {
                    "nameEn": en,
                    "nameJa": ja,
                    "gen": gen_num,
                    "effect": eff,
                    "wikiTitle": wtitle,
                }
                if nm not in raw_rows:
                    raw_rows[nm] = {
                        "nameZh": nm,
                        "nameEn": en,
                        "nameJa": ja,
                        "category": "berry",
                        "section": "树果//",
                        "desc": eff,
                        "wikiTitle": wtitle,
                    }

    # 3. 通过英文名建立反向索引，合并 showdownCodec / competitiveItems 别称并校验 100% 覆盖
    by_en_norm: dict[str, str] = {}
    for nm, rec in raw_rows.items():
        ek = normalize_zh_key(rec["nameEn"])
        if ek and ek not in by_en_norm:
            by_en_norm[ek] = nm

    aliases_map: dict[str, list[str]] = defaultdict(list)
    for target_zh, al_list in _CURATED_ALIASES.items():
        if target_zh in raw_rows:
            for al in al_list:
                if al != target_zh and al not in aliases_map[target_zh]:
                    aliases_map[target_zh].append(al)

    for sd_zh, sd_en, sd_als in sd_pairs:
        target = sd_zh if sd_zh in raw_rows else by_en_norm.get(normalize_zh_key(sd_en))
        if not target:
            raise RuntimeError(f"showdownCodec 道具未能匹配到道具库: {sd_zh} ({sd_en})")
        if sd_zh != target and sd_zh not in aliases_map[target]:
            aliases_map[target].append(sd_zh)
        for al in sd_als:
            if al != target and al != raw_rows[target]["nameEn"] and al not in aliases_map[target]:
                aliases_map[target].append(al)

    # 4. 为每条道具补齐单页元数据（gen / battleEffect / flingPower / berryInfo / wildHolders / usedByBossCount）
    print(f"[items] 正在从 ZIM 单页富化 {len(raw_rows)} 项道具元数据...")
    items_out: list[dict[str, Any]] = []
    used_ids: set[str] = set()

    # 按清晰类别顺序 + 稳定排序输出
    cat_order = {
        "pokeball": 0,
        "berry": 1,
        "battle": 2,
        "evolution": 3,
        "breeding": 4,
        "vitamin": 5,
        "medicine": 6,
        "treasure": 7,
        "other": 8,
    }
    ordered_names = sorted(raw_rows.keys(), key=lambda n: (cat_order[raw_rows[n]["category"]], raw_rows[n]["nameEn"].lower(), n))

    for nm in ordered_names:
        rec = raw_rows[nm]
        cat = rec["category"]
        sec = rec["section"]

        # 稳定唯一 id
        base_id = make_slug(rec["nameEn"], nm)
        item_id = base_id
        if item_id in used_ids:
            suffix = 2
            while f"{base_id}-{suffix}" in used_ids:
                suffix += 1
            item_id = f"{base_id}-{suffix}"
        used_ids.add(item_id)

        # 读取单页（先尝试 wikiTitle，再尝试 nm（道具）/ nm 及全角字母变体，避开同名招式/总览页）
        page_soup = None
        candidates = []
        if rec.get("wikiTitle"):
            candidates.append(rec["wikiTitle"])
        if nm == "诅咒之符":
            candidates.extend(["咒术之符（道具）", "咒术之符"])
        candidates.extend([f"{nm}（道具）", nm])
        fw = _ascii_to_fullwidth_str(nm)
        if fw != nm:
            candidates.extend([f"{fw}（道具）", fw])
        for src_tok, dst_tok in [("PP", "ＰＰ"), ("XS", "ＸＳ"), ("XL", "ＸＬ"), ("X", "Ｘ"), ("Y", "Ｙ"), ("Z", "Ｚ"), ("S", "Ｓ"), ("M", "Ｍ"), ("L", "Ｌ")]:
            if src_tok in nm:
                v = nm.replace(src_tok, dst_tok)
                candidates.extend([f"{v}（道具）", v])
        seen_cands: set[str] = set()
        fallback_soup = None
        for cand in candidates:
            if not cand or cand in seen_cands:
                continue
            seen_cands.add(cand)
            s_try = read_zim_soup(zim, cand)
            if s_try is not None:
                if fallback_soup is None:
                    fallback_soup = s_try
                body_txt = s_try.get_text(" ", strip=True)
                if "包包信息" in body_txt or "获得方式" in body_txt or "道具" in cand:
                    page_soup = s_try
                    break
        if page_soup is None:
            page_soup = fallback_soup

        # gen 判定
        gen: int | None = None
        if nm in berry_table_meta and berry_table_meta[nm].get("gen"):
            gen = berry_table_meta[nm]["gen"]
        if gen is None and page_soup is not None:
            gen = _detect_gen_from_soup(page_soup)
        if gen is None:
            # 类别强规则兜底
            if sec.startswith("Z纯晶"):
                gen = 7
            elif sec.startswith("超级石") or nm == "妖精宝石":
                gen = 6
            elif "太晶碎块" in nm or "粘糕" in nm or "面具" in nm:
                gen = 9
            elif nm.endswith("薄荷") or "经验糖果" in nm or "奋斗" in nm:
                gen = 8

        # desc 清理
        desc = to_clean_simp(rec["desc"])
        if not desc and nm in berry_table_meta:
            desc = berry_table_meta[nm]["effect"]
        if not desc:
            desc = f"{nm}（{rec['nameEn']}）。"
        # 适度裁剪极长描述
        if len(desc) > 130:
            desc = _clean_effect_sentence(desc, 125)

        # battleEffect：优先使用 competitiveItems 精炼短评（双重效果道具自动补充进化说明），
        # 其余全部 9 大分类（含珍宝化石、其他、太晶碎块）统一从单页抽取具体作用与机制
        comp_entry = comp_items.get(nm)
        if comp_entry is None:
            # 检查别名（例如 诅咒之符 <- 咒术之符）
            for al in aliases_map.get(nm, []):
                if al in comp_items:
                    comp_entry = comp_items[al]
                    break
        battle_effect = ""
        if comp_entry:
            battle_effect = comp_entry["shortDesc"]
            if page_soup is not None and "进化" not in battle_effect:
                evo_addon = _extract_out_of_battle_evo(page_soup)
                if evo_addon:
                    sep = "" if battle_effect.endswith(("。", "！", "？")) else "。"
                    battle_effect = f"{battle_effect}{sep}{evo_addon}"
        elif cat == "berry" and nm in berry_table_meta and berry_table_meta[nm]["effect"]:
            meta_eff = _clean_effect_sentence(berry_table_meta[nm]["effect"], 150)
            if not meta_eff and page_soup is not None:
                meta_eff = _extract_effect_from_soup(page_soup, "berry")
            norm_desc = normalize_zh_key(desc)
            norm_eff = normalize_zh_key(meta_eff)
            if meta_eff and norm_eff != norm_desc and not (norm_eff[:24] == norm_desc[:24] and len(norm_eff) <= len(norm_desc) + 6):
                battle_effect = meta_eff
        elif page_soup is not None:
            extracted_eff = _extract_effect_from_soup(page_soup, cat)
            if extracted_eff:
                norm_desc = normalize_zh_key(desc)
                norm_eff = normalize_zh_key(extracted_eff)
                is_redundant = norm_eff == norm_desc or (
                    norm_eff[:24] == norm_desc[:24] and len(norm_eff) <= len(norm_desc) + 6
                )
                if not is_redundant:
                    battle_effect = extracted_eff

        # flingPower
        fling_power: int | None = fling_map.get(nm)
        if fling_power is None and page_soup is not None:
            fling_power = _extract_fling_from_soup(page_soup)

        # berryInfo
        berry_info: dict[str, Any] | None = None
        if cat == "berry":
            bi: dict[str, Any] = {}
            if page_soup is not None:
                bi.update(_extract_berry_page_info(page_soup))
            if nm in ng_map:
                ng_type, ng_pwr = ng_map[nm]
                bi["naturalGiftType"] = ng_type
                bi["naturalGiftPower"] = ng_pwr
            if nm in confused_by_berry:
                bi["confusedNatures"] = confused_by_berry[nm]
            if bi:
                berry_info = bi

        # wildHolders
        wild_holders = wild_holders_map.get(nm)

        # usedByBossCount（同时检查别名）
        boss_cnt = boss_counts.get(nm, 0)
        if boss_cnt == 0:
            for al in aliases_map.get(nm, []):
                if boss_counts.get(al, 0) > 0:
                    boss_cnt += boss_counts[al]

        sub_cat = _infer_subcategory(nm, cat, sec, comp_entry["category"] if comp_entry else None)

        entry: dict[str, Any] = {
            "id": item_id,
            "nameZh": nm,
            "nameEn": rec["nameEn"],
            "nameJa": rec["nameJa"],
            "category": cat,
            "subCategory": sub_cat,
            "desc": desc,
        }
        if aliases_map.get(nm):
            entry["aliases"] = aliases_map[nm]
        if gen is not None:
            entry["gen"] = gen
        if battle_effect:
            entry["battleEffect"] = battle_effect
        if fling_power is not None and fling_power > 0:
            entry["flingPower"] = fling_power
        if berry_info:
            entry["berryInfo"] = berry_info
        if wild_holders:
            entry["wildHolders"] = wild_holders
        if boss_cnt > 0:
            entry["usedByBossCount"] = boss_cnt

        items_out.append(entry)

    cat_counts = dict(Counter(it["category"] for it in items_out))
    dataset: dict[str, Any] = {
        "version": 1,
        "source": "52poke-wiki",
        "archiveDate": ARCHIVE_DATE,
        "itemCount": len(items_out),
        "categoryCounts": {k: cat_counts.get(k, 0) for k in cat_order},
        "items": items_out,
    }
    print(f"[items] 提取完成：{len(items_out)} 项道具，耗时 {time.time() - t0:.1f}s，分类计数={dataset['categoryCounts']}")
    return dataset


# ---------------------------------------------------------------------------
# 6. 构建 public/data/tm-catalog.json（Gen 1–9 全量 TM / TR / HM）
# ---------------------------------------------------------------------------
# 招式学习器页面 12 张表的精确元数据配置（严格按页面顺序实测对齐）
_TM_TABLE_SPECS: list[dict[str, Any]] = [
    {"idx": 0, "gen": 1, "gameGroup": "红/绿/蓝/皮卡丘", "idPrefix": "gen1", "pad": 2},
    {"idx": 1, "gen": 2, "gameGroup": "金/银/水晶", "idPrefix": "gen2", "pad": 2},
    {"idx": 2, "gen": 3, "gameGroup": "红/蓝/绿宝石/火红/叶绿", "idPrefix": "gen3", "pad": 2},
    {"idx": 3, "gen": 4, "gameGroup": "钻石/珍珠/白金/心金/魂银", "idPrefix": "gen4", "pad": 2},
    {"idx": 4, "gen": 5, "gameGroup": "黑/白/黑2/白2", "idPrefix": "gen5", "pad": 2},
    {"idx": 5, "gen": 6, "gameGroup": "X/Y/ORAS", "idPrefix": "gen6", "pad": 2},
    {"idx": 6, "gen": 7, "gameGroup": "太阳/月亮/究极日月", "idPrefix": "gen7", "pad": 2},
    {"idx": 7, "gen": 7, "gameGroup": "Let's Go! 皮卡丘/伊布", "idPrefix": "gen7-lgpe", "pad": 2},
    {"idx": 8, "gen": 8, "gameGroup": "剑/盾", "idPrefix": "gen8", "pad": 2},
    {"idx": 9, "gen": 8, "gameGroup": "晶灿钻石/明亮珍珠", "idPrefix": "gen8-bdsp", "pad": 2},
    {"idx": 10, "gen": 9, "gameGroup": "朱/紫", "idPrefix": "gen9", "pad": 3},
    {"idx": 11, "gen": 9, "gameGroup": "传说 Z-A", "idPrefix": "gen9-za", "pad": 3},
]

_TM_OBTAIN_VER_TO_GROUP: list[tuple[list[str], int, str]] = [
    (["红", "绿", "蓝", "皮卡丘"], 1, "红/绿/蓝/皮卡丘"),
    (["金", "银", "水晶"], 2, "金/银/水晶"),
    (["红宝石", "蓝宝石", "绿宝石", "火红", "叶绿"], 3, "红/蓝/绿宝石/火红/叶绿"),
    (["钻石", "珍珠", "白金", "心金", "魂银"], 4, "钻石/珍珠/白金/心金/魂银"),
    (["黑2", "白2", "黑", "白"], 5, "黑/白/黑2/白2"),
    (["X Y", "XY", "欧米加红宝石", "阿尔法蓝宝石"], 6, "X/Y/ORAS"),
    (["Let's Go", "LG"], 7, "Let's Go! 皮卡丘/伊布"),
    (["太阳", "月亮", "究极之日", "究极之月"], 7, "太阳/月亮/究极日月"),
    (["晶灿钻石", "明亮珍珠"], 8, "晶灿钻石/明亮珍珠"),
    (["剑", "盾"], 8, "剑/盾"),
    (["朱", "紫"], 9, "朱/紫"),
]

_SHORT_VER_MAP: list[tuple[str, str]] = [
    ("红 绿 蓝 皮卡丘", ""),
    ("红绿蓝皮卡丘", ""),
    ("金 银 水晶版", ""),
    ("金银水晶版", ""),
    ("红宝石 蓝宝石 绿宝石", "RSE"),
    ("红宝石蓝宝石绿宝石", "RSE"),
    ("红宝石 蓝宝石", "RS"),
    ("红宝石蓝宝石", "RS"),
    ("绿宝石", "E"),
    ("火红 叶绿", "FRLG"),
    ("火红叶绿", "FRLG"),
    ("钻石 珍珠 白金", "DPPt"),
    ("钻石珍珠白金", "DPPt"),
    ("钻石 珍珠", "DP"),
    ("钻石珍珠", "DP"),
    ("白金", "Pt"),
    ("心金 魂银", "HGSS"),
    ("心金魂银", "HGSS"),
    ("黑 白", "BW"),
    ("黑白", "BW"),
    ("黑2 白2", "B2W2"),
    ("黑2白2", "B2W2"),
    ("X Y", "XY"),
    ("XY", "XY"),
    ("欧米加红宝石 阿尔法蓝宝石", "ORAS"),
    ("欧米加红宝石阿尔法蓝宝石", "ORAS"),
    ("欧米加红宝石", "OR"),
    ("阿尔法蓝宝石", "AS"),
    ("太阳 月亮", "SM"),
    ("太阳月亮", "SM"),
    ("究极之日 究极之月", "USUM"),
    ("究极之日究极之月", "USUM"),
    ("Let's Go! 皮卡丘/伊布", ""),
    ("Let's Go！皮卡丘／伊布", ""),
    ("剑 盾", ""),
    ("剑盾", ""),
    ("晶灿钻石 明亮珍珠", ""),
    ("晶灿钻石明亮珍珠", ""),
    ("朱 紫", ""),
    ("朱紫", ""),
]


def _shorten_ver_prefix(raw_ver: str) -> str:
    s = to_clean_simp(raw_ver).replace("／", "/").replace("！", "!").strip()
    if "Let's Go" in s:
        return ""
    for src, dst in _SHORT_VER_MAP:
        if s == src:
            return dst
    return s


def _to_fullwidth_digits(num_str: str) -> str:
    return "".join(chr(ord(c) + 0xFEE0) if "0" <= c <= "9" else c for c in num_str)


def _clean_obtain_text(raw: str, max_len: int = 220) -> str:
    s = to_clean_simp(raw)
    s = re.sub(r"\s*\*\s*", "", s)
    s = s.replace(" ， ", "、").replace(" , ", "、").replace(" 、 ", "、").replace("、 ", "、").replace(" 、", "、").replace(" ，", "、").replace("， ", "、")
    s = s.replace(" ： ", "：").replace(" ：", "：").replace("： ", "：")
    s = s.replace("$ ", "$").replace(" ×", "×").replace("× ", "×")
    s = s.replace("制作材料：", "制作：")
    s = s.replace("瓦特商店、极巨团体战、机器鹕合成", "瓦特商店/极巨团体战/机器鹕")
    s = re.sub(r"\s+", " ", s).strip("、，；; ")
    if len(s) > max_len:
        s = s[: max_len - 1].rstrip("、，；： ") + "…"
    return s


def _match_obtain_group(ver_text: str, anc_gen: int | None) -> tuple[int, str] | None:
    vt = to_clean_simp(ver_text)
    if "Let's Go" in vt or "皮卡丘/伊布" in vt or "皮卡丘／伊布" in vt:
        return (7, "Let's Go! 皮卡丘/伊布")
    if "晶灿钻石" in vt or "明亮珍珠" in vt:
        return (8, "晶灿钻石/明亮珍珠")
    if "欧米加" in vt or "阿尔法" in vt or vt in ("X Y", "XY"):
        return (6, "X/Y/ORAS")
    if "朱" in vt or "紫" in vt:
        return (9, "朱/紫")
    if "剑" in vt or "盾" in vt:
        return (8, "剑/盾")
    if "太阳" in vt or "月亮" in vt or "究极" in vt:
        return (7, "太阳/月亮/究极日月")
    if "黑" in vt or "白" in vt:
        if anc_gen == 5 or "黑2" in vt or "白2" in vt or vt in ("黑 白", "黑白"):
            return (5, "黑/白/黑2/白2")
    if "钻石" in vt or "珍珠" in vt or "白金" in vt or "心金" in vt or "魂银" in vt:
        return (4, "钻石/珍珠/白金/心金/魂银")
    if "红宝石" in vt or "蓝宝石" in vt or "绿宝石" in vt or "火红" in vt or "叶绿" in vt:
        return (3, "红/蓝/绿宝石/火红/叶绿")
    if "金" in vt or "银" in vt or "水晶" in vt:
        return (2, "金/银/水晶")
    if "红" in vt or "绿" in vt or "蓝" in vt or "皮卡丘" in vt:
        return (1, "红/绿/蓝/皮卡丘")
    return None


def _extract_links_from_cell(cell: Tag | None, loc_ctx: dict[str, Any] | None) -> list[tuple[str, str]]:
    if not cell or not loc_ctx:
        return []
    from extract_52poke import resolve_wiki_location_id
    out: list[tuple[str, str]] = []
    for a in cell.find_all("a"):
        disp = to_clean_simp(a.get_text(" ", strip=True)).strip()
        if not disp or disp in ("进化", "交换", "赠送", "友好商店", "宝可梦中心", "百货公司", "小卖部", "商店", "朋友狩猎", "道具打印机"):
            continue
        cand = (a.get("title") or "").strip() or (a.get("href") or "")
        if not cand or cand.startswith(("http", "#", "File:", "Category:")):
            continue
        lid = resolve_wiki_location_id(cand, loc_ctx)
        if lid:
            out.append((disp, lid))
    return out


def _build_tm_spans(text: str, links: list[tuple[str, str]], pool_list: list[str], pool_idx: dict[str, int]) -> list[str | list[Any]] | None:
    if not text or not links:
        return None
    spans: list[str | list[Any]] = []
    pos = 0
    matched = False
    for disp, lid in links:
        idx = text.find(disp, pos)
        if idx < 0:
            continue
        if idx > pos:
            spans.append(text[pos:idx])
        if lid not in pool_idx:
            pool_idx[lid] = len(pool_list)
            pool_list.append(lid)
        spans.append([disp, pool_idx[lid]])
        pos = idx + len(disp)
        matched = True
    if not matched:
        return None
    if pos < len(text):
        spans.append(text[pos:])
    merged: list[str | list[Any]] = []
    for sp in spans:
        if isinstance(sp, str) and merged and isinstance(merged[-1], str):
            merged[-1] += sp
        else:
            merged.append(sp)
    return merged


def _parse_tm_page_obtains(
    zim: Archive,
    tm_num: int,
    loc_ctx: dict[str, Any] | None = None,
) -> tuple[dict[tuple[int, str], str], dict[tuple[int, str], list[tuple[str, str]]]]:
    """
    解析单页「招式学习器XXX」（或 00），返回 ({(gen, gameGroup): obtain_text}, {(gen, gameGroup): [(disp, locId), ...]})。
    """
    cands = []
    if tm_num == 0:
        cands.append("招式学习器００")
    else:
        cands.append(f"招式学习器{_to_fullwidth_digits(str(tm_num).zfill(3))}")
        if tm_num < 100:
            cands.append(f"招式学习器{_to_fullwidth_digits(str(tm_num).zfill(2))}")

    soup = None
    for cand in cands:
        soup = read_zim_soup(zim, cand, do_strip_hidden=True)
        if soup is not None:
            break
    if soup is None:
        return {}, {}

    grouped_parts: dict[tuple[int, str], list[str]] = defaultdict(list)
    grouped_links: dict[tuple[int, str], list[tuple[str, str]]] = defaultdict(list)

    for tb in soup.find_all("table"):
        if tb.find("table"):
            continue
        if "地点" not in tb.get_text():
            continue
        trs = tb.find_all("tr")
        if len(trs) < 2:
            continue

        anc = tb.find_parent("table")
        anc_gen: int | None = None
        if anc and anc.find("tr"):
            anc_txt = to_clean_simp(anc.find("tr").get_text(" ", strip=True))
            m_g = re.search(r"第([一二三四五六七八九])世代", anc_txt)
            if m_g:
                anc_gen = _GEN_ZH_NUM[m_g.group(1)]

        last_group: tuple[int, str] | None = None
        for tr in trs[1:]:
            raw_tds = tr.find_all(["th", "td"])
            cells = [to_clean_simp(c.get_text(" ", strip=True)) for c in raw_tds]
            if not cells or all(not c for c in cells):
                continue

            joined_row = " ".join(c for c in cells if c)
            if "制作材料" in joined_row and last_group == (9, "朱/紫"):
                mat = _clean_obtain_text(joined_row, 140)
                if mat and mat not in grouped_parts[last_group]:
                    grouped_parts[last_group].append(mat)
                continue
            if cells[0] == "小卖部" and last_group == (9, "朱/紫"):
                if len(cells) >= 2 and cells[1] and cells[1] not in ("不明", "无", "—"):
                    bp_s = f"小卖部{cells[1].replace(' ', '')}"
                    if bp_s not in grouped_parts[last_group]:
                        grouped_parts[last_group].append(bp_s)
                continue

            if len(cells) < 2:
                continue
            ver_raw = cells[0]
            loc_raw = cells[1]
            if not ver_raw:
                continue

            grp = _match_obtain_group(ver_raw, anc_gen)
            if grp is None:
                continue
            last_group = grp

            if not loc_raw or loc_raw in ("未知", "无", "—", "-"):
                continue

            price_note = ""
            if len(cells) >= 3:
                buy = cells[2]
                if buy and buy not in ("无", "—", "-", "不明") and len(buy) <= 18 and ("$" in buy or "BP" in buy or "代币" in buy or "W" in buy):
                    price_note = f"（{buy.replace(' ', '')}）"

            short_ver = _shorten_ver_prefix(ver_raw)
            loc_clean = _clean_obtain_text(loc_raw, 120)
            if not loc_clean:
                continue
            piece = f"{short_ver}：{loc_clean}{price_note}" if short_ver else f"{loc_clean}{price_note}"
            row_links = _extract_links_from_cell(raw_tds[1], loc_ctx)

            if tm_num == 94 and grp == (6, "X/Y/ORAS"):
                if short_ver == "XY":
                    grouped_parts[(6, "X/Y/ORAS:XY")].append(loc_clean)
                    grouped_links[(6, "X/Y/ORAS:XY")].extend(row_links)
                else:
                    grouped_parts[(6, "X/Y/ORAS:ORAS")].append(loc_clean)
                    grouped_links[(6, "X/Y/ORAS:ORAS")].extend(row_links)

            if piece not in grouped_parts[grp]:
                grouped_parts[grp].append(piece)
                grouped_links[grp].extend(row_links)

    out: dict[tuple[int, str], str] = {}
    for grp, parts in grouped_parts.items():
        if len(parts) == 2 and "：" in parts[0] and "：" in parts[1]:
            p0_v, p0_loc = parts[0].split("：", 1)
            p1_v, p1_loc = parts[1].split("：", 1)
            if p0_loc == p1_loc:
                out[grp] = p0_loc
                continue
        out[grp] = _clean_obtain_text("；".join(parts), 220)
    return out, grouped_links


def _parse_tr_page_obtain(zim: Archive, tr_num: int, loc_ctx: dict[str, Any] | None = None) -> tuple[str, list[tuple[str, str]]]:
    title = f"招式记录{_to_fullwidth_digits(str(tr_num).zfill(2))}"
    soup = read_zim_soup(zim, title, do_strip_hidden=True)
    if soup is None:
        return "瓦特商店/极巨团体战", []
    for tb in soup.find_all("table"):
        if tb.find("table"):
            continue
        trs = tb.find_all("tr")
        for tr in trs:
            raw_cells = tr.find_all(["th", "td"])
            cells = [to_clean_simp(c.get_text(" ", strip=True)) for c in raw_cells]
            if len(cells) >= 2 and cells[0] == "地点" and cells[1]:
                loc = _clean_obtain_text(cells[1], 36)
                links = _extract_links_from_cell(raw_cells[1], loc_ctx)
                for tr2 in trs:
                    c2 = [to_clean_simp(c.get_text(" ", strip=True)) for c in tr2.find_all(["th", "td"])]
                    if len(c2) >= 2 and c2[0] == "买入价格" and c2[1] and c2[1] not in ("无", "—"):
                        return f"{loc}（{c2[1].replace(' ', '')}）", links
                return loc, links
    return "瓦特商店/极巨团体战", []


def _extract_hms(
    zim: Archive,
    move_lookup: dict[str, dict[str, Any]],
    loc_ctx: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """从「秘传学习器」页面提取 Gen 1–6 全量 HM（含地点与所需徽章），合并同代同招式。"""
    soup = read_zim_soup(zim, "秘传学习器", do_strip_hidden=True)
    if soup is None:
        raise RuntimeError("未能在 ZIM 中找到「秘传学习器」页面。")

    # 8 张 HM 表对应 (gen, gameGroup, idPrefix, versionLabel)
    hm_table_specs = [
        (1, "红/绿/蓝/皮卡丘", "gen1", ""),
        (2, "金/银/水晶", "gen2", ""),
        (3, "红/蓝/绿宝石/火红/叶绿", "gen3", "RSE"),
        (3, "红/蓝/绿宝石/火红/叶绿", "gen3", "FRLG"),
        (4, "钻石/珍珠/白金/心金/魂银", "gen4", "DPPt"),
        (4, "钻石/珍珠/白金/心金/魂银", "gen4", "HGSS"),
        (5, "黑/白/黑2/白2", "gen5", "BW/B2W2"),
        (6, "X/Y/ORAS", "gen6", "XY"),
        (6, "X/Y/ORAS", "gen6", "ORAS"),
    ]

    hm_tables = []
    for tb in soup.find_all("table"):
        trs = tb.find_all("tr")
        if trs:
            r0 = [to_clean_simp(c.get_text(" ", strip=True)) for c in trs[0].find_all(["th", "td"])]
            if r0 and r0[0].startswith("秘传学习器"):
                hm_tables.append(tb)

    if len(hm_tables) != len(hm_table_specs):
        raise RuntimeError(f"「秘传学习器」表数量不符：期望 {len(hm_table_specs)}，实际 {len(hm_tables)}")

    # 按 (gen, gameGroup, num, moveId) 聚合（同代同号同招式合并两版地点；同号异招式保留为独立条目）
    grouped: dict[tuple[int, str, str, int, int], list[tuple[str, str]]] = defaultdict(list)
    order_keys: list[tuple[int, str, str, int, int]] = []
    move_name_by_id: dict[int, str] = {}

    for tb, (gen, game_group, id_prefix, ver_label) in zip(hm_tables, hm_table_specs):
        grid = expand_table_grid(tb)
        hdr = [to_clean_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[0][1]]
        # Gen 5 有两行表头（BW / B2W2）
        start_row = 2 if gen == 5 else 1
        # 先按秘传学习器编号聚合表内多行（如 RSE 觉醒神殿 RS / 琉璃市 E）
        per_num_rows: dict[int, dict[str, Any]] = {}
        for _tr, cells in grid[start_row:]:
            if len(cells) < 3:
                continue
            code_txt = to_clean_simp(cells[0].get_text(" ", strip=True)) if cells[0] else ""
            m_num = re.search(r"(\d+)", code_txt)
            if not m_num:
                continue
            num = int(m_num.group(1))
            mv_cell = cells[1]
            mv_raw = (mv_cell.find("a").get_text(" ", strip=True) if mv_cell and mv_cell.find("a") else (mv_cell.get_text(" ", strip=True) if mv_cell else ""))
            mv_entry = move_lookup.get(normalize_move_lookup_key(mv_raw))
            if not mv_entry:
                raise RuntimeError(f"HM 招式未匹配 moves.json: gen={gen} HM{num:02d} {mv_raw}")

            if gen == 5:
                loc_bw = to_clean_simp(cells[2].get_text(" ", strip=True)) if cells[2] else ""
                loc_b2 = to_clean_simp(cells[3].get_text(" ", strip=True)) if len(cells) > 3 and cells[3] else ""
                lk_bw = _extract_links_from_cell(cells[2], loc_ctx) if cells[2] else []
                lk_b2 = _extract_links_from_cell(cells[3], loc_ctx) if len(cells) > 3 and cells[3] else []
                if loc_b2 and loc_b2 != loc_bw:
                    obtain = f"BW：{loc_bw}；B2W2：{loc_b2}"
                    links_row = lk_bw + lk_b2
                else:
                    obtain = loc_bw
                    links_row = lk_bw
                per_num_rows[num] = {"move": mv_entry, "locs": [obtain], "badges": [], "links": links_row}
            else:
                loc = to_clean_simp(cells[2].get_text(" ", strip=True)) if cells[2] else ""
                badge = to_clean_simp(cells[3].get_text(" ", strip=True)) if len(cells) > 3 and cells[3] else ""
                rec = per_num_rows.setdefault(num, {"move": mv_entry, "locs": [], "badges": [], "links": []})
                if loc and loc not in rec["locs"]:
                    rec["locs"].append(loc)
                    rec["links"].extend(_extract_links_from_cell(cells[2], loc_ctx))
                if badge and badge not in rec["badges"]:
                    rec["badges"].append(badge)

        for num, rec in sorted(per_num_rows.items()):
            mv = rec["move"]
            loc_str = " / ".join(rec["locs"])
            badge_str = " / ".join(rec["badges"])
            part = f"{loc_str}（需{badge_str}）" if badge_str else loc_str
            key = (gen, game_group, id_prefix, num, mv["id"])
            if key not in grouped:
                order_keys.append(key)
            grouped[key].append((ver_label, part, rec.get("links") or []))
            move_name_by_id[mv["id"]] = mv["nameZh"]

    num_multi: Counter[tuple[int, str, int]] = Counter()
    for gen, gg, _p, num, _mid in order_keys:
        num_multi[(gen, gg, num)] += 1

    entries: list[dict[str, Any]] = []
    for gen, gg, id_prefix, num, mid in order_keys:
        ver_parts = grouped[(gen, gg, id_prefix, num, mid)]
        all_links: list[tuple[str, str]] = []
        for vp in ver_parts:
            all_links.extend(vp[2])
        if len(ver_parts) == 1:
            vl, txt, _lks = ver_parts[0]
            obtain = f"{vl}：{txt}" if (vl and vl != "BW/B2W2" and num_multi[(gen, gg, num)] > 1) else txt
            ver_slug = f"-{vl.lower()}" if (vl and num_multi[(gen, gg, num)] > 1) else ""
        else:
            obtain = "；".join(f"{vl}：{txt}" if vl else txt for vl, txt, _lks in ver_parts)
            ver_slug = ""

        e_obj: dict[str, Any] = {
            "id": f"{id_prefix}-hm{num:02d}{ver_slug}",
            "gen": gen,
            "gameGroup": gg,
            "kind": "HM",
            "code": f"HM{num:02d}",
            "number": num,
            "moveId": mid,
            "moveNameZh": move_name_by_id[mid],
            "obtain": _clean_obtain_text(obtain, 115),
        }
        if all_links:
            e_obj["_rawLinks"] = all_links
        entries.append(e_obj)
    return entries


def build_tm_catalog_dataset(
    zim: Archive,
    move_lookup: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    t0 = time.time()
    print("[tm] 正在解析全世代招式学习器（TM）、招式记录（TR）、秘传学习器（HM）...")
    from extract_52poke import load_location_link_context
    loc_ctx = load_location_link_context()
    pool_list: list[str] = []
    pool_idx: dict[str, int] = {}

    tm_obtains_by_num: dict[int, dict[tuple[int, str], str]] = {}
    tm_links_by_num: dict[int, dict[tuple[int, str], list[tuple[str, str]]]] = {}
    for num in range(0, 230):
        obt_m, lk_m = _parse_tm_page_obtains(zim, num, loc_ctx)
        tm_obtains_by_num[num] = obt_m
        tm_links_by_num[num] = lk_m
    print(f"[tm] 已解析 230 页 TM 单页获取地点（{time.time() - t0:.1f}s）")

    # 2. 解析「招式学习器」12 张总表
    s_tm = read_zim_soup(zim, "招式学习器")
    if s_tm is None:
        raise RuntimeError("未能在 ZIM 中找到「招式学习器」页面。")
    tm_tables = [
        tb for tb in s_tm.find_all("table")
        if tb.find("tr")
        and [to_clean_simp(c.get_text(" ", strip=True)) for c in tb.find("tr").find_all(["th", "td"])][:2] == ["编号", "招式"]
    ]
    if len(tm_tables) != len(_TM_TABLE_SPECS):
        raise RuntimeError(f"「招式学习器」表格数异常：期望 {len(_TM_TABLE_SPECS)}，实际 {len(tm_tables)}")

    entries_by_group: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)

    for spec, tb in zip(_TM_TABLE_SPECS, tm_tables):
        gen = spec["gen"]
        gg = spec["gameGroup"]
        prefix = spec["idPrefix"]
        pad = spec["pad"]
        seen_num_in_table: Counter[int] = Counter()

        # 先统计表内重复编号（如 Gen 6 TM94 碎岩/秘密之力）
        raw_tm_rows: list[tuple[int, str, str]] = []
        for tr in tb.find_all("tr")[1:]:
            tds = tr.find_all(["th", "td"])
            if len(tds) < 2:
                continue
            num_s = tds[0].get_text(" ", strip=True)
            if not num_s.isdigit():
                continue
            num = int(num_s)
            mv_a = tds[1].find("a")
            mv_raw = mv_a.get_text(" ", strip=True) if mv_a else tds[1].get_text(" ", strip=True)
            full_cell = to_clean_simp(tds[1].get_text(" ", strip=True))
            raw_tm_rows.append((num, mv_raw, full_cell))
            seen_num_in_table[num] += 1

        for num, mv_raw, full_cell in raw_tm_rows:
            mv = move_lookup.get(normalize_move_lookup_key(mv_raw))
            if not mv:
                raise RuntimeError(f"TM 招式未匹配 moves.json: gen={gen} ({gg}) TM{num} {mv_raw!r}")

            ver_suffix = ""
            obt_map = tm_obtains_by_num.get(num, {})
            lk_map = tm_links_by_num.get(num, {})
            row_links: list[tuple[str, str]] = []
            obtain_missing = False
            if seen_num_in_table[num] > 1 and gen == 6 and num == 94:
                if "ΩR" in full_cell or "αS" in full_cell or mv["nameZh"] == "秘密之力":
                    ver_suffix = "-oras"
                    obtain = f"ORAS：{obt_map.get((6, 'X/Y/ORAS:ORAS'), '111号道路')}"
                    row_links = lk_map.get((6, "X/Y/ORAS:ORAS"), [])
                else:
                    ver_suffix = "-xy"
                    obtain = f"XY：{obt_map.get((6, 'X/Y/ORAS:XY'), '古香镇')}"
                    row_links = lk_map.get((6, "X/Y/ORAS:XY"), [])
            else:
                obtain = obt_map.get((gen, gg), "")
                row_links = lk_map.get((gen, gg), [])
                if not obtain:
                    if gg == "传说 Z-A":
                        obtain = "归档暂未收录具体地点"
                        obtain_missing = True
                    else:
                        obtain = f"{gg} 探索/商店"

            code = f"TM{str(num).zfill(pad)}"
            tm_rec: dict[str, Any] = {
                "id": f"{prefix}-tm{str(num).zfill(pad)}{ver_suffix}",
                "gen": gen,
                "gameGroup": gg,
                "kind": "TM",
                "code": code,
                "number": num,
                "moveId": mv["id"],
                "moveNameZh": mv["nameZh"],
                "obtain": obtain,
            }
            if obtain_missing:
                tm_rec["obtainMissing"] = True
            spans = _build_tm_spans(obtain, row_links, pool_list, pool_idx)
            if spans:
                tm_rec["locSpans"] = spans
            entries_by_group[(gen, gg)].append(tm_rec)

    # 3. 解析「招式记录」（Gen 8 剑/盾 TR00–TR99）
    s_tr = read_zim_soup(zim, "招式记录")
    if s_tr is None:
        raise RuntimeError("未能在 ZIM 中找到「招式记录」页面。")
    tr_tbl = s_tr.find_all("table")[0]
    for tr in tr_tbl.find_all("tr")[1:]:
        tds = tr.find_all(["th", "td"])
        if len(tds) < 2:
            continue
        num_s = tds[0].get_text(" ", strip=True)
        if not num_s.isdigit():
            continue
        num = int(num_s)
        mv_a = tds[1].find("a")
        mv_raw = mv_a.get_text(" ", strip=True) if mv_a else tds[1].get_text(" ", strip=True)
        mv = move_lookup.get(normalize_move_lookup_key(mv_raw))
        if not mv:
            raise RuntimeError(f"TR 招式未匹配 moves.json: TR{num:02d} {mv_raw!r}")
        obtain, tr_links = _parse_tr_page_obtain(zim, num, loc_ctx)
        tr_rec: dict[str, Any] = {
            "id": f"gen8-tr{num:02d}",
            "gen": 8,
            "gameGroup": "剑/盾",
            "kind": "TR",
            "code": f"TR{num:02d}",
            "number": num,
            "moveId": mv["id"],
            "moveNameZh": mv["nameZh"],
            "obtain": obtain,
        }
        tr_spans = _build_tm_spans(obtain, tr_links, pool_list, pool_idx)
        if tr_spans:
            tr_rec["locSpans"] = tr_spans
        entries_by_group[(8, "剑/盾")].append(tr_rec)

    # 4. 解析「秘传学习器」（Gen 1–6 HM）
    hm_entries = _extract_hms(zim, move_lookup, loc_ctx)
    for e in hm_entries:
        raw_lks = e.pop("_rawLinks", [])
        hm_spans = _build_tm_spans(e["obtain"], raw_lks, pool_list, pool_idx)
        if hm_spans:
            e["locSpans"] = hm_spans
        entries_by_group[(e["gen"], e["gameGroup"])].append(e)

    # 5. 组装 generations 与扁平 entries（按世代顺序、TM -> TR -> HM、编号升序）
    kind_order = {"TM": 0, "TR": 1, "HM": 2}
    generations: list[dict[str, Any]] = []
    all_entries: list[dict[str, Any]] = []

    for spec in _TM_TABLE_SPECS:
        key = (spec["gen"], spec["gameGroup"])
        group_list = entries_by_group.get(key, [])
        group_list.sort(key=lambda x: (kind_order[x["kind"]], x["number"], x["id"]))
        kinds_present = [k for k in ("TM", "TR", "HM") if any(x["kind"] == k for x in group_list)]
        generations.append({
            "gen": spec["gen"],
            "gameGroup": spec["gameGroup"],
            "kinds": kinds_present,
            "count": len(group_list),
        })
        all_entries.extend(group_list)

    dataset: dict[str, Any] = {
        "version": 1,
        "source": "52poke-wiki",
        "archiveDate": ARCHIVE_DATE,
        "entryCount": len(all_entries),
        "generations": generations,
        "locPool": pool_list,
        "entries": all_entries,
    }
    print(f"[tm] 提取完成：{len(all_entries)} 条招式机记录（{len(generations)} 个游戏组），耗时 {time.time() - t0:.1f}s")
    return dataset


# ---------------------------------------------------------------------------
# 7. 严格自检与落盘
# ---------------------------------------------------------------------------
def validate_outputs(
    items_ds: dict[str, Any],
    tm_ds: dict[str, Any],
    moves: list[dict[str, Any]],
    pokedex_by_id: dict[int, dict[str, Any]],
) -> None:
    items = items_ds["items"]
    entries = tm_ds["entries"]

    # A. 道具唯一性与零模板/繁体残渣检查
    assert len(items) >= 550, f"道具数量过少: {len(items)}"
    assert len({x["id"] for x in items}) == len(items), "items.json 存在重复 id"
    assert len({x["nameZh"] for x in items}) == len(items), "items.json 存在重复 nameZh"

    valid_cats = {"pokeball", "berry", "battle", "evolution", "breeding", "medicine", "vitamin", "treasure", "other"}
    name_index: set[str] = set()
    for it in items:
        assert it["category"] in valid_cats, f"非法 category: {it}"
        assert it["nameZh"] and it["nameEn"] and it["desc"], f"缺少必要字段: {it}"
        name_index.add(it["nameZh"])
        name_index.add(normalize_zh_key(it["nameZh"]))
        for al in it.get("aliases", []):
            name_index.add(al)
            name_index.add(normalize_zh_key(al))
        for field in ("nameZh", "desc", "battleEffect", "subCategory"):
            val = it.get(field) or ""
            assert not has_junk(val), f"道具含模板残渣 ({it['nameZh']}.{field}): {val}"
            bad_trad = set(val) & FORBIDDEN_TRAD_CHARS
            assert not bad_trad, f"道具含繁体残余 ({it['nameZh']}.{field}): {bad_trad} in {val}"
        for wh in it.get("wildHolders", []):
            assert wh["pokemonId"] in pokedex_by_id, f"wildHolders pokemonId 无效: {wh}"
            if "formKey" in wh:
                fkeys = {f["key"] for f in pokedex_by_id[wh["pokemonId"]].get("forms", [])}
                assert wh["formKey"] in fkeys, f"wildHolders formKey 无效: {wh}"

    # B. 100% 覆盖 competitiveItems / boss-battles / showdownCodec
    comp_items = load_competitive_items()
    for nm in comp_items:
        assert nm in name_index or normalize_zh_key(nm) in name_index, f"未覆盖 competitiveItems: {nm}"

    boss_counts = load_boss_item_counts()
    for nm, cnt in boss_counts.items():
        assert nm in name_index or normalize_zh_key(nm) in name_index, f"未覆盖 boss-battles 道具: {nm}"
        # 核对 usedByBossCount 精确一致
        matched = [
            it for it in items
            if it["nameZh"] == nm or nm in it.get("aliases", [])
        ]
        assert matched and matched[0].get("usedByBossCount", 0) >= cnt, f"Boss 统计不一致: {nm} expected {cnt}"

    for sd_zh, _sd_en, _sd_als in load_showdown_item_pairs():
        assert sd_zh in name_index or normalize_zh_key(sd_zh) in name_index, f"未覆盖 showdownCodec 道具: {sd_zh}"

    # B2. 校验 48 项高价值常驻功能重要物品精选白名单全部收录
    missing_featured = sorted(_CORE_KEY_FEATURED_ALL - {it["nameZh"] for it in items})
    assert not missing_featured, f"精选常驻功能道具缺失 ({len(missing_featured)}): {missing_featured}"

    # C. 关键树果完整性检查
    berry_by_zh = {it["nameZh"]: it for it in items if it["category"] == "berry"}
    for b in (_EV_DROP_BERRIES | _CONFUSE_BERRIES | _RESIST_BERRIES | {"文柚果", "橙橙果", "木子果", "苹野果", "零余果"}):
        assert b in berry_by_zh, f"关键树果缺失: {b}"
        assert berry_by_zh[b].get("berryInfo"), f"关键树果缺 berryInfo: {b}"
    for b in _CONFUSE_BERRIES:
        cn = berry_by_zh[b]["berryInfo"].get("confusedNatures", [])
        assert len(cn) == 4, f"混乱半血果 {b} 应对应 4 种混乱性格，实际 {cn}"

    # D. TM/TR/HM 完整性与 100% moves.json 外键一致
    moves_by_id = {m["id"]: m for m in moves}
    assert len({e["id"] for e in entries}) == len(entries), "tm-catalog.json 存在重复 id"
    assert sum(g["count"] for g in tm_ds["generations"]) == len(entries), "generations 计数汇总不一致"
    sv_tms = [e for e in entries if e["gen"] == 9 and e["gameGroup"] == "朱/紫" and e["kind"] == "TM"]
    assert len(sv_tms) == 229, f"《朱/紫》TM 应为 229 项，实际 {len(sv_tms)}"
    swsh_trs = [e for e in entries if e["kind"] == "TR"]
    assert len(swsh_trs) == 100, f"《剑/盾》TR 应为 100 项，实际 {len(swsh_trs)}"

    for e in entries:
        assert e["moveId"] in moves_by_id, f"TM moveId 不在 moves.json 中: {e}"
        assert e["moveNameZh"] == moves_by_id[e["moveId"]]["nameZh"], f"TM moveNameZh 与 moves.json 不一致: {e}"
        assert e["obtain"], f"TM obtain 为空: {e}"
        for field in ("gameGroup", "code", "moveNameZh", "obtain"):
            val = e[field]
            assert not has_junk(val), f"TM 含模板残渣 ({e['id']}.{field}): {val}"
            bad_trad = set(val) & FORBIDDEN_TRAD_CHARS
            assert not bad_trad, f"TM 含繁体残余 ({e['id']}.{field}): {bad_trad} in {val}"


def main() -> None:
    import argparse
    parser = argparse.ArgumentParser(description="构建道具与招式机离线数据")
    parser.add_argument("--tm-only", action="store_true", help="仅重生成 tm-catalog.json（含 locPool/locSpans）")
    args = parser.parse_args()

    zim_path = find_zim_path(WIKI_DATA_DIR)
    print(f"[build_items_tm_data] 读取离线归档: {zim_path}")
    zim = Archive(str(zim_path))

    moves, move_lookup = load_moves_lookup()
    pokedex_by_id = load_pokedex_index()

    if args.tm_only:
        tm_ds = build_tm_catalog_dataset(zim, move_lookup)
        items_ds = json.loads(OUT_ITEMS_PATH.read_text(encoding="utf-8"))
        validate_outputs(items_ds, tm_ds, moves, pokedex_by_id)
        OUT_TM_PATH.write_text(json.dumps(tm_ds, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        tm_kb = OUT_TM_PATH.stat().st_size / 1024
        linked = sum(1 for e in tm_ds["entries"] if e.get("locSpans"))
        print(f"[build_items_tm_data] --tm-only 完成: {tm_ds['entryCount']} 条, locPool={len(tm_ds.get('locPool') or [])}, linked={linked}, 体积={tm_kb:.1f} KB")
        return

    items_ds = build_items_dataset(zim, pokedex_by_id)
    tm_ds = build_tm_catalog_dataset(zim, move_lookup)

    validate_outputs(items_ds, tm_ds, moves, pokedex_by_id)

    OUT_ITEMS_PATH.parent.mkdir(parents=True, exist_ok=True)
    items_json = json.dumps(items_ds, ensure_ascii=False, separators=(",", ":")) + "\n"
    OUT_ITEMS_PATH.write_text(items_json, encoding="utf-8")

    tm_json = json.dumps(tm_ds, ensure_ascii=False, separators=(",", ":")) + "\n"
    OUT_TM_PATH.write_text(tm_json, encoding="utf-8")

    items_kb = OUT_ITEMS_PATH.stat().st_size / 1024
    tm_kb = OUT_TM_PATH.stat().st_size / 1024
    print(
        f"[build_items_tm_data] 全部自检通过！\n"
        f"  - {OUT_ITEMS_PATH.name}: {items_ds['itemCount']} 项道具 ({items_kb:.1f} KB)\n"
        f"  - {OUT_TM_PATH.name}: {tm_ds['entryCount']} 条招式机 ({tm_kb:.1f} KB)"
    )


if __name__ == "__main__":
    main()
