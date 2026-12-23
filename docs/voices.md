# How the voices were chosen

Everything here is a measurement by software. Nobody listened to the clips as part of this review, so treat it as a good first pass and use `voices.html` to check with your own ears.

## In short

- **Narrator: af_heart.** It has the best automatic quality score of all 28 voices (4.52), made no recognition errors in clean audio, and has the best published grade (A). It loses 2.4% of its words in road noise and stays steady when shifted.
- **The old "big" voice, am_onyx, is out.** At its natural pitch it lost 10.6% of its words in road noise, and 11.6% shifted down 5%. Most other voices lose 1 to 5%.
- **Children are pitched up further on male voices** (27 to 35%) than on female ones (6 to 20%). Boys come from am_eric, am_fenrir, bm_george and af_sky.
- **Casting now picks for contrast.** The closest two voices in a cast of different kinds score 1.04 apart on average, against 0.87 with the old pools and rule (see "Casting").

## Method

1. All 28 American and British voices of Kokoro v1.0. The ten that were missing came from the official release. Their contents match the published `.pt` files byte for byte, and those match the short checksums in its VOICES.md.
2. Twelve lines (`tools/voice-review/lines.json`): narration, an excited child, a gentle grandparent, a gruff giant, a whisper, questions. That is 207 words for each voice and pitch.
3. Every voice said every line at ten pitches from 0.8 to 1.35: 3,360 clips, at the speed used for ages 5 to 6. The clips were made by this site's own `engine.js` and model, run in Node, with the same pitch shift and loudness steps as in the browser.
4. For each clip:
   - **Pitch**: median, and the spread from the 10th to the 90th percentile in semitones, a rough sign of how lively the delivery is (Praat).
   - **WER**: word errors when Whisper large-v3-turbo writes down the clean clip.
   - **WER in road noise**: word errors for the much smaller Whisper base.en, with synthetic low rumble as loud as the voice.
   - **UTMOS**: an automatic guess at how natural listeners would find it, from 1 to 5.
   - **Damage**: clipped samples (none in any clip) and the largest jump between neighbouring samples. bm_fable stood out here, with jumps in most lines: a sign of very sharp consonants.
   - **Voice print**: a speaker embedding (ECAPA) for the clean clip and for the noisy one.

## All 28 voices at natural pitch

Grade is the one published by Kokoro's author. It rates the training material, not these clips.

| Voice | Grade | Pitch (Hz) | Range (st) | Words/min | WER % | WER in road noise % | UTMOS | Used as |
|---|---|---|---|---|---|---|---|---|
| af_alloy | C | 145 | 7.7 | 198 | 0.0 | 5.3 | 4.40 | not used |
| af_aoede | C+ | 176 | 8.1 | 201 | 0.0 | 2.4 | 4.45 | girl (1.2), tiny (1.27), woman (1) |
| af_bella | A- | 201 | 6.6 | 185 | 0.0 | 4.8 | 4.31 | not used |
| af_heart | A | 200 | 7.5 | 196 | 0.0 | 2.4 | 4.52 | narrator (1) |
| af_jessica | D | 206 | 8.5 | 220 | 0.5 | 1.9 | 4.45 | girl (1.13) |
| af_kore | C+ | 147 | 11.1 | 190 | 0.0 | 2.9 | 4.51 | tiny (1.35), woman (1) |
| af_nicole | B- | 155 | 10.3 | 123 | 0.0 | 1.9 | 3.15 | not used |
| af_nova | C | 158 | 7.5 | 207 | 0.5 | 3.4 | 4.50 | not used |
| af_river | D | 175 | 6.0 | 219 | 0.0 | 1.4 | 4.43 | woman (1) |
| af_sarah | C+ | 195 | 10.4 | 194 | 0.0 | 1.0 | 4.51 | girl (1.2), tiny (1.27) |
| af_sky | C- | 155 | 9.1 | 199 | 0.0 | 1.4 | 4.45 | boy (1.2), woman (1) |
| am_adam | F+ | 116 | 9.7 | 202 | 0.0 | 1.4 | 4.47 | not used |
| am_echo | D | 108 | 9.5 | 197 | 0.0 | 4.8 | 4.43 | not used |
| am_eric | D | 156 | 10.3 | 219 | 0.0 | 1.9 | 4.44 | boy (1.35), man (1) |
| am_fenrir | C+ | 132 | 12.4 | 193 | 0.0 | 1.0 | 4.48 | boy (1.35), big (0.8) |
| am_liam | D | 125 | 10.8 | 212 | 0.0 | 2.4 | 4.45 | man (1), big (0.85) |
| am_michael | C+ | 117 | 8.5 | 172 | 0.0 | 2.9 | 4.37 | man (1) |
| am_onyx | D | 86 | 5.7 | 209 | 0.0 | 10.6 | 4.37 | not used |
| am_puck | C+ | 110 | 10.6 | 205 | 0.0 | 3.4 | 4.48 | man (1), big (0.85) |
| am_santa | D- | 168 | 14.5 | 173 | 0.0 | 1.4 | 3.78 | not used |
| bf_alice | D | 217 | 10.6 | 191 | 1.0 | 1.9 | 4.30 | girl (1.06), grandma (0.85) |
| bf_emma | B- | 182 | 5.7 | 205 | 0.0 | 1.0 | 4.40 | tiny (1.27), woman (1), grandma (0.9) |
| bf_isabella | C | 204 | 6.1 | 200 | 0.0 | 1.4 | 4.40 | girl (1.13), grandma (0.85) |
| bf_lily | D | 188 | 10.1 | 192 | 0.5 | 1.4 | 4.36 | grandma (0.9) |
| bm_daniel | D | 125 | 7.7 | 202 | 0.0 | 1.4 | 4.26 | grandpa (0.9) |
| bm_fable | C | 120 | 11.3 | 204 | 0.0 | 3.4 | 4.32 | grandpa (0.9) |
| bm_george | C | 141 | 9.1 | 168 | 0.0 | 1.9 | 4.31 | boy (1.27), man (1), grandpa (0.9) |
| bm_lewis | D+ | 89 | 10.5 | 174 | 0.0 | 2.4 | 4.13 | grandpa (1), big (0.95) |

