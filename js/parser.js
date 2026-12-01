/* Parses the simulator's debug log (Chinese) into timestamped events.
   Classic script (no modules) so the page also works when opened from disk. */
(function (root) {
  'use strict';

  // Each log line: "YYYY-MM-DD HH:MM:SS.mmm : <message>"
  // x,y = chute or packing point coordinates; last number = robot (车号 / 机器人[N]).
  const RULES = [
    ['dispatch',   /格口(\d+),(\d+)\s*选中车去格口取货\s*车号(\d+)/],   // chute full, robot sent to collect
    ['arrive',     /格口(\d+),(\d+)\s*选中的车到达格口\s*车号(\d+)/],   // robot arrives at chute
    ['leave',      /格口(\d+),(\d+)去打包台,车号(\d+)/],                // robot leaves chute with full bin
    ['packArrive', /车到达打包台\s*(\d+),(\d+)\s*车号(\d+)/],          // robot arrives at packing point
    ['swap',       /格口(\d+),(\d+)\s*等待打包完成\s*车号(\d+)/],       // bin swap starts at packing point
    ['next',       /去下一个格口架\s*车号(\d+)/],                       // leaves packing point with empty bin
    ['release',    /格口(\d+),(\d+)车释放,车号(\d+)/],                  // empty bin dropped at chute
    ['lock',       /机器人\[(\d+)\]/]                                   // Locking task; not used in timings
  ];
  const TS = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{1,3})/;

  function parseLog(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const lines = text.split(/\r?\n/);
    const events = [];
    const samples = [];
    let unknown = 0, total = 0;
    const miss = (i, line) => { unknown++; if (samples.length < 5) samples.push({ line: i + 1, text: line.slice(0, 160) }); };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      total++;
      const m = TS.exec(line);
      if (!m) { miss(i, line); continue; }
      // Parsed as UTC and always displayed with UTC getters, so clock times match the log exactly.
      const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7].padEnd(3, '0'));
      const msg = line.slice(m[0].length);
      let hit = false;
      for (const [k, re] of RULES) {
        const r = re.exec(msg);
        if (!r) continue;
        const n = r.slice(1).map(Number);
        const ev = { t, k, robot: n[n.length - 1], line: i + 1 };
        if (n.length === 3) { ev.x = n[0]; ev.y = n[1]; }
        events.push(ev);
        hit = true;
        break;
      }
      if (!hit) miss(i, line);
    }
    events.sort((a, b) => a.t - b.t || a.line - b.line);
    return { events, lines: total, unknown, samples };
  }

  // Logs are UTF-8 (often with BOM). Fall back to GB18030 if UTF-8 decoding produces garbage.
  function decode(buffer) {
    let s = new TextDecoder('utf-8').decode(buffer);
    if ((s.match(/�/g) || []).length > 10) {
      try { s = new TextDecoder('gb18030').decode(buffer); } catch (e) { /* keep UTF-8 result */ }
    }
    return s;
  }

  const api = { parseLog, decode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BinParser = api;
})(this);
