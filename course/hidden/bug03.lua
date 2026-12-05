return function(T)
  local board = require("board")
  local tt = T.tt()
  local deps = board.departures(tt, "PUN", T.date(2026, 3, 10), T.hm("08:00"))
  T.eq(#deps, 10, "default board length at a busy stop")
  deps = board.departures(tt, "PUN", T.date(2026, 3, 10), T.hm("08:00"), { limit = 3 })
  T.eq(#deps, 3, "board length with limit 3")
end
