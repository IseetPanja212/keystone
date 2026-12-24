// The same answers the Windows app gets from Python, worked out in the browser.
// The screens in try.html are the app's own files from desktop/ui, so the two can't drift apart.
// Mirrors desktop/core.py and desktop/followup.py. tests/engine.test.js compares them on the samples.
import { parseTables, decodeXer, buildProject, fmtDate } from '../js/xer.js';
import { runChecks } from '../js/dcma.js';
import { schedule } from '../js/cpm.js';

const DAY = 86400000, ARROW = '\u2192', MAX_ROWS = 6;
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
const r2 = (x) => Math.round(x * 100) / 100;
const iso = (d) => fmtDate(d) || '';
const toDay = (s) => (s ? Math.floor(Date.parse(s.slice(0, 10)) / DAY) : null);
const nice = (s) => { if (!s) return ''; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`; };
const monthOf = (s) => { if (!s) return 'this'; const [y, m] = s.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const plural = (n, w, many) => (n === 1 ? `${n} ${w}` : `${n} ${many || w + 's'}`);

export function open(bytes, id) {
  const { tables } = parseTables(decodeXer(bytes));
  const projects = tables.PROJECT.filter((p) => p.project_flag !== 'N').map((p) => ({ id: p.proj_id, name: p.proj_short_name }));
  const project = buildProject(tables, id);
  if (!project.dataDate) throw new Error('The project has no data date.');
  return { projects, project };
}

// Swaps the planned dates in an update for those of a real baseline, matched on activity ID.
export function applyBaseline(project, base) {
  const byCode = new Map(base.tasks.map((t) => [t.code, t]));
  let matched = 0;
  for (const t of project.tasks) {
    const b = byCode.get(t.code);
    if (b) {
      matched++;
      t.baselineStart = b.actualStart || b.earlyStart || b.baselineStart;
      t.baselineFinish = b.actualFinish || b.earlyFinish || b.baselineFinish;
      t.baselineDur = b.baselineDur || t.baselineDur;
    } else t.baselineStart = t.baselineFinish = null;
  }
  const now = new Set(project.tasks.map((t) => t.code)), real = (t) => t.type !== 'TT_WBS' && t.type !== 'TT_LOE';
  const finish = base.forecastFinish || base.tasks.map((t) => t.earlyFinish || t.baselineFinish).filter(Boolean).reduce((a, b) => (a && a > b ? a : b), null);
  return { matched, added: project.tasks.filter((t) => !byCode.has(t.code) && real(t)).length,
    dropped: base.tasks.filter((t) => !now.has(t.code) && real(t)).map((t) => t.code).sort(), finish: iso(finish) };
}

const display = (c) => c.status === 'na' ? 'Not enough data' : c.n === 12 ? `${c.value} of 600 days` : c.n === 13 || c.n === 14 ? c.value.toFixed(2) : `${c.value}${c.unit}`;
const span = (t) => { const s = t.actualStart || t.earlyStart || t.baselineStart; return [s, t.actualFinish || t.earlyFinish || t.baselineFinish || s]; };
const later = (d, days) => new Date(+d + days * DAY);

function gantt(check, tasks, dd) {
  const items = [];
  for (const r of check.rows.slice(0, MAX_ROWS)) {
    const ts = r.code.split(ARROW).map((c) => tasks.get(c.trim()));
    if (ts.every(Boolean)) items.push([r, ts]);
  }
  if (!items.length) return null;
  const pts = [+dd];
  for (const [, ts] of items) for (const t of ts) {
    const [s, f] = span(t);
    for (const d of [s, f]) if (d) pts.push(+d);
    if (check.n === 6 && t.totalFloat && f) pts.push(+later(f, t.totalFloat * 7 / 5));
    if (check.n === 5 && t.constraintDate) pts.push(+t.constraintDate);
  }
  let lo = Math.min(...pts), hi = Math.max(...pts);
  const pad = Math.max((hi - lo) * 0.06, 3 * DAY); lo -= pad; hi += pad;
  const x = (d) => r2(((+d - lo) / ((hi - lo) || 1)) * 100);
  const rows = items.map(([r, ts]) => {
    const bars = [], marks = [];
    ts.forEach((t, i) => { const [s, f] = span(t); if (s) bars.push({ x: x(s), w: Math.max(1.2, x(f) - x(s)), bad: check.status === 'fail' && (ts.length === 1 || i === 1) }); });
    if (ts.length === 1) {
      const t = ts[0], [s, f] = span(t), d = r.detail.toLowerCase();
      if (check.n === 1 && d.includes('successor') && f) marks.push({ type: 'openR', x: x(f) });
      else if (check.n === 1 && d.includes('predecessor') && s) marks.push({ type: 'openL', x: x(s) });
      else if (check.n === 5 && t.constraintDate) marks.push({ type: 'pin', x: x(t.constraintDate) });
      else if (check.n === 6 && f) marks.push({ type: 'tail', x: x(f), w: x(later(f, t.totalFloat * 7 / 5)) - x(f) });
    } else {
      const [, pf] = span(ts[0]), [ss] = span(ts[1]);
      if ((check.n === 2 || check.n === 3) && pf && ss) marks.push({ type: check.n === 2 ? 'lead' : 'gap', x: x(Math.min(pf, ss)), w: Math.abs(x(ss) - x(pf)) });
    }
    return { code: ts.length === 1 ? r.code : `${ts[0].code} ${ARROW} ${ts[1].code}`, name: ts.length === 1 ? r.name : ts[1].name, detail: r.detail, bars, marks };
  });
  let ticks = []; const a = new Date(lo);
  for (let m = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)); +m <= hi; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1)))
    if (+m >= lo) ticks.push({ x: x(m), label: MONTHS[m.getUTCMonth()].slice(0, 3) });
  if (ticks.length > 6) { const step = Math.ceil(ticks.length / 6); ticks = ticks.filter((_, i) => i % step === 0); }
  return { rows, ticks, dd: x(dd) };
}
const KEY = { 1: 'Red ring: the end with nothing tied to it', 2: 'Arrow: the overlap where work starts before its predecessor is done', 3: 'Dashed gap: waiting time with no activity',
  5: 'Pin: the locked date', 6: 'Striped tail: the float', 9: 'Line: the data date' };

function drivingPath(project) {
  const path = schedule(project).drivingPath;
  return path.map((t, i) => {
    const link = path[i + 1] && t.succs.find((l) => l.succ === path[i + 1]), [s, f] = span(t);
    return { code: t.code, name: t.name, wbs: t.wbs, start: iso(s), finish: iso(f), days: t.remaining, float: t.totalFloat, started: t.started,
      milestone: t.type === 'TT_Mile' || t.type === 'TT_FinMile', constraint: !!t.constraint && t.constraint !== 'CS_ALAP',
      link: link ? link.type + (link.lag ? ` ${link.lag > 0 ? '+' : ''}${link.lag} days` : '') : '' };
  });
}

export function analyze(file, id, base) {
  const { projects, project } = open(file.bytes, id);
  const info = base ? { ...applyBaseline(project, open(base.bytes).project), file: base.name } : null;
  const r = runChecks(project), tasks = new Map(project.tasks.map((t) => [t.code, t])), s = r.stats;
  return {
    file: file.name, path: file.key, project: project.name, projects, project_id: project.id, codes: project.tasks.map((t) => t.code).sort(),
    driving: drivingPath(project), baseline: info, uses_baseline: [8, 11, 14], passed: r.passed, scored: r.scored,
    stats: { activities: s.activities, incomplete: s.incomplete, relationships: s.relationships, data_date: s.dataDate, forecast_finish: s.forecastFinish, must_finish_by: s.mustFinishBy },
    checks: r.checks.map((c) => ({ n: c.n, name: c.name, status: c.status, display: display(c), value: c.value, unit: c.unit, limit: c.limit, count: c.count, total: c.total,
      what: c.what, why: c.why, fix: c.fix, note: c.note || '', rows: c.rows, gantt: gantt(c, tasks, project.dataDate), key: KEY[c.n] || '' })),
    tasks: project.tasks,
  };
}

// ---------- this update against the last one
export function compare(now, old) {
  const flagged = (a) => new Map(a.checks.filter((c) => c.status === 'fail').map((c) => [c.n, new Map(c.rows.map((r) => [r.code, r]))]));
  const pn = flagged(now), po = flagged(old), none = new Map(); let fixedN = 0, newN = 0;
  const checks = now.checks.filter((c) => c.n < 12).map((c) => {
    const oc = old.checks.find((x) => x.n === c.n), was = po.get(c.n) || none, cur = pn.get(c.n) || none;
    const fixed = c.n === 4 ? [] : [...was].filter(([k]) => !cur.has(k)).map(([k, r]) => ({ code: k, name: r.name }));
    const added = c.n === 4 ? [] : [...cur].filter(([k]) => !was.has(k)).map(([k, r]) => ({ code: k, name: r.name, detail: r.detail }));
    fixedN += fixed.length; newN += added.length;
    return { n: c.n, name: c.name, was: oc ? oc.display : '', now: c.display, was_status: oc ? oc.status : '', now_status: c.status, fixed, new: added };
  });
  const so = old.stats, sn = now.stats, fo = toDay(so.forecast_finish), fn = toDay(sn.forecast_finish), must = toDay(sn.must_finish_by);
  const told = new Map(old.tasks.map((t) => [t.code, t])), tnow = new Set(now.codes), wasPath = old.driving.map((t) => t.code), nowPath = now.driving.map((t) => t.code);
  const finished = new Set(now.tasks.filter((t) => t.actualFinish).map((t) => t.code)), slips = [];
  for (const t of now.tasks) {
    const o = told.get(t.code);
    if (!o || t.actualFinish || !o.earlyFinish || !t.earlyFinish) continue;
    const days = Math.floor((t.earlyFinish - o.earlyFinish) / DAY);
    if (days >= 3) slips.push({ code: t.code, name: t.name, days, now: iso(t.earlyFinish) });
  }
  const side = (a) => ({ file: a.file, data_date: a.stats.data_date, passed: a.passed, finish: a.stats.forecast_finish }), pair = (t) => ({ code: t.code, name: t.name });
  return { old: side(old), new: side(now), scored: now.scored, moved: fo !== null && fn !== null ? fn - fo : null, margin: must !== null && fn !== null ? must - fn : null, must: sn.must_finish_by,
    fixed: fixedN, added: newN, checks, done: now.tasks.filter((t) => t.actualFinish && told.has(t.code) && !told.get(t.code).actualFinish).length,
    slips: slips.sort((a, b) => b.days - a.days).slice(0, 6), path_joined: now.driving.filter((t) => !wasPath.includes(t.code)).map(pair),
    path_left: old.driving.filter((t) => !nowPath.includes(t.code) && !finished.has(t.code)).map(pair),
    activities_added: now.codes.filter((c) => !told.has(c)), activities_removed: old.codes.filter((c) => !tnow.has(c)) };
}

// P6 won't let two projects share a project ID, so each monthly copy has a new one. Activity IDs carry over.
export function sameProject(a, b) {
  const A = new Set(a), B = new Set(b);
  return !!A.size && !!B.size && [...A].filter((x) => B.has(x)).length / Math.min(A.size, B.size) >= 0.5;
}

export function trend(rows, checks) {
  const lines = [];
  for (const c of checks) {
    const at = rows.map((a) => a.checks.find((x) => x.n === c.n)), v = at.map((x) => (x ? x.count : null)), st = at.map((x) => (x ? x.status : null)), last = v[v.length - 1];
    if (st.every((s) => s === 'na' || s === null)) continue;
    const direction = v.length > 1 && v[0] !== null && last !== null && ![4, 12, 13, 14].includes(c.n) ? (last < v[0] ? 'better' : last > v[0] ? 'worse' : 'same') : '';
    lines.push({ n: c.n, name: c.name, values: v, status: st, direction });
  }
  return { updates: rows.map((a) => ({ data_date: a.stats.data_date, file: a.file, finish: a.stats.forecast_finish, must: a.stats.must_finish_by, passed: a.passed, scored: a.scored })), checks: lines };
}

// ---------- fix lists for each part of the project
export function fixLists(a) {
  const areas = new Map();
  for (const c of a.checks) if (c.status === 'fail' && ![4, 12, 13, 14].includes(c.n)) for (const r of c.rows) {
    const k = r.wbs || 'No WBS'; if (!areas.has(k)) areas.set(k, []);
    areas.get(k).push({ code: r.code, name: r.name, check: c.name, n: c.n, detail: r.detail, fix: c.fix });
  }
  return [...areas].map(([area, items]) => ({ area, items })).sort((x, y) => y.items.length - x.items.length);
}
export function fixText(project, area, dd) {
  const lines = [`${project}: schedule fixes for ${area.area}`, `From the update with data date ${nice(dd)}.`, ''], groups = new Map();
  for (const it of area.items) groups.set(it.check, [...(groups.get(it.check) || []), it]);
  for (const [check, items] of groups) lines.push(`${check}. ${items[0].fix}`, ...items.map((i) => `  - ${i.code} ${i.name}: ${i.detail}`), '');
  return lines.join('\n').trimEnd() + '\n';
}

// ---------- the written review for the monthly report
export function review(a, cmp) {
  const s = a.stats, fails = a.checks.filter((c) => c.status === 'fail'), fin = toDay(s.forecast_finish), must = toDay(s.must_finish_by), b = a.baseline;
  const p1 = [`The ${monthOf(s.data_date)} update of ${a.project} (data date ${nice(s.data_date)}, ${s.activities} activities) passes ${a.passed} of ${a.scored} DCMA checks.`];
  if (fin !== null && must !== null) { const gap = must - fin; p1.push(`It forecasts finishing on ${nice(s.forecast_finish)}, ${plural(Math.abs(gap), 'day')} ${gap >= 0 ? 'inside' : 'after'} the ${nice(s.must_finish_by)} deadline.`); }
  else if (fin !== null) p1.push(`It forecasts finishing on ${nice(s.forecast_finish)}.`);
  if (b && fin !== null && toDay(b.finish) !== null) { const gap = fin - toDay(b.finish); p1.push('That is ' + (!gap ? 'the same day as the baseline.' : `${plural(Math.abs(gap), 'day')} ${gap > 0 ? 'later' : 'earlier'} than the baseline finish of ${nice(b.finish)}.`)); }
  if (cmp) p1.push(`Since the ${monthOf(cmp.old.data_date)} update, the forecast finish has ${!cmp.moved ? 'not moved' : `moved ${plural(Math.abs(cmp.moved), 'day')} ${cmp.moved > 0 ? 'later' : 'earlier'}`}, ` +
    `${plural(cmp.done, 'activity', 'activities')} finished, ${cmp.fixed} flagged ${cmp.fixed === 1 ? 'item was' : 'items were'} fixed and ${cmp.added} new ${cmp.added === 1 ? 'one appeared' : 'ones appeared'}.`);
  const paras = [p1.join(' ')];
  if (fails.length) {
    const bad = (c) => { const r = c.total ? (c.count || 0) / c.total : 0; return c.n === 2 || c.n === 9 ? 1 : c.n === 4 ? 0.9 - r : r; };
    const parts = [...fails].sort((x, y) => bad(y) - bad(x)).slice(0, 4).map((c) => `${c.name.split(' (')[0].toLowerCase()} (${c.display} against a target of ${c.limit})`), end = parts.pop();
    paras.push(`The main problems are ${parts.join(', ')}${parts.length ? ' and ' : ''}${end}.`);
    const top = fixLists(a)[0];
    if (top) paras.push(`Most of the fixes sit in ${top.area} (${plural(top.items.length, 'item')}). Each area has its own fix list, and fixing the open ends and hard constraints first will make the float and critical path results more reliable.`);
  } else paras.push("No check fails, so the logic, constraints and dates can be relied on for this update's forecast.");
  const drive = a.driving.filter((t) => !t.milestone);
  if (drive.length) paras.push(`The finish is driven by a chain of ${plural(drive.length, 'activity', 'activities')}, starting with ${drive.slice(0, 3).map((t) => t.name).join(', then ')}${drive.length > 3 ? ', and so on.' : '.'}`);
  if (!b) paras.push("Baseline figures use the planned dates in the update, because P6 exports don't include baselines.");
  return paras.join('\n\n');
}

// ---------- the Excel files
const LABEL = { pass: 'Pass', fail: 'Fail', info: 'Info', na: 'N/A' };
export function reportSheets(a) {
  const s = a.stats;
  return [
    { name: 'Summary', rows: [['#', 'Check', 'Result', 'Value', 'Target', 'Count', 'Out of', 'Notes'], ...a.checks.map((c) => [c.n, c.name, LABEL[c.status], c.display, c.limit, c.count, c.total, c.note])], widths: [5, 34, 9, 16, 26, 8, 8, 60], filter: false },
    { name: 'Findings', rows: [['Check', 'ID', 'Activity', 'WBS', 'Finding', 'How to fix'], ...a.checks.filter((c) => c.status !== 'pass').flatMap((c) => c.rows.map((r) => [`${c.n}. ${c.name}`, r.code, r.name, r.wbs, r.detail, c.fix]))], widths: [30, 18, 38, 22, 40, 60] },
    { name: 'Project', rows: [['Item', 'Value'], ['Project', a.project], ['File', a.file], ['Data date', s.data_date], ['Forecast finish', s.forecast_finish], ['Must finish by', s.must_finish_by || 'Not set'], ['Activities', s.activities],
      ['Incomplete activities', s.incomplete], ['Checks passed', `${a.passed} of ${a.scored}`], ['Generated', new Date().toISOString().slice(0, 16).replace('T', ' ')]], widths: [22, 50], filter: false }];
}
export function fixSheets(a) {
  const areas = fixLists(a), used = new Set(['By area']);
  return [{ name: 'By area', rows: [['Area', 'Activities to fix'], ...areas.map((x) => [x.area, x.items.length])], widths: [40, 18], filter: false }, ...areas.map((x) => {
    let name = x.area.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Area';
    while (used.has(name)) name = `${name.slice(0, 28)} ${used.size}`;
    used.add(name);
    return { name, rows: [['Activity', 'Name', 'Check', "What's wrong", 'How to fix it'], ...x.items.map((i) => [i.code, i.name, i.check, i.detail, i.fix])], widths: [18, 36, 22, 36, 60], filter: false };
  })];
}
