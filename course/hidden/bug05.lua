return function(T)
  local journey = require("journey")
  local tt = T.tt()
  for _, t in ipairs({ "07:00", "08:00", "12:30" }) do
    local plan = assert(journey.plan(tt, "IRI", "ZOR", T.date(2026, 3, 10), T.hm(t)))
    T.check(#plan.legs >= 2, "Iris -> Zorilor needs a change")
    T.eq(plan.arrive, plan.legs[#plan.legs].arr, "arrival time of the journey at " .. t)
    T.eq(plan.depart, plan.legs[1].dep, "departure time of the journey at " .. t)
  end
end
