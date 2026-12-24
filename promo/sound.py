"""Original soundtrack and effects, synthesised from the shared timeline. python sound.py out.wav"""
import sys, wave
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from timeline import *
SR = 48000; N = int(TOTAL * SR); rng = np.random.default_rng(5)
dry, wet, music = np.zeros((N, 2)), np.zeros((N, 2)), np.zeros((N, 2))
T = lambda d: np.arange(int(d * SR)) / SR
noise = lambda d: rng.uniform(-1, 1, int(d * SR))
def filt(x, f, kind): return sosfilt(butter(2, f, kind, fs=SR, output="sos"), x, axis=0)
def put(bus, x, t, g=1., pan=0.):
    i = int(t * SR)
    if i < 0: x = x[-i:]; i = 0
    x = x[:max(0, N - i)]
    if x.ndim == 1: x = np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)], 1) * 1.2
    bus[i:i + len(x)] += x * g
def fx(x, t, g=1., pan=0., rev=.25): put(dry, x, t, g, pan); put(wet, x, t, g * rev, pan)
def env(t, a, d): return np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / d)
def mid(m): return 440 * 2 ** ((m - 69) / 12)
def sweep(f0, f1, d, p=1.): t = T(d); return np.sin(2 * np.pi * np.cumsum(f0 + (f1 - f0) * (t / d) ** p) / SR)
def bell(f, d=1.6):
    t = T(d); return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * k) for r, a, k in ((1, 1, 3), (2.01, .45, 5), (3.9, .2, 9), (5.4, .1, 14)))
def saw(f, d, det=.004):
    t = T(d); return sum(2 * ((f * (1 + x) * t + p) % 1) - 1 for x, p in ((-det, .1), (0, .43), (det, .77))) / 3
def svsweep(x, f0, f1, q=.8):          # noise band that moves, for whooshes
    out = np.zeros_like(x); lo = bp = 0.; fs = 2 * np.sin(np.pi * np.minimum(np.geomspace(f0, f1, len(x)), 9000) / SR)
    for i in range(len(x)): lo += fs[i] * bp; hp = x[i] - lo - q * bp; bp += fs[i] * hp; out[i] = bp
    return out

def click(t, g=.5):
    d = .05; fx(filt(noise(d), [1800, 7000], "band") * np.exp(-T(d) * 130), t, g * 1.4, rev=.1); fx(np.sin(2 * np.pi * 210 * T(.06)) * np.exp(-T(.06) * 70), t, g, rev=.1)
def key(t, g=.16): d = .035; fx(filt(noise(d), [1200 * rng.uniform(.8, 1.3), 5200], "band") * np.exp(-T(d) * 170), t, g, rng.uniform(-.3, .3), .12)
def whoosh(t, d=.5, g=.35, f0=300, f1=3500): x = svsweep(noise(d), f0, f1); fx(x * np.sin(np.pi * np.linspace(0, 1, len(x)) ** 1.6) ** 2, t, g)
def heart(t, g):
    for dt, a in ((0, 1), (.13 if g < .75 else .1, .65)): x = sweep(95, 42, .2, .4) * env(T(.2), .004, .06); fx(x + .3 * np.tanh(3 * x), t + dt, g * a, rev=.12)
def slam(t, g=1.):
    t_ = T(1.6); boom = np.sin(2 * np.pi * np.cumsum(38 + 110 * np.exp(-t_ * 16)) / SR) * np.exp(-t_ * 3.4)
    clang = sum(a * np.sin(2 * np.pi * f * t_ + p) * np.exp(-t_ * k) for f, a, k, p in ((317, .5, 9, 0), (523, .4, 11, 1), (841, .35, 14, 2), (1370, .28, 18, 3), (2230, .2, 25, 4)))
    hit = filt(noise(.3), 5000, "low") * np.exp(-T(.3) * 22); x = np.tanh(1.8 * boom); fx(x, t, .95 * g, rev=.2); fx(clang, t, .3 * g, rev=.8); fx(hit, t, .7 * g, rev=.5)
    for dt in (.09, .14): click(t + dt, .3 * g)               # bolt dropping into place
def pop(t, notes=(76, 83), g=.22):
    for i, m in enumerate(notes): fx(bell(mid(m), .9), t + i * .09, g, .2 * (-1) ** i, .4)

