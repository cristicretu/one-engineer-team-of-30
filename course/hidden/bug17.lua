return function(T)
  local journey = require("journey")
  local tt = T.tt()
  local cases = {
    { "MAN", "GRI", "10:50", "11:18" }, { "MAN", "GRI", "09:18", "09:58" },
    { "MAN", "GRI", "11:59", "12:18" }, { "MAN", "GRI", "10:27", "10:58" },
  }
  for _, c in ipairs(cases) do
    local plan = assert(journey.plan(tt, c[1], c[2], T.date(2026, 3, 10), T.hm(c[3])))
    T.eq(plan.legs[#plan.legs].arr, T.hm(c[4]), string.format("earliest arrival %s -> %s leaving %s", c[1], c[2], c[3]))
  end
  if journey.Heap then
    local h = journey.Heap.new(function(a, b) return a < b end)
    local x = 12345
    for _ = 1, 300 do
      x = (x * 1103515245 + 12345) % 2147483648
      h:push(x % 1000)
    end
    local prev = -1
    while not h:empty() do
      local v = h:pop()
      T.check(v >= prev, "priority queue popped out of order")
      prev = v
    end
  end
end
