import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, dirname, sep, posix } from "node:path";

const normalize = (p) => posix.normalize(String(p).replace(/\\/g, "/"));

const INCLUDE = ["src", "data", "docs", "tram", "README.md", "BUGS.md"];
const READ_ONLY = /^(docs\/|BUGS\.md$|README\.md$|AGENTS\.md$|REVIEWER\.md$|Dockerfile$|harness\.js$|.*\.sh$)/;

export function loadPristine(dir) {
  const files = new Map();
  const walk = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
    else files.set(relative(dir, p).split(sep).join("/"), readFileSync(p, "utf8"));
  };
  for (const entry of INCLUDE) {
    try {
      walk(join(dir, entry));
    } catch {}
  }
  return files;
}

export class Workspace {
  constructor(id, studentId, files) {
    this.id = id;
    this.studentId = studentId;
    this.files = new Map(files);
    this.rev = 0;
    this.changed = new Map();
  }

  static fork(id, studentId, from) {
    const ws = new Workspace(id, studentId, from.files);
    ws.rev = 0;
    for (const p of from.files.keys()) ws.changed.set(p, 0);
    return ws;
  }

  clean(path) {
    if (typeof path !== "string" || !path) throw new Error("path is required");
    const p = normalize(path).replace(/^(\.\/)+/, "").replace(/\/+$/, "");
    if (p.startsWith("..") || p.startsWith("/")) throw new Error(`path outside the repo: ${path}`);
    return p;
  }

  list(dir = "") {
    const d = dir && !/^[./]*$/.test(dir) ? this.clean(dir) : "";
    const out = [...this.files.keys()].filter((p) => !d || p === d || p.startsWith(d + "/")).sort();
    return out.length ? out.join("\n") : `no files under ${dir || "/"}`;
  }

  read(path, start, end) {
    const p = this.clean(path);
    if (!this.files.has(p)) throw new Error(`no such file: ${p}. Use list_files to see what exists.`);
    const lines = this.files.get(p).split("\n");
    const s = Math.max(1, start ?? 1);
    const e = Math.min(lines.length, end ?? s + 399);
    const body = lines.slice(s - 1, e).map((l, i) => `${String(s + i).padStart(4)}  ${l}`).join("\n");
    return e < lines.length ? `${body}\n… (${lines.length} lines total; pass start_line to read more)` : body;
  }

  search(pattern) {
    if (!pattern) throw new Error("pattern is required");
    const needle = String(pattern).toLowerCase();
    const hits = [];
    for (const [p, c] of this.files) {
      c.split("\n").forEach((l, i) => {
        if (l.toLowerCase().includes(needle)) hits.push(`${p}:${i + 1}: ${l.slice(0, 200)}`);
      });
    }
    return hits.length ? hits.slice(0, 80).join("\n") + (hits.length > 80 ? `\n… ${hits.length - 80} more` : "") : "no matches";
  }

  writable(p) {
    if (READ_ONLY.test(p)) throw new Error(`${p} is read-only for the agent`);
  }

  edit(path, oldText, newText) {
    const p = this.clean(path);
    this.writable(p);
    if (!this.files.has(p)) throw new Error(`no such file: ${p}`);
    if (typeof oldText !== "string" || !oldText) throw new Error("old_text is required");
    if (typeof newText !== "string") throw new Error("new_text is required");
    const c = this.files.get(p);
    const n = c.split(oldText).length - 1;
    if (n === 0) {
      const at = looseMatch(c, oldText);
      if (!at) throw new Error("old_text was not found. Read the file again and copy the text exactly, including whitespace.");
      const lines = c.split("\n");
      lines.splice(at.start, at.count, ...newText.replace(/\n$/, "").split("\n"));
      this.set(p, lines.join("\n"));
      return `edited ${p} (matched lines ${at.start + 1}-${at.start + at.count} ignoring whitespace)`;
    }
    if (n > 1) throw new Error(`old_text appears ${n} times. Include more surrounding lines so it is unique.`);
    this.set(p, c.replace(oldText, () => newText));
    return `edited ${p}`;
  }

  write(path, content) {
    const p = this.clean(path);
    this.writable(p);
    if (typeof content !== "string") throw new Error("content is required");
    if (content.length > 60000) throw new Error("file too large");
    this.set(p, content);
    return `wrote ${p} (${content.split("\n").length} lines)`;
  }

  set(p, content) {
    this.files.set(p, content);
    this.changed.set(p, ++this.rev);
  }

  changesSince(rev) {
    const out = {};
    for (const [p, r] of this.changed) if (r > rev) out[p] = this.files.get(p) ?? null;
    return out;
  }

  snapshot() {
    return Object.fromEntries(this.files);
  }
}

export function diff(before, after) {
  const out = [];
  const paths = new Set([...before.keys(), ...after.keys()]);
  for (const p of [...paths].sort()) {
    const a = before.get(p) ?? "";
    const b = after.get(p) ?? "";
    if (a === b) continue;
    const al = a.split("\n");
    const bl = b.split("\n");
    let s = 0;
    while (s < al.length && s < bl.length && al[s] === bl[s]) s++;
    let ea = al.length - 1;
    let eb = bl.length - 1;
    while (ea >= s && eb >= s && al[ea] === bl[eb]) {
      ea--;
      eb--;
    }
    out.push(`--- ${p}\n+++ ${p}\n@@ line ${s + 1} @@`);
    for (let i = Math.max(0, s - 2); i < s; i++) out.push(`  ${al[i]}`);
    for (let i = s; i <= ea; i++) out.push(`- ${al[i]}`);
    for (let i = s; i <= eb; i++) out.push(`+ ${bl[i]}`);
    for (let i = ea + 1; i < Math.min(al.length, ea + 3); i++) out.push(`  ${al[i]}`);
  }
  return out.join("\n");
}

// The student's real folder: the agent reads and edits these files directly, like Claude Code.
export class LocalWorkspace extends Workspace {
  constructor(dir, pristine) {
    super("local", "me", loadPristine(dir));
    this.dir = dir;
    this.baseline = new Map(Object.entries(pristine));
  }

  set(p, content) {
    super.set(p, content);
    const f = join(this.dir, ...p.split("/"));
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, content);
  }
}

// The model often copies read_file's line numbers or gets indentation wrong. Lua ignores indentation, so match line by line on trimmed text.
function looseMatch(content, oldText) {
  const norm = (l) => l.replace(/^\s*\d+(?:\t| {2})/, "").trim();
  const want = oldText.replace(/\n$/, "").split("\n").map(norm);
  while (want.length && !want[0]) want.shift();
  while (want.length && !want[want.length - 1]) want.pop();
  if (!want.length) return null;
  const have = content.split("\n").map((l) => l.trim());
  const hits = [];
  for (let i = 0; i + want.length <= have.length; i++) if (want.every((w, j) => have[i + j] === w)) hits.push(i);
  return hits.length === 1 ? { start: hits[0], count: want.length } : null;
}
