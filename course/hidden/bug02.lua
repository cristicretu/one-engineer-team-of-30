return function(T)
  local dates = require("dates")
  for _, s in ipairs({ "2026-03-31", "2026-04-30", "2026-01-31", "2026-02-28", "2028-02-29", "2026-12-31", "2026-03-01" }) do
    T.check(dates.parse(s) ~= nil, s .. " is a valid date")
  end
  for _, s in ipairs({ "2026-02-29", "2026-04-31", "2026-03-32", "2026-03-00", "2100-02-29" }) do
    T.eq(dates.parse(s), nil, s .. " is not a valid date")
  end
end
