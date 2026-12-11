#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { kinds, leakScore, report, verdict } from "./index.js";

const args = process.argv.slice(2), json = args.includes("--json"), text = args.filter((a) => a !== "--json").join(" ");
if (!text && process.stdin.isTTY) { console.error('Use: nullask-leak "<request>" [--json]   or   cat rpc.log | nullask-leak'); process.exit(2); }
const input = text || readFileSync(0, "utf8"), r = report(input), s = leakScore(input);
if (json) console.log(JSON.stringify({ ...r, leakScore: s }, null, 2));
else {
  console.log(`${r.score} of 100. ${verdict(r.score)}`);
  for (const f of r.finds) console.log(`  ${kinds[f.kind].name.padEnd(14)}${f.value}`);
  if (s) console.log(`Leak Score: ${s.score}. An attacker guessed ${s.right} of ${s.trades.length} trades.`);
}
