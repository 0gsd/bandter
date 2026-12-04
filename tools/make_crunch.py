#!/usr/bin/env python3
"""
make_crunch.py -- generates every raster in public/img/ for bandter.org.

    python3 tools/make_crunch.py

Needs Pillow and numpy (pip install pillow numpy). Deterministic: fixed RNG
seeds, so re-running reproduces the same files (given the same Pillow/libjpeg
and the same fonts -- text uses the classic web-safe fonts where the OS has
them and falls back to Pillow's built-in face where it does not).

How the look is made
--------------------
Every image is drawn SMALL (64-256 px), then pushed through real baseline
JPEG compression at quality 1-12, often many generations in a row with the
image nudged a few pixels between saves so the 8x8 block grid lands somewhere
new each time and the damage compounds ("re-saved 100 times"). The decoded
result is stored as a small palette PNG, i.e. the artifacts are frozen
losslessly. The stylesheet then scales those PNGs up 2-4x with
`image-rendering: pixelated`, which is what makes the DCT blocks razor sharp
on a retina screen while the HTML text on top stays crisp.

Outputs (all in public/img/)
    crunch-bg.png      256x256 tile  page backdrop (dark, colourful, tileable)
    crunch-gray.png    128x128 tile  neutral mid-gray artifacts; CSS tints it
                                     with background-blend-mode
    crunch-paper.png   128x128 tile  cream "paper" with faint block stains
    banding.png         64x64        vertical gradient crushed x100 (repeat-x)
    banner-main.png    320x64        site banner, ghost of the logo baked in
    logo-crunch.png    216x54        the official logo after a hard life; CSS
                                     shows displaced slices of it over the
                                     real (crisp, untouched) SVG
    banner-band.png    240x48        band banner (stage lights); hue-rotated
                                     per band in CSS
    melt-main.png      320x24 RGBA   datamosh drips hanging off banner-main
    melt-band.png      240x24 RGBA   ditto for banner-band
    gigs.png           256x256 tile  fake blown-out gig photos; avatars are
                                     crops of this
    tree.png           160x160       the Tree of Blogs, fig. 1
    b-crunch.png        32x32        the favicon "b" after a hard life: a
                                     decorative bullet (tree root, footer)
    88x31/*.png         88x31        footer web badges (with the "b")

Official artwork is never modified or regenerated here:
    public/img/bandter-logo.svg                  the site logo
    public/img/bandter-favicon.svg / .png        THE favicon (the only one)
The crunched logo derivatives are made from tools/assets/bandter-logo@4x.png,
a plain transparent rasterisation of the logo SVG (regenerate it with
tools/rasterize_logo.sh if the SVG ever changes). The "b" derivatives are
made straight from public/img/bandter-favicon.png.
"""
import io
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "public", "img"))

LOGO_PNG = os.path.join(HERE, "assets", "bandter-logo@4x.png")   # 1152x288 RGBA
MARK_PNG = os.path.join(OUT, "bandter-favicon.png")              # official "b", 256x256 RGBA
LOGO_DEEP = (36, 29, 74)        # a shade under the logo's #362d67
LOGO_CREAM = (251, 246, 239)    # #fbf6ef


def logo(width, bg=None):
    """The official logo scaled to `width` px (4:1). RGBA, or flattened on bg."""
    im = Image.open(LOGO_PNG).convert("RGBA")
    im = im.resize((width, round(width / 4)), Image.LANCZOS)
    if bg is None:
        return im
    flat = Image.new("RGBA", im.size, bg + (255,))
    flat.alpha_composite(im)
    return flat.convert("RGB")


def logo_b(height, bg):
    """The official favicon "b", flattened on bg, `height` px square."""
    im = Image.open(MARK_PNG).convert("RGBA").resize((height, height), Image.LANCZOS)
    flat = Image.new("RGBA", im.size, bg + (255,))
    flat.alpha_composite(im)
    return flat.convert("RGB")


FONT_DIRS = [
    "/System/Library/Fonts/Supplemental",          # macOS
    "/Library/Fonts",
    "/usr/share/fonts/truetype/msttcorefonts",     # Debian ttf-mscorefonts
    "C:/Windows/Fonts",
]


def font(name, size):
    for d in FONT_DIRS:
        for ext in (".ttf", ".TTF"):
            p = os.path.join(d, name + ext)
            if os.path.exists(p):
                return ImageFont.truetype(p, size)
    return ImageFont.load_default()


