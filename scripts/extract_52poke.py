#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从本地神奇宝贝百科（52poke）官方离线归档全量抽取第 1～9 世代全部 1025 只
全国图鉴宝可梦（#0001 妙蛙种子 ～ #1025 桃歹郎）及全部地区形态，
输出严格契合 src/types/pokemon.ts 的 JSON 数据至 public/data/。

仅只读访问本地归档，不爬取线上网站。
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote

from bs4 import BeautifulSoup, Tag
from libzim.reader import Archive

# ---------------------------------------------------------------------------
# 路径与常量
# ---------------------------------------------------------------------------
ROOT_DIR = Path(__file__).resolve().parent.parent
WIKI_DATA_DIR = Path("/Users/mac/Documents/my github/52poke-wiki/data")
ZIM_PATH = WIKI_DATA_DIR / "wiki-52poke-privileged_zh_all_nopic_2026-09.zim"
PAGES_DB_PATH = WIKI_DATA_DIR / "pages.db"
ARCHIVE_DATE = "2026-09-27"

OUT_DATA_DIR = ROOT_DIR / "public" / "data"
OUT_POKEMON_DIR = OUT_DATA_DIR / "pokemon"
OUT_INDEX_PATH = OUT_DATA_DIR / "pokedex-index.json"
OUT_META_PATH = OUT_DATA_DIR / "meta.json"
OUT_ABILITIES_PATH = OUT_DATA_DIR / "abilities.json"
OUT_FORMS_MEDIA_PATH = OUT_DATA_DIR / "forms-media-ids.json"
POKEAPI_FORMS_CATALOG_PATH = Path(__file__).resolve().parent / "pokeapi_forms_catalog.json"

LIST_PAGE_TITLE = "宝可梦列表（按全国图鉴编号）"
ABILITY_LIST_PAGE_TITLE = "特性列表"

GEN_REGIONS = ["关都", "城都", "丰缘", "神奥", "合众", "卡洛斯", "阿罗拉", "伽勒尔", "帕底亚"]
GEN_ZH = ["一", "二", "三", "四", "五", "六", "七", "八", "九"]
GEN_LABELS = [f"第{z}世代" for z in GEN_ZH]

STANDARD_TYPES: list[str] = [
    "一般", "火", "水", "电", "草", "冰",
    "格斗", "毒", "地面", "飞行", "超能力", "虫",
    "岩石", "幽灵", "龙", "恶", "钢", "妖精",
]
STANDARD_TYPES_SET = set(STANDARD_TYPES)

TYPE_ALIAS: dict[str, str] = {
    "一般": "一般", "普": "一般", "普通": "一般",
    "火": "火",
    "水": "水",
    "电": "电", "電": "电",
    "草": "草",
    "冰": "冰",
    "格斗": "格斗", "格鬥": "格斗", "斗": "格斗", "鬥": "格斗",
    "毒": "毒",
    "地面": "地面", "地": "地面",
    "飞行": "飞行", "飛行": "飞行", "飞": "飞行", "飛": "飞行",
    "超能力": "超能力", "超能": "超能力", "超": "超能力",
    "虫": "虫", "蟲": "虫",
    "岩石": "岩石", "岩": "岩石",
    "幽灵": "幽灵", "幽靈": "幽灵", "灵": "幽灵", "靈": "幽灵", "鬼": "幽灵",
    "龙": "龙", "龍": "龙",
    "恶": "恶", "惡": "恶",
    "钢": "钢", "鋼": "钢",
    "妖精": "妖精", "妖": "妖精",
}

FILTER_TAG_MAP: dict[str, str] = {
    "初": "最初的伙伴",
    "传": "传说的宝可梦",
    "幻": "幻之宝可梦",
    "究": "究极异兽",
    "悖": "悖谬宝可梦",
    "地": "有地区形态",
    "超": "有超级进化",
    "极": "有超极巨化",
    "準": "准传说",
    "石": "化石宝可梦",
    "Z": "专属Z招式",
    "鼠": "电鼠宝可梦",
}

# 安全的一对一繁体 -> 简体字符表（不含 面/干/里/发/后 等高歧义字，避免误转）
_TRAD_CHARS = (
    "寶夢圖鑑進攜注細獲得隱藏屬分類種族總防禦攻擊體形重顏色捕獲無性別週步驟經驗點數基礎"
    "奧眾羅紅綠藍銀鑽劍傳說太陽究極歐爾晶燦等級學習記錄親授變化發動詳極形態語言來源說明地區"
    "編號臺灣大陸韓國英國法國德國義鬥飛蟲靈電龍惡鋼繪畫動畫漫畫遊戲稱號條間時會後開關與"
    "為這個們來過見點邊對雙單長寬高強弱傷雙倍韌耐無效應設變換裝飾標誌記確確認認實質寫總結"
    "結構區別環處數據覽條目現狀態況選擇題節點異獸悖謬創製作者導視頻音軌聲調帶給從組際層級"
    "連繫係接續斷線條樣式頁標題頭腳頂底側欄視窗搜尋篩選排序複製貼上儲存載入錯誤無效無法"
    "能夠達離難雜雙黃黑淺深溫熱冷風雷電雪雨雲霧煙氣水火土石沙礦鐵銀金銅錫鉛"
    "獸鳥魚蝦蟹貝蝶蜂蟻蜘蛛蛙蛇龜鱷鯨鯊熊狼狐貓犬鼠兔馬牛羊豬鹿象獅虎豹"
    "葉花果樹枝根芽藤刺木草竹谷稻麥粟豆瓜"
    "親愛快樂悲哀怒驚恐懼戰戰鬥勝利失敗挑戰"
    "館長主盟會聯冠軍獎杯章勳"
    "買賣價錢幣貨店鎮村島橋路森林山地洞窟海湖河溪谷原塔殿城"
    "師士學者博士員隊團幫派組織"
    "書信筆紙畫音樂歌舞蹈劇電影"
    "門窗牆屋樓房室廳場館"
    "鐘錶車船機飛"
    "該這那誰哪什麼麼嗎呢吧啊"
    "場處個條隻頭匹輛艘架棵朵顆片塊張本"
    "際實業農工商"
    "歷經史傳記"
    "獨專門網庫"
    "優劣良惡美醜"
    "舊新遠近"
    "輕重軟硬"
    "靜動"
    "絕純"
    "剛柔"
    "虛實"
    "專"
)

# 构造严格的一对一 dict，逐字明确映射（防止位置错位）
TRAD_TO_SIMP_MAP: dict[str, str] = {
    "寶": "宝", "夢": "梦", "圖": "图", "鑑": "鉴", "進": "进", "攜": "携", "帶": "带",
    "注": "注", "釋": "释", "細": "细", "節": "节", "獲": "获", "隱": "隐", "藏": "藏",
    "屬": "属", "類": "类", "種": "种", "總": "总", "禦": "御", "攻": "攻", "擊": "击",
    "體": "体", "顏": "颜", "獲": "获", "無": "无", "別": "别", "週": "周", "驟": "骤",
    "經": "经", "驗": "验", "點": "点", "數": "数", "基": "基", "礎": "础", "奧": "奥",
    "眾": "众", "羅": "罗", "紅": "红", "綠": "绿", "藍": "蓝", "銀": "银", "鑽": "钻",
    "劍": "剑", "傳": "传", "說": "说", "太": "太", "陽": "阳", "歐": "欧", "爾": "尔",
    "燦": "灿", "級": "级", "學": "学", "習": "习", "記": "记", "錄": "录", "親": "亲",
    "變": "变", "動": "动", "詳": "详", "極": "极", "態": "态", "語": "语", "來": "来",
    "源": "源", "明": "明", "區": "区", "編": "编", "號": "号", "臺": "台", "灣": "湾",
    "陸": "陆", "韓": "韩", "國": "国", "英": "英", "法": "法", "德": "德", "義": "义",
    "鬥": "斗", "飛": "飞", "蟲": "虫", "靈": "灵", "電": "电", "龍": "龙", "惡": "恶",
    "鋼": "钢", "繪": "绘", "畫": "画", "動": "动", "漫": "漫", "遊": "游", "戲": "戏",
    "稱": "称", "條": "条", "間": "间", "時": "时", "會": "会", "後": "后", "開": "开",
    "關": "关", "與": "与", "為": "为", "這": "这", "個": "个", "們": "们", "過": "过",
    "見": "见", "邊": "边", "對": "对", "雙": "双", "單": "单", "長": "长", "寬": "宽",
    "強": "强", "傷": "伤", "無": "无", "效": "效", "應": "应", "設": "设", "換": "换",
    "裝": "装", "飾": "饰", "標": "标", "誌": "志", "確": "确", "認": "认", "實": "实",
    "質": "质", "寫": "写", "結": "结", "構": "构", "環": "环", "處": "处", "據": "据",
    "覽": "览", "現": "现", "狀": "状", "況": "况", "選": "选", "擇": "择", "題": "题",
    "異": "异", "獸": "兽", "創": "创", "製": "制", "導": "导", "視": "视", "頻": "频",
    "軌": "轨", "聲": "声", "調": "调", "給": "给", "從": "从", "組": "组", "際": "际",
    "層": "层", "連": "连", "繫": "系", "接": "接", "續": "续", "斷": "断", "線": "线",
    "樣": "样", "頁": "页", "頭": "头", "腳": "脚", "頂": "顶", "側": "侧", "欄": "栏",
    "窗": "窗", "搜": "搜", "尋": "寻", "篩": "筛", "複": "复", "貼": "贴", "儲": "存",
    "載": "载", "錯": "错", "誤": "误", "夠": "够", "達": "达", "離": "离", "難": "难",
    "雜": "杂", "黃": "黄", "淺": "浅", "溫": "温", "熱": "热", "風": "风", "雲": "云",
    "霧": "雾", "煙": "烟", "氣": "气", "礦": "矿", "鐵": "铁", "銅": "铜", "錫": "锡",
    "鉛": "铅", "鳥": "鸟", "魚": "鱼", "蝦": "虾", "貝": "贝", "蟻": "蚁", "龜": "龟",
    "鱷": "鳄", "鯨": "鲸", "鯊": "鲨", "貓": "猫", "馬": "马", "豬": "猪", "獅": "狮",
    "葉": "叶", "樹": "树", "麥": "麦", "愛": "爱", "樂": "乐", "驚": "惊", "懼": "惧",
    "戰": "战", "勝": "胜", "敗": "败", "挑": "挑", "館": "馆", "聯": "联", "軍": "军",
    "獎": "奖", "勳": "勋", "買": "买", "賣": "卖", "價": "价", "錢": "钱", "幣": "币",
    "貨": "货", "鎮": "镇", "島": "岛", "橋": "桥", "場": "场", "師": "师", "員": "员",
    "隊": "队", "團": "团", "幫": "帮", "組": "组", "織": "织", "書": "书", "筆": "笔",
    "紙": "纸", "劇": "剧", "影": "影", "門": "门", "牆": "墙", "樓": "楼", "廳": "厅",
    "鐘": "钟", "錶": "表", "車": "车", "機": "机", "該": "该", "誰": "谁", "麼": "么",
    "嗎": "吗", "隻": "只", "輛": "辆", "顆": "颗", "塊": "块", "張": "张", "業": "业",
    "農": "农", "歷": "历", "獨": "独", "專": "专", "網": "网", "庫": "库", "優": "优",
    "醜": "丑", "舊": "旧", "遠": "远", "輕": "轻", "軟": "软", "靜": "静", "絕": "绝",
    "純": "纯", "剛": "刚", "虛": "虚", "發": "发", "準": "准", "護": "护", "讓": "让",
    "於": "于", "將": "将", "與": "与", "為": "为", "還": "还", "並": "并", "僅": "仅",
    "眾": "众", "卻": "却", "則": "则", "內": "内", "兩": "两", "滿": "满", "終": "终",
    "始": "始", "極": "极", "環": "环", "邊": "边", "圍": "围", "廣": "广", "麗": "丽",
    "華": "华", "東": "东", "聖": "圣", "宮": "宫", "跡": "迹", "遺": "遗", "寶": "宝",
    "澤": "泽", "淵": "渊", "濱": "滨", "溫": "温", "瀧": "泷", "濤": "涛", "溪": "溪",
    "滾": "滚", "潤": "润", "潔": "洁", "濁": "浊", "濃": "浓", "滅": "灭", "災": "灾",
    "燦": "灿", "焰": "焰", "燒": "烧", "燈": "灯", "燭": "烛", "熾": "炽", "爆": "爆",
    "獸": "兽", "牠": "它", "牠": "它", "顆": "颗", "顱": "颅", "頭": "头", "頸": "颈",
    "額": "额", "臉": "脸", "齒": "齿", "鬚": "须", "鰭": "鳍", "鱗": "鳞", "爪": "爪",
    "羽": "羽", "殼": "壳", "鎧": "铠", "盾": "盾", "劍": "剑", "槍": "枪", "砲": "炮",
    "彈": "弹", "鎖": "锁", "鏈": "链", "鏡": "镜", "鈴": "铃", "針": "针", "鉤": "钩",
    "鑰": "钥", "匙": "匙", "壺": "壶", "盤": "盘", "碗": "碗", "鍋": "锅", "鐮": "镰",
    "鏟": "铲", "鎚": "锤", "鍛": "锻", "煉": "炼", "鑄": "铸", "蝕": "蚀", "鏽": "锈",
    "鳴": "鸣", "叫": "叫", "吼": "吼", "嘯": "啸", "哭": "哭", "鬧": "闹", "唱": "唱",
    "語": "语", "話": "话", "詞": "词", "讀": "读", "講": "讲", "評": "评", "論": "论",
    "證": "证", "譯": "译", "識": "识", "警": "警", "議": "议", "許": "许", "訴": "诉",
    "訪": "访", "記": "记", "設": "设", "計": "计", "訂": "订", "訓": "训", "託": "托",
    "請": "请", "諸": "诸", "課": "课", "調": "调", "談": "谈", "謀": "谋", "謝": "谢",
    "轉": "转", "輪": "轮", "輕": "轻", "載": "载", "輝": "辉", "輸": "输", "邊": "边",
    "達": "达", "遠": "远", "適": "适", "選": "选", "遺": "遗", "還": "还", "邁": "迈",
    "運": "运", "過": "过", "進": "进", "這": "这", "通": "通", "遊": "游", "遲": "迟",
    "銀": "银", "銅": "铜", "鐵": "铁", "錄": "录", "鋼": "钢", "鍵": "键", "鍾": "钟",
    "鎮": "镇", "鏡": "镜", "閃": "闪", "閉": "闭", "開": "开", "間": "间", "閑": "闲",
    "聞": "闻", "閣": "阁", "閥": "阀", "闇": "暗", "陰": "阴", "陽": "阳", "陸": "陆",
    "險": "险", "隨": "随", "隱": "隐", "雜": "杂", "離": "离", "難": "难", "雲": "云",
    "霧": "雾", "靈": "灵", "靜": "静", "響": "响", "頁": "页", "頂": "顶", "順": "顺",
    "須": "须", "預": "预", "領": "领", "頭": "头", "頸": "颈", "頻": "频", "顆": "颗",
    "題": "题", "額": "额", "顏": "颜", "願": "愿", "顛": "颠", "類": "类", "顧": "顾",
    "顯": "显", "風": "风", "飛": "飞", "食": "食", "飲": "饮", "飯": "饭", "飾": "饰",
    "飽": "饱", "餅": "饼", "養": "养", "餐": "餐", "餘": "余", "館": "馆", "首": "首",
    "香": "香", "馬": "马", "馳": "驰", "驅": "驱", "駐": "驻", "駕": "驾", "駛": "驶",
    "騰": "腾", "騎": "骑", "騷": "骚", "驚": "惊", "體": "体", "髮": "发", "鬆": "松",
    "鬥": "斗", "鬧": "闹", "魔": "魔", "魚": "鱼", "鮮": "鲜", "鯉": "鲤", "鯨": "鲸",
    "鱷": "鳄", "鳥": "鸟", "鳳": "凤", "鳴": "鸣", "鴉": "鸦", "鴨": "鸭", "鴻": "鸿",
    "鵝": "鹅", "鷹": "鹰", "鶴": "鹤", "鷺": "鹭", "鸚": "鹦", "鹼": "碱", "鹽": "盐",
    "麗": "丽", "黃": "黄", "點": "点", "黨": "党", "鼓": "鼓", "鼠": "鼠", "齊": "齐",
    "齒": "齿", "龍": "龙", "龜": "龟", "億": "亿", "萬": "万", "個": "个", "們": "们",
    "價": "价", "優": "优", "儀": "仪", "傷": "伤", "儲": "储", "兒": "儿", "克": "克",
    "兩": "两", "協": "协", "單": "单", "參": "参", "員": "员", "響": "响", "啞": "哑",
    "喪": "丧", "嗎": "吗", "噴": "喷", "嚇": "吓", "嚴": "严", "國": "国", "圍": "围",
    "圖": "图", "團": "团", "圓": "圆", "壓": "压", "堅": "坚", "場": "场", "塊": "块",
    "塑": "塑", "處": "处", "備": "备", "夠": "够", "夾": "夹", "獎": "奖", "奪": "夺",
    "婦": "妇", "媽": "妈", "學": "学", "寶": "宝", "實": "实", "寫": "写", "審": "审",
    "寬": "宽", "層": "层", "屆": "届", "屬": "属", "歲": "岁", "幣": "币", "師": "师",
    "幫": "帮", "廣": "广", "廠": "厂", "廢": "废", "彈": "弹", "彌": "弥", "彎": "弯",
    "強": "强", "歸": "归", "彩": "彩", "徑": "径", "從": "从", "復": "复", "徵": "征",
    "德": "德", "衛": "卫", "徹": "彻", "態": "态", "總": "总", "聯": "联", "聚": "聚",
    "聽": "听", "肅": "肃", "膠": "胶", "興": "兴", "舉": "举", "舊": "旧", "藥": "药",
    "藍": "蓝", "薩": "萨", "虛": "虚", "處": "处", "號": "号", "融": "融", "衝": "冲",
    "製": "制", "複": "复", "見": "见", "規": "规", "視": "视", "覺": "觉", "覽": "览",
    "觀": "观", "觸": "触", "設": "设", "證": "证", "譽": "誉", "詳": "详", "認": "认",
    "誰": "谁", "譯": "译", "變": "变", "讓": "让", "負": "负", "貴": "贵", "貿": "贸",
    "費": "费", "資": "资", "賈": "贾", "賞": "赏", "賣": "卖", "質": "质", "賺": "赚",
    "賽": "赛", "贊": "赞", "贏": "赢", "趕": "赶", "趙": "赵", "趨": "趋", "跡": "迹",
    "躍": "跃", "軀": "躯", "軌": "轨", "較": "较", "載": "载", "輔": "辅", "輩": "辈",
    "轟": "轰", "達": "达", "過": "过", "運": "运", "還": "还", "這": "这", "進": "进",
    "遠": "远", "違": "违", "連": "连", "週": "周", "選": "选", "遞": "递", "遺": "遗",
    "鄉": "乡", "郵": "邮", "都": "都", "鄰": "邻", "醫": "医", "釋": "释", "釐": "厘",
    "鎖": "锁", "鎮": "镇", "鏡": "镜", "鑄": "铸", "長": "长", "閃": "闪", "雙": "双",
    "雞": "鸡", "雖": "虽", "電": "电", "靈": "灵", "韓": "韩", "項": "项", "順": "顺",
    "領": "领", "頭": "头", "類": "类", "顯": "显", "飾": "饰", "飼": "饲", "驕": "骄",
    "驗": "验", "骨": "骨", "鬧": "闹", "魅": "魅", "魯": "鲁", "鴻": "鸿", "麗": "丽",
    "默": "默", "齊": "齐",
    "紹": "绍", "階": "阶", "註": "注", "誌": "志", "牠": "它", "隻": "只",
    "維": "维", "亞": "亚", "綴": "缀", "莖": "茎", "閩": "闽", "壞": "坏", "嬰": "婴", "粵": "粤",
    "傑": "杰", "顎": "颚", "殼": "壳", "盔": "盔", "濕": "湿", "潤": "润", "黏": "黏", "椪": "椪", "詭": "诡", "戈": "戈", "熾": "炽", "瀾": "澜", "礎": "础", "竈": "灶", "灶": "灶", "騎": "骑", "鎧": "铠", "連": "连", "擊": "击",
    "豔": "艳", "捲": "卷", "髮": "发", "軀": "躯", "鮮": "鲜",
    "Ｈ": "H", "Ｐ": "P", "０": "0", "１": "1", "２": "2", "３": "3", "４": "4",
    "５": "5", "６": "6", "７": "7", "８": "8", "９": "9",
    "Ａ": "A", "Ｂ": "B", "Ｃ": "C", "Ｄ": "D", "Ｅ": "E", "Ｆ": "F",
    "Ｇ": "G", "Ｉ": "I", "Ｊ": "J", "Ｋ": "K", "Ｌ": "L", "Ｍ": "M",
    "Ｎ": "N", "Ｏ": "O", "Ｑ": "Q", "Ｒ": "R", "Ｓ": "S", "Ｔ": "T",
    "Ｕ": "U", "Ｖ": "V", "Ｗ": "W", "Ｘ": "X", "Ｙ": "Y", "Ｚ": "Z",
}
_TRANS_TABLE = str.maketrans(TRAD_TO_SIMP_MAP)

