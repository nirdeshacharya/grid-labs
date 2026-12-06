# Grid Labs

A public notebook of experiments on the open data published by Scottish and Southern Electricity Networks (SSEN) Distribution.

Each entry asks one question, shows the method, states the result and lists what the result cannot support. Entry 01 and V5 compute their figures in the reader's browser each time the page opens. The other entries are dated snapshots; the scripts that produced them are in `analysis/`.

| Entry | Question | Status |
|---|---|---|
| 01 | Is more generation contracted than the grid supply points can carry? | Finding, live |
| 02 | At what wind speed do faults take off, and which places are most sensitive? | Being revised |
| 04 | Where could home electrification use up substation headroom before upgrades arrive? | Finding |
| 05 | Once you allow for how much overhead line each place has, where does the network fault most? | Finding |
| 06 | How much Orkney wind does active network management switch off? | Finding |
| 07 | Are heat pumps and home chargers arriving as fast as SSEN's 2020 scenarios assumed? | Finding |
| 08 | Do trees near lines explain the south's higher fault rate? | Being revised |
| 09 | Can a wind forecast tell you how many faults are coming? | Being revised |
| 10 | When a storm hits, who goes offline: the wires or the wind farms? | Finding, corrected |

Visuals: V1 `islands-wind.html` (being revised), V2 `decade-barcode.html` (corrected), V3 `your-grid.html`, V4 `orkney-day.html`, V5 `storm-outlook.html` (warning levels being revised).

## Fault dates

SSEN's datastore serves the NaFIRS fault date (`HV_INCIDENT_TIME`) with day and month swapped whenever the day is 12 or under. `faultDay` in `lab.js` swaps them back, and every analysis run uses it. `checkFaultDates` checks the result: on dates that could have been swapped, wind-caused faults should follow the day's gust as closely as on dates that could not. It throws if they stop doing so, for example if SSEN fixes the data upstream.

Snapshots built before 6 December 2026 used the swapped dates. V2 and entry 10 were corrected from their daily totals by `analysis/remap-fault-dates.py`. Entries 02, 08 and 09 and visuals V1, V3 and V5 need a fresh run.

## Rebuilding snapshots

The analysis runs in a browser, because SSEN's API answers browsers only. From the repository root, on a machine that can reach SSEN:

```bash
python3 analysis/fetch_wind.py             # weather for 02, V1, V2, 08, 09, 10
python3 analysis/fetch_forecast_gusts.py   # forecast archive for 09
npm install playwright && npx playwright install chromium
node analysis/rebuild.js dates             # 02, V1, V2, 08, 09, 10 and V3, in order
```

`node analysis/rebuild.js` with no arguments lists every snapshot. Each result is written to `data/` with an `inputs` list giving every SSEN table read, its row count and a SHA-256 of the rows. Each `analysis/*-run.html` also documents how to run it by hand.

## Viewing locally

Static site, no build step:

```bash
python3 -m http.server 5179
```

Not affiliated with SSEN. Nothing here is a substitute for a connection application or engineering study.
