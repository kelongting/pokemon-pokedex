#!/usr/bin/env python3
"""
统一解析本地神奇宝贝百科（52poke）离线数据包目录与最新归档文件。

解析优先级：
1. 环境变量 POKE_WIKI_DATA_DIR
2. 本项目 packs/wiki-data/ 目录（存在且包含 .zim / .xml.gz / pages.db 时优先）
3. 本机独立知识库目录 /Users/mac/Documents/my github/52poke-wiki/data（兜底）
"""

from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
LOCAL_WIKI_DATA_DIR = ROOT_DIR / "packs" / "wiki-data"
FALLBACK_WIKI_DATA_DIR = Path("/Users/mac/Documents/my github/52poke-wiki/data")


def _has_archive_files(directory: Path) -> bool:
    if not directory.is_dir():
        return False
    return (
        any(directory.glob("*.zim"))
        or any(directory.glob("*.xml.gz"))
        or (directory / "pages.db").exists()
    )


def resolve_wiki_data_dir() -> Path:
    env_dir = os.environ.get("POKE_WIKI_DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir)
    if _has_archive_files(LOCAL_WIKI_DATA_DIR):
        return LOCAL_WIKI_DATA_DIR
    if _has_archive_files(FALLBACK_WIKI_DATA_DIR):
        return FALLBACK_WIKI_DATA_DIR
    return LOCAL_WIKI_DATA_DIR


def find_latest_zim(data_dir: Path) -> Path:
    candidates = sorted(data_dir.glob("*.zim"))
    if candidates:
        return candidates[-1]
    return data_dir / "wiki-52poke-privileged_zh_all_nopic_2026-12.zim"


def find_latest_xml_gz(data_dir: Path) -> Path:
    candidates = sorted(data_dir.glob("52poke-*.xml.gz")) or sorted(data_dir.glob("*.xml.gz"))
    if candidates:
        return candidates[-1]
    return data_dir / "52poke-2026.12.27.xml.gz"


def resolve_pages_db(data_dir: Path) -> Path:
    return data_dir / "pages.db"