_PHRASE_REPLACE: list[tuple[str, str]] = [
    ("寶可夢", "宝可梦"),
    ("神奇寶貝", "神奇宝贝"),
    ("口袋妖怪", "口袋妖怪"),
    ("小精靈", "小精灵"),
    ("戰鬥", "战斗"),
    ("戰役", "战役"),
    ("戰略", "战略"),
    ("傳說", "传说"),
    ("進化", "进化"),
    ("屬性", "属性"),
    ("特性", "特性"),
    ("隱藏", "隐藏"),
    ("攜帶物品", "携带物品"),
    ("招式學習器", "招式学习器"),
    ("招式記錄", "招式记录"),
    ("祕傳學習器", "秘传学习器"),
    ("秘傳學習器", "秘传学习器"),
    ("親代", "亲代"),
    ("教授招式", "教授招式"),
    ("傳授招式", "传授招式"),
    ("注釋", "注释"),
    ("註釋", "注释"),
    ("圖鑑介紹", "图鉴介绍"),
    ("介紹", "介绍"),
    ("臺灣", "台湾"),
    ("歐米加", "欧米加"),
    ("阿爾法", "阿尔法"),
    ("紅寶石", "红宝石"),
    ("藍寶石", "蓝宝石"),
    ("綠寶石", "绿宝石"),
    ("火紅", "火红"),
    ("葉綠", "叶绿"),
    ("晶燦鑽石", "晶灿钻石"),
    ("明亮珍珠", "明亮珍珠"),
    ("阿爾宙斯", "阿尔宙斯"),
    ("究極之日", "究极之日"),
    ("究極之月", "究极之月"),
    ("太陽", "太阳"),
    ("心金", "心金"),
    ("魂銀", "魂银"),
    ("神奧", "神奥"),
    ("合眾", "合众"),
    ("阿羅拉", "阿罗拉"),
    ("洗翠", "洗翠"),
    ("伽勒爾", "伽勒尔"),
    ("帕底亞", "帕底亚"),
    ("超級進化", "超级进化"),
    ("超極巨化", "超极巨化"),
    ("地區形態", "地区形态"),
    ("地區圖鑑", "地区图鉴"),
    ("最初的夥伴", "最初的伙伴"),
    ("無性別", "无性别"),
    ("並", "并"),
    ("發動時間", "发动时间"),
    ("加強等級", "加强等级"),
    ("隻有", "只有"),
    ("隻能", "只能"),
    ("隻會", "只会"),
    ("隻是", "只是"),
    ("兩隻", "两只"),
    ("一隻", "一只"),
    ("這隻", "这只"),
    ("那隻", "那只"),
    ("每隻", "每只"),
    ("牠", "它"),
    ("麵", "面"),
    ("幹", "干"),
    ("後", "后"),
    ("裡", "里"),
    ("裏", "里"),
    ("發", "发"),
    ("隻", "只"),
    ("週", "周"),
    ("餘", "余"),
    ("於", "于"),
]

_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff]")
_WS_RE = re.compile(r"\s+")
_TEMPLATE_JUNK_RE = re.compile(r"(\{\{\{|\}\}\}|表达式错误|表達式錯誤|#invoke:|UNIQ--)")


def to_simp(text: str) -> str:
    if not text:
        return ""
    for src, dst in _PHRASE_REPLACE:
        if src in text:
            text = text.replace(src, dst)
    return text.translate(_TRANS_TABLE)


def clean_text(text: str, convert_simp: bool = True) -> str:
    if not text:
        return ""
    text = text.replace("\xa0", " ").replace("\u3000", " ")
    text = _ZERO_WIDTH_RE.sub("", text)
    text = _WS_RE.sub(" ", text).strip()
    text = text.replace("[编辑]", "").replace("[編輯]", "").strip()
    if convert_simp:
        text = to_simp(text)
    return text


def has_junk(text: str) -> bool:
    return bool(_TEMPLATE_JUNK_RE.search(text))


def normalize_type(raw: str) -> str | None:
    t = clean_text(raw, convert_simp=True)
    if not t or has_junk(t):
        return None
    t = t.replace("属性", "").replace("（", "").replace("）", "").replace("(", "").replace(")", "").strip()
    if t in TYPE_ALIAS:
        return TYPE_ALIAS[t]
    return None


def make_slug(name_en: str) -> str:
    s = name_en.strip()
    s = s.replace("♀", "f").replace("♂", "m")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    s = s.lower()
    s = re.sub(r"[^a-z0-9]", "", s)
    return s


def strip_hidden(root: Tag, remove_toggle_inithide: bool = False) -> None:
    """原地移除明确隐藏的模板占位节点（注意勿在获得方式主表上调用，以免误删 _toggle g1..g9）。"""
    for el in list(root.select(".hide, .mw-editsection, script, style, sup.reference, .reference")):
        el.decompose()
    if remove_toggle_inithide:
        for el in list(root.select("._toggle_inithide")):
            el.decompose()
    for el in list(root.find_all(style=True)):
        if el.attrs is None:
            continue
        style = (el.get("style") or "").replace(" ", "").lower()
        if "display:none" in style:
            # 保留多形态 toggle-content 容器本身
            classes = el.get("class") or []
            if "toggle-content" in classes:
                continue
            el.decompose()


def expand_table_grid(table: Tag) -> list[list[Tag]]:
    """展开 HTML table 的 rowspan/colspan 为规则二维网格（每个元素是对应原始 Tag 引用）。"""
    rows = []
    tbody = table.find("tbody", recursive=False)
    tr_list = tbody.find_all("tr", recursive=False) if tbody else table.find_all("tr", recursive=False)
    if not tr_list:
        tr_list = table.find_all("tr")

    grid: list[list[Tag | None]] = []
    for r_idx, tr in enumerate(tr_list):
        while len(grid) <= r_idx:
            grid.append([])
        c_idx = 0
        cells = tr.find_all(["th", "td"], recursive=False)
        for cell in cells:
            while c_idx < len(grid[r_idx]) and grid[r_idx][c_idx] is not None:
                c_idx += 1
            try:
                rs = max(1, int(cell.get("rowspan") or 1))
            except (ValueError, TypeError):
                rs = 1
            try:
                cs = max(1, int(cell.get("colspan") or 1))
            except (ValueError, TypeError):
                cs = 1
            # 防止异常巨大的 rowspan 拖慢内存
            rs = min(rs, 80)
            cs = min(cs, 40)
            for dr in range(rs):
                rr = r_idx + dr
                while len(grid) <= rr:
                    grid.append([])
                while len(grid[rr]) < c_idx + cs:
                    grid[rr].append(None)
                for dc in range(cs):
                    grid[rr][c_idx + dc] = cell
            c_idx += cs
        rows.append((tr, grid[r_idx]))
    # 转为统一返回 (tr, cells) 列表方便调用者读取 tr.attrs
    return rows  # type: ignore[return-value]


def parse_multiplier(raw: str) -> float | None:
    s = clean_text(raw, convert_simp=False)
    if not s:
        return None
    s = s.replace("⁄", "/").replace("／", "/").replace("½", "1/2").replace("¼", "1/4")
    s = s.replace("¾", "3/4").replace("×", "").replace("倍", "").strip()
    m = re.match(r"^(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)", s)
    if m:
        num, den = float(m.group(1)), float(m.group(2))
        if den != 0:
            return round(num / den, 4)
    m2 = re.match(r"^(\d+(?:\.\d+)?)", s)
    if m2:
        val = float(m2.group(1))
        return int(val) if val.is_integer() else val
    return None


def parse_stat_num(raw: str) -> int:
    s = clean_text(raw, convert_simp=True)
    m = re.search(r"\d+", s)
    return int(m.group(0)) if m else 0


def parse_single_stats_table(table: Tag) -> dict[str, int] | None:
    mapping = {
        "HP": "hp", "ＨＰ": "hp", "hp": "hp",
        "攻击": "atk", "攻擊": "atk",
        "防御": "def", "防禦": "def",
        "特攻": "spa", "特殊攻击": "spa",
        "特防": "spd", "特殊防御": "spd",
        "速度": "spe",
        "总和": "total", "總和": "total", "种族值总和": "total",
    }
    res: dict[str, int] = {}
    for tr in table.find_all("tr"):
        th = tr.find("th", recursive=False)
        if not th:
            continue
        txt = clean_text(th.get_text(" ", strip=True), convert_simp=True)
        for k, field in mapping.items():
            if txt.startswith(k):
                # 找末尾数字（避免 Lv.50 等干扰）
                spans = th.find_all("span")
                if len(spans) >= 2:
                    num_txt = clean_text(spans[-1].get_text(strip=True), convert_simp=True)
                    if re.fullmatch(r"\d+", num_txt):
                        res[field] = int(num_txt)
                        break
                after = txt.split("：", 1)[-1].split(":", 1)[-1]
                m = re.search(r"\b(\d{1,3})\b", after)
                if m:
                    res[field] = int(m.group(1))
                    break
    needed = ("hp", "atk", "def", "spa", "spd", "spe")
    if all(k in res for k in needed):
        if "total" not in res or res["total"] <= 0:
            res["total"] = sum(res[k] for k in needed)
        return res
    return None


def extract_base_stats_sets(content: Tag) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    seen_sets: set[tuple[str, int, int, int, int, int, int]] = set()
    target_h = None
    for h in content.find_all("h3"):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if "种族值" in ht:
            target_h = h
            break
    if not target_h:
        return results

    tab_labels: dict[int, str] = {}
    sib = target_h.find_next_sibling()
    cur_label = ""
    while sib and sib.name not in ("h2", "h3"):
        if sib.name == "table":
            cls = sib.get("class") or []
            # 切换标签栏（at-c 且无 roundy）
            if "at-c" in cls and "roundy" not in cls:
                idx = 1
                for td in sib.find_all(["td", "th"]):
                    lbl = clean_text(td.get_text(" ", strip=True), convert_simp=True)
                    if not lbl or lbl in ("｜", "|"):
                        continue
                    # 去掉内部重复标签（如 "一般 一般"）
                    tog_divs = td.find_all(class_=re.compile(r"toggle"))
                    if tog_divs:
                        for d in tog_divs:
                            cls_s = " ".join(d.get("class") or [])
                            m = re.search(r"(\d+)base", cls_s)
                            lbl_d = clean_text(d.get_text(" ", strip=True), convert_simp=True)
                            if m and lbl_d:
                                tab_labels[int(m.group(1))] = lbl_d
                    else:
                        if idx not in tab_labels:
                            tab_labels[idx] = lbl
                        idx += 1
            else:
                st = parse_single_stats_table(sib)
                if st:
                    label = cur_label or "一般"
                    sig = (label, st["hp"], st["atk"], st["def"], st["spa"], st["spd"], st["spe"])
                    if sig not in seen_sets:
                        seen_sets.add(sig)
                        results.append({"label": label, **st})
        elif sib.name == "div":
            cls = sib.get("class") or []
            cls_s = " ".join(cls)
            if "toggle-content" in cls:
                m = re.search(r"toggle-(\d+)base", cls_s)
                idx = int(m.group(1)) if m else 0
                tbl = sib.find("table")
                if tbl:
                    st = parse_single_stats_table(tbl)
                    if st:
                        label = tab_labels.get(idx) or f"形态{idx or len(results) + 1}"
                        # 若 tab_labels 里抓出重复字串（例如 "一般 一般"），去重
                        parts = label.split()
                        if len(parts) == 2 and parts[0] == parts[1]:
                            label = parts[0]
                        sig = (label, st["hp"], st["atk"], st["def"], st["spa"], st["spd"], st["spe"])
                        if sig not in seen_sets:
                            seen_sets.add(sig)
                            results.append({"label": label, **st})
            elif "tabber" in cls:
                for tab in sib.select(".tabbertab"):
                    lbl = clean_text(tab.get("title") or "一般", convert_simp=True)
                    tbl = tab.find("table")
                    if tbl:
                        st = parse_single_stats_table(tbl)
                        if st:
                            sig = (lbl, st["hp"], st["atk"], st["def"], st["spa"], st["spd"], st["spe"])
                            if sig not in seen_sets:
                                seen_sets.add(sig)
                                results.append({"label": lbl, **st})
            else:
                tbl = sib.find("table")
                if tbl:
                    st = parse_single_stats_table(tbl)
                    if st:
                        label = cur_label or "一般"
                        sig = (label, st["hp"], st["atk"], st["def"], st["spa"], st["spd"], st["spe"])
                        if sig not in seen_sets:
                            seen_sets.add(sig)
                            results.append({"label": label, **st})
        elif sib.name in ("h4", "h5"):
            cur_label = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
        sib = sib.find_next_sibling()
    return results


def parse_type_eff_table(table: Tag, base_label: str) -> list[dict[str, Any]]:
    sets: list[dict[str, Any]] = []
    # 先移除隐藏占位
    t_copy = BeautifulSoup(str(table), "lxml").find("table")
    if not isinstance(t_copy, Tag):
        return sets
    strip_hidden(t_copy)
    rows = expand_table_grid(t_copy)
    if len(rows) < 2:
        return sets

    # 找表头行（严格要求 18 属性齐全，跳过 Gen1 旧版 15 属性表）
    header_idx = -1
    type_cols: list[tuple[int, str]] = []
    for ri, (_tr, cells) in enumerate(rows[:3]):
        found: list[tuple[int, str]] = []
        for ci, cell in enumerate(cells):
            if cell is None:
                continue
            nt = normalize_type(cell.get_text(" ", strip=True))
            if nt and nt in STANDARD_TYPES_SET:
                # 防止 colspan 重复计入，记录唯一 (ci, nt)
                if not found or found[-1][1] != nt:
                    found.append((ci, nt))
        if len(found) == 18:
            header_idx = ri
            type_cols = found
            break
    if header_idx < 0:
        return sets

    # 对之后的数据行提取 18 属性倍率
    first_type_col = type_cols[0][0]
    for ri in range(header_idx + 1, len(rows)):
        _tr, cells = rows[ri]
        if not cells or len(cells) <= first_type_col:
            continue
        # 若整行都是脚注/提示文字则跳过
        row_txt = clean_text(_tr.get_text(" ", strip=True), convert_simp=True)
        if not row_txt or ("一般状况下" in row_txt and len(row_txt) > 25):
            continue
        multipliers: dict[str, float] = {}
        for ci, tname in type_cols:
            if ci < len(cells) and cells[ci] is not None:
                m = parse_multiplier(cells[ci].get_text(" ", strip=True))
                if m is not None:
                    multipliers[tname] = m
        # 兜底：偶发左侧多出空占位格导致整体右移（如 #0408 头盖龙）
        if len(multipliers) < 18:
            parsed_row_vals: list[float] = []
            for c in cells[1:]:
                if c is None:
                    continue
                val = parse_multiplier(c.get_text(" ", strip=True))
                if val is not None:
                    parsed_row_vals.append(val)
            if len(parsed_row_vals) >= 18:
                multipliers = {
                    tname: val
                    for (_ci, tname), val in zip(type_cols, parsed_row_vals[-18:])
                }
        if len(multipliers) < 18:
            continue
        # 补齐标签：读取前几列中的特性/防御属性提示
        prefix_parts = []
        seen_ids = set()
        for ci in range(first_type_col):
            if ci < len(cells) and cells[ci] is not None:
                oid = id(cells[ci])
                if oid in seen_ids:
                    continue
                seen_ids.add(oid)
                pt = clean_text(cells[ci].get_text(" ", strip=True), convert_simp=True)
                if pt and pt not in ("未知", "—", "-") and not has_junk(pt):
                    prefix_parts.append(pt)
        if not sets:
            lbl = base_label
        else:
            extra_lbl = " / ".join(prefix_parts)
            lbl = f"{base_label}（{extra_lbl}）" if extra_lbl else f"{base_label} #{len(sets)+1}"
        # 避免完全相同的重复项
        if not any(s["multipliers"] == multipliers and s["label"] == lbl for s in sets):
            sets.append({"label": lbl, "multipliers": multipliers})
    return sets


def extract_type_effectiveness_sets(content: Tag) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    target_h = None
    for h in content.find_all("h3"):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if "属性相性" in ht:
            target_h = h
            break
    if not target_h:
        return results

    sib = target_h.find_next_sibling()
    cur_label = "常规"
    while sib and sib.name not in ("h2", "h3"):
        if sib.name == "h4":
            ht = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
            if "反转" not in ht:
                cur_label = ht
        elif sib.name == "div" and "tabber" in (sib.get("class") or []):
            for tab in sib.select(".tabbertab"):
                t_title = clean_text(tab.get("title") or "常规", convert_simp=True)
                if "反转" in t_title:
                    continue
                for tbl in tab.find_all("table"):
                    lbl = "常规" if t_title == "一般" and cur_label == "常规" else t_title
                    results.extend(parse_type_eff_table(tbl, lbl))
        elif sib.name == "table":
            results.extend(parse_type_eff_table(sib, cur_label))
        elif sib.name == "div":
            if "反转" not in clean_text(sib.get("title") or "", convert_simp=True):
                for tab in sib.select(".tabbertab"):
                    t_title = clean_text(tab.get("title") or "常规", convert_simp=True)
                    if "反转" in t_title:
                        continue
                    for tbl in tab.find_all("table"):
                        results.extend(parse_type_eff_table(tbl, t_title))
                if not sib.select(".tabbertab"):
                    for tbl in sib.find_all("table"):
                        results.extend(parse_type_eff_table(tbl, cur_label))
        sib = sib.find_next_sibling()
    return results


