// Has every voice say its kind's sample lines (KINDS in voices.js) on the voice server, and writes voices/<voice>-<number>.mp3.
// Run it after changing a voice, a sample line or a feeling. Needs .env.voices (made by server/deploy.sh) and ffmpeg.
//   node tools/samples.mjs [voice ...]
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
const root = path.join(import.meta.dirname, ".."), { VOICES, KINDS } = new Function(fs.readFileSync(root + "/voices.js", "utf8") + "return { VOICES, KINDS };")();
const [, host, code] = fs.readFileSync(process.env.VOICES_ENV || root + "/.env.voices", "utf8").match(/#voices=([^:]+):(\w+)/), only = process.argv.slice(2);
async function ask(body) { for (const end = Date.now() + 120000; ;) { try { const r = await fetch(`https://${host}.modal.direct/`, { method: "POST", body: JSON.stringify({ code, ...body }) }); if (r.ok) return Buffer.from(await r.arrayBuffer()); if (r.status !== 503) throw Object.assign(new Error("answered " + r.status), { stop: true }); } catch (e) { if (e.stop || Date.now() > end) throw e; } await new Promise(r => setTimeout(r, 500)); } }
await ask({ wake: true }); fs.mkdirSync(root + "/voices", { recursive: true });
const jobs = Object.entries(VOICES).filter(([v]) => !only.length || only.includes(v)).flatMap(([v, { kind }]) => KINDS[kind].say.map(([feel, text], i) => ({ v, i, feel, text, speed: +(.86 * KINDS[kind].pace).toFixed(3) }))); let done = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let j; (j = jobs.shift());) { const pcm = await ask({ text: j.text, voice: j.v, speed: j.speed, feel: j.feel });
    const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", "-", "-b:a", "48k", "-map_metadata", "-1", "-fflags", "+bitexact", `${root}/voices/${j.v}-${j.i}.mp3`], { input: pcm }); if (r.status) throw new Error(String(r.stderr)); done++; }
})); console.log(done + " samples");
