# The voices

Everything here was measured by software. Nobody listened to the voices as part of it, so use **Voices** on the front page to judge with your own ears.

## How they were made

1. **Starting points:** blends of two synthetic voices each, from speech made with Kokoro-82M. No recordings of people were used here.
2. **Design:** ZONOS3-Mini spoke a short passage from each blend with its voice controls turned up: age, pitch, texture (soft, husky, raspy, deep) and accent.
3. **Voice print:** ZONOS3 turned that passage into a voice of its own, 192 numbers in `server/prints.json`. That is all the server uses.

44 candidates were made. 38 are in `voices.js`.

## How they were tested

Each candidate said three sentences in three feelings (warm, excited, whispering).

- **Clear:** a recogniser (Whisper large-v3-turbo) got every word right for 43 of the 44.
- **Different:** a speaker recogniser compared them all. Together with pitch, that gives `APART` in `voices.js`, which `castVoices` uses to pick the voice that stands out most from the others in a story.
- **Accents:** an accent recogniser heard British, American, Australian (Bruce) and Indian (Arjun). Irish, Scottish and Welsh were tried too, but it mostly heard British, so those voices are listed as British or without an accent.
- **Dropped:** voices too much like another one, and two boys who sounded like men.

The samples are made by `tools/samples.mjs`. Whisper small heard 145 of the 152 as written, not counting small differences; the rest were mostly spelling ("slow coach").

## Feelings

Each feeling in `FEELINGS` (`server/voices.py`) mixes emotion settings with pace, loudness, whispering and liveliness. ZONOS3's own figures say its "angry" and "scared" are hard to recognise by emotion alone, so those lean on the rest. "Gentle", "warm" and "relieved" are close to a neutral reading, and depend mostly on the words.

## Adding a voice

It needs a line in `VOICES`, its 192 numbers in `server/prints.json` under the same key, and a row in `APART` (a letter from 1 to z for each earlier voice; k is average). Then run `sh server/deploy.sh` and `node tools/samples.mjs <key>`.
