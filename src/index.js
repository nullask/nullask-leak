import spec from "./spec.js";

export const kinds = spec.kinds;
const rules = spec.rules.map((r) => ({ ...r, re: new RegExp(r.re, r.any ? "dgi" : "dg") }));
const tokenAt = (address) => spec.tokens.find((t) => t.address === address.toLowerCase());

/** Each piece of the text that shows something: `{ kind, value, start, end }`, in order. */
export function scan(text) {
  const out = [];
  for (const { kind, re, mixed } of rules)
    for (const m of text.matchAll(re)) {
      const group = m.findIndex((x, i) => i > 0 && x !== undefined);
      const [start, end] = m.indices[Math.max(0, group)], value = text.slice(start, end);
      if (mixed && !(/\d/.test(value) && /[a-z]/.test(value) && /[A-Z]/.test(value))) continue;
      if (out.some((s) => start < s.end && end > s.start)) continue;
      out.push({ kind: kind === "wallet" && tokenAt(value) ? "token" : kind, value, start, end });
    }
  return out.sort((a, b) => a.start - b.start);
}

/** A base-unit number as text: 40000000000 with 6 decimals is "40,000". */
function amountText(n, decimals, places) {
  if (decimals > places) {
    const cut = 10n ** BigInt(decimals - places);
    [n, decimals] = [(n + cut / 2n) / cut, places];
  }
  const digits = n.toString().padStart(decimals + 1, "0"), at = digits.length - decimals;
  const part = digits.slice(at).replace(/0+$/, "");
  return digits.slice(0, at).replace(/\B(?=(\d{3})+$)/g, ",") + (part && "." + part);
}

/** The trade in the data of a call, or null for a call that the decoder does not know. */
function decode(data, to) {
  const body = data.slice(10).toLowerCase(), call = spec.calls.find((c) => data.slice(0, 10).toLowerCase() === "0x" + c.selector);
  if (!call || body.length < call.words * 64 || /[^0-9a-f]/.test(body)) return null;
  const word = (i) => (body.length >= (i + 1) * 64 ? body.slice(i * 64, (i + 1) * 64) : null);
  const number = (i) => (word(i) ? BigInt("0x" + word(i)) : null);
  const address = (i) => (word(i) ? "0x" + word(i).slice(24) : null);

  let sell = call.own ? to : null, buy = null;
  if (call.path !== undefined) {
    const at = Number(number(call.path) / 32n), length = Number(number(at) ?? 0n);
    if (length < 2) return null;
    [sell, buy] = [address(at + 1), address(at + length)];
    if (!sell || !buy) return null;
  } else if (!call.own) [sell, buy] = [address(call.sell), address(call.buy)];

  const token = sell && tokenAt(sell), name = (a) => tokenAt(a)?.symbol ?? a;
  const out = [["side", call.side]];
  if (call.amount !== undefined) out.push(["amount", token ? amountText(number(call.amount), token.decimals, 6) : number(call.amount).toString()]);
  if (sell) out.push(["token", name(sell)]);
  if (buy) out.push(["token", name(buy)]);
  if (call.wallet !== undefined) out.push(["wallet", address(call.wallet)]);
  return out;
}

function readCall({ method, params = [] }) {
  const out = [], tx = params[0];
  const add = (kind, value) => { if (typeof value === "string" && value) out.push({ kind, value }); };
  if (method === "eth_getBalance" || method === "eth_getTransactionCount") { add("side", "read balance"); add("wallet", tx); }
  if (method === "eth_sendRawTransaction") { add("side", "signed transaction"); add("plan", "the full trade, before it is on-chain"); }
  if (!/^eth_(call|estimateGas|sendTransaction)$/.test(method) || !tx || typeof tx !== "object") return out;
  if (/^0x[0-9a-f]{1,64}$/i.test(tx.value) && BigInt(tx.value) > 0n) { add("amount", amountText(BigInt(tx.value), 18, 18)); add("token", "ETH"); }
  const data = tx.data ?? tx.input, { to } = tx;
  if (typeof data === "string" && data && typeof to === "string" && to)
    for (const [kind, value] of decode(data, to) ?? [["plan", `a call to ${to}`]]) add(kind, value);
  add("wallet", tx.from);
  return out;
}

/** The JSON-RPC calls in the text: one object, one batch, or one object on each line of a log. */
export function rpcCalls(text) {
  const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const whole = parse(text.trim());
  const items = whole ? [whole].flat() : text.split("\n").flatMap((l) => parse(l.trim()) ?? []);
  return items.filter((x) => x && typeof x === "object" && typeof x.method === "string" && (!("params" in x) || Array.isArray(x.params)));
}

/** What one request shows: `{ rpc, spans, finds, score }`. The score is 0 to 100. */
export function report(text) {
  const calls = rpcCalls(text), rpc = calls.length > 0;
  const spans = rpc ? [] : scan(text);
  const seen = new Set();
  const finds = (rpc ? calls.flatMap(readCall) : spans.map(({ kind, value }) => ({ kind, value }))).filter((f) => {
    const k = f.kind + f.value.toLowerCase();
    return !seen.has(k) && seen.add(k);
  });
  let score = [...new Set(finds.map((f) => f.kind))].reduce((n, k) => n + kinds[k].points, 0);
  if (finds.filter((f) => f.kind === "token").length > 1) score += spec.pair;
  return { rpc, spans, finds, score: Math.min(100, score) };
}

/** One sentence about the score. */
export const verdict = (score) => (spec.verdicts.find((v) => score >= v.min) ?? spec.verdicts.at(-1)).text;
