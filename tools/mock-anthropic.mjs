// A stand-in for api.anthropic.com, for testing without a key or a bill. No dependencies.
//   node tools/mock-anthropic.mjs [--port 8788] [--ttft 400] [--tps 150] [--script story.txt] [--preflight 0]
// In the page, on localhost only, set window.STORY_API_BASE = "http://localhost:8788" before writer.js runs.
//   ttft: milliseconds before the first token. tps: tokens (about four letters) a second. preflight: ms added to each CORS check.
// The API key chooses what happens:
//   sk-ant-mock-story         a whole story        sk-ant-mock-401       key refused
//   sk-ant-mock-429           rate limited         sk-ant-mock-429once   rate limited once, then a story
//   sk-ant-mock-529           overloaded           sk-ant-mock-500       server error
//   sk-ant-mock-credit        no credit (400)      sk-ant-mock-402       billing error
//   sk-ant-mock-limit         own spend limit      sk-ant-mock-cap       monthly cap (429 with a code)
//   sk-ant-mock-refusal       refused at once      sk-ant-mock-midrefusal  refused part way
//   sk-ant-mock-max_tokens    cut off by the cap   sk-ant-mock-fallback  declined, then another model carries on
//   sk-ant-mock-drop          connection lost part way   sk-ant-mock-end  stream ends early without an error
//   sk-ant-mock-streamerror   overloaded part way  sk-ant-mock-cors      organization blocks browsers
// GET /_log returns every request seen, and DELETE /_log clears it. POST /_set with {"ttft":900,"tps":80} changes the speed.
import http from "node:http";
import { readFileSync } from "node:fs";

