// Makes voices/samples/*.mp3, the clips that voices.html plays, for every voice in KINDS and the narrator.
// usage, from a folder with onnxruntime-node and ffmpeg: node samples.mjs <scratchDir>
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const dir = process.argv[2], here = new URL("./", import.meta.url), to = fileURLToPath(new URL("../../voices/samples/", here));
const { KINDS, PACE } = new Function(fs.readFileSync(new URL("../../voices.js", here), "utf8") + "; return { KINDS, PACE };")();
const LINES = {
  narrator: "At the edge of the forest stood a tiny blue door. Every night, when the moon came up, somebody knocked on it from the inside.",
  girl: "I know what to do! If we tie the kite to the boat, the wind can pull us home!",
  boy: "Wait, I heard something. It came from under the bridge. Shall we look?",
  tiny: "Excuse me! Down here! You are standing on my front door!",
  woman: "Take a deep breath. We have a map, a lantern and half a sandwich. We'll be fine.",
  man: "Well now, that is the strangest carrot I have ever pulled out of the ground.",
  grandma: "Come and sit beside me, my dear. This old teapot has a story to tell.",
  grandpa: "When I was a boy, we followed the stars. They never once got us lost.",
  big: "Who is tickling my toes? I was having such a lovely nap.",
};
fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(to, { recursive: true });
const jobs = Object.entries({ narrator: { pace: 1, v: [["af_heart", 1]] }, ...KINDS }).flatMap(([kind, { pace, v }]) =>
  v.map(([voice, pitch]) => ({ file: `${kind}-${voice}`, kind, voice, pitch, speed: +(PACE["5-6"] * pace).toFixed(3), text: LINES[kind], style: kind })));
fs.writeFileSync(dir + "/jobs.json", JSON.stringify(jobs));
execFileSync(process.execPath, [fileURLToPath(new URL("synth.mjs", here)), dir + "/jobs.json", dir + "/wav"], { stdio: ["ignore", "ignore", "inherit"] });
for (const f of fs.readdirSync(to)) if (!jobs.some(j => j.file + ".mp3" === f)) fs.rmSync(to + f);
for (const j of jobs) execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${dir}/wav/${j.file}.wav`, "-ac", "1", "-b:a", "48k", "-map_metadata", "-1", "-fflags", "+bitexact", `${to}${j.file}.mp3`]);
console.log(jobs.length + " samples");
