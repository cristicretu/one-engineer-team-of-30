-- Earliest-arrival journey planner (Dijkstra over stations, time-dependent
-- edges taken from the timetable). See docs/journey.md.

local timetable = require("timetable")

local M = {}

local Heap = {}
Heap.__index = Heap

function Heap.new(less)
  return setmetatable({ items = {}, less = less }, Heap)
end

function Heap:empty()
  return #self.items == 0
end

function Heap:push(x)
  local items = self.items
  items[#items + 1] = x
  local i = #items
  while i > 1 do
    local parent = i // 2
    if not self.less(items[i], items[parent]) then break end
    items[i], items[parent] = items[parent], items[i]
    i = parent
  end
end

function Heap:pop()
  local items = self.items
  local top = items[1]
  local last = table.remove(items)
  local n = #items
  if n > 0 then
    items[1] = last
    local i = 1
    while true do
      local l, r = 2 * i, 2 * i + 1
      local m = i
      if l <= n and self.less(items[l], items[m]) then m = l end
      if r <= n and self.less(items[r], items[m]) then m = r end
      if m == i then break end
      items[i], items[m] = items[m], items[i]
      i = m
    end
  end
  return top
end

M.Heap = Heap

local function better(a, b)
  if a.arr ~= b.arr then return a.arr < b.arr end
  if a.boardings ~= b.boardings then return a.boardings < b.boardings end
  return (a.line or "") < (b.line or "")
end

local function before(a, b)
  if better(a, b) then return true end
  if better(b, a) then return false end
  return a.seq < b.seq
end

local function transfer_time(tt, station_id)
  return tt.stations[station_id].min_transfer or timetable.DEFAULT_TRANSFER
end

local function build(tt, last)
  local legs = {}
  local lab = last
  while lab.prev do
    table.insert(legs, 1, {
      line = lab.line,
      trip = lab.trip.id,
      headsign = timetable.headsign(tt, lab.trip),
      from = lab.from,
      to = lab.station,
      dep = lab.dep,
      arr = lab.arr,
    })
    lab = lab.prev
  end
  return {
    legs = legs,
    depart = legs[1].dep,
    arrive = legs[#legs].arr,
    transfers = #legs - 1,
  }
end

function M.plan(tt, from_id, to_id, date, t0, opts)
  if from_id == to_id then return nil, "origin and destination are the same" end
  opts = opts or {}
  local horizon = opts.horizon or 1440
  local best, done, seq = {}, {}, 0
  local heap = Heap.new(before)

  local function offer(label)
    local cur = best[label.station]
    if done[label.station] or (cur and not better(label, cur)) then return end
    seq = seq + 1
    label.seq = seq
    best[label.station] = label
    heap:push(label)
  end

  offer({ station = from_id, arr = t0, boardings = 0 })
  while not heap:empty() do
    local lab = heap:pop()
    if not done[lab.station] then
      done[lab.station] = true
      if lab.station == to_id then return build(tt, lab) end
      local ready = lab.arr
      if lab.trip then ready = ready + transfer_time(tt, lab.station) end
      for _, c in ipairs(timetable.calls_between(tt, lab.station, date, ready, t0 + horizon)) do
        if c.trip ~= lab.trip then
          local stops = c.trip.pattern.stops
          local dep_offset = stops[c.index].offset
          for k = c.index + 1, #stops do
            offer({
              station = stops[k].station,
              arr = c.time + stops[k].offset - dep_offset,
              boardings = lab.boardings + 1,
              line = c.trip.pattern.line,
              trip = c.trip,
              from = lab.station,
              dep = c.time,
              prev = lab,
            })
          end
        end
      end
    end
  end
  return nil, "no connection"
end

return M
