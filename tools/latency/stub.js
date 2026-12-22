// Stand-in for writer.js: streams the saved script at a set first-token delay and speed, a token (about 4 letters) at a time.
window.StoryWriter = {
  ready: () => true, openSettings() { }, warm() { },
  async write({ signal, onText }) {
    const { script, first, tps } = window.BENCH, t0 = performance.now();
    await new Promise(r => setTimeout(r, first)); window.BENCH.text = performance.now();
    for (;;) {
      if (signal?.aborted) throw Object.assign(new Error("aborted"), { code: "aborted" });
      const n = Math.min(script.length, Math.ceil((performance.now() - t0 - first) / 1000 * tps * 4)); if (n) onText({ text: script.slice(0, n) });
      if (n >= script.length) return { text: script, truncated: false };
      await new Promise(r => setTimeout(r, 25));
    }
  },
};
