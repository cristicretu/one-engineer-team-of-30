-- Loads the GTFS-like files in data/ and answers "what calls at this
-- station, on this date, between these times". See docs/timetable.md.

local csv = require("csv")
local dates = require("dates")
local text = require("text")

local M = {}

M.DEFAULT_TRANSFER = 3

function M.parse_time(s)
  local h, m = tostring(s):match("^(%d%d?):(%d%d)$")
  if not h then return nil end
  h, m = tonumber(h), tonumber(m)
  if m > 59 or h > 47 then return nil end
  return h * 60 + m
end

function M.format_time(t)
  return string.format("%02d:%02d", t // 60 % 24, t % 60)
end

local function need(value, what, where)
  if value == nil then
    error(string.format("%s: bad %s", where, what), 0)
  end
  return value
end

local function compact(stops)
  local seqs = {}
  for seq in pairs(stops) do seqs[#seqs + 1] = seq end
  table.sort(seqs)
  local list = {}
  for i, seq in ipairs(seqs) do list[i] = stops[seq] end
  return list
end

local function load_stations(tt, dir)
  for _, row in ipairs(csv.read(dir .. "/stations.csv")) do
    local st = {
      id = text.trim(row.id),
      name = text.trim(row.name),
      zone = text.trim(row.zone),
      min_transfer = tonumber(row.transfer),
    }
    tt.stations[st.id] = st
    tt.station_list[#tt.station_list + 1] = st
  end
end

local function load_calendar(tt, dir)
  for _, row in ipairs(csv.read(dir .. "/calendar.csv")) do
    local where = "calendar.csv " .. row.service
    tt.services[row.service] = {
      id = row.service,
      days = need(row.days:match("^[01][01][01][01][01][01][01]$"), "days", where),
      start = need(dates.parse(row.start), "start", where),
      finish = need(dates.parse(row["end"]), "end", where),
      exceptions = {},
    }
  end
  for _, row in ipairs(csv.read(dir .. "/calendar_dates.csv")) do
    local where = "calendar_dates.csv " .. row.service
    local svc = need(tt.services[row.service], "service", where)
    local date = need(dates.parse(row.date), "date", where)
    svc.exceptions[dates.format(date)] = need(tonumber(row.type), "type", where)
  end
end

local function load_patterns(tt, dir)
  for _, row in ipairs(csv.read(dir .. "/patterns.csv")) do
    local p = tt.patterns[row.pattern]
    if not p then
      p = { id = row.pattern, line = row.line, stops = {} }
      tt.patterns[row.pattern] = p
      tt.pattern_list[#tt.pattern_list + 1] = p
    end
    local where = "patterns.csv " .. row.pattern
    need(tt.stations[row.station], "station " .. row.station, where)
    p.stops[need(tonumber(row.seq), "seq", where)] = {
      station = row.station,
      offset = need(tonumber(row.offset), "offset", where),
    }
  end
  for _, p in ipairs(tt.pattern_list) do
    p.stops = compact(p.stops)
    for i = 2, #p.stops do
      if p.stops[i].offset < p.stops[i - 1].offset then
        error("patterns.csv " .. p.id .. ": offsets go backwards at " .. p.stops[i].station, 0)
      end
    end
  end
end

local function add_trip(tt, id, pattern_id, service, start)
  local p = need(tt.patterns[pattern_id], "pattern " .. pattern_id, "trip " .. id)
  local trip = { id = id, pattern = p, service = service, start = start }
  tt.trips[#tt.trips + 1] = trip
  for i, stop in ipairs(p.stops) do
    local calls = tt.calls[stop.station]
    if not calls then
      calls = {}
      tt.calls[stop.station] = calls
    end
    calls[#calls + 1] = { trip = trip, index = i, time = start + stop.offset }
  end
end

local function load_trips(tt, dir)
  for _, row in ipairs(csv.read(dir .. "/frequencies.csv")) do
    local where = "frequencies.csv " .. row.pattern
    local from = need(M.parse_time(row.from), "from", where)
    local by = need(M.parse_time(row["until"]), "until", where)
    local every = need(tonumber(row.every), "every", where)
    for t = from, by - 1, every do
      local id = string.format("%s-%s-%04d", row.pattern, row.service, t // 60 * 100 + t % 60)
      add_trip(tt, id, row.pattern, row.service, t)
    end
  end
  for _, row in ipairs(csv.read(dir .. "/trips.csv")) do
    add_trip(tt, row.trip, row.pattern, row.service, need(M.parse_time(row.start), "start", "trips.csv " .. row.trip))
  end
end

local function by_time(a, b)
  if a.time ~= b.time then return a.time < b.time end
  return a.trip.id < b.trip.id
end

function M.load(dir)
  local tt = {
    stations = {}, station_list = {}, lines = {}, services = {},
    patterns = {}, pattern_list = {}, trips = {}, calls = {},
  }
  load_stations(tt, dir)
  for _, row in ipairs(csv.read(dir .. "/lines.csv")) do
    tt.lines[row.line] = { code = row.line, mode = row.mode, name = row.name }
  end
  load_calendar(tt, dir)
  load_patterns(tt, dir)
  load_trips(tt, dir)
  for _, calls in pairs(tt.calls) do
    table.sort(calls, by_time)
  end
  return tt
end

function M.find_station(tt, query)
  if tt.stations[query] then return tt.stations[query] end
  local key = text.fold(query)
  for _, st in ipairs(tt.station_list) do
    if text.fold(st.name) == key then return st end
  end
  return nil
end

function M.active(tt, service_id, date)
  local svc = tt.services[service_id]
  if not svc then return false end
  local exception = svc.exceptions[dates.format(date)]
  if exception then return exception == 1 end
  if dates.compare(date, svc.start) < 0 or dates.compare(date, svc.finish) > 0 then
    return false
  end
  local wd = dates.weekday(date)
  return svc.days:sub(wd, wd) == "1"
end

-- Calls at a station with from <= time < to, in minutes after midnight of `date`.
function M.calls_between(tt, station_id, date, from, to)
  local out = {}
  local service_days = { [0] = date, [1] = dates.add_days(date, -1) }
  for _, c in ipairs(tt.calls[station_id] or {}) do
    for back = 0, 1 do
      local t = c.time - back * 1440
      if t >= from and t < to and M.active(tt, c.trip.service, service_days[back]) then
        out[#out + 1] = { trip = c.trip, index = c.index, time = t }
      end
    end
  end
  table.sort(out, by_time)
  return out
end

function M.headsign(tt, trip)
  local stops = trip.pattern.stops
  return tt.stations[stops[#stops].station].name
end

return M
