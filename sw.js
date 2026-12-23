// Keeps the site itself on the device, so that it opens at once and finished stories play without a connection.
// Online, a visit always gets the newest files, checked with the server. Offline, or when the server takes too long, the whole
// visit runs from the last complete version stored here. Nothing here needs changing on a release.
// The voice model is not handled here: the page keeps that in its own storage.
// It also adds the two headers that allow a page to use several processor cores at once (WebAssembly threads), which a plain
// static host can't send. That makes the voices about three times as fast on devices without a usable graphics path.
const SHELL = ["./", "app.js", "engine.js", "voices.js", "writer.js", "sounds.js", "sounds/index.json", "example.json", "example/index.json", "example/example.mp3",
  "lib/ort.js", "lib/ort-glue.js", "lib/phonemizer.js", "lib/vocab.json", "lib/lame.js", "lib/anthropic.js",
  "fonts/andika-400.woff2", "fonts/andika-700.woff2", "fonts/grandstander.woff2"];
const VOICES = "voices-1", SOUNDS = "sounds-1", base = new URL("./", self.location).href;
const versions = async () => { const out = []; for (const k of (await caches.keys()).filter(k => k.startsWith("site-")).sort()) if (await (await caches.open(k)).match("done")) out.push(k); return out; };
let stored = ""; // the version in use when a page was opened offline; empty when online

const guard = r => { const headers = new Headers(r.headers); headers.set("cross-origin-opener-policy", "same-origin"); headers.set("cross-origin-embedder-policy", "require-corp"); return new Response(r.body, { status: r.status, statusText: r.statusText, headers }); };

const download = () => Promise.all(SHELL.map(async path => { const r = await fetch(path, { cache: "no-cache" }); if (!r.ok && r.status !== 404) throw new Error(path + " " + r.status); return [path, r]; }));
async function store(files) {
  const old = await versions(), name = "site-" + Date.now(), c = await caches.open(name);
  for (const [path, r] of files) if (r.ok) await c.put(path, r);
  await c.put("done", new Response("")); // last, so that a version cut short is never used
  const keep = [name, old.at(-1), stored]; for (const k of await caches.keys()) if (k.startsWith("site-") && !keep.includes(k)) await caches.delete(k);
}
async function same(a, b) {
  if (!a || !b.ok) return !a && !b.ok;
  const tag = a.headers.get("etag"); if (tag && tag === b.headers.get("etag")) return true;
  const [x, y] = (await Promise.all([a.clone().arrayBuffer(), b.clone().arrayBuffer()])).map(v => new Uint8Array(v)); return x.length === y.length && x.every((v, i) => v === y[i]);
}
async function refresh() {
  const files = await download(), name = (await versions()).at(-1), c = name && await caches.open(name);
  if (c && (await Promise.all(files.map(async ([path, r]) => same(await c.match(path), r)))).every(Boolean)) return;
  await store(files); return true;
}

self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(download().then(store)); });
self.addEventListener("activate", e => e.waitUntil((async () => {
  await self.clients.claim();
  // Until December 2026 the site showed its stored copy first, and could mix two versions. Clear that away and open the page again.
  const old = (await caches.keys()).filter(k => k.startsWith("shell-")); if (!old.length) return;
  await Promise.all(old.map(k => caches.delete(k))); for (const w of await self.clients.matchAll({ type: "window" })) w.navigate(w.url).catch(() => { });
})()));
// A page that has been open for a while asks whether there is a newer version.
self.addEventListener("message", e => { if (e.data === "look") e.waitUntil(refresh().then(newer => { if (newer) e.source.postMessage("updated"); }).catch(() => { })); });
const latest = path => fetch(path === "./" ? base : base + path, { cache: "no-cache" });
self.addEventListener("fetch", e => {
  const { request: q } = e, url = q.url.split(/[?#]/)[0]; if (q.method !== "GET" || !url.startsWith(base)) return;
  const path = url.slice(base.length).replace(/^index\.html$/, "") || "./";
  const kept = /^voices\/[a-z_]+\.bin$/.test(path) ? VOICES : /^sounds\/\d+\.mp3$/.test(path) ? SOUNDS : ""; // these never change
  if (kept && !q.headers.has("range")) return e.respondWith((async () => {
    const c = await caches.open(kept), hit = await c.match(path); if (hit) return hit;
    const r = await fetch(q); if (r.ok) e.waitUntil(c.put(path, r.clone())); return r;
  })());
  if (!SHELL.includes(path)) return;
  const backup = async () => { const name = stored || (await versions()).at(-1); return name && (await caches.open(name)).match(path); };
  if (q.mode === "navigate") { e.waitUntil(refresh().catch(() => { })); return e.respondWith((async () => {
    const live = latest(path).then(r => r.ok ? r : null, () => null), slow = new Promise(r => setTimeout(r, 4000, null)), copy = await (stored = "", backup());
    const page = await (copy ? Promise.race([live, slow]) : live); if (page) return guard(page);
    stored = copy ? (await versions()).at(-1) : ""; return copy ? guard(copy) : fetch(q);
  })()); }
  e.respondWith((async () => {
    const copy = await backup(); if (stored && copy) return guard(copy);
    try { const r = await latest(path); if (r.ok || !copy) return guard(r); } catch (x) { if (!copy) throw x; } return guard(copy);
  })());
});
