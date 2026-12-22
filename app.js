{
const $ = id => document.getElementById(id), RATE = 24000, wait = ms => new Promise(r => setTimeout(r, ms));
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const cap = name => window.claude?.use ? window.claude.use(name).catch(() => null) : Promise.resolve(null);
const local = { get(k, d) { try { return JSON.parse(localStorage.getItem("st." + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("st." + k, JSON.stringify(v)); } catch { } } };
const phone = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const plain = x => JSON.parse(JSON.stringify(x));

/* ---------- choices ---------- */
const AGES = ["3-4", "5-6", "7-8", "9-10"], MINS = [5, 7, 10];
const THEMES = {
  auto: ["Best fit for the idea", "Choose the ONE learning goal that fits the idea most naturally: a fact about how the world works, or a skill for getting along and handling feelings."],
  feelings: ["Big feelings", "naming a strong feeling and finding a healthy way to handle it"],
  kindness: ["Kindness", "noticing how someone else feels and doing something about it, including people who are different from us"],
  courage: ["Trying again", "mistakes are information; trying a different way and asking for help are both brave"],
  honesty: ["Telling the truth", "owning up to a mistake and repairing it"],
  nature: ["Nature", "one true, specific fact about animals, plants, weather or habitats, discovered by looking closely"],
  science: ["How things work", "one true science idea, discovered by asking a question, testing it and noticing what happens"],
  numbers: ["Numbers and patterns", "one maths idea right for the age, used to solve a real problem in the story"],
  world: ["People and places", "one true thing about a real place, culture or job, shown with respect and detail"],
};
const MOODS = { cosy: ["Sleepy and cosy", "gentle and unhurried, ending quietly with everyone settled for sleep"], adventure: ["Adventure", "a lively quest with safe suspense and a triumphant ending"], funny: ["Funny", "playful, with silly situations, comic misunderstandings and a running joke"] };
const STARTERS = ["A shy dragon starts school", "Who keeps eating the garden peas?", "A robot who has never seen snow", "Two otters share one boat", "The day the numbers went missing", "A little cloud afraid of thunder"];
const prefs = local.get("prefs", {});
function chips(name, items, value) { $(name).innerHTML = items.map(([v, t]) => `<label><input type="radio" name="${name}" id="${name}-${v}" value="${v}" ${String(v) === String(value) ? "checked" : ""}><span>${t}</span></label>`).join(""); }
const picked = name => document.querySelector(`input[name=${name}]:checked`).value;
chips("age", AGES.map(a => [a, a.replace("-", " to ")]), prefs.age || "5-6");
chips("theme", Object.entries(THEMES).map(([k, v]) => [k, v[0]]), prefs.theme || "auto");
chips("mood", Object.entries(MOODS).map(([k, v]) => [k, v[0]]), prefs.mood || "adventure");
chips("mins", MINS.map(m => [m, m + " minutes"]), prefs.mins || 5);
const summary = () => $("sum").textContent = `Ages ${picked("age").replace("-", " to ")}, ${picked("mins")} minutes, ${MOODS[picked("mood")][0].toLowerCase()}${picked("theme") === "auto" ? "" : ", " + THEMES[picked("theme")][0].toLowerCase()}`;
$("form").addEventListener("change", () => { for (const k of ["age", "theme", "mood", "mins"]) prefs[k] = picked(k); local.set("prefs", prefs); summary(); });
summary();
$("starters").append(...[...STARTERS].sort(() => Math.random() - .5).map(t => el("button", { type: "button", textContent: t, onclick() { $("idea").value = t; local.set("draft", t); } })));
$("idea").value = local.get("draft", ""); $("idea").oninput = () => { local.set("draft", $("idea").value); startEngine(); };

/* ---------- device storage: voice model and finished audio ---------- */
const idb = new Promise(res => {
  try {
    const r = indexedDB.open("story-theatre", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("files"); r.result.createObjectStore("audio", { keyPath: "k" }).createIndex("t", "t"); };
    r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => res(null);
  } catch { res(null); }
});
async function disk(store, mode, fn) {
  const d = await idb; if (!d) return;
  return new Promise(res => { try { const r = fn(d.transaction(store, mode).objectStore(store)); r.onsuccess = () => res(r.result); r.onerror = () => res(); } catch { res(); } });
}
async function trimAudio() { // keep roughly the last ten stories
  let extra = (await disk("audio", "readonly", s => s.count()) || 0) - 900; const d = await idb;
  if (!d || extra <= 0) return;
  d.transaction("audio", "readwrite").objectStore("audio").index("t").openCursor().onsuccess = e => { const c = e.target.result; if (c && extra-- > 0) { c.delete(); c.continue(); } };
}
trimAudio();


/* ---------- voice engine ---------- */
const PACK = "mix-1", PARTS = [21000000, 21000000, 21000000, 19950029], WASM = 21872216, MODEL = PARTS.reduce((a, b) => a + b), TOTAL = MODEL + WASM;
const engine = { state: "off", mode: "", got: 0, workers: [], perSec: 0, error: "" };
const pcms = new Map(); // key -> Int16Array
const abs = p => new URL(p, document.baseURI).href;

async function pull(path, into, at, size) {
  const r = await fetch(path); if (!r.ok) throw new Error("The voices did not download (" + r.status + ").");
  const rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (n + value.length > size) throw new Error("A voice file was the wrong size."); into.set(value, at + n); n += value.length; engine.got += value.length; paint(); }
  if (n !== size) throw new Error("The voice download was cut short.");
}
async function getPack() {
  const old = await disk("files", "readonly", s => s.get(PACK));
  if (old?.model?.byteLength === MODEL && old.wasm?.byteLength === WASM) return old;
  engine.got = 0; const model = new Uint8Array(MODEL), wasm = new Uint8Array(WASM); let at = 0;
  await Promise.all([pull("lib/ort.wasm", wasm, 0, WASM), ...PARTS.map((n, i) => { const p = pull(`model/kokoro.${i}.bin`, model, at, n); at += n; return p; })]);
  const pack = { model: model.buffer, wasm: wasm.buffer };
  await disk("files", "readwrite", s => s.clear()); await disk("files", "readwrite", s => s.put(pack, PACK)); local.set("have", PACK);
  return pack;
}
async function startEngine() {
  if (engine.state === "loading" || engine.state === "ready") return;
  Object.assign(engine, { state: "loading", got: 0, error: "" }); paint();
  try {
    let pack = await getPack(); engine.got = TOTAL; paint();
    const vocab = await fetch("lib/vocab.json").then(r => r.json());
    // If the graphics path once crashed or hung on this device, use the processor from then on.
    let gpu = !local.get("noGpu") && !!navigator.gpu;
    if (gpu) local.set("trying", 1);
    let first;
    try { first = await boot(pack, vocab, gpu); }
    catch (e) { if (!gpu) throw e; gpu = false; local.set("noGpu", 1); pack = await getPack(); first = await boot(pack, vocab, false); }
    local.set("trying", 0); engine.workers = [first]; engine.mode = first.mode; engine.state = "ready"; pump(); paint();
    // On a computer without the graphics path, share the work between processor cores.
    const more = first.mode === "gpu" || phone ? 0 : Math.max(0, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)) - 1);
    for (let i = 0; i < more; i++) { engine.workers.push(await boot(await getPack(), vocab, false)); pump(); }
  } catch (e) { local.set("trying", 0); if (!engine.workers.length) { engine.state = "failed"; engine.error = e.message; } }
  paint();
}
function boot(pack, vocab, gpu) {
  return new Promise((res, rej) => {
    const w = new Worker("engine.js", { type: "module" });
    const fail = m => { clearTimeout(slow); w.terminate(); rej(new Error(m)); };
    const slow = setTimeout(() => fail("The voices took too long to start."), gpu ? 60000 : 180000);
    w.onerror = e => fail(e.message || "The voices could not start on this device.");
    w.onmessage = ({ data }) => {
      if (data.type !== "ready") return fail(data.message);
      clearTimeout(slow); w.mode = data.mode;
      w.onmessage = ({ data }) => heard(w, data);
      w.onerror = () => { engine.workers = engine.workers.filter(x => x !== w); if (w.job) w.job.busy = false; if (!engine.workers.length) { engine.state = "failed"; engine.error = "The voices stopped."; if (w.mode === "gpu") local.set("noGpu", 1); } pump(); paint(); };
      res(w);
    };
    w.postMessage({ type: "init", vocab, model: pack.model, wasm: pack.wasm, gpu, warm: { voice: "af_heart", voiceUrl: abs("voices/af_heart.bin") } }, [pack.model, pack.wasm]);
  });
}
function heard(w, d) {
  const job = w.job; w.job = null;
  if (job) {
    job.busy = false;
    if (d.type === "audio") {
      job.pcm = d.pcm; pcms.set(job.key, d.pcm); disk("audio", "readwrite", s => s.put({ k: job.key, t: Date.now(), pcm: d.pcm }));
      const r = d.pcm.length / RATE / (d.ms / 1000); w.speed = w.speed ? w.speed * .7 + r * .3 : r;
      engine.perSec = engine.workers.reduce((s, x) => s + (x.speed || r), 0);
    } else if ((job.tries = (job.tries || 0) + 1) > 1) job.pcm = new Int16Array(RATE / 4);
  }
  pump(); for (const t of tapes.values()) finished(t); arrived();
}
function pump() {
  for (const w of engine.workers) {
    if (w.job) continue; const job = nextJob(); if (!job) return;
    job.busy = true; w.job = job;
    w.postMessage({ type: "speak", id: job.key, text: job.text, voice: job.voice, voiceUrl: abs(`voices/${job.voice}.bin`), pitch: job.pitch, speed: job.speed });
  }
}
function nextJob() { // what is playing comes first, then the other stories in the order they were asked for
  const open = c => !c.pcm && !c.busy;
  if (P.tape) { const c = P.tape.chunks.find((c, i) => i >= P.i && open(c)) || P.tape.chunks.find(open); if (c) return c; }
  for (const t of tapes.values()) { const c = t.queued && t.chunks.find(open); if (c) return c; }
}

