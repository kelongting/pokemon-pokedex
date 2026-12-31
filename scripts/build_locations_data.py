#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从本地神奇宝贝百科（52poke）离线归档（XML + pages.db + ZIM）构建宝可梦正作 14 个地区的
地点主库、9 套 <imagemap> 精确坐标形状、野生宝可梦/道具/商店/连接关系，并输出：
  - public/data/locations-index.json
  - public/data/locations/region-<regionId>.json
  - .cache/locations_title_map.json（供 extract_52poke.py / 道具脚本 / TM 脚本注入 locSpans）

设计要点：
1. 严格锁定 14 个正作 RegionId，排除旁支/动画/6 个 Pokopia 城镇/消歧页/噪声概念页；
2. 276 个剑盾 `/宝可梦巢穴` 子页不建主节点，写入 subPageToParent 直达父地点；
3. 子活动页 `捕虫大赛` 聚合入 `自然公园`（标注 sourceSubPage），并写入 subPageToParent；
4. 精确展开 9 套地区地图模板 `<imagemap>`（含 {{rt}}/{{par}}/{{Si}}/{{Ho}}/{{Un}}/{{Ka}}/{{Jo}}/{{Al}}/{{Kal}}），
   并与 public/maps/regions/manifest.json 的 coordWidth×coordHeight 对齐；
5. 展示文本统一简体中文 + 半角数字/字母，wikiTitle 保留原始规范标题；
6. 仅只读访问本地归档，不发起联网请求；支持 --with-reverse 做第二遍双向同步。
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any
from urllib.parse import unquote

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
        and os.environ.get("_LOC_REEXEC") != "1"
    ):
        env = dict(os.environ)
        env["_LOC_REEXEC"] = "1"
        os.execve(str(_DEFAULT_VENV_PYTHON), [str(_DEFAULT_VENV_PYTHON), *sys.argv], env)
    raise

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))

from extract_52poke import (  # noqa: E402
    ARCHIVE_DATE,
    PAGES_DB_PATH,
    TRAD_TO_SIMP_MAP,
    WIKI_DATA_DIR,
    ZIM_PATH,
    _PHRASE_REPLACE,
    expand_table_grid,
)

from wiki_data_paths import find_latest_xml_gz  # noqa: E402

XML_PATH = find_latest_xml_gz(WIKI_DATA_DIR)
MANIFEST_PATH = ROOT_DIR / "public" / "maps" / "regions" / "manifest.json"
OUT_INDEX_PATH = ROOT_DIR / "public" / "data" / "locations-index.json"
OUT_LOC_DIR = ROOT_DIR / "public" / "data" / "locations"
LOC_MEDIA_MANIFEST_PATH = ROOT_DIR / "public" / "data" / "location-media-manifest.json"
CACHE_DIR = ROOT_DIR / ".cache"
OUT_TITLE_MAP_PATH = CACHE_DIR / "locations_title_map.json"
PIXEL_DIFF_COORDS_PATH = CACHE_DIR / "pixel_diff_coords.json"
POKEDEX_INDEX_PATH = ROOT_DIR / "public" / "data" / "pokedex-index.json"
ITEMS_PATH = ROOT_DIR / "public" / "data" / "items.json"
ITEM_ACQ_PATH = ROOT_DIR / "public" / "data" / "item-acquisitions.json"
TM_CATALOG_PATH = ROOT_DIR / "public" / "data" / "tm-catalog.json"
BOSS_BATTLES_PATH = ROOT_DIR / "public" / "data" / "boss-battles.json"
POKEMON_DIR = ROOT_DIR / "public" / "data" / "pokemon"

# ---------------------------------------------------------------------------
# 地区契约配置（14 个正作 RegionId）
# ---------------------------------------------------------------------------
REGION_SPECS: list[dict[str, Any]] = [
    {"id": "kanto", "nameZh": "关都", "genLabel": "第1/3/4/7世代", "defaultCanvasId": "kanto", "canvasIds": ["kanto", "kanto-hgss"]},
    {"id": "sevii", "nameZh": "七之岛", "genLabel": "第3世代", "defaultCanvasId": "sevii-123", "canvasIds": ["sevii-123", "sevii-45", "sevii-67"]},
    {"id": "johto", "nameZh": "城都", "genLabel": "第2/4世代", "defaultCanvasId": "johto", "canvasIds": ["johto"]},
    {"id": "hoenn", "nameZh": "丰缘", "genLabel": "第3/6世代", "defaultCanvasId": "hoenn", "canvasIds": ["hoenn"]},
    {"id": "sinnoh", "nameZh": "神奥", "genLabel": "第4/8世代", "defaultCanvasId": "sinnoh", "canvasIds": ["sinnoh"]},
    {"id": "unova", "nameZh": "合众", "genLabel": "第5世代", "defaultCanvasId": "unova", "canvasIds": ["unova"]},
    {"id": "kalos", "nameZh": "卡洛斯", "genLabel": "第6世代", "defaultCanvasId": "kalos", "canvasIds": ["kalos"]},
    {
        "id": "alola",
        "nameZh": "阿罗拉",
        "genLabel": "第7世代",
        "defaultCanvasId": "alola",
        "canvasIds": ["alola", "alola-melemele", "alola-akala", "alola-ulaula", "alola-poni", "alola-aether"],
    },
    {"id": "galar", "nameZh": "伽勒尔", "genLabel": "第8世代", "defaultCanvasId": "galar", "canvasIds": ["galar"]},
    {"id": "hisui", "nameZh": "洗翠", "genLabel": "传说 阿尔宙斯", "defaultCanvasId": "hisui", "canvasIds": ["hisui"]},
    {"id": "paldea", "nameZh": "帕底亚", "genLabel": "第9世代", "defaultCanvasId": "paldea", "canvasIds": ["paldea"]},
    {"id": "kitakami", "nameZh": "北上乡", "genLabel": "朱/紫 DLC", "defaultCanvasId": "kitakami", "canvasIds": ["kitakami"]},
    {"id": "blueberry", "nameZh": "蓝莓学园", "genLabel": "朱/紫 DLC", "defaultCanvasId": "blueberry", "canvasIds": ["blueberry"]},
    {"id": "lumiose-za", "nameZh": "密阿雷市（Z-A）", "genLabel": "传说 Z-A", "defaultCanvasId": "lumiose-za", "canvasIds": ["lumiose-za"]},
]
REGION_BY_ID = {r["id"]: r for r in REGION_SPECS}

REGION_RAW_TO_ID: dict[str, str] = {
    "关都": "kanto", "關都": "kanto", "关都地区": "kanto",
    "七之岛": "sevii", "七之島": "sevii",
    "城都": "johto", "城都地区": "johto",
    "丰缘": "hoenn", "豐緣": "hoenn", "丰缘地区": "hoenn",
    "神奥": "sinnoh", "神奧": "sinnoh", "神奥地区": "sinnoh",
    "合众": "unova", "合眾": "unova", "合众地区": "unova",
    "卡洛斯": "kalos", "卡洛斯地区": "kalos",
    "阿罗拉": "alola", "阿羅拉": "alola", "阿罗拉地区": "alola", "阿羅拉地區": "alola", "究极空间": "alola", "究極空間": "alola",
    "伽勒尔": "galar", "伽勒爾": "galar", "伽勒尔地区": "galar",
    "洗翠": "hisui", "洗翠地区": "hisui",
    "帕底亚": "paldea", "帕底亞": "paldea", "帕底亚地区": "paldea", "帕底亞地區": "paldea",
    "北上乡": "kitakami", "北上鄉": "kitakami", "北上乡地区": "kitakami",
    "蓝莓学园": "blueberry", "藍莓學園": "blueberry",
}

# 明确归属的正作无 region 字段页面（对战开拓区与神都遗迹）
EXPLICIT_TITLE_REGION: dict[str, str] = {
    "神都遗迹": "johto",
    "对战塔（第三世代）": "hoenn",
    "对战工厂（第三世代）": "hoenn",
    "对战金字塔": "hoenn",
    "对战竞技场（第三世代）": "hoenn",
    "对战巨蛋": "hoenn",
    "对战宫殿": "hoenn",
    "对战管道": "hoenn",
    "对战塔（第四世代）": "sinnoh",
    "对战工厂（第四世代）": "sinnoh",
    "对战轮盘": "sinnoh",
    "对战城堡（第四世代）": "sinnoh",
    "对战舞台": "sinnoh",
    "對戰屋": "kalos",
}

# 明确排除的旁支/概念/消歧标题或分类
EXCLUDED_EXACT_TITLES = {
    "道路", "友好商店", "宝可梦巢穴", "寶可夢巢穴", "宝可梦中心", "寶可夢中心",
    "洗翠地区", "北上鄉", "北上乡", "帕底亚十景", "北上六选", "帕底亚地区", "关都地区",
    "城都地区", "丰缘地区", "神奥地区", "合众地区", "卡洛斯地区", "阿罗拉地区", "伽勒尔地区",
    "冠军之路", "２号道路", "2号道路", "对战塔", "捕虫大赛", "捕蟲大賽",
    # 非正作旁支（皮卡丘啾有精神 / 宝可梦频道）与游戏漏洞 / 错误地点
    "家（皮卡丘啾有精神）", "故障市（漏洞）", "故障市（區漏）",
    "星空营地", "星空營地", "浅葱湖", "淺蔥湖", "浅葱钓场", "淺蔥釣場",
    "真相遗迹", "真相遺跡", "秘密钓场", "秘密釣場",
    "苏芳岛", "蘇芳島", "苏芳海岸", "蘇芳海岸", "苏芳钓场", "蘇芳釣場",
    "茜红森林", "茜紅森林", "茜红钓场", "茜紅釣場",
    "薄荷镇", "薄荷鎮", "赏雪山", "賞雪山",
    "神秘的地方",
}
EXCLUDED_CAT_KEYWORDS = (
    "Pokopia", "不可思议迷宫", "不可思議迷宮", "Pokémon Sleep", "大集结", "大集結",
    "名侦探皮卡丘", "名偵探皮卡丘", "宝可梦巡护员", "寶可夢巡護員", "Pokémon Masters",
    "宝可梦探险寻宝", "寶可夢探險尋寶", "消歧义", "消歧義", "动画地点", "動畫地點", "漫画地点", "漫畫地點",
    "Pokémon GO", "宝可梦弹珠台", "欧雷", "歐雷", "蓝蒂尔", "藍蒂爾", "宝可乌托邦",
    "皮卡丘啾有精神", "宝可梦频道", "寶可夢頻道", "游戏漏洞", "遊戲漏洞", "错误地点", "錯誤地點",
)

# 显式子活动 -> 父地点（会聚合子活动野生宝可梦与奖励道具）
EXPLICIT_SUBPAGE_LINKS: dict[str, list[str]] = {
    "自然公园": ["捕虫大赛"],
}

# 地区缩写（用于去冗余括号后缀）
REGION_SUFFIXES_TO_STRIP = (
    "关都", "七之岛", "城都", "丰缘", "神奥", "合众", "卡洛斯", "阿罗拉",
    "伽勒尔", "洗翠", "帕底亚", "北上乡", "蓝莓学园",
)

# ---------------------------------------------------------------------------
# 简繁转换 + 全半角归一化（复用 extract_52poke.py 词典）
# ---------------------------------------------------------------------------
_EXTRA_LOC_TRAD = {
    "闖": "闯", "漣": "涟", "蔭": "荫", "烏": "乌", "蔥": "葱",
    "鬱": "郁", "塵": "尘", "窪": "洼", "鱗": "鳞", "關": "关",
    "區": "区", "鎮": "镇", "號": "号", "園": "园", "館": "馆",
    "宮": "宫", "門": "门", "學": "学", "藍": "蓝", "綠": "绿",
    "飛": "飞", "雲": "云", "奧": "奥", "樂": "乐", "慶": "庆",
    "祕": "秘", "臺": "台", "裡": "里", "裏": "里", "場": "场",
    "島": "岛", "嶺": "岭", "嶽": "岳", "崗": "岗", "峽": "峡",
    "灣": "湾", "灘": "滩", "濱": "滨", "濕": "湿", "溼": "湿",
    "瀧": "泷", "澤": "泽", "淵": "渊", "湧": "涌", "灑": "洒",
    "遼": "辽", "邊": "边", "達": "达", "遠": "远", "隱": "隐",
    "陰": "阴", "陽": "阳", "隊": "队", "際": "际", "險": "险",
    "階": "阶", "廢": "废", "廣": "广", "廠": "厂", "廳": "厅",
    "廚": "厨", "廟": "庙", "庫": "库", "異": "异", "寶": "宝",
    "夢": "梦", "圖": "图", "鑑": "鉴", "雙": "双", "隻": "只",
    "個": "个", "們": "们", "會": "会", "開": "开", "間": "间",
    "時": "时", "條": "条", "東": "东", "樹": "树", "橋": "桥",
    "樓": "楼", "標": "标", "機": "机", "極": "极", "歸": "归",
    "歲": "岁", "戰": "战", "點": "点", "黃": "黄", "龍": "龙",
    "龜": "龟", "魚": "鱼", "鳥": "鸟", "馬": "马", "風": "风",
    "電": "电", "霧": "雾", "靈": "灵", "靜": "静", "響": "响",
    "頭": "头", "類": "类", "顯": "显", "飾": "饰", "養": "养",
    "餘": "余", "駕": "驾", "駛": "驶", "騎": "骑", "驚": "惊",
    "體": "体", "髮": "发", "鬆": "松", "鬥": "斗", "鬧": "闹",
    "鹹": "咸", "鹽": "盐", "麗": "丽", "麥": "麦", "黨": "党",
    "齊": "齐", "齒": "齿", "紅": "红", "純": "纯", "紙": "纸",
    "級": "级", "細": "细", "組": "组", "結": "结", "絕": "绝",
    "絲": "丝", "經": "经", "維": "维", "網": "网", "緊": "紧",
    "線": "线", "緣": "缘", "編": "编", "繪": "绘", "繫": "系",
    "繼": "继", "續": "续", "羅": "罗", "聖": "圣", "聞": "闻",
    "聯": "联", "聲": "声", "聽": "听", "肅": "肃", "華": "华",
    "萬": "万", "葉": "叶", "蓋": "盖", "薩": "萨", "藥": "药",
    "蘆": "芦", "蘇": "苏", "蘋": "苹", "蘭": "兰", "處": "处",
    "虛": "虚", "蟲": "虫", "術": "术", "衛": "卫", "衝": "冲",
    "裝": "装", "製": "制", "複": "复", "見": "见", "規": "规",
    "視": "视", "親": "亲", "覺": "觉", "覽": "览", "觀": "观",
    "觸": "触", "記": "记", "設": "设", "證": "证", "評": "评",
    "話": "话", "詳": "详", "認": "认", "語": "语", "說": "说",
    "誰": "谁", "課": "课", "調": "调", "談": "谈", "請": "请",
    "論": "论", "謎": "谜", "謝": "谢", "譯": "译", "議": "议",
    "護": "护", "讀": "读", "變": "变", "讓": "让", "負": "负",
    "財": "财", "貨": "货", "貴": "贵", "買": "买", "費": "费",
    "貿": "贸", "賀": "贺", "資": "资", "賞": "赏", "賣": "卖",
    "質": "质", "賺": "赚", "購": "购", "賽": "赛", "贈": "赠",
    "贏": "赢", "躍": "跃", "車": "车", "軌": "轨", "軍": "军",
    "軟": "软", "較": "较", "載": "载", "輔": "辅", "輕": "轻",
    "輛": "辆", "輝": "辉", "輪": "轮", "輸": "输", "轉": "转",
    "轟": "轰", "農": "农", "這": "这", "連": "连", "週": "周",
    "進": "进", "遊": "游", "運": "运", "過": "过", "適": "适",
    "遲": "迟", "選": "选", "遺": "遗", "還": "还", "郵": "邮",
    "鄉": "乡", "鄰": "邻", "醫": "医", "釋": "释", "釐": "厘",
    "銀": "银", "銅": "铜", "鐵": "铁", "鋼": "钢", "錄": "录",
    "錯": "错", "鍋": "锅", "鍛": "锻", "鎮": "镇", "鎖": "锁",
    "鎧": "铠", "鐘": "钟", "鏡": "镜", "鑽": "钻", "長": "长",
    "閃": "闪", "閉": "闭", "閑": "闲", "間": "间", "聞": "闻",
    "閣": "阁", "闊": "阔", "闇": "暗", "陸": "陆", "隻": "只",
    "雖": "虽", "雜": "杂", "雞": "鸡", "離": "离", "難": "难",
    "頂": "顶", "項": "项", "順": "顺", "須": "须", "預": "预",
    "領": "领", "頸": "颈", "頻": "频", "顆": "颗", "題": "题",
    "額": "额", "顏": "颜", "願": "愿", "顛": "颠", "顧": "顾",
    "飯": "饭", "飲": "饮", "飼": "饲", "飽": "饱", "餅": "饼",
    "館": "馆", "駐": "驻", "馳": "驰", "驅": "驱", "驗": "验",
    "鮮": "鲜", "鯉": "鲤", "鯊": "鲨", "鯨": "鲸", "鱷": "鳄",
    "鳳": "凤", "鳴": "鸣", "鴉": "鸦", "鴨": "鸭", "鴻": "鸿",
    "鵝": "鹅", "鶴": "鹤", "鷹": "鹰", "鷲": "鹫", "鸚": "鹦",
    "為": "为", "無": "无", "於": "于", "與": "与", "並": "并",
    "發": "发", "後": "后", "來": "来", "對": "对", "將": "将",
    "從": "从", "當": "当", "專": "专", "業": "业", "單": "单",
    "嚴": "严", "國": "国", "圍": "围", "團": "团", "圓": "圆",
    "實": "实", "寫": "写", "審": "审", "寬": "宽", "層": "层",
    "屬": "属", "導": "导", "尋": "寻", "帶": "带", "師": "师",
    "幣": "币", "幫": "帮", "幹": "干", "幾": "几", "張": "张",
    "強": "强", "彈": "弹", "彎": "弯", "影": "影", "強": "强",
    "愛": "爱", "態": "态", "總": "总", "應": "应", "懼": "惧",
    "惡": "恶", "戲": "戏", "擊": "击", "換": "换", "據": "据",
    "擴": "扩", "擺": "摆", "擁": "拥", "攜": "携", "數": "数",
    "斷": "断", "條": "条", "楊": "杨", "楓": "枫", "構": "构",
    "槍": "枪", "樣": "样", "權": "权", "歐": "欧", "歡": "欢",
    "殼": "壳", "氣": "气", "決": "决", "沒": "没", "沖": "冲",
    "況": "况", "溫": "温", "滅": "灭", "準": "准", "滿": "满",
    "漁": "渔", "漢": "汉", "潛": "潜", "滾": "滚", "潔": "洁",
    "潤": "润", "濁": "浊", "濃": "浓", "濟": "济", "濤": "涛",
    "燦": "灿", "燈": "灯", "熱": "热", "燒": "烧", "焰": "焰",
    "煙": "烟", "煥": "焕", "獎": "奖", "獨": "独", "獲": "获",
    "獵": "猎", "獸": "兽", "獻": "献", "現": "现", "環": "环",
    "畢": "毕", "畫": "画", "當": "当", "盡": "尽", "監": "监",
    "盤": "盘", "眾": "众", "確": "确", "礎": "础", "礦": "矿",
    "種": "种", "積": "积", "穩": "稳", "競": "竞", "節": "节",
    "簡": "简", "簾": "帘", "籃": "篮", "簽": "签", "類": "类",
    "約": "约", "紀": "纪", "紋": "纹", "終": "终", "給": "给",
    "統": "统", "綠": "绿", "練": "练", "縮": "缩", "總": "总",
    "織": "织", "舊": "旧", "藝": "艺", "蒼": "苍", "貝": "贝",
    "貫": "贯", "貼": "贴", "賀": "贺", "赤": "赤", "趙": "赵",
    "跡": "迹", "踐": "践", "蹤": "踪", "軀": "躯", "鋼": "钢",
    "開": "开", "陽": "阳", "雲": "云", "電": "电", "點": "点",
    "黨": "党", "齊": "齐", "齒": "齿", "龍": "龙", "龜": "龟",
    "貳": "贰", "館": "馆", "餐": "餐", "麵": "面", "條": "条",
    "薩": "萨", "達": "达", "瓊": "琼", "蓉": "蓉", "翡": "翡",
    "榴": "榴", "浦": "浦", "棲": "栖", "棧": "栈", "棚": "棚",
    "溝": "沟", "澀": "涩", "濾": "滤", "瀉": "泻", "澱": "淀",
    "澆": "浇", "漲": "涨", "漸": "渐", "潑": "泼", "瀆": "渎",
    "瀲": "潋", "灣": "湾", "灕": "漓", "爐": "炉", "爭": "争",
    "牆": "墙", "牠": "它", "獄": "狱", "獅": "狮", "瑤": "瑶",
    "瑪": "玛", "瑣": "琐", "甦": "苏", "疇": "畴", "疊": "叠",
    "發": "发", "盜": "盗", "盧": "卢", "盪": "荡", "砲": "炮",
    "碼": "码", "磚": "砖", "礙": "碍", "礪": "砺", "礫": "砾",
    "禪": "禅", "禮": "礼", "禱": "祷", "窩": "窝", "窮": "穷",
    "窯": "窑", "窺": "窥", "竄": "窜", "竅": "窍", "筆": "笔",
    "築": "筑", "籠": "笼", "籤": "签", "籬": "篱", "糧": "粮",
    "糰": "团", "納": "纳", "紛": "纷", "紮": "扎", "紳": "绅",
    "絆": "绊", "絞": "绞", "綜": "综", "緩": "缓", "緻": "致",
    "縛": "缚", "縫": "缝", "縱": "纵", "繞": "绕", "繩": "绳",
    "繭": "茧", "纖": "纤", "纜": "缆", "罰": "罚", "罷": "罢",
    "羈": "羁", "翹": "翘", "聰": "聪", "聳": "耸", "職": "职",
    "聾": "聋", "腸": "肠", "膠": "胶", "膩": "腻", "膽": "胆",
    "臉": "脸", "臥": "卧", "臨": "临", "興": "兴", "舉": "举",
    "艙": "舱", "艦": "舰", "莖": "茎", "葦": "苇", "虧": "亏",
    "蝕": "蚀", "蝦": "虾", "螞": "蚂", "蟻": "蚁", "蠅": "蝇",
    "蠍": "蝎", "蠟": "蜡", "蠱": "蛊", "蠻": "蛮", "補": "补",
    "褲": "裤", "襖": "袄", "襪": "袜", "襯": "衬", "襲": "袭",
    "訂": "订", "計": "计", "訊": "讯", "討": "讨", "訓": "训",
    "託": "托", "訟": "讼", "訣": "诀", "訪": "访", "許": "许",
    "訴": "诉", "診": "诊", "詛": "诅", "詞": "词", "詠": "咏",
    "詢": "询", "試": "试", "詩": "诗", "詭": "诡", "該": "该",
    "誇": "夸", "誕": "诞", "誘": "诱", "誠": "诚", "誤": "误",
    "諦": "谛", "諸": "诸", "諾": "诺", "謀": "谋", "謁": "谒",
    "謂": "谓", "講": "讲", "謠": "谣", "謳": "讴", "謹": "谨",
    "識": "识", "譜": "谱", "譽": "誉", "讚": "赞", "豔": "艳",
    "豬": "猪", "貓": "猫", "貢": "贡", "貧": "贫", "販": "贩",
    "貪": "贪", "責": "责", "貯": "贮", "貶": "贬", "貸": "贷",
    "貽": "贻", "賈": "贾", "賊": "贼", "賓": "宾", "賜": "赐",
    "賠": "赔", "賢": "贤", "賦": "赋", "賭": "赌", "賴": "赖",
    "贖": "赎", "趨": "趋", "軒": "轩", "軸": "轴", "輩": "辈",
    "輯": "辑", "輻": "辐", "辦": "办", "辭": "辞", "迴": "回",
    "遙": "遥", "遜": "逊", "遞": "递", "邁": "迈", "邏": "逻",
    "釀": "酿", "釘": "钉", "針": "针", "鈴": "铃", "鉛": "铅",
    "鉤": "钩", "鋁": "铝", "銅": "铜", "銳": "锐", "鋒": "锋",
    "鋪": "铺", "錢": "钱", "錦": "锦", "錫": "锡", "錳": "锰",
    "鍍": "镀", "鍵": "键", "鍾": "钟", "鎚": "锤", "鏈": "链",
    "鏟": "铲", "錶": "表", "鏢": "镖", "鏽": "锈", "鐮": "镰",
    "鑄": "铸", "鑿": "凿", "門": "门", "閘": "闸", "閥": "阀",
    "閱": "阅", "闆": "板", "闡": "阐", "闢": "辟", "陳": "陈",
    "隕": "陨", "隨": "随", "雖": "虽", "頑": "顽", "頓": "顿",
    "頗": "颇", "顎": "颚", "顱": "颅", "飄": "飘", "飢": "饥",
    "餃": "饺", "餌": "饵", "餓": "饿", "馭": "驭", "馮": "冯",
    "馴": "驯", "駁": "驳", "駝": "驼", "駭": "骇", "駱": "骆",
    "騙": "骗", "騷": "骚", "騰": "腾", "驕": "骄", "驛": "驿",
    "驟": "骤", "驢": "驴", "髒": "脏", "鬚": "须", "魘": "魇",
    "魯": "鲁", "鮑": "鲍", "鯛": "鲷", "鯰": "鲶", "鰭": "鳍",
    "鰻": "鳗", "鱸": "鲈", "鳩": "鸠", "鴿": "鸽", "鵑": "鹃",
    "鷺": "鹭", "鹼": "碱", "龐": "庞", "龔": "龚", "嶁": "嵝",
    "崗": "岗", "嵐": "岚", "巖": "岩", "巒": "峦", "澗": "涧",
    "島": "岛", "峽": "峡", "嶼": "屿", "峯": "峰", "濱": "滨",
    "滯": "滞", "測": "测", "渾": "浑", "湊": "凑", "湯": "汤",
    "溝": "沟", "淺": "浅", "滄": "沧", "滲": "渗", "潔": "洁",
    "潰": "溃", "淨": "净", "渦": "涡", "涼": "凉", "洩": "泄",
    "洶": "汹", "澤": "泽", "濁": "浊", "澱": "淀", "瀋": "沈",
    "瀕": "濒", "瀧": "泷", "瀾": "澜", "瀨": "濑", "瀝": "沥",
    "瀟": "潇", "瀏": "浏", "彌": "弥", "爛": "烂", "燒": "烧",
    "燙": "烫", "熾": "炽", "煩": "烦", "熒": "荧", "燭": "烛",
    "燴": "烩", "燼": "烬", "燿": "耀", "爍": "烁", "爺": "爷",
    "爾": "尔", "牘": "牍", "牽": "牵", "犧": "牺", "狀": "状",
    "猶": "犹", "獰": "狞", "皚": "皑", "皺": "皱", "睜": "睁",
    "矯": "矫", "箏": "筝", "篤": "笃", "篩": "筛", "簫": "箫",
    "籌": "筹", "粵": "粤", "糞": "粪", "絞": "绞", "紮": "扎",
    "襲": "袭", "喪": "丧", "單": "单", "喚": "唤", "嘆": "叹",
    "嘗": "尝", "嘯": "啸", "噴": "喷", "嚇": "吓", "啞": "哑",
    "嗎": "吗", "囉": "啰", "唸": "念", "問": "问", "喬": "乔",
    "壓": "压", "堅": "坚", "執": "执", "報": "报", "墜": "坠",
    "墮": "堕", "壇": "坛", "壘": "垒", "壞": "坏", "壟": "垄",
    "壯": "壮", "壺": "壶", "壽": "寿", "夠": "够", "夥": "伙",
    "夾": "夹", "奧": "奥", "奪": "夺", "奮": "奋", "妝": "妆",
    "娛": "娱", "婦": "妇", "媽": "妈", "嬌": "娇", "嬰": "婴",
    "孫": "孙", "學": "学", "寧": "宁", "寵": "宠", "帥": "帅",
    "帳": "账", "幬": "帱", "庫": "库", "廁": "厕", "廳": "厅",
    "彙": "汇", "彥": "彦", "彫": "雕", "徑": "径", "徵": "征",
    "徹": "彻", "恆": "恒", "恥": "耻", "悅": "悦", "悶": "闷",
    "惱": "恼", "慘": "惨", "慚": "惭", "慟": "恸", "慣": "惯",
    "慮": "虑", "憂": "忧", "憑": "凭", "憤": "愤", "憮": "怃",
    "憲": "宪", "憶": "忆", "懇": "恳", "懲": "惩", "懶": "懒",
    "懷": "怀", "懸": "悬", "戀": "恋", "拋": "抛", "捨": "舍",
    "捲": "卷", "掃": "扫", "採": "采", "揚": "扬", "揮": "挥",
    "損": "损", "搖": "摇", "搗": "捣", "搶": "抢", "摳": "抠",
    "撐": "撑", "撥": "拨", "撫": "抚", "撲": "扑", "撿": "捡",
    "擇": "择", "擋": "挡", "擔": "担", "擠": "挤", "擬": "拟",
    "擰": "拧", "擱": "搁", "擲": "掷", "擾": "扰", "攏": "拢",
    "攔": "拦", "攙": "搀", "攝": "摄", "攢": "攒", "攤": "摊",
    "攪": "搅", "攬": "揽", "敗": "败", "敘": "叙", "敵": "敌",
    "斂": "敛", "斃": "毙", "斬": "斩", "昇": "升", "晝": "昼",
    "暈": "晕", "暢": "畅", "暫": "暂", "曆": "历", "曉": "晓",
    "曠": "旷", "曬": "晒", "書": "书", "朧": "胧", "檔": "档",
    "檢": "检", "櫃": "柜", "櫻": "樱", "欄": "栏", "歷": "历",
    "殘": "残", "殺": "杀", "毀": "毁", "氈": "毡", "氫": "氢",
    "脈": "脉", "脫": "脱", "脹": "胀", "腎": "肾", "腦": "脑",
    "腫": "肿", "腳": "脚", "膚": "肤", "脅": "胁", "頭": "头",
    "內": "内", "兩": "两", "冊": "册", "凍": "冻", "凜": "凛",
    "凱": "凯", "別": "别", "刪": "删", "則": "则", "剎": "刹",
    "剛": "刚", "剝": "剥", "創": "创", "劃": "划", "劇": "剧",
    "劉": "刘", "劍": "剑", "劑": "剂", "勁": "劲", "動": "动",
    "務": "务", "勝": "胜", "勞": "劳", "勢": "势", "勳": "勋",
    "檯": "台", "齡": "龄",
    "勵": "励", "勸": "劝", "協": "协", "卻": "却", "厭": "厌",
    "參": "参", "員": "员", "債": "债", "傷": "伤", "傾": "倾",
    "僅": "仅", "僑": "侨", "僕": "仆", "價": "价", "儀": "仪",
    "億": "亿", "儉": "俭", "償": "偿", "優": "优", "儲": "储",
    "兌": "兑", "兒": "儿", "偉": "伟", "側": "侧", "偽": "伪",
    "傑": "杰", "傘": "伞", "備": "备", "傳": "传", "乾": "干",
    "亂": "乱", "亞": "亚", "來": "来",
    "麵": "面", "條": "条", "烏": "乌", "慶": "庆",
    "鍛": "锻", "鍊": "炼", "煉": "炼", "潟": "潟",
    "報": "报", "壇": "坛", "喚": "唤", "匯": "汇",
    # 第三期全库繁体漏字补齐（严禁误转 潟/瞭/椪/菈 等规范简体字）
    "蓮": "莲", "豐": "丰", "闔": "阖", "叢": "丛", "廈": "厦",
    "茲": "兹", "桿": "杆", "萊": "莱", "錐": "锥", "缽": "钵",
    "鰍": "鳅", "緋": "绯", "靂": "雳", "菫": "堇", "稜": "棱",
    "蟄": "蛰", "鬍": "胡", "墾": "垦", "廂": "厢", "塢": "坞",
    "檜": "桧", "蕪": "芜", "聶": "聂", "產": "产", "倉": "仓",
    "偵": "侦", "櫛": "栉", "韋": "韦", "倫": "伦", "盃": "杯",
    "鐸": "铎", "蒐": "搜", "繽": "缤", "鐺": "铛", "儘": "尽",
    "顫": "颤", "佈": "布", "棄": "弃", "蕩": "荡", "樸": "朴",
    "釣": "钓", "颳": "刮", "艱": "艰", "墳": "坟", "儷": "俪",
    "欖": "榄", "樑": "梁", "邇": "迩", "啟": "启", "範": "范",
    "錘": "锤", "瘋": "疯",
}
_LOC_TRANS = str.maketrans({**TRAD_TO_SIMP_MAP, **_EXTRA_LOC_TRAD})
_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff]")
_WS_RE = re.compile(r"\s+")
_ZH_LANG_CONV_RE = re.compile(r"-\{(?:[^{}]*?zh-(?:hans|cn):([^;{}]+)[^{}]*?|([^;{}]+))\}-", re.I)
_JUNK_RE = re.compile(r"(\{\{\{|\}\}\}|\{\{|\}\}|\[\[|\]\]|-\{|\}-|#invoke:|UNIQ--|表达式错误|表達式錯誤)")
_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


