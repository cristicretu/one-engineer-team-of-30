-- The 20 seeded bugs, as (file, fixed text, buggy text) edits applied to fixed/.
-- seed.lua turns fixed/ into starter/ and writes fixes/bugNN.patch from this.

local B = {}

local function bug(n, edits) B[n] = edits end

bug(1, {
  { "src/text.lua", [[
local FOLD = {
  ["ă"] = "a", ["Ă"] = "a", ["â"] = "a", ["Â"] = "a", ["î"] = "i", ["Î"] = "i",
  ["ș"] = "s", ["Ș"] = "s", ["ş"] = "s", ["Ş"] = "s",
  ["ț"] = "t", ["Ț"] = "t", ["ţ"] = "t", ["Ţ"] = "t",
}

-- Key used to compare names typed by people with names in the data.
function M.fold(s)
  s = M.trim(s):gsub("%s+", " ")
  s = s:gsub("[\192-\255][\128-\191]*", function(ch) return FOLD[ch] end)
  return s:lower()
end

function M.pad(]], "function M.pad(" },
  { "src/timetable.lua", [[
  local key = text.fold(query)
  for _, st in ipairs(tt.station_list) do
    if text.fold(st.name) == key then return st end
]], [[
  local key = text.trim(query)
  for _, st in ipairs(tt.station_list) do
    if st.name == key then return st end
]] },
})

bug(2, { { "src/dates.lua",
  "d < 1 or d > M.days_in_month(y, m)",
  "d < 1 or d >= M.days_in_month(y, m)" } })

bug(3, { { "src/board.lua",
  "if #shown >= limit then break end",
  "if #shown > limit then break end" } })

bug(4, { { "src/board.lua",
  "wait = c.time - now,",
  "wait = now - c.time," } })

bug(5, { { "src/journey.lua",
  "arrive = legs[#legs].arr,",
  "arrive = legs[1].arr," } })

bug(6, { { "src/fares.lua", [[
local function glob_to_pattern(glob)
  local escaped = glob:gsub("[%^%$%(%)%%%.%[%]%+%-%?]", "%%%0")
  return "^" .. escaped:gsub("%*", ".*") .. "$"
end
]], [[
local function glob_to_pattern(glob)
  return "^" .. glob:gsub("%*", ".*") .. "$"
end
]] } })

bug(7, { { "src/fares.lua",
  "return (amount * (100 - pct) + 500) // 1000 * 10",
  "return amount * (100 - pct) // 1000 * 10" } })

bug(8, { { "src/text.lua",
  "local gap = width - utf8.len(s)",
  "local gap = width - #s" } })

bug(9, { { "src/timetable.lua", [[
local function compact(stops)
  local seqs = {}
  for seq in pairs(stops) do seqs[#seqs + 1] = seq end
  table.sort(seqs)
  local list = {}
  for i, seq in ipairs(seqs) do list[i] = stops[seq] end
  return list
end
]], [[
local function compact(stops)
  local list = {}
  for _, stop in ipairs(stops) do list[#list + 1] = stop end
  return list
end
]] } })

bug(10, { { "src/csv.lua",
  [[if line:sub(i, i) == '"' then]],
  [[if line:sub(i, 1) == '"' then]] } })

bug(11, { { "src/fares.lua",
  "item.at - paid.at <= rules.transfer then",
  "item.at - paid.at < rules.transfer then" } })

bug(12, { { "src/fares.lua", [[
local function chronological(a, b)
  if a.at ~= b.at then return a.at < b.at end
  return a.index < b.index
end
]], [[
local function chronological(a, b)
  return a.at <= b.at
end
]] } })

bug(13, { { "src/timetable.lua",
  "[1] = dates.add_days(date, -1)",
  "[1] = dates.add_days(date, 1)" } })

bug(14, { { "src/timetable.lua",
  "min_transfer = tonumber(row.transfer),",
  "min_transfer = tonumber(row.min_transfer)," } })

bug(15, { { "src/fares.lua",
  "local cap = rules.cap and M.discounted(rules.cap, pct)",
  "local cap = rules.cap" } })

bug(16, {
  { "src/fares.lua", [[
  local whole, frac = tostring(s):match("^(%d+)[.,]?(%d?%d?)$")
  if not whole then error(where .. ": bad amount " .. tostring(s), 0) end
  return tonumber(whole) * 100 + tonumber((frac .. "00"):sub(1, 2))
]], [[
  local value = tonumber(s)
  if not value or value < 0 then error(where .. ": bad amount " .. tostring(s), 0) end
  return math.floor(value * 100)
]] },
  { "src/fares.lua",
    "    rules.cap = parse_money(args[1], where)\n",
    "    rules.cap = math.tointeger(tonumber(args[1]) * 100) or error(where .. \": bad cap \" .. args[1], 0)\n" },
})

bug(17, { { "src/journey.lua",
  "local l, r = 2 * i, 2 * i + 1",
  "local l, r = 2 * i + 1, 2 * i + 2" } })

bug(18, { { "src/text.lua", [[
local UNICODE_SPACES = { "\194\160", "\226\128\135", "\226\128\175" }

local function strip_unicode_space(s)
  for _, sp in ipairs(UNICODE_SPACES) do
    if s:sub(1, #sp) == sp then s = s:sub(#sp + 1) end
    if s:sub(-#sp) == sp then s = s:sub(1, -#sp - 1) end
  end
  return s
end

function M.trim(s)
  local prev
  repeat
    prev = s
    s = strip_unicode_space((s:gsub("^%s+", ""):gsub("%s+$", "")))
  until s == prev
  return s
end
]], [[
function M.trim(s)
  return (s:gsub("^%s+", ""):gsub("%s+$", ""))
end
]] } })

bug(19, { { "src/timetable.lua", [[
  local exception = svc.exceptions[dates.format(date)]
  if exception then return exception == 1 end
  if dates.compare(date, svc.start) < 0 or dates.compare(date, svc.finish) > 0 then
    return false
  end
]], [[
  if dates.compare(date, svc.start) < 0 or dates.compare(date, svc.finish) > 0 then
    return false
  end
  if svc.exceptions[dates.format(date)] == 2 then return false end
]] },
  { "src/cli.lua", [[
    if trip.pattern == pattern and timetable.active(tt, trip.service, date) then
]], [[
    if trip.pattern == pattern and tt.services[trip.service].days:sub(wd, wd) == "1" then
]] },
  { "src/cli.lua", [[
  local count, first, last = 0, nil, nil
  for _, trip in ipairs(tt.trips) do
]], [[
  local count, first, last = 0, nil, nil
  local wd = dates.weekday(date)
  for _, trip in ipairs(tt.trips) do
]] },
})

bug(20, { { "src/fares.lua",
  "local day = item.at // 1440",
  "local day = item.ride.date.d" } })

return B
