# Story theatre

Type an idea, and Claude writes a children's story while [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) reads it aloud in your browser, with a different voice for each character.

**Open it: https://dbandrews.github.io/kids-stories/**

It is a static site: no server and no build step. The voices run on your own device.

## Using it

1. Open the site and let the voices download (about 105 MB, once per device).
2. Press **Settings** and paste an [Anthropic API key](https://platform.claude.com/settings/keys). Stories are billed to that key.
3. Type an idea, or leave it blank for a surprise, and press **Make a story**.

It starts reading the opening while the rest is still being written. Chrome or Edge on a computer with a graphics chip is fastest.

### Your key

The key is kept in your browser and sent only to `api.anthropic.com`. Browser storage is shared by every site on the same `github.io` account, so use a separate key with a low spend limit, or choose to keep it for one tab only.

## Voices

All 28 American and British Kokoro voices were measured, and the cast was picked from those numbers, not by ear. See [docs/voices.md](docs/voices.md), or [listen to them](https://dbandrews.github.io/kids-stories/voices.html).

## Running it locally

    python3 -m http.server 8000 --bind 127.0.0.1

Then open http://localhost:8000. `node tools/test.mjs` runs a browser test with a stand-in for the Claude API.

Third-party code and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
