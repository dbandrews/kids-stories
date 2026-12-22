// Runs in the page during a measurement. Loaded before the app, so that it sees every message to the voice workers.
{
const B = window.BENCH, voiced = [], starts = [], gaps = [], audio = document.getElementById("audio");
let t0 = 0, asked = 0, first = 0, ended = 0, heard = 0;
if (!B.prep) localStorage.setItem("st.have", '"mix-1"');
if (B.cpu) localStorage.setItem("st.noGpu", String(Date.now())); else for (const k of ["st.noGpu", "st.trying"]) localStorage.removeItem(k); // Chrome is killed between runs, which the app takes for a graphics crash
const T0 = () => window.storyTheatre;
const since = t => Math.round(t - t0), wait = ms => new Promise(r => setTimeout(r, ms));
window.Worker = class extends Worker {
  constructor(...a) { super(...a); this.addEventListener("message", ({ data: d }) => { if (d.type === "audio" && t0) { first ||= performance.now(); voiced.push([since(performance.now()), Math.round(d.ms), +(d.pcm.length / 24000).toFixed(2), String(d.id).split("|").pop()]); } }); }
  postMessage(m, t) { if (m.type === "speak" && t0) asked ||= performance.now(); super.postMessage(m, t); }
};
// "Sound" is the media element reporting that a voiced line is playing; the silent clip played on the tap does not count.
audio.addEventListener("playing", () => { const T = window.storyTheatre; if (!t0 || !T.P.sounding) return; const n = performance.now(); if (ended) { gaps.push([since(ended), Math.round(n - ended)]); ended = 0; } starts.push(n); });
audio.addEventListener("ended", () => { if (window.storyTheatre.P.sounding) { ended = performance.now(); heard = T0().P.track ? audio.duration : heard + audio.duration; } });
const post = d => fetch("/__bench/result", { method: "POST", body: JSON.stringify(d) });
addEventListener("load", async () => {
  const T = window.storyTheatre, open = performance.now(), settled = () => T.engine.state === "ready" && T.engine.settled !== false;
  if (B.prep || B.press === "ready") { while (!settled()) { if (T.engine.state === "failed") return post({ error: T.engine.error }); if (T.engine.state === "off") document.getElementById("idea").dispatchEvent(new Event("input")); await wait(20); } }
  const wake = Math.round(performance.now()); // since navigation
  if (B.prep) { await wait(6000); return post({ wake }); }
  if (B.press === "ready") await wait(T.engine.settled === undefined && T.engine.mode === "cpu" ? 25000 : 3000); // the first version of the site does not say when its last engine is up
  document.getElementById("idea").value = "A shy dragon who is starting school";
  const ago = performance.now() - open; if (B.press === "load" && ago < 200) await wait(200 - ago);
  t0 = performance.now(); document.getElementById("write").click();
  const limit = t0 + 900000;
  const ticker = setInterval(() => fetch("/__bench/log", { method: "POST", body: JSON.stringify([since(performance.now()), T.engine.state, T.engine.workers.length, T.engine.perSec, voiced.length, starts.length, heard, T.P.on, T.P.sounding, T.P.i, audio.currentTime, audio.paused, audio.readyState, document.visibilityState]) }), 3000);
  while (performance.now() < limit) { await wait(100); const now = heard + (T.P.sounding ? audio.currentTime : 0); if (starts.length && (now >= B.secs || !T.P.on)) break; }
  clearInterval(ticker);
  const late = gaps.filter(g => g[1] > 250); if (ended && T.P.on && performance.now() - ended > 250) late.push([since(ended), Math.round(performance.now() - ended)]);
  const text = T.P.tape?.chunks.map(c => c.text).join(" ") || "";
  await new Promise(r => { const q = indexedDB.open("story-theatre"); q.onsuccess = () => { const x = q.result.transaction("audio", "readwrite").objectStore("audio").clear(); x.onsuccess = x.onerror = r; }; q.onerror = r; });
  const busy = voiced.reduce((s, v) => s + v[1], 0) / 1000, made = voiced.reduce((s, v) => s + v[2], 0);
  post({ mode: T.engine.mode, workers: T.engine.workers.length, wake, text: since(B.text), asked: since(asked), voicedFirst: since(first), sound: starts.length ? since(starts[0]) : null, stalls: late.length, stalled: late.reduce((s, g) => s + g[1], 0), longest: Math.max(0, ...late.map(g => g[1])), seam: Math.round(gaps.filter(g => g[1] <= 250).reduce((s, g, i, l) => s + g[1] / l.length, 0)), rate: +(made / busy).toFixed(2), chunks: voiced.length, repeats: voiced.length - new Set(voiced.map(v => v[3])).size, heard: Math.round(heard), chars: text.length, voiced, gaps });
});
}
