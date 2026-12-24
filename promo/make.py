"""Builds both promo videos. Needs ffmpeg, and: pip install skia-python numpy scipy
python make.py            (about 10 minutes on a 4-thread laptop)"""
import os, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from timeline import FPS, TOTAL
here = os.path.dirname(os.path.abspath(__file__)); tmp = tempfile.mkdtemp(prefix="promo-"); frames = round(TOTAL * FPS); parts = 8
run = lambda *a: subprocess.run(a, check=True, cwd=here)
start = time.time()
def segment(job):
    fmt, i = job; run(sys.executable, "video.py", fmt, str(frames * i // parts), str(frames * (i + 1) // parts), f"{tmp}/{fmt}{i}.mp4"); print(f"{fmt} part {i + 1}/{parts} done, {time.time() - start:.0f}s", flush=True)
def audio():
    run(sys.executable, "sound.py", f"{tmp}/mix.wav")
    run("ffmpeg", "-y", "-loglevel", "error", "-i", f"{tmp}/mix.wav", "-af", "acompressor=threshold=-16dB:ratio=1.5:attack=20:release=200,volume=2dB,alimiter=limit=0.84:level=false", "-ar", "48000", f"{tmp}/master.wav")
with ThreadPoolExecutor(3) as pool:
    a = pool.submit(audio); list(pool.map(segment, [(f, i) for f in "LP" for i in range(parts)])); a.result()
for fmt, name in (("L", "trade-helper-landscape.mp4"), ("P", "trade-helper-portrait.mp4")):
    with open(f"{tmp}/{fmt}.txt", "w") as f: f.writelines(f"file '{fmt}{i}.mp4'\n" for i in range(parts))
    run("ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-i", f"{tmp}/{fmt}.txt", "-i", f"{tmp}/master.wav", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", f"{here}/{name}")
    print(name, "ready", flush=True)
