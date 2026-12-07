return function(T)
  local board = require("board")
  local tt = T.tt()
  local now = T.hm("08:00")
  local deps = board.departures(tt, "PUN", T.date(2026, 3, 10), now, { limit = 40 })
  T.check(#deps > 5, "departures found")
  for _, d in ipairs(deps) do
    T.eq(d.wait, d.time - now, "minutes until the " .. d.line .. " at " .. d.time)
  end
  local text = board.render("Piața Unirii", T.date(2026, 3, 10), now, deps)
  T.check(not text:find("%-%d+ min"), "board shows negative minutes")
end