def _extract_infobox_artwork_filename(info: Tag) -> str:
    for im in info.find_all("img"):
        src = im.get("data-loginonly-srcset") or im.get("srcset") or im.get("data-loginonly-src") or im.get("src") or ""
        if "52poke" not in src:
            continue
        url = src.split(",", 1)[0].strip().split(" ", 1)[0]
        fname = unquote(url.split("/")[-1])
        if not fname:
            continue
        low = fname.lower()
        if any(bad in low for bad in ("_tcg.", "tcg.", "body", "footprint", "icon", "sprite", "shiny", "ball", "badge", "type")):
            continue
        m_px = re.match(r"^(\d+)px-(.+)$", fname)
        if m_px:
            if int(m_px.group(1)) < 100:
                continue
            fname = m_px.group(2)
        return fname
    return ""


def parse_infobox_table(info: Tag, fallback_types: list[str], pid: int = 0) -> dict[str, Any]:
    out: dict[str, Any] = {
        "types": list(fallback_types),
        "imgFilename": _extract_infobox_artwork_filename(info),
        "category": "",
        "abilitiesDetail": [],
        "abilities": [],
        "regionalDexList": [],
        "regionalDex": {},
        "height": "",
        "weight": "",
        "bodyShape": "",
        "color": "",
        "catchRate": "",
        "genderRatio": "",
        "eggGroups": [],
        "hatchCycles": "",
        "expAt100": "",
        "evYield": "",
    }
    tbody = info.find("tbody", recursive=False) or info
    for tr in tbody.find_all("tr", recursive=False):
        raw_txt = clean_text(tr.get_text(" ", strip=True), convert_simp=True)
        if not raw_txt:
            continue

        # 属性 + 分类
        if "分类" in raw_txt and "属性" in raw_txt:
            parsed_types: list[str] = []
            for inner_tbl in tr.find_all("table"):
                it = clean_text(inner_tbl.get_text(" ", strip=True), convert_simp=True)
                if it.startswith("属性") and not parsed_types:
                    for a in inner_tbl.find_all("a"):
                        atitle = clean_text(a.get("title") or "", convert_simp=True)
                        atxt = clean_text(a.get_text(" ", strip=True), convert_simp=True)
                        if atxt == "属性" or not atxt:
                            continue
                        if "属性" in atitle or atxt in TYPE_ALIAS:
                            nt = normalize_type(atxt)
                            if nt and nt not in parsed_types:
                                parsed_types.append(nt)
                    if not parsed_types:
                        for tok in re.split(r"[\s/／]+", re.sub(r"^属性\s*", "", it)):
                            nt = normalize_type(tok)
                            if nt and nt not in parsed_types:
                                parsed_types.append(nt)
                elif it.startswith("分类") and not out["category"]:
                    val = re.sub(r"^分类\s*", "", it).strip()
                    if val and not has_junk(val):
                        out["category"] = val
            if parsed_types:
                out["types"] = parsed_types
            if not out["category"]:
                m = re.search(r"分类\s+([^\s]+(?:宝可梦|寶可夢)?)", raw_txt)
                if m:
                    out["category"] = clean_text(m.group(1), convert_simp=True)

        # 特性
        elif raw_txt.startswith("特性") or "隐藏特性" in raw_txt:
            for sub in tr.find_all("table"):
                head = sub.find("b")
                if head and "特性" in clean_text(head.get_text(), convert_simp=True):
                    inner = sub.find("table")
                    if inner is None:
                        continue
                    for itd in inner.find_all("td"):
                        # 跳过纯嵌套容器 td
                        if itd.find("table"):
                            continue
                        itd_copy = BeautifulSoup(str(itd), "lxml").find("td")
                        if not isinstance(itd_copy, Tag):
                            continue
                        strip_hidden(itd_copy)
                        td_txt = clean_text(itd_copy.get_text(" ", strip=True), convert_simp=True)
                        if not td_txt or td_txt in ("或", "/", "无"):
                            continue
                        is_hidden = "隐藏特性" in td_txt
                        # 如果单元格包含多个特性链接
                        form_hint = None
                        smalls = [clean_text(sm.get_text(" ", strip=True), convert_simp=True) for sm in itd_copy.find_all("small")]
                        for sm in smalls:
                            if sm and "隐藏特性" not in sm:
                                form_hint = sm
                        links = itd_copy.find_all("a")
                        found_any = False
                        for a in links:
                            aname = clean_text(a.get_text(" ", strip=True), convert_simp=True)
                            if not aname or has_junk(aname) or aname in ("特性", "隐藏特性"):
                                continue
                            entry: dict[str, Any] = {"name": aname, "isHidden": is_hidden}
                            if form_hint:
                                entry["form"] = form_hint
                            if not any(d["name"] == aname and d["isHidden"] == is_hidden and d.get("form") == form_hint for d in out["abilitiesDetail"]):
                                out["abilitiesDetail"].append(entry)
                            if aname not in out["abilities"]:
                                out["abilities"].append(aname)
                            found_any = True
                        if not found_any and not has_junk(td_txt):
                            name_only = td_txt.replace("隐藏特性", "").replace("或", "").strip()
                            if name_only and name_only not in ("—", "-"):
                                out["abilitiesDetail"].append({"name": name_only, "isHidden": is_hidden})
                                if name_only not in out["abilities"]:
                                    out["abilities"].append(name_only)
                    break

        # 100级经验值
        elif "100级时经验值" in raw_txt or "100级经验值" in raw_txt:
            val = re.sub(r"^100级时?经验值\s*", "", raw_txt).strip()
            if val and not has_junk(val):
                out["expAt100"] = val

        # 地区图鉴编号
        elif "地区图鉴编号" in raw_txt:
            inner_tbl = None
            for sub in tr.find_all("table"):
                st = clean_text(sub.get_text(" ", strip=True), convert_simp=True)
                if "关都" in st and "城都" in st:
                    inner_tbl = sub
                    break
            if inner_tbl is None:
                continue
            inner_copy = BeautifulSoup(str(inner_tbl), "lxml").find("table")
            if isinstance(inner_copy, Tag):
                strip_hidden(inner_copy)
                for r in inner_copy.find_all("tr"):
                    tds = r.find_all(["td", "th"], recursive=False)
                    if len(tds) < 2:
                        continue
                    region_txt = clean_text(tds[0].get_text(" ", strip=True), convert_simp=True)
                    if not region_txt or "不在" in region_txt or has_junk(region_txt):
                        continue
                    # 如果 td[0] 本身带有“地区”，如 卡洛斯 / 中央地区
                    for td in tds[1:]:
                        cell_txt = clean_text(td.get_text(" ", strip=True), convert_simp=True)
                        if not cell_txt or has_junk(cell_txt) or "不在" in cell_txt:
                            continue
                        # 跳过仅表示缺失的 #000 / #— / #
                        sub_region = None
                        sup = td.find("sup")
                        if sup:
                            sub_region = clean_text(sup.get_text("", strip=True), convert_simp=False)
                        # 检查是否有子地区名（例如 中央地区 #080）
                        # 移除 sup 后看数字
                        m_num = re.search(r"#\s*(\d{1,4})", cell_txt)
                        if not m_num:
                            continue
                        num_str = m_num.group(1)
                        # 合众图鉴 #000 为比克提尼官方彩蛋编号，其余地区 #000 为未收录占位
                        if int(num_str) == 0 and not (pid == 494 and "合众" in region_txt):
                            continue
                        formatted = f"#{num_str.zfill(3)}"
                        prefix = clean_text(cell_txt[:m_num.start()], convert_simp=True)
                        if prefix and prefix not in ("#",):
                            sub_region = prefix if not sub_region else f"{prefix} {sub_region}"
                        entry_dex: dict[str, str] = {"region": region_txt, "number": formatted}
                        if sub_region:
                            entry_dex["subRegion"] = sub_region
                        out["regionalDexList"].append(entry_dex)
                        key = f"{region_txt}（{sub_region}）" if sub_region else region_txt
                        if key not in out["regionalDex"]:
                            out["regionalDex"][key] = formatted
                        if region_txt not in out["regionalDex"]:
                            out["regionalDex"][region_txt] = formatted

        # 身高 / 体重
        elif "身高" in raw_txt and "体重" in raw_txt:
            m_h = re.search(r"身高\s*([0-9.]+\s*m)", raw_txt, re.I)
            m_w = re.search(r"体重\s*([0-9.]+\s*kg)", raw_txt, re.I)
            if m_h:
                out["height"] = m_h.group(1).replace(" ", "")
            if m_w:
                out["weight"] = m_w.group(1).replace(" ", "")
            if not out["height"]:
                m_h2 = re.search(r"身高\s*([^\s体叫]+)", raw_txt)
                if m_h2:
                    out["height"] = m_h2.group(1)
            if not out["weight"]:
                m_w2 = re.search(r"体重\s*([^\s叫]+)", raw_txt)
                if m_w2:
                    out["weight"] = m_w2.group(1)

        # 体形（取 img[alt]）
        elif "体形" in raw_txt:
            for im in tr.find_all("img"):
                alt = clean_text(im.get("alt") or "", convert_simp=True)
                if alt and "脚印" not in alt and "Body" not in alt and not alt.startswith("File:"):
                    out["bodyShape"] = alt
                    break
            if not out["bodyShape"]:
                val = raw_txt.replace("体形", "").replace("脚印", "").strip()
                if val and not has_junk(val):
                    out["bodyShape"] = val

        # 图鉴颜色 / 捕获率
        elif "图鉴颜色" in raw_txt or "捕获率" in raw_txt:
            m_c = re.search(r"图鉴颜色\s*([^\s捕获]+)", raw_txt)
            if m_c:
                out["color"] = m_c.group(1).strip()
            m_r = re.search(r"捕获率\s*(.+)$", raw_txt)
            if m_r:
                out["catchRate"] = m_r.group(1).replace("（ ", "（").replace(" ）", "）").strip()

        # 性别比例（先剔除隐藏占位！）
        elif "性别比例" in raw_txt:
            tr_copy = BeautifulSoup(str(tr), "lxml").find("tr")
            if isinstance(tr_copy, Tag):
                strip_hidden(tr_copy)
                gt = clean_text(tr_copy.get_text(" ", strip=True), convert_simp=True)
                gt = re.sub(r"^性别比例\s*", "", gt).strip()
                gt = gt.replace(" ｜ ", " / ").replace("｜", " / ")
                if gt and not has_junk(gt):
                    out["genderRatio"] = gt

        # 培育（蛋群 + 孵化周期）
        elif raw_txt.startswith("培育") or "孵化周期" in raw_txt:
            tr_copy = BeautifulSoup(str(tr), "lxml").find("tr")
            if isinstance(tr_copy, Tag):
                strip_hidden(tr_copy)
                for sub in tr_copy.find_all("table"):
                    # 子表通常分为蛋群与孵化周期两列
                    tds = sub.find_all("td")
                    if not tds:
                        continue
                    for td in tds:
                        t_val = clean_text(td.get_text(" ", strip=True), convert_simp=True)
                        if not t_val:
                            continue
                        if "孵化周期" in t_val or "步）" in t_val or "未知步" in t_val:
                            if not out["hatchCycles"]:
                                out["hatchCycles"] = t_val.replace(" 孵化周期", "孵化周期").replace(" （", "（")
                        elif t_val == "未知蛋群" and not out["eggGroups"]:
                            out["eggGroups"] = ["未发现"]
                        elif t_val != "培育" and "蛋群" not in t_val:
                            # 避免捕获外层容器
                            if not td.find("table"):
                                groups = [
                                    re.sub(r"群$", "", clean_text(a.get_text(" ", strip=True), convert_simp=True))
                                    for a in td.find_all("a")
                                ]
                                groups = [g for g in groups if g and not has_junk(g) and g not in ("蛋群", "培育")]
                                if groups and not out["eggGroups"]:
                                    out["eggGroups"] = groups
                                elif not out["eggGroups"]:
                                    parts = [re.sub(r"群$", "", p.strip()) for p in re.split(r"[与和/、]", t_val) if p.strip()]
                                    if parts and all(len(p) <= 8 for p in parts):
                                        out["eggGroups"] = parts

        # 取得基础点数
        elif "取得基础点数" in raw_txt:
            ev_parts = []
            for td in tr.find_all("td"):
                if td.find("table"):
                    continue
                t_val = clean_text(td.get_text(" ", strip=True), convert_simp=True)
                m = re.match(r"^(HP|攻击|防御|特攻|特防|速度)\s*(\d+)$", t_val)
                if m and int(m.group(2)) > 0:
                    ev_parts.append(f"{m.group(1)} +{m.group(2)}")
            if ev_parts:
                out["evYield"] = "、".join(ev_parts)

    return out


def extract_infobox(content: Tag, fallback_types: list[str], pid: int = 0) -> dict[str, Any]:
    info = content.select_one("table.roundy.a-r.at-c")
    if info is None:
        for tbl in content.find_all("table", recursive=False):
            t_txt = clean_text(tbl.get_text(" ", strip=True), convert_simp=True)
            if "身高" in t_txt and "体重" in t_txt and "捕获率" in t_txt:
                info = tbl
                break
    if info is None:
        return {
            "types": list(fallback_types),
            "imgFilename": "",
            "category": "",
            "abilitiesDetail": [],
            "abilities": [],
            "regionalDexList": [],
            "regionalDex": {},
            "height": "",
            "weight": "",
            "bodyShape": "",
            "color": "",
            "catchRate": "",
            "genderRatio": "",
            "eggGroups": [],
            "hatchCycles": "",
            "expAt100": "",
            "evYield": "",
        }
    return parse_infobox_table(info, fallback_types, pid=pid)


def extract_summary_paragraphs(content: Tag) -> list[str]:
    paras: list[str] = []
    # 导言段落
    for child in content.find_all(recursive=False):
        if child.name == "h2":
            break
        if child.name == "p":
            pc = BeautifulSoup(str(child), "lxml").find("p")
            if isinstance(pc, Tag):
                strip_hidden(pc)
                txt = clean_text(pc.get_text(" ", strip=True), convert_simp=True)
                if txt and not has_junk(txt) and len(txt) >= 8:
                    paras.append(txt)
    # 概述段落
    for h in content.find_all("h2"):
        if "概述" in clean_text(h.get_text(" ", strip=True), convert_simp=True):
            sib = h.find_next_sibling()
            while sib and sib.name != "h2":
                if sib.name == "p":
                    pc = BeautifulSoup(str(sib), "lxml").find("p")
                    if isinstance(pc, Tag):
                        strip_hidden(pc)
                        txt = clean_text(pc.get_text(" ", strip=True), convert_simp=True)
                        if txt and not has_junk(txt) and len(txt) >= 6:
                            paras.append(txt)
                sib = sib.find_next_sibling()
            break
    # 去重保留顺序，限制最多 6 段以免过于冗长
    dedup = []
    for p in paras:
        if p not in dedup:
            dedup.append(p)
    return dedup[:6]


def extract_flavor_texts_by_gen(content: Tag) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    flavor_tbl = None
    for h in content.find_all("h3"):
        if "图鉴介绍" in clean_text(h.get_text(" ", strip=True), convert_simp=True):
            sib = h.find_next_sibling()
            while sib and sib.name not in ("h2", "h3"):
                cand = sib if sib.name == "table" else (sib.find("table") if sib.name == "div" else None)
                if cand is not None:
                    head_txt = clean_text(cand.get_text(" ", strip=True)[:80], convert_simp=True)
                    if "第一世代" in head_txt or "宝可梦图鉴" in head_txt:
                        flavor_tbl = cand
                        break
                sib = sib.find_next_sibling()
            if flavor_tbl is not None:
                break
    if flavor_tbl is None:
        return results

    # 查找每个包含“第X世代”的内层子表
    for sub_tbl in flavor_tbl.find_all("table"):
        ths = sub_tbl.find_all("th", limit=3)
        if not ths:
            continue
        first_th_txt = clean_text(ths[0].get_text(" ", strip=True), convert_simp=True)
        m_gen = re.fullmatch(r"第([一二三四五六七八九])世代", first_th_txt)
        if not m_gen:
            continue
        gen = GEN_ZH.index(m_gen.group(1)) + 1
        gen_label = GEN_LABELS[gen - 1]
        # 确保这是世代区块容器（排除 nested table）
        content_tbl = sub_tbl.find("table")
        if content_tbl is None:
            continue
        entries: list[dict[str, str]] = []
        seen_entries: set[tuple[str, str]] = set()
        tbody = content_tbl.find("tbody", recursive=False) or content_tbl
        for r in tbody.find_all("tr", recursive=False):
            tds = r.find_all("td", recursive=False)
            if len(tds) < 2:
                continue
            ver_td, text_td = tds[0], tds[1]
            # 过滤隐藏版本占位
            vc = BeautifulSoup(str(ver_td), "lxml").find("td")
            tc = BeautifulSoup(str(text_td), "lxml").find("td")
            if not isinstance(vc, Tag) or not isinstance(tc, Tag):
                continue
            strip_hidden(vc)
            strip_hidden(tc)
            # 版本列表（逐 th/a 读取，避免连成一片）
            ver_items = [
                clean_text(x.get_text(" ", strip=True), convert_simp=True)
                for x in vc.find_all(["th", "td"])
            ]
            ver_items = [v for v in ver_items if v and not has_junk(v)]
            if not ver_items:
                raw_v = clean_text(vc.get_text(" ", strip=True), convert_simp=True)
                if raw_v and not has_junk(raw_v):
                    ver_items = [raw_v]
            # 去重保持顺序
            ver_dedup = list(dict.fromkeys(ver_items))
            txt = clean_text(tc.get_text(" ", strip=True), convert_simp=True)
            txt = re.sub(r"\s*\*+\s*$", "", txt).strip()
            if not txt or has_junk(txt) or txt in ("—", "-", "暂无", "暂无资料"):
                continue
            if not ver_dedup:
                continue
            versions_str = " / ".join(ver_dedup)
            sig = (versions_str, txt)
            if sig not in seen_entries:
                seen_entries.add(sig)
                entries.append({"versions": versions_str, "text": txt})
        if entries:
            results.append({"gen": gen, "genLabel": gen_label, "entries": entries})
    # 按世代排序去重（若有多个相同世代如多形态，合并 entries）
    merged: dict[int, dict[str, Any]] = {}
    for item in results:
        g = item["gen"]
        if g not in merged:
            merged[g] = item
        else:
            existing = {(e["versions"], e["text"]) for e in merged[g]["entries"]}
            for e in item["entries"]:
                if (e["versions"], e["text"]) not in existing:
                    merged[g]["entries"].append(e)
                    existing.add((e["versions"], e["text"]))
    return [merged[g] for g in sorted(merged.keys())]


def _guess_gen_from_versions(versions: str) -> int | None:
    if any(k in versions for k in ("朱", "紫", "传说 Z-A", "Z-A")):
        return 9
    if any(k in versions for k in ("剑", "盾", "晶灿钻石", "明亮珍珠", "阿尔宙斯")):
        return 8
    if any(k in versions for k in ("太阳", "月亮", "究极之日", "究极之月", "Let's Go")):
        return 7
    if any(k in versions for k in ("Ｘ", "Ｙ", "X", "Y", "欧米加", "阿尔法")):
        return 6
    if any(k in versions for k in ("黑", "白")):
        return 5
    if any(k in versions for k in ("钻石", "珍珠", "白金", "心金", "魂银")):
        return 4
    if any(k in versions for k in ("红宝石", "蓝宝石", "绿宝石", "火红", "叶绿")):
        return 3
    if any(k in versions for k in ("金", "银", "水晶")):
        return 2
    if any(k in versions for k in ("红", "绿", "蓝", "皮卡丘")):
        return 1
    return None


