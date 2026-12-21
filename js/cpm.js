// A small critical path engine that works in working days (Monday to Friday).
// It does not read holidays from P6 calendars, so its dates can differ from P6
// by a few days. It's used for the critical path test, where only the change
// in finish date matters, not the exact date.

const EPOCH = Date.UTC(2000, 0, 3); // a Monday
const DAY = 86400000;

// Working days from the epoch up to the start of `date`'s day.
function weekdaysBefore(date) {
  const days = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - EPOCH) / DAY);
  const weeks = Math.floor(days / 7), rest = days - weeks * 7;
  return weeks * 5 + Math.min(rest, 5);
}
const isWeekday = d => { const w = d.getUTCDay(); return w !== 0 && w !== 6; };

// A start date maps to the beginning of its working day; a finish date to the end of it.
export const startIdx = d => weekdaysBefore(d) + (isWeekday(d) && d.getUTCHours() >= 13 ? 0.5 : 0);
export const finishIdx = d => weekdaysBefore(d) + (isWeekday(d) ? (d.getUTCHours() > 0 && d.getUTCHours() < 13 ? 0.5 : 1) : 0);

export function idxToDate(idx, asFinish = false) {
  let i = Math.ceil(idx - 1e-9);
  if (asFinish) i = Math.max(0, i - 1);
  const weeks = Math.floor(i / 5), rest = i - weeks * 5;
  return new Date(EPOCH + (weeks * 7 + rest) * DAY + (asFinish ? 17 : 8) * 3600000);
}

export const workdaysBetween = (a, b) => finishIdx(b) - finishIdx(a);