def fullwidth_to_halfwidth(text: str) -> str:
    out: list[str] = []
    for ch in text:
        code = ord(ch)
        if (0xFF10 <= code <= 0xFF19) or (0xFF21 <= code <= 0xFF3A) or (0xFF41 <= code <= 0xFF5A):
            out.append(chr(code - 0xFEE0))
        elif ch == "／":
            out.append("/")
        else:
            out.append(ch)
    return "".join(out)


def to_loc_simp(text: str) -> str:
    if not text:
        return ""
    s = text.replace("\xa0", " ").replace("\u3000", " ")
    s = _ZERO_WIDTH_RE.sub("", s)
    s = _WS_RE.sub(" ", s).strip()
    s = fullwidth_to_halfwidth(s)
    for src, dst in _PHRASE_REPLACE:
        if src in s:
            s = s.replace(src, dst)
    s = s.translate(_LOC_TRANS)
    s = s.replace("迎接著", "迎接着").replace("连接著", "连接着")
    s = s.replace("“", "\"").replace("”", "\"").replace("[编辑]", "").replace("[編輯]", "").strip()
    return s


def strip_lang_variant(text: str) -> str:
    """将 -{zh-hans:甲;zh-hant:乙}- 转换为简体分支甲，消除 -{ / }- 残渣。"""
    def _repl(m: re.Match[str]) -> str:
        if m.group(1):
            return m.group(1)
        if m.group(2):
            return m.group(2)
        return ""
    s = text
    for _ in range(3):
        ns = _ZH_LANG_CONV_RE.sub(_repl, s)
        if ns == s:
            break
        s = ns
    # 兜底剥离未匹配干净的 -{...}-
    s = re.sub(r"-\{([^{}]+)\}-", lambda m: m.group(1).split(";")[0].split(":")[-1], s)
    return s


def strip_wikitext_inline(raw: str) -> str:
    if not raw:
        return ""
    s = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S | re.I)
    s = re.sub(r"<ref[^/>]*/>", "", s, flags=re.I)
    s = re.sub(r"<br\s*/?>", " ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = strip_lang_variant(s)
    # 展开常见链接模板
    s = re.sub(r"\{\{rt\|([^|}]+)(?:\|[^}]*)?\}\}", lambda m: f"{m.group(1)}号道路", s)
    s = re.sub(r"\{\{par\|([^|}]+)\|[^}|]+(?:\|([^}]*))?\}\}", lambda m: m.group(2) or m.group(1), s)
    s = re.sub(r"\{\{(?:Si|Ho|Un|Ka|Jo|Al|Kal)\|([^|}]+)(?:\|([^}]*))?\}\}", lambda m: m.group(2) or m.group(1), s)
    s = re.sub(r"\{\{tt\|([^|}]+)\|[^}]*\}\}", r"\1", s)
    s = re.sub(r"\{\{game2?\|([^|}]+)(?:\|[^}]*)?\}\}", r"\1", s)
    s = re.sub(r"\{\{gen\|([^|}]+)\}\}", r"第\1世代", s)
    s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    # 展开 wiki 链接
    s = re.sub(r"\[\[[^\]|]+\|([^\]]+)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]+)\]\]", r"\1", s)
    s = s.replace("'''", "").replace("''", "")
    return to_loc_simp(s)


_JA_PAREN_RE = re.compile(r"（[^（）]*?(?:日文|假名|汉字|英文)[^（）]*?）")


def clean_summary_keep_ja(text: str) -> str:
    """对概要执行简体净化，同时原样保留（日文︰…）括号中的日文原名。"""
    if not text:
        return ""
    placeholders: list[str] = []

    def _stash(m: re.Match[str]) -> str:
        idx = len(placeholders)
        placeholders.append(m.group(0))
        return f"\x00JA{idx}\x00"

    masked = _JA_PAREN_RE.sub(_stash, text)
    cleaned = to_loc_simp(masked)
    for i, orig in enumerate(placeholders):
        cleaned = cleaned.replace(f"\x00JA{i}\x00", orig)
    return cleaned


_HISUI_ZONE_LOC_TO_ID: dict[str, str] = {
    "hisui-obsidian-fieldlands": "obsidian-fieldlands",
    "hisui-crimson-mirelands": "crimson-mirelands",
    "hisui-cobalt-coastlands": "cobalt-coastlands",
    "hisui-coronet-highlands": "coronet-highlands",
    "hisui-alabaster-icelands": "alabaster-icelands",
}
_OW_ROOT_LOCK: set[str] = set(_HISUI_ZONE_LOC_TO_ID) | {
    "hisui-jubilife-village",
    "blueberry-terarium-dome",
    "lumiose-za-lumiose-city-za",
}


def _extract_wiki_targets(raw: str) -> list[str]:
    if not raw:
        return []
    targets: list[str] = []
    for m in re.finditer(r"\[\[([^\]|#]+)", raw):
        targets.append(m.group(1).strip())
    for m in re.finditer(r"\{\{ZA\|([^|}]+)", raw, re.I):
        targets.append(m.group(1).strip())
    return targets


def _parse_hisui_template_columns(tpl_text: str) -> dict[str, list[str]]:
    """按 Template:洗翠 的 5 列区域表格提取 {主区简体名: [子地点链接标题...]}。"""
    zone_names = ("黑曜原野", "红莲湿地", "群青海岸", "天冠山麓", "纯白冻土")
    col_map: dict[str, list[str]] = {z: [] for z in zone_names}
    if not tpl_text:
        return col_map
    rows = re.split(r"\n\|-\s*\n", tpl_text)
    for row in rows:
        lines = [ln.strip() for ln in row.splitlines() if ln.strip()]
        if not lines:
            continue
        header_line = lines[0]
        if any(h in header_line for h in ("地點", "地点", "建築與聚落", "建筑与聚落", "王场", "王場", "基地营", "基地營")):
            data_cells = [ln for ln in lines[1:] if ln.startswith("|")]
            if len(data_cells) >= 5:
                for z, cell in zip(zone_names, data_cells[:5]):
                    col_map[z].extend(_extract_wiki_targets(cell))
    return col_map


def _natural_loc_sort_key(item: dict[str, Any]) -> tuple[Any, ...]:
    s = str(item.get("nameZh") or "")
    parts = re.split(r"(\d+)", s)
    return tuple((0, int(p)) if p.isdigit() else (1, p) for p in parts if p)


def build_open_world_hierarchy(
    items_ordered: list[dict[str, Any]],
    nav_templates: dict[str, str],
    ow_page_texts: dict[str, str],
    redirects: dict[str, str],
    canonical: set[str],
    simp_to_canon: dict[str, str],
) -> None:
    """
    基于 52poke 官方导航模板（Template:洗翠 / Template:密阿雷市）与页面 Infobox / 正文链接，
    构建零环路、零跨地区错绑的开放世界父子层级关系，并透传写入 hisuiZoneId。
    严格守住红线：开放世界节点保持 coordinateType == 'region_only'，绝不伪造坐标。
    """
    by_id: dict[str, dict[str, Any]] = {r["id"]: r for r in items_ordered}
    by_reg_wiki: dict[tuple[str, str], dict[str, Any]] = {}
    by_reg_simp: dict[tuple[str, str], dict[str, Any]] = {}
    for r in items_ordered:
        by_reg_wiki[(r["regionId"], r["wikiTitle"])] = r
        by_reg_simp.setdefault((r["regionId"], to_loc_simp(r["wikiTitle"])), r)
        by_reg_simp.setdefault((r["regionId"], r["fullNameZh"]), r)
        by_reg_simp.setdefault((r["regionId"], r["nameZh"]), r)

    def _resolve_in_region(region_id: str, raw_link: str) -> dict[str, Any] | None:
        lk = raw_link.strip()
        if not lk:
            return None
        res = resolve_redirect(lk, redirects, canonical)
        hit = by_reg_wiki.get((region_id, res))
        if hit:
            return hit
        lk_simp = to_loc_simp(res)
        hit = by_reg_simp.get((region_id, lk_simp))
        if hit:
            return hit
        lk_orig_simp = to_loc_simp(lk)
        hit = by_reg_simp.get((region_id, lk_orig_simp))
        if hit:
            return hit
        # 处理标题带地区括号的情况，如 密阿雷市 -> 密阿雷市（传说 Z-A）
        if region_id == "lumiose-za" and lk_simp == "密阿雷市":
            return by_id.get("lumiose-za-lumiose-city-za")
        if lk_simp in simp_to_canon:
            can = resolve_redirect(simp_to_canon[lk_simp], redirects, canonical)
            hit = by_reg_wiki.get((region_id, can))
            if hit:
                return hit
        return None

    def _would_create_cycle(child_id: str, cand_parent_id: str) -> bool:
        cur: str | None = cand_parent_id
        seen: set[str] = {child_id}
        while cur:
            if cur in seen:
                return True
            seen.add(cur)
            p_rec = by_id.get(cur)
            cur = p_rec.get("parentLocationId") if p_rec else None
        return False

    def _set_parent(child: dict[str, Any], parent: dict[str, Any]) -> bool:
        if child["id"] in _OW_ROOT_LOCK:
            return False
        if child["id"] == parent["id"]:
            return False
        if child["regionId"] != parent["regionId"]:
            return False
        if child["coordinateType"] != "region_only":
            return False
        if _would_create_cycle(child["id"], parent["id"]):
            return False
        child["parentLocationId"] = parent["id"]
        child["parentNameZh"] = parent["nameZh"]
        # 严格守住 redline：保持 region_only，绝不改写为 parent_inherited
        return True

    # 1. 洗翠：Template:洗翠 5 大主区 + 主区正文补充 + 子地点 Infobox 二阶归属（如 冬蛰洞穴 -> 冰鬼瀑 -> 纯白冻土）
    zone_name_to_id = {
        "黑曜原野": "hisui-obsidian-fieldlands",
        "红莲湿地": "hisui-crimson-mirelands",
        "群青海岸": "hisui-cobalt-coastlands",
        "天冠山麓": "hisui-coronet-highlands",
        "纯白冻土": "hisui-alabaster-icelands",
    }
    hisui_tpl_cols = _parse_hisui_template_columns(nav_templates.get("Template:洗翠", ""))
    hisui_zone_assigned: dict[str, str] = {}
    for zname, zid in zone_name_to_id.items():
        parent = by_id.get(zid)
        if not parent:
            continue
        for lk in hisui_tpl_cols.get(zname, []):
            ch = _resolve_in_region("hisui", lk)
            if ch and ch["id"] not in _OW_ROOT_LOCK:
                hisui_zone_assigned.setdefault(ch["id"], zid)
                _set_parent(ch, parent)
        # 主区正文补充（仅扫正文 ==地点== / ==地點== 段落及主区正文链接，排除其他主区与祝庆村）
        ztext = ow_page_texts.get(parent["wikiTitle"], "")
        if ztext:
            for lk in _extract_wiki_targets(ztext):
                ch = _resolve_in_region("hisui", lk)
                if ch and ch["id"] not in _OW_ROOT_LOCK and not ch.get("parentLocationId"):
                    hisui_zone_assigned.setdefault(ch["id"], zid)
                    _set_parent(ch, parent)

    # 祝庆村设施及洗翠二阶细分（若子地点 Infobox location 明确唯一指向非「洗翠地区」的同地区地点）
    for rec in items_ordered:
        if rec["regionId"] != "hisui" or rec["id"] in _OW_ROOT_LOCK:
            continue
        loc_raw = rec["fields"].get("location", "")
        if not loc_raw:
            continue
        cands: list[dict[str, Any]] = []
        seen_c: set[str] = set()
        for lk in _extract_wiki_targets(loc_raw):
            lsimp = to_loc_simp(lk)
            if lsimp in ("洗翠", "洗翠地区"):
                continue
            target = _resolve_in_region("hisui", lk)
            if target and target["id"] != rec["id"] and target["id"] not in seen_c:
                seen_c.add(target["id"])
                cands.append(target)
        # 仅当 Infobox 明确唯一指向单个父亲，且父亲为祝庆村或已属同一主区时覆盖为更精细的二阶父级
        if len(cands) == 1:
            cand = cands[0]
            if cand["id"] == "hisui-jubilife-village" or not rec.get("parentLocationId"):
                _set_parent(rec, cand)
            elif cand["id"] in hisui_zone_assigned or cand["id"] in _HISUI_ZONE_LOC_TO_ID:
                # 若当前只是粗挂在主区，而 Infobox 明确指明其子地标（如 冬蛰洞穴->冰鬼瀑），仅在同主区下细化为二阶
                cur_pid = rec.get("parentLocationId")
                cand_zone = cand["id"] if cand["id"] in _HISUI_ZONE_LOC_TO_ID else hisui_zone_assigned.get(cand["id"])
                if cur_pid in _HISUI_ZONE_LOC_TO_ID and cand_zone == cur_pid:
                    _set_parent(rec, cand)

    # 沿着 parentLocationId 向上追溯根节点，为 5 大主区及其全部后代透传 hisuiZoneId
    for rec in items_ordered:
        if rec["regionId"] != "hisui":
            continue
        if rec["id"] in _HISUI_ZONE_LOC_TO_ID:
            rec["hisuiZoneId"] = _HISUI_ZONE_LOC_TO_ID[rec["id"]]
            continue
        cur: dict[str, Any] | None = rec
        visited: set[str] = set()
        while cur and cur["id"] not in visited:
            visited.add(cur["id"])
            if cur["id"] in _HISUI_ZONE_LOC_TO_ID:
                rec["hisuiZoneId"] = _HISUI_ZONE_LOC_TO_ID[cur["id"]]
                break
            pid = cur.get("parentLocationId")
            cur = by_id.get(pid) if pid else None

    # 2. 帕底亚：仅当 Infobox location 明确唯一指向单个同地区地点时建立父子关系（排除多城连锁店）
    for rec in items_ordered:
        if rec["regionId"] != "paldea":
            continue
        loc_raw = rec["fields"].get("location", "")
        if not loc_raw:
            continue
        cands = []
        seen_c = set()
        for lk in _extract_wiki_targets(loc_raw):
            lsimp = to_loc_simp(lk)
            if lsimp in ("帕底亚", "帕底亚地区"):
                continue
            target = _resolve_in_region("paldea", lk)
            if target and target["id"] != rec["id"] and target["id"] not in seen_c:
                seen_c.add(target["id"])
                cands.append(target)
        if len(cands) == 1:
            _set_parent(rec, cands[0])

    # 3. 蓝莓学园：以「生态巨蛋」为枢纽，仅根据 Infobox location 归属（库外「蓝莓学园」不乱编）
    dome = by_id.get("blueberry-terarium-dome")
    if dome:
        for rec in items_ordered:
            if rec["regionId"] != "blueberry" or rec["id"] == dome["id"]:
                continue
            loc_raw = rec["fields"].get("location", "")
            if not loc_raw:
                continue
            resolved: list[dict[str, Any]] = []
            seen_c = set()
            for lk in _extract_wiki_targets(loc_raw):
                target = _resolve_in_region("blueberry", lk)
                if target and target["id"] != rec["id"] and target["id"] not in seen_c:
                    seen_c.add(target["id"])
                    resolved.append(target)
            sub_biomes = [t for t in resolved if t["id"] != dome["id"]]
            if len(sub_biomes) == 1:
                _set_parent(rec, sub_biomes[0])
            elif any(t["id"] == dome["id"] for t in resolved):
                _set_parent(rec, dome)

    # 4. 传说 Z-A：依据 Template:密阿雷市 + 密阿雷市（传说 Z-A）正文 + 条目 Infobox location
    za_root = by_id.get("lumiose-za-lumiose-city-za")
    za_hyper = by_id.get("lumiose-za-hyperspace-lumiose")
    if za_root:
        za_tpl = nav_templates.get("Template:密阿雷市", "")
        za_main_txt = ow_page_texts.get(za_root["wikiTitle"], "")
        for src in (za_tpl, za_main_txt):
            for lk in _extract_wiki_targets(src):
                ch = _resolve_in_region("lumiose-za", lk)
                if not ch or ch["id"] == za_root["id"]:
                    continue
                if za_hyper and ch["id"] != za_hyper["id"] and ch["nameZh"].startswith("异次元密阿雷："):
                    _set_parent(ch, za_hyper)
                elif not ch.get("parentLocationId"):
                    _set_parent(ch, za_root)
        # 条目自身 Infobox location 补充（如 对战特区、旅馆Z、由紫特区）
        for rec in items_ordered:
            if rec["regionId"] != "lumiose-za" or rec["id"] == za_root["id"]:
                continue
            if rec.get("parentLocationId"):
                continue
            if za_hyper and rec["nameZh"].startswith("异次元密阿雷："):
                _set_parent(rec, za_hyper)
                continue
            loc_raw = rec["fields"].get("location", "")
            for lk in _extract_wiki_targets(loc_raw):
                target = _resolve_in_region("lumiose-za", lk)
                if target and target["id"] != rec["id"]:
                    _set_parent(rec, target)
                    break

    # 5. 全局环路、自环、跨地区错绑硬断言
    for rec in items_ordered:
        pid = rec.get("parentLocationId")
        if not pid:
            continue
        p = by_id.get(pid)
        if not p:
            raise RuntimeError(f"parentLocationId 死链: {rec['id']} -> {pid}")
        if p["regionId"] != rec["regionId"]:
            raise RuntimeError(f"parentLocationId 跨地区错绑: {rec['id']}({rec['regionId']}) -> {pid}({p['regionId']})")
        seen = {rec["id"]}
        cur_p: str | None = pid
        while cur_p:
            if cur_p in seen:
                raise RuntimeError(f"parentLocationId 存在环路: {rec['id']} 环={sorted(seen)}")
            seen.add(cur_p)
            nxt = by_id.get(cur_p)
            cur_p = nxt.get("parentLocationId") if nxt else None

    ow_counts = Counter(r["regionId"] for r in items_ordered if r["regionId"] in ("hisui", "paldea", "kitakami", "blueberry", "lumiose-za") and r.get("parentLocationId"))
    hisui_zoned = sum(1 for r in items_ordered if r.get("hisuiZoneId"))
    print(f"[locations] 开放世界父子层级完成: {dict(ow_counts)}, 透传 hisuiZoneId={hisui_zoned}")


def clean_display_name(raw_title: str, region_id: str) -> tuple[str, str]:
    """返回 (nameZh, fullNameZh)，均为简体中文+半角数字。"""
    full = to_loc_simp(raw_title).replace(" / ", "/")
    # 移除全角括号后的地区冗余后缀用于主展示名
    name = full
    m = re.match(r"^(.+?)[（(]([^）)]+)[）)]$", full)
    if m:
        base, suf = m.group(1).strip(), m.group(2).strip()
        if suf in REGION_SUFFIXES_TO_STRIP or suf in ("阿罗拉地区", "帕底亚地区"):
            name = base
    return name, full


# ---------------------------------------------------------------------------
# 零依赖汉字拼音首字母（基于 GBK/GB2312 一级字区间 + 地点常见二级字/多音字校准）
# ---------------------------------------------------------------------------
_PINYIN_BOUNDARIES: list[tuple[int, str]] = [
    (0xB0A1, "a"), (0xB0C5, "b"), (0xB2C1, "c"), (0xB4EE, "d"), (0xB6EA, "e"),
    (0xB7A2, "f"), (0xB8C1, "g"), (0xB9FE, "h"), (0xBBF7, "j"), (0xBFA6, "k"),
    (0xC0AC, "l"), (0xC2E8, "m"), (0xC4C3, "n"), (0xC5B6, "o"), (0xC5BE, "p"),
    (0xC6DA, "q"), (0xC8BB, "r"), (0xC8F6, "s"), (0xCBFA, "t"), (0xCDDA, "w"),
    (0xCEF4, "x"), (0xD1B9, "y"), (0xD4D1, "z"),
]
_PINYIN_OVERRIDES: dict[str, str] = {
    "重": "c", "长": "c", "朝": "c", "藏": "c", "都": "d", "单": "d", "地": "d",
    "洞": "d", "桔": "j", "栖": "q", "岬": "j", "坂": "b", "塚": "z", "冢": "z",
    "沐": "m", "荻": "d", "翡": "f", "蓉": "r", "榴": "l", "琼": "q", "浦": "p",
    "泓": "h", "涟": "l", "洼": "w", "荫": "y", "溟": "m", "漩": "x", "曜": "y",
    "胧": "l", "曦": "x", "昊": "h", "冽": "l", "凛": "l", "岚": "l", "峡": "x",
    "峪": "y", "峭": "q", "岈": "y", "峨": "e", "崖": "y", "峰": "f", "峻": "j",
    "屿": "y", "岱": "d", "崦": "y", "岭": "l", "岳": "y", "冈": "g", "岔": "c",
    "岩": "y", "壑": "h", "坎": "k", "垠": "y", "坪": "p", "堤": "d", "塔": "t",
    "墟": "x", "塾": "s", "坳": "a", "坂": "b", "堡": "b", "堰": "y", "坞": "w",
    "厦": "s", "茜": "q", "荞": "q", "苇": "w", "莓": "m", "薮": "s", "蔓": "m",
    "薰": "x", "菇": "g", "萤": "y", "蚝": "h", "琥": "h", "珀": "p", "琉": "l",
    "璃": "l", "瑰": "g", "璋": "z", "璨": "c", "皓": "h", "眸": "m", "穹": "q",
    "簦": "d", "矶": "j", "礁": "j", "砾": "l", "磐": "p", "砺": "l", "砥": "d",
    "祠": "c", "穹": "q", "麓": "l", "驿": "y", "町": "t", "坊": "f", "浜": "b",
    "沼": "z", "泽": "z", "泊": "p", "泓": "h", "涧": "j", "潭": "t", "溟": "m",
    "瀚": "h", "濡": "r", "濡": "r", "濡": "r", "霏": "f", "霭": "a", "霓": "n",
    "霁": "j", "霞": "x", "茗": "m", "萃": "c", "菁": "j", "萱": "x", "蒂": "d",
    "蔷": "q", "薇": "w", "蓟": "j", "薮": "s", "麓": "l", "岬": "j", "岐": "q",
    "崎": "q", "峥": "z", "嵘": "r", "嵋": "m", "嵩": "s", "巅": "d", "岬": "j",
    "桧": "h", "桦": "h", "樟": "z", "榕": "r", "楠": "n", "榆": "y", "槐": "h",
    "橄": "g", "榄": "l", "榉": "j", "桁": "h", "栈": "z", "栅": "z", "枋": "f",
    "柚": "y", "柑": "g", "柠": "n", "橘": "j", "栎": "l", "桐": "t", "枫": "f",
    "杉": "s", "松": "s", "柏": "b", "柳": "l", "桂": "g", "梅": "m", "樱": "y",
    "桃": "t", "杏": "x", "梨": "l", "枣": "z", "栗": "l", "桑": "s", "椿": "c",
    "楸": "q", "柊": "z", "柊": "z", "荻": "d", "芦": "l", "苇": "w", "茅": "m",
    "芙": "f", "茉": "m", "莉": "l", "荷": "h", "莲": "l", "菊": "j", "葵": "k",
    "蓬": "p", "藤": "t", "蕨": "j", "苔": "t", "藓": "x", "葛": "g", "藻": "z",
    "迦": "j", "伽": "g", "涅": "n", "涅": "n", "珀": "p", "娜": "n", "玛": "m",
    "蒂": "d", "妮": "n", "芙": "f", "缇": "t", "娅": "y", "伊": "y", "艾": "a",
    "菲": "f", "洛": "l", "蕾": "l", "露": "l", "娜": "n", "莎": "s", "莉": "l",
    "咪": "m", "喵": "m", "嘎": "g", "噜": "l", "咔": "k", "呱": "g", "嗒": "d",
    "啰": "l", "哒": "d", "哞": "m", "咩": "m", "哒": "d", "啰": "l", "咻": "x",
    "琥": "h", "珀": "p", "璨": "c", "煌": "h", "煦": "x", "熠": "y", "烨": "y",
    "炫": "x", "炽": "c", "灼": "z", "烬": "j", "炜": "w", "焕": "h", "烁": "s",
    "熔": "r", "焱": "y", "焙": "b", "炖": "d", "炙": "z", "炊": "c", "炭": "t",
    "栖": "q", "桀": "j", "桀": "j", "桀": "j", "桀": "j", "桀": "j", "桀": "j",
    "琥": "h", "瑙": "n", "珏": "j", "瑛": "y", "琳": "l", "瑜": "y", "瑕": "x",
    "璇": "x", "璟": "j", "璐": "l", "曦": "x", "曙": "s", "暝": "m", "昕": "x",
    "晅": "x", "晏": "y", "晗": "h", "昱": "y", "曜": "y", "昇": "s", "昶": "c",
    "氿": "g", "汀": "t", "汐": "x", "汛": "x", "沌": "d", "沛": "p", "沐": "m",
    "沓": "t", "泗": "s", "洄": "h", "洲": "z", "洛": "l", "津": "j", "洚": "j",
    "洼": "w", "洵": "x", "洮": "t", "溟": "m", "湑": "x", "滟": "y", "溶": "r",
    "溯": "s", "溏": "t", "滂": "p", "溟": "m", "潇": "x", "澫": "w", "澜": "l",
    "濑": "l", "瀚": "h", "瀍": "c", "瀑": "p", "瀚": "h", "滨": "b", "湾": "w",
    "行": "x", "乐": "l", "秘": "m", "绿": "l", "蓝": "l", "黑": "h", "重": "z",
    "桧": "h", "桦": "h", "茜": "q", "桔": "j", "栖": "q", "岬": "j", "秘": "m",
    "穹": "q", "琥": "h", "珀": "p", "沐": "m", "薮": "s", "薰": "x", "汐": "x",
    "荻": "d", "泓": "h", "汀": "t", "麓": "l", "驿": "y", "砾": "l", "磐": "p",
    "岬": "j", "坂": "b", "穹": "q", "娑": "s", "黛": "d", "翡": "f", "蓉": "r",
    "榴": "l", "琼": "q", "浦": "p", "涟": "l", "荫": "y", "郁": "y", "葱": "c",
    "洼": "w", "乌": "w", "尘": "c", "闯": "c", "鳞": "l", "巷": "x", "弄": "n",
    "岬": "j", "矶": "j", "礁": "j", "渚": "z", "汀": "t", "澳": "a", "浜": "b",
    "岙": "a", "峠": "q", "畑": "t", "辻": "s", "丼": "j", "咲": "x", "凪": "z",
    "啰": "l", "咪": "m", "喵": "m", "咻": "x", "哔": "b", "噗": "p", "嗡": "w",
    "喀": "k", "嘎": "g", "嘟": "d", "嘤": "y", "嘭": "p", "嘶": "s", "嘀": "d",
    "缇": "t", "绮": "q", "萦": "y", "缥": "p", "缈": "m", "缃": "x", "绯": "f",
    "绀": "g", "绛": "j", "缇": "t", "缁": "z", "缕": "l", "缀": "z", "缣": "j",
    "琥": "h", "珀": "p", "珉": "m", "玳": "d", "瑁": "m", "琉": "l", "璃": "l",
    "町": "t", "坂": "b", "堀": "k", "埼": "q", "堺": "j", "辻": "s", "沢": "z",
    "浜": "b", "滝": "l", "渕": "y", "ヶ": "g", "ノ": "n", "ッ": "t", "ー": "",
    "忒": "t", "斐": "f", "黛": "d", "迦": "j", "伽": "g", "涅": "n", "娅": "y",
    "咪": "m", "喵": "m", "哒": "d", "咔": "k", "咚": "d", "嘟": "d", "嗖": "s",
    "飒": "s", "飓": "j", "飙": "b", "霖": "l", "霏": "f", "霁": "j", "霭": "a",
    "霡": "m", "雾": "w", "霜": "s", "霰": "x", "露": "l", "霸": "b", "霹": "p",
    "雳": "l", "霾": "m", "皑": "a", "皓": "h", "皎": "j", "皙": "x", "璀": "c",
    "璨": "c", "旻": "m", "昴": "m", "昶": "c", "晔": "y", "晟": "s", "晖": "h",
    "曦": "x", "暝": "m", "曈": "t", "曙": "s", "曜": "y", "暨": "j", "暮": "m",
    "薰": "x", "薇": "w", "蔷": "q", "薮": "s", "蔓": "m", "蕨": "j", "苔": "t",
    "莓": "m", "茉": "m", "芙": "f", "蓉": "r", "荻": "d", "芦": "l", "苇": "w",
    "茗": "m", "茜": "q", "荟": "h", "荠": "j", "茴": "h", "茵": "y", "茬": "c",
    "荞": "q", "菁": "j", "萱": "x", "蒿": "h", "蓬": "p", "蓦": "m", "藤": "t",
    "穹": "q", "窖": "j", "窟": "k", "窿": "l", "巅": "d", "巍": "w", "峨": "e",
    "峥": "z", "嵘": "r", "岬": "j", "峻": "j", "峭": "q", "峙": "z", "峙": "z",
    "峪": "y", "嵝": "l", "岚": "l", "嵩": "s", "崦": "y", "崞": "g", "嵋": "m",
    "崂": "l", "峤": "q", "岫": "x", "岬": "j", "岑": "c", "岌": "j", "岐": "q",
    "栖": "q", "桉": "a", "桧": "h", "桦": "h", "柘": "z", "栀": "z", "桁": "h",
    "栈": "z", "栉": "z", "栎": "l", "椿": "c", "楸": "q", "楠": "n", "榕": "r",
    "樟": "z", "槲": "h", "樵": "q", "橄": "g", "榄": "l", "橙": "c", "橘": "j",
    "桧": "h", "檀": "t", "槟": "b", "柠": "n", "柚": "y", "枋": "f", "枞": "c",
    "栀": "z", "柘": "z", "枧": "j", "枹": "f", "柁": "d", "柏": "b", "柠": "n",
    "琥": "h", "珀": "p", "琉": "l", "璃": "l", "琅": "l", "琊": "y", "瑛": "y",
    "琬": "w", "琰": "y", "琦": "q", "琪": "q", "琛": "c", "琳": "l", "琼": "q",
    "瑜": "y", "瑞": "r", "瑟": "s", "瑰": "g", "瑶": "y", "瑾": "j", "璀": "c",
    "璨": "c", "璐": "l", "璇": "x", "璎": "y", "璜": "h", "璞": "p", "璟": "j",
    "町": "t", "甸": "d", "町": "t", "畔": "p", "畴": "c", "疆": "j", "疃": "t",
    "甬": "y", "邨": "c", "坂": "b", "坊": "f", "坞": "w", "坛": "t", "垄": "l",
    "坪": "p", "垭": "y", "埏": "y", "埯": "a", "埝": "n", "埭": "d", "埤": "p",
    "堀": "k", "堂": "t", "堞": "d", "堰": "y", "堤": "d", "堺": "j", "塬": "y",
    "塔": "t", "塘": "t", "塞": "s", "墟": "x", "墀": "c", "境": "j", "墅": "s",
    "塾": "s", "墓": "m", "墺": "a", "壑": "h", "墩": "d", "壕": "h", "壤": "r",
    "坝": "b", "坟": "f", "坠": "z", "坡": "p", "坦": "t", "坤": "k", "坪": "p",
    "坷": "k", "坳": "a", "垂": "c", "垅": "l", "垄": "l", "城": "c", "域": "y",
    "埠": "b", "培": "p", "基": "j", "堂": "t", "坚": "j", "堆": "d", "堡": "b",
    "堤": "d", "堪": "k", "堰": "y", "堵": "d", "堺": "j", "塌": "t", "塑": "s",
    "塔": "t", "塘": "t", "塞": "s", "填": "t", "境": "j", "墅": "s", "增": "z",
    "墟": "x", "墨": "m", "墩": "d", "壁": "b", "壕": "h", "壤": "r", "壑": "h",
    "豉": "c", "醨": "l", "樽": "z", "酎": "z", "醍": "t", "醐": "h", "醺": "x",
    "沐": "m", "泓": "h", "泳": "y", "泗": "s", "洄": "h", "洋": "y", "洲": "z",
    "洵": "x", "洛": "l", "津": "j", "洼": "w", "洮": "t", "浦": "p", "浩": "h",
    "浪": "l", "浮": "f", "海": "h", "浸": "j", "涂": "t", "涌": "y", "涎": "x",
    "涓": "j", "涕": "t", "涛": "t", "涟": "l", "涡": "w", "涣": "h", "涤": "d",
    "润": "r", "涧": "j", "涨": "z", "涩": "s", "淀": "d", "渊": "y", "涵": "h",
    "淇": "q", "淋": "l", "淌": "t", "淼": "m", "清": "q", "渝": "y", "渡": "d",
    "渣": "z", "温": "w", "港": "g", "游": "y", "湖": "h", "湘": "x", "湛": "z",
    "湮": "y", "湾": "w", "湿": "s", "溃": "k", "溅": "j", "源": "y", "溜": "l",
    "溪": "x", "溶": "r", "溺": "n", "溢": "y", "滨": "b", "滩": "t", "满": "m",
    "滤": "l", "滥": "l", "漓": "l", "演": "y", "漠": "m", "汉": "h", "漩": "x",
    "漪": "y", "漫": "m", "漱": "s", "漳": "z", "澄": "c", "澈": "c", "澎": "p",
    "澍": "s", "潮": "c", "潸": "s", "潺": "c", "澄": "c", "澜": "l", "潭": "t",
    "潜": "q", "潦": "l", "澳": "a", "澹": "d", "激": "j", "浊": "z", "濂": "l",
    "浓": "n", "濒": "b", "濡": "r", "瀚": "h", "瀛": "y", "灌": "g", "灏": "h",
    "沐": "m", "呷": "x", "咔": "k", "咭": "j", "咪": "m", "嘟": "d", "啰": "l",
    "哔": "b", "啾": "j", "喵": "m", "嘻": "x", "嘿": "h", "噗": "p", "噜": "l",
    "哓": "x", "吒": "z", "叻": "l", "卟": "b", "哒": "d", "嘀": "d", "咚": "d",
}


def pinyin_initials(text: str) -> str:
    out: list[str] = []
    for ch in text:
        if "a" <= ch <= "z" or "A" <= ch <= "Z":
            out.append(ch.lower())
            continue
        if ch in _PINYIN_OVERRIDES:
            out.append(_PINYIN_OVERRIDES[ch])
            continue
        if "\u4e00" <= ch <= "\u9fff":
            try:
                gb = ch.encode("gb2312")
                if len(gb) == 2:
                    code = (gb[0] << 8) + gb[1]
                    if 0xB0A1 <= code <= 0xD7F9:
                        letter = "z"
                        for b_code, b_let in _PINYIN_BOUNDARIES:
                            if code >= b_code:
                                letter = b_let
                            else:
                                break
                        out.append(letter)
                        continue
            except UnicodeEncodeError:
                pass
            # GBK 二级字未能匹配时忽略（极少）
    return "".join(out)


def slugify_ascii(text: str) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


# ---------------------------------------------------------------------------
# pages.db 重定向归一化
# ---------------------------------------------------------------------------
def load_pages_db() -> tuple[dict[str, str], set[str], dict[str, str]]:
    conn = sqlite3.connect(str(PAGES_DB_PATH))
    cur = conn.cursor()
    cur.execute("SELECT title, redirect_title FROM pages WHERE namespace=0")
    redirects: dict[str, str] = {}
    canonical: set[str] = set()
    simp_to_canon: dict[str, str] = {}
    for title, red in cur.fetchall():
        if red is not None:
            redirects[title] = red
        else:
            canonical.add(title)
            skey = to_loc_simp(title)
            if skey not in simp_to_canon:
                simp_to_canon[skey] = title
    conn.close()
    return redirects, canonical, simp_to_canon


def resolve_redirect(title: str, redirects: dict[str, str], canonical: set[str]) -> str:
    cur = unquote(title).replace("_", " ").strip()
    if "#" in cur:
        cur = cur.split("#", 1)[0].strip()
    if cur.startswith("A/"):
        cur = cur[2:]
    seen: set[str] = set()
    while cur in redirects and cur not in seen:
        seen.add(cur)
        cur = redirects[cur]
    if cur in canonical:
        return cur
    # 尝试全半角空格与全半角字母数字归一化
    cur_norm = cur.strip()
    if cur_norm in redirects:
        seen.clear()
        while cur_norm in redirects and cur_norm not in seen:
            seen.add(cur_norm)
            cur_norm = redirects[cur_norm]
        return cur_norm
    return cur


# ---------------------------------------------------------------------------
# 9 套地区地图模板 <imagemap> 解析
# ---------------------------------------------------------------------------
def _expand_rt_title(
    num: str,
    region: str,
    canonical: set[str],
    redirects: dict[str, str],
    simp_to_canon: dict[str, str] | None = None,
) -> str:
    fw = "".join(chr(ord(c) + 0xFEE0) if "0" <= c <= "9" else c for c in num.strip())
    hw = num.strip()
    reg = region.strip()
    reg_simp = to_loc_simp(reg)
    reg_cands = [reg]
    if reg_simp not in reg_cands:
        reg_cands.append(reg_simp)
    if reg_simp == "阿罗拉":
        reg_cands.append("阿羅拉")
    elif reg_simp == "关都":
        reg_cands.append("關都")
    elif reg_simp == "丰缘":
        reg_cands.append("豐緣")
    elif reg_simp == "神奥":
        reg_cands.append("神奧")
    elif reg_simp == "合众":
        reg_cands.append("合眾")
    elif reg_simp == "伽勒尔":
        reg_cands.append("伽勒爾")
    elif reg_simp == "七之岛":
        reg_cands.append("七之島")

    # 永远先查带地区后缀的精确标题，避免误命中消歧页「２号道路」
    cands: list[str] = []
    for rc in reg_cands:
        cands.extend([
            f"{fw}号道路（{rc}）",
            f"{fw}號道路（{rc}）",
            f"{fw}号水路（{rc}）",
            f"{fw}號水路（{rc}）",
        ])
    for c in cands:
        res = resolve_redirect(c, redirects, canonical)
        if res in canonical:
            return res
    if simp_to_canon is not None:
        for kind in ("号道路", "号水路"):
            skey = f"{hw}{kind}（{reg_simp}）"
            if skey in simp_to_canon:
                return simp_to_canon[skey]
    # 无消歧地区后缀的唯一道路（如神奥 201–230、城都 29–48、丰缘 101–134）
    for c in (f"{fw}号道路", f"{fw}号水路"):
        res = resolve_redirect(c, redirects, canonical)
        if res in canonical and res not in EXCLUDED_EXACT_TITLES:
            return res
    return f"{fw}号道路（{reg}）"


def _expand_imagemap_link(
    line: str,
    canonical: set[str],
    redirects: dict[str, str],
    simp_to_canon: dict[str, str] | None = None,
) -> str | None:
    line = line.strip()
    if not line or line.startswith("desc ") or line.startswith("File:") or line.startswith("default "):
        return None
    # 提取尾部 [[...]] 或 {{rt|...}} 或 {{par|...}} 或 {{Si|...}} 等
    m_wiki = re.search(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]\s*$", line)
    if m_wiki:
        return resolve_redirect(m_wiki.group(1), redirects, canonical)
    m_rt = re.search(r"\{\{rt\|([^|}]+)\|([^|}]+)(?:\|[^}]*)?\}\}\s*$", line)
    if m_rt:
        return _expand_rt_title(m_rt.group(1), m_rt.group(2), canonical, redirects, simp_to_canon)
    m_par = re.search(r"\{\{par\|([^|}]+)\|([^|}]+)(?:\|[^}]*)?\}\}\s*$", line)
    if m_par:
        raw = f"{m_par.group(1).strip()}（{m_par.group(2).strip()}）"
        return resolve_redirect(raw, redirects, canonical)
    m_abbr = re.search(r"\{\{(Si|Ho|Un|Ka|Jo|Al|Kal)\|([^|}]+)(?:\|[^}]*)?\}\}\s*$", line)
    if m_abbr:
        reg_map = {"Si": "神奥", "Ho": "丰缘", "Un": "合众", "Ka": "关都", "Jo": "城都", "Al": "阿罗拉", "Kal": "卡洛斯"}
        raw = f"{m_abbr.group(2).strip()}（{reg_map[m_abbr.group(1)]}）"
        return resolve_redirect(raw, redirects, canonical)
    return None


def _parse_shape_line(line: str) -> dict[str, Any] | None:
    m = re.match(r"^(rect|circle|poly)\s+([\d\s.-]+?)\s*(?:\[\[|\{\{)", line.strip())
    if not m:
        return None
    kind = m.group(1)
    try:
        nums = [int(round(float(x))) for x in m.group(2).strip().split()]
    except ValueError:
        return None
    if kind == "rect" and len(nums) == 4:
        return {"type": "rect", "coords": nums}
    if kind == "circle" and len(nums) == 3:
        return {"type": "circle", "coords": nums}
    if kind == "poly" and len(nums) >= 6 and len(nums) % 2 == 0:
        return {"type": "poly", "coords": nums}
    return None


def _extract_brace_block(text: str, start_idx: int) -> str:
    """从 {{#tag:imagemap| 起始位置括号配对截取完整块。"""
    depth = 0
    i = start_idx
    n = len(text)
    while i < n:
        if text[i:i+2] == "{{":
            depth += 1
            i += 2
        elif text[i:i+2] == "}}":
            depth -= 1
            i += 2
            if depth == 0:
                return text[start_idx:i]
        else:
            i += 1
    return text[start_idx:]


def parse_all_imagemaps(
    map_templates: dict[str, str],
    manifest_canvases: dict[str, dict[str, Any]],
    canonical: set[str],
    redirects: dict[str, str],
    simp_to_canon: dict[str, str] | None = None,
) -> dict[str, list[tuple[str, dict[str, Any]]]]:
    """
    返回 canonical_wiki_title -> [(canvas_id, shape_dict), ...]
    同一画布内按模板顺序保留所有 shape；跨画布由调用方按优先级选最精细画布。
    """
    by_title: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)

    def _consume_block(
        canvas_id: str,
        block_body: str,
        skip_titles: set[str] | None = None,
    ) -> None:
        meta = manifest_canvases.get(canvas_id)
        if not meta:
            return
        cw, ch = int(meta["coordWidth"]), int(meta["coordHeight"])
        crop_origin = meta.get("cropOrigin") or [0, 0]
        ox, oy = int(crop_origin[0]), int(crop_origin[1])
        for line in block_body.splitlines():
            ls = line.strip()
            if not re.match(r"^(rect|circle|poly)\s+", ls):
                continue
            sh = _parse_shape_line(ls)
            if sh is None:
                continue
            # 若画布经过裁切（如关都 LGPE 裁去右侧气泡），平移坐标至裁切后坐标系
            raw_coords = sh["coords"]
            if ox or oy:
                if sh["type"] == "rect":
                    coords = [raw_coords[0] - ox, raw_coords[1] - oy, raw_coords[2] - ox, raw_coords[3] - oy]
                elif sh["type"] == "circle":
                    coords = [raw_coords[0] - ox, raw_coords[1] - oy, raw_coords[2]]
                else:
                    coords = [v - (ox if idx % 2 == 0 else oy) for idx, v in enumerate(raw_coords)]
            else:
                coords = list(raw_coords)
            # 边界 clamp（允许 <= 2px 舍入误差；若显著越界则跳过）
            if sh["type"] == "rect":
                if coords[2] > cw + 12 or coords[3] > ch + 12 or coords[0] < -12 or coords[1] < -12:
                    continue
                sh["coords"] = [
                    max(0, min(cw, coords[0])),
                    max(0, min(ch, coords[1])),
                    max(0, min(cw, coords[2])),
                    max(0, min(ch, coords[3])),
                ]
            elif sh["type"] == "circle":
                if coords[0] > cw + 12 or coords[1] > ch + 12 or coords[0] < -12 or coords[1] < -12:
                    continue
                sh["coords"] = [max(0, min(cw, coords[0])), max(0, min(ch, coords[1])), max(1, coords[2])]
            else:
                xs = coords[0::2]
                ys = coords[1::2]
                if max(xs) > cw + 12 or max(ys) > ch + 12 or min(xs) < -12 or min(ys) < -12:
                    continue
                sh["coords"] = [
                    max(0, min(cw, v)) if idx % 2 == 0 else max(0, min(ch, v))
                    for idx, v in enumerate(coords)
                ]
            target = _expand_imagemap_link(ls, canonical, redirects, simp_to_canon)
            if not target:
                continue
            if skip_titles and target in skip_titles:
                continue
            by_title[target].append((canvas_id, sh))

    def _iter_tag_imagemaps(tpl_text: str) -> list[str]:
        blocks: list[str] = []
        pos = 0
        while True:
            idx = tpl_text.find("{{#tag:imagemap|", pos)
            if idx < 0:
                break
            blk = _extract_brace_block(tpl_text, idx)
            blocks.append(blk)
            pos = idx + len(blk)
        return blocks

    # 1. 关都：LGPE 高清主图（kanto，自动按 cropOrigin 平移）优先；HGSS 副图（kanto-hgss）仅补 23/26/27/28/都城瀑布，跳过华蓝洞窟（改为继承高清华蓝市）
    k_txt = map_templates.get("Template:关都地图", "")
    k_blocks = _iter_tag_imagemaps(k_txt)
    for blk in k_blocks:
        if "关都 LGPE Map.jpg" in blk:
            _consume_block("kanto", blk)
            break
    for blk in k_blocks:
        if "关都 HGSS Map.png" in blk or "關都 {{{1" in blk:
            _consume_block("kanto-hgss", blk, skip_titles={"华蓝洞", "华蓝洞窟", "華藍洞", "華藍洞窟"})
            break

    # 2. 七之岛：3 张子图
    sv_txt = map_templates.get("Template:七之岛地图", "")
    for blk in _iter_tag_imagemaps(sv_txt):
        if "第一岛" in blk or "第三岛" in blk:
            _consume_block("sevii-123", blk)
        elif "第四岛" in blk or "第五岛" in blk:
            _consume_block("sevii-45", blk)
        elif "第六岛" in blk or "第七岛" in blk:
            _consume_block("sevii-67", blk)

    # 3. 城都：HGSS
    j_txt = map_templates.get("Template:城都地图", "")
    for blk in _iter_tag_imagemaps(j_txt):
        _consume_block("johto", blk)
        break

    # 4. 丰缘：ORAS 优先
    h_txt = map_templates.get("Template:丰缘地图", "")
    for blk in _iter_tag_imagemaps(h_txt):
        if "丰缘 ORAS Map.png" in blk or "豐緣 {{{2" in blk:
            _consume_block("hoenn", blk)
            break

    # 5. 神奥：BDSP 优先（包含玫瑰公园，与神奥 BDSP Map.png 366×300 对齐）
    s_txt = map_templates.get("Template:神奥地图", "")
    s_blocks = _iter_tag_imagemaps(s_txt)
    chosen_s = None
    for blk in s_blocks:
        if "玫瑰公园" in blk or "BDSP" in blk:
            chosen_s = blk
            break
    if chosen_s is None and s_blocks:
        chosen_s = s_blocks[-1]
    if chosen_s:
        _consume_block("sinnoh", chosen_s)

    # 6. 合众：B2W2 优先
    u_txt = map_templates.get("Template:合众地图", "")
    for blk in _iter_tag_imagemaps(u_txt):
        if "合众 B2W2 Map.png" in blk:
            _consume_block("unova", blk)
            break

    # 7. 卡洛斯：XY
    kl_txt = map_templates.get("Template:卡洛斯地图", "")
    for blk in _iter_tag_imagemaps(kl_txt):
        _consume_block("kalos", blk)
        break

    # 8. 阿罗拉：总图 + 4 岛 + 以太乐园
    al_txt = map_templates.get("Template:阿罗拉地图", "")
    for blk in _iter_tag_imagemaps(al_txt):
        if "阿羅拉 SM Map.png" in blk:
            _consume_block("alola", blk)
        elif "美樂美樂島 Map 2.png" in blk:
            _consume_block("alola-melemele", blk)
        elif "阿卡拉岛 Map 2.png" in blk:
            _consume_block("alola-akala", blk)
        elif "烏拉烏拉島 Map.png" in blk:
            _consume_block("alola-ulaula", blk)
        elif "波尼島 Map.png" in blk:
            _consume_block("alola-poni", blk)
    for m_raw in re.finditer(r"<imagemap>(.*?)</imagemap>", al_txt, re.S):
        body = m_raw.group(1)
        if "以太乐园 Map 2.png" in body:
            _consume_block("alola-aether", body)

    # 9. 伽勒尔：SW
    g_txt = map_templates.get("Template:伽勒尔地图", "")
    for blk in _iter_tag_imagemaps(g_txt):
        _consume_block("galar", blk)
        break

    return by_title


