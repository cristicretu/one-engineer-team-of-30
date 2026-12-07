return function(T)
  local fares = require("fares")
  local rules = T.rules("fare urban 3.00\nclass * urban\ntransfer 45\n")
  local week = {
    T.ride(2026, 3, 13, "18:10", "24"),
    T.ride(2026, 3, 12, "17:40", "35"),
    T.ride(2026, 3, 11, "08:05", "24"),
    T.ride(2026, 3, 10, "07:50", "101"),
    T.ride(2026, 3, 10, "16:30", "24"),
  }
  local ok, r = pcall(fares.price, rules, week)
  T.check(ok, "pricing an unsorted list of rides failed: " .. tostring(r))
  T.eq(r.total, 1500, "five paid rides")
  local got = {}
  for i, item in ipairs(r.items) do got[i] = item.ride.line .. "@" .. item.ride.date.d .. "/" .. item.ride.time end
  T.eq(got, { "101@10/470", "24@10/990", "24@11/485", "35@12/1060", "24@13/1090" }, "receipt order")

  local same = {}
  for i = 1, 6 do same[i] = T.ride(2026, 3, 10, "08:00", "24") end
  ok, r = pcall(fares.price, rules, same)
  T.check(ok, "pricing rides at the same minute failed: " .. tostring(r))
  T.eq(r.total, 1800, "six rides on the same line")
end
