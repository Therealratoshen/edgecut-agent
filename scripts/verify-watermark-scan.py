#!/usr/bin/env python3
"""
Test the foreign-watermark heuristic against real frames.

A brightness-only heuristic fired on a bright sunset sky, which is a false
positive on a perfectly good clip. A platform watermark is not just "a bright
corner" — it is a semi-transparent overlay of TEXT AND GRAPHICS, which means
high local edge density. A smooth sky has almost none.

This script measures both on real frames so the rule is fitted to evidence
rather than to intuition.
"""

import struct
import subprocess
import sys
import zlib
from pathlib import Path


def read_png(path):
    data = Path(path).read_bytes()
    pos, idat, w, h, ct = 8, b"", 0, 0, 0
    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        kind = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if kind == b"IHDR":
            w, h, _bd, ct = struct.unpack(">IIBB", chunk[:10])
        elif kind == b"IDAT":
            idat += chunk
        elif kind == b"IEND":
            break

    raw = zlib.decompress(idat)
    channels = {0: 1, 2: 3, 4: 2, 6: 4}[ct]
    stride = w * channels
    out = bytearray()
    prev = bytearray(stride)
    i = 0
    for _ in range(h):
        filt = raw[i]
        i += 1
        line = bytearray(raw[i : i + stride])
        i += stride
        if filt == 1:
            for x in range(channels, stride):
                line[x] = (line[x] + line[x - channels]) & 255
        elif filt == 2:
            for x in range(stride):
                line[x] = (line[x] + prev[x]) & 255
        elif filt == 3:
            for x in range(stride):
                a = line[x - channels] if x >= channels else 0
                line[x] = (line[x] + ((a + prev[x]) >> 1)) & 255
        elif filt == 4:
            for x in range(stride):
                a = line[x - channels] if x >= channels else 0
                b = prev[x]
                c = prev[x - channels] if x >= channels else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 255
        out += line
        prev = line
    return w, h, channels, bytes(out)


def luminance_grid(path):
    w, h, ch, px = read_png(path)
    grid = [[0.0] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            o = (y * w + x) * ch
            grid[y][x] = 0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2]
    return grid


def analyse(grid, w, h, label):
    """Brightness and edge density, per corner and for the whole frame."""
    def region_mean(x0, y0, x1, y1):
        vals = [grid[y][x] for y in range(y0, y1) for x in range(x0, x1)]
        return sum(vals) / len(vals)

    def edge_density(x0, y0, x1, y1):
        """Fraction of pixels with a strong horizontal or vertical neighbour
        difference. Text and graphics score high; a smooth sky scores low."""
        strong = 0
        total = 0
        for y in range(y0 + 1, y1 - 1):
            for x in range(x0 + 1, x1 - 1):
                gx = abs(grid[y][x + 1] - grid[y][x - 1])
                gy = abs(grid[y + 1][x] - grid[y - 1][x])
                total += 1
                if gx > 40 or gy > 40:
                    strong += 1
        return strong / total if total else 0.0

    cw = max(2, int(w * 0.22))
    chh = max(2, int(h * 0.22))

    frame_mean = region_mean(0, 0, w, h)
    frame_edge = edge_density(0, 0, w, h)

    corners = {
        "top-left": (0, 0, cw, chh),
        "top-right": (w - cw, 0, w, chh),
        "bottom-left": (0, h - chh, cw, h),
        "bottom-right": (w - cw, h - chh, w, h),
    }

    print(f"\n{label}")
    print(f"  frame mean brightness {frame_mean:.1f}, edge density {frame_edge:.3f}")
    for name, (x0, y0, x1, y1) in corners.items():
        cm = region_mean(x0, y0, x1, y1)
        ce = edge_density(x0, y0, x1, y1)
        ratio = cm / frame_mean if frame_mean else 1
        edge_ratio = ce / frame_edge if frame_edge else 1
        flag = ""
        if ratio >= 1.55 and ce >= frame_edge * 1.8:
            flag = "  <-- watermark"
        print(
            f"  {name:14} brightness {cm:6.1f} (x{ratio:.2f})   "
            f"edge {ce:.3f} (x{edge_ratio:.2f}){flag}"
        )


if __name__ == "__main__":
    base = Path("/tmp/ec_wm")
    base.mkdir(exist_ok=True)

    # CASE 1 — the raw camera clip (should NOT fire: no platform watermark)
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i",
         "/Users/filberthenrico/edgecut-agent/public/sample/sample-raw.mp4",
         "-frames:v", "1", str(base / "clean.png")],
        check=True,
    )

    # CASE 2 — a clip with a burned-in corner badge (should fire)
    # The camera clip's own "AI生成" badge sits in the top-left.
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i",
         "/Users/filberthenrico/edgecut-agent/public/sample/sample-raw.mp4",
         "-vf", "crop=1176:784:0:0,drawtext=fontfile=/Users/filberthenrico/edgecut-agent/public/fonts/Roboto-Bold.ttf:text='AI':fontcolor=white:fontsize=28:box=1:boxcolor=black@0.4:boxborderw=10:x=14:y=12",
         "-frames:v", "1", str(base / "badged.png")],
        check=True,
    )

    for name in ("clean.png", "badged.png"):
        path = base / name
        w, h, ch, px = read_png(path)
        grid = luminance_grid(path)
        analyse(grid, w, h, f"=== {name} ({w}x{h}) ===")
