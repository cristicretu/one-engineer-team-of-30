return function(T)
  local fares = require("fares")
  local rules = T.rules("fare urban 3.00\nclass * urban\ntransfer 45\ncap 6.00\n")
  local function charges(rides)
    local r = fares.price(rules, rides)
    local got = {}
    for i, item in ipairs(r.items) do got[i] = item.charge end
    return got, r.total
  end
  local got, total = charges({
    T.ride(2026, 3, 10, "08:00", "24"), T.ride(2026, 3, 10, "12:00", "24"),
    T.ride(2026, 4, 10, "08:00", "24"), T.ride(2026, 4, 10, "12:00", "24"), T.ride(2026, 4, 10, "18:00", "24"),
  })
  T.eq(got, { 300, 300, 300, 300, 0 }, "charges on 10 March and 10 April")
  T.eq(total, 1200, "total over two dates")
  got, total = charges({
    T.ride(2026, 3, 13, "08:00", "24"), T.ride(2026, 3, 13, "12:00", "24"),
    T.ride(2026, 3, 13, "24:40", "24"), T.ride(2026, 3, 14, "09:00", "24"), T.ride(2026, 3, 14, "12:00", "24"),
  })
  T.eq(got, { 300, 300, 300, 300, 0 }, "ride at 24:40 counts toward the next calendar date")
  T.eq(total, 1200, "total over a night")
end
