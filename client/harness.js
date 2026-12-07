#!/usr/bin/env bun
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve, relative, sep } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import WASM from "../vendor/wasmoon/glue.wasm" with { type: "file" };
import STARTER from "./generated/starter.json" with { type: "json" };
import { runCommand } from "./lua-sandbox.js";
import { AgentSession, mentionedBugs } from "./agent.js";
import { LocalWorkspace, loadPristine } from "./workspace.js";
import { PRIMARY, FALLBACK } from "../server/install.js";
import { runHiddenTests, pointsFor, bugsMd, hintFor } from "./score.js";

const ROOT = resolve(process.env.TRAM_DIR ?? process.cwd());
const tty = process.stdout.isTTY;
const c = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = c(2), cyan = c(36), green = c(32), red = c(31), yellow = c(33), bold = c(1), magenta = c(35);
const k = (n) => `${Math.round(n / 1000)}k`;
const MODEL = process.env.MODEL ?? "google/gemini-3.5-flash-lite";
const OWN_KEY = process.env.OPENROUTER_API_KEY;

const CONFIGURED = (process.env.WORKSHOP_SERVER || readLocal(".server", ROOT).trim() || readLocal(".server", dirname(process.execPath)).trim() || PRIMARY).replace(/\/$/, "");
// The custom domain first, workers.dev if the venue network blocks it.
const SERVERS = ([PRIMARY, FALLBACK].includes(CONFIGURED) ? [PRIMARY, FALLBACK] : [CONFIGURED]).filter(Boolean);
let SERVER = SERVERS[0];

