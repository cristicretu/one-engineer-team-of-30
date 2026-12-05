import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const RUNNER = join(HERE, "hidden-runner.mjs");
const WASM = join(ROOT, "vendor", "wasmoon", "glue.wasm");

export const TEST_NAMES = ["core", ...Array.from({ length: 20 }, (_, i) => `bug${String(i + 1).padStart(2, "0")}`)];

export function makeVerifier(cfg) {
  const cache = new Map();
  const limit = semaphore(Number(cfg.verifyConcurrency ?? 6));
  return async function verify(ws) {
    const h = createHash("sha256");
    for (const p of [...ws.files.keys()].sort()) h.update(p).update("\0").update(ws.files.get(p)).update("\0");
    const key = h.digest("hex");
    if (!cache.has(key)) cache.set(key, limit(() => run(ws)).catch((e) => (cache.delete(key), Promise.reject(e))));
    return cache.get(key);
  };

  async function run(ws) {
    const r = await exec(process.execPath, ["--permission", `--allow-fs-read=${ROOT}`, RUNNER, cfg.hiddenDir, WASM, ...TEST_NAMES], {
      timeout: 120000,
      input: JSON.stringify([...ws.files]),
    });
    if (!r.stdout.trim()) console.error(`hidden tests produced no output (exit ${r.code}): ${r.stderr.slice(-500)}`);
    const out = {};
    for (const name of TEST_NAMES) out[name] = parse(r.stdout, name);
    return out;
  }
}

function semaphore(n) {
  let active = 0;
  const waiting = [];
  return async (fn) => {
    if (active >= n) await new Promise((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

function parse(stdout, name) {
  const line = String(stdout).split("\n").reverse().find((l) => l.startsWith(`PASS ${name}`) || l.startsWith(`FAIL ${name}`));
  if (!line) return { pass: false, why: "no result (timeout or crash)" };
  return { pass: line.startsWith("PASS"), why: line.startsWith("PASS") ? "" : line.slice(5 + name.length + 1).trim().slice(0, 200) };
}

function exec(cmd, args, { timeout, input }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env: {}, stdio: ["pipe", "pipe", "pipe"] });
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
    let stdout = "";
    let stderr = "";
    let all = "";
    let timedOut = false;
    const timer = setTimeout(() => ((timedOut = true), child.kill("SIGKILL")), timeout);
    child.stdout.on("data", (d) => ((stdout += d), (all = (all + d).slice(-20000))));
    child.stderr.on("data", (d) => ((stderr += d), (all = (all + d).slice(-20000))));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, all, timedOut });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + e.message, all: all + e.message, timedOut });
    });
  });
}
export function score(results) {
  const corePass = results.core?.pass ?? false;
  const bugs = TEST_NAMES.slice(1).filter((n) => corePass && results[n]?.pass);
  return { corePass, bugs };
}
