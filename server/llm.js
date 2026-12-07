import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";


export function makeLlm(cfg) {
  if (cfg.provider === "claude-cli") return claudeCli(cfg);
  return openaiCompatible(cfg);
}

function openaiCompatible(cfg) {
  return async function call(messages, tools, signal) {
    const body = {
      model: cfg.model,
      messages,
      tools: tools.map((t) => ({ type: "function", function: t })),
      max_tokens: cfg.maxTokens,
      temperature: 0.2,
    };
    if (cfg.providerRouting) body.provider = cfg.providerRouting;
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify(body),
        signal,
      });
      if ((res.status === 429 || res.status === 402 || res.status >= 500) && attempt < 6 && !signal?.aborted) {
        await sleep(Math.min(20000, 1000 * 2 ** attempt));
        continue;
      }
      if (!res.ok) throw new Error(`model API ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const data = await res.json();
      const msg = data.choices?.[0]?.message ?? { role: "assistant", content: "" };
      const calls = (msg.tool_calls ?? []).map((c) => ({
        id: c.id,
        name: c.function.name,
        args: safeJson(c.function.arguments),
      }));
      return {
        text: msg.content ?? "",
        calls,
        raw: { role: "assistant", content: msg.content ?? "", tool_calls: msg.tool_calls },
        tokens: (data.usage?.prompt_tokens ?? 0) + (data.usage?.completion_tokens ?? 0),
        cost: Number(data.usage?.cost ?? 0),
      };
    }
  };
}

function claudeCli(cfg) {
  let seq = 0;
  return async function call(messages, tools, signal) {
    const system = [
      messages.find((m) => m.role === "system")?.content ?? "",
      "",
      "You work through a harness. You cannot run tools yourself: you request them by listing them in `calls`, and the harness runs them and shows you the results in the next turn.",
      "Available tools (name: description; args):",
      ...tools.map((t) => `- ${t.name}: ${t.description}; args ${JSON.stringify(t.parameters.properties)}`),
      'Reply with ONLY a JSON object, no prose and no code fences: {"thought": "<short reasoning>", "calls": [{"name": "<tool>", "args": {...}}]}. Request one or more calls. When the task is finished, request the finishing tool.',
    ].join("\n");
    const task = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n\n");
    let step = 0;
    const log = messages
      .filter((m) => m.role === "assistant" || m.role === "tool")
      .map((m) => {
        if (m.role === "tool") return `Result of ${m.name ?? "tool"}:\n${m.content}`;
        const calls = (m.tool_calls ?? []).map((c) => `  ${c.function.name} ${c.function.arguments}`).join("\n");
        return `[step ${++step}] Reasoning: ${m.content ?? ""}\nRequested:\n${calls}`;
      })
      .join("\n\n");
    const transcript = `TASK\n${task}\n\nWORK LOG SO FAR (recorded by the harness, oldest first)\n${log || "(nothing yet)"}`;
    let out;
    for (let attempt = 0; ; attempt++) {
      try {
        out = await runCli(cfg, system, `${transcript}\n\nWhat tools should run next?`, signal);
        break;
      } catch (e) {
        if (attempt >= 2 || signal?.aborted) throw e;
        await sleep(2000 * (attempt + 1));
      }
    }
    const so = extractJson(out.result);
    const calls = (so?.calls ?? []).map((c) => ({ id: `c${++seq}`, name: c.name, args: c.args ?? {} }));
    const u = out.usage ?? {};
    return {
      text: so?.thought ?? "",
      calls,
      raw: {
        role: "assistant",
        content: so?.thought ?? "",
        tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })),
      },
      tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0),
    };
  };
}

function runCli(cfg, system, prompt, signal) {
  return new Promise((resolve, reject) => {
    const args = [
      "-p", "--model", cfg.model, "--tools", "", "--strict-mcp-config", "--setting-sources", "",
      "--no-session-persistence", "--system-prompt", system, "--output-format", "json",
    ];
    const child = spawn(cfg.claudeBin ?? "claude", args, { cwd: cfg.cliCwd ?? "/tmp", stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 180000);
    signal?.addEventListener("abort", () => child.kill("SIGKILL"), { once: true });
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      const parsed = safeJson(out);
      if (!parsed || parsed.is_error) {
        if (process.env.LLM_DEBUG_DIR) writeFileSync(`${process.env.LLM_DEBUG_DIR}/fail-${Date.now()}.json`, JSON.stringify({ system, prompt, out: out.slice(0, 4000) }));
        return reject(new Error(`claude cli failed (${code}): ${(err || out).slice(0, 300)}`));
      }
      resolve(parsed);
    });
    child.stdin.end(prompt);
  });
}

function extractJson(text) {
  const t = String(text ?? "").replace(/^```(?:json)?\s*|\s*```$/g, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return { thought: t, calls: [] };
  const parsed = safeJson(t.slice(a, b + 1));
  return parsed && Array.isArray(parsed.calls) ? parsed : { thought: t, calls: [] };
}

function safeJson(s) {
  try {
    return typeof s === "string" ? JSON.parse(s) : s ?? {};
  } catch {
    return {};
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