async function reach(path, init) {
  for (let tried = 1; ; tried++) {
    try {
      return await fetch(`${SERVER}${path}`, init);
    } catch (e) {
      if (init.signal?.aborted || tried >= SERVERS.length) throw e;
      SERVER = SERVERS[(SERVERS.indexOf(SERVER) + 1) % SERVERS.length];
    }
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const VALUED = ["--say", "--feedback", "--code", "--rounds"];
const parse = (list) => ({
  flags: new Set(list.filter((a) => a.startsWith("--"))),
  args: list.filter((a, i) => !a.startsWith("--") && !VALUED.includes(list[i - 1])),
  opt: (name, def) => {
    const i = list.indexOf(name);
    return i >= 0 && list[i + 1] ? list[i + 1] : def;
  },
});
const cli = parse(rest);

const HELP = `${bold("Talk to the agent")} in plain words: ${cyan("fix bug 7, the spec is in docs/fares.md")}
Mentioning "bug 7" attaches that report from BUGS.md. AGENTS.md is re-read before every message.

  ${cyan("!./tram board Gară 08:00")}   run a command yourself (free)
  ${cyan("/bugs")}                      the 20 bugs and their points
  ${cyan("/score")}                     check your work against the hidden tests
  ${cyan("/new")}                       start a fresh conversation (a long one costs more per message)
  ${cyan("/hint 1")}                    a hint for bug 1, if there is one
  ${cyan("/review 7")}                  a reviewer agent checks your fix for bug 7 using REVIEWER.md
  ${cyan("/goal fix bugs 3 and 4")}     keep going until the hidden tests pass for those bugs (5 rounds max)
  ${cyan("/goal fix bug 3 --rounds 2")} same, at most 2 rounds
  ${cyan("/reset")}                     put src/ and data/ back to the start in the folder the agent works in
Two tram-agents in one folder edit the same files. Tell the agent to make its own worktree (or put that rule in AGENTS.md).
  ${cyan("/board")}                     the link to the live board
  ${cyan("/quit")}                      exit (Ctrl-C twice also works)
Ctrl-C while the agent works stops it.`;

// ───────── interactive ─────────

async function repl() {
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: `${bold(magenta("›"))} `, historySize: 200 });
  const lines = [];
  let running = false;
  let waiter = null;
  let closed = false;
  rl.on("line", (l) => {
    if (waiter) return waiter(l), (waiter = null);
    lines.push(l);
    if (running && l.trim()) console.log(dim(`\n  queued: ${l.trim()}`));
  });
  rl.on("close", () => ((closed = true), waiter?.(null)));
  const next = () => (lines.length ? Promise.resolve(lines.shift()) : closed ? Promise.resolve(null) : new Promise((r) => (waiter = r)));
  const ask = async (q) => {
    process.stdout.write(q);
    const a = await next();
    if (!process.stdin.isTTY) console.log(a ?? "");
    return a ?? "";
  };
  if (!OWN_KEY && !state().token) {
    console.log(bold("\nWelcome to the tram workshop.\n"));
    let name = (await ask("Your name: ")).trim();
    while (/^\/|\b(fix|bug|bugs)\b/i.test(name) || name.length > 40) name = (await ask(yellow("That looks like a task. First your name: "))).trim();
    name ||= "anon";
    const code = process.env.WORKSHOP_CODE || (await ask("Workshop code (on the slide): ")).trim();
    await joinAs(name, code);
  } else if (!existsSync(join(ROOT, "src"))) writeStarter(ROOT);
  const shared = claimFolder();
  let dir = ROOT;
  const me = await refreshLevel(true);
  console.log(`\n${bold("tram agent")} ${dim(`· ${me.name} · ${me.model ?? MODEL}${OWN_KEY ? " · your own key" : ` · ${k(me.tokensLeft)} of ${k(me.budget)} tokens left`}`)}`);
  console.log(dim(`Your repo is in ${ROOT} — open it in your editor. Type /help for commands.\n`));
  if (shared) console.log(dim("Another tram-agent is open here. If both edit the same files they'll collide; tell it to make its own worktree (or add that rule to AGENTS.md).\n"));
  const worktree = (name) => {
    dir = openWorktree(name, dir);
    rl.setPrompt(promptFor(dir));
    if (session) session.ws = new LocalWorkspace(dir, STARTER);
    return `Now working in ${dir}. Your edits and commands happen there for the rest of this conversation.`;
  };

  let session = null;
  let sessionTokens = 0;
  let lastInt = 0;
  let best = new Set(me.bugs ?? []);

  rl.on("SIGINT", () => {
    if (running) {
      session?.stop();
      for (const s of live) s.stop();
      stopLoops = true;
      return console.log(yellow("\nStopping the agent."));
    }
    if (Date.now() - lastInt < 1500) process.exit(0);
    lastInt = Date.now();
    console.log(dim("\n(Ctrl-C again to quit)"));
    rl.prompt();
  });

  for (;;) {
    if (closed) process.stdout.write(`${bold(magenta("›"))} `);
    else rl.prompt();
    const queued = lines.length > 0;
    const line = await next();
    if (line === null) break;
    if (!process.stdin.isTTY || queued) console.log(line);
    running = true;
    stopLoops = false;
    try {
      await dispatch(line.trim());
    } catch (e) {
      console.log(red(e.message));
    }
    running = false;
  }
  process.exit(0);

  async function dispatch(line) {
    if (!line) return;
    if (line.startsWith("!")) {
      const r = await withSpinner(runLocal(line.slice(1), dir));
      if (r.output) process.stdout.write(r.output.endsWith("\n") ? r.output : `${r.output}\n`);
      if (r.exitCode) console.log(dim(`exit code ${r.exitCode}`));
      return;
    }
    await refreshLevel();
    if (line.startsWith("/")) {
      const [name, ...words] = line.slice(1).split(/\s+/);
      const o = parse(words);
      if (name === "help") return console.log(HELP);
      if (name === "quit" || name === "exit") process.exit(0);
      if (name === "new") {
        session = null;
        if (dir !== ROOT) (dir = ROOT), rl.setPrompt(promptFor(dir));
        return console.log(dim("Fresh conversation in the main folder. AGENTS.md still applies."));
      }
      if (name === "board") return console.log(`${SERVER}/board`);
      if (name === "bugs") return listBugs(dir, best);
      if (name === "score" || name === "budget") return void (best = await showScore(best));
      if (name === "hint") {
        const n = need(o.args[0], "bug number");
        if (isLocked(n)) return;
        return console.log(hintFor(n) ? `${yellow(`Hint for bug ${n}:`)} ${hintFor(n)}` : dim(`No hint for bug ${n}. Read its report and the docs it points at.`));
      }
      if (name === "review") {
        if (isLocked(need(o.args[0], "bug number"))) return;
        const r = await runAgent({ kind: "review", bug: need(o.args[0], "bug number"), dir });
        reviews.push({ bug: Number(o.args[0]), score: r.result?.score ?? 1 });
        return;
      }
      if (name === "reset") {
        const n = resetRepo(dir);
        session = null;
        return console.log(`Put ${n} ${n === 1 ? "file" : "files"} in src/ and data/ back to the start. AGENTS.md and REVIEWER.md are untouched. Fresh conversation.`);
      }
      if (name === "goal") {
        const text = o.args.join(" ").trim();
        if (!text) return console.log(yellow("Say what the goal is: /goal fix bugs 3 and 4"));
        await goal({ text, rounds: Number(o.opt("--rounds", 5)), dir, worktree });
        best = await showScore(best);
        return;
      }
      return console.log(yellow(`Unknown command /${name}. Type /help.`));
    }
    const named = mentionedBugs(line);
    for (const n of named) if (isLocked(n)) return;
    const ws = new LocalWorkspace(dir, STARTER);
    const agentsMd = readLocal("AGENTS.md", ROOT);
    if (!session) {
      sessionTokens = 0;
      session = new AgentSession({ ws, kind: "chat", say: line, agentsMd, llm: makeLlm(), runCommand: (cmd) => runLocal(cmd, dir), onEvent: (e) => printEvent(e, "chat"), spawn: canSpawn() ? (tasks) => spawnHelpers(tasks, dir) : undefined, worktree });
    } else {
      session.ws = ws;
      session.spawn = canSpawn() ? (tasks) => spawnHelpers(tasks, dir) : undefined;
      session.say(line, agentsMd);
    }
    const mark = session.transcript.length;
    await withSpinner(session.run(), true);
    const worked = session.transcript.slice(mark).some((e) => e.t === "tool" && ["edit_file", "write_file", "spawn_agents"].includes(e.name));
    console.log(dim(`\n${k(session.tokens - sessionTokens)} tokens${session.tokensLeft !== undefined ? ` · ${k(session.tokensLeft)} left` : ""}`));
    sessionTokens = session.tokens;
    best = await showScore(best, true);
    if (session.stopRequested || session.outOfBudget) return;
    for (const n of named) if (n <= unlocked && !best.has(bugId(n))) console.log(red(worked ? `✗ bug ${n}: the agent says it's done, the hidden tests disagree.` : `✗ bug ${n}: the hidden tests still fail.`));
  }
}

