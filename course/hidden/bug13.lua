return function(T)
  local board = require("board")
  local tt = T.tt()
  local function night(date, hm)
    local out = {}
    for _, d in ipairs(board.departures(tt, "PUN", date, T.hm(hm), { limit = 50 })) do
      if d.line == "N-24" then out[#out + 1] = d.time end
    end
    return out
  end
  T.eq(night(T.date(2026, 3, 8), "00:15"), { 20, 34, 60, 74 }, "N-24 early Sunday (Saturday night service)")
  T.eq(night(T.date(2026, 3, 14), "00:15"), { 20, 34, 60, 74 }, "N-24 early Saturday (Friday night service)")
  T.eq(night(T.date(2026, 3, 12), "00:15"), {}, "N-24 early Thursday (no Wednesday night service)")
  T.eq(night(T.date(2026, 3, 13), "00:15"), {}, "N-24 early Friday (no Thursday night service)")
end