/* ---------- tapes: a story plus its audio ---------- */
const tapes = new Map(); // id -> { story, chunks, writing, queued }
const voiceOf = (st, who) => st.cast.find(c => c.name.toLowerCase() === String(who).toLowerCase()) || { ...st.narrator, name: "Narrator" };
function split(text) { // sentence groups short enough to start quickly, long enough to sound natural
  const out = []; let cur = "";
  for (const s of text.match(/[^.!?…]+(?:[.!?…]+["”’']?|$)\s*/g) || [text]) {
    if (cur && (cur + s).length > 170) { out.push(cur); cur = ""; }
    cur += s;
    while (cur.length > 320) { let k = cur.lastIndexOf(",", 300); if (k < 80) k = cur.lastIndexOf(" ", 300); if (k < 80) k = 300; out.push(cur.slice(0, k + 1)); cur = cur.slice(k + 1); }
  }
  if (cur.trim()) out.push(cur);
  return out.map(s => s.trim()).filter(s => /[\p{L}\p{N}]/u.test(s));
}
function chunk(t) {
  const st = t.story, old = new Map(t.chunks.map(c => [c.key, c])), base = (PACE[st.age] || .83) * (st.mood === "cosy" ? .97 : 1);
  t.chunks = st.lines.flatMap((ln, li) => {
    if (ln.scene !== undefined) return [];
    const v = voiceOf(st, ln.who), speed = +(base * (KINDS[v.kind]?.pace || 1)).toFixed(3);
    return split(ln.text).map(text => { const key = [v.voice, v.pitch, speed, text].join("|"), c = old.get(key) || { key, text, voice: v.voice, pitch: v.pitch, speed }; old.delete(key); c.li = li; c.pcm ||= pcms.get(key); return c; });
  });
  t.chunks.forEach((c, i) => { const n = t.chunks[i + 1]; c.gap = !n ? .8 : n.li === c.li ? .28 : st.lines.slice(c.li, n.li).some(l => l.scene !== undefined) ? 1.6 : .55; });
}
const secs = c => (c.pcm ? c.pcm.length / RATE : c.text.length / (18.5 * c.speed)) + c.gap;
const length = t => t.chunks.reduce((s, c) => s + secs(c), 0);
const whole = t => !t.writing && t.chunks.length > 0 && t.chunks.every(c => c.pcm);
function finished(t) { if (whole(t) && t.story.id !== "example" && t.story.secs !== Math.round(length(t))) { t.story.secs = Math.round(length(t)); const s = shelf.find(s => s.id === t.story.id); if (s) saveStory(t.story); local.set("done", { ...local.get("done", {}), [t.story.id]: 1 }); drawShelf(); } }
async function tapeOf(st) {
  if (tapes.has(st.id)) return tapes.get(st.id);
  castVoices(st); const t = { story: st, chunks: [], writing: false, queued: false }; tapes.set(st.id, t); chunk(t); t.loading = true;
  if (st.id === "example") await loadExample();
  await Promise.all(t.chunks.map(async c => { c.pcm ||= pcms.get(c.key) || (await disk("audio", "readonly", s => s.get(c.key)))?.pcm; if (c.pcm) pcms.set(c.key, c.pcm); }));
  t.loading = false; return t;
}
let exampleOnce;
function loadExample() { // voiced ahead of time, so it plays at once
  return exampleOnce ||= (async () => {
    try {
      const [idx, mp3] = await Promise.all([fetch("example/index.json").then(r => r.json()), fetch("example/example.mp3").then(r => r.arrayBuffer())]);
      const buf = (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(mp3)).getChannelData(0);
      for (const [key, at, n] of idx) { const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.max(-1, Math.min(1, buf[at + i] || 0)) * 32767; pcms.set(key, a); }
    } catch { exampleOnce = null; }
  })();
}

/* ---------- player ---------- */
// While a story is still being voiced it plays line by line. Once it is complete it plays as one
// continuous track, so it carries on with the phone locked and answers to the car's own buttons.
const P = { tape: null, i: 0, at: 0, on: false, sounding: false, track: false, force: false };
const audio = $("audio"); let url = "";
function wav(parts) {
  const n = parts.reduce((s, p) => s + p.length, 0), h = new DataView(new ArrayBuffer(44));
  [0x52494646, 0, 0x57415645, 0x666d7420].forEach((x, i) => h.setUint32(i * 4, x)); h.setUint32(4, 36 + n * 2, true); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, RATE, true); h.setUint32(28, RATE * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); h.setUint32(36, 0x64617461); h.setUint32(40, n * 2, true);
  return new Blob([h, ...parts], { type: "audio/wav" });
}
const quiet = s => new Int16Array(s * RATE | 0);
function load(parts, at = 0) { if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(wav(parts)); audio.src = url; if (at > .05) { audio.currentTime = at; audio.addEventListener("loadedmetadata", () => { if (Math.abs(audio.currentTime - at) > .4) audio.currentTime = at; }, { once: true }); } }
const before = (t, i) => t.chunks.slice(0, i).reduce((s, c) => s + secs(c), 0);
const now = () => !P.tape ? 0 : P.sounding ? (P.track ? audio.currentTime : before(P.tape, P.i) + audio.currentTime) : before(P.tape, P.i) + P.at;
function place(sec) { const t = P.tape; let i = 0, x = 0; while (i < t.chunks.length - 1 && x + secs(t.chunks[i]) <= sec) x += secs(t.chunks[i++]); P.i = i; P.at = Math.max(0, Math.min(sec - x, secs(t.chunks[i]) - .1)); }
function lead() { // seconds to wait so that playback never has to stop
  const t = P.tape; let ready = 0, i = P.i; while (t.chunks[i]?.pcm) ready += secs(t.chunks[i++]);
  const from = t.chunks.slice(P.i); let todo = from.reduce((s, c) => s + (c.pcm ? 0 : secs(c)), 0), total = from.reduce((s, c) => s + secs(c), 0);
  if (t.writing) { const more = Math.max(0, t.target - t.words) / 2.6; todo += more; total += more; }
  if (!todo) return 0; if (!engine.perSec) return null;
  return Math.max(0, todo / engine.perSec * 1.1 - total, ready < 5 ? (5 - ready) / engine.perSec : 0);
}
const mayPlay = () => P.tape?.chunks[P.i]?.pcm && (P.force || lead() === 0);
function sound() {
  const t = P.tape, c = t.chunks[P.i]; if (!c?.pcm) return; P.sounding = true;
  if (whole(t)) { const at = before(t, P.i) + P.at; P.track = true; load(t.chunks.flatMap(c => [c.pcm, quiet(c.gap)]), at); }
  else { P.track = false; load([c.pcm, quiet(c.gap)], P.at); }
  P.at = 0; audio.play().catch(e => { if (e.name === "NotAllowedError") { hold(); paint(); } }); session(); paint();
}
function hold() { if (P.sounding) { const s = now(); P.sounding = false; place(s); } P.on = false; audio.pause(); }
function go() {
  if (!P.tape) return; P.on = true; P.force = false; P.tape.queued = true;
  if (P.tape.chunks.some(c => !c.pcm) || P.tape.writing) { startEngine(); pump(); }
  if (mayPlay()) sound(); else { load([quiet(.1)]); audio.play().catch(() => { }); } // phones allow sound only from a tap
  paint();
}
const press = () => { P.on ? hold() : go(); paint(); };
function skip(sec) { if (!P.tape?.chunks.length) return; if (P.track && P.sounding) { audio.currentTime = Math.max(0, Math.min(audio.duration - .2, sec)); return paint(); } const on = P.on; hold(); place(sec); if (on) { P.on = true; P.force = true; pump(); if (mayPlay()) sound(); } paint(); }
audio.onended = () => {
  if (!P.sounding) return; P.sounding = false;
  if (!P.track && ++P.i < P.tape.chunks.length || P.tape.writing) { P.at = 0; if (P.tape.chunks[P.i]?.pcm) sound(); else { P.force = false; pump(); paint(); } return; }
  P.i = 0; P.at = 0; P.on = false; paint();
  const list = shelf.map(s => s.id), next = shelf[list.indexOf(P.tape.story.id) + 1]; // roll on to the next finished story
  if (next && local.get("done", {})[next.id]) play(next.id);
};
audio.onpause = () => { if (P.sounding && P.on && !audio.ended && !audio.seeking && audio.readyState > 2) setTimeout(() => { if (P.sounding && P.on && audio.paused && !audio.ended) { hold(); paint(); } }, 250); }; // a call or the car paused it
audio.ontimeupdate = () => P.sounding && paint();
function arrived() {
  if (P.on && !P.sounding && P.i && !P.tape.writing && P.i >= P.tape.chunks.length) { P.i = P.at = 0; P.on = false; }
  if (P.on && !P.sounding && mayPlay()) sound(); if ([...tapes.values()].every(t => !t.queued || whole(t))) awake(false); paint(); }
async function play(id, start = true) {
  const st = tapes.get(id)?.story || (id === "example" ? example : shelf.find(s => s.id === id)); if (!st) return;
  if (P.tape?.story.id === id) { if (start && !P.on) go(); return; }
  hold(); if (start) { load([quiet(.1)]); audio.play().catch(() => { }); } Object.assign(P, { tape: null, i: 0, at: 0, track: false });
  const mine = P.want = {}; const t = await tapeOf(tapes.get(id)?.story || plain(st)); if (P.want !== mine) return;
  P.tape = t; $("err").hidden = true; if (start) go(); drawShelf(); paint();
}
function session() {
  const m = navigator.mediaSession; if (!m) return;
  try {
    m.metadata = new MediaMetadata({ title: P.tape.story.title || "New story", artist: "Story theatre" });
    for (const [k, f] of Object.entries({ play: () => P.on || press(), pause: () => P.on && press(), seekbackward: () => skip(now() - 15), seekforward: () => skip(now() + 15), previoustrack: () => skip(now() - 15), nexttrack: () => skip(now() + 15), seekto: e => skip(e.seekTime) })) try { m.setActionHandler(k, f); } catch { }
  } catch { }
}
let wake; async function awake(on) { try { if (on && !wake) { wake = await navigator.wakeLock.request("screen"); wake.onrelease = () => wake = null; } else if (!on && wake) { const w = wake; wake = null; await w.release(); } } catch { } }

/* ---------- writing with Claude ---------- */
const RULES = `You write read-aloud stories for children that a parent would be glad to have found. The script is performed by a narrator and a cast of voices and played in the car, so everything is heard, never read or seen.

What makes it good:
- One learning goal, carried by the plot. The hero needs it to solve the problem. Show it happening; never state a moral or lecture.
- A hero of about the listener's age (or an animal or creature that acts like it) who wants something, meets a problem, tries at least twice in ways that don't work, and solves it by their own thinking, feeling or effort. Grown-ups may help but never fix it.
- Anything presented as fact is true and simply explained. If magic bends a fact, the story makes clear which part is pretend.
- Concrete, sensory, surprising details. Real humour. A short refrain that returns two or three times, so a child can join in.
- At least half the lines are dialogue. Each character has their own way of talking (a pet phrase, long or clipped sentences, a worry, a habit).
- Open with action or a line of dialogue in the very first sentence, so restless passengers are hooked.
- Easy to follow over road noise: distinct names that sound nothing alike, few characters at once, and make clear who is speaking to whom.
- Warm and safe: no cruelty, gore, death on stage, romance, brands or characters from existing books and films. Tension always resolves. If the idea holds something unsuitable, keep its spirit and write a gentle version.
- The title and names are fresh. Avoid Luna, Lily, Max, Oliver, Milo, Pip and Finn unless the idea uses them.

Written for the ear:
- Natural spoken sentences. No emoji, asterisks, stage directions, brackets, ALL CAPS or sound effects spelled with strings of letters. Write numbers as words.
- Never ask the listener to look at, draw or hold something.
- Do not tag dialogue with "said X", since each voice is different. Let the narrator describe actions and scene instead.`;
const FORMAT = `Reply with only the script, starting at once, one item per line, in exactly this order and format:
TITLE: a short title
LEARN: what the child will learn, in under twelve words
CAST: Name | kind | who they are in a few words
(two to four CAST lines. kind is one of: girl, boy, tiny, woman, man, grandma, grandpa, big. "tiny" is a squeaky small creature and "big" a deep-voiced large one. Use a different kind for each.)
SCENE: scene title
Narrator: words the narrator speaks
Name: words that character speaks
(scenes and lines continue to the end. Names match the CAST lines exactly. Each line is one to four sentences. Only the Narrator and the cast speak.)
The very last line is the Narrator asking the passengers one open question about the story to chat about on the way.`;
const AGE = {
  "3-4": "Ages 3 to 4: very short sentences, everyday words, a simple chain of events, lots of repetition, three characters at most.",
  "5-6": "Ages 5 to 6: short, clear sentences, one or two new words explained by the action, a clear cause and effect.",
  "7-8": "Ages 7 to 8: richer sentences and vocabulary, a small mystery or plan, characters who disagree and work it out.",
  "9-10": "Ages 9 to 10: layered plot, wit, characters with mixed feelings, and an idea explored with real depth. Never babyish.",
};
function brief(o) {
  const words = Math.round(o.mins * { "3-4": 148, "5-6": 158, "7-8": 170, "9-10": 180 }[o.age] / 50) * 50, scenes = o.mins < 6 ? 4 : o.mins < 9 ? 5 : 7;
  return { words, text: `${RULES}\n\nThis story:\n- Listener: ${AGE[o.age]}\n- Learning goal: ${THEMES[o.theme]?.[1] || THEMES.auto[1]}\n- Mood: ${(MOODS[o.mood] || MOODS.adventure)[1]}\n- Length: about ${words} spoken words in ${scenes} scenes, about ${Math.round(words / scenes)} words each. This matters: it has to last ${o.mins} minutes aloud. Do not stop short.\n- Idea from the family: ${o.idea ? JSON.stringify(o.idea) : "none. Surprise them with something original, specific and a little odd." + (shelf.length ? " Make it unlike these they already have: " + shelf.slice(0, 8).map(s => s.title).join("; ") + "." : "")}\n\n${FORMAT}` };
}
function parse(raw, base, done) {
  const st = { ...base, title: "", learn: "", cast: [], lines: [] }, rows = raw.split("\n"); if (!done) rows.pop(); // the last line is still being written
  for (let r of rows) {
    r = r.replace(/^[\s>*#-]+/, "").replace(/\*\*/g, "").trim(); const m = r.match(/^([^:|]{1,40}):\s*(.*)$/);
    if (!m) { const l = st.lines.at(-1); if (r && l?.text && !/^```/.test(r)) l.text += " " + r; continue; }
    const k = m[1].trim(), v = m[2].trim(), f = v.split("|").map(s => s.trim()); if (!v) continue;
    if (k === "TITLE") st.title = v; else if (k === "LEARN") st.learn = v;
    else if (k === "CAST") { if (f[0] && st.cast.length < 6) st.cast.push({ name: f[0], kind: (f[1] || "").toLowerCase(), about: f[2] || "" }); }
    else if (k === "SCENE") st.lines.push({ scene: f[0] });
    else { const c = st.cast.find(c => c.name.toLowerCase() === k.toLowerCase()), nar = /^narrator$/i.test(k); st.lines.push({ who: c ? c.name : "Narrator", text: c || nar ? v : r }); }
  }
  return st;
}
const say = t => { $("err").textContent = t; $("err").hidden = !t; };
async function write(prompt, base, words) {
  say(""); startEngine(); awake(true);
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); base = { ...base, id, at: Date.now() };
  const t = { story: { ...base, title: "", learn: "", cast: [], lines: [] }, chunks: [], writing: true, queued: true, words: 0, target: words }; tapes.set(id, t);
  if (!P.on) { hold(); Object.assign(P, { tape: t, i: 0, at: 0, track: false }); go(); } // otherwise it is made in the background
  drawShelf(); paint();
  const drop = why => { tapes.delete(id); if (P.tape === t) { hold(); P.tape = null; } say(why); drawShelf(); paint(); };
  const sample = await cap("sample"); if (!sample) return drop("Claude can't write here right now. Open this page in the Claude app while signed in, then try again.");
  let seen = 0;
  const take = (raw, done) => {
    if (!tapes.has(id)) return; const st = parse(raw, base, done), title = t.story.title; if (base.voices) for (const c of st.cast) if (base.voices[c.name]) [c.voice, c.pitch] = base.voices[c.name];
    if (st.lines.length) castVoices(st); t.story = st; t.words = st.lines.reduce((n, l) => n + (l.text ? l.text.split(/\s+/).length : 0), 0);
    if (st.lines.length > seen || done) { seen = st.lines.length; chunk(t); pump(); arrived(); } if (st.title !== title) drawShelf(); paint();
  };
  let raw = "", res, fail;
  try { res = await sample(prompt, { signal: (t.stop = new AbortController()).signal, onText({ text }) { if (/^\W*TITLE:/m.test(text)) take(raw = text, false); } }); raw = res.text; }
  catch (e) { fail = e; raw = e.text || raw; }
  if (!tapes.has(id)) return;
  t.writing = false; if (/TITLE:/.test(raw)) take(raw, true); delete t.story.voices;
  if (t.story.lines.length < 6) return drop({ not_granted: "Claude needs your permission to write stories. Press the button again and choose Allow.", rate_limited: "Claude has hit a usage limit. Try again in a little while." }[fail?.code] || "The story didn't come through. Try again.");
  if (fail || res.truncated) say("“" + t.story.title + "” was cut off before the end. You can still play what's there.");
  saveStory(t.story); drawShelf(); pump(); arrived();
}
$("form").onsubmit = e => {
  e.preventDefault(); const o = { idea: $("idea").value.trim(), age: picked("age"), theme: picked("theme"), mood: picked("mood"), mins: +picked("mins") }, b = brief(o);
  $("idea").value = ""; local.set("draft", ""); write(b.text, { idea: o.idea, age: o.age, mood: o.mood, theme: o.theme, minutes: o.mins }, b.words);
};
$("more").onclick = () => {
  const st = P.tape?.story; if (!st) return; const o = { idea: "", age: st.age || "5-6", theme: "auto", mood: st.mood || "adventure", mins: st.minutes || 5 }, b = brief(o);
  const script = st.lines.filter(l => l.text).map(l => `${l.who}: ${l.text}`).join("\n");
  write(`${b.text}\n\nThis is the next episode of a series. Ignore "Idea from the family" above. Bring back the main characters with exactly the same names, kinds and personalities, start a fresh adventure that makes sense on its own, and give it a different learning goal. The last episode was "${st.title}":\n\n${script}`, { idea: "", age: o.age, mood: o.mood, theme: "auto", minutes: o.mins, voices: Object.fromEntries(st.cast.map(c => [c.name, [c.voice, c.pitch]])) }, b.words);
};

/* ---------- drawing ---------- */
const PLAY = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5v17L21 12Z"/></svg>`, PAUSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h5v16H5zM14 4h5v16h-5z"/></svg>`;
const clock = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const about = s => s < 50 ? "about " + Math.max(5, Math.ceil(s / 10) * 10) + " seconds" : "about " + Math.ceil(s / 60) + (s > 60 ? " minutes" : " minute");
const loadingText = () => engine.got < TOTAL ? (local.get("have") === PACK ? "Waking up the voices" : `Downloading the voices, first time only: ${Math.round(engine.got / 1e6)} of ${Math.round(TOTAL / 1e6)} MB`) : "Waking up the voices";
let painting; function paint() { painting ||= requestAnimationFrame(() => { painting = 0; draw(); }); }
let seeking = false;
function draw() {
  $("size").textContent = local.get("have") === PACK ? "" : engine.state === "loading" ? loadingText() : "First time only: downloads the voices, about 105 MB. Do it on Wi-Fi, before you leave.";
  for (const [id, n] of notes) { const s = stateOf(id); if (n.textContent !== s) n.textContent = s; }
  const t = P.tape; $("bar").hidden = !t; if (!t) return;
  const len = length(t) || 1, at = now(); let x = 0; const runs = [];
  for (const c of t.chunks) { const w = secs(c) / len * 100; if (c.pcm) { const l = runs.at(-1); if (l && Math.abs(l[1] - x) < .01) l[1] = x + w; else runs.push([x, x + w]); } x += w; }
  $("seek").style.setProperty("--track", `linear-gradient(90deg,${runs.map(([a, b]) => `#0004 ${a}%,#ffd23f ${a}%,#ffd23f ${b}%,#0004 ${b}%`).join(",") || "#0004,#0004"})`);
  if (!seeking) $("seek").value = at / len * 1000; $("seek").setAttribute("aria-valuetext", `${clock(at)} of ${clock(len)}`);
  $("time").textContent = clock(at); $("len").textContent = t.chunks.length && !t.writing ? clock(len) : "";
  $("title").textContent = t.story.title || "Writing your story"; const icon = P.on ? PAUSE : PLAY; if ($("play").dataset.i !== String(P.on)) { $("play").dataset.i = P.on; $("play").innerHTML = icon; $("play").setAttribute("aria-label", P.on ? "Pause" : "Play"); }
  const full = whole(t), L = full ? 0 : lead(), st = $("status"); let msg = t.story.learn || "", act = "";
  if (!full && engine.state === "failed") { msg = engine.error + " "; act = "Try again"; }
  else if (P.on && !P.sounding) {
    if (engine.state === "loading") msg = loadingText(); else if (!t.chunks.length) msg = "Claude is writing the first lines"; else if (L > 0) { msg = `Starts by itself in ${about(L)} `; if (t.chunks[P.i]?.pcm && L > 5) act = "Start now"; } else msg = "Voicing the first lines";
  }
  if (st.dataset.m !== msg + act) { st.dataset.m = msg + act; st.textContent = msg; if (act) st.append(el("button", { className: "txt", textContent: act, onclick() { if (act === "Start now") { P.force = true; sound(); } else { engine.workers.forEach(w => w.terminate()); engine.workers = []; engine.state = "off"; startEngine(); } } })); }
  $("save").hidden = !(canSave && full); $("more").disabled = t.writing;
}
function stateOf(id) {
  const t = tapes.get(id), s = t?.story || shelf.find(s => s.id === id) || example;
  if (t?.writing) return t.words ? `Writing, ${Math.min(99, Math.round(t.words / t.target * 100))}%` : "Writing";
  if (t && (whole(t) || t.queued)) { const n = t.chunks.filter(c => c.pcm).length; return whole(t) ? `Ready, ${clock(length(t))}` : engine.state === "loading" ? "Waiting for the voices" : `Voicing, ${Math.round(n / t.chunks.length * 100)}%`; }
  return s.id === "example" ? "Example, ready to play" : local.get("done", {})[id] ? `Ready, ${clock(s.secs || 0)}` : "Tap to voice and play";
}

/* ---------- shelf: this device first, then the viewer's private saved copy ---------- */
let example = { id: "example", title: "", cast: [], lines: [] }, mineCol = null, shelf = local.get("shelf", []); const notes = new Map();
const putLocal = () => local.set("shelf", shelf);
function saveStory(st) { if (st.id === "example") return; st = plain(st); st.unsynced = true; shelf = [st, ...shelf.filter(x => x.id !== st.id)].sort((a, b) => b.at - a.at); putLocal(); sync(st); }
const saving = new Map();
function sync(st) { // one write at a time for each story
  if (!mineCol) return; const p = (saving.get(st.id) || Promise.resolve()).then(async () => { try { const { unsynced, ...d } = st; await mineCol.doc(st.id).set(d); if (shelf.find(x => x.id === st.id) === st) { delete st.unsynced; putLocal(); } } catch { } }); saving.set(st.id, p); return p;
}
async function connect() {
  const [db, user] = await Promise.all([cap("db"), cap("user")]); if (!db || !user) return;
  try {
    const id = await user.id(); if (!id) return; const col = db.collection("data/users/" + id), snap = await col.get(); mineCol = col;
    const got = snap.docs.map(d => plain(d.data())).filter(d => d?.id && Array.isArray(d.lines) && Array.isArray(d.cast)), pending = shelf.filter(s => s.unsynced);
    if (!snap.metadata?.fromCache) shelf = [...pending, ...got.filter(d => !pending.some(p => p.id === d.id))].sort((a, b) => b.at - a.at);
    else shelf = [...shelf, ...got.filter(d => !shelf.some(s => s.id === d.id))];
    putLocal(); drawShelf(); for (const s of pending) sync(s);
  } catch { }
}
function drawShelf() {
  notes.clear(); const making = [...tapes.values()].filter(t => t.writing).map(t => t.story).reverse();
  const row = st => {
    const n = el("span", { className: "soft", textContent: "" }); notes.set(st.id, n);
    const li = el("li", { className: P.tape?.story.id === st.id ? "on" : "" }, el("button", { className: "open", type: "button", onclick: () => play(st.id) }, el("b", { textContent: st.title || "New story" }), n));
    if (st.id !== "example") {
      const x = el("button", { className: "x", type: "button", textContent: "Remove" }); x.setAttribute("aria-label", "Remove " + st.title);
      x.onclick = () => { if (!x.dataset.sure) { x.dataset.sure = 1; x.textContent = "Really?"; setTimeout(() => { delete x.dataset.sure; x.textContent = "Remove"; }, 4000); return; } const t = tapes.get(st.id); t?.stop?.abort(); tapes.delete(st.id); if (t && P.tape === t) { hold(); P.tape = null; } shelf = shelf.filter(s => s.id !== st.id); putLocal(); mineCol?.doc(st.id).delete().catch(() => { }); drawShelf(); paint(); };
      li.append(x);
    }
    return li;
  };
  $("shelf").replaceChildren(...making.map(row), ...shelf.filter(s => !making.some(m => m.id === s.id)).map(row), ...(example.title ? [row(example)] : [])); paint();
}

/* ---------- save as MP3 ---------- */
let canSave = null; cap("downloads").then(d => { canSave = d; paint(); });
$("save").onclick = async () => {
  const b = $("save"), t = P.tape; b.disabled = true;
  try {
    if (!window.lamejs) await new Promise((r, j) => document.head.append(el("script", { src: "lib/lame.js", onload: r, onerror: j })));
    const enc = new lamejs.Mp3Encoder(1, RATE, 64), out = []; let n = 0;
    for (const c of t.chunks) { for (const a of [c.pcm, quiet(c.gap)]) for (let i = 0; i < a.length; i += 1152) { const x = enc.encodeBuffer(a.subarray(i, i + 1152)); if (x.length) out.push(x); } b.textContent = `Preparing ${Math.round(++n / t.chunks.length * 100)}%`; await wait(0); }
    out.push(enc.flush());
    await canSave.save({ filename: (t.story.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Story") + ".mp3", data: new Blob(out, { type: "audio/mpeg" }) }); b.textContent = "Save as MP3";
  } catch (e) { b.textContent = /declin|cancel|denied/i.test(e?.code + e?.message) ? "Save as MP3" : "Couldn't save. Try again"; }
  b.disabled = false;
};

/* ---------- controls ---------- */
$("play").onclick = press; $("back").onclick = () => skip(now() - 15); $("fwd").onclick = () => skip(now() + 15);
$("seek").oninput = () => { seeking = true; }; $("seek").onchange = e => { seeking = false; if (P.tape) skip(e.target.value / 1000 * length(P.tape)); };
addEventListener("keydown", e => { if (e.code === "Space" && P.tape && !/INPUT|TEXTAREA|BUTTON|SUMMARY/.test(e.target.tagName)) { e.preventDefault(); press(); } });
if (local.get("trying")) { local.set("noGpu", 1); local.set("trying", 0); }

window.claude?.hot?.snapshot?.(() => P.tape && !P.tape.writing ? { id: P.tape.story.id, at: now() } : {});
const start = async d => {
  drawShelf(); try { example = await fetch("example.json").then(r => r.json()); } catch { } drawShelf();
  if (d?.id) { await play(d.id, false); if (P.tape) { place(d.at || 0); paint(); } }
  connect(); if (local.get("have") === PACK) startEngine(); // have the voices awake before they are needed
};
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
window.storyTheatre = { P, engine, tapes, parse }; // for testing
}
