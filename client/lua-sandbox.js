import { readFileSync } from "node:fs";
import wasmoon from "../vendor/wasmoon/index.cjs";

const { LuaFactory } = wasmoon;

// Lua 5.4 in WebAssembly: a virtual in-memory filesystem, no processes, no host disk.
const PRELUDE = String.raw`
local real_load, real_loadfile = load, loadfile
load = function(chunk, name, _, ...) return real_load(chunk, name, "t", ...) end
loadfile = function(f, _, ...) return real_loadfile(f, "t", ...) end
dofile = function(f) return assert(loadfile(f))() end
string.dump, os.execute, io.popen, package.loadlib = nil, nil, nil, nil
os.getenv = function() return nil end
package.cpath = ""
for i = #package.searchers, 3, -1 do table.remove(package.searchers, i) end
local tmpn = 0
os.tmpname = function() tmpn = tmpn + 1 return "/tmp/lua_" .. tmpn end

local buf = {}
local function put(...) for i = 1, select("#", ...) do buf[#buf + 1] = tostring((select(i, ...))) end end
local stream = setmetatable({}, { __index = {
  write = function(self, ...) put(...) return self end,
  flush = function() return true end, close = function() return true end, setvbuf = function() return true end,
  read = function() return nil end, lines = function() return function() return nil end end,
} })
io.stdout, io.stderr = stream, stream
io.write = function(...) put(...) return stream end
io.output = function() return stream end
io.read = function() return nil end
print = function(...)
  local n = select("#", ...)
  for i = 1, n do put(tostring((select(i, ...)))) if i < n then put("\t") end end
  put("\n")
end
local exit_mt = { __tostring = function() return "exit" end }
os.exit = function(c)
  error(setmetatable({ __exit = (c == nil or c == true) and 0 or c == false and 1 or tonumber(c) or 1 }, exit_mt), 0)
end

local function protect(fn, ...)
  local ok, e = xpcall(fn, function(e)
    if getmetatable(e) == exit_mt then return e end
    return debug.traceback(tostring(e), 2)
  end, ...)
  if ok then return 0 end
  if getmetatable(e) == exit_mt then return e.__exit end
  local keep = {}
  for l in tostring(e):gmatch("[^\n]+") do
    if not (l:find('[string "', 1, true) or l:find("xpcall", 1, true) or l:find("tail calls", 1, true)) then keep[#keep + 1] = l end
  end
  if keep[#keep] == "stack traceback:" then keep[#keep] = nil end
  put("lua: ", table.concat(keep, "\n"), "\n")
  return 1
end

function __cli(argv)
  local saved_buf, saved_arg = buf, arg
  buf = {}
  arg = { [0] = "/app/src/cli.lua" }
  for i, v in ipairs(argv) do arg[i] = v end
  local code = protect(dofile, "/app/src/cli.lua")
  local out = table.concat(buf)
  buf, arg = saved_buf, saved_arg
  return out, code
end

function __run(kind, a, b)
  buf = {}
  package.path = "/app/src/?.lua;/app/?.lua;./?.lua"
  local started = os.clock()
  debug.sethook(function()
    if os.clock() - started > 20 then debug.sethook() error("killed: ran longer than 20 s", 0) end
  end, "", 100000)
  local code
  if kind == "cli" then
    local out
    out, code = __cli(a)
    put(out)
  elseif kind == "file" then
    arg = { [0] = a }
    for i, v in ipairs(b) do arg[i] = v end
    code = protect(function() return assert(loadfile(a))(table.unpack(b)) end)
  else
    arg = { [0] = "-e" }
    code = protect(function() return assert(load(a, "=(command line)"))() end)
  end
  debug.sethook()
  return { out = table.concat(buf), code = code }
end
`;

async function engine(wasmUri, mounts) {
  // wasmoon turns the path into a file URL, which breaks on Windows; hand it the bytes instead.
  globalThis.__luaWasmBytes ??= new Uint8Array(readFileSync(wasmUri));
  const factory = new LuaFactory(wasmUri, { LANG: "C.UTF-8", TZ: "UTC" });
  const mod = await factory.getLuaModule();
  for (const [p, c] of mounts) factory.mountFileSync(mod, p, c);
  try {
    mod.module.FS.mkdir("/app");
  } catch {}
  mod.module.FS.chdir("/app");
  const lua = await factory.createEngine({ traceAllocations: true, injectObjects: false });
  lua.global.setMemoryMax(192 * 1024 * 1024);
  lua.global.set("__mkdir", (p) => {
    let at = "";
    for (const part of String(p).split("/").filter(Boolean)) {
      at += `/${part}`;
      try {
        mod.module.FS.mkdir(at);
      } catch {}
    }
  });
  await lua.doString(PRELUDE);
  return lua;
}

