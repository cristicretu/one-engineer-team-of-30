-- Hidden test runner.  usage: lua5.4 run.lua <appdir> <core|bug01..bug20>
-- Prints "PASS <name>" or "FAIL <name>: <reason>" as the last line; exit 0/1.

local appdir, name = arg[1], arg[2]
local here = arg[0]:match("^(.*)/[^/]*$") or "."
local LUA = arg[-1] or "lua5.4"
local TIME_LIMIT = 20

local function finish(ok, reason)
  io.stdout:write(ok and ("PASS " .. tostring(name)) or ("FAIL " .. tostring(name) .. ": " .. tostring(reason)), "\n")
  io.stdout:flush()
  os.exit(ok and 0 or 1)
end

if not appdir or not name or not name:match("^core$") and not name:match("^bug%d%d$") then
  name = name or "?"
  finish(false, "usage: lua5.4 run.lua <appdir> <core|bugNN>")
end

local testfile = here .. "/" .. name .. ".lua"
if not io.open(testfile, "r") then finish(false, "no such test " .. name) end

local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

local function show(v)
  if type(v) == "string" then return string.format("%q", v) end
  if type(v) ~= "table" then return tostring(v) end
  local parts = {}
  for i, x in ipairs(v) do parts[i] = show(x) end
  return "{" .. table.concat(parts, ", ") .. "}"
end

local function deep_eq(a, b)
  if type(a) ~= "table" or type(b) ~= "table" then return a == b end
  for k, v in pairs(a) do if not deep_eq(v, b[k]) then return false end end
  for k in pairs(b) do if a[k] == nil then return false end end
  return true
end

local T = { appdir = appdir, data = appdir .. "/data", lua = LUA }

function T.check(cond, msg)
  if not cond then error({ test_failure = msg or "check failed" }, 2) end
end

function T.eq(actual, expected, what)
  if not deep_eq(actual, expected) then
    error({ test_failure = string.format("%s: expected %s, got %s", what or "value", show(expected), show(actual)) }, 2)
  end
end

function T.date(y, m, d) return { y = y, m = m, d = d } end

function T.hm(s)
  local h, m = s:match("^(%d+):(%d+)$")
  return tonumber(h) * 60 + tonumber(m)
end

local tt_cache
function T.tt()
  if not tt_cache then tt_cache = require("timetable").load(T.data) end
  return tt_cache
end

function T.rules(source) return require("fares").parse_rules(source, "test.rules") end

function T.ride(y, m, d, hm, line)
  return { date = T.date(y, m, d), time = T.hm(hm), line = line }
end

function T.read(path)
  local f = assert(io.open(path, "rb"))
  local s = f:read("a")
  f:close()
  return s
end

function T.tmpdir()
  local p = os.tmpname()
  os.remove(p)
  assert(os.execute("mkdir -p " .. q(p)))
  return p
end

function T.rmdir(p)
  if p and p:match("^/tmp/") or p and p:match("^/var/folders/") or p and p:match("^/private/") then
    os.execute("rm -rf " .. q(p))
  end
end

-- Runs the CLI in a subprocess; returns output (stdout+stderr) and exit status.
function T.cli(args)
  local parts = {}
  for i, a in ipairs(args) do parts[i] = q(a) end
  local timeout = os.execute("command -v timeout >/dev/null 2>&1") and "timeout 20 " or ""
  local cmd = string.format("%s%s %s %s 2>&1", timeout, q(LUA), q(appdir .. "/src/cli.lua"), table.concat(parts, " "))
  local p = io.popen(cmd, "r")
  local out = p:read("a")
  local ok, _, code = p:close()
  return out, ok and 0 or code
end

if __cli then
  T.cli = function(args) return __cli(args) end
  T.tmpdir = function() local p = os.tmpname() __mkdir(p) return p end
  T.rmdir = function() end
end

package.path = appdir .. "/src/?.lua;" .. package.path

local started = os.clock()
debug.sethook(function()
  if os.clock() - started > TIME_LIMIT then
    debug.sethook()
    error({ test_failure = "timed out after " .. TIME_LIMIT .. "s of CPU" })
  end
end, "", 100000)

local ok, err = pcall(function()
  local chunk = assert(loadfile(testfile))
  local test = chunk()
  test(T)
end)
debug.sethook()

if ok then finish(true) end
if type(err) == "table" and err.test_failure then finish(false, err.test_failure) end
local msg = tostring(err):gsub("\n.*", "")
finish(false, "error: " .. msg)
