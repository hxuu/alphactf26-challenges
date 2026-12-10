#!/usr/bin/env python3
"""Generate the decoy resources of the fake "dust2pro" server pack.

They are downloaded together with the part-2 file so it doesn't stand out:
  sound/dust2pro/round_start.wav  radio beeps, played at every round start
  sound/dust2pro/round_end.wav    short chime, played at every round end
  gfx/dust2pro/logo.bmp           server logo (8-bit paletted BMP)
"""
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent / "server/files"
RATE = 11025
rng = np.random.default_rng(7)


def write_wav(path, sig):
    sig = sig / np.abs(sig).max()
    pcm = np.clip(np.round(sig * 110 + 128), 0, 255).astype(np.uint8)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(1)
        w.setframerate(RATE)
        w.writeframes(pcm.tobytes())
    print(f"wrote {path} ({path.stat().st_size} bytes)")


def tone(freq, dur, decay=0.0):
    t = np.arange(int(RATE * dur)) / RATE
    env = np.exp(-decay * t) * np.minimum(1, np.minimum(t, dur - t) / 0.005)
    return np.sin(2 * np.pi * freq * t) * env


def silence(dur):
    return np.zeros(int(RATE * dur))


# radio "go go go" style: static burst + three beeps
static = rng.normal(0, 0.25, int(RATE * 0.25)) * np.linspace(1, 0, int(RATE * 0.25))
beeps = np.concatenate([tone(1400, 0.12), silence(0.08), tone(1400, 0.12), silence(0.08), tone(1900, 0.30)])
write_wav(ROOT / "sound/dust2pro/round_start.wav",
          np.concatenate([static, beeps + rng.normal(0, 0.03, len(beeps))]))

# round end chime: descending arpeggio with harmonics
notes = [784, 659, 523, 392]
chime = np.concatenate([tone(f, 0.35, 6) + 0.4 * tone(2 * f, 0.35, 9) for f in notes])
write_wav(ROOT / "sound/dust2pro/round_end.wav", chime)

# logo
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
img = Image.new("RGB", (128, 64), (24, 28, 20))
d = ImageDraw.Draw(img)
d.rectangle([2, 2, 125, 61], outline=(200, 160, 60), width=2)
d.text((12, 8), "DUST2", fill=(230, 190, 90), font=font)
d.text((12, 34), "PRO", fill=(240, 240, 240), font=font)
path = ROOT / "gfx/dust2pro/logo.bmp"
path.parent.mkdir(parents=True, exist_ok=True)
img.convert("P", palette=Image.ADAPTIVE, colors=64).save(path)
print(f"wrote {path} ({path.stat().st_size} bytes)")