## The pools

A shifted voice was kept only if it made at most 2% errors in clean audio and at most 6.5% in road noise, with a UTMOS of 3.9 or more. Each pool mixes voices that differ in pitch, accent and voice print.

| Kind | Voice | Pitch shift | Pitch (Hz) | WER % | WER in road noise % | UTMOS |
|---|---|---|---|---|---|---|
| girl | af_sarah | 1.2 | 232 | 1.0 | 3.4 | 4.22 |
| girl | bf_isabella | 1.13 | 230 | 0.0 | 1.4 | 4.26 |
| girl | af_jessica | 1.13 | 233 | 0.0 | 3.9 | 4.10 |
| girl | af_aoede | 1.2 | 213 | 0.0 | 4.8 | 4.29 |
| girl | bf_alice | 1.06 | 230 | 1.0 | 2.4 | 4.23 |
| boy | am_eric | 1.35 | 208 | 1.0 | 3.9 | 4.20 |
| boy | am_fenrir | 1.35 | 181 | 0.0 | 2.4 | 4.05 |
| boy | af_sky | 1.2 | 187 | 0.0 | 1.4 | 4.37 |
| boy | bm_george | 1.27 | 180 | 0.0 | 3.4 | 4.02 |
| tiny | af_sarah | 1.27 | 243 | 1.4 | 5.8 | 3.99 |
| tiny | af_aoede | 1.27 | 225 | 0.0 | 4.8 | 4.05 |
| tiny | bf_emma | 1.27 | 232 | 0.0 | 2.9 | 3.92 |
| tiny | af_kore | 1.35 | 199 | 0.0 | 6.3 | 4.15 |
| woman | af_aoede | 1 | 176 | 0.0 | 2.4 | 4.45 |
| woman | af_sky | 1 | 155 | 0.0 | 1.4 | 4.45 |
| woman | bf_emma | 1 | 182 | 0.0 | 1.0 | 4.40 |
| woman | af_kore | 1 | 147 | 0.0 | 2.9 | 4.51 |
| woman | af_river | 1 | 175 | 0.0 | 1.4 | 4.43 |
| man | am_eric | 1 | 156 | 0.0 | 1.9 | 4.44 |
| man | bm_george | 1 | 141 | 0.0 | 1.9 | 4.31 |
| man | am_michael | 1 | 117 | 0.0 | 2.9 | 4.37 |
| man | am_puck | 1 | 110 | 0.0 | 3.4 | 4.48 |
| man | am_liam | 1 | 125 | 0.0 | 2.4 | 4.45 |
| grandma | bf_isabella | 0.85 | 174 | 0.0 | 1.0 | 4.33 |
| grandma | bf_alice | 0.85 | 183 | 0.5 | 2.4 | 4.24 |
| grandma | bf_emma | 0.9 | 164 | 0.0 | 1.0 | 4.36 |
| grandma | bf_lily | 0.9 | 171 | 0.5 | 1.9 | 4.31 |
| grandpa | bm_george | 0.9 | 127 | 0.0 | 1.9 | 4.15 |
| grandpa | bm_fable | 0.9 | 108 | 0.0 | 3.9 | 4.33 |
| grandpa | bm_lewis | 1 | 89 | 0.0 | 2.4 | 4.13 |
| grandpa | bm_daniel | 0.9 | 112 | 0.0 | 1.4 | 4.15 |
| big | am_fenrir | 0.8 | 107 | 0.5 | 2.4 | 4.40 |
| big | am_puck | 0.85 | 95 | 0.0 | 4.3 | 4.42 |
| big | am_liam | 0.85 | 105 | 0.0 | 2.9 | 4.22 |
| big | bm_lewis | 0.95 | 84 | 0.0 | 6.3 | 4.07 |

