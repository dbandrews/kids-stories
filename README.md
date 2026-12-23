# Story theatre

Type an idea, and Claude writes a children's story while [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) reads it aloud in your browser, with a different voice for each character.

**Open it: https://dbandrews.github.io/kids-stories/**

It is a static site with no build step. The voices run on your own device, or much faster on a small GPU in your own Modal account if you connect one.

## Using it

1. Open the site and let the voices download (about 105 MB, once per device).
2. Press **Settings** and paste an [Anthropic API key](https://platform.claude.com/settings/keys). Stories are billed to that key.
3. Type an idea, press **Say your idea** and speak it, or leave it blank for a surprise, and press **Make a story**.

It starts reading the opening while the rest is still being written. Chrome or Edge on a computer with a graphics chip is fastest.

### Your key

The key is kept in your browser and sent only to `api.anthropic.com`. Browser storage is shared by every site on the same `github.io` account, so use a separate key with a low spend limit, or choose to keep it for one tab only.

### Speaking the idea

Chrome, Edge and Safari use the browser's own speech recognition; some, Chrome among them, send the recording to their maker. Firefox has none that works everywhere, so there the page records, and your own GPU turns it into text with [Whisper](https://github.com/openai/whisper). That needs the fast voices below.

## Sound effects

Claude places the sounds while it writes, as lines in the script such as `SOUND: owl hooting` or `BACKGROUND: gentle rain`. Everything after that is plain code in `sounds.js`: it searches the library for each one, plays it just before its line, lowers it while someone speaks, and joins all the pieces into one track. The same script always gives the same audio.

To change them, open a finished story and press **Sounds**: search the library, listen, and add, swap or remove. They can also be switched off under **Change**.

The library has 512 public-domain recordings from [FSD50K](https://zenodo.org/records/4060432) (see `sounds/credits.txt`) and 9 made by `tools/sounds/extras.py`. An audio model picked the recordings that best match their names; nobody has listened to them all. To add more, edit `tools/sounds/wanted.txt` and run `tools/sounds/build.py`, then `extras.py`.

## Voices

All 28 American and British Kokoro voices were measured, and the cast was picked from those numbers, not by ear. See [docs/voices.md](docs/voices.md), or [listen to them](https://dbandrews.github.io/kids-stories/voices.html).

## Fast, expressive voices (optional)

`server/voices.py` voices stories on an L4 GPU at [Modal](https://modal.com) with [ZONOS3-Mini](https://huggingface.co/Zyphra/ZONOS3-Mini), which can act. Claude gives every line of the script one of 19 feelings, such as `Pip (scared): I... I think it moved.`, and the server turns that into settings for the voice. Each character is a ZONOS3 version of its Kokoro voice, so it stays the same person; voices made on the device can't act. With the Modal CLI signed in:

    sh server/deploy.sh

The first deploy builds the voice engine, which takes about 20 minutes. Up to 16 lines are voiced at once, and Kokoro takes over any line that comes out garbled. It prints a private link. Open that once in each browser that should use the GPU, or press **Connect the fast voices** on the page and paste it. A private window forgets it when closed. It holds the address and the code, so keep it to yourself; both are also in `.env.voices`, which git ignores. Delete that file and deploy again to get new ones. To go back to the device's own voices, open the site with `#voices=off` at the end of the address.

- Opening the site wakes the GPU, and it goes back to sleep five minutes after the last request. You pay Modal while it is awake.
- `routing_region` and `compute_region` are set to the US west coast. Change them to somewhere near you: distance matters more than the size of the GPU.
- If the GPU can't be reached, the page uses the device's own voices.

Measured in western North America and a stand-in for Claude that starts after 0.6 s: with Firefox and the GPU awake, the first word comes 1.4 s after pressing the button, and a 5-minute story is fully voiced 2 s after its last word is written. Waking the GPU takes about 7 s, or up to a minute the first time after a deploy.

## Running it locally

    python3 -m http.server 8000 --bind 127.0.0.1

Then open http://localhost:8000. `node tools/test.mjs` runs a browser test with a stand-in for the Claude API, and `node tools/test-sounds.mjs` a one-minute test of the sounds and the spoken idea.

Third-party code and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
