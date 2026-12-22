"""Measures every clip that synth.mjs wrote. usage: python measure.py jobs.json wavDir out/
needs: torch torchaudio speechbrain faster-whisper praat-parselmouth jiwer whisper-normalizer soundfile
Writes clips.json (one row per clip) and emb.npz (mean speaker embedding per voice and pitch, clean and in road noise)."""
import json, os, sys
import numpy as np, parselmouth, soundfile as sf, torch, torchaudio
from faster_whisper import WhisperModel
from jiwer import process_words
from speechbrain.inference.speaker import EncoderClassifier
from whisper_normalizer.english import EnglishTextNormalizer

jobs, wavs, out = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
norm = EnglishTextNormalizer()
big = WhisperModel("large-v3-turbo", device="cuda", compute_type="float16")
small = WhisperModel("base.en", device="cuda", compute_type="float16")
mos = torch.hub.load("tarepan/SpeechMOS:v1.2.0", "utmos22_strong", trust_repo=True).cuda().eval()
ecapa = EncoderClassifier.from_hparams("speechbrain/spkrec-ecapa-voxceleb", savedir=out + "/ecapa", run_opts={"device": "cuda"})
rng = np.random.default_rng(1)

def road(n, sr=16000):
    """Car cabin noise: loud rumble falling about 6 dB per octave above 60 Hz, with a little tyre hiss."""
    f = np.fft.rfftfreq(n, 1 / sr)
    shape = 1 / np.maximum(f, 60) + 1 / 6000
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * shape, n)
    return x / np.sqrt(np.mean(x ** 2))

def errors(model, x, text):
    segs, _ = model.transcribe(x.astype(np.float32), language="en", beam_size=5, condition_on_previous_text=False)
    ref = norm(text)
    r = process_words(ref, norm(" ".join(s.text for s in segs)))
    return r.substitutions + r.deletions + r.insertions, len(ref.split())

rows, emb = [], {}
for j in jobs:
    x, sr = sf.read(f"{wavs}/{j['file']}.wav", dtype="float32")
    y = torchaudio.functional.resample(torch.from_numpy(x), sr, 16000).numpy()
    rms = float(np.sqrt(np.mean(y ** 2)))
    noisy = y + (road(len(y)) * rms).astype(np.float32)  # speech and noise equally loud: 0 dB
    p = parselmouth.Sound(x.astype(np.float64), sr).to_pitch_ac(time_step=.01, pitch_floor=50, pitch_ceiling=700, voicing_threshold=.5)
    f0 = p.selected_array["frequency"]; f0 = f0[f0 > 0]
    med = float(np.median(f0)); st = 12 * np.log2(f0 / med); st = st[abs(st) < 14]
    e, n = errors(big, y, j["text"]); en, _ = errors(small, noisy, j["text"])
    d = np.abs(np.diff(x))
    with torch.no_grad():
        m = float(mos(torch.from_numpy(y)[None].cuda(), 16000))
        for tag, s in ("clean", y), ("road", noisy):
            v = ecapa.encode_batch(torch.from_numpy(s)[None].cuda())[0, 0].cpu().numpy()
            emb.setdefault(f"{j['voice']}|{j['pitch']}|{tag}", []).append(v / np.linalg.norm(v))
    rows.append(dict(voice=j["voice"], pitch=j["pitch"], style=j["style"], file=j["file"], f0=med, f0range=float(np.percentile(st, 90) - np.percentile(st, 10)),
        secs=len(x) / sr, words=n, err=e, errNoise=en, mos=m, peak=float(np.abs(x).max()), rms=float(np.sqrt(np.mean(x ** 2))),
        clipped=int((np.abs(x) > .999).sum()), jump=float(d.max())))
json.dump(rows, open(out + "/clips.json", "w"))
np.savez(out + "/emb.npz", **{k: np.stack(v) for k, v in emb.items()})