def extract_availability_by_gen(content: Tag) -> list[dict[str, Any]]:
    by_gen: dict[int, list[dict[str, Any]]] = {}
    target_h = None
    for h in content.find_all("h3"):
        if "获得方式" in clean_text(h.get_text(" ", strip=True), convert_simp=True):
            target_h = h
            break
    if not target_h:
        return []

    sib = target_h.find_next_sibling()
    main_tbl = None
    event_tables: list[tuple[str, Tag]] = []
    cur_h4 = ""
    while sib and sib.name not in ("h2", "h3"):
        if sib.name == "h4":
            cur_h4 = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
        elif sib.name == "div" and main_tbl is None:
            t = sib.find("table")
            if t and ("游戏版本" in clean_text(t.get_text(" ", strip=True), convert_simp=True) or t.find("tr", class_=re.compile(r"\bg[1-9]\b"))):
                main_tbl = t
        elif sib.name == "table":
            if main_tbl is None and "eplist" not in (sib.get("class") or []):
                main_tbl = sib
            elif "eplist" in (sib.get("class") or []):
                event_tables.append((cur_h4 or "活动", sib))
        sib = sib.find_next_sibling()

    if main_tbl is not None:
        rows = expand_table_grid(main_tbl)
        # 找表头确定列含义
        col_map = {"form": None, "versions": 0, "location": 1, "method": 2, "note": 3}
        for _tr, cells in rows[:3]:
            hdrs = [clean_text(c.get_text(" ", strip=True), convert_simp=True) if c else "" for c in cells]
            if "游戏版本" in hdrs or "地点" in hdrs:
                col_map = {"form": None, "versions": None, "location": None, "method": None, "note": None}  # type: ignore[assignment]
                for ci, htxt in enumerate(hdrs):
                    if htxt == "宝可梦" and col_map["form"] is None:
                        col_map["form"] = ci  # type: ignore[assignment]
                    elif "版本" in htxt and col_map["versions"] is None:
                        col_map["versions"] = ci  # type: ignore[assignment]
                    elif "地点" in htxt and col_map["location"] is None:
                        col_map["location"] = ci  # type: ignore[assignment]
                    elif "方式" in htxt and col_map["method"] is None:
                        col_map["method"] = ci  # type: ignore[assignment]
                    elif "备注" in htxt and col_map["note"] is None:
                        col_map["note"] = ci  # type: ignore[assignment]
                break

        for tr, cells in rows:
            cls = tr.get("class") or []
            cls_s = " ".join(cls)
            m_g = re.search(r"\bg([1-9])\b", cls_s)
            if not m_g:
                # 跳过表头行、标签栏和尾部注释行
                if "第一世代" in tr.get_text() and "第二世代" in tr.get_text():
                    continue
                if "生蛋仅列出" in clean_text(tr.get_text(), convert_simp=True):
                    continue
                if not cells or len(cells) < 2:
                    continue
                if "游戏版本" in clean_text(tr.get_text(), convert_simp=True):
                    continue
                gen = None
            else:
                gen = int(m_g.group(1))

            def cell_at(key: str) -> str:
                idx = col_map.get(key)
                if idx is None or idx >= len(cells) or cells[idx] is None:
                    return ""
                return clean_text(cells[idx].get_text(" ", strip=True), convert_simp=True)

            # 注意：若行内游戏版本格子跨列（如“该宝可梦可在特定时期通过相关活动获得”合并 location/method/note）
            form_val = cell_at("form")
            ver_val = cell_at("versions")
            loc_val = cell_at("location")
            meth_val = cell_at("method")
            note_val = cell_at("note")
            if not ver_val or has_junk(ver_val):
                continue
            if loc_val and loc_val == meth_val == note_val:
                # colspan 合并提示行
                note_val = loc_val
                loc_val = ""
                meth_val = ""
            elif meth_val and meth_val == note_val and loc_val != meth_val:
                note_val = ""
            # 若 form 等于精灵图片空白或等于纯换行，忽略
            if form_val in ("", "—", "-") or "宝可梦" == form_val:
                form_val = ""
            # 防止未标 gX class 的行丢失
            if gen is None:
                gen = _guess_gen_from_versions(ver_val)
            if gen is None:
                continue
            row_obj: dict[str, str] = {
                "versions": ver_val,
                "location": loc_val if not has_junk(loc_val) else "",
                "method": meth_val if not has_junk(meth_val) else "",
                "note": note_val if not has_junk(note_val) else "",
            }
            if form_val and not has_junk(form_val):
                row_obj["form"] = form_val
            by_gen.setdefault(gen, []).append(row_obj)

    # 若主表完全为空，用活动赠送/活动收服表兜底
    if not by_gen and event_tables:
        for ev_title, tbl in event_tables:
            for r in tbl.find_all("tr")[1:]:
                tds = [clean_text(td.get_text(" ", strip=True), convert_simp=True) for td in r.find_all("td")]
                if len(tds) < 3 or all(not x for x in tds):
                    continue
                if "活动时间" in tds or "特殊说明" in tds:
                    continue
                ver = tds[3] if len(tds) > 3 else tds[0]
                gen = _guess_gen_from_versions(ver) or 9
                by_gen.setdefault(gen, []).append({
                    "versions": ver,
                    "location": ev_title,
                    "method": tds[0],
                    "note": " ".join(x for x in tds[4:] if x)[:180],
                })

    results = []
    for g in sorted(by_gen.keys()):
        # 去重
        dedup = []
        seen = set()
        for r in by_gen[g]:
            sig = (r.get("form", ""), r["versions"], r["location"], r["method"], r["note"])
            if sig not in seen:
                seen.add(sig)
                dedup.append(r)
        if dedup:
            results.append({"gen": g, "genLabel": GEN_LABELS[g - 1], "rows": dedup})
    return results


def extract_held_items(content: Tag) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    target_h = None
    for h in content.find_all("h3"):
        if "携带物品" in clean_text(h.get_text(" ", strip=True), convert_simp=True):
            target_h = h
            break
    if not target_h:
        return items

    tbl = None
    sib = target_h.find_next_sibling()
    while sib and sib.name not in ("h2", "h3"):
        if sib.name == "table":
            tbl = sib
            break
        if sib.name == "div":
            t = sib.find("table")
            if t:
                tbl = t
                break
        sib = sib.find_next_sibling()
    if tbl is None:
        return items

    rows = expand_table_grid(tbl)
    for _tr, cells in rows[1:]:
        if len(cells) < 2:
            continue
        ver = clean_text(cells[0].get_text(" ", strip=True), convert_simp=True) if cells[0] else ""
        if not ver or ver in ("游戏版本",) or has_junk(ver):
            continue
        # 若后续两格合并或第一格与第二格同源跳过
        unique_cells: list[Tag] = []
        seen_oid = set()
        for c in cells[1:]:
            if c is None or id(c) in seen_oid:
                continue
            seen_oid.add(id(c))
            unique_cells.append(c)
        if not unique_cells:
            continue
        item_txt = clean_text(unique_cells[0].get_text(" ", strip=True), convert_simp=True)
        chance_txt = clean_text(unique_cells[1].get_text(" ", strip=True), convert_simp=True) if len(unique_cells) >= 2 else ""
        if not item_txt or item_txt in ("无", "無", "—", "-", "没有", "沒有") or has_junk(item_txt):
            continue
        # 提取百分比（若混合在同一单元格中）
        if not chance_txt:
            m_pct = re.search(r"(\d+\s*%)", item_txt)
            if m_pct:
                chance_txt = m_pct.group(1).replace(" ", "")
                item_txt = item_txt.replace(m_pct.group(0), "").replace("（）", "").replace("()", "").strip()
        entry: dict[str, str] = {"versions": ver, "item": item_txt}
        if chance_txt and not has_junk(chance_txt):
            entry["chance"] = chance_txt
        items.append(entry)
    return items


def _parse_stage_num(txt: str) -> int:
    if "未进化" in txt or "基本" in txt or "宝宝" in txt or "幼年" in txt:
        return 0
    m = re.search(r"(\d+)\s*阶", txt)
    if m:
        return int(m.group(1))
    return 0


def _resolve_target_id(name: str, name_map: dict[str, int]) -> int | None:
    if name in name_map:
        return name_map[name]
    simp = clean_text(name, convert_simp=True)
    if simp in name_map:
        return name_map[simp]
    return None


def _parse_evo_card(inner_tbl: Tag, name_map: dict[str, int]) -> dict[str, Any] | None:
    # 卡片表格包含 <small>未进化/1阶进化/2阶进化</small> 与链接宝可梦名及 type-box-9 属性徽章
    tc = BeautifulSoup(str(inner_tbl), "lxml").find("table")
    if not isinstance(tc, Tag):
        return None
    strip_hidden(tc)
    smalls = [clean_text(s.get_text(" ", strip=True), convert_simp=True) for s in tc.find_all("small")]
    stage_txt = ""
    form_parts = []
    for sm in smalls:
        if not sm or has_junk(sm):
            continue
        if "进化" in sm or "不进化" in sm:
            stage_txt = sm
        elif sm not in ("(", ")", "（", "）"):
            form_parts.append(sm)

    # 提取属性徽章
    types: list[str] = []
    for sp in tc.select(".type-box-9-text"):
        nt = normalize_type(sp.get_text(" ", strip=True))
        if nt and nt not in types:
            types.append(nt)
    if not types:
        for a in tc.find_all("a"):
            title = a.get("title") or ""
            if "属性" in title or "屬性" in title:
                nt = normalize_type(a.get_text(" ", strip=True))
                if nt and nt not in types:
                    types.append(nt)

    # 提取宝可梦名称（找非 File、非属性、非地区形态链接的文字，优先 selflink 或能命中 name_map 的）
    name = ""
    for a in tc.find_all("a"):
        href = a.get("href") or ""
        title = a.get("title") or ""
        txt = clean_text(a.get_text(" ", strip=True), convert_simp=True)
        if not txt or "File:" in href or "File%" in href or "属性" in title or "屬性" in title:
            continue
        if "地区形态" in title or "地區形態" in title or "的样子" in txt:
            if txt not in form_parts:
                form_parts.append(txt)
            continue
        if txt in name_map or "selflink" in (a.get("class") or []):
            name = txt
            break
        if not name and not has_junk(txt):
            name = txt
    if not name or has_junk(name):
        return None

    node: dict[str, Any] = {
        "stage": _parse_stage_num(stage_txt),
        "name": name,
        "types": types,
    }
    if form_parts:
        node["form"] = " ".join(dict.fromkeys(form_parts))
    tid = _resolve_target_id(name, name_map)
    if tid is not None:
        node["targetId"] = tid
    return node


def _extract_forms_section(content: Tag, regional_forms: list[dict[str, Any]]) -> list[dict[str, Any]]:
    forms: list[dict[str, Any]] = []
    seen_names: set[str] = set()

    for h in content.find_all(["h3"]):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if not any(k in ht for k in ("超级进化", "超极巨化", "形态变化", "地区形态")):
            continue
        default_variant = None
        if "超级进化" in ht:
            default_variant = "mega"
        elif "超极巨化" in ht:
            default_variant = "gmax"

        sib = h.find_next_sibling()
        desc_parts: list[str] = []
        sub_title = ""
        while sib and sib.name not in ("h2", "h3"):
            if sib.name == "h4":
                sub_title = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
            elif sib.name == "p":
                txt = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                if txt and not has_junk(txt):
                    desc_parts.append(txt)
            elif sib.name == "table" or sib.name == "div":
                # 查找形态转换表中每个内嵌形态块
                tbls = [sib] if sib.name == "table" else sib.find_all("table")
                for tbl in tbls:
                    raw_tbl = clean_text(tbl.get_text(" ", strip=True), convert_simp=True)
                    if "↔" not in raw_tbl and "→" not in raw_tbl:
                        continue
                    # 拆分 ↔ 分隔的各个形态
                    segments = [seg.strip() for seg in re.split(r"↔", raw_tbl) if seg.strip()]
                    for seg in segments:
                        if seg in ("↔",) or len(seg) < 2:
                            continue
                        # 只取含有属性词或明显形态名的段
                        found_types: list[str] = []
                        for tok in STANDARD_TYPES:
                            if re.search(rf"(?<![\u4e00-\u9fff]){tok}(?![\u4e00-\u9fff])", seg):
                                found_types.append(tok)
                        # 从该 table 的 td 里更精确取形态卡片
                    for td in tbl.find_all("td"):
                        if td.find("table"):
                            continue
                        tc = td.get_text(" ", strip=True)
                        if "↔" in tc:
                            continue
                        # 内嵌表格有 <b>形态名</b>
                    for inner in tbl.find_all("table"):
                        it_txt = clean_text(inner.get_text(" ", strip=True), convert_simp=True)
                        if "↔" in it_txt or len(it_txt) < 2 or has_junk(it_txt):
                            continue
                        # 取小标题或 b 标签
                        b_tag = inner.find("b") or inner.find("small")
                        fname = clean_text(b_tag.get_text(" ", strip=True), convert_simp=True) if b_tag else ""
                        if not fname or fname in ("一般", "↔") or fname in seen_names or has_junk(fname):
                            continue
                        ftypes: list[str] = []
                        for a in inner.find_all("a"):
                            atitle = a.get("title") or ""
                            if "属性" in atitle or "屬性" in atitle:
                                nt = normalize_type(a.get_text(" ", strip=True))
                                if nt and nt not in ftypes:
                                    ftypes.append(nt)
                        if not ftypes:
                            continue
                        entry: dict[str, Any] = {
                            "name": fname,
                            "types": ftypes,
                            "description": " ".join(desc_parts)[:240] if desc_parts else (sub_title or ht),
                        }
                        if default_variant:
                            entry["mediaVariant"] = default_variant
                        forms.append(entry)
                        seen_names.add(fname)
            sib = sib.find_next_sibling()

        # 对于超极巨化/超级进化若未从内嵌表提取到形态，保底检查 desc
        if default_variant in ("mega", "gmax") and not any(f.get("mediaVariant") == default_variant for f in forms):
            # 再扫一次 h3 下方表格直接的 b/small + 属性
            pass

    # 补充列表页识别出的地区形态
    for rf in regional_forms:
        rname = rf.get("name", "")
        if rname and rname not in seen_names:
            forms.append({
                "name": rname,
                "types": rf.get("types", []),
                "description": f"地区形态：{rname}",
                "mediaVariant": "regional",
            })
            seen_names.add(rname)

    return forms


def extract_evolution(
    content: Tag,
    name_map: dict[str, int],
    regional_forms: list[dict[str, Any]],
    self_id: int | None = None,
    self_name: str = "",
    self_types: list[str] | None = None,
) -> dict[str, Any]:
    note_parts: list[str] = []
    nodes: list[dict[str, Any]] = []
    evo_tbl = None
    for h in content.find_all("h3"):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if ht == "进化" or "进化链" in ht or ht == "進化":
            cand_notes: list[str] = []
            cand_tbl = None
            sib = h.find_next_sibling()
            while sib and sib.name not in ("h2", "h3"):
                if sib.name == "p":
                    txt = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                    if txt and not has_junk(txt):
                        cand_notes.append(txt)
                elif sib.name == "table" and cand_tbl is None:
                    cand_tbl = sib
                sib = sib.find_next_sibling()
            if cand_tbl is not None:
                evo_tbl = cand_tbl
                note_parts = cand_notes
                break
            if cand_notes and not note_parts:
                note_parts = cand_notes

    if evo_tbl is not None:
        tbody = evo_tbl.find("tbody", recursive=False) or evo_tbl
        trs = tbody.find_all("tr", recursive=False)
        # 构造外层网格：记录每个坐标里的 card 或条件/箭头文字
        grid_cards: dict[tuple[int, int], dict[str, Any]] = {}
        grid_text: dict[tuple[int, int], str] = {}
        for ri, tr in enumerate(trs):
            tds = tr.find_all("td", recursive=False)
            for ci, td in enumerate(tds):
                inner = td.find("table")
                if inner is not None:
                    card = _parse_evo_card(inner, name_map)
                    if card:
                        grid_cards[(ri, ci)] = card
                        continue
                txt = clean_text(td.get_text(" ", strip=True), convert_simp=True)
                if txt and not has_junk(txt):
                    grid_text[(ri, ci)] = txt

        # 若为单行线性表（最常见：card | cond → | card | cond → | card）
        for (ri, ci), card in sorted(grid_cards.items()):
            cond = ""
            if len(trs) == 1 or (ri, ci - 1) in grid_text:
                left_t = grid_text.get((ri, ci - 1), "")
                if left_t and ("→" in left_t or len(left_t) > 2):
                    cond = left_t.replace("→", "").replace("←", "").strip()
            # 伊布类分支表：按箭头邻格回溯
            if not cond:
                if ri == 0 and (1, ci) in grid_text:
                    cond = grid_text[(1, ci)]
                elif ri == 0 and ci == 0 and (1, 1) in grid_text:
                    cond = grid_text[(1, 1)]
                elif ri == 0 and ci == 4 and (1, 3) in grid_text:
                    cond = grid_text[(1, 3)]
                elif ri == len(trs) - 1 and (ri - 1, ci) in grid_text:
                    cond = grid_text[(ri - 1, ci)]
                elif ri == len(trs) - 1 and ci == 0 and (ri - 1, 1) in grid_text:
                    cond = grid_text[(ri - 1, 1)]
                elif ri == len(trs) - 1 and ci == 4 and (ri - 1, 3) in grid_text:
                    cond = grid_text[(ri - 1, 3)]
                elif (ri, ci + 1) in grid_text and "←" in grid_text[(ri, ci + 1)]:
                    cond = grid_text[(ri, ci + 1)].replace("←", "").strip()
            # 未进化阶段不挂反向条件
            if card["stage"] == 0:
                cond = ""
            if cond:
                cond = re.sub(r"\s*\*\s*", " ", cond).strip()
                cond = _WS_RE.sub(" ", cond)
                card["conditionFromPrev"] = cond
            nodes.append(card)

        # 如果多阶表排序后先列出 stage=1（如伊布），把 stage=0 排在最前
        nodes.sort(key=lambda n: (n["stage"], 0 if n.get("targetId") else 1))

    # 兜底：个别不进化且仅含形态变化的宝可梦（如弱丁鱼、小陨星、谜拟Q、太乐巴戈斯）
    if not nodes and self_name:
        fallback_node: dict[str, Any] = {
            "stage": 0,
            "name": self_name,
            "types": list(self_types or []),
        }
        if self_id is not None:
            fallback_node["targetId"] = self_id
        nodes.append(fallback_node)

    forms = _extract_forms_section(content, regional_forms)
    return {
        "note": " ".join(note_parts),
        "nodes": nodes,
        "forms": forms,
    }


