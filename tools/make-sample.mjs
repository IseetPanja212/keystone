// Builds samples/riverside-community-center.xer: a made-up construction schedule
// with a few deliberate problems, so the checker has something realistic to find.
// Dates and float come from running the network through js/cpm.js, so they agree
// with each other the way a real P6 export would.
//
// Run: node tools/make-sample.mjs

import { writeFileSync, mkdirSync } from 'node:fs';
import { schedule, idxToDate, startIdx } from '../js/cpm.js';

const WBS = {
  PRE: 'Preconstruction', SITE: 'Sitework', FDN: 'Foundations', STR: 'Structure', ENV: 'Building envelope',
  MEP: 'Mechanical, electrical and plumbing', INT: 'Interiors', COM: 'Commissioning', CLO: 'Closeout'
};

// code, name, wbs, duration (working days), predecessors "CODE[ TYPE[ lag]]" separated by ";", extra
const BASE = [
  ['M1000', 'Notice to proceed', 'PRE', 0, '', { type: 'TT_Mile' }],
  ['A1010', 'Mobilize site office', 'PRE', 5, 'M1000'],
  ['A1020', 'Submittals: structural steel', 'PRE', 15, 'M1000'],
  ['A1030', 'Submittals: concrete mix designs', 'PRE', 10, 'M1000'],
  ['A1040', 'Submittals: MEP equipment', 'PRE', 20, 'M1000'],
  ['A1050', 'Building permit issued', 'PRE', 0, 'A1010', { type: 'TT_FinMile' }],
  ['A1060', 'Fabricate structural steel', 'PRE', 40, 'A1020'],
  ['A1070', 'Procure switchgear', 'PRE', 60, 'A1040', { note: 'long duration' }],
  ['A1080', 'Procure rooftop units', 'PRE', 50, 'A1040', { note: 'long duration' }],
  ['A2010', 'Clearing and grubbing', 'SITE', 5, 'A1050'],
  ['A2020', 'Erosion control', 'SITE', 3, 'A2010 SS 2'],
  ['A2030', 'Mass excavation', 'SITE', 12, 'A2010'],
  ['A2040', 'Underground storm drainage', 'SITE', 10, 'A2030'],
  ['A2050', 'Underground water and sewer', 'SITE', 8, 'A2030 SS 4'],
  ['A2060', 'Site utilities tie-in', 'SITE', 4, 'A2040;A2050'],
  ['A2070', 'Survey and layout', 'SITE', 2, 'A2030 FF 0'],
  ['A3010', 'Footing excavation', 'FDN', 6, 'A2070;A2030'],
  ['A3020', 'Footing rebar', 'FDN', 5, 'A3010;A1030'],
  ['A3030', 'Pour footings', 'FDN', 4, 'A3020'],
  ['A3040', 'Foundation walls', 'FDN', 10, 'A3030 FS 3'],
  ['A3050', 'Waterproofing', 'FDN', 4, 'A3040 FS 5'],
  ['A3060', 'Backfill foundation walls', 'FDN', 4, 'A3050'],
  ['A3070', 'Under-slab plumbing', 'FDN', 6, 'A3060;A2050'],
  ['A3080', 'Slab on grade', 'FDN', 5, 'A3070'],
  ['A4010', 'Erect steel: level 1', 'STR', 10, 'A3080;A1060'],
  ['A4020', 'Erect steel: level 2', 'STR', 10, 'A4010'],
  ['A4030', 'Erect steel: roof', 'STR', 8, 'A4020'],
  ['A4040', 'Metal deck', 'STR', 8, 'A4020 SS 5'],
  ['A4050', 'Pour level 2 slab', 'STR', 4, 'A4040'],
  ['A4060', 'Roof deck', 'STR', 5, 'A4030'],
  ['A4070', 'Steel punch and touch-up', 'STR', 3, 'A4060', { openEnd: true }],
  ['A5010', 'Roofing', 'ENV', 12, 'A4060'],
  ['A5020', 'Exterior framing and sheathing', 'ENV', 15, 'A4050'],
  ['A5030', 'Air and vapor barrier', 'ENV', 8, 'A5020 SS 5'],
  ['A5040', 'Windows and storefront', 'ENV', 15, 'A5030'],
  ['A5050', 'Brick veneer', 'ENV', 25, 'A5030 FS 10'],
  ['A5060', 'Metal panel cladding', 'ENV', 15, 'A5030'],
  ['A5070', 'Building dried in', 'ENV', 0, 'A5010;A5040;A5060', { type: 'TT_FinMile' }],
  ['A6010', 'Rough-in plumbing level 1', 'MEP', 12, 'A4050'],
  ['A6020', 'Rough-in plumbing level 2', 'MEP', 12, 'A6010'],
  ['A6030', 'Ductwork level 1', 'MEP', 15, 'A4050'],
  ['A6040', 'Ductwork level 2', 'MEP', 15, 'A6030'],
  ['A6050', 'Electrical rough-in level 1', 'MEP', 15, 'A6030 SS 5'],
  ['A6060', 'Electrical rough-in level 2', 'MEP', 15, 'A6050'],
  ['A6070', 'Set switchgear', 'MEP', 4, 'A1070;A3080'],
  ['A6080', 'Set rooftop units', 'MEP', 3, 'A1080;A5010', { cstr: ['CS_MSO', 160] }],
  ['A6090', 'Fire sprinkler rough-in', 'MEP', 18, 'A6040 SS 5'],
  ['A6100', 'Permanent power energized', 'MEP', 0, 'A6070;A6060', { type: 'TT_FinMile' }],
  ['A6110', 'In-wall rough-in inspections', 'MEP', 3, 'A6020;A6060;A6090'],
  ['A6120', 'Low voltage and data rough-in', 'MEP', 10, 'A6060', { openEnd: true }],
  ['A7010', 'Interior framing', 'INT', 15, 'A5070;A4050'],
  ['A7020', 'Insulation', 'INT', 6, 'A6110'],
  ['A7030', 'Drywall hang', 'INT', 15, 'A7020;A7010'],
  ['A7040', 'Drywall tape and finish', 'INT', 15, 'A7030 SS 5'],
  ['A7050', 'Prime and paint', 'INT', 12, 'A7040'],
  ['A7060', 'Ceiling grid', 'INT', 8, 'A7050 SS -3'],
  ['A7070', 'Flooring', 'INT', 10, 'A7050'],
  ['A7080', 'Millwork and casework', 'INT', 12, 'A7050 FS 5'],
  ['A7090', 'Doors and hardware', 'INT', 8, 'A7050'],
  ['A7100', 'Gym wood flooring', 'INT', 15, 'A7050', { cstr: ['CS_MEOB', 245] }],
  ['A7110', 'Signage', 'INT', 4, '', { openStart: true }],
  ['A8010', 'MEP trim-out', 'COM', 12, 'A7050;A6100'],
  ['A8020', 'Light fixtures', 'COM', 8, 'A8010 SS 4'],
  ['A8030', 'Test and balance', 'COM', 8, 'A8010;A6080'],
  ['A8040', 'Fire alarm testing', 'COM', 4, 'A8020'],
  ['A8050', 'Elevator inspection', 'COM', 2, 'A8010 FS 10'],
  ['A8060', 'Functional performance testing', 'COM', 10, 'A8030;A8040'],
  ['A8070', 'Owner training', 'COM', 5, 'A8060 FS 2', { openEnd: true }],
  ['A9010', 'Punch list', 'CLO', 10, 'A7070;A7080;A7090;A7100;A8060;A7060'],
  ['A9020', 'Final inspections', 'CLO', 5, 'A9010;A8050;A2060'],
  ['A9030', 'Certificate of occupancy', 'CLO', 0, 'A9020', { type: 'TT_FinMile' }],
  ['A9040', 'Closeout documents', 'CLO', 10, 'A9020 SS 0'],
  ['A9050', 'Final cleaning', 'CLO', 5, 'A9010', { openEnd: true }],
  ['M9999', 'Substantial completion', 'CLO', 0, 'A9030;A9040', { type: 'TT_FinMile' }]
];

