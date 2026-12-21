import { loadXer, buildProject, parseTables, decodeXer } from './xer.js';
import { runChecks } from './dcma.js';
import { toXLSX } from './xlsx.js';
import { PRESETS, diagnose, findAny, advice, chat } from './llm.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); Object.assign(n, props); n.append(...kids); return n; };
const LABEL = { pass: 'Pass', fail: 'Fail', info: 'Info', na: 'N/A' };

let state = { tables: null, project: null, result: null, fileName: '', selected: 1 };

function setMsg(node, text, err = false) { node.textContent = text; node.className = 'msg' + (err ? ' err' : ''); }

async function openBytes(bytes, name) {
  try {
    const { tables } = parseTables(decodeXer(bytes));
    state.tables = tables;
    state.fileName = name;
    const projects = tables.PROJECT.filter(p => p.project_flag !== 'N');
    const pick = $('project-pick');
    pick.replaceChildren(...projects.map(p => new Option(p.proj_short_name || `Project ${p.proj_id}`, p.proj_id)));
    pick.hidden = projects.length < 2;
    analyze(projects[0]?.proj_id);
  } catch (e) {
    setMsg($('load-msg'), e.message || 'Could not read that file.', true);
  }
}

function analyze(projId) {
  const project = buildProject(state.tables, projId);
  if (!project.dataDate) throw new Error('The project has no data date.');
  state.project = project;
  state.result = runChecks(project);
  const firstFail = state.result.checks.find(c => c.status === 'fail');
  state.selected = firstFail ? firstFail.n : 1;
  render();
  $('intro').hidden = true;
  $('results').hidden = false;
  window.scrollTo({ top: 0 });
}

function render() {
  const { result, project } = state;
  const s = result.stats;
  $('proj-name').textContent = project.name || 'Project';
  $('score-num').textContent = result.passed;
  $('score-of').textContent = `of ${result.scored}`;
  $('score-ring').style.setProperty('--p', result.scored ? Math.round((result.passed / result.scored) * 100) : 0);
  const fails = result.checks.filter(c => c.status === 'fail');
  $('score-line').textContent = fails.length
    ? `${fails.length} check${fails.length > 1 ? 's' : ''} failed: ${fails.map(c => c.name.replace(/ \(.*\)/, '')).join(', ')}.`
    : 'Every scored check passed.';
  $('f-dd').textContent = s.dataDate;
  $('f-ff').textContent = s.forecastFinish || '-';
  $('f-mf').textContent = s.mustFinishBy || 'Not set';
  $('f-act').textContent = s.activities;
  $('f-inc').textContent = s.incomplete;
  $('f-rel').textContent = s.relationships;

  $('cards').replaceChildren(...result.checks.map(c => {
    const b = el('button', { className: `check ${c.status}${c.n === state.selected ? ' sel' : ''}`, role: 'listitem' },
      el('span', { className: 'n', textContent: String(c.n).padStart(2, '0') }),
      el('span', { className: 'nm', textContent: c.name }, el('span', { className: 'lim', textContent: `${formatValue(c)} \u00b7 target ${c.limit}` })),
      el('span', { className: `badge ${c.status}`, textContent: LABEL[c.status] }));
    b.addEventListener('click', () => { state.selected = c.n; render(); if (matchMedia('(max-width: 900px)').matches) $('detail').scrollIntoView({ behavior: 'smooth' }); });
    return b;
  }));
  renderDetail(result.checks.find(c => c.n === state.selected));
}

function formatValue(c) {
  if (c.status === 'na') return 'Not enough data';
  if (c.n === 12) return `${c.value} of 600 days`;
  if (c.n === 13 || c.n === 14) return c.value.toFixed(2);
  if (c.unit.startsWith('%')) return `${c.value}${c.unit.replace('%', '%')}`;
  return `${c.value}${c.unit}`;
}

