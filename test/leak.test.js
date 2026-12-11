import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { copies, text as spec } from "../scripts/sync.mjs";
import { report, scan, verdict } from "../src/index.js";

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