def _short_game_label(h4_text: str) -> str:
    t = clean_text(h4_text, convert_simp=True).replace("《", "").replace("》", "").strip()
    if "朱" in t and "紫" in t:
        return "朱/紫"
    if "Z-A" in t or "Z－A" in t:
        return "传说Z-A"
    if "剑" in t and "盾" in t:
        return "剑/盾"
    if "晶灿" in t or "明亮" in t:
        return "晶灿钻石/明亮珍珠"
    if "阿尔宙斯" in t:
        return "传说阿尔宙斯"
    if "Let's Go" in t:
        return "Let's Go"
    if "究极" in t or "太阳" in t:
        return "日月/究极日月"
    if "欧米加" in t or "阿尔法" in t:
        return "ORAS"
    if "黑2" in t or "白2" in t:
        return "黑2/白2"
    if "心金" in t or "魂银" in t:
        return "心金/魂银"
    if "火红" in t or "叶绿" in t:
        return "火红/叶绿"
    if "可学会的招式" in t or "招式学习器" in t or "蛋招式" in t or "教授招式" in t:
        return ""
    return t[:14]


def _classify_move_table(hdr_texts: list[str], h4_context: str, tbl_idx_in_h4: int) -> str:
    joined = " ".join(hdr_texts)
    if "招式学习器" in joined or "招式记录" in joined or "秘传" in joined:
        return "tm"
    if "亲代" in joined or "蛋招式" in joined:
        return "egg"
    if "事件" in joined or "头目" in joined or "传授" in joined or "教授" in joined or joined.startswith("游戏 "):
        return "tutor"
    if "等级" in joined or "加強等級" in joined or "加强等级" in joined:
        return "levelUp"
    # 根据 h4 兜底
    if "学习器" in h4_context or "记录" in h4_context:
        return "tm"
    if "蛋招式" in h4_context:
        return "egg"
    if "教授" in h4_context or "传授" in h4_context or "其他" in h4_context:
        return "tutor"
    # 第七世代《日月/究极日月》升级表表头为 ['S M', 'US UM', '招式', ...]
    if tbl_idx_in_h4 == 0 and any(tok in joined for tok in ("S M", "US UM", "R S", "B W", "X Y", "D P", "Pt", "G S")):
        return "levelUp"
    return "tutor"


def _parse_moves_from_container(container: Tag, gen: int, only_after_movelist_h3: bool = False) -> dict[str, Any]:
    buckets: dict[str, list[dict[str, Any]]] = {
        "levelUp": [], "tm": [], "egg": [], "tutor": [],
    }
    raw_nodes: list[Tag] = []
    if only_after_movelist_h3:
        target_h = None
        for h in container.find_all("h3"):
            if "招式表" in clean_text(h.get_text(" ", strip=True), convert_simp=True):
                target_h = h
                break
        if not target_h:
            return {"gen": gen, "genLabel": GEN_LABELS[gen - 1], **buckets}
        sib = target_h.find_next_sibling()
        while sib and sib.name not in ("h2", "h3"):
            if sib.name in ("h4", "table", "div"):
                raw_nodes.append(sib)
            sib = sib.find_next_sibling()
    else:
        raw_nodes = list(container.find_all(["h4", "table", "div"], recursive=False))

    # 展开 div.toggle-content / div._toggle / div.tabber，保留形态标签
    elements: list[tuple[str, Tag, str]] = []  # (kind, tag, form_label)
    toggle_labels: dict[int, str] = {}
    varform_labels = {
        "varformp": "植物蓑衣",
        "varforms": "砂土蓑衣",
        "varformt": "垃圾蓑衣",
    }

    for node in raw_nodes:
        if node.name == "h4":
            elements.append(("h4", node, ""))
        elif node.name == "table":
            cls = node.get("class") or []
            if "sortable" in cls:
                elements.append(("table", node, ""))
            elif "at-c" in cls:
                # 多形态切换标签表：优先读取 span.toggle-p-N 精确映射形态名
                new_labels: dict[int, str] = {}
                tog_spans = node.select("span.toggle-p")
                if tog_spans:
                    for sp in tog_spans:
                        m_p = re.search(r"toggle-p-(\d+)\b", " ".join(sp.get("class") or []))
                        lbl_s = clean_text(sp.get_text(" ", strip=True), convert_simp=True)
                        if m_p and lbl_s:
                            new_labels[int(m_p.group(1))] = lbl_s
                else:
                    idx = 1
                    for td in node.find_all(["td", "th"]):
                        if td.find("table"):
                            continue
                        lbl_raw = clean_text(td.get_text(" ", strip=True), convert_simp=True)
                        if not lbl_raw or lbl_raw in ("｜", "|") or "｜" in lbl_raw:
                            continue
                        parts = lbl_raw.split()
                        if len(parts) == 2 and parts[0] == parts[1]:
                            lbl_raw = parts[0]
                        m_tog = re.search(r"show-(\d+)", " ".join(td.get("class") or []))
                        tog_child = td.find(class_=re.compile(r"show-(\d+)"))
                        if not m_tog and tog_child:
                            m_tog = re.search(r"show-(\d+)", " ".join(tog_child.get("class") or []))
                        if m_tog:
                            new_labels[int(m_tog.group(1))] = lbl_raw
                        else:
                            new_labels[idx] = lbl_raw
                            idx += 1
                if new_labels:
                    toggle_labels = new_labels
        elif node.name == "div":
            cls = node.get("class") or []
            cls_s = " ".join(cls)
            if "toggle-content" in cls:
                m_t = re.search(r"toggle-(\d+)\b", cls_s)
                f_lbl = toggle_labels.get(int(m_t.group(1)), "") if m_t else ""
                if f_lbl == "一般":
                    f_lbl = ""
                for tbl in node.find_all("table", class_="sortable"):
                    elements.append(("table", tbl, f_lbl))
            elif "_toggle" in cls:
                f_lbl = ""
                for k_vf, v_vf in varform_labels.items():
                    if k_vf in cls:
                        f_lbl = v_vf
                        break
                for tbl in node.find_all("table", class_="sortable"):
                    elements.append(("table", tbl, f_lbl))
            elif "tabber" in cls:
                for tab in node.select(".tabbertab"):
                    f_lbl = clean_text(tab.get("title") or "", convert_simp=True)
                    if f_lbl == "一般":
                        f_lbl = ""
                    for tbl in tab.find_all("table", class_="sortable"):
                        elements.append(("table", tbl, f_lbl))
            else:
                for tbl in node.find_all("table", class_="sortable"):
                    elements.append(("table", tbl, ""))

    # 统计是否存在多个子游戏 h4
    game_h4s = [
        _short_game_label(el.get_text(" ", strip=True))
        for kind, el, _fl in elements
        if kind == "h4"
    ]
    unique_games = list(dict.fromkeys(g for g in game_h4s if g))
    multi_game = len(unique_games) >= 2

    cur_h4 = ""
    cur_game = ""
    tbl_idx = 0
    seen_keys: dict[str, set[tuple[str, str, str]]] = {k: set() for k in buckets}

    for kind, el, form_label in elements:
        if kind == "h4":
            cur_h4 = clean_text(el.get_text(" ", strip=True), convert_simp=True)
            gl = _short_game_label(cur_h4)
            if gl:
                cur_game = gl
            tbl_idx = 0
            continue

        tbody = el.find("tbody", recursive=False) or el
        trs = tbody.find_all("tr", recursive=False)
        if len(trs) < 3:
            continue

        # 找真正的列标题行（包含 "招式" 且至少 5 个单元格）
        hdr_row_idx = -1
        hdr_texts: list[str] = []
        for ri in range(min(3, len(trs))):
            ths = trs[ri].find_all(["th", "td"], recursive=False)
            txts = [clean_text(t.get_text(" ", strip=True), convert_simp=True) for t in ths]
            if "招式" in txts and len(txts) >= 5:
                hdr_row_idx = ri
                hdr_texts = txts
                break
        if hdr_row_idx < 0:
            continue

        bucket_name = _classify_move_table(hdr_texts, cur_h4, tbl_idx)
        tbl_idx += 1
        is_za_style = ("发动时间" in " ".join(hdr_texts)) and ("命中" not in " ".join(hdr_texts))

        for tr in trs[hdr_row_idx + 1:]:
            tds = tr.find_all(["td", "th"], recursive=False)
            if len(tds) < 4:
                continue
            cell_txts = [clean_text(td.get_text(" ", strip=True), convert_simp=True) for td in tds]
            # 跳过空行或“此宝可梦没有可学会的...”提示行
            if len(cell_txts) < 4 or "此宝可梦没有" in "".join(cell_txts) or "点击表格头部" in "".join(cell_txts):
                continue

            # 用“第一个严格匹配 18 标准属性名的单元格”定位 type_idx，抗各种 colspan/版本列偏移
            type_idx = -1
            move_type = ""
            for ci in range(1, len(cell_txts) - 1):
                nt = normalize_type(cell_txts[ci])
                if nt and nt in STANDARD_TYPES_SET:
                    # 排除“招式名”本身偶发等于属性名（极罕见），检查其前一个 td 是否非空
                    type_idx = ci
                    move_type = nt
                    break
            if type_idx < 1:
                continue

            raw_name = cell_txts[type_idx - 1]
            # 清理 [详] 标记
            move_name = re.sub(r"\s*\[[详詳]\]\s*", "", raw_name).strip()
            # 保留遗传/版本尾注
            note_markers = []
            if "*" in move_name:
                note_markers.append("*")
            if "‡" in move_name:
                note_markers.append("‡")
            if "^" in move_name:
                note_markers.append("^")
            move_name = re.sub(r"\s*[*‡^]+\s*", " ", move_name).strip()
            # 若 move_name 末尾带游戏版本缩写（如 "撒娇 G S"），拆到 extra
            if not move_name or has_junk(move_name):
                continue

            # 招式前缀/编号/等级
            prefix_parts = [cell_txts[i] for i in range(0, type_idx - 1) if cell_txts[i]]
            # 针对教授招式提取可学习游戏列表
            extra_parts: list[str] = []
            level_val: str | None = None

            if bucket_name == "levelUp":
                if prefix_parts:
                    lvl_raw = " / ".join(dict.fromkeys(prefix_parts[:2]))
                    level_val = lvl_raw if lvl_raw else "—"
                else:
                    level_val = "—"
            elif bucket_name == "tm":
                if prefix_parts:
                    extra_parts.append(prefix_parts[-1])
            elif bucket_name == "tutor":
                if prefix_parts:
                    # 只取背景有颜色（可学习）的版本格或非空标签
                    active = []
                    for i in range(0, type_idx - 1):
                        t_val = cell_txts[i]
                        if not t_val:
                            continue
                        cls_s = " ".join(tds[i].get("class") or [])
                        style_s = (tds[i].get("style") or "").lower()
                        if "bgwhite" in cls_s or "#fff" in style_s or "white" in style_s:
                            continue
                        active.append(t_val)
                    if active:
                        extra_parts.append("/".join(dict.fromkeys(active)))

            category = cell_txts[type_idx + 1] if type_idx + 1 < len(cell_txts) else ""
            if category not in ("物理", "特殊", "变化", ""):
                category = ""
            power = cell_txts[type_idx + 2] if type_idx + 2 < len(cell_txts) else "—"
            if is_za_style:
                accuracy = "—"
                pp = "—"
                cooldown = cell_txts[type_idx + 3] if type_idx + 3 < len(cell_txts) else ""
                if cooldown and cooldown != "—":
                    extra_parts.append(f"发动{cooldown}s")
            else:
                accuracy = cell_txts[type_idx + 3] if type_idx + 3 < len(cell_txts) else "—"
                pp = cell_txts[type_idx + 4] if type_idx + 4 < len(cell_txts) else "—"

            if note_markers:
                extra_parts.append("".join(note_markers))
            if form_label:
                extra_parts.insert(0, form_label)
            if multi_game and cur_game:
                extra_parts.insert(0, cur_game)

            entry: dict[str, Any] = {
                "name": move_name,
                "type": move_type,
                "category": category or "—",
                "power": power or "—",
                "accuracy": accuracy or "—",
                "pp": pp or "—",
            }
            if level_val is not None:
                entry["level"] = level_val
            extra_str = " · ".join(p for p in extra_parts if p and not has_junk(p))
            if extra_str:
                entry["extra"] = extra_str

            dedup_key = (entry["name"], entry.get("level", ""), entry.get("extra", ""))
            if dedup_key not in seen_keys[bucket_name]:
                seen_keys[bucket_name].add(dedup_key)
                buckets[bucket_name].append(entry)

    return {
        "gen": gen,
        "genLabel": GEN_LABELS[gen - 1],
        **buckets,
    }


def extract_lore(content: Tag, zim: Archive, wiki_title: str) -> dict[str, Any]:
    anime: list[dict[str, str]] = []
    spin_off: list[dict[str, str]] = []
    names: list[dict[str, str]] = []
    origin: list[str] = []
    trivia: list[str] = []

    # 1. 动画中
    for h in content.find_all("h2"):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if ht == "动画中":
            cur_sub = "电视动画系列"
            sib = h.find_next_sibling()
            while sib and sib.name != "h2":
                if sib.name in ("h3", "h4"):
                    st = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                    if st and "图鉴信息" not in st:
                        cur_sub = st
                elif sib.name == "p":
                    txt = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                    if txt and not has_junk(txt) and len(txt) >= 10:
                        if len(anime) < 10:
                            anime.append({"title": cur_sub, "summary": txt[:420]})
                elif sib.name == "ul":
                    for li in sib.find_all("li", recursive=False):
                        txt = clean_text(li.get_text(" ", strip=True), convert_simp=True)
                        if txt and not has_junk(txt) and len(txt) >= 10:
                            if len(anime) < 10:
                                anime.append({"title": cur_sub, "summary": txt[:420]})
                elif sib.name == "dl":
                    for dd in sib.find_all("dd"):
                        txt = clean_text(dd.get_text(" ", strip=True), convert_simp=True)
                        txt = re.sub(r"^主页面[：:]\s*", "", txt).strip()
                        if txt and not has_junk(txt) and len(txt) >= 2:
                            if len(anime) < 10:
                                anime.append({"title": cur_sub, "summary": txt[:420]})
                sib = sib.find_next_sibling()
            break

    # 2. 旁支系列（优先读取 {wiki_title}（旁支系列） 子页）
    spin_title = f"{wiki_title}（旁支系列）"
    if zim.has_entry_by_title(spin_title):
        try:
            s_html = bytes(zim.get_entry_by_title(spin_title).get_item().content).decode("utf-8", "ignore")
            s_soup = BeautifulSoup(s_html, "lxml")
            sc = s_soup.select_one("#mw-content-text .mw-parser-output")
            if sc:
                for sh in sc.find_all("h2"):
                    st = clean_text(sh.get_text(" ", strip=True), convert_simp=True)
                    if not st or st in ("目录", "注释", "参考资料"):
                        continue
                    sib = sh.find_next_sibling()
                    pieces = []
                    while sib and sib.name != "h2" and len(" ".join(pieces)) < 360:
                        if sib.name in ("p", "li", "table"):
                            t = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                            if t and not has_junk(t):
                                pieces.append(t[:360])
                        sib = sib.find_next_sibling()
                    if pieces and len(spin_off) < 10:
                        spin_off.append({"title": st, "text": " ".join(pieces)[:380]})
        except Exception:
            pass
    if not spin_off:
        for h in content.find_all("h3"):
            if "旁支系列" in clean_text(h.get_text(" ", strip=True), convert_simp=True):
                sib = h.find_next_sibling()
                parts = []
                while sib and sib.name not in ("h2", "h3"):
                    t = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                    if t and not has_junk(t) and "主页面" not in t:
                        parts.append(t[:300])
                    sib = sib.find_next_sibling()
                if parts:
                    spin_off.append({"title": "旁支系列", "text": " ".join(parts)[:380]})
                break

    # 3. 名字（wiki-nametable）
    name_tbl = content.select_one("table.wiki-nametable")
    if name_tbl is not None:
        tbody = name_tbl.find("tbody", recursive=False) or name_tbl
        cur_lang = ""
        cur_sub = ""
        seen_names: set[tuple[str, str]] = set()
        for tr in tbody.find_all("tr", recursive=False):
            tr_txt = clean_text(tr.get_text(" ", strip=True), convert_simp=True)
            if not tr_txt or "显示更多" in tr_txt or "▼" in tr_txt or "▲" in tr_txt:
                continue
            if tr.find("th", recursive=False):
                continue
            # 只保留非隐藏 td（原始 html 用 class="hide" 冗余占位 rowspan/colspan）
            raw_tds = tr.find_all("td", recursive=False)
            visible_tds = [
                td for td in raw_tds
                if "hide" not in (td.get("class") or [])
            ]
            if len(visible_tds) < 2:
                continue

            first_cs = str(visible_tds[0].get("colspan") or "")
            lang_label = ""
            name_val = ""
            meaning = ""
            if first_cs == "2" and len(visible_tds) >= 2:
                cur_lang = clean_text(visible_tds[0].get_text(" ", strip=True), convert_simp=True).replace("义大利文", "意大利文")
                cur_sub = ""
                lang_label = cur_lang
                name_val = clean_text(visible_tds[1].get_text(" ", strip=True), convert_simp=False)
                meaning = clean_text(visible_tds[2].get_text(" ", strip=True), convert_simp=True) if len(visible_tds) >= 3 else ""
            elif len(visible_tds) >= 4:
                cur_lang = clean_text(visible_tds[0].get_text(" ", strip=True), convert_simp=True)
                cur_sub = clean_text(visible_tds[1].get_text(" ", strip=True), convert_simp=True)
                lang_label = f"{cur_lang}（{cur_sub}）" if cur_sub else cur_lang
                name_val = clean_text(visible_tds[2].get_text(" ", strip=True), convert_simp=False)
                meaning = clean_text(visible_tds[-1].get_text(" ", strip=True), convert_simp=True)
            elif len(visible_tds) == 3:
                if cur_lang and not first_cs:
                    cur_sub = clean_text(visible_tds[0].get_text(" ", strip=True), convert_simp=True)
                    lang_label = f"{cur_lang}（{cur_sub}）" if cur_sub else cur_lang
                    name_val = clean_text(visible_tds[1].get_text(" ", strip=True), convert_simp=False)
                    meaning = clean_text(visible_tds[2].get_text(" ", strip=True), convert_simp=True)
                else:
                    cur_lang = clean_text(visible_tds[0].get_text(" ", strip=True), convert_simp=True)
                    cur_sub = ""
                    lang_label = cur_lang
                    name_val = clean_text(visible_tds[1].get_text(" ", strip=True), convert_simp=False)
                    meaning = clean_text(visible_tds[2].get_text(" ", strip=True), convert_simp=True)
            else:
                # len == 2：沿用 cur_lang / cur_sub（如同一地区的多个旧译）
                lang_label = f"{cur_lang}（{cur_sub}）" if cur_sub else cur_lang
                name_val = clean_text(visible_tds[0].get_text(" ", strip=True), convert_simp=False)
                meaning = clean_text(visible_tds[1].get_text(" ", strip=True), convert_simp=True)

            if not lang_label or not name_val or has_junk(lang_label) or has_junk(name_val):
                continue
            if lang_label.startswith("中文"):
                parts = name_val.split()
                if len(parts) == 2 and to_simp(parts[0]) == to_simp(parts[1]):
                    name_val = parts[1]
            # 过滤纯重复和异常等于语言名的项
            if to_simp(name_val) == to_simp(lang_label) or "显示更多" in name_val or "顯示更多" in name_val:
                continue
            sig = (lang_label, name_val)
            if sig in seen_names:
                continue
            seen_names.add(sig)
            if len(names) < 25:
                names.append({
                    "language": lang_label,
                    "name": name_val,
                    "meaning": meaning if not has_junk(meaning) else "",
                })

    # 4. 原型剖析
    for h in content.find_all("h2"):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if "原型剖析" in ht or "原型" == ht:
            sib = h.find_next_sibling()
            while sib and sib.name != "h2":
                if sib.name == "ul":
                    for li in sib.find_all("li", recursive=False):
                        t = clean_text(li.get_text(" ", strip=True), convert_simp=True)
                        if t and not has_junk(t):
                            origin.append(t)
                elif sib.name == "p":
                    t = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                    if t and not has_junk(t):
                        origin.append(t)
                sib = sib.find_next_sibling()
            break

    # 5. 细节冷知识
    for h in content.find_all("h2"):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if ht == "细节" or "细节" in ht:
            sib = h.find_next_sibling()
            while sib and sib.name != "h2":
                if sib.name == "ul":
                    for li in sib.find_all("li", recursive=False):
                        t = clean_text(li.get_text(" ", strip=True), convert_simp=True)
                        if t and not has_junk(t):
                            trivia.append(t)
                elif sib.name == "p":
                    t = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                    if t and not has_junk(t):
                        trivia.append(t)
                sib = sib.find_next_sibling()
            break

    return {
        "anime": anime,
        "spinOff": spin_off,
        "names": names,
        "origin": origin[:15],
        "trivia": trivia[:20],
    }


