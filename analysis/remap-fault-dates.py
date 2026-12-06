"""Correct the swapped fault dates in snapshots that keep daily totals, without re-fetching SSEN's data.

SSEN's datastore serves HV_INCIDENT_TIME with day and month swapped whenever the day is 12 or under (see faultDay
in lab.js). Every fault on a stored date therefore belongs to one real date, so a snapshot of daily totals can be
corrected by moving each day's totals to its real date. Weather stays where it is: it was always on the right date.

  data/v2-days.json   faults, windFaults and cml move to their real dates; gust is unchanged.
  data/10-storms.json each sampled day's fault count is re-read from the corrected daily totals, and the summary
                      and rank correlations are recomputed. The days themselves were chosen by wind, so they stand.
                      Entry 10 counts faults in every district and V2 only in the 31 named ones, which differs by at
                      most one fault a day. Customers affected are not in V2, so they are set to null.

A full re-run of analysis/v2-run.html and analysis/10-run.html, which now apply faultDay, supersedes this.
Run once: python3 analysis/remap-fault-dates.py"""
import datetime as dt, json, math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path = lambda p: os.path.join(ROOT, p)


def real_day(d):
    return dt.date(d.year, d.day, d.month) if d.day <= 12 else d


v2 = json.load(open(path("data/v2-days.json")))
assert "dateFix" not in v2, "v2-days.json has already been corrected"
start, end = dt.date.fromisoformat(v2["start"]), dt.date.fromisoformat(v2["end"])
days = [start + dt.timedelta(i) for i in range((end - start).days + 1)]
ix = {d: i for i, d in enumerate(days)}
for k in ("faults", "windFaults", "cml"):
    out = [0] * len(days)
    for i, d in enumerate(days):
        out[ix[real_day(d)]] += v2[k][i]
    v2[k] = out
v2["dateFix"] = "Fault dates with day 12 or under moved to their real date on 6 December 2026 by analysis/remap-fault-dates.py."
json.dump(v2, open(path("data/v2-days.json"), "w"), separators=(",", ":"))


def spearman(a, b):
    def rank(v):
        r = [0] * len(v)
        for j, (_, i) in enumerate(sorted((x, i) for i, x in enumerate(v))):
            r[i] = j
        return r
    ra, rb, n = rank(a), rank(b), len(a)
    return 1 - 6 * sum((x - y) ** 2 for x, y in zip(ra, rb)) / (n * (n * n - 1))


t = json.load(open(path("data/10-storms.json")))
assert "dateFix" not in t, "10-storms.json has already been corrected"
for d in t["days"]:
    d["faults"] = v2["faults"][ix[dt.date.fromisoformat(d["d"])]]
    d["customers"] = None
t["medianFaults"] = sorted(v2["faults"])[len(v2["faults"]) // 2]
for g, s in t["summary"].items():
    xs = [d for d in t["days"] if d["group"] == g]
    s["faults"] = round(sum(d["faults"] for d in xs) / len(xs), 1)
    s["faultsX"] = round(s["faults"] / t["medianFaults"], 1)
st = [d for d in t["days"] if d["group"] == "storm"]
t["rankCorr"]["faultsVsRemit"] = round(spearman([d["faults"] for d in st], [d["remit"]["mw"] for d in st]), 2)
t["rankCorr"]["faultsVsWindDrop"] = round(spearman([d["faults"] for d in st], [(d["wind"]["max"] or 0) - (d["wind"]["min"] or 0) for d in st]), 2)
t["dateFix"] = "Fault counts re-read from the corrected daily totals in data/v2-days.json on 6 December 2026 by analysis/remap-fault-dates.py."
json.dump(t, open(path("data/10-storms.json"), "w"), separators=(",", ":"))
print("corrected v2-days.json and 10-storms.json")
