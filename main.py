#!/usr/bin/env python3
"""The Saturday Meridian - front-page image for Saturday 5 December 2026.

Python stdlib only (the grader has stdlib only: no PIL, no numpy).
Own bitmap font, own PNG encoder, own deterministic DEFLATE
(fixed Huffman + LZ77) - byte-identical output to gen.js.
No network. Validates the PNG, then writes it DIRECTLY to
MAKEFUN_OUTPUT_DIR/entry.png (default: this file's directory).
Nothing else is ever written to the output folder.
"""
import hashlib
import math
import os
import struct
import sys
import zlib

W = 1024
H = 1024
img = bytearray(W * H * 3)

# ---------------- palette ----------------
PAPER = [247, 243, 232]
INK = [26, 26, 26]
RED = [168, 32, 32]
NAVY = [24, 48, 88]
GOLD = [176, 132, 32]
SKY = [158, 196, 228]
SEA = [178, 208, 232]
LAND = [214, 204, 168]
LAND2 = [196, 190, 150]
GREY = [120, 120, 116]
LGREY = [205, 205, 200]
ORANGE = [224, 120, 32]
GREEN = [60, 120, 60]
TAN = [206, 178, 120]
BROWN = [120, 84, 48]
WHITE = [255, 255, 255]
CREAM = [255, 250, 235]
DARK = [40, 40, 40]
BLUSH = [232, 222, 205]
STEEL = [110, 130, 160]
YELLOW = [240, 200, 60]


def js_round(x):
    """JavaScript Math.round: halves round up (unlike Python round)."""
    return math.floor(x + 0.5)


# ---------------- canvas primitives ----------------
def set_px(x, y, c):
    if 0 <= x < W and 0 <= y < H:
        o = (y * W + x) * 3
        img[o] = c[0]
        img[o + 1] = c[1]
        img[o + 2] = c[2]


def fill_rect(x, y, w, h, c):
    x0 = max(0, x)
    y0 = max(0, y)
    x1 = min(W, x + w)
    y1 = min(H, y + h)
    if x1 <= x0 or y1 <= y0:
        return
    row = bytes(c) * (x1 - x0)
    for yy in range(y0, y1):
        o = (yy * W + x0) * 3
        img[o:o + (x1 - x0) * 3] = row


def hline(x, y, w, c):
    fill_rect(x, y, w, 1, c)


def vline(x, y, h, c):
    fill_rect(x, y, 1, h, c)


def rect(x, y, w, h, c):
    hline(x, y, w, c)
    hline(x, y + h - 1, w, c)
    vline(x, y, h, c)
    vline(x + w - 1, y, h, c)


def line(x0, y0, x1, y1, c):
    dx = abs(x1 - x0)
    dy = -abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    err = dx + dy
    while True:
        set_px(x0, y0, c)
        if x0 == x1 and y0 == y1:
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x0 += sx
        if e2 <= dx:
            err += dx
            y0 += sy


def fill_circle(cx, cy, r, c):
    for dy in range(-r, r + 1):
        dx = math.floor(math.sqrt(r * r - dy * dy))
        hline(cx - dx, cy + dy, 2 * dx + 1, c)


def circle(cx, cy, r, c):
    for a in range(0, 360, 2):
        t = a * math.pi / 180
        set_px(js_round(cx + r * math.cos(t)), js_round(cy + r * math.sin(t)), c)


def _edge(x0, y0, x1, y1, x, y):
    return (x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)


def fill_tri(x0, y0, x1, y1, x2, y2, c):
    min_x = max(0, min(x0, x1, x2))
    max_x = min(W - 1, max(x0, x1, x2))
    min_y = max(0, min(y0, y1, y2))
    max_y = min(H - 1, max(y0, y1, y2))
    d = _edge(x0, y0, x1, y1, x2, y2)
    for y in range(min_y, max_y + 1):
        for x in range(min_x, max_x + 1):
            a = _edge(x0, y0, x1, y1, x, y)
            b = _edge(x1, y1, x2, y2, x, y)
            cc = _edge(x2, y2, x0, y0, x, y)
            if (d >= 0 and a >= 0 and b >= 0 and cc >= 0) or \
               (d <= 0 and a <= 0 and b <= 0 and cc <= 0):
                set_px(x, y, c)


# ---------------- checksums ----------------
_CRC_TABLE = []
for _n in range(256):
    _c = _n
    for _k in range(8):
        _c = (0xEDB88320 ^ (_c >> 1)) if (_c & 1) else (_c >> 1)
    _CRC_TABLE.append(_c)


def crc32(buf):
    crc = 0xFFFFFFFF
    for b in buf:
        crc = _CRC_TABLE[(crc ^ b) & 0xFF] ^ (crc >> 8)
    return (crc ^ 0xFFFFFFFF) & 0xFFFFFFFF


def adler32(buf):
    a = 1
    b = 0
    for byte in buf:
        a = (a + byte) % 65521
        b = (b + a) % 65521
    return ((b << 16) | a) & 0xFFFFFFFF


# ---------------- deterministic DEFLATE (fixed Huffman + LZ77) ----------------
LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43,
            51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3,
             4, 4, 4, 4, 5, 5, 5, 5, 0]
DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257,
             385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289,
             16385, 24577]
DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8,
              9, 9, 10, 10, 11, 11, 12, 12, 13, 13]


class BitWriter:
    def __init__(self):
        self.bytes = bytearray()
        self.buf = 0
        self.cnt = 0

    def bit(self, b):
        self.buf |= (b & 1) << self.cnt
        self.cnt += 1
        if self.cnt == 8:
            self.bytes.append(self.buf)
            self.buf = 0
            self.cnt = 0

    def code(self, value, length):
        # Huffman code bits, MSB first
        for j in range(length - 1, -1, -1):
            self.bit((value >> j) & 1)

    def bits_le(self, value, count):
        # Extra bits, LSB first
        for k in range(count):
            self.bit((value >> k) & 1)

    def flush(self):
        if self.cnt > 0:
            self.bytes.append(self.buf)
            self.buf = 0
            self.cnt = 0


