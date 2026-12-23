"""Second step after build.py: drops the weak finds, starts each clip where it can be heard, makes the few sounds no recording covered, and writes sounds/index.json.

    uv run --with numpy tools/sounds/extras.py      needs ffmpeg
"""
import json, os, subprocess
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "..", "..", "sounds"); R = 24000
DROP = {"whistling", "fanfare", "music box"}  # what was found under these names wasn't that sound
rng = np.random.default_rng(7); T = lambda s: np.arange(int(R * s)) / R
sweep = lambda f: np.sin(2 * np.pi * np.cumsum(f) / R)


def place(length, notes):
    x = np.zeros(int(R * length))
    for at, w in notes: i = int(at * R); n = min(len(w), len(x) - i); x[i:i + n] += w[:n]
    return x


def bell(f, s=1.2, v=1): t = T(s); return v * sum(a * np.sin(2 * np.pi * f * m * t) * np.exp(-t * d) for m, a, d in ((1, 1, 4), (2.76, .35, 8), (5.4, .15, 14)))
def comb(f, s=1.5): t = T(s); return sum(a * np.sin(2 * np.pi * f * m * t) * np.exp(-t * d) for m, a, d in ((1, 1, 3.5), (2, .25, 6), (4.02, .2, 10)))  # a music box tooth
def horn(f, s): t = T(s); env = np.minimum(1, t / .03) * np.minimum(1, (s - t) / .06); return env * sum(np.sin(2 * np.pi * f * k * t) / k ** (1.1 + .5 * np.exp(-t * 20)) for k in range(1, 12))
hz = lambda n: 440 * 2 ** ((n - 69) / 12)


def thud(f=52, s=.22): t = T(s); return sweep(f * (1 + 1.2 * np.exp(-t * 30))) * np.exp(-t * 16)


def whistle(a, b, s): t = T(s); k = t / s; return (sweep(a * (b / a) ** k * (1 + .012 * np.sin(2 * np.pi * 6 * t))) + .02 * rng.normal(size=len(t))) * np.minimum(1, t / .04) * np.minimum(1, (s - t) / .06)


def boing(): t = T(1.1); return sweep(150 + 130 * np.exp(-t * 3) * np.sin(2 * np.pi * (9 + 7 * t) * t) + 60 * t) * np.exp(-t * 3.2) + .3 * sweep(320 + 260 * np.exp(-t * 3) * np.sin(2 * np.pi * (9 + 7 * t) * t)) * np.exp(-t * 5)


def hum(): t = T(12); return sum(a * np.sin(2 * np.pi * f * t + .5 * np.sin(2 * np.pi * w * t)) for f, a, w in ((70, 1, .25), (105, .6, .5), (140.5, .4, 1 / 3), (281, .15, .75))) * (1 + .15 * np.sin(2 * np.pi * .5 * t))


SCALE = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103]
TUNE = [(76, 1), (79, 2), (76, 1), (79, 2), (76, .5), (79, .5), (84, 1), (83, 1), (81, 2), (79, 1)]  # Brahms's lullaby
def lullaby():
    at, notes = 0, []
    for n, d in TUNE: notes.append((at * .3, comb(hz(n + 7)))); at += d
    return place(at * .3 + .9, notes)


MADE = [
    ("heartbeat", "heart beat nervous scared thump", 0, place(2.6, [(i * .85 + d, v * thud()) for i in range(3) for d, v in ((0, 1), (.27, .7))])),
    ("boing", "boing spring bounce jump cartoon", 0, boing()),
    ("magic sparkle", "magic spell wand fairy sparkle twinkle glitter star wish", 0, place(2.6, [(i * .07 + rng.uniform(0, .02), bell(hz(n + 12), .9, .5 + .5 * rng.random())) for i, n in enumerate(SCALE + SCALE[-4:][::-1])])),
    ("slide whistle up", "slide whistle up rise fly launch", 0, whistle(500, 1900, .9)),
    ("slide whistle down", "slide whistle down fall drop slip", 0, whistle(1900, 420, 1.1)),
    ("robot beeps", "robot beep boop computer talk", 0, place(1.7, [(i * .14, np.sign(np.sin(2 * np.pi * f * T(.1))) * .5 * np.minimum(1, (.1 - T(.1)) / .01)) for i, f in enumerate([660, 880, 520, 1040, 780, 1320, 600, 990, 1180, 700, 1400])])),
    ("fanfare", "fanfare tada triumph victory king queen royal hooray", 0, place(2.2, [(0, horn(hz(67), .16)), (.18, horn(hz(67), .16)), (.36, horn(hz(67), .16))] + [(.54, horn(hz(n), 1.4) * .7) for n in (60, 67, 72, 76)])),
    ("music box", "music box lullaby toy sleep bedtime", 0, lullaby()),
    ("spaceship humming", "spaceship space rocket ufo engine hum robot", 1, hum()),
]
src = next(p for p in (os.path.join(OUT, "found.json"), os.path.join(OUT, "index.json")) if os.path.exists(p))
index = [r[:5] for r in json.load(open(src)) if r[1] not in DROP and len(r[0]) > 1]


def save(name, x): subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(R), "-ac", "1", "-i", "-", "-b:a", "48k", os.path.join(OUT, name + ".mp3")], input=x.astype(np.float32).tobytes(), check=True)


def ready(row):
    """A sound is alone for a second and a half at most before the voice comes in, so it has to be heard by then."""
    if row[4]: return row
    x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", os.path.join(OUT, row[0] + ".mp3"), "-ac", "1", "-ar", str(R), "-f", "f32le", "-"], capture_output=True, check=True).stdout, np.float32).copy()
    n = R // 50; k = 5; e = np.sqrt(np.convolve((x[:len(x) // n * n].reshape(-1, n) ** 2).mean(1), np.ones(k) / k, "full")[:len(x) // n] + 1e-12)
    a = max(0, int(np.argmax(e >= e.max() * .4)) - k - 1) * n
    if a > R * .1: x = x[a:]; x[:1200] *= np.linspace(0, 1, 1200)
    head = x[:int(R * 1.5)]; m = min(len(head), R // 10); loud = np.sqrt((head[:len(head) // m * m].reshape(-1, m) ** 2).mean(1)).max(); want = .09
    if loud < want: x = np.tanh(x * min(8, want / loud) / .85) * .85  # brings up the quiet ones, and rounds off their peaks
    save(row[0], x); return [*row[:3], round(len(x) / R, 2), row[4]]


with ThreadPoolExecutor(6) as pool: index = list(pool.map(ready, index))
for i, (name, words, bed, x) in enumerate(MADE, 1):
    g = np.abs(x); v = x[g > g.max() * .05]; x = x * min(.1 / np.sqrt((v * v).mean()), .8 / g.max())
    if not bed: x[-1200:] *= np.linspace(1, 0, 1200)
    save(str(i), x)
    index.append([str(i), name, words, round(len(x) / R, 2), bed])
ids = {r[0] for r in index}
for f in os.listdir(OUT):
    if f.endswith(".mp3") and f[:-4] not in ids: os.remove(os.path.join(OUT, f))
p = os.path.join(OUT, "credits.txt"); lines = open(p).read().split("\n")
open(p, "w").write("\n".join(l for l in lines if "\t" not in l or l.split("\t")[0] in ids))
json.dump(index, open(os.path.join(OUT, "index.json"), "w"), separators=(",", ":")); print(len(index), "sounds,", len({r[1] for r in index}), "kinds")