// Activities the update shows as late (days of slip on actual dates), and other planted problems.
const NO_RESOURCE = new Set(['A2070', 'A4070', 'A7110', 'A9050', 'A8050']);
const START = new Date(Date.UTC(2026, 5, 1, 8)); // 2026-06-01
const startI = startIdx(START);

// The December update (the main sample), and November's update before it, which had some
// problems that were fixed by December and lacked some that are new.
const UPDATES = [
  { file: 'riverside-community-center.xer', dataDate: new Date(Date.UTC(2026, 11, 14, 8)),
    slip: { A2030: 4, A3040: 6, A3050: 6, A3060: 6, A3070: 7, A1060: 8, A4010: 8 }, futureActual: 'A2020', edits: {} },
  { file: 'riverside-community-center-2026-11.xer', dataDate: new Date(Date.UTC(2026, 10, 16, 8)),
    slip: { A2030: 4, A3040: 5, A3050: 5, A3060: 5, A3070: 5, A1060: 8 }, futureActual: null,
    edits: { A6100: { preds: 'A6060' }, A7090: { preds: 'A7050 FS -2' }, A7060: { preds: 'A7050' }, A7070: { x: { cstr: ['CS_MSO', 200] } },
      A8030: { preds: 'A8010;A6080 FS 15' }, A8060: { dur: 6 }, A9010: { dur: 7 } } },
  // the approved baseline, restored as its own project and exported before any work started
  { file: 'riverside-community-center-baseline.xer', dataDate: START, slip: {}, futureActual: null, edits: {} },
];