// Forward and backward pass over the incomplete part of the network.
// extra: { [taskId]: days to add to remaining duration } for what-if tests.
export function schedule(project, extra = {}) {
  const dd = startIdx(project.dataDate);
  const live = project.tasks.filter(t => !t.complete && t.type !== 'TT_WBS');
  const isLive = new Set(live.map(t => t.id));
  const dur = t => (t.type === 'TT_Mile' || t.type === 'TT_FinMile' ? 0 : Math.max(0, t.remaining)) + (extra[t.id] || 0);
  const es = new Map(), ef = new Map(), ls = new Map(), lf = new Map(), driver = new Map();

  // Kahn's algorithm, ignoring links to completed or outside activities.
  const indeg = new Map(live.map(t => [t.id, 0]));
  for (const t of live) for (const l of t.preds) if (l.pred && isLive.has(l.pred.id)) indeg.set(t.id, indeg.get(t.id) + 1);
  const queue = live.filter(t => indeg.get(t.id) === 0), order = [];
  while (queue.length) {
    const t = queue.shift(); order.push(t);
    for (const l of t.succs) if (l.succ && isLive.has(l.succ.id)) {
      indeg.set(l.succ.id, indeg.get(l.succ.id) - 1);
      if (indeg.get(l.succ.id) === 0) queue.push(l.succ);
    }
  }
  const inLoop = live.filter(t => !order.includes(t));

  const constraintsOf = t => [[t.constraint, t.constraintDate], [t.constraint2, t.constraint2Date]].filter(c => c[0] && c[1]);

  for (const t of order) {
    const d = dur(t);
    let start = dd, drivenBy = null;
    if (t.started) {
      // In progress: the rest of the work starts at the data date.
      es.set(t.id, t.actualStart ? startIdx(t.actualStart) : dd);
      ef.set(t.id, dd + d);
      continue;
    }
    for (const l of t.preds) {
      const p = l.pred;
      if (!p) continue;
      let pES, pEF;
      if (p.complete) { pES = p.actualStart ? startIdx(p.actualStart) : dd; pEF = p.actualFinish ? finishIdx(p.actualFinish) : dd; }
      else if (isLive.has(p.id) && ef.has(p.id)) { pES = es.get(p.id); pEF = ef.get(p.id); }
      else continue;
      const v = l.type === 'FS' ? pEF + l.lag : l.type === 'SS' ? pES + l.lag : l.type === 'FF' ? pEF + l.lag - d : pES + l.lag - d;
      if (v > start + 1e-9) { start = v; drivenBy = p; }
    }
    for (const [type, date] of constraintsOf(t)) {
      const before = start;
      if (type === 'CS_MSOA') start = Math.max(start, startIdx(date));
      if (type === 'CS_MEOA') start = Math.max(start, finishIdx(date) - d);
      // "Start on" / "Finish on" act like on-or-after going forward and on-or-before going back.
      if (type === 'CS_MSO') start = Math.max(start, startIdx(date));
      if (type === 'CS_MEO') start = Math.max(start, finishIdx(date) - d);
      // Mandatory constraints override logic completely.
      if (type === 'CS_MANDSTART') start = Math.max(dd, startIdx(date));
      if (type === 'CS_MANDFIN') start = Math.max(dd, finishIdx(date) - d);
      if (start !== before) drivenBy = null; // the constraint, not logic, sets the date
    }
    if (drivenBy && isLive.has(drivenBy.id)) driver.set(t.id, drivenBy);
    es.set(t.id, start);
    ef.set(t.id, start + d);
  }

  let finish = dd;
  for (const t of order) finish = Math.max(finish, ef.get(t.id));
  const lateFinish = project.mustFinishBy ? finishIdx(project.mustFinishBy) : finish;

  for (const t of [...order].reverse()) {
    const d = dur(t);
    let late = lateFinish;
    for (const l of t.succs) {
      const s = l.succ;
      if (!s || !isLive.has(s.id) || !lf.has(s.id)) continue;
      const sd = dur(s);
      const sLS = lf.get(s.id) - sd, sLF = lf.get(s.id);
      const v = l.type === 'FS' ? sLS - l.lag : l.type === 'SS' ? sLS - l.lag + d : l.type === 'FF' ? sLF - l.lag : sLF - l.lag + d;
      late = Math.min(late, v);
    }
    for (const [type, date] of constraintsOf(t)) {
      if (type === 'CS_MEOB' || type === 'CS_MEO') late = Math.min(late, finishIdx(date));
      if (type === 'CS_MSOB' || type === 'CS_MSO') late = Math.min(late, startIdx(date) + d);
      if (type === 'CS_MANDSTART') late = startIdx(date) + d;
      if (type === 'CS_MANDFIN') late = finishIdx(date);
    }
    lf.set(t.id, late);
    ls.set(t.id, late - d);
  }

  const tf = new Map(order.map(t => [t.id, Math.round((lf.get(t.id) - ef.get(t.id)) * 100) / 100]));
  // The driving path: walk back from the activity that finishes last.
  const last = order.reduce((m, t) => (!m || ef.get(t.id) > ef.get(m.id) ? t : m), null);
  const drivingPath = [];
  for (let t = last; t; t = driver.get(t.id)) drivingPath.unshift(t);
  return { dataIdx: dd, es, ef, ls, lf, tf, finish, order, inLoop, drivingPath };
}

// DCMA check 12: add a big delay to a critical activity and see if the finish moves by the same amount.
export function criticalPathTest(project, delay = 600) {
  const base = schedule(project);
  if (!base.order.length) return { ran: false, reason: 'No incomplete activities to test.' };
  // Test the first not-started activity on the path that drives the finish date.
  const path = base.drivingPath.filter(t => t.type !== 'TT_LOE');
  const pick = path.find(t => !t.started && t.type !== 'TT_Mile' && t.type !== 'TT_FinMile') || path.find(t => !t.started) || path[0];
  const after = schedule(project, { [pick.id]: delay });
  const moved = Math.round((after.finish - base.finish) * 100) / 100;
  // The path should run back to the data date. If it starts later, something other than logic holds it there.
  const first = path[0];
  const continuous = first.started || base.es.get(first.id) <= base.dataIdx + 0.5;
  return { ran: true, task: pick, first, continuous, delay, moved, passed: continuous && Math.abs(moved - delay) < 0.5, inLoop: base.inLoop };
}
