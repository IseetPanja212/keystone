// Reads a Primavera P6 .xer export. XER is tab-separated text:
//   ERMHDR  header line
//   %T      table name
//   %F      field names
//   %R      one row of values
//   %E      end of file

export function decodeXer(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(buf); // what P6 normally writes
  }
}

export function parseTables(text) {
  const tables = {};
  let header = null, current = null, fields = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw) continue;
    const parts = raw.split('\t');
    const tag = parts[0];
    if (tag === 'ERMHDR') header = { version: parts[1] || '', exportDate: parts[2] || '', user: parts[4] || '' };
    else if (tag === '%T') { current = parts[1]; tables[current] = []; fields = null; }
    else if (tag === '%F') fields = parts.slice(1);
    else if (tag === '%R' && current && fields) {
      const row = {};
      for (let i = 0; i < fields.length; i++) row[fields[i]] = parts[i + 1] ?? '';
      tables[current].push(row);
    } else if (tag === '%E') break;
  }
  if (!header && !tables.TASK) throw new Error("This doesn't look like a P6 .xer file.");
  for (const t of ['PROJECT', 'TASK']) if (!tables[t]?.length) throw new Error(`The file has no ${t} table, so there's nothing to check.`);
  return { header, tables };
}

// "2026-03-02 08:00" -> Date (local, no timezone games)
export function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(s || '').trim());
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)));
}

export const fmtDate = d => (d ? d.toISOString().slice(0, 10) : '');

export const TASK_TYPES = {
  TT_Task: 'Task dependent', TT_Rsrc: 'Resource dependent', TT_Mile: 'Start milestone',
  TT_FinMile: 'Finish milestone', TT_LOE: 'Level of effort', TT_WBS: 'WBS summary'
};
export const CONSTRAINTS = {
  CS_ALAP: 'As late as possible', CS_MSO: 'Start on', CS_MSOA: 'Start on or after', CS_MSOB: 'Start on or before',
  CS_MEO: 'Finish on', CS_MEOA: 'Finish on or after', CS_MEOB: 'Finish on or before',
  CS_MANDSTART: 'Mandatory start', CS_MANDFIN: 'Mandatory finish'
};
export const HARD = new Set(['CS_MSO', 'CS_MSOB', 'CS_MEO', 'CS_MEOB', 'CS_MANDSTART', 'CS_MANDFIN']);
export const REL = { PR_FS: 'FS', PR_SS: 'SS', PR_FF: 'FF', PR_SF: 'SF' };

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

// Turn the raw tables into a model for one project in the file.
export function buildProject(tables, projId) {
  const projects = tables.PROJECT.filter(p => p.project_flag !== 'N');
  const proj = projects.find(p => p.proj_id === projId) || projects[0] || tables.PROJECT[0];
  const id = proj.proj_id;

  const calendars = new Map((tables.CALENDAR || []).map(c => [c.clndr_id, { name: c.clndr_name, dayHours: num(c.day_hr_cnt) || 8 }]));
  const wbs = new Map((tables.PROJWBS || []).filter(w => w.proj_id === id).map(w => [w.wbs_id, w.wbs_name || w.wbs_short_name]));
  const withResources = new Set((tables.TASKRSRC || []).filter(r => r.proj_id === id).map(r => r.task_id));

  const tasks = (tables.TASK || []).filter(t => t.proj_id === id).map(t => {
    const dayHours = calendars.get(t.clndr_id)?.dayHours || 8;
    const days = h => Math.round((num(h) / dayHours) * 100) / 100;
    return {
      id: t.task_id,
      code: t.task_code,
      name: t.task_name,
      wbs: wbs.get(t.wbs_id) || '',
      type: t.task_type,
      status: t.status_code,
      complete: t.status_code === 'TK_Complete',
      started: t.status_code === 'TK_Active',
      dayHours,
      totalFloat: t.total_float_hr_cnt === '' ? null : days(t.total_float_hr_cnt),
      remaining: days(t.remain_drtn_hr_cnt),
      baselineDur: days(t.target_drtn_hr_cnt),
      constraint: t.cstr_type || '',
      constraintDate: parseDate(t.cstr_date),
      constraint2: t.cstr_type2 || '',
      constraint2Date: parseDate(t.cstr_date2),
      actualStart: parseDate(t.act_start_date),
      actualFinish: parseDate(t.act_end_date),
      earlyStart: parseDate(t.early_start_date) || parseDate(t.restart_date),
      earlyFinish: parseDate(t.early_end_date) || parseDate(t.reend_date),
      baselineStart: parseDate(t.target_start_date),
      baselineFinish: parseDate(t.target_end_date),
      hasResource: withResources.has(t.task_id),
      critical: t.driving_path_flag === 'Y',
      preds: [],
      succs: []
    };
  });
  const byId = new Map(tasks.map(t => [t.id, t]));

  const links = [];
  for (const r of tables.TASKPRED || []) {
    const succ = byId.get(r.task_id), pred = byId.get(r.pred_task_id);
    if (!succ && !pred) continue;
    const link = { id: r.task_pred_id, pred, succ, external: !succ || !pred, type: REL[r.pred_type] || 'FS', lagHours: num(r.lag_hr_cnt) };
    link.lag = Math.round((link.lagHours / ((succ || pred).dayHours || 8)) * 100) / 100;
    links.push(link);
    if (succ) succ.preds.push(link);
    if (pred) pred.succs.push(link);
  }

  const dataDate = [parseDate(proj.last_recalc_date), parseDate(proj.plan_start_date)].filter(Boolean)
    .reduce((a, b) => (a > b ? a : b), null);

  return {
    id,
    name: proj.proj_short_name,
    dataDate,
    plannedStart: parseDate(proj.plan_start_date),
    mustFinishBy: parseDate(proj.plan_end_date),
    forecastFinish: parseDate(proj.scd_end_date),
    tasks,
    byId,
    links,
    otherProjects: projects.filter(p => p.proj_id !== id).map(p => ({ id: p.proj_id, name: p.proj_short_name }))
  };
}

export function loadXer(bytes, projId) {
  const { header, tables } = parseTables(decodeXer(bytes));
  const projects = tables.PROJECT.filter(p => p.project_flag !== 'N').map(p => ({ id: p.proj_id, name: p.proj_short_name }));
  return { header, projects, project: buildProject(tables, projId) };
}