function build({ file, dataDate: DATA_DATE, slip: SLIP, futureActual: FUTURE_ACTUAL, edits }) {
const ddI = startIdx(DATA_DATE);
const A = BASE.map((r) => { const e = edits[r[0]]; if (!e) return r; const o = [r[0], r[1], r[2], e.dur ?? r[3], e.preds ?? r[4]]; if (e.x || r[5]) o.push(e.x || r[5]); return o; });

// ---- build a model in the same shape xer.js produces ----
function model(dataDate, withProgress, rows = A) {
  const tasks = rows.map(([code, name, wbs, dur, , x = {}], i) => ({
    id: String(1000 + i), code, name, wbs, type: x.type || 'TT_Task', dur, x,
    complete: false, started: false, remaining: dur, baselineDur: dur,
    constraint: x.cstr ? x.cstr[0] : '', constraintDate: x.cstr ? idxToDate(startI + x.cstr[1], x.cstr[0] === 'CS_MEOB') : null,
    constraint2: '', constraint2Date: null, preds: [], succs: [], dayHours: 8
  }));
  const byCode = new Map(tasks.map(t => [t.code, t]));
  const links = [];
  rows.forEach(([code, , , , preds]) => {
    for (const p of preds.split(';').map(s => s.trim()).filter(Boolean)) {
      const [pc, type = 'FS', lag = '0'] = p.split(/\s+/);
      const l = { id: String(5000 + links.length), pred: byCode.get(pc), succ: byCode.get(code), type, lag: +lag };
      links.push(l); l.pred.succs.push(l); l.succ.preds.push(l);
    }
  });
  return { tasks, byCode, links, dataDate, mustFinishBy: null };
}

// 1) Baseline: schedule from the project start with no progress.
const base = model(START, false, BASE); // the baseline is the original plan in every update
const b = schedule(base);
const baseline = new Map(base.tasks.map(t => [t.code, { es: b.es.get(t.id), ef: b.ef.get(t.id) }]));
const baselineFinish = b.finish;

// 2) Current update: apply progress up to the data date, then reschedule.
const cur = model(DATA_DATE);
for (const t of cur.tasks) {
  const bl = baseline.get(t.code), slip = SLIP[t.code] || 0;
  t.baselineStart = idxToDate(bl.es); t.baselineFinish = t.dur === 0 ? idxToDate(bl.es) : idxToDate(bl.ef, true);
  const aS = bl.es + slip, aF = bl.ef + slip;
  if (aF <= ddI && bl.ef <= ddI - 2) {
    t.complete = true; t.remaining = 0;
    t.actualStart = idxToDate(aS); t.actualFinish = t.dur === 0 ? idxToDate(aS) : idxToDate(aF, true);
  } else if (aS < ddI && bl.es < ddI) {
    t.started = true; t.actualStart = idxToDate(aS); t.remaining = Math.max(1, aF - ddI);
  }
}
const proj = { ...cur, mustFinishBy: idxToDate(baselineFinish + 5, true) };
const s = schedule(proj);
const minTf = Math.min(...s.tf.values());

// ---- write the XER ----
const fmt = d => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : '');
const out = [];
const table = (name, fields, rows) => {
  out.push(`%T\t${name}`, `%F\t${fields.join('\t')}`);
  for (const r of rows) out.push(`%R\t${fields.map(f => r[f] ?? '').join('\t')}`);
};
out.push(`ERMHDR\t19.12\t${fmt(DATA_DATE).slice(0, 10)}\tProject\tadmin\tadmin\tdbxDatabaseNoName\tProject Management\tUSD`);
table('CALENDAR', ['clndr_id', 'default_flag', 'clndr_name', 'proj_id', 'base_clndr_id', 'clndr_type', 'day_hr_cnt', 'week_hr_cnt', 'month_hr_cnt', 'year_hr_cnt'],
  [{ clndr_id: '1', default_flag: 'Y', clndr_name: 'Standard 5 Day Workweek', clndr_type: 'CA_Base', day_hr_cnt: '8', week_hr_cnt: '40', month_hr_cnt: '172', year_hr_cnt: '2000' }]);