let stopLoops = false;
const reviews = [];
const live = new Set();
const bugId = (n) => `bug${String(n).padStart(2, "0")}`;
const canSpawn = () => !!OWN_KEY || unlocked >= 20;

const alive = (pid) => {
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// Returns true when another tram-agent already holds this folder; only used for a warning.
function claimFolder() {
  const lock = join(ROOT, ".workshop.lock");
  if (alive(Number(readLocal(".workshop.lock", ROOT)))) return true;
  writeFileSync(lock, String(process.pid));
  process.on("exit", () => {
    try {
      if (Number(readLocal(".workshop.lock", ROOT)) === process.pid) unlinkSync(lock);
    } catch {}
  });
  return false;
}

const promptFor = (dir) => `${dir === ROOT ? "" : dim(`[${relative(join(ROOT, ".agents"), dir)}] `)}${bold(magenta("›"))} `;

function openWorktree(name, from) {
  const clean = String(name ?? "").trim();
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(clean) || /^\.+$/.test(clean)) throw new Error("name: letters, digits, dot, dash or underscore, at most 40");
  const d = join(ROOT, ".agents", clean);
  if (!existsSync(join(d, "src"))) forkInto(d, from);
  return d;
}

let spinning = false;
async function withSpinner(promise, betweenEvents = false) {
  if (!tty) return promise;
  const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
  let i = 0;
  spinning = true;
  const t = setInterval(() => spinning && process.stdout.write(`\r${dim(frames[i++ % frames.length])} `), 90);
  try {
    return await promise;
  } finally {
    clearInterval(t);
    spinning = false;
    process.stdout.write("\r  \r");
  }
}

