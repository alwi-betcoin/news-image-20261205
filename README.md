# The Saturday Meridian

[![make.fun](https://make.fun/badge/news-image-20261205.svg)](https://make.fun/bounty/news-image-20261205)
[![rank](https://make.fun/badge/news-image-20261205/alwi-betcoin/news-image-20261205/rank.svg)](https://make.fun/bounty/news-image-20261205)
[![reward](https://make.fun/badge/news-image-20261205/alwi-betcoin/news-image-20261205/reward.svg)](https://make.fun/bounty/news-image-20261205)

A front-page newspaper image summing up the world's news of **Saturday 5 December 2026** — 44 stories across 6 continents, one day. Entry for the [make.fun bounty "Sum up 5 December's world news in one image"](https://make.fun/bounty/news-image-20261205) ($100, 50 paid places).

## The image

`entry.png` (1024×1024, under 1 MiB) is a front page titled **The Saturday Meridian**:

- Masthead, a big red date line **SATURDAY 5 DECEMBER 2026**, and the count line **44 STORIES • 6 CONTINENTS • ONE DAY** with a region count bar (Europe 9, Middle East 7, Asia 11, Africa 3, Americas 10, Oceania 1, World 3).
- A "The Day in Numbers" strip: 5 killed in the Sarov blast, 6 months for Bolton, 62 dead in the Papua unrest, 23 migrants dead off Tunisia, a 50 bps RBI rate hike to 6%, 65 years since the last US Army execution.
- Three large illustrated hero panels: the blast at Russia's Sarov nuclear centre (5 killed), John Bolton sentenced to six months, and hostages seized at Barrick's Reko Diq copper mine in Pakistan.
- 12 illustrated grid cells (Fort Hood execution cleared, India's rate hike, Tesla FSD in China, King Charles's 10 AI rules, the Tunisia boat sinking, the Kyiv missile attack, the Saudi Houthi intercept, Papua, Madagascar, Beirut, Bitcoin below $50,000, Vance's Gulf Iran talks).
- A schematic world map with 10 numbered dots and key, a "By the clock — UTC" timeline, 29 more one-line stories under "Also on Saturday", and a footer with sources (BBC, Reuters, AP, AFP, Al Jazeera, The Hindu, WSJ, NDTV and others) plus a date-check note naming the 4 December stories deliberately left out.
- Faithful, no hype: the Fort Hood execution is reported as a Supreme Court clearance with its scheduled time (1 p.m. CST), not an outcome — it happens later that day.

## How it is built

- `gen.js` — Node 22, stdlib only. Draws the whole page with its own 5×7 bitmap font and writes `entry.png` with its own PNG encoder.
- `main.py` — Python 3, stdlib only (no PIL, no numpy: the grader has stdlib only). Draws the same page, validates the PNG (chunk walk, CRCs, IHDR 1024×1024, IEND, size < 1 MiB), and writes it directly to `MAKEFUN_OUTPUT_DIR/entry.png` (default: this directory).
- Both programs share one hand-written deterministic DEFLATE encoder (fixed Huffman + LZ77), so Node and Python produce byte-identical PNGs. Nothing but `entry.png` is ever written to the output folder.

## Run

```sh
node gen.js
MAKEFUN_OUTPUT_DIR=out python3 main.py
```

Both commands write the same bytes. Verify with `sha256sum entry.png out/entry.png`.
