"""Makes the sound library in sounds/ from FSD50K (public-domain clips only), on a small GPU at Modal.

    modal run tools/sounds/build.py      writes sounds/*.mp3, sounds/found.json and sounds/credits.txt. Then run extras.py.

People have checked every label in FSD50K. On top of that, an audio model (CLAP) scores how well each candidate matches the
words in wanted.txt compared with all the other sounds there, and only the best few of each are kept.
"""
import collections, csv, io, json, os, re, subprocess
import modal

HF = "https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/"
CLAP = "laion/larger_clap_general"


def model_files():
    from huggingface_hub import snapshot_download
    snapshot_download(CLAP, allow_patterns=["*.json", "*.txt", "*.safetensors", "*.bin"])


image = modal.Image.debian_slim(python_version="3.12").apt_install("ffmpeg").pip_install("torch==2.8.0", "transformers==4.56.2", "numpy", "requests").run_function(model_files)
app = modal.App("kids-stories-sounds", image=image)
kept = modal.Volume.from_name("kids-stories-sound-clips", create_if_missing=True)  # downloads, so that another run is quick
RATE, TRY = 24000, 36
UNFIT = re.compile(r"scream|blood|gore|kill|death|dead|die\b|gun|shot|weapon|bomb|war\b|sex|fuck|shit|anus|kiss|horror|scary|creepy|evil|demon|zombie|torture|murder|knife|stab|drunk|beer|wine|vomit|puke|fart|moan|orgasm|weed|coke|stupid|smok|cigar|lighter|toilet paper|hell\b|damn|bitch|ass\b|satan|abuse|cry", re.I)
PEOPLE = {"Speech", "Male_speech_and_man_speaking", "Female_speech_and_woman_speaking", "Child_speech_and_kid_speaking", "Conversation", "Singing", "Shout", "Yell", "Screaming", "Crying_and_sobbing", "Speech_synthesizer"}


def candidates(rows):
    import requests
    get = lambda p: requests.get(HF + p, timeout=120)
    info, labels, where = {}, {}, {}
    for s in ("dev", "eval"):
        info |= get(f"metadata/{s}_clips_info_FSD50K.json").json()
        for r in csv.DictReader(io.StringIO(get(f"labels/{s}.csv").text)): labels[r["fname"]] = set(r["labels"].split(",")); where[r["fname"]] = f"clips/{s}/{r['fname']}.wav"
    free = [k for k in labels if "publicdomain/zero" in info[k]["license"] and not UNFIT.search(info[k]["title"] + " " + " ".join(info[k]["tags"]))]
    for kind, name, words, labs, must in rows:
        labs, rx = set(labs.split(",")), must and re.compile(r"\b(%s)\b" % must, re.I)
        fit = []
        for k in free:
            if not labels[k] & labs or (labels[k] & PEOPLE and name != "busy crowd"): continue
            text = info[k]["title"].replace("_", " ") + " " + " ".join(info[k]["tags"])
            if rx and not rx.search(text): continue
            fit.append((sum(w in text.lower() for w in words.split()) - .4 * len(labels[k]), k))
        yield (kind, name), [(k, where[k], info[k]["title"], info[k]["uploader"]) for _, k in sorted(fit, reverse=True)[:TRY]]


