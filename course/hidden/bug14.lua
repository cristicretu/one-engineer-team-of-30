return function(T)
  local journey = require("journey")
  local tt = T.tt()
  local need = { PUN = 5, GAR = 5 }
  local queries = {
    { "MAR", "MAN", "09:41" }, { "PMV", "GRI", "07:00" }, { "MAR", "GRI", "07:46" },
    { "MEM", "OBS", "18:53" }, { "MAR", "FLO", "09:41" },
  }
  for _, q in ipairs(queries) do
    local plan = assert(journey.plan(tt, q[1], q[2], T.date(2026, 3, 10), T.hm(q[3])))
    for i = 2, #plan.legs do
      local at = plan.legs[i].from
      local gap = plan.legs[i].dep - plan.legs[i - 1].arr
      T.check(gap >= (need[at] or 3), string.format("%s -> %s at %s: %d min to change at %s",
        q[1], q[2], q[3], gap, tt.stations[at].name))
    end
  end
  local plan = assert(journey.plan(tt, "MAR", "MAN", T.date(2026, 3, 10), T.hm("09:41")))
  T.eq(plan.legs[#plan.legs].arr, T.hm("10:18"), "arrival Mărăști -> Mănăștur")
end
