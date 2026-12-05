# tram

Timetable, departure boards, journey planning and fares for Cluj-Napoca's
public transport (CTP). Pure Lua 5.4, no dependencies.

## Run it

```sh
./tram stations
./tram lines --date 2026-03-10
./tram board "Piața Unirii" 08:00 --date 2026-03-10
./tram plan "Mănăștur" "Gheorgheni" 08:00 --date 2026-03-10
./tram fare --date 2026-03-10 "08:00 24" "08:30 35"
./tram fare --rider student --file my-rides.txt
```

The board lists the next departures within one hour, at most 10 of them
(`--window MINUTES` and `--limit N` change that).
Station arguments accept a station id (`PUN`) or its name. A rides file has one
ride per line: `[YYYY-MM-DD] HH:MM LINE`. Without `--date`, today is used.

Needs `lua5.4` on the PATH. Or use Docker:

```sh
docker build -t tram .
docker run --rm -it -v "$PWD":/work tram ./tram stations
```

## Layout

- `src/cli.lua` — command line entry point
- `src/timetable.lua` — loads `data/`, service calendars, calls at a station
- `src/board.lua` — departure board
- `src/journey.lua` — journey planner
- `src/fares.lua` — fare rules and pricing
- `src/csv.lua`, `src/dates.lua`, `src/text.lua` — helpers
- `data/` — nightly export from the planning system (do not edit by hand)
- `docs/` — the specifications: `timetable.md`, `journey.md`, `fares.md`.
  When the code and the docs disagree, the docs are right.

Known problems reported by riders and staff are in `BUGS.md`.