def compute_center(shapes: list[dict[str, Any]]) -> list[int]:
    """计算主形状列表的加权质心/包围盒中心。"""
    xs: list[int] = []
    ys: list[int] = []
    for sh in shapes:
        c = sh["coords"]
        if sh["type"] == "rect":
            xs.extend([c[0], c[2]])
            ys.extend([c[1], c[3]])
        elif sh["type"] == "circle":
            xs.append(c[0])
            ys.append(c[1])
        else:
            xs.extend(c[0::2])
            ys.extend(c[1::2])
    if not xs or not ys:
        return [0, 0]
    return [int(round((min(xs) + max(xs)) / 2)), int(round((min(ys) + max(ys)) / 2))]


# ---------------------------------------------------------------------------
# Infobox 字段提取
# ---------------------------------------------------------------------------
_INFOBOX_START_RE = re.compile(r"\{\{\s*(地点信息框|地點信息框|道路信息框|城镇信息框|城鎮信息框|对战设施信息框|對戰設施信息框)")
_CAT_RE = re.compile(r"\[\[(?:Category|分类|分類):([^\]|]+)")
_DIR_MAP: list[tuple[str, str]] = [
    ("north", "北"), ("north2", "北"),
    ("south", "南"), ("south2", "南"),
    ("east", "东"), ("east2", "东"),
    ("west", "西"), ("west2", "西"),
    ("northeast", "东北"), ("northwest", "西北"),
    ("southeast", "东南"), ("southwest", "西南"),
]


def parse_infobox_fields(wikitext: str) -> tuple[str, dict[str, str]]:
    m = _INFOBOX_START_RE.search(wikitext)
    if not m:
        return "", {}
    tpl_name = m.group(1)
    blk = _extract_brace_block(wikitext, m.start())
    # 只切分顶层 '|'
    fields: dict[str, str] = {}
    depth_brace = 0
    depth_brack = 0
    buf: list[str] = []
    parts: list[str] = []
    i = 2  # skip opening {{
    end = len(blk) - 2 if blk.endswith("}}") else len(blk)
    while i < end:
        two = blk[i:i+2]
        if two == "{{":
            depth_brace += 1
            buf.append(two)
            i += 2
            continue
        if two == "}}":
            depth_brace = max(0, depth_brace - 1)
            buf.append(two)
            i += 2
            continue
        if two == "[[":
            depth_brack += 1
            buf.append(two)
            i += 2
            continue
        if two == "]]":
            depth_brack = max(0, depth_brack - 1)
            buf.append(two)
            i += 2
            continue
        ch = blk[i]
        if ch == "|" and depth_brace == 0 and depth_brack == 0:
            parts.append("".join(buf))
            buf = []
        else:
            buf.append(ch)
        i += 1
    if buf:
        parts.append("".join(buf))
    for p in parts[1:]:
        if "=" in p:
            k, v = p.split("=", 1)
            fields[k.strip().lower()] = v.strip()
    return tpl_name, fields


def infer_category(tpl_name: str, fields: dict[str, str], name_zh: str, region_id: str) -> str:
    raw_type = to_loc_simp(fields.get("type", ""))
    if "对战设施" in tpl_name or "對戰設施" in tpl_name:
        return "facility"
    if "道路信息框" in tpl_name or any(k in raw_type for k in ("道路", "小径", "公路")):
        if "水路" in name_zh or "海" in raw_type:
            return "water"
        return "route"
    if "城镇信息框" in tpl_name or "城鎮信息框" in tpl_name or any(k in raw_type for k in ("城镇", "城市", "镇", "市", "村")):
        return "town"
    if any(k in name_zh for k in ("水路", "海湾", "海域", "之海", "海洋")) or any(k in raw_type for k in ("水路", "海", "湾", "湖", "河")):
        return "water"
    if region_id == "galar" and ("旷野" in name_zh or "巨树丘陵" in name_zh or "原野" in name_zh or "旷野" in raw_type):
        return "wild_area"
    if region_id == "lumiose-za" and "野生特区" in name_zh:
        return "wild_area"
    if region_id == "paldea" and re.match(r"^[东西南北]第\d+区", name_zh):
        return "wild_area"
    if any(k in raw_type for k in ("建筑", "设施", "商店", "道馆", "中心", "学院", "学校", "研究所", "塔", "咖啡", "餐馆")):
        if "塔" in name_zh and any(w in name_zh for w in ("铃铛塔", "烧焦塔", "喇叭芽之塔", "送神", "宝可梦塔", "龙螺旋")):
            return "dungeon"
        return "facility"
    if any(k in name_zh for k in ("咖啡馆", "咖啡店", "餐馆", "餐厅", "研究所", "图书馆", "博物馆", "百货", "车站", "道馆", "对战塔", "对战工厂", "对战金字塔", "对战竞技场", "对战巨蛋", "对战宫殿", "对战管道", "对战轮盘", "对战城堡", "对战舞台", "对战屋", "对战特区", "旅馆", "大厦", "发电厂", "中心", "学院", "学校", "机场", "码头", "港口", "竞技场")):
        return "facility"
    if any(k in raw_type for k in ("洞窟", "森林", "山", "遗迹", "迷宫", "岛", "峡谷", "湿地", "沙漠", "沼泽", "公园", "墓地")):
        return "dungeon"
    if any(k in name_zh for k in ("洞", "森林", "之森", "树林", "山", "遗迹", "冠军之路", "塔", "公园", "沙漠", "湿地", "峡谷", "原野", "墓地", "岛", "岬", "丘", "谷", "窟", "荒野", "雪原", "冻土")):
        return "dungeon"
    if re.match(r"^\d+号道路", name_zh):
        return "route"
    if re.match(r"^\d+号水路", name_zh):
        return "water"
    return "other"


_GEN_ZH_MAP = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
_REGION_DEFAULT_GENS: dict[str, list[int]] = {
    "kanto": [1, 2, 3, 4, 7],
    "sevii": [3],
    "johto": [2, 4],
    "hoenn": [3, 6],
    "sinnoh": [4, 8],
    "unova": [5],
    "kalos": [6],
    "alola": [7],
    "galar": [8],
    "hisui": [8],
    "paldea": [9],
    "kitakami": [9],
    "blueberry": [9],
    "lumiose-za": [9],
}