def _extract_source_links(title: str, raw_html: bytes) -> tuple[str, str]:
    wiki_url = "https://wiki.52poke.com/wiki/" + quote(title.replace(" ", "_"), safe="/:")
    m = re.search(rb'wgCurRevisionId":(\d+)', raw_html)
    rev_id = int(m.group(1)) if m else 0
    permalink = f"https://wiki.52poke.com/index.php?oldid={rev_id}" if rev_id else wiki_url
    return wiki_url, permalink


# ---------------------------------------------------------------------------
# 多形态映射引擎（四层匹配：英文官图后缀 → 中文语义 → 单候选唯一匹配 → 特例字典）
# ---------------------------------------------------------------------------
def make_kebab_slug(name_en: str) -> str:
    s = name_en.strip().lower()
    s = s.replace("♀", "-f").replace("♂", "-m")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    s = s.replace("'", "").replace("’", "").replace(".", "").replace(":", "")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def load_pokeapi_forms_catalog() -> dict[str, list[dict[str, Any]]]:
    """按基础物种 kebab slug 分组 PokeAPI 多形态（id > 1025）。"""
    if not POKEAPI_FORMS_CATALOG_PATH.exists():
        print(f"[extract] 警告: 找不到 {POKEAPI_FORMS_CATALOG_PATH}，多形态 mediaId 将为空")
        return {}
    raw = json.loads(POKEAPI_FORMS_CATALOG_PATH.read_text(encoding="utf-8"))
    by_slug: dict[str, list[dict[str, Any]]] = {}
    for row in raw:
        by_slug.setdefault(row["name"], []).append(row)
    # 供外部按 base_slug 前缀查找
    return {"__all__": raw}  # type: ignore[return-value]


def _get_pokeapi_candidates(base_en: str, catalog_all: list[dict[str, Any]]) -> list[dict[str, Any]]:
    base = make_kebab_slug(base_en)
    if not base:
        return []
    prefix = base + "-"
    cands = [row for row in catalog_all if row["name"].startswith(prefix)]
    if not cands:
        # 兼容部分无连字符或特殊命名物种
        alt_map = {
            "nidoran-f": "nidoran-f-",
            "nidoran-m": "nidoran-m-",
            "mr-mime": "mr-mime-",
            "mime-jr": "mime-jr-",
            "type-null": "type-null-",
            "tapu-koko": "tapu-koko-",
            "flabebe": "flabebe-",
        }
        alt = alt_map.get(base)
        if alt:
            cands = [row for row in catalog_all if row["name"].startswith(alt)]
    return cands


# 常见英文官图后缀/中文关键词归一化
_IMG_SUFFIX_NORMALIZE = [
    ("gigantamax", "gmax"),
    ("alolan", "alola"),
    ("galarian", "galar"),
    ("hisuian", "hisui"),
    ("paldean", "paldea"),
    ("ice_rider", "ice"),
    ("shadow_rider", "shadow"),
    ("single_strike", "single-strike"),
    ("rapid_strike", "rapid-strike"),
    ("wellspring_mask", "wellspring-mask"),
    ("hearthflame_mask", "hearthflame-mask"),
    ("cornerstone_mask", "cornerstone-mask"),
    ("combat_breed", "paldea-combat-breed"),
    ("blaze_breed", "paldea-blaze-breed"),
    ("aqua_breed", "paldea-aqua-breed"),
    ("zen_mode", "zen"),
    ("standard_mode", "standard"),
    ("white_kyurem", "white"),
    ("black_kyurem", "black"),
    ("dusk_mane", "dusk"),
    ("dawn_wings", "dawn"),
    ("noice_face", "noice"),
    ("hangry_mode", "hangry"),
    ("full_belly", "full-belly"),
    ("low_key", "low-key"),
    ("amped", "amped"),
    ("pop_star", "pop-star"),
    ("rock_star", "rock-star"),
    ("phd", "phd"),
    ("libre", "libre"),
    ("belle", "belle"),
    ("cosplay", "cosplay"),
    ("origin", "origin"),
    ("altered", "altered"),
    ("therian", "therian"),
    ("incarnate", "incarnate"),
    ("resolute", "resolute"),
    ("pirouette", "pirouette"),
    ("unbound", "unbound"),
    ("complete", "complete"),
    ("ten_percent", "10"),
    ("10percent", "10"),
    ("10%", "10"),
    ("school", "school"),
    ("blade", "blade"),
    ("busted", "busted"),
    ("gulping", "gulping"),
    ("gorging", "gorging"),
    ("crowned", "crowned"),
    ("eternamax", "eternamax"),
    ("bloodmoon", "bloodmoon"),
    ("roaming", "roaming"),
    ("hero", "hero"),
    ("family_of_three", "family-of-three"),
    ("family_of_four", "family-of-four"),
    ("three_segment", "three-segment"),
    ("two_segment", "two-segment"),
    ("blue_plumage", "blue-plumage"),
    ("yellow_plumage", "yellow-plumage"),
    ("white_plumage", "white-plumage"),
    ("green_plumage", "green-plumage"),
    ("curly", "curly"),
    ("droopy", "droopy"),
    ("stretchy", "stretchy"),
]

# 特例字典兜底：(pokemon_id, 清洗后中文形态名子串) -> pokeapi_slug
_SPECIAL_FORM_SLUG_MAP: dict[tuple[int, str], str] = {
    (25, "搭档皮卡丘"): "pikachu-starter",
    (25, "超极巨化皮卡丘"): "pikachu-gmax",
    (133, "搭档伊布"): "eevee-starter",
    (133, "超极巨化伊布"): "eevee-gmax",
    (555, "达摩模式"): "darmanitan-zen",
    (555, "伽勒尔达摩狒狒"): "darmanitan-galar-standard",
    (555, "伽勒尔达摩模式"): "darmanitan-galar-zen",
    (658, "牵绊变身甲贺忍蛙"): "greninja-battle-bond",
    (658, "小智版甲贺忍蛙"): "greninja-ash",
    (658, "超级甲贺忍蛙"): "greninja-mega",
    (351, "太阳"): "castform-sunny",
    (351, "雨水"): "castform-rainy",
    (351, "雪云"): "castform-snowy",
    (718, "10%"): "zygarde-10",
    (718, "完全体"): "zygarde-complete",
    (745, "黑夜"): "lycanroc-midnight",
    (745, "黄昏"): "lycanroc-dusk",
    (800, "黄昏之翼"): "necrozma-dawn",
    (800, "黄昏之鬃"): "necrozma-dusk",
    (800, "拂晓之翼"): "necrozma-dawn",
    (800, "究极"): "necrozma-ultra",
    (888, "剑之王"): "zacian-crowned",
    (889, "盾之王"): "zamazenta-crowned",
    (890, "无极巨化"): "eternatus-eternamax",
    (892, "连击流"): "urshifu-rapid-strike",
    (892, "超极巨化武道熊师 一击流"): "urshifu-single-strike-gmax",
    (892, "超极巨化武道熊师 连击流"): "urshifu-rapid-strike-gmax",
    (898, "骑白马"): "calyrex-ice",
    (898, "骑黑马"): "calyrex-shadow",
    (901, "赫月"): "ursaluna-bloodmoon",
    (902, "雌性"): "basculegion-female",
    (916, "雌性"): "oinkologne-female",
    (925, "三只家庭"): "maushold-family-of-three",
    (925, "四只家庭"): "maushold-family-of-four",
    (931, "蓝羽毛"): "squawkabilly-blue-plumage",
    (931, "黄羽毛"): "squawkabilly-yellow-plumage",
    (931, "白羽毛"): "squawkabilly-white-plumage",
    (964, "全能形态"): "palafin-hero",
    (978, "下垂姿势"): "tatsugiri-droopy",
    (978, "平挺姿势"): "tatsugiri-stretchy",
    (978, "超级米立龙（上弓姿势）"): "tatsugiri-curly-mega",
    (978, "超级米立龙（下垂姿势）"): "tatsugiri-droopy-mega",
    (978, "超级米立龙（平挺姿势）"): "tatsugiri-stretchy-mega",
    (982, "三节形态"): "dudunsparce-three-segment",
    (999, "徒步形态"): "gimmighoul-roaming",
    (1017, "水井面具"): "ogerpon-wellspring-mask",
    (1017, "火灶面具"): "ogerpon-hearthflame-mask",
    (1017, "础石面具"): "ogerpon-cornerstone-mask",
    (1024, "太晶形态"): "terapagos-terastal",
    (1024, "星晶形态"): "terapagos-stellar",
    (128, "斗战种"): "tauros-paldea-combat-breed",
    (128, "火炽种"): "tauros-paldea-blaze-breed",
    (128, "水澜种"): "tauros-paldea-aqua-breed",
    (413, "砂土"): "wormadam-sandy",
    (413, "垃圾"): "wormadam-trash",
    (479, "加热"): "rotom-heat",
    (479, "清洗"): "rotom-wash",
    (479, "结冰"): "rotom-frost",
    (479, "旋转"): "rotom-fan",
    (479, "切割"): "rotom-mow",
    (678, "雌性"): "meowstic-female",
    (678, "超级超能妙喵（雄性）"): "meowstic-male-mega",
    (678, "超级超能妙喵（雌性）"): "meowstic-female-mega",
    (678, "超级超能妙喵"): "meowstic-male-mega",
    (801, "500年前"): "magearna-original",
    (801, "超级玛机雅娜（500年前）"): "magearna-original-mega",
    (801, "超级玛机雅娜"): "magearna-mega",
    (849, "低调"): "toxtricity-low-key",
    (849, "超极巨化"): "toxtricity-amped-gmax",
    (876, "雌性"): "indeedee-female",
    (710, "小尺寸"): "pumpkaboo-small",
    (710, "大尺寸"): "pumpkaboo-large",
    (710, "特大尺寸"): "pumpkaboo-super",
    (710, "小颗种"): "pumpkaboo-small",
    (710, "大颗种"): "pumpkaboo-large",
    (710, "巨颗种"): "pumpkaboo-super",
    (711, "小尺寸"): "gourgeist-small",
    (711, "大尺寸"): "gourgeist-large",
    (711, "特大尺寸"): "gourgeist-super",
    (711, "小颗种"): "gourgeist-small",
    (711, "大颗种"): "gourgeist-large",
    (711, "巨颗种"): "gourgeist-super",
    (774, "核心"): "minior-red",
    (774, "流星"): "minior-red-meteor",
    (778, "现形"): "mimikyu-busted",
    (746, "鱼群"): "wishiwashi-school",
    (681, "刀剑"): "aegislash-blade",
    (550, "蓝条纹"): "basculin-blue-striped",
    (550, "白条纹"): "basculin-white-striped",
    (875, "解冻"): "eiscue-noice",
    (877, "空腹"): "morpeko-hangry",
    (845, "一口吞"): "cramorant-gulping",
    (845, "大口吞"): "cramorant-gorging",
}

_ZH_SEMANTIC_TOKENS: list[tuple[str, str]] = [
    ("超级", "mega"),
    ("超极巨化", "gmax"),
    ("原始", "primal"),
    ("阿罗拉", "alola"),
    ("伽勒尔", "galar"),
    ("洗翠", "hisui"),
    ("帕底亚", "paldea"),
    ("攻击", "attack"),
    ("防御", "defense"),
    ("速度", "speed"),
    ("起源", "origin"),
    ("天空", "sky"),
    ("砂土", "sandy"),
    ("垃圾", "trash"),
    ("加热", "heat"),
    ("清洗", "wash"),
    ("结冰", "frost"),
    ("旋转", "fan"),
    ("切割", "mow"),
    ("水井", "wellspring"),
    ("火灶", "hearthflame"),
    ("础石", "cornerstone"),
    ("太晶", "terastal"),
    ("星晶", "stellar"),
    ("白马", "ice"),
    ("黑马", "shadow"),
    ("连击流", "rapid-strike"),
    ("一击流", "single-strike"),
    ("焰白", "white"),
    ("暗黑", "black"),
    ("舞步", "pirouette"),
    ("灵兽", "therian"),
    ("觉醒", "resolute"),
    ("解封", "unbound"),
    ("完全体", "complete"),
    ("黄昏之翼", "dawn"),
    ("黄昏", "dusk"),
    ("拂晓", "dawn"),
    ("黑夜", "midnight"),
    ("究极", "ultra"),
    ("剑之王", "crowned"),
    ("盾之王", "crowned"),
    ("无极巨化", "eternamax"),
    ("达摩", "zen"),
    ("赫月", "bloodmoon"),
    ("雌性", "female"),
    ("雄性", "male"),
    ("斗战种", "combat"),
    ("火炽种", "blaze"),
    ("水澜种", "aqua"),
    ("上弓", "curly"),
    ("下垂", "droopy"),
    ("平挺", "stretchy"),
    ("蓝羽毛", "blue-plumage"),
    ("黄羽毛", "yellow-plumage"),
    ("白羽毛", "white-plumage"),
    ("绿羽毛", "green-plumage"),
    ("二节", "two-segment"),
    ("三节", "three-segment"),
    ("三只家庭", "family-of-three"),
    ("四只家庭", "family-of-four"),
    ("徒步", "roaming"),
    ("全能", "hero"),
    ("低调", "low-key"),
    ("高调", "amped"),
    ("小智", "ash"),
    ("搭档", "starter"),
    ("鱼群", "school"),
    ("刀剑", "blade"),
    ("现形", "busted"),
    ("空腹", "hangry"),
    ("解冻", "noice"),
    ("一口吞", "gulping"),
    ("大口吞", "gorging"),
    ("小尺寸", "small"),
    ("大尺寸", "large"),
    ("特大尺寸", "super"),
    ("500年前", "original"),
    ("X", "x"),
    ("Y", "y"),
]


def _extract_img_suffix_tokens(img_filename: str, base_en: str) -> str:
    if not img_filename:
        return ""
    s = re.sub(r"\.[a-zA-Z0-9]+$", "", img_filename)
    s = re.sub(r"^\d{3,4}", "", s)
    s = s.replace("_Dream", "").replace("-Dream", "").replace("_artwork", "").replace("_HOME", "")
    # 去掉基础英文名开头
    base_clean = re.sub(r"[^a-zA-Z0-9]", "", base_en).lower()
    s_low = s.lower()
    for src, dst in _IMG_SUFFIX_NORMALIZE:
        s_low = s_low.replace(src, dst)
    # 切出物种名之后的后缀
    m = re.match(r"^[a-z0-9']+[-_](.+)$", s_low)
    if m:
        suf = m.group(1)
    else:
        # 例如 "892Urshifu-Single_StrikeGigantamax"
        stripped = re.sub(r"[^a-z0-9]", "", s_low)
        if base_clean and stripped.startswith(base_clean) and len(stripped) > len(base_clean):
            suf = stripped[len(base_clean):]
        else:
            suf = ""
    suf = suf.replace("_form", "").replace("-form", "").replace("_rider", "").replace("-rider", "")
    suf = re.sub(r"[-_]+", "-", suf).strip("-")
    # 把 "single-strikegmax" 这类拼接拆分
    suf = suf.replace("strikegmax", "strike-gmax").replace("megax", "mega-x").replace("megay", "mega-y")
    return suf


