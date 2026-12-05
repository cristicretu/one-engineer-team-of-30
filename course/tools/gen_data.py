#!/usr/bin/env python3
"""Writes the tram data files into the given app directory (default: ../fixed)."""
import os
import sys

out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "fixed")
data = os.path.join(out, "data")
os.makedirs(data, exist_ok=True)

NOTE = "# Exported nightly from the CTP planning system. Do not edit by hand.\n"
NBSP = " "

stations = [
    ("MAN", "Mănăștur", "B", ""),
    ("FLO", "Calea Florești", "B", ""),
    ("GRI", "Grigorescu", "B", ""),
    ("MEM", "Memorandumului", "A", ""),
    ("PUN", "Piața Unirii", "A", "5"),
    ("PMV", "Piața Mihai Viteazu", "A", ""),
    ("GAR", "Gară", "A", "5"),
    ("IRI", "Iris", "B", ""),
    ("MAR", "Mărăști", "A", ""),
    ("AVL", "Aurel Vlaicu", "B", ""),
    ("GHE", "Gheorgheni", "B", ""),
    ("ZOR", "Zorilor" + NBSP, "B", ""),
    ("OBS", "Observator", "B", ""),
    ("ARE", '"Cluj Arena, Sala Polivalentă"', "A", ""),
    ("STE", "Ştefan cel Mare", "A", ""),  # cedilla S, as in the ops export
]

lines = [
    ("101", "tram", "Mănăștur - Iris"),
    ("24", "bus", "Zorilor - Aurel Vlaicu"),
    ("35", "bus", "Grigorescu - Gheorgheni"),
    ("25", "bus", "Mănăștur - Gheorgheni"),
    ("6", "trolleybus", "Gară - Gheorgheni"),
    ("M26", "bus", "Gară - Calea Florești (metropolitan)"),
    ("N-24", "bus", "Zorilor - Mărăști (night)"),
]

# pattern -> (line, [(seq, station, offset)])
def seqd(stops):
    return [(i + 1, s, o) for i, (s, o) in enumerate(stops)]

patterns = {
    "101A": ("101", seqd([("MAN", 0), ("FLO", 4), ("MEM", 9), ("PMV", 13), ("GAR", 18), ("IRI", 24)])),
    "101B": ("101", seqd([("IRI", 0), ("GAR", 6), ("PMV", 11), ("MEM", 15), ("FLO", 20), ("MAN", 24)])),
    "24A": ("24", seqd([("ZOR", 0), ("OBS", 5), ("PUN", 10), ("PMV", 14), ("MAR", 19), ("AVL", 24)])),
    "24B": ("24", seqd([("AVL", 0), ("MAR", 5), ("PMV", 10), ("PUN", 14), ("OBS", 19), ("ZOR", 24)])),
    # stop 5 (Sala Sporturilor) was closed in 2025; the export keeps the gap
    "35A": ("35", [(1, "GRI", 0), (2, "MEM", 6), (3, "PUN", 10), (4, "STE", 14), (6, "ARE", 18), (7, "GHE", 23)]),
    "35B": ("35", seqd([("GHE", 0), ("ARE", 5), ("STE", 9), ("PUN", 13), ("MEM", 17), ("GRI", 23)])),
    "25A": ("25", seqd([("MAN", 0), ("ZOR", 8), ("OBS", 12), ("ARE", 19), ("GHE", 24)])),
    "25B": ("25", seqd([("GHE", 0), ("ARE", 5), ("OBS", 12), ("ZOR", 16), ("MAN", 24)])),
    "6A": ("6", seqd([("GAR", 0), ("MAR", 7), ("AVL", 11), ("GHE", 17)])),
    "6B": ("6", seqd([("GHE", 0), ("AVL", 6), ("MAR", 10), ("GAR", 17)])),
    "M26A": ("M26", seqd([("GAR", 0), ("PMV", 5), ("MEM", 9), ("FLO", 16)])),
    "M26B": ("M26", seqd([("FLO", 0), ("MEM", 7), ("PMV", 11), ("GAR", 16)])),
    "N-24A": ("N-24", seqd([("ZOR", 0), ("OBS", 5), ("PUN", 10), ("PMV", 14), ("MAR", 19)])),
    "N-24B": ("N-24", seqd([("MAR", 0), ("PMV", 5), ("PUN", 9), ("OBS", 14), ("ZOR", 19)])),
}

