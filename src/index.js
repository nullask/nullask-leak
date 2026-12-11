import spec from "./spec.js";

export const { kinds, calls } = spec;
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

/** The part of a signed transaction that shows the trade: `{ to, data }`. */
function signed(raw) {
  if (typeof raw !== "string" || !/^0x([0-9a-f]{2}){2,}$/i.test(raw)) return null;
  const type = parseInt(raw.slice(2, 4), 16), hex = raw.slice(type < 0x80 ? 4 : 2);
  const item = (at) => { // one RLP item: where its content starts and ends
    const b = parseInt(hex.slice(at, at + 2), 16);
    if (b < 0x80) return [at, at + 2];
    const n = b - (b < 0xc0 ? 0x80 : 0xc0);
    if (n <= 55) return [at + 2, at + 2 + n * 2];
    const start = at + 2 + (n - 55) * 2;
    return [start, start + parseInt(hex.slice(at + 2, start), 16) * 2];
  };
  const items = [];
  for (let [at] = item(0); at < hex.length && items.length < 8; ) {
    const [start, end] = item(at);
    items.push("0x" + hex.slice(start, end));
    at = end;
  }
  const to = type >= 0x80 ? 3 : type === 1 ? 4 : 5;
  return { to: items[to], data: items[to + 2] };
}

function pairOf({ method, params = [] }) {
  const tx = method === "eth_sendRawTransaction" ? signed(params[0]) : /^eth_(call|estimateGas|sendTransaction)$/.test(method) ? params[0] : null;
  const data = tx?.data ?? tx?.input;
  if (typeof data !== "string" || typeof tx.to !== "string") return null;
  const tokens = (decode(data, tx.to) ?? []).filter(([kind]) => kind === "token").map(([, value]) => value);
  return tokens.length === 2 ? tokens.join(" to ") : null;
}

/**
 * The Leak Score of a log: how often an attacker guesses the next trade. `{ trades, right, score }`, or null for a log with no trade.
 * The attacker reads the calls in order. Before each sent trade, it guesses the pair that the agent asked about the most, or the newest one.
 * A call with `"route": "private"` did not go to the provider, so the attacker does not see it.
 */
export function leakScore(text) {
  const trades = [];
  let seen = [];
  for (const call of rpcCalls(text)) {
    const pair = pairOf(call);
    if (!pair) continue;
    if (!call.method.startsWith("eth_send")) { if (call.route !== "private") seen.push(pair); continue; }
    const times = (p) => seen.filter((x) => x === p).length;
    const guess = seen.reduce((best, p) => (best !== null && times(best) > times(p) ? best : p), null);
    trades.push({ trade: pair, guess, right: guess === pair });
    seen = [];
  }
  const right = trades.filter((t) => t.right).length;
  return trades.length ? { trades, right, score: Math.round((100 * right) / trades.length) } : null;
}
