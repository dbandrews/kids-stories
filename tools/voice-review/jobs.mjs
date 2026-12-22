// Writes the list of clips to voice: every voice, every line, every pitch. usage: node jobs.mjs > jobs.json
import fs from "node:fs";
const lines = JSON.parse(fs.readFileSync(new URL("lines.json", import.meta.url)));
const voices = fs.readdirSync(new URL("../../voices/", import.meta.url)).filter(f => f.endsWith(".bin")).map(f => f.slice(0, -4));
const pitches = [1, .8, .85, .9, .95, 1.06, 1.13, 1.2, 1.27, 1.35], speed = .83; // ages 5 to 6
console.log(JSON.stringify(pitches.flatMap(pitch => voices.flatMap(voice => lines.map(([style, text], i) => ({ file: `${voice}_${pitch}_${i}`, voice, pitch, speed, style, text }))))));
