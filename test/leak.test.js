import assert from "node:assert/strict";
import { test } from "node:test";
import { report, scan } from "../src/index.js";

const wallet = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"; // the sample address from EIP-55
const text = `Quote 40,000 USDC to HYPE on Elysium for ${wallet}.`;

test("a price request shows the trade", () => {
  const r = report(text);
  assert.equal(r.score, 90);
  assert.deepEqual(r.finds.map((f) => [f.kind, f.value]), [["side", "Quote"], ["amount", "40,000"], ["token", "USDC"], ["token", "HYPE"], ["chain", "Elysium"], ["wallet", wallet]]);
});

test("code names show little", () => assert.equal(report("Quote AMOUNT_1 TOKEN_A to TOKEN_B on CHAIN_1 for WALLET_1.").score, 15));

test("normal text has no score", () => {
  assert.equal(report("").score, 0);
  assert.equal(report("Summarize this article about gardens in 3 points.").score, 0);
});

test("a private key has the maximum score", () => assert.equal(report(`private key 0x${"ab".repeat(32)}`).score, 100));

test("each piece points to its place in the text", () => {
  for (const s of scan(text)) assert.equal(text.slice(s.start, s.end), s.value);
});

const pad = (h) => h.padStart(64, "0");
const data = "0xc6a5026a" + pad("a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48") + pad("c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2") + pad((40_000n * 10n ** 6n).toString(16)) + pad("1f4") + pad("0");
const call = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: "0x61fFE014bA17989E743c5F6cB21bF9697530B21e", data }, "latest"] });

test("a quote call is decoded: alone, in a batch and in a log", () => {
  for (const t of [call, `[${call}]`, `${call}\n${call}\nnot json`])
    assert.deepEqual(report(t).finds, [{ kind: "side", value: "quote" }, { kind: "amount", value: "40,000" }, { kind: "token", value: "USDC" }, { kind: "token", value: "ETH" }]);
});

test("a bad call does not stop the test", () => {
  for (const bad of ['{"method":"eth_call","params":[{"to":"0x1","data":"0x"}]}', '{"method":"eth_call"}', "[1,null]", '{"method":"eth_sendTransaction","params":[{"value":"1e9"}]}', "{"]) report(bad);
});
