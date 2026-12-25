// Who can play what. Every voice was made with ZONOS3-Mini, the model that speaks them on the voice server; see docs/voices.md.
// The names are the keys of server/prints.json, which holds what the server needs to speak as each one.
const VOICES = {
  clara: { name: "Clara", kind: "woman", about: "Warm and easy, American" },
  rosalind: { name: "Rosalind", kind: "woman", about: "Soft and clear, British" },
  willa: { name: "Willa", kind: "woman", about: "Bright and lively, American" },
  isla: { name: "Isla", kind: "woman", about: "Cheerful, British" },
  nell: { name: "Nell", kind: "woman", about: "Steady and kind, British" },
  ivy: { name: "Ivy", kind: "woman", about: "Light and gentle, British" },
  zadie: { name: "Zadie", kind: "woman", about: "Low and husky, American" },
  naomi: { name: "Naomi", kind: "woman", about: "Deep and calm, American" },
  theo: { name: "Theo", kind: "man", about: "Soft and friendly, American" },
  edmund: { name: "Edmund", kind: "man", about: "Classic storyteller, British" },
  marcus: { name: "Marcus", kind: "man", about: "Deep and smooth, American" },
  jasper: { name: "Jasper", kind: "man", about: "Lively, American" },
  hugh: { name: "Hugh", kind: "man", about: "Low and dry, British" },
  ned: { name: "Ned", kind: "man", about: "Easygoing, British" },
  bruce: { name: "Bruce", kind: "man", about: "Sunny, Australian" },
  arjun: { name: "Arjun", kind: "man", about: "Bright and clear, Indian" },
  poppy: { name: "Poppy", kind: "girl", about: "Bubbly" },
  hazel: { name: "Hazel", kind: "girl", about: "Clear, British" },
  june: { name: "June", kind: "girl", about: "A little husky" },
  nora: { name: "Nora", kind: "girl", about: "Neat and quick, British" },
  tilly: { name: "Tilly", kind: "girl", about: "Soft and shy" },
  sam: { name: "Sam", kind: "boy", about: "Open and eager" },
  otis: { name: "Otis", kind: "boy", about: "A bit scratchy" },
  alfie: { name: "Alfie", kind: "boy", about: "Bright and cheeky" },
  benji: { name: "Benji", kind: "boy", about: "Husky and low for his age" },
  pippin: { name: "Pippin", kind: "tiny", about: "Small and sharp" },
  dot: { name: "Dot", kind: "tiny", about: "High and sweet" },
  fizz: { name: "Fizz", kind: "tiny", about: "The highest, very lively" },
  nettle: { name: "Nettle", kind: "tiny", about: "High and scratchy" },
  bea: { name: "Nana Bea", kind: "grandma", about: "Soft and kindly, British" },
  opal: { name: "Opal", kind: "grandma", about: "Crackly, American" },
  edith: { name: "Edith", kind: "grandma", about: "Low and wise, British" },
  joe: { name: "Grandpa Joe", kind: "grandpa", about: "Gravelly, American" },
  wilfred: { name: "Wilfred", kind: "grandpa", about: "Gentle and old, British" },
  barnaby: { name: "Barnaby", kind: "grandpa", about: "Lively old man, British" },
  boulder: { name: "Boulder", kind: "big", about: "The deepest" },
  grumble: { name: "Grumble", kind: "big", about: "Deep and rough" },
  mossy: { name: "Mossy", kind: "big", about: "Deep and breathy" },
};
// The kinds of character. pace is how fast they talk. say holds sample lines, written the way Claude writes a script: each
// voice of the kind has them in voices/<voice>-<number>.mp3, made by tools/samples.mjs.
const KINDS = {
  woman: { title: "Women", pace: 1, say: [["warm", "Every evening, when the lamps came on, the little ferry set off across the bay."], ["excited", "Quick, everyone, look up! The kites are flying all by themselves!"], ["whispering", "Hush now. Something is moving behind the garden wall."], ["sad", "The nest was empty. She had looked forward to this day all winter."]] },
  man: { title: "Men", pace: 1, say: [["warm", "Every evening, when the lamps came on, the little ferry set off across the bay."], ["excited", "Quick, everyone, look up! The kites are flying all by themselves!"], ["mysterious", "And there, in the wet sand, was a footprint as long as a rowing boat."], ["relieved", "Oh, thank goodness. There you are, safe and sound."]] },
  girl: { title: "Girls", pace: 1, say: [["curious", "Why does the snail carry its house? Doesn't it ever want to leave it at home?"], ["excited", "It worked! It really, truly worked! Do it again!"], ["scared", "I... I think it moved. Please don't let go of my hand."], ["proud", "I did it all by myself, and I only fell off twice."]] },
  boy: { title: "Boys", pace: 1, say: [["curious", "What if the moon is just a very big torch? Who turns it on?"], ["excited", "It worked! It really, truly worked! Do it again!"], ["worried", "I told everyone I could swim. I can't. Not even a little bit."], ["playful", "Bet you can't catch me! Slowcoach, slowcoach!"]] },
  tiny: { title: "Small creatures", pace: 1, say: [["playful", "Nobody ever looks inside the teapot. That's why I live there!"], ["scared", "Giants! The giants are coming! Everybody hide!"], ["whispering", "Shh. I have a secret, and it's nearly as big as me."], ["proud", "I carried that crumb the whole way home."]] },
  grandma: { title: "Grandmothers", pace: .94, say: [["gentle", "Come and sit by me, my love. Some questions need a warm blanket."], ["playful", "I may be old, but I can still beat you to the gate."], ["surprised", "Good heavens! There's a duck in my knitting basket!"], ["sleepy", "Goodnight, little one. The stars will keep watch now."]] },
  grandpa: { title: "Grandfathers", pace: .94, say: [["gentle", "Take your time. The best paths are the slow ones."], ["mysterious", "Long ago, before the bridge was built, something lived under this hill."], ["grumpy", "Who has been eating my gooseberries? Speak up!"], ["happy", "Ha! You've got it! I knew you would."]] },
  big: { title: "Big creatures", pace: .95, say: [["gentle", "Don't be afraid. I only look like a mountain."], ["grumpy", "I was asleep. For a hundred years. And you rang a bell."], ["shouting", "Hold on tight! I'm standing up!"], ["sad", "Everyone runs away before I can say hello."]] },
};
const PACE = { "3-4": .77, "5-6": .83, "7-8": .9, "9-10": .95 };