def parse_generations(fields: dict[str, str], cats: list[str], region_id: str) -> list[int]:
    gens: set[int] = set()
    raw_g = fields.get("generation", "")
    for m in re.finditer(r"([1-9])", raw_g):
        gens.add(int(m.group(1)))
    for m in re.finditer(r"([一二三四五六七八九])", raw_g):
        gens.add(_GEN_ZH_MAP[m.group(1)])
    # 逐条分类名匹配（按 52poke 真实复合分类名精准归属，彻底根除「白金地点」误命中「金地点」及「心金/魂银」误命中「银地点」）
    for raw_c in cats:
        c = re.sub(r"^(?:Category|分类|分類)\s*[:：]\s*", "", to_loc_simp(raw_c)).strip()
        if not c:
            continue
        if (
            any(k in c for k in ("红/绿/蓝", "红地点", "绿地点", "蓝地点", "皮卡丘地点"))
            and "Let's Go" not in c
            and not any(bad in c for bad in ("火红", "叶绿", "红宝石", "蓝宝石", "绿宝石"))
        ):
            gens.add(1)
        if (
            any(k in c for k in ("金/银/水晶", "金/银地点", "水晶版地点", "水晶地点"))
            or (
                any(k in c for k in ("金地点", "银地点"))
                and not any(bad in c for bad in ("白金", "心金", "魂银"))
            )
        ):
            gens.add(2)
        if any(k in c for k in ("红宝石", "蓝宝石", "绿宝石", "火红", "叶绿")) and not any(
            bad in c for bad in ("欧米加", "欧米伽", "阿尔法")
        ):
            gens.add(3)
        if any(k in c for k in ("钻石", "珍珠", "白金", "心金", "魂银")) and not any(
            bad in c for bad in ("晶灿钻石", "明亮珍珠")
        ):
            gens.add(4)
        if any(k in c for k in ("黑/白地点", "黑地点", "白地点", "黑2", "白2")):
            gens.add(5)
        if any(k in c for k in ("X/Y地点", "X地点", "Y地点", "欧米加", "欧米伽", "阿尔法")):
            gens.add(6)
        if any(k in c for k in ("太阳", "月亮", "究极之日", "究极之月", "Let's Go")):
            gens.add(7)
        if any(k in c for k in ("剑/盾地点", "剑地点", "盾地点", "晶灿钻石", "明亮珍珠", "阿尔宙斯")):
            gens.add(8)
        if any(k in c for k in ("朱/紫地点", "朱地点", "紫地点", "Z-A")):
            gens.add(9)
    if not gens:
        gens.update(_REGION_DEFAULT_GENS.get(region_id, []))
    return sorted(g for g in gens if 1 <= g <= 9)


# ---------------------------------------------------------------------------
# ZIM HTML 切片解析 Worker（野生宝可梦、道具、概要、捕虫大赛子页）
# ---------------------------------------------------------------------------
_W_ZIM: Archive | None = None
_W_NAME_TO_PID: dict[str, int] = {}
_W_ITEM_TO_ID: dict[str, str] = {}
_W_REDIRECTS: dict[str, str] = {}
_W_CANONICAL: set[str] = set()

_REGION_FORM_KW = (
    ("阿罗拉", "alola"), ("阿羅拉", "alola"),
    ("伽勒尔", "galar"), ("伽勒爾", "galar"),
    ("洗翠", "hisui"),
    ("帕底亚", "paldea"), ("帕底亞", "paldea"),
)


def _init_worker(
    zim_path: str,
    name_to_pid: dict[str, int],
    item_to_id: dict[str, str],
    redirects: dict[str, str],
    canonical: set[str],
) -> None:
    global _W_ZIM, _W_NAME_TO_PID, _W_ITEM_TO_ID, _W_REDIRECTS, _W_CANONICAL
    _W_ZIM = Archive(zim_path)
    _W_NAME_TO_PID = name_to_pid
    _W_ITEM_TO_ID = item_to_id
    _W_REDIRECTS = redirects
    _W_CANONICAL = canonical


def _read_zim_html(title: str) -> str | None:
    assert _W_ZIM is not None
    for path in (f"A/{title}", title):
        try:
            entry = _W_ZIM.get_entry_by_path(path)
            return bytes(entry.get_item().content).decode("utf-8", errors="ignore")
        except KeyError:
            continue
    return None


_CN_GEN_MAP = {
    "一": 1, "二": 2, "三": 3, "四": 4, "五": 5,
    "六": 6, "七": 7, "八": 8, "九": 9,
}
_GEN_NUM_RE = re.compile(r"第\s*([一二三四五六七八九1-9])\s*世代")
_SHORT_VER_TOKEN_MAP: dict[str, int] = {
    "ZA": 9, "Z-A": 9, "SV": 9,
    "SWSH": 8, "BDSP": 8, "PLA": 8, "SW": 8, "SH": 8, "BD": 8, "SP": 8,
    "USUM": 7, "US": 7, "UM": 7, "SM": 7, "LGPE": 7, "PE": 7,
    "ORAS": 6, "OR": 6, "AS": 6, "XY": 6, "X": 6, "Y": 6,
    "B2W2": 5, "BW": 5, "B2": 5, "W2": 5,
    "DPPT": 4, "DPT": 4, "DP": 4, "PT": 4, "HGSS": 4, "HG": 4, "SS": 4,
    "RSE": 3, "FRLG": 3, "RS": 3, "FR": 3, "LG": 3,
    "GSC": 2, "GS": 2,
    "RGBY": 1, "RGB": 1,
}


def _guess_gen_from_ver(ver_text: str, default_gens: list[int]) -> int:
    s = to_loc_simp(ver_text)
    if s:
        m_gen = _GEN_NUM_RE.search(s)
        if m_gen:
            tok = m_gen.group(1)
            return int(tok) if tok.isdigit() else _CN_GEN_MAP[tok]
        if any(k in s for k in ("传说Z-A", "传说 Z-A", "Z-A", "朱", "紫")):
            return 9
        if any(k in s for k in ("晶灿钻石", "明亮珍珠", "阿尔宙斯", "剑", "盾", "铠之孤岛", "冠之雪原")):
            return 8
        if any(k in s for k in ("究极之日", "究极之月", "太阳", "月亮", "Let's Go", "皮卡丘/伊布")):
            return 7
        if any(k in s for k in ("欧米加", "阿尔法", "ORAS")):
            return 6
        # 先判 Gen 4（避免「白金」命中单字「白」）与 Gen 3 长词（避免「红宝石/火红」等误命中）
        if any(k in s for k in ("钻石", "珍珠", "白金", "心金", "魂银")):
            return 4
        if any(k in s for k in ("黑2", "白2", "黑", "白")):
            return 5
        if any(k in s for k in ("红宝石", "蓝宝石", "绿宝石", "火红", "叶绿")):
            return 3
        if any(k in s for k in ("金", "银", "水晶")):
            return 2
        if any(k in s for k in ("红", "绿", "蓝", "皮卡丘", "黄")):
            return 1
        # 英文版本简称（仅匹配独立 token，防误伤普通英文单词）
        for m_tok in re.finditer(r"(?<![A-Za-z])(Z-A|ZA|SV|SwSh|BDSP|PLA|USUM|LGPE|ORAS|B2W2|DPPt|HGSS|FRLG|RGBY|DPt|RSE|GSC|RGB|BW|DP|Pt|XY|SM|US|UM|RS|GS|OR|AS|BD|SP|SW|SH|FR|LG|HG|SS|B2|W2|X|Y)(?![A-Za-z])", s, re.I):
            up = m_tok.group(1).upper()
            if up in _SHORT_VER_TOKEN_MAP:
                return _SHORT_VER_TOKEN_MAP[up]
        # 纯短代号面板（如 "S" / "M" / "R" / "E" / "S / M"）
        bare_tokens = [t.upper() for t in re.split(r"[\s/、,，·《》()（）]+", s) if t]
        if bare_tokens and all(len(t) <= 4 and t.isalpha() for t in bare_tokens):
            for t in bare_tokens:
                if t in _SHORT_VER_TOKEN_MAP:
                    return _SHORT_VER_TOKEN_MAP[t]
                if t in ("S", "M"):
                    return 7
                if t in ("R", "E"):
                    return 3
                if t in ("B", "W"):
                    return 5
    return default_gens[0] if default_gens else 1


_EXACT_VER_TOKENS = {
    "红", "绿", "蓝", "黄", "皮卡丘", "伊布",
    "金", "银", "水晶", "水晶版",
    "红宝石", "蓝宝石", "绿宝石", "火红", "叶绿",
    "钻石", "珍珠", "白金", "心金", "魂银",
    "黑", "白", "黑2", "白2",
    "X", "Y", "欧米加", "欧米伽", "阿尔法", "欧米加红宝石", "欧米伽红宝石", "阿尔法蓝宝石",
    "太阳", "月亮", "究极之日", "究极之月", "Let's", "Go", "Go！皮卡丘", "Go！伊布",
    "剑", "盾", "晶灿钻石", "明亮珍珠", "传说", "阿尔宙斯", "传说阿尔宙斯",
    "朱", "紫", "Z-A", "传说Z-A",
    "R", "S", "E", "G", "B", "Y", "C", "M", "W", "US", "UM", "OR", "AS", "BD", "SP", "DP", "Pt",
    "SW", "SH", "FR", "LG", "HG", "SS", "B2", "W2", "ZA", "SV", "RSE", "FRLG", "GSC", "RGB", "RGBY",
    "DPPt", "DPt", "HGSS", "BW", "B2W2", "XY", "ORAS", "SM", "USUM", "LGPE", "SwSh", "BDSP", "PLA",
}


def _has_explicit_ver_signal(text: str) -> bool:
    """判断文本是否自带明确世代或游戏版本标记（避免 白丘车站/黄金市 等颜色字地名误判世代）。"""
    s = to_loc_simp(text)
    if not s:
        return False
    if _GEN_NUM_RE.search(s):
        return True
    if any(k in s for k in (
        "传说Z-A", "传说 Z-A", "Z-A", "朱/紫", "朱 紫", "晶灿钻石", "明亮珍珠", "阿尔宙斯",
        "剑/盾", "剑 盾", "究极之日", "究极之月", "太阳/月亮", "太阳 月亮", "Let's Go", "LGPE",
        "欧米加", "欧米伽", "阿尔法", "ORAS", "钻石", "珍珠", "白金", "心金", "魂银",
        "黑2", "白2", "红宝石", "蓝宝石", "绿宝石", "火红", "叶绿", "水晶", "皮卡丘",
        "《", "》",
    )):
        return True
    if re.search(r"(?<![A-Za-z])(Z-A|SV|SwSh|BDSP|PLA|USUM|LGPE|ORAS|B2W2|DPPt|HGSS|FRLG|RGBY|DPt|RSE|GSC|RGB|BW|DP|Pt|XY|SM|US|UM|RS|GS|OR|AS|BD|SP)(?![A-Za-z])", s):
        return True
    bare_tokens = [t for t in re.split(r"[\s/、,，·!！()（）]+", s) if t]
    if bare_tokens and all(t in _EXACT_VER_TOKENS for t in bare_tokens):
        return True
    return False


def _detect_form_key(text: str, a_titles: list[str]) -> str | None:
    blob = " ".join([text, *a_titles])
    for kw, fk in _REGION_FORM_KW:
        if kw in blob:
            return fk
    if "夜晚" in blob and "鬃岩狼人" in blob:
        return "midnight"
    if "黄昏" in blob and "鬃岩狼人" in blob:
        return "dusk"
    return None


def _normalize_item_bucket(name_zh: str, cond: str, hdr_ctx: str, icon_hint: str = "") -> str:
    if name_zh.startswith("招式学习器") or name_zh.startswith("招式记录") or name_zh.startswith("秘传学习器") or re.search(r"\b(?:TM|HM|TR)\d+\b", name_zh):
        return "tm"
    hint = icon_hint.strip()
    if hint:
        if any(k in hint for k in ("购买", "购入", "商店", "出售", "兑换", "百货")):
            return "shop"
        if any(k in hint for k in ("赠送", "给予", "交换", "奖励", "奖品", "对战", "抽奖", "npc", "NPC")):
            return "npc"
        if any(k in hint for k in ("隐藏", "拾取", "捡", "精灵球", "摇", "落", "闪光点", "树果", "挖掘", "钓鱼")):
            return "pickup"
    ctx = f"{cond} {hdr_ctx}"
    if any(k in ctx for k in ("商店", "购买", "购入", "百货", "小卖部", "瓦特", "BP", "兑换", "出售", "代币", "贩卖机", "售货")):
        return "shop"
    if any(k in ctx for k in ("赠送", "给予", "给的", "对话", "打败", "击败", "奖励", "奖品", "博士", "NPC", "老师", "少女", "大叔", "老人", "小女孩", "男孩", "交换", "抽奖", "展示")):
        return "npc"
    if any(k in ctx for k in ("隐藏", "精灵球", "地上", "角落", "草丛", "拾取", "捡", "树果", "摇", "水面", "碎岩", "洞", "死胡同", "灌木", "墙壁", "出口", "入口", "附近", "尽头", "岸边", "海边", "水下", "岩石", "草地")):
        return "pickup"
    return "other"


_ITEM_FOOTER_RE = re.compile(
    r"(不计一次性购买|购买10个或以上|注：|说明：|本表列出|以上道具|可通过.*重复获得|在.*中可以)"
)
_PRICE_TEXT_RE = re.compile(
    r"(?:[\$￥₽]\s*\d|\d[\d,]*\s*(?:[\$￥₽]|BP|LP|FP|代币|极巨矿石|极矿石|神秘碎片|谜之碎片[SL]?|树果粉末|粉末|竞技点数|里程点数|矿石|碎片|点数|元|金币|(?<![A-Za-z])[WP](?![A-Za-z]))|(?:BP|LP|FP)\s*\d)",
    re.I,
)
_BARE_NUM_RE = re.compile(r"^[\d,]+$")
_POKEMON_PRIZE_RE = re.compile(r"[（(]\s*Lv\.?\s*\d+\s*[）)]", re.I)


def _format_price_text(raw: str) -> str:
    s = to_loc_simp(raw).replace(" ", "").replace("\xa0", "")
    if not s or s in ("—", "-", "无", "免费"):
        return ""
    # 折叠重复货币符号（防 ₽₽ / $$）
    s = re.sub(r"[\$￥₽]{2,}", "₽", s)
    m_dollar = re.match(r"^[\$￥₽]([\d,]+)$", s)
    if m_dollar:
        return f"₽{m_dollar.group(1)}"
    m_dollar_tail = re.match(r"^([\d,]+)[\$￥₽]$", s)
    if m_dollar_tail:
        return f"₽{m_dollar_tail.group(1)}"
    s = s.replace("$", "₽").replace("￥", "₽")
    s = re.sub(r"₽{2,}", "₽", s)
    m_num_cur = re.match(
        r"^([\d,]+)(BP|LP|FP|W|P|代币|极巨矿石|极矿石|神秘碎片|谜之碎片[SL]?|树果粉末|粉末|矿石|碎片|点数|竞技点数|里程点数|元|金币)$",
        s,
        re.I,
    )
    if m_num_cur:
        num = m_num_cur.group(1)
        cur = m_num_cur.group(2)
        if cur == "元" or cur == "金币":
            return f"₽{num}"
        if cur == "树果粉末":
            cur = "粉末"
        elif cur == "竞技点数" or cur == "里程点数":
            cur = "P"
        elif cur == "极巨矿石":
            cur = "极矿石"
        elif cur.isascii():
            cur = cur.upper()
        return f"{num} {cur}"
    return re.sub(r"₽{2,}", "₽", to_loc_simp(raw).replace("$", "₽").replace("￥", "₽")).strip()[:28]


def _extract_icon_hints_from_cells(cells: list[Tag | None], cols: list[int]) -> str:
    hints: list[str] = []
    seen_tags: set[int] = set()
    for ci in cols:
        if ci >= len(cells) or cells[ci] is None:
            continue
        cell = cells[ci]
        if id(cell) in seen_tags:
            continue
        seen_tags.add(id(cell))
        txt = to_loc_simp(cell.get_text(" ", strip=True))
        if txt:
            continue
        for a in cell.find_all("a"):
            t = to_loc_simp(a.get("title") or "")
            if t and not t.startswith("File:") and not t.startswith("文件:") and not t.startswith("檔案:"):
                hints.append(t)
        for img in cell.find_all("img"):
            alt = to_loc_simp(img.get("alt") or "")
            if alt and not alt.lower().endswith((".png", ".gif", ".webp", ".jpg")):
                hints.append(alt)
    return " ".join(hints)


def _join_unique_cell_texts(cells: list[Tag | None], cols: list[int]) -> str:
    parts: list[str] = []
    seen_tags: set[int] = set()
    for ci in cols:
        if ci >= len(cells) or cells[ci] is None:
            continue
        cell = cells[ci]
        if id(cell) in seen_tags:
            continue
        seen_tags.add(id(cell))
        txt = to_loc_simp(cell.get_text(" ", strip=True))
        if txt and txt not in parts:
            parts.append(txt)
    return " ".join(parts).strip()


def _extract_toggle_tab_labels(outer_tbl: Tag) -> dict[str, str]:
    """解析 52poke 友好商店/道具切换表第 1 行中的 `1標/2標...` 到中文版本名映射。"""
    labels: dict[str, list[str]] = defaultdict(list)
    tb = outer_tbl.find("tbody", recursive=False) or outer_tbl
    first_tr = tb.find("tr", recursive=False)
    if not first_tr:
        return {}
    for td in first_tr.find_all(["td", "th"]):
        cls = td.get("class") or []
        if "內標" not in cls and "内标" not in cls:
            continue
        tab_key = next((c for c in cls if re.match(r"^\d+[標标]$", c)), None)
        if not tab_key:
            continue
        txt = to_loc_simp(td.get_text(" ", strip=True))
        if txt and txt not in labels[tab_key]:
            labels[tab_key].append(txt)
    return {k: " / ".join(v) for k, v in labels.items()}


def _clean_item_name_for_lookup(raw_nm: str) -> tuple[str, str, str]:
    """返回 (展示名, 查 itemId 用的基础名, 尾缀数量或星号标记)。"""
    s = re.sub(r"\s+", " ", to_loc_simp(raw_nm)).strip()
    s = re.sub(r"\s*([（(])\s*", r"\1", s)
    s = re.sub(r"\s*([）)])\s*", r"\1", s)
    s = re.sub(r"\s*\*\s*", "", s).strip()
    # 移除紧邻道具名后的 ×3 等数量以便反查 itemId
    base = re.sub(r"\s*[×xX]\s*\d+\s*$", "", s).strip()
    base = re.sub(r"[（(][^）)]*[）)]", "", base).strip()
    return s, base, ""


def _parse_tm_info_from_name(raw_nm: str) -> tuple[str | None, str | None]:
    """返回 (tmCode, moveNameZh)；例如 '招式学习器10（觉醒力量）' -> ('TM10', '觉醒力量')。"""
    s = to_loc_simp(raw_nm)
    code: str | None = None
    m_tm = re.search(r"招式学习器\s*(\d+)", s)
    if m_tm:
        code = f"TM{m_tm.group(1).zfill(2)}"
    else:
        m_tr = re.search(r"招式记录\s*(\d+)", s)
        if m_tr:
            code = f"TR{m_tr.group(1).zfill(2)}"
        else:
            m_hm = re.search(r"秘传学习器\s*(\d+)", s)
            if m_hm:
                code = f"HM{m_hm.group(1).zfill(2)}"
    if not code:
        return None, None
    move_nm: str | None = None
    m_mv = re.search(r"[（(]([^（）()]+)[）)]", s)
    if m_mv:
        cand = m_mv.group(1).strip()
        if cand and not re.search(r"^(?:Lv|第\d|需要|限|×\d)", cand, re.I) and len(cand) <= 20:
            move_nm = cand
    return code, move_nm


def _parse_tm_code_from_name(raw_nm: str) -> str | None:
    return _parse_tm_info_from_name(raw_nm)[0]


_SHOP_NOISE_KW = (
    "服装一览", "时装店", "时装", "发饰", "服装店", "饮品列表", "餐点", "美发",
    "发型", "发色", "刘海", "咖啡", "座位区", "用餐价格", "对战次数", "宝可梦巢穴",
    "圆庆币", "店铺星等", "调查请求", "赞助BP", "收购的贵重道具", "概率", "几率",
)


def _is_shop_noise_ctx(text: str) -> bool:
    s = to_loc_simp(text)
    if not s:
        return False
    if any(k in s for k in _SHOP_NOISE_KW):
        return True
    if "训练家" in s and not any(ok in s for ok in ("训练家学校", "训练家之丘", "训练家广场")):
        return True
    return False


def _extract_currency_from_cell(cell: Tag) -> str:
    """从纯数字价格单元格的 <a>/<img> 元数据提取图标货币（如 谜之碎片S / 极矿石）。"""
    hints: list[str] = []
    for a in cell.find_all("a"):
        t = to_loc_simp(a.get("title") or "")
        if t and not t.startswith(("File:", "文件:", "檔案:")):
            hints.append(t)
    for img in cell.find_all("img"):
        alt = to_loc_simp(img.get("alt") or "")
        if alt and not alt.lower().endswith((".png", ".gif", ".webp", ".jpg")):
            hints.append(alt)
    blob = " ".join(hints)
    if "谜之碎片S" in blob or "神秘碎片S" in blob:
        return "谜之碎片S"
    if "谜之碎片L" in blob or "神秘碎片L" in blob:
        return "谜之碎片L"
    if "谜之碎片" in blob or "神秘碎片" in blob:
        return "神秘碎片"
    if "极矿石" in blob or "极巨矿石" in blob:
        return "极矿石"
    if "铠甲矿石" in blob:
        return "铠甲矿石"
    if "树果粉末" in blob or "粉末" in blob:
        return "粉末"
    if "瓦特" in blob:
        return "W"
    if "对战点数" in blob or "BP" in blob:
        return "BP"
    if "竞技点数" in blob or "里程点数" in blob:
        return "P"
    if "代币" in blob:
        return "代币"
    if "LP" in blob:
        return "LP"
    return ""


def _infer_bare_currency(
    price_cell: Tag,
    num_s: str,
    ctx_blob: str,
    table_has_dollar: bool,
    page_title: str,
) -> str:
    cur = _extract_currency_from_cell(price_cell)
    if cur:
        return f"{num_s} {cur}"
    if "里程中心" in ctx_blob:
        return f"{num_s} P"
    if "玫瑰公园" in page_title or "玫瑰公园" in ctx_blob:
        return f"{num_s} 神秘碎片"
    if "极巨巢穴" in page_title or "极巨巢穴" in ctx_blob:
        return f"{num_s} 极矿石"
    if "瓦特商店" in ctx_blob:
        return f"{num_s} W"
    if table_has_dollar or any(
        k in ctx_blob for k in ("友好商店", "秘密力量俱乐部商店", "超值超市", "俱乐部商店", "百货", "自动贩卖机", "出售", "商店", "市场", "露天市场", "薰香", "中药店", "花店", "石头馆")
    ):
        return f"₽{num_s}"
    return ""


def _is_leaf_mart_card(tbl: Tag) -> bool:
    if tbl.find("table"):
        return False
    trs = tbl.find_all("tr")
    if not (1 <= len(trs) <= 3):
        return False
    txt = to_loc_simp(tbl.get_text(" ", strip=True))
    return bool(txt and _PRICE_TEXT_RE.search(txt))


def _parse_shop_tables_from_html(
    sec_html: str,
    sec_title: str,
    default_gens: list[int],
    source_sub_page: str | None = None,
    page_title: str = "",
) -> tuple[list[dict[str, Any]], bool]:
    """解析 52poke 商店章节（友好商店切换表、重要地点/宝可梦中心/百货大楼柜台嵌套商品卡片表）。"""
    soup = BeautifulSoup(sec_html, "lxml")
    entries: list[dict[str, Any]] = []
    has_table = False
    seen: set[tuple[Any, ...]] = set()
    cur_h3 = ""
    cur_h4 = ""
    pt_simp = to_loc_simp(page_title)

    top_nodes = soup.find_all(["h3", "h4", "table"])
    for node in top_nodes:
        if node.name == "h3":
            cur_h3 = to_loc_simp(node.get_text(" ", strip=True))
            cur_h4 = ""
            continue
        if node.name == "h4":
            cur_h4 = to_loc_simp(node.get_text(" ", strip=True))
            continue
        if node.find_parent("table"):
            continue

        cur_sub = " · ".join(x for x in (cur_h3, cur_h4) if x) or sec_title
        cls_blob = " ".join(node.get("class") or [])
        if "hvlist" in cls_blob or "rdlist" in cls_blob:
            continue
        if _is_shop_noise_ctx(cur_h4) or _is_shop_noise_ctx(cur_h3):
            continue

        # 跳过不含子表的平面表格（交给平面兑换/价格表解析器处理）
        leaf_tables = [t for t in node.find_all("table") if not t.find("table")]
        if not leaf_tables and not _is_leaf_mart_card(node):
            continue

        # 判断外层表是否包含任意美元价格卡（用于修复同表漏标 $ 的纯裸数字卡）
        check_leaves = leaf_tables if leaf_tables else [node]
        table_has_dollar = any(
            bool(re.search(r"[\$￥₽]\s*\d", to_loc_simp(lt.get_text(" ", strip=True))))
            for lt in check_leaves
        )
        # 若表头疑似时装/发饰/餐点/饮品/收购价，直接跳过
        outer_head = to_loc_simp(node.get_text(" ", strip=True)[:120])
        if any(k in outer_head for k in ("商标", "花色", "用餐价格", "收购的贵重道具", "发色", "刘海", "座位区")):
            continue

        tab_labels = _extract_toggle_tab_labels(node)
        tb = node.find("tbody", recursive=False) or node
        outer_trs = tb.find_all("tr", recursive=False)

        # 遍历每个版本面板 tr（无 toggle 时整个 table 当成一个面板）
        if tab_labels:
            panel_groups: list[tuple[str, list[Tag]]] = []
            for tr in outer_trs[1:]:
                cls = tr.get("class") or []
                tab_key = next((c for c in cls if re.match(r"^\d+[標标]$", c)), None)
                ver_label = tab_labels.get(tab_key or "", "")
                panel_groups.append((ver_label, [tr]))
        else:
            # 若整个外层 table 本身就是一张单品卡片
            if not leaf_tables and _is_leaf_mart_card(node):
                panel_groups = [("", [node])]
            else:
                panel_groups = [("", outer_trs)]

        for ver_label, tr_group in panel_groups:
            cur_counter = ""
            cur_panel_ver = ""
            for tr in tr_group:
                # 若 tr 本身是单品卡片表则直接处理
                if tr.name == "table":
                    sub_items: list[Tag] = [tr]
                else:
                    direct_ths = tr.find_all("th", recursive=False)
                    if direct_ths and not tr.find("table"):
                        th_txt = to_loc_simp(direct_ths[0].get_text(" ", strip=True))
                        if th_txt and len(th_txt) <= 48 and not _JUNK_RE.search(th_txt) and not _PRICE_TEXT_RE.search(th_txt):
                            if _has_explicit_ver_signal(th_txt):
                                cur_panel_ver = th_txt
                            else:
                                cur_panel_ver = ""
                            cur_counter = th_txt
                        continue
                    sub_items = tr.find_all(["th", "table"])

                for el in sub_items:
                    if el.name == "th":
                        # 跳过商品卡片内部的 th
                        if el.find_parent("table") is not node and not el.find_parent("table").find("table"):
                            continue
                        th_txt = to_loc_simp(el.get_text(" ", strip=True))
                        if th_txt and len(th_txt) <= 48 and not _JUNK_RE.search(th_txt) and not _PRICE_TEXT_RE.search(th_txt):
                            if _has_explicit_ver_signal(th_txt):
                                cur_panel_ver = th_txt
                            else:
                                # 无版本信号的新柜台标题清空旧的局部面板版本（如 可霓可市 中药店/招式学习器卖场）
                                cur_panel_ver = ""
                            cur_counter = th_txt
                        continue
                    # 只处理叶子级嵌套商品卡片（含 1~3 行，且自身不再包含 table）
                    if el.find("table"):
                        continue
                    card_trs = el.find_all("tr")
                    if not (1 <= len(card_trs) <= 3):
                        continue
                    card_txt = to_loc_simp(el.get_text(" ", strip=True))
                    if not card_txt:
                        continue
                    # 若是黑名单子柜台（如 时装店/发饰/用餐）跳过
                    if _is_shop_noise_ctx(cur_counter):
                        continue

                    # 识别商品名与价格单元格（支持含货币符号及纯裸数字 Mart 卡）
                    raw_nm = ""
                    price_raw = ""
                    price_cell: Tag | None = None
                    bare_candidates: list[tuple[str, Tag]] = []
                    for ct in card_trs:
                        for c in ct.find_all(["td", "th"], recursive=False):
                            ctxt = to_loc_simp(c.get_text(" ", strip=True))
                            if not ctxt:
                                continue
                            if _PRICE_TEXT_RE.search(ctxt) and not price_raw:
                                price_raw = ctxt
                                price_cell = c
                            elif _BARE_NUM_RE.match(ctxt.replace(" ", "")) and raw_nm:
                                bare_candidates.append((ctxt.replace(" ", ""), c))
                            elif not raw_nm:
                                raw_nm = ctxt
                    if not raw_nm:
                        continue

                    # 过滤 玉虹游戏城 等奖品兑换中的宝可梦奖品（如 凯西(Lv.9) 180 代币）
                    if _POKEMON_PRIZE_RE.search(raw_nm) or _POKEMON_PRIZE_RE.search(card_txt):
                        continue

                    has_unlock_star = "*" in raw_nm
                    display_nm, lookup_base, _ = _clean_item_name_for_lookup(raw_nm)
                    if not display_nm or _JUNK_RE.search(display_nm) or len(display_nm) > 60:
                        continue
                    if display_nm in ("左窗口", "中窗口", "右窗口", "宝可梦"):
                        continue

                    # 二次防漏：奖品兑换/代币卡中纯宝可梦名（不在 items.json 也不是 TM）
                    tm_code, tm_move = _parse_tm_info_from_name(display_nm)
                    item_id = _W_ITEM_TO_ID.get(display_nm) or _W_ITEM_TO_ID.get(lookup_base)
                    if ("奖品" in sec_title or "代币" in card_txt) and not item_id and not tm_code and lookup_base in _W_NAME_TO_PID:
                        continue

                    ctx_blob = " ".join(x for x in (pt_simp, sec_title, cur_h3, cur_h4, cur_counter) if x)
                    price_fmt = ""
                    if price_raw:
                        price_fmt = _format_price_text(price_raw)
                        # 若卡片写的是纯数字+"代币"等以外的异常格式但有图标提示则补齐
                        if _BARE_NUM_RE.match(price_fmt) and price_cell is not None:
                            price_fmt = _infer_bare_currency(price_cell, price_fmt, ctx_blob, table_has_dollar, pt_simp)
                    elif bare_candidates:
                        num_s, pcell = bare_candidates[-1]
                        price_fmt = _infer_bare_currency(pcell, num_s, ctx_blob, table_has_dollar, pt_simp)
                    if not price_fmt:
                        continue
                    # 防止残留纯裸数字混入商店价
                    if _BARE_NUM_RE.match(price_fmt):
                        continue
                    has_table = True

                    # 按 cur_panel_ver/cur_counter → ver_label → cur_h4 → cur_h3 → default_gens 推断世代与真实版本标签
                    ver_src = ""
                    for cand in (cur_panel_ver, cur_counter, ver_label, cur_h4, cur_h3):
                        if cand and cand != sec_title and _has_explicit_ver_signal(cand):
                            ver_src = cand
                            break
                    if not ver_src:
                        ver_src = ver_label if (ver_label and ver_label != sec_title) else ""

                    gen = _guess_gen_from_ver(ver_src, default_gens) if (ver_src and _has_explicit_ver_signal(ver_src)) else (default_gens[0] if default_gens else 1)
                    ver_clean = ver_src.strip("《》 ") if ver_src else ""
                    if not ver_clean:
                        ver_clean = " / ".join(f"第{g}世代" for g in default_gens[:2]) if default_gens else ""

                    # 拼装自然可读的 h3/h4/柜台 备注（去重）
                    cond_parts: list[str] = []
                    for cp in (cur_h3, cur_h4, cur_counter):
                        cp_c = cp.strip()
                        if not cp_c or cp_c == sec_title or len(cp_c) > 40:
                            continue
                        # 纯版本标头不重复塞入 condition（如 "《太阳/月亮》" 已进 versions）
                        if cp_c == ver_src and re.match(r"^《[^《》]+》$", cp_c):
                            continue
                        if cp_c not in cond_parts:
                            cond_parts.append(cp_c)
                    if has_unlock_star:
                        cond_parts.append("随剧情/徽章解锁")
                    cond_str = " · ".join(cond_parts)[:140]

                    bucket = "tm" if tm_code else "shop"
                    sig = (display_nm, bucket, gen, ver_clean[:40], cond_str[:48], price_fmt, source_sub_page or "")
                    if sig in seen:
                        continue
                    seen.add(sig)
                    rec: dict[str, Any] = {
                        "nameZh": display_nm[:60],
                        "bucket": bucket,
                        "gen": gen,
                        "versions": ver_clean[:40],
                        "price": price_fmt,
                    }
                    if item_id:
                        rec["itemId"] = item_id
                    if tm_code:
                        rec["tmCode"] = tm_code
                    if tm_move:
                        rec["moveNameZh"] = tm_move
                    if cond_str:
                        rec["condition"] = cond_str
                    if source_sub_page:
                        rec["sourceSubPage"] = source_sub_page
                    entries.append(rec)

    return entries, has_table


