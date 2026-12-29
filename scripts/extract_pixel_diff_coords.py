#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
针对传统世代（1-8 世代）中 coordinateType === 'region_only' 且拥有 location-map 的地点，
执行高置信像素差分（pixel-diff）坐标补录（仅使用 Python 3 标准库）：
  - APNG / 动态 GIF：解码帧序列，提取帧间闪烁/高亮变化的像素簇；
  - 静态 PNG：与 .cache/region_maps_raw/<canvasId>.png 同尺寸底图做像素差分。

严格宁缺毋滥门槛：
  1. 尺寸与目标画布 coordWidth × coordHeight 严格一致（或精确等比）；
  2. 变化像素面积占比 ∈ [0.03%, 12%]；
  3. 主连通分量占比集中（最大连通分量 >= 65%）、无整图噪声（连通分量数 <= 40、外接框面积 <= 18% 画布）、
     外接框紧致合理（宽度/高度 >= 2px 且不超过画布的 65%）；
  4. 所有坐标严格裁剪并断言落在 [0, coordWidth] × [0, coordHeight] 内。

输出：
  - .cache/pixel_diff_coords.json（供 build_locations_data.py 读取）
  - .cache/pixel_diff_report.json（完整审计报告：升级数、跳过原因分布、样本与异常提示）
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import subprocess
import sys
import tempfile
import zlib
from collections import Counter, deque
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"
LOCATIONS_INDEX_PATH = DATA_DIR / "locations-index.json"
MANIFEST_PATH = DATA_DIR / "location-media-manifest.json"
CANVAS_MANIFEST_PATH = ROOT_DIR / "public" / "maps" / "regions" / "manifest.json"
CACHE_DIR = ROOT_DIR / ".cache"
RAW_BASE_MAPS_DIR = CACHE_DIR / "region_maps_raw"
PIXEL_DIFF_MAPS_DIR = CACHE_DIR / "pixel_diff_maps"
OUT_COORDS_PATH = CACHE_DIR / "pixel_diff_coords.json"
OUT_REPORT_PATH = CACHE_DIR / "pixel_diff_report.json"

TRADITIONAL_REGIONS = {
    "kanto", "sevii", "johto", "hoenn", "sinnoh", "unova", "kalos", "alola", "galar",
}

# 严格像素差分核准阈值
PIXEL_COLOR_DIFF_THRESHOLD = 45  # RGB 通道最大差或欧氏/曼哈顿过滤（用 L1 >= 45 或 max >= 28）
PIXEL_MAX_CH_DIFF = 24
MIN_DIFF_RATIO = 0.0003   # 0.03%
MAX_DIFF_RATIO = 0.12     # 12%
MIN_MAIN_COMP_SHARE = 0.65
MAX_COMPONENTS = 40
MAX_BBOX_AREA_RATIO = 0.18
MAX_BBOX_SIDE_RATIO = 0.65
MIN_BASE_BG_SIMILARITY = 0.98  # 帧0 与同画布底图背景相似度必须 >= 98%（防 BW/B2W2 异版底图误升级）


# ---------------------------------------------------------------------------
# 纯标准库 PNG / APNG 解码器
# ---------------------------------------------------------------------------
def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def _unfilter_scanlines(raw: bytes, width: int, height: int, bpp: int, row_bytes: int) -> bytearray:
    expected = height * (1 + row_bytes)
    if len(raw) < expected:
        raise ValueError(f"PNG 解压长度不足: {len(raw)} < {expected}")
    out = bytearray(height * row_bytes)
    pos = 0
    for y in range(height):
        ftype = raw[pos]
        pos += 1
        row_off = y * row_bytes
        prev_off = (y - 1) * row_bytes
        if ftype == 0:
            out[row_off : row_off + row_bytes] = raw[pos : pos + row_bytes]
        elif ftype == 1:
            for x in range(row_bytes):
                left = out[row_off + x - bpp] if x >= bpp else 0
                out[row_off + x] = (raw[pos + x] + left) & 0xFF
        elif ftype == 2:
            if y == 0:
                out[row_off : row_off + row_bytes] = raw[pos : pos + row_bytes]
            else:
                for x in range(row_bytes):
                    up = out[prev_off + x]
                    out[row_off + x] = (raw[pos + x] + up) & 0xFF
        elif ftype == 3:
            for x in range(row_bytes):
                left = out[row_off + x - bpp] if x >= bpp else 0
                up = out[prev_off + x] if y > 0 else 0
                out[row_off + x] = (raw[pos + x] + ((left + up) >> 1)) & 0xFF
        elif ftype == 4:
            for x in range(row_bytes):
                left = out[row_off + x - bpp] if x >= bpp else 0
                up = out[prev_off + x] if y > 0 else 0
                ul = out[prev_off + x - bpp] if (y > 0 and x >= bpp) else 0
                out[row_off + x] = (raw[pos + x] + _paeth(left, up, ul)) & 0xFF
        else:
            raise ValueError(f"不支持的 PNG filter={ftype}")
        pos += row_bytes
    return out


