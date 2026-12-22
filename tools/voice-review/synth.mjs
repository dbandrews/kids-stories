// Voices lines with the site's own engine.js, run in Node, so results carry over to the browser.
// usage: node synth.mjs <jobs.json> <outDir> [worker/of]     needs: npm i onnxruntime-node (EP=cuda,cpu for a graphics card)
// jobs: [{ file, text, voice, pitch, speed }]   writes 24 kHz 16-bit wav files
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
const [jobsFile, out, share = "0/1"] = process.argv.slice(2);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ort = createRequire(path.resolve("package.json"))("onnxruntime-node");
const { phonemize } = await import(pathToFileURL(root + "/lib/phonemizer.js"));
// engine.js without its imports and its worker plumbing
const src = fs.readFileSync(root + "/engine.js", "utf8").replace(/^import .*$/gm, "").replace(/import\.meta\.url/g, "\"\"").replace(/^(self\.)?onmessage = [\s\S]*$/m, "");
const load = async p => ({ ok: true, arrayBuffer: async () => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } });
const eng = new Function("ort", "phonemize", "fetch", src + "\nreturn { wave, finish, set(s, v) { session = s; vocab = v; } };")(ort, phonemize, load);
const model = Buffer.concat(fs.readdirSync(root + "/model").filter(f => /^kokoro\.\d+\.bin$/.test(f)).sort().map(f => fs.readFileSync(`${root}/model/${f}`)));
eng.set(await ort.InferenceSession.create(model, { executionProviders: (process.env.EP || "cpu").split(","), intraOpNumThreads: 3, logSeverityLevel: 3 }), JSON.parse(fs.readFileSync(root + "/lib/vocab.json")));
const [k, of] = share.split("/").map(Number);
fs.mkdirSync(out, { recursive: true });
for (const [i, j] of JSON.parse(fs.readFileSync(jobsFile)).entries()) {
  const to = `${out}/${j.file}.wav`;
  if (i % of !== k || fs.existsSync(to)) continue;
  const pcm = eng.finish(await eng.wave({ ...j, voiceUrl: `${root}/voices/${j.voice}.bin` }), j.pitch);
  const h = Buffer.alloc(44); h.write("RIFF"); h.writeUInt32LE(36 + pcm.length * 2, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length * 2, 40);
  fs.writeFileSync(to, Buffer.concat([h, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.length * 2)]));
}
