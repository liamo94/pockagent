"""Draws the menu bar icons, the app icon and the in-app mascot. Run with `pnpm icons`; output is committed.

Menu bar icons are 18pt (18px and 36px @2x). "Template" images are black-and-alpha and
macOS tints them for light or dark menu bars; the ones with a coloured dot can't be
templates, so they come in a light-bar and dark-bar version.

The menu bar icon is drawn from resources/logo.svg, rendered with rsvg-convert
(`brew install librsvg`). The app icon and the mascot shown in the window come from the
artwork in resources/app-icon.png and resources/mascot.png.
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
APP_ICON_ART = ROOT / "resources" / "app-icon.png"
MASCOT_ART = ROOT / "resources" / "mascot.png"
MASCOT = ROOT / "src" / "renderer" / "src" / "assets" / "mascot.png"
ART_BACKGROUND = 223  # the artwork sits on flat grey (#DFDFDF)
ART_OUTLINE = 50  # and every shape has a dark grey (#323232) outline
TEAL = (51, 199, 153, 255)
RED = (235, 77, 75, 255)
SUPER = 8  # draw large, then shrink, for smooth edges
LOGO_STROKE = 22  # in logo.svg units; the drawing's 14 is too thin at 18px
GLANCE = (-20, 0, 20, 0)  # glance frames: the eyes look left, ahead, right, ahead
HALF_OPEN = 0.35  # how open the eyes are mid-blink
SHUT_WIDTH = 10  # shut eyes are a flat dash this long, in logo.svg units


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
    """A dot in the top-right corner with a clear ring so it reads against the icon."""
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
    size = 1024
    # macOS icon grid: the artwork, on its grey, as a rounded square inset from the canvas edge.
    inset = 100
    side = size - 2 * inset
    art = Image.open(APP_ICON_ART).convert("RGBA").resize((side, side), Image.LANCZOS)
    mask = Image.new("L", (side * SUPER, side * SUPER), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, side * SUPER - 1, side * SUPER - 1], radius=185 * SUPER, fill=255)
    art.putalpha(mask.resize((side, side), Image.LANCZOS))
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.alpha_composite(art, (inset, inset))
    BUILD.mkdir(exist_ok=True)
    img.save(BUILD / "icon.png")


def mascot():
    """The mascot with its grey background cut away, so it sits on any theme."""
    img = Image.open(MASCOT_ART).convert("RGBA")
    w, h = img.size
    px = img.load()
    span = ART_BACKGROUND - ART_OUTLINE

    def outside(x, y):
        r, g, b, _ = px[x, y]
        return abs(r - g) < 6 and abs(g - b) < 6 and r > ART_OUTLINE + 8

    # Everything outside the outline is grey, or grey blending into the outline. Walk in from
    # the edges through those pixels and turn each into the outline colour at partial alpha.
    seen = set()
    stack = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
    while stack:
        x, y = stack.pop()
        if (x, y) in seen or not (0 <= x < w and 0 <= y < h) or not outside(x, y):
            continue
        seen.add((x, y))
        level = px[x, y][0]
        alpha = max(0, min(255, round(255 * (ART_BACKGROUND - level) / span)))
        px[x, y] = (ART_OUTLINE, ART_OUTLINE, ART_OUTLINE, alpha)
        if level >= ART_BACKGROUND - 8:  # only keep walking through background, not into the outline
            stack += [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
    MASCOT.parent.mkdir(parents=True, exist_ok=True)
    img.crop(img.getbbox()).save(MASCOT)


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
    mascot()


if __name__ == "__main__":
    main()
