/* UI: loads a log, runs the analysis and draws the three tabs. */
(function () {
  'use strict';
  const { parseLog, decode } = window.BinParser;
  const { analyze, summary } = window.BinAnalyze;
  const $ = id => document.getElementById(id);

  // ---- Views ---------------------------------------------------------------
  const V = {
    chute: {
      rec: 'exchanges', big: 'from a chute filling up to an empty bin standing in the same spot', count: 'Exchanges',
      h2: 'Where the time goes, per exchange', from: 'Bin full', to: 'Empty bin in place', total: 'Bin full to empty bin in place',
      parts: [
        ['Waiting for a robot', 'The chute is full and a robot is on its way to collect the bin', '#3b5bdb'],
        ['Loading', 'The robot takes the full bin', '#0b1f4b'],
        ['Waiting for an empty bin', 'The chute has no bin; no robot has set off with an empty bin for it yet', '#e0115f'],
        ['Driving the empty bin here', 'A robot is bringing an empty bin', '#2f9e8f']
      ]
    },
    robot: {
      rec: 'loops', big: 'for one robot to finish a loop and be sent on its next job', count: 'Loops',
      h2: 'What a robot does in one loop', from: 'Sent to a full chute', to: 'Sent to the next one', total: 'Whole loop',
      parts: [
        ['To the full chute', '', '#3b5bdb'],
        ['Load', '', '#0b1f4b'],
        ['To a packing point', 'Carrying the full bin, including the queue', '#7048e8'],
        ['Dock', '', '#0b1f4b'],
        ['Bin swap', 'Full bin off, empty bin on', '#8a96b8'],
        ['To a chute, drop empty bin', 'Carrying the empty bin', '#2f9e8f'],
        ['Idle until next job', '', '#9aa3b8']
      ]
    },
    pack: {
      rec: 'visits', big: 'from a robot leaving a chute with a full bin to leaving the packing point with an empty one', count: 'Visits',
      h2: 'Where the time goes, per visit', from: 'Leaves chute with full bin', to: 'Leaves with empty bin', total: 'Whole visit',
      parts: [
        ['Drive and queue', 'Chute to packing point, including waiting in line', '#7048e8'],
        ['Dock', 'Robot settles at the packing point', '#0b1f4b'],
        ['Bin swap', 'Full bin off, empty bin on', '#8a96b8']
      ]
    }
  };

  const S = { file: null, parsed: null, A: null, tab: 'chute', mode: 'mean', rview: 'clock', skip: false, look: null };
  const lab = { mean: 'Average', median: 'Median' };
  const f1 = v => (isFinite(v) ? v.toFixed(1) : '–');
  const r0 = v => (isFinite(v) ? Math.round(v).toLocaleString('en') : '–');
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const p2 = n => String(n).padStart(2, '0');
  const clock = ms => { const d = new Date(ms); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds()); };
  const stamp = ms => { const d = new Date(ms); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + clock(ms) + '.' + String(d.getUTCMilliseconds()).padStart(3, '0'); };
  const dur = ms => { const m = Math.round(ms / 60000); return (m >= 60 ? Math.floor(m / 60) + ' h ' : '') + (m % 60) + ' m'; };
  const nice = x => { if (!(x > 0)) return 1; const u = 10 ** Math.floor(Math.log10(x)) / 2; return Math.ceil(x / u) * u; };

  // ---- Loading -------------------------------------------------------------
  function load(file) {
    S.file = file;
    $('fname').textContent = file.name;
    $('fmeta').textContent = 'Reading…';
    file.arrayBuffer().then(buf => {
      const parsed = parseLog(decode(buf));
      if (!parsed.events.length) return fail(`None of the ${parsed.lines.toLocaleString('en')} lines in ${file.name} look like an exchange log. Check that it is the simulator's debug log.`);
      S.parsed = parsed;
      run();
    }).catch(() => fail('That file could not be read. Try choosing it again.'));
  }
  function fail(text) {
    S.A = null;
    $('fmeta').textContent = 'Not loaded';
    $('msg').textContent = text; $('msg').hidden = false;
    $('empty').hidden = false; $('nav').hidden = true;
    ['chute', 'robot', 'pack'].forEach(k => { $('p-' + k).hidden = true; });
    $('foot').textContent = '';
  }
  function run() {
    const A = analyze(S.parsed.events, { skipMinutes: S.skip ? 15 : 0 });
    S.A = A;
    for (const k in V) {
      const v = V[k], recs = A[v.rec];
      v.st = v.parts.map((_, j) => summary(recs.map(r => r.parts[j])));
      v.tt = summary(recs.map(r => r.total));
      if (v.sel == null) { v.sel = -1; v.bins = 20; }
    }
    const m = A.meta;
    $('fmeta').innerHTML = [`${m.robots} robots`, `${m.chutes} chutes`, `${m.points} packing points`, dur(m.end - m.first)].map(s => `<i>${s}</i>`).join(' · ');
    $('pick').textContent = 'Load another';
    $('msg').hidden = true; $('empty').hidden = true; $('nav').hidden = false;
    const byCount = new Map();
    A.exchanges.forEach(r => { const c = r.x + ',' + r.y; byCount.set(c, (byCount.get(c) || 0) + 1); });
    if (!S.look || !byCount.has(S.look)) S.look = [...byCount].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const p = S.parsed;
    $('foot').textContent = `Analysed ${clock(m.from)}–${clock(m.end)} from ${p.lines.toLocaleString('en')} log lines` +
      (p.unknown ? `; ${p.unknown.toLocaleString('en')} lines were not recognised and were skipped (first: line ${p.samples[0].line})` : '') +
      (m.unmatched ? `; ${m.unmatched} empty-bin drops had no matching full bin` : '') + '.';
    show();
  }

  // ---- Rendering -----------------------------------------------------------
  const ser = v => (v.sel < 0 ? v.tt : v.st[v.sel]);

  function callout(k) {
    const v = V[k], A = S.A, mean = S.mode === 'mean';
    if (k === 'chute') {
      const w = v.st[2], zero = A.exchanges.filter(r => r.parts[2] < 0.05).length / Math.max(1, A.exchanges.length) * 100;
      return mean
        ? `An empty bin usually sets off within ${r0(w.median)} s, yet the wait for one averages ${r0(w.mean)} s: some chutes wait minutes for a robot to come free. In ${r0(zero)}% of exchanges the empty bin was already on its way.`
        : `The median exchange waits ${r0(w.median)} s for an empty bin to set off. Switch to Average to see what the long waits cost.`;
    }
    if (k === 'robot') {
      const d = v.st[2];
      return mean
        ? `The drive to a packing point averages ${r0(d.mean)} s but its median is ${r0(d.median)} s: one trip in ten takes over ${r0(d.p90)} s.`
        : `The median loop is ${r0(v.tt.median)} s. Switch to Average to include the queues at the packing points.`;
    }
    const rows = A.pointRows, d = rows.map(r => r.drive.mean);
    return mean
      ? `The bin swap averages ${r0(v.st[2].mean)} s. Drive and queue is where packing points differ: ${r0(Math.min(...d))} s at the quickest, ${r0(Math.max(...d))} s at the slowest.`
      : `Half of all trips reach a packing point within ${r0(v.st[0].median)} s. Switch to Average to see the cost of the queues.`;
  }

  function ring(k) {
    const v = V[k], m = v.st.map(s => s.mean), tot = m.reduce((a, b) => a + b, 0), C = 120, Ro = 112, Ri = 74;
    let ang = m.map(x => Math.max(x / tot * 360, 2.2));
    const sc = 360 / ang.reduce((a, b) => a + b, 0); ang = ang.map(a => a * sc);
    const P = (r, a) => { const t = a * Math.PI / 180; return [C + r * Math.sin(t), C - r * Math.cos(t)]; };
    const pt = (r, a) => P(r, a).map(x => x.toFixed(2)).join(',');
    let a0 = 0, s = '';
    ang.forEach((a, j) => {
      const g = a > 4 ? 0.7 : 0.25, b0 = a0 + g, b1 = a0 + a - g, lg = b1 - b0 > 180 ? 1 : 0, p = v.parts[j];
      s += `<path tabindex="0" data-k="${k}" data-j="${j}" aria-label="${p[0]}" d="M${pt(Ro, b0)} A${Ro},${Ro} 0 ${lg} 1 ${pt(Ro, b1)} L${pt(Ri, b1)} A${Ri},${Ri} 0 ${lg} 0 ${pt(Ri, b0)} Z" fill="${p[2]}"/>`;
      if (a > 24) { const [x, y] = P((Ro + Ri) / 2, a0 + a / 2); s += `<text class="rl" x="${x.toFixed(1)}" y="${(y + 5).toFixed(1)}" text-anchor="middle">${Math.round(m[j])} s</text>`; }
      a0 += a;
    });
    s += `<line x1="${C}" y1="${C - Ri + 6}" x2="${C}" y2="${C - Ro - 6}" stroke="var(--ink)" stroke-width="2"/>` +
      `<text class="rc" x="${C}" y="${C + 6}" text-anchor="middle">${Math.round(tot)} s</text><text x="${C}" y="${C + 28}" text-anchor="middle">one loop</text>`;
    return `<svg viewBox="0 0 240 240" role="img" aria-label="Robot loop as a clock, ${Math.round(tot)} seconds">${s}</svg>`;
  }

  function lookupTable() {
    const mean = S.mode === 'mean';
    const rows = S.A.exchanges.filter(r => r.x + ',' + r.y === S.look);
    if (!rows.length) return `<p class="sub">No exchanges at chute ${esc(S.look || '–')}. Type it as x,y, for example 13,12.</p>`;
    const slow = rows.reduce((a, r) => (r.total > a.total ? r : a), rows[0]);
    const cells = vals => vals.map((v, j) => `<td class="r">${j === 4 ? '<b>' + f1(v) + ' s</b>' : f1(v)}</td>`).join('');
    const agg = j => summary(rows.map(r => (j < 4 ? r.parts[j] : r.total)))[S.mode];
    return `<p class="sub">${rows.length} exchange${rows.length === 1 ? '' : 's'} at chute ${esc(S.look)}. The slowest is highlighted.</p>
      <div class="scroll"><table><thead><tr><th>Bin full</th><th>Robots</th><th class="r">Wait robot</th><th class="r">Load</th><th class="r">Wait empty bin</th><th class="r">Drive</th><th class="r">Total</th></tr></thead><tbody>
      ${rows.map(r => `<tr class="${r === slow ? 'hl' : ''}"><td>${clock(r.start)}</td><td>${r.robotA} → ${r.robotB}</td>${cells([...r.parts, r.total])}</tr>`).join('')}
      <tr class="agg"><td>${mean ? 'Average' : 'Median'}</td><td></td>${cells([0, 1, 2, 3, 4].map(agg))}</tr></tbody></table></div>`;
  }

  function extra(k) {
    if (k === 'chute') {
      return `<div class="hh"><div><h2>Look up a chute</h2></div><button class="btn o" type="button" data-csv="chute">Download all exchanges (CSV)</button></div>
        <div class="look"><div><label for="cid">Chute (x,y)</label><input id="cid" value="${esc(S.look)}" list="chutes" inputmode="numeric" autocomplete="off"></div></div>
        <datalist id="chutes">${[...new Set(S.A.exchanges.map(r => r.x + ',' + r.y))].sort((a, b) => { const [ax, ay] = a.split(',').map(Number), [bx, by] = b.split(',').map(Number); return ax - bx || ay - by; }).map(c => `<option value="${c}">`).join('')}</datalist>
        <div id="lk">${lookupTable()}</div>`;
    }
    if (k === 'pack') {
      const rows = S.A.pointRows, key = S.mode, mx = Math.max(...rows.map(p => p.drive[key]));
      const d = rows.map(p => p.drive.mean), lo = Math.min(...d), hi = Math.max(...d), cut = (lo + hi) / 2;
      const slowN = rows.filter(p => p.drive.mean > cut).length;
      return `<div class="hh"><div><h2>${slowN && hi > lo * 1.4 ? `${slowN} packing point${slowN === 1 ? '' : 's'} take${slowN === 1 ? 's' : ''} much longer to reach` : 'Drive and queue by packing point'}</h2>
        <p class="sub" style="margin:0">${lab[S.mode]} per packing point. Occupied is the share of the run a robot was docked or swapping a bin there.</p></div>
        <button class="btn o" type="button" data-csv="pack">Download all visits (CSV)</button></div>
        <div class="scroll"><table><thead><tr><th>Packing point</th><th class="r">Visits</th><th class="r">Drive and queue</th><th></th><th class="r">Bin swap</th><th class="r">Occupied</th></tr></thead><tbody>
        ${rows.map(p => `<tr><td>${p.x},${p.y}</td><td class="r">${p.visits}</td><td class="r">${r0(p.drive[key])} s</td><td class="hb"><i class="${p.drive.mean > cut && hi > lo * 1.4 ? 'w' : ''}" style="width:${p.drive[key] / mx * 100}%"></i></td><td class="r">${r0(p.swap[key])} s</td><td class="r">${r0(p.occupied)}%</td></tr>`).join('')}
        </tbody></table></div>`;
    }
    return `<div class="hh"><div><h2>Every loop</h2><p class="sub" style="margin:0">Each robot's loops with all seven stages, for a spreadsheet.</p></div><button class="btn o" type="button" data-csv="robot">Download all loops (CSV)</button></div>`;
  }

  function panel(k) {
    const v = V[k], el = $('p-' + k), mode = S.mode, other = mode === 'mean' ? 'median' : 'mean';
    const M = v.st.map(s => s[mode]), O = v.st.map(s => s[other]), sum = M.reduce((a, b) => a + b, 0), t = v.tt;
    const isClock = k === 'robot' && S.rview === 'clock' && mode === 'mean';
    const rate = k === 'chute' ? [r0(S.A.perHour) + ' / h', 'Throughput'] : k === 'robot' ? [S.A.meta.robots, 'Robots'] : [S.A.meta.points, 'Packing points'];
    const leg = `<ul class="legend">${v.parts.map((p, j) => `<li><i style="background:${p[2]}"></i><div>${p[0]}${p[1] ? `<em>${p[1]}</em>` : ''}</div><span>${f1(M[j])} s<s>${other === 'mean' ? 'average' : 'median'} ${f1(O[j])}</s></span></li>`).join('')}</ul>`;
    const bar = `<div class="bar">${v.parts.map((p, j) => `<div tabindex="0" data-k="${k}" data-j="${j}" aria-label="${p[0]}" style="flex:${Math.max(M[j] || 0, 0.4)};background:${p[2]}">${M[j] > 18 ? Math.round(M[j]) + ' s' : ''}</div>`).join('')}</div><div class="scale"><span>${v.from}</span><span>${v.to}</span></div>`;
    const tog = k === 'robot' ? `<div class="mini" role="group" aria-label="Chart style"><button type="button" data-v="bar" aria-pressed="${!isClock}">Bar</button><button type="button" data-v="clock" aria-pressed="${isClock}" ${mode === 'mean' ? '' : 'disabled title="The clock needs averages, because medians do not add up to a full loop"'}>Clock</button></div>` : '';

    if (!t.n) { el.innerHTML = `<section class="band"><div class="in"><p>No complete ${v.count.toLowerCase()} in this log${S.skip ? ' after the warm-up. Untick "Skip first 15 min" to include them' : ''}.</p></div></section>`; return; }

    el.innerHTML = `<section class="band"><div class="in res"><div>
      <div class="big">${Math.round(t[mode])}<small>s</small></div>
      <div class="k">${lab[mode]} time ${v.big}.</div>
      <div class="stats"><div><b>${r0(t[other])} s</b>${lab[other]}</div><div><b>${r0(t.p90)} s</b>90th percentile</div><div><b>${t.n.toLocaleString('en')}</b>${v.count}</div><div><b>${rate[0]}</b>${rate[1]}</div></div>
    </div><div>
      <div class="h2row"><h2>${v.h2}</h2>${tog}</div>
      <p class="sub">${lab[mode]} seconds per stage${mode === 'mean' ? ', so the stages add up to the total' : ''}. Click a stage to see its distribution.</p>
      ${isClock ? `<div class="ringwrap"><div><div class="ring">${ring(k)}</div><p class="sub" style="text-align:center;margin:6px 0 0">Starts at 12 o'clock, runs clockwise</p></div>${leg}</div>` : bar + leg}
      ${k === 'robot' && mode !== 'mean' ? '<p class="sub" style="margin-top:10px">The clock view is only available with Average.</p>' : ''}
      <p class="sum">${mode === 'mean' ? `Stages add up to <b>${f1(sum)} s</b>, the average total.` : `Medians don't add up: the stages sum to <b>${f1(sum)} s</b>, while the median total is <b>${f1(t.median)} s</b>.`}</p>
      <p class="callout">${callout(k)}</p>
    </div></div></section>
    <section class="band" style="padding-top:0"><div class="in sep" style="padding-top:28px">
      <div class="hh"><div><h2 id="ht-${k}"></h2><p class="sub" style="margin:0" id="hs-${k}"></p></div>
      <label class="ctl" for="b-${k}">Bins <input type="range" id="b-${k}" min="5" max="60" value="${v.bins}"><output id="o-${k}">${v.bins}</output></label></div>
      <div class="chips" role="group" aria-label="Stage to show">${[['Total', -1, 'var(--hot)'], ...v.parts.map((p, j) => [p[0], j, p[2]])].map(([n, j, c]) => `<button type="button" data-s="${j}" aria-pressed="${v.sel === j}"><i style="background:${c}"></i>${n}</button>`).join('')}</div>
      <div class="fig" id="h-${k}"></div>
    </div></section>
    <section class="band" style="padding-top:0"><div class="in sep" style="padding-top:28px">${extra(k)}</div></section>`;

    const r = $('b-' + k);
    r.oninput = () => { v.bins = +r.value; $('o-' + k).textContent = r.value; hist(k); };
    el.querySelectorAll('.mini button').forEach(b => { b.onclick = () => { if (b.disabled) return; S.rview = b.dataset.v; panel(k); }; });
    el.querySelectorAll('.chips button').forEach(b => { b.onclick = () => pick(k, +b.dataset.s); });
    const cid = $('cid');
    if (cid && k === 'chute') {
      const go = () => { S.look = cid.value.replace(/\s+/g, ''); $('lk').innerHTML = lookupTable(); };
      cid.addEventListener('change', go);
      cid.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    }
    hist(k);
  }

  function pick(k, j) {
    const v = V[k]; v.sel = j;
    document.querySelectorAll(`#p-${k} .chips button`).forEach(b => b.setAttribute('aria-pressed', +b.dataset.s === j));
    hist(k);
  }

  function hist(k) {
    const v = V[k], H = $('h-' + k);
    if (!H || H.closest('[hidden]')) return;
    const s0 = ser(v), p = v.sel < 0 ? null : v.parts[v.sel], col = p ? p[2] : 'var(--hot)';
    $('ht-' + k).textContent = 'Distribution: ' + (p ? p[0] : v.total);
    const cap = nice(s0.p97), dec = cap < 10 ? 1 : 0;
    $('hs-' + k).textContent = `${s0.n.toLocaleString('en')} ${v.count.toLowerCase()}. Last bar holds everything over ${cap.toFixed(dec)} s.`;
    const W = H.clientWidth, Ht = H.clientHeight, m = { l: 64, r: 8, t: 30, b: 26 }, iw = W - m.l - m.r, ih = Ht - m.t - m.b;
    const n = v.bins, w = cap / n, c = new Array(n + 1).fill(0);
    s0.values.forEach(x => { c[Math.min(n, Math.max(0, Math.floor(x / w)))]++; });
    const bw = iw / (n + 1), raw = Math.max(1, ...c), X = x => m.l + Math.min(x / w, n) * bw;
    const st0 = raw / 4, mag = 10 ** Math.floor(Math.log10(st0)), stp = Math.max(1, [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= st0)), M = Math.ceil(raw / stp) * stp;
    let s = '';
    for (let y = 0; y <= M; y += stp) {
      const yy = m.t + ih - y / M * ih;
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" stroke="var(--line)"/><text x="${m.l - 8}" y="${yy + 4}" text-anchor="end">${y.toLocaleString('en')}</text>`;
    }
    s += `<text x="12" y="${m.t + ih / 2}" text-anchor="middle" transform="rotate(-90 12 ${m.t + ih / 2})">${v.count}</text>`;
    c.forEach((y, i) => {
      const h = y / M * ih;
      s += `<rect x="${m.l + i * bw + (bw > 6 ? 1 : 0)}" y="${m.t + ih - h}" width="${Math.max(1, bw - (bw > 6 ? 2 : 0))}" height="${h}" fill="${i === n ? 'var(--q)' : col}"><title>${i === n ? 'over ' + cap.toFixed(dec) : (i * w).toFixed(dec) + '–' + ((i + 1) * w).toFixed(dec)} s: ${y}</title></rect>`;
    });
    // Round tick values, stopping short of the overflow bar, which gets its own "cap+" label
    const want = cap / (W < 560 ? 4 : 8), tm = 10 ** Math.floor(Math.log10(want)), ts = [1, 2, 2.5, 5, 10].map(x => x * tm).find(x => x >= want);
    const labelW = (cap.toFixed(dec).length + 2) * 8;
    for (let val = 0; val < cap - 1e-9; val += ts) {
      if (X(cap) - X(val) < labelW && val > 0) break;
      s += `<text x="${X(val)}" y="${Ht - 8}" text-anchor="${val ? 'middle' : 'start'}">${+val.toFixed(dec)}${val ? '' : ' s'}</text>`;
    }
    s += `<text x="${W - m.r}" y="${Ht - 8}" text-anchor="end">${cap.toFixed(dec)}+</text>`;
    [['median', s0.median, 0], ['mean', s0.mean, 30]].forEach(([key, val, dy]) => {
      const x = X(val), on = key === S.mode;
      s += `<line x1="${x}" x2="${x}" y1="${m.t + dy - 6}" y2="${m.t + ih}" stroke="var(--ink)" stroke-width="${on ? 2 : 1}" ${on ? '' : 'stroke-dasharray="3 3"'}/><text class="${on ? 'on' : ''}" x="${x + 6}" y="${m.t + dy + 4}">${key === 'mean' ? 'average' : 'median'} ${val.toFixed(val < 10 ? 1 : 0)} s</text>`;
    });
    H.innerHTML = `<svg>${s}</svg>`;
  }

  function show() {
    if (!S.A) return;
    document.querySelectorAll('[role=tab]').forEach(b => {
      const on = b.id === 't-' + S.tab;
      b.setAttribute('aria-selected', on);
      $(b.getAttribute('aria-controls')).hidden = !on;
    });
    document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === S.mode));
    panel(S.tab);
  }

  // ---- CSV -----------------------------------------------------------------
  function csv(k) {
    const A = S.A, q = v => (typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(3)) : '"' + String(v).replace(/"/g, '""') + '"');
    let head, rows;
    if (k === 'chute') {
      head = ['chute_x', 'chute_y', 'bin_full', 'empty_bin_placed', 'robot_collecting', 'robot_refilling', 'wait_for_robot_s', 'loading_s', 'wait_for_empty_bin_s', 'drive_empty_bin_s', 'total_s'];
      rows = A.exchanges.map(r => [r.x, r.y, stamp(r.start), stamp(r.end), r.robotA, r.robotB, ...r.parts, r.total]);
    } else if (k === 'robot') {
      head = ['robot', 'chute_x', 'chute_y', 'loop_start', 'to_chute_s', 'load_s', 'to_packing_point_s', 'dock_s', 'bin_swap_s', 'to_chute_drop_empty_s', 'idle_s', 'total_s'];
      rows = A.loops.map(r => [r.robot, r.x, r.y, stamp(r.start), ...r.parts, r.total]);
    } else {
      head = ['robot', 'packing_point_x', 'packing_point_y', 'from_chute_x', 'from_chute_y', 'left_chute', 'drive_and_queue_s', 'dock_s', 'bin_swap_s', 'total_s'];
      rows = A.visits.map(r => [r.robot, r.x, r.y, r.fromX, r.fromY, stamp(r.start), ...r.parts, r.total]);
    }
    const text = '﻿' + [head.join(','), ...rows.map(r => r.map(q).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = (S.file ? S.file.name.replace(/\.[^.]+$/, '') : 'log') + '_' + { chute: 'exchanges', robot: 'loops', pack: 'packing_visits' }[k] + (S.skip ? '_skip15' : '') + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---- Tooltip and stage picking -------------------------------------------
  const tip = $('tip');
  function tipOn(e) {
    const s = e.target.closest && e.target.closest('[data-j]');
    if (!s) return;
    const v = V[s.dataset.k], j = +s.dataset.j, p = v.parts[j], st = v.st[j], tm = v.st.reduce((a, x) => a + x.mean, 0);
    tip.innerHTML = `<b>${p[0]}</b>${p[1] ? `<span>${p[1]}</span>` : ''}<dl><dt>Average</dt><dd>${f1(st.mean)} s</dd><dt>Median</dt><dd>${f1(st.median)} s</dd><dt>Share of total</dt><dd>${Math.round(st.mean / tm * 100)}%</dd></dl><span style="margin:6px 0 0">Click to see its distribution</span>`;
    tip.hidden = false;
    const r = s.getBoundingClientRect(), tw = tip.offsetWidth;
    tip.style.left = Math.max(8, Math.min(innerWidth - tw - 8, r.left + r.width / 2 - tw / 2)) + 'px';
    tip.style.top = Math.max(8, r.top - tip.offsetHeight - 10) + 'px';
    s.parentElement.querySelectorAll('[data-j]').forEach(d => d.classList.toggle('dim', d !== s));
  }
  function tipOff() { tip.hidden = true; document.querySelectorAll('.dim').forEach(d => d.classList.remove('dim')); }
  document.addEventListener('mouseover', tipOn);
  document.addEventListener('focusin', tipOn);
  document.addEventListener('mouseout', e => { if (e.target.closest && e.target.closest('[data-j]')) tipOff(); });
  document.addEventListener('focusout', tipOff);
  addEventListener('scroll', tipOff, { passive: true });
  const choose = s => { pick(s.dataset.k, +s.dataset.j); $('h-' + s.dataset.k).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); };
  document.addEventListener('click', e => {
    const s = e.target.closest('[data-j]'); if (s) return choose(s);
    const c = e.target.closest('[data-csv]'); if (c) csv(c.dataset.csv);
  });
  document.addEventListener('keydown', e => {
    const s = e.target.closest && e.target.closest('[data-j]');
    if (s && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(s); }
  });

  // ---- Controls ------------------------------------------------------------
  const tabOf = () => ({ '#robot': 'robot', '#pack': 'pack' })[location.hash] || 'chute';
  S.tab = tabOf();
  document.querySelectorAll('[role=tab]').forEach(b => { b.onclick = () => { S.tab = b.id.slice(2); history.replaceState(null, '', '#' + S.tab); show(); }; });
  addEventListener('hashchange', () => { S.tab = tabOf(); show(); });
  document.querySelectorAll('.seg button').forEach(b => { b.onclick = () => { S.mode = b.dataset.m; show(); }; });
  $('skip').onchange = e => { S.skip = e.target.checked; if (S.parsed) run(); };
  $('pick').onclick = () => $('file').click();
  $('file').onchange = e => { const f = e.target.files[0]; if (f) load(f); e.target.value = ''; };

  let depth = 0;
  addEventListener('dragenter', e => { if ([...e.dataTransfer.types].includes('Files')) { depth++; $('dropover').hidden = false; } });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('dropover').hidden = true; } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); depth = 0; $('dropover').hidden = true; const f = e.dataTransfer.files[0]; if (f) load(f); });

  new ResizeObserver(() => { if (S.A) hist(S.tab); }).observe(document.body);
})();
