'use strict';
// The Saturday Meridian — front-page image for Saturday 5 December 2026.
// Node stdlib only. Own bitmap font, own PNG encoder, own deterministic
// DEFLATE (fixed Huffman + LZ77). No network, no npm packages.
// Writes entry.png next to this file (or to MAKEFUN_OUTPUT_DIR/entry.png).
const fs = require('node:fs');
const path = require('node:path');

const W = 1024, H = 1024;
const img = new Uint8Array(W * H * 3);

// ---------------- palette ----------------
const PAPER = [247, 243, 232], INK = [26, 26, 26], RED = [168, 32, 32];
const NAVY = [24, 48, 88], GOLD = [176, 132, 32], SKY = [158, 196, 228];
const SEA = [178, 208, 232], LAND = [214, 204, 168], LAND2 = [196, 190, 150];
const GREY = [120, 120, 116], LGREY = [205, 205, 200], ORANGE = [224, 120, 32];
const GREEN = [60, 120, 60], TAN = [206, 178, 120], BROWN = [120, 84, 48];
const WHITE = [255, 255, 255], CREAM = [255, 250, 235], DARK = [40, 40, 40];
const BLUSH = [232, 222, 205], STEEL = [110, 130, 160], YELLOW = [240, 200, 60];

// ---------------- canvas primitives ----------------
function setPx(x, y, c) {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const o = (y * W + x) * 3;
  img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2];
}
function fillRect(x, y, w, h, c) {
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(W, x + w), y1 = Math.min(H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    let o = (yy * W + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; o += 3;
    }
  }
}
function hline(x, y, w, c) { fillRect(x, y, w, 1, c); }
function vline(x, y, h, c) { fillRect(x, y, 1, h, c); }
function rect(x, y, w, h, c) {
  hline(x, y, w, c); hline(x, y + h - 1, w, c);
  vline(x, y, h, c); vline(x + w - 1, y, h, c);
}
function line(x0, y0, x1, y1, c) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    setPx(x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
function fillCircle(cx, cy, r, c) {
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    hline(cx - dx, cy + dy, 2 * dx + 1, c);
  }
}
function circle(cx, cy, r, c) {
  for (let a = 0; a < 360; a += 2) {
    const t = a * Math.PI / 180;
    setPx(Math.round(cx + r * Math.cos(t)), Math.round(cy + r * Math.sin(t)), c);
  }
}
function edge(x0, y0, x1, y1, x, y) {
  return (x - x0) * (y1 - y0) - (y - y0) * (x1 - x0);
}
function fillTri(x0, y0, x1, y1, x2, y2, c) {
  const minX = Math.max(0, Math.min(x0, x1, x2)), maxX = Math.min(W - 1, Math.max(x0, x1, x2));
  const minY = Math.max(0, Math.min(y0, y1, y2)), maxY = Math.min(H - 1, Math.max(y0, y1, y2));
  const d = edge(x0, y0, x1, y1, x2, y2);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = edge(x0, y0, x1, y1, x, y), b = edge(x1, y1, x2, y2, x, y);
      const cc = edge(x2, y2, x0, y0, x, y);
      if ((d >= 0 && a >= 0 && b >= 0 && cc >= 0) || (d <= 0 && a <= 0 && b <= 0 && cc <= 0)) setPx(x, y, c);
    }
  }
}

