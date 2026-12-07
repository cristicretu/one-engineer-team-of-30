// Bakes the starter repo, and the hidden tests, bug reports and hints (obfuscated), into client/generated/, for the binary and the Worker.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPristine } from "../client/workspace.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = Object.fromEntries(loadPristine(join(root, "starter")));
for (const [f, d] of [["AGENTS.md", "starter"], ["REVIEWER.md", "starter"], ["WORKSHOP.md", "client"]]) files[f] = readFileSync(join(root, d, f), "utf8");
delete files["BUGS.md"];
writeFileSync(join(root, "client/generated/starter.json"), JSON.stringify(files));

const key = Buffer.from("tram-workshop-not-a-secret-just-not-greppable");
const hide = (buf) => Buffer.from(buf.map((b, i) => b ^ key[i % key.length])).toString("base64");
const hiddenDir = join(root, "course/hidden");
const tests = Object.fromEntries(readdirSync(hiddenDir).filter((f) => f.endsWith(".lua")).map((f) => [f, hide(readFileSync(join(hiddenDir, f)))]));
const bugs = hide(readFileSync(join(root, "starter/BUGS.md")));
const hints = hide(readFileSync(join(root, "course/hints.json")));
writeFileSync(join(root, "client/generated/tests.json"), JSON.stringify({ key: key.toString(), tests, bugs, hints }));
console.log(`starter ${Object.keys(files).length} files, ${Object.keys(tests).length} hidden test files`);
