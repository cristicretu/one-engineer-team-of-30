import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync, renameSync, statSync, createReadStream } from "node:fs";
import { join, resolve } from "node:path";
import { makeLlm } from "./llm.js";
import { Workspace, loadPristine } from "./workspace.js";
import { AgentSession } from "./agent.js";
import { makeVerifier, score, TEST_NAMES } from "./verifier.js";
import { installSh, installPs1 } from "./install.js";
import { boardHtml } from "./board.js";
import { makeLive, pointsFor, pointsOf } from "./live.js";

const env = process.env;
const root = resolve(import.meta.dirname, "..");
const cfg = {
  port: Number(env.PORT ?? 8787),
  code: env.WORKSHOP_CODE ?? "change-me",
  adminToken: env.ADMIN_TOKEN ?? "",
  start: env.WORKSHOP_START ? Date.parse(env.WORKSHOP_START) : 0,
  end: env.WORKSHOP_END ? Date.parse(env.WORKSHOP_END) : Infinity,
  provider: env.PROVIDER ?? "openai",
  baseUrl: env.BASE_URL ?? "https://openrouter.ai/api/v1",
  apiKey: env.API_KEY ?? "",
  model: env.MODEL ?? "deepseek/deepseek-v4.1-flash",
  providerRouting: env.PROVIDER_ROUTING ? JSON.parse(env.PROVIDER_ROUTING) : undefined,
  maxTokens: Number(env.MAX_TOKENS ?? 4000),
  maxSteps: Number(env.MAX_STEPS ?? 30),
  studentTokenBudget: Number(env.STUDENT_TOKEN_BUDGET ?? 4_000_000),
  maxLiveSessions: Number(env.MAX_LIVE_SESSIONS ?? 6),
  starterDir: env.STARTER_DIR ?? join(root, "starter"),
  hiddenDir: env.HIDDEN_DIR ?? join(root, "course", "hidden"),
  verifyConcurrency: Number(env.VERIFY_CONCURRENCY ?? 6),
  dataDir: env.DATA_DIR ?? join(root, "server", "data"),
  claudeBin: env.CLAUDE_BIN ?? "claude",
  publicUrl: env.PUBLIC_URL ?? "",
  dlBase: (env.DL_BASE ?? "").replace(/\/$/, ""),
  distDir: env.DIST_DIR ?? join(root, "dist"),
};

if (cfg.provider === "openai" && !cfg.apiKey) {
  console.error("API_KEY is not set. Set it, or use PROVIDER=claude-cli for local testing.");
  process.exit(1);
}

mkdirSync(join(cfg.dataDir, "transcripts"), { recursive: true });
const llm = makeLlm(cfg);
const verify = makeVerifier(cfg);
const pristine = loadPristine(cfg.starterDir);
const live = makeLive(verify);

const students = new Map();
const byToken = new Map();
const workspaces = new Map();
const sessions = new Map();

const id = (p) => `${p}_${randomBytes(6).toString("hex")}`;
const now = () => Date.now();

function open() {
  return now() >= cfg.start && now() <= cfg.end;
}

function auth(body) {
  const s = byToken.get(String(body?.token ?? ""));
  if (!s) throw httpError(401, "Unknown session. Run: node harness.js join <name>");
  return s;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function ownWorkspace(student, wsId) {
  const ws = workspaces.get(String(wsId ?? ""));
  if (!ws || ws.studentId !== student.id) throw httpError(404, "Unknown workspace. Run: node harness.js sync");
  return ws;
}

function ownSession(student, sid) {
  const s = sessions.get(String(sid ?? ""));
  if (!s || s.student.id !== student.id) throw httpError(404, "Unknown agent session");
  return s;
}

function persist(session) {
  const f = join(cfg.dataDir, "transcripts", `${session.student.id}.jsonl`);
  appendFileSync(f, JSON.stringify({
    session: session.id, student: session.student.name, ws: session.ws.id, kind: session.kind, bug: session.bug,
    tokens: session.tokens, cost: session.cost ?? 0, steps: session.steps, flags: session.flags, result: session.result, transcript: session.transcript,
    messages: session.messages,
  }) + "\n");
  saveState();
}

let saveTimer = null;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const state = {
      students: [...students.values()].map((s) => ({ id: s.id, name: s.name, token: s.token, tokens: s.tokens, cost: s.cost ?? 0, workspaces: s.workspaces, best: s.best, rules: s.rules })),
      live: live.state,
      workspaces: [...workspaces.values()].map((w) => ({ id: w.id, studentId: w.studentId, rev: w.rev, files: w.snapshot(), changed: [...w.changed] })),
    };
    writeFileSync(join(cfg.dataDir, "state.json.tmp"), JSON.stringify(state));
    renameSync(join(cfg.dataDir, "state.json.tmp"), join(cfg.dataDir, "state.json"));
  }, 500);
}

