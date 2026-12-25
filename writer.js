// Story writing straight from the browser, with the visitor's own Anthropic API key.
// The key lives in this browser's storage and is sent only to api.anthropic.com.
{
const KEY = "storywriter.key", MODEL = "storywriter.model", SPEED = "storywriter.speed";
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const BASE = (local && window.STORY_API_BASE) || "https://api.anthropic.com"; // the override is for tests on this computer only

// Thinking is what delays the first word. Haiku 5.5 can switch it off; the others can't, so they get the lowest effort.
// The cap is only a guard against a runaway: a ten-minute story is about 1,800 words, or 3,000 to 4,000 tokens.
const thinker = model => ({ beta: true, params: { model, max_tokens: 24000, output_config: { effort: "low" }, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } });
const MODELS = {
  "claude-haiku-5-5": { label: "Haiku 5.5, fastest", about: "Starts soonest. Well under a cent a story.", params: { model: "claude-haiku-5-5", max_tokens: 16000, thinking: { type: "disabled" }, output_config: { effort: "medium" } } },
  "claude-sonnet-5-6": { label: "Sonnet 5.6, balanced", about: "Thinks briefly first, so it starts a little later. A few cents a story.", ...thinker("claude-sonnet-5-6") },
  "claude-opus-5-6": { label: "Opus 5.6, richer", about: "A stronger writer that starts later. Around 5 to 10 cents a story.", ...thinker("claude-opus-5-6") },
  "claude-fable-5-2": { label: "Fable 5.2, most capable", about: "The strongest writer and the slowest to start. Around 10 to 20 cents a story.", ...thinker("claude-fable-5-2") },
};
const SAY = {
  no_key: "Add your Anthropic API key to write stories.",
  bad_key: "Anthropic didn't accept that API key.",
  rate_limited: "Claude is busy or this key has hit its rate limit. Try again in a minute.",
  no_credit: "This key has no credit left, or has reached its spend limit.",
  refused: "Claude can't write that one. Try a different idea.",
  offline: "Couldn't reach Claude. Check the internet connection.",
  aborted: "Stopped.",
  failed: "The story didn't come through. Try again.",
};

/* ---------- settings ---------- */
const store = name => { try { return window[name]; } catch { return null; } }; // storage can be blocked altogether
const read = (name, k) => { try { return store(name).getItem(k) || ""; } catch { return ""; } };
const put = (name, k, v) => { try { v ? store(name).setItem(k, v) : store(name).removeItem(k); return true; } catch { return false; } };
let held = ""; // for this page only, when storage is blocked
const key = () => read("sessionStorage", KEY) || read("localStorage", KEY) || held;
const model = () => MODELS[read("localStorage", MODEL)] ? read("localStorage", MODEL) : read("localStorage", SPEED) === "rich" ? "claude-opus-5-6" : "claude-haiku-5-5"; // SPEED is how it was kept before
function setModel(id) { if (MODELS[id]) { put("localStorage", MODEL, id); warmed = 0; warm(); } }
function keep(k, remember) {
  put("localStorage", KEY, ""); put("sessionStorage", KEY, ""); held = "";
  if (k && !put(remember ? "localStorage" : "sessionStorage", KEY, k)) held = k;
}
const changed = () => window.dispatchEvent(new Event("storywriter:change"));
addEventListener("storage", e => { if (e.key === KEY) changed(); });

/* ---------- the Anthropic SDK ---------- */
let sdk, tries = 0, client;
const loadSdk = () => sdk ||= import("./lib/anthropic.js" + (tries ? "?again=" + tries : "")).then(m => m.default, e => { sdk = null; tries++; throw e; });
// The SDK waits as long as a rate limit says before it tries again. Someone is watching, so a long wait is reported instead.
async function promptFetch(url, init) {
  const r = await fetch(url, init);
  if (r.ok || !(parseFloat(r.headers.get("retry-after")) > 4)) return r;
  const headers = new Headers(r.headers); headers.set("x-should-retry", "false");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}
function connect(Anthropic, apiKey) {
  if (client?.apiKey !== apiKey) client = new Anthropic({ apiKey, baseURL: BASE, dangerouslyAllowBrowser: true, fetch: promptFetch, maxRetries: 2, timeout: 120000, streamIdleTimeout: 120000 });
  return client;
}

// The first request to the API costs a connection and a permission check (CORS preflight) before it can start.
// Reading the messages address does both ahead of time. The API answers 405 without running a model, so it is free;
// browsers show that 405 in the developer console, and it is expected.
let warmed = 0;
async function warm() {
  if (!key() || document.hidden || Date.now() - warmed < 60000) return;
  warmed = Date.now();
  if (!document.getElementById("sw-link")) document.head.append(Object.assign(document.createElement("link"), { id: "sw-link", rel: "preconnect", href: BASE, crossOrigin: "anonymous" }));
  try {
    const Anthropic = await loadSdk(), s = MODELS[model()];
    // The same address and header names as the real request, or the permission doesn't carry over.
    const headers = { "content-type": "application/json", "x-stainless-helper-method": "stream", ...(s.beta && { "anthropic-beta": s.params.betas.join() }) };
    await connect(Anthropic, key()).get("/v1/messages", { headers, maxRetries: 0, timeout: 10000 });
  } catch (e) { if (e?.status !== 405) warmed = 0; }
}

function problem(e, Anthropic, signal) {
  const is = name => Anthropic && e instanceof Anthropic[name], text = e?.message || "";
  if (signal?.aborted || is("APIUserAbortError")) return "aborted";
  if (!Anthropic || is("APIConnectionError")) return "offline";
  if (is("AuthenticationError")) return /CORS requests/.test(text) ? "failed" : "bad_key"; // some organizations block browsers
  if (is("PermissionDeniedError")) return "bad_key";
  if (is("PaymentRequiredError") || is("EnforcedSpendLimitReachedError") || is("ContractSpendLimitReachedError") || e.type === "billing_error") return "no_credit";
  if (is("BadRequestError") && /credit balance|API usage limits/i.test(text)) return "no_credit"; // these have no code of their own
  if (is("RateLimitError") || is("OverloadedError") || e.type === "rate_limit_error" || e.type === "overloaded_error") return "rate_limited";
  if (is("APIError")) return "failed";
  return is("AnthropicError") ? "offline" : "failed"; // the connection dropped part way through
}
function fault(code, text = "", cause) {
  const said = cause?.message || "";
  const message = /CORS requests/.test(said) ? "This key's organization doesn't allow use from a web page. Use a key from another organization."
    : /data retention/.test(said) ? "This key's organization can't use this writer. Choose Haiku 5.5." : SAY[code];
  return Object.assign(new Error(message, { cause }), { code, text });
}

async function write({ prompt, signal, onText }) {
  const k = key(); if (!k) throw fault("no_key");
  let Anthropic, text = "", message;
  try {
    Anthropic = await loadSdk();
    const s = MODELS[model()], c = connect(Anthropic, k);
    const stream = (s.beta ? c.beta.messages : c.messages).stream({ ...s.params, messages: [{ role: "user", content: prompt }] }, { signal });
    // The SDK only ever retries before the first event, so text is never repeated.
    stream.on("text", more => { text += more; if (signal?.aborted) return; try { onText?.({ text }); } catch (e) { console.error(e); } });
    message = await stream.finalMessage();
  } catch (e) { throw fault(problem(e, Anthropic, signal), text, e); }
  warmed = Date.now();
  if (message.stop_reason === "refusal") throw fault("refused", text);
  if (!text.trim()) throw fault("failed", text);
  return { text, truncated: message.stop_reason !== "end_turn" };
}

/* ---------- the settings dialog ---------- */
let box;
function build() {
  document.head.append(Object.assign(document.createElement("style"), { textContent: `
#sw{width:min(540px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);overflow:auto;margin:auto;border:0;border-radius:20px;padding:22px 20px;background:var(--bg);color:var(--ink);box-shadow:0 12px 50px #0006}
#sw::backdrop{background:#0b161dA6}
#sw form{display:grid;gap:16px;margin:0}#sw a{color:var(--redtext);text-underline-offset:3px}
#sw .field{display:grid;gap:6px}#sw .field>label,#sw legend{font:600 18px Grandstander,"Trebuchet MS",sans-serif;padding:0}
#sw input[type=password]{width:100%;min-height:50px;border:2px solid var(--line);border-radius:14px;background:var(--bg);padding:8px 14px}
#sw input[aria-invalid=true]{border-color:var(--red)}
#sw fieldset{border:0;margin:0;padding:0;display:grid;gap:8px}#sw legend{margin-bottom:8px}
#sw .pickone{display:flex;gap:12px;align-items:flex-start;min-height:44px;padding:10px 14px;border:2px solid var(--line);border-radius:14px;cursor:pointer}
#sw .pickone:has(:checked){border-color:var(--sun);background:var(--fill)}
#sw input[type=radio],#sw input[type=checkbox]{flex:none;width:22px;height:22px;margin:2px 0 0;accent-color:var(--red)}
#sw .pickone b,#sw .pickone small{display:block}#sw small{font-size:15px;color:var(--soft)}
#sw .tick{display:flex;gap:12px;align-items:flex-start;min-height:44px;cursor:pointer}
#sw .buttons{position:sticky;bottom:-22px;margin:0 0 -22px;padding:8px 0 16px;background:var(--bg);display:flex;flex-wrap:wrap;gap:8px;align-items:center}#sw .buttons .go{width:auto;flex:1 1 150px;font-size:19px;padding:13px 20px}
#sw-said{min-height:24px}` }));
  box = Object.assign(document.createElement("dialog"), { id: "sw" });
  box.setAttribute("aria-labelledby", "sw-title");
  box.innerHTML = `<form method="dialog" novalidate>
 <h2 id="sw-title">Story writer settings</h2>
 <p>Claude writes the stories, using your own Anthropic API key. The key is kept in this browser and sent only to api.anthropic.com. Each story is billed to that key.</p>
 <div class="field"><label for="sw-key">Anthropic API key</label>
  <input type="password" id="sw-key" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="sw-help sw-said">
  <small id="sw-help"><a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener noreferrer">Create a key</a>. The safest choice is a key in a workspace of its own, with a low monthly spend limit.</small></div>
 <label class="tick"><input type="checkbox" id="sw-remember"><span>Remember on this device<small style="display:block">Other pages on <span id="sw-host"></span> could read a remembered key. Leave this off on a shared computer, and the key is forgotten when you close the tab.</small></span></label>
 <p id="sw-said" role="status"></p>
 <div class="buttons"><button class="go" id="sw-save">Save</button><button type="button" id="sw-test">Test key</button><button type="button" id="sw-close">Cancel</button><button type="button" class="link" id="sw-forget">Forget key</button></div>
</form>`;
  document.body.append(box);
  const $ = id => document.getElementById("sw-" + id), field = $("key");
  $("host").textContent = location.host || "this site";
  const tell = (t, bad) => { $("said").textContent = t; field.setAttribute("aria-invalid", !!bad); if (bad) field.focus(); };
  const typed = () => {
    const k = field.value.trim() || key();
    if (!k) return tell("Paste your key first.", true);
    if (!/^sk-ant-[\x21-\x7e]{8,}$/.test(k)) return tell("That doesn't look like an Anthropic API key. They start with sk-ant-.", true);
    if (k.startsWith("sk-ant-admin")) return tell("That is an admin key, which can't write stories. Create an ordinary API key.", true);
    return k;
  };
  box.fill = () => {
    const k = key(); field.value = ""; field.placeholder = k ? "Saved, ending in " + k.slice(-4) : "sk-ant-…"; tell("");
    $("remember").checked = !k || !!read("localStorage", KEY); $("forget").hidden = !k;
  };
  box.querySelector("form").onsubmit = e => {
    e.preventDefault(); const k = typed(); if (!k) return;
    keep(k, $("remember").checked); field.value = ""; box.close(); changed(); warmed = 0; warm();
  };
  $("close").onclick = () => box.close();
  box.addEventListener("close", () => field.value = "");
  $("forget").onclick = () => { keep(""); client = null; box.fill(); tell("The key is gone from this browser."); field.focus(); changed(); };
  $("test").onclick = async () => {
    const k = typed(); if (!k) return; const b = $("test"), id = model(); let Anthropic; b.disabled = true; tell("Testing the key…");
    try {
      Anthropic = await loadSdk(); // listing the models is free
      const { data } = await connect(Anthropic, k).models.list({ limit: 100 }, { maxRetries: 0, timeout: 15000 });
      tell(data.some(m => m.id === id) ? "The key works. This test is free, so it can't tell whether the key has credit." : "The key works, but it can't use the chosen writer. Pick another one.");
    } catch (e) { const code = problem(e, Anthropic); tell(fault(code === "failed" ? "offline" : code, "", e).message, code === "bad_key"); }
    b.disabled = false;
  };
}
function openSettings() { if (!box) build(); if (box.open) return; box.fill(); box.showModal(); loadSdk().catch(() => { }); }

window.StoryWriter = { models: Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, about: m.about })), model, setModel, ready: () => !!key(), openSettings, warm, write };
document.readyState === "complete" ? warm() : addEventListener("load", warm);
document.addEventListener("visibilitychange", warm);
}
