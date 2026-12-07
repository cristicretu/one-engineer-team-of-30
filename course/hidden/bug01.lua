return function(T)
  local timetable = require("timetable")
  local tt = T.tt()
  local cases = {
    { "piața unirii", "PUN" }, { "piata unirii", "PUN" }, { "PIATA UNIRII", "PUN" },
    { "PIAȚA UNIRII", "PUN" }, { "Piaţa Unirii", "PUN" }, { "  piata unirii ", "PUN" },
    { "stefan cel mare", "STE" }, { "Ștefan cel Mare", "STE" }, { "ŞTEFAN CEL MARE", "STE" },
    { "gara", "GAR" }, { "GARĂ", "GAR" }, { "MĂNĂȘTUR", "MAN" }, { "manastur", "MAN" },
    { "marasti", "MAR" }, { "Mărăşti", "MAR" }, { "calea floresti", "FLO" },
  }
  for _, c in ipairs(cases) do
    local st = timetable.find_station(tt, c[1])
    T.eq(st and st.id, c[2], "find_station(" .. c[1] .. ")")
  end
  T.eq(timetable.find_station(tt, "piata unirii").name, "Piața Unirii", "display name unchanged")
  T.eq(timetable.find_station(tt, "piata"), nil, "no partial matches")
  T.eq(timetable.find_station(tt, "unirii"), nil, "no partial matches")
end
