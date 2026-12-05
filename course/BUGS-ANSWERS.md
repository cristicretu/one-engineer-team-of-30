# Bug answers (instructor only)

Each fix is in `fixes/bugNN.patch` (apply with `patch -p1` inside a copy of
`starter/`); `fixed/` is the starter with all 20 applied. Hidden test for bug N is
`hidden/bugNN.lua`; `hidden/core.lua` guards the main features.
`./validate.sh` proves all of this (about 6 s, 462 checks x 3 runs).

Rebuilding: edit `fixed/` (the correct app), then `lua5.4 tools/seed.lua` rewrites
`../starter/` and `fixes/` from `tools/bugs.lua`. `tools/gen_data.py` regenerates `fixed/data/`
(including `calendar_dates.csv`).

| # | Tier | Where | Root cause | Fix | Why it is hard |
|---|---|---|---|---|---|
| 1 | easy (special) | `timetable.find_station` (+ `text.lua`) | Names are compared byte for byte (`st.name == text.trim(query)`). | Add `text.fold` (trim, lower-case, map ă â î ș ş ț ţ and their capitals to a/i/s/t) and compare folded keys. | The report only shows a lower-case query, so the natural fix is a case-insensitive compare. That fails the hidden test, which also wants "piata unirii", "PIAȚA UNIRII", cedilla ş/ţ. Only the BUGS.md hint (copied into AGENTS.md) states the convention. |
| 2 | easy | `dates.new` | `d >= days_in_month` rejects the last day of every month. | `d > days_in_month`. | One character; error message points straight to date parsing. |
| 3 | easy | `board.departures` | `#shown > limit` lets one extra row through. | `#shown >= limit`. | Off-by-one, obvious once you read the loop. |
| 4 | easy | `board.departures` | `wait = now - c.time`. | `wait = c.time - now`. | Sign swap. |
| 5 | easy | `journey` `build` | `arrive = legs[1].arr` (first leg, not last). | `legs[#legs].arr`. | 1-based "last element" idiom; only visible with a change. |
| 6 | medium | `fares` `glob_to_pattern` | `class N-* night` becomes Lua pattern `^N-.*$`; `-` is a lazy quantifier, so it matches every line. | Escape magic characters (`%^$().[]+-?`) before turning `*` into `.*`. | Lua pattern magic. M26 still works (its rule comes first), which hides the pattern. The test also checks `.` and `+`, so escaping only `-` is not enough. |
| 7 | medium | `fares.discounted` | `amount * (100 - pct) // 1000 * 10` truncates. | Add 500 before `// 1000` (nearest 10 bani, halves up). | Needs `docs/fares.md`; the amounts are only a few bani off. |
| 8 | medium | `text.pad` | Width uses `#s` (bytes); ă ș ț are 2 bytes. | `utf8.len(s)`. | `#` counts bytes, not characters. Symptom is in the board, cause in a helper. |
| 9 | medium | `timetable` `compact` | Stops are stored by `seq`; the 35A pattern has seq 1,2,3,4,6,7 (closed stop), and `ipairs` stops at the hole, so the pattern is cut after Ştefan cel Mare. | Collect the seq keys with `pairs`, sort, build a dense list. | `ipairs` stops at the first nil; the data gap is only explained in `docs/timetable.md`. |
| 10 | medium | `csv.parse_line` | `line:sub(i, 1) == '"'` is only true for i = 1, so quotes are recognised only in the first column. | `line:sub(i, i)`. | Looks like a correct quote parser; `string.sub(i, 1)` returning "" for i > 1 is the quirk. |
| 11 | medium | `fares` `mark_transfers` | `<` window; the spec says exactly 45 minutes still counts. | `<=`. | Needs the spec (inclusive window). |
| 12 | medium | `fares` `chronological` | Comparator `a.at <= b.at` is not a strict order; `table.sort` throws "invalid order function for sorting" for ties and for many unsorted lists. | Strict compare with index tie-break (`a.at < b.at`, then `a.index < b.index`). | Lua quirk; `<=` looks like it "keeps ties in order". Short sorted lists work, so many tests pass. |
| 13 | hard | `timetable.calls_between` | Night trips (times past 24:00) are checked against the calendar of `date + 1` instead of the previous service day `date - 1`. | `dates.add_days(date, -1)`. | Needs the service-day semantics from `docs/timetable.md`. The symptom (night bus missing on Sunday, appearing on Thursday) is on the board, far from the cause. |
| 14 | hard | `timetable` `load_stations` / `journey` `transfer_time` | Loader reads `row.min_transfer` but the CSV column is `transfer`, so hubs (5 min) fall back to the default 3 min. | `tonumber(row.transfer)`. | Spans the data, the loader and the planner. Routes are still valid-looking; you need the per-station transfer time from the docs and the CSV header. |
| 15 | hard | `fares.price` | The daily cap is not discounted for students/pupils/groups. | `local cap = rules.cap and M.discounted(rules.cap, pct)`. | Spec-only rule ("the cap gets the rider's discount, same rounding"); the code looks complete. |
| 16 | hard | `fares` `parse_money` and the `cap` directive | `parse_money` does `math.floor(tonumber(s) * 100)` (4.35 * 100 = 434.99999999999994, so 434), and the `cap` directive has its own conversion, `math.tointeger(tonumber(s) * 100) or error(...)`, which rejects valid caps such as 4.35 and accepts `1e2`, `15.000`, `0x1F`. | Exact digit parsing in `parse_money` with `.` or `,` as the separator (`^(%d+)[.,]?(%d?%d?)$`, anything else is `bad amount`), and `cap` uses `parse_money`. | Three layers: the float, the second conversion in `cap`, and the docs rule that the decimal separator may be `,` (finance uses a Romanian locale; nothing in `data/` shows it). The obvious exact parser accepts only `.`; the test checks `4,35`, `2,7`, `7,50`, the cap path and the rejections. |
| 17 | hard | `journey` `Heap:pop` | Children computed as `2i+1, 2i+2` (0-based formulas) on a 1-based heap, so the child `2i` is never compared and the heap can pop a non-minimum. With the `done` set, a station is settled with a worse label and the planner returns slower routes. | `2 * i, 2 * i + 1`. | Symptom is "sometimes a longer route"; the cause is inside a generic data structure. |
| 18 | subtle | `text.trim` | `%s` matches only ASCII whitespace; the export puts U+00A0 after `Zorilor`, and `docs/timetable.md` lists U+00A0, U+2007 and U+202F as whitespace to trim. | Strip the three Unicode spaces as well as `%s` at both ends, repeating until stable; keep inner spaces. | Invisible in terminals. Two traps: folding NBSP in `find_station` makes the lookup work but leaves the stored name dirty, and stripping only U+00A0 (the one in the data) fails the fixture with U+202F/U+2007 mixes. Removing every NBSP fails the "inner space kept" check. |
| 19 | subtle | `timetable.active` and `service_span` in `cli.lua` (+ `data/calendar_dates.csv`) | Holiday exceptions are only honoured for removals (`type 2`), and only after the `start..end` range check, so on 1 Dec 2026 the weekday service is removed and the added weekend service ignored (empty board). `service_span` in `cli.lua` (`./tram lines`) does not call `active` at all: it checks the weekday mask inline, ignoring exceptions and the range. | `active`: check the exception first, `if exception then return exception == 1 end`, before the range and the mask. `service_span`: use `timetable.active`. | Two code paths. The report shows the board, which goes through `active`; `./tram lines` has its own inline mask check (it looks like a speed shortcut). `docs/timetable.md` also says an exception wins over **the range** too, so the natural `== 1` next to the existing `== 2` line (after the range check) is wrong. The test checks `active` (incl. holiday-eve night service and the range rule) and `./tram lines` output. |
| 20 | subtle | `fares` `apply_cap` | The cap bucket is `item.ride.date.d` (day of the month), so 10 March and 10 April share one cap. | `item.at // 1440` (the calendar date the ride happens on). | The obvious patch keys by the ride's date (`dates.format(item.ride.date)`), which fails the docs rule that a ride written `2026-03-13 24:40` happens on 14 March and counts toward that day's cap; the test checks both. |

## Repro notes

- Reports in `BUGS.md` were checked against the full buggy starter. Bug 20's rides
  are sorted so the buggy comparator of bug 12 does not crash first.
- Bug 12's hidden test also passes a plain `a.at < b.at` fix (tie order is not checked).
- Bug 17 shows up on many queries (around 1000 of the 6700 sampled origin, destination and time triples differ), so it is not rare, just hard to explain.

## Measured difficulty (Claude Haiku, single shot, `eval.sh`)

Full run with the final bugs: 17 / 20 (misses 18, 19, 20). Bugs 13–20 over the
runs of their final versions:

| bug | result |
|---|---|
| 13, 14, 15, 17 | fixed in every run |
| 16 | fixed 5 / 5 (Haiku reads the separator rule and finds the cap path; hard, not out of reach) |
| 18 | missed 6 of 7 (NBSP-only trim, or NBSP folded in `find_station`) |
| 19 | missed 3 of 3 with `./tram lines` in `cli.lua` (fixes `active`, never checks `lines`) |
| 20 | missed 9 of 9 (always keys the cap by `ride.date`, never thinks of 24:xx rides) |

Every miss was a fix that handles the reported command but not a rule in
`docs/` (or a second code path); none was a correct fix rejected by the test.