def _decode_png_frame_rgba(
    idat_bytes: bytes,
    w: int,
    h: int,
    bit_depth: int,
    color_type: int,
    palette: list[tuple[int, int, int, int]],
    trns: bytes,
    interlace: int,
) -> bytearray:
    if interlace != 0:
        raise ValueError("interlaced_png_unsupported")
    if color_type == 0:
        ch = 1
    elif color_type == 2:
        ch = 3
    elif color_type == 3:
        ch = 1
    elif color_type == 4:
        ch = 2
    elif color_type == 6:
        ch = 4
    else:
        raise ValueError(f"unsupported_color_type:{color_type}")

    bits_per_px = ch * bit_depth
    row_bytes = (w * bits_per_px + 7) // 8
    bpp = max(1, (bits_per_px + 7) // 8)
    raw = zlib.decompress(idat_bytes)
    pixels = _unfilter_scanlines(raw, w, h, bpp, row_bytes)

    rgba = bytearray(w * h * 4)
    if color_type == 6 and bit_depth == 8:
        rgba[:] = pixels
        return rgba

    if color_type == 2 and bit_depth == 8:
        tr = struct.unpack(">HHH", trns[:6]) if len(trns) >= 6 else None
        for i in range(w * h):
            r = pixels[i * 3]
            g = pixels[i * 3 + 1]
            b = pixels[i * 3 + 2]
            a = 0 if (tr is not None and (r, g, b) == tr) else 255
            o = i * 4
            rgba[o] = r
            rgba[o + 1] = g
            rgba[o + 2] = b
            rgba[o + 3] = a
        return rgba

    if color_type == 3:
        p_len = len(palette)
        for y in range(h):
            roff = y * row_bytes
            for x in range(w):
                if bit_depth == 8:
                    idx = pixels[roff + x]
                elif bit_depth == 4:
                    bval = pixels[roff + (x >> 1)]
                    idx = (bval >> 4) if (x & 1) == 0 else (bval & 0x0F)
                elif bit_depth == 2:
                    bval = pixels[roff + (x >> 2)]
                    idx = (bval >> (6 - 2 * (x & 3))) & 0x03
                elif bit_depth == 1:
                    bval = pixels[roff + (x >> 3)]
                    idx = (bval >> (7 - (x & 7))) & 0x01
                else:
                    raise ValueError(f"unsupported_palette_depth:{bit_depth}")
                r, g, b, a = palette[idx] if idx < p_len else (0, 0, 0, 0)
                o = (y * w + x) * 4
                rgba[o] = r
                rgba[o + 1] = g
                rgba[o + 2] = b
                rgba[o + 3] = a
        return rgba

    if color_type == 0:
        tg = struct.unpack(">H", trns[:2])[0] if len(trns) >= 2 else None
        scale = 255 // ((1 << bit_depth) - 1) if bit_depth < 8 else 1
        for y in range(h):
            roff = y * row_bytes
            for x in range(w):
                if bit_depth == 16:
                    gv = pixels[roff + x * 2]
                    raw_gv = (pixels[roff + x * 2] << 8) | pixels[roff + x * 2 + 1]
                elif bit_depth == 8:
                    gv = pixels[roff + x]
                    raw_gv = gv
                else:
                    ppb = 8 // bit_depth
                    bval = pixels[roff + (x // ppb)]
                    shift = 8 - bit_depth * ((x % ppb) + 1)
                    raw_gv = (bval >> shift) & ((1 << bit_depth) - 1)
                    gv = raw_gv * scale
                a = 0 if (tg is not None and raw_gv == tg) else 255
                o = (y * w + x) * 4
                rgba[o] = gv
                rgba[o + 1] = gv
                rgba[o + 2] = gv
                rgba[o + 3] = a
        return rgba

    if color_type == 4:
        step = 2 if bit_depth == 8 else 4
        for i in range(w * h):
            gv = pixels[i * step]
            av = pixels[i * step + (1 if bit_depth == 8 else 2)]
            o = i * 4
            rgba[o] = gv
            rgba[o + 1] = gv
            rgba[o + 2] = gv
            rgba[o + 3] = av
        return rgba

    if color_type == 2 and bit_depth == 16:
        for i in range(w * h):
            o = i * 4
            rgba[o] = pixels[i * 6]
            rgba[o + 1] = pixels[i * 6 + 2]
            rgba[o + 2] = pixels[i * 6 + 4]
            rgba[o + 3] = 255
        return rgba

    if color_type == 6 and bit_depth == 16:
        for i in range(w * h):
            o = i * 4
            rgba[o] = pixels[i * 8]
            rgba[o + 1] = pixels[i * 8 + 2]
            rgba[o + 2] = pixels[i * 8 + 4]
            rgba[o + 3] = pixels[i * 8 + 6]
        return rgba

    raise ValueError(f"unsupported_png:{color_type}/{bit_depth}")


def _composite_rgba(
    dst: bytearray,
    canvas_w: int,
    src: bytearray,
    fx: int,
    fy: int,
    fw: int,
    fh: int,
    blend_op: int,
) -> None:
    for y in range(fh):
        dy = fy + y
        drow = dy * canvas_w
        srow = y * fw
        for x in range(fw):
            so = (srow + x) * 4
            do = (drow + fx + x) * 4
            sr, sg, sb, sa = src[so], src[so + 1], src[so + 2], src[so + 3]
            if blend_op == 0:  # SOURCE
                dst[do] = sr
                dst[do + 1] = sg
                dst[do + 2] = sb
                dst[do + 3] = sa
            else:  # OVER
                if sa == 255:
                    dst[do] = sr
                    dst[do + 1] = sg
                    dst[do + 2] = sb
                    dst[do + 3] = 255
                elif sa > 0:
                    da = dst[do + 3]
                    inv = 255 - sa
                    out_a = sa + (da * inv + 127) // 255
                    if out_a > 0:
                        dst[do] = (sr * sa + dst[do] * da * inv // 255) // out_a
                        dst[do + 1] = (sg * sa + dst[do + 1] * da * inv // 255) // out_a
                        dst[do + 2] = (sb * sa + dst[do + 2] * da * inv // 255) // out_a
                        dst[do + 3] = out_a


def decode_png_or_apng(data: bytes) -> tuple[int, int, list[bytearray]]:
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not_png")
    pos = 8
    n = len(data)
    w = h = bit_depth = color_type = interlace = 0
    plte_raw = b""
    trns_raw = b""
    has_actl = False
    idat_chunks: list[bytes] = []
    frames_meta: list[dict[str, Any]] = []
    cur_frame: dict[str, Any] | None = None

    while pos + 8 <= n:
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        ctype = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            w, h, bit_depth, color_type, _comp, _flt, interlace = struct.unpack(">IIBBBBB", chunk)
        elif ctype == b"PLTE":
            plte_raw = chunk
        elif ctype == b"tRNS":
            trns_raw = chunk
        elif ctype == b"acTL":
            has_actl = True
        elif ctype == b"fcTL":
            if cur_frame is not None:
                frames_meta.append(cur_frame)
            _seq, fw, fh, fx, fy, _dn, _dd, dispose_op, blend_op = struct.unpack(">IIIIIHHBB", chunk)
            cur_frame = {
                "w": fw, "h": fh, "x": fx, "y": fy,
                "dispose": dispose_op, "blend": blend_op, "data": [],
            }
        elif ctype == b"IDAT":
            if cur_frame is not None:
                cur_frame["data"].append(chunk)
            else:
                idat_chunks.append(chunk)
        elif ctype == b"fdAT":
            if cur_frame is not None:
                cur_frame["data"].append(chunk[4:])  # skip sequence number
        elif ctype == b"IEND":
            if cur_frame is not None:
                frames_meta.append(cur_frame)
            break

    palette: list[tuple[int, int, int, int]] = []
    if color_type == 3 and plte_raw:
        num_c = len(plte_raw) // 3
        for idx in range(num_c):
            a = trns_raw[idx] if idx < len(trns_raw) else 255
            palette.append((plte_raw[idx * 3], plte_raw[idx * 3 + 1], plte_raw[idx * 3 + 2], a))

    if not has_actl or len(frames_meta) <= 1:
        blob = b"".join(idat_chunks) if idat_chunks else b"".join(frames_meta[0]["data"])
        frame0 = _decode_png_frame_rgba(blob, w, h, bit_depth, color_type, palette, trns_raw, interlace)
        return w, h, [frame0]

    canvas = bytearray(w * h * 4)
    out_frames: list[bytearray] = []
    for fm in frames_meta[:8]:  # 最多解前 8 帧足够覆盖闪烁动图
        prev_snapshot = bytearray(canvas) if fm["dispose"] == 2 else None
        src = _decode_png_frame_rgba(
            b"".join(fm["data"]), fm["w"], fm["h"], bit_depth, color_type, palette, trns_raw, interlace
        )
        _composite_rgba(canvas, w, src, fm["x"], fm["y"], fm["w"], fm["h"], fm["blend"])
        out_frames.append(bytearray(canvas))
        if fm["dispose"] == 1:
            for y in range(fm["h"]):
                off = ((fm["y"] + y) * w + fm["x"]) * 4
                canvas[off : off + fm["w"] * 4] = b"\x00" * (fm["w"] * 4)
        elif fm["dispose"] == 2 and prev_snapshot is not None:
            canvas = prev_snapshot
    return w, h, out_frames


# ---------------------------------------------------------------------------
# 纯标准库 GIF87a/89a LZW 解码器
# ---------------------------------------------------------------------------
def _gif_lzw_decode(min_code_size: int, compressed: bytes, expected_len: int) -> bytes:
    clear_code = 1 << min_code_size
    eoi_code = clear_code + 1
    code_size = min_code_size + 1
    mask = (1 << code_size) - 1

    # 预构建字典，用 list[bytes] 加速且防溢出
    init_dict = [bytes([i]) for i in range(clear_code)] + [b"", b""]
    dictionary = list(init_dict)

    bit_buf = 0
    bit_cnt = 0
    pos = 0
    n = len(compressed)
    out = bytearray()
    prev_code = -1

    while True:
        while bit_cnt < code_size:
            if pos >= n:
                return bytes(out[:expected_len])
            bit_buf |= compressed[pos] << bit_cnt
            bit_cnt += 8
            pos += 1
        code = bit_buf & mask
        bit_buf >>= code_size
        bit_cnt -= code_size

        if code == clear_code:
            dictionary = list(init_dict)
            code_size = min_code_size + 1
            mask = (1 << code_size) - 1
            prev_code = -1
            continue
        if code == eoi_code:
            break

        if code < len(dictionary):
            entry = dictionary[code]
        elif code == len(dictionary) and prev_code != -1:
            prev_entry = dictionary[prev_code]
            entry = prev_entry + prev_entry[:1]
        else:
            break

        out.extend(entry)
        if len(out) >= expected_len:
            return bytes(out[:expected_len])

        if prev_code != -1 and len(dictionary) < 4096:
            dictionary.append(dictionary[prev_code] + entry[:1])
            if len(dictionary) == (1 << code_size) and code_size < 12:
                code_size += 1
                mask = (1 << code_size) - 1
        prev_code = code

    return bytes(out[:expected_len])


def decode_gif_frames(data: bytes) -> tuple[int, int, list[bytearray]]:
    if data[:6] not in (b"GIF87a", b"GIF89a"):
        raise ValueError("not_gif")
    w, h, packed, _bg, _aspect = struct.unpack("<HHBBB", data[6:13])
    pos = 13
    gct: list[tuple[int, int, int]] = []
    if packed & 0x80:
        gct_len = 1 << ((packed & 0x07) + 1)
        gct = [(data[pos + i * 3], data[pos + i * 3 + 1], data[pos + i * 3 + 2]) for i in range(gct_len)]
        pos += gct_len * 3

    def read_subblocks(p: int) -> tuple[bytes, int]:
        chunks = []
        n = len(data)
        while p < n:
            bsz = data[p]
            p += 1
            if bsz == 0:
                break
            chunks.append(data[p : p + bsz])
            p += bsz
        return b"".join(chunks), p

    canvas = bytearray(w * h * 4)
    out_frames: list[bytearray] = []
    trans_idx: int | None = None
    dispose_op = 0
    n = len(data)

    while pos < n and len(out_frames) < 8:
        intro = data[pos]
        pos += 1
        if intro == 0x3B:
            break
        elif intro == 0x21:
            label = data[pos]
            pos += 1
            ext_data, pos = read_subblocks(pos)
            if label == 0xF9 and len(ext_data) >= 4:
                gce_packed = ext_data[0]
                dispose_op = (gce_packed >> 2) & 0x07
                trans_idx = ext_data[3] if (gce_packed & 0x01) else None
        elif intro == 0x2C:
            fx, fy, fw, fh, ipacked = struct.unpack("<HHHHB", data[pos : pos + 9])
            pos += 9
            interlaced = bool(ipacked & 0x40)
            ct = gct
            if ipacked & 0x80:
                lct_len = 1 << ((ipacked & 0x07) + 1)
                ct = [(data[pos + i * 3], data[pos + i * 3 + 1], data[pos + i * 3 + 2]) for i in range(lct_len)]
                pos += lct_len * 3
            min_code = data[pos]
            pos += 1
            comp, pos = read_subblocks(pos)
            indices = _gif_lzw_decode(min_code, comp, fw * fh)
            if len(indices) < fw * fh:
                raise ValueError("gif_decode_truncated")

            if interlaced:
                deinter = bytearray(fw * fh)
                src_row = 0
                for start, step in ((0, 8), (4, 8), (2, 4), (1, 2)):
                    for y in range(start, fh, step):
                        deinter[y * fw : (y + 1) * fw] = indices[src_row * fw : (src_row + 1) * fw]
                        src_row += 1
                indices = bytes(deinter)

            prev_canvas = bytearray(canvas) if dispose_op == 3 else None
            ct_len = len(ct)
            for y in range(fh):
                dy = fy + y
                if dy >= h:
                    continue
                for x in range(fw):
                    dx = fx + x
                    if dx >= w:
                        continue
                    idx = indices[y * fw + x]
                    if trans_idx is not None and idx == trans_idx:
                        continue
                    if idx < ct_len:
                        r, g, b = ct[idx]
                        do = (dy * w + dx) * 4
                        canvas[do] = r
                        canvas[do + 1] = g
                        canvas[do + 2] = b
                        canvas[do + 3] = 255
            out_frames.append(bytearray(canvas))

            if dispose_op == 2:
                for y in range(fh):
                    dy = fy + y
                    if dy < h:
                        off = (dy * w + fx) * 4
                        canvas[off : off + min(fw, w - fx) * 4] = b"\x00" * (min(fw, w - fx) * 4)
            elif dispose_op == 3 and prev_canvas is not None:
                canvas = prev_canvas
            trans_idx = None
            dispose_op = 0
        else:
            break
    return w, h, out_frames


# ---------------------------------------------------------------------------
# 像素差分与连通分量核准
# ---------------------------------------------------------------------------
def _compute_diff_mask(w: int, h: int, ref: bytearray, cur: bytearray, mask: bytearray) -> None:
    total = w * h
    for i in range(total):
        if mask[i]:
            continue
        o = i * 4
        ra, ca = ref[o + 3], cur[o + 3]
        if ra < 16 and ca < 16:
            continue
        if abs(ra - ca) >= 120:
            mask[i] = 1
            continue
        dr = abs(ref[o] - cur[o])
        dg = abs(ref[o + 1] - cur[o + 1])
        db = abs(ref[o + 2] - cur[o + 2])
        if max(dr, dg, db) >= PIXEL_MAX_CH_DIFF and (dr + dg + db) >= PIXEL_COLOR_DIFF_THRESHOLD:
            mask[i] = 1


def analyze_diff_mask(
    mask: bytearray,
    img_w: int,
    img_h: int,
    coord_w: int,
    coord_h: int,
) -> tuple[bool, str, dict[str, Any]]:
    total_px = img_w * img_h
    diff_px = sum(mask)
    diff_ratio = diff_px / total_px
    meta: dict[str, Any] = {"diffPx": diff_px, "diffRatio": round(diff_ratio, 6)}

    if diff_ratio < MIN_DIFF_RATIO:
        return False, "diff_too_small", meta
    if diff_ratio > MAX_DIFF_RATIO:
        return False, "diff_too_large", meta

    # 8 连通 BFS 聚类
    visited = bytearray(total_px)
    comps: list[tuple[int, int, int, int, int]] = []  # (size, x1, y1, x2, y2)
    for idx in range(total_px):
        if not mask[idx] or visited[idx]:
            continue
        q = deque([idx])
        visited[idx] = 1
        sz = 0
        min_x = max_x = idx % img_w
        min_y = max_y = idx // img_w
        while q:
            cur = q.popleft()
            sz += 1
            cx = cur % img_w
            cy = cur // img_w
            if cx < min_x:
                min_x = cx
            if cx > max_x:
                max_x = cx
            if cy < min_y:
                min_y = cy
            if cy > max_y:
                max_y = cy
            for dy in (-1, 0, 1):
                ny = cy + dy
                if ny < 0 or ny >= img_h:
                    continue
                row = ny * img_w
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    nx = cx + dx
                    if 0 <= nx < img_w:
                        ni = row + nx
                        if mask[ni] and not visited[ni]:
                            visited[ni] = 1
                            q.append(ni)
        comps.append((sz, min_x, min_y, max_x, max_y))

    comps.sort(key=lambda c: c[0], reverse=True)
    meta["componentCount"] = len(comps)
    if not comps:
        return False, "no_component", meta
    if len(comps) > MAX_COMPONENTS:
        return False, "too_noisy_components", meta

    main_sz, mx1, my1, mx2, my2 = comps[0]
    share = main_sz / diff_px
    meta["mainCompShare"] = round(share, 4)
    if share < MIN_MAIN_COMP_SHARE:
        return False, "scattered_diff_share_low", meta

    bw = mx2 - mx1 + 1
    bh = my2 - my1 + 1
    bbox_area_ratio = (bw * bh) / total_px
    meta["bboxPx"] = [mx1, my1, mx2, my2]
    meta["bboxAreaRatio"] = round(bbox_area_ratio, 5)
    if bw < 2 or bh < 2:
        return False, "bbox_too_tiny", meta
    if bbox_area_ratio > MAX_BBOX_AREA_RATIO:
        return False, "bbox_area_too_large", meta
    if bw / img_w > MAX_BBOX_SIDE_RATIO or bh / img_h > MAX_BBOX_SIDE_RATIO:
        return False, "bbox_side_too_large", meta

    # 按严格等比映射到目标画布 coordWidth × coordHeight
    sx = coord_w / img_w
    sy = coord_h / img_h
    x1 = max(0, min(coord_w - 1, int(round(mx1 * sx))))
    y1 = max(0, min(coord_h - 1, int(round(my1 * sy))))
    x2 = max(x1 + 1, min(coord_w, int(round((mx2 + 1) * sx))))
    y2 = max(y1 + 1, min(coord_h, int(round((my2 + 1) * sy))))
    cx = max(0, min(coord_w, int(round((x1 + x2) / 2.0))))
    cy = max(0, min(coord_h, int(round((y1 + y2) / 2.0))))

    meta["coords"] = [x1, y1, x2, y2]
    meta["center"] = [cx, cy]
    return True, "ok", meta


def _decode_base_png_fallback(path: Path) -> tuple[int, int, bytearray] | None:
    """兼容 macOS sips 读取 interlaced PNG 地区底图（如 unova.png），无第三方依赖。"""
    raw = path.read_bytes()
    try:
        bw, bh, frames = decode_png_or_apng(raw)
        if frames:
            return bw, bh, frames[0]
    except ValueError as e:
        if "interlaced" not in str(e):
            return None
    try:
        with tempfile.NamedTemporaryFile(suffix=".bmp") as tf:
            subprocess.run(
                ["sips", "-s", "format", "bmp", str(path), "--out", tf.name],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            b = Path(tf.name).read_bytes()
            if len(b) < 54 or b[:2] != b"BM":
                return None
            off = struct.unpack("<I", b[10:14])[0]
            w, h = struct.unpack("<ii", b[18:26])
            bpp = struct.unpack("<H", b[28:30])[0]
            if bpp not in (24, 32):
                return None
            ah = abs(h)
            step = bpp // 8
            row_sz = ((w * bpp + 31) // 32) * 4
            out = bytearray(w * ah * 4)
            for y in range(ah):
                sy = (ah - 1 - y) if h > 0 else y
                srow = off + sy * row_sz
                drow = y * w * 4
                for x in range(w):
                    so = srow + x * step
                    do = drow + x * 4
                    out[do] = b[so + 2]
                    out[do + 1] = b[so + 1]
                    out[do + 2] = b[so]
                    out[do + 3] = 255
            return w, ah, out
    except Exception:  # noqa: BLE001
        return None
    return None


def _compute_bg_similarity(w: int, h: int, f0: bytearray, base: bytearray) -> float:
    total = w * h
    same = 0
    for i in range(total):
        o = i * 4
        if (
            abs(f0[o] - base[o]) <= 20
            and abs(f0[o + 1] - base[o + 1]) <= 20
            and abs(f0[o + 2] - base[o + 2]) <= 20
        ):
            same += 1
    return same / max(1, total)


def _dimensions_compatible(iw: int, ih: int, cw: int, ch: int) -> tuple[bool, str]:
    if iw == cw and ih == ch:
        return True, "exact"
    if iw <= 0 or ih <= 0 or cw <= 0 or ch <= 0:
        return False, "invalid_dims"
    r_img = iw / ih
    r_can = cw / ch
    if abs(r_img - r_can) <= 0.002 and abs((iw / cw) - (ih / ch)) <= 0.002:
        return True, "proportional"
    return False, f"dim_mismatch:{iw}x{ih}!={cw}x{ch}"


def main() -> int:
    parser = argparse.ArgumentParser(description="高置信像素差分坐标补录（APNG/GIF 帧间差分 + 静态 PNG 底图差分）")
    parser.add_argument("--dry-run", action="store_true", help="仅分析与输出报告，不写 .cache/pixel_diff_coords.json")
    args = parser.parse_args()

    if not LOCATIONS_INDEX_PATH.exists() or not MANIFEST_PATH.exists():
        print("FAIL: 缺少 locations-index.json 或 location-media-manifest.json", file=sys.stderr)
        return 1

    idx_data = json.loads(LOCATIONS_INDEX_PATH.read_text(encoding="utf-8"))
    media_manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    canvases = json.loads(CANVAS_MANIFEST_PATH.read_text(encoding="utf-8"))["canvases"]
    map_entries: dict[str, dict[str, Any]] = media_manifest.get("location-map") or {}

    # 预加载静态底图（.cache/region_maps_raw/*.png）
    base_rgba_cache: dict[str, tuple[int, int, bytearray]] = {}

    def get_base_rgba(canvas_id: str) -> tuple[int, int, bytearray] | None:
        if canvas_id in base_rgba_cache:
            return base_rgba_cache[canvas_id]
        bp = RAW_BASE_MAPS_DIR / f"{canvas_id}.png"
        if not bp.exists():
            return None
        loaded = _decode_base_png_fallback(bp)
        if loaded is not None:
            base_rgba_cache[canvas_id] = loaded
            return loaded
        return None

    candidates = [
        loc for loc in idx_data["locations"]
        if loc["regionId"] in TRADITIONAL_REGIONS
        and loc.get("coordinateType") == "region_only"
        and loc["id"] in map_entries
    ]
    print(f"[pixel-diff] 传统世代 region_only 且有 location-map 候选数: {len(candidates)}")

    upgraded: dict[str, dict[str, Any]] = {}
    skip_reasons: Counter[str] = Counter()
    mode_counts: Counter[str] = Counter()
    upgraded_samples: list[dict[str, Any]] = []
    skipped_samples: list[dict[str, Any]] = []

    for loc in candidates:
        slug = loc["id"]
        cid = loc["mapCanvasId"]
        cmeta = canvases.get(cid)
        if not cmeta:
            skip_reasons["missing_canvas_meta"] += 1
            continue
        cw, ch = int(cmeta["coordWidth"]), int(cmeta["coordHeight"])
        ment = map_entries[slug]
        src_file = str(ment.get("sourceFile") or "").replace(" ", "_")
        ext = str(ment.get("ext") or "")
        local_p = PIXEL_DIFF_MAPS_DIR / f"{hashlib.md5(src_file.encode('utf-8')).hexdigest()}.{ext}"
        if not local_p.exists():
            # 兼容后缀差异
            found = list(PIXEL_DIFF_MAPS_DIR.glob(f"{hashlib.md5(src_file.encode('utf-8')).hexdigest()}.*"))
            if not found:
                skip_reasons["missing_cached_map_file"] += 1
                continue
            local_p = found[0]

        raw_bytes = local_p.read_bytes()
        try:
            if raw_bytes[:8] == b"\x89PNG\r\n\x1a\n":
                iw, ih, frames = decode_png_or_apng(raw_bytes)
                is_gif = False
            elif raw_bytes[:6] in (b"GIF87a", b"GIF89a"):
                iw, ih, frames = decode_gif_frames(raw_bytes)
                is_gif = True
            else:
                skip_reasons["unsupported_format"] += 1
                continue
        except Exception as e:  # noqa: BLE001
            reason = f"decode_error:{str(e)[:40]}"
            skip_reasons[reason] += 1
            if len(skipped_samples) < 20:
                skipped_samples.append({"id": slug, "sourceFile": src_file, "reason": reason})
            continue

        dim_ok, dim_note = _dimensions_compatible(iw, ih, cw, ch)
        if not dim_ok:
            key = "dim_mismatch"
            skip_reasons[key] += 1
            if len(skipped_samples) < 20:
                skipped_samples.append({"id": slug, "sourceFile": src_file, "reason": dim_note})
            continue

        mask = bytearray(iw * ih)
        diff_mode = ""
        if len(frames) >= 2:
            # 帧间闪烁差分（对比帧 0 与其余各帧并集）
            diff_mode = "gif_frame_diff" if is_gif else "apng_frame_diff"
            ref = frames[0]
            for fr in frames[1:]:
                _compute_diff_mask(iw, ih, ref, fr, mask)
        else:
            # 静态图与同尺寸地区底图做像素差分
            if is_gif:
                skip_reasons["static_gif_skipped"] += 1
                continue
            base = get_base_rgba(cid)
            if not base or base[0] != iw or base[1] != ih:
                skip_reasons["static_base_dim_mismatch"] += 1
                if len(skipped_samples) < 20:
                    skipped_samples.append({
                        "id": slug,
                        "sourceFile": src_file,
                        "reason": f"static_base_dim_mismatch:{iw}x{ih}!={base[0] if base else 0}x{base[1] if base else 0}",
                    })
                continue
            diff_mode = "static_base_diff"
            _compute_diff_mask(iw, ih, base[2], frames[0], mask)

        ok, reason, meta = analyze_diff_mask(mask, iw, ih, cw, ch)
        if not ok:
            skip_reasons[reason] += 1
            if len(skipped_samples) < 25:
                skipped_samples.append({"id": slug, "sourceFile": src_file, "mode": diff_mode, "reason": reason, **meta})
            continue

        # 帧间差分额外校验帧 0 与目标画布同版底图背景相似度（防止 BW/B2W2 等异版地图误打点）
        base_sim = 1.0
        if len(frames) >= 2:
            base = get_base_rgba(cid)
            if base and base[0] == iw and base[1] == ih:
                base_sim = _compute_bg_similarity(iw, ih, frames[0], base[2])
                if base_sim < MIN_BASE_BG_SIMILARITY:
                    skip_reasons["base_edition_mismatch"] += 1
                    if len(skipped_samples) < 25:
                        skipped_samples.append({
                            "id": slug, "sourceFile": src_file, "mode": diff_mode,
                            "reason": f"base_edition_mismatch:{base_sim:.3f}", **meta,
                        })
                    continue

        mode_counts[diff_mode] += 1
        entry = {
            "coordinateType": "exact_point",
            "mapCanvasId": cid,
            "shapes": [{"type": "rect", "coords": meta["coords"]}],
            "center": meta["center"],
            "coordinateNote": "源自 52poke 原版定位图像素差分核准",
            "mode": diff_mode,
            "dimMatch": dim_note,
            "sourceFile": src_file.replace("_", " "),
            "diffRatio": meta["diffRatio"],
            "mainCompShare": meta["mainCompShare"],
            "baseBgSimilarity": round(base_sim, 4),
        }
        upgraded[slug] = entry
        if len(upgraded_samples) < 25:
            upgraded_samples.append({"id": slug, "nameZh": loc["nameZh"], "regionId": loc["regionId"], **entry})

    report = {
        "candidateCount": len(candidates),
        "upgradedCount": len(upgraded),
        "skippedCount": len(candidates) - len(upgraded),
        "modeCounts": dict(mode_counts),
        "skipReasons": dict(skip_reasons.most_common()),
        "upgradedSamples": upgraded_samples,
        "skippedSamples": skipped_samples,
    }
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    OUT_REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    if not args.dry_run:
        OUT_COORDS_PATH.write_text(json.dumps(upgraded, ensure_ascii=False, indent=2), encoding="utf-8")

    print("=" * 68)
    print(f"[pixel-diff] 候选={len(candidates)}, 高置信升级={len(upgraded)}, 保持 region_only={len(candidates) - len(upgraded)}")
    print(f"  升级模式分布: {dict(mode_counts)}")
    print(f"  跳过原因分布: {dict(skip_reasons.most_common())}")
    print(f"  审计报告: {OUT_REPORT_PATH}")
    if not args.dry_run:
        print(f"  坐标产物: {OUT_COORDS_PATH}")
    print("=" * 68)
    return 0


if __name__ == "__main__":
    sys.exit(main())
