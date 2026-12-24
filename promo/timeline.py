"""One timeline drives both the picture (video.py) and the sound (sound.py). Seconds."""
FPS = 30
SITE = "test-tradehelper.netlify.app"
BAR, BEAT = 2.4, 0.6                       # 100 bpm once the music drops
PLAN, DIP, CLOSE, GHOST, MISSED = 0.0, 4.2, 8.4, 9.5, 12.4
REWIND, REPLAY, SLAM, LOGO = 13.2, 15.0, 16.2, 18.6
DETECT, TP_SET, LOCK_CLICK = 21.0, 23.1, 25.2
LOCKED, DOORS_OPEN = 25.8, 26.2
TEMPT, FEAR, TYPE0, TYPE1, CONFIRM, COOL = 30.6, 31.9, 32.3, 34.1, 34.8, 35.1
HOLD, HIT = 37.8, 41.4
LEARN, JTYPE0, JTYPE1, STATS = 42.6, 43.1, 44.7, 45.0
END, END2, END3, CARD, TOTAL = 47.4, 48.6, 49.8, 51.0, 55.2
COUNT_STEP = 0.45

def heartbeats():
    out, t = [], 0.5
    while t < CLOSE - 0.05:
        out.append(t)
        k = max(0, min(1, (t - 3.4) / (CLOSE - 3.4)))
        t += 60 / (62 + 100 * k ** 1.3)
    t = REPLAY - 0.1
    while t < SLAM - 0.1:
        out.append(t); t += 0.4
    return out
