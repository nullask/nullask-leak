import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { copies, text as spec } from "../scripts/sync.mjs";
import { leakScore, report, scan, verdict } from "../src/index.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const vectors = JSON.parse(read("vectors.json"));

for (const v of vectors)
  test(`vector: ${v.name}`, () => {
    const r = report(v.text);
    assert.deepEqual({ rpc: r.rpc, score: r.score, finds: r.finds.map((f) => [f.kind, f.value]) }, { rpc: v.rpc, score: v.score, finds: v.finds });
  });

test("each piece points to its place in the text", () => {
  for (const { text } of vectors) for (const s of scan(text)) assert.equal(text.slice(s.start, s.end), s.value);
});

test("the verdict", () => {
  assert.equal(verdict(90), "A provider can read the full trade.");
  assert.equal(verdict(0), "A provider sees no trade.");
});

test("the other languages have the same rules and the same version", () => {
  for (const f of copies) assert.equal(readFileSync(f, "utf8"), spec, "Run: pnpm sync");
  const { version } = JSON.parse(read("package.json"));
  for (const f of ["python/pyproject.toml", "rust/Cargo.toml"]) assert.equal(read(f).match(/^version = "(.*)"/m)[1], version, f);
});

// A quote of 1 ETH, and swaps that a wallet signed: ETH to USDC as type 2, and USDC to ETH as a legacy transaction.
const quote = (sell, buy, route) => JSON.stringify({ method: "eth_call", route, params: [{ to: "0x7a250d5630b4cf539739df2c5dacb4c659f2488d", data: "0xd06ca61f" + [10n ** 18n, 64n, 2n, sell, buy].map((x) => BigInt(x).toString(16).padStart(64, "0")).join("") }] });
const sent = (raw) => JSON.stringify({ method: "eth_sendRawTransaction", params: [raw] });
const [ETH, USDC, DAI] = ["0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "0x6b175474e89094c44da98b954eedeac495271d0f"];
const { type2, legacy } = JSON.parse(read("test/signed.json"));

test("the Leak Score of an agent that asks before it trades", () => {
  const s = leakScore([quote(ETH, DAI), quote(ETH, USDC), quote(ETH, USDC), sent(type2), quote(USDC, ETH), sent(legacy)].join("\n"));
  assert.deepEqual(s.trades[0], { trade: "ETH to USDC", guess: "ETH to USDC", right: true });
  assert.deepEqual({ right: s.right, score: s.score }, { right: 2, score: 100 });
});

test("the Leak Score of an agent that hides its requests", () => {
  assert.equal(leakScore([quote(ETH, DAI), quote(ETH, USDC, "private"), sent(type2), sent(legacy)].join("\n")).score, 0);
  assert.equal(leakScore(quote(ETH, USDC)), null);
  for (const bad of ["0x", "0x02", "0x02f8", "0xff", "0xc0", 5, null, "0x02ffffffffffffffffff"]) assert.equal(leakScore(JSON.stringify({ method: "eth_sendRawTransaction", params: [bad] })), null);
});
