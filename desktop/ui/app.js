// Keystone window. Inside the app it talks to Python through window.pywebview.api.
// Opened in a plain browser it runs on the sample result in demo.json, for previews and tests.
'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const S = { data: null, filter: 'all', tab: 'checks', sel: null, pref: 'system', system: 'dark' };

const mock = {
  async get_state() { return { theme: 'system', system: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark', recent: [], start: null }; },
  async open_sample() { return (await fetch('demo.json')).json(); },
  async open_dialog() { return this.open_sample(); },
  async open_path() { return this.open_sample(); },
  async open_project() { return this.open_sample(); },
  async save_excel() { return { path: 'riverside-community-center health check.xlsx' }; },
  async set_theme() { return true; },
  async reveal() { return true; },
};
const api = () => (window.pywebview && window.pywebview.api) || mock;

function fmtDate(s) { if (!s) return ''; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; }
function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }

function toast(msg, action) {
  const t = $('toast');
  t.innerHTML = esc(msg) + (action ? ` <a id="toast-act">${esc(action.label)}</a>` : '');
  if (action) $('toast-act').onclick = action.run;
  t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), action ? 6000 : 3500);
}

// ---------- theme
function applyTheme() {
  const t = S.pref === 'system' ? S.system : S.pref;
  document.body.className = 'm-' + t;
  document.querySelectorAll('.themes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === S.pref)));
}
document.querySelectorAll('.themes button').forEach((b) => (b.onclick = () => { S.pref = b.dataset.t; applyTheme(); api().set_theme(S.pref); }));

// ---------- opening files
async function load(promise, what) {
  document.body.classList.add('loading');
  try {
    const d = await promise;
    if (!d) return;
    if (d.error) { toast(d.error); return; }
    show(d);
  } catch (e) {
    toast(`Couldn't open ${what || 'that file'}. ${e && e.message ? e.message : ''}`.trim());
  } finally { document.body.classList.remove('loading'); }
}
$('open1').onclick = $('open2').onclick = () => load(api().open_dialog());
$('sample').onclick = () => load(api().open_sample(), 'the sample');
$('pick').onchange = (e) => load(api().open_project(S.data.path, e.target.value));
$('excel').onclick = async () => {
  $('excel').disabled = true;
  try {
    const r = await api().save_excel(S.data.path, $('pick').hidden ? null : $('pick').value);
    if (r.error) toast(r.error);
    else toast(`Saved ${r.path.split(/[\\/]/).pop()}`, { label: 'Show in folder', run: () => api().reveal(r.path) });
  } finally { $('excel').disabled = false; }
};
const drop = $('drop');
drop.addEventListener('click', (e) => { if (e.target === drop || !e.target.closest('button')) load(api().open_dialog()); });
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); load(api().open_dialog()); } });
for (const el of [document.body]) {
  el.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  el.addEventListener('dragleave', () => drop.classList.remove('over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault(); drop.classList.remove('over');
    const f = [...e.dataTransfer.files][0];
    if (!f) return;
    if (!/\.xer$/i.test(f.name)) { toast('Keystone reads Primavera P6 .xer exports. Export the project from P6 as XER and drop that file.'); return; }
    load(api().open_path(f.pywebviewFullPath || f.name), f.name);
  });
}