# --------------------------------------------------------------------------
# JPEG abuse
# --------------------------------------------------------------------------
def jpeg(img, q, sub=2):
    """One real JPEG round trip. sub=2 is 4:2:0 chroma (16px colour blocks)."""
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=int(max(1, q)), subsampling=sub)
    buf.seek(0)
    return Image.open(buf).convert("RGB")


def crush(img, q=3, gens=1, rng=None, roll=(3, 3), qjit=1):
    """Re-save `gens` times. Between saves the pixels are rolled (wrapped) by
    a few px so each generation's block grid cuts the picture differently;
    the offsets are undone at the end and one last grid-aligned save makes
    the final blocks clean. Rolling wraps, so tileable input stays tileable."""
    im = img.convert("RGB")
    ox = oy = 0
    for _ in range(max(0, gens - 1)):
        dx = int(rng.integers(-roll[0], roll[0] + 1)) if roll[0] else 0
        dy = int(rng.integers(-roll[1], roll[1] + 1)) if roll[1] else 0
        ox += dx
        oy += dy
        im = Image.fromarray(np.roll(np.asarray(im), (dy, dx), axis=(0, 1)))
        im = jpeg(im, q + int(rng.integers(-qjit, qjit + 1)))
    im = Image.fromarray(np.roll(np.asarray(im), (-oy, -ox), axis=(0, 1)))
    return jpeg(im, q)


