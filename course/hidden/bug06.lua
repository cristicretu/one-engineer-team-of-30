return function(T)
  local fares = require("fares")
  local real = fares.load(T.data .. "/fares.rules")
  local expect = { ["N-24"] = "night", ["24"] = "urban", ["101"] = "urban", ["35"] = "urban",
    ["6"] = "urban", ["M26"] = "metropolitan", ["N"] = "urban", ["NN-1"] = "urban" }
  for line, class in pairs(expect) do
    T.eq(fares.class_of(real, line), class, "class of line " .. line)
  end
  local rules = T.rules("fare a 1.00\nfare b 2.00\nclass 1.5 a\nclass 7+ a\nclass X-(1) a\nclass * b\n")
  T.eq(fares.class_of(rules, "1.5"), "a", "dot is literal")
  T.eq(fares.class_of(rules, "125"), "b", "dot is literal")
  T.eq(fares.class_of(rules, "7+"), "a", "plus is literal")
  T.eq(fares.class_of(rules, "77"), "b", "plus is literal")
  T.eq(fares.class_of(rules, "X-(1)"), "a", "dash and parens are literal")
  local r = fares.price(real, { T.ride(2026, 3, 10, "09:00", "24") })
  T.eq(r.total, 270, "urban single ride")
end