const ff = s.finish;
table('PROJECT', ['proj_id', 'project_flag', 'proj_short_name', 'clndr_id', 'last_recalc_date', 'plan_start_date', 'plan_end_date', 'scd_end_date', 'export_flag'],
  [{ proj_id: '1', project_flag: 'Y', proj_short_name: 'RCC-2026 Riverside Community Center', clndr_id: '1', last_recalc_date: fmt(DATA_DATE), plan_start_date: fmt(START), plan_end_date: fmt(proj.mustFinishBy), scd_end_date: fmt(idxToDate(ff, true)), export_flag: 'Y' }]);
const wbsIds = Object.keys(WBS).map((k, i) => ({ k, id: String(100 + i) }));
table('PROJWBS', ['wbs_id', 'proj_id', 'seq_num', 'proj_node_flag', 'wbs_short_name', 'wbs_name', 'parent_wbs_id'],
  [{ wbs_id: '99', proj_id: '1', seq_num: '0', proj_node_flag: 'Y', wbs_short_name: 'RCC', wbs_name: 'Riverside Community Center', parent_wbs_id: '' },
   ...wbsIds.map((w, i) => ({ wbs_id: w.id, proj_id: '1', seq_num: String(i + 1), proj_node_flag: 'N', wbs_short_name: w.k, wbs_name: WBS[w.k], parent_wbs_id: '99' }))]);
const wbsOf = k => wbsIds.find(w => w.k === k).id;

