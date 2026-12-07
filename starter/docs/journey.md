# Journey planner

`./tram plan "<from>" "<to>" <HH:MM> [--date YYYY-MM-DD]` finds the journey that
arrives earliest at the destination, leaving the origin at or after the given time.

## Rules

- At the origin you may board any vehicle departing at or after the query time
  (no transfer time at the origin).
- Changing vehicles at a station requires the station's minimum transfer time
  (`transfer` column of `stations.csv`, default 3 minutes): after arriving at
  time `a`, the next vehicle must depart at `a + transfer` or later.
- Staying on the same vehicle is not a transfer.
- Times past midnight follow `docs/timetable.md` (night trips of the previous
  service day are included).
- The search looks at most 24 hours ahead of the query time.

## Choosing between journeys (tie-break)

Candidate journeys are compared by, in order:

1. earliest arrival time at the destination;
2. fewest vehicles boarded;
3. line code of the last leg, in byte order (`24` before `35`, `35` before `N-24`).

## Output

One line per leg (departure, line, from -> to, headsign, arrival), then
`Arrive HH:MM, N min, K transfers`, where `N` is the arrival time minus the
query time and `K` is the number of legs minus one.