def lit_code(sym):
    if sym < 144:
        return (0x30 + sym, 8)
    if sym < 256:
        return (0x190 + (sym - 144), 9)
    if sym < 280:
        return (sym - 256, 7)
    return (0xC0 + (sym - 280), 8)


def deflate_fixed(data):
    w = BitWriter()
    w.bit(1)
    w.bits_le(1, 2)  # BFINAL=1, BTYPE=01 fixed Huffman (header fields LSB-first)
    n = len(data)
    head = [-1] * 32768
    prev = [-1] * n
    i = 0
    while i < n:
        best_len = 0
        best_dist = 0
        if i + 2 < n:
            h = ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 32767
            prev[i] = head[h]
            head[h] = i
            cand = prev[i]
            steps = 0
            while cand >= 0 and steps < 64:
                dist = i - cand
                if dist > 32768:
                    break
                length = 0
                while length < 258 and i + length < n and \
                        data[cand + length] == data[i + length]:
                    length += 1
                if length > best_len:
                    best_len = length
                    best_dist = dist
                    if length >= 258:
                        break
                cand = prev[cand]
                steps += 1
        if best_len >= 3:
            li = 0
            while li + 1 < len(LEN_BASE) and LEN_BASE[li + 1] <= best_len:
                li += 1
            lc = lit_code(257 + li)
            w.code(lc[0], lc[1])
            w.bits_le(best_len - LEN_BASE[li], LEN_EXTRA[li])
            di = 0
            while di + 1 < len(DIST_BASE) and DIST_BASE[di + 1] <= best_dist:
                di += 1
            w.code(di, 5)
            w.bits_le(best_dist - DIST_BASE[di], DIST_EXTRA[di])
            i += best_len
        else:
            lc = lit_code(data[i])
            w.code(lc[0], lc[1])
            i += 1
    end = lit_code(256)
    w.code(end[0], end[1])
    w.flush()
    return bytes(w.bytes)


# ---------------- PNG encoder ----------------
def _chunk(typ, data):
    td = typ + data
    return struct.pack('>I', len(data)) + td + struct.pack('>I', crc32(td))


def encode_png():
    raw = bytearray((W * 3 + 1) * H)
    for y in range(H):
        raw[y * (W * 3 + 1)] = 0  # filter: none
        raw[y * (W * 3 + 1) + 1:(y + 1) * (W * 3 + 1)] = img[y * W * 3:(y + 1) * W * 3]
    comp = deflate_fixed(bytes(raw))
    z = bytearray(2 + len(comp) + 4)
    z[0] = 0x78
    z[1] = 0x01
    z[2:2 + len(comp)] = comp
    ad = adler32(raw)
    z[2 + len(comp):2 + len(comp) + 4] = struct.pack('>I', ad)
    ihdr = struct.pack('>IIBBBBB', W, H, 8, 2, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', ihdr) +
            _chunk(b'IDAT', bytes(z)) + _chunk(b'IEND', b''))


