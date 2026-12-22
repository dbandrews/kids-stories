// Checks castVoices over many made-up casts. usage: node tools/voice-review/check-cast.mjs
import fs from "node:fs";
import assert from "node:assert";
const { castVoices, KINDS, apart } = new Function(fs.readFileSync(new URL("../../voices.js", import.meta.url), "utf8") + "; return { castVoices, KINDS, apart };")();
let seed = 7; const rnd = n => (seed = seed * 48271 % 2147483647) % n;
const kinds = Object.keys(KINDS), odd = ["", undefined, "robot", "constructor", "a grumpy old man", "talking teapot", "Girl "], N = 100000;
const cast = (n, pool) => Array.from({ length: n }, (_, i) => ({ name: "C" + i, kind: pool[rnd(pool.length)] }));
const pair = c => [c.voice, c.pitch], fresh = s => ({ ...s, cast: s.cast.map(({ name, kind }) => ({ name, kind })) });
let gaps = [], used = new Map(), calls = 0, ms = 0;
for (let i = 0; i < N; i++) {
  const some = i % 4 ? kinds : [...kinds, ...odd], st = { cast: cast(2 + rnd(5), i % 3 ? some : [some[rnd(some.length)], some[rnd(some.length)]]) };
  const prefix = { ...fresh(st) }; const t = performance.now(); castVoices(st); ms += performance.now() - t; calls++;
  const all = [st.narrator, ...st.cast], first = JSON.stringify(st);
  assert.equal(new Set(all.map(c => c.voice)).size, all.length, "voice used twice: " + first);
  castVoices(st); assert.equal(JSON.stringify(st), first, "changed on a second call");
  for (let n = 1; n <= st.cast.length; n++) { const part = fresh({ cast: prefix.cast.slice(0, n) }); castVoices(part); part.cast.forEach((c, k) => assert.deepEqual(pair(c), pair(st.cast[k]), "changed as the cast grew")); }
  // the next episode: the same people keep their voices, whoever is listed first, and newcomers don't change as the script comes in
  const voices = Object.fromEntries(st.cast.slice(0, 3).map(c => [c.name, pair(c)])), next = [...fresh(st).cast.slice(0, 3), ...cast(3, kinds).map((c, k) => ({ ...c, name: "N" + k }))].sort(() => rnd(3) - 1);
  let was = []; for (let n = 1; n <= next.length; n++) {
    const ep = { voices, cast: next.slice(0, n).map(c => ({ ...c })) }; for (const c of ep.cast) if (voices[c.name]) [c.voice, c.pitch] = voices[c.name];
    castVoices(ep); for (const c of ep.cast) if (voices[c.name]) assert.deepEqual(pair(c), voices[c.name], "a returning character changed");
    ep.cast.slice(0, was.length).forEach((c, k) => assert.deepEqual(pair(c), was[k], "newcomer changed")); was = ep.cast.map(pair);
    assert.equal(new Set(ep.cast.map(c => c.voice)).size, n, "voice used twice in an episode");
  }
  gaps.push(Math.min(...all.flatMap((a, x) => all.slice(0, x).map(b => apart(pair(a), pair(b)))))); for (const c of st.cast) { const k = `${c.kind}: ${pair(c).join(" ")}`; used.set(k, (used.get(k) || 0) + 1); }
}
gaps.sort((a, b) => a - b);
console.log(`${N} casts ok. ${(ms / calls * 1000).toFixed(1)} microseconds a call. Closest two voices in a cast, apart score: lowest ${gaps[0]}, 5% ${gaps[N * .05]}, median ${gaps[N >> 1]}.`);
for (const k of kinds) console.log(k.padEnd(8), [...used].filter(([x]) => x.startsWith(k + ":")).sort((a, b) => b[1] - a[1]).map(([x, n]) => x.slice(k.length + 2) + " x" + n).join(", "));
