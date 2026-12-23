"""Expressive voices on a small GPU at Modal: they act each line, and are much faster than a phone or laptop.

    sh server/deploy.sh      deploys it and prints the link that connects a browser to it

One request voices one piece of text and returns 16-bit mono audio at 24 kHz. ZONOS3-Mini speaks it, in the voice of one of the
site's Kokoro characters and with the feeling the script asks for. Kokoro itself stays loaded and takes over any line that comes
out garbled. Requests are plain text posts with the code inside, which browsers send without asking permission first (no CORS
preflight, so one round trip less).
"""
import base64, hmac, io, json, os, re, subprocess, time, urllib.request
import modal

VOICES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "voices")
PRINTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "prints.json")
WEIGHTS = "/kokoro"


def fetch_weights():
    from huggingface_hub import hf_hub_download
    for f in ("config.json", "kokoro-v1_0.pth"):
        hf_hub_download("hexgrad/Kokoro-82M", f, local_dir=WEIGHTS)


def fetch_ears():
    import whisper
    whisper.load_model("small.en", device="cpu", download_root=WEIGHTS)


image = (
    modal.Image.from_registry("nvidia/cuda:12.8.0-devel-ubuntu24.04", add_python="3.12")
    .apt_install("git", "cmake", "build-essential", "curl", "ffmpeg", "pkg-config", "libssl-dev")
    .run_commands(  # builds the ZONOS3 engine for the L4 (architecture 89); about 20 minutes the first time, then kept by Modal
        "curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal",
        "git clone -q --depth 1 https://github.com/Zyphra/ZONOS3-Mini.git /z && cd /z && git submodule update --init --depth 1 servers/ggml/ggml third_party/zyphra-textnorm",
        ". $HOME/.cargo/env && cd /z/servers/ggml && cmake -B build -DGGML_CUDA=ON -DGGML_NATIVE=OFF -DCMAKE_CUDA_ARCHITECTURES=89 -DCMAKE_BUILD_TYPE=Release -DCMAKE_EXE_LINKER_FLAGS=-Wl,--allow-shlib-undefined && cmake --build build -j16 --target zonos3-server",
        "pip install huggingface_hub && cd /z/servers/ggml && hf download Zyphra/ZONOS3-Mini gguf/backbone-ptq.gguf gguf/zac-keep2.gguf gguf/spk-encoder.gguf gguf/steer.gguf --local-dir .")
    .run_commands("cd /z/servers/ggml && hf download Zyphra/ZONOS3-Mini gguf/backbone-ptq-edit.gguf --local-dir .")
    .pip_install("torch==2.8.0", "kokoro==0.9.4", "numpy", "phonemizer-fork", "espeakng-loader", "huggingface_hub", "uvicorn")
    .run_function(fetch_weights)
    .pip_install("openai-whisper==20250625")
    .run_function(fetch_ears)
    .add_local_dir(VOICES, "/voices", ignore=["samples/**"])
    .add_local_file(PRINTS, "/prints.json")
)
app = modal.App("kids-stories-voices", image=image)

RATE = 24000
PUNCT = re.compile(r'(?:\s*[;:,.!?¡¿—…"«»“”(){}\[\]]+\s*)+')
SOUNDS = [(r"\b(h+m+|mm+)\b", "hmm"), (r"\bsh+\b", "shush"), (r"\bbrr+\b", "burr"), (r"\bgrr+\b", "gurr"), (r"\bzz+\b", "zizz"), (r"\bss+\b", "hiss"), (r"\bpf+t?\b", "puff"), (r"\bow+\b", "ouw")]
SWAPS = [(r"[‘’]", "'"), (r"[“”«»]", '"'), (r"[()*_#~]", " "), (r"\s[–-]\s|--+", " — "), (r"\.{3,}", "…"),
         (r"\bDr\.(?= [A-Z])", "Doctor"), (r"\bMr\.(?= [A-Z])", "Mister"), (r"\bMrs\.(?= [A-Z])", "Missus"), (r"\bMs\.(?= [A-Z])", "Miss"),
         (r"(\d),(?=\d{3})", r"\1"), (r"\s+", " ")]


def tidy(t):
    for a, b in SOUNDS: t = re.sub(a, b, t, flags=re.I)
    for a, b in SWAPS: t = re.sub(a, b, t)
    return t.strip()


def speakers():
    import espeakng_loader
    from phonemizer.backend import EspeakBackend
    from phonemizer.backend.espeak.wrapper import EspeakWrapper
    EspeakWrapper.set_library(espeakng_loader.get_library_path()); EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    return {b: EspeakBackend("en-gb" if b else "en-us", with_stress=True, language_switch="remove-flags") for b in (False, True)}


