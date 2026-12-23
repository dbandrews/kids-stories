// Voices example.json with the site itself, in headless Chrome, with the expressive voices if .env.voices has a link to them, and writes example/example.mp3 and example/index.json.
// Run it after changing example.json, the cast in voices.js, or how app.js cuts lines into pieces. Needs Chrome and ffmpeg.
//   node tools/example.mjs [path to Chrome]
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn, execFileSync } from "node:child_process";
const root = path.join(import.meta.dirname, ".."), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "example-")), mp3 = path.join(root, "example/example.mp3"), GAP = 12000; // half a second between pieces
const TYPES = { html: "text/html", js: "text/javascript", json: "application/json", wasm: "application/wasm" };
async function inPage() { // runs in the page
  const T = window.storyTheatre, wait = ms => new Promise(r => setTimeout(r, ms));
  while (!document.querySelector("#shelf .open")) await wait(100);
  await T.play("example", false); const t = T.P.tape; t.queued = true; T.startEngine(); for (let i = 0; LINKED && T.engine.cloud !== "on"; i++) { if (i > 600) throw Error("no fast voices"); await wait(100); } while (!t.chunks.every(c => c.pcm)) await wait(300);
  const n = t.chunks.map(c => c.pcm.length), all = new Int16Array(n.reduce((s, x) => s + x + GAP, 0)), index = []; let at = 0;
  for (const c of t.chunks) { all.set(c.pcm, at); index.push([at, c.pcm.length]); at += c.pcm.length + GAP; }
  const coded = await (await fetch("/save", { method: "POST", body: all })).arrayBuffer();
  const back = (await new OfflineAudioContext(1, 1, 24000).decodeAudioData(coded)).getChannelData(0); // where did coding move the sound to?
  let best = 0, off = 0; for (let d = -3000; d <= 3000; d++) { let s = 0; for (let i = 24000; i < 72000; i += 3) s += all[i] * (back[i + d] || 0); if (s > best) { best = s; off = d; } }
  await fetch("/index", { method: "POST", body: JSON.stringify({ off, index: index.map(([a, l]) => [a + off, l]) }) });
}
let finish; const finished = new Promise(r => finish = r);
const server = http.createServer(async (q, r) => {
  const p = new URL(q.url, "http://x").pathname.slice(1) || "index.html";
  if (q.method === "POST") {
    const parts = []; for await (const d of q) parts.push(d); const body = Buffer.concat(parts);
    if (p === "save") { fs.writeFileSync(tmp + "/a.raw", body); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", tmp + "/a.raw", "-b:a", "48k", "-map_metadata", "-1", "-fflags", "+bitexact", mp3]); return r.end(fs.readFileSync(mp3)); }
    r.end(); return finish(JSON.parse(body));
  }
  const file = path.join(root, p); if (/^sw\.js$/.test(p) || p.startsWith("example/") || !fs.existsSync(file)) return r.writeHead(404).end();
  let body = fs.readFileSync(file); if (p === "index.html") body = body.toString().replace("</body>", '<script src="tools/example-page.js"></script></body>');
  r.writeHead(200, { "content-type": TYPES[p.split(".").pop()] || "application/octet-stream" }).end(body);
});
let link = ""; try { link = fs.readFileSync(path.join(root, ".env.voices"), "utf8").match(/#voices=[^']+/)[0]; } catch { }
const base = server.listeners("request")[0]; server.removeAllListeners("request");
server.on("request", (q, r) => q.url === "/tools/example-page.js" ? r.writeHead(200, { "content-type": TYPES.js }).end(`const GAP = ${GAP}, LINKED = ${!!link}; (${inPage})()`) : base(q, r));
await new Promise(f => server.listen(0, "127.0.0.1", f));
const chrome = spawn(process.argv[2] || "google-chrome", ["--headless=new", "--user-data-dir=" + tmp + "/profile", "--no-first-run", `http://localhost:${server.address().port}/${link}`], { stdio: "ignore", detached: true });
const { off, index } = await finished; fs.writeFileSync(path.join(root, "example/index.json"), JSON.stringify(index));
console.log(index.length + " pieces, " + (fs.statSync(mp3).size / 1e6).toFixed(2) + " MB, coding delay " + off + " samples");
process.kill(-chrome.pid); await new Promise(f => setTimeout(f, 1500)); fs.rmSync(tmp, { recursive: true, force: true }); process.exit();