function loadState() {
  const f = join(cfg.dataDir, "state.json");
  if (!existsSync(f)) return;
  const state = JSON.parse(readFileSync(f, "utf8"));
  for (const w of state.workspaces) {
    const ws = new Workspace(w.id, w.studentId, new Map(Object.entries(w.files)));
    ws.rev = w.rev;
    ws.changed = new Map(w.changed);
    workspaces.set(ws.id, ws);
  }
  if (state.live) Object.assign(live.state, state.live);
  for (const s of state.students) {
    const student = { ...s, live: new Set() };
    students.set(student.id, student);
    byToken.set(student.token, student);
  }
  console.log(`restored ${students.size} students and ${workspaces.size} workspaces`);
}
loadState();

async function stepPayload(session, sinceRev, results) {
  if (session.pending.length && (results || session.stopRequested)) session.acceptRunResults(results);
  if (session.status === "running" && !session.pending.length) {
    session.busy = true;
    try {
      await session.advance();
    } catch (e) {
      session.finish(session.kind === "review" ? { score: 1, reasons: `model error: ${e.message}` } : { summary: `model error: ${e.message}` });
    } finally {
      session.busy = false;
    }
  }
  saveState();
  if (session.status === "running") session.student.live.add(session.id);
  if (session.status === "done" && !session.persisted) {
    session.persisted = true;
    session.student.live.delete(session.id);
    persist(session);
    live.onDone(session).then(saveState);
  }
  return {
    sessionId: session.id,
    status: session.status === "done" ? "done" : "run",
    runs: session.status === "running" ? session.pending : [],
    files: session.ws.changesSince(Number(sinceRev) || 0),
    rev: session.ws.rev,
    events: session.takeEvents(),
    result: session.result,
    tokens: session.tokens,
    tokensLeft: Math.max(0, cfg.studentTokenBudget - session.student.tokens),
    free: !!session.free,
    diff: session.status === "done" && session.kind === "fix" ? session.publicDiff().slice(0, 8000) : undefined,
  };
}

async function report(student) {
  const perWorkspace = await Promise.all(student.workspaces.map(async (wsId) => ({ workspace: wsId, ...(await live.credit(student, workspaces.get(wsId))) })));
  saveState();
  const bugs = student.best?.bugs ?? [];
  return { name: student.name, bugsFixed: bugs.length, bugs, points: pointsOf(bugs), tokens: student.tokens, tokensLeft: Math.max(0, cfg.studentTokenBudget - student.tokens), perWorkspace };
}

function leaderboard() {
  const rows = [...students.values()]
    .filter((s) => s.best?.bugs?.length)
    .map((s) => ({ name: s.name, bugs: s.best.bugs.length, points: pointsOf(s.best.bugs), tokens: s.tokens, rules: s.rules ?? "" }))
    .sort((a, b) => b.points - a.points || a.tokens - b.tokens);
  const totalBugs = rows.reduce((n, r) => n + r.bugs, 0);
  const grid = Array.from({ length: 20 }, (_, i) => {
    const key = `bug${String(i + 1).padStart(2, "0")}`;
    return { bug: i + 1, points: pointsFor(i + 1), fixers: live.state.fixedBy[key]?.length ?? 0, first: live.state.firstBlood[key]?.name ?? null };
  });
  const agents = [...students.values()].reduce((n, s) => n + s.live.size, 0);
  return {
    rows: rows.map(({ rules, ...r }) => r), totalBugs, students: students.size, agents, grid,
    feed: live.state.feed.slice(0, 8), approvedBroken: live.state.approvedBroken, leaderRules: rows[0]?.rules ?? "", leader: rows[0]?.name ?? null,
  };
}