const fin = (idx, dur) => (dur === 0 ? idxToDate(idx) : idxToDate(idx, true));
const H = d => String(Math.round(d * 8 * 100) / 100);
const taskRows = cur.tasks.map(t => {
  const live = !t.complete;
  const es = live ? s.es.get(t.id) : null, ef = live ? s.ef.get(t.id) : null, tf = live ? s.tf.get(t.id) : 0;
  let actFinish = t.actualFinish;
  if (t.code === FUTURE_ACTUAL) actFinish = idxToDate(ddI + 3, true);
  return {
    task_id: t.id, proj_id: '1', wbs_id: wbsOf(t.wbs), clndr_id: '1', task_type: t.type,
    status_code: t.complete ? 'TK_Complete' : t.started ? 'TK_Active' : 'TK_NotStart',
    task_code: t.code, task_name: t.name,
    total_float_hr_cnt: live ? H(tf) : '', free_float_hr_cnt: '',
    remain_drtn_hr_cnt: H(t.remaining), target_drtn_hr_cnt: H(t.baselineDur),
    cstr_type: t.constraint, cstr_date: fmt(t.constraintDate),
    act_start_date: fmt(t.actualStart), act_end_date: fmt(actFinish),
    early_start_date: fmt(live ? (t.started ? t.actualStart : idxToDate(es)) : t.actualStart),
    early_end_date: fmt(live ? fin(ef, ef - es) : t.actualFinish),
    late_start_date: fmt(live ? idxToDate(s.ls.get(t.id)) : t.actualStart),
    late_end_date: fmt(live ? fin(s.lf.get(t.id), s.lf.get(t.id) - s.ls.get(t.id)) : t.actualFinish),
    target_start_date: fmt(t.baselineStart), target_end_date: fmt(t.baselineFinish),
    driving_path_flag: live && tf <= minTf + 0.01 ? 'Y' : 'N'
  };
});
table('TASK', ['task_id', 'proj_id', 'wbs_id', 'clndr_id', 'task_type', 'status_code', 'task_code', 'task_name', 'total_float_hr_cnt', 'free_float_hr_cnt',
  'remain_drtn_hr_cnt', 'target_drtn_hr_cnt', 'cstr_type', 'cstr_date', 'act_start_date', 'act_end_date', 'early_start_date', 'early_end_date',
  'late_start_date', 'late_end_date', 'target_start_date', 'target_end_date', 'driving_path_flag'], taskRows);
table('TASKPRED', ['task_pred_id', 'task_id', 'pred_task_id', 'proj_id', 'pred_proj_id', 'pred_type', 'lag_hr_cnt'],
  cur.links.map(l => ({ task_pred_id: l.id, task_id: l.succ.id, pred_task_id: l.pred.id, proj_id: '1', pred_proj_id: '1', pred_type: 'PR_' + l.type, lag_hr_cnt: H(l.lag) })));
table('RSRC', ['rsrc_id', 'rsrc_short_name', 'rsrc_name', 'rsrc_type'],
  [{ rsrc_id: '1', rsrc_short_name: 'GC', rsrc_name: 'General contractor crew', rsrc_type: 'RT_Labor' }]);
table('TASKRSRC', ['taskrsrc_id', 'task_id', 'proj_id', 'rsrc_id', 'target_qty', 'remain_qty'],
  cur.tasks.filter(t => t.type === 'TT_Task' && !NO_RESOURCE.has(t.code)).map((t, i) => ({ taskrsrc_id: String(9000 + i), task_id: t.id, proj_id: '1', rsrc_id: '1', target_qty: H(t.dur * 2), remain_qty: H(t.remaining * 2) })));
out.push('%E');

mkdirSync(new URL('../samples/', import.meta.url), { recursive: true });
writeFileSync(new URL(`../samples/${file}`, import.meta.url), out.join('\r\n') + '\r\n');
console.log(`${file}: ${cur.tasks.length} activities, ${cur.links.length} relationships. Forecast finish ${fmt(idxToDate(ff, true))}, must finish by ${fmt(proj.mustFinishBy)}.`);
}

for (const u of UPDATES) build(u);
