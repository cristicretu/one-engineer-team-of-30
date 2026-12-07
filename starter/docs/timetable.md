# Timetable data and semantics

All files in `data/` are exported nightly from the CTP planning system and are
regenerated on every deploy. **Never fix a problem by editing `data/`**; the code
must cope with what the export produces. Lines starting with `#` are comments.

## CSV format

Comma separated, UTF-8, first non-comment line is the header. A field may be
wrapped in double quotes, in which case it may contain commas; `""` inside a
quoted field is a literal `"`. Any column may be quoted, not only the first.
Empty fields are empty strings.

## stations.csv — `id,name,zone,transfer`

- `id` is a short upper-case code (`PUN`). The CLI accepts either the id or the name.
- `name` is the display name, in Romanian with diacritics. The export is known to
  contain stray whitespace around names, in any mix: ASCII spaces and tabs, and the
  Unicode no-break spaces U+00A0 NO-BREAK SPACE, U+2007 FIGURE SPACE and U+202F
  NARROW NO-BREAK SPACE. Names are trimmed of all of these at both ends; whitespace
  inside a name is kept exactly as exported.
  The export also mixes the comma-below letters (ș ț) with the older cedilla
  letters (ş ţ); both appear in the data and must be displayed as exported.
- `transfer` is the minimum transfer time at that station in minutes. Empty means
  the default of 3 minutes. Hubs (Piața Unirii, Gară) need 5.

## lines.csv — `line,mode,name`

Line codes are strings, not numbers: `24`, `101`, `M26`, `N-24`.

## calendar.csv — `service,days,start,end`

- `days` is a 7-character mask, one character per weekday, **Monday first**:
  `1111100` is Monday to Friday, `0000011` is Saturday and Sunday.
- `start` and `end` are dates (`YYYY-MM-DD`), both inclusive.
- A service runs on a *service day* `D` when `D` is within `start..end` and the
  mask character for `D`'s weekday is `1`, unless `calendar_dates.csv` says
  otherwise for `D`.

## calendar_dates.csv — `service,date,type`

Exceptions to `calendar.csv` for single service days, mostly public holidays
(on a holiday the weekday service is removed and the weekend service added).

- `type` 1: the service runs on that service day, whatever the weekday mask
  and even outside the service's `start..end` range.
- `type` 2: the service does not run on that service day.

An exception always wins over the mask and the range. Like the mask, it is
about the service day, so it also decides the night trips after midnight.

## patterns.csv — `pattern,line,seq,station,offset`

A pattern is the ordered list of stops one direction of a line serves.
`seq` gives the order; sequence numbers are increasing but **need not be
consecutive** (closed stops leave gaps). `offset` is minutes after the trip's
start at which the vehicle is at that stop.

## frequencies.csv and trips.csv

- `frequencies.csv` (`pattern,service,from,until,every`) generates one trip every
  `every` minutes starting at `from`, while the start is strictly before `until`.
- `trips.csv` (`trip,pattern,service,start`) lists extra individual trips.

## Times past 24:00

Times are `HH:MM` counted from midnight **of the service day**, and may exceed
`24:00` for trips that run after midnight: `24:35` on service day Saturday is
00:35 on the calendar Sunday. Such a trip belongs to Saturday's service: the
mask is checked for Saturday, not Sunday.

So a query for calendar date `D` at time `t` must consider:

1. trips of service day `D` at time `t`, and
2. trips of service day `D - 1` at time `t + 24:00`.

Times are always displayed modulo 24 hours (`24:35` shows as `00:35`).