Left out, and why:

- af_bella and af_nova: the closest matches to the narrator (similarity 0.57 and 0.55 in clean audio; the middle of all pairs is 0.14). af_bella also falls to a UTMOS of 3.98 at 1.13, where it used to play girls.
- am_onyx and am_echo: too many words lost in road noise when used as a deep voice.
- af_nicole (UTMOS 3.15, 123 words a minute) and am_santa (3.78): lowest quality scores.
- am_adam: measured well, but its published grade is the lowest of all (F+), and other voices do the same job.
- af_alloy: usable, but it loses more in road noise (5.3%) than the other women.

No kinds were added. A villain or a robot would use the same voices as "man" or "big", and am_santa did not score well enough for a part of its own. Unlisted kinds are matched by their words ("a little girl" is a girl, "wise old woman" is a grandma), and anything else becomes a woman.

## Casting

`castVoices` in `voices.js` gives each new character the free voice in its pool that is furthest from everyone already in the story, narrator included. The distance is (1 - voice print similarity in road noise) + (pitch difference in octaves, at most 1). It is worked out ahead of time and stored as a small table. This weighting is a judgement, not a tested model of hearing.

For scale: two clips of the same voice have a similarity of about 0.75 in road noise, and two different voices about 0.08.

Old and new casting on the same 6,000 made-up casts of two to four characters (the old pitch of 0.93 was not measured, so 0.95 stands in for it):

| | Closest pair, average | Closest pair, worst case | Most alike pair, average similarity |
|---|---|---|---|
| Different kinds, old | 0.87 | 0.82 | 0.34 |
| Different kinds, new | 1.04 | 0.73 | 0.20 |
| Kinds may repeat, old | 0.89 | 0.53 | 0.27 |
| Kinds may repeat, new | 1.05 | 0.37 | 0.20 |

The average is better, but the rare worst case is not: each choice is final, so a late character can be left with a voice close to an earlier one. Several children or tiny creatures together are the hardest. Average UTMOS of the characters fell slightly (4.27 to 4.21 with different kinds), because children are shifted further.

`node tools/voice-review/check-cast.mjs` checks 100,000 random casts: no voice is used twice, and nobody changes voice as a script streams in or in the next episode.

## Expressive voices

On the GPU, ZONOS3-Mini speaks in the voice of each Kokoro character. `server/prints.json` holds a voice print for every voice and pitch the cast can use. They were made from Kokoro speech, not from recordings of people.

Each feeling in `FEELINGS` (`server/voices.py`) mixes emotion settings with pace, loudness, whispering and liveliness. ZONOS3's own figures say its "angry" and "scared" are hard to recognise by emotion alone, so those lean on the rest. Tuning used five voices and three neutral sentences for each feeling:

- **Clear:** across two stories written by Claude Haiku (116 pieces, 10 minutes), a recogniser got 1.3% of words wrong, mostly spelling such as "Goodnight".
- **Different:** in the first round of tuning, "surprised" was 6 semitones above a neutral reading and "whispering" nearly 4 below, with a third less voicing. The highest feelings were turned down after that.
- **The same person:** a voice-print check matched the lines to the right one of the five characters in every feeling but one, "sad", which was then made milder.
- **Weakest:** "gentle", "warm" and "relieved" are close to a neutral reading, and depend mostly on the words.

## Limits

- No human listening. UTMOS was trained on adult speech, so it may mark down any childlike voice, and it cannot tell whether a character is charming or right for the part.
- One recogniser error is about 0.5%, so differences of a point or two mean little.
- The road noise is synthetic and as loud as the voice. It is good for comparing voices, not for predicting a real car.
- Voice prints also react to the pitch shift itself, so shifted voices look a little more alike than their originals.
- The clips were made on an NVIDIA card with the site's model. The browser's graphics path can differ slightly.

## Doing it again

The scripts are in `tools/voice-review`; each one says at the top what it needs. In order: `jobs.mjs`, `synth.mjs`, `measure.py`, `report.py`, `apart.py`, then `samples.mjs` for the clips in `voices.html`. After changing `KINDS`, run `apart.py`, `samples.mjs` and `check-cast.mjs` again.