// ---------------- checksums ----------------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function adler32(buf) {
  let a = 1, b = 0;
  for (let i = 0; i < buf.length; i++) {
    a = (a + buf[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// ---------------- deterministic DEFLATE (fixed Huffman + LZ77) ----------------
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

class BitWriter {
  constructor() { this.bytes = []; this.buf = 0; this.cnt = 0; }
  bit(b) {
    this.buf |= (b & 1) << this.cnt; this.cnt++;
    if (this.cnt === 8) { this.bytes.push(this.buf); this.buf = 0; this.cnt = 0; }
  }
  code(value, len) { // Huffman code bits, MSB first
    for (let j = len - 1; j >= 0; j--) this.bit((value >> j) & 1);
  }
  bitsLE(value, count) { // extra bits, LSB first
    for (let k = 0; k < count; k++) this.bit((value >> k) & 1);
  }
  flush() { if (this.cnt > 0) { this.bytes.push(this.buf); this.buf = 0; this.cnt = 0; } }
}
function litCode(sym) {
  if (sym < 144) return [0x30 + sym, 8];
  if (sym < 256) return [0x190 + (sym - 144), 9];
  if (sym < 280) return [sym - 256, 7];
  return [0xC0 + (sym - 280), 8];
}
function deflateFixed(data) {
  const w = new BitWriter();
  w.bit(1); w.bitsLE(1, 2); // BFINAL=1, BTYPE=01 fixed Huffman (header fields are LSB-first)
  const n = data.length;
  const head = new Int32Array(32768).fill(-1);
  const prev = new Int32Array(n).fill(-1);
  let i = 0;
  while (i < n) {
    let bestLen = 0, bestDist = 0;
    if (i + 2 < n) {
      const h = (((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 32767);
      prev[i] = head[h]; head[h] = i;
      let cand = prev[i], steps = 0;
      while (cand >= 0 && steps < 64) {
        const dist = i - cand;
        if (dist > 32768) break;
        let len = 0;
        while (len < 258 && i + len < n && data[cand + len] === data[i + len]) len++;
        if (len > bestLen) {
          bestLen = len; bestDist = dist;
          if (len >= 258) break;
        }
        cand = prev[cand]; steps++;
      }
    }
    if (bestLen >= 3) {
      let li = 0;
      while (li + 1 < LEN_BASE.length && LEN_BASE[li + 1] <= bestLen) li++;
      const lc = litCode(257 + li);
      w.code(lc[0], lc[1]);
      w.bitsLE(bestLen - LEN_BASE[li], LEN_EXTRA[li]);
      let di = 0;
      while (di + 1 < DIST_BASE.length && DIST_BASE[di + 1] <= bestDist) di++;
      w.code(di, 5);
      w.bitsLE(bestDist - DIST_BASE[di], DIST_EXTRA[di]);
      i += bestLen;
    } else {
      const lc = litCode(data[i]);
      w.code(lc[0], lc[1]);
      i++;
    }
  }
  const end = litCode(256);
  w.code(end[0], end[1]);
  w.flush();
  return new Uint8Array(w.bytes);
}

// ---------------- PNG encoder ----------------
function be32(v) {
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
}
function chunk(type, data) {
  const td = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
  return Buffer.concat([Buffer.from(be32(data.length)), td, Buffer.from(be32(crc32(td)))]);
}
function encodePNG() {
  const raw = new Uint8Array((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0; // filter: none
    raw.set(img.subarray(y * W * 3, (y + 1) * W * 3), y * (W * 3 + 1) + 1);
  }
  const comp = deflateFixed(raw);
  const z = new Uint8Array(2 + comp.length + 4);
  z[0] = 0x78; z[1] = 0x01;
  z.set(comp, 2);
  const ad = adler32(raw);
  z[2 + comp.length] = (ad >>> 24) & 255; z[3 + comp.length] = (ad >>> 16) & 255;
  z[4 + comp.length] = (ad >>> 8) & 255; z[5 + comp.length] = ad & 255;
  const ihdr = new Uint8Array(13);
  ihdr.set(be32(W), 0); ihdr.set(be32(H), 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0)),
  ]);
}

// ---------------- 5x7 bitmap font ----------------
// Each glyph: 7 rows, 5 bits each (bit 4 = leftmost pixel).
const FONT = {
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
};

// ---------------- text ----------------
function textWidth(s, scale) { return s.length * 6 * scale; }
function drawText(s, x, y, scale, c) {
  let cx = x;
  for (const ch of s) {
    const g = FONT[ch] || FONT[' '];
    for (let r = 0; r < 7; r++) {
      const row = g[r];
      for (let col = 0; col < 5; col++) {
        if ((row >> (4 - col)) & 1) fillRect(cx + col * scale, y + r * scale, scale, scale, c);
      }
    }
    cx += 6 * scale;
  }
}
function drawTextCentered(s, cx, y, scale, c) {
  drawText(s, cx - Math.floor(textWidth(s, scale) / 2), y, scale, c);
}
function wrapText(s, maxW, scale) {
  const cw = 6 * scale;
  const maxChars = Math.max(1, Math.floor(maxW / cw));
  const words = s.split(' ');
  const lines = [];
  let cur = '';
  for (const wd of words) {
    if (wd.length > maxChars) {
      if (cur) { lines.push(cur); cur = ''; }
      let rest = wd;
      while (rest.length > maxChars) { lines.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars); }
      cur = rest;
      continue;
    }
    const trial = cur ? cur + ' ' + wd : wd;
    if (trial.length <= maxChars) cur = trial;
    else { lines.push(cur); cur = wd; }
  }
  if (cur) lines.push(cur);
  return lines;
}
function drawWrapped(s, x, y, maxW, scale, c, lineH, maxLines) {
  const lines = wrapText(s, maxW, scale).slice(0, maxLines || 99);
  for (let i = 0; i < lines.length; i++) drawText(lines[i], x, y + i * lineH, scale, c);
  return lines.length;
}

// ---------------- illustrated scenes ----------------
// Each scene draws inside (x, y, w, h) with plain shapes only.
function burst(cx, cy, r, c1, c2) {
  fillCircle(cx, cy, r, c1);
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    const x2 = Math.round(cx + (r + 8) * Math.cos(a)), y2 = Math.round(cy + (r + 8) * Math.sin(a));
    fillTri(cx, cy, x2, y2, Math.round(cx + (r + 8) * Math.cos(a + 0.35)), Math.round(cy + (r + 8) * Math.sin(a + 0.35)), c2);
  }
  fillCircle(cx, cy, Math.max(3, Math.floor(r * 0.55)), c2);
}
function smoke(cx, cy, r, c) {
  fillCircle(cx, cy, r, c); fillCircle(cx + r, cy - 3, Math.floor(r * 0.8), c);
  fillCircle(cx - r, cy - 2, Math.floor(r * 0.7), c);
}
function sceneBlast(x, y, w, h) {
  fillRect(x, y, w, h, [214, 222, 232]);
  fillRect(x, y + Math.floor(h * 0.72), w, h - Math.floor(h * 0.72), [150, 148, 138]);
  // research facility: long block + dome + tower
  fillRect(x + Math.floor(w * 0.08), y + Math.floor(h * 0.52), Math.floor(w * 0.6), Math.floor(h * 0.22), [96, 98, 104]);
  fillRect(x + Math.floor(w * 0.14), y + Math.floor(h * 0.58), 4, Math.floor(h * 0.16), [70, 72, 78]);
  fillRect(x + Math.floor(w * 0.26), y + Math.floor(h * 0.58), 4, Math.floor(h * 0.16), [70, 72, 78]);
  fillRect(x + Math.floor(w * 0.38), y + Math.floor(h * 0.58), 4, Math.floor(h * 0.16), [70, 72, 78]);
  fillCircle(x + Math.floor(w * 0.52), y + Math.floor(h * 0.52), Math.floor(w * 0.07), [120, 122, 128]);
  fillRect(x + Math.floor(w * 0.72), y + Math.floor(h * 0.34), Math.floor(w * 0.05), Math.floor(h * 0.4), [110, 112, 118]);
  fillRect(x + Math.floor(w * 0.70), y + Math.floor(h * 0.30), Math.floor(w * 0.09), Math.floor(h * 0.05), [90, 92, 98]);
  burst(x + Math.floor(w * 0.74), y + Math.floor(h * 0.24), Math.floor(w * 0.09), YELLOW, ORANGE);
  smoke(x + Math.floor(w * 0.60), y + Math.floor(h * 0.16), Math.floor(w * 0.05), GREY);
  smoke(x + Math.floor(w * 0.86), y + Math.floor(h * 0.12), Math.floor(w * 0.04), GREY);
  line(x, y + Math.floor(h * 0.72), x + w, y + Math.floor(h * 0.72), DARK);
}
function sceneCourt(x, y, w, h) {
  fillRect(x, y, w, h, [216, 224, 236]);
  fillRect(x, y + Math.floor(h * 0.78), w, h - Math.floor(h * 0.78), [170, 168, 158]);
  // courthouse: pediment + columns + steps
  fillTri(x + Math.floor(w * 0.14), y + Math.floor(h * 0.42), x + Math.floor(w * 0.86), y + Math.floor(h * 0.42), x + Math.floor(w * 0.5), y + Math.floor(h * 0.18), [232, 228, 218]);
  fillRect(x + Math.floor(w * 0.14), y + Math.floor(h * 0.42), Math.floor(w * 0.72), Math.floor(h * 0.36), [240, 236, 226]);
  for (let k = 0; k < 4; k++) {
    const cx = x + Math.floor(w * (0.22 + k * 0.18));
    fillRect(cx, y + Math.floor(h * 0.46), Math.floor(w * 0.05), Math.floor(h * 0.30), WHITE);
  }
  fillRect(x + Math.floor(w * 0.42), y + Math.floor(h * 0.56), Math.floor(w * 0.16), Math.floor(h * 0.20), [60, 60, 64]);
  fillRect(x + Math.floor(w * 0.10), y + Math.floor(h * 0.78), Math.floor(w * 0.8), 3, LGREY);
  fillRect(x + Math.floor(w * 0.06), y + Math.floor(h * 0.82), Math.floor(w * 0.88), 3, LGREY);
  // gavel resting at the base
  fillRect(x + Math.floor(w * 0.68), y + Math.floor(h * 0.86), Math.floor(w * 0.22), 3, BROWN);
  fillRect(x + Math.floor(w * 0.86), y + Math.floor(h * 0.80), Math.floor(w * 0.06), Math.floor(h * 0.10), BROWN);
}
function sceneMine(x, y, w, h) {
  fillRect(x, y, w, h, [226, 214, 178]);
  // mountains
  fillTri(x, y + Math.floor(h * 0.5), x + Math.floor(w * 0.3), y + Math.floor(h * 0.5), x + Math.floor(w * 0.15), y + Math.floor(h * 0.14), [150, 118, 84]);
  fillTri(x + Math.floor(w * 0.24), y + Math.floor(h * 0.5), x + Math.floor(w * 0.62), y + Math.floor(h * 0.5), x + Math.floor(w * 0.44), y + Math.floor(h * 0.08), [132, 102, 70]);
  fillTri(x + Math.floor(w * 0.58), y + Math.floor(h * 0.5), x + w, y + Math.floor(h * 0.5), x + Math.floor(w * 0.82), y + Math.floor(h * 0.2), [150, 118, 84]);
  // open pit
  fillRect(x + Math.floor(w * 0.3), y + Math.floor(h * 0.52), Math.floor(w * 0.4), Math.floor(h * 0.26), [96, 74, 52]);
  fillRect(x + Math.floor(w * 0.34), y + Math.floor(h * 0.56), Math.floor(w * 0.32), 3, [120, 96, 66]);
  fillRect(x + Math.floor(w * 0.38), y + Math.floor(h * 0.64), Math.floor(w * 0.24), 3, [120, 96, 66]);
  // camp tents + truck
  fillTri(x + Math.floor(w * 0.06), y + Math.floor(h * 0.82), x + Math.floor(w * 0.18), y + Math.floor(h * 0.82), x + Math.floor(w * 0.12), y + Math.floor(h * 0.66), [240, 236, 220]);
  fillTri(x + Math.floor(w * 0.76), y + Math.floor(h * 0.82), x + Math.floor(w * 0.9), y + Math.floor(h * 0.82), x + Math.floor(w * 0.83), y + Math.floor(h * 0.68), [240, 236, 220]);
  fillRect(x + Math.floor(w * 0.74), y + Math.floor(h * 0.84), Math.floor(w * 0.2), Math.floor(h * 0.08), [70, 70, 74]);
  fillCircle(x + Math.floor(w * 0.78), y + Math.floor(h * 0.94), 3, DARK);
  fillCircle(x + Math.floor(w * 0.9), y + Math.floor(h * 0.94), 3, DARK);
  line(x, y + Math.floor(h * 0.5), x + w, y + Math.floor(h * 0.5), [120, 96, 66]);
}
// ---- small grid scenes (60x74 box) ----
function sceneGavel(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  fillRect(x + 8, y + h - 16, w - 16, 5, BROWN);
  line(x + 14, y + 18, x + w - 14, y + 34, BROWN);
  fillRect(x + w - 26, y + 12, 16, 12, BROWN);
  fillRect(x + 12, y + 30, 12, 8, BROWN);
  fillRect(x + 26, y + 40, 8, 8, GOLD);
}
function sceneBank(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  fillTri(x + 6, y + 12, x + w - 6, y + 12, x + Math.floor(w / 2), y + 2, NAVY);
  fillRect(x + 6, y + 14, w - 12, 4, NAVY);
  for (let k = 0; k < 3; k++) fillRect(x + 10 + k * 16, y + 20, 6, h - 34, WHITE);
  fillRect(x + 6, y + h - 16, w - 12, 4, NAVY);
  fillRect(x + 4, y + h - 10, w - 8, 3, NAVY);
}
function sceneCar(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  fillRect(x + 8, y + 28, w - 16, 14, [40, 90, 160]);
  fillRect(x + 16, y + 16, w - 32, 14, [40, 90, 160]);
  fillRect(x + 20, y + 18, 10, 10, SKY);
  fillRect(x + 32, y + 18, 10, 10, SKY);
  fillCircle(x + 16, y + 44, 6, DARK); fillCircle(x + w - 16, y + 44, 6, DARK);
  fillCircle(x + 16, y + 44, 2, LGREY); fillCircle(x + w - 16, y + 44, 2, LGREY);
  line(x + 4, y + 52, x + w - 4, y + 52, GREY);
}
function sceneCrown(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  fillRect(x + 10, y + 26, w - 20, 20, GOLD);
  fillTri(x + 10, y + 26, x + 20, y + 26, x + 12, y + 10, GOLD);
  fillTri(x + 20, y + 26, x + 30, y + 26, x + 25, y + 8, GOLD);
  fillTri(x + 30, y + 26, x + 40, y + 26, x + 38, y + 10, GOLD);
  fillTri(x + 40, y + 26, x + w - 10, y + 26, x + w - 12, y + 10, GOLD);
  fillCircle(x + 12, y + 9, 2, RED); fillCircle(x + 25, y + 7, 2, RED);
  fillCircle(x + 38, y + 9, 2, RED); fillCircle(x + w - 12, y + 9, 2, RED);
  fillCircle(x + Math.floor(w / 2), y + 36, 3, RED);
  fillRect(x + 8, y + 48, w - 16, 4, GOLD);
}
function sceneBoat(x, y, w, h) {
  fillRect(x, y, w, h, SEA);
  fillTri(x + 10, y + 34, x + w - 10, y + 34, x + Math.floor(w / 2), y + 52, [120, 70, 40]);
  fillRect(x + 12, y + 30, w - 24, 5, [140, 84, 48]);
  line(x + Math.floor(w / 2), y + 10, x + Math.floor(w / 2), y + 32, BROWN);
  fillTri(x + Math.floor(w / 2), y + 10, x + Math.floor(w / 2), y + 30, x + w - 12, y + 28, WHITE);
  for (let k = 0; k < 3; k++) {
    const wy = y + 58 + k * 5;
    line(x + 4 + k * 3, wy, x + w - 8 - k * 3, wy, WHITE);
  }
}
function sceneMissile(x, y, w, h) {
  fillRect(x, y, w, h, [214, 222, 232]);
  line(x + 12, y + h - 12, x + w - 16, y + 12, GREY);
  fillTri(x + w - 16, y + 12, x + w - 26, y + 20, x + w - 22, y + 8, RED);
  burst(x + 14, y + h - 14, 7, YELLOW, ORANGE);
  smoke(x + 22, y + h - 22, 4, GREY);
  fillCircle(x + 8, y + 8, 3, GOLD);
}
function sceneShield(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  fillRect(x + 14, y + 8, w - 28, 26, [40, 90, 160]);
  fillTri(x + 14, y + 34, x + w - 14, y + 34, x + Math.floor(w / 2), y + 54, [40, 90, 160]);
  line(x + 20, y + 24, x + 26, y + 32, WHITE);
  line(x + 26, y + 32, x + 40, y + 16, WHITE);
}
function sceneIsland(x, y, w, h) {
  fillRect(x, y, w, h, SEA);
  fillCircle(x + w - 12, y + 10, 6, YELLOW);
  fillRect(x + Math.floor(w / 2) - 8, y + 34, w - 8, 12, [150, 130, 80]);
  line(x + Math.floor(w / 2), y + 36, x + Math.floor(w / 2), y + 14, BROWN);
  line(x + Math.floor(w / 2), y + 16, x + 12, y + 8, GREEN);
  line(x + Math.floor(w / 2), y + 16, x + w - 10, y + 8, GREEN);
  line(x + Math.floor(w / 2), y + 20, x + 14, y + 16, GREEN);
  line(x + Math.floor(w / 2), y + 20, x + w - 12, y + 16, GREEN);
  line(x + 4, y + 52, x + w - 4, y + 52, WHITE);
  line(x + 8, y + 58, x + w - 8, y + 58, WHITE);
}
function sceneScales(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  vline(x + Math.floor(w / 2), y + 8, 44, BROWN);
  hline(x + 8, y + 12, w - 16, BROWN);
  line(x + 10, y + 12, x + 6, y + 30, BROWN);
  line(x + 10, y + 12, x + 14, y + 30, BROWN);
  line(x + w - 10, y + 12, x + w - 14, y + 30, BROWN);
  line(x + w - 10, y + 12, x + w - 6, y + 30, BROWN);
  fillTri(x + 2, y + 30, x + 18, y + 30, x + 10, y + 38, GOLD);
  fillTri(x + w - 18, y + 30, x + w - 2, y + 30, x + w - 10, y + 38, GOLD);
  fillRect(x + Math.floor(w / 2) - 10, y + 52, 20, 4, BROWN);
  fillCircle(x + Math.floor(w / 2), y + 8, 3, GOLD);
}
function sceneExplosion(x, y, w, h) {
  fillRect(x, y, w, h, [214, 222, 232]);
  burst(x + Math.floor(w / 2), y + Math.floor(h / 2) - 4, 12, YELLOW, ORANGE);
  smoke(x + 12, y + 12, 5, GREY);
  smoke(x + w - 14, y + 14, 4, GREY);
  fillRect(x + 8, y + h - 14, w - 16, 8, [96, 98, 104]);
}
function sceneChart(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  line(x + 8, y + 8, x + 8, y + h - 10, INK);
  line(x + 8, y + h - 10, x + w - 6, y + h - 10, INK);
  line(x + 12, y + 18, x + 22, y + 26, RED);
  line(x + 22, y + 26, x + 32, y + 22, RED);
  line(x + 32, y + 22, x + 44, y + 40, RED);
  line(x + 44, y + 40, x + 52, y + 50, RED);
  fillTri(x + 52, y + 50, x + 44, y + 50, x + 52, y + 42, RED);
  drawText('$', x + 10, y + 4, 1, RED);
}
function sceneFlags(x, y, w, h) {
  fillRect(x, y, w, h, BLUSH);
  line(x + 12, y + 8, x + 12, y + 52, BROWN);
  line(x + w - 12, y + 8, x + w - 12, y + 52, BROWN);
  fillRect(x + 12, y + 8, 20, 14, [140, 30, 60]);
  fillRect(x + 12, y + 12, 20, 2, WHITE);
  fillRect(x + w - 32, y + 8, 20, 14, [40, 60, 140]);
  for (let k = 0; k < 3; k++) fillRect(x + w - 32, y + 10 + k * 4, 20, 1, WHITE);
  fillRect(x + 6, y + 52, w - 12, 4, BROWN);
  drawText('US', x + w - 28, y + 24, 1, NAVY);
}

// ---------------- content ----------------
const HEROES = [
  { scene: sceneBlast, kicker: 'SAROV, RUSSIA',
    head: "BLAST AT RUSSIA'S NUCLEAR CENTRE KILLS FIVE",
    body: 'Fire at Sarov weapons lab; officials say radiation normal.' },
  { scene: sceneCourt, kicker: 'WASHINGTON',
    head: 'BOLTON GETS SIX MONTHS OVER CLASSIFIED MEMOIR',
    body: 'Ex-Trump adviser, 78, jailed for keeping secrets for his book.' },
  { scene: sceneMine, kicker: 'BALOCHISTAN, PAKISTAN',
    head: 'HOSTAGES SEIZED AT PAKISTAN COPPER MINE',
    body: "Militants hit Barrick's Reko Diq camp; rescue operation under way." },
];
const GRID = [
  { scene: sceneGavel, kicker: 'FORT HOOD, TEXAS', head: 'SUPREME COURT CLEARS ARMY EXECUTION',
    body: 'Nidal Hasan set for firing squad at 1 p.m. CST Saturday.' },
  { scene: sceneBank, kicker: 'NEW DELHI', head: 'INDIA RAISES RATES TO 6%',
    body: 'Reserve Bank hikes repo rate 50 bps to tame inflation.' },
  { scene: sceneCar, kicker: 'BEIJING', head: 'TESLA FSD LAUNCHES IN CHINA',
    body: 'Driver-assist system debuts as Level 2.' },
  { scene: sceneCrown, kicker: 'LONDON', head: 'KING CHARLES SETS 10 AI RULES',
    body: 'Tech giants agree principles on AI risks.' },
  { scene: sceneBoat, kicker: 'TUNIS', head: '23 MIGRANTS DIE OFF TUNISIA',
    body: 'Boat sinks; 15 rescued, search under way.' },
  { scene: sceneMissile, kicker: 'KYIV', head: 'MISSILE ATTACK KILLS 2 IN KYIV',
    body: 'Friday-evening strike wounds at least 11.' },
  { scene: sceneShield, kicker: 'RIYADH', head: 'SAUDI DOWNS HOUTHI MISSILE',
    body: 'Intercept over Riyadh region; alert lifted.' },
  { scene: sceneIsland, kicker: 'PAPUA', head: 'PAPUA UNREST TOLL RISES TO 62',
    body: 'Deaths mount after independence anniversary.' },
  { scene: sceneScales, kicker: 'MADAGASCAR', head: 'WARRANT FOR EX-PRESIDENT',
    body: 'Rajoelina wanted over terror financing.' },
  { scene: sceneExplosion, kicker: 'BEIRUT', head: 'GRENADE HURTS 3 IN LEBANON',
    body: 'Soldiers injured amid Hezbollah protests.' },
  { scene: sceneChart, kicker: 'NEW YORK', head: 'BITCOIN SLIPS BELOW $50,000',
    body: 'Markets slide as Nvidia tumbles on AI worries.' },
  { scene: sceneFlags, kicker: 'DOHA', head: 'VANCE IN GULF FOR IRAN TALKS',
    body: 'Iran president says Tehran ready for dialogue.' },
];
const NUMBERS = [
  ['5', 'STAFF KILLED', 'SAROV BLAST'],
  ['6 MO', 'BOLTON PRISON', 'SENTENCE'],
  ['62', 'DEAD IN', 'PAPUA UNREST'],
  ['23', 'MIGRANTS DEAD', 'OFF TUNISIA'],
  ['50 BPS', 'RBI RATE HIKE', 'TO 6%'],
  ['65 YRS', 'SINCE LAST ARMY', 'EXECUTION'],
];
const REGIONS = [['EUROPE', 9], ['MIDDLE EAST', 7], ['ASIA', 11], ['AFRICA', 3], ['AMERICAS', 10], ['OCEANIA', 1], ['WORLD', 3]];
const ALSO = [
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
];
const TIMELINE = [
  '23:00 UTC* India morning headlines: Beirut, Vance',
  '23:54 UTC* Reuters wires Sarov, Bolton, Reko Diq',
  '00:00 UTC Saturday 5 December 2026 begins',
  "01:06 UTC This page's snapshot taken",
  'Early Sat Saudi downs Houthi missile over Riyadh',
  '19:00 UTC Fort Hood execution due (1 p.m. CST)',
];
const MAP_DOTS = [
  [385, 20, '1'], [88, 38, '2'], [395, 52, '3'], [78, 58, '4'], [420, 44, '5'],
  [448, 30, '6'], [296, 20, '7'], [312, 44, '8'], [332, 24, '9'], [368, 52, '10'],
];

// ---------------- layout ----------------
function drawPage() {
  fillRect(0, 0, W, H, PAPER);
  rect(3, 3, W - 6, H - 6, INK);
  rect(7, 7, W - 14, H - 14, INK);

  // Masthead
  drawTextCentered('The Saturday Meridian', 512, 12, 6, NAVY);
  hline(12, 60, W - 24, INK); hline(12, 63, W - 24, INK);
  // Date line
  drawTextCentered('SATURDAY 5 DECEMBER 2026', 512, 72, 4, RED);
  drawTextCentered('Every story happened, or was first reported, on this one day.', 512, 104, 1, INK);
  // Count line
  drawTextCentered('44 STORIES • 6 CONTINENTS • ONE DAY', 512, 120, 2, INK);
  // Region bar
  for (let i = 0; i < REGIONS.length; i++) {
    const x = 8 + i * 144;
    fillRect(x, 138, 144, 18, i % 2 ? [238, 234, 222] : PAPER);
    rect(x, 138, 144, 18, INK);
    drawTextCentered(REGIONS[i][0] + ' ' + REGIONS[i][1], x + 72, 143, 1, INK);
  }
  // Day in Numbers
  for (let i = 0; i < NUMBERS.length; i++) {
    const x = 8 + i * 168;
    fillRect(x, 162, 166, 46, [232, 238, 244]);
    rect(x, 162, 166, 46, INK);
    drawTextCentered(NUMBERS[i][0], x + 83, 167, 3, NAVY);
    drawTextCentered(NUMBERS[i][1], x + 83, 191, 1, INK);
    drawTextCentered(NUMBERS[i][2], x + 83, 200, 1, INK);
  }
  // Heroes
  for (let i = 0; i < HEROES.length; i++) {
    const x = 8 + i * 339, y = 214;
    fillRect(x, y, 330, 176, WHITE);
    rect(x, y, 330, 176, INK);
    HEROES[i].scene(x + 1, y + 1, 328, 98);
    drawText(HEROES[i].kicker, x + 8, y + 104, 1, RED);
    drawWrapped(HEROES[i].head, x + 8, y + 116, 314, 2, INK, 16, 2);
    drawWrapped(HEROES[i].body, x + 8, y + 152, 314, 1, INK, 9, 2);
  }
  // Grid: 12 cells, 4 x 3
  for (let i = 0; i < GRID.length; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    const x = 8 + col * 252, y = 398 + row * 84;
    fillRect(x, y, 244, 80, PAPER);
    rect(x, y, 244, 80, INK);
    GRID[i].scene(x + 4, y + 4, 60, 72);
    drawText(GRID[i].kicker, x + 70, y + 5, 1, RED);
    drawWrapped(GRID[i].head, x + 70, y + 16, 170, 1, INK, 9, 2);
    drawWrapped(GRID[i].body, x + 70, y + 36, 170, 1, INK, 9, 3);
  }
  // Map + timeline headers
  drawText('WHERE IT HAPPENED', 8, 652, 2, NAVY);
  drawText('BY THE CLOCK — UTC', 616, 652, 2, NAVY);
  // Schematic world map
  fillRect(8, 670, 600, 110, SEA);
  rect(8, 670, 600, 110, INK);
  const blobs = [
    [70, 28, 24], [115, 40, 20], [55, 50, 14], [95, 60, 12],
    [150, 78, 14], [165, 92, 9],
    [300, 22, 12], [322, 28, 9], [290, 38, 8],
    [315, 58, 18], [330, 76, 11], [300, 72, 9],
    [400, 28, 26], [450, 40, 18], [410, 58, 14], [470, 62, 12], [440, 78, 10],
    [495, 88, 11],
  ];
  for (const b of blobs) fillCircle(8 + b[0], 670 + b[1], b[2], LAND);
  for (const d of MAP_DOTS) {
    fillCircle(8 + d[0], 670 + d[1], 8, RED);
    drawText(d[2], 8 + d[0] - Math.floor(textWidth(d[2], 1) / 2), 670 + d[1] - 3, 1, WHITE);
  }
  drawText('1 SAROV  2 WASHINGTON  3 BALOCHISTAN  4 FORT HOOD  5 NEW DELHI', 8, 784, 1, INK);
  drawText('6 BEIJING  7 LONDON  8 TUNIS  9 KYIV  10 RIYADH', 8, 793, 1, INK);
  // Timeline
  for (let i = 0; i < TIMELINE.length; i++) drawText(TIMELINE[i], 616, 670 + i * 13, 1, INK);
  drawText('*23:xx UTC Friday = Saturday morning in India (IST).', 616, 756, 1, GREY);
  drawText('All times UTC unless noted.', 616, 765, 1, GREY);
  // Also on Saturday
  drawText('ALSO ON SATURDAY', 8, 806, 2, NAVY);
  hline(8, 824, 1000, INK);
  for (let i = 0; i < ALSO.length; i++) {
    const col = i < 15 ? 0 : 1;
    const row = i < 15 ? i : i - 15;
    const x = col === 0 ? 8 : 520;
    drawText((i + 1) + '.', x, 828 + row * 8, 1, RED);
    drawText(ALSO[i], x + 18, 828 + row * 8, 1, INK);
  }
  // Footer
  hline(8, 950, 1000, INK);
  drawText('Sources: BBC, Reuters, AP, AFP, Al Jazeera, The Hindu, WSJ, NDTV, Jagran Josh, Studmentor, Newsmriti, SimpleLife.news, Cricbuzz.', 8, 956, 1, INK);
  drawWrapped('Date check: 4 Dec stories left out — Kim Jong Un\'s China visit, UN $2.8bn hunger appeal, Nvidia Senate hearing, 63 Trump pardons, Senegal boat tragedy, Cape Town funeral probe, Corum quake, Nobel chair ousted, UAE quitting the Quad. Only their 5 Dec follow-ups appear here. Fort Hood: clearance and scheduled time reported; the execution is later today.', 8, 966, 1000, 1, GREY, 9, 3);
  drawTextCentered('THE SATURDAY MERIDIAN — SATURDAY 5 DECEMBER 2026', 512, 994, 1, GREY);
}

function checkFontCoverage() {
  // Fail loudly if any character the page uses has no glyph (else it would
  // silently render as a blank). Covers every content string + fixed labels.
  const strings = [
    'The Saturday Meridian', 'SATURDAY 5 DECEMBER 2026',
    'Every story happened, or was first reported, on this one day.',
    '44 STORIES • 6 CONTINENTS • ONE DAY',
    'WHERE IT HAPPENED', 'BY THE CLOCK — UTC', 'ALSO ON SATURDAY',
    '1 SAROV  2 WASHINGTON  3 BALOCHISTAN  4 FORT HOOD  5 NEW DELHI',
    '6 BEIJING  7 LONDON  8 TUNIS  9 KYIV  10 RIYADH',
    '*23:xx UTC Friday = Saturday morning in India (IST).',
    'All times UTC unless noted.',
    'Sources: BBC, Reuters, AP, AFP, Al Jazeera, The Hindu, WSJ, NDTV, Jagran Josh, Studmentor, Newsmriti, SimpleLife.news, Cricbuzz.',
    "Date check: 4 Dec stories left out — Kim Jong Un's China visit, UN $2.8bn hunger appeal, Nvidia Senate hearing, 63 Trump pardons, Senegal boat tragedy, Cape Town funeral probe, Corum quake, Nobel chair ousted, UAE quitting the Quad. Only their 5 Dec follow-ups appear here. Fort Hood: clearance and scheduled time reported; the execution is later today.",
    'THE SATURDAY MERIDIAN — SATURDAY 5 DECEMBER 2026',
  ];
  for (const h of HEROES) strings.push(h.kicker, h.head, h.body);
  for (const g of GRID) strings.push(g.kicker, g.head, g.body);
  for (const n of NUMBERS) strings.push(n[0], n[1], n[2]);
  for (const r of REGIONS) strings.push(r[0] + ' ' + r[1]);
  for (const a of ALSO) strings.push(a);
  for (const t of TIMELINE) strings.push(t);
  for (const d of MAP_DOTS) strings.push(d[2]);
  strings.push('$', 'US');
  const missing = new Set();
  for (const s of strings) for (const ch of s) if (!(ch in FONT)) missing.add(ch);
  if (missing.size) throw new Error('no glyph for: ' + [...missing].join(' '));
}

function main() {
  checkFontCoverage();
  drawPage();
  const png = encodePNG();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || __dirname;
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, png);
  const crypto = require('node:crypto');
  const hash = crypto.createHash('sha256').update(png).digest('hex');
  console.log('wrote ' + outPath + ' ' + png.length + ' bytes sha256=' + hash);
}
main();
