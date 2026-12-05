# Fares

All money is handled as integer **bani** (100 bani = 1 RON). Never use floating
point for money. Amounts in `data/fares.rules` are written in RON as digits with
at most two decimals (`2.70`, `2.7`, `15.00`, `3`) and must be converted exactly:
`4.35` is 435 bani. Finance edits the file in a Romanian locale, so the decimal
separator may be `.` or `,`: `4,35` is the same amount as `4.35`. Any other
spelling (three or more decimals, an exponent, a sign, hexadecimal) is an error
in the rules file (`bad amount`), never rounded.

## The rules file (`data/fares.rules`)

One directive per line, words separated by spaces, `#` starts a comment.

| directive | meaning |
|---|---|
| `fare <class> <amount>` | price of a single ride in that fare class |
| `class <glob> <class>` | lines whose code matches `<glob>` use `<class>`. `*` matches any run of characters; every other character (including `-` and `.`) matches itself. Classes are tried in file order and the **first** match wins. |
| `discount <category> <percent>` | rider category discount (`adult` is 0 unless overridden) |
| `group <size> <percent>` | parties of at least `<size>` people get `<percent>` off |
| `transfer <minutes>` | free transfer window |
| `cap <amount>` | daily cap per person |

## Rides

A ride is `[YYYY-MM-DD] HH:MM LINE`. Like the timetable, a ride may be written
with a time past 24:00 on the date its night started: `2026-03-13 24:40 N-24` is
the same ride as `2026-03-14 00:40 N-24`, at 00:40 on 14 March.

## Pricing a list of rides

`./tram fare` prices the rides of one party (one person unless `--party N`) of one
rider category (`--rider`, default `adult`).

1. **Order.** Rides are processed in chronological order (date, then time). Rides
   at the same minute keep the order in which they were given. Input files are
   often not sorted.
2. **Base price.** The fare class of the ride's line, from the `class` rules.
3. **Discount.** The rider's discount is the category discount, or the group
   discount if the party is large enough, **whichever is larger** (they never
   stack). A discounted price is rounded to the **nearest 10 bani, halves
   rounding up**: 2.70 at 50% is 1.35, charged as 1.40. A 0% discount leaves the
   price untouched.
4. **Transfers.** A ride is free (`transfer`) when it starts at most `transfer`
   minutes after the start of the **last paid ride** (exactly 45 minutes still
   counts) and is on a different line than that paid ride. Free rides do not
   restart the window.
5. **Daily cap.** Per calendar date (the date the ride actually happens on), the
   total charged per person never exceeds the cap. The cap is a price like any other: it gets the rider's discount with the
   same rounding (a student's cap is 7.50). The cap is applied after discounts and
   transfers, walking the rides in chronological order: the ride that crosses the
   cap is charged only the remainder (`capped`), later rides that day cost 0.
6. **Total.** The per-person total times the party size.

## Receipt

One line per ride in chronological order: date, time, line, fare class, kind
(`paid`, `transfer`, `capped`) and the per-person charge, then the total.
