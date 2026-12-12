#!/usr/bin/env python3
"""
Verify the text layout against the safe area, using real ffmpeg output.

The app's verifier measures ink on a black probe frame. This script does the
same thing offline with native ffmpeg, so the layout can be checked without a
browser in the loop.

Usage: python3 scripts/verify-layout.py
"""

import struct
import subprocess
import sys
import zlib
from pathlib import Path

WIDTH, HEIGHT = 1080, 1920
SAFE_PCT = 10
SAFE_X = round(WIDTH * SAFE_PCT / 100)
SAFE_Y = round(HEIGHT * SAFE_PCT / 100)
SAFE = (SAFE_X, SAFE_Y, WIDTH - SAFE_X * 2, HEIGHT - SAFE_Y * 2)

FONT = Path(__file__).resolve().parent.parent / "public" / "fonts" / "Roboto-Bold.ttf"


def read_png(path):
    """Minimal PNG decoder (RGB/RGBA, 8-bit)."""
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


def ink_bounds(path):
    w, h, ch, px = read_png(path)
    min_x, min_y, max_x, max_y = w, h, -1, -1
    total = 0
    outside = 0
    sx, sy, sw, sh = SAFE
    for y in range(h):
        row = y * w
        for x in range(w):
            o = (row + x) * ch
            if px[o] <= 40:
                continue
            total += 1
            if x < min_x:
                min_x = x
            if x > max_x:
                max_x = x
            if y < min_y:
                min_y = y
            if y > max_y:
                max_y = y
            if not (sx <= x <= sx + sw and sy <= y <= sy + sh):
                outside += 1
    if max_x < 0:
        return None, 0, 0
    return (min_x, min_y, max_x - min_x + 1, max_y - min_y + 1), total, outside


def run_case(name, x, y, size, text):
    """Render one text block on black and report where its ink landed."""
    out = f"/tmp/ec_layout_{name}.png"
    vf = (
        f"drawtext=fontfile={FONT}:text='{text}':fontcolor=white:"
        f"fontsize={size}:x={x}:y={y}"
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-f", "lavfi", "-i", f"color=c=black:s={WIDTH}x{HEIGHT}:d=0.04",
            "-frames:v", "1", "-vf", vf, out,
        ],
        check=True,
    )
    bounds, total, outside = ink_bounds(out)
    return bounds, total, outside


if __name__ == "__main__":
    print(f"safe area: x={SAFE[0]}..{SAFE[0]+SAFE[2]}  y={SAFE[1]}..{SAFE[1]+SAFE[3]}")
    print()

    # The blocks the app lays out for the demo plan.
    cases = [
        ("caption_top", 182 + 24 + 1, 232 + 14, 64, "PROMO CUMA 12 RIBU"),
        ("caption_centre", 163 + 24 + 1, 906 + 14, 64, "KOPI SUSU GULA AREN"),
        ("watermark", 719 + 18 + 1, 1650 + 8, 34, "Seraya Kopi"),
        ("disclosure", 218 + 18 + 1, 1676 + 8, 30, "Video ini dibuat dengan bantuan AI."),
    ]

    failed = False
    for name, x, y, size, text in cases:
        bounds, total, outside = run_case(name, x, y, size, text)
        if not bounds:
            print(f"{name:16} NO INK — the text did not render")
            failed = True
            continue
        bx, by, bw, bh = bounds
        inside = (
            bx >= SAFE[0]
            and by >= SAFE[1]
            and bx + bw <= SAFE[0] + SAFE[2]
            and by + bh <= SAFE[1] + SAFE[3]
        )
        pct = (outside / total * 100) if total else 0
        flag = "OK  " if inside else "FAIL"
        if not inside:
            failed = True
        print(
            f"{flag} {name:16} ink x={bx}..{bx+bw-1} y={by}..{by+bh-1} "
            f"({total}px, {pct:.1f}% outside)"
        )

    print()
    if failed:
        print("RESULT: some text falls outside the safe area")
        sys.exit(1)
    print("RESULT: every text block is inside the safe area")
