#!/usr/bin/env python3
"""Render a WAV file's spectrogram to a PNG (no matplotlib needed).

usage: spectrogram.py input.wav output.png
"""
import sys
import wave

import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
with wave.open(src) as w:
    rate, width = w.getframerate(), w.getsampwidth()
    raw = w.readframes(w.getnframes())
if width == 1:
    x = np.frombuffer(raw, np.uint8).astype(np.float64) - 128
else:
    x = np.frombuffer(raw, np.int16).astype(np.float64)

win, hop = 512, 32
frames = [x[i:i + win] * np.hanning(win) for i in range(0, len(x) - win, hop)]
spec = np.abs(np.fft.rfft(np.array(frames), axis=1)).T   # (freq, time)
spec = 20 * np.log10(spec + 1e-9)
spec = np.clip((spec - spec.max() + 60) / 60, 0, 1)      # 60 dB dynamic range
img = Image.fromarray((spec[::-1] * 255).astype(np.uint8))  # high frequencies at the top
img = img.resize((img.width * 2, img.height * 2))
img.save(dst)
print(f"{dst}: {img.width}x{img.height}, {rate} Hz")
