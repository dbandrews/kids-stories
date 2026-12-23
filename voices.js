// Who sounds like what. Kokoro has only grown-up voices, so children and small creatures are pitched up.
// The choices come from measurements, not from taste: see docs/voices.md. Listen to them in voices.html.
const VOICES = {
  af_heart: "Warm storyteller (woman)", af_bella: "Lively (woman)", af_nova: "Bright (woman)", af_sky: "Light (woman)", af_aoede: "Friendly (woman)", af_kore: "Clear (woman)", af_sarah: "Soft (woman)", af_nicole: "Whispery (woman)",
  af_alloy: "Even (woman)", af_jessica: "Quick (woman)", af_river: "Level (woman)",
  bf_emma: "British, kind (woman)", bf_isabella: "British, wise (woman)", bf_lily: "British, gentle (woman)", bf_alice: "British, high (woman)",
  am_puck: "Playful (man)", am_michael: "Steady (man)", am_fenrir: "Bold (man)", am_onyx: "Deep (man)",
  am_adam: "Sturdy (man)", am_echo: "Low (man)", am_eric: "High (man)", am_liam: "Quick (man)", am_santa: "Sing-song (man)",
  bm_george: "British, calm (man)", bm_fable: "British storyteller (man)", bm_lewis: "British, low (man)", bm_daniel: "British, even (man)",
};
const PITCHES = [[.8, "Giant"], [.85, "Very deep"], [.9, "Deeper"], [1, "Natural"], [1.13, "Higher, like a child"], [1.2, "Young child"], [1.27, "Small child or creature"], [1.35, "Tiny and squeaky"]];
// Each kind's voices as [voice, pitch]. All passed the same checks; castVoices takes the one that stands out most, and the first of equals.
const KINDS = {
  girl: { pace: 1, v: [["af_sarah", 1.2], ["bf_isabella", 1.13], ["af_jessica", 1.13], ["af_aoede", 1.2], ["bf_alice", 1.06]] },
  boy: { pace: 1, v: [["am_eric", 1.35], ["am_fenrir", 1.35], ["af_sky", 1.2], ["bm_george", 1.27]] },
  tiny: { pace: 1, v: [["bf_emma", 1.27], ["af_kore", 1.35], ["af_aoede", 1.27], ["af_sarah", 1.27]] },
  woman: { pace: 1, v: [["bf_emma", 1], ["af_kore", 1], ["af_river", 1], ["af_sky", 1], ["af_aoede", 1]] },
  man: { pace: 1, v: [["am_michael", 1], ["am_eric", 1], ["am_puck", 1], ["bm_george", 1], ["am_liam", 1]] },
  grandma: { pace: .94, v: [["bf_isabella", .85], ["bf_lily", .9], ["bf_emma", .9], ["bf_alice", .85]] },
  grandpa: { pace: .94, v: [["bm_fable", .9], ["bm_lewis", 1], ["bm_daniel", .9], ["bm_george", .9]] },
  big: { pace: .95, v: [["am_fenrir", .8], ["am_puck", .85], ["am_liam", .85], ["bm_lewis", .95]] },
};
const PACE = { "3-4": .77, "5-6": .83, "7-8": .9, "9-10": .95 };

// How easy two voices are to tell apart over road noise: one base-36 letter for each voice listed earlier.
// 4 is the same voice again, z is as different as they come. Made by tools/voice-review/apart.py.
const APART = {
  "af_heart|1": "",
  "af_sarah|1.2": "g",
  "bf_isabella|1.13": "i9",
  "af_jessica|1.13": "h6a",
  "af_aoede|1.2": "eaeb",
  "bf_alice|1.06": "icadg",
  "am_eric|1.35": "h9dcae",
  "am_fenrir|1.35": "idhfdia",
  "af_sky|1.2": "gcfbaib7",
  "bm_george|1.27": "jiikihdbf",
  "bf_emma|1.27": "j878cdceej",
  "af_kore|1.35": "ecge9ha89fc",
  "af_aoede|1.27": "g8ca5fcdcj99",
  "af_sarah|1.27": "i5a8aebddj7b8",
  "bf_emma|1": "glklkgkihfmjln",
  "af_kore|1": "lqsrnonjlksnpsj",
  "af_river|1": "hkkljkkhhfljlneh",
  "af_sky|1": "jomnnomihjnloqheh",
  "af_aoede|1": "glnlhnkgghmijnfhdf",
  "am_michael|1": "rvwwuxtrrrwsvwpmqmp",
  "am_eric|1": "koppnnlkkiqmpqifghjm",
  "am_puck|1": "svvuuwurrrvtvvrlpnqgn",
  "bm_george|1": "nsssqrpnmjsostmfjillfk",
  "am_liam|1": "ptttstrppntruuoklknhjfh",
  "bf_isabella|0.85": "gnlmllmjjioknodjfjgohpjn",
  "bf_lily|0.9": "innmlllijhpknpehgjhohpjp7",
  "bf_emma|0.9": "ipoommnlliqmoqbhfhhnfpim89",
  "bf_alice|0.85": "fmlmjiljhhojlndigkgqjqjoaab",
  "bm_fable|0.9": "swwwvwwtttxuwwrmqnrfnelhmnll",
  "bm_lewis|1": "vxvwwwwwwuvvwwwrwtxntlonuusui",
  "bm_daniel|0.9": "txwwxwwtsrxvyxqmpnqglffjnmnpfk",
  "bm_george|0.9": "qvvutvtppnvsvxpinknhiiaglkklin9",
  "am_fenrir|0.8": "txxwxxxuttxvyysmqnphmfkhpoopdibe",
  "am_puck|0.85": "vxwwxxxwwvwwxxvptrtiqgpirrrtghhka",
  "am_liam|0.85": "txxwxwxuutxwyysnroqgmglhpoprejbe6c",
  "bm_lewis|0.95": "vxuwwwwwwvwwwwwswuxotmppuuutj6jnjik",
};
const APART_ORDER = Object.keys(APART);
function apart(a, b) { // each is [voice, pitch]
  let [i, j] = [a, b].map(([v, p]) => { const k = APART_ORDER.indexOf(v + "|" + p); return k < 0 ? APART_ORDER.findIndex(x => x.startsWith(v + "|")) : k; });
  if (i < 0 || j < 0) return 20; // a voice from an older story that is no longer in use: call it average
  if (i < j) [i, j] = [j, i];
  return i === j ? 0 : parseInt(APART[APART_ORDER[i]][j], 36);
}

