// Tests the whole site in a real, headless Chrome, with stand-ins for the Claude API and the voice server. No key, no bill, no packages.
//   node tools/test.mjs [--script story.txt] [--out DIR]        about 2 minutes; needs Chrome, ffprobe and Node 22 or later
// --script  the story the stand-in tells (default: tools/story.txt, written by Claude Haiku from this site's prompt)
// --out     keep the screenshots, the saved MP3 and its script here
// The site is served unchanged under /kids-stories/, as on GitHub Pages. Chrome sends what is meant for api.anthropic.com to mock-anthropic.mjs.
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn, execFileSync } from "node:child_process"; import { parseArgs } from "node:util";
const root = path.join(import.meta.dirname, ".."), wait = ms => new Promise(r => setTimeout(r, ms));
const { values: a } = parseArgs({ options: { script: { type: "string", default: path.join(root, "tools/story.txt") }, out: { type: "string" } } });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stories-test-")), out = a.out ? path.resolve(a.out) : tmp; fs.mkdirSync(out, { recursive: true });
const script = fs.readFileSync(a.script, "utf8"); let failed = 0;
const ok = (name, good, info = "") => { if (!good) failed++; console.log(good ? "ok  " : "FAIL", name, info === "" ? "" : typeof info === "string" ? info : JSON.stringify(info)); };

/* ---------- the text: pieces of a story never change once cut, and no words are lost ---------- */
const app = fs.readFileSync(root + "/app.js", "utf8"), cut = (x, y) => app.slice(app.indexOf(x), app.indexOf(y, app.indexOf(x)));
const { parse, split } = new Function(fs.readFileSync(root + "/voices.js", "utf8") + cut("const TITLES =", "function chunk(t)") + cut("function parse(raw", "const say =") + "return { parse, split };")();
const pieces = (raw, done) => { let n = 0; return parse(raw, {}, done).lines.filter(l => l.text).flatMap(l => { const p = split(l.text, n, l.open); n += p.length; return p.map(t => l.who + ": " + t); }); };
const odd = `**TITLE:** Odd one\nNarrator: Dr. Fig sneezed, and the whole tall, wobbly, purple lighthouse began to walk away down the beach, one step at a time, humming.\nCAST: Mrs. Oak | woman | x\nMrs. Oak: "Stop!" she cried... or tried to. Mr. Bun ran… and ran! ${"Very long words without any end, ".repeat(14)}\nand a row without a name.\nSomeone: Hello there. Who am I?\n\nNarrator: Bye.`;
for (const [name, raw] of [["odd script", odd], ["story", script]]) {
  const all = pieces(raw, true), bare = s => s.replace(/\s+/g, ""); let changed = 0;
  for (let i = 1; i <= raw.length; i++) if (pieces(raw.slice(0, i), false).some((p, k) => p !== all[k])) changed++;
  ok(name + ": pieces stay the same while it streams in", !changed); ok(name + ": no words lost", bare(all.map(p => p.slice(p.indexOf(": ") + 2)).join("")) === bare(parse(raw, {}, true).lines.map(l => l.text || "").join("")));
}

