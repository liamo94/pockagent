"""Draws the menu bar icons and the app icon. Run with `pnpm icons`; output is committed.

Menu bar icons are 18pt (18px and 36px @2x). "Template" images are black-and-alpha and
macOS tints them for light or dark menu bars; the ones with a coloured dot can't be
templates, so they come in a light-bar and dark-bar version.

The menu bar icon is drawn from resources/logo.svg, rendered with rsvg-convert
(`brew install librsvg`).
"""

import io
import re
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
TRAY = ROOT / "resources" / "tray"
BUILD = ROOT / "build"
LOGO = ROOT / "resources" / "logo.svg"
TEAL = (51, 199, 153, 255)
RED = (235, 77, 75, 255)
SUPER = 8  # draw large, then shrink, for smooth edges
LOGO_STROKE = 22  # in logo.svg units; the drawing's 14 is too thin at 18px
GLANCE = (-20, 0, 20, 0)  # glance frames: the eyes look left, ahead, right, ahead
HALF_OPEN = 0.35  # how open the eyes are mid-blink
SHUT_WIDTH = 10  # shut eyes are a flat dash this long, in logo.svg units


def bubble(draw, s, colour, dots):
    """A speech bubble with three dots; `dots` is the alpha (0-1) of each dot."""
    w = 1.5 * s
    draw.rounded_rectangle([2 * s, 2.5 * s, 16 * s, 13 * s], radius=4 * s, outline=colour, width=round(w))
    # Tail: a filled wedge at the bottom left, drawn over the outline.
    draw.polygon([(4.5 * s, 12 * s), (4 * s, 16 * s), (8.5 * s, 12.6 * s)], fill=colour)
    for i, alpha in enumerate(dots):
        cx, cy, r = (6 + 3 * i) * s, 7.75 * s, 1.15 * s
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=colour[:3] + (round(255 * alpha),))


def squint(svg, openness):
    """Shortens each eye (the only <line>s in logo.svg) towards its middle; shut eyes are a flat dash."""
    def eye(m):
        x1, y1, x2, y2 = map(float, m.groups())
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        dx, dy = ((x2 - x1) / 2 * openness, (y2 - y1) / 2 * openness) if openness else (SHUT_WIDTH / 2, 0)
        return f'<line x1="{cx - dx}" y1="{cy - dy}" x2="{cx + dx}" y2="{cy + dy}"/>'
    return re.sub(r'<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/>', eye, svg)


def logo(img, colour, openness=1, eyes_dx=0):
    """Draws logo.svg over the whole image in `colour`, with the eyes `openness` (0-1) open and moved `eyes_dx` units."""
    svg = LOGO.read_text()
    svg = re.sub(r'stroke="#000"', 'stroke="#%02x%02x%02x"' % colour[:3], svg)
    svg = re.sub(r'stroke-width="[\d.]+"', f'stroke-width="{LOGO_STROKE}"', svg)
    svg = squint(svg, openness)
    svg = svg.replace('<g id="eyes">', f'<g id="eyes" transform="translate({eyes_dx} 0)">')
    png = subprocess.run(
        ["rsvg-convert", "-w", str(img.width), "-h", str(img.height)],
        input=svg.encode(), capture_output=True, check=True,
    ).stdout
    img.alpha_composite(Image.open(io.BytesIO(png)).convert("RGBA"))


def badge(img, s, colour):
    """A dot in the top-right corner with a clear ring so it reads against the bubble."""
    draw = ImageDraw.Draw(img)
    cx, cy = 15 * s, 3.5 * s
    ring, r = 4.2 * s, 3 * s
    draw.ellipse([cx - ring, cy - ring, cx + ring, cy + ring], fill=(0, 0, 0, 0))
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=colour)


def render(name, size, paint):
    for scale, suffix in ((1, ""), (2, "@2x")):
        px = size * scale
        img = Image.new("RGBA", (px * SUPER, px * SUPER), (0, 0, 0, 0))
        paint(img, scale * SUPER)
        img.resize((px, px), Image.LANCZOS).save(TRAY / f"{name}{suffix}.png")


def tray_icon(colour, openness=1, eyes_dx=0, badge_colour=None):
    def paint(img, s):
        logo(img, colour, openness, eyes_dx)
        if badge_colour:
            badge(img, s, badge_colour)
    return paint


def menu_dot(colour):
    def paint(img, s):
        draw = ImageDraw.Draw(img)
        c, r = 8 * s, 3.5 * s
        draw.ellipse([c - r, c - r, c + r, c + r], fill=colour)
    return paint


def app_icon():
    size = 1024 * 2
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    # macOS icon grid: a rounded square inset from the canvas edge.
    inset = 100 * 2
    draw.rounded_rectangle([inset, inset, size - inset, size - inset], radius=185 * 2, fill=(28, 33, 33, 255))
    s = (size - 2 * inset) / 18 * 0.62
    offset = (size - 18 * s) / 2
    layer = Image.new("RGBA", (round(18 * s), round(18 * s)), (0, 0, 0, 0))
    bubble(ImageDraw.Draw(layer), s, TEAL, (1, 1, 1))
    img.alpha_composite(layer, (round(offset), round(offset)))
    BUILD.mkdir(exist_ok=True)
    img.resize((1024, 1024), Image.LANCZOS).save(BUILD / "icon.png")


def main():
    TRAY.mkdir(parents=True, exist_ok=True)
    black, white = (0, 0, 0, 255), (255, 255, 255, 255)
    render("idleTemplate", 18, tray_icon(black))
    # Two busy animations to choose from; the sequences and timings are in src/main/tray.ts.
    for frame, dx in enumerate(GLANCE):
        render(f"glance{frame}Template", 18, tray_icon(black, eyes_dx=dx))
    render("blinkHalfTemplate", 18, tray_icon(black, HALF_OPEN))
    render("blinkShutTemplate", 18, tray_icon(black, 0))
    for bar, colour in (("Light", black), ("Dark", white)):
        render(f"unread{bar}", 18, tray_icon(colour, badge_colour=TEAL))
        render(f"error{bar}", 18, tray_icon(colour, badge_colour=RED))
    render("dotTeal", 16, menu_dot(TEAL))
    render("dotRed", 16, menu_dot(RED))
    render("dotGreyTemplate", 16, menu_dot((0, 0, 0, 140)))
    app_icon()


if __name__ == "__main__":
    main()
