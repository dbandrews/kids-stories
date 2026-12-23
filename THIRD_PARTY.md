# Third-party files

| Files | From | Licence |
|---|---|---|
| `model/`, `voices/*.bin` | [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | Apache-2.0 |
| `server/prints.json`, voice prints of the Kokoro voices, made with [ZONOS3-Mini](https://huggingface.co/Zyphra/ZONOS3-Mini) | Zyphra | Apache-2.0 (the engine the server builds is MIT) |
| `lib/ort.js`, `lib/ort-glue.js`, `lib/ort.wasm` | [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | MIT |
| `lib/phonemizer.js` | [phonemizer.js](https://github.com/xenova/phonemizer.js) | Apache-2.0 |
| eSpeak NG, compiled into `lib/phonemizer.js` | [eSpeak NG](https://github.com/espeak-ng/espeak-ng) | GPL-3.0-or-later |
| `lib/lame.js` | [lamejs](https://github.com/zhuker/lamejs) | LGPL-3.0 |
| `lib/anthropic.js` | [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) | MIT, see `lib/anthropic.LICENSE.txt` |
| `sounds/*.mp3` | [Freesound](https://freesound.org), by way of [FSD50K](https://zenodo.org/records/4060432); each is listed in `sounds/credits.txt` | CC0-1.0 |
| `fonts/` | Andika, Grandstander | OFL-1.1, see `fonts/OFL-*.txt` |
