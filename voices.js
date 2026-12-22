// Who sounds like what. Kokoro has only grown-up voices, so children and small creatures are pitched up.
const VOICES = {
  af_heart: "Warm storyteller (woman)", af_bella: "Lively (woman)", af_nova: "Bright (woman)", af_sky: "Light (woman)", af_aoede: "Friendly (woman)", af_kore: "Clear (woman)", af_sarah: "Soft (woman)", af_nicole: "Whispery (woman)",
  bf_emma: "British, kind (woman)", bf_isabella: "British, wise (woman)", bf_lily: "British, gentle (woman)",
  am_puck: "Playful (man)", am_michael: "Steady (man)", am_fenrir: "Bold (man)", am_onyx: "Deep (man)",
  bm_george: "British, calm (man)", bm_fable: "British storyteller (man)", bm_lewis: "British, low (man)",
};
const PITCHES = [[.85, "Very deep"], [.93, "Deeper"], [1, "Natural"], [1.13, "Higher, like a child"], [1.27, "Tiny and squeaky"]];
const KINDS = {
  girl: { pace: 1, v: [["af_bella", 1.13], ["af_nova", 1.13], ["af_kore", 1.13]] },
  boy: { pace: 1, v: [["am_puck", 1.27], ["am_michael", 1.27], ["af_sky", 1]] },
  tiny: { pace: 1, v: [["af_sky", 1.27], ["bf_lily", 1.27], ["af_nova", 1.27]] },
  woman: { pace: 1, v: [["af_aoede", 1], ["bf_emma", 1], ["af_sarah", 1]] },
  man: { pace: 1, v: [["am_michael", 1], ["bm_george", 1], ["am_puck", 1]] },
  grandma: { pace: .94, v: [["bf_isabella", .93], ["af_sarah", .93]] },
  grandpa: { pace: .94, v: [["bm_fable", .93], ["bm_lewis", .93]] },
  big: { pace: .95, v: [["am_fenrir", .85], ["am_onyx", .93], ["bm_lewis", .85]] },
};
const PACE = { "3-4": .77, "5-6": .83, "7-8": .9, "9-10": .95 };

function castVoices(story) {
  const used = new Set(["af_heart"]);
  story.narrator ||= { voice: "af_heart", pitch: 1 };
  for (const c of story.cast) if (c.voice) used.add(c.voice);
  for (const c of story.cast) {
    if (c.voice) continue;
    const pool = (KINDS[c.kind] || KINDS.woman).v;
    const pick = pool.find(([v]) => !used.has(v)) || Object.values(KINDS).flatMap(k => k.v).find(([v]) => !used.has(v)) || pool[0];
    [c.voice, c.pitch] = pick;
    used.add(c.voice);
  }
}
