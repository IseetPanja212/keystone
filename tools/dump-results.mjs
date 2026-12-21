// Prints the web version's check results for an .xer file as JSON (used by the Python parity test).
// Usage: node tools/dump-results.mjs file.xer [mutation-json]
import { readFileSync } from 'node:fs';
import { loadXer } from '../js/xer.js';
import { runChecks } from '../js/dcma.js';

const { project } = loadXer(readFileSync(process.argv[2]));
const mutate = process.argv[3] ? JSON.parse(process.argv[3]) : [];
for (const m of mutate) {
  const t = project.tasks.find(x => x.code === m.code);
  if (m.constraint) { t.constraint = m.constraint; t.constraintDate = new Date(m.date + 'Z'); }
}
const r = runChecks(project);
console.log(JSON.stringify({
  passed: r.passed, scored: r.scored, stats: r.stats,
  checks: r.checks.map(c => ({ n: c.n, status: c.status, value: c.value, count: c.count, total: c.total, note: c.note || '', rows: c.rows.map(x => [x.code, x.detail]) }))
}));