/* ---------- servers and Chrome ---------- */
const TYPES = { html: "text/html", js: "text/javascript", json: "application/json", mp3: "audio/mpeg", woff2: "font/woff2" };
const site = http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, "http://x").pathname), f = path.join(root, p.slice(14) || "index.html");
  if (!p.startsWith("/kids-stories/") || !fs.existsSync(f)) return r.writeHead(404).end();
  const etag = `"${fs.statSync(f).mtimeMs}"`; if (q.headers["if-none-match"] === etag) return r.writeHead(304).end();
  r.writeHead(200, { "content-type": TYPES[f.split(".").pop()] || "application/octet-stream", etag, "cache-control": "max-age=600" }).end(fs.readFileSync(f));
});
await new Promise(r => site.listen(0, "127.0.0.1", r)); const port = site.address().port, url = `http://localhost:${port}/kids-stories/`;
const MOCK = "http://localhost:8788", mock = spawn(process.execPath, [root + "/tools/mock-anthropic.mjs", "--ttft", "500", "--tps", "150", "--script", a.script], { stdio: "ignore" });
const hum = http.createServer(async (q, r) => { // hums each line, as long as it would take to say
  let b = ""; for await (const c of q) b += c; const j = JSON.parse(b), head = { "access-control-allow-origin": "*" }; if (j.wake) return r.writeHead(200, head).end();
  await wait(300); const a = new Int16Array(Math.round(j.text.length / 15 * 24000)); for (let i = 0; i < a.length; i++) a[i] = 3000 * Math.sin(i * .05); r.writeHead(200, head).end(Buffer.from(a.buffer));
}).listen(8793, "127.0.0.1");
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + tmp + "/profile", "--no-first-run", "--mute-audio", "about:blank"], { stdio: "ignore", detached: true });
process.on("exit", () => { mock.kill(); try { process.kill(-chrome.pid); } catch { } });
let tab; for (let i = 0; !tab && i < 100; i++) { await wait(100); try { const p = fs.readFileSync(tmp + "/profile/DevToolsActivePort", "utf8").split("\n")[0]; tab = (await (await fetch(`http://127.0.0.1:${p}/json`)).json()).find(t => t.type === "page"); } catch { } }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
const calls = new Map(), trouble = []; let n = 0, expected = /405/;
const cdp = (method, params = {}) => new Promise((r, j) => { calls.set(++n, [r, j]); ws.send(JSON.stringify({ id: n, method, params })); });
ws.onmessage = ({ data }) => {
  const { id, method, params: p, result, error } = JSON.parse(data); if (id) { const [r, j] = calls.get(id); calls.delete(id); return error ? j(new Error(error.message)) : r(result); }
  if (method === "Fetch.requestPaused") cdp("Fetch.continueRequest", { requestId: p.requestId, url: p.request.url.replace("https://api.anthropic.com", MOCK).replace(/https:\/\/[^/]+modal\.direct/, "http://127.0.0.1:8793") }).catch(() => { });
  const said = method === "Runtime.exceptionThrown" ? p.exceptionDetails.exception?.description || p.exceptionDetails.text : method === "Log.entryAdded" && p.entry.level === "error" ? p.entry.text + " " + (p.entry.url || "") : method === "Runtime.consoleAPICalled" && p.type === "error" ? p.args.map(x => x.value || x.description).join(" ") : "";
  if (said && !expected.test(said)) { trouble.push(said); console.log("     console:", said); }
};
for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp(d + ".enable");
await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://api.anthropic.com/*" }, { urlPattern: "https://*.modal.direct/*" }] });
await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: out });
// Notes in the page when each piece is heard. The "playing" of the silent clip on the tap doesn't count.
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("DOMContentLoaded", () => { window.heard = []; addEventListener("click", e => window.pressed = performance.now(), true);
 audio.addEventListener("playing", () => { const P = storyTheatre.P; if (P.sounding) heard.push([Math.round(performance.now() - pressed), P.track ? "track" : P.i]); }); });
 const T = () => window.storyTheatre, $ = q => document.querySelector(q), tap = (q, text) => [...document.querySelectorAll(q)].find(b => !text || b.textContent.includes(text)).click();` });
const run = async code => { const r = await cdp("Runtime.evaluate", { expression: `(async () => (${code}))()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(code + ": " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
const until = async (code, secs = 60) => { const end = Date.now() + secs * 1000; while (Date.now() < end) { try { const v = await run(code); if (v) return v; } catch (e) { if (!/navigat|context|T is not|undefined|null/i.test(e.message)) throw e; } await wait(100); } throw new Error("Waited too long for " + code); };
const size = (width, height, dark) => Promise.all([cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 }), cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] })]);
const shot = async name => { if (!a.out) return; await wait(300); fs.writeFileSync(`${out}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
const type = async (q, text) => { await run(`$(${JSON.stringify(q)}).focus()`); await run(`$(${JSON.stringify(q)}).select()`); await cdp("Input.insertText", { text }); };
const setKey = k => run(`(localStorage.setItem("storywriter.key", "sk-ant-mock-${k}"), dispatchEvent(new Event("storywriter:change")))`);
const posts = async () => (await (await fetch(MOCK + "/_log")).json()).filter(e => e.method === "POST");
const awake = () => until(`T().engine.state === "ready"`);

try {
  /* ---------- first visit ---------- */
  await size(390, 844); let t = Date.now(); await cdp("Page.navigate", { url });
  await until(`$("#shelf .open")`); await shot("first-visit"); ok("the page says a key is needed", await run(`!$("#key").hidden`));
  await run(`tap("#shelf .open")`); await until(`heard.length`); ok("the example plays at once", await run(`heard[0][0] < 1000 && T().P.track`), await run(`({ ms: heard[0][0], cast: T().P.tape.story.cast.map(c => c.name + " " + c.voice) })`)); await run(`tap("#play")`);

  /* ---------- key and first story ---------- */
  await type("#idea", "A shy dragon who is starting school"); await run(`tap("#write")`);
  ok("no voice server: it asks for the link, and the idea stays", await run(`$("#linkbox").open && $("#idea").value.length > 0`)); await shot("link");
  await type("#link", "nonsense"); await run(`tap("#linkform .go")`); ok("a wrong link is caught", await run(`$("#linkbox").open && /isn't/.test($("#linksaid").textContent)`)); await type("#link", "https://x.y/#voices=stand-in:" + "0".repeat(32)); await run(`tap("#linkform .go")`); await awake();
  ok("no key: the settings open and the idea stays", await run(`!!$("#sw").open && $("#idea").value.length > 0`)); await shot("settings");
  await type("#sw-key", "not a key"); await run(`tap("#sw-save")`); ok("a wrong key is caught before saving", await run(`$("#sw").open && /sk-ant/.test($("#sw-said").textContent)`));
  await type("#sw-key", "sk-ant-mock-story"); await run(`tap("#sw-test")`); await until(`/key works/.test($("#sw-said").textContent)`);
  await run(`(heard.length = 0, tap("#sw-save"))`); await until(`heard.length`, 90); await shot("writing");
  ok("saving the key carries on with the story", (await posts()).at(-1).body.messages[0].content.includes("shy dragon"), { "ms from Save to the first word": await run(`heard[0][0]`) });
  await until(`!T().P.tape.writing`, 90);
  const story = await run(`(({ story: s, chunks }) => ({ id: s.id, title: s.title, cast: s.cast.map(c => [c.name, c.kind, c.voice]), all: [s.narrator, ...s.cast].map(c => c.voice), chunks: chunks.length }))(T().P.tape)`);
  ok("everyone has a voice of their own", new Set(story.all).size === story.all.length && story.cast.length > 1, story.cast);
  await run(`(audio.defaultPlaybackRate = audio.playbackRate = 8, T().P.force = true)`); // hear the rest quickly, piece by piece
  await until(`!T().P.on && T().P.tape.chunks.every(c => c.pcm)`, 600);
  const order = (await run(`heard.map(h => h[1])`)).filter((x, i, l) => x !== l[i - 1]), solo = order.filter(x => x !== "track");
  ok("the whole story played in order", solo.every((x, i) => x === i) && (solo.length === story.chunks || order.at(-1) === "track"), { pieces: story.chunks, "played one by one": solo.length, "then as one track": order.at(-1) === "track" });
  await run(`audio.defaultPlaybackRate = 1`); ok("saved on the shelf as ready", await run(`/Ready, \\d+:\\d\\d/.test($("#shelf li").textContent)`), await run(`$("#shelf li .soft").textContent`));

  /* ---------- player ---------- */
  await run(`tap("#play")`); await until(`T().P.track && T().P.sounding`); await run(`($("#seek").value = 500, $("#seek").oninput(), $("#seek").onchange({ target: $("#seek") }))`); await wait(700);
  const at = await run(`[audio.currentTime / audio.duration, audio.currentTime]`); ok("seek to the middle", Math.abs(at[0] - .5) < .02, at);
  await run(`tap("#back")`); await wait(300); const back = await run(`audio.currentTime`); ok("back 15 seconds", at[1] - back > 13.5 && at[1] - back < 15.5, back); await run(`tap("#play")`); ok("pause", await run(`audio.paused`)); await shot("ready");
  await run(`tap("#save")`); const mp3 = await (async () => { for (let i = 0; i < 600; i++) { const f = fs.readdirSync(out).find(f => f.endsWith(".mp3")); if (f) return path.join(out, f); await wait(100); } })();
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels:format=duration", "-of", "json", mp3])), secs = await run(`T().P.tape.chunks.reduce((s, c) => s + c.pre + c.pcm.length / 24000 + c.gap, 0)`);
  ok("saved as MP3", info.streams[0].codec_name === "mp3" && Math.abs(info.format.duration - secs) < .3, { file: path.basename(mp3), seconds: +info.format.duration, expected: +secs.toFixed(2), kbytes: Math.round(fs.statSync(mp3).size / 1000) });
  if (a.out) fs.writeFileSync(out + "/story.json", JSON.stringify(await run(`T().P.tape.chunks.map(c => ({ voice: c.voice, text: c.text, secs: c.pcm.length / 24000, pre: c.pre, gap: c.gap }))`), null, 1));

  /* ---------- next episode ---------- */
  await run(`(heard.length = 0, tap("#more"))`); await until(`T().P.tape.story.id !== "${story.id}" && !T().P.tape.writing`, 90); const asked = (await posts()).at(-1).body.messages[0].content;
  ok("next episode sends the last one along", asked.includes("next episode") && asked.includes(story.title)); ok("and keeps the voices", JSON.stringify(await run(`T().P.tape.story.cast.map(c => [c.name, c.kind, c.voice])`)) === JSON.stringify(story.cast));
  await until(`heard.length`); await run(`tap("#play")`);

  /* ---------- things that go wrong ---------- */
  const count = () => run(`JSON.parse(localStorage.getItem("st.shelf")).length`), had = await count(); expected = /405|status of [45]\d\d|ERR_/;
  for (const [key, says] of [["429", /busy/], ["500", /didn't come through/], ["credit", /credit/], ["refusal", /different idea/], ["midrefusal", /different idea/]]) {
    await setKey(key); await type("#idea", "Test " + key); await run(`tap("#write")`); await until(`!$("#err").hidden`, 30);
    const now = await run(`[$("#err").textContent, $("#idea").value]`); ok(key + " is explained, and the idea comes back", says.test(now[0]) && now[1] === "Test " + key && await count() === had, now[0]);
  }
  await shot("error"); await setKey("401"); await run(`tap("#write")`); await until(`$("#sw").open`, 30); ok("a refused key opens the settings", true, await run(`$("#err").textContent`));
  await type("#sw-key", "sk-ant-mock-drop"); await run(`tap("#sw-save")`); await until(`/cut off/.test($("#err").textContent)`, 90); ok("a lost connection keeps the first half, and says so", await count() === had + 1, await run(`$("#err").textContent`));
  await run(`tap("#shelf .x")`); await run(`tap("#shelf .x")`); ok("remove a story", await count() === had); await setKey("story");

  /* ---------- offline ---------- */
  site.close(); site.closeAllConnections(); mock.kill(); hum.close(); hum.closeAllConnections(); await wait(300); await cdp("Page.reload"); await until(`$("#shelf .open") && T().tapes.size === 0`);
  await run(`tap("#shelf .open", ${JSON.stringify(story.title)})`); await run(`tap("#play")`); await run(`tap("#shelf li:nth-last-child(2) .open")`); // the first story made
  await until(`heard.length && T().P.track`); ok("offline: the site opens and a finished story plays", await run(`T().P.tape.story.id === "${story.id}"`), { ms: await run(`heard[0][0]`) }); await run(`tap("#play")`);
  await type("#idea", "Offline"); await run(`tap("#write")`); await until(`!$("#err").hidden`, 60); ok("offline: a new story says why it can't be made", /internet/.test(await run(`$("#err").textContent`)), await run(`$("#err").textContent`)); expected = /405|REFUSED .*modal\.direct/;

  /* ---------- looks ---------- */
  for (const [w, h, dark] of [[320, 640], [390, 844, true], [1280, 860]]) { await size(w, h, dark); await wait(200); ok(`nothing sticks out at ${w} pixels`, await run(`document.documentElement.scrollWidth <= innerWidth`)); await shot("width-" + w); }
  ok("no errors in the console, nothing blocked by the content policy", !trouble.length);
} catch (e) { ok("finished", false, e.message); await shot("stopped").catch(() => { }); }
console.log(failed ? failed + " FAILED" : "All good");
mock.kill(); hum.close(); try { process.kill(-chrome.pid); } catch { } await wait(1000); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); process.exit(failed ? 1 : 0);