def to_phonemes(text, british, speak):
    text, parts, at = tidy(text), [], 0
    for m in PUNCT.finditer(text):
        if m.start() > at: parts.append((0, text[at:m.start()]))
        parts.append((1, m[0])); at = m.end()
    if at < len(text): parts.append((0, text[at:]))
    said = iter(speak[british].phonemize([s for p, s in parts if not p], strip=True)) if any(not p for p, _ in parts) else iter(())
    out = "".join(s if p else next(said) for p, s in parts)
    out = out.replace("ʲ", "j").replace("r", "ɹ").replace("x", "k").replace("ɬ", "l")
    out = re.sub(r' z(?=[;:,.!?¡¿—…"«»“” ]|$)', "z", out)
    return (out if british else re.sub(r"nˈaɪnti(?!ː)", "nˈaɪndi", out)).strip()


def finish(wave, pitch, level=.1):
    import numpy as np
    n = int((len(wave) - 1) / pitch)
    a = np.interp(np.arange(n) * pitch, np.arange(len(wave)), wave)  # moves the pitch; the model was asked for the opposite tempo
    peak = float(np.abs(a).max(initial=0)); gate = max(.004, peak * .02); loud = np.flatnonzero(np.abs(a) >= gate)
    if not len(loud): return np.zeros(RATE // 4, np.int16)
    a = a[max(0, loud[0] - int(RATE * .03)):min(n, loud[-1] + int(RATE * .08))]  # trim silence, keep a breath either side
    v = a[np.abs(a) > gate]; rms = float(np.sqrt((v * v).mean())) if len(v) else 1
    i = np.arange(len(a)); edge = np.minimum(1, np.minimum(i, len(a) - i) / 240)
    return (a * min(level / (rms or 1), .95 / (peak or 1), 6) * edge * 32767).astype(np.int16)


# How each feeling is acted: ZONOS3's controls, the talking speed, and how loud it ends up in dB against an ordinary line.
# The names match FEELINGS in voices.js. The amounts were tuned by measuring pitch, pace, loudness, clear words and whether
# the character still sounds like themselves; see docs/voices.md.
FEELINGS = {
    "warm": ({"expressive.expressive": 4, "mood.valence": 1.5}, 1, 0),
    "happy": ({"emotions.happy": 2.4, "expressive.expressive": 3}, 1.03, 0),
    "excited": ({"emotions.happy": 1.8, "mood.arousal": 1.2, "expressive.expressive": 4, "pitch.pitch": -0.4}, 1.1, 1.5),
    "playful": ({"emotions.happy": 1.6, "expressive.expressive": 7}, 1.03, 0),
    "proud": ({"emotions.proud": 2.5, "mood.dominance": 2, "expressive.expressive": 3}, 0.95, 1),
    "curious": ({"emotions.interested": 2, "expressive.expressive": 5}, 0.98, 0),
    "surprised": ({"emotions.surprised": 1.7, "mood.arousal": 0.5, "expressive.expressive": 4, "pitch.pitch": -0.4}, 1.03, 1.5),
    "gentle": ({"emotions.serene": 4, "mood.valence": 1}, 0.9, -1.5),
    "sleepy": ({"emotions.serene": 4, "mood.arousal": -2, "delivery.whisper": 0.3}, 0.76, -3),
    "sad": ({"emotions.sad": 4, "mood.arousal": -1}, 0.86, -2),
    "worried": ({"emotions.scared": 3.2, "mood.valence": -2, "disfluency.disfluent": 2, "pitch.pitch": -0.3}, 0.95, -0.5),
    "scared": ({"emotions.scared": 4, "emotions.fearful": 0.5, "delivery.whisper": 0.5, "pitch.pitch": -0.3}, 1.04, 0),
    "grumpy": ({"emotions.angry": 1.8, "mood.valence": -2, "mood.arousal": -1, "expressive.expressive": 3, "pitch.pitch": -0.5}, 0.92, 0.5),
    "angry": ({"emotions.angry": 3, "mood.dominance": 2, "delivery.loud": 0.6, "pitch.pitch": -1}, 1.05, 2),
    "confused": ({"emotions.confused": 1.3, "expressive.expressive": 3, "pitch.pitch": -0.4}, 0.9, 0),
    "mysterious": ({"delivery.whisper": 1, "expressive.expressive": 5, "mood.arousal": -1}, 0.82, -1.5),
    "whispering": ({"delivery.whisper": 2.2, "mood.arousal": -1}, 0.88, -4),
    "shouting": ({"delivery.loud": 2, "mood.arousal": 1, "expressive.expressive": 2}, 0.95, 3),
    "relieved": ({"emotions.relieved": 3.5, "mood.valence": 2}, 0.9, -0.5),
}
ENGINE = "http://127.0.0.1:1919"


def start_engine():
    log = open("/tmp/engine.log", "w"); heads = "../../assets/laci_heads/zonos3_mini_heads.json"  # the heads let it notice skipped or invented words and try again
    return subprocess.Popen(["./build/zonos3-server", "gguf/backbone-ptq-edit.gguf", "--gpu", "--batch", "16", "--laci-heads", f"en_us={heads}", "--port", "1919"], cwd="/z/servers/ggml", stdout=log, stderr=log)


def engine_ready(engine):
    for _ in range(240):
        try: return urllib.request.urlopen(ENGINE + "/v2/capabilities", timeout=5).read()
        except OSError:
            if engine.poll() is not None: break
            time.sleep(.25)
    raise RuntimeError("the engine did not start: " + open("/tmp/engine.log").read()[-1500:])


def act(text, voiceprint, speed, feeling):
    """One line, acted. Returns None if it comes out far too long or short, which is what garbled speech looks like."""
    import numpy as np
    controls, pace, level = FEELINGS[feeling]; text = tidy(text); size = len(text.encode())
    due = size / (18.5 * speed * pace) + .35
    for seed in (1, 2):
        ask = {"text": text, "language": "en_us", "seed": seed, "speaker_embedding_base64": voiceprint, "speaker_mode": "embedding", "stream": False, "format": "pcm",
               "controls": controls, "laci": True, "condition_values": {"speaking_rate": min(29, max(6.6, size / due))}}
        wave = np.frombuffer(urllib.request.urlopen(urllib.request.Request(ENGINE + "/v2/generate", json.dumps(ask).encode(), {"Content-Type": "application/json"}), timeout=25).read(), np.float32)
        n = int(len(wave) * RATE / 44100); soft = np.convolve(wave, np.hanning(5)[1:-1] / 2, "same") if n else wave
        pcm = finish(np.interp(np.arange(n) * 44100 / RATE, np.arange(len(wave)), soft), 1, .1 * 10 ** (level / 20)) if n else wave
        if .45 * due - .2 < len(pcm) / RATE < 1.9 * due + .8 and np.abs(pcm).max() > 1000: return pcm


CREW = 1  # processes that hold the Kokoro voices, for the odd line that needs them


def singer(pipe):
    """One process of the crew: takes a line at a time and answers with its sound."""
    import numpy as np, torch
    from kokoro.model import KModel
    model = KModel(repo_id="hexgrad/Kokoro-82M", config=f"{WEIGHTS}/config.json", model=f"{WEIGHTS}/kokoro-v1_0.pth").to("cuda").eval()
    styles = {f[:-4]: torch.from_numpy(np.fromfile(f"/voices/{f}", np.float32).reshape(-1, 1, 256)).cuda() for f in os.listdir("/voices") if f.endswith(".bin")}
    speak = speakers()

    def say(text, voice, pitch, speed):
        with torch.inference_mode():
            ph = "".join(c for c in to_phonemes(text, voice[0] == "b", speak) if c in model.vocab)[:508]
            if not ph: return finish([0.0] * 6000, 1)
            wave = model(ph, styles[voice][min(len(ph), 509)], speed / pitch).cpu().numpy()
        return finish(wave, pitch)

    for text in ("Hello.", "Once upon a time, there was a story.", "The dragon froze outside the school gate, and nobody at all said a word. " * 2): say(text, "af_heart", 1, .85)
    pipe.send(sorted(styles))
    while True:
        job = pipe.recv()
        try: pipe.send(say(*job).tobytes())
        except Exception as e: pipe.send(repr(e))


def listener(pipe):
    """Turns a spoken story idea into text, for browsers that can't do that themselves."""
    import numpy as np, whisper
    model = whisper.load_model("small.en", device="cuda", download_root=WEIGHTS)
    hear = lambda pcm: model.transcribe(np.frombuffer(pcm, np.int16).astype(np.float32) / 32768, language="en", temperature=0, condition_on_previous_text=False)
    hear(bytes(32000)); pipe.send("ready")
    while True:
        pcm = pipe.recv()
        try: pipe.send(" ".join(s["text"].strip() for s in hear(pcm)["segments"] if s["no_speech_prob"] < .6).encode())
        except Exception as e: pipe.send(repr(e))


LABEL = os.environ.get("VOICES_LABEL", "voices")  # part of the address, set by deploy.sh


# A Modal "server" passes requests straight through, which takes about a quarter of a second less than its web functions.
# While it is asleep it answers 503 and starts to wake; the page keeps asking until it is up.
@app.server(
    name=LABEL, env={"VOICES_LABEL": LABEL}, unauthenticated=True, port=8000,  # the code in each request is checked below
    gpu="L4", cpu=4, memory=12288, startup_timeout=180,
    secrets=[modal.Secret.from_name("kids-stories-voices")],
    routing_region="us-west", compute_region="us-west", max_containers=1,        # the most this can ever cost is one small GPU
    scaledown_window=60,     # stays awake one minute after the last request; NAP in app.js must be a little shorter
    enable_memory_snapshot=True, experimental_options={"enable_gpu_snapshot": True},  # wakes with the model already loaded
)
class Voices:
    @modal.enter(snap=True)
    def load(self):
        import multiprocessing, queue
        import numpy as np
        engine = start_engine(); self.prints = {}
        for who, v in json.load(open("/prints.json")).items():
            f = io.BytesIO(); np.save(f, np.array(v, np.float32)); voice, pitch = who.split("|")
            self.prints.setdefault(voice, {})[float(pitch)] = base64.b64encode(f.getvalue()).decode()
        ctx, self.crew, pipes = multiprocessing.get_context("spawn"), queue.LifoQueue(), []
        for _ in range(CREW):
            ours, theirs = ctx.Pipe(); ctx.Process(target=singer, args=(theirs,), daemon=True).start(); pipes.append(ours)
        ours, theirs = ctx.Pipe(); ctx.Process(target=listener, args=(theirs,), daemon=True).start()
        for p in pipes: self.styles = set(p.recv()); self.crew.put(p)
        self.ears = queue.LifoQueue(); ours.recv(); self.ears.put(ours)
        engine_ready(engine)
        for text in ("Once upon a time, there was a story.", "Hello!"): self.say(text, "af_heart", 1, .85, "happy")
        self.engine = engine

    def say(self, text, voice, pitch, speed, feeling):
        known = self.prints.get(voice)
        if known:
            try:
                pcm = act(text, known[min(known, key=lambda p: abs(p - pitch))], speed, feeling)
                if pcm is not None: return pcm.tobytes()
                print("garbled, using Kokoro:", len(text), "letters,", feeling)
            except Exception as e:
                print("could not act:", repr(e))
                if self.engine.poll() is not None: os._exit(1)
        return self.ask(self.crew, (text, voice, pitch, speed))

    def ask(self, crew, job):
        pipe = crew.get()  # waits for one that is free
        try: pipe.send(job); out = pipe.recv()
        except (EOFError, OSError): os._exit(1)  # one has died: Modal starts a fresh container and the page reconnects
        crew.put(pipe)
        if isinstance(out, str): raise RuntimeError(out)
        return out

    @modal.enter(snap=False)
    def listen(self):
        import threading, uvicorn
        server = uvicorn.Server(uvicorn.Config(self.web(), host="0.0.0.0", port=8000, lifespan="off", log_level="warning", timeout_keep_alive=300))
        threading.Thread(target=server.run, daemon=True).start()

    def web(self):
        from anyio import to_thread
        code = os.environ["VOICES_CODE"].encode()

        async def serve(scope, receive, send):
            if scope["type"] != "http": return

            async def reply(status, body=b"", ms=0):
                await send({"type": "http.response.start", "status": status, "headers": [
                    (b"access-control-allow-origin", b"*"), (b"content-type", b"application/octet-stream"), (b"cache-control", b"no-store"),
                    (b"timing-allow-origin", b"*"), (b"server-timing", b'voice;dur=%d, place;desc="%s"' % (ms, os.environ.get("MODAL_REGION", "").encode()))]})
                await send({"type": "http.response.body", "body": body})

            if scope["method"] != "POST": return await reply(405)
            body, more = b"", True
            while more:
                m = await receive(); body += m.get("body", b""); more = m.get("more_body", False)
                sound = body[:1] == b"A" and hmac.compare_digest(body[1:33], code)  # speech: A, the code, then 16-bit audio at 16 kHz
                if len(body) > (1_100_000 if sound else 8192) or m["type"] == "http.disconnect": return await reply(413)
            if body[:1] == b"A" and not sound: return await reply(401)
            if sound:
                try: return await reply(200, await to_thread.run_sync(self.ask, self.ears, body[33:33 + (len(body) - 33) // 2 * 2]))
                except Exception as e: print("could not listen:", repr(e)); return await reply(500)
            try:
                q = json.loads(body)
                if not hmac.compare_digest(str(q.get("code", "")).encode(), code): return await reply(401)
                if q.get("wake"): return await reply(200)
                text, voice, pitch, speed = str(q["text"])[:600], q["voice"], float(q["pitch"]), float(q["speed"])
                feeling = q.get("feel") if q.get("feel") in FEELINGS else "warm"
                if voice not in self.styles or not (.5 <= pitch <= 2 and .3 <= speed <= 2): raise ValueError
            except (ValueError, KeyError, TypeError, AttributeError): return await reply(400)
            t = time.perf_counter()
            try: pcm = await to_thread.run_sync(self.say, text, voice, pitch, speed, feeling)
            except Exception as e: print("could not voice:", repr(e)); return await reply(500)  # tells the page not to wait for a reconnect
            await reply(200, pcm, (time.perf_counter() - t) * 1000)

        return serve
