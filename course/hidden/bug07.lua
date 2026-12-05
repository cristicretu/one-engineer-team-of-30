return function(T)
  local fares = require("fares")
  local rules = T.rules("fare urban 2.50\nfare odd 2.70\nclass Y odd\nclass * urban\n" ..
    "discount student 50\ndiscount pupil 30\ndiscount staff 15\n")
  local function one(line, rider)
    return fares.price(rules, { T.ride(2026, 3, 10, "09:00", line) }, { rider = rider }).total
  end
  T.eq(one("24", "student"), 130, "2.50 at 50% (1.25)")
  T.eq(one("Y", "student"), 140, "2.70 at 50% (1.35)")
  T.eq(one("24", "pupil"), 180, "2.50 at 30% (1.75)")
  T.eq(one("Y", "staff"), 230, "2.70 at 15% (2.295)")
  T.eq(one("24", "adult"), 250, "no discount")
  T.eq(one("Y", "adult"), 270, "no discount")
end
