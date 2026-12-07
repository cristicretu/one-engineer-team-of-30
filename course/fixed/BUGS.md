# Bug reports

Reports from riders, drivers and the ops team. Each has a command that shows the
problem. Dates are fixed so the reports stay reproducible.

## Bug 1: Station search does not find Piața Unirii

Reported by a rider.

```
./tram board "piața unirii" 08:00 --date 2026-03-10
```

Expected: the departure board for Piața Unirii.
Actual: `tram: unknown station: piața unirii`.

## Bug 2: End of the month is an "invalid date"

Reported by a rider.

```
./tram board GAR 08:00 --date 2026-03-31
```

Expected: the board for Gară on 31 March.
Actual: `tram: invalid date 2026-03-31`. 30 April does the same.

## Bug 3: Board shows one departure too many

Reported by the ops team. The board is meant to list at most 10 departures.

```
./tram board PUN 08:00 --date 2026-03-10
```

Expected: 10 departures.
Actual: 11.

## Bug 4: Departures "in -4 min"

Reported by a rider.

```
./tram board MAR 08:00 --date 2026-03-10
```

Expected: the last column counts down to the departure: `4 min`, `5 min`, ...
Actual: `-4 min`, `-5 min`, ...

## Bug 5: Planner's arrival time is wrong when I have to change

Reported by a rider.

```
./tram plan Iris Observator 08:00 --date 2026-03-10
```

Expected: the summary line gives the time I reach Observator, the same as the
last leg's arrival.
Actual: the summary says `Arrive 08:30, 30 min`, but the second leg only gets
to Observator at 08:52.

## Bug 6: Daytime bus charged as a night bus

Reported by a rider.

```
./tram fare --date 2026-03-10 "09:00 24"
```

Expected: an urban ride, 2.70 RON.
Actual: the receipt says `night`, 3.50 RON. Every line except M26 seems to be
priced as night.

## Bug 7: Discounted fares are a few bani off

Reported by a school secretary.

```
./tram fare --rider pupil --date 2026-03-13 "23:30 N-24"
```

Expected: half of the 3.50 night fare, 1.80 RON (see `docs/fares.md`).
Actual: 1.70 RON.

## Bug 8: Board columns do not line up

Reported by a rider.

```
./tram board MAR 08:00 --date 2026-03-10
```

Expected: the "minutes" column is aligned on every row.
Actual: rows whose destination has Romanian letters (Gară, ...) are shifted
left. Rows with plain ASCII names look fine.

## Bug 9: The 35 towards Gheorgheni never stops at Cluj Arena

Reported by a driver on line 35.

```
./tram board ARE 08:00 --date 2026-03-10
```

Expected: 35 buses in both directions, every 20 minutes each way.
Actual: only the 35s towards Grigorescu. At Piața Unirii the 35 is even shown
as going to Ştefan cel Mare, but I drive it all the way to Gheorgheni.

## Bug 10: Cluj Arena is listed with a broken name

Reported by the ops team.

```
./tram stations
```

Expected: `ARE  Cluj Arena, Sala Polivalentă  zone A`.
Actual: the name is cut at the comma, still has a quote, and the zone shows
the second half of the name.

## Bug 11: Transfer at exactly 45 minutes charged twice

Reported by a rider.

```
./tram fare --date 2026-03-10 "08:00 101" "08:45 M26"
```

Expected: the second ride is a free transfer; it starts 45 minutes after the
first, and the ticket says it is valid for 45 minutes.
Actual: both rides are `paid`.

## Bug 12: Fare command crashes on my list of rides

Reported by a rider who pasted their rides in the order they remembered them.

```
./tram fare --date 2026-03-10 "18:10 24" "12:00 35" "08:05 24" "07:30 101"
```

Expected: a receipt.
Actual: `invalid order function for sorting`. Several rides at the same minute
crash it as well.

## Bug 13: Night bus board is wrong

Reported by a rider coming home on Saturday night.

```
./tram board PUN 00:15 --date 2026-03-08
```

I waited at Piața Unirii after midnight. The board said nothing was coming, but buses came.

## Bug 14: I keep missing my connection

Reported by a driver.

```
./tram plan Mărăști Mănăștur 09:41 --date 2026-03-10
```

Riders follow this plan and miss the second vehicle.

## Bug 15: Students pay too much on busy days

Reported by a student.

```
./tram fare --rider student --date 2026-03-10 "07:00 24" "08:00 35" "09:00 24" "10:00 35" "11:00 24" "12:00 35" "13:00 24" "14:00 35" "15:00 24" "16:00 35" "17:00 24" "18:00 35"
```

15.00 RON for one day. That seems like a lot for a student.

## Bug 16: Metropolitan ticket one ban cheaper than the price list

Reported by the finance team.

```
./tram fare --date 2026-03-10 "10:00 M26"
```

Expected: 4.35 RON, as in `data/fares.rules`.
Actual: 4.34 RON. Finance wants the tariff loader audited, not just this price.

## Bug 17: Planner sends me the slow way

Reported by a rider.

```
./tram plan Mănăștur Grigorescu 10:50 --date 2026-03-10
```

A colleague left at the same time and got there much earlier than the planner said I would.

## Bug 18: Zorilor cannot be found

Reported by a rider.

```
./tram board Zorilor 07:00 --date 2026-03-10
```

Expected: the board for Zorilor.
Actual: `tram: unknown station: Zorilor`, although `./tram stations` lists it.
Ops say the nightly export has broken other station names like this before.

## Bug 19: No buses on the national holiday

Reported by the ops team.

```
./tram board PUN 08:00 --date 2026-12-01
```

Expected: 1 December is a public holiday, so the weekend timetable runs (it is in
the export).
Actual: `no departures soon`. The board is empty all day. Ops say holidays have
never worked anywhere in the app.

## Bug 20: Daily cap carried over to another day

Reported by a rider who keeps one rides file for the whole month.

```
./tram fare "2026-03-10 07:00 24" "2026-03-10 09:00 35" "2026-03-10 11:00 24" "2026-03-10 13:00 35" "2026-03-10 15:00 24" "2026-03-10 17:00 35" "2026-04-10 08:00 24" "2026-04-10 17:30 24"
```

Expected: I reached the cap on 10 March, but on 10 April I only rode twice, so
both April rides are paid.
Actual: both April rides are `capped`, 0.00.