def _parse_flat_exchange_tables_from_html(
    sec_html: str,
    sec_title: str,
    default_gens: list[int],
    source_sub_page: str | None = None,
    page_title: str = "",
) -> tuple[list[dict[str, Any]], bool]:
    """解析高价值平面兑换/价格表（树果粉末、巨蛋双币/竞技商店、雪中溪谷招式记录瓦特表、石头馆、滨海市场、碎片换树果、对战城塞函件）。"""
    soup = BeautifulSoup(sec_html, "lxml")
    entries: list[dict[str, Any]] = []
    has_table = False
    seen: set[tuple[Any, ...]] = set()
    cur_h3 = ""
    cur_h4 = ""
    pt_simp = to_loc_simp(page_title)

    for node in soup.find_all(["h3", "h4", "table"]):
        if node.name == "h3":
            cur_h3 = to_loc_simp(node.get_text(" ", strip=True))
            cur_h4 = ""
            continue
        if node.name == "h4":
            cur_h4 = to_loc_simp(node.get_text(" ", strip=True))
            continue
        # 仅跳过含嵌套表的外层布局表（允许在 雪中溪谷 等外层商店容器内的平面子表被正常解析！）
        if node.find("table"):
            continue
        if _is_leaf_mart_card(node):
            continue
        cls_blob = " ".join(node.get("class") or [])
        if "hvlist" in cls_blob or "rdlist" in cls_blob:
            continue
        if _is_shop_noise_ctx(cur_h3) or _is_shop_noise_ctx(cur_h4):
            continue

        grid = expand_table_grid(node, skip_hidden=True)
        if len(grid) < 2:
            continue
        hdr0 = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[0][1]]
        hdr0_blob = " ".join(hdr0)
        hdr1 = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[1][1]] if len(grid) >= 2 else []
        hdr1_blob = " ".join(hdr1)

        # 严格拦截噪声表头（服装/时装/发饰/饮品/餐点/美发/餐厅对战/收购价/概率/积分/黑色市混合表）
        if any(k in hdr0_blob for k in ("商标", "花色", "发色", "刘海", "座位区", "用餐价格", "收购的贵重道具", "所需盒中宝可梦数", "基础点数", "奖励BP", "赞助BP", "奖金")):
            continue
        if "道具" in hdr0_blob and any(k in hdr0_blob for k in ("几率", "概率", "机率")):
            continue

        ctx_label = " · ".join(x for x in (cur_h3, cur_h4) if x and x != sec_title)
        gen_ctx = _guess_gen_from_ver(ctx_label, default_gens) if (ctx_label and _has_explicit_ver_signal(ctx_label)) else (default_gens[0] if default_gens else 1)

        def _emit(
            name_zh: str,
            bucket: str,
            gen_v: int,
            ver_v: str,
            price_v: str,
            cond_v: str,
            tm_code: str | None = None,
            move_nm: str | None = None,
        ) -> None:
            nonlocal has_table
            disp, base, _ = _clean_item_name_for_lookup(name_zh)
            if not disp or _JUNK_RE.search(disp) or len(disp) > 60:
                return
            item_id = _W_ITEM_TO_ID.get(disp) or _W_ITEM_TO_ID.get(base)
            sig = (disp, bucket, gen_v, ver_v[:36], cond_v[:48], price_v, source_sub_page or "")
            if sig in seen:
                return
            seen.add(sig)
            has_table = True
            rec: dict[str, Any] = {
                "nameZh": disp[:60],
                "bucket": bucket,
                "gen": gen_v,
                "versions": ver_v[:40],
            }
            if price_v:
                rec["price"] = price_v
            if item_id:
                rec["itemId"] = item_id
            if tm_code:
                rec["tmCode"] = tm_code
            if move_nm:
                rec["moveNameZh"] = move_nm
            if cond_v:
                rec["condition"] = cond_v[:140]
            if source_sub_page:
                rec["sourceSubPage"] = source_sub_page
            entries.append(rec)

        # 1) 树果粉末兑换表（凯那市 / 华蓝市）：兑换的道具 | 所需粉末的数量
        if "兑换的道具" in hdr0_blob and "粉末" in hdr0_blob:
            ver_p = "绿宝石" if "凯那" in pt_simp else ("火红 / 叶绿" if "华蓝" in pt_simp else "")
            gen_p = 3 if ver_p else gen_ctx
            for _tr, cells in grid[1:]:
                txts = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in cells]
                nm = next((t for t in txts[:-1] if t and not _BARE_NUM_RE.match(t)), "")
                num = txts[-1].replace(" ", "") if txts else ""
                if nm and _BARE_NUM_RE.match(num):
                    cond_p = f"{ctx_label} · 树果粉末兑换" if ctx_label else "树果粉末兑换"
                    _emit(nm, "shop", gen_p, ver_p, f"{num} 粉末", cond_p)
            continue

        # 2) 雪中溪谷 招式记录瓦特表：编号 | 招式 | 属性 | 分类 | 威力 | 命中 | PP | 所需瓦特
        if "编号" in hdr0_blob and "招式" in hdr0_blob and "瓦特" in hdr0_blob:
            w_col = next((i for i, h in enumerate(hdr0) if "瓦特" in h), -1)
            n_col = next((i for i, h in enumerate(hdr0) if "编号" in h), 0)
            m_col = next((i for i, h in enumerate(hdr0) if "招式" in h), 1)
            for _tr, cells in grid[1:]:
                if max(w_col, n_col, m_col) >= len(cells):
                    continue
                num = to_loc_simp(cells[n_col].get_text(" ", strip=True)) if cells[n_col] else ""
                mv = to_loc_simp(cells[m_col].get_text(" ", strip=True)) if cells[m_col] else ""
                wt = to_loc_simp(cells[w_col].get_text(" ", strip=True)) if cells[w_col] else ""
                if not (num.isdigit() and mv and wt):
                    continue
                tr_code = f"TR{num.zfill(2)}"
                pf = _format_price_text(wt)
                if pf:
                    _emit(f"{tr_code} {mv}", "tm", 8, "剑 / 盾", pf, ctx_label or "瓦特商店 · 普通商品", tm_code=tr_code, move_nm=mv)
            continue

        # 3) 巨蛋自动贩卖机双币种表：饮料 | 价格 -> 零用钱 | 竞技点数
        if "饮料" in hdr0_blob and "零用钱" in hdr1_blob and "竞技点数" in hdr1_blob:
            for _tr, cells in grid[2:]:
                txts = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in cells]
                nm = next((t for t in txts if t and not _PRICE_TEXT_RE.search(t) and not _BARE_NUM_RE.match(t)), "")
                prices = [t for t in txts if t and _PRICE_TEXT_RE.search(t)]
                if not nm or not prices:
                    continue
                for pr in prices:
                    pf = _format_price_text(pr)
                    if not pf:
                        continue
                    sub_note = "竞技点数兑换" if pf.endswith(" P") else "零用钱购买"
                    cond_d = f"{ctx_label} · {sub_note}" if ctx_label else sub_note
                    _emit(nm, "shop", 4, "心金 / 魂银", pf, cond_d)
            continue

        # 4) 巨蛋竞技商店：道具 | 价格 | 星期
        if "道具" in hdr0_blob and "价格" in hdr0_blob and "星期" in hdr0_blob:
            day_col = next((i for i, h in enumerate(hdr0) if "星期" in h), -1)
            pr_col = next((i for i, h in enumerate(hdr0) if "价格" in h), -1)
            for _tr, cells in grid[1:]:
                if max(day_col, pr_col) >= len(cells):
                    continue
                txts = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in cells]
                pr = txts[pr_col] if pr_col >= 0 else ""
                dy = txts[day_col] if day_col >= 0 else ""
                nm = next((txts[i] for i in range(len(txts)) if i not in (day_col, pr_col) and txts[i]), "")
                pf = _format_price_text(pr)
                if nm and pf:
                    cond_d = " · ".join(x for x in (ctx_label or "竞技商店", dy) if x)
                    _emit(nm, "shop", 4, "心金 / 魂银", pf, cond_d)
            continue

        # 5) 石头馆进化石时髦度价格表：进化石 | 价格 | 版本 + 时髦度10..255
        if "进化石" in hdr0_blob and "时髦度" in hdr1_blob:
            for _tr, cells in grid[2:]:
                txts = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in cells]
                nm = txts[0] if txts else ""
                if not nm or nm in ("进化石",):
                    continue
                ver_v = txts[-1] if txts and _has_explicit_ver_signal(txts[-1]) else "X / Y"
                nums: list[int] = []
                for t in txts[1:-1]:
                    m_d = re.search(r"[\$￥₽]\s*([\d,]+)", t)
                    if m_d:
                        nums.append(int(m_d.group(1).replace(",", "")))
                if not nums:
                    continue
                lo, hi = min(nums), max(nums)
                pf = f"₽{lo:,}~{hi:,}" if lo != hi else f"₽{lo:,}"
                cond_s = f"{ctx_label} · 随X/Y时髦度调价" if ctx_label else "石头馆 · 随X/Y时髦度调价"
                _emit(nm, "shop", 6, ver_v, pf, cond_s)
            continue

        # 6) 滨海市场：星期 | 种类 | 图 | 价格（元）
        if "星期" in hdr0_blob and "种类" in hdr0_blob and "价格" in hdr0_blob:
            day_col = next((i for i, h in enumerate(hdr0) if "星期" in h), 0)
            kind_col = next((i for i, h in enumerate(hdr0) if "种类" in h), 1)
            pr_col = next((i for i, h in enumerate(hdr0) if "价格" in h), -1)
            start_r = 2 if len(grid) >= 2 and all(len(x) <= 2 for x in hdr1 if x) else 1
            for _tr, cells in grid[start_r:]:
                if max(day_col, kind_col, pr_col) >= len(cells):
                    continue
                day_v = to_loc_simp(cells[day_col].get_text(" ", strip=True)) if cells[day_col] else ""
                nm = to_loc_simp(cells[kind_col].get_text(" ", strip=True)) if cells[kind_col] else ""
                pr_v = to_loc_simp(cells[pr_col].get_text(" ", strip=True)).replace(" ", "") if cells[pr_col] else ""
                if not nm or not _BARE_NUM_RE.match(pr_v):
                    continue
                cond_m = " · ".join(x for x in (ctx_label or "滨海市场", day_v) if x)
                _emit(nm, "shop", 4, "钻石 / 珍珠 / 白金", f"₽{pr_v}", cond_m)
            continue

        # 7) 碎片换树果表（桔梗市 / 浅红市）：碎片 | 树果组 | 树果
        if "碎片" in hdr0_blob and "树果组" in hdr0_blob and "树果" in hdr0_blob:
            sh_col = next((i for i, h in enumerate(hdr0) if "碎片" in h), 0)
            grp_col = next((i for i, h in enumerate(hdr0) if "树果组" in h or "树果分组" in h), 1)
            for _tr, cells in grid[1:]:
                if sh_col >= len(cells) or not cells[sh_col]:
                    continue
                shard = to_loc_simp(cells[sh_col].get_text(" ", strip=True))
                if not shard or "碎片" not in shard:
                    continue
                for ci in range(len(cells)):
                    if ci in (sh_col, grp_col) or cells[ci] is None:
                        continue
                    berry = to_loc_simp(cells[ci].get_text(" ", strip=True))
                    if berry and "果" in berry and len(berry) <= 12:
                        cond_b = f"{ctx_label} · 碎片兑换树果" if ctx_label else "碎片兑换树果"
                        _emit(berry, "shop", 4, "心金 / 魂银", f"1 {shard}", cond_b)
            continue

        # 8) 对战城塞函件表：函件 | 效果 | 价格 | 爵位
        if "函件" in hdr0_blob and "价格" in hdr0_blob and "爵位" in hdr0_blob:
            rk_col = next((i for i, h in enumerate(hdr0) if "爵位" in h), -1)
            pr_col = next((i for i, h in enumerate(hdr0) if "价格" in h), -1)
            for _tr, cells in grid[1:]:
                txts = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in cells]
                nm = txts[0] if txts else ""
                pr = txts[pr_col] if 0 <= pr_col < len(txts) else ""
                rk = txts[rk_col] if 0 <= rk_col < len(txts) else ""
                pf = _format_price_text(pr)
                if nm and pf:
                    cond_w = " · ".join(x for x in ("对战城塞", rk) if x)
                    _emit(nm, "shop", 6, "X / Y", pf, cond_w)
            continue

    return entries, has_table


def _slice_h2_sections(html: str, wanted_keywords: tuple[str, ...] | None = None) -> tuple[str, list[tuple[str, str]]]:
    """用正则按 <h2> 快速切片；wanted_keywords 为 None 时返回全部章节供黑名单模式路由。"""
    h2_iter = list(re.finditer(r"<h2[^>]*>(.*?)</h2>", html, re.S | re.I))
    intro = html[: h2_iter[0].start()] if h2_iter else html[:12000]
    sections: list[tuple[str, str]] = []
    for idx, m in enumerate(h2_iter):
        heading_clean = to_loc_simp(re.sub(r"<[^>]+>", "", m.group(1)))
        start = m.end()
        end = h2_iter[idx + 1].start() if idx + 1 < len(h2_iter) else len(html)
        if wanted_keywords is None or any(kw in heading_clean for kw in wanted_keywords):
            sections.append((heading_clean, html[start:end]))
    return intro, sections


def _slice_h3_sections(sec_html: str) -> list[tuple[str, str]]:
    """按 <h3> 切片（用于 H2 游戏中，严格隔离 道具/商店/宝可梦 与 训练家/布局）。"""
    h3_iter = list(re.finditer(r"<h3[^>]*>(.*?)</h3>", sec_html, re.S | re.I))
    out: list[tuple[str, str]] = []
    for idx, m in enumerate(h3_iter):
        heading_clean = to_loc_simp(re.sub(r"<[^>]+>", "", m.group(1)))
        start = m.end()
        end = h3_iter[idx + 1].start() if idx + 1 < len(h3_iter) else len(sec_html)
        out.append((heading_clean, sec_html[start:end]))
    return out


def _parse_wild_tables_from_html(
    sec_html: str,
    default_gens: list[int],
    source_sub_page: str | None = None,
) -> tuple[list[dict[str, Any]], bool]:
    soup = BeautifulSoup(sec_html, "lxml")
    entries: list[dict[str, Any]] = []
    has_table = False
    seen: set[tuple[Any, ...]] = set()

    # 找到最内层的野生宝可梦数据表（表头含「宝可梦」且含「位置/等级/机率/出现」至少其一）
    cur_sub_method = ""
    for node in soup.find_all(["h3", "h4", "table"]):
        if node.name in ("h3", "h4"):
            cur_sub_method = to_loc_simp(node.get_text(" ", strip=True))
            continue
        # 剔除「特别体验版」表（如 幻之岛/幻之山脉/幻之洞窟 的 ORAS 特别体验版）
        if "特别体验版" in cur_sub_method:
            continue
        if node.find("table"):
            # 跳过外层选项卡包装表；但仍会被 find_all 遍历到内层 table
            # 如果自身只有 1-3 行且嵌套了含「宝可梦」的表，跳过外层
            inner_hdrs = [t for t in node.find_all("table") if t is not node]
            if inner_hdrs and any("宝可梦" in to_loc_simp(t.get_text(" ", strip=True)[:80]) for t in inner_hdrs):
                continue
        txt_head = to_loc_simp(node.get_text(" ", strip=True)[:140])
        if "宝可梦" not in txt_head:
            continue
        if not any(k in txt_head for k in ("位置", "等级", "机率", "出现", "方式", "游戏版本", "携带道具")):
            continue
        if any(k in txt_head for k in ("蓄力招式", "支援训练家", "相机镜头", "已知宝可梦", "所需盒中宝可梦数")):
            continue

        tbody = node.find("tbody", recursive=False)
        trs = tbody.find_all("tr", recursive=False) if tbody else node.find_all("tr", recursive=False)
        if len(trs) < 2:
            continue
        # 读取表头列位置
        grid = expand_table_grid(node, skip_hidden=True)
        if not grid:
            continue
        hdr_row = grid[0][1]
        hdrs = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in hdr_row]
        hdr_blob = " ".join(hdrs)
        if not any("宝可梦" in h for h in hdrs):
            continue
        # 拦截详情卡重复表（超巨大陨石 / 橘子·葡萄学院礼物详情卡）与 Z-A Boss 辅助对战表 / 假命中表
        if all(k in hdr_blob for k in ("携带道具", "属性", "特性", "性格", "招式")):
            continue
        if any(k in hdr_blob for k in ("蓄力招式", "支援训练家", "相机镜头", "已知宝可梦", "所需盒中宝可梦数", "基础点数")):
            continue
        has_table = True

        pk_col = 0
        ver_col: int | None = None
        pos_col: int | None = None
        lvl_col: int | None = None
        rate_col: int | None = None
        for ci, h in enumerate(hdrs):
            if "宝可梦" in h and ci == 0:
                pk_col = ci
            elif "版本" in h and ver_col is None:
                ver_col = ci
            elif ("位置" in h or "出现" in h or "方式" in h) and pos_col is None:
                pos_col = ci
            elif "等级" in h and lvl_col is None:
                lvl_col = ci
            elif ("机率" in h or "概率" in h or "几率" in h) and rate_col is None:
                rate_col = ci

        # 检测表内版本列被拆成多个小列（如 朱 | 紫）的情况：若第二行是子表头「野生宝可梦/共同出现/春/夏」
        start_r = 1
        if len(grid) >= 2:
            r1_txt = " ".join(to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[1][1])
            if "野生宝可梦" in r1_txt or ("春" in r1_txt and "夏" in r1_txt and "秋" in r1_txt):
                start_r = 2

        for _tr, cells in grid[start_r:]:
            if not cells or len(cells) < 2 or cells[pk_col] is None:
                continue
            pk_cell = cells[pk_col]
            pk_text = to_loc_simp(pk_cell.get_text(" ", strip=True))
            if not pk_text or pk_text in ("宝可梦", "野生宝可梦", "传说的宝可梦", "—", "-"):
                continue
            a_tags = pk_cell.find_all("a")
            a_titles = [unquote(a.get("title") or "").strip() for a in a_tags if a.get("title")]
            # 识别 pokemonId
            pid: int | None = None
            for at in a_titles:
                at_s = to_loc_simp(re.sub(r"[（(][^）)]*[）)]$", "", at))
                if at_s in _W_NAME_TO_PID:
                    pid = _W_NAME_TO_PID[at_s]
                    break
            if pid is None:
                # 兜底用单元格首段汉字名匹配
                cand = pk_text.split()[0]
                cand = re.sub(r"[（(][^）)]*[）)]$", "", cand).strip()
                pid = _W_NAME_TO_PID.get(cand)
            if pid is None:
                continue
            # 展示名取基础名（保持规范）
            base_name = ""
            for at in a_titles:
                at_s = to_loc_simp(re.sub(r"[（(][^）)]*[）)]$", "", at))
                if at_s in _W_NAME_TO_PID:
                    base_name = at_s
                    break
            if not base_name:
                base_name = pk_text.split()[0]
            fk = _detect_form_key(pk_text, a_titles)

            # 版本、位置、等级、机率
            ver_txt = ""
            if ver_col is not None and ver_col < len(cells) and cells[ver_col] is not None:
                # 可能是跨多小格的同名/不同版本单元格，合并相邻的相同或短文本列
                v_parts = []
                for vi in range(ver_col, min(len(cells), pos_col if (pos_col is not None and pos_col > ver_col) else ver_col + 1)):
                    if cells[vi] is not None:
                        vt = to_loc_simp(cells[vi].get_text(" ", strip=True))
                        if vt and vt not in v_parts:
                            v_parts.append(vt)
                ver_txt = "/".join(v_parts)
            # 避免版本误抓为空，也兼容传说/定点表
            method_txt = ""
            if pos_col is not None and pos_col < len(cells) and cells[pos_col] is not None:
                method_txt = to_loc_simp(cells[pos_col].get_text(" ", strip=True))
            if not method_txt:
                method_txt = cur_sub_method or "野生"
            lvl_txt = ""
            if lvl_col is not None and lvl_col < len(cells) and cells[lvl_col] is not None:
                lvl_txt = to_loc_simp(cells[lvl_col].get_text(" ", strip=True))
                if lvl_txt in ("—", "-", "无"):
                    lvl_txt = ""
            rate_txt = ""
            if rate_col is not None and rate_col < len(cells) and cells[rate_col] is not None:
                # 若后面还有春/夏/秋/冬重复列，取首个非空合理率
                for ri in range(rate_col, min(len(cells), rate_col + 4)):
                    if cells[ri] is not None:
                        rt = to_loc_simp(cells[ri].get_text(" ", strip=True))
                        if rt and rt not in ("—", "-", "无") and len(rt) <= 12:
                            rate_txt = rt
                            break
                if rate_txt and rate_txt.isdigit():
                    rate_txt = f"{rate_txt}%"

            # 过滤纯模板残渣或表头行
            if _JUNK_RE.search(ver_txt) or _JUNK_RE.search(method_txt):
                continue
            gen = _guess_gen_from_ver(ver_txt, default_gens) if (ver_txt and _has_explicit_ver_signal(ver_txt)) else (
                _guess_gen_from_ver(cur_sub_method, default_gens) if (cur_sub_method and _has_explicit_ver_signal(cur_sub_method)) else (default_gens[0] if default_gens else 1)
            )
            ver_clean = ver_txt[:40] if ver_txt else ""
            sig = (pid, fk or "", gen, ver_clean, method_txt[:36], lvl_txt[:20], source_sub_page or "")
            if sig in seen:
                continue
            seen.add(sig)
            rec: dict[str, Any] = {
                "pokemonId": pid,
                "nameZh": base_name,
                "gen": gen,
                "versions": ver_clean,
                "method": method_txt[:36],
            }
            if fk:
                rec["formKey"] = fk
            if lvl_txt:
                rec["level"] = lvl_txt[:24]
            if rate_txt:
                rec["rate"] = rate_txt[:16]
            if source_sub_page:
                rec["sourceSubPage"] = source_sub_page
            entries.append(rec)
    return entries, has_table


