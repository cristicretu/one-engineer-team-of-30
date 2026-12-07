return function(T)
  local csv = require("csv")
  T.eq(csv.parse_line('ARE,"Cluj Arena, Sala Polivalentă",A,'),
    { "ARE", "Cluj Arena, Sala Polivalentă", "A", "" }, "quoted field with a comma")
  T.eq(csv.parse_line('1,"say ""hi""",x'), { "1", 'say "hi"', "x" }, "escaped quotes")
  T.eq(csv.parse_line('a,b,"c,d"'), { "a", "b", "c,d" }, "quoted last field")
  local st = T.tt().stations.ARE
  T.eq(st.name, "Cluj Arena, Sala Polivalentă", "station name")
  T.eq(st.zone, "A", "station zone")
end
