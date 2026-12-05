return function(T)
  local fares = require("fares")
  local rules = T.rules("fare urban 3.00\nclass * urban\ndiscount student 50\ntransfer 45\ncap 9.00\n")
  local rides = {}
  for i, hm in ipairs({ "07:00", "09:00", "11:00", "13:00" }) do
    rides[i] = T.ride(2026, 3, 10, hm, "24")
  end
  local r = fares.price(rules, rides, { rider = "student" })
  T.eq(r.total, 450, "student daily cap is 4.50")
  T.eq(r.items[4].charge, 0, "fourth ride")
  r = fares.price(rules, rides, { rider = "adult" })
  T.eq(r.total, 900, "adult daily cap is 9.00")
end
