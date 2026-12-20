"""Frames readme.mjs's screenshots for the README (13.6): the window made opaque (its background is
slightly see-through, for macOS's vibrancy), a soft shadow around it, then pngquant to keep the
files small. Needs Pillow and pngquant (brew install pngquant).

    python3 scripts/screenshots/frame.py <screenshots folder> docs/images
"""

import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageFilter

PAD = 64  # room for the shadow, in pixels (the shots are 2x)
SHADOW_Y = 18
SHADOW_BLUR = 28
SHADOW_OPACITY = 0.32


def frame(src: Path, dest: Path) -> None:
    window = Image.open(src).convert("RGBA")
    base = (0, 0, 0) if "dark" in src.stem else (255, 255, 255)
    alpha = window.getchannel("A")
    # The window background's own alpha, the commonest; only the rounded corners' edges are below it.
    counts = alpha.histogram()
    body = max(range(1, 256), key=lambda a: counts[a])
    solid = Image.new("RGBA", window.size, base + (255,))
    solid.alpha_composite(window)
    solid.putalpha(alpha.point(lambda a: min(255, round(a * 255 / body))))

    canvas = Image.new("RGBA", (window.width + 2 * PAD, window.height + 2 * PAD), (0, 0, 0, 0))
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    shadow_alpha = solid.getchannel("A").point(lambda a: round(a * SHADOW_OPACITY))
    shadow.paste((0, 0, 0, 255), (PAD, PAD + SHADOW_Y), shadow_alpha)
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(SHADOW_BLUR)))
    canvas.alpha_composite(solid, (PAD, PAD))
    canvas.save(dest)
    subprocess.run(["pngquant", "--force", "--skip-if-larger", "--output", str(dest), "--", str(dest)], check=True)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src_dir, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)
    for src in sorted(src_dir.glob("*.png")):
        dest = out_dir / f"{src.stem}.png"
        frame(src, dest)
        print(dest, f"{dest.stat().st_size // 1024} KB")