const arg = (name, d) => { const i = process.argv.indexOf("--" + name); return i < 0 ? d : process.argv[i + 1]; };
const set = { ttft: +arg("ttft", 400), tps: +arg("tps", 150), preflight: +arg("preflight", 0) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const STORY = arg("script") ? readFileSync(arg("script"), "utf8") : `TITLE: The Kite That Would Not Land
LEARN: trying a different way is a good way to try again
CAST: Tansy | girl | a kite maker with a plan for everything
CAST: Bracket | tiny | a nervous beetle who rides in her pocket
CAST: Mr. Oakes | grandpa | keeper of the windy hill
` + ["The Windy Hill", "Two Bad Plans", "What the Wind Was Doing", "Down at Last"].map((s, i) => `SCENE: ${s}
Tansy: Hold on tight, Bracket! This time the kite is coming down.
Narrator: The string hummed like a bee. High above the hill, the yellow kite wobbled, dipped, and climbed right back up again.
Bracket: Up is lovely. Up is fine. Could we please try down?
Mr. Oakes: The wind has a pattern, you know. Count with me, and listen for the quiet part.
Tansy: One, two, three, and there it is! The wind takes a little breath.
Narrator: Tansy waited, and wound the string only when the wind went still. Turn by turn, the kite came ${["a little", "halfway", "nearly", "all the way"][i]} home.
`).join("") + "Narrator: What is something you had to try in a different way before it worked?\n";

const log = [], seen = new Set();
const oops = (res, status, type, message, extra = {}, headers = {}) => { res.writeHead(status, { "content-type": "application/json", "request-id": "req_mock", ...headers }); res.end(JSON.stringify({ type: "error", error: { type, message, ...extra }, request_id: "req_mock" })); };
// The rules the real API has for the settings this app sends, so that a wrong setting fails here too.
function invalid(b, beta) {
  if (typeof b.max_tokens !== "number" || !b.messages?.length || b.messages.at(-1).role !== "user") return "max_tokens and a final user message are required";
  for (const p of ["temperature", "top_p", "top_k"]) if (p in b) return p + ": Extra inputs are not permitted";
  if (b.fallbacks !== undefined && !/server-side-fallback-2026-0[67]-01/.test(beta)) return "fallbacks: Extra inputs are not permitted";
  if (b.model === "claude-opus-5-6" && b.thinking && b.thinking.type !== "adaptive") return `"thinking.type.${b.thinking.type}" is not supported for this model.`;
  if (b.model === "claude-haiku-5-5" && b.thinking?.type === "disabled" && /xhigh|max/.test(b.output_config?.effort)) return "effort is not supported when thinking is disabled on this model.";
  if (b.model === "claude-haiku-5-5" && Array.isArray(b.fallbacks)) return "fallbacks: not supported for this model";
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://mock"), sent = String(req.headers["x-api-key"] || req.headers.authorization || ""), key = sent.replace(/^(Bearer )?sk-ant-mock-/, ""); // the SDK sends the key as a bearer token
  res.setHeader("access-control-allow-origin", "*"); res.setHeader("access-control-expose-headers", "*");
  let body = ""; for await (const c of req) body += c;
  if (url.pathname === "/_log") { if (req.method === "DELETE") { log.length = 0; seen.clear(); } return res.end(JSON.stringify(log)); }
  if (url.pathname === "/_set") { try { Object.assign(set, JSON.parse(body)); } catch { } return res.end(JSON.stringify(set)); }
  const entry = { at: Date.now(), method: req.method, url: req.url, key, port: req.socket.remotePort }; log.push(entry);
  if (req.method === "OPTIONS") {
    await wait(set.preflight);
    res.writeHead(200, { "access-control-allow-methods": "DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT", "access-control-allow-headers": req.headers["access-control-request-headers"] || "", "access-control-max-age": "7200" });
    return res.end("OK");
  }
  if (url.pathname === "/v1/messages" && req.method !== "POST") return oops(res, 405, "invalid_request_error", "Method Not Allowed", {}, { allow: "POST" });
  if (key === "401" || !sent) return oops(res, 401, "authentication_error", "invalid x-api-key", {}, { "x-should-retry": "false" });
  if (key === "cors") return oops(res, 401, "authentication_error", "CORS requests are not allowed for this Organization because of its settings.", {}, { "x-should-retry": "false" });
  if (url.pathname === "/v1/models") {
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ data: ["claude-opus-5-6", "claude-haiku-5-5"].map(id => ({ type: "model", id, display_name: id, created_at: "2026-01-01T00:00:00Z" })), has_more: false, first_id: "claude-opus-5-6", last_id: "claude-haiku-5-5" }));
  }
  if (url.pathname !== "/v1/messages") return oops(res, 404, "not_found_error", "Not Found");

  let b; try { b = JSON.parse(body); } catch { return oops(res, 400, "invalid_request_error", "The request body is not valid JSON"); }
  entry.body = b;
  const bad = invalid(b, req.headers["anthropic-beta"] || ""); if (bad) return oops(res, 400, "invalid_request_error", bad);
  if (key === "429" || (key === "429once" && !seen.has(key))) { seen.add(key); return oops(res, 429, "rate_limit_error", "This request would exceed your organization's rate limit.", {}, { "retry-after": key === "429" ? "30" : "1" }); }
  if (key === "529") return oops(res, 529, "overloaded_error", "Overloaded");
  if (key === "500") return oops(res, 500, "api_error", "Internal server error");
  if (key === "402") return oops(res, 402, "billing_error", "There is an issue with your billing.");
  if (key === "credit") return oops(res, 400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.");
  if (key === "limit") return oops(res, 400, "invalid_request_error", "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.");
  if (key === "cap") return oops(res, 429, "rate_limit_error", "You have reached your API usage limits: monthly threshold.", { details: { error_code: "enforced_spend_limit_reached" } });

  let gone = false; res.on("close", () => { gone = true; entry.closedEarly = !res.writableEnded; });
  await wait(set.ttft); if (gone) return;
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", "request-id": "req_mock" });
  const send = d => gone || res.write(`event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`);
  const finish = (stop_reason, stop_details = null) => { send({ type: "message_delta", delta: { stop_reason, stop_sequence: null, stop_details }, usage: { output_tokens: Math.round(at / 4) } }); send({ type: "message_stop" }); res.end(); };
  const refuse = () => finish("refusal", { type: "refusal", category: "general_harms", explanation: "Declined." });
  let at = 0, index = 0;
  send({ type: "message_start", message: { id: "msg_mock", type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { input_tokens: 1200, output_tokens: 1 } } });
  if (key === "refusal") return refuse();
  if (b.model === "claude-opus-5-6") { // it always may think, and by default the text of that is empty
    send({ type: "content_block_start", index, content_block: { type: "thinking", thinking: "", signature: "" } }); send({ type: "content_block_delta", index, delta: { type: "signature_delta", signature: "bW9jaw==" } }); send({ type: "content_block_stop", index }); index++;
  }
  send({ type: "content_block_start", index, content_block: { type: "text", text: "" } }); send({ type: "ping" });
  const half = STORY.length >> 1, began = Date.now(); let swapped = false;
  while (at < STORY.length && !gone) {
    const due = Math.min(STORY.length, Math.ceil((Date.now() - began) / 1000 * set.tps * 4) + 4);
    if (due > at) { send({ type: "content_block_delta", index, delta: { type: "text_delta", text: STORY.slice(at, due) } }); at = due; }
    if (at >= half) {
      if (key === "drop") return setTimeout(() => res.destroy(), 20);
      if (key === "end") return res.end();
      if (key === "streamerror") { send({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }); return res.end(); }
      if (key === "midrefusal") { send({ type: "content_block_stop", index }); return refuse(); }
      if (key === "max_tokens") { send({ type: "content_block_stop", index }); return finish("max_tokens"); }
      if (key === "fallback" && b.fallbacks && !swapped) {
        swapped = true; send({ type: "content_block_stop", index }); index++;
        send({ type: "content_block_start", index, content_block: { type: "fallback", from: { model: b.model }, to: { model: "claude-opus-4-8" }, trigger: { type: "refusal", category: "cyber" } } }); send({ type: "content_block_stop", index }); index++;
        send({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      }
    }
    await wait(15);
  }
  if (gone) return;
  send({ type: "content_block_stop", index }); finish("end_turn");
}).listen(+arg("port", 8788), "127.0.0.1", () => console.log(`Mock Claude API on http://localhost:${arg("port", 8788)}`, set));