def save(img, name, colors=64):
    path = os.path.join(OUT, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if img.mode == "RGBA":
        img = img.quantize(colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    elif colors:
        img = img.convert("RGB").quantize(colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    img.save(path, optimize=True)
    print(f"{name:28s} {os.path.getsize(path):7d} bytes")


# --------------------------------------------------------------------------
# Raw material
# --------------------------------------------------------------------------
def plasma(n, rng, terms=6, maxf=3):
    """Tileable 0..1 field: a sum of sines with integer frequencies."""
    y, x = np.mgrid[0:n, 0:n] / n * 2 * np.pi
    v = np.zeros((n, n))
    for _ in range(terms):
        fx, fy = rng.integers(-maxf, maxf + 1, size=2)
        if fx == 0 and fy == 0:
            fx = 1
        v += np.sin(fx * x + fy * y + rng.uniform(0, 2 * np.pi)) * rng.uniform(0.4, 1.0)
    return (v - v.min()) / (v.max() - v.min())


def ramp(v, stops):
    """Map a 0..1 field through colour stops [(pos, (r,g,b)), ...]."""
    pos = np.array([s[0] for s in stops])
    cols = np.array([s[1] for s in stops], dtype=float)
    out = np.zeros(v.shape + (3,))
    for c in range(3):
        out[..., c] = np.interp(v, pos, cols[:, c])
    return out


def to_img(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def datamosh(a, rng, n=14, mb=16):
    """Fake P-frame damage: copy macroblock-aligned rectangles from the wrong
    place, and smear a few block rows sideways. Wraps, so tiles survive."""
    h, w = a.shape[:2]
    a = a.copy()
    for _ in range(n):
        bw, bh = int(rng.integers(1, 6)) * mb, int(rng.integers(1, 3)) * mb
        x, y = int(rng.integers(0, w // mb)) * mb, int(rng.integers(0, h // mb)) * mb
        sx, sy = int(rng.integers(-3, 4)) * mb // 2, int(rng.integers(-2, 3)) * mb
        src = np.roll(a, (sy, sx), axis=(0, 1))
        ys = np.arange(y, y + bh) % h
        xs = np.arange(x, x + bw) % w
        a[np.ix_(ys, xs)] = src[np.ix_(ys, xs)]
    for _ in range(n // 3):                           # sideways smears
        y = int(rng.integers(0, h // mb)) * mb
        x = int(rng.integers(0, w))
        ln = int(rng.integers(2, 8)) * mb
        xs = np.arange(x, x + ln) % w
        a[y:y + mb // 2, xs] = a[y:y + mb // 2, x:x + 1]
    return a


def stage(w, h, rng, cones=7, heads=True, dim=1.0):
    """A fake gig photo: coloured light cones in haze, crowd silhouettes."""
    im = Image.new("RGB", (w, h), (6, 3, 14))
    lights = [(255, 40, 190), (0, 220, 255), (255, 150, 0), (190, 255, 0),
              (120, 60, 255), (255, 40, 40), (255, 255, 255)]
    for i in range(cones):
        layer = Image.new("RGB", (w, h), (0, 0, 0))
        d = ImageDraw.Draw(layer)
        x0 = rng.uniform(0, w)
        x1 = x0 + rng.uniform(-w * 0.45, w * 0.45)
        spread = rng.uniform(w * 0.03, w * 0.12)
        col = lights[int(rng.integers(0, len(lights)))]
        col = tuple(int(c * rng.uniform(0.35, 0.9) * dim) for c in col)
        d.polygon([(x0 - 1, -2), (x0 + 1, -2), (x1 + spread, h), (x1 - spread, h)], fill=col)
        d.ellipse([x0 - 3, -3, x0 + 3, 3], fill=(255, 255, 255))
        layer = layer.filter(ImageFilter.GaussianBlur(rng.uniform(0.8, 2.2)))
        im = Image.fromarray(np.clip(np.asarray(im).astype(int) + np.asarray(layer), 0, 255).astype(np.uint8))
    if heads:
        d = ImageDraw.Draw(im)
        x = -4.0
        while x < w + 4:
            r = rng.uniform(h * 0.07, h * 0.13)
            y = h - rng.uniform(0, h * 0.12)
            d.ellipse([x - r, y - r * 2.2, x + r, y], fill=(4, 2, 10))
            d.rectangle([x - r * 1.5, y - r * 0.4, x + r * 1.5, h], fill=(4, 2, 10))
            if rng.random() < 0.25:                   # an arm in the air
                d.line([x + r, y - r, x + r * 2, y - r * 4.5], fill=(4, 2, 10), width=max(1, int(r * 0.6)))
            x += r * rng.uniform(1.6, 2.6)
    return im


def melt(banner, rng, h=24):
    """Datamosh drips: each column group repeats the banner's last pixel row
    downward for a random length, fading out. RGBA."""
    src = np.asarray(banner.convert("RGB"))
    w = src.shape[1]
    out = np.zeros((h, w, 4), dtype=np.uint8)
    x = 0
    while x < w:
        cw = int(rng.choice([1, 2, 2, 4, 8]))
        ln = int(h * rng.random() ** 1.7)
        if rng.random() < 0.18:
            ln = h
        col = src[-1, x].astype(float)
        for y in range(ln):
            t = y / max(1, ln)
            out[y, x:x + cw, :3] = np.clip(col * (1 - 0.35 * t), 0, 255)
            out[y, x:x + cw, 3] = 255 if t < 0.75 else int(255 * (1 - (t - 0.75) / 0.25) ** 0.5)
        x += cw
    return Image.fromarray(out, "RGBA")


# --------------------------------------------------------------------------
# The images
# --------------------------------------------------------------------------
def crunch_bg():
    rng = np.random.default_rng(2005)
    n = 256
    v = plasma(n, rng, terms=7, maxf=3)
    a = ramp(v, [
        (0.00, (8, 4, 22)), (0.22, (44, 14, 96)), (0.40, (12, 62, 84)),
        (0.52, (10, 8, 30)), (0.66, (104, 14, 92)), (0.80, (28, 16, 70)),
        (0.93, (214, 150, 0)), (1.00, (255, 60, 200)),
    ])
    a += (plasma(n, rng, 4, 6)[..., None] - 0.5) * 34
    a = datamosh(a, rng, n=22)
    hot = [(255, 0, 200), (0, 235, 255), (198, 255, 0), (255, 255, 255)]
    for _ in range(9):                                # stuck macroblocks
        x, y = rng.integers(0, n // 8, size=2) * 8
        a[y:y + 8, x:x + 8] = hot[int(rng.integers(0, len(hot)))]
    im = to_img(a)
    d = ImageDraw.Draw(im)
    words = ["bandter", "SETLIST", "11", "encore", "1 2 3 4", "banter", "thank you goodnight", "////"]
    for i in range(16):                               # text garbage: gives the DCT something to ring on
        f = font(["Impact", "Verdana Bold", "Courier New Bold"][i % 3], int(rng.integers(9, 30)))
        col = tuple(int(c * rng.uniform(0.25, 0.6)) for c in hot[int(rng.integers(0, 3))])
        d.text((int(rng.integers(-20, n - 30)), int(rng.integers(-6, n - 12))), words[i % len(words)], font=f, fill=col)
    im = crush(im, q=9, gens=14, rng=rng)
    im = jpeg(im, 6)
    save(im, "crunch-bg.png", 96)


def crunch_gray():
    rng = np.random.default_rng(1999)
    n = 128
    a = np.full((n, n, 3), 128.0)
    for c in range(3):                                # faint chroma drift
        a[..., c] += (plasma(n, rng, 5, 4) - 0.5) * 46
    a += (plasma(n, rng, 6, 9)[..., None] - 0.5) * 60
    a += rng.normal(0, 16, (n, n, 1))
    a = datamosh(a, rng, n=10, mb=16)
    im = to_img(a)
    d = ImageDraw.Draw(im)
    for i in range(10):                               # hard edges -> mosquito noise
        x, y = (int(v) for v in rng.integers(0, n, size=2))
        g = int(rng.choice([70, 96, 160, 190]))
        d.line([(x, y), (x + int(rng.integers(8, 60)), y)], fill=(g, g, g), width=int(rng.integers(1, 3)))
    im = crush(im, q=10, gens=8, rng=rng)
    b = np.asarray(im).astype(float)
    b = (b - b.mean(axis=(0, 1))) * 1.1 + 128         # keep it neutral for blending
    save(to_img(b), "crunch-gray.png", 48)


def crunch_paper():
    rng = np.random.default_rng(2006)
    n = 128
    a = np.zeros((n, n, 3)) + np.array(LOGO_CREAM, dtype=float) - 3
    for c in range(3):
        a[..., c] += (plasma(n, rng, 5, 5) - 0.5) * 14
    stains = [(255, 214, 236), (208, 244, 248), (238, 250, 190)]
    for _ in range(10):
        x, y = rng.integers(0, n // 16, size=2) * 16
        w = int(rng.integers(1, 3)) * 8
        a[y:y + 8, x:x + w] = stains[int(rng.integers(0, 3))]
    a += rng.normal(0, 5, (n, n, 1))
    im = crush(to_img(a), q=9, gens=6, rng=rng)
    b = np.asarray(im).astype(float)
    # keep only the *damage* (deviation from the mean) and lay it back on the
    # logo's cream, so the tile averages exactly --paper and stays light
    b = np.array(LOGO_CREAM, dtype=float) - 2 + (b - b.mean(axis=(0, 1))) * 0.85
    b = np.clip(b, 224, 255)
    save(to_img(b), "crunch-paper.png", 40)


def banding():
    rng = np.random.default_rng(100)
    n = 64
    y = np.linspace(0, 1, n)[:, None]
    g = 238 - 150 * y ** 1.3 + (plasma(n, rng, 3, 2) - 0.5) * 14
    a = np.dstack([g + 4, g, g - 6])
    # q=14 keeps eight distinct, slightly out-of-order steps with only mild
    # horizontal noise; any lower and the noise rows fight the text on top
    im = crush(to_img(a), q=14, gens=100, rng=rng, roll=(4, 0))
    save(im.convert("L"), "banding.png", 0)


def banners():
    rng = np.random.default_rng(11)
    w, h = 320, 64

    # --- site banner: stage + giant ghost wordmark that rings like a bell
    im = stage(w, h, rng, cones=9, heads=False, dim=0.8).convert("RGBA")
    ghost = logo(380)                                 # bigger than the banner: it gets cropped
    g = np.asarray(ghost).astype(float)
    g[..., :3] *= 0.5                                 # dim it: the crisp SVG sits in front
    g[..., 3] *= 0.8
    im.alpha_composite(Image.fromarray(g.astype(np.uint8), "RGBA"), (-18, -20))
    a = datamosh(np.asarray(im.convert("RGB")).astype(float), rng, n=6, mb=8)
    im = crush(to_img(a), q=10, gens=4, rng=rng, roll=(2, 1))
    save(im, "banner-main.png", 96)
    save(melt(im, rng), "melt-main.png", 48)

    # --- band banner: stage lights + crowd, no text (the band name is HTML)
    rng = np.random.default_rng(12)
    w, h = 240, 48
    im = stage(w, h, rng, cones=13, heads=True, dim=1.0)
    a = datamosh(np.asarray(im).astype(float), rng, n=6, mb=8)
    im = crush(to_img(a), q=7, gens=6, rng=rng, roll=(2, 1))
    save(im, "banner-band.png", 96)
    save(melt(im, rng), "melt-band.png", 48)


def logo_crunch():
    """The logo, flattened on deep purple and re-saved until it hurts."""
    rng = np.random.default_rng(72)
    im = logo(216, LOGO_DEEP)
    im = crush(im, q=11, gens=4, rng=rng, roll=(2, 1))
    save(im, "logo-crunch.png", 64)


def gigs():
    rng = np.random.default_rng(8)
    n = 256
    sheet = Image.new("RGB", (n, n))
    for gy in range(2):
        for gx in range(2):
            sheet.paste(stage(128, 128, rng, cones=6, heads=True, dim=1.0), (gx * 128, gy * 128))
    a = datamosh(np.asarray(sheet).astype(float), rng, n=10)
    im = crush(to_img(a), q=6, gens=8, rng=rng)
    save(im, "gigs.png", 96)


def tree():
    """A literal tree of blogs: recursive branches, every leaf a blog."""
    rng = np.random.default_rng(47)
    n = 160
    im = Image.new("RGB", (n, n), (247, 240, 214))
    d = ImageDraw.Draw(im)
    for y in range(0, n, 2):                          # sky banding
        d.line([(0, y), (n, y)], fill=(236 - y // 4, 244 - y // 5, 250 - y // 8))
    d.rectangle([0, n - 18, n, n], fill=(70, 52, 96))
    leaves = [(255, 0, 190), (0, 200, 235), (170, 230, 0), (255, 122, 0), (255, 240, 60)]

    def branch(x, y, ang, ln, depth):
        x2 = x + np.cos(ang) * ln
        y2 = y - np.sin(ang) * ln
        d.line([(x, y), (x2, y2)], fill=(38, 20, 52), width=max(1, depth))
        if depth <= 1:
            c = leaves[int(rng.integers(0, len(leaves)))]
            s = int(rng.integers(2, 5))
            d.rectangle([x2 - s, y2 - s, x2 + s, y2 + s], fill=c)
            return
        for k in range(int(rng.integers(2, 4))):
            branch(x2, y2, ang + rng.uniform(-0.75, 0.75), ln * rng.uniform(0.62, 0.8), depth - 1)

    branch(n / 2, n - 14, np.pi / 2, 38, 6)
    im = crush(im, q=5, gens=7, rng=rng, roll=(2, 2))
    save(im, "tree.png", 64)


def b_crunch():
    """Decorative only (the real favicon is bandter-favicon.svg/.png)."""
    rng = np.random.default_rng(3)
    im = logo_b(32, LOGO_CREAM)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 29, 32, 32], fill=(255, 0, 190))  # one stuck row of magenta
    save(crush(im, q=10, gens=3, rng=rng, roll=(1, 1)), "b-crunch.png", 32)


def badges():
    """Footer 88x31 buttons. Text is baked in so it rings properly."""
    # (file, line 1, line 2, background, text colour, line-2 colour)
    specs = [
        ("bandter-now", "bandter", "NOW!", (255, 102, 0), (255, 255, 255), (255, 255, 120)),
        ("clap-enabled", "CLAP", "ENABLED", (12, 10, 30), (190, 255, 0), (255, 60, 210)),
        ("best-viewed-at-11", "view at", "ELEVEN", (0, 51, 153), (255, 255, 255), (255, 204, 0)),
        ("valid-banter", "VALID", "BANTER 1.0", (238, 238, 238), (20, 20, 20), (204, 0, 0)),
        ("made-with-setlists", "made w/", "SETLISTS", (200, 0, 150), (255, 255, 255), (255, 255, 120)),
        ("tree-of-blogs", "tree of", "BLOGS", (20, 110, 60), (255, 255, 160), (255, 255, 255)),
    ]
    small = font("Verdana Bold", 9)
    big = font("Impact", 15)
    for i, (name, l1, l2, bg, fg, ac) in enumerate(specs):
        rng = np.random.default_rng(88 + i)
        im = Image.new("RGB", (88, 31), bg)
        d = ImageDraw.Draw(im)
        for y in range(31):                           # cheap glossy gradient
            k = 1.18 - 0.5 * y / 31
            d.line([(0, y), (88, y)], fill=tuple(int(min(255, c * k)) for c in bg))
        d.rectangle([0, 0, 26, 30], fill=LOGO_CREAM)
        b = logo_b(27, LOGO_CREAM)                    # the logo's "b" as the chip
        im.paste(b, ((27 - b.width) // 2 + 1, 2))
        d.text((31, 2), l1, font=small, fill=fg)
        d.text((31, 12), l2, font=big, fill=ac)
        d.rectangle([0, 0, 87, 30], outline=(0, 0, 0))
        d.line([(1, 1), (86, 1)], fill=(255, 255, 255))
        d.line([(1, 1), (1, 29)], fill=(255, 255, 255))
        save(crush(im, q=24, gens=3, rng=rng, roll=(1, 1), qjit=3), f"88x31/{name}.png", 64)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    crunch_bg()
    crunch_gray()
    crunch_paper()
    banding()
    banners()
    logo_crunch()
    gigs()
    tree()
    b_crunch()
    badges()
    total = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(OUT) for f in fs)
    print(f"total image weight: {total / 1024:.1f} KB")
