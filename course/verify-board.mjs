// Re-runs the real hidden tests on each student's submitted code, for the final ranking.
import { readFileSync } from "node:fs";
import { runHiddenTests, pointsFor } from "../client/score.js";
const STARTER = JSON.parse(readFileSync(new URL("../client/generated/starter.json", import.meta.url)));
const wasm = new URL("../vendor/wasmoon/glue.wasm", import.meta.url).pathname;
const rows = [];
for (const s of JSON.parse(readFileSync(process.argv[2], "utf8"))) {
  const bugs = new Set();
  for (const changed of s.files) {
    const files = new Map(Object.entries({ ...STARTER, ...changed }).filter(([p]) => p !== "BUGS.md"));
    for (const b of (await runHiddenTests(files, wasm)).bugs) bugs.add(b);
  }
  const verified = [...bugs].filter((b) => s.bugs.includes(b));
  const points = verified.reduce((t, b) => t + pointsFor(Number(b.slice(3))), 0);
  rows.push({ name: s.name, points, claimed: s.bugs.reduce((t, b) => t + pointsFor(Number(b.slice(3))), 0), tokens: s.tokens });
}
rows.sort((a, b) => b.points - a.points || a.tokens - b.tokens);
for (const [i, r] of rows.entries()) console.log(`${String(i + 1).padStart(2)}. ${r.name.padEnd(20)} ${String(r.points).padStart(3)} pts${r.points !== r.claimed ? `  (claimed ${r.claimed})` : ""}  ${Math.round(r.tokens / 1000)}k tokens`);