def validate_png(png):
    """Walk the PNG: signature, IHDR 1024x1024, CRCs, IEND, no trailing data."""
    if len(png) < 8 or png[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('bad PNG signature')
    if len(png) > 1048576:
        raise ValueError('PNG over 1 MiB: %d bytes' % len(png))
    pos = 8
    seen = []
    idat = b''
    while True:
        if pos + 8 > len(png):
            raise ValueError('truncated chunk at %d' % pos)
        ln = struct.unpack('>I', png[pos:pos + 4])[0]
        typ = png[pos + 4:pos + 8]
        data = png[pos + 8:pos + 8 + ln]
        if len(data) != ln or pos + 12 + ln > len(png):
            raise ValueError('truncated chunk data: %s' % typ)
        crc = struct.unpack('>I', png[pos + 8 + ln:pos + 12 + ln])[0]
        if crc32(typ + data) != crc:
            raise ValueError('bad CRC in chunk %s' % typ)
        seen.append(typ)
        if typ == b'IHDR':
            w, h, depth, ctype = struct.unpack('>IIBB', data[:10])
            if (w, h, depth, ctype) != (1024, 1024, 8, 2):
                raise ValueError('bad IHDR: %dx%d depth %d type %d' % (w, h, depth, ctype))
        if typ == b'IDAT':
            idat += data
        if typ == b'IEND':
            if pos + 12 + ln != len(png):
                raise ValueError('trailing data after IEND')
            break
        pos += 12 + ln
    if b'IHDR' not in seen or b'IDAT' not in seen or b'IEND' not in seen:
        raise ValueError('missing required chunk: %s' % seen)
    # Independent decode of the image data (stdlib zlib): proves the stream is valid.
    raw = zlib.decompress(idat)
    if len(raw) != (W * 3 + 1) * H:
        raise ValueError('decoded size mismatch: %d' % len(raw))
    for y in range(H):
        if raw[y * (W * 3 + 1)] != 0:
            raise ValueError('unexpected filter byte on row %d' % y)
    return True


# ---------------- 5x7 bitmap font ----------------
# Each glyph: 7 rows, 5 bits each (bit 4 = leftmost pixel).
FONT = {
    ' ': [0, 0, 0, 0, 0, 0, 0],
    '!': [4, 4, 4, 4, 4, 0, 4],
    '"': [10, 10, 10, 0, 0, 0, 0],
    '#': [10, 10, 31, 10, 31, 10, 10],
    '$': [4, 15, 20, 14, 5, 30, 4],
    '%': [25, 26, 2, 4, 8, 11, 19],
    '&': [12, 18, 20, 8, 21, 18, 13],
    "'": [4, 4, 8, 0, 0, 0, 0],
    '’': [4, 4, 8, 0, 0, 0, 0],
    '(': [2, 4, 8, 8, 8, 4, 2],
    ')': [8, 4, 2, 2, 2, 4, 8],
    '*': [0, 4, 21, 14, 21, 4, 0],
    '+': [0, 4, 4, 31, 4, 4, 0],
    ',': [0, 0, 0, 0, 12, 4, 8],
    '-': [0, 0, 0, 14, 0, 0, 0],
    '—': [0, 0, 0, 31, 0, 0, 0],
    '.': [0, 0, 0, 0, 0, 12, 12],
    '/': [1, 2, 2, 4, 8, 8, 16],
    '0': [14, 17, 19, 21, 25, 17, 14],
    '1': [4, 12, 4, 4, 4, 4, 14],
    '2': [14, 17, 1, 6, 8, 16, 31],
    '3': [31, 2, 4, 2, 1, 17, 14],
    '4': [2, 6, 10, 18, 31, 2, 2],
    '5': [31, 16, 30, 1, 1, 17, 14],
    '6': [6, 8, 16, 30, 17, 17, 14],
    '7': [31, 1, 2, 4, 8, 8, 8],
    '8': [14, 17, 17, 14, 17, 17, 14],
    '9': [14, 17, 17, 15, 1, 2, 12],
    ':': [0, 12, 12, 0, 12, 12, 0],
    ';': [0, 12, 12, 0, 12, 4, 8],
    '<': [2, 4, 8, 16, 8, 4, 2],
    '=': [0, 0, 31, 0, 31, 0, 0],
    '>': [8, 4, 2, 1, 2, 4, 8],
    '?': [14, 17, 1, 2, 4, 0, 4],
    '@': [14, 17, 23, 21, 22, 16, 14],
    'A': [14, 17, 17, 31, 17, 17, 17],
    'B': [30, 17, 17, 30, 17, 17, 30],
    'C': [14, 17, 16, 16, 16, 17, 14],
    'D': [30, 17, 17, 17, 17, 17, 30],
    'E': [31, 16, 16, 30, 16, 16, 31],
    'F': [31, 16, 16, 30, 16, 16, 16],
    'G': [14, 17, 16, 23, 17, 17, 15],
    'H': [17, 17, 17, 31, 17, 17, 17],
    'I': [14, 4, 4, 4, 4, 4, 14],
    'J': [7, 2, 2, 2, 2, 18, 12],
    'K': [17, 18, 20, 24, 20, 18, 17],
    'L': [16, 16, 16, 16, 16, 16, 31],
    'M': [17, 27, 21, 21, 17, 17, 17],
    'N': [17, 25, 21, 19, 17, 17, 17],
    'O': [14, 17, 17, 17, 17, 17, 14],
    'P': [30, 17, 17, 30, 16, 16, 16],
    'Q': [14, 17, 17, 17, 21, 18, 13],
    'R': [30, 17, 17, 30, 20, 18, 17],
    'S': [15, 16, 16, 14, 1, 1, 30],
    'T': [31, 4, 4, 4, 4, 4, 4],
    'U': [17, 17, 17, 17, 17, 17, 14],
    'V': [17, 17, 17, 17, 17, 10, 4],
    'W': [17, 17, 17, 21, 21, 21, 10],
    'X': [17, 17, 10, 4, 10, 17, 17],
    'Y': [17, 17, 10, 4, 4, 4, 4],
    'Z': [31, 1, 2, 4, 8, 16, 31],
    '[': [14, 8, 8, 8, 8, 8, 14],
    '\\': [16, 8, 8, 4, 2, 2, 1],
    ']': [14, 2, 2, 2, 2, 2, 14],
    '^': [4, 10, 17, 0, 0, 0, 0],
    '_': [0, 0, 0, 0, 0, 0, 31],
    '`': [4, 4, 8, 0, 0, 0, 0],
    'a': [0, 0, 14, 1, 15, 17, 15],
    'b': [16, 16, 30, 17, 17, 17, 30],
    'c': [0, 0, 14, 16, 16, 17, 14],
    'd': [1, 1, 15, 17, 17, 17, 15],
    'e': [0, 0, 14, 17, 31, 16, 14],
    'f': [6, 8, 8, 30, 8, 8, 8],
    'g': [0, 15, 17, 17, 15, 1, 14],
    'h': [16, 16, 30, 17, 17, 17, 17],
    'i': [4, 0, 12, 4, 4, 4, 14],
    'j': [2, 0, 6, 2, 2, 18, 12],
    'k': [16, 16, 18, 20, 24, 20, 18],
    'l': [12, 4, 4, 4, 4, 4, 14],
    'm': [0, 0, 26, 21, 21, 21, 21],
    'n': [0, 0, 30, 17, 17, 17, 17],
    'o': [0, 0, 14, 17, 17, 17, 14],
    'p': [0, 0, 30, 17, 17, 30, 16],
    'q': [0, 0, 15, 17, 17, 15, 1],
    'r': [0, 0, 22, 25, 16, 16, 16],
    's': [0, 0, 15, 16, 14, 1, 30],
    't': [8, 8, 28, 8, 8, 8, 6],
    'u': [0, 0, 17, 17, 17, 19, 13],
    'v': [0, 0, 17, 17, 17, 10, 4],
    'w': [0, 0, 17, 21, 21, 21, 10],
    'x': [0, 0, 17, 10, 4, 10, 17],
    'y': [0, 0, 17, 17, 15, 1, 14],
    'z': [0, 0, 31, 2, 4, 8, 31],
    '{': [6, 8, 8, 28, 8, 8, 6],
    '|': [4, 4, 4, 4, 4, 4, 4],
    '}': [12, 2, 2, 7, 2, 2, 12],
    '~': [0, 0, 9, 22, 0, 0, 0],
    '•': [0, 4, 14, 14, 14, 4, 0],
    '£': [2, 4, 14, 8, 28, 8, 30],
    '°': [4, 10, 4, 0, 0, 0, 0],
}


# ---------------- text ----------------
def text_width(s, scale):
    return len(s) * 6 * scale


def draw_text(s, x, y, scale, c):
    cx = x
    for ch in s:
        g = FONT.get(ch, FONT[' '])
        for r in range(7):
            row = g[r]
            for col in range(5):
                if (row >> (4 - col)) & 1:
                    fill_rect(cx + col * scale, y + r * scale, scale, scale, c)
        cx += 6 * scale


def draw_text_centered(s, cx, y, scale, c):
    draw_text(s, cx - text_width(s, scale) // 2, y, scale, c)


def wrap_text(s, max_w, scale):
    cw = 6 * scale
    max_chars = max(1, max_w // cw)
    words = s.split(' ')
    lines = []
    cur = ''
    for wd in words:
        if len(wd) > max_chars:
            if cur:
                lines.append(cur)
                cur = ''
            rest = wd
            while len(rest) > max_chars:
                lines.append(rest[:max_chars])
                rest = rest[max_chars:]
            cur = rest
            continue
        trial = (cur + ' ' + wd) if cur else wd
        if len(trial) <= max_chars:
            cur = trial
        else:
            lines.append(cur)
            cur = wd
    if cur:
        lines.append(cur)
    return lines


def draw_wrapped(s, x, y, max_w, scale, c, line_h, max_lines=None):
    lines = wrap_text(s, max_w, scale)
    if max_lines is not None:
        lines = lines[:max_lines]
    for i, ln in enumerate(lines):
        draw_text(ln, x, y + i * line_h, scale, c)
    return len(lines)


# ---------------- illustrated scenes ----------------
def burst(cx, cy, r, c1, c2):
    fill_circle(cx, cy, r, c1)
    for k in range(8):
        a = k * math.pi / 4
        x2 = js_round(cx + (r + 8) * math.cos(a))
        y2 = js_round(cy + (r + 8) * math.sin(a))
        fill_tri(cx, cy, x2, y2,
                 js_round(cx + (r + 8) * math.cos(a + 0.35)),
                 js_round(cy + (r + 8) * math.sin(a + 0.35)), c2)
    fill_circle(cx, cy, max(3, int(r * 0.55)), c2)


def smoke(cx, cy, r, c):
    fill_circle(cx, cy, r, c)
    fill_circle(cx + r, cy - 3, int(r * 0.8), c)
    fill_circle(cx - r, cy - 2, int(r * 0.7), c)


def scene_blast(x, y, w, h):
    fill_rect(x, y, w, h, [214, 222, 232])
    fill_rect(x, y + int(h * 0.72), w, h - int(h * 0.72), [150, 148, 138])
    fill_rect(x + int(w * 0.08), y + int(h * 0.52), int(w * 0.6), int(h * 0.22), [96, 98, 104])
    fill_rect(x + int(w * 0.14), y + int(h * 0.58), 4, int(h * 0.16), [70, 72, 78])
    fill_rect(x + int(w * 0.26), y + int(h * 0.58), 4, int(h * 0.16), [70, 72, 78])
    fill_rect(x + int(w * 0.38), y + int(h * 0.58), 4, int(h * 0.16), [70, 72, 78])
    fill_circle(x + int(w * 0.52), y + int(h * 0.52), int(w * 0.07), [120, 122, 128])
    fill_rect(x + int(w * 0.72), y + int(h * 0.34), int(w * 0.05), int(h * 0.4), [110, 112, 118])
    fill_rect(x + int(w * 0.70), y + int(h * 0.30), int(w * 0.09), int(h * 0.05), [90, 92, 98])
    burst(x + int(w * 0.74), y + int(h * 0.24), int(w * 0.09), YELLOW, ORANGE)
    smoke(x + int(w * 0.60), y + int(h * 0.16), int(w * 0.05), GREY)
    smoke(x + int(w * 0.86), y + int(h * 0.12), int(w * 0.04), GREY)
    line(x, y + int(h * 0.72), x + w, y + int(h * 0.72), DARK)


def scene_court(x, y, w, h):
    fill_rect(x, y, w, h, [216, 224, 236])
    fill_rect(x, y + int(h * 0.78), w, h - int(h * 0.78), [170, 168, 158])
    fill_tri(x + int(w * 0.14), y + int(h * 0.42), x + int(w * 0.86), y + int(h * 0.42),
             x + int(w * 0.5), y + int(h * 0.18), [232, 228, 218])
    fill_rect(x + int(w * 0.14), y + int(h * 0.42), int(w * 0.72), int(h * 0.36), [240, 236, 226])
    for k in range(4):
        cx = x + int(w * (0.22 + k * 0.18))
        fill_rect(cx, y + int(h * 0.46), int(w * 0.05), int(h * 0.30), WHITE)
    fill_rect(x + int(w * 0.42), y + int(h * 0.56), int(w * 0.16), int(h * 0.20), [60, 60, 64])
    fill_rect(x + int(w * 0.10), y + int(h * 0.78), int(w * 0.8), 3, LGREY)
    fill_rect(x + int(w * 0.06), y + int(h * 0.82), int(w * 0.88), 3, LGREY)
    fill_rect(x + int(w * 0.68), y + int(h * 0.86), int(w * 0.22), 3, BROWN)
    fill_rect(x + int(w * 0.86), y + int(h * 0.80), int(w * 0.06), int(h * 0.10), BROWN)


def scene_mine(x, y, w, h):
    fill_rect(x, y, w, h, [226, 214, 178])
    fill_tri(x, y + int(h * 0.5), x + int(w * 0.3), y + int(h * 0.5),
             x + int(w * 0.15), y + int(h * 0.14), [150, 118, 84])
    fill_tri(x + int(w * 0.24), y + int(h * 0.5), x + int(w * 0.62), y + int(h * 0.5),
             x + int(w * 0.44), y + int(h * 0.08), [132, 102, 70])
    fill_tri(x + int(w * 0.58), y + int(h * 0.5), x + w, y + int(h * 0.5),
             x + int(w * 0.82), y + int(h * 0.2), [150, 118, 84])
    fill_rect(x + int(w * 0.3), y + int(h * 0.52), int(w * 0.4), int(h * 0.26), [96, 74, 52])
    fill_rect(x + int(w * 0.34), y + int(h * 0.56), int(w * 0.32), 3, [120, 96, 66])
    fill_rect(x + int(w * 0.38), y + int(h * 0.64), int(w * 0.24), 3, [120, 96, 66])
    fill_tri(x + int(w * 0.06), y + int(h * 0.82), x + int(w * 0.18), y + int(h * 0.82),
             x + int(w * 0.12), y + int(h * 0.66), [240, 236, 220])
    fill_tri(x + int(w * 0.76), y + int(h * 0.82), x + int(w * 0.9), y + int(h * 0.82),
             x + int(w * 0.83), y + int(h * 0.68), [240, 236, 220])
    fill_rect(x + int(w * 0.74), y + int(h * 0.84), int(w * 0.2), int(h * 0.08), [70, 70, 74])
    fill_circle(x + int(w * 0.78), y + int(h * 0.94), 3, DARK)
    fill_circle(x + int(w * 0.9), y + int(h * 0.94), 3, DARK)
    line(x, y + int(h * 0.5), x + w, y + int(h * 0.5), [120, 96, 66])


def scene_gavel(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    fill_rect(x + 8, y + h - 16, w - 16, 5, BROWN)
    line(x + 14, y + 18, x + w - 14, y + 34, BROWN)
    fill_rect(x + w - 26, y + 12, 16, 12, BROWN)
    fill_rect(x + 12, y + 30, 12, 8, BROWN)
    fill_rect(x + 26, y + 40, 8, 8, GOLD)


def scene_bank(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    fill_tri(x + 6, y + 12, x + w - 6, y + 12, x + w // 2, y + 2, NAVY)
    fill_rect(x + 6, y + 14, w - 12, 4, NAVY)
    for k in range(3):
        fill_rect(x + 10 + k * 16, y + 20, 6, h - 34, WHITE)
    fill_rect(x + 6, y + h - 16, w - 12, 4, NAVY)
    fill_rect(x + 4, y + h - 10, w - 8, 3, NAVY)


def scene_car(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    fill_rect(x + 8, y + 28, w - 16, 14, [40, 90, 160])
    fill_rect(x + 16, y + 16, w - 32, 14, [40, 90, 160])
    fill_rect(x + 20, y + 18, 10, 10, SKY)
    fill_rect(x + 32, y + 18, 10, 10, SKY)
    fill_circle(x + 16, y + 44, 6, DARK)
    fill_circle(x + w - 16, y + 44, 6, DARK)
    fill_circle(x + 16, y + 44, 2, LGREY)
    fill_circle(x + w - 16, y + 44, 2, LGREY)
    line(x + 4, y + 52, x + w - 4, y + 52, GREY)


def scene_crown(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    fill_rect(x + 10, y + 26, w - 20, 20, GOLD)
    fill_tri(x + 10, y + 26, x + 20, y + 26, x + 12, y + 10, GOLD)
    fill_tri(x + 20, y + 26, x + 30, y + 26, x + 25, y + 8, GOLD)
    fill_tri(x + 30, y + 26, x + 40, y + 26, x + 38, y + 10, GOLD)
    fill_tri(x + 40, y + 26, x + w - 10, y + 26, x + w - 12, y + 10, GOLD)
    fill_circle(x + 12, y + 9, 2, RED)
    fill_circle(x + 25, y + 7, 2, RED)
    fill_circle(x + 38, y + 9, 2, RED)
    fill_circle(x + w - 12, y + 9, 2, RED)
    fill_circle(x + w // 2, y + 36, 3, RED)
    fill_rect(x + 8, y + 48, w - 16, 4, GOLD)


def scene_boat(x, y, w, h):
    fill_rect(x, y, w, h, SEA)
    fill_tri(x + 10, y + 34, x + w - 10, y + 34, x + w // 2, y + 52, [120, 70, 40])
    fill_rect(x + 12, y + 30, w - 24, 5, [140, 84, 48])
    line(x + w // 2, y + 10, x + w // 2, y + 32, BROWN)
    fill_tri(x + w // 2, y + 10, x + w // 2, y + 30, x + w - 12, y + 28, WHITE)
    for k in range(3):
        wy = y + 58 + k * 5
        line(x + 4 + k * 3, wy, x + w - 8 - k * 3, wy, WHITE)


def scene_missile(x, y, w, h):
    fill_rect(x, y, w, h, [214, 222, 232])
    line(x + 12, y + h - 12, x + w - 16, y + 12, GREY)
    fill_tri(x + w - 16, y + 12, x + w - 26, y + 20, x + w - 22, y + 8, RED)
    burst(x + 14, y + h - 14, 7, YELLOW, ORANGE)
    smoke(x + 22, y + h - 22, 4, GREY)
    fill_circle(x + 8, y + 8, 3, GOLD)


def scene_shield(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    fill_rect(x + 14, y + 8, w - 28, 26, [40, 90, 160])
    fill_tri(x + 14, y + 34, x + w - 14, y + 34, x + w // 2, y + 54, [40, 90, 160])
    line(x + 20, y + 24, x + 26, y + 32, WHITE)
    line(x + 26, y + 32, x + 40, y + 16, WHITE)


def scene_island(x, y, w, h):
    fill_rect(x, y, w, h, SEA)
    fill_circle(x + w - 12, y + 10, 6, YELLOW)
    fill_rect(x + w // 2 - 8, y + 34, w - 8, 12, [150, 130, 80])
    line(x + w // 2, y + 36, x + w // 2, y + 14, BROWN)
    line(x + w // 2, y + 16, x + 12, y + 8, GREEN)
    line(x + w // 2, y + 16, x + w - 10, y + 8, GREEN)
    line(x + w // 2, y + 20, x + 14, y + 16, GREEN)
    line(x + w // 2, y + 20, x + w - 12, y + 16, GREEN)
    line(x + 4, y + 52, x + w - 4, y + 52, WHITE)
    line(x + 8, y + 58, x + w - 8, y + 58, WHITE)


def scene_scales(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    vline(x + w // 2, y + 8, 44, BROWN)
    hline(x + 8, y + 12, w - 16, BROWN)
    line(x + 10, y + 12, x + 6, y + 30, BROWN)
    line(x + 10, y + 12, x + 14, y + 30, BROWN)
    line(x + w - 10, y + 12, x + w - 14, y + 30, BROWN)
    line(x + w - 10, y + 12, x + w - 6, y + 30, BROWN)
    fill_tri(x + 2, y + 30, x + 18, y + 30, x + 10, y + 38, GOLD)
    fill_tri(x + w - 18, y + 30, x + w - 2, y + 30, x + w - 10, y + 38, GOLD)
    fill_rect(x + w // 2 - 10, y + 52, 20, 4, BROWN)
    fill_circle(x + w // 2, y + 8, 3, GOLD)


def scene_explosion(x, y, w, h):
    fill_rect(x, y, w, h, [214, 222, 232])
    burst(x + w // 2, y + h // 2 - 4, 12, YELLOW, ORANGE)
    smoke(x + 12, y + 12, 5, GREY)
    smoke(x + w - 14, y + 14, 4, GREY)
    fill_rect(x + 8, y + h - 14, w - 16, 8, [96, 98, 104])


def scene_chart(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    line(x + 8, y + 8, x + 8, y + h - 10, INK)
    line(x + 8, y + h - 10, x + w - 6, y + h - 10, INK)
    line(x + 12, y + 18, x + 22, y + 26, RED)
    line(x + 22, y + 26, x + 32, y + 22, RED)
    line(x + 32, y + 22, x + 44, y + 40, RED)
    line(x + 44, y + 40, x + 52, y + 50, RED)
    fill_tri(x + 52, y + 50, x + 44, y + 50, x + 52, y + 42, RED)
    draw_text('$', x + 10, y + 4, 1, RED)


def scene_flags(x, y, w, h):
    fill_rect(x, y, w, h, BLUSH)
    line(x + 12, y + 8, x + 12, y + 52, BROWN)
    line(x + w - 12, y + 8, x + w - 12, y + 52, BROWN)
    fill_rect(x + 12, y + 8, 20, 14, [140, 30, 60])
    fill_rect(x + 12, y + 12, 20, 2, WHITE)
    fill_rect(x + w - 32, y + 8, 20, 14, [40, 60, 140])
    for k in range(3):
        fill_rect(x + w - 32, y + 10 + k * 4, 20, 1, WHITE)
    fill_rect(x + 6, y + 52, w - 12, 4, BROWN)
    draw_text('US', x + w - 28, y + 24, 1, NAVY)


# ---------------- content ----------------
HEROES = [
    {'scene': scene_blast, 'kicker': 'SAROV, RUSSIA',
     'head': "BLAST AT RUSSIA'S NUCLEAR CENTRE KILLS FIVE",
     'body': 'Fire at Sarov weapons lab; officials say radiation normal.'},
    {'scene': scene_court, 'kicker': 'WASHINGTON',
     'head': 'BOLTON GETS SIX MONTHS OVER CLASSIFIED MEMOIR',
     'body': 'Ex-Trump adviser, 78, jailed for keeping secrets for his book.'},
    {'scene': scene_mine, 'kicker': 'BALOCHISTAN, PAKISTAN',
     'head': 'HOSTAGES SEIZED AT PAKISTAN COPPER MINE',
     'body': "Militants hit Barrick's Reko Diq camp; rescue operation under way."},
]
GRID = [
    {'scene': scene_gavel, 'kicker': 'FORT HOOD, TEXAS',
     'head': 'SUPREME COURT CLEARS ARMY EXECUTION',
     'body': 'Nidal Hasan set for firing squad at 1 p.m. CST Saturday.'},
    {'scene': scene_bank, 'kicker': 'NEW DELHI', 'head': 'INDIA RAISES RATES TO 6%',
     'body': 'Reserve Bank hikes repo rate 50 bps to tame inflation.'},
    {'scene': scene_car, 'kicker': 'BEIJING', 'head': 'TESLA FSD LAUNCHES IN CHINA',
     'body': 'Driver-assist system debuts as Level 2.'},
    {'scene': scene_crown, 'kicker': 'LONDON', 'head': 'KING CHARLES SETS 10 AI RULES',
     'body': 'Tech giants agree principles on AI risks.'},
    {'scene': scene_boat, 'kicker': 'TUNIS', 'head': '23 MIGRANTS DIE OFF TUNISIA',
     'body': 'Boat sinks; 15 rescued, search under way.'},
    {'scene': scene_missile, 'kicker': 'KYIV', 'head': 'MISSILE ATTACK KILLS 2 IN KYIV',
     'body': 'Friday-evening strike wounds at least 11.'},
    {'scene': scene_shield, 'kicker': 'RIYADH', 'head': 'SAUDI DOWNS HOUTHI MISSILE',
     'body': 'Intercept over Riyadh region; alert lifted.'},
    {'scene': scene_island, 'kicker': 'PAPUA', 'head': 'PAPUA UNREST TOLL RISES TO 62',
     'body': 'Deaths mount after independence anniversary.'},
    {'scene': scene_scales, 'kicker': 'MADAGASCAR', 'head': 'WARRANT FOR EX-PRESIDENT',
     'body': 'Rajoelina wanted over terror financing.'},
    {'scene': scene_explosion, 'kicker': 'BEIRUT', 'head': 'GRENADE HURTS 3 IN LEBANON',
     'body': 'Soldiers injured amid Hezbollah protests.'},
    {'scene': scene_chart, 'kicker': 'NEW YORK', 'head': 'BITCOIN SLIPS BELOW $50,000',
     'body': 'Markets slide as Nvidia tumbles on AI worries.'},
    {'scene': scene_flags, 'kicker': 'DOHA', 'head': 'VANCE IN GULF FOR IRAN TALKS',
     'body': 'Iran president says Tehran ready for dialogue.'},
]
NUMBERS = [
    ['5', 'STAFF KILLED', 'SAROV BLAST'],
    ['6 MO', 'BOLTON PRISON', 'SENTENCE'],
    ['62', 'DEAD IN', 'PAPUA UNREST'],
    ['23', 'MIGRANTS DEAD', 'OFF TUNISIA'],
    ['50 BPS', 'RBI RATE HIKE', 'TO 6%'],
    ['65 YRS', 'SINCE LAST ARMY', 'EXECUTION'],
]
REGIONS = [['EUROPE', 9], ['MIDDLE EAST', 7], ['ASIA', 11], ['AFRICA', 3],
           ['AMERICAS', 10], ['OCEANIA', 1], ['WORLD', 3]]
ALSO = [
    'Trump pardons jazz legend Billie Holiday, 80 years on',
    'Trump defends Nvidia chief Huang after Senate grilling',
    'Putin unlikely at Florida G20; Lavrov to lead Russia',
    'Latin America: "we have the merit" to head the UN',
    'Chess: Gukesh, Sindarov draw Game 9 in 41 moves',
    'Gagan Narang takes over as Indian Olympic chief',
    'Cheetah gives birth to four cubs at Kuno Park',
    'Cuba condemns leaflet drop over Havana',
    'Russell Brand appeals rape conviction',
    "Abby Choi's ex-husband convicted of her murder",
    'Italy races to meet quantum-safe deadline',
    'Russia expands military sites near Finland',
    'Iran-linked hackers steal US inmate data',
    'Chinese-linked hackers hit US agencies, NYT says',
    'UN to extend support for US deportees in Cameroon',
    'Qatar emir and Trump discuss Gaza, maritime security',
    'Platini sues FIFA for EUR 50m over derailed bid',
    'Berri distances himself from Hezbollah',
    'WMO: powerful El Nino could continue into 2027',
    'Germany summons Russia envoy over Kyiv embassy hit',
    'Syria will not pay old Assad debts to Russia, Iran',
    'Joshua Wong appeals 10-year Hong Kong sentence',
    'Winter rain floods displacement camps in Gaza',
    'Sheikh Hasina plans return home in early December',
    'US military sets new off-base rules after Okinawa case',
    'Reviews find Anthropic, OpenAI labs open to hackers',
    'Amarinder Singh back in Congress, vows Punjab fight',
    'Mamata apologises to Bengal voters, warns INDIA bloc',
    'World Soil Day and International Volunteer Day today',
]
TIMELINE = [
    '23:00 UTC* India morning headlines: Beirut, Vance',
    '23:54 UTC* Reuters wires Sarov, Bolton, Reko Diq',
    '00:00 UTC Saturday 5 December 2026 begins',
    "01:06 UTC This page's snapshot taken",
    'Early Sat Saudi downs Houthi missile over Riyadh',
    '19:00 UTC Fort Hood execution due (1 p.m. CST)',
]
MAP_DOTS = [
    [385, 20, '1'], [88, 38, '2'], [395, 52, '3'], [78, 58, '4'], [420, 44, '5'],
    [448, 30, '6'], [296, 20, '7'], [312, 44, '8'], [332, 24, '9'], [368, 52, '10'],
]


# ---------------- layout ----------------
def draw_page():
    fill_rect(0, 0, W, H, PAPER)
    rect(3, 3, W - 6, H - 6, INK)
    rect(7, 7, W - 14, H - 14, INK)

    # Masthead
    draw_text_centered('The Saturday Meridian', 512, 12, 6, NAVY)
    hline(12, 60, W - 24, INK)
    hline(12, 63, W - 24, INK)
    # Date line
    draw_text_centered('SATURDAY 5 DECEMBER 2026', 512, 72, 4, RED)
    draw_text_centered('Every story happened, or was first reported, on this one day.',
                       512, 104, 1, INK)
    # Count line
    draw_text_centered('44 STORIES • 6 CONTINENTS • ONE DAY', 512, 120, 2, INK)
    # Region bar
    for i, (name, count) in enumerate(REGIONS):
        x = 8 + i * 144
        fill_rect(x, 138, 144, 18, [238, 234, 222] if i % 2 else PAPER)
        rect(x, 138, 144, 18, INK)
        draw_text_centered('%s %d' % (name, count), x + 72, 143, 1, INK)
    # Day in Numbers
    for i, num in enumerate(NUMBERS):
        x = 8 + i * 168
        fill_rect(x, 162, 166, 46, [232, 238, 244])
        rect(x, 162, 166, 46, INK)
        draw_text_centered(num[0], x + 83, 167, 3, NAVY)
        draw_text_centered(num[1], x + 83, 191, 1, INK)
        draw_text_centered(num[2], x + 83, 200, 1, INK)
    # Heroes
    for i, hero in enumerate(HEROES):
        x = 8 + i * 339
        y = 214
        fill_rect(x, y, 330, 176, WHITE)
        rect(x, y, 330, 176, INK)
        hero['scene'](x + 1, y + 1, 328, 98)
        draw_text(hero['kicker'], x + 8, y + 104, 1, RED)
        draw_wrapped(hero['head'], x + 8, y + 116, 314, 2, INK, 16, 2)
        draw_wrapped(hero['body'], x + 8, y + 152, 314, 1, INK, 9, 2)
    # Grid: 12 cells, 4 x 3
    for i, cell in enumerate(GRID):
        col = i % 4
        row = i // 4
        x = 8 + col * 252
        y = 398 + row * 84
        fill_rect(x, y, 244, 80, PAPER)
        rect(x, y, 244, 80, INK)
        cell['scene'](x + 4, y + 4, 60, 72)
        draw_text(cell['kicker'], x + 70, y + 5, 1, RED)
        draw_wrapped(cell['head'], x + 70, y + 16, 170, 1, INK, 9, 2)
        draw_wrapped(cell['body'], x + 70, y + 36, 170, 1, INK, 9, 3)
    # Map + timeline headers
    draw_text('WHERE IT HAPPENED', 8, 652, 2, NAVY)
    draw_text('BY THE CLOCK — UTC', 616, 652, 2, NAVY)
    # Schematic world map
    fill_rect(8, 670, 600, 110, SEA)
    rect(8, 670, 600, 110, INK)
    blobs = [
        [70, 28, 24], [115, 40, 20], [55, 50, 14], [95, 60, 12],
        [150, 78, 14], [165, 92, 9],
        [300, 22, 12], [322, 28, 9], [290, 38, 8],
        [315, 58, 18], [330, 76, 11], [300, 72, 9],
        [400, 28, 26], [450, 40, 18], [410, 58, 14], [470, 62, 12], [440, 78, 10],
        [495, 88, 11],
    ]
    for b in blobs:
        fill_circle(8 + b[0], 670 + b[1], b[2], LAND)
    for d in MAP_DOTS:
        fill_circle(8 + d[0], 670 + d[1], 8, RED)
        draw_text(d[2], 8 + d[0] - text_width(d[2], 1) // 2, 670 + d[1] - 3, 1, WHITE)
    draw_text('1 SAROV  2 WASHINGTON  3 BALOCHISTAN  4 FORT HOOD  5 NEW DELHI',
              8, 784, 1, INK)
    draw_text('6 BEIJING  7 LONDON  8 TUNIS  9 KYIV  10 RIYADH', 8, 793, 1, INK)
    # Timeline
    for i, t in enumerate(TIMELINE):
        draw_text(t, 616, 670 + i * 13, 1, INK)
    draw_text('*23:xx UTC Friday = Saturday morning in India (IST).', 616, 756, 1, GREY)
    draw_text('All times UTC unless noted.', 616, 765, 1, GREY)
    # Also on Saturday
    draw_text('ALSO ON SATURDAY', 8, 806, 2, NAVY)
    hline(8, 824, 1000, INK)
    for i, item in enumerate(ALSO):
        col = 0 if i < 15 else 1
        row = i if i < 15 else i - 15
        x = 8 if col == 0 else 520
        draw_text('%d.' % (i + 1), x, 828 + row * 8, 1, RED)
        draw_text(item, x + 18, 828 + row * 8, 1, INK)
    # Footer
    hline(8, 950, 1000, INK)
    draw_text('Sources: BBC, Reuters, AP, AFP, Al Jazeera, The Hindu, WSJ, NDTV, '
              'Jagran Josh, Studmentor, Newsmriti, SimpleLife.news, Cricbuzz.',
              8, 956, 1, INK)
    draw_wrapped("Date check: 4 Dec stories left out — Kim Jong Un's China visit, "
                 'UN $2.8bn hunger appeal, Nvidia Senate hearing, 63 Trump pardons, '
                 'Senegal boat tragedy, Cape Town funeral probe, Corum quake, Nobel '
                 'chair ousted, UAE quitting the Quad. Only their 5 Dec follow-ups '
                 'appear here. Fort Hood: clearance and scheduled time reported; '
                 'the execution is later today.',
                 8, 966, 1000, 1, GREY, 9, 3)
    draw_text_centered('THE SATURDAY MERIDIAN — SATURDAY 5 DECEMBER 2026', 512, 994, 1, GREY)


def check_font_coverage():
    """Fail loudly if any character the page uses has no glyph (else it would
    silently render as a blank). Covers every content string + fixed labels."""
    strings = [
        'The Saturday Meridian', 'SATURDAY 5 DECEMBER 2026',
        'Every story happened, or was first reported, on this one day.',
        '44 STORIES • 6 CONTINENTS • ONE DAY',
        'WHERE IT HAPPENED', 'BY THE CLOCK — UTC', 'ALSO ON SATURDAY',
        '1 SAROV  2 WASHINGTON  3 BALOCHISTAN  4 FORT HOOD  5 NEW DELHI',
        '6 BEIJING  7 LONDON  8 TUNIS  9 KYIV  10 RIYADH',
        '*23:xx UTC Friday = Saturday morning in India (IST).',
        'All times UTC unless noted.',
        'Sources: BBC, Reuters, AP, AFP, Al Jazeera, The Hindu, WSJ, NDTV, '
        'Jagran Josh, Studmentor, Newsmriti, SimpleLife.news, Cricbuzz.',
        "Date check: 4 Dec stories left out — Kim Jong Un's China visit, "
        'UN $2.8bn hunger appeal, Nvidia Senate hearing, 63 Trump pardons, '
        'Senegal boat tragedy, Cape Town funeral probe, Corum quake, Nobel '
        'chair ousted, UAE quitting the Quad. Only their 5 Dec follow-ups '
        'appear here. Fort Hood: clearance and scheduled time reported; '
        'the execution is later today.',
        'THE SATURDAY MERIDIAN — SATURDAY 5 DECEMBER 2026',
    ]
    for h in HEROES:
        strings += [h['kicker'], h['head'], h['body']]
    for g in GRID:
        strings += [g['kicker'], g['head'], g['body']]
    for n in NUMBERS:
        strings += list(n)
    for r in REGIONS:
        strings.append('%s %d' % (r[0], r[1]))
    strings += ALSO
    strings += TIMELINE
    strings += [d[2] for d in MAP_DOTS]
    strings += ['$', 'US']
    missing = set()
    for s in strings:
        for ch in s:
            if ch not in FONT:
                missing.add(ch)
    if missing:
        raise ValueError('no glyph for: %s' % ' '.join(sorted(missing)))


def main():
    check_font_coverage()
    draw_page()
    png = encode_png()
    validate_png(png)
    out_dir = os.environ.get('MAKEFUN_OUTPUT_DIR') or os.path.dirname(os.path.abspath(__file__))
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, 'entry.png')
    with open(out_path, 'wb') as f:
        f.write(png)
    digest = hashlib.sha256(png).hexdigest()
    print('wrote %s %d bytes sha256=%s' % (out_path, len(png), digest))


if __name__ == '__main__':
    main()
