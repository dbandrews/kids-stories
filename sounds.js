// Sound effects: finding one in the library, and mixing them under the voices. Every step is plain arithmetic on the script, so
// the same story always sounds the same. Claude only decides which sounds a story needs and where, as part of writing it.
{
const RATE = 24000, LIB = []; // { id, name, words, secs, bed }
let ready; // the list is small and comes with the page
const load = () => ready ||= fetch("sounds/index.json").then(r => { if (!r.ok) throw 0; return r.json(); })
  .then(rows => { for (const [id, name, words, secs, bed] of rows) LIB.push({ id, name, words, secs, bed: !!bed, bag: bag(name, words) }); prepare(); }).catch(() => { ready = null; });

/* ---------- search ---------- */
const SKIP = new Set("a an the of in on at to and or with from by for its his her their some sound sounds noise effect loud loudly soft softly quiet quietly gentle gently big small little old distant far away slowly quickly being very".split(" "));
const stem = w => w.length < 4 ? w : w.replace(/'s$/, "").replace(/ies$/, "").replace(/(?:ing|ed|es|er|s|e|y)$/, "").replace(/([^aeiouls])\1$/, "$1");
const words = t => t.toLowerCase().split(/[^a-z'-]+/).filter(w => w && !SKIP.has(w)).map(stem);
const bag = (name, more) => { const b = new Map(); for (const w of words(more)) b.set(w, 1); for (const w of words(name)) b.set(w, 1.6); return b; };
let rare = new Map();
function prepare() { const n = new Map(), names = new Set(LIB.map(s => s.name)); for (const name of names) for (const w of LIB.find(s => s.name === name).bag.keys()) n.set(w, (n.get(w) || 0) + 1); rare = new Map([...n].map(([w, c]) => [w, Math.log(1 + names.size / c)])); }
// The best matches, best first. sure: only what matches at least half of what was asked for, for choosing without a person.
function find(text, { bed, sure = false, max = 40 } = {}) {
  const want = [...new Set(words(text))]; if (!want.length) return [];
  const worth = w => rare.get(w) ?? 3, all = want.reduce((s, w) => s + worth(w), 0);
  const out = [], exact = text.trim().toLowerCase();
  for (const s of LIB) {
    if (s.name === exact) { out.push([9, s]); continue; }
    let got = 0; for (const w of want) got += s.bag.has(w) ? worth(w) * s.bag.get(w) : w.length > 3 && !sure && [...s.bag.keys()].some(k => k.startsWith(w)) ? worth(w) * .7 : 0;
    if (!got) continue; got /= all; if (bed !== undefined && s.bed !== bed) got *= .75;
    if (!sure || got >= .5) out.push([got, s]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, max).map(x => x[1]);
}
const hash = t => { let h = 7; for (const c of t) h = h * 31 + c.charCodeAt(0) >>> 0; return h; };
// The clip for a cue in the script. Of several takes of the same sound, each story gets its own, and keeps it.
function pick(text, bed, seed) {
  const f = find(text, { bed, sure: true }).filter(s => s.bed || !bed); if (!f.length) return null; // a short sound can't be a background, but rain asked for as a sound may be one
  const takes = f.filter(s => s.name === f[0].name); return takes[hash(seed + text) % takes.length];
}
const get = id => LIB.find(s => s.id === id);

/* ---------- clips ---------- */
const clips = new Map(); // id -> Float32Array, null when it couldn't be had, or undefined while it is on its way
const coming = new Map();
function clip(id) {
  if (!coming.has(id)) coming.set(id, (async () => {
    for (let i = 0; ; i++) try {
      const r = await fetch(`sounds/${id}.mp3`); if (!r.ok) throw 0;
      const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await r.arrayBuffer()); clips.set(id, b.getChannelData(0)); break;
    } catch { if (i > 1) { clips.set(id, null); coming.delete(id); break; } await new Promise(r => setTimeout(r, 400)); }
  })());
  return coming.get(id);
}
const settled = id => clips.has(id);

/* ---------- mixing ---------- */
const HEAD = 1.5, SPOT = .75, UNDER = .3, BED = .16, FADE = 1.4, JOIN = 1.2; // seconds a sound is heard alone, loudness of each, seconds of fading
const lead = s => Math.min(s.secs, HEAD) + .1;
const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
// One piece of the story: silence for sounds that come first, then the voice, then the pause. voice is Int16Array, spots are
// { data, at } and beds { data, at, end, out } (out: how long it takes to fade away), all in samples from the start of this
// piece. at may be before it.
function mix({ pre, voice, gap, spots, beds }) {
  const n = pre + voice.length + gap, out = new Int16Array(n); out.set(voice, pre); if (!spots.length && !beds.length) return out;
  const add = new Float32Array(n), ramp = RATE * .25;
  for (const { data, at } of spots) if (data) for (let i = Math.max(0, at), e = Math.min(n, at + data.length); i < e; i++) {
    const talk = Math.min(smooth((i - pre + ramp) / ramp), smooth((pre + voice.length + ramp - i) / ramp)); // 1 while someone speaks
    add[i] += data[i - at] * (SPOT + (UNDER - SPOT) * talk);
  }
  for (const { data, at, end, out: down } of beds) if (data) {
    const join = Math.min(RATE * JOIN | 0, data.length >> 2), turn = data.length - join, fade = RATE * FADE; // the end of the clip runs into its beginning
    for (let i = Math.max(0, at), e = Math.min(n, end); i < e; i++) {
      const t = i - at, k = t % turn; let v = data[k];
      if (k < join) { const x = k / join; v *= t < turn ? 1 : Math.sqrt(x); if (t >= turn) v += data[turn + k] * Math.sqrt(1 - x); }
      add[i] += v * BED * smooth(t / fade) * smooth((end - i) / down);
    }
  }
  for (let i = 0; i < n; i++) { const v = out[i] + add[i] * 32767; out[i] = v > 32700 ? 32700 : v < -32700 ? -32700 : v; }
  return out;
}

const names = () => { const f = bed => [...new Set(LIB.filter(s => s.bed === bed).map(s => s.name))]; return { spots: f(false), beds: f(true) }; };
window.Sounds = { load, find, pick, get, clip, settled, data: id => clips.get(id), lead, mix, names, FADE };
load();
}
