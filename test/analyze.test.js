// Run: node --test test/analyze.test.js            (sample log path: LOG=/path/to/Debug.txt, default ../2026-12-01_Debug.txt)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseLog, decode } = require('../js/parser.js');
const { analyze, summary } = require('../js/analyze.js');

const near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const sumParts = r => r.parts.reduce((a, b) => a + b, 0);

const SAMPLE = [
  '﻿2026-12-01 10:31:01.861 : 自动集包:格口13,12 选中车去格口取货 车号46',
  '2026-12-01 10:31:31.531 : 自动集包:格口13,12 选中的车到达格口 车号46',
  '2026-12-01 10:31:33.546 : 自动集包:格口13,12去打包台,车号46',
  '2026-12-01 10:31:40.000 : 机器人[46]：收到Locking任务，当前工作状态Initialized',
  '2026-12-01 10:32:10.315 : 自动集包:车到达打包台 28,30 车号46',
  '2026-12-01 10:32:12.324 : 自动集包:格口28,30 等待打包完成 车号46',
  '2026-12-01 10:32:36.452 : 自动集包:去下一个格口架 车号46',
  '2026-12-01 10:32:56.747 : 自动集包:格口13,12车释放,车号46',
  '2026-12-01 10:33:00.000 : 自动集包:格口7,7 选中车去格口取货 车号46',
  'garbage line'
].join('\r\n');

test('parses BOM, CRLF and counts unknown lines', () => {
  const p = parseLog(SAMPLE);
  assert.equal(p.events.length, 9);
  assert.equal(p.unknown, 1);
  assert.equal(p.samples[0].text, 'garbage line');
  assert.deepEqual(p.events.map(e => e.k),
    ['dispatch', 'arrive', 'leave', 'lock', 'packArrive', 'swap', 'next', 'release', 'dispatch']);
  assert.deepEqual([p.events[0].x, p.events[0].y, p.events[0].robot], [13, 12, 46]);
});

test('one robot: exchange, loop and visit stages add up', () => {
  const a = analyze(parseLog(SAMPLE).events);
  assert.equal(a.exchanges.length, 1);
  const ex = a.exchanges[0];
  near(ex.total, 114.886, 0.001);
  near(sumParts(ex), ex.total, 1e-9);
  assert.equal(a.loops.length, 1);
  near(a.loops[0].total, 118.139, 0.001);
  near(sumParts(a.loops[0]), a.loops[0].total, 1e-9);
  assert.equal(a.visits.length, 1);
  near(a.visits[0].parts[0], 36.769, 0.001);
});

test('summary: median of even count and empty input', () => {
  assert.equal(summary([1, 2, 3, 4]).median, 2.5);
  assert.equal(summary([]).n, 0);
});

const LOG = process.env.LOG || path.join(__dirname, '..', '..', '2026-12-01_Debug.txt');
test('real log 2026-12-01 matches the hand-checked figures', { skip: !fs.existsSync(LOG) && 'sample log not found' }, () => {
  const p = parseLog(decode(fs.readFileSync(LOG)));
  assert.equal(p.unknown, 0);
  const a = analyze(p.events);
  assert.equal(a.exchanges.length, 4078);
  assert.equal(a.loops.length, 4075);
  assert.equal(a.visits.length, 4088);
  assert.equal(a.meta.unmatched, 0);
  assert.deepEqual([a.meta.robots, a.meta.chutes, a.meta.points], [58, 576, 12]);

  const ch = summary(a.exchanges.map(r => r.total));
  near(ch.mean, 134.8); near(ch.median, 84.6);
  const stages = [0, 1, 2, 3].map(i => summary(a.exchanges.map(r => r.parts[i])).mean);
  [43.5, 2.1, 54.5, 34.6].forEach((v, i) => near(stages[i], v));
  for (const r of a.exchanges) near(sumParts(r), r.total, 1e-6);

  // Sanity check agreed with the user: chute 13,12 at 10:31
  const c = a.exchanges.find(r => r.x === 13 && r.y === 12);
  near(c.total, 248.6, 0.01);
  [29.7, 2.0, 189.9, 27.0].forEach((v, i) => near(c.parts[i], v));
  assert.deepEqual([c.robotA, c.robotB], [46, 8]);

  near(summary(a.loops.map(r => r.total)).mean, 212.9);
  near(summary(a.visits.map(r => r.total)).mean, 121.8);
});

test('skip warm-up drops early records', { skip: !fs.existsSync(LOG) && 'sample log not found' }, () => {
  const p = parseLog(decode(fs.readFileSync(LOG)));
  const a = analyze(p.events, { skipMinutes: 15 });
  assert.ok(a.exchanges.length < 4078 && a.exchanges.length > 3500);
  assert.ok(a.exchanges.every(r => r.start >= a.meta.from));
});
