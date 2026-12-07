return function(T)
  local board = require("board")
  local tt = T.tt()
  local order = {}
  for i, stop in ipairs(tt.patterns["35A"].stops) do order[i] = stop.station end
  T.eq(order, { "GRI", "MEM", "PUN", "STE", "ARE", "GHE" }, "stops of the 35 towards Gheorgheni")
  local deps = board.departures(tt, "ARE", T.date(2026, 3, 10), T.hm("08:00"), { limit = 50 })
  local found = false
  for _, d in ipairs(deps) do
    if d.line == "35" and d.headsign == tt.stations.GHE.name then found = true end
  end
  T.check(found, "35 towards Gheorgheni departs from Cluj Arena")
end