// How a line can be said. Claude picks one for every line; server/voices.py turns it into settings for the expressive voices.
// The number is the talking speed for the voices on this device, which can't do more than that.
const FEELINGS = { warm: 1, happy: 1.03, excited: 1.08, playful: 1.03, proud: .98, curious: 1, surprised: 1.05, gentle: .95, sleepy: .88, sad: .9, worried: 1, scared: 1.05, grumpy: .97, angry: 1.04, confused: .96, mysterious: .92, whispering: .95, shouting: 1.03, relieved: .96 };
const FEELING_WORDS = [["whispering", /whisper|hush|secret/], ["shouting", /shout|yell|call|loud|bellow|roar/], ["excited", /excit|thrill|eager|cheer|triumph|delight|joyful/], ["sleepy", /sleep|drows|yawn|tired/], ["scared", /scar|afraid|fear|fright|terrif|panic/],
  ["worried", /worr|anxi|nerv|unsure|shy|hesita|embarrass/], ["angry", /angr|furious|cross|mad\b/], ["grumpy", /grump|annoy|sulk|stubborn|bored/], ["sad", /sad|lonely|disappoint|cry|tear|sorry|guilt/], ["surprised", /surpris|amaz|astonish|shock|gasp/], ["mysterious", /myster|spook|suspens|tense|ominous|sly/],
  ["relieved", /reliev|relief/], ["confused", /confus|puzzl/], ["curious", /curio|wonder|thought|interest/], ["proud", /proud|brave|determin|confident|bold|firm/], ["gentle", /gentl|soft|calm|kind|tender|sooth|quiet|cosy|cozy|patient/], ["playful", /play|teas|silly|cheek|funny|mischie|giggl/], ["happy", /happy|glad|joy|pleas|laugh/]];
const feelingOf = f => { f = String(f || "").toLowerCase().trim(); return Object.hasOwn(FEELINGS, f) ? f : FEELING_WORDS.find(([, re]) => re.test(f))?.[0] || "warm"; };

// Words the writer may use for a kind that isn't on the list, and where to look when a kind has run out of voices.
const KIND_WORDS = [["grandma", /grandma|grandmother|granny|\bnan(a|ny)?\b|old (woman|lady)/], ["grandpa", /grand(pa|dad|father)|wizard|old man/], ["girl", /girl|daughter|sister|princess/], ["boy", /boy|\bson\b|brother|prince/],
  ["big", /big|giant|troll|ogre|monster|dragon|\bbear\b|deep/], ["tiny", /tiny|small|little|baby|fairy|mouse|creature/], ["woman", /woman|lady|mother|\bmum|\bmom|\baunt|queen/], ["man", /man\b|father|\bdad|uncle|\bking\b|villain|robot/]];
const kindOf = k => { k = String(k || "").toLowerCase().trim(); return Object.hasOwn(KINDS, k) ? k : KIND_WORDS.find(([, re]) => re.test(k))?.[0] || "woman"; };
const NEXT_KIND = { girl: ["tiny", "boy"], boy: ["girl", "tiny"], tiny: ["girl", "boy"], woman: ["grandma"], man: ["grandpa", "big"], grandma: ["woman"], grandpa: ["man", "big"], big: ["grandpa", "man"] };

// Called again on every new line of a story, on a freshly read cast. Each choice depends only on the voices already set and the
// characters listed earlier, so nobody changes voice halfway. Among a kind's free voices, it takes the one least like any other in the story.
function castVoices(story) {
  story.narrator ||= { voice: "af_heart", pitch: 1 };
  const taken = [story.narrator, ...story.cast].filter(c => c.voice).map(c => [c.voice, c.pitch ??= 1]);
  taken.push(...Object.values(story.voices || {})); // a series: keep these for characters who haven't come up yet
  const nearest = e => Math.min(...taken.map(t => apart(e, t))), free = ([v]) => !taken.some(t => t[0] === v);
  for (const c of story.cast) {
    if (c.voice) continue;
    const kind = kindOf(c.kind), pools = [[kind], NEXT_KIND[kind], Object.keys(KINDS)].map(ks => ks.flatMap(k => KINDS[k].v));
    const from = pools.map(p => p.filter(free)).find(p => p.length) || pools[0];
    const pick = from.reduce((best, e) => nearest(e) > nearest(best) ? e : best);
    [c.voice, c.pitch] = pick;
    taken.push(pick);
  }
}
