return function(T)
  local board = require("board")
  local deps = {
    { time = 480, line = "101", headsign = "Mănăștur", trip = "a", wait = 0 },
    { time = 484, line = "M26", headsign = "Gară", trip = "b", wait = 4 },
    { time = 490, line = "N-24", headsign = "Piața Mihai Viteazu", trip = "c", wait = 10 },
    { time = 495, line = "6", headsign = "Iris", trip = "d", wait = 15 },
    { time = 500, line = "35", headsign = "Ştefan cel Mare", trip = "e", wait = 20 },
  }
  local out = board.render("Mărăști", T.date(2026, 3, 10), 480, deps)
  local widths = {}
  local n = 0
  for line in out:gmatch("[^\n]+") do
    n = n + 1
    if n > 1 then widths[#widths + 1] = utf8.len(line) end
  end
  T.eq(#widths, 5, "one line per departure")
  for i = 2, #widths do
    T.eq(widths[i], widths[1], "width of board line " .. i .. " (columns must line up)")
  end
end