frequencies = [
    ("101A", "WK", "05:00", "23:00", 12), ("101B", "WK", "05:06", "23:00", 12),
    ("101A", "WE", "06:00", "23:00", 20), ("101B", "WE", "06:10", "23:00", 20),
    ("24A", "WK", "05:15", "23:00", 15), ("24B", "WK", "05:20", "23:00", 15),
    ("24A", "WE", "06:15", "23:00", 20), ("24B", "WE", "06:25", "23:00", 20),
    ("35A", "WK", "05:30", "22:30", 20), ("35B", "WK", "05:35", "22:30", 20),
    ("35A", "WE", "06:30", "22:30", 30), ("35B", "WE", "06:40", "22:30", 30),
    ("25A", "WK", "05:40", "22:00", 30), ("25B", "WK", "05:50", "22:00", 30),
    ("25A", "WE", "07:10", "21:30", 40), ("25B", "WE", "07:30", "21:30", 40),
    ("6A", "WK", "05:05", "22:30", 15), ("6B", "WK", "05:10", "22:30", 15),
    ("6A", "WE", "06:05", "22:30", 30), ("6B", "WE", "06:20", "22:30", 30),
    ("M26A", "WK", "06:00", "21:00", 60), ("M26B", "WK", "06:30", "21:00", 60),
    ("M26A", "WE", "08:00", "20:00", 120), ("M26B", "WE", "09:00", "20:00", 120),
]

trips = [
    ("N24-2330", "N-24A", "NI", "23:30"), ("N24-2410", "N-24A", "NI", "24:10"),
    ("N24-2450", "N-24A", "NI", "24:50"), ("N24-2530", "N-24A", "NI", "25:30"),
    ("N24-2345", "N-24B", "NI", "23:45"), ("N24-2425", "N-24B", "NI", "24:25"),
    ("N24-2505", "N-24B", "NI", "25:05"), ("N24-2545", "N-24B", "NI", "25:45"),
    ("101A-LAST", "101A", "WK", "23:40"),
]

calendar = [
    ("WK", "1111100", "2025-12-14", "2027-12-11"),
    ("WE", "0000011", "2025-12-14", "2027-12-11"),
    ("NI", "0000110", "2025-12-14", "2027-12-11"),
]

# Public holidays run the weekend service; NI also runs on Christmas Eve.
calendar_dates = []
for day in ["2025-12-25", "2025-12-26", "2026-01-01", "2026-01-02", "2026-06-01", "2026-12-01", "2026-12-25"]:
    calendar_dates += [("WK", day, 2), ("WE", day, 1)]
calendar_dates.append(("NI", "2026-12-24", 1))


def write(name, header, rows):
    with open(os.path.join(data, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(NOTE)
        f.write(header + "\n")
        for r in rows:
            f.write(",".join(str(x) for x in r) + "\n")


write("stations.csv", "id,name,zone,transfer", stations)
write("lines.csv", "line,mode,name", lines)
write("calendar.csv", "service,days,start,end", calendar)
write("calendar_dates.csv", "service,date,type", calendar_dates)
prow = []
for pid, (line, stops) in patterns.items():
    for seq, st, off in stops:
        prow.append((pid, line, seq, st, off))
write("patterns.csv", "pattern,line,seq,station,offset", prow)
write("frequencies.csv", "pattern,service,from,until,every", frequencies)
write("trips.csv", "trip,pattern,service,start", trips)

with open(os.path.join(data, "fares.rules"), "w", encoding="utf-8") as f:
    f.write("""# CTP Cluj-Napoca tariff, valid from 2025-12-14.
# Amounts are in RON with up to two decimals; durations are in minutes.
# The full meaning of every directive is in docs/fares.md.

fare urban          2.70
fare metropolitan   4.35
fare night          3.50

# first matching class wins
class M*            metropolitan
class N-*           night
class *             urban

discount adult      0
discount student    50
discount pupil      50
discount senior     100

group 4 10          # parties of 4 or more people
transfer 45         # free transfer window after a paid ride
cap 15.00           # daily cap per person
""")
print("wrote", data)
