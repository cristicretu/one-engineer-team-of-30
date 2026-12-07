import { DurableObject } from "cloudflare:workers";
import STARTER from "../../client/generated/starter.json";
import { boardHtml } from "../../server/board.js";
import { installSh, installPs1 } from "../../server/install.js";
import { landingHtml } from "./landing.js";

const pointsFor = (n) => (n >= 18 ? 5 : n >= 13 ? 3 : n >= 6 ? 2 : 1);
const UNLOCK = [1, 2, 6, 10, 20];
const pointsOf = (bugs) => bugs.reduce((t, b) => t + pointsFor(Number(String(b).slice(3))), 0);
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...CORS } });
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization, x-agent" };
const fail = (status, error) => json({ error }, status);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const origin = url.origin;
    if (req.method === "GET" && url.pathname === "/") return new Response(landingHtml(origin), { headers: { "content-type": "text/html; charset=utf-8" } });
    if (req.method === "GET" && url.pathname === "/install") return new Response(installSh(origin), { headers: { "content-type": "text/plain" } });
    if (req.method === "GET" && url.pathname === "/install.ps1") return new Response(installPs1(origin), { headers: { "content-type": "text/plain" } });
    if (req.method === "GET" && url.pathname.startsWith("/dl/")) return download(env, url.pathname.slice(4), req);
    const stub = env.WORKSHOP.get(env.WORKSHOP.idFromName("workshop"));
    return stub.fetch(req);
  },
};

async function download(env, name, req) {
  if (!/^tram-agent-[a-z0-9-]+(\.exe)?$/.test(name)) return new Response("not found", { status: 404 });
  const gz = /gzip/.test(req.headers.get("accept-encoding") ?? "");
  const obj = await env.DL.get(`${name}.gz`);
  if (!obj) return new Response("not found", { status: 404 });
  if (gz) return new Response(obj.body, { headers: { "content-type": "application/octet-stream", "content-encoding": "gzip" }, encodeBody: "manual" });
  return new Response(obj.body.pipeThrough(new DecompressionStream("gzip")), { headers: { "content-type": "application/octet-stream" } });
}

