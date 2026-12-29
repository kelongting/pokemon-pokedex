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

_DEFAULT_VENV_PYTHON = Path("/Users/mac/Documents/my github/52poke-wiki/.venv/bin/python")
try:
    from bs4 import BeautifulSoup, Tag
    from libzim.reader import Archive
except ImportError:
    if (
        _DEFAULT_VENV_PYTHON.exists()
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

XML_PATH = WIKI_DATA_DIR / "52poke-2026.09.27.xml.gz"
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
    {"id": "kanto", "nameZh": "关都", "genLabel": "第1/3/4/7世代", "defaultCanvasId": "kanto", "canvasIds": ["kanto"]},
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
}
EXCLUDED_CAT_KEYWORDS = (
    "Pokopia", "不可思议迷宫", "不可思議迷宮", "Pokémon Sleep", "大集结", "大集結",
    "名侦探皮卡丘", "名偵探皮卡丘", "宝可梦巡护员", "寶可夢巡護員", "Pokémon Masters",
    "宝可梦探险寻宝", "寶可夢探險尋寶", "消歧义", "消歧義", "动画地点", "動畫地點", "漫画地点", "漫畫地點",
    "Pokémon GO", "宝可梦弹珠台", "欧雷", "歐雷", "蓝蒂尔", "藍蒂爾", "宝可乌托邦",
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

    def _consume_block(canvas_id: str, block_body: str) -> None:
        meta = manifest_canvases.get(canvas_id)
        if not meta:
            return
        cw, ch = int(meta["coordWidth"]), int(meta["coordHeight"])
        for line in block_body.splitlines():
            ls = line.strip()
            if not re.match(r"^(rect|circle|poly)\s+", ls):
                continue
            sh = _parse_shape_line(ls)
            if sh is None:
                continue
            # 边界 clamp（允许 <= 2px 舍入误差；若显著越界则跳过）
            coords = sh["coords"]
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

    # 1. 关都：HGSS 分支（第 3 个 imagemap，跳过真新镇与 LGPE）
    k_txt = map_templates.get("Template:关都地图", "")
    for blk in _iter_tag_imagemaps(k_txt):
        if "关都 HGSS Map.png" in blk or "關都 {{{1" in blk:
            _consume_block("kanto", blk)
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
    # 从分类补充核准
    cat_str = " ".join(cats)
    if any(k in cat_str for k in ("红地点", "绿地点", "蓝地点", "皮卡丘地点", "紅地點", "綠地點", "藍地點")):
        gens.add(1)
    if any(k in cat_str for k in ("金地点", "银地点", "水晶地点", "金地點", "銀地點", "水晶地點")):
        gens.add(2)
    if any(k in cat_str for k in ("红宝石", "蓝宝石", "绿宝石", "火红", "叶绿", "紅寶石", "藍寶石", "綠寶石", "火紅", "葉綠")):
        gens.add(3)
    if any(k in cat_str for k in ("钻石", "珍珠", "白金", "心金", "魂银", "鑽石", "白金", "心金", "魂銀")):
        if "晶灿钻石" not in cat_str and "晶燦鑽石" not in cat_str:
            gens.add(4)
    if any(k in cat_str for k in ("黑地点", "白地点", "黑２", "白２", "黑地點", "白地點")):
        gens.add(5)
    if any(k in cat_str for k in ("Ｘ地點", "Ｙ地點", "X地点", "Y地点", "欧米加", "阿尔法", "歐米加", "阿爾法")):
        gens.add(6)
    if any(k in cat_str for k in ("太阳", "月亮", "究极之日", "究极之月", "太陽", "究極之日", "究極之月", "Let's Go")):
        gens.add(7)
    if any(k in cat_str for k in ("剑地点", "盾地点", "劍地點", "盾地點", "晶灿钻石", "晶燦鑽石", "明亮珍珠", "阿尔宙斯", "阿爾宙斯")):
        gens.add(8)
    if any(k in cat_str for k in ("朱地点", "紫地点", "朱地點", "紫地點", "Z-A")):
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


def _guess_gen_from_ver(ver_text: str, default_gens: list[int]) -> int:
    s = to_loc_simp(ver_text)
    if any(k in s for k in ("朱", "紫", "Z-A")):
        return 9
    if any(k in s for k in ("剑", "盾", "晶灿钻石", "明亮珍珠", "阿尔宙斯")):
        return 8
    if any(k in s for k in ("太阳", "月亮", "究极之日", "究极之月", "Let's Go", "LGPE", "皮卡丘/伊布")):
        return 7
    if any(k in s for k in ("X", "Y", "欧米加", "阿尔法", "ORAS")):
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
    return default_gens[0] if default_gens else 1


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


def _normalize_item_bucket(name_zh: str, cond: str, hdr_ctx: str) -> str:
    ctx = f"{cond} {hdr_ctx}"
    if name_zh.startswith("招式学习器") or name_zh.startswith("招式记录") or name_zh.startswith("秘传学习器") or "TM" in name_zh or "HM" in name_zh or "TR" in name_zh:
        return "tm"
    if any(k in ctx for k in ("商店", "购买", "购入", "百货", "小卖部", "瓦特", "BP", "BP兑换", "兑换", "出售", "代币")):
        return "shop"
    if any(k in ctx for k in ("赠送", "给予", "给的", "对话", "打败", "获得", "奖励", "奖品", "博士", "NPC", "老师", "少女", "大叔", "老人")):
        return "npc"
    if any(k in ctx for k in ("隐藏", "精灵球", "地上", "角落", "草丛", "拾取", "捡", "树果", "摇", "水面", "碎岩", "洞")):
        return "pickup"
    return "other"


def _slice_h2_sections(html: str, wanted_keywords: tuple[str, ...]) -> tuple[str, list[tuple[str, str]]]:
    """用正则按 <h2> 快速切片，只把首段 + 目标章节喂给 BeautifulSoup，大幅提速。"""
    h2_iter = list(re.finditer(r"<h2[^>]*>(.*?)</h2>", html, re.S | re.I))
    intro = html[: h2_iter[0].start()] if h2_iter else html[:12000]
    sections: list[tuple[str, str]] = []
    for idx, m in enumerate(h2_iter):
        heading_clean = to_loc_simp(re.sub(r"<[^>]+>", "", m.group(1)))
        start = m.end()
        end = h2_iter[idx + 1].start() if idx + 1 < len(h2_iter) else len(html)
        if any(kw in heading_clean for kw in wanted_keywords):
            sections.append((heading_clean, html[start:end]))
    return intro, sections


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
        if node.find("table"):
            # 跳过外层选项卡包装表；但仍会被 find_all 遍历到内层 table
            # 如果自身只有 1-3 行且嵌套了含「宝可梦」的表，跳过外层
            inner_hdrs = [t for t in node.find_all("table") if t is not node]
            if inner_hdrs and any("宝可梦" in to_loc_simp(t.get_text(" ", strip=True)[:80]) for t in inner_hdrs):
                continue
        txt_head = to_loc_simp(node.get_text(" ", strip=True)[:120])
        if "宝可梦" not in txt_head:
            continue
        if not any(k in txt_head for k in ("位置", "等级", "机率", "出现", "方式", "游戏版本", "携带道具")):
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
        if not any("宝可梦" in h for h in hdrs):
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
            gen = _guess_gen_from_ver(ver_txt or cur_sub_method, default_gens)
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
        inner = [t for t in node.find_all("table") if t is not node]
        if inner and any(("道具" in to_loc_simp(t.get_text(" ", strip=True)[:80]) or "价格" in to_loc_simp(t.get_text(" ", strip=True)[:80])) for t in inner):
            continue
        txt_head = to_loc_simp(node.get_text(" ", strip=True)[:100])
        if not any(k in txt_head for k in ("道具", "奖品", "商品", "物品")):
            continue
        grid = expand_table_grid(node, skip_hidden=True)
        if len(grid) < 2:
            continue
        hdrs = [to_loc_simp(c.get_text(" ", strip=True)) if c else "" for c in grid[0][1]]
        name_col = 0
        cond_col: int | None = None
        ver_col: int | None = None
        price_col: int | None = None
        for ci, h in enumerate(hdrs):
            if any(k in h for k in ("道具", "奖品", "商品", "物品")) and name_col == 0:
                name_col = ci
            elif any(k in h for k in ("地点", "位置", "条件", "说明", "方式", "备注", "获得")) and cond_col is None:
                cond_col = ci
            elif "版本" in h and ver_col is None:
                ver_col = ci
            elif any(k in h for k in ("价格", "瓦特", "BP", "买入")) and price_col is None:
                price_col = ci
        if name_col >= len(hdrs) or not any(k in hdrs[name_col] for k in ("道具", "奖品", "商品", "物品")):
            continue
        has_table = True

        for _tr, cells in grid[1:]:
            if not cells or name_col >= len(cells) or cells[name_col] is None:
                continue
            ncell = cells[name_col]
            raw_nm = to_loc_simp(ncell.get_text(" ", strip=True))
            if not raw_nm or raw_nm in ("道具", "奖品", "商品", "—", "-") or _JUNK_RE.search(raw_nm):
                continue
            cond_txt = to_loc_simp(cells[cond_col].get_text(" ", strip=True)) if (cond_col is not None and cond_col < len(cells) and cells[cond_col] is not None) else ""
            ver_txt = to_loc_simp(cells[ver_col].get_text(" ", strip=True)) if (ver_col is not None and ver_col < len(cells) and cells[ver_col] is not None) else ""
            price_txt = to_loc_simp(cells[price_col].get_text(" ", strip=True)) if (price_col is not None and price_col < len(cells) and cells[price_col] is not None) else ""
            if _JUNK_RE.search(cond_txt) or _JUNK_RE.search(ver_txt):
                continue
            item_id = _W_ITEM_TO_ID.get(raw_nm)
            if not item_id:
                # 去除括号注记再匹配
                nm_base = re.sub(r"[（(][^）)]*[）)]", "", raw_nm).strip()
                item_id = _W_ITEM_TO_ID.get(nm_base)
            bucket = _normalize_item_bucket(raw_nm, cond_txt, cur_sub)
            gen = _guess_gen_from_ver(ver_txt or cur_sub, default_gens)
            # 识别 TM 编号
            tm_code = None
            m_tm = re.search(r"招式学习器(\d+)", raw_nm)
            if m_tm:
                tm_code = f"TM{m_tm.group(1).zfill(2)}"
            elif re.search(r"招式记录(\d+)", raw_nm):
                tm_code = f"TR{re.search(r'招式记录(\d+)', raw_nm).group(1).zfill(2)}"
            elif re.search(r"秘传学习器(\d+)", raw_nm):
                tm_code = f"HM{re.search(r'秘传学习器(\d+)', raw_nm).group(1).zfill(2)}"
            sig = (raw_nm[:40], bucket, gen, ver_txt[:30], cond_txt[:40], source_sub_page or "")
            if sig in seen:
                continue
            seen.add(sig)
            rec: dict[str, Any] = {
                "nameZh": raw_nm[:60],
                "bucket": bucket,
                "gen": gen,
                "versions": ver_txt[:40],
            }
            if item_id:
                rec["itemId"] = item_id
            if tm_code:
                rec["tmCode"] = tm_code
            if cond_txt and cond_txt not in ("—", "-"):
                cond_clean = re.sub(r"(\{\{|\}\}|\[\[|\]\]|-\{|\}-)", "", cond_txt).strip()
                if cond_clean:
                    rec["condition"] = cond_clean[:120]
            if price_txt and price_txt not in ("—", "-", "无"):
                rec["price"] = price_txt[:24]
            if source_sub_page:
                rec["sourceSubPage"] = source_sub_page
            entries.append(rec)
    return entries, has_table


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


def _parse_one_location(args: tuple[str, list[int], list[str]]) -> dict[str, Any]:
    wiki_title, default_gens, linked_subs = args
    html = _read_zim_html(wiki_title)
    if not html:
        return {"wikiTitle": wiki_title, "summary": "", "wild": [], "items": [], "hasOwnWild": False, "hasOwnItem": False}
    intro, secs = _slice_h2_sections(html, ("宝可梦", "寶可夢", "道具", "友好商店", "瓦特商店", "商店", "礼物", "獎勵", "奖励"))
    summary = _parse_summary(intro)
    wild_all: list[dict[str, Any]] = []
    items_all: list[dict[str, Any]] = []
    has_own_wild = False
    has_own_item = False
    for sec_title, sec_html in secs:
        if "宝可梦" in sec_title:
            w, ht = _parse_wild_tables_from_html(sec_html, default_gens)
            wild_all.extend(w)
            if ht:
                has_own_wild = True
        else:
            it, ht = _parse_item_tables_from_html(sec_html, sec_title, default_gens)
            items_all.extend(it)
            if ht:
                has_own_item = True

    # 聚合子活动页（如 自然公园 -> 捕虫大赛）
    for sub in linked_subs:
        sub_html = _read_zim_html(sub)
        if not sub_html:
            continue
        # 捕虫大赛里宝可梦和奖励在 <h3> 下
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
    # 阿罗拉子岛优先级高于阿罗拉总图
    if cid.startswith("alola-"):
        return 10
    if cid == "alola":
        return 1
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
    map_templates: dict[str, str] = {}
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
            det["summary"] = summary[:220]
        if rec.get("aliases"):
            det["aliases"] = rec["aliases"]
        if rec.get("mapDesc"):
            det["mapDesc"] = rec["mapDesc"]
        if rec.get("shapes"):
            det["shapes"] = rec["shapes"]
        if rec.get("center"):
            det["center"] = rec["center"]
        if rec.get("parentLocationId"):
            det["parentLocationId"] = rec["parentLocationId"]
            det["parentNameZh"] = rec["parentNameZh"]
        if rec.get("coordinateNote"):
            det["coordinateNote"] = rec["coordinateNote"]
        if rec.get("linkedSubPages"):
            det["linkedSubPages"] = rec["linkedSubPages"]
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

        it_added = 0
        if ITEM_ACQ_PATH.exists():
            acq = json.loads(ITEM_ACQ_PATH.read_text(encoding="utf-8"))
            loc_pool = acq.get("locPool") or []
            if loc_pool:
                for it_id, it_obj in (acq.get("items") or {}).items():
                    it_name = next((to_loc_simp(x["nameZh"]) for x in items_data["items"] if x["id"] == it_id), it_id)
                    for e in it_obj.get("entries") or []:
                        # 对齐 item-acquisitions.json compact-v1 契约：e[12]=locSpans, e[13]=condLocSpans
                        if not isinstance(e, list) or len(e) < 13:
                            continue
                        gen = int(e[0])
                        meth = str(e[2])
                        bucket = "shop" if meth == "shop" else ("npc" if meth in ("gift", "npc", "quest", "trade", "reward") else "pickup")
                        for slot in (12, 13):
                            if len(e) <= slot or not isinstance(e[slot], list):
                                continue
                            for sp in e[slot]:
                                if isinstance(sp, list) and len(sp) == 2 and isinstance(sp[1], int):
                                    lid = loc_pool[sp[1]]
                                    det = details_by_id.get(lid)
                                    if not det:
                                        continue
                                    if any(x.get("itemId") == it_id and x["gen"] == gen for x in det["items"]):
                                        continue
                                    det["items"].append({
                                        "itemId": it_id,
                                        "nameZh": it_name,
                                        "bucket": bucket,
                                        "gen": gen,
                                        "versions": str(e[1]),
                                    })
                                    it_added += 1

        tm_added = 0
        tm_replaced = 0
        if TM_CATALOG_PATH.exists():
            tm_data = json.loads(TM_CATALOG_PATH.read_text(encoding="utf-8"))
            tm_pool = tm_data.get("locPool") or []
            if tm_pool:
                for ent in tm_data.get("entries") or []:
                    spans = ent.get("locSpans")
                    if not spans:
                        continue
                    ent_gen = int(ent["gen"])
                    ent_code = ent["code"]
                    for sp in spans:
                        if isinstance(sp, list) and len(sp) == 2 and isinstance(sp[1], int):
                            lid = tm_pool[sp[1]]
                            det = details_by_id.get(lid)
                            if not det:
                                continue
                            if any(x.get("tmId") == ent["id"] for x in det["items"]):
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
                                    if not preserved_cond and x.get("condition"):
                                        preserved_cond = x["condition"]
                                    if not preserved_price and x.get("price"):
                                        preserved_price = x["price"]
                                    if not preserved_sub and x.get("sourceSubPage"):
                                        preserved_sub = x["sourceSubPage"]
                                    tm_replaced += 1
                                    continue
                                kept_items.append(x)
                            det["items"] = kept_items
                            new_tm = {
                                "tmId": ent["id"],
                                "tmCode": ent_code,
                                "moveNameZh": ent["moveNameZh"],
                                "nameZh": f"{ent_code} {ent['moveNameZh']}",
                                "bucket": "tm",
                                "gen": ent_gen,
                                "versions": ent["gameGroup"],
                            }
                            if preserved_cond:
                                new_tm["condition"] = preserved_cond
                            if preserved_price:
                                new_tm["price"] = preserved_price
                            if preserved_sub:
                                new_tm["sourceSubPage"] = preserved_sub
                            det["items"].append(new_tm)
                            tm_added += 1
        print(f"  反向补齐: 精灵={pk_added}, 道具={it_added}, TM={tm_added} (去重替换原始TM={tm_replaced})")

    # 11. 生成索引项（不含 wildEncounters/items/connections 明细，保持体积轻量）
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