// How easy two voices are to tell apart, measured from their speech and pitch: one base-36 letter for each voice listed earlier.
const APART = "- e 8c h8g gah8 e8bc9 jljjgl jomjgoc qostprpn oooljolij stuwsutqel oppsoqki9el ssttrtsqlfil poqpnpombcjce ppqpnpmlbak9g8 ploolnljgekeojg injqniqrwuvswxvu ijfolepsutusuutsa iieomhoruuvuvuvsb9 kokrojptvvvtwxvu66d jlhpmhoqvuwswyvr5bc7 kmhpmhpruswrvwtr5cd85 jmipnioqvtwsxvvs6b7b75 knjpniqsuvvuwxwt76d5868 hkhqnhpsuuvsvvur5aa66668 hkgolgpquvvsvvus6ac876985 psputovwwywvyzxy8gg9acebbb ruqttpuvwzxwyyxydimdfejegd6 pqosrmsvvywwyzxv8eg7a7b89879 i9jbafklnmtntoomopoqooopnntur lnlmjllhkkpkrnllrrrtqrrrrquvti nfnffjihmiokqlkjssrusrrusrxwvak psrsqsqogkekkiikuvuvutuvutvvvqno rpspmronhaihacbiyxxyxwyzxxzyyplki posqnqpnjkpjniikvxxwuvxyuvwxyoplgf uxuvuvxtpsmsnqpuwxxwvxxxxvvuxvutfrp uwuvtutpkngmkkkqvwwuvwwvvuutvupq9lm9 sutwsvuqmnlnijlovvvvuwxxvvwvytrqflhce".split(" "), ORDER = Object.keys(VOICES);
function apart(a, b) { let i = ORDER.indexOf(a), j = ORDER.indexOf(b); if (i < j) [i, j] = [j, i]; return i === j ? 0 : parseInt(APART[i][j], 36); }