# ── part one: tension ─────────────────────────────────────────────────────────
HBS = heartbeats()
for h in HBS: heart(h, .42 + .5 * min(1, max(0, h - DIP) / 4) if h < REWIND else .8)
t = T(CLOSE); dr = (np.sin(2 * np.pi * 55 * t) + .5 * np.sin(2 * np.pi * 55.4 * t) + .35 * filt(saw(55, CLOSE)[:len(t)], 260, "low")) * np.minimum(1, t / 1.5)
put(music, dr, 0, .16)
d = CLOSE - DIP; t = T(d); ris = sum(np.sin(2 * np.pi * np.cumsum(f * (1 + .5 * (t / d) ** 2)) / SR) for f in (220, 233.1, 329.6)) * (t / d) ** 2; put(dry, ris * (1 + .3 * np.sin(2 * np.pi * 7 * t)), DIP, .075); put(wet, ris, DIP, .04)
put(dry, filt(noise(d), 3000, "high") * (t / d) ** 3, DIP, .07)
for x in np.arange(.4, CLOSE, .3): key(x, .045)                 # market ticking
for x, m in ((1.3, 64), (1.5, 57), (1.7, 71)): fx(bell(mid(m), 1.), x, .09, rev=.6)
whoosh(.55, .5, .15); whoosh(DIP + .4, .5, .2, 2500, 250); whoosh(6.5, .45, .2)
click(CLOSE, .9); fx(sweep(170, 48, .9, .5) * np.exp(-T(.9) * 4), CLOSE + .02, .75, rev=.6)
t = T(1.1); fx(np.sin(2 * np.pi * 3150 * t) * np.exp(-t * 3) * np.minimum(1, t / .1), CLOSE + .1, .022, rev=.5)
for x, m in ((9.6, 69), (10.3, 67), (11.0, 64), (11.7, 65)): fx(filt(bell(mid(m), 2.2), 1500, "low"), x, .2, rev=.9)      # price leaves without you
fx(filt(bell(mid(76), 2.4), 1100, "low"), MISSED - .1, .28, rev=1.); fx(filt(bell(mid(75), 2.4), 1100, "low"), MISSED + .25, .22, rev=1.)
# rewind: earlier audio played backwards, speeding up, through tape flutter
d = REPLAY - REWIND; src = (dry + wet)[int((REWIND - 5) * SR):int(REWIND * SR)][::-1].mean(1); q = np.linspace(0, 1, int(d * SR)); pos = (q ** 1.25 * .97 + .004 * np.sin(2 * np.pi * 9 * q * d)) * (len(src) - 2)
rw = np.interp(np.clip(pos, 0, len(src) - 1), np.arange(len(src)), src); e = np.minimum(1, q * 12) * np.minimum(1, (1 - q) * 9)
fx(rw * e, REWIND, 1.1); chirp = np.sin(2 * np.pi * np.cumsum(500 + 1900 * q + 260 * np.sin(2 * np.pi * 13 * q * d)) / SR); fx(chirp * e * (.6 + .4 * np.sign(np.sin(2 * np.pi * 17 * q * d))), REWIND, .055)
whoosh(REWIND, d, .3, 500, 5000)
whoosh(SLAM - .55, .55, .7, 180, 2600); slam(SLAM, 1.05); whoosh(SLAM + .3, .4, .2); whoosh(LOGO - .4, .6, .28)
for i, m in enumerate((69, 72, 76, 81)): fx(bell(mid(m), 1.5), LOGO + .2 + i * .12, .13, (i - 1.5) / 3, .6)

# ── part two: interface ───────────────────────────────────────────────────────
whoosh(DETECT - .15, .45, .3); pop(DETECT + .12); pop(TP_SET, (81, 88), .2); click(LOCK_CLICK)
whoosh(LOCKED - .45, .45, .55, 180, 2400); slam(LOCKED, .8); whoosh(DOORS_OPEN, .6, .35, 2200, 300)
whoosh(TEMPT - .15, .45, .3); click(FEAR, .45); fx(sweep(190, 120, .35) * np.exp(-T(.35) * 8), FEAR + .02, .3)
for i in range(26): key(TYPE0 + (TYPE1 - TYPE0) * i / 26 + rng.uniform(-.012, .012), .2)
click(CONFIRM, .55); whoosh(COOL - .15, .4, .25)
for i in range(6): x = np.sin(2 * np.pi * (1050 if i % 2 else 1400) * T(.09)) * np.exp(-T(.09) * 55); fx(x, COOL + i * COUNT_STEP, .3, rev=.35); heart(COOL + i * COUNT_STEP, .35)
whoosh(HOLD - .2, .5, .3)
d = HIT - HOLD - .3; t = T(d); up = filt(noise(d), 1500, "high") * (t / d) ** 2.5; put(dry, up, HOLD + .3, .15); put(wet, up, HOLD + .3, .05)
for i, m in enumerate((72, 76, 79, 84, 88, 91)): fx(bell(mid(m), 2.2), HIT + i * .065, .24, (i - 2.5) / 4, .6)
fx(np.sin(2 * np.pi * np.cumsum(45 + 90 * np.exp(-T(1.) * 14)) / SR) * np.exp(-T(1.) * 4), HIT, .7); cr = filt(noise(1.8), 4500, "high") * np.exp(-T(1.8) * 2.6); fx(cr, HIT, .16, rev=.4); fx(cr, SLAM, .14, rev=.4)
whoosh(LEARN - .15, .45, .3); pop(LEARN + .1, (79, 84), .16); whoosh(STATS - .05, .5, .3)
for i in range(33): key(JTYPE0 + (JTYPE1 - JTYPE0) * i / 33 + rng.uniform(-.012, .012), .15)
for i, x in enumerate((END, END2, END3)): slam(x, .42 + .06 * i); whoosh(x - .22, .25, .3)
whoosh(CARD - .4, .5, .4)
for i, m in enumerate((72, 76, 79, 84, 88)): fx(bell(mid(m), 3.), CARD + .1 + i * .11, .17, (i - 2) / 3, .8)
pop(CARD + .85, (84, 91), .14)