function renderDetail(c) {
  const d = $('detail');
  const kids = [
    el('h3', {}, `${c.n}. ${c.name}`, el('span', { className: `badge ${c.status}`, textContent: LABEL[c.status] })),
    el('p', { className: 'big' }, formatValue(c), el('small', { textContent: `target ${c.limit}` }))
  ];
  if (c.total && c.n !== 12 && c.n !== 13) kids.push(el('p', { className: 'fine', textContent: c.n === 14 ? `${c.count} finished of ${c.total} due` : `${c.count} of ${c.total}` }));
  if (c.note) kids.push(el('p', { className: 'note', textContent: c.note }));
  kids.push(el('h4', { textContent: 'What it checks' }), el('p', { textContent: c.what }));
  kids.push(el('h4', { textContent: 'Why it matters' }), el('p', { textContent: c.why }));
  if (c.status !== 'pass') kids.push(el('h4', { textContent: 'How to fix it' }), el('p', { className: 'fixbox', textContent: c.fix }));
  if (c.rows.length) {
    kids.push(el('h4', { textContent: c.n === 12 ? 'Activity tested' : `Activities to look at (${c.rows.length})` }));
    const body = el('tbody', {}, ...c.rows.map(r => el('tr', {},
      el('td', { className: 'code', textContent: r.code }), el('td', { textContent: r.name }), el('td', { textContent: r.wbs }), el('td', { textContent: r.detail }))));
    kids.push(el('div', { className: 'tbl-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['ID', 'Activity', 'WBS', 'Finding'].map(h => el('th', { textContent: h })))), body)));
  } else if (c.status === 'pass') {
    kids.push(el('p', { className: 'empty-ok', textContent: 'Nothing to fix here.' }));
  }
  d.replaceChildren(...kids);
}

// ---------- Excel report ----------
function exportExcel() {
  const { result, project } = state;
  const s = result.stats;
  const summary = [
    ['#', 'Check', 'Result', 'Value', 'Target', 'Count', 'Out of', 'Notes'],
    ...result.checks.map(c => [c.n, c.name, LABEL[c.status], formatValue(c), c.limit, c.count, c.total, c.note || ''])
  ];
  const info = [
    ['Item', 'Value'], ['Project', project.name], ['File', state.fileName], ['Data date', s.dataDate], ['Forecast finish', s.forecastFinish],
    ['Must finish by', s.mustFinishBy || 'Not set'], ['Activities', s.activities], ['Incomplete activities', s.incomplete],
    ['Checks passed', `${result.passed} of ${result.scored}`], ['Generated', new Date().toISOString().slice(0, 16).replace('T', ' ')]
  ];
  const findings = [['Check', 'ID', 'Activity', 'WBS', 'Finding', 'How to fix']];
  for (const c of result.checks) if (c.status !== 'pass') for (const r of c.rows) findings.push([`${c.n}. ${c.name}`, r.code, r.name, r.wbs, r.detail, c.fix]);
  const bytes = toXLSX([
    { name: 'Summary', rows: summary, widths: [5, 34, 9, 16, 26, 8, 8, 60], filter: false },
    { name: 'Findings', rows: findings, widths: [30, 18, 38, 22, 40, 60] },
    { name: 'Project', rows: info, widths: [22, 50], filter: false }
  ]);
  const name = `${(project.name || 'schedule').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-')}-health-check-${s.dataDate}.xlsx`;
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- optional local model summary ----------
let modelUrl = PRESETS.lmstudio.url;
async function connectModel() {
  setMsg($('nar-msg'), 'Looking for LM Studio and Ollama on this computer...');
  const pick = $('preset').value;
  const r = pick === 'auto' ? await findAny() : { ...(await diagnose(PRESETS[pick].url)), key: pick };
  modelUrl = r.url;
  const a = advice(r.state, r.key, location.origin);
  $('model').replaceChildren(...r.models.map(m => new Option(m, m)));
  $('model').disabled = $('write').disabled = r.state !== 'ok';
  setMsg($('nar-msg'), `${a.title}. ${r.state === 'ok' ? '' : a.body}`.trim(), r.state !== 'ok');
}
async function writeSummary() {
  const { result, project } = state;
  const lines = result.checks.map(c => `${c.n}. ${c.name}: ${LABEL[c.status]} (${formatValue(c)}, target ${c.limit})` +
    (c.status === 'fail' && c.rows.length ? `. Examples: ${c.rows.slice(0, 4).map(r => `${r.code} ${r.name} (${r.detail})`).join('; ')}` : ''));
  const prompt = `Project: ${project.name}\nData date: ${result.stats.dataDate}\nForecast finish: ${result.stats.forecastFinish}\nMust finish by: ${result.stats.mustFinishBy || 'not set'}\nChecks passed: ${result.passed} of ${result.scored}\n\n${lines.join('\n')}`;
  setMsg($('nar-msg'), 'Writing. Local models can take a minute...');
  $('write').disabled = true;
  try {
    const text = await chat(modelUrl, $('model').value, [
      { role: 'system', content: 'You are a project controls analyst writing a short schedule quality review for a project manager. Use only the facts given. Write 3 short paragraphs in plain English: overall health, the most important problems and which activities to look at first, and recommended next steps. No headings, no bullet points, no jargon the reader would need to look up.' },
      { role: 'user', content: prompt }
    ], { temperature: 0.3 });
    $('nar-out').textContent = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    $('nar-out').hidden = false; $('nar-copy').hidden = false;
    setMsg($('nar-msg'), 'Check it before you share it. The model only knows what the checks found.');
  } catch (e) { setMsg($('nar-msg'), e.message, true); }
  finally { $('write').disabled = false; }
}

// ---------- wiring ----------
$('file').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (f) openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
  e.target.value = '';
});
const drop = $('drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', async e => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
});
$('sample').addEventListener('click', async () => {
  setMsg($('load-msg'), 'Loading the sample...');
  const res = await fetch('samples/riverside-community-center.xer');
  openBytes(new Uint8Array(await res.arrayBuffer()), 'riverside-community-center.xer');
});
$('project-pick').addEventListener('change', e => analyze(e.target.value));
$('xlsx').addEventListener('click', exportExcel);
$('again').addEventListener('click', () => { $('results').hidden = true; $('intro').hidden = false; setMsg($('load-msg'), ''); });
$('connect').addEventListener('click', connectModel);
$('narrative').addEventListener('toggle', () => { if ($('narrative').open && $('write').disabled) connectModel(); });
$('write').addEventListener('click', writeSummary);
$('nar-copy').addEventListener('click', () => navigator.clipboard.writeText($('nar-out').textContent).catch(() => {}));

export { loadXer };
