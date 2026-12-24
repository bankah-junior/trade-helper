"""Trade Helper promo, drawn frame by frame. python video.py L|P sheet|<start> <end> <out>"""
import sys, math, random, subprocess, os, functools
import numpy as np, skia
from timeline import *

HERE = os.path.dirname(os.path.abspath(__file__))
P = sys.argv[1] == "P" if len(sys.argv) > 1 else False
W, H = (1080, 1920) if P else (1920, 1080)
TEAL, LIME, BLUE, PURPLE = 0x36E2C4, 0xB6F26B, 0x3BA9F5, 0x8B7CF6
WHITE, MUTED, RED, GREEN, AMBER, NAVY = 0xF4F8FC, 0x9AAAC0, 0xFF4D5E, 0x3DDC84, 0xF9A825, 0x070D1A

# ── helpers ───────────────────────────────────────────────────────────────────
cl = lambda x, a=0., b=1.: max(a, min(b, x))
def ez(x): x = cl(x); return x * x * (3 - 2 * x)
def out(x): return 1 - (1 - cl(x)) ** 4
def back(x): x = cl(x) - 1; return 1 + 2.4 * x ** 3 + 1.4 * x ** 2
def ap(t, s, d=.4): return ez((t - s) / d)
def win(t, a, b, i=.35, o=.25): return ez((t - a) / i) * (1 - ez((t - b + o) / o))
def lerp(a, b, k): return a + (b - a) * k
def C(h, a=1.): return skia.Color((h >> 16) & 255, (h >> 8) & 255, h & 255, int(255 * cl(a)))
def fill(h, a=1., **k): return skia.Paint(Color=C(h, a), AntiAlias=True, **k)
def stroke(h, w, a=1., **k):
    return skia.Paint(Color=C(h, a), AntiAlias=True, Style=skia.Paint.kStroke_Style, StrokeWidth=w,
                      StrokeCap=skia.Paint.kRound_Cap, StrokeJoin=skia.Paint.kRound_Join, **k)
def blur(s): return skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, s)
def poly(pts, close=False):
    p = skia.Path(); p.moveTo(*pts[0])
    for q in pts[1:]: p.lineTo(*q)
    if close: p.close()
    return p
FACE = {k: skia.Typeface.MakeFromFile(f"{HERE}/fonts/{f}.ttf") for k, f in
        dict(b="space-grotesk-700", m="space-grotesk-500", c="jetbrains-mono-500").items()}
@functools.lru_cache(None)
def font(k, s): f = skia.Font(FACE[k], s); f.setSubpixel(True); return f
def tw(s, k, z): return font(k, z).measureText(s)
def text(c, s, x, y, z, col=WHITE, a=1., k="b", al="l"):
    if a <= 0: return
    w = tw(s, k, z); x -= {"l": 0, "c": w / 2, "r": w}[al]
    c.drawString(s, x, y, font(k, z), fill(col, a))
def rr(c, x, y, w, h, r, p): c.drawRoundRect(skia.Rect.MakeXYWH(x, y, w, h), r, r, p)
@functools.lru_cache(40)
def shot(n, crop=None):
    im = skia.Image.open(f"{HERE}/shots/{n}.png")
    if crop: im = im.makeSubset(skia.IRect.MakeLTRB(*crop))
    n = skia.Surface(im.width(), im.height()); n.getCanvas().drawImage(im, 0, 0); return n.makeImageSnapshot().withDefaultMipmaps()