def _parse_item_tables_from_html(
    sec_html: str,
    sec_title: str,
    default_gens: list[int],
    source_sub_page: str | None = None,
) -> tuple[list[dict[str, Any]], bool]:
    soup = BeautifulSoup(sec_html, "lxml")
    entries: list[dict[str, Any]] = []
    has_table = False
    seen: set[tuple[Any, ...]] = set()
    cur_sub = sec_title

    for node in soup.find_all(["h3", "h4", "table"]):
        if node.name in ("h3", "h4"):
            cur_sub = to_loc_simp(node.get_text(" ", strip=True))
            continue
        cls_blob = " ".join(node.get("class") or [])
        if "hvlist" in cls_blob or "rdlist" in cls_blob:
            continue
        if _is_shop_noise_ctx(cur_sub):
            continue
        inner = [t for t in node.find_all("table") if t is not node]
        if inner:
            # 拦截所有包含 Mart 价格卡或内层道具/价格表的布局外壳表（根治 雪中溪谷 等 29 行双列粘连脏行）
            if any(
                (
                    _is_leaf_mart_card(t)
                    or any(k in to_loc_simp(t.get_text(" ", strip=True)[:80]) for k in ("道具", "价格", "瓦特", "所需瓦特", "BP", "代币"))
                )
                for t in inner
            ):
                continue
        if _is_leaf_mart_card(node):
            continue
        txt_head = to_loc_simp(node.get_text(" ", strip=True)[:120])
        if not any(k in txt_head for k in ("道具", "奖品", "商品", "物品")):
            continue
        if any(k in txt_head for k in ("招式未知", "在对战中不会使用道具", "单打对战", "双打对战", "三人对战", "轮盘对战")):
            continue
        grid = expand_table_grid(node, skip_hidden=True)
        if len(grid) < 2:
            continue

        # 自动定位真实表头行（跳过最前面可能残留的纯版本标签栏）
        hdr_row_idx = -1
        for ri in range(min(3, len(grid))):
            rhdrs = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[ri][1]]
            if any(any(k in h for k in ("道具", "奖品", "商品", "物品")) for h in rhdrs) and len(rhdrs) >= 2:
                hdr_row_idx = ri
                break
        if hdr_row_idx < 0:
            continue

        hdrs = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[hdr_row_idx][1]]
        hdr_blob = " ".join(hdrs)
        # 拦截噪声表头（服装/时装/发饰/餐点/饮品/收购价/概率/黑色市混合表/训练家对战表/已交由平面兑换解析器处理的表）
        if any(k in hdr_blob for k in ("商标", "花色", "发色", "刘海", "座位区", "用餐价格", "收购的贵重道具", "奖金", "几率", "概率", "机率", "兑换的道具", "零用钱", "所需瓦特", "进化石", "树果组", "函件", "招式未知", "在对战中不会使用道具", "单打对战", "双打对战", "三人对战", "轮盘对战", "使用道具")):
            continue
        # 若表头为 道具 | 价格 | 星期（巨蛋竞技商店已由平面兑换解析器处理）则跳过防重复
        if "道具" in hdr_blob and "价格" in hdr_blob and "星期" in hdr_blob:
            continue
        # 记录每个语义列的全部列下标（修复 colspan=2 图标列导致只读空列 0 / 列 2 的致命错位）
        name_cols: list[int] = []
        cond_cols: list[int] = []
        ver_cols: list[int] = []
        price_cols: list[int] = []
        for ci, h in enumerate(hdrs):
            if any(k in h for k in ("道具", "奖品", "商品", "物品")):
                name_cols.append(ci)
            elif any(k in h for k in ("地点", "位置", "条件", "说明", "方式", "备注", "获得", "名次", "方法")):
                cond_cols.append(ci)
            elif "版本" in h:
                ver_cols.append(ci)
            elif any(k in h for k in ("价格", "瓦特", "BP", "买入", "所需")):
                price_cols.append(ci)
        if not name_cols:
            continue
        # 拦截“价格+星期”或纯“携带道具”野生/训练家详情表
        if any("携带道具" in h for h in hdrs) and any(k in hdr_blob for k in ("特性", "性格", "招式", "基础点数")):
            continue
        has_table = True

        for _tr, cells in grid[hdr_row_idx + 1 :]:
            non_none = [c for c in cells if c is not None]
            if not non_none:
                continue
            # 跳过整行合并的表底脚注行（所有单元格指向同一个 Tag 或命中脚注特征）
            if len({id(c) for c in non_none}) == 1 and len(cells) >= 3:
                continue

            raw_nm = _join_unique_cell_texts(cells, name_cols)
            if not raw_nm or raw_nm in ("道具", "奖品", "商品", "物品", "—", "-") or _JUNK_RE.search(raw_nm):
                continue
            if _ITEM_FOOTER_RE.search(raw_nm) or len(raw_nm) > 60:
                continue
            if _POKEMON_PRIZE_RE.search(raw_nm):
                continue

            display_nm, lookup_base, _ = _clean_item_name_for_lookup(raw_nm)
            cond_txt = _join_unique_cell_texts(cells, cond_cols) if cond_cols else ""
            icon_hint = _extract_icon_hints_from_cells(cells, cond_cols) if cond_cols else ""
            ver_txt = _join_unique_cell_texts(cells, ver_cols) if ver_cols else ""
            price_raw = _join_unique_cell_texts(cells, price_cols) if price_cols else ""
            if _JUNK_RE.search(cond_txt) or _JUNK_RE.search(ver_txt):
                continue
            # 跳过双列粘连（如商品名中混入两个 W/BP/$ 价格）与训练家对战表残渣
            if len(re.findall(r"\d[\d,]*\s*(?:W|BP|代币)\b", display_nm, re.I)) >= 2:
                continue
            if re.search(r"(?:招式未知|在对战中不会使用道具|\bLv\.?\s*\d+)", raw_nm, re.I):
                continue
            if re.search(r"(?:招式未知|在对战中不会使用道具|Lv\.\s*\d+\s*招式)", cond_txt, re.I):
                continue

            cond_clean = re.sub(r"(\{\{|\}\}|\[\[|\]\]|-\{|\}-)", "", cond_txt)
            cond_clean = re.sub(r"\[\d+\]", "", cond_clean)
            cond_clean = re.sub(r"\s+", " ", cond_clean).strip()
            if cond_clean in ("—", "-"):
                cond_clean = ""

            # 若方式图标标明了「隐藏」而位置文本未写「隐藏」，主动前置清晰标签
            if "隐藏" in icon_hint and "隐藏" not in cond_clean:
                cond_clean = f"隐藏道具 · {cond_clean}" if cond_clean else "隐藏道具"
            elif "赠送" in icon_hint and not any(k in cond_clean for k in ("赠送", "给予", "给")):
                cond_clean = f"NPC赠送 · {cond_clean}" if cond_clean else "NPC赠送"

            item_id = _W_ITEM_TO_ID.get(display_nm) or _W_ITEM_TO_ID.get(lookup_base)
            tm_code, tm_move = _parse_tm_info_from_name(display_nm)
            if tm_code:
                bucket = "tm"
            else:
                bucket = _normalize_item_bucket(display_nm, cond_clean, cur_sub, icon_hint)
            if ver_txt and _has_explicit_ver_signal(ver_txt):
                gen = _guess_gen_from_ver(ver_txt, default_gens)
            elif cur_sub and _has_explicit_ver_signal(cur_sub):
                gen = _guess_gen_from_ver(cur_sub, default_gens)
            elif cond_clean and any(
                vk in cond_clean
                for vk in ("晶灿钻石", "明亮珍珠", "传说Z-A", "传说 Z-A", "阿尔宙斯", "究极之日", "究极之月", "欧米加红宝石", "欧米伽红宝石", "阿尔法蓝宝石", "钻石 珍珠", "白金", "心金", "魂银", "火红", "叶绿", "红宝石", "蓝宝石", "绿宝石")
            ):
                gen = _guess_gen_from_ver(cond_clean, default_gens)
            else:
                gen = default_gens[0] if default_gens else 1
            price_fmt = _format_price_text(price_raw) if price_raw else ""
            # 若仅有非 shop 桶且带纯数字“所需/价格”但无货币，清空以免误标
            if price_fmt and _BARE_NUM_RE.match(price_fmt):
                price_fmt = ""
            # 防止 pickup/other 携带价格
            if price_fmt and bucket in ("pickup", "other"):
                bucket = "shop"

            sig = (display_nm[:48], bucket, gen, ver_txt[:36], cond_clean[:48], price_fmt, source_sub_page or "")
            if sig in seen:
                continue
            seen.add(sig)
            rec: dict[str, Any] = {
                "nameZh": display_nm[:60],
                "bucket": bucket,
                "gen": gen,
                "versions": ver_txt[:40],
            }
            if item_id:
                rec["itemId"] = item_id
            if tm_code:
                rec["tmCode"] = tm_code
            if tm_move:
                rec["moveNameZh"] = tm_move
            if cond_clean:
                rec["condition"] = cond_clean[:160]
            if price_fmt:
                rec["price"] = price_fmt
            if source_sub_page:
                rec["sourceSubPage"] = source_sub_page
            entries.append(rec)
    return entries, has_table


def _parse_facilities_and_notes(sections: list[tuple[str, str]]) -> tuple[list[str], list[str]]:
    """从「重要地点 / 分区地点 / 设施 / 有用的公告牌」等章节提取设施清单与特色机制。"""
    facilities: list[str] = []
    notes: list[str] = []
    seen_fac: set[str] = set()
    seen_note: set[str] = set()

    for sec_title, sec_html in sections:
        soup = BeautifulSoup(sec_html, "lxml")
        if "公告牌" in sec_title:
            for el in soup.find_all(["li", "p"]):
                if el.find_parent("table") or el.find_parent("div", class_=re.compile("navbox|notice")):
                    continue
                txt = re.sub(r"\[\d+\]", "", to_loc_simp(el.get_text(" ", strip=True))).strip()
                txt = re.sub(r"\s+", " ", txt)
                if 10 <= len(txt) <= 120 and not _JUNK_RE.search(txt) and txt not in seen_note:
                    seen_note.add(txt)
                    notes.append(txt)
                if len(notes) >= 6:
                    break
            continue

        if sec_title in ("友好商店", "瓦特商店", "商店", "服装一览", "饮品列表", "餐点"):
            label = {"服装一览": "服装店", "饮品列表": "饮品吧/咖啡馆", "餐点": "餐饮店"}.get(sec_title, sec_title)
            if label not in seen_fac and len(facilities) < 16:
                seen_fac.add(label)
                facilities.append(label)
            continue

        # 重要地点 / 分区地点 / 设施 / 主要建筑 / 重要建筑 / 楼层
        for el in soup.find_all(["h3", "h4", "dt"]):
            if el.find_parent("table"):
                continue
            txt = re.sub(r"\[\d+\]", "", to_loc_simp(el.get_text(" ", strip=True))).strip()
            txt = re.sub(r"\s+", " ", txt)
            if not txt or len(txt) > 80 or _JUNK_RE.search(txt):
                continue
            if txt in ("主页面", "目录", "参见", "注释", "细节", "备注"):
                continue
            if re.match(r"^《[^《》]+》$", txt):
                continue
            if txt not in seen_fac:
                seen_fac.add(txt)
                facilities.append(txt)
                # 顺手抓取紧跟的 1 条简短特色说明
                if len(notes) < 6:
                    sib = el.find_next_sibling()
                    while sib and sib.name in ("dl", "style"):
                        sib = sib.find_next_sibling()
                    if sib and sib.name == "p":
                        ptxt = re.sub(r"\[\d+\]", "", to_loc_simp(sib.get_text(" ", strip=True))).strip()
                        ptxt = re.sub(r"\s+", " ", ptxt)
                        if 14 <= len(ptxt) <= 120 and not _JUNK_RE.search(ptxt) and ptxt not in seen_note:
                            seen_note.add(ptxt)
                            notes.append(f"{txt}：{ptxt}"[:120])
            if len(facilities) >= 16:
                break

        # 若无子标题，则从独立短列表中补充设施名（楼层章节不做 li 兜底，避免把商品列表当设施）
        if len(facilities) < 4 and "楼层" not in sec_title:
            for li in soup.find_all("li"):
                if li.find_parent("table") or li.find_parent("div", class_=re.compile("toc|navbox")):
                    continue
                txt = re.sub(r"\[\d+\]", "", to_loc_simp(li.get_text(" ", strip=True))).strip()
                txt = re.sub(r"\s+", " ", txt)
                if 2 <= len(txt) <= 80 and not _JUNK_RE.search(txt) and txt not in seen_fac:
                    seen_fac.add(txt)
                    facilities.append(txt)
                if len(facilities) >= 16:
                    break

    return facilities[:16], notes[:6]


def _parse_summary(intro_html: str) -> str:
    soup = BeautifulSoup(intro_html, "lxml")
    for p in soup.find_all("p", recursive=True):
        # 跳过信息框/导航框内部段落
        if p.find_parent("table") or p.find_parent("div", class_=re.compile("infobox|navbox|notice")):
            continue
        txt = to_loc_simp(p.get_text(" ", strip=True))
        txt = re.sub(r"\[\d+\]", "", txt).strip()
        if len(txt) >= 16 and not _JUNK_RE.search(txt):
            return txt[:220]
    return ""


_H2_BLACKLIST_KW = (
    "名字", "音乐", "布局", "画像", "细节", "参见", "注释", "参考资料", "外部链接",
    "来源剖析", "人口", "城镇题词", "城镇介绍", "妈妈的介绍", "过场", "历史",
    "动画中", "漫画中", "电影中", "集换式卡牌游戏中", "训练家",
    "服装一览", "时装", "饮品列表", "餐点", "服务", "宝可梦巢穴", "对战点数", "差异",
)
_FACILITY_H2_KW = ("重要地点", "分区地点", "设施", "主要建筑", "重要建筑", "公告牌", "商店", "楼层")
_MIRAGE_DIR_H2_RE = re.compile(r"(?:道路|水路|镇|市|岛|山).*(?:东|西|南|北)")


def _parse_one_location(args: tuple[str, list[int], list[str]]) -> dict[str, Any]:
    wiki_title, default_gens, linked_subs = args
    html = _read_zim_html(wiki_title)
    if not html:
        return {
            "wikiTitle": wiki_title, "summary": "", "wild": [], "items": [],
            "hasOwnWild": False, "hasOwnItem": False, "facilities": [], "specialNotes": [],
        }
    intro, secs = _slice_h2_sections(html, None)
    summary = _parse_summary(intro)
    wild_all: list[dict[str, Any]] = []
    items_all: list[dict[str, Any]] = []
    fac_secs: list[tuple[str, str]] = []
    has_own_wild = False
    has_own_item = False
    seen_item_sig: set[tuple[Any, ...]] = set()

    def _add_items(new_items: list[dict[str, Any]], has_tbl: bool) -> None:
        nonlocal has_own_item
        if has_tbl:
            has_own_item = True
        for x in new_items:
            sig = (
                x.get("nameZh", ""),
                x.get("bucket", ""),
                int(x.get("gen") or 0),
                x.get("versions", ""),
                x.get("condition", ""),
                x.get("price", ""),
                x.get("sourceSubPage", ""),
            )
            if sig in seen_item_sig:
                continue
            seen_item_sig.add(sig)
            items_all.append(x)

    def _run_shop_and_items(sub_html: str, sub_title: str) -> None:
        if "<table" not in sub_html.lower():
            return
        sh_it, sh_ht = _parse_shop_tables_from_html(sub_html, sub_title, default_gens, page_title=wiki_title)
        _add_items(sh_it, sh_ht)
        fl_it, fl_ht = _parse_flat_exchange_tables_from_html(sub_html, sub_title, default_gens, page_title=wiki_title)
        _add_items(fl_it, fl_ht)
        it, ht = _parse_item_tables_from_html(sub_html, sub_title, default_gens)
        _add_items(it, ht)

    for sec_title, sec_html in secs:
        st_clean = sec_title.strip()
        # 服装一览/饮品列表/餐点 仅作为固定设施标签，严禁送入道具/商店解析
        if st_clean in ("服装一览", "饮品列表", "餐点"):
            fac_secs.append((st_clean, sec_html))
            continue
        # 纯无关章节黑名单跳过（保留含 宝可梦中心 / 商店 / 重要地点 / 设施 等关键字的例外）
        is_blacklist = any(kw in st_clean for kw in _H2_BLACKLIST_KW)
        if is_blacklist:
            # 保护「设施」和「服务中心」（如 紫堇市 / 对战设施 若标题含“服务”）
            if "服务中心" in st_clean or "设施" in st_clean:
                pass
            else:
                continue

        if any(k in st_clean for k in _FACILITY_H2_KW) or "宝可梦中心" in st_clean:
            fac_secs.append((st_clean, sec_html))

        if "宝可梦中心" in st_clean:
            # 必须在 "宝可梦" in sec_title 之前优先路由到商店解析！（根治好奥乐市等 10 处漏采）
            _run_shop_and_items(sec_html, st_clean)
        elif st_clean == "游戏中":
            # 必须先按 <h3> 切片，严禁整章送入（防止 圣特安努号 混入 82 行训练家残渣）
            for h3_title, h3_html in _slice_h3_sections(sec_html):
                if "<table" not in h3_html.lower():
                    continue
                if any(k in h3_title for k in ("训练家", "布局", "历史", "图册", "名字", "细节", "对战中")):
                    continue
                if any(k in h3_title for k in ("道具", "商店", "交换", "出售", "奖品", "贩卖机")):
                    _run_shop_and_items(h3_html, h3_title)
                elif "宝可梦" in h3_title and "宝可梦中心" not in h3_title:
                    w, ht = _parse_wild_tables_from_html(h3_html, default_gens)
                    wild_all.extend(w)
                    if ht:
                        has_own_wild = True
        elif "宝可梦" in st_clean:
            w, ht = _parse_wild_tables_from_html(sec_html, default_gens)
            wild_all.extend(w)
            if ht:
                has_own_wild = True
        else:
            if "<table" not in sec_html.lower():
                continue
            if "公告牌" in st_clean:
                continue
            _run_shop_and_items(sec_html, st_clean)
            # 非「宝可梦」章节仅对幻之系列方位名和树果园摇树放行真野生解析（防止宝可搜寻镜/度假地误命中）
            if st_clean == "树果颜色" or _MIRAGE_DIR_H2_RE.search(st_clean):
                w, ht = _parse_wild_tables_from_html(sec_html, default_gens)
                wild_all.extend(w)
                if ht:
                    has_own_wild = True

    facilities, special_notes = _parse_facilities_and_notes(fac_secs)

    # 聚合子活动页（如 自然公园 -> 捕虫大赛）
    for sub in linked_subs:
        sub_html = _read_zim_html(sub)
        if not sub_html:
            continue
        _, sub_secs = _slice_h2_sections(sub_html, ("游戏中", "遊戲中", "宝可梦", "寶可夢", "奖励", "獎勵"))
        for st, sh in sub_secs:
            w, _ = _parse_wild_tables_from_html(sh, default_gens, source_sub_page=to_loc_simp(sub))
            wild_all.extend(w)
            it, _ = _parse_item_tables_from_html(sh, st, default_gens, source_sub_page=to_loc_simp(sub))
            items_all.extend(it)

    return {
        "wikiTitle": wiki_title,
        "summary": summary,
        "wild": wild_all,
        "items": items_all,
        "hasOwnWild": has_own_wild,
        "hasOwnItem": has_own_item,
        "facilities": facilities,
        "specialNotes": special_notes,
    }


# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------
def _make_unique_slug(region_id: str, wiki_title: str, name_zh: str, enname: str, used: set[str]) -> str:
    # 特殊可读 slug 锁定（道路与常见黄金样本）
    m_rt = re.match(r"^(\d+)号(道路|水路)", name_zh)
    if m_rt:
        num = m_rt.group(1)
        cand = f"{region_id}-route-{num}"
        if cand in used and m_rt.group(2) == "水路":
            cand = f"{region_id}-water-route-{num}"
    elif wiki_title == "自然公园":
        cand = "johto-national-park"
    elif wiki_title == "冠军之路（黑／白）":
        cand = "unova-victory-road-bw"
    elif wiki_title == "冠军之路（黑２／白２）":
        cand = "unova-victory-road-b2w2"
    elif wiki_title == "对战塔（第三世代）":
        cand = "hoenn-battle-tower-gen3"
    elif wiki_title == "对战塔（第四世代）":
        cand = "sinnoh-battle-tower-gen4"
    elif wiki_title == "对战塔（晶灿钻石／明亮珍珠）":
        cand = "sinnoh-battle-tower-bdsp"
    elif wiki_title == "对战塔（水晶版）":
        cand = "johto-battle-tower-crystal"
    elif wiki_title == "对战塔（剑／盾）":
        cand = "galar-battle-tower"
    else:
        en_clean = strip_wikitext_inline(enname)
        en_slug = slugify_ascii(en_clean)
        if not en_slug:
            en_slug = pinyin_initials(name_zh) or hashlib.sha1(wiki_title.encode("utf-8")).hexdigest()[:8]
        # 附加多版本括号消歧后缀
        suf = ""
        if "黑／白" in wiki_title:
            suf = "-bw"
        elif "黑２／白２" in wiki_title:
            suf = "-b2w2"
        elif "第三世代" in wiki_title:
            suf = "-gen3"
        elif "第四世代" in wiki_title:
            suf = "-gen4"
        elif "水晶版" in wiki_title:
            suf = "-crystal"
        elif "晶灿钻石" in wiki_title:
            suf = "-bdsp"
        elif "传说 Z-A" in wiki_title or "傳說 Z-A" in wiki_title:
            suf = "-za"
        cand = f"{region_id}-{en_slug}{suf}"
        if len(cand) > 64:
            cand = cand[:64].rstrip("-")

    cand = re.sub(r"[^a-z0-9-]+", "-", cand.lower()).strip("-")
    if not cand or not cand[0].isalnum():
        cand = f"{region_id}-loc-{hashlib.sha1(wiki_title.encode('utf-8')).hexdigest()[:8]}"
    cand = cand[:64].rstrip("-")

    if cand not in used:
        used.add(cand)
        return cand
    idx = 2
    while True:
        suffix = f"-{idx}"
        trimmed = f"{cand[:64 - len(suffix)].rstrip('-')}{suffix}"
        if trimmed not in used:
            used.add(trimmed)
            return trimmed
        idx += 1


def _canvas_priority(cid: str) -> int:
    # 阿罗拉子岛优先级高于阿罗拉总图；关都 LGPE 高清主图高于 HGSS 城都边界副图
    if cid.startswith("alola-"):
        return 10
    if cid == "alola":
        return 1
    if cid == "kanto":
        return 10
    if cid == "kanto-hgss":
        return 2
    return 5


