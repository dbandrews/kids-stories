// Measures the time from pressing "Make a story" to the first spoken word, and any silence later on.
// Serves the site from this machine with a stand-in for writer.js that streams a saved script, opens a
// fresh Chrome on it, presses the button and collects what the page reports. No API key, no packages.
//   node tools/latency/run.mjs --cpu --runs 3 --secs 60
// --root DIR      site to measure (default: this repo)
// --browser linux|windows   windows = Chrome on the Windows side of WSL
// --cpu           keep the voices off the graphics chip      --cores N   limit Chrome to N processor cores
// --slow N        pretend voicing takes N times as long      --phone     send a phone's user agent
// --first MS      wait before the first text                 --tps N     tokens per second after that
// --press ready|load   press once the voices are awake, or as soon as the page is up
// --script FILE   saved script to stream                     --secs N    how much of the story to listen to
// --mbps N        limit the download speed      --fresh   start with an empty profile, so that the voices are downloaded first
// --profile DIR   keep the profile here (with PORT=n in the environment, so that the address stays the same) and go straight on with --fresh next time
// --json FILE     every number, with the time each piece was asked for and heard      --verbose   what the page and Chrome say
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
const here = import.meta.dirname, S = "string", B = "boolean";
const { values: a } = parseArgs({ options: { root: { type: S, default: path.join(here, "../..") }, browser: { type: S, default: "linux" }, cpu: { type: B }, cores: { type: S }, slow: { type: S, default: "1" }, phone: { type: B }, first: { type: S, default: "700" }, tps: { type: S, default: "150" }, press: { type: S, default: "ready" }, script: { type: S, default: path.join(here, "story.txt") }, secs: { type: S, default: "60" }, runs: { type: S, default: "1" }, mbps: { type: S }, fresh: { type: B }, profile: { type: S }, json: { type: S }, label: { type: S, default: "" }, verbose: { type: B } } });
const TYPES = { html: "text/html", js: "text/javascript", json: "application/json", css: "text/css", wasm: "application/wasm", mp3: "audio/mpeg", woff2: "font/woff2" };
const cfg = { first: +a.first, tps: +a.tps, press: a.press, secs: +a.secs, cpu: !!a.cpu, slow: +a.slow, script: fs.readFileSync(a.script, "utf8"), prep: false };
let done = () => { };
const tag = src => `<script src="${src}"></script>`;
const server = http.createServer(async (q, r) => {
  const p = decodeURIComponent(new URL(q.url, "http://x").pathname);
  if (a.verbose) console.log(q.method, p);
  if (p === "/__bench/result") { let s = ""; for await (const d of q) s += d; r.end(); return done(JSON.parse(s)); }
  if (p === "/__bench/log") { let s = ""; for await (const d of q) s += d; r.end(); if (a.verbose) console.log("PAGE", s); return; }
  if (p === "/__bench/cfg.js") return r.writeHead(200, { "content-type": TYPES.js, "cache-control": "no-store" }).end("window.BENCH = " + JSON.stringify(cfg));
  // As on GitHub Pages, the site lives below the root of the host.
  if (!p.startsWith("/kids-stories/")) return r.writeHead(404).end();
  if (process.env.ISOLATE) { r.setHeader("cross-origin-opener-policy", "same-origin"); r.setHeader("cross-origin-embedder-policy", "require-corp"); }
  let rel = p.slice(14) || "index.html", file = path.join(a.root, rel);
  if (rel === "writer.js") file = path.join(here, "stub.js");
  let body; try { body = fs.readFileSync(file); } catch { return r.writeHead(404).end(); }
  if (rel === "index.html") {
    let h = body.toString(); if (!h.includes('src="writer.js"')) h = h.replace('<script src="app.js"', tag("writer.js") + '<script src="app.js"');
    body = h.replace(/<script src="voices.js"/, tag("/__bench/cfg.js") + tag("driver.js") + "$&");
  }
  if (rel === "engine.js" && cfg.slow > 1) body += `\nconst say0 = self.postMessage.bind(self); self.postMessage = (m, t) => m.type === "audio" ? setTimeout(() => { m.ms *= ${cfg.slow}; say0(m, t); }, m.ms * ${cfg.slow - 1}) : say0(m, t);`;
  body = Buffer.from(body);
  r.writeHead(200, { "content-type": TYPES[rel.split(".").pop()] || "application/octet-stream", "content-length": body.length, "cache-control": "max-age=600" });
  if (!a.mbps) return r.end(body);
  const step = 65536; for (let i = 0; i < body.length; i += step) { r.write(body.subarray(i, i + step)); await new Promise(f => setTimeout(f, step * 8 / (+a.mbps * 1000))); } r.end();
});
// driver.js is asked for next to the page, so that it is same-origin and passes the page's own content policy
const inner = server.listeners("request")[0]; server.removeAllListeners("request");
server.on("request", (q, r) => q.url === "/kids-stories/driver.js" ? r.writeHead(200, { "content-type": TYPES.js, "cache-control": "no-store" }).end(fs.readFileSync(path.join(here, "driver.js"))) : inner(q, r));
await new Promise(f => server.listen(+(process.env.PORT || 0), "0.0.0.0", f));
server.keepAliveTimeout = 600000; // Chrome does not always notice in time that an idle connection was closed
const url = `http://localhost:${server.address().port}/kids-stories/`;
const win = a.browser === "windows", name = "kids-stories-bench-" + process.pid;
const profile = a.profile || (win ? execFileSync("/mnt/c/Windows/System32/cmd.exe", ["/c", "echo %TEMP%"], { cwd: "/mnt/c", stdio: ["ignore", "pipe", "ignore"] }).toString().trim() + "\\" + name : path.join(os.tmpdir(), name));
if (win) await new Promise(f => setTimeout(f, 4000)); // Windows takes a moment to notice a new port in WSL
let chrome;
function open() {
  const args = ["--headless=new", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--window-size=420,900", ...(a.verbose ? ["--enable-logging=stderr", ...(process.env.NETLOG ? ["--log-net-log=" + process.env.NETLOG] : [])] : []), ...(a.phone ? ["--user-agent=Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/145.0 Mobile Safari/537.36"] : []), url];
  let cmd = win ? "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" : "/usr/bin/google-chrome";
  if (a.cores) { args.unshift("-c", "0-" + (a.cores - 1), cmd); cmd = "taskset"; }
  chrome = spawn(cmd, args, { cwd: win ? "/mnt/c" : "/", stdio: a.verbose ? "inherit" : "ignore", detached: true });
}
async function close() {
  if (win) execFileSync("/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${profile.split("\\").pop()}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { cwd: "/mnt/c", stdio: "ignore" });
  else try { process.kill(-chrome.pid); } catch { }
  await new Promise(f => setTimeout(f, 1500));
}
const visit = limit => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("no answer from the page")), limit); done = d => { clearTimeout(t); ok(d); }; open(); });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, async () => { await close(); process.exit(1); });
const out = [];
try {
  if (!a.fresh) { cfg.prep = true; const d = await visit(300000); await close(); cfg.prep = false; if (a.verbose) console.log(d); }
  for (let i = 0; i < +a.runs; i++) { const d = await visit(1000000); d.load = Math.round(os.loadavg()[0]); await close(); out.push(d); console.log(JSON.stringify({ ...d, voiced: undefined, gaps: undefined })); }
} catch (e) { console.error(e.message); process.exitCode = 1; await close(); } finally {
  server.close(); server.closeAllConnections();
  if (!a.profile) try { if (win) execFileSync("/mnt/c/Windows/System32/cmd.exe", ["/c", "rmdir /s /q " + profile], { cwd: "/mnt/c", stdio: "ignore" }); else fs.rmSync(profile, { recursive: true, force: true }); } catch { }
}
if (out.length) {
  const mid = k => out.map(d => d[k]).sort((x, y) => x - y)[out.length >> 1];
  console.log("MEDIAN " + a.label, JSON.stringify(Object.fromEntries(["wake", "text", "asked", "voicedFirst", "sound", "stalls", "stalled", "longest", "rate"].map(k => [k, mid(k)]))));
}
if (a.json) fs.writeFileSync(a.json, JSON.stringify({ args: a, out }, null, 1));
