import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runLua } from "../client/lua-sandbox.js";

const [hiddenDir, wasmUri, ...names] = process.argv.slice(2);
const files = new Map(JSON.parse(readFileSync(0, "utf8")));
const extra = readdirSync(hiddenDir).filter((f) => f.endsWith(".lua")).map((f) => [`/hidden/${f}`, readFileSync(join(hiddenDir, f))]);
for (const name of names) {
  const r = await runLua(files, "file", "/hidden/run.lua", ["/app", name], { wasmUri, extra });
  const line = r.output.trimEnd().split("\n").pop() ?? "";
  process.stdout.write(`${line.startsWith(`PASS ${name}`) || line.startsWith(`FAIL ${name}`) ? line : `FAIL ${name}: ${line.slice(0, 200)}`}\n`);
}