const routes = {
  "POST /api/join": async (b) => {
    if (String(b.code ?? "") !== cfg.code) throw httpError(403, "Wrong workshop code.");
    const name = String(b.name ?? "anon").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 24) || "anon";
    const student = { id: id("st"), name, token: randomBytes(24).toString("hex"), tokens: 0, workspaces: [], live: new Set(), best: null };
    students.set(student.id, student);
    byToken.set(student.token, student);
    saveState();
    const extras = {};
    for (const [f, d] of [["AGENTS.md", cfg.starterDir], ["REVIEWER.md", cfg.starterDir], ["WORKSHOP.md", join(root, "client")]]) {
      if (existsSync(join(d, f))) extras[f] = readFileSync(join(d, f), "utf8");
    }
    return { token: student.token, name, model: cfg.model, budget: cfg.studentTokenBudget, extras };
  },
  "POST /api/workspace": async (b) => {
    const student = auth(b);
    if (student.workspaces.length >= 40) throw httpError(429, "Workspace limit reached.");
    const from = b.from ? ownWorkspace(student, b.from) : null;
    const ws = from ? Workspace.fork(id("ws"), student.id, from) : new Workspace(id("ws"), student.id, pristine);
    if (!from) for (const p of ws.files.keys()) ws.changed.set(p, 0);
    workspaces.set(ws.id, ws);
    student.workspaces.push(ws.id);
    saveState();
    return { workspaceId: ws.id, files: ws.snapshot(), rev: ws.rev };
  },
  "POST /api/files": async (b) => {
    const student = auth(b);
    const ws = ownWorkspace(student, b.workspaceId);
    return { files: ws.snapshot(), rev: ws.rev };
  },
  "POST /api/agent/start": async (b) => {
    const student = auth(b);
    const ws = ownWorkspace(student, b.workspaceId);
    if (student.live.size >= cfg.maxLiveSessions) throw httpError(429, `At most ${cfg.maxLiveSessions} agents at once.`);
    const free = b.noRules && parseInt(b.bug, 10) === 1;
    if (!free && student.tokens >= cfg.studentTokenBudget) throw httpError(429, "Your token budget is used up. Run ./report.sh to see your score.");
    const bug = parseInt(b.bug, 10);
    const kind = b.kind === "review" ? "review" : b.kind === "chat" ? "chat" : "fix";
    if (kind !== "chat" && !(bug >= 1 && bug <= 20)) throw httpError(400, "bug must be 1..20");
    if (kind === "fix") ws.baseline = new Map(ws.files);
    if (kind === "chat" && !String(b.say ?? "").trim()) throw httpError(400, "say something");
    if (!b.noRules && b.agentsMd) student.rules = String(b.agentsMd).slice(0, 1500);
    const session = new AgentSession({
      id: id("ag"), student, ws, kind, bug, agentsMd: b.agentsMd, reviewerMd: b.reviewerMd, noRules: !!b.noRules,
      feedback: b.feedback, say: b.say, llm, maxSteps: cfg.maxSteps,
    });
    session.free = free;
    session.onTokens = (n) => {
      if (!free) student.tokens += n;
    };
    session.outOfBudget = () => !free && student.tokens >= cfg.studentTokenBudget;
    sessions.set(session.id, session);
    student.live.add(session.id);
    return stepPayload(session, b.rev);
  },
  "POST /api/agent/step": async (b) => {
    const student = auth(b);
    const session = ownSession(student, b.sessionId);
    if (session.busy) throw httpError(409, "This agent is already working.");
    return stepPayload(session, b.rev, Array.isArray(b.results) ? b.results : undefined);
  },
  "POST /api/agent/say": async (b) => {
    const student = auth(b);
    const session = ownSession(student, b.sessionId);
    if (session.kind !== "chat") throw httpError(400, "not a chat");
    if (session.status === "running") throw httpError(409, "The agent is still working.");
    if (student.live.size >= cfg.maxLiveSessions) throw httpError(429, `At most ${cfg.maxLiveSessions} agents at once.`);
    if (student.tokens >= cfg.studentTokenBudget) throw httpError(429, "Your token budget is used up. Type /score to see your result.");
    if (!String(b.say ?? "").trim()) throw httpError(400, "say something");
    if (b.agentsMd) student.rules = String(b.agentsMd).slice(0, 1500);
    session.ws.baseline = new Map(session.ws.files);
    session.say(b.say, b.agentsMd);
    session.persisted = false;
    student.live.add(session.id);
    return stepPayload(session, b.rev);
  },
  "POST /api/agent/stop": async (b) => {
    const session = ownSession(auth(b), b.sessionId);
    session.stopRequested = true;
    session.abortCtl?.abort();
    return { ok: true };
  },

  "POST /api/me": async (b) => {
    const student = auth(b);
    return { name: student.name, tokens: student.tokens, tokensLeft: Math.max(0, cfg.studentTokenBudget - student.tokens), budget: cfg.studentTokenBudget, model: cfg.model };
  },
  "POST /api/report": async (b) => report(auth(b)),
  "GET /api/leaderboard": async () => leaderboard(),
  "GET /board": async () => ({ html: boardHtml() }),
  "POST /api/admin": async (b) => {
    if (!cfg.adminToken || !safeEq(String(b.admin ?? ""), cfg.adminToken)) throw httpError(403, "no");
    if (b.action === "students") return [...students.values()].map((s) => ({ id: s.id, name: s.name, tokens: s.tokens, cost: s.cost ?? 0, best: s.best, workspaces: s.workspaces }));
    if (b.action === "transcript") {
      const f = join(cfg.dataDir, "transcripts", `${String(b.studentId).replace(/[^\w]/g, "")}.jsonl`);
      return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    }
    if (b.action === "verify-all") {
      const out = [];
      for (const s of students.values()) out.push(await report(s));
      return out;
    }
    throw httpError(400, "unknown action");
  },
};

