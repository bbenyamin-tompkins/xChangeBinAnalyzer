# Bin Exchange Analyzer

A static web page that reads an AMR simulation debug log and reports how long it takes to replace a full bin with an empty one. Everything runs in the browser and the log is never uploaded.

## Using it

1. Open the page (GitHub Pages link, or `index.html` straight from disk).
2. Drop the simulator's debug log (e.g. `2026-12-01_Debug.txt`) on the page, or click **Choose log file**.
3. Read the headline on the **Chute** tab: the average time from a chute filling up to an empty bin standing in the same spot.

Controls:

- **Average / Median** switches every number, bar and table.
- **Skip first 15 min (warm-up)** leaves out records that start during start-up, when all robots set off at once.
- Hover a stage in the bar or clock to see its average, median and share. Click it to show that stage's histogram.
- The **Bins** slider sets the number of histogram bars. The last bar collects everything above the 97th percentile.
- The **Download … (CSV)** buttons export every record with all of its stages.

## What is measured

The log uses two kinds of location: **chutes** (格口, y = 1–24) and **packing points** (打包台, bottom row, y = 30). At a packing point a robot arrives with a full bin and leaves with an empty one (a bin swap). The empty bin then goes to a *different* chute, so each chute is served by two robots.

### Chute tab: one exchange (two robots)

| Stage | From → to (log message) |
|---|---|
| Waiting for a robot | `格口X,Y 选中车去格口取货` → `格口X,Y 选中的车到达格口` |
| Loading | `选中的车到达格口` → `格口X,Y去打包台` |
| Waiting for an empty bin | `去打包台` → the refilling robot's `去下一个格口架` (0 if it had already set off) |
| Driving the empty bin here | refilling robot's `去下一个格口架` (or `去打包台` if later) → `格口X,Y车释放` |

The four stages add up to the total for every exchange.

### Robot tab: one loop (one robot)

`选中车去格口取货` → `选中的车到达格口` → `去打包台` → `车到达打包台` → `等待打包完成` → `去下一个格口架` → `车释放` → next `选中车去格口取货`. Loops with a missing or extra step are skipped. `机器人[N]：收到Locking任务` lines are read but not used.

### Packing point tab: one visit

`去打包台` → `车到达打包台` (drive and queue) → `等待打包完成` (dock) → `去下一个格口架` (bin swap). *Occupied* is the share of the analysed time a robot was docked or swapping a bin at that packing point.

### Limits

- The log has no "assigned to refill chute X" event (`去下一个格口架` does not name the target chute), so assignment time cannot be measured on its own. If the simulator logged the target chute there, *Waiting for an empty bin* could be split into "time to assign" and "time until the robot is free".
- Medians of the stages do not add up to the median total. The bar shows this, and the clock view is only offered with averages.
- Unrecognised lines are skipped and counted in the footer.

## Publishing on GitHub Pages

1. Push this folder to a GitHub repository.
2. In the repository, go to **Settings → Pages**, set *Source* to **Deploy from a branch**, then choose `main` and `/ (root)`.
3. Share the `https://<user>.github.io/<repo>/` link. To update the tool, push again.

There is no build step and no dependencies. The only external request is for the Google Fonts stylesheet; without it the page falls back to system fonts.

## Development

```
index.html        page shell
styles.css        styles
js/parser.js      log text → events (the message patterns are here)
js/analyze.js     events → exchanges, loops, visits, per-packing-point rows
js/app.js         rendering, file loading, CSV export
test/             node tests
```

Run the tests (Node 18+). The real-log test reads `../2026-12-01_Debug.txt`, or the path in `LOG`:

```
node --test test/analyze.test.js
LOG=/path/to/other_Debug.txt node --test test/analyze.test.js
```

The real-log test pins the figures checked by hand against the 2026-12-01 log: 4,078 exchanges with an average of 134.8 s, and chute 13,12 at 10:31 taking 248.6 s (29.7 + 2.0 + 189.9 + 27.0).