def _normalize_slug_cmp(s: str) -> str:
    s = s.lower().replace("_", "-").replace(" ", "-")
    s = re.sub(r"-(form|mode|cloak|rider|breed|plumage)$", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


def _infer_form_kind(name_zh: str, pokeapi_slug: str | None, is_default: bool) -> str:
    if is_default:
        return "default"
    sl = (pokeapi_slug or "").lower()
    if any(k in name_zh for k in ("阿罗拉", "伽勒尔", "洗翠", "帕底亚")) or any(
        t in sl for t in ("-alola", "-galar", "-hisui", "-paldea")
    ):
        return "regional"
    if "超级" in name_zh or "-mega" in sl:
        return "mega"
    if "超极巨化" in name_zh or "-gmax" in sl:
        return "gmax"
    if "原始" in name_zh or "-primal" in sl:
        return "primal"
    return "form"


def _match_form_to_pokeapi(
    pid: int,
    base_en: str,
    form_name_zh: str,
    img_filename: str,
    candidates: list[dict[str, Any]],
    used_ids: set[int],
) -> dict[str, Any] | None:
    if not candidates:
        return None
    base_kebab = make_kebab_slug(base_en)
    avail = [c for c in candidates if c["id"] not in used_ids]
    if not avail:
        return None

    # 层 4（优先检查精确特例字典以避免歧义，例如 1017/1024/892/678/801/978 等）
    for (sp_pid, sp_kw), sp_slug in _SPECIAL_FORM_SLUG_MAP.items():
        if sp_pid == pid and sp_kw in form_name_zh:
            for c in avail:
                if c["name"] == sp_slug:
                    return c

    # 层 1：52poke 英文官图后缀归一化匹配
    suf = _extract_img_suffix_tokens(img_filename, base_en)
    if suf:
        suf_cmp = _normalize_slug_cmp(suf)
        suf_tokens = set(t for t in suf.split("-") if t)
        # 精确/归一化相等
        for c in avail:
            csuf = c["name"][len(base_kebab) + 1:] if c["name"].startswith(base_kebab + "-") else c["name"]
            if _normalize_slug_cmp(csuf) == suf_cmp:
                return c
        # token 集合完全相等（无视顺序）
        for c in avail:
            csuf = c["name"][len(base_kebab) + 1:] if c["name"].startswith(base_kebab + "-") else c["name"]
            ctoks = set(t for t in csuf.split("-") if t and t not in ("form", "mode", "cloak", "rider"))
            if suf_tokens and suf_tokens == ctoks:
                return c
        # 前缀/包含匹配（优先长度最接近的）
        partial = []
        for c in avail:
            csuf = c["name"][len(base_kebab) + 1:] if c["name"].startswith(base_kebab + "-") else c["name"]
            if suf_cmp and (suf_cmp in _normalize_slug_cmp(csuf) or _normalize_slug_cmp(csuf) in suf_cmp):
                partial.append((abs(len(csuf) - len(suf)), c))
        if len(partial) == 1:
            return partial[0][1]

    # 层 2：中文形态名语义匹配
    want_tokens: set[str] = set()
    for zh_kw, en_tok in _ZH_SEMANTIC_TOKENS:
        if zh_kw in form_name_zh:
            # 防止 “超级” 误加或 “X/Y” 独立匹配
            if en_tok in ("x", "y") and "mega" not in want_tokens:
                continue
            want_tokens.add(en_tok)
    if want_tokens:
        scored = []
        for c in avail:
            csuf = c["name"][len(base_kebab) + 1:] if c["name"].startswith(base_kebab + "-") else c["name"]
            ctoks = set(csuf.split("-"))
            inter = want_tokens & ctoks
            if inter:
                # 严格要求 mega-x / mega-y 区分
                if ("x" in want_tokens) != ("x" in ctoks) and ("mega" in want_tokens and "mega" in ctoks):
                    continue
                if ("y" in want_tokens) != ("y" in ctoks) and ("mega" in want_tokens and "mega" in ctoks):
                    continue
                if ("gmax" in want_tokens) != ("gmax" in ctoks):
                    continue
                score = len(inter) * 10 - len(ctoks - want_tokens)
                scored.append((score, c))
        if scored:
            scored.sort(key=lambda x: x[0], reverse=True)
            if len(scored) == 1 or scored[0][0] > scored[1][0]:
                return scored[0][1]

    # 层 3：单候选唯一匹配（排除已知纯合集/装饰形态）
    if len(avail) == 1 and not any(k in form_name_zh for k in ("换装", "帽子", "搭档", "外观")):
        return avail[0]

    return None


def _match_best_index(form_name: str, is_default: bool, sets: list[dict[str, Any]], base_name: str = "") -> int:
    if not sets:
        return 0
    if is_default or len(sets) == 1:
        return 0
    fn = clean_text(form_name, convert_simp=True)
    # 精确匹配或去掉物种名后匹配
    short_fn = fn.replace(base_name, "").strip()
    for i, s in enumerate(sets):
        lbl = clean_text(s.get("label", ""), convert_simp=True)
        if not lbl:
            continue
        if lbl == fn or (short_fn and lbl == short_fn):
            return i
    # 关键词打分
    keywords = ["超级", "超极巨", "洗翠", "阿罗拉", "伽勒尔", "帕底亚", "X", "Y", "攻击", "防御", "速度",
                "加热", "清洗", "结冰", "旋转", "切割", "水井", "火灶", "础石", "太晶", "星晶",
                "白马", "黑马", "起源", "天空", "灵兽", "达摩", "焰白", "暗黑", "完全体", "10%",
                "赫月", "黄昏", "拂晓", "究极", "剑之王", "盾之王", "无极巨化", "全能", "一击", "连击"]
    best_idx = 0
    best_score = 0
    for i, s in enumerate(sets):
        lbl = clean_text(s.get("label", ""), convert_simp=True)
        score = 0
        for kw in keywords:
            if kw in fn and kw in lbl:
                score += 10
        if ("X" in fn and "Y" in lbl) or ("Y" in fn and "X" in lbl):
            score -= 20
        if score > best_score:
            best_score = score
            best_idx = i
    return best_idx


def _find_form_infobox_table(tr: Tag) -> Tag | None:
    """从 tr._toggle.formN 中选出外层完整信息框表格（兼容皮卡丘换装等内嵌子切换）。"""
    # 优先找直接或较浅的 table.roundy.a-r.at-c
    candidates = tr.find_all("table", class_=lambda cls: cls and "roundy" in cls and "at-c" in cls)
    for tbl in candidates:
        t_txt = clean_text(tbl.get_text(" ", strip=True), convert_simp=True)
        if ("身高" in t_txt and "体重" in t_txt) or ("属性" in t_txt and "分类" in t_txt and "特性" in t_txt):
            return tbl
    return tr.find("table")


def extract_all_forms(
    content: Tag,
    base_item: dict[str, Any],
    default_infobox: dict[str, Any],
    pokeapi_catalog_all: list[dict[str, Any]],
    base_stats_sets: list[dict[str, Any]],
    type_eff_sets: list[dict[str, Any]],
    evo_forms: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    pid = base_item["id"]
    name_zh = base_item["nameZh"]
    name_en = base_item["nameEn"]
    base_kebab = make_kebab_slug(name_en)

    # 扫描首个 h2 之前的全部 _toggler_show-formN 与 tr._toggle.formN
    tabs: dict[int, str] = {}
    form_trs: dict[int, Tag] = {}
    for ch in content.find_all(recursive=False):
        if ch.name == "h2":
            break
        for el in ch.select('[class*="_toggler_show-form"]'):
            cls = el.get("class") or []
            if "hide" in cls:
                continue
            txt = clean_text(el.get_text(" ", strip=True), convert_simp=True)
            if not txt:
                continue
            m = re.search(r"_toggler_show-form(\d+)", " ".join(cls))
            if m:
                fnum = int(m.group(1))
                if fnum not in tabs:
                    tabs[fnum] = txt
        for tr in ch.select("tr._toggle"):
            cls = tr.get("class") or []
            for cl in cls:
                m = re.fullmatch(r"form(\d+)", cl)
                if m:
                    fnum = int(m.group(1))
                    if fnum not in form_trs:
                        form_trs[fnum] = tr

    # 描述索引（来自进化章节里的形态变化）
    evo_desc_map: dict[str, str] = {}
    for ef in evo_forms:
        en_lbl = clean_text(ef.get("name", ""), convert_simp=True)
        if en_lbl and ef.get("description"):
            evo_desc_map[en_lbl] = ef["description"]

    if len(tabs) <= 1:
        return [{
            "key": "default",
            "name": tabs.get(1) or name_zh,
            "kind": "default",
            "mediaId": pid,
            "hasDistinctMedia": True,
            "types": default_infobox.get("types") or list(base_item["types"]),
            "category": default_infobox["category"],
            "abilitiesDetail": default_infobox["abilitiesDetail"],
            "height": default_infobox["height"],
            "weight": default_infobox["weight"],
            "bodyShape": default_infobox["bodyShape"],
            "color": default_infobox["color"],
            "catchRate": default_infobox["catchRate"],
            "genderRatio": default_infobox["genderRatio"],
            "eggGroups": default_infobox["eggGroups"],
            "hatchCycles": default_infobox["hatchCycles"],
            "expAt100": default_infobox["expAt100"],
            "evYield": default_infobox["evYield"],
            "baseStatsIndex": 0,
            "typeEffIndex": 0,
        }]

    candidates = _get_pokeapi_candidates(name_en, pokeapi_catalog_all)
    used_ids: set[int] = set()
    used_keys: set[str] = set()
    forms: list[dict[str, Any]] = []

    for idx, fnum in enumerate(sorted(tabs.keys())):
        form_name = tabs[fnum]
        is_default = idx == 0
        tr = form_trs.get(fnum)
        if tr is not None:
            tbl = _find_form_infobox_table(tr)
            f_info = parse_infobox_table(tbl, base_item["types"], pid=pid) if tbl is not None else default_infobox
        else:
            f_info = default_infobox

        # 补齐空缺字段（某些形态仅覆写属性/身高/特性，其余同默认）
        for field in ("category", "height", "weight", "bodyShape", "color", "catchRate", "genderRatio", "hatchCycles", "expAt100", "evYield"):
            if not f_info.get(field):
                f_info[field] = default_infobox.get(field, "")
        if not f_info.get("eggGroups"):
            f_info["eggGroups"] = default_infobox.get("eggGroups", [])
        if not f_info.get("abilitiesDetail"):
            f_info["abilitiesDetail"] = default_infobox.get("abilitiesDetail", [])

        pokeapi_slug: str | None = None
        media_id = pid
        has_distinct_media = True

        if not is_default:
            matched = _match_form_to_pokeapi(
                pid=pid,
                base_en=name_en,
                form_name_zh=form_name,
                img_filename=f_info.get("imgFilename", ""),
                candidates=candidates,
                used_ids=used_ids,
            )
            if matched is not None:
                media_id = matched["id"]
                pokeapi_slug = matched["name"]
                used_ids.add(media_id)
                has_distinct_media = True
            else:
                has_distinct_media = False

        kind = _infer_form_kind(form_name, pokeapi_slug, is_default)
        if is_default:
            form_key = "default"
        elif pokeapi_slug and pokeapi_slug.startswith(base_kebab + "-"):
            form_key = pokeapi_slug[len(base_kebab) + 1:]
        else:
            form_key = f"form{fnum}"
        if form_key in used_keys:
            form_key = f"{form_key}-{fnum}"
        used_keys.add(form_key)

        desc = evo_desc_map.get(form_name)
        if not desc:
            for k_d, v_d in evo_desc_map.items():
                if k_d in form_name or form_name in k_d:
                    desc = v_d
                    break

        entry: dict[str, Any] = {
            "key": form_key,
            "name": form_name,
            "kind": kind,
            "mediaId": media_id,
            "hasDistinctMedia": has_distinct_media,
            "types": f_info.get("types") or list(base_item["types"]),
            "category": f_info["category"],
            "abilitiesDetail": f_info["abilitiesDetail"],
            "height": f_info["height"],
            "weight": f_info["weight"],
            "bodyShape": f_info["bodyShape"],
            "color": f_info["color"],
            "catchRate": f_info["catchRate"],
            "genderRatio": f_info["genderRatio"],
            "eggGroups": f_info["eggGroups"],
            "hatchCycles": f_info["hatchCycles"],
            "expAt100": f_info["expAt100"],
            "evYield": f_info["evYield"],
            "baseStatsIndex": _match_best_index(form_name, is_default, base_stats_sets, name_zh),
            "typeEffIndex": _match_best_index(form_name, is_default, type_eff_sets, name_zh),
        }
        if pokeapi_slug:
            entry["pokeapiSlug"] = pokeapi_slug
        if desc:
            entry["description"] = desc
        forms.append(entry)

    return forms


# ---------------------------------------------------------------------------
# 全量特性百科抽取（特性列表 318 项 + 独立词条详述 + holders 反向聚合）
# ---------------------------------------------------------------------------
_ABILITY_TABLE_GENS = [3, 4, 5, 6, 7, 8, 9, 9]


def _extract_ability_page_details(zim: Archive, wiki_title: str, name_zh: str) -> dict[str, Any]:
    candidates = [wiki_title, f"{name_zh}（特性）", name_zh]
    raw_bytes = None
    actual_title = wiki_title
    for ct in candidates:
        if ct and zim.has_entry_by_title(ct):
            raw_bytes = bytes(zim.get_entry_by_title(ct).get_item().content)
            actual_title = ct
            break

    if raw_bytes is None:
        return {
            "battleEffects": [],
            "overworldEffects": [],
            "affectedMoves": [],
            "changes": [],
            "wikiUrl": "",
            "permalink": "",
        }

    wiki_url, permalink = _extract_source_links(actual_title, raw_bytes)
    soup = BeautifulSoup(raw_bytes.decode("utf-8", "ignore"), "lxml")
    c = soup.select_one("#mw-content-text .mw-parser-output") or soup.select_one(".mw-parser-output")
    if c is None:
        return {
            "battleEffects": [],
            "overworldEffects": [],
            "affectedMoves": [],
            "changes": [],
            "wikiUrl": wiki_url,
            "permalink": permalink,
        }

    battle_effects: list[str] = []
    overworld_effects: list[str] = []
    affected_moves: list[str] = []
    changes: list[dict[str, str]] = []

    def _collect_text_blocks(el: Tag, target: list[str]) -> None:
        if el.name == "p":
            txt = clean_text(el.get_text(" ", strip=True), convert_simp=True)
            if txt and not has_junk(txt):
                target.append(txt)
        elif el.name == "ul":
            for li in el.find_all("li", recursive=False):
                txt = clean_text(li.get_text(" ", strip=True), convert_simp=True)
                if txt and not has_junk(txt):
                    target.append(txt)

    # 1. 特性效果（对战中 / 对战外）
    for h in c.find_all("h2"):
        ht = clean_text(h.get_text(" ", strip=True), convert_simp=True)
        if "特性效果" in ht:
            mode = "battle"
            sib = h.find_next_sibling()
            while sib and sib.name != "h2":
                if sib.name == "h3":
                    st = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                    if "对战外" in st:
                        mode = "overworld"
                    elif "对战中" in st:
                        mode = "battle"
                    else:
                        mode = "ignore"
                elif mode == "battle":
                    _collect_text_blocks(sib, battle_effects)
                elif mode == "overworld":
                    _collect_text_blocks(sib, overworld_effects)
                sib = sib.find_next_sibling()
        elif "可以作用的招式" in ht or "受该特性影响" in ht:
            sib = h.find_next_sibling()
            seen_mv: set[str] = set()
            while sib and sib.name != "h2":
                if sib.name == "table":
                    for tr in sib.find_all("tr")[1:]:
                        tds = tr.find_all(["td", "th"], recursive=False)
                        if not tds:
                            continue
                        mv_name = clean_text(tds[0].get_text(" ", strip=True), convert_simp=True)
                        mv_name = re.sub(r"\s*\[[详詳]\]\s*", "", mv_name).strip()
                        if not mv_name or mv_name in ("招式", "—") or has_junk(mv_name):
                            continue
                        if mv_name not in seen_mv:
                            seen_mv.add(mv_name)
                            affected_moves.append(mv_name)
                sib = sib.find_next_sibling()
        elif "特性变更" in ht:
            cur_ver = ""
            sib = h.find_next_sibling()
            while sib and sib.name != "h2":
                if sib.name == "h3":
                    cur_ver = clean_text(sib.get_text(" ", strip=True), convert_simp=True)
                elif sib.name in ("p", "ul"):
                    items: list[str] = []
                    _collect_text_blocks(sib, items)
                    for it in items:
                        if it:
                            changes.append({"version": cur_ver or "历史变更", "text": it})
                sib = sib.find_next_sibling()

    return {
        "battleEffects": battle_effects[:16],
        "overworldEffects": overworld_effects[:10],
        "affectedMoves": affected_moves[:60],
        "changes": changes[:20],
        "wikiUrl": wiki_url,
        "permalink": permalink,
    }


def extract_all_abilities(zim: Archive, all_details: list[dict[str, Any]]) -> list[dict[str, Any]]:
    html = bytes(zim.get_entry_by_title(ABILITY_LIST_PAGE_TITLE).get_item().content).decode("utf-8", "ignore")
    soup = BeautifulSoup(html, "lxml")
    tables = soup.select("table.eplist")
    raw_abilities: list[dict[str, Any]] = []
    ab_by_name: dict[str, list[dict[str, Any]]] = {}

    for ti, tbl in enumerate(tables):
        gen = _ABILITY_TABLE_GENS[ti] if ti < len(_ABILITY_TABLE_GENS) else 9
        for tr in tbl.find_all("tr"):
            tds = tr.find_all("td", recursive=False)
            if len(tds) < 5:
                continue
            m_id = re.search(r"(\d+)", tds[0].get_text(strip=True))
            if not m_id:
                continue
            aid = int(m_id.group(1))
            a_tag = tds[1].find("a")
            name_zh = clean_text(a_tag.get_text(" ", strip=True) if a_tag else tds[1].get_text(" ", strip=True), convert_simp=True)
            wiki_title = clean_text(a_tag.get("title") if a_tag and a_tag.get("title") else f"{name_zh}（特性）", convert_simp=False)
            name_ja = clean_text(tds[2].get_text(" ", strip=True), convert_simp=False)
            name_en = clean_text(tds[3].get_text(" ", strip=True), convert_simp=False)
            short_desc = clean_text(tds[4].get_text(" ", strip=True), convert_simp=True)

            if not name_zh or has_junk(name_zh):
                continue

            page_info = _extract_ability_page_details(zim, wiki_title, name_zh)
            entry = {
                "id": aid,
                "nameZh": name_zh,
                "nameJa": name_ja,
                "nameEn": name_en,
                "generation": gen,
                "shortDesc": short_desc if not has_junk(short_desc) else "",
                "battleEffects": page_info["battleEffects"],
                "overworldEffects": page_info["overworldEffects"],
                "affectedMoves": page_info["affectedMoves"],
                "changes": page_info["changes"],
                "holders": [],
                "wikiUrl": page_info["wikiUrl"],
                "permalink": page_info["permalink"],
            }
            raw_abilities.append(entry)
            ab_by_name.setdefault(name_zh, []).append(entry)

    # 遍历 1025 只宝可梦全部形态反向聚合 holders（同名多 ID 如面影辉映/人马一体均填充）
    holder_seen: dict[str, set[tuple[int, str, int, bool]]] = {k: set() for k in ab_by_name}
    for d in all_details:
        pid = d["id"]
        padded_id = d["paddedId"]
        name_zh = d["nameZh"]
        forms = d.get("forms") or []
        for f in forms:
            fkey = f.get("key", "default")
            fname = f.get("name", name_zh)
            fmedia = f.get("mediaId", pid)
            for ab_ref in f.get("abilitiesDetail", []):
                aname = clean_text(ab_ref.get("name", ""), convert_simp=True)
                if not aname or aname not in ab_by_name:
                    continue
                is_hidden = bool(ab_ref.get("isHidden", False))
                sig = (pid, fkey, fmedia, is_hidden)
                if sig in holder_seen[aname]:
                    continue
                holder_seen[aname].add(sig)
                h_obj: dict[str, Any] = {
                    "id": pid,
                    "paddedId": padded_id,
                    "nameZh": name_zh,
                    "mediaId": fmedia,
                    "isHidden": is_hidden,
                }
                if fkey != "default":
                    h_obj["formKey"] = fkey
                    h_obj["formName"] = fname
                for target_entry in ab_by_name[aname]:
                    target_entry["holders"].append(h_obj)

    for entry in raw_abilities:
        entry["holders"].sort(key=lambda h: (h["id"], 0 if not h["isHidden"] else 1, h["mediaId"]))

    raw_abilities.sort(key=lambda a: a["id"])
    return raw_abilities


# ---------------------------------------------------------------------------
# 多进程 worker 状态
# ---------------------------------------------------------------------------
_WORKER_ZIM: Archive | None = None
_WORKER_NAME_MAP: dict[str, int] = {}
_WORKER_POKEAPI_ALL: list[dict[str, Any]] = []


def _init_worker(zim_path: str, name_map: dict[str, int], pokeapi_all: list[dict[str, Any]]) -> None:
    global _WORKER_ZIM, _WORKER_NAME_MAP, _WORKER_POKEAPI_ALL
    _WORKER_ZIM = Archive(zim_path)
    _WORKER_NAME_MAP = name_map
    _WORKER_POKEAPI_ALL = pokeapi_all


def _process_one(base_item: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    zim = _WORKER_ZIM
    assert zim is not None
    name_map = _WORKER_NAME_MAP

    pid: int = base_item["id"]
    padded_id: str = base_item["paddedId"]
    wiki_title: str = base_item["wikiTitle"]
    orig_gen: int = base_item["generation"]
    regional_forms: list[dict[str, Any]] = base_item["regionalForms"]

    raw_bytes = bytes(zim.get_entry_by_title(wiki_title).get_item().content)
    html_str = raw_bytes.decode("utf-8", "ignore")
    wiki_url, permalink = _extract_source_links(wiki_title, raw_bytes)

    soup = BeautifulSoup(html_str, "lxml")
    content = soup.select_one("#mw-content-text .mw-parser-output") or soup.select_one(".mw-parser-output")
    if content is None:
        raise RuntimeError(f"找不到正文容器: {wiki_title} (#{padded_id})")

    # 1. 基础档案
    infobox = extract_infobox(content, base_item["types"], pid=pid)
    summary_paras = extract_summary_paragraphs(content)

    # 2. 种族值
    base_stats_sets = extract_base_stats_sets(content)
    primary_stats = (
        {
            "hp": base_stats_sets[0]["hp"],
            "atk": base_stats_sets[0]["atk"],
            "def": base_stats_sets[0]["def"],
            "spa": base_stats_sets[0]["spa"],
            "spd": base_stats_sets[0]["spd"],
            "spe": base_stats_sets[0]["spe"],
            "total": base_stats_sets[0]["total"],
        }
        if base_stats_sets
        else {"hp": 0, "atk": 0, "def": 0, "spa": 0, "spd": 0, "spe": 0, "total": 0}
    )

    # 3. 属性相性
    type_eff_sets = extract_type_effectiveness_sets(content)

    # 4. 携带物品
    held_items = extract_held_items(content)

    # 5. 图鉴介绍与获得方式
    flavor_by_gen = extract_flavor_texts_by_gen(content)
    availability_by_gen = extract_availability_by_gen(content)

    # 6. 进化与形态
    evolution = extract_evolution(
        content,
        name_map,
        regional_forms,
        self_id=pid,
        self_name=base_item["nameZh"],
        self_types=base_item["types"],
    )

    # 6.5 多形态完整信息框抽取与 PokeAPI mediaId 四层映射
    forms = extract_all_forms(
        content=content,
        base_item=base_item,
        default_infobox=infobox,
        pokeapi_catalog_all=_WORKER_POKEAPI_ALL,
        base_stats_sets=base_stats_sets,
        type_eff_sets=type_eff_sets,
        evo_forms=evolution["forms"],
    )

    # 聚合全部形态去重特性（过滤“无”/空占位）
    all_abilities: list[str] = []
    for ab in infobox["abilities"]:
        if ab and ab not in ("无", "暂无", "—", "-") and ab not in all_abilities:
            all_abilities.append(ab)
    for f in forms:
        for ab_ref in f.get("abilitiesDetail", []):
            aname = clean_text(ab_ref.get("name", ""), convert_simp=True)
            if aname and aname not in ("无", "暂无", "—", "-") and aname not in all_abilities:
                all_abilities.append(aname)

    # 为 regionalForms 关联 formKey 与 mediaId
    enriched_regional_forms: list[dict[str, Any]] = []
    regional_form_profiles = [f for f in forms if f.get("kind") == "regional"]
    for rf in regional_forms:
        rf_out: dict[str, Any] = {"name": rf["name"], "types": rf["types"]}
        rf_norm = rf["name"].replace("的样子", "").replace("（", "").replace("）", "").replace(" ", "")
        best_match = None
        for fp in regional_form_profiles:
            fp_norm = fp["name"].replace(base_item["nameZh"], "").replace("的样子", "").replace("（", "").replace("）", "").replace(" ", "")
            if fp_norm and (fp_norm == rf_norm or fp_norm in rf_norm or rf_norm in fp_norm):
                best_match = fp
                break
        if best_match is None:
            # 再看区域关键词
            for reg_kw in ("阿罗拉", "伽勒尔", "洗翠", "帕底亚", "斗战", "火炽", "水澜"):
                if reg_kw in rf["name"]:
                    for fp in regional_form_profiles:
                        if reg_kw in fp["name"]:
                            best_match = fp
                            break
                    if best_match:
                        break
        if best_match is not None:
            rf_out["formKey"] = best_match["key"]
            if best_match.get("hasDistinctMedia"):
                rf_out["mediaId"] = best_match["mediaId"]
        enriched_regional_forms.append(rf_out)

    form_media_ids = sorted({
        int(f["mediaId"])
        for f in forms
        if f.get("hasDistinctMedia") and isinstance(f.get("mediaId"), int) and f["mediaId"] > 1025
    })

    # 7. 分世代招式表（优先读独立子页，缺失则兜底主页面）
    moves_by_gen: dict[str, dict[str, Any]] = {}
    for g in range(orig_gen, 10):
        sub_title = f"{wiki_title}/第{GEN_ZH[g - 1]}世代招式表"
        if zim.has_entry_by_title(sub_title):
            m_html = bytes(zim.get_entry_by_title(sub_title).get_item().content).decode("utf-8", "ignore")
            m_soup = BeautifulSoup(m_html, "lxml")
            mc = m_soup.select_one("#mw-content-text .mw-parser-output")
            if mc is not None:
                parsed = _parse_moves_from_container(mc, g, only_after_movelist_h3=False)
                if any(parsed[k] for k in ("levelUp", "tm", "egg", "tutor")):
                    moves_by_gen[str(g)] = parsed
    if not moves_by_gen:
        # 兜底读取主页面招式表章节
        parsed_main = _parse_moves_from_container(content, 9, only_after_movelist_h3=True)
        if any(parsed_main[k] for k in ("levelUp", "tm", "egg", "tutor")):
            moves_by_gen["9"] = parsed_main

    # 8. 动画/旁支/名字/原型/细节
    lore = extract_lore(content, zim, wiki_title)

    # 补充标签：确保有地区形态 / 超级进化 / 超极巨化 与实测形态一致
    tags = list(base_item["tags"])
    if regional_forms and "有地区形态" not in tags:
        tags.append("有地区形态")
    for f in evolution["forms"]:
        if f.get("mediaVariant") == "mega" and "有超级进化" not in tags:
            tags.append("有超级进化")
        elif f.get("mediaVariant") == "gmax" and "有超极巨化" not in tags:
            tags.append("有超极巨化")

    index_item: dict[str, Any] = {
        "id": pid,
        "dexNumber": base_item["dexNumber"],
        "paddedId": padded_id,
        "nameZh": base_item["nameZh"],
        "nameJa": base_item["nameJa"],
        "nameEn": base_item["nameEn"],
        "slug": base_item["slug"],
        "generation": orig_gen,
        "originRegion": base_item["originRegion"],
        "types": base_item["types"],
        "category": infobox["category"],
        "abilities": all_abilities,
        "tags": tags,
        "regionalForms": enriched_regional_forms,
        "regionalDex": infobox["regionalDex"],
        "baseStats": primary_stats,
        "formCount": len(forms),
        "formMediaIds": form_media_ids,
    }

    detail_item: dict[str, Any] = {
        **index_item,
        "wikiUrl": wiki_url,
        "permalink": permalink,
        "archiveDate": ARCHIVE_DATE,
        "profile": {
            "abilitiesDetail": infobox["abilitiesDetail"],
            "height": infobox["height"],
            "weight": infobox["weight"],
            "bodyShape": infobox["bodyShape"],
            "color": infobox["color"],
            "catchRate": infobox["catchRate"],
            "genderRatio": infobox["genderRatio"],
            "eggGroups": infobox["eggGroups"],
            "hatchCycles": infobox["hatchCycles"],
            "expAt100": infobox["expAt100"],
            "evYield": infobox["evYield"],
            "summaryParagraphs": summary_paras,
        },
        "distributions": {
            "regionalDexList": infobox["regionalDexList"],
            "availabilityByGen": availability_by_gen,
            "flavorTextsByGen": flavor_by_gen,
        },
        "evolution": evolution,
        "battle": {
            "baseStatsSets": base_stats_sets,
            "typeEffectivenessSets": type_eff_sets,
            "heldItems": held_items,
        },
        "movesByGen": moves_by_gen,
        "lore": lore,
        "forms": forms,
    }
    return index_item, detail_item


# ---------------------------------------------------------------------------
# 全国图鉴列表解析与重定向表构建
# ---------------------------------------------------------------------------
def parse_national_dex_list(zim: Archive) -> tuple[list[dict[str, Any]], dict[str, int]]:
    html = bytes(zim.get_entry_by_title(LIST_PAGE_TITLE).get_item().content).decode("utf-8", "ignore")
    soup = BeautifulSoup(html, "lxml")
    tables = soup.select("table.eplist")
    if len(tables) != 9:
        raise RuntimeError(f"预期 9 张 table.eplist，实际找到 {len(tables)} 张")

    by_id: dict[int, dict[str, Any]] = {}
    name_map: dict[str, int] = {}

    for gen_idx, tbl in enumerate(tables):
        gen = gen_idx + 1
        origin_region = GEN_REGIONS[gen_idx]
        for tr in tbl.select("tr"):
            id_td = tr.select_one("td.rdexn-id")
            if id_td is None:
                continue
            m = re.search(r"(\d{3,4})", id_td.get_text(strip=True))
            if not m:
                continue
            pid = int(m.group(1))
            if not (1 <= pid <= 1025):
                continue

            name_td = tr.select_one("td.rdexn-name")
            if name_td is None:
                continue
            main_a = name_td.find("a")
            wiki_title = clean_text(main_a.get("title") or main_a.get_text(strip=True), convert_simp=False) if main_a else clean_text(name_td.get_text(" ", strip=True), convert_simp=False)
            main_name = clean_text(main_a.get_text(" ", strip=True), convert_simp=False) if main_a else wiki_title
            small_el = name_td.find("small")
            form_name = clean_text(small_el.get_text(" ", strip=True), convert_simp=True) if small_el else ""

            jp_td = tr.select_one("td.rdexn-jpname")
            en_td = tr.select_one("td.rdexn-enname")
            name_ja = clean_text(jp_td.get_text(" ", strip=True), convert_simp=False) if jp_td else ""
            name_en = clean_text(en_td.get_text(" ", strip=True), convert_simp=False) if en_td else ""

            # 提取属性（过滤 .hide 和含 {{{ 的模板残渣）
            types: list[str] = []
            for tcls in ("td.rdexn-type1", "td.rdexn-type2"):
                td_t = tr.select_one(tcls)
                if td_t is None:
                    continue
                if "hide" in (td_t.get("class") or []):
                    continue
                raw_t = clean_text(td_t.get_text(" ", strip=True), convert_simp=False)
                if has_junk(raw_t):
                    continue
                nt = normalize_type(raw_t)
                if nt and nt not in types:
                    types.append(nt)
            if not types:
                dt = tr.get("data-type") or ""
                for tok in dt.split(":"):
                    nt = normalize_type(tok)
                    if nt and nt not in types:
                        types.append(nt)

            # 提取标签
            tags: list[str] = []
            df = tr.get("data-filter") or ""
            for tok in df.split(":"):
                tok = tok.strip()
                if tok in FILTER_TAG_MAP:
                    lbl = FILTER_TAG_MAP[tok]
                    if lbl not in tags:
                        tags.append(lbl)

            if pid not in by_id:
                by_id[pid] = {
                    "id": pid,
                    "dexNumber": f"#{pid:04d}",
                    "paddedId": f"{pid:04d}",
                    "wikiTitle": wiki_title,
                    "nameZh": main_name,
                    "nameJa": name_ja,
                    "nameEn": name_en,
                    "slug": make_slug(name_en),
                    "generation": gen,
                    "originRegion": origin_region,
                    "types": types,
                    "tags": tags,
                    "regionalForms": [],
                }
                name_map[main_name] = pid
                name_map[wiki_title] = pid
                name_map[clean_text(main_name, convert_simp=True)] = pid
                if name_en:
                    name_map[name_en] = pid
            else:
                # 合并地区形态
                rf_label = form_name or clean_text(name_td.get_text(" ", strip=True).replace(main_name, ""), convert_simp=True)
                rf_label = rf_label.replace("（ ", "（").replace(" ）", "）").strip()
                if rf_label and not any(rf["name"] == rf_label for rf in by_id[pid]["regionalForms"]):
                    by_id[pid]["regionalForms"].append({
                        "name": rf_label,
                        "types": types,
                    })
                for tg in tags:
                    if tg not in by_id[pid]["tags"]:
                        by_id[pid]["tags"].append(tg)

    # 利用 pages.db 补充重定向标题 -> id（例如繁体标题 -> 简体精灵 ID）
    if PAGES_DB_PATH.exists():
        with sqlite3.connect(PAGES_DB_PATH) as conn:
            cur = conn.cursor()
            target_titles = {item["wikiTitle"]: item["id"] for item in by_id.values()}
            cur.execute("SELECT title, redirect_title FROM pages WHERE namespace=0 AND redirect_title IS NOT NULL")
            for src_t, dst_t in cur.fetchall():
                if dst_t in target_titles and src_t not in name_map:
                    name_map[src_t] = target_titles[dst_t]

    items = [by_id[pid] for pid in sorted(by_id.keys())]
    return items, name_map


def main() -> None:
    t0 = time.perf_counter()
    print(f"[extract] 打开 ZIM: {ZIM_PATH}")
    zim = Archive(str(ZIM_PATH))

    base_items, name_map = parse_national_dex_list(zim)
    print(f"[extract] 全国图鉴列表解析完成: {len(base_items)} 只，name_map 映射数: {len(name_map)}")
    if len(base_items) != 1025:
        raise RuntimeError(f"预期 1025 只宝可梦，实际解析出 {len(base_items)} 只")

    pokeapi_catalog_all: list[dict[str, Any]] = []
    if POKEAPI_FORMS_CATALOG_PATH.exists():
        pokeapi_catalog_all = json.loads(POKEAPI_FORMS_CATALOG_PATH.read_text(encoding="utf-8"))
        print(f"[extract] 已加载 PokeAPI 多形态目录: {len(pokeapi_catalog_all)} 个 (id>1025)")

    # 写出目录准备
    OUT_DATA_DIR.mkdir(parents=True, exist_ok=True)
    OUT_POKEMON_DIR.mkdir(parents=True, exist_ok=True)

    # 可通过环境变量限制进程数或调试样本数
    workers = int(os.environ.get("EXTRACT_WORKERS", str(min(6, os.cpu_count() or 4))))
    limit_n = int(os.environ.get("EXTRACT_LIMIT", "0"))
    target_items = base_items[:limit_n] if limit_n > 0 else base_items

    print(f"[extract] 开始并发抽取 {len(target_items)} 只（workers={workers}）...")
    index_list: list[dict[str, Any]] = []
    all_details: list[dict[str, Any]] = []
    counts_by_gen: dict[str, int] = {str(g): 0 for g in range(1, 10)}
    cov = {
        "baseStats": 0,
        "typeEffectiveness": 0,
        "availability": 0,
        "flavorTexts": 0,
        "moves": 0,
        "abilities": 0,
        "regionalDex": 0,
        "evolutionNodes": 0,
        "loreNames": 0,
        "loreOrigin": 0,
        "loreTrivia": 0,
        "loreAnime": 0,
        "loreSpinOff": 0,
    }

    with ProcessPoolExecutor(
        max_workers=workers,
        initializer=_init_worker,
        initargs=(str(ZIM_PATH), name_map, pokeapi_catalog_all),
    ) as pool:
        for i, (idx_item, det_item) in enumerate(pool.map(_process_one, target_items, chunksize=16), start=1):
            out_file = OUT_POKEMON_DIR / f"{idx_item['paddedId']}.json"
            out_file.write_text(json.dumps(det_item, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            index_list.append(idx_item)
            all_details.append(det_item)
            counts_by_gen[str(idx_item["generation"])] += 1

            if idx_item["baseStats"]["total"] > 0:
                cov["baseStats"] += 1
            if det_item["battle"]["typeEffectivenessSets"]:
                cov["typeEffectiveness"] += 1
            if det_item["distributions"]["availabilityByGen"]:
                cov["availability"] += 1
            if det_item["distributions"]["flavorTextsByGen"]:
                cov["flavorTexts"] += 1
            if det_item["movesByGen"]:
                cov["moves"] += 1
            if idx_item["abilities"]:
                cov["abilities"] += 1
            if idx_item["regionalDex"]:
                cov["regionalDex"] += 1
            if det_item["evolution"]["nodes"]:
                cov["evolutionNodes"] += 1
            if det_item["lore"]["names"]:
                cov["loreNames"] += 1
            if det_item["lore"]["origin"]:
                cov["loreOrigin"] += 1
            if det_item["lore"]["trivia"]:
                cov["loreTrivia"] += 1
            if det_item["lore"]["anime"]:
                cov["loreAnime"] += 1
            if det_item["lore"]["spinOff"]:
                cov["loreSpinOff"] += 1

            if i % 100 == 0 or i == len(target_items):
                elapsed = time.perf_counter() - t0
                print(f"[extract] 进度 {i}/{len(target_items)} ({elapsed:.1f}s)")

    index_list.sort(key=lambda x: x["id"])
    all_details.sort(key=lambda x: x["id"])
    OUT_INDEX_PATH.write_text(json.dumps(index_list, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 写出 forms-media-ids.json
    multi_form_species_count = 0
    extra_forms_count = 0
    form_media_items: list[dict[str, Any]] = []
    form_media_ids_set: set[int] = set()
    for d in all_details:
        forms = d.get("forms") or []
        if len(forms) > 1:
            multi_form_species_count += 1
            extra_forms_count += len(forms) - 1
        for f in forms:
            mid = f.get("mediaId")
            if f.get("hasDistinctMedia") and isinstance(mid, int) and mid > 1025:
                if mid not in form_media_ids_set:
                    form_media_ids_set.add(mid)
                    form_media_items.append({
                        "mediaId": mid,
                        "pokemonId": d["id"],
                        "paddedId": d["paddedId"],
                        "nameZh": d["nameZh"],
                        "formKey": f["key"],
                        "formName": f["name"],
                        "pokeapiSlug": f.get("pokeapiSlug", ""),
                    })
    form_media_items.sort(key=lambda x: x["mediaId"])
    now_iso = datetime.now(timezone.utc).isoformat()
    forms_media_payload = {
        "generatedAt": now_iso,
        "count": len(form_media_items),
        "mediaIds": sorted(form_media_ids_set),
        "items": form_media_items,
    }
    OUT_FORMS_MEDIA_PATH.write_text(json.dumps(forms_media_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    # 抽取全部特性词条并写出 abilities.json
    print("[extract] 开始抽取全量特性百科（特性列表 + 独立词条 + 反向聚合 holders）...")
    abilities_list = extract_all_abilities(zim, all_details)
    OUT_ABILITIES_PATH.write_text(json.dumps(abilities_list, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"[extract] 特性百科抽取完成: {len(abilities_list)} 条 -> {OUT_ABILITIES_PATH}")

    total = len(index_list)
    coverage_report: dict[str, Any] = {}
    for k, v in cov.items():
        coverage_report[k] = v
        coverage_report[f"{k}Rate"] = f"{(v / total * 100):.2f}%" if total else "0.00%"

    meta = {
        "archiveDate": ARCHIVE_DATE,
        "total": total,
        "countsByGen": counts_by_gen,
        "generatedAt": now_iso,
        "abilitiesCount": len(abilities_list),
        "multiFormSpeciesCount": multi_form_species_count,
        "extraFormsCount": extra_forms_count,
        "mappedFormMediaCount": len(form_media_ids_set),
        "coverage": coverage_report,
    }
    OUT_META_PATH.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    elapsed = time.perf_counter() - t0
    print(f"[extract] 全部完成！数量={total}，多形态物种={multi_form_species_count}，额外形态={extra_forms_count}，已映射 mediaId={len(form_media_ids_set)}，特性={len(abilities_list)}，耗时={elapsed:.2f}s")
    print(f"[extract] 世代分布: {counts_by_gen}")
    print(f"[extract] 覆盖率: {json.dumps(coverage_report, ensure_ascii=False)}")


if __name__ == "__main__":
    main()
