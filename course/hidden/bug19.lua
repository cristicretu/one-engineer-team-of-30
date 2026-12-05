return function(T)
  local timetable = require("timetable")
  local board = require("board")
  local tt = T.tt()
  local function on(svc, y, m, d) return timetable.active(tt, svc, T.date(y, m, d)) end
  T.check(on("WE", 2026, 12, 1) and not on("WK", 2026, 12, 1), "1 December 2026 runs the weekend service")
  T.check(on("WE", 2026, 1, 1) and not on("WK", 2026, 1, 1), "1 January 2026 runs the weekend service")
  T.check(on("WK", 2026, 12, 2) and not on("WE", 2026, 12, 2), "2 December 2026 is a normal weekday")
  T.check(on("NI", 2026, 12, 24), "night service on Christmas Eve")
  local night = 0
  for _, d in ipairs(board.departures(tt, "PUN", T.date(2026, 12, 25), T.hm("00:15"), { limit = 50 })) do
    if d.line == "N-24" then night = night + 1 end
  end
  T.eq(night, 4, "N-24 departures after midnight on 25 December 2026")

  local function lines(date)
    local out, code = T.cli({ "lines", "--date", date })
    T.eq(code, 0, "lines exit code")
    return out:match("Mănăștur %-> Iris, %d+ stops %(([^)]*)%)")
  end
  T.eq(lines("2026-12-01"), "51 trips, 06:00-22:40", "tram lines on 1 December 2026")
  T.eq(lines("2026-12-02"), "91 trips, 05:00-23:40", "tram lines on 2 December 2026")
  T.eq(lines("2028-01-10"), "no service", "tram lines after the calendar ends")

  local dir = T.tmpdir()
  local ok, err = pcall(function()
    for _, f in ipairs({ "stations.csv", "lines.csv", "calendar.csv", "patterns.csv", "frequencies.csv", "trips.csv" }) do
      local out = assert(io.open(dir .. "/" .. f, "wb"))
      out:write(T.read(T.data .. "/" .. f))
      out:close()
    end
    local out = assert(io.open(dir .. "/calendar_dates.csv", "wb"))
    out:write("service,date,type\nWE,2028-01-03,1\nWK,2025-12-01,1\nWK,2026-03-10,2\nWE,2026-03-10,1\n")
    out:close()
    local tt2 = timetable.load(dir)
    T.check(timetable.active(tt2, "WE", T.date(2028, 1, 3)), "added service after the end of its range")
    T.check(timetable.active(tt2, "WK", T.date(2025, 12, 1)), "added service before the start of its range")
    T.check(not timetable.active(tt2, "WK", T.date(2025, 12, 2)), "no service outside the range without an exception")
    T.check(timetable.active(tt2, "WE", T.date(2026, 3, 10)) and not timetable.active(tt2, "WK", T.date(2026, 3, 10)),
      "exceptions on a Tuesday")
  end)
  T.rmdir(dir)
  if not ok then error(err, 0) end
end
