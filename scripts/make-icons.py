"""Draws the menu bar icons, the app icon and the in-app mascot. Run with `pnpm icons`; output is committed.

Menu bar icons are 18pt (18px and 36px @2x). "Template" images are black-and-alpha and
macOS tints them for light or dark menu bars; the ones with a coloured dot can't be
templates, so they come in a light-bar and dark-bar version.

The menu bar icon is drawn from resources/logo.svg, rendered with rsvg-convert
(`brew install librsvg`). The app icon and the mascot shown in the window come from the
artwork in resources/app-icon.png and resources/mascot.png; the one in a balaclava a temporary chat
shows is drawn over the plain mascot. The app icon's artwork is the thicker-lined face (Liam,
20 December 2026), traced up from its 275px export to 1024px: each colour's share of every pixel,
enlarged and blurred, then the strongest colour wins, so its edges are smooth rather than soft.
Each mascot is also split into its face and its eyes, so the
empty chat's can blink and look down.
"""

import io
import math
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
INCOGNITO = ROOT / "src" / "renderer" / "src" / "assets" / "mascot-incognito.png"
# Each eye's box in the trimmed mascot (left, top, right, bottom), a few pixels clear of it. The one
# in a balaclava has its eyes in the same place. split_eyes checks the boxes only cut through white
# face, so new artwork that moves the eyes, or an eye opening that crowds them, fails loudly.
EYES = [(88, 103, 107, 153), (160, 103, 184, 159)]
# The balaclava (Liam, 30 December 2026: "make it charcoal. solid color, no ribbed"): flat charcoal
# knit over the face, light enough that the outline still shows against it. Its eye opening in the
# trimmed mascot (left, top, right, bottom), corners and rim: the top runs under the cap's brim, and
# the rim is about as thick as the outline.
KNIT = (72, 75, 82)
# The gap in the back of the cap, above its strap: it shows the head, so it's knit too (Liam).
CAP_GAP = (140, 56)
# How far the eyes move when they look down at the composer, as a share of the picture's width and
# height (`[data-looking] .mascot-eyes` in styles.css): they must stay inside the eye opening.
LOOK = (-0.015, 0.035)
EYE_OPENING = (72, 88, 200, 176)
OPENING_RADIUS = 28
OPENING_RIM = 9
ART_BACKGROUND = 223  # the artwork sits on flat grey (#DFDFDF)
ART_OUTLINE = 50  # and every shape has a dark grey (#323232) outline
# Green for unread, so a finished reply stands out; amber for a tool waiting for you, as the sidebar
# shows; the mascot cap's red (12.7) for a failed reply's warning sign.
GREEN = (16, 185, 129, 255)
RED = (239, 61, 63, 255)
AMBER = (245, 158, 11, 255)
# Sky for a chat waiting on something outside it (a merge's checks): neither busy nor needing you.
SKY = (14, 165, 233, 255)
SUPER = 8  # draw large, then shrink, for smooth edges
LOGO_STROKE = 22  # in logo.svg units; the drawing's 14 is too thin at 18px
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


def logo(img, colour, openness=1):
    """Draws logo.svg over the whole image in `colour`, with the eyes `openness` (0-1) open."""
    svg = LOGO.read_text()
    svg = re.sub(r'stroke="#000"', 'stroke="#%02x%02x%02x"' % colour[:3], svg)
    svg = re.sub(r'stroke-width="[\d.]+"', f'stroke-width="{LOGO_STROKE}"', svg)
    svg = squint(svg, openness)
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


def warning(img, s, cx, cy, size, ring=0):
    """A warning triangle, for a reply that failed: told from unread's dot by its shape (12.11)."""
    draw = ImageDraw.Draw(img)
    def triangle(h):
        return [(cx, cy - h), (cx + h * 1.1, cy + h * 0.8), (cx - h * 1.1, cy + h * 0.8)]
    if ring:
        draw.polygon(triangle(size + ring), fill=(0, 0, 0, 0))
    draw.polygon(triangle(size), fill=RED)


def tray_icon(colour, openness=1, badge_colour=None, failed=False):
    def paint(img, s):
        logo(img, colour, openness)
        if badge_colour:
            badge(img, s, badge_colour)
        if failed:
            warning(img, s, 15 * s, 4 * s, 3.4 * s, ring=1.4 * s)
    return paint


def menu_dot(colour):
    def paint(img, s):
        draw = ImageDraw.Draw(img)
        c, r = 8 * s, 3.5 * s
        draw.ellipse([c - r, c - r, c + r, c + r], fill=colour)
    return paint


def menu_hourglass(colour):
    """An hourglass, for a chat waiting on a merge in the Active list, as the sidebar marks it."""
    def paint(img, s):
        draw = ImageDraw.Draw(img)
        draw.rectangle([4.5 * s, 2.5 * s, 11.5 * s, 3.7 * s], fill=colour)
        draw.rectangle([4.5 * s, 12.3 * s, 11.5 * s, 13.5 * s], fill=colour)
        draw.polygon([(5.3 * s, 3.7 * s), (10.7 * s, 3.7 * s), (8 * s, 8 * s)], fill=colour)
        draw.polygon([(8 * s, 8 * s), (10.7 * s, 12.3 * s), (5.3 * s, 12.3 * s)], fill=colour)
    return paint


def menu_warning():
    def paint(img, s):
        warning(img, s, 8 * s, 8.6 * s, 4.2 * s)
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


