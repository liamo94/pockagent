"""Draws the installer window's background (13.1): build/background.tiff, at 1x and 2x.

A 540 x 380 window: pockagent's icon on the left, Applications on the right, and a red arrow
between them. Finder writes the icons' names over it in black in light mode and white in dark mode,
and a dmg can't change that, so the grey is dark enough for white names and light enough for black
ones (4:1 and 5:1 where the names sit). Run with `python3 scripts/make-dmg-background.py`
(needs Pillow); the output is committed.
"""

import subprocess
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
WIDTH, HEIGHT = 540, 380
ICON_Y = 180  # the icons' centres, as electron-builder.yml's dmg.contents places them
ARROW = (226, 314)  # from just right of the app's icon to just left of Applications
RED = (239, 61, 63)  # the mascot cap's red (12.7)
TOP, BOTTOM = (116, 116, 116), (104, 104, 104)  # names sit on about #6C6C6C: black 4:1, white 5.2:1
SUPER = 4


def draw(scale):
    w, h = WIDTH * scale * SUPER, HEIGHT * scale * SUPER
    img = Image.new("RGB", (w, h))
    px = ImageDraw.Draw(img)
    for y in range(h):
        t = y / (h - 1)
        px.line([(0, y), (w, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM)))
    s = scale * SUPER
    y = ICON_Y * s
    x0, x1 = ARROW[0] * s, ARROW[1] * s
    stroke = 6 * s
    head = 16 * s
    px.line([(x0, y), (x1 - head // 2, y)], fill=RED, width=stroke)
    px.ellipse([x0 - stroke // 2, y - stroke // 2, x0 + stroke // 2, y + stroke // 2], fill=RED)
    px.polygon([(x1, y), (x1 - head * 1.3, y - head), (x1 - head * 1.3, y + head)], fill=RED)
    return img.resize((WIDTH * scale, HEIGHT * scale), Image.LANCZOS)


def main():
    one, two = BUILD / "background.png", BUILD / "background@2x.png"
    draw(1).save(one)
    draw(2).save(two)
    # One TIFF holding both sizes, so Finder picks the sharp one on a Retina screen.
    subprocess.run(["tiffutil", "-cathidpicheck", str(one), str(two), "-out", str(BUILD / "background.tiff")], check=True)
    one.unlink()
    two.unlink()


if __name__ == "__main__":
    main()