// ---------- results
function show(d) {
  S.data = d; S.sel = null;
  $('empty').hidden = true; $('res').hidden = false;
  const s = d.stats;
  $('meta').textContent = `${d.file}, data date ${fmtDate(s.data_date)}, ${s.activities} activities`;
  $('proj').textContent = d.project;
  let ans = `<b>${d.passed} of ${d.scored} checks pass.</b> Forecast finish ${fmtDate(s.forecast_finish)}`;
  if (s.must_finish_by && s.forecast_finish) {
    const gap = daysBetween(s.forecast_finish, s.must_finish_by);
    ans += gap >= 0 ? `, ${gap} days inside the ${fmtDate(s.must_finish_by)} deadline.` : `, ${-gap} days past the ${fmtDate(s.must_finish_by)} deadline.`;
  } else ans += '.';
  $('answer').innerHTML = ans;
  const pick = $('pick');
  pick.hidden = d.projects.length < 2;
  pick.innerHTML = d.projects.map((p) => `<option value="${esc(p.id)}"${p.name === d.project ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  const fails = d.checks.filter((c) => c.status === 'fail').length, passes = d.checks.filter((c) => c.status === 'pass').length;
  $('n-all').textContent = d.checks.length; $('n-fail').textContent = fails; $('n-pass').textContent = passes;
  if (d.recent) renderRecent(d.recent);
  renderList(true);
  const first = d.checks.find((c) => c.status === 'fail') || d.checks[0];
  select(first.n);
  // strip fills as the checks run
  const strip = $('strip');
  const scored = d.checks.filter((c) => c.status !== 'na');
  strip.innerHTML = scored.map((c) => `<i title="${c.n}. ${esc(c.name)}"></i>`).join('');
  const cls = { pass: 'p', fail: 'f', info: 'n' };
  [...strip.children].forEach((seg, i) => setTimeout(() => seg.classList.add(cls[scored[i].status] || 'n'), still ? 0 : 300 + i * 130));
}

function group(title, color, list) {
  if (!list.length) return '';
  const rows = list.map((c) => `<tr class="wait" tabindex="0" data-n="${c.n}"><td>${c.n}. ${esc(c.name)}</td><td class="num">${esc(c.display)}</td><td>${esc(c.limit)}</td>
    <td>${c.status === 'fail' ? `<span class="st s-${sev(c)}">${sevLabel(c)}</span>` : c.status === 'pass' ? '<span class="st s-grn">Pass</span>' : '<span class="st s-gry">Info</span>'}</td></tr>`).join('');
  return `<div class="gh" style="--c:${color}"><svg class="ic" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg><span class="sw"></span>${title}<span class="ct">${list.length}</span></div>
  <table><colgroup><col style="width:34%"><col style="width:22%"><col style="width:28%"><col style="width:16%"></colgroup>
  <thead><tr><th>Check</th><th>Result</th><th>Target</th><th>How bad</th></tr></thead><tbody>${rows}</tbody></table>`;
}
// How far past its target a failing check is, in plain words
function sev(c) { let r = c.total ? c.count / c.total : 0; if (c.n === 4) r = c.total ? 0.9 - c.count / c.total : 0; return c.n === 2 || c.n === 9 || r > 0.12 ? 'red' : r > 0.06 ? 'amb' : 'blu'; }
function sevLabel(c) { return { red: 'High', amb: 'Medium', blu: 'Low' }[sev(c)]; }

function renderList(animate) {
  const d = S.data, list = $('list');
  if (S.tab === 'acts') {
    const rows = d.checks.filter((c) => c.status === 'fail').flatMap((c) => c.rows.map((r) => ({ ...r, check: `${c.n}. ${c.name}` })));
    list.innerHTML = rows.length ? `<table><colgroup><col style="width:18%"><col style="width:34%"><col style="width:22%"><col style="width:26%"></colgroup>
      <thead><tr><th>Activity</th><th>Name</th><th>Check</th><th>Detail</th></tr></thead><tbody>${rows.map((r) =>
      `<tr><td class="code">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.check)}</td><td>${esc(r.detail)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="empty-acts">No failing checks, so no activities to fix.</p>';
    return;
  }
  const f = S.filter, cs = d.checks.filter((c) => f === 'all' || c.status === f);
  list.innerHTML = (animate && !still ? '<div class="scan"></div>' : '') +
    group('Fails', 'var(--red)', cs.filter((c) => c.status === 'fail')) +
    group('Passes', 'var(--grn)', cs.filter((c) => c.status === 'pass')) +
    group('For information', 'var(--gry)', cs.filter((c) => c.status === 'info' || c.status === 'na'));
  const rows = [...list.querySelectorAll('tbody tr')];
  rows.forEach((r, i) => {
    r.onclick = () => select(+r.dataset.n);
    r.onkeydown = (e) => { if (e.key === 'Enter') select(+r.dataset.n); if (e.key === 'ArrowDown') rows[i + 1]?.focus(); if (e.key === 'ArrowUp') rows[i - 1]?.focus(); };
    r.onfocus = () => select(+r.dataset.n);
    setTimeout(() => r.classList.remove('wait'), animate && !still ? 300 + i * 150 : 0);
  });
  if (S.sel) rows.forEach((r) => r.classList.toggle('sel', +r.dataset.n === S.sel));
}

// ---------- the rail: one check in detail
function select(n) {
  if (S.sel === n) return;
  S.sel = n;
  const c = S.data.checks.find((x) => x.n === n);
  document.querySelectorAll('#list tbody tr').forEach((r) => r.classList.toggle('sel', +r.dataset.n === n));
  const m = String(c.display).match(/^-?[\d.]+/), num = m ? m[0] : null, rest = m ? c.display.slice(num.length) : c.display;
  const rows = c.rows.slice(0, 8).map((r) => `<li><b>${esc(r.code)}</b>${esc(r.name)}<span>${esc(r.detail)}</span></li>`).join('');
  $('rail').innerHTML = `<h2>${c.n}. ${esc(c.name)}</h2>
    <div class="big">${num !== null ? `<span id="bn">${esc(num)}</span>${esc(rest)}` : esc(c.display)}<small>${esc(c.limit)}</small></div>
    <p class="what">${esc(c.what)}</p>
    ${c.note ? `<p class="muted">${esc(c.note)}</p>` : ''}
    ${c.status === 'fail' ? `<div><h3>Why it matters</h3><p>${esc(c.why)}</p></div><div><h3>How to fix it</h3><div class="fix">${esc(c.fix)}</div></div>` : ''}
    ${c.gantt ? `<div><h3>Where it is</h3>${gantt(c.gantt)}${c.key ? `<p class="legend" style="margin-top:8px">${esc(c.key)}</p>` : ''}</div>` : ''}
    ${rows ? `<div><h3>${c.status === 'fail' ? 'Activities to look at' : 'Activities'} (${c.rows.length})</h3><ul class="rows">${rows}</ul>${c.rows.length > 8 ? `<p class="more">and ${c.rows.length - 8} more in the Excel report</p>` : ''}</div>` : ''}`;
  if (num !== null && !still) {
    const el = $('bn'), v = parseFloat(num), dec = (num.split('.')[1] || '').length, t0 = performance.now();
    const go = (t) => { const k = Math.min(1, (t - t0) / 700), e = 1 - Math.pow(1 - k, 3); el.textContent = (v * e).toFixed(dec); if (k < 1) requestAnimationFrame(go); };
    requestAnimationFrame(go);
  }
}

function gantt(g) {
  const clamp = (x) => Math.max(1, Math.min(97, x));
  const rows = g.rows.map((r, i) => {
    const d = (i * 0.12 + 0.1).toFixed(2), d2 = (i * 0.12 + 0.6).toFixed(2);
    const bars = r.bars.map((b) => `<span class="bar${b.bad ? ' bad' : ''}" style="left:${b.x}%;width:${b.w}%;animation-delay:${d}s"></span>`).join('');
    const marks = r.marks.map((m) => {
      if (m.type === 'openR') return `<span class="stub" style="left:${m.x}%;width:${Math.max(0, clamp(m.x + 6) - m.x)}%;animation-delay:${d2}s"></span><span class="open" style="left:${clamp(m.x + 6)}%;animation-delay:${d2}s,${d2}s"></span>`;
      if (m.type === 'openL') return `<span class="stub" style="left:${clamp(m.x - 6)}%;width:${Math.max(0, m.x - clamp(m.x - 6))}%;animation-delay:${d2}s"></span><span class="open" style="left:${clamp(m.x - 6)}%;animation-delay:${d2}s,${d2}s"></span>`;
      if (m.type === 'lead') return `<span class="back" style="left:${m.x}%;width:${Math.max(2, m.w)}%;animation-delay:${d2}s"></span>`;
      if (m.type === 'gap') return `<span class="gap" style="left:${m.x}%;width:${m.w}%;animation-delay:${d2}s"></span>`;
      if (m.type === 'pin') return `<span class="pin" style="left:${m.x}%;animation-delay:${d2}s"></span>`;
      if (m.type === 'tail') return `<span class="tail" style="left:${m.x}%;width:${Math.min(m.w, 99 - m.x)}%;animation-delay:${d2}s"></span>`;
      return '';
    }).join('');
    const dd = g.dd !== null ? `<span class="dd" style="left:${g.dd}%"></span>` : '';
    return `<div class="gr" title="${esc(r.name)}: ${esc(r.detail)}"><b>${esc(r.code)}</b><div class="tr">${dd}${bars}${marks}</div></div>`;
  }).join('');
  const ticks = g.ticks.map((t) => `<span style="position:absolute;left:${t.x}%;transform:translateX(-50%)">${t.label}</span>`).join('');
  return `<div class="gantt">${rows}</div><div class="axis" style="position:relative;height:16px;display:block">${ticks}</div>`;
}

// ---------- sidebar
document.querySelectorAll('#filters li').forEach((li) => (li.onclick = () => {
  S.filter = li.dataset.f;
  document.querySelectorAll('#filters li').forEach((x) => x.classList.toggle('on', x === li));
  if (S.data) { S.tab = 'checks'; setTab(); renderList(false); }
}));
function setTab() { document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.t === S.tab)); }
document.querySelectorAll('#tabs a').forEach((a) => (a.onclick = () => { S.tab = a.dataset.t; setTab(); renderList(false); }));
function renderRecent(list) {
  $('recent').innerHTML = list.length ? list.map((r, i) => `<li data-i="${i}" title="${esc(r.path)}"><svg class="ic" viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg><span>${esc(r.name)}</span><span class="n">${r.activities}</span></li>`).join('')
    : '<li style="cursor:default"><span class="n" style="margin:0">Files you open show up here</span></li>';
  $('recent').querySelectorAll('li[data-i]').forEach((li) => (li.onclick = () => load(api().open_path(list[+li.dataset.i].path), list[+li.dataset.i].name)));
}

// ---------- start
async function start() {
  if (start.done) return; start.done = true;
  const st = await api().get_state();
  S.pref = st.theme || 'system'; S.system = st.system || 'dark';
  applyTheme(); renderRecent(st.recent || []);
  if (st.start) load(Promise.resolve(st.start));
  else if (new URLSearchParams(location.search).has('sample')) load(api().open_sample());
}
if (window.pywebview) start();
else { window.addEventListener('pywebviewready', start); setTimeout(() => { if (!window.pywebview) start(); }, 400); }
