{
const $ = id => document.getElementById(id), RATE = 24000, wait = ms => new Promise(r => setTimeout(r, ms));
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const local = { get(k, d) { try { return JSON.parse(localStorage.getItem("st." + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("st." + k, JSON.stringify(v)); } catch { } } };
const plain = x => JSON.parse(JSON.stringify(x));

/* ---------- choices ---------- */
const AGES = ["3-4", "5-6", "7-8", "9-10"], MINS = [5, 7, 10], FX = { on: "On", off: "Off" };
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
chips("fx", Object.entries(FX), prefs.fx || "on");
const summary = () => $("sum").textContent = `Ages ${picked("age").replace("-", " to ")}, ${picked("mins")} minutes, ${MOODS[picked("mood")][0].toLowerCase()}${picked("theme") === "auto" ? "" : ", " + THEMES[picked("theme")][0].toLowerCase()}${picked("fx") === "on" ? ", with sound effects" : ""}`;
$("form").addEventListener("change", () => { for (const k of ["age", "theme", "mood", "mins", "fx"]) prefs[k] = picked(k); local.set("prefs", prefs); summary(); });
summary();
$("starters").append(...[...STARTERS].sort(() => Math.random() - .5).map(t => el("button", { type: "button", textContent: t, onclick() { $("idea").value = t; local.set("draft", t); soon(); } })));
$("idea").value = local.get("draft", ""); $("idea").oninput = () => { local.set("draft", $("idea").value); soon(); };
const narrator = () => VOICES[prefs.narrator] ? prefs.narrator : "clara";
$("writer").append(...StoryWriter.models.map(m => el("option", { value: m.id, textContent: m.label }))); $("writer").value = StoryWriter.model();
const writerNote = () => $("writernote").textContent = StoryWriter.models.find(m => m.id === $("writer").value).about; writerNote();
$("writer").onchange = () => { StoryWriter.setModel($("writer").value); writerNote(); };
function voicesNote() { const n = ORDER.filter(v => !(prefs.off || []).includes(v)).length; $("voxsum").textContent = `Read by ${VOICES[narrator()].name}, with ${n === ORDER.length ? "all " + n : n + " of " + ORDER.length} voices for the characters`; } voicesNote();
const soon = () => { StoryWriter.warm(); startEngine(); }; // a story is on its way: have both ends ready

/* ---------- device storage: finished audio ---------- */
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
if (local.get("have")) { disk("files", "readwrite", s => s.clear()); local.set("have", null); } // until December 2026 a voice model was kept here, some 105 MB


/* ---------- voice engine ---------- */
// The voices run on a graphics card at Modal (server/voices.py). A browser is connected to it by the link that server/deploy.sh
// prints, which leaves "address:code" in this browser. Without it, only finished stories and the example can be played.
const engine = { state: "off", workers: [], perSec: 0, error: "", cloud: "off" };
const pcms = new Map(); // key -> Int16Array
const making = new Set(); // keys being voiced right now
const cloudKey = () => local.get("cloud", ""), LANES = 10, NAP = 50000; // the card goes to sleep a minute after the last request
let heardCloud = 0;
function readLink() {
  const m = location.hash.match(/^#voices=(off$|[a-z0-9.-]+:[0-9a-f]{32}$)/); if (!m) return;
  local.set("cloud", m[1] === "off" ? "" : m[1]); history.replaceState(null, "", location.pathname + location.search);
  dropCloud(); startEngine();
}
addEventListener("hashchange", readLink);
async function ask(body, ms) {
  const [host, code] = cloudKey().split(":"), r = await fetch(`https://${host}.modal.direct/`, { method: "POST", body: JSON.stringify({ code, ...body }), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw Object.assign(new Error("voices: " + r.status), { status: r.status }); const b = await r.arrayBuffer(); heardCloud = Date.now(); return b;
}
function connect(text) { // takes the whole private link, or just the end of it
  const m = String(text).trim().match(/(?:^|#voices=)([a-z0-9.-]+:[0-9a-f]{32})$/); if (!m) return false;
  local.set("cloud", m[1]); refused = false; dropCloud(); startEngine(); return true;
}
let refused = false;
let linked = null; // what to carry on with once there is a link
function askLink(then, why = "") { linked = then; $("linksaid").textContent = why || (refused ? "The last link was refused. Paste a newer one." : ""); $("link").value = ""; if (!$("linkbox").open) $("linkbox").showModal(); }
$("fast").onclick = () => refused || !cloudKey() ? askLink() : startEngine();
$("linkbox").addEventListener("close", () => setTimeout(() => linked = null)); $("linkno").onclick = () => $("linkbox").close();
$("linkform").onsubmit = e => { e.preventDefault(); const then = linked; if (connect($("link").value)) { $("linkbox").close(); then?.(); } else { $("linksaid").textContent = "That isn't a voices link. It ends with #voices= and a long code."; $("link").focus(); } };
async function wakeCloud() { // asleep, it refuses requests while it starts, which takes some seconds: keep asking
  if (engine.cloud !== "off") return; engine.cloud = "waking"; engine.state = "loading"; engine.error = ""; paint(); const since = Date.now(), mine = engine.try = {};
  for (;;) try { await ask({ wake: true }, 20000); break; } catch (e) {
    if (engine.try !== mine) return; refused = e.status === 401;
    if (refused || !navigator.onLine || Date.now() - since > 90000) { console.warn(e.message); engine.cloud = "off"; engine.state = "failed"; engine.error = refused ? "The voice server refused this link." : navigator.onLine ? "The voice server didn't answer." : "The voices need an internet connection."; return paint(); }
    await wait(400);
  }
  if (engine.try !== mine) return; engine.cloud = "on"; engine.state = "ready"; engine.workers = Array.from({ length: LANES }, lane); engine.perSec = LANES * 7; pump(); arrived();
}
const lane = () => ({ // looks like a worker to the rest of the page
  speed: 7,
  async voice({ text, voice, speed, feel }) {
    const t = performance.now(), one = () => ask({ text, voice, speed, feel }, 30000);
    try { const pcm = new Int16Array(await one().catch(one)); heard(this, pcm, performance.now() - t); }
    catch (e) {
      console.warn(e.message); if (e.status && e.status !== 401) return heard(this); // it can't voice this piece
      if (engine.workers.includes(this)) { dropCloud(); wakeCloud(); } // lost the connection: the piece goes back in the queue
    }
  },
});
function dropCloud() { engine.try = null; engine.cloud = engine.state = "off"; for (const w of engine.workers) if (w.job) making.delete(w.job.key); engine.workers = []; paint(); }
function startEngine() {
  if (engine.cloud === "on" && Date.now() - heardCloud > NAP && !engine.workers.some(w => w.job)) dropCloud();
  if (cloudKey()) wakeCloud();
}
const idle = () => !P.tape && $("mic").getAttribute("aria-pressed") !== "true" && !$("mic").disabled && $("err").hidden && !document.querySelector("dialog[open]") && document.activeElement !== $("idea");
function heard(w, pcm, ms) {
  const job = w.job; w.job = null; if (!job || !engine.workers.includes(w)) return; making.delete(job.key);
  if (pcm) {
    w.speed = w.speed * .7 + pcm.length / RATE / (ms / 1000) * .3; engine.perSec = engine.workers.reduce((s, x) => s + x.speed, 0);
    fill(job.key, pcm); disk("audio", "readwrite", s => s.put({ k: job.key, t: Date.now(), pcm }));
  } else if ((job.tries = (job.tries || 0) + 1) > 2) fill(job.key, new Int16Array(RATE / 4));
  pump(); for (const t of tapes.values()) finished(t); arrived();
}
function fill(key, pcm) { pcms.set(key, pcm); for (const t of tapes.values()) for (const c of t.chunks) if (c.key === key) c.pcm ||= pcm; } // a refrain is voiced once
function pump() {
  for (const w of engine.workers) {
    if (w.job) continue; const job = nextJob(); if (!job) break;
    making.add(job.key); w.job = job; w.since = performance.now(); w.voice(job);
  }
}
function nextJob() { // what is playing comes first, then the other stories in the order they were asked for
  const open = c => !c.pcm && !making.has(c.key);
  if (P.tape) { const c = P.tape.chunks.find((c, i) => i >= P.i && open(c)) || P.tape.chunks.find(open); if (c) return c; }
  for (const t of tapes.values()) { const c = t.queued && t.chunks.find(open); if (c) return c; }
}

/* ---------- tapes: a story plus its audio ---------- */
const tapes = new Map(); // id -> { story, chunks, writing, queued }
const voiceOf = (st, who) => st.cast.find(c => c.name.toLowerCase() === String(who).toLowerCase()) || { ...st.narrator, name: "Narrator" };
const TITLES = /\b(?:Mr|Mrs|Ms|Dr|St|Prof)\.\s*$/, SHORT = [0, 70, 110]; // the first pieces are short, so that the story starts soon
// Cuts a line into sentence groups: long enough to sound natural, short enough to voice quickly. n is how many pieces
// came before. While the line is still being written (open), only pieces that later text can't change are given.
function split(text, n = 0, open = false) {
  const out = [], sentences = []; let cur = "";
  for (const s of text.match(/[^.!?…]+(?:[.!?…]+["”’']?|$)\s*/g) || [text]) TITLES.test(sentences.at(-1) || "") ? sentences[sentences.length - 1] += s : sentences.push(s);
  for (const s of sentences) {
    if (cur.length > 20 && (cur + s).length > (SHORT[n + out.length] ?? 170)) { out.push(cur); cur = ""; }
    cur += s;
    if (!(n + out.length) && cur.length > 110) { const k = cur.lastIndexOf(",", 90); if (k > 25) { out.push(cur.slice(0, k + 1)); cur = cur.slice(k + 1); } }
    while (cur.length > 320) { let k = cur.lastIndexOf(",", 300); if (k < 80) k = cur.lastIndexOf(" ", 300); if (k < 80) k = 300; out.push(cur.slice(0, k + 1)); cur = cur.slice(k + 1); }
  }
  if (cur.trim() && !open) out.push(cur);
  return out.map(s => s.trim()).filter(s => /[\p{L}\p{N}]/u.test(s));
}
function chunk(t) {
  const st = t.story, old = new Map(t.chunks.map(c => [c.key, c])), base = (PACE[st.age] || .83) * (st.mood === "cosy" ? .97 : 1);
  let n = 0, spots = [], bed = null; t.mix = null;
  t.chunks = st.lines.flatMap((ln, li) => {
    if (ln.scene !== undefined) { bed = null; return []; } // a background lasts until the scene ends
    if (ln.sound !== undefined) {
      ln.id ??= Sounds.pick(ln.sound, ln.bed, st.id)?.id; const s = Sounds.get(ln.id); if (ln.bed || s?.bed) bed = s?.bed ? { id: s.id } : null; else if (s && spots.length < 2) spots.push(s);
      if (s && !Sounds.settled(s.id)) Sounds.clip(s.id).then(() => { for (const t of tapes.values()) finished(t); arrived(); });
      return [];
    }
    const v = voiceOf(st, ln.who), speed = +(base * (KINDS[v.kind]?.pace || 1)).toFixed(3);
    const pieces = split(ln.text, n, ln.open); n += pieces.length;
    const first = pieces.length ? spots : []; if (pieces.length) spots = [];
    return pieces.map((text, k) => { const key = [v.voice, v.pitch ?? "", speed, text, ...(ln.feel ? [ln.feel] : [])].join("|"), c = old.get(key) || { key, text, voice: modernVoice(v), speed, feel: ln.feel }; old.delete(key); c.li = li; c.pcm ||= pcms.get(key);
      c.pre = 0; c.bed = bed; c.spots = k ? [] : first.map(s => { const at = c.pre; c.pre += Sounds.lead(s); return { id: s.id, at }; }); return c; });
  });
  t.chunks.forEach((c, i) => { const n = t.chunks[i + 1]; c.gap = !n ? .8 : n.li === c.li ? .28 : n.li === c.li + 1 && st.lines[n.li].who === st.lines[c.li].who ? .4 : st.lines.slice(c.li, n.li).some(l => l.scene !== undefined) ? 1.6 : .55; });
}
const secs = c => (c.pcm ? c.pcm.length / RATE : c.text.length / (18.5 * c.speed)) + c.gap + (c.pre || 0);
const length = t => t.chunks.reduce((s, c) => s + secs(c), 0);
const ready = c => !!c?.pcm && c.spots.every(s => Sounds.settled(s.id)) && (!c.bed || Sounds.settled(c.bed.id)); // its voice and its sounds are here
const whole = t => !t.writing && t.chunks.length > 0 && t.chunks.every(ready);
// Piece i with its sound effects mixed in, ready to play. A sound may run on under the pieces after its own, so this looks back
// at what started earlier. Pieces made one at a time join up exactly, and end to end they are the finished track.
const size = c => (c.pre * RATE | 0) + c.pcm.length + (c.gap * RATE | 0);
function mixed(t, i) {
  const c = t.chunks[i], spots = [], beds = [], n = size(c), fade = Sounds.FADE * RATE | 0;
  for (let j = i, off = 0; j >= 0 && off < 6 * RATE; off += j > 0 && t.chunks[j - 1].pcm ? size(t.chunks[j - 1]) : 1e9, j--) for (const s of t.chunks[j].spots) spots.push({ data: Sounds.data(s.id), at: (s.at * RATE | 0) - off });
  const since = (bed, j) => { let off = 0; while (j > 0 && t.chunks[j - 1].bed === bed) off += t.chunks[--j].pcm ? size(t.chunks[j]) : 0; return off; };
  if (c.bed) beds.push({ data: Sounds.data(c.bed.id), at: -since(c.bed, i), end: i === t.chunks.length - 1 && !t.writing ? n : Infinity, out: fade });
  const was = t.chunks[i - 1]?.bed; if (was && was !== c.bed) { const end = Math.min(n, fade); beds.push({ data: Sounds.data(was.id), at: -since(was, i - 1) - (t.chunks[i - 1].pcm ? size(t.chunks[i - 1]) : 0), end, out: end }); }
  return Sounds.mix({ pre: c.pre * RATE | 0, voice: c.pcm, gap: c.gap * RATE | 0, spots, beds });
}
const track = t => t.mix ||= t.chunks.map((c, i) => mixed(t, i));
function finished(t) { if (whole(t) && t.story.id !== "example" && t.story.secs !== Math.round(length(t))) { t.story.secs = Math.round(length(t)); const s = shelf.find(s => s.id === t.story.id); if (s) saveStory(t.story); local.set("done", { ...local.get("done", {}), [t.story.id]: 1 }); drawShelf(); } }
async function tapeOf(st) {
  if (tapes.has(st.id)) return tapes.get(st.id);
  await Sounds.load(); if (tapes.has(st.id)) return tapes.get(st.id);
  castVoices(st, prefs.off); const t = { story: st, chunks: [], writing: false, queued: false }; tapes.set(st.id, t); chunk(t); t.loading = true;
  if (st.id === "example") await loadExample(t);
  await Promise.all(t.chunks.map(async c => { c.pcm ||= pcms.get(c.key) || (await disk("audio", "readonly", s => s.get(c.key)))?.pcm; if (c.pcm) pcms.set(c.key, c.pcm); }));
  if (st.id !== "example" && t.chunks.some(c => !c.pcm) && [st.narrator, ...st.cast].some(c => !VOICES[c.voice])) { modernise(st); chunk(t); saveStory(st); } // part of an old story's audio is gone: voice it all anew
  t.loading = false; return t;
}
const modernise = st => { for (const c of [st.narrator, ...st.cast]) { c.voice = modernVoice(c); delete c.pitch; } };
async function loadExample(t) { // voiced ahead of time, so it plays at once; tools/example.mjs makes these files
  try {
    const [idx, mp3] = await Promise.all([fetch("example/index.json").then(r => r.json()), fetch("example/example.mp3").then(r => r.arrayBuffer())]);
    if (idx.length !== t.chunks.length) return;
    const buf = (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(mp3)).getChannelData(0);
    idx.forEach(([at, n], k) => { const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.max(-1, Math.min(1, buf[at + i] || 0)) * 32767; t.chunks[k].pcm = a; });
  } catch { }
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
function lead() { // seconds to wait so that playback never has to stop: plays the rest of the story out in advance
  const t = P.tape, rest = t.chunks.slice(P.i); if (!t.writing && rest.every(c => c.pcm)) return 0; if (!engine.perSec) return null;
  const crew = engine.workers.length || 1, each = engine.perSec / crew / 1.05, free = Array(crew).fill(0), due = new Map(), time = performance.now(); let at = 0, wait = 0;
  engine.workers.forEach((w, i) => { if (w.job) due.set(w.job.key, free[i] = Math.max(.1, secs(w.job) / each - (time - w.since) / 1000)); });
  const next = (len, from = 0) => { const i = free.indexOf(Math.min(...free)); return free[i] = Math.max(free[i], from) + len / each; };
  for (const c of rest) { const len = secs(c); if (!c.pcm) wait = Math.max(wait, (due.get(c.key) ?? next(len)) - at); at += len; }
  if (t.writing) { // what is still to be written, in pieces of six seconds or some 85 letters, at the speed the text has come so far
    const cps = t.began && time - t.began > 300 ? t.letters / (time - t.began) * 1000 : 400, lag = t.story.cast.length ? 0 : 300;
    for (let left = Math.max(0, t.target - t.words) / 2.6, k = 1; left > 0; left -= 6, k++) { wait = Math.max(wait, next(Math.min(6, left), (lag + k * 85) / cps) - at); at += Math.min(6, left); }
  }
  return wait < .05 ? 0 : wait;
}
const mayPlay = () => ready(P.tape?.chunks[P.i]) && (P.force || lead() === 0);
function sound() {
  const t = P.tape, c = t.chunks[P.i]; if (!ready(c)) return; P.sounding = true;
  if (whole(t)) { const at = before(t, P.i) + P.at; P.track = true; load(track(t), at); }
  else { P.track = false; load([mixed(t, P.i)], P.at); }
  P.at = 0; audio.play().catch(e => { if (e.name === "NotAllowedError") { hold(); paint(); } }); session(); paint();
}
function hold() { if (P.sounding) { const s = now(); P.sounding = false; place(s); } P.on = false; audio.pause(); }
function go() {
  if (!P.tape) return; if (!cloudKey() && P.tape.chunks.some(c => !c.pcm)) return askLink(go, "This story still has to be voiced."); P.on = true; P.force = false; P.tape.queued = true;
  if (P.tape.chunks.some(c => !c.pcm) || P.tape.writing) { startEngine(); pump(); }
  if (mayPlay()) sound(); else { load([quiet(.1)]); audio.play().catch(() => { }); } // phones allow sound only from a tap
  paint();
}
const press = () => { P.on ? hold() : go(); paint(); };
function skip(sec) { if (!P.tape?.chunks.length) return; if (P.track && P.sounding && audio.duration) { audio.currentTime = Math.max(0, Math.min(audio.duration - .2, sec)); return paint(); } const on = P.on; hold(); place(sec); if (on) { P.on = true; P.force = true; pump(); if (mayPlay()) sound(); } paint(); }
audio.onended = () => {
  if (!P.sounding) return; P.sounding = false;
  if (!P.track && ++P.i < P.tape.chunks.length || P.tape.writing) { P.at = 0; if (ready(P.tape.chunks[P.i])) sound(); else { P.force = false; pump(); paint(); } return; }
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
setInterval(() => { if (P.tape && P.on && !P.sounding) arrived(); }, 200); // the wait also runs down by itself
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
- The opening line is one short sentence that drops the listener into the action, so restless passengers are hooked. The story goes on from there without repeating it.
- Easy to follow over road noise: distinct names that sound nothing alike, few characters at once, and make clear who is speaking to whom.
- Warm and safe: no cruelty, gore, death on stage, romance, brands or characters from existing books and films. Tension always resolves. If the idea holds something unsuitable, keep its spirit and write a gentle version.
- The title and names are fresh. Avoid Luna, Lily, Mabel, Max, Oliver, Milo, Pip and Finn unless the idea uses them.

Written for the ear:
- Natural spoken sentences. No emoji, asterisks, stage directions, brackets, ALL CAPS or sound effects spelled with strings of letters inside the spoken words. Write numbers as words.
- Never ask the listener to look at, draw or hold something.
- Do not tag dialogue with "said X", since each voice is different. Let the narrator describe actions and scene instead.

Directing the voices. You are also the director: these voices can act, and they do what the word in brackets at the start of each line tells them.
- Give every line one feeling from this list: ${FEELINGS.join(", ")}.
- Choose what this character feels at this very moment, from what has just happened to them and what they want, not from the mood of the whole story. Two characters in the same moment often feel different things.
- Make the words carry the same feeling, because the voices also take their cue from them. Excited: quick, tumbling, exclamation marks. Scared or worried: short, broken off, "I... I think it moved." Sad or sleepy: slow and plain, long soft vowels. Grumpy: clipped. Curious: questions.
- When a feeling turns partway through a speech, end the line there and start a new line for the same character with the new feeling.
- Let feelings build and change. A character goes, say, from curious to worried to scared to relieved. Keep shouting, angry and scared for the moments that earn them, and never use the same feeling for more than two lines in a row by the same character.
- The Narrator acts too, always on the listener's side: mysterious or whispering when something creeps closer, excited in a chase, playful at the silly parts, gentle when someone is sad. Use warm for the plain telling in between, for fewer than half of the Narrator's lines.
- whispering is for secrets and hiding, shouting for calling across a distance or over a noise.
- Give each character a usual way of feeling that fits who they are, and one moment that surprises us by breaking it.`;
const FORMAT = `Reply with only the script, starting at once, one item per line, in exactly this order and format, leaving no part out:
TITLE: a short title
Narrator (feeling): the opening line, a single sentence of five to ten words
CAST: Name | kind | who they are in a few words
(two to four CAST lines. kind is one of: ${Object.keys(KINDS).join(", ")}. "tiny" is a squeaky small creature and "big" a deep-voiced large one. Use a different kind for each.)
LEARN: what the child will learn, in under twelve words
SCENE: scene title
Narrator (feeling): words the narrator speaks
Name (feeling): words that character speaks
(scenes and lines continue to the end. Names match the CAST lines exactly, and the bracket after the name holds one feeling from the list and nothing else. Each line is one to four sentences. Only the Narrator and the cast speak.)
Narrator (feeling): the last line of all, always the Narrator, asking the passengers one open question about the story to chat about on the way`;
const effects = scenes => { const { spots, beds } = Sounds.names(); return !spots.length ? "" : `

Sound effects are mixed in under the voices. Add them as lines of their own:
SOUND: name of a sound (heard by itself for a moment, then under the next line. Put it right before the line that follows from it.)
BACKGROUND: name of a sound (plays quietly under the whole scene. At most one, right after the SCENE line, and only in about half the scenes.)
Use ${scenes + 2} to ${scenes * 2 + 1} SOUND lines in the story, at moments where something really makes that sound and hearing it adds surprise, humour or atmosphere. Never two in a row, and never before the opening line. The story must also make sense without them, so nobody mentions "a sound effect".
Copy the names exactly from these lists, and leave a sound out when none fits.
For SOUND: ${spots.join(", ")}.
For BACKGROUND: ${beds.join(", ")}.`; };
const AGE = {
  "3-4": "Ages 3 to 4: very short sentences, everyday words, a simple chain of events, lots of repetition, three characters at most.",
  "5-6": "Ages 5 to 6: short, clear sentences, one or two new words explained by the action, a clear cause and effect.",
  "7-8": "Ages 7 to 8: richer sentences and vocabulary, a small mystery or plan, characters who disagree and work it out.",
  "9-10": "Ages 9 to 10: layered plot, wit, characters with mixed feelings, and an idea explored with real depth. Never babyish.",
};
function brief(o) {
  const words = Math.round(o.mins * { "3-4": 148, "5-6": 158, "7-8": 170, "9-10": 180 }[o.age] / 50) * 50, scenes = o.mins < 6 ? 4 : o.mins < 9 ? 5 : 7;
  return { words, text: `${RULES}\n\nThis story:\n- Listener: ${AGE[o.age]}\n- Learning goal: ${THEMES[o.theme]?.[1] || THEMES.auto[1]}\n- Mood: ${(MOODS[o.mood] || MOODS.adventure)[1]}\n- Length: about ${words} spoken words in ${scenes} scenes, about ${Math.round(words / scenes)} words each. This matters: it has to last ${o.mins} minutes aloud. That takes at least ${Math.round(words / scenes / 17)} lines in every scene, the last ones too. Do not stop short.\n- Idea from the family: ${o.idea ? JSON.stringify(o.idea) : "none. Surprise them with something original, specific and a little odd." + (shelf.length ? " Make it unlike these they already have: " + shelf.slice(0, 8).map(s => s.title).join("; ") + "." : "")}\n\n${FORMAT}${picked("fx") === "on" ? effects(scenes) : ""}` };
}
function parse(raw, base, done) {
  const st = { ...base, title: "", learn: "", cast: [], lines: [] }, rows = raw.split("\n"), last = done ? -1 : rows.length - 1; // the last row is still being written
  rows.forEach((r, i) => {
    r = r.replace(/^[\s>*#-]+/, "").replace(/\*\*/g, "").trim(); const m = r.match(/^([^:|()]{1,40})(?:\(([^:|()]{0,40})\)\s*)?:\s*(.*)$/), k = m?.[1].trim(), v = m?.[3].trim(), feel = m?.[2] && { feel: feelingOf(m[2]) };
    const c = m && st.cast.find(c => c.name.toLowerCase() === k.toLowerCase()), who = c ? c.name : /^narrator$/i.test(k) ? "Narrator" : "";
    if (i === last) { if (who && v) st.lines.push({ who, ...feel, text: v, open: true }); return; }
    if (!m) { const l = st.lines.findLast(l => l.text); if (r && l && !/^```/.test(r)) st.lines.push({ who: l.who, ...(l.feel && { feel: l.feel }), text: r }); return; }
    const f = v.split("|").map(s => s.trim()); if (!v) return;
    if (k === "TITLE") st.title = v; else if (k === "LEARN") st.learn = v;
    else if (k === "CAST") { if (f[0] && st.cast.length < 6) st.cast.push({ name: f[0], kind: (f[1] || "").toLowerCase(), about: f[2] || "" }); }
    else if (/^(SOUND|BACKGROUND)$/.test(k)) st.lines.push({ sound: f[0].replace(/[.!]+$/, ""), ...(k === "BACKGROUND" && { bed: true }) });
    else if (k === "SCENE") st.lines.push({ scene: f[0] });
    else st.lines.push({ who: who || "Narrator", ...feel, text: who ? v : r });
  });
  return st;
}
const say = t => { $("err").textContent = t; $("err").hidden = !t; };
async function write(prompt, base, words) {
  say(""); startEngine(); awake(true);
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); base = { ...base, id, at: Date.now() };
  const t = { story: { ...base, title: "", learn: "", cast: [], lines: [] }, chunks: [], writing: true, queued: true, words: 0, letters: 0, target: words }; tapes.set(id, t);
  if (!P.on) { hold(); Object.assign(P, { tape: t, i: 0, at: 0, track: false }); go(); } // otherwise it is made in the background
  drawShelf(); paint();
  const drop = why => { tapes.delete(id); if (P.tape === t) { hold(); P.tape = null; } if (base.idea && !$("idea").value) { $("idea").value = base.idea; local.set("draft", base.idea); } say(why); drawShelf(); paint(); };
  const take = (raw, done) => {
    if (!tapes.has(id)) return; const st = parse(raw, base, done), old = t.story;
    st.narrator = old.narrator || base.narrator || { voice: narrator() }; // a voice, once given, stays: some of its lines are already spoken
    for (const c of st.cast) { const was = old.cast.find(o => o.name === c.name) || { voice: base.voices?.[c.name] }; if (was.voice) c.voice = was.voice; }
    castVoices(st, prefs.off);
    t.story = st; t.letters = raw.length; t.words = st.lines.reduce((n, l) => n + (l.text ? l.text.split(/\s+/).length : 0), 0);
    chunk(t); pump(); arrived(); if (st.title !== old.title) drawShelf(); paint();
  };
  let raw = "", res, fail;
  try { res = await StoryWriter.write({ prompt, signal: (t.stop = new AbortController()).signal, onText({ text }) { t.began ||= performance.now(); if (/^\W*TITLE:/m.test(text)) take(raw = text, false); } }); raw = res.text; }
  catch (e) { fail = e; raw = e.text || raw; }
  if (!tapes.has(id)) return;
  t.writing = false; if (/TITLE:/.test(raw)) take(raw, true); delete t.story.voices;
  if (t.story.lines.filter(l => l.text).length < 6 || fail?.code === "refused") { drop(fail?.message || "The story didn't come through. Try again."); if (/^(no|bad)_key$/.test(fail?.code)) askKey(() => { clearIdea(); write(prompt, base, words); }); return; }
  if (fail || res.truncated) say("“" + t.story.title + "” was cut off before the end. You can still play what's there.");
  saveStory(t.story); drawShelf(); pump(); arrived();
}
const clearIdea = () => { $("idea").value = ""; local.set("draft", ""); };
let pending = null; // what to carry on with once there is a key
function askKey(then) {
  pending = then; StoryWriter.openSettings();
  document.querySelector("dialog[open]")?.addEventListener("close", () => setTimeout(() => { pending = null; }), { once: true });
}
addEventListener("storywriter:change", () => { if (StoryWriter.ready()) { startEngine(); const then = pending; pending = null; if (then) { say(""); then(); } } paint(); });
$("settings").onclick = () => StoryWriter.openSettings();
$("form").onsubmit = e => {
  e.preventDefault(); if (!cloudKey()) return askLink(() => $("form").requestSubmit(), "Your story needs voices first."); if (!StoryWriter.ready()) { startEngine(); return askKey(() => $("form").requestSubmit()); }
  const o = { idea: $("idea").value.trim(), age: picked("age"), theme: picked("theme"), mood: picked("mood"), mins: +picked("mins") }, b = brief(o);
  clearIdea(); write(b.text, { idea: o.idea, age: o.age, mood: o.mood, theme: o.theme, minutes: o.mins }, b.words);
};
$("more").onclick = () => {
  const st = P.tape?.story; if (!st) return; if (!cloudKey()) return askLink(() => $("more").click(), "The next episode needs voices first."); if (!StoryWriter.ready()) return askKey(() => $("more").click()); const o = { idea: "", age: st.age || "5-6", theme: "auto", mood: st.mood || "adventure", mins: st.minutes || 5 }, b = brief(o);
  const script = st.lines.filter(l => l.text).map(l => `${l.who}${l.feel ? ` (${l.feel})` : ""}: ${l.text}`).join("\n");
  write(`${b.text}\n\nThis is the next episode of a series. Ignore "Idea from the family" above. Bring back the main characters with exactly the same names, kinds and personalities, start a fresh adventure that makes sense on its own, and give it a different learning goal. The last episode was "${st.title}":\n\n${script}`, { idea: "", age: o.age, mood: o.mood, theme: "auto", minutes: o.mins, narrator: { voice: modernVoice(st.narrator) }, voices: Object.fromEntries(st.cast.map(c => [c.name, modernVoice(c)])) }, b.words);
};

/* ---------- drawing ---------- */
const PLAY = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5v17L21 12Z"/></svg>`, PAUSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h5v16H5zM14 4h5v16h-5z"/></svg>`;
const clock = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const about = s => s < 50 ? "about " + Math.max(5, Math.ceil(s / 10) * 10) + " seconds" : "about " + Math.ceil(s / 60) + (s > 60 ? " minutes" : " minute");
const loadingText = () => "Waking up the voices";
let painting; function paint() { painting ||= requestAnimationFrame(() => { painting = 0; draw(); }); }
let seeking = false;
function draw() {
  $("key").hidden = StoryWriter.ready();
  const off = !cloudKey() || engine.state === "failed"; $("slow").hidden = $("fast").hidden = !off;
  $("slow").firstChild.data = !cloudKey() ? "Stories are voiced by your own voice server. Connect it with its private link to make one. The example plays without it. " : engine.error; $("how").hidden = !!cloudKey();
  $("fast").textContent = refused || !cloudKey() ? "Connect the voices" : "Try again";
  $("size").textContent = engine.cloud === "on" ? "The voices are ready." : engine.cloud === "waking" ? loadingText() : "";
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
  if (st.dataset.m !== msg + act) { st.dataset.m = msg + act; st.textContent = msg; if (act) st.append(el("button", { className: "txt", textContent: act, onclick() { if (act === "Start now") { P.force = true; sound(); } else { $("fast").click(); } } })); }
  $("save").hidden = !full; $("more").disabled = $("fxs").disabled = $("cast").disabled = t.writing;
}
function stateOf(id) {
  const t = tapes.get(id), s = t?.story || shelf.find(s => s.id === id) || example;
  if (t?.writing) return t.words ? `Writing, ${Math.min(99, Math.round(t.words / t.target * 100))}%` : "Writing";
  if (t && (whole(t) || t.queued)) { const n = t.chunks.filter(c => c.pcm).length; return whole(t) ? `Ready, ${clock(length(t))}` : engine.state === "loading" ? "Waiting for the voices" : `Voicing, ${Math.round(n / t.chunks.length * 100)}%`; }
  return s.id === "example" ? "Example, ready to play" : local.get("done", {})[id] ? `Ready, ${clock(s.secs || 0)}` : "Tap to voice and play";
}

/* ---------- shelf: stories stay on this device ---------- */
let example = { id: "example", title: "", cast: [], lines: [] }, shelf = local.get("shelf", []); const notes = new Map();
const putLocal = () => local.set("shelf", shelf);
function saveStory(st) { if (st.id === "example") return; st = plain(st); shelf = [st, ...shelf.filter(x => x.id !== st.id)].sort((a, b) => b.at - a.at); putLocal(); }
function drawShelf() {
  notes.clear(); const making = [...tapes.values()].filter(t => t.writing).map(t => t.story).reverse();
  const row = st => {
    const n = el("span", { className: "soft", textContent: "" }); notes.set(st.id, n);
    const li = el("li", { className: P.tape?.story.id === st.id ? "on" : "" }, el("button", { className: "open", type: "button", onclick: () => play(st.id) }, el("b", { textContent: st.title || "New story" }), n));
    if (st.id !== "example") {
      const x = el("button", { className: "x", type: "button", textContent: "Remove" }); x.setAttribute("aria-label", "Remove " + st.title);
      x.onclick = () => { if (!x.dataset.sure) { x.dataset.sure = 1; x.textContent = "Really?"; setTimeout(() => { delete x.dataset.sure; x.textContent = "Remove"; }, 4000); return; } const t = tapes.get(st.id); t?.stop?.abort(); tapes.delete(st.id); if (t && P.tape === t) { hold(); P.tape = null; } shelf = shelf.filter(s => s.id !== st.id); putLocal(); drawShelf(); paint(); };
      li.append(x);
    }
    return li;
  };
  $("shelf").replaceChildren(...making.map(row), ...shelf.filter(s => !making.some(m => m.id === s.id)).map(row), ...(example.title ? [row(example)] : [])); paint();
}

/* ---------- choosing the sounds of a story ---------- */
let tryout; const hear = id => { tryout?.pause(); tryout = new Audio(`sounds/${id}.mp3`); tryout.play().catch(() => { }); };
$("fxs").onclick = async () => {
  const t = P.tape; if (!t || t.writing) return; hold(); paint(); await Sounds.load(); $("pick").showModal(); script(t); $("pick").scrollTop = 0; };
$("pick").addEventListener("close", () => tryout?.pause()); $("pickdone").onclick = () => $("pick").close();
function edit(t, change, focus) { change(t.story.lines); chunk(t); P.at = 0; if (t.story.id !== "example" && shelf.some(s => s.id === t.story.id)) saveStory(t.story); finished(t); paint(); script(t, focus); }
const btn = (text, onclick, label) => { const b = el("button", { type: "button", textContent: text, onclick }); if (label) b.setAttribute("aria-label", label); return b; };
function script(t, focus) { // the story line by line, with its sounds
  $("picktitle").textContent = "Sounds in this story"; $("pickdone").textContent = "Done";
  $("picklist").replaceChildren(...t.story.lines.map((l, i) => {
    if (l.scene !== undefined) return el("li", { className: "scene" }, l.scene);
    if (l.sound === undefined) return el("li", {}, el("p", {}, el("b", { textContent: l.who + " " }), l.text.length > 90 ? l.text.slice(0, 88).trim() + "…" : l.text), btn("Add sound", () => search(t, i), "Add a sound before this line"));
    const s = Sounds.get(l.id), name = s?.name || l.sound;
    return el("li", { className: "cue" }, el("p", {}, el("b", { textContent: name }), s ? l.bed ? " in the background of this scene" : "" : " isn't in the library"), ...(s ? [btn("Play", () => hear(s.id), "Play " + name)] : []), btn("Change", () => search(t, i, true), "Change " + name), btn("Remove", () => edit(t, ls => ls.splice(i, 1), i), "Remove " + name));
  }));
  if (focus !== undefined) $("picklist").children[Math.min(focus, t.story.lines.length - 1)]?.querySelector("button")?.focus();
}
function search(t, i, swap) {
  const top = $("pick").scrollTop, back = () => { script(t, i); $("pick").scrollTop = top; }, old = swap && t.story.lines[i];
  const box = el("input", { type: "search", placeholder: "owl, splash, creaky door", value: old?.sound || "" }), list = el("ul"), said = el("p", { className: "soft" }); box.setAttribute("aria-label", "Search the sounds"); said.setAttribute("role", "status");
  const show = () => {
    const q = box.value.trim(), seen = {}, all = Sounds.names(), found = q ? Sounds.find(q) : [...all.spots, ...all.beds].map(n => Sounds.find(n).find(s => s.name === n)).filter(Boolean);
    said.textContent = !q ? "Everything in the library" : found.length ? "" : "Nothing like that in the library. Try another word.";
    list.replaceChildren(...found.map(s => { const n = seen[s.name] = (seen[s.name] || 0) + 1, name = n > 1 ? `${s.name} ${n}` : s.name;
      return el("li", { className: "cue" }, el("p", {}, el("b", { textContent: name }), s.bed ? " background" : ` ${s.secs < 1 ? "under a second" : Math.round(s.secs) + (s.secs < 1.5 ? " second" : " seconds")}`), btn("Play", () => hear(s.id), "Play " + name), btn("Use", () => { tryout?.pause(); edit(t, ls => ls.splice(i, swap ? 1 : 0, { sound: s.name, id: s.id, ...(s.bed && { bed: true }) }), i); $("pick").scrollTop = top; }, "Use " + name)); }));
  };
  box.oninput = show; $("picktitle").textContent = "Find a sound";
  $("picklist").replaceChildren(el("li", { className: "find" }, box, btn("Back", back)), el("li", { className: "found" }, said, list)); $("pick").scrollTop = 0; show(); box.focus(); box.select();
}

/* ---------- choosing the voices ---------- */
const hearVoice = (v, i) => { if (P.on) press(); tryout?.pause(); tryout = new Audio(`voices/${v}-${i}.mp3`); tryout.play().catch(() => { }); };
const sorted = first => [first, ...Object.keys(KINDS).filter(k => k !== first)].filter(k => KINDS[k]);
// Every voice, kind by kind: the lines it speaks, written as in a script, a button for each, and whatever actions gives.
function voiceList(kinds, actions) {
  return kinds.flatMap(k => [el("li", { className: "scene" }, KINDS[k].title), el("li", { className: "lines" }, ...KINDS[k].say.map(([feel, text]) => el("p", { className: "soft" }, el("b", { textContent: `(${feel}) ` }), text))),
    ...ORDER.filter(v => VOICES[v].kind === k).map(v => el("li", { className: "voice" }, el("p", {}, el("b", { textContent: VOICES[v].name }), " " + VOICES[v].about), el("div", { className: "row" }, ...KINDS[k].say.map(([feel], i) => btn(feel, () => hearVoice(v, i), `Hear ${VOICES[v].name}, ${feel}`))), el("div", { className: "row" }, ...actions(v))))]);
}
$("vox").onclick = () => { // for the stories to come
  $("picktitle").textContent = "Voices"; $("pickdone").textContent = "Done";
  const off = new Set(prefs.off), keep = () => { prefs.off = [...off]; local.set("prefs", prefs); voicesNote(); }, tells = [];
  const actions = v => {
    const tell = btn("", () => { prefs.narrator = v; keep(); tells.forEach(f => f()); }), box = el("input", { type: "checkbox", checked: !off.has(v), onchange() { box.checked ? off.delete(v) : off.add(v); keep(); } });
    const f = () => { const on = narrator() === v; tell.textContent = on ? "Tells the stories" : "Make storyteller"; tell.setAttribute("aria-pressed", on); }; f(); tells.push(f);
    return [tell, el("label", { className: "may" }, box, "Can play characters")];
  };
  $("picklist").replaceChildren(el("li", { className: "find" }, el("p", {}, "Tap a feeling to hear a voice say that line. Pick one storyteller, and untick any voice you don't want in new stories.")), ...voiceList(Object.keys(KINDS), actions)); $("pick").showModal(); $("pick").scrollTop = 0;
};
$("cast").onclick = () => { const t = P.tape; if (!t || t.writing) return; hold(); paint(); $("pick").showModal(); players(t); $("pick").scrollTop = 0; };
function players(t, focus) { // who plays whom in this story
  $("picktitle").textContent = "Voices in this story"; $("pickdone").textContent = "Done"; const st = t.story;
  $("picklist").replaceChildren(...[[st.narrator, "Narrator", "woman"], ...st.cast.map(c => [c, c.name, kindOf(c.kind)])].map(([c, name, kind]) => el("li", { className: "cue" }, el("p", {}, el("b", { textContent: name }), ` played by ${VOICES[c.voice]?.name || "a voice from before"}`),
    btn("Change", () => {
      $("picktitle").textContent = "A voice for " + name; const back = () => { players(t, name); $("pick").scrollTop = 0; };
      $("picklist").replaceChildren(el("li", { className: "find" }, el("p", {}, "The lines are voiced again when you play the story."), btn("Back", back)), ...voiceList(sorted(kind), v => [btn(c.voice === v ? "Chosen" : "Use", () => { tryout?.pause(); recast(t, c, v); back(); }, `Use ${VOICES[v].name} for ${name}`)])); $("pick").scrollTop = 0;
    }, "Change the voice of " + name))));
  if (focus) $("picklist").querySelector(`[aria-label="Change the voice of ${CSS.escape(focus)}"]`)?.focus();
}
function recast(t, c, v) {
  const at = P.tape === t ? now() / length(t) : 0; if (!VOICES[c.voice]) modernise(t.story); c.voice = v; delete c.pitch; chunk(t); t.queued = false; if (P.tape === t) place(at * length(t));
  if (t.story.id !== "example") { const done = local.get("done", {}); delete done[t.story.id]; local.set("done", done); saveStory(t.story); } finished(t); drawShelf();
}

/* ---------- saying the idea instead of typing it ---------- */
// The browser's own speech recognition where there is one, as the words then appear while they are spoken. Elsewhere (Firefox)
// it records, and the voice server writes it down.
let Listener = /Firefox/.test(navigator.userAgent) ? null : window.SpeechRecognition || window.webkitSpeechRecognition;
async function record(b, show, done) { // resolves to a function that stops it
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new AudioContext(), meter = ctx.createAnalyser(), level = new Float32Array(meter.fftSize), r = new MediaRecorder(stream), parts = []; ctx.createMediaStreamSource(stream).connect(meter);
  let floor = 1, spoke = 0, last = performance.now(); const began = last; let cancelled = false;
  const timer = setInterval(() => { // ends by itself after a pause
    meter.getFloatTimeDomainData(level); const v = Math.sqrt(level.reduce((s, x) => s + x * x, 0) / level.length), t = performance.now(); floor = Math.min(floor * 1.01, Math.max(v, .002));
    if (v > Math.max(.01, floor * 3)) { spoke += 100; last = t; } if (spoke > 300 && t - last > 2000 || !spoke && t - began > 9000 || t - began > 30000) end();
  }, 100);
  const end = drop => { cancelled ||= drop === true; if (r.state !== "inactive") r.stop(); };
  r.ondataavailable = e => parts.push(e.data);
  r.onstop = async () => {
    clearInterval(timer); stream.getTracks().forEach(t => t.stop()); ctx.close(); if (cancelled) return;
    let words = "", why = "Nothing was heard. Tap the button and say your idea."; b.disabled = true; $("miclabel").textContent = "Writing it down";
    try {
      const x = (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await new Blob(parts, { type: r.mimeType }).arrayBuffer())).getChannelData(0).subarray(0, 16000 * 31), [host, code] = cloudKey().split(":");
      const body = new Uint8Array(33 + x.length * 2), v = new DataView(body.buffer); body.set(new TextEncoder().encode("A" + code)); for (let i = 0; i < x.length; i++) v.setInt16(33 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
      for (const until = Date.now() + 40000; ;) try { // it may still be waking up
        const a = await fetch(`https://${host}.modal.direct/`, { method: "POST", body, signal: AbortSignal.timeout(20000) }); if (!a.ok) throw Object.assign(new Error(), { status: a.status }); words = (await a.text()).trim(); heardCloud = Date.now(); break;
      } catch (e) { if (e.status && e.status !== 503 || Date.now() > until) throw e; await wait(500); }
    } catch (e) { console.warn(e.message); why = e.status === 401 ? "The voice server refused this link. Connect it again to speak your idea." : "Couldn't write that down. Try again."; }
    b.disabled = false; done(words, why);
  };
  r.start(); show(true); return end;
}
{
  const b = $("mic"), text = $("idea"), HINT = "Say your idea"; let rec, stop, before = "", taping, starting; b.hidden = false;
  const add = heard => { heard = heard.charAt(0).toUpperCase() + heard.slice(1); text.value = [before, heard].filter(Boolean).join(before && !/[.!?]$/.test(before) ? ". " : " ").slice(0, 1500); };
  const tape = async () => {
    if (taping) return taping(); if (starting) return; if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return say("This browser can't record.");
    if (!cloudKey()) return askLink(tape, "In this browser, speaking your idea needs the voice server.");
    if (P.on) press(); say(""); soon(); before = text.value.trim(); starting = true;
    try { taping = await record(b, show, (words, why) => { taping = null; show(false); if (words) { add(words); local.set("draft", text.value); $("write").focus(); } else say(why); }); }
    catch (e) { say(e.name === "NotAllowedError" ? WHY["not-allowed"] : e.name === "NotFoundError" ? WHY["audio-capture"] : "The microphone didn't start. Try again."); }
    starting = false;
  };
  const show = on => { b.setAttribute("aria-pressed", on); $("miclabel").textContent = on ? "Listening. Tap to finish" : HINT; };
  const WHY = { "not-allowed": "The microphone is blocked. Allow it for this site in the browser's settings.", "service-not-allowed": "This browser doesn't allow speech input here.", "audio-capture": "No microphone was found.", network: "Speech input needs an internet connection." };
  b.onclick = () => {
    if (rec) return rec.stop(); if (!Listener) return tape(); if (P.on) press(); say(""); soon(); // the story would talk over them, and both ends can wake up meanwhile
    const r = rec = new Listener(); Object.assign(r, { lang: /^en/i.test(navigator.language) ? navigator.language : "en-US", interimResults: true, continuous: true });
    before = text.value.trim(); let heard = "";
    const rest = ms => { clearTimeout(stop); stop = setTimeout(() => r.stop(), ms); }; // ends by itself after a pause
    r.onresult = e => { heard = [...e.results].map(x => x[0].transcript.trim()).join(" ").trim(); add(heard); rest(2500); };
    r.onerror = e => { if (/^(network|service-not-allowed|language-not-supported)$/.test(e.error)) { Listener = null; say("Tap the button once more, and say your idea."); return; } if (WHY[e.error]) say(WHY[e.error]); else if (e.error === "no-speech") say("Nothing was heard. Tap the button and say your idea."); };
    r.onend = () => { clearTimeout(stop); if (rec !== r) return; rec = null; show(false); local.set("draft", text.value); if (heard) $("write").focus(); };
    try { r.start(); show(true); rest(9000); } catch { rec = null; show(false); say("Speech input didn't start. Try again."); }
  };
  $("form").addEventListener("submit", () => { if (taping) { taping(true); taping = null; show(false); } const r = rec; if (r) { rec = null; clearTimeout(stop); r.onresult = null; r.abort(); show(false); } });
  show(false);
}

/* ---------- save as MP3 ---------- */
$("save").onclick = async () => {
  const b = $("save"), t = P.tape; b.disabled = true;
  try {
    if (!window.lamejs) await new Promise((r, j) => document.head.append(el("script", { src: "lib/lame.js", onload: r, onerror: j })));
    const enc = new lamejs.Mp3Encoder(1, RATE, 64), out = []; let n = 0;
    for (const a of track(t)) { for (let i = 0; i < a.length; i += 1152) { const x = enc.encodeBuffer(a.subarray(i, i + 1152)); if (x.length) out.push(x); } b.textContent = `Preparing ${Math.round(++n / t.chunks.length * 100)}%`; await wait(0); }
    out.push(enc.flush());
    const href = URL.createObjectURL(new Blob(out, { type: "audio/mpeg" })); setTimeout(() => URL.revokeObjectURL(href), 60000);
    el("a", { href, download: (t.story.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Story") + ".mp3" }).click(); b.textContent = "Save as MP3";
  } catch { b.textContent = "Couldn't save. Try again"; }
  b.disabled = false;
};

/* ---------- controls ---------- */
$("play").onclick = press; $("back").onclick = () => skip(now() - 15); $("fwd").onclick = () => skip(now() + 15);
$("seek").oninput = () => { seeking = true; }; $("seek").onchange = e => { seeking = false; if (P.tape) skip(e.target.value / 1000 * length(P.tape)); };
addEventListener("keydown", e => { if (e.code === "Space" && P.tape && !/INPUT|TEXTAREA|BUTTON|SUMMARY/.test(e.target.tagName)) { e.preventDefault(); press(); } });

/* ---------- start ---------- */
drawShelf(); fetch("example.json").then(r => r.json()).then(d => { example = d; drawShelf(); }).catch(() => { });
readLink(); startEngine(); // have the voices awake before they are needed
if (navigator.serviceWorker) {
  navigator.serviceWorker.register("sw.js").catch(() => { });
  // A tab left open for a while looks for a newer version when it is shown again, and opens it unless something is going on.
  let looked = Date.now(); document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - looked > 600000) { looked = Date.now(); navigator.serviceWorker.controller?.postMessage("look"); } });
  navigator.serviceWorker.onmessage = ({ data }) => { if (data === "updated" && Date.now() - looked < 20000 && idle() && !$("idea").value) location.reload(); };
}
window.storyTheatre = { P, engine, tapes, play, startEngine, track, mixed }; // for the scripts in tools/
}