function safeEq(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const OPEN_ALWAYS = new Set(["GET /api/leaderboard", "GET /board", "POST /api/admin"]);

const BIN = /^\/dl\/(tram-agent-(?:darwin-arm64|darwin-x64|linux-x64|linux-arm64|windows-x64\.exe))$/;

createServer(async (req, res) => {
  const key = `${req.method} ${req.url.split("?")[0]}`;
  const base = cfg.publicUrl || `${req.headers["x-forwarded-proto"] ?? "http"}://${req.headers.host}`;
  if (key === "GET /install" || key === "GET /install.ps1") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    return res.end(key.endsWith("ps1") ? installPs1(base) : installSh(base));
  }
  const bin = req.method === "GET" && req.url.match(BIN);
  if (bin) {
    const f = join(cfg.distDir, bin[1]);
    if (!existsSync(f)) {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("not built: run course/build-agent.sh");
    }
    const gz = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "") && existsSync(`${f}.gz`);
    const file = gz ? `${f}.gz` : f;
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": statSync(file).size, ...(gz ? { "content-encoding": "gzip" } : {}) });
    return createReadStream(file).pipe(res);
  }
  const route = routes[key];
  try {
    if (!route) throw httpError(404, "not found");
    if (!OPEN_ALWAYS.has(key) && !open()) throw httpError(403, "The workshop is over. Set OPENROUTER_API_KEY to keep using the harness on your own account.");
    let body = {};
    if (req.method === "POST") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 400_000) throw httpError(413, "request too large");
      }
      body = raw ? JSON.parse(raw) : {};
    }
    const out = await route(body);
    if (key === "GET /board") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(out.html);
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(out));
  } catch (e) {
    res.writeHead(e.status ?? 500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: e.status ? e.message : `server error: ${e.message}` }));
    if (!e.status) console.error(e);
  }
}).listen(cfg.port, () => {
  console.log(`workshop server on :${cfg.port} · provider ${cfg.provider} · model ${cfg.model} · tests in Lua sandbox · ${pristine.size} starter files · tests ${TEST_NAMES.length}`);
});
