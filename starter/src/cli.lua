local root = (arg and arg[0] or ""):match("^(.*)/src/[^/]*$") or "."
package.path = root .. "/src/?.lua;" .. package.path

local board = require("board")
local dates = require("dates")
local fares = require("fares")
local journey = require("journey")
local text = require("text")
local timetable = require("timetable")

local DATA = root .. "/data"

local USAGE = [[
usage:
  tram stations
  tram lines [--date YYYY-MM-DD]
  tram board "<station>" <HH:MM> [--date YYYY-MM-DD] [--limit N] [--window MINUTES]
  tram plan "<from>" "<to>" <HH:MM> [--date YYYY-MM-DD]
  tram fare [--date YYYY-MM-DD] [--rider adult|student|pupil|senior] [--party N]
            [--file rides.txt] ["[YYYY-MM-DD] HH:MM LINE" ...]]

local function fail(msg)
  io.stderr:write("tram: " .. msg .. "\n")
  os.exit(1)
end

local function parse_args(argv, flags)
  local opts, rest = {}, {}
  local i = 1
  while i <= #argv do
    local name = argv[i]:match("^%-%-(.+)$")
    if name then
      if not flags[name] then fail("unknown option --" .. name) end
      if argv[i + 1] == nil then fail("missing value for --" .. name) end
      opts[name] = argv[i + 1]
      i = i + 2
    else
      rest[#rest + 1] = argv[i]
      i = i + 1
    end
  end
  return opts, rest
end

local function get_date(opts)
  if not opts.date then
    return dates.parse(os.date("%Y-%m-%d"))
  end
  return dates.parse(opts.date) or fail("invalid date " .. opts.date)
end

local function get_time(s)
  return timetable.parse_time(s or "") or fail("invalid time " .. tostring(s) .. " (expected HH:MM)")
end

local function get_station(tt, query)
  return timetable.find_station(tt, query or "") or fail("unknown station: " .. tostring(query))
end

local commands = {}

function commands.stations(argv)
  local tt = timetable.load(DATA)
  for _, st in ipairs(tt.station_list) do
    print(string.format("%s  %s  zone %s", st.id, text.pad(st.name, 30), st.zone))
  end
end

local function get_count(opts, name)
  if opts[name] == nil then return nil end
  local n = math.tointeger(tonumber(opts[name]))
  if not n or n < 1 then fail("invalid --" .. name .. " " .. opts[name]) end
  return n
end

-- Trips of a pattern running on service day `date`: count, first and last start.
local function service_span(tt, pattern, date)
  local count, first, last = 0, nil, nil
  local wd = dates.weekday(date)
  for _, trip in ipairs(tt.trips) do
    if trip.pattern == pattern and tt.services[trip.service].days:sub(wd, wd) == "1" then
      count = count + 1
      if not first or trip.start < first then first = trip.start end
      if not last or trip.start > last then last = trip.start end
    end
  end
  return count, first, last
end

function commands.lines(argv)
  local opts = parse_args(argv, { date = true })
  local date = get_date(opts)
  local tt = timetable.load(DATA)
  local codes = {}
  for code in pairs(tt.lines) do codes[#codes + 1] = code end
  table.sort(codes)
  for _, code in ipairs(codes) do
    local line = tt.lines[code]
    print(string.format("%s %s %s", text.pad(code, 5), text.pad(line.mode, 10), line.name))
    for _, p in ipairs(tt.pattern_list) do
      if p.line == code then
        local first_stop, last_stop = p.stops[1].station, p.stops[#p.stops].station
        local count, first, last = service_span(tt, p, date)
        local span = count == 0 and "no service"
          or string.format("%d trips, %s-%s", count, timetable.format_time(first), timetable.format_time(last))
        print(string.format("      %s -> %s, %d stops (%s)", tt.stations[first_stop].name,
          tt.stations[last_stop].name, #p.stops, span))
      end
    end
  end
end

function commands.board(argv)
  local opts, rest = parse_args(argv, { date = true, limit = true, window = true })
  if #rest ~= 2 then fail(USAGE) end
  local date, now = get_date(opts), get_time(rest[2])
  local tt = timetable.load(DATA)
  local st = get_station(tt, rest[1])
  local deps = board.departures(tt, st.id, date, now, {
    limit = get_count(opts, "limit"),
    window = get_count(opts, "window"),
  })
  print(board.render(st.name, date, now, deps))
end

function commands.plan(argv)
  local opts, rest = parse_args(argv, { date = true })
  if #rest ~= 3 then fail(USAGE) end
  local date, t0 = get_date(opts), get_time(rest[3])
  local tt = timetable.load(DATA)
  local from, to = get_station(tt, rest[1]), get_station(tt, rest[2])
  local plan, err = journey.plan(tt, from.id, to.id, date, t0)
  if not plan then fail(err) end
  print(string.format("%s -> %s  %s %s", from.name, to.name, dates.weekday_name(date), dates.format(date)))
  for _, leg in ipairs(plan.legs) do
    print(string.format("  %s  %s  %s -> %s  (towards %s), arrive %s",
      timetable.format_time(leg.dep), text.pad(leg.line, 5),
      tt.stations[leg.from].name, tt.stations[leg.to].name,
      leg.headsign, timetable.format_time(leg.arr)))
  end
  local transfers = plan.transfers == 1 and "1 transfer" or plan.transfers .. " transfers"
  print(string.format("Arrive %s, %d min, %s", timetable.format_time(plan.arrive),
    plan.arrive - t0, transfers))
end

local function read_lines(path)
  local f, err = io.open(path, "r")
  if not f then fail(err) end
  local out = {}
  for line in f:lines() do
    line = text.trim((line:gsub("#.*", "")))
    if line ~= "" then out[#out + 1] = line end
  end
  f:close()
  return out
end

function commands.fare(argv)
  local opts, rest = parse_args(argv, { date = true, rider = true, party = true, file = true })
  local date = get_date(opts)
  local specs = opts.file and read_lines(opts.file) or {}
  for _, s in ipairs(rest) do specs[#specs + 1] = s end
  if #specs == 0 then fail("no rides given") end
  local rides = {}
  for _, s in ipairs(specs) do
    local ride, err = fares.parse_ride(s, date)
    if not ride then fail(err) end
    rides[#rides + 1] = ride
  end
  local party = math.tointeger(tonumber(opts.party or "1"))
  if not party or party < 1 then fail("invalid party size " .. tostring(opts.party)) end
  local rules = fares.load(DATA .. "/fares.rules")
  local ok, receipt = pcall(fares.price, rules, rides, { rider = opts.rider, party = party })
  if not ok then fail(tostring(receipt)) end
  for _, item in ipairs(receipt.items) do
    local r = item.ride
    print(string.format("%s %s  %s %s %s %6s",
      dates.format(r.date), timetable.format_time(r.time), text.pad(r.line, 5),
      text.pad(item.class, 13), text.pad(item.kind, 8), fares.format_money(item.charge)))
  end
  local who = receipt.party == 1 and "1 person" or receipt.party .. " people"
  print(string.format("Total %s RON (%s, %s)", fares.format_money(receipt.total), receipt.rider, who))
end

local cmd = arg[1]
if not cmd or not commands[cmd] then
  io.stderr:write(USAGE)
  os.exit(cmd and 1 or 0)
end
local argv = { table.unpack(arg, 2) }
commands[cmd](argv)
