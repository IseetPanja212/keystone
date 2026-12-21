import { HARD, CONSTRAINTS, TASK_TYPES, fmtDate } from './xer.js';
import { criticalPathTest, workdaysBetween } from './cpm.js';

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const day = d => (d ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : null);
const f1 = n => (Math.round(n * 10) / 10).toFixed(1);
const row = (t, detail) => ({ code: t.code, name: t.name, wbs: t.wbs, detail });
const linkRow = (l, detail) => ({
  code: `${l.pred?.code ?? '(other project)'} \u2192 ${l.succ?.code ?? '(other project)'}`,
  name: `${l.pred?.name ?? ''} \u2192 ${l.succ?.name ?? ''}`,
  wbs: l.succ?.wbs || l.pred?.wbs || '',
  detail
});

const counted = t => t.type !== 'TT_WBS' && t.type !== 'TT_LOE';
const isMilestone = t => t.type === 'TT_Mile' || t.type === 'TT_FinMile';

export function runChecks(project) {
  const dd = project.dataDate;
  const incomplete = project.tasks.filter(t => counted(t) && !t.complete);
  const links = project.links.filter(l => l.succ && !l.succ.complete && counted(l.succ) && (!l.pred || counted(l.pred)));
  const checks = [];
  const add = c => checks.push({ rows: [], ...c });

  // 1. Logic
  const noPred = incomplete.filter(t => !t.preds.length);
  const noSucc = incomplete.filter(t => !t.succs.length);
  const byStart = (a, b) => (a.earlyStart || 0) - (b.earlyStart || 0);
  const openStart = noPred.filter(t => t.type === 'TT_Mile').sort(byStart)[0];
  const openFinish = noSucc.filter(t => t.type === 'TT_FinMile').sort((a, b) => -byStart(a, b))[0];
  const missing = new Map();
  for (const t of noPred) if (t !== openStart) missing.set(t, ['No predecessor']);
  for (const t of noSucc) if (t !== openFinish) missing.set(t, [...(missing.get(t) || []), 'No successor']);
  add({
    n: 1, name: 'Logic', count: missing.size, total: incomplete.length, value: pct(missing.size, incomplete.length), unit: '%', limit: '5% or less',
    status: pct(missing.size, incomplete.length) <= 5 ? 'pass' : 'fail',
    what: 'Incomplete activities missing a predecessor or a successor.',
    why: "An activity with an open end can slip without moving anything else, so the schedule hides the delay. Float and the critical path stop meaning anything.",
    fix: 'Tie each listed activity to the work it really depends on and the work that depends on it. The project start and finish milestones are allowed one open end each and are left out of the count.',
    rows: [...missing].map(([t, why]) => row(t, why.join(', ')))
  });

  // 2. Leads
  const leads = links.filter(l => l.lag < 0);
  add({
    n: 2, name: 'Leads (negative lag)', count: leads.length, total: links.length, value: leads.length, unit: '', limit: '0',
    status: leads.length === 0 ? 'pass' : 'fail',
    what: 'Relationships with a negative lag.',
    why: 'A lead lets a successor start before its predecessor finishes, which can schedule work earlier than is possible and hides the real overlap.',
    fix: 'Split the predecessor into two activities so the overlap is shown with normal logic, or use a start-to-start link with a positive lag.',
    rows: leads.map(l => linkRow(l, `${l.type} lag ${f1(l.lag)} days`))
  });

  // 3. Lags
  const lags = links.filter(l => l.lag > 0);
  add({
    n: 3, name: 'Lags', count: lags.length, total: links.length, value: pct(lags.length, links.length), unit: '%', limit: '5% or less',
    status: pct(lags.length, links.length) <= 5 ? 'pass' : 'fail',
    what: 'Relationships with a positive lag.',
    why: "Lags are waiting time nobody can see or manage, such as curing or approvals. They're easy to forget when the schedule changes.",
    fix: 'Replace long or important lags with a real activity, for example "Concrete curing, 7 days", so the wait is visible and can be tracked.',
    rows: lags.map(l => linkRow(l, `${l.type} +${f1(l.lag)} days`))
  });

  // 4. Relationship types
  const nonFs = links.filter(l => l.type !== 'FS');
  const fsPct = links.length ? pct(links.length - nonFs.length, links.length) : 100;
  add({
    n: 4, name: 'Relationship types', count: links.length - nonFs.length, total: links.length, value: fsPct, unit: '% FS', limit: '90% or more finish-to-start',
    status: fsPct >= 90 ? 'pass' : 'fail',
    what: 'Share of relationships that are finish-to-start.',
    why: 'Finish-to-start logic is the easiest to follow and to status. Start-to-finish links are rarely right and usually a sign of a workaround.',
    fix: 'Check each non finish-to-start link. Keep the ones that reflect real overlapping work and change the rest. Remove start-to-finish links unless you can explain them.',
    rows: nonFs.map(l => linkRow(l, l.type === 'SF' ? 'SF (rarely valid)' : l.type))
  });

  // 5. Hard constraints
  const hard = incomplete.filter(t => HARD.has(t.constraint) || HARD.has(t.constraint2));
  const cText = t => [[t.constraint, t.constraintDate], [t.constraint2, t.constraint2Date]]
    .filter(c => HARD.has(c[0])).map(c => `${CONSTRAINTS[c[0]]} ${fmtDate(c[1])}`).join('; ');
  add({
    n: 5, name: 'Hard constraints', count: hard.length, total: incomplete.length, value: pct(hard.length, incomplete.length), unit: '%', limit: '5% or less',
    status: pct(hard.length, incomplete.length) <= 5 ? 'pass' : 'fail',
    what: 'Incomplete activities with a constraint that fixes their dates (Start on, Finish on, on or before, or Mandatory).',
    why: 'Hard constraints override logic. They stop delays from flowing through the schedule and are the most common cause of negative float.',
    fix: 'Replace each one with logic. If a date really is fixed by the contract, use a milestone with a soft "on or after" constraint or a project deadline instead.',
    rows: hard.map(t => row(t, cText(t)))
  });

  // 6. High float
  const withFloat = incomplete.filter(t => t.totalFloat !== null);
  const highFloat = withFloat.filter(t => t.totalFloat > 44);
  add({
    n: 6, name: 'High float', count: highFloat.length, total: incomplete.length, value: pct(highFloat.length, incomplete.length), unit: '%', limit: '5% or less',
    status: pct(highFloat.length, incomplete.length) <= 5 ? 'pass' : 'fail',
    what: 'Incomplete activities with more than 44 working days of total float.',
    why: 'Very high float usually means a missing successor. The activity looks like it can slip for months when it really can\'t.',
    fix: 'Look at what each activity feeds. Usually a successor link is missing or tied to the wrong activity.',
    rows: highFloat.sort((a, b) => b.totalFloat - a.totalFloat).map(t => row(t, `${f1(t.totalFloat)} days float`))
  });

  // 7. Negative float
  const negFloat = withFloat.filter(t => t.totalFloat < 0);
  add({
    n: 7, name: 'Negative float', count: negFloat.length, total: incomplete.length, value: negFloat.length, unit: '', limit: '0',
    status: negFloat.length === 0 ? 'pass' : 'fail',
    what: 'Incomplete activities with less than zero total float.',
    why: 'Negative float means the schedule cannot meet a date it has been told to meet. The project is forecast late against a constraint or deadline.',
    fix: 'Find the constraint or deadline causing it (check 5 lists hard constraints). Then either recover time on the path with a documented plan, or show the real forecast date.',
    rows: negFloat.sort((a, b) => a.totalFloat - b.totalFloat).map(t => row(t, `${f1(t.totalFloat)} days float`))
  });

  // 8. High duration
  const withDur = incomplete.filter(t => !isMilestone(t));
  const longOnes = withDur.filter(t => (t.baselineDur || t.remaining) > 44);
  add({
    n: 8, name: 'High duration', count: longOnes.length, total: withDur.length, value: pct(longOnes.length, withDur.length), unit: '%', limit: '5% or less',
    status: pct(longOnes.length, withDur.length) <= 5 ? 'pass' : 'fail',
    what: 'Incomplete activities with a baseline duration over 44 working days.',
    why: 'Long activities are hard to status honestly and hide what is really happening inside them.',
    fix: 'Break each one into shorter activities with their own logic, ideally a month or less each.',
    rows: longOnes.sort((a, b) => (b.baselineDur || b.remaining) - (a.baselineDur || a.remaining)).map(t => row(t, `${f1(t.baselineDur || t.remaining)} days`))
  });

  // 9. Invalid dates
  const ddDay = day(dd);
  const invalid = [];
  for (const t of project.tasks.filter(counted)) {
    if (t.actualStart && day(t.actualStart) > ddDay) invalid.push(row(t, `Actual start ${fmtDate(t.actualStart)} is after the data date`));
    else if (t.actualFinish && day(t.actualFinish) > ddDay) invalid.push(row(t, `Actual finish ${fmtDate(t.actualFinish)} is after the data date`));
    else if (!t.complete && !t.started && t.earlyStart && day(t.earlyStart) < ddDay) invalid.push(row(t, `Forecast start ${fmtDate(t.earlyStart)} is before the data date`));
    else if (!t.complete && t.earlyFinish && day(t.earlyFinish) < ddDay) invalid.push(row(t, `Forecast finish ${fmtDate(t.earlyFinish)} is before the data date`));
  }
  add({
    n: 9, name: 'Invalid dates', count: invalid.length, total: project.tasks.filter(counted).length, value: invalid.length, unit: '', limit: '0',
    status: invalid.length === 0 ? 'pass' : 'fail',
    what: 'Actual dates in the future, or forecast dates in the past, compared with the data date.',
    why: "Work can't have actually happened after the data date, and work that hasn't happened can't be forecast before it. Either way the update is wrong.",
    fix: 'Correct the actual dates, or reschedule (F9 in P6) so forecast dates move past the data date.',
    rows: invalid
  });

  // 10. Resources
  const needRes = withDur.filter(t => t.remaining > 0);
  const noRes = needRes.filter(t => !t.hasResource);
  const anyRes = project.tasks.some(t => t.hasResource);
  add({
    n: 10, name: 'Resources', count: noRes.length, total: needRes.length, value: pct(noRes.length, needRes.length), unit: '%', limit: 'Reported only',
    status: 'info',
    what: 'Incomplete activities with remaining duration and no resource or cost assigned.',
    why: 'If the schedule is used for cost or earned value, unloaded activities leave gaps in the budget and the resource curve.',
    fix: anyRes ? 'Assign the resources or costs to each listed activity, or confirm they are meant to have none.' : 'This schedule has no resource assignments at all. That is fine if it is not resource or cost loaded.',
    rows: anyRes ? noRes.map(t => row(t, `${f1(t.remaining)} days remaining, no resource`)) : []
  });

  // 11. Missed tasks
  const due = project.tasks.filter(t => counted(t) && t.baselineFinish && day(t.baselineFinish) <= ddDay);
  const missed = due.filter(t => !t.complete || (t.actualFinish && day(t.actualFinish) > day(t.baselineFinish)));
  add({
    n: 11, name: 'Missed tasks', count: missed.length, total: due.length, value: pct(missed.length, due.length), unit: '%', limit: '5% or less',
    status: !due.length ? 'na' : pct(missed.length, due.length) <= 5 ? 'pass' : 'fail',
    what: 'Activities that should have finished by the data date, per the baseline, but finished late or not at all.',
    why: 'This shows how well the team is keeping to the plan. A high number means the baseline is no longer realistic or the work is behind.',
    fix: 'Review the late activities for a common cause, such as one subcontractor or one approval step, and decide whether to recover or re-baseline.',
    rows: missed.map(t => row(t, t.complete ? `Finished ${fmtDate(t.actualFinish)}, baseline ${fmtDate(t.baselineFinish)}` : `Not finished, baseline ${fmtDate(t.baselineFinish)}`)),
    note: due.length ? '' : 'No activities were due by the data date, or the file has no planned (baseline) dates.'
  });

  // 12. Critical path test
  const cp = criticalPathTest(project);
  add({
    n: 12, name: 'Critical path test', count: cp.ran ? (cp.passed ? 0 : 1) : 0, total: 1, value: cp.ran ? cp.moved : 0, unit: ' days moved', limit: 'Finish moves by the full delay',
    status: !cp.ran ? 'na' : cp.passed ? 'pass' : 'fail',
    what: `Adds a ${cp.delay || 600}-day delay to a critical activity and checks that the project finish moves by the same amount.`,
    why: 'If the finish does not move, something is breaking the critical path, usually a hard constraint, an open end or a lag tied to the wrong activity.',
    fix: 'Trace the path forward from the tested activity and look for where the delay stops: a hard constraint, a missing successor or a link to the wrong activity.',
    rows: cp.ran ? [row(cp.task, `Delayed ${cp.delay} days, finish moved ${f1(cp.moved)} days`)] : [],
    note: !cp.ran ? cp.reason : [
      cp.continuous ? '' : `The path driving the finish starts at ${cp.first.code} (${cp.first.name}), not at the data date, so something other than logic is holding it.`,
      cp.inLoop.length ? `${cp.inLoop.length} activities are in a logic loop and were left out.` : ''
    ].filter(Boolean).join(' ')
  });

  // 13. CPLI
  const forecast = project.forecastFinish || incomplete.reduce((m, t) => (t.earlyFinish && t.earlyFinish > m ? t.earlyFinish : m), dd);
  const cpl = workdaysBetween(dd, forecast);
  const floats = incomplete.map(t => t.totalFloat).filter(v => v !== null);
  const ptf = project.mustFinishBy ? workdaysBetween(forecast, project.mustFinishBy) : (floats.length ? Math.min(...floats) : 0);
  const cpli = cpl > 0 ? Math.round(((cpl + ptf) / cpl) * 100) / 100 : null;
  add({
    n: 13, name: 'Critical path length index (CPLI)', count: 0, total: 0, value: cpli ?? 0, unit: '', limit: '0.95 or more',
    status: cpli === null ? 'na' : cpli >= 0.95 ? 'pass' : 'fail',
    what: 'How realistic it is to finish on time: (remaining critical path length + project float) / remaining critical path length.',
    why: 'Below 1.0 the critical path has negative float, so the team must work faster than planned to finish on time.',
    fix: 'Look at the activities on the critical path and plan specific recovery, or agree a new finish date.',
    rows: [],
    note: cpli === null ? 'The project is already at or past its forecast finish.'
      : `Remaining critical path ${f1(cpl)} working days, project float ${f1(ptf)} days${project.mustFinishBy ? ` against the must-finish-by date ${fmtDate(project.mustFinishBy)}` : ''}.`
  });

  // 14. BEI
  const doneByDd = project.tasks.filter(t => counted(t) && t.complete && t.actualFinish && day(t.actualFinish) <= ddDay);
  const bei = due.length ? Math.round((doneByDd.length / due.length) * 100) / 100 : null;
  add({
    n: 14, name: 'Baseline execution index (BEI)', count: doneByDd.length, total: due.length, value: bei ?? 0, unit: '', limit: '0.95 or more',
    status: bei === null ? 'na' : bei >= 0.95 ? 'pass' : 'fail',
    what: 'Activities finished so far divided by activities the baseline said would be finished by now.',
    why: 'Below 1.0 the team is finishing less work than planned. It tracks throughput, not just the critical path.',
    fix: 'Compare with check 11 to see which planned activities are behind, and look for a common cause.',
    rows: [],
    note: bei === null ? 'No activities were due by the data date, or the file has no planned (baseline) dates.' : `${doneByDd.length} finished out of ${due.length} due.`
  });

  const scored = checks.filter(c => c.status === 'pass' || c.status === 'fail');
  return {
    checks,
    passed: scored.filter(c => c.status === 'pass').length,
    scored: scored.length,
    stats: {
      activities: project.tasks.filter(counted).length,
      incomplete: incomplete.length,
      relationships: links.length,
      dataDate: fmtDate(dd),
      forecastFinish: fmtDate(forecast),
      mustFinishBy: fmtDate(project.mustFinishBy)
    }
  };
}

export { TASK_TYPES };
