// The browser version of the app must give the same answers as the Windows app.
// tests/fixtures/app-answers.json comes from the Python side: python3 tests/make_answers.py
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../web/engine.js';
const root = new URL('../', import.meta.url), want = JSON.parse(readFileSync(new URL('tests/fixtures/app-answers.json', root)));
const file = (n) => ({ key: n, name: n, bytes: new Uint8Array(readFileSync(new URL('samples/' + n, root))) });
const S = 'riverside-community-center.xer', O = 'riverside-community-center-2026-11.xer', B = 'riverside-community-center-baseline.xer';
const near = (a, b, at = '') => { // the same everything, with dates on a chart allowed a hundredth of a percent for rounding
  if (typeof b === 'number' && typeof a === 'number') return assert.ok(Math.abs(a - b) < 0.025, `${at}: ${a} is not ${b}`);
  if (b === null || typeof b !== 'object') return assert.equal(a ?? '', b ?? '', at);
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), at);
  for (const k of Object.keys(b)) near(a[k], b[k], `${at}.${k}`);
};
const plain = ({ tasks, path, ...d }) => d;
for (const [name, base] of [['plain', null], ['baseline', B]]) test(`matches the Windows app, ${name}`, () => {
  const w = want[name], now = E.analyze(file(S), null, base && file(base)), old = E.analyze(file(O), null, base && file(base)), cmp = E.compare(now, old);
  near(plain(now), w.now); near(cmp, w.compare); near(E.trend([old, now], now.checks), w.trend);
  near(E.fixLists(now), w.fixes); assert.equal(E.review(now, cmp), w.review);
  assert.deepEqual(E.fixLists(now).map((a) => E.fixText(now.project, a, now.stats.data_date)), w.texts);
});
