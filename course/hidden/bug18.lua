return function(T)
  local timetable = require("timetable")
  local tt = T.tt()
  T.eq(tt.stations.ZOR.name, "Zorilor", "name of ZOR")
  T.eq(timetable.find_station(tt, "Zorilor").id, "ZOR", "find Zorilor")

  local dir = T.tmpdir()
  local ok, err = pcall(function()
    for _, f in ipairs({ "lines.csv", "calendar.csv", "calendar_dates.csv", "patterns.csv", "frequencies.csv", "trips.csv" }) do
      local out = assert(io.open(dir .. "/" .. f, "wb"))
      out:write(T.read(T.data .. "/" .. f))
      out:close()
    end
    local nbsp, figure, narrow = "\194\160", "\226\128\135", "\226\128\175"
    local src = T.read(T.data .. "/stations.csv")
    src = src:gsub("\nGHE,[^,\n]*,", "\nGHE," .. narrow .. " Gheorgheni" .. nbsp .. narrow .. ",")
    src = src:gsub("\nIRI,[^,\n]*,", "\nIRI,\t" .. figure .. "Iris " .. nbsp .. figure .. " ,")
    src = src:gsub("\nPMV,[^,\n]*,", "\nPMV," .. nbsp .. "Piața" .. nbsp .. "Mihai Viteazu" .. narrow .. ",")
    local out = assert(io.open(dir .. "/stations.csv", "wb"))
    out:write(src)
    out:close()
    local tt2 = timetable.load(dir)
    T.eq(tt2.stations.GHE.name, "Gheorgheni", "name exported with no-break spaces")
    T.eq(tt2.stations.IRI.name, "Iris", "name exported with mixed spaces")
    T.eq(tt2.stations.PMV.name, "Piața" .. nbsp .. "Mihai Viteazu", "space inside a name is kept")
    T.eq(tt2.stations.MAN.name, "Mănăștur", "names with diacritics untouched")
    T.eq(timetable.find_station(tt2, "Gheorgheni").id, "GHE", "find Gheorgheni")
  end)
  T.rmdir(dir)
  if not ok then error(err, 0) end
end