// How a line can be said. Claude picks one for every line; server/voices.py turns it into settings for the expressive voices.
const FEELINGS = ["warm", "happy", "excited", "playful", "proud", "curious", "surprised", "gentle", "sleepy", "sad", "worried", "scared", "grumpy", "angry", "confused", "mysterious", "whispering", "shouting", "relieved"];
const FEELING_WORDS = [["whispering", /whisper|hush|secret/], ["shouting", /shout|yell|call|loud|bellow|roar/], ["excited", /excit|thrill|eager|cheer|triumph|delight|joyful/], ["sleepy", /sleep|drows|yawn|tired/], ["scared", /scar|afraid|fear|fright|terrif|panic/],
  ["worried", /worr|anxi|nerv|unsure|shy|hesita|embarrass/], ["angry", /angr|furious|cross|mad\b/], ["grumpy", /grump|annoy|sulk|stubborn|bored/], ["sad", /sad|lonely|disappoint|cry|tear|sorry|guilt/], ["surprised", /surpris|amaz|astonish|shock|gasp/], ["mysterious", /myster|spook|suspens|tense|ominous|sly/],
  ["relieved", /reliev|relief/], ["confused", /confus|puzzl/], ["curious", /curio|wonder|thought|interest/], ["proud", /proud|brave|determin|confident|bold|firm/], ["gentle", /gentl|soft|calm|kind|tender|sooth|quiet|cosy|cozy|patient/], ["playful", /play|teas|silly|cheek|funny|mischie|giggl/], ["happy", /happy|glad|joy|pleas|laugh/]];
const feelingOf = f => { f = String(f || "").toLowerCase().trim(); return FEELINGS.includes(f) ? f : FEELING_WORDS.find(([, re]) => re.test(f))?.[0] || "warm"; };

// Words the writer may use for a kind that isn't on the list, and where to look when a kind has run out of voices.
const KIND_WORDS = [["grandma", /grandma|grandmother|granny|\bnan(a|ny)?\b|old (woman|lady)/], ["grandpa", /grand(pa|dad|father)|wizard|old man/], ["girl", /girl|daughter|sister|princess/], ["boy", /boy|\bson\b|brother|prince/],
  ["big", /big|giant|troll|ogre|monster|dragon|\bbear\b|deep/], ["tiny", /tiny|small|little|baby|fairy|mouse|creature/], ["woman", /woman|lady|mother|\bmum|\bmom|\baunt|queen/], ["man", /man\b|father|\bdad|uncle|\bking\b|villain|robot/]];
const kindOf = k => { k = String(k || "").toLowerCase().trim(); return Object.hasOwn(KINDS, k) ? k : KIND_WORDS.find(([, re]) => re.test(k))?.[0] || "woman"; };
const NEXT_KIND = { girl: ["tiny", "boy"], boy: ["girl", "tiny"], tiny: ["girl", "boy"], woman: ["grandma"], man: ["grandpa", "big"], grandma: ["woman"], grandpa: ["man", "big"], big: ["grandpa", "man"] };

// Called again on every new line of a story, on a freshly read cast. Each choice depends only on the voices already set and the
// characters listed earlier, so nobody changes voice halfway. Among a kind's free voices, it takes the one least like any other
// in the story. off lists the voices the listener doesn't want; if that leaves a kind empty, a related kind steps in.
function castVoices(story, off = []) {
  story.narrator ||= { voice: "clara" };
  const taken = [story.narrator, ...story.cast].map(c => c.voice).filter(Boolean);
  taken.push(...Object.values(story.voices || {})); // a series: keep these for characters who haven't come up yet
  const nearest = v => Math.min(...taken.map(t => apart(v, t))), all = ORDER.filter(v => !off.includes(v)), of = ks => all.filter(v => ks.includes(VOICES[v].kind));
  for (const c of story.cast) {
    if (c.voice) continue;
    const kind = kindOf(c.kind), pools = [of([kind]), of(NEXT_KIND[kind]), all, ORDER];
    const from = pools.map(p => p.filter(v => !taken.includes(v))).find(p => p.length) || ORDER;
    c.voice = from.reduce((best, v) => nearest(v) > nearest(best) ? v : best); taken.push(c.voice);
  }
}
// Stories from before December 2026 have voices of another model. Their finished audio still plays; to voice anything new, each gets one of these.
function modernVoice({ voice, pitch = 1 }) {
  if (VOICES[voice]) return voice; if (voice === "af_heart") return "clara";
  const f = voice[1] === "f", kind = pitch > 1.25 ? "tiny" : pitch > 1.02 ? f ? "girl" : "boy" : pitch < .87 ? f ? "grandma" : "big" : pitch < .97 ? f ? "grandma" : "grandpa" : f ? "woman" : "man";
  const of = ORDER.filter(v => VOICES[v].kind === kind && v !== "clara"); return of[[...voice].reduce((s, c) => s * 7 + c.charCodeAt(0), 0) % of.length];
}
