-- Fare rules (data/fares.rules) and pricing of a day's rides.
-- Money is always an integer number of bani (100 bani = 1 RON).
-- See docs/fares.md.

local dates = require("dates")
local text = require("text")
local timetable = require("timetable")

local M = {}

local function parse_money(s, where)
  local whole, frac = tostring(s):match("^(%d+)[.,]?(%d?%d?)$")
  if not whole then error(where .. ": bad amount " .. tostring(s), 0) end
  return tonumber(whole) * 100 + tonumber((frac .. "00"):sub(1, 2))
end

local function parse_count(s, where, max)
  local n = math.tointeger(tonumber(s))
  if not n or n < 0 or (max and n > max) then
    error(where .. ": bad number " .. tostring(s), 0)
  end
  return n
end

local function glob_to_pattern(glob)
  local escaped = glob:gsub("[%^%$%(%)%%%.%[%]%+%-%?]", "%%%0")
  return "^" .. escaped:gsub("%*", ".*") .. "$"
end

local DIRECTIVES = {
  fare = function(rules, args, where)
    rules.fares[args[1]] = parse_money(args[2], where)
  end,
  class = function(rules, args, where)
    if not rules.fares[args[2]] then error(where .. ": unknown fare " .. tostring(args[2]), 0) end
    rules.classes[#rules.classes + 1] = { glob = args[1], pattern = glob_to_pattern(args[1]), fare = args[2] }
  end,
  discount = function(rules, args, where)
    rules.discounts[args[1]] = parse_count(args[2], where, 100)
  end,
  group = function(rules, args, where)
    rules.group = { min = parse_count(args[1], where), pct = parse_count(args[2], where, 100) }
  end,
  transfer = function(rules, args, where)
    rules.transfer = parse_count(args[1], where)
  end,
  cap = function(rules, args, where)
    rules.cap = parse_money(args[1], where)
  end,
}

function M.parse_rules(source, name)
  name = name or "fares.rules"
  local rules = { fares = {}, classes = {}, discounts = { adult = 0 }, transfer = 0 }
  local lineno = 0
  for line in (source .. "\n"):gmatch("([^\n]*)\n") do
    lineno = lineno + 1
    local words = text.split_words((line:gsub("#.*", "")))
    if #words > 0 then
      local where = name .. ":" .. lineno
      local handler = DIRECTIVES[words[1]]
      if not handler then error(where .. ": unknown directive " .. words[1], 0) end
      if #words < 2 then error(where .. ": missing value", 0) end
      handler(rules, { table.unpack(words, 2) }, where)
    end
  end
  return rules
end

function M.load(path)
  local f, err = io.open(path, "r")
  if not f then error(err, 0) end
  local source = f:read("a")
  f:close()
  return M.parse_rules(source, path:match("[^/]*$"))
end

function M.class_of(rules, line)
  for _, c in ipairs(rules.classes) do
    if line:match(c.pattern) then return c.fare end
  end
  return nil
end

function M.discounted(amount, pct)
  if pct == 0 then return amount end
  return (amount * (100 - pct) + 500) // 1000 * 10
end

function M.format_money(bani)
  return string.format("%d.%02d", bani // 100, bani % 100)
end

function M.parse_ride(s, default_date)
  local words = text.split_words(s)
  local date = default_date
  if #words == 3 then
    date = dates.parse(words[1])
    if not date then return nil, "bad date in ride: " .. s end
    table.remove(words, 1)
  end
  local t = words[1] and timetable.parse_time(words[1])
  if #words ~= 2 or not t then
    return nil, "expected '[YYYY-MM-DD] HH:MM LINE', got: " .. s
  end
  if not date then return nil, "no date for ride: " .. s end
  return { date = date, time = t, line = words[2] }
end

local function chronological(a, b)
  if a.at ~= b.at then return a.at < b.at end
  return a.index < b.index
end

local function mark_transfers(rules, timeline)
  local paid
  for _, item in ipairs(timeline) do
    if paid and item.ride.line ~= paid.ride.line and item.at - paid.at <= rules.transfer then
      item.kind, item.charge = "transfer", 0
    else
      item.kind, item.charge = "paid", item.amount
      paid = item
    end
  end
end

local function apply_cap(items, cap)
  local spent = {}
  for _, item in ipairs(items) do
    local day = item.at // 1440
    local left = cap - (spent[day] or 0)
    if item.charge > left then
      item.charge = math.max(left, 0)
      item.kind = "capped"
    end
    spent[day] = (spent[day] or 0) + item.charge
  end
end

function M.rider_discount(rules, rider, party)
  local pct = rules.discounts[rider]
  if not pct then error("unknown rider category: " .. tostring(rider), 0) end
  if rules.group and party >= rules.group.min then
    pct = math.max(pct, rules.group.pct)
  end
  return pct
end

function M.price(rules, rides, opts)
  opts = opts or {}
  local rider, party = opts.rider or "adult", opts.party or 1
  local pct = M.rider_discount(rules, rider, party)
  local cap = rules.cap and M.discounted(rules.cap, pct)

  local items = {}
  for i, ride in ipairs(rides) do
    local class = M.class_of(rules, ride.line)
    if not class then error("no fare class for line " .. ride.line, 0) end
    items[i] = {
      index = i,
      ride = ride,
      class = class,
      at = dates.to_days(ride.date) * 1440 + ride.time,
      amount = M.discounted(rules.fares[class], pct),
    }
  end

  local timeline = {}
  for i, item in ipairs(items) do timeline[i] = item end
  table.sort(timeline, chronological)
  mark_transfers(rules, timeline)
  if cap then apply_cap(timeline, cap) end

  local per_person = 0
  for _, item in ipairs(timeline) do per_person = per_person + item.charge end
  return {
    items = timeline,
    rider = rider,
    party = party,
    per_person = per_person,
    total = per_person * party,
  }
end

return M
