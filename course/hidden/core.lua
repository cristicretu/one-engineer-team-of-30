-- Main behaviour that must keep working whatever gets fixed.
return function(T)
  local csv = require("csv")
  local dates = require("dates")
  local timetable = require("timetable")
  local board = require("board")
  local journey = require("journey")
  local fares = require("fares")

  T.eq(csv.parse_line("a,b,,d"), { "a", "b", "", "d" }, "csv unquoted")
  T.eq(csv.parse_line('"x,y",z'), { "x,y", "z" }, "csv quoted first column")

  T.eq(dates.parse("2026-03-10"), T.date(2026, 3, 10), "parse date")
  T.eq(dates.parse("2026-13-01"), nil, "month 13")
  T.eq(dates.parse("10.03.2026"), nil, "wrong format")
  T.eq(dates.add_days(T.date(2026, 3, 10), 1), T.date(2026, 3, 11), "add_days")
  T.eq(dates.add_days(T.date(2026, 3, 10), -10), T.date(2026, 2, 28), "add_days back")
  for n = -800, 800, 37 do
    T.eq(dates.to_days(dates.from_days(20000 + n)), 20000 + n, "day roundtrip")
  end
  T.eq(dates.weekday(T.date(2026, 3, 10)), 2, "weekday of Tue 2026-03-10")
  T.eq(dates.weekday(T.date(2026, 7, 4)), 6, "weekday of Sat 2026-07-04")

  T.eq(timetable.parse_time("08:05"), 485, "parse_time")
  T.eq(timetable.parse_time("24:35"), 1475, "parse_time past midnight")
  T.eq(timetable.parse_time("8h05"), nil, "bad time")
  T.eq(timetable.format_time(1475), "00:35", "format_time")

  local tt = T.tt()
  T.eq(#tt.station_list, 15, "station count")
  T.eq(timetable.find_station(tt, "PUN").name, "Piața Unirii", "find by id")
  T.eq(timetable.find_station(tt, "Gară").id, "GAR", "find by exact name")
  T.eq(timetable.find_station(tt, "Nowhere"), nil, "unknown station")
  T.check(timetable.active(tt, "WK", T.date(2026, 3, 10)), "weekday service on a Tuesday")
  T.check(not timetable.active(tt, "WE", T.date(2026, 3, 10)), "no weekend service on a Tuesday")
  T.check(timetable.active(tt, "WE", T.date(2026, 3, 14)), "weekend service on a Saturday")

  local deps = board.departures(tt, "GAR", T.date(2026, 3, 10), T.hm("10:00"))
  T.check(#deps >= 5, "Gară board has departures at 10:00")
  local lines = { ["101"] = true, ["6"] = true, ["M26"] = true }
  for i, d in ipairs(deps) do
    T.check(d.time >= 600 and d.time < 660, "departure inside the hour")
    T.check(lines[d.line], "unexpected line at Gară: " .. tostring(d.line))
    if i > 1 then T.check(deps[i - 1].time <= d.time, "board sorted by time") end
  end

  local plan = assert(journey.plan(tt, "MAN", "GAR", T.date(2026, 3, 10), T.hm("08:00")))
  T.eq(#plan.legs, 1, "Mănăștur -> Gară is one tram")
  T.eq(plan.legs[1].line, "101", "tram line")
  T.eq(plan.legs[1].dep, T.hm("08:00"), "departure")
  T.eq(plan.legs[1].arr, T.hm("08:18"), "arrival")

  local rules = T.rules("fare urban 3.00\nclass * urban\ntransfer 45\n")
  local r = fares.price(rules, { T.ride(2026, 3, 10, "08:00", "24") })
  T.eq(r.total, 300, "single ride")
  T.eq(fares.format_money(1055), "10.55", "format_money")
  T.eq(fares.format_money(5), "0.05", "format_money small")
  local real = fares.load(T.data .. "/fares.rules")
  T.eq(fares.class_of(real, "M26"), "metropolitan", "M26 class")
  T.eq(real.discounts.student, 50, "student discount")
  T.eq(real.transfer, 45, "transfer window")
  T.eq(real.group and real.group.min, 4, "group size")

  local out, code = T.cli({ "stations" })
  T.eq(code, 0, "stations exit code")
  local n = 0
  for _ in out:gmatch("[^\n]+") do n = n + 1 end
  T.eq(n, 15, "stations lines")
  out, code = T.cli({ "board", "PUN", "08:00", "--date", "2026-03-10" })
  T.eq(code, 0, "board exit code")
  T.check(out:find("Piața Unirii", 1, true) and out:find("24", 1, true), "board output")
  out, code = T.cli({ "plan", "MAN", "GAR", "08:00", "--date", "2026-03-10" })
  T.eq(code, 0, "plan exit code")
  T.check(out:find("Arrive 08:18", 1, true), "plan output: " .. out)
  out, code = T.cli({ "fare", "--date", "2026-03-10", "--rider", "senior", "08:00 24" })
  T.eq(code, 0, "fare exit code")
  T.check(out:find("Total 0.00 RON", 1, true), "fare output: " .. out)
end