# ── music: 100 bpm, Am F C G, lands on the slam ───────────────────────────────
CHORDS = [(57, 60, 64, 71), (53, 57, 60, 67), (48, 55, 64, 71), (55, 59, 62, 69)]; ROOT = [33, 29, 36, 31]; duck = np.ones(N)
bars = int(round((CARD - SLAM) / BAR)) + 1
for b in range(bars):
    t0 = SLAM + b * BAR; ch, ro = CHORDS[b % 4], ROOT[b % 4]; quiet = TEMPT - .1 <= t0 < HOLD - .1; final = t0 >= CARD - 1.3; full = t0 >= HIT - 3.7
    if final: ch, ro, L = (48, 55, 64, 71, 74), 36, 3.6
    else: L = BAR
    if b == 14: t0 = SLAM + b * BAR
    t = T(L + .5); e = np.minimum(1, t / .08) * np.minimum(1, (L + .5 - t) / .5) * (np.exp(-t * .55) if final else 1)
    for i, m in enumerate(ch):
        x = filt(saw(mid(m), L + .5)[:len(t)], 700 if quiet else 1700 if full else 1200, "low") * e; put(music, x, t0, .075, (i - 1.5) / 2.2); put(wet, x, t0, .03, (1.5 - i) / 2)
    if final:
        put(music, np.sin(2 * np.pi * mid(ro) * T(3)) * np.exp(-T(3) * 1.1), t0, .3); continue
    for s in range(8):
        x = t0 + s * BEAT / 2; bs = filt(saw(mid(ro + (12 if s in (3, 6) else 0)), .28), 420 if quiet else 750, "low") * env(T(.28), .005, .11)
        if not quiet or s % 4 == 0: put(music, bs, x, .36)
        if b >= 2 and not quiet:
            m = ch[[0, 2, 3, 1, 2, 3, 1, 2][s]] + 12; p = filt(saw(mid(m), .3), 2600, "low") * env(T(.3), .003, .07); put(music, p, x, .1, .5 * (-1) ** s); put(wet, p, x, .06); put(music, p, x + BEAT * .75, .035, -.5 * (-1) ** s)
            put(music, filt(noise(.05), 7500, "high") * np.exp(-T(.05) * 90), x + BEAT / 4 * (s % 2), .1 if s % 2 else .06, .25)
    for k in range(4):
        x = t0 + k * BEAT
        if b >= 1 and not quiet:
            kt = T(.3); put(music, np.sin(2 * np.pi * np.cumsum(46 + 120 * np.exp(-kt * 38)) / SR) * np.exp(-kt * 11), x, .62)
            i = int(x * SR); n = int(.24 * SR); duck[i:i + n] = np.minimum(duck[i:i + n], np.linspace(.45, 1, n)[:len(duck[i:i + n])])
            if k % 2 and b >= 2: cp = filt(noise(.18), [900, 5500], "band") * np.exp(-T(.18) * 26); put(music, cp, x, .24); put(wet, cp, x, .1)

# ── mix ───────────────────────────────────────────────────────────────────────
irn = int(1.9 * SR); ir = rng.normal(0, 1, (irn, 2)) * np.exp(-np.arange(irn) / SR * 3.6)[:, None]; ir = filt(filt(ir, 5500, "low"), 220, "high"); ir /= np.sqrt((ir ** 2).sum(0))
rev = np.stack([fftconvolve(wet[:, c], ir[:, c])[:N] for c in (0, 1)], 1)
music[int(SLAM * SR):] *= 1.75                 # the drop should feel bigger than the effects
low = filt(music, 130, "low"); mix = dry + (music - low) * (.55 + .45 * duck)[:, None] + low + rev * .8
cut = int((CLOSE + .02) * SR); mix = filt(mix, 28, "high"); fo = int(.9 * SR); mix[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
mix = np.tanh(mix * 1.15) ; mix *= .89 / np.abs(mix).max()
with wave.open(sys.argv[1], "wb") as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype("<i2").tobytes())