def incognito_mascot():
    """The mascot in a balaclava, for a temporary chat: the plain one (drawn by mascot() first)
    with its face and the gap in its cap knitted over, all but a rounded opening for the eyes with
    a rim in the outline colour."""
    img = Image.open(MASCOT).convert("RGBA")
    w, h = img.size
    px = img.load()

    def skin(x, y):
        r, g, b, a = px[x, y]
        return a == 255 and abs(r - g) < 6 and abs(g - b) < 6 and r > ART_OUTLINE + 8

    # The face is white skin, blending into the outline at its edges: walk out from the chin and
    # the cap's gap through anything lighter than the outline. The cap is red and the eyes are dark,
    # so it stops there.
    seeds = [(w // 2, 190), CAP_GAP]
    if not all(skin(x, y) for x, y in seeds):
        raise SystemExit("mascot.png: the chin or the cap's gap isn't where make-icons.py looks")
    face, stack = set(), seeds
    while stack:
        x, y = stack.pop()
        if (x, y) in face or not (0 <= x < w and 0 <= y < h) or not skin(x, y):
            continue
        face.add((x, y))
        stack += [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
    if len(face) < w * h // 5:
        raise SystemExit("mascot.png: couldn't find the face to put the balaclava on")

    # How much of each pixel the opening (rim included) and its inside cover, drawn large and
    # shrunk for smooth edges.
    def cover(inset):
        mask = Image.new("L", (w * SUPER, h * SUPER), 0)
        left, top, right, bottom = (v * SUPER for v in EYE_OPENING)
        i = inset * SUPER
        box = (left + i, top + i, right - i, bottom - i)
        ImageDraw.Draw(mask).rounded_rectangle(box, (OPENING_RADIUS - inset) * SUPER, 255)
        return mask.resize((w, h), Image.BOX).load()

    outer, inner = cover(0), cover(OPENING_RIM)
    dx, dy = math.floor(LOOK[0] * w), math.ceil(LOOK[1] * h)
    for left, top, right, bottom in EYES:
        for y in range(top, bottom + 1):
            for x in range(left, right + 1):
                ink = min(px[x, y][:3]) < 250
                inside = all(inner[x + sx, y + sy] == 255 for sx in (0, dx) for sy in (0, dy))
                if ink and not inside:
                    raise SystemExit(f"the eye opening {EYE_OPENING} crowds the eye at {x, y}")
    line = (ART_OUTLINE,) * 3
    for x, y in face:
        skin_share = (px[x, y][0] - ART_OUTLINE) / (255 - ART_OUTLINE)
        knit = [o + (k - o) * skin_share for o, k in zip(line, KNIT)]
        o, i = outer[x, y] / 255, inner[x, y] / 255
        mixed = (round(k * (1 - o) + l * (o - i) + c * i) for k, l, c in zip(knit, line, px[x, y]))
        px[x, y] = (*mixed, 255)
    img.save(INCOGNITO)


def split_eyes(path, boxes):
    """Writes the mascot at `path` as two layers the same size: its face with the eyes painted out
    (-face.png) and the eyes alone (-eyes.png). The eyes sit on flat white, so how dark a pixel is
    says how much of it is eye."""
    img = Image.open(path).convert("RGBA")
    face, eyes = img.copy(), Image.new("RGBA", img.size, (0, 0, 0, 0))
    px, fp, ep = img.load(), face.load(), eyes.load()
    for left, top, right, bottom in boxes:
        edge = [(x, y) for x in range(left, right + 1) for y in (top, bottom)]
        edge += [(x, y) for y in range(top, bottom + 1) for x in (left, right)]
        if any(min(px[x, y][:3]) < 250 for x, y in edge):
            raise SystemExit(f"{path.name}: the eye box {left, top, right, bottom} cuts through more than white face")
        for y in range(top, bottom + 1):
            for x in range(left, right + 1):
                ink = 255 - min(px[x, y][:3])
                ep[x, y] = (ART_OUTLINE, ART_OUTLINE, ART_OUTLINE, min(255, round(ink * 255 / (255 - ART_OUTLINE))))
                fp[x, y] = (255, 255, 255, 255)
    face.save(path.with_name(f"{path.stem}-face.png"))
    eyes.save(path.with_name(f"{path.stem}-eyes.png"))


def main():
    TRAY.mkdir(parents=True, exist_ok=True)
    black, white = (0, 0, 0, 255), (255, 255, 255, 255)
    render("idleTemplate", 18, tray_icon(black))
    # The busy animation blinks: idle, half, shut, half (timings in src/main/tray.ts).
    render("blinkHalfTemplate", 18, tray_icon(black, HALF_OPEN))
    render("blinkShutTemplate", 18, tray_icon(black, 0))
    for bar, colour in (("Light", black), ("Dark", white)):
        render(f"unread{bar}", 18, tray_icon(colour, badge_colour=GREEN))
        render(f"waiting{bar}", 18, tray_icon(colour, badge_colour=AMBER))
        render(f"error{bar}", 18, tray_icon(colour, failed=True))
    render("dotGreen", 16, menu_dot(GREEN))
    render("dotAmber", 16, menu_dot(AMBER))
    render("warningRed", 16, menu_warning())
    render("dotGreyTemplate", 16, menu_dot((0, 0, 0, 140)))
    render("hourglassSky", 16, menu_hourglass(SKY))
    app_icon()
    mascot()
    incognito_mascot()
    split_eyes(MASCOT, EYES)
    split_eyes(INCOGNITO, EYES)


if __name__ == "__main__":
    main()
