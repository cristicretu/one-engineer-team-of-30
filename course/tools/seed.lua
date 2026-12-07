-- Builds starter/ (fixed/ + all 20 bugs) and fixes/bugNN.patch.
-- usage: lua5.4 tools/seed.lua      (run from course/)

local here = arg[0]:match("^(.*)/[^/]*$") or "."
package.path = here .. "/?.lua;" .. package.path
local BUGS = require("bugs")

local function sh(cmd)
  local ok = os.execute(cmd)
  if not ok then error("command failed: " .. cmd) end
end

local function q(s) return "'" .. s:gsub("'", "'\\''") .. "'" end

local function readf(p)
  local f = assert(io.open(p, "rb")); local s = f:read("a"); f:close(); return s
end

local function writef(p, s)
  local f = assert(io.open(p, "wb")); f:write(s); f:close()
end

local function count(hay, needle)
  local n, i = 0, 1
  while true do
    local s, e = hay:find(needle, i, true)
    if not s then return n end
    n, i = n + 1, e + 1
  end
end

local function replace_once(path, from, to, label)
  local s = readf(path)
  local c = count(s, from)
  if c ~= 1 then error(string.format("%s: expected 1 match in %s, found %d:\n%s", label, path, c, from)) end
  local i, j = s:find(from, 1, true)
  writef(path, s:sub(1, i - 1) .. to .. s:sub(j + 1))
end

local course = io.popen("cd " .. q(here .. "/..") .. " && pwd"):read("l")
local fixed = course .. "/fixed"
local starter = course .. "/../starter"
local fixes = course .. "/fixes"

sh("mkdir -p " .. q(starter) .. " " .. q(fixes))
sh("find " .. q(starter) .. " -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +")
sh("cp -R " .. q(fixed) .. "/. " .. q(starter) .. "/")

for n = 1, 20 do
  for _, e in ipairs(BUGS[n]) do
    replace_once(starter .. "/" .. e[1], e[2], e[3], "bug " .. n)
  end
end

local tmp = os.tmpname()
os.remove(tmp)
for n = 1, 20 do
  sh("rm -rf " .. q(tmp) .. " && cp -R " .. q(starter) .. " " .. q(tmp))
  local files, seen = {}, {}
  for _, e in ipairs(BUGS[n]) do
    replace_once(tmp .. "/" .. e[1], e[3], e[2], "revert bug " .. n)
    if not seen[e[1]] then seen[e[1]] = true; files[#files + 1] = e[1] end
  end
  local patch = string.format("%s/bug%02d.patch", fixes, n)
  sh(": > " .. q(patch))
  for _, f in ipairs(files) do
    -- diff exits 1 when files differ
    os.execute(string.format("diff -u --label a/%s --label b/%s %s %s >> %s",
      f, f, q(starter .. "/" .. f), q(tmp .. "/" .. f), q(patch)))
  end
end
sh("rm -rf " .. q(tmp))

-- every patch applied in sequence must reproduce fixed/ exactly
local all = os.tmpname()
os.remove(all)
sh("cp -R " .. q(starter) .. " " .. q(all))
for n = 1, 20 do
  sh(string.format("cd %s && patch -s -p1 < %s/bug%02d.patch", q(all), q(fixes), n))
end
sh(string.format("find %s -name '*.orig' -delete", q(all)))
local same = os.execute(string.format("diff -r %s %s > /dev/null", q(all), q(fixed)))
sh("rm -rf " .. q(all))
print(same and "seed: starter/ and fixes/ written; all patches together == fixed/"
  or "seed: WARNING all patches together differ from fixed/")