@functools.lru_cache(None)
def modal(n):
    """Crops an overlay screenshot to its dialog, found by the dialog's own background colour."""
    px = shot(n).toarray(colorType=skia.kRGBA_8888_ColorType)[..., :3].astype(int)
    ys, xs = np.where(np.abs(px - (30, 41, 59)).sum(-1) < 4); xs, ys = xs[(ys > 200) & (ys < 1600)], ys[(ys > 200) & (ys < 1600)]
    return shot(n, (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
SAMP = skia.SamplingOptions(skia.FilterMode.kLinear, skia.MipmapMode.kLinear)

def headline(c, lines, t, t0, t1, sub=None, z=None, y=None, center=None):
    """Words rise in one after another. lines = [[(word, colour), ...], ...]"""
    if t < t0 or t > t1: return
    z = z or (104 if P else 108); center = P if center is None else center
    maxw = W - 160 if P or center or y == HY else 760
    for ln in lines:
        w = tw(" ".join(x for x, _ in ln), "b", z)
        if w > maxw: z = z * maxw / w
    z = round(z); y = y if y is not None else (360 if P else 440)
    o = 1 - ez((t - t1 + .22) / .22); i = 0
    for ln in lines:
        x = W / 2 - tw(" ".join(q for q, _ in ln), "b", z) / 2 if center else 120
        for wd, col in ln:
            k = out((t - t0 - i * .09) / .5); i += 1
            if k > 0:
                c.save(); c.clipRect(skia.Rect.MakeLTRB(-50, y - z, W + 50, y + z * .32))
                text(c, wd, x, y + (1 - k) * z * 1.1, z, col, o); c.restore()
            x += tw(wd + " ", "b", z)
        y += z * 1.04
    if sub:
        k = out((t - t0 - .45) / .6); sz = 38 if P else 34
        for j, s in enumerate(sub):
            text(c, s, W / 2 if center else 122, y - z * .42 + j * sz * 1.36 + (1 - k) * 24, sz, MUTED, k * o, "m", "c" if center else "l")

# ── backdrop ──────────────────────────────────────────────────────────────────
def hexpts(cx, cy, r, rot=0): return [(cx + r * math.sin(math.radians(60 * i + rot)), cy - r * math.cos(math.radians(60 * i + rot))) for i in range(6)]
@functools.lru_cache(2)
def hexgrid():
    p = skia.Path(); r = 92; w = r * math.sqrt(3)
    for j in range(-1, int(H / (1.5 * r)) + 3):
        for i in range(-1, int(W / w) + 3): p.addPath(poly(hexpts(i * w + (j % 2) * w / 2, j * 1.5 * r, r), True))
    return p
def blob(c, x, y, r, col, a):
    c.drawCircle(x, y, r, skia.Paint(Shader=skia.GradientShader.MakeRadial((x, y), r, [C(col, a), C(col, a * .35), C(col, 0)], [0, .45, 1])))
SMALL = skia.Surface(W // 6, H // 6)
@functools.lru_cache(1)
def gridimg():
    s = skia.Surface(W + 320, H); s.getCanvas().drawPath(hexgrid(), stroke(0x8FB8E8, 1.2, .045)); return s.makeImageSnapshot()
def backdrop(full, t, danger=0., glow=1.):
    c = SMALL.getCanvas(); c.resetMatrix(); c.scale(1 / 6, 1 / 6); c.clear(C(NAVY)); m = max(W, H); g = glow * (1 - .8 * danger)
    blob(c, W * (.18 + .05 * math.sin(t * .35)), H * .12, m * .55, TEAL, .17 * g)
    blob(c, W * .9, H * (.92 + .04 * math.cos(t * .3)), m * .6, PURPLE, .20 * g)
    if danger: blob(c, W / 2, H * .6, m * .75, RED, .22 * danger)
    full.drawImageRect(SMALL.makeImageSnapshot(), skia.Rect.MakeXYWH(-40, -40, W + 80, H + 80), skia.SamplingOptions(skia.FilterMode.kLinear))
    full.drawImage(gridimg(), -(t * 9) % 159.35 - 159.35, 0, skia.SamplingOptions(skia.FilterMode.kLinear))

# ── price story ───────────────────────────────────────────────────────────────
ENTRY, SL, TP = 1.1, 1.096, 1.112
ax = [-40, -32, -24, -14, -8, 0, 6, 12, 18, 22, 26, 30, 35, 39, 44, 47, 50, 56]
ay = [1.0992, 1.0972, 1.0980, 1.1005, 1.0991, 1.1, 1.1024, 1.1013, 1.0991, 1.0986, 1.0967, 1.0988, 1.1030, 1.1012, 1.1072, 1.1060, 1.112, 1.1127]
IDX = np.arange(-40, 57); r_ = np.random.default_rng(11)
PX = np.interp(IDX, ax, ay) + r_.normal(0, .00038, len(IDX)) * (~np.isin(IDX, ax))
mid = (IDX > 0) & (IDX < 50); PX[mid] = np.clip(PX[mid], 1.0966, 1.1112)
HI = np.maximum(PX, np.roll(PX, 1)) + r_.uniform(.0001, .0005, len(PX)); LO = np.minimum(PX, np.roll(PX, 1)) - r_.uniform(.0001, .0005, len(PX))
LO[mid] = np.maximum(LO[mid], 1.0963); HI[mid] = np.minimum(HI[mid], 1.1117)
def price(u): return float(np.interp(u, IDX, PX))
def money(v): return f"{'+' if v >= 0 else '-'}${abs(v):.2f}"
CH = (620, 1370) if P else (330, 870)
DX, HX = (27, 610) if P else (40, 1230)
def cy(p): return CH[1] - (p - 1.0948) / (1.1132 - 1.0948) * (CH[1] - CH[0])

def level(c, t, t0, p, name, col, a=1.):
    k = out((t - t0) / .7)
    if k <= 0 or a <= 0: return
    y = cy(p); x1 = W * k
    c.drawLine(0, y, x1, y, stroke(col, 2.5, .75 * a, PathEffect=skia.DashPathEffect.Make([14, 12], 0)))
    z = 26 if P else 24; s = f"{name}  {p:.4f}"; w = tw(s, "c", z) + 34; x = W - 70 - w
    b = ap(t, t0 + .35, .3) * a
    rr(c, x, y - 24, w, 48, 12, fill(NAVY, b)); rr(c, x, y - 24, w, 48, 12, fill(col, .18 * b)); rr(c, x, y - 24, w, 48, 12, stroke(col, 2, b))
    text(c, s, x + 17, y + 9, z, col, b, "c")

def chart(c, u, t, a=1., ghost_from=None, col=TEAL, pulse=0.):
    """Candles plus a glowing price line whose tip sits at index u."""
    X = lambda i: HX + (i - u) * DX
    lo = max(-40, int(u - HX / DX) - 1); idx = [i for i in range(lo, int(math.floor(u)) + 1)]
    for i in idx:
        if i <= -40: continue
        o, q = PX[i + 39], PX[i + 40]; g = ghost_from is not None and i > ghost_from
        cc = GREEN if q >= o else RED; al = a * (.16 if g else .42)
        c.drawLine(X(i), cy(HI[i + 40]), X(i), cy(LO[i + 40]), stroke(cc, 2, al))
        y0, y1 = sorted((cy(o), cy(q))); rr(c, X(i) - DX * .3, y0, DX * .6, max(3, y1 - y0), 3, fill(cc, al))
    pts = [(X(i), cy(price(i))) for i in idx] + [(X(u), cy(price(u)))]
    def draw(ps, h, al, dash=False):
        if len(ps) < 2: return
        p = poly(ps); e = {"PathEffect": skia.DashPathEffect.Make([4, 14], 0)} if dash else {}
        c.drawPath(p, stroke(h, 16, .35 * al, MaskFilter=blur(12))); c.drawPath(p, stroke(h, 6, al, **e))
    if ghost_from is None: draw(pts, col, a)
    else:
        g = min(ghost_from, u); gp = (X(g), cy(price(g)))
        draw([q for q in pts if q[0] < gp[0]] + [gp], RED, a); draw([gp] + [q for q in pts if q[0] > gp[0]], MUTED, a * .75, True)
    x, y = pts[-1]; h = col if ghost_from is None else MUTED
    c.drawCircle(x, y, 16 + 34 * pulse, fill(h, .28 * a * (1 - .4 * pulse))); c.drawCircle(x, y, 11, fill(WHITE, a))
    return x, y

def ticket(c, t, u, a=1., press=0., dead=False, slide=0.):
    """Illustrated position bar with the button that causes all the trouble. Returns the button centre."""
    w, h = (880, 118) if P else (820, 104); x, y = W / 2 - w / 2, (1420 if P else 900) + slide
    v = (price(u) - ENTRY) * 10000
    rr(c, x, y, w, h, 22, fill(0x101A2E, .96 * a)); rr(c, x, y, w, h, 22, stroke(0x3A4C6B, 2, a))
    b = y + h / 2 + 12; text(c, "EURUSD", x + 32, b, 34, WHITE, a); text(c, "BUY 0.10", x + 182, b - 1, 26, MUTED, a, "c")
    text(c, money(v), x + w - 250, b, 36, GREEN if v >= 0 else RED, a, "c", "r")
    bw, bh = 196, h - 32; bx, by = x + w - bw - 16, y + 16; s = 1 - .07 * press
    c.save(); c.translate(bx + bw / 2, by + bh / 2); c.scale(s, s)
    rr(c, -bw / 2, -bh / 2, bw, bh, 14, fill(0x33415C if dead else RED, a)); text(c, "Closed" if dead else "Close", 0, 11, 32, WHITE, a * (.6 if dead else 1), "b", "c"); c.restore()
    return bx + bw / 2, by + bh / 2

def cursor(c, x, y, a=1., press=0.):
    if a <= 0: return
    s = (2.5 if P else 2.2) * (1 - .14 * press)
    p = poly([(0, 0), (0, 21), (5.2, 16.4), (8.8, 24.4), (12.4, 22.8), (8.9, 15), (15.6, 14.6)], True)
    c.save(); c.translate(x, y); c.scale(s, s)
    c.drawPath(p, fill(0, .55 * a, MaskFilter=blur(3))); c.drawPath(p, fill(WHITE, a)); c.drawPath(p, stroke(0x0B1220, 1.4, a)); c.restore()
def ripple(c, x, y, t, t0, col=WHITE, r=130):
    k = (t - t0) / .55
    if 0 < k < 1: c.drawCircle(x, y, 14 + r * out(k), stroke(col, 7 * (1 - k) + 1, 1 - k))

# ── logo and hexagon doors ────────────────────────────────────────────────────
def logo(c, cx, cy_, size, k=1., a=1.):
    """The app icon redrawn as vectors so it can assemble itself."""
    if a <= 0 or k <= 0: return
    s = size / 414; c.save(); c.translate(cx, cy_); c.scale(s, s); c.translate(-256, -256)
    v = [(256, 49), (437, 153), (437, 359), (256, 463), (75, 359), (75, 153)]
    c.drawPath(poly(v, True), fill(0x101A2B, a * ap(k, 0, .3)))
    grad = skia.GradientShader.MakeLinear([(0, 49), (0, 463)], [C(TEAL), C(BLUE), C(PURPLE)], [.1, .52, .9])
    full = poly(v + [v[0]]); m = skia.PathMeasure(full, False); seg = skia.Path(); m.getSegment(0, m.getLength() * out(k / .55), seg, True)
    for wd, al, b in ((16, .5, 12), (6, 1, 0)):
        p = stroke(WHITE, wd, a * al); p.setShader(grad)
        if b: p.setMaskFilter(blur(b))
        c.drawPath(seg, p)
    for i, (x, top, h) in enumerate(((166, 270, TEAL), (233, 227, 0x55DDB4), (300, 187, 0x7BDB8E))):
        q = back((k - .3 - i * .09) / .35); c.drawRect(skia.Rect.MakeLTRB(x, 338 - (338 - top) * q, x + 45, 338), fill(h, a))
    q = out((k - .6) / .35)
    if q > 0:
        ln = poly([(166, 270), (233, 230), (300, 190), (352, 152)]); m = skia.PathMeasure(ln, False); sg = skia.Path(); m.getSegment(0, m.getLength() * q, sg, True)
        c.drawPath(sg, stroke(0x7FEBB0, 26, .5 * a, MaskFilter=blur(9))); c.drawPath(sg, stroke(0x7FEBB0, 12, a)); c.drawCircle(166, 270, 9, fill(WHITE, a))
        z = back((k - .85) / .15) if k > .85 else 0
        if z > 0: c.save(); c.translate(356, 150); c.scale(z, z); c.translate(-356, -150); c.drawPath(poly([(320, 152), (357, 148), (348, 184)]), stroke(LIME, 13, a, )); c.restore()
    c.restore()

@functools.lru_cache(None)
def wedge(i):
    R = math.hypot(W, H) * .62; cx, cy_ = W / 2, H / 2; v = hexpts(cx, cy_, R); cols = [TEAL, BLUE, PURPLE, PURPLE, BLUE, TEAL]
    tri = poly([(cx, cy_), v[i], v[(i + 1) % 6]], True); b = tri.getBounds().makeOutset(40, 40).roundOut(); s = skia.Surface(b.width(), b.height()); c = s.getCanvas(); c.translate(-b.left(), -b.top())
    c.drawPath(tri, skia.Paint(AntiAlias=True, Shader=skia.GradientShader.MakeLinear([(cx, cy_), ((v[i][0] + v[(i + 1) % 6][0]) / 2, (v[i][1] + v[(i + 1) % 6][1]) / 2)], [C(0x18263F), C(0x0A1222)])))
    for f in (.28, .52, .8):
        q = [(lerp(cx, p[0], f), lerp(cy_, p[1], f)) for p in (v[i], v[(i + 1) % 6])]; c.drawLine(*q[0], *q[1], stroke(cols[i], 2.5, .22))
    c.drawPath(tri, stroke(cols[i], 14, .55, MaskFilter=blur(12))); c.drawPath(tri, stroke(cols[i], 3.5, .9)); return s.makeImageSnapshot(), b.left(), b.top()
def doors(c, gap, a=1., heat=0.):
    """Six wedges that slide together into one hexagon. gap 0 = shut."""
    if a <= 0 or gap >= 1: return
    if a < 1: c.saveLayerAlpha(None, int(255 * a))
    for i in range(6):
        ang = math.radians(60 * i + 30); d = gap * math.hypot(W, H) * .62; im, x, y = wedge(i); c.drawImage(im, round(x + math.sin(ang) * d), round(y - math.cos(ang) * d))
    if heat > .03: c.drawRect(skia.Rect.MakeWH(W, H), skia.Paint(Color=C(BLUE, .22 * heat), BlendMode=skia.BlendMode.kPlus))
    if a < 1: c.restore()
def shock(c, t, t0, col=TEAL):
    k = (t - t0) / .8
    if 0 <= k < 1:
        for j, wd in enumerate((20, 6)): c.drawPath(poly(hexpts(W / 2, H / 2, 60 + out(k - j * .07) * max(W, H) * .8), True), stroke(col, wd * (1 - k) + 1, (1 - k) * .8))
        if k < .25: c.drawRect(skia.Rect.MakeWH(W, H), fill(WHITE, .55 * (1 - k / .25)))

# ── tilted UI cards ───────────────────────────────────────────────────────────
@functools.lru_cache(64)
def halo(iw, ih, us, glow, radius):
    u = us / 100; m = 110 * u; s = skia.Surface(int((iw + 2 * m) / 8) + 1, int((ih + 2 * m) / 8) + 1); c = s.getCanvas(); c.scale(1 / 8, 1 / 8); c.translate(m, m)
    rr(c, 0, 26 * u, iw, ih, radius, fill(0, .55, MaskFilter=blur(34 * u))); rr(c, 0, 0, iw, ih, radius, fill(glow, .22, MaskFilter=blur(30 * u))); return s.makeImageSnapshot(), m
def card(c, im, cx, cy_, w, ry=0., rx=0., a=1., radius=40, scale=1., glow=TEAL):
    """Draws a screenshot in perspective. Returns a function mapping image pixels to the screen."""
    iw, ih = im.width(), im.height(); s = w / iw * scale; f = 2600.; dst = []
    for x, y in ((-iw / 2, -ih / 2), (iw / 2, -ih / 2), (iw / 2, ih / 2), (-iw / 2, ih / 2)):
        x, y = x * s, y * s; a1, a2 = math.radians(ry), math.radians(rx)
        X, Z = x * math.cos(a1), x * math.sin(a1); Y, Z = y * math.cos(a2) - Z * math.sin(a2), y * math.sin(a2) + Z * math.cos(a2)
        q = f / (f + Z); dst.append(skia.Point(cx + X * q, cy_ + Y * q))
    m = skia.Matrix(); m.setPolyToPoly([skia.Point(0, 0), skia.Point(iw, 0), skia.Point(iw, ih), skia.Point(0, ih)], dst)
    if a > 0:
        c.save(); c.concat(m); r = skia.Rect.MakeWH(iw, ih); u = 1 / s
        h, m_ = halo(iw, ih, round(iw / w * 100), glow, radius); hp = skia.Paint(); hp.setAlphaf(cl(a)); c.drawImageRect(h, skia.Rect.MakeXYWH(-m_, -m_, h.width() * 8, h.height() * 8), skia.SamplingOptions(skia.FilterMode.kLinear), hp)
        c.save(); c.clipRRect(skia.RRect.MakeRectXY(r, radius, radius), True); p = skia.Paint(AntiAlias=True); p.setAlphaf(cl(a)); c.drawImage(im, 0, 0, SAMP, p); c.restore()
        rr(c, 0, 0, iw, ih, radius, stroke(0x6F8FBF, 2.2 * u, .55 * a)); c.restore()
    return lambda x, y: (lambda q: (q.x(), q.y()))(m.mapXY(x, y))
def tag(c, s, a):
    z = 24 if P else 20; w = tw(s, "c", z) + 32; x = W / 2 - w / 2 if P else W - 70 - w; y = 1530 if P else 968
    rr(c, x, y, w, 40, 20, fill(0x18263F, .85 * a)); text(c, s, x + 16, y + 27, z, MUTED, a, "c")

# ── scenes ────────────────────────────────────────────────────────────────────
HB = heartbeats()
def beat(t):
    p = [b for b in HB if b <= t]; return math.exp(-(t - p[-1]) * 7) if p else 0.
HY = 330 if P else 170
def story(c, t):
    danger = ap(t, 5.4, 2.6) * (1 - ap(t, CLOSE + .4, .8)) if t < REWIND else ap(t, REPLAY, .8) * .8
    backdrop(c, t, danger, .9)
    if t < DIP: u = lerp(-9, 13, ez(t / DIP) * .35 + .65 * t / DIP)
    elif t < CLOSE: u = lerp(13, 26, (t - DIP) / (CLOSE - DIP))
    elif t < GHOST: u = 26
    elif t < REWIND: u = lerp(26, 50, ez((t - GHOST) / (MISSED - GHOST)))
    elif t < REPLAY: u = lerp(50, 24.5, ez((t - REWIND) / (REPLAY - REWIND - .1)))
    else: u = lerp(24.5, 26, (t - REPLAY) / 1.2)
    closed = CLOSE <= t < REPLAY - .5; la = 1
    level(c, t, 1.7, TP, "TARGET", LIME, la); level(c, t, 1.3, ENTRY, "ENTRY", BLUE, la); level(c, t, 1.5, SL, "STOP", RED, la)
    sh = beat(t) * danger * 7; c.save(); c.translate(random.Random(int(t * 30)).uniform(-sh, sh), random.Random(int(t * 30) + 9).uniform(-sh, sh))
    chart(c, u, t, ap(t, .1, .6), 26 if closed else None, RED if danger > .35 and not closed else TEAL, beat(t))
    if closed:
        X = HX + (26 - u) * DX; Y = cy(price(26)); k = back((t - CLOSE) / .35)
        c.save(); c.translate(X, Y); c.scale(k, k); c.drawCircle(0, 0, 26, fill(RED)); c.drawLine(-9, -9, 9, 9, stroke(WHITE, 6)); c.drawLine(9, -9, -9, 9, stroke(WHITE, 6)); c.restore()
    if MISSED - .1 <= t < REWIND: ripple(c, HX, cy(TP), t, MISSED - .1, LIME, 220)
    ta = ap(t, 4.6, .4); press = win(t, CLOSE - .08, CLOSE + .2, .08, .12)
    if ta > 0:
        bx, by = ticket(c, t, min(u, 26) if closed else u, ta, press, closed, (1 - out((t - 4.6) / .5)) * 80)
        if t < REWIND: k = ez((t - 6) / 2.2)
        else: k = ez((t - REPLAY + .1) / .95)
        j = 9 * k * (1 if t < CLOSE else 0); q = random.Random(int(t * 15)); sx, sy = (W * .9, H * 1.02)
        ca = ap(t, 6, .3) * (1 - ap(t, CLOSE + .6, .3)) if t < REWIND else ap(t, REPLAY - .1, .15)
        cursor(c, lerp(sx, bx, k) + q.uniform(-j, j), lerp(sy, by, k) + q.uniform(-j, j), ca, press)
        ripple(c, bx, by, t, CLOSE, RED)
    c.restore()
    headline(c, [[("You", WHITE), ("had", WHITE), ("a", WHITE), ("plan.", TEAL)]], t, .7, DIP + .3, y=HY, center=P)
    headline(c, [[("Then", WHITE), ("it", WHITE), ("dipped.", RED)]], t, DIP + .5, 6.5, y=HY, center=P)
    headline(c, [[("You", WHITE), ("panicked.", RED)]], t, 6.6, GHOST, y=HY, center=P)
    L2 = [[("Then", WHITE), ("it", WHITE), ("hit", WHITE)], [("your", WHITE), ("target.", LIME)]] if P else [[("It", WHITE), ("hit", WHITE), ("your", WHITE), ("target.", LIME)]]
    headline(c, L2, t, GHOST + .4, MISSED - .1, y=HY, center=P)
    headline(c, [[("Without", WHITE), ("you.", RED)]], t, MISSED, REWIND, y=HY, center=P)
    if t > REPLAY - .1:
        g = 1 - ez((t - SLAM + .5) / .5) ** 2
        if t > SLAM - .5: doors(c, g)

def rewind_fx(surf, t):
    c = surf.getCanvas(); im = surf.makeImageSnapshot(); k = win(t, REWIND, REPLAY, .15, .25); r = random.Random(int(t * 30)); y = 0
    while y < H:
        h = r.randint(14, 110); dx = r.uniform(-1, 1) ** 3 * 90 * k; R = skia.Rect.MakeXYWH(0, y, W, h)
        c.drawImageRect(im, R, skia.Rect.MakeXYWH(dx, y, W, h), skia.SamplingOptions())
        if abs(dx) > 14: c.drawRect(R, fill(r.choice([TEAL, PURPLE, BLUE]), .16 * k, ))
        y += h
    for yy in range(0, H, 6): c.drawRect(skia.Rect.MakeXYWH(0, yy, W, 2), fill(0, .22 * k))
    yb = (t * 1500) % (H + 300) - 150; c.drawRect(skia.Rect.MakeXYWH(0, yb, W, 60), fill(WHITE, .07 * k))
    a = k * (.65 + .35 * math.sin(t * 22)); z = 92 if P else 100; s = "REWIND"; w = tw(s, "b", z); x = W / 2 - w / 2 + 70; y = HY
    for j in (0, 1): c.drawPath(poly([(x - 90 - j * 58, y - z * .36), (x - 34 - j * 58, y - z * .72), (x - 34 - j * 58, y)], True), fill(TEAL, a))
    text(c, s, x, y, z, WHITE, a)

def reveal(c, t):
    backdrop(c, t); e = t - SLAM; doors(c, 0, 1 - ap(t, LOGO - .35, .5), math.exp(-e * 3)); shock(c, t, SLAM)
    headline(c, [[("Not", WHITE), ("this", WHITE), ("time.", TEAL)]], t, SLAM + .35, LOGO - .1, z=130 if P else 170, y=H / 2 + 45, center=True)
    k = (t - LOGO + .1) / 1.3; o = 1 - ap(t, DETECT - .25, .25); sz = 380 if P else 330; ly = H / 2 - (190 if P else 130)
    if k > 0:
        logo(c, W / 2, ly - (1 - o) * 60, sz * (1 + .02 * (t - LOGO)), k, o)
        q = out((t - LOGO - .55) / .6); text(c, "Trade Helper", W / 2, ly + sz * .5 + 150 + (1 - q) * 30, 118, WHITE, q * o, "b", "c")
        q = out((t - LOGO - .85) / .6)
        for j, s in enumerate(["Locks MetaTrader 5", "while your trade runs"] if P else ["Locks MetaTrader 5 while your trade runs"]):
            text(c, s, W / 2, ly + sz * .5 + 222 + j * 56 + (1 - q) * 24, 42, MUTED, q * o, "m", "c")

VX, VY = (540, 1040) if P else (1330, 540)
def detect(c, t):
    backdrop(c, t); e = t - DETECT; k = back(e / .7); o = 1 - ap(t, LOCKED - .15, .15)
    im = shot("det2" if t >= TP_SET else "det1", (4, 4, 1356, 996)); pr = win(t, LOCK_CLICK - .08, LOCK_CLICK + .2, .08, .12)
    M = card(c, im, VX + (0 if P else (1 - k) * 500), VY + ((1 - k) * 600 if P else 0), 880 if P else 860, lerp(-34, -9, k) + 3 * math.sin(e), 4 * math.cos(e * .8), min(1, e / .2), 56, 1 + .012 * e - .015 * pr, AMBER if t < TP_SET else TEAL)
    q = (t - TP_SET) / .8
    if 0 < q < 1:
        pts = [M(x, y) for x, y in ((896, 420), (1282, 420), (1282, 632), (896, 632))]; c.drawPath(poly(pts, True), stroke(LIME, 5 + 16 * (1 - q), 1 - q)); c.drawPath(poly(pts, True), stroke(LIME, 26, .6 * (1 - q), MaskFilter=blur(16)))
    bx, by = M(985, 850); m = ez((t - 23.9) / 1.1); cursor(c, lerp(W * 1.02, bx, m), lerp(H * .95, by, m), ap(t, 23.9, .2), pr); ripple(c, bx, by, t, LOCK_CLICK, BLUE)
    headline(c, [[("It", WHITE), ("spots", WHITE)], [("your", WHITE), ("trade.", TEAL)]], t, DETECT + .15, LOCKED, ["Entry, stop and target,", "read straight from MT5."])
    if t > LOCKED - .45: doors(c, 1 - ez((t - LOCKED + .45) / .45) ** 2)

def locked(c, t):
    e = t - LOCKED; backdrop(c, t); k = out((t - DOORS_OPEN) / .9); o = 1 - ap(t, TEMPT - .2, .2)
    im = shot("ov_idle", (850, 0, 2350, 1800)) if P else shot("ov_idle", (640, 0, 2560, 1800))
    card(c, im, VX, VY + (55 if P else 0), (700 if P else 930) , 0 if P else lerp(-4, -13, k), 3 * math.sin(e * .8), o, 36, lerp(1.35, 1, k) + .01 * e, BLUE)
    headline(c, [[("One", WHITE), ("click.", WHITE)], [("MT5", BLUE), ("locks.", BLUE)]], t, DOORS_OPEN + .35, TEMPT, ["Your stop and target stay", "active at your broker."])
    if t < DOORS_OPEN + .7: doors(c, ez((t - DOORS_OPEN) / .7) ** 1.5, 1, math.exp(-e * 4))
    shock(c, t, LOCKED, BLUE)

def tempt(c, t):
    backdrop(c, t, .55 * win(t, TEMPT, COOL + .4, .5, .5)); e = t - TEMPT; w = 880 if P else 830; o = 1 - ap(t, HOLD - .2, .2)
    if t < COOL:
        if t < FEAR: n = "ov_close0"
        elif t < TYPE0: n = "ov_close1"
        else: n = f"ov_type{max(2, min(26, 2 * int(13 * (t - TYPE0) / (TYPE1 - TYPE0) + .5))):02d}"
        k = back(e / .6); pr = win(t, CONFIRM - .08, CONFIRM + .2, .08, .1); x = ap(t, COOL - .15, .15)
        im = modal(n); M = card(c, im, VX, VY + (1 - k) * 500, w, -8 + 2 * math.sin(e), 3 * math.cos(e), min(1, e / .2) * (1 - x), 36, 1 + .008 * e, RED if t >= FEAR else BLUE)
        a, b = M(890, 422), M(890, im.height() - 140); m1, m2 = ez((t - TEMPT - .4) / .8), ez((t - TYPE1 - .05) / .55)
        cx = lerp(lerp(W * 1.02, a[0], m1), b[0], m2); cy_ = lerp(lerp(H * .9, a[1], m1), b[1], m2)
        cursor(c, cx, cy_, ap(t, TEMPT + .4, .2) * (1 - x), max(pr, win(t, FEAR - .08, FEAR + .2, .08, .1))); ripple(c, *a, t, FEAR, RED); ripple(c, *b, t, CONFIRM, RED)
    else:
        i = min(5, int((t - COOL) / COUNT_STEP)); f = (t - COOL) / COUNT_STEP % 1 if t < COOL + 6 * COUNT_STEP else 1; k = back((t - COOL) / .5)
        r = w * (.47 if P else .6) * (1 + .02 * (1 - f)); q = cl(1 - (t - COOL) / 2.7 * .1); hp = poly(hexpts(VX, VY, r) + [hexpts(VX, VY, r)[0]]); m = skia.PathMeasure(hp, False); sg = skia.Path(); m.getSegment(0, m.getLength() * q, sg, True)
        c.drawPath(sg, stroke(BLUE, 5, .8 * o * k))
        card(c, modal(f"ov_count{60 - i}"), VX, VY, w, -8 + 2 * math.sin(e), 3 * math.cos(e), k * o, 44, lerp(.8, 1, k) + .03 * (1 - f) ** 3, BLUE)
    headline(c, [[("Want", WHITE), ("out", WHITE)], [("early?", RED)]], t, TEMPT + .1, 32.5, ["No reason, no exit."])
    headline(c, [[("Say", WHITE), ("why.", RED)]], t, 32.6, COOL, ["Fear gets logged as fear."], y=None if P else 500)
    headline(c, [[("Then", WHITE), ("wait.", BLUE)]], t, COOL + .05, HOLD, ["A cooling-off countdown,", "before anything unlocks."], y=None if P else 470)

PART = [(random.Random(i).uniform(0, 6.283), random.Random(i + 99).uniform(.35, 1), random.Random(i + 7).choice([TEAL, LIME, BLUE, PURPLE, WHITE]), random.Random(i + 5).uniform(5, 13)) for i in range(90)]
def hold(c, t):
    backdrop(c, t); e = t - HOLD; u = lerp(26, 50, ez((t - HOLD - .1) / (HIT - HOLD - .1)) * .5 + .5 * cl((t - HOLD - .1) / (HIT - HOLD - .1))); o = 1 - ap(t, LEARN - .2, .2); hit = t >= HIT
    c.saveLayerAlpha(None, int(255 * o * ap(t, HOLD, .25)))
    level(c, t, HOLD - 1, TP, "TARGET", LIME); level(c, t, HOLD - 1, ENTRY, "ENTRY", BLUE); level(c, t, HOLD - 1, SL, "STOP", RED)
    x, y = chart(c, u, t, 1, None, LIME if hit else TEAL, .5 + .5 * math.sin(t * 10.47))
    i = min(9, int(10 * (t - HOLD) / (HIT - HOLD))); im = shot(f"wg{i}"); ww = 640 if P else 600; k = back((e - .1) / .5); f = 1 - ap(t, HIT + .1, .25)
    card(c, im, W / 2 if P else W - 70 - ww / 2, (1470 if P else 170) + (1 - k) * (200 if P else -260), ww, 0, 0, f, 46, 1, BLUE)
    if hit:
        q = (t - HIT) / 1.1
        for an, sp, co, sz in PART:
            if q < 1: d = out(q) * sp * 620; px, py = x + math.cos(an) * d, y + math.sin(an) * d + 260 * q * q; c.save(); c.translate(px, py); c.rotate(an * 57 + q * 300); c.drawPath(poly(hexpts(0, 0, sz * (1 - q * .6)), True), fill(co, 1 - q ** 2)); c.restore()
        for j in range(3): ripple(c, x, y, t, HIT + j * .12, LIME, 420)
    c.restore()
    headline(c, [[("Let", WHITE), ("it", WHITE), ("run.", TEAL)]], t, HOLD + .2, HIT - .02, y=HY, center=P)
    headline(c, [[("Target", LIME), ("hit.", LIME)]], t, HIT + .02, LEARN, y=HY, z=130, center=P)
    if hit: c.drawRect(skia.Rect.MakeWH(W, H), fill(WHITE, .35 * (1 - cl((t - HIT) / .2))))

def learn(c, t):
    backdrop(c, t); e = t - LEARN; o = 1 - ap(t, END - .2, .2); k = back(e / .65); s = ez((t - STATS) / .7)
    n = "jr0" if t < JTYPE0 else f"jr_t{min(33, 3 * (1 + int(11 * (t - JTYPE0) / (JTYPE1 - JTYPE0)))):02d}" if t < JTYPE1 else "jr_t34"
    if P: jx, jy, jw = 540 , lerp(1040, 1010, s), 820
    else: jx, jy, jw = lerp(1330, 1290, s), lerp(540, 420, s), 780
    card(c, shot(n, (0, 0, 1610, 1470)), jx, jy + (1 - k) * 600, jw, -8 + 2 * math.sin(e), 3, min(1, e / .2) * o * lerp(1, .55, s), 50, lerp(1, .8, s))
    if t > STATS: card(c, shot("stats", (460, 30, 2700, 1130)), VX, lerp(H * 1.3, 1250 if P else 680, back((t - STATS) / .7)), 950 if P else 980, -6 + 2 * math.sin(e), 2, o, 40, 1, PURPLE)
    tag(c, "Demo data", ap(t, LEARN + .5) * o)
    headline(c, [[("Learn", WHITE), ("from", WHITE)], [("every", TEAL), ("trade.", TEAL)]], t, LEARN + .1, END, ["The journal opens by itself.", "Discipline breaks get counted."])

def end(c, t):
    backdrop(c, t, 0, 1.3); o = 1 - ap(t, CARD - .25, .25); z = 170 if P else 190
    for i, (t0, s, col) in enumerate(((END, "Plan it.", TEAL), (END2, "Lock it.", BLUE), (END3, "Let it run.", LIME))):
        k = out((t - t0) / .35)
        if k > 0 and o > 0:
            nxt = [END2, END3, 99][i]; dim = 1 - .72 * ap(t, nxt, .25); c.save(); c.translate(W / 2, H / 2 + (i - 1) * z * 1.12 + z * .33); q = lerp(1.7, 1, k); c.scale(q, q); text(c, s, 0, 0, z, col, k * o * dim, "b", "c"); c.restore()
    e = t - CARD
    if e > -.1:
        f = 1; ly = H / 2 - (330 if P else 235); sz = 330 if P else 270
        logo(c, W / 2, ly, sz * (1 + .008 * e), (e + .1) / 1.0, f)
        q = out((e - .3) / .5); text(c, "Trade Helper", W / 2, ly + sz / 2 + 135 + (1 - q) * 30, 112, WHITE, q * f, "b", "c")
        q = out((e - .5) / .5); text(c, "For MetaTrader 5 on Windows", W / 2, ly + sz / 2 + 205 + (1 - q) * 24, 42, MUTED, q * f, "m", "c")
        q = back((e - .75) / .5); zz = 46; w = tw(SITE, "b", zz) + 100; y = ly + sz / 2 + (330 if P else 300)
        if e > .75:
            c.save(); c.translate(W / 2, y); c.scale(q, q); g = skia.GradientShader.MakeLinear([(-w / 2, 0), (w / 2, 0)], [C(TEAL), C(LIME)])
            pu = .5 + .5 * math.sin(e * 5.2); rr(c, -w / 2, -52, w, 104, 52, skia.Paint(AntiAlias=True, Shader=g, MaskFilter=blur(26), Alphaf=.25 + .3 * pu)); rr(c, -w / 2, -52, w, 104, 52, skia.Paint(AntiAlias=True, Shader=g)); text(c, SITE, 0, 16, zz, 0x06121A, 1, "b", "c"); c.restore()
        q = ap(e, 1.2); s = "Illustrative chart and demo data. Not financial advice."; text(c, s, W / 2, 1530 if P else 1000, 26 if P else 24, MUTED, .8 * q, "m", "c")

SCENES = [(SLAM, story), (DETECT, reveal), (LOCKED, detect), (TEMPT, locked), (HOLD, tempt), (LEARN, hold), (END, learn), (99, end)]
PIX = np.zeros((H, W, 4), np.uint8)
SURF = skia.Surface.MakeRasterDirect(skia.ImageInfo.Make(W, H, skia.kBGRA_8888_ColorType, skia.kPremul_AlphaType), PIX, W * 4)   # premultiplied is far faster
def frame(t):
    c = SURF.getCanvas(); c.resetMatrix(); random.seed(int(t * FPS))
    c.save()
    for t0, amp in ((CLOSE, 14), (SLAM, 34), (LOCKED, 24), (HIT, 12)):                       # camera shake on impacts
        if 0 <= t - t0 < .6:
            s = amp * math.exp(-(t - t0) * 8); c.translate(W / 2, H / 2); c.scale(1.03, 1.03) if t0 == SLAM else None; c.translate(-W / 2 + random.uniform(-s, s), -H / 2 + random.uniform(-s, s))
    next(f for e, f in SCENES if t < e)(c, t); c.restore()
    if REWIND <= t < REPLAY: rewind_fx(SURF, t)
    f = max(1 - t / .5, (t - TOTAL + .5) / .45, 0)
    if f > 0: c.drawRect(skia.Rect.MakeWH(W, H), fill(NAVY, f))
    return PIX

if __name__ == "__main__" and sys.argv[2] == "sheet":
    ts = [float(x) for x in sys.argv[4:]]; cols = 4 if not P else 6; tw_, th = (640, 360) if not P else (324, 576)
    S = skia.Surface(cols * tw_, -(-len(ts) // cols) * th)
    for i, t in enumerate(ts): S.getCanvas().drawImageRect((frame(t), SURF.makeImageSnapshot())[1], skia.Rect.MakeXYWH(i % cols * tw_, i // cols * th, tw_ - 4, th - 4), skia.SamplingOptions(skia.FilterMode.kLinear, skia.MipmapMode.kLinear))
    S.makeImageSnapshot().save(sys.argv[3])
elif __name__ == "__main__":
    a, b, path = int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgra", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-vf", "noise=c0s=5:c1s=5:c2s=5,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
        "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-threads", "2", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", path], stdin=subprocess.PIPE)
    for i in range(a, b): ff.stdin.write(frame(i / FPS).tobytes())
    ff.stdin.close(); sys.exit(ff.wait())
