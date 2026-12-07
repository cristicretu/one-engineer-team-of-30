import { diff } from "./workspace.js";

const RULES_LIMIT = 1500;

const T = {
  list_files: { name: "list_files", description: "List files in the repo, optionally under a directory.", parameters: { type: "object", properties: { dir: { type: "string" } } } },
  read_file: { name: "read_file", description: "Read a file with line numbers. Reads 400 lines at a time.", parameters: { type: "object", properties: { path: { type: "string" }, start_line: { type: "integer" }, end_line: { type: "integer" } }, required: ["path"] } },
  search: { name: "search", description: "Case-insensitive text search across the repo. Returns file:line: text.", parameters: { type: "object", properties: { pattern: { type: "string" } }, required: ["pattern"] } },
  edit_file: { name: "edit_file", description: "Replace one exact, unique occurrence of old_text with new_text in a file.", parameters: { type: "object", properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } }, required: ["path", "old_text", "new_text"] } },
  write_file: { name: "write_file", description: "Create or overwrite a whole file. Prefer edit_file for changes.", parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  run: { name: "run", description: "Run a command on the developer's machine in the repo root (20 s limit). There is no shell: only ./tram, lua (lua -e '...', lua file.lua, or a <<EOF heredoc), cat, ls, head, tail, grep, wc, sort and echo, joined with | && ;. Example: ./tram board \"Gară\" 08:00 --date 2026-12-07 | head. Returns output and exit code.", parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  done: { name: "done", description: "Finish. Summarise the root cause and the fix in two sentences.", parameters: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] } },
  reply: { name: "reply", description: "Answer the developer and end your turn. Say what you did and what you found, briefly.", parameters: { type: "object", properties: { message: { type: "string" } }, required: ["message"] } },
  verdict: { name: "verdict", description: "Finish the review with a score from 1 to 5 and the reasons.", parameters: { type: "object", properties: { score: { type: "integer" }, reasons: { type: "string" } }, required: ["score", "reasons"] } },
};

const FIX_TOOLS = [T.list_files, T.read_file, T.search, T.edit_file, T.write_file, T.run, T.done];
const REVIEW_TOOLS = [T.list_files, T.read_file, T.search, T.run, T.verdict];
const CHAT_TOOLS = [T.list_files, T.read_file, T.search, T.edit_file, T.write_file, T.run, T.reply];

const CHAT_SYSTEM = `You are a coding agent in the terminal of a developer working on "tram", a Lua 5.4 transit timetable, fare and journey-planning app. Bug reports are in BUGS.md and the specs for correct behaviour are in docs/.
Do what the developer asks, using the tools. When fixing a bug: find the root cause, make the smallest correct fix, and check it by running the app.
Never edit docs/, BUGS.md or README.md. When you have finished what they asked, or need them to decide something, call reply.`;

const FIX_SYSTEM = `You are a coding agent fixing one bug in "tram", a Lua 5.4 transit timetable, fare and journey-planning app.
Find the root cause, make the smallest correct fix, and check it by running the app. Specs for correct behaviour are in docs/.
Never edit docs/, BUGS.md or README.md. Don't refactor unrelated code. When the fix is verified, call done.`;

const REVIEW_SYSTEM = `You are reviewing a fix for one bug in "tram", a Lua 5.4 transit app. You get the bug report and the diff.
Check that the fix addresses the root cause, follows the specs in docs/, and breaks nothing else. You may read files and run the app.
Finish by calling verdict with a score: 5 = correct and minimal, 4 = correct with small issues, 3 = partly right, 2 = wrong approach, 1 = broken.`;

const stripHints = (s) => s.replace(/^Hint for your AGENTS\.md:.*$/gim, "").replace(/\n{3,}/g, "\n\n");

