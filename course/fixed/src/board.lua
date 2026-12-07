-- Departure board for one station.

local dates = require("dates")
local text = require("text")
local timetable = require("timetable")

local M = {}

M.WINDOW = 60
M.LIMIT = 10

local function by_departure(a, b)
  if a.time ~= b.time then return a.time < b.time end
  if a.line ~= b.line then return a.line < b.line end
  return a.trip < b.trip
end

function M.departures(tt, station_id, date, now, opts)
  opts = opts or {}
  local window = opts.window or M.WINDOW
  local limit = opts.limit or M.LIMIT
  local all = {}
  for _, c in ipairs(timetable.calls_between(tt, station_id, date, now, now + window)) do
    local stops = c.trip.pattern.stops
    if c.index < #stops then
      all[#all + 1] = {
        time = c.time,
        line = c.trip.pattern.line,
        headsign = timetable.headsign(tt, c.trip),
        trip = c.trip.id,
        wait = c.time - now,
      }
    end
  end
  table.sort(all, by_departure)
  local shown = {}
  for _, d in ipairs(all) do
    if #shown >= limit then break end
    shown[#shown + 1] = d
  end
  return shown
end

local function wait_text(minutes)
  if minutes == 0 then return "now" end
  return minutes .. " min"
end

function M.render(station_name, date, now, deps)
  local lines = {
    string.format("%s  %s %s %s", station_name, dates.weekday_name(date), dates.format(date), timetable.format_time(now)),
  }
  if #deps == 0 then
    lines[#lines + 1] = "  no departures soon"
  end
  for _, d in ipairs(deps) do
    lines[#lines + 1] = table.concat({
      "  " .. timetable.format_time(d.time),
      text.pad(d.line, 5),
      text.pad(d.headsign, 30),
      text.pad(wait_text(d.wait), 7, "right"),
    }, "  ")
  end
  return table.concat(lines, "\n")
end

return M