// kind "cli": a = argv. "file": a = path, b = argv. "code": a = source.
export async function runLua(files, kind, a, b = [], { wasmUri, extra = [] } = {}) {
  const lua = await engine(wasmUri, [...[...files].map(([p, c]) => [`/app/${p}`, c]), ...extra]);
  try {
    const run = lua.global.get("__run");
    const r = run(kind, a, b);
    return { output: String(r?.out ?? ""), exitCode: Number(r?.code ?? 0) };
  } catch (e) {
    return { output: `lua: ${e?.message ?? e}`, exitCode: 1 };
  } finally {
    lua.global.close();
  }
}

const TOOLS = "./tram, lua, cat, ls, head, tail, grep, wc, sort, echo";

export function parseCommand(command) {
  let text = String(command);
  let stdin = null;
  const here = text.match(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n\s*\2\s*(?:\n|$)/);
  if (here) {
    stdin = here[3];
    text = text.slice(0, here.index) + text.slice(here.index).replace(/<<-?\s*(['"]?)\w+\1/, "").replace(/\n[\s\S]*$/, "");
  }
  const chains = [];
  let words = [];
  let word = null;
  let i = 0;
  const flush = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  let seg = [];
  const endPipe = () => {
    flush();
    seg.push(words);
    words = [];
  };
  const endChain = (op) => {
    endPipe();
    chains.push({ pipes: seg.filter((w) => w.length), op });
    seg = [];
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'") {
      const j = text.indexOf("'", i + 1);
      if (j < 0) throw new Error("unclosed '");
      word = (word ?? "") + text.slice(i + 1, j);
      i = j + 1;
    } else if (ch === '"') {
      let j = i + 1;
      let s = "";
      while (j < text.length && text[j] !== '"') {
        if (text[j] === "\\" && '"\\$`'.includes(text[j + 1])) j++;
        s += text[j++];
      }
      if (j >= text.length) throw new Error('unclosed "');
      word = (word ?? "") + s;
      i = j + 1;
    } else if (ch === "\\" && i + 1 < text.length) {
      if (text[i + 1] !== "\n") word = (word ?? "") + text[i + 1];
      i += 2;
    } else if (/\s/.test(ch) && ch !== "\n") {
      flush();
      i++;
    } else if (text.startsWith("&&", i) || text.startsWith("||", i)) {
      endChain(text.slice(i, i + 2));
      i += 2;
    } else if (ch === ";" || ch === "\n") {
      endChain(";");
      i++;
    } else if (ch === "|") {
      endPipe();
      i++;
    } else if (/^[0-9]?>{1,2}&?/.test(text.slice(i)) && word === null) {
      const m = text.slice(i).match(/^[0-9]?>{1,2}(&[0-9]|\s*\S+)/);
      if (!m || !/\/dev\/null$|&[0-9]$/.test(m[0])) throw new Error("writing files from the command line isn't available; use the file tools");
      i += m[0].length;
    } else if (ch === "$" || ch === "`" || ch === "<" || ch === "(" || ch === ")") {
      throw new Error(`"${ch}" isn't available: there is no shell here, only ${TOOLS}`);
    } else {
      word = (word ?? "") + ch;
      i++;
    }
  }
  endChain(";");
  return { chains: chains.filter((c) => c.pipes.length), stdin };
}

function globToRe(g) {
  return new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
}

function lines(s) {
  const l = s.split("\n");
  if (l.at(-1) === "") l.pop();
  return l;
}

function headTail(args, input, tail) {
  let n = 10;
  const rest = [];
  for (let k = 0; k < args.length; k++) {
    if (args[k] === "-n") n = parseInt(args[++k], 10);
    else if (/^-n?\d+$/.test(args[k])) n = parseInt(args[k].replace(/^-n?/, ""), 10);
    else rest.push(args[k]);
  }
  return { n: Number.isFinite(n) ? n : 10, rest, pick: (l) => (tail ? l.slice(Math.max(0, l.length - n)) : l.slice(0, n)) };
}

async function builtin(cmd, args, input, files, opts) {
  const text = (p) => {
    const key = p.replace(/^\.\//, "").replace(/^\/app\//, "");
    if (!files.has(key)) throw new Error(`${cmd}: ${p}: No such file`);
    const c = files.get(key);
    return typeof c === "string" ? c : new TextDecoder().decode(c);
  };
  const ok = (output) => ({ output, exitCode: 0 });
  switch (cmd) {
    case "./tram":
    case "tram":
      return runLua(files, "cli", args, [], opts);
    case "lua":
    case "lua5.4":
    case "lua54": {
      if (args[0] === "-e") return runLua(files, "code", args[1] ?? "", [], opts);
      if (!args.length || args[0] === "-") return runLua(files, "code", input ?? "", [], opts);
      return runLua(files, "file", `/app/${args[0].replace(/^\.\//, "")}`, args.slice(1), opts);
    }
    case "bash":
    case "sh":
      if (/^(\.\/)?tram$/.test(args[0] ?? "")) return runLua(files, "cli", args.slice(1), [], opts);
      throw new Error(`there is no shell here, only ${TOOLS}`);
    case "cd":
    case "true":
      return ok("");
    case "echo":
      return ok(`${args.filter((a) => a !== "-e" && a !== "-n").join(" ")}\n`);
    case "cat":
      return ok(args.length ? args.map(text).join("") : (input ?? ""));
    case "ls": {
      const dir = (args.find((a) => !a.startsWith("-")) ?? ".").replace(/^\.\/?/, "").replace(/\/$/, "");
      const names = new Set();
      for (const p of files.keys()) {
        if (dir && !p.startsWith(`${dir}/`)) continue;
        names.add((dir ? p.slice(dir.length + 1) : p).split("/")[0]);
      }
      if (!names.size) throw new Error(`ls: ${dir}: No such directory`);
      return ok(`${[...names].sort().join("\n")}\n`);
    }
    case "head":
    case "tail": {
      const h = headTail(args, input, cmd === "tail");
      const src = h.rest.length ? text(h.rest[0]) : (input ?? "");
      const out = h.pick(lines(src));
      return ok(out.length ? `${out.join("\n")}\n` : "");
    }
    case "wc": {
      const src = args.filter((a) => !a.startsWith("-")).map(text).join("") || (input ?? "");
      return ok(`${lines(src).length}\n`);
    }
    case "sort": {
      const src = args.filter((a) => !a.startsWith("-")).map(text).join("") || (input ?? "");
      const l = lines(src).sort();
      if (args.includes("-r")) l.reverse();
      return ok(l.length ? `${l.join("\n")}\n` : "");
    }
    case "grep":
    case "rg": {
      const flags = new Set();
      const rest = [];
      let include = null;
      for (const a of args) {
        if (a.startsWith("--include=")) include = globToRe(a.slice(10).replace(/^["']|["']$/g, ""));
        else if (/^-[a-zA-Z]+$/.test(a) && !rest.length) for (const f of a.slice(1)) flags.add(f);
        else rest.push(a);
      }
      const [pattern, ...paths] = rest;
      if (pattern === undefined) throw new Error("grep: no pattern");
      let re;
      try {
        re = new RegExp(flags.has("F") ? pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : pattern.replace(/\\([|(){}+?])/g, "$1"), flags.has("i") ? "i" : "");
      } catch {
        re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags.has("i") ? "i" : "");
      }
      const match = (l) => re.test(l) !== flags.has("v");
      if (!paths.length && input !== null && !flags.has("r") && cmd === "grep") {
        const hit = lines(input).filter(match);
        if (flags.has("c")) return ok(`${hit.length}\n`);
        return { output: hit.length ? `${hit.join("\n")}\n` : "", exitCode: hit.length ? 0 : 1 };
      }
      const roots = (paths.length ? paths : ["."]).map((p) => p.replace(/^\.\/?/, "").replace(/\/$/, ""));
      const targets = [...files.keys()].filter((p) => roots.some((r) => !r || p === r || p.startsWith(`${r}/`))).filter((p) => !include || include.test(p.split("/").pop()));
      const many = targets.length > 1 || flags.has("r") || cmd === "rg";
      const out = [];
      for (const p of targets.sort()) {
        const c = files.get(p);
        if (typeof c !== "string") continue;
        const ls = lines(c);
        const hits = ls.map((l, k) => [k + 1, l]).filter(([, l]) => match(l));
        if (!hits.length) continue;
        if (flags.has("l")) out.push(p);
        else if (flags.has("c")) out.push(many ? `${p}:${hits.length}` : `${hits.length}`);
        else for (const [n, l] of hits) out.push(`${many ? `${p}:` : ""}${flags.has("n") || cmd === "rg" ? `${n}:` : ""}${l}`);
      }
      return { output: out.length ? `${out.slice(0, 400).join("\n")}\n` : "", exitCode: out.length ? 0 : 1 };
    }
    default:
      throw new Error(`${cmd}: not available. There is no shell here, only ${TOOLS}`);
  }
}

// Runs a shell-like command line against files (Map of repo path -> content) without a shell.
export async function runCommand(files, command, opts = {}) {
  let parsed;
  try {
    parsed = parseCommand(command);
  } catch (e) {
    return { output: `${e.message}\n`, exitCode: 2 };
  }
  let all = "";
  let last = 0;
  let skip = false;
  for (const { pipes, op } of parsed.chains) {
    if (!skip) {
      let input = parsed.stdin;
      let r = { output: "", exitCode: 0 };
      try {
        for (const [cmd, ...args] of pipes) {
          r = await builtin(cmd, args, input, files, opts);
          input = r.output;
        }
      } catch (e) {
        r = { output: `${e.message}\n`, exitCode: 127 };
      }
      all += r.output;
      last = r.exitCode;
    }
    skip = (op === "&&" && last !== 0) || (op === "||" && last === 0);
  }
  return { output: all.slice(-6000), exitCode: last };
}
