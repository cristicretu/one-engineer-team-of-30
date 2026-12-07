return function(T)
  local fares = require("fares")
  local rules = T.rules("fare urban 3.00\nclass * urban\ntransfer 45\n")
  local r = fares.price(rules, { T.ride(2026, 3, 10, "08:00", "24"), T.ride(2026, 3, 10, "08:45", "35") })
  T.eq(r.total, 300, "change after exactly 45 minutes is free")
  T.eq(r.items[2].charge, 0, "second ride charge")
  r = fares.price(rules, { T.ride(2026, 3, 10, "08:00", "24"), T.ride(2026, 3, 10, "08:46", "35") })
  T.eq(r.total, 600, "change after 46 minutes is paid")
end