def cut(x, kind):
    """The useful part of a clip, at an even loudness. None when there isn't one."""
    import numpy as np
    if len(x) < RATE * .12: return
    n = RATE // 50; e = np.sqrt((x[:len(x) // n * n].reshape(-1, n) ** 2).mean(1) + 1e-12); top = np.percentile(e, 98)
    if top < 1e-4: return
    if kind == "bed":
        want = RATE * 13
        if len(x) < RATE * 7: return
        if len(x) > want:  # the steadiest stretch
            w = want // n; at = min(range(0, len(e) - w + 1, 25), key=lambda i: e[i:i + w].std() / e[i:i + w].mean()); x = x[at * n:at * n + want]
        e = np.sqrt((x[:len(x) // n * n].reshape(-1, n) ** 2).mean(1) + 1e-12)
        if np.percentile(e, 99) > 9 * np.median(e): return  # sudden bangs would interrupt the story
    else:
        loud = np.flatnonzero(e > top * .06); a = max(0, loud[0] - 1); b = a
        for i in loud:  # stops at the first real pause once there is enough to hear
            if i - b > 35 and b - a > 30 or i - a > 200: break
            b = i
        x = x[a * n:(b + 6) * n]
        if len(x) < RATE * .12: return
    x = x - x.mean(); g = np.abs(x); v = x[g > g.max() * .05]; x = x * min(.1 / np.sqrt((v * v).mean()), .8 / g.max())
    f = min(len(x) // 4, int(RATE * (.02 if kind == "bed" else .25))); x[-f:] *= np.linspace(1, 0, f); x[:48] *= np.linspace(0, 1, 48)
    return x


@app.function(cpu=2, timeout=300)
def choose(rows): return dict(candidates(rows))


@app.function(cpu=2, timeout=600, volumes={"/kept": kept}, max_containers=12)
def fetch(jobs):  # a few machines share the downloads, since the host slows down anyone who asks for too many
    import requests, time
    import numpy as np
    from concurrent.futures import ThreadPoolExecutor
    s = requests.Session()

    def one(job):
        kind, c = job; f = f"/kept/{c[0]}.f32"
        if not os.path.exists(f) or not os.path.getsize(f):
            for i in range(6):
                r = s.get(HF + c[1], timeout=60)
                if r.ok: break
                time.sleep(3 * (i + 1))
            else: return "failed"
            raw = subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"], input=r.content, capture_output=True).stdout
            open(f, "wb").write(raw)
        w = cut(np.fromfile(f, np.float32), kind); return None if w is None else w.astype(np.float32).tobytes()
    with ThreadPoolExecutor(4) as p: out = list(p.map(one, jobs))
    kept.commit(); return out


@app.function(gpu="T4", cpu=4, memory=16384, timeout=900)
def score(rows, ok):
    import numpy as np, torch
    from transformers import ClapModel, ClapProcessor
    ok = [(j, np.frombuffer(w, np.float32)) for j, w in ok]
    model, proc = ClapModel.from_pretrained(CLAP).cuda().eval(), ClapProcessor.from_pretrained(CLAP)
    names = [r[1] for r in rows]; unit = lambda t: torch.nn.functional.normalize(t, dim=-1)
    with torch.inference_mode():
        T = unit(model.get_text_features(**proc(text=["This is a sound of " + n + "." for n in names], return_tensors="pt", padding=True).to("cuda")))
        A = []
        for i in range(0, len(ok), 32):
            au = [np.interp(np.arange(len(w) * 2) / 2, np.arange(len(w)), w).astype(np.float32) for _, w in ok[i:i + 32]]
            A.append(unit(model.get_audio_features(**proc(audios=au, sampling_rate=48000, return_tensors="pt").to("cuda"))))
        sim = (torch.cat(A) @ T.T).cpu().numpy()
    by = collections.defaultdict(list)
    for (((kind, name), c), w), row in zip(ok, sim): i = names.index(name); by[name].append((int((row > row[i]).sum()) + 1, -float(row[i]), c, w, kind))
    out, used, report = [], set(), []
    for name in names:
        best = sorted((b for b in by[name] if b[0] <= 2 and -b[1] > .28), key=lambda b: b[:2]); people = collections.Counter(); kept = []
        for rank, neg, c, w, kind in best:
            if c[0] in used or people[c[3]] >= 2 or len(kept) >= (3 if kind == "bed" else 4): continue
            used.add(c[0]); people[c[3]] += 1
            mp3 = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-b:a", "48k", "-f", "mp3", "-"], input=w.astype(np.float32).tobytes(), capture_output=True).stdout
            kept.append(dict(id=c[0], title=c[2], by=c[3], secs=round(len(w) / RATE, 2), rank=rank, score=round(-neg, 3), mp3=mp3))
        out.append((name, kept)); report.append((name, len(by[name]), [(k["rank"], k["score"], k["secs"], k["title"][:30]) for k in kept]))
    return out, report


@app.local_entrypoint()
def main():
    here = os.path.dirname(os.path.abspath(__file__)); to = os.path.join(here, "..", "..", "sounds")
    rows = []
    for l in open(os.path.join(here, "wanted.txt")):
        if l.strip() and l[0] != "#": kind, name, words, labs, must = l.rstrip("\n").split("|", 4); rows.append((kind, name, words, labs, must))
    jobs = [(kind, c, name) for (kind, name), cs in choose.remote(rows).items() for c in cs]
    parts = [jobs[i::24] for i in range(24)]; ok, lost = [], 0
    for part, waves in zip(parts, fetch.map([[(k, c) for k, c, _ in p] for p in parts])):
        for (kind, c, name), w in zip(part, waves):
            if isinstance(w, str): lost += 1
            elif w is not None: ok.append((((kind, name), c), w))
    print(len(jobs), "candidates,", len(ok), "usable,", lost, "not downloaded")
    out, report = score.remote(rows, ok); os.makedirs(to, exist_ok=True)
    index, credits = [], []
    for (kind, name, words, *_), (_, kept) in zip(rows, out):
        for i, k in enumerate(kept):
            open(os.path.join(to, k["id"] + ".mp3"), "wb").write(k["mp3"])
            index.append([k["id"], name, words, k["secs"], int(kind == "bed")]); credits.append(f"{k['id']}\t{name}\t\"{k['title']}\" by {k['by']}\thttps://freesound.org/s/{k['id']}/")
    json.dump(index, open(os.path.join(to, "found.json"), "w")); open(os.path.join(to, "credits.txt"), "w").write("Public-domain (CC0) clips from Freesound, by way of FSD50K. Shortened and evened out in loudness.\n\n" + "\n".join(credits) + "\n")
    for r in report: print(*r)
    print(len(index), "clips")