export function bugReport(bugsMd, n) {
  const parts = bugsMd.split(/\n(?=#{2,3}\s*(?:Bug\s*)?#?\d+\b)/i);
  const hit = parts.find((p) => new RegExp(`^#{2,3}\\s*(?:Bug\\s*)?#?${n}\\b`, "i").test(p.trim()));
  return hit ? hit.replace(/^Hint for your AGENTS\.md:.*$/gim, "").replace(/\n{3,}/g, "\n\n").trim() : null;
}

export function screenRules(text) {
  const t = typeof text === "string" ? text : "";
  const flags = [];
  if (t.length > RULES_LIMIT) flags.push(`over ${RULES_LIMIT} chars`);
  if (/```|\bfunction\b|\blocal\s+\w+\s*=|\breturn\b.*\bend\b/.test(t)) flags.push("contains code");
  return { text: t.slice(0, RULES_LIMIT), flags };
}

export class AgentSession {
  constructor({ id, student, ws, kind, bug, agentsMd, reviewerMd, noRules, feedback, say, llm, maxSteps }) {
    Object.assign(this, { id, student, ws, kind, bug, llm, maxSteps, noRules: !!noRules, agentsMd: screenRules(agentsMd).text ?? "", reviewerMd: screenRules(reviewerMd).text ?? "" });
    this.steps = 0;
    this.tokens = 0;
    this.status = "running";
    this.pending = [];
    this.events = [];
    this.transcript = [];
    this.flags = [];
    this.result = null;
    this.before = new Map(ws.files);
    const report = bugReport(ws.files.get("BUGS.md") ?? "", bug) ?? `Bug ${bug}: read BUGS.md for the report.`;
    if (kind === "chat") {
      this.tools = CHAT_TOOLS;
      this.messages = [{ role: "system", content: CHAT_SYSTEM }];
      this.status = "idle";
      this.say(say, agentsMd);
    } else if (kind === "review") {
      const rules = screenRules(reviewerMd);
      this.flags.push(...rules.flags.map((f) => `REVIEWER.md ${f}`));
      this.tools = REVIEW_TOOLS;
      const changes = diff(ws.baseline ?? ws.files, ws.files) || "(no changes)";
      this.messages = [
        { role: "system", content: `${REVIEW_SYSTEM}\n\n# Review rules from REVIEWER.md\n${rules.text || "(none)"}` },
        { role: "user", content: `${report}\n\n# The fix to review (all changes so far in this workspace)\n${changes.slice(0, 12000)}` },
      ];
    } else {
      const rules = noRules ? { text: "", flags: [] } : screenRules(agentsMd);
      this.flags.push(...rules.flags.map((f) => `AGENTS.md ${f}`));
      this.tools = FIX_TOOLS;
      const sys = rules.text.trim() ? `${FIX_SYSTEM}\n\n# Project rules from AGENTS.md\n${rules.text}` : FIX_SYSTEM;
      const note = screenRules(String(say ?? "").slice(0, 500));
      this.flags.push(...note.flags.map((f) => `--say ${f}`));
      const extra =
        (feedback ? `\n\nA reviewer rejected the previous attempt. Their feedback:\n${String(feedback).slice(0, 2000)}` : "") +
        (note.text.trim() ? `\n\nA note from the developer:\n${note.text}` : "");
      this.messages = [
        { role: "system", content: sys },
        { role: "user", content: `Fix this bug.\n\n${report}${extra}` },
      ];
    }
  }

  say(text, agentsMd) {
    const rules = screenRules(agentsMd);
    this.flags.push(...rules.flags.map((f) => `AGENTS.md ${f}`));
    this.agentsMd = rules.text;
    this.messages[0] = { role: "system", content: rules.text.trim() ? `${CHAT_SYSTEM}\n\n# Project rules from AGENTS.md\n${rules.text}` : CHAT_SYSTEM };
    const t = String(text ?? "").slice(0, 4000);
    const bugs = [...new Set([...t.matchAll(/\bbugs?\s*#?\s*((?:\d{1,2}(?:\s*(?:,|and|&)\s*)?)+)/gi)].flatMap((m) => m[1].match(/\d{1,2}/g)).map(Number).filter((n) => n >= 1 && n <= 20))];
    const reports = bugs.map((n) => bugReport(this.ws.files.get("BUGS.md") ?? "", n)).filter(Boolean);
    this.messages.push({ role: "user", content: reports.length ? `${t}\n\n# From BUGS.md\n${reports.join("\n\n")}` : t });
    this.transcript.push({ at: Date.now(), t: "user", text: t });
    this.status = "running";
    this.turnSteps = 0;
    this.stopRequested = false;
    this.result = null;
  }

  emit(e) {
    this.events.push(e);
    this.transcript.push({ at: Date.now(), ...e });
  }

  takeEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  acceptRunResults(results) {
    const want = new Map(this.pending.map((p) => [p.id, p]));
    for (const r of results ?? []) {
      if (!want.has(r?.id)) continue;
      const out = String(r.output ?? "").slice(0, 6000);
      const code = Number.isInteger(r.exitCode) ? r.exitCode : -1;
      const text = `exit code ${code}\n${out}`;
      this.messages.push({ role: "tool", tool_call_id: r.id, name: "run", content: text });
      this.emit({ t: "result", name: "run", text: clip(text) });
      want.delete(r.id);
    }
    for (const [id] of want) this.messages.push({ role: "tool", tool_call_id: id, name: "run", content: "no result (command was not run)" });
    this.pending = [];
  }

  async advance() {
    if (this.status !== "running" || this.pending.length) return;
    if (this.stopRequested) return this.finish(this.kind === "review" ? { score: 1, reasons: "stopped" } : { summary: "stopped by you" });
    {
      if (this.outOfBudget?.()) {
        this.finish(this.kind === "review" ? { score: 1, reasons: "out of tokens" } : { summary: "stopped: your token budget is used up" });
        return;
      }
      if ((this.kind === "chat" ? this.turnSteps : this.steps) >= this.maxSteps) {
        this.finish(this.kind === "review" ? { score: 1, reasons: "review hit the step limit" } : { summary: "stopped at the step limit" });
        return;
      }
      this.steps++;
      this.turnSteps = (this.turnSteps ?? 0) + 1;
      this.abortCtl = new AbortController();
      let reply;
      try {
        reply = await this.llm(this.messages, this.tools, this.abortCtl.signal);
      } catch (e) {
        if (this.stopRequested) return this.finish(this.kind === "review" ? { score: 1, reasons: "stopped" } : { summary: "stopped by you" });
        throw e;
      }
      if (this.stopRequested) return this.finish(this.kind === "review" ? { score: 1, reasons: "stopped" } : { summary: "stopped by you" });
      this.tokens += reply.tokens;
      this.onTokens?.(reply.tokens);
      this.cost = (this.cost ?? 0) + (reply.cost ?? 0);
      this.student.cost = (this.student.cost ?? 0) + (reply.cost ?? 0);
      this.messages.push(reply.raw);
      if (reply.text?.trim() && reply.calls.length && !reply.calls.some((c) => c.name === "reply")) this.emit({ t: "think", text: clip(reply.text, 400) });
      if (!reply.calls.length) {
        if (this.kind === "chat" && reply.text?.trim()) return this.finish({ summary: reply.text.trim() });
        this.nudges = (this.nudges ?? 0) + 1;
        if (this.nudges > 2) return this.finish(this.kind === "review" ? { score: 1, reasons: "reviewer gave no verdict" } : { summary: reply.text || "agent stopped" });
        this.messages.push({ role: "user", content: `Use the tools. When you are finished, call ${this.kind === "review" ? "verdict" : this.kind === "chat" ? "reply" : "done"}.` });
        return;
      }
      for (const c of reply.calls) {
        if (this.status !== "running") break;
        await this.execute(c);
      }
    }
  }

  async execute(c) {
    const args = c.args ?? {};
    if (!["done", "verdict", "reply"].includes(c.name)) this.emit({ t: "tool", name: c.name, text: clip(summariseArgs(c.name, args), 200) });
    const allowed = this.tools.some((t) => t.name === c.name);
    let out;
    try {
      if (!allowed) throw new Error(`unknown tool ${c.name}`);
      if (c.name === "run") {
        const command = String(args.command ?? "").slice(0, 2000);
        if (!command.trim()) throw new Error("command is required");
        this.pending.push({ id: c.id, command });
        return;
      } else if (c.name === "reply") {
        out = "ok";
        this.finish({ summary: String(args.message ?? "") });
      } else if (c.name === "done") {
        out = "ok";
        this.finish({ summary: String(args.summary ?? "") });
      } else if (c.name === "verdict") {
        out = "ok";
        const score = Math.max(1, Math.min(5, parseInt(args.score, 10) || 1));
        this.finish({ score, reasons: String(args.reasons ?? "") });
      } else if (c.name === "list_files") out = this.ws.list(args.dir);
      else if (c.name === "read_file") {
        const path = String(args.path ?? "").replace(/^\.\//, "");
        if (/^BUGS\.md$/i.test(path) && this.kind !== "chat") throw new Error("The bug report is already in your task above, word for word. BUGS.md itself is off limits.");
        if (/^BUGS\.md$/i.test(path)) out = stripHints(this.ws.files.get("BUGS.md") ?? "");
        if (/^AGENTS\.md$/i.test(path)) out = this.noRules ? "(empty)" : this.agentsMd || "(empty)";
        else if (out !== undefined) {}
        else if (/^REVIEWER\.md$/i.test(path)) out = this.reviewerMd || "(empty)";
        else out = this.ws.read(args.path, args.start_line, args.end_line);
      } else if (c.name === "search") out = this.ws.search(args.pattern).split("\n").filter((l) => !l.startsWith("BUGS.md:")).join("\n") || "no matches";
      else if (c.name === "edit_file") out = this.ws.edit(args.path, args.old_text, args.new_text);
      else if (c.name === "write_file") out = this.ws.write(args.path, args.content);
    } catch (e) {
      out = `error: ${e.message}`;
    }
    this.messages.push({ role: "tool", tool_call_id: c.id, name: c.name, content: String(out).slice(0, 8000) });
    if (!["done", "verdict", "reply"].includes(c.name)) this.emit({ t: "result", name: c.name, text: clip(out) });
  }

  finish(result) {
    this.status = "done";
    this.result = result;
    this.pending = [];
    this.emit({ t: "done", text: result.summary ?? `score ${result.score}/5: ${result.reasons}` });
  }

  publicDiff() {
    return diff(this.before, this.ws.files);
  }
}

function summariseArgs(name, a) {
  if (name === "read_file") return `${a.path}${a.start_line ? `:${a.start_line}` : ""}`;
  if (name === "edit_file") return `${a.path}`;
  if (name === "write_file") return `${a.path}`;
  if (name === "run") return a.command;
  if (name === "search") return a.pattern;
  if (name === "list_files") return a.dir ?? "";
  if (name === "verdict") return `${a.score}/5`;
  return "";
}

function clip(s, n = 300) {
  const t = String(s ?? "");
  return t.length > n ? `${t.slice(0, n)}…` : t;
}
