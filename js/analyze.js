/* Turns parsed events into three record sets, each split into stages that add up to its total:
   - chute exchanges: bin full -> empty bin in the same spot (two robots)
   - robot loops:     sent to a full chute -> sent to the next one (one robot)
   - packing visits:  leaves chute with full bin -> leaves packing point with empty bin */
(function (root) {
  'use strict';

  const ROBOT_SEQ = ['dispatch', 'arrive', 'leave', 'packArrive', 'swap', 'next', 'release'];
  const sec = ms => ms / 1000;
  const key = (x, y) => x + ',' + y;

  function summary(values) {
    const n = values.length;
    if (!n) return { n: 0, mean: NaN, median: NaN, p90: NaN, p97: NaN, values };
    const s = Float64Array.from(values).sort();
    const q = p => s[Math.min(n - 1, Math.floor(p * n))];
    const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += s[i];
    return { n, mean: sum / n, median, p90: q(0.9), p97: q(0.97), values };
  }

  function analyze(events, opts) {
    opts = opts || {};
    if (!events.length) return null;
    const first = events[0].t, end = events[events.length - 1].t;
    const from = first + (opts.skipMinutes || 0) * 60000;   // records starting before this are left out

    const robots = new Set(), chutes = new Set(), points = new Set();

    // --- Chute exchanges -------------------------------------------------
    const open = new Map();        // chute -> exchange in progress
    const lastNext = new Map();    // robot -> time it last left a packing point with an empty bin
    const exchanges = [];
    let unmatched = 0;

    // --- Robot loops -----------------------------------------------------
    const loopCur = new Map();     // robot -> { k: [], t: [], chute }
    const loops = [];

    // --- Packing visits --------------------------------------------------
    const visitCur = new Map();    // robot -> { leave, chute, arrive, point, swap }
    const visits = [];

    for (const ev of events) {
      const { t, k, robot } = ev;
      robots.add(robot);
      if (k === 'lock') continue;
      const c = ev.x != null ? key(ev.x, ev.y) : null;

      // chute exchanges
      if (k === 'dispatch') { open.set(c, { x: ev.x, y: ev.y, full: t, robotA: robot }); chutes.add(c); }
      else if (k === 'arrive') { const o = open.get(c); if (o && o.robotA === robot) o.arrive = t; }
      else if (k === 'leave') { const o = open.get(c); if (o && o.robotA === robot) o.leave = t; }
      else if (k === 'packArrive') points.add(c);
      else if (k === 'next') lastNext.set(robot, t);
      else if (k === 'release') {
        chutes.add(c);
        const o = open.get(c);
        open.delete(c);
        if (o && o.arrive != null && o.leave != null && lastNext.has(robot)) {
          const set = Math.max(lastNext.get(robot), o.leave);   // empty bin "on its way" for this chute
          if (o.full >= from) exchanges.push({
            x: o.x, y: o.y, start: o.full, end: t, robotA: o.robotA, robotB: robot,
            parts: [sec(o.arrive - o.full), sec(o.leave - o.arrive), sec(set - o.leave), sec(t - set)],
            total: sec(t - o.full)
          });
        } else unmatched++;
      }

      // robot loops (strict order; a loop with a missing or extra step is skipped)
      if (k === 'dispatch') {
        const cur = loopCur.get(robot);
        if (cur && cur.k.length === ROBOT_SEQ.length && cur.k.every((s, i) => s === ROBOT_SEQ[i]) && cur.t[0] >= from) {
          const ts = cur.t.concat(t);
          const parts = [];
          for (let i = 0; i < 7; i++) parts.push(sec(ts[i + 1] - ts[i]));
          loops.push({ robot, start: cur.t[0], end: t, x: cur.x, y: cur.y, parts, total: sec(t - cur.t[0]) });
        }
        loopCur.set(robot, { k: [k], t: [t], x: ev.x, y: ev.y });
      } else {
        const cur = loopCur.get(robot);
        if (cur && cur.k.length < ROBOT_SEQ.length) { cur.k.push(k); cur.t.push(t); }
        else if (cur) cur.k.push(k);   // too many steps: marks the loop invalid
      }

      // packing visits
      if (k === 'leave') visitCur.set(robot, { leave: t, x: ev.x, y: ev.y });
      else if (k === 'packArrive') { const v = visitCur.get(robot); if (v) { v.arrive = t; v.px = ev.x; v.py = ev.y; } }
      else if (k === 'swap') { const v = visitCur.get(robot); if (v && v.arrive != null) v.swap = t; }
      else if (k === 'next') {
        const v = visitCur.get(robot);
        visitCur.delete(robot);
        if (v && v.swap != null && v.leave >= from) visits.push({
          robot, start: v.leave, end: t, x: v.px, y: v.py, fromX: v.x, fromY: v.y,
          parts: [sec(v.arrive - v.leave), sec(v.swap - v.arrive), sec(t - v.swap)],
          total: sec(t - v.leave)
        });
      }
    }

    // Per packing point
    const span = Math.max(1, end - from);
    const byPoint = new Map();
    for (const v of visits) {
      const p = key(v.x, v.y);
      if (!byPoint.has(p)) byPoint.set(p, { x: v.x, y: v.y, list: [] });
      byPoint.get(p).list.push(v);
    }
    const pointRows = [...byPoint.values()]
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .map(p => ({
        x: p.x, y: p.y, visits: p.list.length,
        drive: summary(p.list.map(v => v.parts[0])),
        swap: summary(p.list.map(v => v.parts[2])),
        occupied: p.list.reduce((s, v) => s + v.parts[1] + v.parts[2], 0) / sec(span) * 100
      }));

    return {
      meta: { first, from, end, spanMs: span, robots: robots.size, chutes: chutes.size, points: points.size, unmatched },
      exchanges, loops, visits, pointRows,
      perHour: exchanges.length / (span / 3.6e6)
    };
  }

  const api = { analyze, summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BinAnalyze = api;
})(this);
