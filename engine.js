// Kokoro voice engine: runs in a worker so the page stays smooth.
// text -> phonemes (espeak) -> Kokoro 82M (ONNX, on the graphics chip when there is one) -> pitch shift -> 16-bit audio at 24 kHz
import * as ort from "./lib/ort.js";
import { phonemize } from "./lib/phonemizer.js";

const RATE = 24000;
let session, vocab;
const styles = new Map(); // voice name -> its numbers

const PUNCT = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g;

// Sounds without a vowel are otherwise read out as letters: "Mmm" as "em em em", "Shh" as "ess aitch aitch".
const SOUNDS = [[/\b(h+m+|mm+)\b/gi, "hmm"], [/\bsh+\b/gi, "shush"], [/\bbrr+\b/gi, "burr"], [/\bgrr+\b/gi, "gurr"], [/\bzz+\b/gi, "zizz"], [/\bss+\b/gi, "hiss"], [/\bpf+t?\b/gi, "puff"], [/\bow+\b/gi, "ouw"]];
function tidy(t) {
  for (const [sound, word] of SOUNDS) t = t.replace(sound, word);
  return t.replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[()*_#~]/g, " ")
    .replace(/\s[–-]\s|--+/g, " — ").replace(/\.{3,}/g, "…")
    .replace(/\bDr\.(?= [A-Z])/g, "Doctor").replace(/\bMr\.(?= [A-Z])/g, "Mister")
    .replace(/\bMrs\.(?= [A-Z])/g, "Missus").replace(/\bMs\.(?= [A-Z])/g, "Miss")
    .replace(/(\d),(?=\d{3})/g, "$1").replace(/\s+/g, " ").trim();
}

async function toPhonemes(text, british) {
  text = tidy(text);
  const lang = british ? "en" : "en-us";
  const parts = [];
  let at = 0;
  for (const m of text.matchAll(PUNCT)) {
    if (m.index > at) parts.push([0, text.slice(at, m.index)]);
    parts.push([1, m[0]]);
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push([0, text.slice(at)]);
  let out = "";
  for (const [punct, s] of parts) out += punct ? s : (await phonemize(s, lang)).join(" ");
  out = out.replace(/ʲ/g, "j").replace(/r/g, "ɹ").replace(/x/g, "k").replace(/ɬ/g, "l")
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, "z");
  if (!british) out = out.replace(/nˈaɪnti(?!ː)/g, "nˈaɪndi");
  return out.trim();
}

async function style(url, name) { // the page sends the numbers along the first time; tools/voice-review gives an address instead
  if (!styles.has(name)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("Voice file " + name + " did not load");
    styles.set(name, new Float32Array(await r.arrayBuffer()));
  }
  return styles.get(name);
}

function finish(wave, pitch) {
  // Reading the samples faster or slower moves the pitch. The model was asked for the opposite tempo,
  // so the talking speed stays put.
  const n = Math.floor((wave.length - 1) / pitch);
  const a = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const x = i * pitch, k = x | 0, f = x - k;
    a[i] = wave[k] * (1 - f) + (wave[k + 1] || 0) * f;
    const v = Math.abs(a[i]);
    if (v > peak) peak = v;
  }
  // trim silence, keep a breath either side
  const gate = Math.max(0.004, peak * 0.02);
  let s = 0, e = n - 1;
  while (s < e && Math.abs(a[s]) < gate) s++;
  while (e > s && Math.abs(a[e]) < gate) e--;
  s = Math.max(0, s - RATE * 0.03 | 0);
  e = Math.min(n, e + RATE * 0.08 | 0);
  // even out loudness between voices
  let sum = 0, c = 0;
  for (let i = s; i < e; i++) if (Math.abs(a[i]) > gate) { sum += a[i] * a[i]; c++; }
  const gain = Math.min(0.1 / (Math.sqrt(sum / (c || 1)) || 1), 0.95 / (peak || 1), 6);
  const out = new Int16Array(e - s), fade = 240;
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, i / fade, (out.length - i) / fade);
    out[i] = a[s + i] * gain * edge * 32767;
  }
  return out;
}

async function wave({ text, voice, voiceUrl, pitch, speed }) {
  const ph = await toPhonemes(text, voice[0] === "b");
  const ids = [...ph].map(c => vocab[c]).filter(x => x !== undefined).slice(0, 508);
  if (!ids.length) return new Float32Array(RATE * 0.2);
  const st = await style(voiceUrl, voice);
  const off = Math.min(ids.length, 509) * 256;
  const seq = [0, ...ids, 0];
  const res = await session.run({
    input_ids: new ort.Tensor("int64", BigInt64Array.from(seq, BigInt), [1, seq.length]),
    style: new ort.Tensor("float32", st.slice(off, off + 256), [1, 256]),
    speed: new ort.Tensor("float32", new Float32Array([speed / pitch]), [1]),
  });
  return res.waveform.data;
}

// A real voice has a sensible level and no broken numbers. Checked once before the graphics chip is trusted.
function sane(w) { let sum = 0; for (let i = 0; i < w.length; i++) sum += w[i] * w[i]; const r = Math.sqrt(sum / w.length); return r > 0.005 && r < 0.5; }

async function start(m) {
  vocab = m.vocab; styles.set(m.voice, new Float32Array(m.style));
  ort.env.wasm.wasmPaths = { mjs: new URL("./lib/ort-glue.js", import.meta.url).href };
  ort.env.wasm.wasmBinary = m.wasm;
  ort.env.logLevel = "error";
  const bytes = new Uint8Array(m.model);
  const card = m.gpu && await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
  if (card && (m.anyGpu || !(card.info?.isFallbackAdapter || card.isFallbackAdapter))) { // when this goes wrong, the page starts again without the graphics path
    ort.env.wasm.numThreads = 1;
    session = await ort.InferenceSession.create(bytes, { executionProviders: ["webgpu"] });
    if (sane(await wave({ text: "Once upon a time, there was a story.", voice: m.voice, pitch: 1, speed: 1 }))) return "gpu";
    throw new Error("The graphics path gave broken sound.");
  }
  ort.env.wasm.numThreads = m.threads;
  session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
  return "cpu";
}

onmessage = async ({ data: m }) => {
  try {
    if (m.type === "init") {
      postMessage({ type: "ready", mode: await start(m) });
    } else if (m.type === "speak") {
      if (m.style) styles.set(m.voice, new Float32Array(m.style));
      const t = performance.now(), pcm = finish(await wave(m), m.pitch);
      postMessage({ type: "audio", id: m.id, pcm, ms: performance.now() - t }, [pcm.buffer]);
    }
  } catch (e) {
    postMessage({ type: "error", id: m.id, message: String(e && e.message || e) });
  }
};
