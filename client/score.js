import tests from "./generated/tests.json" with { type: "json" };
import { runLua } from "./lua-sandbox.js";

export const TEST_NAMES = ["core", ...Array.from({ length: 20 }, (_, i) => `bug${String(i + 1).padStart(2, "0")}`)];
export const pointsFor = (n) => (n >= 18 ? 5 : n >= 13 ? 3 : n >= 6 ? 2 : 1);

const key = new TextEncoder().encode(tests.key);
const unhide = (b64) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).map((b, i) => b ^ key[i % key.length]);

let mounted;
function hiddenFiles() {
  mounted ??= Object.entries(tests.tests).map(([f, b64]) => [`/hidden/${f}`, unhide(b64)]);
  return mounted;
}

const ALL_BUGS = new TextDecoder().decode(unhide(tests.bugs));
const HINTS = JSON.parse(new TextDecoder().decode(unhide(tests.hints)));
export const hintFor = (n) => HINTS[String(n)] ?? null;

// BUGS.md as a student sees it: only the reports unlocked so far.
export function bugsMd(unlocked) {
  const parts = ALL_BUGS.split(/\n(?=## Bug \d+)/);
  const kept = parts.filter((p) => { const m = p.match(/^## Bug (\d+)/); return !m || Number(m[1]) <= unlocked; });
  const tail = unlocked < 20 ? `\n\n---\n\nBugs ${unlocked + 1}–20 unlock at the next level.\n` : "\n";
  return kept.join("\n").trimEnd() + tail;
}

// Runs the hidden tests on this machine, in the Lua sandbox. Returns { core, bugs: ["bug01", ...] }.
export async function runHiddenTests(files, wasmUri) {
  const pass = {};
  for (const name of TEST_NAMES) {
    const r = await runLua(files, "file", "/hidden/run.lua", ["/app", name], { wasmUri, extra: hiddenFiles() });
    pass[name] = (r.output.trimEnd().split("\n").pop() ?? "").startsWith(`PASS ${name}`);
  }
  return { core: pass.core, bugs: pass.core ? TEST_NAMES.slice(1).filter((n) => pass[n]) : [] };
}
