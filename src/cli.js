#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { kinds, report, verdict } from "./index.js";

const args = process.argv.slice(2), json = args.includes("--json"), text = args.filter((a) => a !== "--json").join(" ");
if (!text && process.stdin.isTTY) { console.error('Use: nullask-leak "<request>" [--json]   or   cat rpc.log | nullask-leak'); process.exit(2); }
const r = report(text || readFileSync(0, "utf8"));
if (json) console.log(JSON.stringify(r, null, 2));
else {
  console.log(`${r.score} of 100. ${verdict(r.score)}`);
  for (const f of r.finds) console.log(`  ${kinds[f.kind].name.padEnd(14)}${f.value}`);
}
