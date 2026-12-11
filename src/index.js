import { decodeFunctionData, formatUnits, parseAbi } from "viem";
import { tokenAt } from "./tokens.js";

// points = what the type adds to the score, one time. code = the name that nullask-mask uses.
export const kinds = {
  secret: { name: "Secret", points: 100, code: "SECRET" },
  identity: { name: "Identity", points: 15, code: "PERSON" },
  wallet: { name: "Wallet", points: 20, code: "WALLET" },
  token: { name: "Token", points: 20, code: "TOKEN" },
  amount: { name: "Size", points: 20, code: "AMOUNT" },
  side: { name: "Action", points: 15 },
  time: { name: "Time or price", points: 10, code: "TIME" },
  chain: { name: "Chain", points: 5, code: "CHAIN" },
  plan: { name: "Plan", points: 10 },
};

const T = "ETH|WETH|STETH|USDC|USDT|DAI|USDG|WBTC|BTC|SOL|ARB|LINK|UNI|AAVE|PEPE|SHIB|HYPE|BNB|AVAX|DOGE|XRP|MKR|LDO|CRV|ENA|NASK";
const low = "eth|weth|usdc|usdt|dai|wbtc|btc|bitcoin|ether";
const num = String.raw`\d[\d,]*(?:\.\d+)?[kKmM]?`;

// The first rule that takes a piece of the text wins.
const rules = [
  ["secret", /\bsk-[\w-]{16,}|\b(?:0x)?[0-9a-fA-F]{64}\b/g],
  ["secret", /(?<=\b(?:seed phrase|seed|mnemonic)\s*(?:is|:|=)?\s*)(?:[a-z]{3,8} ){11,23}[a-z]{3,8}\b/gi],
  ["identity", /[\w.+-]+@[\w-]+\.[\w.-]*\w|(?<![\w.])@\w{3,}/g],
  ["wallet", /\b0x[0-9a-fA-F]{40}\b|\b[a-z0-9-]+\.eth\b/g],
  ["wallet", /\b(?=\w*\d)(?=\w*[a-z])(?=\w*[A-Z])[1-9A-HJ-NP-Za-km-z]{32,44}\b/g],
  ["time", /\b(?:before|after|at|by|until)\s+\d{1,2}(?::\d{2}(?:\s?(?:am|pm|utc|gmt))?|\s?(?:am|pm|utc|gmt))\b/gi],
  ["time", /\b(?:today|tonight|tomorrow|(?:this|next) (?:week|month|hour|morning|afternoon|evening|block)|(?:in|every) (?:\d+ )?(?:minutes?|hours?|days?|weeks?)|\d{4}-\d{2}-\d{2})\b/gi],
  ["time", new RegExp(String.raw`\b(?:below|above|under|reaches|hits)\s+\$?${num}\b`, "gi")],
  ["chain", /(?<=\bon )Base\b|\b(?:ethereum|mainnet|arbitrum|optimism|polygon|solana|avalanche|hyperliquid|hyperevm|elysium|robinhood chain|bnb chain)\b/gi],
  ["amount", new RegExp(String.raw`\$${num}\b|\b${num}(?=\s*(?:%|(?:${T}|${low})\b))|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b`, "g")],
  ["token", new RegExp(String.raw`\$[A-Z]{2,10}\b|\b(?:${T}|${low})\b`, "g")],
  ["side", /\b(?:buy|sell|swap|quote|bridge|pay|send|transfer|rebalance|go long|go short)(?:s|ing)?\b/gi],
  ["plan", /\b(?:we|i) (?:hold|own|plan to|want to)\b|\bmy (?:fund|bag|position|portfolio|strategy)\b|\b(?:stop[- ]loss|take[- ]profit)\b/gi],
];

/** Each piece of the text that shows something: `{ kind, value, start, end }`, in order. */
export function scan(text) {
  const out = [];
  for (const [kind, re] of rules)
    for (const m of text.matchAll(re)) {
      const start = m.index, end = start + m[0].length;
      if (out.some((s) => start < s.end && end > s.start)) continue;
      out.push({ kind: kind === "wallet" && tokenAt(m[0]) ? "token" : kind, value: m[0], start, end });
    }
  return out.sort((a, b) => a.start - b.start);
}

const abi = parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 limit) p)",
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 minimum,uint160 limit) p)",
  "function getAmountsOut(uint256 amountIn,address[] path)",
  "function swapExactTokensForTokens(uint256 amountIn,uint256 minimum,address[] path,address recipient,uint256 deadline)",
  "function swapExactTokensForETH(uint256 amountIn,uint256 minimum,address[] path,address recipient,uint256 deadline)",
  "function swapExactETHForTokens(uint256 minimum,address[] path,address recipient,uint256 deadline)",
  "function balanceOf(address owner)",
  "function allowance(address owner,address spender)",
  "function approve(address spender,uint256 amount)",
  "function transfer(address recipient,uint256 amount)",
]);
const verbs = { quoteExactInputSingle: "quote", getAmountsOut: "quote", balanceOf: "read balance", allowance: "read allowance" };
const onToken = ["balanceOf", "allowance", "approve", "transfer"];

function readCall({ method, params = [] }) {
  const out = [];
  const add = (kind, value) => { if (value) out.push({ kind, value: String(value) }); };
  const coin = (a) => add("token", tokenAt(a)?.symbol ?? a);
  const tx = params[0];
  if (method === "eth_getBalance" || method === "eth_getTransactionCount") { add("side", "read balance"); add("wallet", tx); }
  if (method === "eth_sendRawTransaction") { add("side", "signed transaction"); add("plan", "the full trade, before it is on-chain"); }
  if (!/^eth_(call|estimateGas|sendTransaction)$/.test(method) || !tx || typeof tx !== "object") return out;
  const data = tx.data ?? tx.input;
  if (tx.value && /^0x[0-9a-f]+$/i.test(tx.value) && BigInt(tx.value) > 0n) { add("amount", formatUnits(BigInt(tx.value), 18)); add("token", "ETH"); }
  if (data && tx.to) try {
    const { functionName: fn, args = [] } = decodeFunctionData({ abi, data });
    const named = Object.fromEntries(abi.find((x) => x.name === fn).inputs.map((x, i) => [x.name, args[i]]));
    const r = named.p ?? named;
    const sell = r.tokenIn ?? r.path?.[0] ?? (onToken.includes(fn) ? tx.to : undefined), buy = r.tokenOut ?? r.path?.at(-1);
    add("side", verbs[fn] ?? (fn.startsWith("swap") || fn.startsWith("exact") ? "swap" : fn));
    const n = r.amountIn ?? r.amount, t = sell ? tokenAt(sell) : undefined;
    if (n !== undefined) add("amount", t ? Number(formatUnits(n, t.decimals)).toLocaleString("en-US", { maximumFractionDigits: 6 }) : n);
    if (sell) coin(sell);
    if (buy) coin(buy);
    add("wallet", r.recipient ?? r.owner);
  } catch { add("plan", `a call to ${tx.to}`); }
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
  if (finds.filter((f) => f.kind === "token").length > 1) score += 10; // the pair is known, not only one side
  return { rpc, spans, finds, score: Math.min(100, score) };
}

export const verdict = (score) => (score >= 80 ? "A provider can read the full trade." : score >= 50 ? "A provider can guess the trade." : score >= 20 ? "A provider sees part of the plan." : score > 0 ? "A provider sees little." : "A provider sees no trade.");
