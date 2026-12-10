#!/usr/bin/env python3
"""Generate the part-1 sound: radio-like noise whose spectrogram spells PART1.

Output: server/files/sound/dust2pro/welcome.wav (11025 Hz, 8-bit unsigned PCM, mono:
a format the GoldSrc sound engine plays, and small enough for the in-game UDP download).
"""
import sys
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

PART1 = "Alphactf{1_h0P3_y0u"
RATE = 11025
DURATION = 7.5              # seconds (~2.5 characters per second)
F_LO, F_HI = 700.0, 4800.0  # frequency band used for the text
ROWS = 56                   # vertical resolution of the text (frequency rows)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"

out = Path(sys.argv[1]) if len(sys.argv) > 1 else \
    Path(__file__).resolve().parent.parent / "server/files/sound/dust2pro/welcome.wav"

# 1. Render the text as a small bitmap (rows = frequencies, columns = time)
font = ImageFont.truetype(FONT, 44)
l, t, r, b = font.getbbox(PART1)
img = Image.new("L", (r - l + 16, ROWS), 0)
ImageDraw.Draw(img).text((8 - l, (ROWS - (b - t)) // 2 - t), PART1, fill=255, font=font)
bitmap = np.asarray(img, dtype=np.float64) / 255.0
bitmap = bitmap[::-1]                       # row 0 = lowest frequency (image is drawn top-down)
cols = bitmap.shape[1]

# 2. Additive synthesis: one sine per row, amplitude follows the pixel values over time
n = int(RATE * DURATION)
tt = np.arange(n) / RATE
col_pos = np.linspace(0, cols - 1, n)       # time -> column (linear interpolation)
freqs = np.linspace(F_LO, F_HI, ROWS)
rng = np.random.default_rng(1337)
sig = np.zeros(n)
for row, f in enumerate(freqs):
    env = np.interp(col_pos, np.arange(cols), bitmap[row])
    if env.max() == 0:
        continue
    sig += env * np.sin(2 * np.pi * f * tt + rng.uniform(0, 2 * np.pi))

sig /= np.abs(sig).max()
sig += rng.normal(0, 0.06, n)               # radio static, keeps the text readable
fade = np.minimum(1, np.minimum(tt, DURATION - tt) / 0.05)
sig = sig * fade
sig /= np.abs(sig).max()

pcm = np.clip(np.round(sig * 120 + 128), 0, 255).astype(np.uint8)
out.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(out), "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(1)
    w.setframerate(RATE)
    w.writeframes(pcm.tobytes())
print(f"wrote {out} ({out.stat().st_size} bytes)")
