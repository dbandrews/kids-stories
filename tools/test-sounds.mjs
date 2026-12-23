// Tests the sound effects, the parallel voices and the spoken idea in a real, headless Chrome. About a minute; costs nothing:
// Claude, the voice server and the microphone are stand-ins.      node tools/test-sounds.mjs [--out DIR for screenshots]
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process";
const root = path.join(import.meta.dirname, ".."), wait = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sounds-test-")), out = process.argv[3]; if (out) fs.mkdirSync(out, { recursive: true });
let failed = 0; const ok = (name, good, info = "") => { if (!good) failed++; console.log(good ? "ok  " : "FAIL", name, info === "" ? "" : JSON.stringify(info)); };
const TYPES = { html: "text/html", js: "text/javascript", json: "application/json", mp3: "audio/mpeg" };
const site = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split("?")[0]).slice(14) || "index.html"); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { "content-type": TYPES[f.split(".").pop()] || "application/octet-stream" }).end(fs.readFileSync(f)); });
await new Promise(r => site.listen(0, "127.0.0.1", r)); const url = `http://127.0.0.1:${site.address().port}/kids-stories/`;
const mock = spawn(process.execPath, [root + "/tools/mock-anthropic.mjs", "--port", "8791", "--ttft", "300", "--tps", "400", "--script", root + "/tools/sounds/story.txt"], { stdio: "ignore" });
let most = 0, busy = 0; // a voice server that hums each line, as long as it would take to say
const hum = http.createServer(async (q, r) => {
  let b = ""; for await (const c of q) b += c; const j = JSON.parse(b), head = { "access-control-allow-origin": "*" }; if (j.wake) return r.writeHead(200, head).end();
  most = Math.max(most, ++busy); await wait(150); busy--; const n = Math.round(j.text.length / 15 * 24000), a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = 3000 * Math.sin(i * .05); r.writeHead(200, head).end(Buffer.from(a.buffer));
}).listen(8792, "127.0.0.1");
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + tmp + "/p", "--no-first-run", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore", detached: true });
let tab; for (let i = 0; !tab && i < 100; i++) { await wait(100); try { const p = fs.readFileSync(tmp + "/p/DevToolsActivePort", "utf8").split("\n")[0]; tab = (await (await fetch(`http://127.0.0.1:${p}/json`)).json()).find(t => t.type === "page"); } catch { } }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); const calls = new Map(), trouble = []; let n = 0, prompt = "";
const cdp = (method, params = {}) => new Promise((r, j) => { calls.set(++n, [r, j]); ws.send(JSON.stringify({ id: n, method, params })); });
ws.onmessage = ({ data }) => {
  const { id, method, params: p, result, error } = JSON.parse(data); if (id) { const [r, j] = calls.get(id); return error ? j(new Error(error.message)) : r(result); }
  if (method === "Fetch.requestPaused") { if (p.request.postData?.includes("messages")) prompt = JSON.parse(p.request.postData).messages[0].content; cdp("Fetch.continueRequest", { requestId: p.requestId, url: p.request.url.replace("https://api.anthropic.com", "http://127.0.0.1:8791").replace(/https:\/\/[^/]+modal\.direct/, "http://127.0.0.1:8792") }).catch(() => { }); }
  if (method === "Runtime.exceptionThrown") trouble.push(p.exceptionDetails.exception?.description); if (method === "Log.entryAdded" && p.entry.level === "error" && !/405/.test(p.entry.text)) trouble.push(p.entry.text + " " + p.entry.url);
};
for (const d of ["Page", "Runtime", "Log"]) await cdp(d + ".enable"); await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://api.anthropic.com/*" }, { urlPattern: "https://*.modal.direct/*" }] });
await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("storywriter.key", "sk-ant-mock-story"); const $ = q => document.querySelector(q), T = () => storyTheatre;
 window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.mic = this; } stop() { this.onend(); } abort() { this.onend(); } hear(...t) { this.onresult({ results: t.map(x => [{ transcript: x }]) }); } };` });
const run = async code => { const r = await cdp("Runtime.evaluate", { expression: `(async () => (${code}))()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(code + ": " + r.exceptionDetails.exception?.description); return r.result.value; };
const until = async (code, secs = 20) => { const end = Date.now() + secs * 1000; while (Date.now() < end) { try { const v = await run(code); if (v) return v; } catch (e) { if (!/navigat|context|not defined|not a function|null|undefined/i.test(e.message)) throw e; } await wait(50); } throw new Error("Waited too long for " + code); };
const shot = async name => { if (out) { await wait(250); fs.writeFileSync(`${out}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); } };
try {
  await cdp("Page.navigate", { url: url + "#voices=stand-in:" + "0".repeat(32) }); await until(`T().engine.cloud === "on" && Sounds.names().spots.length`);
  /* ---------- search ---------- */
  for (const [q, want] of [["owl hooting", "owl hooting"], ["an owl hoots softly", "owl hooting"], ["creaky door", "door creaking open"], ["splashing", "water splash"], ["hooves", "horse galloping"], ["fairy", "magic sparkle"], ["rocket", null], ["zebra quartz", undefined]]) {
    const got = await run(`Sounds.find(${JSON.stringify(q)})[0]?.name`); ok("search: " + q, want === null ? !!got : got === want, got); }
  ok("every name finds itself, by hand and for Claude", await run(`(() => { const { spots, beds } = Sounds.names(), bad = [...spots.filter(n => Sounds.pick(n, false, "x")?.name !== n), ...beds.filter(n => Sounds.pick(n, true, "x")?.name !== n)]; return bad.length ? bad : true; })()`) === true, await run(`(() => { const { spots, beds } = Sounds.names(); return [...spots.filter(n => Sounds.pick(n, false, "x")?.name !== n), ...beds.filter(n => Sounds.pick(n, true, "x")?.name !== n)]; })()`));
  ok("every clip decodes", await run(`(async () => { const all = await (await fetch("sounds/index.json")).json(), bad = []; for (let i = 0; i < all.length; i += 40) await Promise.all(all.slice(i, i + 40).map(async ([id, , , s]) => { await Sounds.clip(id); const d = Sounds.data(id); if (!d || Math.abs(d.length / 24000 - s) > .25) bad.push(id); })); return bad.length; })()`) === 0);
  /* ---------- spoken idea ---------- */
  await shot("home"); await run(`$("#mic").click()`); ok("listening shows", await run(`$("#mic").getAttribute("aria-pressed") === "true"`)); await run(`mic.hear("a shy dragon", "who starts school")`); await shot("listening");
  await until(`$("#mic").getAttribute("aria-pressed") === "false"`, 5); ok("the spoken idea is in the box, and it stops by itself", await run(`$("#idea").value`) === "A shy dragon who starts school");
  await run(`($("#mic").click(), mic.hear("and a mouse"), mic.stop())`); ok("more can be added", await run(`$("#idea").value`) === "A shy dragon who starts school. And a mouse", await run(`$("#idea").value`));
  await run(`($("#mic").click(), mic.onerror({ error: "not-allowed" }), mic.onend())`); ok("a blocked microphone is explained", /blocked/.test(await run(`$("#err").textContent`)));
  /* ---------- a story with sounds ---------- */
  await run(`(window.parts = [], $("#write").click())`); ok("the idea is sent", await until(`T().P.tape && 1`) && true); await until(`T().P.sounding`); ok("it plays while Claude still writes", await run(`T().P.tape.writing`));
  // keep the pieces made one at a time while the story arrives, to compare with the finished track
  await run(`(() => { const t = T().P.tape; window.early = {}; const f = () => { t.chunks.slice(0, -1).forEach((c, i) => { if (t.writing && !early[i] && t.chunks.slice(0, i + 1).every(c => c.pcm && c.spots.every(s => Sounds.settled(s.id)) && (!c.bed || Sounds.settled(c.bed.id)))) early[i] = T().mixed(t, i); }); if (t.writing) setTimeout(f, 30); }; f(); })()`);
  await until(`!T().P.tape.writing && T().P.tape.chunks.every(c => c.pcm && c.spots.every(s => Sounds.settled(s.id)) && (!c.bed || Sounds.settled(c.bed.id)))`, 30);
  if (out) fs.writeFileSync(out + "/prompt.txt", prompt); ok("the prompt lists the sounds and the idea", /SOUND: name/.test(prompt) && prompt.includes("owl hooting") && prompt.includes("And a mouse")); ok("lines are voiced at the same time", most >= 3, most);
  const cues = await run(`T().P.tape.story.lines.filter(l => l.sound).map(l => [l.sound, Sounds.get(l.id)?.name, !!l.bed])`); ok("cues found their sounds, and nonsense stayed silent", cues.filter(c => c[1]).length === cues.length - 1, cues);
  const m = await run(`(() => { const t = T().P.tape, parts = T().track(t), R = 24000, total = parts.reduce((s, p) => s + p.length, 0), all = new Int16Array(total); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
    // the same story worked out the plain way: every voice and every sound laid on one long tape
    const dry = new Float32Array(total), where = []; at = 0; for (const [i, c] of t.chunks.entries()) { where[i] = at; dry.set(c.pcm, at + (c.pre * R | 0)); at += parts[i].length; }
    let jump = 0, base = 0; for (let i = 1; i < t.chunks.length; i++) { const x = where[i]; jump = Math.max(jump, Math.abs((all[x] - dry[x]) - (all[x - 1] - dry[x - 1]))); for (let k = 40; k < 400; k += 7) base = Math.max(base, Math.abs((all[x + k] - dry[x + k]) - (all[x + k - 1] - dry[x + k - 1]))); }
    const spots = t.chunks.flatMap((c, i) => c.spots.map(s => { const a = where[i] + (s.at * R | 0), n = Math.min(R * 1.5, Sounds.data(s.id).length); let top = 0; for (let j = a; j + R / 10 <= a + n; j += R / 20) { let e = 0; for (let k = j; k < j + R / 10; k++) e += all[k] ** 2; top = Math.max(top, e / (R / 10)); } return Math.round(Math.sqrt(top)); }));
    const same = Object.entries(early).every(([i, p]) => { const q = parts[i], n = Math.min(p.length, q.length); let d = 0; for (let k = 0; k < n; k++) d = Math.max(d, Math.abs(p[k] - q[k])); return d <= 1; });
    let bed = 0, k = 0; const b = t.chunks.findIndex((c, i) => c.bed && t.chunks[i - 1]?.bed === c.bed); for (let x = where[b]; x < where[b] + parts[b].length; x++, k++) bed += (all[x] - dry[x]) ** 2;
    return { secs: Math.round(total / R), jump, base, spots, same, early: Object.keys(early).length, bed: Math.round(Math.sqrt(bed / k)), clipped: all.filter(v => Math.abs(v) >= 32700).length, deterministic: (() => { t.mix = null; return T().track(t).every((p, i) => p.every((v, k) => v === parts[i][k])); })() }; })()`);
  ok("sounds are heard before their line", m.spots.length > 5 && m.spots.every(v => v > 700), m.spots); ok("no click where pieces join", m.jump <= m.base * 1.5 + 30, [m.jump, m.base]); ok("a quiet background is there", m.bed > 60 && m.bed < 900, m.bed);
  ok("pieces played early equal the finished track", m.same && m.early > 10, m.early); ok("mixing twice gives the same samples", m.deterministic); ok("nothing distorts", m.clipped === 0, { seconds: m.secs });
  await until(`T().P.sounding`); await run(`$("#seek").onchange({ target: { value: 400 } })`); await until(`T().P.track && audio.currentTime > 0 && audio.duration > 20`); ok("the finished story is one track", Math.abs(await run(`audio.duration`) - m.secs) < 1, await run(`audio.duration`));
  /* ---------- choosing sounds ---------- */
  await run(`$("#fxs").click()`); await until(`$("#pick").open`); ok("opening the sounds pauses the story", await run(`audio.paused`)); await shot("sounds");
  const had = cues.length; await run(`[...document.querySelectorAll("#picklist button")].find(b => b.textContent === "Add sound").click()`); await run(`($("#picklist input").value = "wolf", $("#picklist input").oninput())`); await shot("search");
  await run(`[...document.querySelectorAll("#picklist button")].find(b => b.textContent === "Use").click()`); const now = () => run(`T().P.tape.story.lines.filter(l => l.sound).map(l => l.sound)`); ok("add", (await now()).includes("wolf howling") && (await now()).length === had + 1);
  ok("and it is saved", await run(`JSON.parse(localStorage.getItem("st.shelf"))[0].lines.some(l => l.sound === "wolf howling" && l.id)`)); await run(`$('[aria-label="Remove wolf howling"]').click()`); ok("remove", (await now()).length === had);
  ok("nothing sticks out", await run(`$("#pick").scrollWidth <= $("#pick").clientWidth && document.documentElement.scrollWidth <= innerWidth`)); await run(`$("#pickdone").click()`); await run(`$("#play").click()`); await until(`T().P.track && !audio.paused`); ok("and it plays on", true); await shot("player");
  /* ---------- the example, and sounds switched off ---------- */
  await run(`T().play("example")`); await until(`T().P.tape?.story.id === "example" && T().P.track`); ok("the example has sounds", await run(`T().P.tape.chunks.filter(c => c.spots.length).length`) >= 6); await run(`$("#play").click()`);
  await run(`($("#fx-off").click(), $("#write").click())`); await until(`T().P.tape.story.id !== "example"`); await wait(600); ok("off: Claude isn't asked for sounds", !/SOUND: name/.test(prompt));
  ok("no errors", !trouble.length, trouble);
} catch (e) { ok("finished", false, e.message); await shot("stopped").catch(() => { }); console.log(trouble); }
console.log(failed ? failed + " FAILED" : "All good"); mock.kill(); hum.close(); site.close(); try { process.kill(-chrome.pid); } catch { } await wait(800); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); process.exit(failed ? 1 : 0);
