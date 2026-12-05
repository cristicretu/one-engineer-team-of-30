return function(T)
  local fares = require("fares")
  local rules = T.rules("fare a 4.35\nfare b 0.29\nfare c 1.15\nfare d 2.7\nfare e 3\nfare f 15.00\n" ..
    "fare g 8.20\nfare h 0.07\nfare i 1234567.89\ncap 4.35\n")
  local expect = { a = 435, b = 29, c = 115, d = 270, e = 300, f = 1500, g = 820, h = 7, i = 123456789 }
  for k, v in pairs(expect) do
    T.eq(rules.fares[k], v, "fare " .. k)
    T.eq(math.type(rules.fares[k]), "integer", "fare " .. k .. " is an integer number of bani")
  end
  T.eq(rules.cap, 435, "cap")
  T.eq(T.rules("cap 8.20\n").cap, 820, "cap 8.20")
  T.eq(T.rules("cap 7\n").cap, 700, "cap 7")
  T.eq(T.rules("cap 7,50\n").cap, 750, "cap 7,50")
  local comma = T.rules("fare a 4,35\nfare b 2,7\nfare c 0,07\n")
  T.eq(comma.fares, { a = 435, b = 270, c = 7 }, "amounts with a decimal comma")
  for _, bad in ipairs({ "4.355", "2.705", "1e2", "0x1F", "-1.00", "+3", "15.000", "4,355", "1,2,3" }) do
    for _, directive in ipairs({ "fare x ", "cap " }) do
      local ok, err = pcall(T.rules, directive .. bad .. "\n")
      T.check(not ok and tostring(err):find("bad amount", 1, true), directive .. bad .. " must be rejected as a bad amount")
    end
  end
  local real = fares.load(T.data .. "/fares.rules")
  T.eq(real.fares.metropolitan, 435, "metropolitan fare")
end