function listBugs(dir, best) {
  const md = readLocal("BUGS.md", dir);
  const titles = [...md.matchAll(/^#{2,3}\s*(?:Bug\s*)?#?(\d+)\b[:.\s—-]*(.*)$/gim)].map((m) => [Number(m[1]), m[2].trim()]);
  for (const [n, title] of titles) {
    const done = best.has(`bug${String(n).padStart(2, "0")}`);
    console.log(`${done ? green("✓") : " "} ${String(n).padStart(2)}  ${yellow(`${pointsFor(n)}pt`)}  ${done ? dim(title) : title}`);
  }
  if (unlocked < 20) console.log(dim(`\n${20 - unlocked} more bugs unlock at later levels.`));
  console.log(dim("Full reports are in BUGS.md."));
}

// Runs the hidden tests here, then sends the result and the agent's changes to the workshop server for the board.
const tested = new Map();
async function showScore(best, quietIfSame = false) {
  const dirs = [ROOT, ...(existsSync(join(ROOT, ".agents")) ? readdirSync(join(ROOT, ".agents")).map((n) => join(ROOT, ".agents", n)) : [])].filter((d) => existsSync(join(d, "src")));
  const submissions = [];
  let coreBroken = false;
  for (const d of dirs) {
    const files = repoFiles(d);
    const key = JSON.stringify([...files]);
    if (!tested.has(d) || tested.get(d).key !== key) tested.set(d, { key, result: await runHiddenTests(files, WASM) });
    const { result } = tested.get(d);
    if (!result.core) coreBroken = true;
    const changed = {};
    for (const [p, text] of files) if (/^(src|data)\//.test(p) && STARTER[p] !== text) changed[p] = text;
    submissions.push({ files: changed, bugs: result.bugs, core: result.core });
  }
  let r;
  if (OWN_KEY) {
    const bugs = [...new Set(submissions.flatMap((s) => s.bugs))].sort();
    r = { bugs, points: bugs.reduce((t, b) => t + pointsFor(Number(b.slice(3))), 0), rejected: [] };
  } else r = await api("/api/score", { token: state().token, submissions, reviews: reviews.splice(0) });
  const fresh = r.bugs.filter((b) => !best.has(b));
  for (const b of fresh) console.log(green(`✓ hidden tests: bug ${Number(b.slice(3))} is fixed  +${pointsFor(Number(b.slice(3)))}`));
  for (const x of r.rejected ?? []) console.log(yellow(`✗ ${x}`));
  if (coreBroken) console.log(yellow("The app's core behaviour is broken in one of your copies, so its fixes don't count until that's fixed."));
  if (!quietIfSame || fresh.length || r.rejected?.length) {
    console.log(bold(`${r.points} ${r.points === 1 ? "point" : "points"}`) + dim(` · ${r.bugs.length} ${r.bugs.length === 1 ? "bug" : "bugs"} fixed${r.tokensLeft !== undefined ? ` · ${k(r.tokensLeft)} tokens left` : ""}`));
  }
  if (r.unlocked) setUnlocked(r.unlocked);
  const open = Array.from({ length: unlocked }, (_, i) => i + 1).filter((n) => !r.bugs.includes(bugId(n)));
  if (!quietIfSame && open.length) console.log(dim(`Not passing yet: ${open.map((n) => `bug ${n}`).join(", ")}`));
  return new Set(r.bugs);
}

// Bugs unlock level by level; the workshop server says how many are open. With your own key, all are.
let unlocked = OWN_KEY ? 20 : 0;

function setUnlocked(n) {
  const before = unlocked;
  unlocked = n;
  const md = bugsMd(n);
  const dirs = [ROOT, ...(existsSync(join(ROOT, ".agents")) ? readdirSync(join(ROOT, ".agents")).map((d) => join(ROOT, ".agents", d)) : [])];
  for (const d of dirs) if (existsSync(join(d, "src")) && readLocal("BUGS.md", d) !== md) writeFileSync(join(d, "BUGS.md"), md);
  if (before && n > before) console.log(yellow(`Next phase: bugs ${before + 1}–${n} are open now. Type /bugs to see them.`));
}

async function refreshLevel(first = false) {
  if (OWN_KEY) {
    setUnlocked(20);
    return { name: "you", tokensLeft: Infinity, bugs: [] };
  }
  try {
    const me = await api("/api/me", { token: state().token });
    setUnlocked(me.unlocked ?? 20);
    return me;
  } catch (e) {
    if (first) throw e;
    if (!unlocked) setUnlocked(1);
  }
}

function isLocked(n) {
  if (Number(n) <= unlocked || Number(n) > 20) return false;
  console.log(yellow(`Bug ${n} isn't open yet. Fix bugs 1–${unlocked} first; then the next ones open.`));
  return true;
}

function printEvent(e, kind) {
  if (spinning) process.stdout.write("\r  \r");
  if (e.t === "think") console.log(dim(`  ${e.text}`));
  else if (e.name === "spawn_agents") return;
  else if (e.t === "tool") console.log(`${cyan("●")} ${e.name === "run" ? `${cyan("$")} ${e.text}` : `${e.name} ${dim(e.text)}`}`);
  else if (e.t === "result") {
    const lines = e.text.split("\n").filter(Boolean);
    if (lines.length) console.log(dim(`  ${lines.slice(0, 4).join("\n  ")}${lines.length > 4 ? "\n  …" : ""}`));
  } else if (e.t === "done") console.log(kind === "chat" ? `\n${e.text}` : green(`✓ ${e.text}`));
}

// ───────── commands used by scripts ─────────

function writeStarter(dir) {
  for (const [p, text] of Object.entries(STARTER)) {
    const f = join(dir, ...p.split("/"));
    if (existsSync(f)) continue;
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text, { mode: p === "tram" ? 0o755 : 0o644 });
  }
}

async function joinAs(name, code) {
  const j = await api("/api/join", { code, name });
  save({ token: j.token, name: j.name });
  writeStarter(ROOT);
  setUnlocked(j.unlocked ?? 20);
  console.log(green(`Joined as ${j.name}. Your repo is ready.`));
}

async function joinCmd() {
  return joinAs(cli.args.join(" ") || "anon", cli.opt("--code", process.env.WORKSHOP_CODE ?? ""));
}

async function fix() {
  if (isLocked(need(cli.args[0], "bug number"))) return;
  await runAgent({ kind: "fix", bug: need(cli.args[0], "bug number"), noRules: cli.flags.has("--no-rules"), feedback: cli.opt("--feedback"), say: cli.opt("--say") });
}

async function review() {
  if (isLocked(need(cli.args[0], "bug number"))) return;
  await runAgent({ kind: "review", bug: need(cli.args[0], "bug number") });
}

async function ask() {
  const s = new AgentSession({ ws: new LocalWorkspace(ROOT, STARTER), kind: "chat", say: cli.args.join(" "), agentsMd: readLocal("AGENTS.md", ROOT), llm: makeLlm(), runCommand: (cmd) => runLocal(cmd, ROOT), onEvent: (e) => printEvent(e, "chat") });
  await s.run();
  console.log(dim(`\n${k(s.tokens)} tokens${s.tokensLeft !== undefined ? ` · ${k(s.tokensLeft)} left` : ""}`));
}

const rulesIn = (md) => md.replace(/^#.*$|^Write the rules a fix must meet.*$/gm, "").trim();

// Rounds of: agent works on the goal, hidden tests for the named bugs, optional reviewer, feedback into the next round.
async function goal({ text, rounds = 5, dir = ROOT, worktree }) {
  rounds = Math.max(1, Math.min(20, rounds || 5));
  const named = mentionedBugs(text);
  for (const n of named) if (isLocked(n)) return;
  let target = named.length ? named : Array.from({ length: unlocked }, (_, i) => i + 1);
  const already = new Set((await runHiddenTests(repoFiles(dir), WASM)).bugs);
  target = target.filter((n) => !already.has(bugId(n)));
  if (!target.length) return console.log(green(named.length ? "Those bugs already pass the hidden tests here." : "Every open bug already passes the hidden tests here."));
  const review = !!rulesIn(readLocal("REVIEWER.md", ROOT));
  console.log(dim(`Goal: ${text}\nChecking ${target.length === 1 ? "bug" : "bugs"} ${target.join(", ")} after each round · up to ${rounds} rounds${review ? " · reviewer on" : ""}`));
  let feedback = "";
  for (let round = 1; round <= rounds; round++) {
    console.log(bold(yellow(`\n━━ round ${round}/${rounds} ━━`)));
    const say = `${text}\n\nFollow the loop in AGENTS.md if there is one.${feedback}`;
    const s = new AgentSession({ ws: new LocalWorkspace(dir, STARTER), kind: "chat", say, agentsMd: readLocal("AGENTS.md", ROOT), llm: makeLlm(), runCommand: (cmd) => runLocal(cmd, dir), onEvent: (e) => printEvent(e, "chat"), spawn: canSpawn() ? (tasks) => spawnHelpers(tasks, dir) : undefined,
      worktree: (name) => {
        const out = worktree ? worktree(name) : `Now working in ${openWorktree(name, dir)}.`;
        dir = openWorktree(name, dir);
        s.ws = new LocalWorkspace(dir, STARTER);
        return out;
      } });
    live.add(s);
    await withSpinner(s.run(), true);
    live.delete(s);
    let tokens = s.tokens;
    const passed = new Set((await runHiddenTests(repoFiles(dir), WASM)).bugs);
    const failing = target.filter((n) => !passed.has(bugId(n)));
    let verdict = null;
    if (failing.length && review && round < rounds && !stopLoops && !s.outOfBudget) {
      const rv = await runAgent({ kind: "review", bug: failing, dir, quiet: true });
      tokens += rv.tokens;
      if (rv.outOfBudget) s.outOfBudget = true;
      verdict = rv.result;
      for (const bug of failing) reviews.push({ bug, score: verdict?.score ?? 1 });
    }
    const left = s.tokensLeft !== undefined ? ` · ${k(s.tokensLeft)} left` : "";
    console.log(`${failing.length ? yellow("↻") : green("✓")} round ${round}: ${target.length - failing.length}/${target.length} passing${failing.length ? ` · still failing: ${failing.map((n) => `bug ${n}`).join(", ")}` : ""}${verdict ? ` · reviewer ${verdict.score}/5` : ""} ${dim(`· ${k(tokens)} tokens${left}`)}`);
    if (!failing.length) return console.log(green("\nGoal reached: the hidden tests pass for every bug in it."));
    if (stopLoops) return console.log(yellow("\nGoal stopped."));
    if (s.outOfBudget) return console.log(yellow("\nGoal stopped: your token budget is used up."));
    feedback = `\n\nThis is round ${round + 1}. You said you were done last round, but the hidden tests still fail for ${failing.map((n) => `bug ${n}`).join(", ")}. Look again: re-read the report and the spec in docs/, and check your fix by running the app.` + (verdict ? `\nA reviewer gave the work ${verdict.score}/5: ${String(verdict.reasons).slice(0, 1500)}` : "");
  }
  console.log(yellow(`\nStopped after ${rounds} rounds without reaching the goal.`));
}

async function goalCmd() {
  await goal({ text: cli.args.join(" "), rounds: Number(cli.opt("--rounds", 5)) });
  await showScore(new Set());
}

// Helper agents for spawn_agents: each in its own .agents/helperN copy, drawn as a live tree.
async function spawnHelpers(tasks, from) {
  const base = join(ROOT, ".agents");
  let next = 1;
  const rows = tasks.map((t) => {
    while (existsSync(join(base, `helper${next}`))) next++;
    const name = `helper${next++}`;
    const dir = forkInto(join(base, name), from);
    return { ...t, name, dir, state: "running", last: "starting", tokens: 0 };
  });
  const tree = drawTree(rows);
  const results = await Promise.all(rows.map(async (row) => {
    const s = new AgentSession({
      ws: new LocalWorkspace(row.dir, STARTER), kind: row.bug ? "fix" : "chat", bug: row.bug, say: row.brief,
      agentsMd: readLocal("AGENTS.md", ROOT), llm: makeLlm(), runCommand: (cmd) => runLocal(cmd, row.dir),
      onEvent: (e) => {
        if (e.t === "tool") row.last = `${e.name === "run" ? "$" : e.name} ${e.text}`;
        row.tokens = s.tokens;
        tree.update();
      },
    });
    live.add(s);
    await s.run();
    live.delete(s);
    row.tokens = s.tokens;
    const passes = row.bug ? (await runHiddenTests(repoFiles(row.dir), WASM)).bugs.includes(bugId(row.bug)) : null;
    row.state = s.stopRequested ? "stopped" : passes === false ? "fail" : "pass";
    row.last = passes === null ? "done" : passes ? "hidden tests pass" : "hidden tests fail";
    tree.update(row);
    return { helper: row.name, bug: row.bug ?? null, summary: s.result?.summary ?? "", hiddenTests: passes === null ? "no bug given" : passes ? "pass" : "fail" };
  }));
  tree.end();
  return results;
}

function drawTree(rows) {
  const bugs = rows.map((r) => r.bug).filter(Boolean);
  const title = bugs.length ? `Fix ${bugs.length === 1 ? "bug" : "bugs"} ${bugs.join(", ")}` : `${rows.length} tasks`;
  const width = () => Math.max(40, (process.stdout.columns || 100) - 1);
  const head = () => {
    const t = `Agent(${title})`.slice(0, width() - 16);
    return `${cyan("●")} ${bold(t)} ${dim(`· ${rows.length} helpers`)}`;
  };
  const mark = (r) => (r.state === "pass" ? green("✓") : r.state === "fail" ? red("✗") : r.state === "stopped" ? yellow("■") : " ");
  const line = (r, i) => {
    const plain = `   ${i === rows.length - 1 ? "└─" : "├─"} ${r.name}${r.bug ? ` · bug ${r.bug}` : ""} · ${r.state === "running" ? `running · ${r.last.replace(/\s+/g, " ")}` : r.last} · ${k(r.tokens)} tokens`;
    const cut = plain.length > width() - 2 ? plain.slice(0, width() - 2) : plain;
    return `${cut.slice(0, 6)}${mark(r)} ${dim(cut.slice(6))}`;
  };
  if (spinning) process.stdout.write("\r\x1b[2K");
  if (!tty) {
    console.log(`● Agent(${title})`);
    for (const r of rows) console.log(`  ${r.name}${r.bug ? ` (bug ${r.bug})` : ""}: started`);
    return { update: (r) => r && console.log(`  ${r.name}${r.bug ? ` (bug ${r.bug})` : ""}: ${r.state === "pass" ? "✓" : r.state === "fail" ? "✗" : "■"} ${r.last} · ${k(r.tokens)} tokens`), end() {} };
  }
  let drawn = 0;
  let timer = null;
  const paint = () => {
    timer = null;
    let out = "\r\x1b[2K";
    if (drawn) out += `\x1b[${drawn}A`;
    for (const l of [head(), ...rows.map(line)]) out += `\r\x1b[2K${l}\n`;
    process.stdout.write(out);
    drawn = rows.length + 1;
  };
  paint();
  return {
    update: () => (timer ??= setTimeout(paint, 120)),
    end: () => (clearTimeout(timer), paint()),
  };
}

// A fresh copy of the current repo, for a parallel agent.
function forkInto(target, from = ROOT) {
  const files = loadPristine(from);
  for (const f of ["AGENTS.md", "REVIEWER.md"]) if (existsSync(join(ROOT, f))) files.set(f, readFileSync(join(ROOT, f), "utf8"));
  for (const [p, text] of files) {
    const f = join(target, ...p.split("/"));
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text, { mode: p === "tram" ? 0o755 : 0o644 });
  }
  return target;
}

function resetRepo(dir) {
  let n = 0;
  const current = repoFiles(dir);
  for (const p of current.keys()) {
    if (!/^(src|data)\//.test(p) || p in STARTER) continue;
    unlinkSync(join(dir, ...p.split("/")));
    n++;
  }
  for (const [p, text] of Object.entries(STARTER)) {
    if (!/^(src|data)\//.test(p) || current.get(p) === text) continue;
    const f = join(dir, ...p.split("/"));
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
    n++;
  }
  return n;
}

async function report() {
  const r = await showScore(new Set());
  if (!OWN_KEY) {
    const me = await api("/api/me", { token: state().token });
    console.log(dim(`${me.name} · ${k(me.tokensUsed)} tokens used, ${k(me.tokensLeft)} left`));
  }
  return r;
}

async function runAgent({ kind, bug, noRules, feedback, say, dir = ROOT, quiet = false }) {
  if (!quiet) console.log(dim(`${kind === "fix" ? "fixing" : "reviewing"} bug ${bug}${noRules ? " without AGENTS.md" : ""}`));
  const s = new AgentSession({
    ws: new LocalWorkspace(dir, STARTER), kind, bug, noRules, feedback, say,
    agentsMd: readLocal("AGENTS.md", ROOT), reviewerMd: readLocal("REVIEWER.md", ROOT),
    llm: makeLlm(), runCommand: (cmd) => runLocal(cmd, dir), onEvent: quiet ? null : (e) => printEvent(e, kind),
  });
  live.add(s);
  await s.run();
  live.delete(s);
  if (!quiet) console.log(dim(`${k(s.tokens)} tokens for this run${s.tokensLeft !== undefined ? ` · ${k(s.tokensLeft)} left in your budget` : ""}`));
  return s;
}

const SKIP = /^(\.|node_modules$|tram-agent|BUGS\.md$)/;

function repoFiles(dir) {
  const files = new Map();
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (SKIP.test(n)) continue;
      const f = join(d, n);
      const s = statSync(f);
      if (s.isDirectory()) walk(f);
      else if (s.size < 2_000_000) files.set(relative(dir, f).split(sep).join("/"), readFileSync(f, "utf8"));
    }
  };
  walk(dir);
  return files;
}

// Runs on this machine, in a Lua sandbox with an in-memory copy of the repo: no shell, no real disk.
function runLocal(command, dir) {
  return runCommand(repoFiles(dir), command, { wasmUri: WASM });
}

// ───────── model ─────────

function makeLlm() {
  const agentId = randomUUID();
  return async function call(messages, tools, signal) {
    const body = { model: MODEL, ...(process.env.MODEL ? {} : { models: [MODEL, "google/gemma-4-31b-it"] }), messages, tools: tools.map((t) => ({ type: "function", function: t })), max_tokens: 8000, temperature: 0.2 };
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        const init = {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${OWN_KEY ?? state().token}`, "x-agent": agentId },
          body: JSON.stringify(body),
          signal,
        };
        res = OWN_KEY ? await fetch("https://openrouter.ai/api/v1/chat/completions", init) : await reach("/v1/chat/completions", init);
      } catch (e) {
        if (signal?.aborted || attempt >= 4) throw e;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      if (res.status === 403) throw new Error((await res.json().catch(() => ({}))).error ?? "not allowed");
      if ((res.status === 429 || res.status === 402 || res.status >= 500) && attempt < 6 && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, Math.min(20000, 1000 * 2 ** attempt)));
        continue;
      }
      if (!res.ok) throw new Error(`model API ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const data = await res.json();
      const msg = data.choices?.[0]?.message ?? { role: "assistant", content: "" };
      const calls = (msg.tool_calls ?? []).map((t) => ({ id: t.id, name: t.function.name, args: safeJson(t.function.arguments) }));
      return {
        text: msg.content ?? "",
        calls,
        raw: { role: "assistant", content: msg.content ?? "", tool_calls: msg.tool_calls },
        tokens: Math.round((data.usage?.prompt_tokens ?? 0) - (data.usage?.prompt_tokens_details?.cached_tokens ?? 0) * 0.9 + (data.usage?.completion_tokens ?? 0)),
        tokensLeft: data.workshop?.tokensLeft,
      };
    }
  };
}

function safeJson(s) {
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
}

// ───────── plumbing ─────────

async function api(path, body) {
  let res;
  try {
    res = await reach(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Can't reach the workshop server at ${SERVER}. Check your internet connection.`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `server error ${res.status}`);
  return data;
}

function state() {
  try {
    return JSON.parse(readFileSync(join(ROOT, ".workshop.json"), "utf8"));
  } catch {
    return {};
  }
}

function save(s) {
  writeFileSync(join(ROOT, ".workshop.json"), JSON.stringify(s, null, 2));
}

function readLocal(f, dir = ROOT) {
  try {
    return readFileSync(join(dir, f), "utf8");
  } catch {
    return "";
  }
}

function need(v, what) {
  if (!v) throw new Error(`Give a ${what}.`);
  return v;
}

const leveled = (f) => async () => (await refreshLevel(true), f());
const commands = { fork: async () => console.log(forkInto(resolve(need(cli.args[0], "folder")))), join: joinCmd, fix: leveled(fix), review: leveled(review), goal: leveled(goalCmd), report: leveled(report), ask: leveled(ask), help: async () => console.log(HELP) };
(cmd ? commands[cmd] ?? (async () => console.log(HELP)) : repl)().catch((e) => {
  console.error(red(`\n${e.message}`));
  process.exit(1);
});
