import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadXer, parseTables, decodeXer, buildProject, parseDate } from '../js/xer.js';
import { runChecks } from '../js/dcma.js';
import { schedule, criticalPathTest, startIdx, finishIdx, idxToDate, workdaysBetween } from '../js/cpm.js';
import { toXLSX } from '../js/xlsx.js';

const sample = readFileSync(new URL('../samples/riverside-community-center.xer', import.meta.url));
const { project } = loadXer(sample);
const result = runChecks(project);
const check = n => result.checks.find(c => c.n === n);
const codes = n => check(n).rows.map(r => r.code).sort();

test('reads the sample project', () => {
  assert.equal(project.name, 'RCC-2026 Riverside Community Center');
  assert.equal(project.tasks.length, 74);
  assert.equal(project.dataDate.toISOString().slice(0, 10), '2026-12-14');
  assert.equal(project.byId.get('1000').code, 'M1000');
  assert.ok(project.links.length > 90);
});

test('finds every planted problem', () => {
  assert.equal(check(1).status, 'fail');
  assert.deepEqual(codes(1), ['A5050', 'A6120', 'A8070', 'A9050']);
  assert.deepEqual(codes(2), ['A7050 \u2192 A7060']);
  assert.equal(check(3).status, 'fail');
  assert.ok(codes(3).includes('A5030 \u2192 A5050'));
  assert.deepEqual(codes(5), ['A6080', 'A7100']);
  assert.match(check(5).rows.find(r => r.code === 'A7100').detail, /Finish on or before/);
  assert.deepEqual(codes(6), ['A5050', 'A6120']);
  assert.deepEqual(codes(9), ['A2020']);
  assert.equal(check(10).status, 'info');
  assert.ok(codes(10).includes('A9050'));
  assert.equal(check(11).status, 'fail');
  assert.ok(codes(11).includes('A3040'));
});

test('passes what should pass', () => {
  assert.equal(check(7).status, 'pass');
  assert.equal(check(8).status, 'pass');
  assert.equal(check(12).status, 'pass');
  assert.equal(check(12).value, 600);
  assert.equal(check(13).status, 'pass');
  assert.equal(result.scored, 13);
});

test('critical path test fails when a mandatory constraint blocks the path', () => {
  const p = loadXer(sample).project;
  const t = p.tasks.find(x => x.code === 'A9010'); // punch list, on the driving path
  t.constraint = 'CS_MANDSTART';
  t.constraintDate = new Date(Date.UTC(2027, 2, 29, 8));
  const cp = criticalPathTest(p);
  assert.equal(cp.passed, false);
  assert.equal(cp.continuous, false);
  assert.equal(cp.first.code, 'A9010');
  assert.match(runChecks(p).checks[11].note, /starts at A9010/);
});

test('handles Windows-1252 text, CRLF and several projects in one file', () => {
  const xer = [
    'ERMHDR\t19.12\t2026-01-01\tProject\tadmin',
    '%T\tPROJECT', '%F\tproj_id\tproj_short_name\tlast_recalc_date\tplan_start_date',
    '%R\t1\tCaf\u00e9 fit-out\t2026-03-02 08:00\t2026-01-05 08:00',
    '%R\t2\tSecond\t2026-03-02 08:00\t2026-01-05 08:00',
    '%T\tTASK', '%F\ttask_id\tproj_id\ttask_code\ttask_name\ttask_type\tstatus_code\tremain_drtn_hr_cnt\ttotal_float_hr_cnt',
    '%R\t10\t1\tA1\tDemo\u2013wall\tTT_Task\tTK_NotStart\t40\t400',
    '%R\t20\t2\tB1\tOther\tTT_Task\tTK_NotStart\t8\t0',
    '%E'
  ].join('\r\n');
  const bytes = new Uint8Array([...xer].map(ch => ({ '\u00e9': 0xe9, '\u2013': 0x96 })[ch] ?? ch.charCodeAt(0)));
  const text = decodeXer(bytes);
  assert.ok(text.includes('Caf\u00e9') && text.includes('Demo\u2013wall'));
  const { tables } = parseTables(text);
  const p1 = buildProject(tables), p2 = buildProject(tables, '2');
  assert.equal(p1.tasks.length, 1);
  assert.equal(p1.tasks[0].totalFloat, 50);
  assert.equal(p2.name, 'Second');
  assert.equal(p2.tasks[0].code, 'B1');
  assert.throws(() => parseTables('hello'));
});

test('working-day math', () => {
  const mon = parseDate('2026-12-14 08:00'), fri = parseDate('2026-12-18 17:00');
  assert.equal(finishIdx(fri) - startIdx(mon), 5);
  assert.equal(workdaysBetween(parseDate('2026-12-11 17:00'), parseDate('2026-12-18 17:00')), 5);
  assert.equal(idxToDate(startIdx(mon)).toISOString().slice(0, 10), '2026-12-14');
  assert.equal(idxToDate(finishIdx(fri), true).toISOString().slice(0, 10), '2026-12-18');
});

test('CPM honors relationship types and lags', () => {
  const mk = (id, dur) => ({ id, code: id, type: 'TT_Task', remaining: dur, preds: [], succs: [], complete: false, started: false, constraint: '', constraint2: '' });
  const a = mk('a', 5), b = mk('b', 3), c = mk('c', 4), d = mk('d', 2);
  const link = (pred, succ, type, lag) => { const l = { pred, succ, type, lag }; pred.succs.push(l); succ.preds.push(l); };
  link(a, b, 'FS', 2); link(a, c, 'SS', 1); link(c, d, 'FF', 0);
  const s = schedule({ tasks: [a, b, c, d], dataDate: parseDate('2026-12-14 08:00'), mustFinishBy: null });
  const dd = s.dataIdx;
  assert.equal(s.es.get('b') - dd, 7);
  assert.equal(s.es.get('c') - dd, 1);
  assert.equal(s.ef.get('d') - dd, 5);
  assert.equal(s.finish - dd, 10);
  assert.equal(s.tf.get('b'), 0);
  assert.equal(s.tf.get('d'), 5);
});

test('Excel report opens as a zip with every sheet', () => {
  const bytes = toXLSX([{ name: 'Summary', rows: [['a'], ['b']] }, { name: 'Findings', rows: [['x'], ['y']] }]);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('xl/worksheets/sheet2.xml'));
  assert.equal(bytes[0], 0x50);
});