export class Workshop extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS student (token TEXT PRIMARY KEY, name TEXT, tokens INTEGER DEFAULT 0, cost REAL DEFAULT 0, bugs TEXT DEFAULT '[]', joined INTEGER, files TEXT DEFAULT '[]');
      CREATE TABLE IF NOT EXISTS said (token TEXT, line TEXT, PRIMARY KEY (token, line)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS feed (at INTEGER, kind TEXT, text TEXT);
      CREATE TABLE IF NOT EXISTS first (bug TEXT PRIMARY KEY, name TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS fixed (bug TEXT, token TEXT, PRIMARY KEY (bug, token));
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);`);
    this.active = new Map();
  }

  open() {
    const now = Date.now();
    const start = Date.parse(this.env.WORKSHOP_START || "");
    const end = Date.parse(this.env.WORKSHOP_END || "");
    if (start && now < start) return "The workshop hasn't started yet.";
    if (end && now > end) return "The workshop has ended. Keep going with your own key: set OPENROUTER_API_KEY and run tram-agent again.";
    return null;
  }

  student(token) {
    return token ? this.sql.exec("SELECT * FROM student WHERE token = ?", token).toArray()[0] : undefined;
  }

  level() {
    const v = this.sql.exec("SELECT v FROM kv WHERE k = 'level'").toArray()[0]?.v;
    return v === undefined ? UNLOCK.length - 1 : Math.min(UNLOCK.length - 1, Number(v));
  }

  unlocked() {
    return UNLOCK[this.level()];
  }

  // a student's next phase opens once every bug in their current phases is fixed; the slides can open more for everyone
  unlockedFor(bugs) {
    const fixed = new Set([...bugs].map((x) => Number(String(x).replace("bug", ""))));
    let p = 0;
    while (p < UNLOCK.length - 1 && Array.from({ length: UNLOCK[p] }, (_, k) => k + 1).every((n) => fixed.has(n))) p++;
    return UNLOCK[Math.max(p, this.level())];
  }

  budget() {
    return Number(this.env.BUDGET || 4_000_000);
  }

  push(kind, text) {
    this.sql.exec("INSERT INTO feed VALUES (?, ?, ?)", Date.now(), kind, text);
  }

  async fetch(req) {
    const url = new URL(req.url);
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === "GET /board") return new Response(boardHtml(), { headers: { "content-type": "text/html; charset=utf-8" } });
      if (route === "GET /api/leaderboard") return json(this.leaderboard());
      const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
      if (route === "POST /api/admin") return this.admin(body);
      const closed = this.open();
      if (closed && route !== "POST /api/me") return fail(403, closed);
      if (route === "POST /api/join") return this.join(body);
      if (route === "POST /api/me") return this.me(body);
      if (route === "POST /api/score") return this.score(body);
      if (route === "POST /v1/chat/completions") return this.chat(req, body);
      return fail(404, "not found");
    } catch (e) {
      return fail(500, e.message);
    }
  }

  join(b) {
    if (String(b.code ?? "").trim() !== this.env.WORKSHOP_CODE) return fail(403, "Wrong workshop code. It's on the slide.");
    const name = String(b.name ?? "anon").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 24) || "anon";
    const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
    this.sql.exec("INSERT INTO student (token, name, joined) VALUES (?, ?, ?)", token, name, Date.now());
    return json({ token, name, model: this.env.MODEL, budget: this.budget(), level: this.level(), unlocked: this.unlockedFor([]) });
  }

  me(b) {
    const s = this.student(b.token);
    if (!s) return fail(401, "Unknown student. Delete .workshop.json and run tram-agent again to rejoin.");
    return json({ name: s.name, model: this.env.MODEL, budget: this.budget(), tokensUsed: s.tokens, tokensLeft: Math.max(0, this.budget() - s.tokens), bugs: JSON.parse(s.bugs), level: this.level(), unlocked: this.unlockedFor(JSON.parse(s.bugs)) });
  }

  async chat(req, body) {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const s = this.student(token);
    if (!s) return fail(401, "Unknown student.");
    if (s.tokens >= this.budget()) return fail(403, "Your token budget is used up. Type /score to see your result.");
    this.active.set(`${token}:${req.headers.get("x-agent") ?? ""}`, Date.now());
    const upstream = { model: this.env.MODEL, ...(this.env.FALLBACK_MODEL ? { models: [this.env.MODEL, this.env.FALLBACK_MODEL] } : {}), messages: body.messages, tools: body.tools, max_tokens: Math.min(Number(body.max_tokens) || 8000, 8000), temperature: body.temperature ?? 0.2, usage: { include: true } };
    if (this.env.PROVIDER_ROUTING) upstream.provider = JSON.parse(this.env.PROVIDER_ROUTING);
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.env.API_KEY}` },
      body: JSON.stringify(upstream),
    });
    if (!res.ok) return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json", ...CORS } });
    const data = await res.json();
    const cached = data.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    // cached input costs a tenth, so it counts a tenth against the budget
    const used = Math.round((data.usage?.prompt_tokens ?? 0) - cached * 0.9 + (data.usage?.completion_tokens ?? 0));
    this.sql.exec("UPDATE student SET tokens = tokens + ?, cost = cost + ? WHERE token = ?", used, Number(data.usage?.cost ?? 0), token);
    for (const call of data.choices?.[0]?.message?.tool_calls ?? []) {
      let args;
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        continue;
      }
      const text = [args.new_text, args.content].filter((x) => typeof x === "string").join("\n");
      for (const line of new Set(text.split("\n").map((l) => l.trim()).filter(Boolean))) this.sql.exec("INSERT OR IGNORE INTO said VALUES (?, ?)", token, line.slice(0, 500));
      if (typeof args.old_text === "string" && typeof args.new_text === "string" && !args.old_text.trim().includes("\n") && !args.new_text.trim().includes("\n"))
        this.sql.exec("INSERT OR IGNORE INTO said VALUES (?, ?)", token, `\u0001${args.old_text.trim()}\u0001${args.new_text.trim()}`.slice(0, 500));
    }
    data.workshop = { tokensLeft: Math.max(0, this.budget() - s.tokens - used) };
    return json(data);
  }

  // Lines a student's code gained over the starter must all have come out of their model, so hand edits don't score.
  handEdited(token, files) {
    const bad = [];
    let edits;
    for (const [p, text] of Object.entries(files ?? {})) {
      if (typeof text !== "string" || text.length > 200_000 || !/^(src|data)\//.test(p)) continue;
      const starterLines = String(STARTER[p] ?? "").split("\n").map((l) => l.trim());
      const before = new Set(starterLines);
      for (const line of new Set(text.split("\n").map((l) => l.trim()).filter(Boolean))) {
        if (before.has(line)) continue;
        if (this.sql.exec("SELECT 1 FROM said WHERE token = ? AND line = ?", token, line.slice(0, 500)).toArray().length) continue;
        edits ??= this.sql.exec("SELECT line FROM said WHERE token = ? AND substr(line, 1, 1) = ?", token, "\u0001").toArray().map((r) => r.line.split("\u0001").slice(1));
        if (edits.some(([o, n]) => o && starterLines.some((l) => l.includes(o) && l.replace(o, n).trim() === line))) continue;
        bad.push(`${p}: ${line.slice(0, 60)}`);
      }
    }
    return bad;
  }

  score(b) {
    const s = this.student(b.token);
    if (!s) return fail(401, "Unknown student.");
    const mine = new Set(JSON.parse(s.bugs));
    const rejected = [];
    const kept = [];
    const offered = new Set((b.submissions ?? []).slice(0, 30).filter((x) => x.core).flatMap((x) => x.bugs ?? []).filter((x) => /^bug(0[1-9]|1\d|20)$/.test(x)));
    let cap = this.unlockedFor(mine);
    for (let prev = -1; prev !== cap; ) (prev = cap), (cap = this.unlockedFor([...mine, ...[...offered].filter((x) => Number(x.slice(3)) <= cap)]));
    for (const sub of (b.submissions ?? []).slice(0, 30)) {
      const bugs = (sub.bugs ?? []).filter((x) => /^bug(0[1-9]|1\d|20)$/.test(x) && Number(x.slice(3)) <= cap);
      if (!sub.core || !bugs.length) continue;
      const bad = this.handEdited(s.token, sub.files);
      if (bad.length) {
        rejected.push(`${bugs.length === 1 ? "A fix passes" : "Fixes pass"} the tests, but some lines weren't written by your agent, so they don't count: ${bad.slice(0, 2).join(" · ")}`);
        continue;
      }
      kept.push(sub.files);
      for (const bug of bugs) {
        if (mine.has(bug)) continue;
        mine.add(bug);
        const n = Number(bug.slice(3));
        this.sql.exec("INSERT OR IGNORE INTO fixed VALUES (?, ?)", bug, s.token);
        const first = this.sql.exec("SELECT name FROM first WHERE bug = ?", bug).toArray()[0];
        if (!first) {
          this.sql.exec("INSERT INTO first VALUES (?, ?, ?)", bug, s.name, Date.now());
          this.push(n >= 18 ? "bounty" : "first", `${s.name} is the first to fix bug ${n}  +${pointsFor(n)}`);
        } else this.push("fix", `${s.name} fixed bug ${n}  +${pointsFor(n)}`);
      }
    }
    for (const r of (b.reviews ?? []).slice(0, 50)) {
      const bug = `bug${String(r.bug).padStart(2, "0")}`;
      if (r.score >= 4 && !mine.has(bug)) {
        this.push("caught", `${s.name}'s reviewer gave ${r.score}/5 to a fix for bug ${r.bug} that the tests reject`);
        this.sql.exec("INSERT INTO kv VALUES ('approvedBroken', '1') ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1");
      }
    }
    const bugs = [...mine].sort();
    this.sql.exec("UPDATE student SET bugs = ?, files = ? WHERE token = ?", JSON.stringify(bugs), JSON.stringify(kept.length ? kept : JSON.parse(s.files)), s.token);
    return json({ bugs, points: pointsOf(bugs), tokensLeft: Math.max(0, this.budget() - s.tokens), rejected, level: this.level(), unlocked: this.unlockedFor(JSON.parse(this.student(b.token).bugs)) });
  }

  leaderboard() {
    const all = this.sql.exec("SELECT name, tokens, bugs FROM student").toArray().map((s) => ({ name: s.name, tokens: s.tokens, bugs: JSON.parse(s.bugs) }));
    const rows = all.filter((s) => s.bugs.length).map((s) => ({ name: s.name, bugs: s.bugs.length, points: pointsOf(s.bugs), tokens: s.tokens })).sort((a, b) => b.points - a.points || a.tokens - b.tokens);
    const grid = Array.from({ length: 20 }, (_, i) => {
      const bug = `bug${String(i + 1).padStart(2, "0")}`;
      return {
        bug: i + 1, points: pointsFor(i + 1),
        fixers: this.sql.exec("SELECT COUNT(*) AS n FROM fixed WHERE bug = ?", bug).one().n,
        first: this.sql.exec("SELECT name FROM first WHERE bug = ?", bug).toArray()[0]?.name ?? null,
      };
    });
    const cutoff = Date.now() - 30_000;
    const agents = [...this.active.values()].filter((t) => t > cutoff).length;
    const feed = this.sql.exec("SELECT kind, text, at FROM feed ORDER BY at DESC LIMIT 8").toArray();
    const approvedBroken = Number(this.sql.exec("SELECT v FROM kv WHERE k = 'approvedBroken'").toArray()[0]?.v ?? 0);
    return { level: this.level(), unlocked: 20, rows, totalBugs: rows.reduce((n, r) => n + r.bugs, 0), students: all.length, agents, grid, feed, approvedBroken, leader: rows[0]?.name ?? null };
  }

  admin(b) {
    if (!this.env.ADMIN_TOKEN || b.admin !== this.env.ADMIN_TOKEN) return fail(403, "admin only");
    if (b.action === "students") return json(this.sql.exec("SELECT name, tokens, cost, bugs FROM student ORDER BY tokens DESC").toArray().map((s) => ({ ...s, bugs: JSON.parse(s.bugs) })));
    if (b.action === "export") return json(this.sql.exec("SELECT name, tokens, bugs, files FROM student").toArray().map((s) => ({ name: s.name, tokens: s.tokens, bugs: JSON.parse(s.bugs), files: JSON.parse(s.files) })));
    if (b.action === "reset") {
      for (const t of ["student", "said", "feed", "first", "fixed", "kv"]) this.sql.exec(`DELETE FROM ${t}`);
      this.sql.exec("INSERT INTO kv VALUES ('level', '0')");
      return json({ ok: true, level: 0, unlocked: UNLOCK[0] });
    }
    if (b.action === "level") {
      const level = Number(b.level);
      if (!Number.isInteger(level) || level < 0 || level >= UNLOCK.length) return fail(400, `level must be 0 to ${UNLOCK.length - 1}`);
      this.sql.exec("INSERT INTO kv VALUES ('level', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", String(level));
      this.push("level", `Level ${level}: bugs ${UNLOCK[level] > 1 ? `1–${UNLOCK[level]}` : "1"} are open`);
      return json({ ok: true, level, unlocked: UNLOCK[level] });
    }
    return fail(400, "unknown action");
  }
}