def main() -> int:
    parser = argparse.ArgumentParser(description="构建 52poke 宝可梦正作 14 地区地点主库与地图坐标")
    parser.add_argument("--with-reverse", action="store_true", help="反向聚合精灵/道具/TM 已注入的 locSpans")
    parser.add_argument("--workers", type=int, default=min(6, os.cpu_count() or 4))
    args = parser.parse_args()

    t0 = time.perf_counter()
    print("[locations] 加载 pages.db 重定向表...")
    redirects, canonical, simp_to_canon = load_pages_db()
    print(f"  canonical={len(canonical)}, redirects={len(redirects)}")

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    manifest_canvases: dict[str, dict[str, Any]] = manifest["canvases"]
    print(f"[locations] 已加载 manifest.json: {len(manifest_canvases)} 张画布")

    pokedex_index = json.loads(POKEDEX_INDEX_PATH.read_text(encoding="utf-8"))
    name_to_pid: dict[str, int] = {to_loc_simp(p["nameZh"]): int(p["id"]) for p in pokedex_index}
    pid_to_name: dict[int, str] = {int(p["id"]): to_loc_simp(p["nameZh"]) for p in pokedex_index}

    items_data = json.loads(ITEMS_PATH.read_text(encoding="utf-8"))
    item_to_id: dict[str, str] = {}
    for it in items_data["items"]:
        item_to_id[to_loc_simp(it["nameZh"])] = it["id"]
        for al in it.get("aliases") or []:
            item_to_id.setdefault(to_loc_simp(al), it["id"])

    # 1. 流式扫描 XML：提取 9 套地图模板 + 正作地点页 + 276 剑盾巢穴子页
    print("[locations] 扫描 52poke XML 归档...")
    map_template_names = {
        "Template:关都地图", "Template:七之岛地图", "Template:城都地图",
        "Template:丰缘地图", "Template:神奥地图", "Template:合众地图",
        "Template:卡洛斯地图", "Template:阿罗拉地图", "Template:伽勒尔地图",
    }
    nav_template_names = {"Template:洗翠", "Template:密阿雷市"}
    map_templates: dict[str, str] = {}
    nav_templates: dict[str, str] = {}
    ow_page_texts: dict[str, str] = {}
    raw_pages: list[dict[str, Any]] = []
    den_subpages: list[str] = []

    with gzip.open(XML_PATH, "rb") as f:
        for _ev, elem in ET.iterparse(f, events=("end",)):
            if not elem.tag.endswith("}page"):
                continue
            ns = int(elem.findtext("{*}ns") or -1)
            title = elem.findtext("{*}title") or ""
            text = elem.findtext("{*}revision/{*}text") or ""
            elem.clear()
            if title in map_template_names:
                map_templates[title] = text
                continue
            if title in nav_template_names:
                nav_templates[title] = text
                continue
            if ns != 0 or not text:
                continue
            stripped = text.lstrip()
            if stripped.lower().startswith("#redirect") or stripped.startswith("#重定向"):
                continue
            if "/宝可梦巢穴" in title or "/寶可夢巢穴" in title:
                den_subpages.append(title)
                continue
            if title in EXCLUDED_EXACT_TITLES or "/地图" in title or "/训练家" in title or "/寶可夢" in title:
                continue
            tpl_name, fields = parse_infobox_fields(text)
            if not tpl_name:
                continue
            cats = _CAT_RE.findall(text)
            if any(any(kw in c for kw in EXCLUDED_CAT_KEYWORDS) for c in cats):
                continue
            # 确定 regionId
            reg_raw = strip_wikitext_inline(fields.get("region", "")).strip()
            region_id = EXPLICIT_TITLE_REGION.get(title)
            if not region_id:
                region_id = REGION_RAW_TO_ID.get(fields.get("region", "").strip()) or REGION_RAW_TO_ID.get(reg_raw)
            if not region_id:
                continue
            # 拆分卡洛斯 vs 密阿雷市（Z-A）
            if region_id == "kalos":
                has_xy = any(k in c for c in cats for k in ("Ｘ地點", "Ｙ地點", "X地点", "Y地点", "Ｘ地点", "Ｙ地点"))
                has_za = any("Z-A" in c for c in cats)
                if has_za and not has_xy:
                    region_id = "lumiose-za"
            if region_id in ("hisui", "paldea", "kitakami", "blueberry", "lumiose-za"):
                ow_page_texts[title] = text
            raw_pages.append({
                "wikiTitle": title,
                "tplName": tpl_name,
                "fields": fields,
                "cats": cats,
                "regionId": region_id,
            })

    print(f"  扫描完成: 正作候选地点={len(raw_pages)}, 巢穴子页={len(den_subpages)}, 地图模板={len(map_templates)}, 耗时={time.perf_counter() - t0:.1f}s")

    # 2. 解析 9 套地区地图 <imagemap>
    print("[locations] 解析 9 套地区 <imagemap> 多边形...")
    imagemap_by_title = parse_all_imagemaps(map_templates, manifest_canvases, canonical, redirects, simp_to_canon)
    print(f"  已绑定 imagemap 标题数={len(imagemap_by_title)}")

    # 建 (regionId, 简体半角全名) -> imagemap hits 兜底，防止简繁异体标题错失多边形
    imagemap_by_reg_simp: dict[tuple[str, str], list[tuple[str, dict[str, Any]]]] = defaultdict(list)
    for im_t, hits in imagemap_by_title.items():
        im_simp = to_loc_simp(im_t).replace(" / ", "/")
        for cid, sh in hits:
            c_reg = manifest_canvases[cid]["regionId"]
            imagemap_by_reg_simp[(c_reg, im_simp)].append((cid, sh))

    # 3. 构造基础索引条目（确定性 slug + 基础元信息）
    used_slugs: set[str] = set()
    by_wiki: dict[str, dict[str, Any]] = {}
    items_ordered: list[dict[str, Any]] = []
    # 稳定排序：按 REGION_SPECS 顺序 + 标题
    reg_rank = {r["id"]: i for i, r in enumerate(REGION_SPECS)}
    raw_pages.sort(key=lambda p: (reg_rank[p["regionId"]], p["wikiTitle"]))

    for p in raw_pages:
        wt = p["wikiTitle"]
        rid = p["regionId"]
        fields = p["fields"]
        name_zh, full_name_zh = clean_display_name(wt, rid)
        loc_id = _make_unique_slug(rid, wt, name_zh, fields.get("enname", ""), used_slugs)
        assert _SLUG_RE.match(loc_id), f"非法 slug: {loc_id}"
        cat = infer_category(p["tplName"], fields, name_zh, rid)
        gens = parse_generations(fields, p["cats"], rid)
        map_desc_raw = fields.get("mapdesc", "")
        map_desc = strip_wikitext_inline(map_desc_raw)[:160] if map_desc_raw else ""
        if _JUNK_RE.search(map_desc):
            map_desc = ""

        # aliases：仅保留简繁/英文/异名且不同于 nameZh 的紧凑别名
        aliases: list[str] = []
        en_raw = strip_wikitext_inline(fields.get("enname", ""))
        if en_raw and len(en_raw) <= 48 and not _JUNK_RE.search(en_raw):
            aliases.append(en_raw)
        if full_name_zh != name_zh:
            aliases.append(full_name_zh)

        rec: dict[str, Any] = {
            "id": loc_id,
            "nameZh": name_zh,
            "fullNameZh": full_name_zh,
            "wikiTitle": wt,
            "regionId": rid,
            "category": cat,
            "generations": gens,
            "pinyinInitials": pinyin_initials(name_zh),
            "defaultCanvasId": REGION_BY_ID[rid]["defaultCanvasId"],
            "fields": fields,
            "mapDesc": map_desc,
        }
        if aliases:
            rec["aliases"] = aliases
        by_wiki[wt] = rec
        items_ordered.append(rec)

    # 4. 分配坐标层级：exact_polygon -> parent_inherited -> region_only
    for rec in items_ordered:
        wt = rec["wikiTitle"]
        hits = imagemap_by_title.get(wt, [])
        if not hits:
            # 简繁异体标题兜底匹配同地区 imagemap
            hits = imagemap_by_reg_simp.get((rec["regionId"], rec["fullNameZh"]), [])
        if not hits:
            hits = imagemap_by_reg_simp.get((rec["regionId"], rec["nameZh"]), [])
        if hits:
            # 只保留属于该地点自身地区的画布
            same_reg_hits = [(cid, sh) for cid, sh in hits if manifest_canvases[cid]["regionId"] == rec["regionId"]]
            if same_reg_hits:
                cids = sorted({cid for cid, _ in same_reg_hits}, key=lambda c: (-_canvas_priority(c), c))
                chosen_cid = cids[0]
                shapes = [sh for cid, sh in same_reg_hits if cid == chosen_cid]
                rec["coordinateType"] = "exact_polygon"
                rec["mapCanvasId"] = chosen_cid
                rec["shapes"] = shapes
                rec["center"] = compute_center(shapes)
                continue
        rec["coordinateType"] = "region_only"
        rec["mapCanvasId"] = rec["defaultCanvasId"]

    # 建立简繁/地区查找表，供 parent_inherited 和 subPageToParent 精准匹配
    simp_by_wiki: dict[str, dict[str, Any]] = {}
    for r in items_ordered:
        simp_by_wiki.setdefault(to_loc_simp(r["wikiTitle"]), r)
        simp_by_wiki.setdefault(r["fullNameZh"], r)

    # 第二遍：解析 parent_inherited（若 infobox `location` 指向一个 exact_polygon 父地点）
    exact_by_wiki = {r["wikiTitle"]: r for r in items_ordered if r["coordinateType"] == "exact_polygon"}
    exact_by_reg_simp: dict[tuple[str, str], dict[str, Any]] = {}
    for r in items_ordered:
        if r["coordinateType"] == "exact_polygon":
            exact_by_reg_simp[(r["regionId"], to_loc_simp(r["wikiTitle"]))] = r
            exact_by_reg_simp[(r["regionId"], r["nameZh"])] = r
            exact_by_reg_simp[(r["regionId"], r["fullNameZh"])] = r
    for rec in items_ordered:
        if rec["coordinateType"] != "region_only":
            continue
        loc_field = rec["fields"].get("location", "")
        if not loc_field:
            continue
        m_links = re.findall(r"\[\[([^\]|#]+)", loc_field)
        # 也支持 {{rt|N|地区}} 和 {{par|...}}
        for m_rt in re.finditer(r"\{\{rt\|([^|}]+)\|([^|}]+)", loc_field):
            m_links.append(_expand_rt_title(m_rt.group(1), m_rt.group(2), canonical, redirects, simp_to_canon))
        for m_par in re.finditer(r"\{\{par\|([^|}]+)\|([^|}]+)", loc_field):
            m_links.append(f"{m_par.group(1).strip()}（{m_par.group(2).strip()}）")
        for lk in m_links:
            target = resolve_redirect(lk, redirects, canonical)
            parent = exact_by_wiki.get(target) or exact_by_reg_simp.get((rec["regionId"], to_loc_simp(target)))
            if parent and parent["regionId"] == rec["regionId"] and parent["id"] != rec["id"]:
                rec["coordinateType"] = "parent_inherited"
                rec["parentLocationId"] = parent["id"]
                rec["parentNameZh"] = parent["nameZh"]
                rec["mapCanvasId"] = parent["mapCanvasId"]
                rec["coordinateNote"] = f"位于{parent['nameZh']}内部，地图定位参考所属城镇/区域"
                break

    # 补充 region_only 的诚实 coordinateNote
    for rec in items_ordered:
        if rec["coordinateType"] == "region_only":
            rid = rec["regionId"]
            rname = REGION_BY_ID[rid]["nameZh"]
            if rid in ("hisui", "paldea", "kitakami", "blueberry", "lumiose-za"):
                rec["coordinateNote"] = f"该地区（{rname}）当前仅提供总览底图，暂未录入精确边界坐标"
            elif rid == "unova" and "黑／白" in rec["wikiTitle"]:
                rec["coordinateNote"] = "该地点仅见于《黑/白》地图，当前合众底图为《黑2/白2》版本，暂未标注精确多边形"
            else:
                rec["coordinateNote"] = f"该地点暂无独立地图多边形，已归入{rname}总览底图"

    # 4b. 叠加高置信像素差分补录坐标（仅升级仍为 region_only 且严格落在画布边界内的项）
    pixel_diff_applied = 0
    if PIXEL_DIFF_COORDS_PATH.exists():
        pd_map = json.loads(PIXEL_DIFF_COORDS_PATH.read_text(encoding="utf-8"))
        for rec in items_ordered:
            if rec["coordinateType"] != "region_only":
                continue
            pd = pd_map.get(rec["id"])
            if not pd or pd.get("mapCanvasId") != rec["mapCanvasId"]:
                continue
            cmeta = manifest_canvases.get(rec["mapCanvasId"])
            if not cmeta:
                continue
            cw, ch = int(cmeta["coordWidth"]), int(cmeta["coordHeight"])
            shapes = pd.get("shapes") or []
            center = pd.get("center") or []
            if (
                len(shapes) == 1
                and shapes[0].get("type") == "rect"
                and len(shapes[0].get("coords") or []) == 4
                and len(center) == 2
            ):
                x1, y1, x2, y2 = shapes[0]["coords"]
                cx, cy = center
                if 0 <= x1 < x2 <= cw and 0 <= y1 < y2 <= ch and 0 <= cx <= cw and 0 <= cy <= ch:
                    rec["coordinateType"] = "exact_point"
                    rec["shapes"] = shapes
                    rec["center"] = center
                    rec["coordinateNote"] = str(pd.get("coordinateNote") or "源自 52poke 原版定位图像素差分核准")
                    pixel_diff_applied += 1
        print(f"[locations] 已应用像素差分高置信坐标: {pixel_diff_applied} 处")

    # 4c. 开放世界父子层级导览（洗翠 5 主区透传 hisuiZoneId / 祝庆村 / 帕底亚 / 蓝莓学园 / 传说 Z-A）
    build_open_world_hierarchy(
        items_ordered,
        nav_templates,
        ow_page_texts,
        redirects,
        canonical,
        simp_to_canon,
    )

    # 加载 location-media-manifest.json（用于注入极轻量媒体标记，严禁把 URL 塞进 locations-index.json）
    loc_map_media: dict[str, dict[str, Any]] = {}
    loc_scene_media: dict[str, dict[str, Any]] = {}
    if LOC_MEDIA_MANIFEST_PATH.exists():
        lm_data = json.loads(LOC_MEDIA_MANIFEST_PATH.read_text(encoding="utf-8"))
        loc_map_media = lm_data.get("location-map") or {}
        loc_scene_media = lm_data.get("location-scene") or {}
        print(
            f"[locations] 已加载 location-media-manifest.json: "
            f"location-map={len(loc_map_media)}, location-scene={len(loc_scene_media)}"
        )

    # 5. 构建 connections 连接关系
    for rec in items_ordered:
        flds = rec["fields"]
        conns: list[dict[str, Any]] = []
        seen_c: set[tuple[str, str]] = set()
        for dir_key, dir_label in _DIR_MAP:
            val = flds.get(dir_key, "")
            if not val:
                continue
            target_reg = flds.get(f"region{dir_key}", "") or REGION_BY_ID[rec["regionId"]]["nameZh"]
            # 解析标题与展示文案
            raw_lk = None
            m_rt = re.search(r"\{\{rt\|([^|}]+)\|([^|}]+)", val)
            if m_rt:
                raw_lk = _expand_rt_title(m_rt.group(1), m_rt.group(2), canonical, redirects)
            else:
                m_w = re.search(r"\[\[([^\]|#]+)", val)
                if m_w:
                    raw_lk = resolve_redirect(m_w.group(1), redirects, canonical)
                else:
                    clean_v = strip_wikitext_inline(val).strip()
                    if re.match(r"^\d+号(道路|水路)$", clean_v):
                        num_s = re.match(r"^(\d+)", clean_v).group(1)
                        raw_lk = _expand_rt_title(num_s, target_reg, canonical, redirects)
                    elif clean_v:
                        raw_lk = resolve_redirect(f"{clean_v}（{target_reg}）", redirects, canonical)
                        if raw_lk not in by_wiki:
                            raw_lk = resolve_redirect(clean_v, redirects, canonical)
            label = strip_wikitext_inline(flds.get(f"{dir_key}alt", "") or val).strip()[:40]
            if not label or _JUNK_RE.search(label):
                continue
            linked_id = by_wiki[raw_lk]["id"] if raw_lk and raw_lk in by_wiki else None
            sig = (dir_key.rstrip("2"), label)
            if sig in seen_c:
                continue
            seen_c.add(sig)
            cobj: dict[str, Any] = {"dir": dir_key.rstrip("2"), "dirLabel": dir_label, "label": label}
            if linked_id and linked_id != rec["id"]:
                cobj["locationId"] = linked_id
            conns.append(cobj)
        rec["connections"] = conns

    # 6. 构建 subPageToParent（276 个剑盾巢穴子页 + 捕虫大赛）
    sub_page_to_parent: dict[str, str] = {}
    for den_t in den_subpages:
        parent_t = den_t.split("/", 1)[0].strip()
        parent_res = resolve_redirect(parent_t, redirects, canonical)
        parent_rec = by_wiki.get(parent_res) or simp_by_wiki.get(to_loc_simp(parent_res)) or simp_by_wiki.get(to_loc_simp(parent_t))
        if parent_rec:
            sub_page_to_parent[den_t] = parent_rec["id"]
    for parent_wiki, subs in EXPLICIT_SUBPAGE_LINKS.items():
        if parent_wiki in by_wiki:
            pid = by_wiki[parent_wiki]["id"]
            by_wiki[parent_wiki]["linkedSubPages"] = [to_loc_simp(s) for s in subs]
            for s in subs:
                sub_page_to_parent[s] = pid
                sub_page_to_parent[to_loc_simp(s)] = pid

    # 7. 并行从 ZIM 提取各节点页面的概要、野生宝可梦、道具表（含捕虫大赛聚合）
    print(f"[locations] 并行解析 {len(items_ordered)} 个地点 ZIM 页面（workers={args.workers}）...")
    tasks = [
        (rec["wikiTitle"], rec["generations"], EXPLICIT_SUBPAGE_LINKS.get(rec["wikiTitle"], []))
        for rec in items_ordered
    ]
    parsed_by_wiki: dict[str, dict[str, Any]] = {}
    with ProcessPoolExecutor(
        max_workers=args.workers,
        initializer=_init_worker,
        initargs=(str(ZIM_PATH), name_to_pid, item_to_id, redirects, canonical),
    ) as pool:
        for i, res in enumerate(pool.map(_parse_one_location, tasks, chunksize=24), start=1):
            parsed_by_wiki[res["wikiTitle"]] = res
            if i % 300 == 0 or i == len(tasks):
                print(f"  进度 {i}/{len(tasks)} ({time.perf_counter() - t0:.1f}s)")

    # 8. 关联 boss-battles.json relatedBossIds
    boss_by_loc_id: dict[str, list[str]] = defaultdict(list)
    if BOSS_BATTLES_PATH.exists():
        boss_data = json.loads(BOSS_BATTLES_PATH.read_text(encoding="utf-8"))
        name_region_to_id: dict[tuple[str, str], str] = {}
        name_unique_to_id: dict[str, str] = {}
        name_counts = Counter(r["nameZh"] for r in items_ordered)
        for r in items_ordered:
            rname_zh = REGION_BY_ID[r["regionId"]]["nameZh"]
            name_region_to_id[(r["nameZh"], rname_zh)] = r["id"]
            if name_counts[r["nameZh"]] == 1:
                name_unique_to_id[r["nameZh"]] = r["id"]
        for tr in boss_data.get("trainers") or []:
            tr_id = tr["id"]
            tr_reg = to_loc_simp(tr.get("region") or "")
            for b in tr.get("battles") or []:
                b_title = to_loc_simp(b.get("title") or "")
                b_loc = re.split(r"[（(]", b_title, 1)[0].strip()
                matched_id = name_region_to_id.get((b_loc, tr_reg)) or name_unique_to_id.get(b_loc)
                if matched_id and tr_id not in boss_by_loc_id[matched_id]:
                    boss_by_loc_id[matched_id].append(tr_id)

    # 9. 组装详情对象
    details_by_id: dict[str, dict[str, Any]] = {}
    for rec in items_ordered:
        wt = rec["wikiTitle"]
        pz = parsed_by_wiki[wt]
        summary = pz["summary"]
        if summary and _JUNK_RE.search(summary):
            summary = ""
        det: dict[str, Any] = {
            "id": rec["id"],
            "nameZh": rec["nameZh"],
            "fullNameZh": rec["fullNameZh"],
            "wikiTitle": wt,
            "regionId": rec["regionId"],
            "category": rec["category"],
            "generations": rec["generations"],
            "pinyinInitials": rec["pinyinInitials"],
            "coordinateType": rec["coordinateType"],
            "mapCanvasId": rec["mapCanvasId"],
            "connections": rec["connections"],
            "wildEncounters": pz["wild"],
            "items": pz["items"],
            "verification": {
                "source": "52poke",
                "archiveDate": ARCHIVE_DATE,
                "wikiTitle": wt,
                "coordinateType": rec["coordinateType"],
                "hasOwnWildTable": pz["hasOwnWild"],
                "hasOwnItemTable": pz["hasOwnItem"],
            },
        }
        if summary:
            det["summary"] = clean_summary_keep_ja(summary)[:220]
        if rec.get("aliases"):
            det["aliases"] = [to_loc_simp(a) for a in rec["aliases"]]
        if rec.get("mapDesc"):
            det["mapDesc"] = to_loc_simp(rec["mapDesc"])
        if rec.get("shapes"):
            det["shapes"] = rec["shapes"]
        if rec.get("center"):
            det["center"] = rec["center"]
        if rec.get("parentLocationId"):
            det["parentLocationId"] = rec["parentLocationId"]
            det["parentNameZh"] = to_loc_simp(rec["parentNameZh"])
        if rec.get("hisuiZoneId"):
            det["hisuiZoneId"] = rec["hisuiZoneId"]
        if rec.get("coordinateNote"):
            det["coordinateNote"] = to_loc_simp(rec["coordinateNote"])
        if rec.get("linkedSubPages"):
            det["linkedSubPages"] = rec["linkedSubPages"]
        if pz.get("facilities"):
            det["facilities"] = pz["facilities"]
        if pz.get("specialNotes"):
            det["specialNotes"] = pz["specialNotes"]
        if boss_by_loc_id.get(rec["id"]):
            det["relatedBossIds"] = boss_by_loc_id[rec["id"]][:12]
        m_ent = loc_map_media.get(rec["id"])
        if m_ent:
            det["hasOriginalMap"] = True
            if m_ent.get("animated"):
                det["originalMapAnimated"] = True
            if m_ent.get("sourceFile"):
                det["originalMapSourceFile"] = str(m_ent["sourceFile"])
        s_ent = loc_scene_media.get(rec["id"])
        if s_ent:
            det["hasSceneImage"] = True
            if s_ent.get("sourceFile"):
                det["sceneSourceFile"] = str(s_ent["sourceFile"])
        details_by_id[rec["id"]] = det

    # 10. 若开启 --with-reverse，用精灵/道具/TM 已核准 locSpans 做双向补齐（不篡改 hasOwnWildTable / hasOwnItemTable）
    if args.with_reverse:
        print("[locations] 执行反向聚合（精灵 availabilityByGen + 道具 + TM locSpans）...")
        pk_added = 0
        for pk_file in sorted(POKEMON_DIR.glob("*.json")):
            if not pk_file.stem.isdigit():
                continue
            pk = json.loads(pk_file.read_text(encoding="utf-8"))
            pid = int(pk["id"])
            pname = to_loc_simp(pk["nameZh"])
            for gblk in (pk.get("distributions") or {}).get("availabilityByGen") or []:
                g = int(gblk["gen"])
                for row in gblk.get("rows") or []:
                    spans = row.get("locSpans")
                    if not spans:
                        continue
                    vers = to_loc_simp(row.get("versions") or "")[:40]
                    meth = to_loc_simp(row.get("method") or "获得")[:36]
                    note = re.sub(r"(\{\{|\}\}|\[\[|\]\]|-\{|\}-)", "", to_loc_simp(row.get("note") or "")).strip()[:80]
                    for sp in spans:
                        if isinstance(sp, list) and len(sp) == 2:
                            lid = sp[1]
                            det = details_by_id.get(lid)
                            if not det:
                                continue
                            # 若该地点已有该精灵同世代记录则不重复堆叠
                            if any(w["pokemonId"] == pid and w["gen"] == g for w in det["wildEncounters"]):
                                continue
                            wobj: dict[str, Any] = {
                                "pokemonId": pid,
                                "nameZh": pname,
                                "gen": g,
                                "versions": vers,
                                "method": meth,
                            }
                            if note:
                                wobj["condition"] = note
                            det["wildEncounters"].append(wobj)
                            pk_added += 1

        _VER_ID_TO_ZH = {
            "red": "红", "green": "绿", "blue": "蓝", "yellow": "皮卡丘",
            "gold": "金", "silver": "银", "crystal": "水晶",
            "ruby": "红宝石", "sapphire": "蓝宝石", "emerald": "绿宝石",
            "firered": "火红", "leafgreen": "叶绿",
            "diamond": "钻石", "pearl": "珍珠", "platinum": "白金",
            "heartgold": "心金", "soulsilver": "魂银",
            "black": "黑", "white": "白", "black-2": "黑2", "white-2": "白2",
            "x": "X", "y": "Y", "omega-ruby": "欧米加红宝石", "alpha-sapphire": "阿尔法蓝宝石",
            "sun": "太阳", "moon": "月亮", "ultra-sun": "究极之日", "ultra-moon": "究极之月",
            "lets-go-pikachu": "LGPE皮卡丘", "lets-go-eevee": "LGPE伊布",
            "sword": "剑", "shield": "盾",
            "brilliant-diamond": "晶灿钻石", "shining-pearl": "明亮珍珠",
            "legends-arceus": "传说阿尔宙斯",
            "scarlet": "朱", "violet": "紫",
            "legends-za": "传说Z-A",
        }
        _VG_LABEL_OVERRIDES = {
            "rgb": "红 / 绿 / 蓝", "rgby": "红 / 绿 / 蓝 / 皮卡丘", "yel": "皮卡丘",
            "gs": "金 / 银", "gsc": "金 / 银 / 水晶", "c": "水晶",
            "rs": "红宝石 / 蓝宝石", "rse": "红宝石 / 蓝宝石 / 绿宝石", "frlg": "火红 / 叶绿",
            "dp": "钻石 / 珍珠", "dpt": "钻石 / 珍珠 / 白金", "dppt": "钻石 / 珍珠 / 白金", "pt": "白金",
            "hgss": "心金 / 魂银", "bw": "黑 / 白", "b2w2": "黑2 / 白2", "bw-b2w2": "黑 / 白 / 黑2 / 白2",
            "xy": "X / Y", "oras": "欧米加红宝石 / 阿尔法蓝宝石", "xy-oras": "X / Y / ORAS",
            "sm": "太阳 / 月亮", "usum": "究极之日 / 究极之月",
            "lgpe": "Let's Go！皮卡丘 / 伊布",
            "swsh": "剑 / 盾", "bdsp": "晶灿钻石 / 明亮珍珠", "pla": "传说 阿尔宙斯",
            "sv": "朱 / 紫", "za": "传说 Z-A",
            "r": "红宝石", "sa": "蓝宝石", "e": "绿宝石",
            "hg": "心金", "ss": "魂银",
            "b": "黑", "w": "白", "b2": "黑2", "w2": "白2",
            "x": "X", "y": "Y", "or": "欧米加红宝石", "as": "阿尔法蓝宝石",
            "sun": "太阳", "moon": "月亮", "us": "究极之日", "um": "究极之月",
            "sw": "剑", "sh": "盾", "bd": "晶灿钻石", "sp": "明亮珍珠",
            "s": "朱", "v": "紫",
        }

        def _format_vg_zh(vg_key: str, ver_groups: dict[str, list[str]]) -> str:
            if vg_key in _VG_LABEL_OVERRIDES:
                return _VG_LABEL_OVERRIDES[vg_key]
            vlist = ver_groups.get(vg_key) or []
            if vlist:
                zh_names = [_VER_ID_TO_ZH.get(v, v) for v in vlist]
                if len(zh_names) <= 4:
                    return " / ".join(zh_names)
                return f"{' / '.join(zh_names[:3])} 等{len(zh_names)}版"
            return vg_key

        def _format_acq_price(price_val: Any, currency_val: Any) -> str:
            if price_val is None or price_val == "":
                return ""
            try:
                num = int(price_val)
                num_s = f"{num:,}"
            except (TypeError, ValueError):
                num_s = str(price_val).strip()
            cur = str(currency_val or "₽").strip()
            if cur in ("₽", "$", "￥"):
                return f"₽{num_s}"
            return f"{num_s} {cur}"

        def _map_acq_bucket(meth: str) -> str:
            if meth in ("shop", "exchange"):
                return "shop"
            if meth in ("npc", "gift", "quest", "trade", "reward", "minigame", "battle_facility", "craft", "raid"):
                return "npc"
            return "pickup"

        _EXCHANGE_CUR_RE = re.compile(r"(?:BP|代币|W|P|极矿石|极巨矿石|神秘碎片|谜之碎片[SL]?|铠甲矿石|矿石|碎片|FP|粉末|LP)(?:\s|$)", re.I)
        _REGULAR_POKE_RE = re.compile(r"^₽[\d,]+(?:~[\d,]+)?$")
        _TRUE_PICKUP_POS_RE = re.compile(
            r"(?:在.*旁(?:边)?捡|旁(?:边)?捡|后面(?:的)?停车场|北边(?:的)?椰树|左下角|右下角|左上角|右上角|"
            r"角落(?:捡|拾|隐藏)|草丛|树下|屋顶上捡|隐藏道具|地上捡|捡取|捡到|拾取|摇树|碎岩)"
        )
        _ACQ_NPC_KW_RE = re.compile(
            r"(?:于手机洛托姆领取|洛托姆领取|领取|赠送|获赠|给的|小桐|绅士|大姐姐|香氛姐姐|"
            r"捕虫少年|遛弯的男人|比赛获胜|大赛获胜|淘汰赛获胜|击败\d*名?训练家|奖励|展示|抽奖|竞标|机智问答)"
        )
        _ACQ_SHOP_KW_RE = re.compile(
            r"(?:R9购物广场|超值超市|薰香店|薰香商人|石头馆|满金百货店|帷幕百货|玉虹百货|水静百货|百货店|百货|"
            r"紫堇美食广场|对战自助餐厅|汇合大道旧货店|书报亭|船上商店|自动贩卖机|贩卖|出售|药房|花店|"
            r"能量咕噜|树果粉碎|粉末|兑换|换取|瓦特商店|小卖部|露天市场|购物广场|杂货店|超市|古董店)"
        )
        _LOC_SHOP_KW_RE = re.compile(
            r"(?:自动贩卖机|商店购买|贩卖|出售|书报亭|薰香店|薰香商人|超值超市|石头馆|百货店|购物广场|"
            r"美食广场|自助餐厅|旧货店|船上商店|药房|花店|瓦特商店|树果粉末|兑换处|竞技商店|露天市场|超市|古董店)"
        )

        def _is_exchange_price(price_s: str) -> bool:
            return bool(price_s and _EXCHANGE_CUR_RE.search(price_s) and not price_s.startswith("₽"))

        def _refine_acq_bucket(meth: str, shop_key: str, loc_txt: str, raw_cond: str, price_fmt: str) -> str:
            b = _map_acq_bucket(meth)
            ctx_all = " ".join(x for x in (shop_key, loc_txt, raw_cond) if x)
            is_true_pickup_pos = bool(_TRUE_PICKUP_POS_RE.search(ctx_all))
            # 严禁仅凭 shop_key == '友好商店' 强改 shop！（27 条中有 23 条是 宝可梦中心 周边捡取/NPC）
            is_pc_only_friendly = (shop_key == "友好商店" and "宝可梦中心" in ctx_all and "船上商店" not in ctx_all)
            if b == "pickup":
                if _ACQ_NPC_KW_RE.search(ctx_all):
                    return "npc"
                if _is_exchange_price(price_fmt):
                    return "shop"
                if not is_true_pickup_pos and not is_pc_only_friendly:
                    if _ACQ_SHOP_KW_RE.search(ctx_all) or (price_fmt and _REGULAR_POKE_RE.match(price_fmt)):
                        return "shop"
                    if "抽签店" in ctx_all:
                        return "npc"
                    if "市场" in shop_key and "竞标" not in ctx_all:
                        return "shop"
                    if "商店" in ctx_all and "宝可梦中心" not in ctx_all:
                        return "shop"
                # 友好商店·宝可梦中心 且非真捡取位置/非商店出售句式（如 对战搜寻器/不变之石/葛拉西蒂亚花/气势披带/护符金币）实为 NPC 赠送
                elif is_pc_only_friendly and not is_true_pickup_pos and not any(
                    pk in ctx_all for pk in ("门口", "草丛", "停车场", "椰树", "栅栏", "箱子", "西边", "东边", "南边", "北边", "垃圾桶", "长椅")
                ) and not any(sk in ctx_all for sk in ("购买", "出售", "贩卖", "商品")):
                    return "npc"
            elif b == "npc":
                if _is_exchange_price(price_fmt):
                    return "shop"
            return b

        def _ver_tokens(v_str: str) -> set[str]:
            if not v_str:
                return set()
            s = to_loc_simp(v_str)
            toks = {t.strip() for t in re.split(r"[\s/、,，·《》()（）]+", s) if t.strip()}
            return toks

        def _ver_compatible(v1: str, v2: str) -> bool:
            t1, t2 = _ver_tokens(v1), _ver_tokens(v2)
            if not t1 or not t2:
                return True
            if any(t.startswith("第") and t.endswith("世代") for t in t1) or any(t.startswith("第") and t.endswith("世代") for t in t2):
                return True
            return bool(t1 & t2)

        def _merge_cond_texts(c1: str, c2: str) -> str:
            a, b = (c1 or "").strip(), (c2 or "").strip()
            if not a:
                return b
            if not b:
                return a
            if a in b:
                return b
            if b in a:
                return a
            # 若其一是纯泛词「第X世代」，优先更具体者
            if re.fullmatch(r"第[一二三四五六七八九1-9]世代", a):
                return b
            if re.fullmatch(r"第[一二三四五六七八九1-9]世代", b):
                return a
            parts: list[str] = []
            for p in re.split(r"\s*·\s*", f"{a} · {b}"):
                pc = p.strip()
                if pc and pc not in parts:
                    parts.append(pc)
            return " · ".join(parts)[:160]

        _TM_CLOSED_PREFIXES = (
            "制作", "XY", "ORAS", "HGSS", "DPPt", "BW", "B2W2",
            "FRLG", "RSE", "DP", "Pt", "SM", "USUM", "RS", "E", "OR", "AS",
        )
        _TM_PREFIX_RE = re.compile(
            r"^\s*(" + "|".join(_TM_CLOSED_PREFIXES) + r")\s*[：:]\s*",
        )
        _TM_DETACH_OK_LOCS = {"对战公园", "对战开拓区", "帷幕游戏城"}

        def _parse_tm_price_token(txt: str) -> tuple[str, str]:
            """从紧随地点 span 的文本中提取价格与剩余条件文本。返回 (price_fmt, rem_cond)。"""
            if not txt:
                return "", ""
            s = to_loc_simp(txt).strip()
            price_out = ""
            # 1) 括号价格（$10,000 / 80BP / 6000代币 / 2000W）
            m_par = re.search(
                r"[（(]\s*(\$\s*[\d,]+|[\d,]+\s*BP|[\d,]+\s*代币|[\d,]+\s*W)\s*[）)]",
                s,
                re.I,
            )
            if m_par:
                price_out = _format_price_text(m_par.group(1))
                s = (s[: m_par.start()] + " " + s[m_par.end() :]).strip()
            else:
                # 2) 无括号如 "小卖部10BP"
                m_bare = re.search(r"([\d,]+\s*BP|[\d,]+\s*代币|[\d,]+\s*W|\$\s*[\d,]+)", s, re.I)
                if m_bare:
                    price_out = _format_price_text(m_bare.group(1))
                    s = (s[: m_bare.start()] + " " + s[m_bare.end() :]).strip()
            s = re.sub(r"^\s*[：:·/，,、]+\s*", "", s)
            s = re.sub(r"\s*[：:·/，,、]+\s*$", "", s)
            s = re.sub(r"\s+", " ", s).strip()
            return price_out, s

        def _extract_tm_clause_info(loc_spans: list[Any], target_pool_idx: int) -> tuple[str, str]:
            """基于 locSpans 按分号切分子句、严禁跨子句取价，提取目标地点的专属 (price, condition)。"""
            # 1) 按顶层 ；/; 切成子句（保护括号内）
            clauses: list[list[Any]] = [[]]
            depth = 0
            for tok in loc_spans:
                if isinstance(tok, list):
                    clauses[-1].append(tok)
                    continue
                s = str(tok)
                buf = ""
                for ch in s:
                    if ch in "（(":
                        depth += 1
                        buf += ch
                    elif ch in "）)":
                        depth = max(0, depth - 1)
                        buf += ch
                    elif depth == 0 and ch in "；;":
                        if buf:
                            clauses[-1].append(buf)
                            buf = ""
                        clauses.append([])
                    else:
                        buf += ch
                if buf:
                    clauses[-1].append(buf)

            best_price = ""
            cond_parts: list[str] = []
            for cl in clauses:
                if not cl:
                    continue
                # 检测前缀
                prefix = ""
                cl_work = list(cl)
                if isinstance(cl_work[0], str):
                    m_p = _TM_PREFIX_RE.match(cl_work[0])
                    if m_p:
                        prefix = m_p.group(1)
                        rest = cl_work[0][m_p.end() :]
                        cl_work[0] = rest
                if prefix == "制作":
                    continue
                # 是否包含目标地点 span
                if not any(isinstance(t, list) and len(t) == 2 and t[1] == target_pool_idx for t in cl_work):
                    continue

                # 按顶层 、 拆分项（保护括号内）
                items_in_cl: list[list[Any]] = [[]]
                d2 = 0
                for tok in cl_work:
                    if isinstance(tok, list):
                        items_in_cl[-1].append(tok)
                        continue
                    buf = ""
                    for ch in str(tok):
                        if ch in "（(":
                            d2 += 1
                            buf += ch
                        elif ch in "）)":
                            d2 = max(0, d2 - 1)
                            buf += ch
                        elif d2 == 0 and ch == "、":
                            if buf:
                                items_in_cl[-1].append(buf)
                                buf = ""
                            items_in_cl.append([])
                        else:
                            buf += ch
                    if buf:
                        items_in_cl[-1].append(buf)

                for idx_it, it_toks in enumerate(items_in_cl):
                    hit_span = next(
                        (t for t in it_toks if isinstance(t, list) and len(t) == 2 and t[1] == target_pool_idx),
                        None,
                    )
                    if not hit_span:
                        continue
                    loc_label = to_loc_simp(str(hit_span[0] or "")).strip()
                    pos_in_it = it_toks.index(hit_span)
                    tail_txt = "".join(
                        t if isinstance(t, str) else str(t[0])
                        for t in it_toks[pos_in_it + 1 :]
                    )
                    pr, rem = _parse_tm_price_token(tail_txt)
                    # 脱离回退：仅当下一项为「捡拾特性（价格）」且命中地点为对战设施/游戏城时绑定尾价
                    if not pr and idx_it + 1 < len(items_in_cl):
                        nxt_txt = to_loc_simp("".join(t if isinstance(t, str) else str(t[0]) for t in items_in_cl[idx_it + 1]))
                        if "捡拾特性" in nxt_txt and loc_label in _TM_DETACH_OK_LOCS:
                            pr_fb, _ = _parse_tm_price_token(nxt_txt)
                            if pr_fb:
                                pr = pr_fb
                    if pr and not best_price:
                        best_price = pr
                    seg_parts: list[str] = []
                    if prefix:
                        seg_parts.append(prefix)
                    if rem:
                        seg_parts.append(rem)
                    if seg_parts:
                        seg_str = " ".join(seg_parts)
                        if seg_str not in cond_parts:
                            cond_parts.append(seg_str)

            return best_price, " · ".join(cond_parts)[:140]

        # 预处理：收集地点自有表中的合并描述行（如 以太乐园 的「全部的 存储碟 | 2F，登入名人堂后格拉吉欧赠送」）
        merged_group_rules: dict[tuple[str, int], list[dict[str, Any]]] = defaultdict(list)
        for lid, det in details_by_id.items():
            for x in det["items"]:
                nm = to_loc_simp(x.get("nameZh") or "")
                m_all = re.match(r"^全部的\s*(.+)$", nm)
                if m_all:
                    suffix = m_all.group(1).strip()
                    if len(suffix) >= 2:
                        merged_group_rules[(lid, int(x.get("gen") or 0))].append({
                            "suffix": suffix,
                            "bucket": x.get("bucket") or "npc",
                            "condition": x.get("condition") or "",
                            "versions": x.get("versions") or "",
                            "placeholder_obj": x,
                            "expanded": False,
                        })

        it_added = 0
        it_enriched = 0
        it_skipped_weak = 0
        if ITEM_ACQ_PATH.exists():
            acq = json.loads(ITEM_ACQ_PATH.read_text(encoding="utf-8"))
            loc_pool = acq.get("locPool") or []
            ver_groups = acq.get("versionGroups") or {}
            if loc_pool:
                for it_id, it_obj in (acq.get("items") or {}).items():
                    it_name = next((to_loc_simp(x["nameZh"]) for x in items_data["items"] if x["id"] == it_id), it_id)
                    for e in it_obj.get("entries") or []:
                        # item-acquisitions.json compact-v1:
                        # [0]gen [1]vg [2]method [3]repeatable [4]location [5]shopKey
                        # [6]price [7]currency [8]dlcName [9]condition [10]rawText [11]conf
                        # [12]locSpans [13]condLocSpans（100% 停用 slot 13！）
                        if not isinstance(e, list) or len(e) < 13:
                            continue
                        if not isinstance(e[12], list):
                            continue
                        gen = int(e[0])
                        vg_key = str(e[1] or "")
                        ver_zh = _format_vg_zh(vg_key, ver_groups)
                        meth = str(e[2] or "")
                        loc_txt = to_loc_simp(str(e[4] or "")).strip() if len(e) > 4 and e[4] else ""
                        shop_key = to_loc_simp(str(e[5] or "")).strip() if len(e) > 5 and e[5] else ""
                        price_fmt = _format_acq_price(e[6] if len(e) > 6 else None, e[7] if len(e) > 7 else None)
                        dlc_name = to_loc_simp(str(e[8] or "")).strip() if len(e) > 8 and e[8] else ""
                        raw_cond = to_loc_simp(str(e[9] or "")).strip() if len(e) > 9 and e[9] else ""
                        bucket = _refine_acq_bucket(meth, shop_key, loc_txt, raw_cond, price_fmt)

                        # 严格防误：pickup/other 不携带价格；npc 不携带常规 ₽ 错贴价
                        eff_price = price_fmt
                        if bucket in ("pickup", "other"):
                            eff_price = ""
                        elif bucket == "npc" and _REGULAR_POKE_RE.match(eff_price):
                            eff_price = ""

                        # 仅遍历 slot 12（彻底根除 slot 13 前置/排除/方位误挂与跨地区串库）
                        # 唯一精确白名单：信使鸟包包分店城市（loc_txt == shop_key == "信使鸟包包" 且 meth == "shop"，仅放行 paldea-* 且排除前置/方位词）
                        _s12_full = "".join(t if isinstance(t, str) else str(t[0]) for t in e[12])
                        _s12_has_cond_kw = bool(re.search(r"(?:通过|除|完成|战胜|打败|得到|获得|遇到|选择|考验)", _s12_full))
                        _target_lids: list[str] = []
                        _paren_depth = 0
                        for sp in e[12]:
                            if isinstance(sp, str):
                                for _ch in sp:
                                    if _ch in "（(":
                                        _paren_depth += 1
                                    elif _ch in "）)":
                                        _paren_depth = max(0, _paren_depth - 1)
                                continue
                            if not (isinstance(sp, list) and len(sp) == 2 and isinstance(sp[1], int)):
                                continue
                            if _paren_depth > 0 and _s12_has_cond_kw:
                                continue
                            _target_lids.append(loc_pool[sp[1]])

                        _is_delibird_branch = (
                            loc_txt == "信使鸟包包"
                            and meth == "shop"
                            and shop_key == "信使鸟包包"
                            and len(e) > 13
                            and isinstance(e[13], list)
                        )
                        if _is_delibird_branch:
                            _s13_full = "".join(t if isinstance(t, str) else str(t[0]) for t in e[13])
                            if not re.search(r"(?:除|以外|通过|战胜|打败|得到|获得|遇到|选择|考验|北边|南边|东边|西边)", _s13_full):
                                for sp13 in e[13]:
                                    if isinstance(sp13, list) and len(sp13) == 2 and isinstance(sp13[1], int):
                                        _lid13 = loc_pool[sp13[1]]
                                        if _lid13.startswith("paldea-") and _lid13 not in _target_lids:
                                            _target_lids.append(_lid13)

                        for lid in _target_lids:
                            det = details_by_id.get(lid)
                            if not det:
                                continue

                            # 命中合并行规则（如 以太乐园 17 个存储碟）
                            m_rule_hit = None
                            for mr in merged_group_rules.get((lid, gen)) or []:
                                if mr["suffix"] in it_name:
                                    m_rule_hit = mr
                                    break

                            # 拼装保留信息量的条件备注（信使鸟包包分店剥离冗余城市名前缀，保留如「完成主线剧情后」）
                            cond_parts: list[str] = []
                            if dlc_name:
                                cond_parts.append(dlc_name)
                            if shop_key and shop_key != det["nameZh"] and shop_key not in cond_parts:
                                cond_parts.append(shop_key)
                            if loc_txt and loc_txt != det["nameZh"] and loc_txt != shop_key and "、" not in loc_txt and len(loc_txt) <= 32:
                                cond_parts.append(loc_txt)
                            _eff_raw_cond = raw_cond
                            if _is_delibird_branch and _eff_raw_cond:
                                _city_nm = det["nameZh"]
                                if _eff_raw_cond == _city_nm:
                                    _eff_raw_cond = ""
                                elif _eff_raw_cond.startswith((f"{_city_nm}，", f"{_city_nm},", f"{_city_nm} ")):
                                    _eff_raw_cond = _eff_raw_cond[len(_city_nm) :].lstrip("，, ·")
                            if _eff_raw_cond and _eff_raw_cond not in cond_parts:
                                cond_parts.append(_eff_raw_cond)
                            merged_cond = " · ".join(cond_parts)[:160]

                            use_bucket = bucket
                            use_price = eff_price
                            use_ver = ver_zh[:40]
                            if m_rule_hit is not None:
                                use_bucket = m_rule_hit["bucket"]
                                merged_cond = _merge_cond_texts(m_rule_hit["condition"], merged_cond)
                                if use_bucket == "npc" and _REGULAR_POKE_RE.match(use_price):
                                    use_price = ""
                                if not use_ver and m_rule_hit["versions"]:
                                    use_ver = m_rule_hit["versions"]
                                m_rule_hit["expanded"] = True

                            # 跳过凯那市等已从平面表精确采出粉末价的错误 pickup 弱行（如 元气粉 80粉末）
                            same_id_gen = [
                                x for x in det["items"]
                                if x.get("itemId") == it_id and int(x.get("gen") or 0) == gen
                            ]
                            if (
                                meth == "pickup"
                                and "粉末" in raw_cond
                                and any(x.get("bucket") == "shop" and "粉末" in (x.get("price") or "") for x in same_id_gen)
                            ):
                                it_skipped_weak += 1
                                continue

                            # 跳过弱冗余反向行：多地名(、) + 空 raw_cond 且同 (itemId, gen) 已有任意条目
                            if "、" in loc_txt and not raw_cond and m_rule_hit is None and same_id_gen:
                                it_skipped_weak += 1
                                continue

                            # 严格同桶补全（严禁跨桶贴价！且尽量版本兼容；含跨世代合并标注如「第3世代 / 第6世代」的商店行视为已覆盖）
                            if use_bucket == "shop" and not use_price:
                                covered_multi_gen_shop = next(
                                    (
                                        x for x in det["items"]
                                        if x.get("itemId") == it_id
                                        and x.get("bucket") == "shop"
                                        and f"第{gen}世代" in (x.get("versions") or "")
                                    ),
                                    None,
                                )
                                if covered_multi_gen_shop is not None:
                                    it_skipped_weak += 1
                                    continue
                            same_bucket = [x for x in same_id_gen if x.get("bucket") == use_bucket]
                            existing_match = next(
                                (x for x in same_bucket if _ver_compatible(x.get("versions") or "", use_ver)),
                                None,
                            )
                            if existing_match is not None:
                                updated = False
                                if use_price and not existing_match.get("price"):
                                    existing_match["price"] = use_price
                                    updated = True
                                if merged_cond and not existing_match.get("condition"):
                                    existing_match["condition"] = merged_cond
                                    updated = True
                                if updated:
                                    it_enriched += 1
                                continue

                            # 若已有不同桶的同 (itemId, gen) 条目，且当前只是无明确条件的 pickup 弱行，跳过避免制造幽灵行
                            if same_id_gen and use_bucket == "pickup" and not raw_cond and m_rule_hit is None:
                                it_skipped_weak += 1
                                continue

                            new_item: dict[str, Any] = {
                                "itemId": it_id,
                                "nameZh": it_name,
                                "bucket": use_bucket,
                                "gen": gen,
                                "versions": use_ver,
                            }
                            if use_price:
                                new_item["price"] = use_price
                            if merged_cond:
                                new_item["condition"] = merged_cond
                            det["items"].append(new_item)
                            it_added += 1

        # 清理已展开为独立行的「全部的 XXX」占位行（如 以太乐园 的 全部的 存储碟）
        expanded_placeholder_ids = {
            id(mr["placeholder_obj"])
            for mrs in merged_group_rules.values()
            for mr in mrs
            if mr["expanded"]
        }
        if expanded_placeholder_ids:
            for det in details_by_id.values():
                det["items"] = [x for x in det["items"] if id(x) not in expanded_placeholder_ids]

        tm_added = 0
        tm_replaced = 0
        tm_enriched = 0
        if TM_CATALOG_PATH.exists():
            tm_data = json.loads(TM_CATALOG_PATH.read_text(encoding="utf-8"))
            tm_pool = tm_data.get("locPool") or []
            if tm_pool:
                # 建 (tmCode, gen) -> tm_entry 索引，供雪中溪谷招式记录等补全 tmId
                for ent in tm_data.get("entries") or []:
                    spans = ent.get("locSpans")
                    if not spans:
                        continue
                    ent_gen = int(ent["gen"])
                    ent_code = ent["code"]
                    seen_pool_idx: set[int] = set()
                    for sp in spans:
                        if not (isinstance(sp, list) and len(sp) == 2 and isinstance(sp[1], int)):
                            continue
                        pidx = sp[1]
                        if pidx in seen_pool_idx:
                            continue
                        seen_pool_idx.add(pidx)
                        lid = tm_pool[pidx]
                        det = details_by_id.get(lid)
                        if not det:
                            continue

                        parsed_price, parsed_cond = _extract_tm_clause_info(spans, pidx)
                        existing_tm = next((x for x in det["items"] if x.get("tmId") == ent["id"]), None)
                        if existing_tm is not None:
                            u = False
                            if parsed_price and not existing_tm.get("price"):
                                existing_tm["price"] = parsed_price
                                u = True
                            if parsed_cond:
                                mc = _merge_cond_texts(existing_tm.get("condition") or "", parsed_cond)
                                if mc != (existing_tm.get("condition") or ""):
                                    existing_tm["condition"] = mc
                                    u = True
                            if u:
                                tm_enriched += 1
                            continue

                        # 清理同 (tmCode, gen) 无 tmId 的原始 TM 重复行，并保留其有用的 condition/price/sourceSubPage
                        preserved_cond = ""
                        preserved_price = ""
                        preserved_sub = ""
                        kept_items = []
                        for x in det["items"]:
                            if (
                                x.get("bucket") == "tm"
                                and not x.get("tmId")
                                and x.get("tmCode") == ent_code
                                and int(x.get("gen") or 0) == ent_gen
                            ):
                                if x.get("condition"):
                                    preserved_cond = _merge_cond_texts(preserved_cond, x["condition"])
                                if not preserved_price and x.get("price"):
                                    preserved_price = x["price"]
                                if not preserved_sub and x.get("sourceSubPage"):
                                    preserved_sub = x["sourceSubPage"]
                                tm_replaced += 1
                                continue
                            kept_items.append(x)
                        det["items"] = kept_items

                        final_price = preserved_price or parsed_price
                        final_cond = _merge_cond_texts(preserved_cond, parsed_cond)
                        new_tm: dict[str, Any] = {
                            "tmId": ent["id"],
                            "tmCode": ent_code,
                            "moveNameZh": ent["moveNameZh"],
                            "nameZh": f"{ent_code} {ent['moveNameZh']}",
                            "bucket": "tm",
                            "gen": ent_gen,
                            "versions": ent["gameGroup"],
                        }
                        if final_cond:
                            new_tm["condition"] = final_cond
                        if final_price:
                            new_tm["price"] = final_price
                        if preserved_sub:
                            new_tm["sourceSubPage"] = preserved_sub
                        det["items"].append(new_tm)
                        tm_added += 1

                # 为地点自有表里的 TR/TM（如 雪中溪谷 招式记录表）补齐 tmId
                tm_by_code_gen: dict[tuple[str, int], dict[str, Any]] = {}
                for ent in tm_data.get("entries") or []:
                    tm_by_code_gen[(ent["code"], int(ent["gen"]))] = ent
                for det in details_by_id.values():
                    for x in det["items"]:
                        if x.get("bucket") == "tm" and not x.get("tmId") and x.get("tmCode"):
                            hit = tm_by_code_gen.get((x["tmCode"], int(x.get("gen") or 0)))
                            if hit:
                                x["tmId"] = hit["id"]
                                if not x.get("moveNameZh"):
                                    x["moveNameZh"] = hit["moveNameZh"]

        print(
            f"  反向补齐: 精灵={pk_added}, 道具={it_added} (补全原行={it_enriched}, 跳过弱冗余={it_skipped_weak}), "
            f"TM={tm_added} (补全原行={tm_enriched}, 去重替换原始TM={tm_replaced})"
        )

    # 10b. 统一兜底清理所有展示字段中的残留繁体字、脏币种、残余误桶与精确重复行
    _local_ex_cur_re = re.compile(r"(?:BP|代币|W|P|极矿石|极巨矿石|神秘碎片|谜之碎片[SL]?|铠甲矿石|矿石|碎片|FP|粉末|LP)(?:\s|$)", re.I)
    _local_reg_poke_re = re.compile(r"^₽[\d,]+(?:~[\d,]+)?$")
    _local_true_pickup_re = re.compile(
        r"(?:在.*旁(?:边)?捡|旁(?:边)?捡|后面(?:的)?停车场|北边(?:的)?椰树|左下角|右下角|左上角|右上角|"
        r"角落(?:捡|拾|隐藏)|草丛|树下|屋顶上捡|隐藏道具|地上捡|捡取|捡到|拾取|摇树|碎岩|"
        r"入口的[东南西北]|门口[东南西北]?|旁边的|[东南西北]边)"
    )
    _local_shop_kw_re = re.compile(
        r"(?:自动贩卖机|商店购买|贩卖|出售|书报亭|薰香店|薰香商人|超值超市|石头馆|百货店|购物广场|"
        r"美食广场|自助餐厅|旧货店|船上商店|药房|花店|瓦特商店|树果粉末|兑换处|竞技商店|露天市场|超市|古董店)"
    )
    _local_trainer_junk_re = re.compile(r"(?:招式未知|在对战中不会使用道具|\bLv\.?\s*\d+)", re.I)

    for det in details_by_id.values():
        det["nameZh"] = to_loc_simp(det["nameZh"])
        det["fullNameZh"] = to_loc_simp(det["fullNameZh"])
        if det.get("summary"):
            det["summary"] = clean_summary_keep_ja(det["summary"])
        if det.get("mapDesc"):
            det["mapDesc"] = to_loc_simp(det["mapDesc"])
        if det.get("parentNameZh"):
            det["parentNameZh"] = to_loc_simp(det["parentNameZh"])
        if det.get("coordinateNote"):
            det["coordinateNote"] = to_loc_simp(det["coordinateNote"])
        if det.get("facilities"):
            det["facilities"] = [to_loc_simp(x) for x in det["facilities"] if to_loc_simp(x)]
        if det.get("specialNotes"):
            det["specialNotes"] = [to_loc_simp(x) for x in det["specialNotes"] if to_loc_simp(x)]
        for conn in det.get("connections") or []:
            if conn.get("label"):
                conn["label"] = to_loc_simp(conn["label"])
        for w in det.get("wildEncounters") or []:
            for fk in ("nameZh", "versions", "method", "condition"):
                if w.get(fk):
                    w[fk] = to_loc_simp(str(w[fk]))

        cleaned_items: list[dict[str, Any]] = []
        seen_exact_items: set[tuple[Any, ...]] = set()
        for it in det.get("items") or []:
            for fk in ("nameZh", "moveNameZh", "versions", "condition"):
                if it.get(fk):
                    it[fk] = to_loc_simp(str(it[fk]))
            if it.get("condition"):
                it["condition"] = re.sub(r"(?:\s*·\s*){2,}", " · ", it["condition"]).strip(" ·")
            if it.get("price"):
                p_fmt = _format_price_text(str(it["price"]))
                if p_fmt:
                    it["price"] = p_fmt
                else:
                    it.pop("price", None)
            # 若 TM 缺 moveNameZh 但 nameZh 含括号招式名，兜底补齐
            if it.get("bucket") == "tm" and not it.get("moveNameZh"):
                tc, mv = _parse_tm_info_from_name(it.get("nameZh") or "")
                if tc and not it.get("tmCode"):
                    it["tmCode"] = tc
                if mv:
                    it["moveNameZh"] = mv
            # 清理残余桶与价格一致性，并剔除混入 other 的训练家/对战表残渣
            b = it.get("bucket") or "other"
            cond_s = it.get("condition") or ""
            price_s = it.get("price") or ""
            if b == "other" and (_local_trainer_junk_re.search(it.get("nameZh") or "") or _local_trainer_junk_re.search(cond_s)):
                continue
            if b in ("pickup", "other"):
                if price_s:
                    if not _local_true_pickup_re.search(cond_s):
                        it["bucket"] = "shop"
                        b = "shop"
                    else:
                        it.pop("price", None)
                        price_s = ""
                elif _local_shop_kw_re.search(cond_s) and not _local_true_pickup_re.search(cond_s):
                    it["bucket"] = "shop"
                    b = "shop"
                elif "抽签店" in cond_s and "超市" not in cond_s:
                    it["bucket"] = "npc"
                    b = "npc"
            elif b == "npc" and price_s:
                if _local_ex_cur_re.search(price_s) and not price_s.startswith("₽"):
                    it["bucket"] = "shop"
                    b = "shop"
                elif _local_reg_poke_re.match(price_s):
                    it.pop("price", None)
                    price_s = ""

            sig = (
                it.get("itemId") or it.get("nameZh") or "",
                it.get("tmId") or it.get("tmCode") or "",
                it.get("bucket") or "",
                int(it.get("gen") or 0),
                it.get("versions") or "",
                it.get("condition") or "",
                it.get("price") or "",
            )
            if sig in seen_exact_items:
                continue
            seen_exact_items.add(sig)
            cleaned_items.append(it)
        det["items"] = cleaned_items

    # 10b2. 传统 9 地区 region_only 高置信父地点坐标继承（规则 A：共用原版定位图；规则 B：确定同址附属子建筑）
    # 严禁触碰开放世界 5 地区、究极空间、幻之系列与地下大洞窟
    ow_regions_keep = {"hisui", "paldea", "kitakami", "blueberry", "lumiose-za"}
    poly_by_reg_orig: dict[tuple[str, str], list[str]] = defaultdict(list)
    for lid, det in details_by_id.items():
        if det["regionId"] in ow_regions_keep:
            continue
        if det["coordinateType"] in ("exact_polygon", "exact_point") and det.get("originalMapSourceFile"):
            poly_by_reg_orig[(det["regionId"], det["originalMapSourceFile"])].append(lid)

    def _apply_parent_inherit(child_det: dict[str, Any], parent_det: dict[str, Any], note: str) -> bool:
        if child_det["id"] == parent_det["id"] or child_det["regionId"] != parent_det["regionId"]:
            return False
        if not parent_det.get("shapes") or not parent_det.get("center"):
            return False
        child_det["coordinateType"] = "parent_inherited"
        child_det["mapCanvasId"] = parent_det["mapCanvasId"]
        child_det["parentLocationId"] = parent_det["id"]
        child_det["parentNameZh"] = parent_det["nameZh"]
        child_det["shapes"] = [dict(sh, coords=list(sh["coords"])) for sh in parent_det["shapes"]]
        child_det["center"] = list(parent_det["center"])
        child_det["coordinateNote"] = note
        if "verification" in child_det:
            child_det["verification"]["coordinateType"] = "parent_inherited"
        return True

    inh_a = 0
    for lid, det in details_by_id.items():
        if det["regionId"] in ow_regions_keep or det["coordinateType"] != "region_only":
            continue
        sf = det.get("originalMapSourceFile")
        if not sf:
            continue
        owners = poly_by_reg_orig.get((det["regionId"], sf)) or []
        if len(owners) == 1:
            pdet = details_by_id.get(owners[0])
            if pdet and _apply_parent_inherit(
                det,
                pdet,
                f"与{pdet['nameZh']}共用同一原版定位图，地图高亮其所在区域",
            ):
                inh_a += 1

    # 规则 B：确定同址附属子建筑白名单
    inh_b = 0
    explicit_parent_pairs: list[tuple[str, str, str]] = [
        ("kanto-cerulean-cave", "kanto-cerulean-city", "位于华蓝市西北侧，互动总图高亮华蓝市位置（原版动图请切上方视角）"),
        ("sinnoh-battle-frontier-gen4", "sinnoh-battle-park", "位于对战公园（对战开拓区），地图高亮对战公园位置"),
        ("sinnoh-battle-castle-gen4", "sinnoh-battle-park", "位于神奥对战开拓区（对战公园）内"),
        ("sinnoh-battle-tower-gen4", "sinnoh-battle-park", "位于神奥对战开拓区（对战公园）内"),
        ("sinnoh-battle-factory-gen4", "sinnoh-battle-park", "位于神奥对战开拓区（对战公园）内"),
        ("sinnoh-battle-hall", "sinnoh-battle-park", "位于神奥对战开拓区（对战公园）内"),
        ("sinnoh-battle-arcade", "sinnoh-battle-park", "位于神奥对战开拓区（对战公园）内"),
        ("galar-tower-summit", "galar-hammerlocke", "位于拳关市竞技场塔顶，地图高亮拳关市位置"),
        ("galar-energy-plant", "galar-hammerlocke", "位于拳关市竞技场地下，地图高亮拳关市位置"),
    ]
    for cid_s, pid_s, note_s in explicit_parent_pairs:
        cdet = details_by_id.get(cid_s)
        pdet = details_by_id.get(pid_s)
        if cdet and pdet and _apply_parent_inherit(cdet, pdet, note_s):
            inh_b += 1

    # 卡洛斯：密阿雷市下属咖啡馆 / 餐馆 / 美发沙龙
    lumiose_det = details_by_id.get("kalos-lumiose-city")
    if lumiose_det:
        for lid, det in details_by_id.items():
            if det["regionId"] != "kalos" or det["coordinateType"] != "region_only":
                continue
            sm = str(det.get("summary") or "")
            if any(k in sm for k in ("密阿雷市的咖啡馆", "密阿雷市的餐馆", "密阿雷市 的美发店", "密阿雷市 的咖啡馆")):
                if _apply_parent_inherit(det, lumiose_det, "位于密阿雷市内，地图高亮密阿雷市位置"):
                    inh_b += 1
    if inh_a or inh_b:
        print(f"[locations] 传统地区坐标继承完成: 规则A(共用原版图)={inh_a}, 规则B(同址子建筑)={inh_b}")

    # 10c. 为所有存在下属子地点的父地点注入 subLocations（含最终 wildCount/itemCount；不入 locations-index.json）
    children_by_parent: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for det in details_by_id.values():
        pid = det.get("parentLocationId")
        if pid and pid in details_by_id and pid != det["id"]:
            children_by_parent[pid].append(det)
    for pid, kids in children_by_parent.items():
        kids_sorted = sorted(kids, key=_natural_loc_sort_key)
        details_by_id[pid]["subLocations"] = [
            {
                "id": k["id"],
                "nameZh": k["nameZh"],
                "category": k["category"],
                "wildCount": len(k["wildEncounters"]),
                "itemCount": len([x for x in k["items"] if x["bucket"] != "tm"]),
            }
            for k in kids_sorted
        ]

    # 11. 生成索引项（不含 wildEncounters/items/connections/subLocations 明细，保持体积轻量）
    index_locations: list[dict[str, Any]] = []
    region_counts: Counter[str] = Counter()
    coord_counts: Counter[str] = Counter()
    for rec in items_ordered:
        det = details_by_id[rec["id"]]
        region_counts[det["regionId"]] += 1
        coord_counts[det["coordinateType"]] += 1
        idx_item: dict[str, Any] = {
            "id": det["id"],
            "nameZh": det["nameZh"],
            "fullNameZh": det["fullNameZh"],
            "wikiTitle": det["wikiTitle"],
            "regionId": det["regionId"],
            "category": det["category"],
            "generations": det["generations"],
            "pinyinInitials": det["pinyinInitials"],
            "coordinateType": det["coordinateType"],
            "mapCanvasId": det["mapCanvasId"],
            "wildCount": len(det["wildEncounters"]),
            "itemCount": len([x for x in det["items"] if x["bucket"] != "tm"]),
            "tmCount": len([x for x in det["items"] if x["bucket"] == "tm"]),
            "connectionCount": len(det["connections"]),
        }
        if det.get("aliases"):
            idx_item["aliases"] = det["aliases"]
        if det.get("shapes"):
            idx_item["shapes"] = det["shapes"]
        if det.get("center"):
            idx_item["center"] = det["center"]
        if det.get("parentLocationId"):
            idx_item["parentLocationId"] = det["parentLocationId"]
            idx_item["parentNameZh"] = det["parentNameZh"]
        if det.get("hisuiZoneId"):
            idx_item["hisuiZoneId"] = det["hisuiZoneId"]
        if det.get("coordinateNote"):
            idx_item["coordinateNote"] = det["coordinateNote"]
        if det.get("hasOriginalMap"):
            idx_item["hasOriginalMap"] = True
        if det.get("originalMapAnimated"):
            idx_item["originalMapAnimated"] = True
        if det.get("originalMapSourceFile"):
            idx_item["originalMapSourceFile"] = det["originalMapSourceFile"]
        if det.get("hasSceneImage"):
            idx_item["hasSceneImage"] = True
        if det.get("sceneSourceFile"):
            idx_item["sceneSourceFile"] = det["sceneSourceFile"]
        index_locations.append(idx_item)

    # 12. 写出 .cache/locations_title_map.json
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    wiki_title_to_id: dict[str, str] = {r["wikiTitle"]: r["id"] for r in items_ordered}
    title_map_payload = {
        "archiveDate": ARCHIVE_DATE,
        "locationCount": len(wiki_title_to_id),
        "wikiTitleToId": wiki_title_to_id,
        "subPageToParent": sub_page_to_parent,
    }
    OUT_TITLE_MAP_PATH.write_text(
        json.dumps(title_map_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 13. 写出 public/data/locations-index.json
    regions_meta = [
        {
            "id": r["id"],
            "nameZh": r["nameZh"],
            "genLabel": r["genLabel"],
            "defaultCanvasId": r["defaultCanvasId"],
            "canvasIds": r["canvasIds"],
            "locationCount": region_counts[r["id"]],
        }
        for r in REGION_SPECS
    ]
    index_payload = {
        "version": 1,
        "source": "52poke",
        "archiveDate": ARCHIVE_DATE,
        "locationCount": len(index_locations),
        "regions": regions_meta,
        "canvases": manifest_canvases,
        "locations": index_locations,
        "subPageToParent": sub_page_to_parent,
    }
    idx_bytes = json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    idx_kb = len(idx_bytes) / 1024.0
    OUT_INDEX_PATH.write_bytes(idx_bytes)

    # 14. 写出 public/data/locations/region-<regionId>.json
    OUT_LOC_DIR.mkdir(parents=True, exist_ok=True)
    total_region_bytes = 0
    print("[locations] 地区分片统计:")
    for r in REGION_SPECS:
        rid = r["id"]
        loc_map = {det["id"]: det for det in details_by_id.values() if det["regionId"] == rid}
        payload = {
            "version": 1,
            "regionId": rid,
            "archiveDate": ARCHIVE_DATE,
            "locations": loc_map,
        }
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        out_p = OUT_LOC_DIR / f"region-{rid}.json"
        out_p.write_bytes(raw)
        total_region_bytes += len(raw)
        print(f"  region-{rid}.json: count={len(loc_map)}, size={len(raw)/1024:.1f} KB")

    print("=" * 68)
    print(f"[locations] 全部完成！耗时={time.perf_counter() - t0:.1f}s")
    print(f"  地点总数: {len(index_locations)}")
    print(f"  coordinateType 分布: {dict(coord_counts)}")
    print(f"  subPageToParent 映射数: {len(sub_page_to_parent)}")
    print(f"  locations-index.json: {idx_kb:.1f} KB")
    print(f"  locations/ 分片总计: {total_region_bytes/1024/1024:.2f} MB")
    print(f"  .cache/locations_title_map.json: {OUT_TITLE_MAP_PATH.stat().st_size/1024:.1f} KB")
    if idx_kb > 1200.0:
        print("FAIL: locations-index.json 超过 1.2 MB！请立即压缩或上报 @coordinator")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
