// Keystone window. Inside the app it talks to Python through window.pywebview.api.
// Opened in a plain browser it runs on the sample result in demo.json, for previews and tests.
'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const S = { data: null, filter: 'all', tab: 'checks', sel: null, pref: 'system', system: 'dark' };

const mock = {
  async get_state() { return { theme: 'system', system: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark', recent: [], start: null, first: new URLSearchParams(location.search).has('first') }; },
  async toured() { return true; },
  async open_sample() { return (await fetch('demo.json')).json(); },
  async open_dialog() { return this.open_sample(); },
  async open_path() { return this.open_sample(); },
  async open_project() { return this.open_sample(); },
  async save_excel() { return { path: 'riverside-community-center health check.xlsx' }; },
  async set_theme() { return true; },
  async reveal() { return true; },
  async open_dropped() { return this.open_sample(); }, async baseline_dialog() { const d = await this.open_sample(); return { ...d, baseline: { file: 'riverside baseline.xer', matched: 74, added: 0, dropped: [], finish: '2027-04-09' } }; }, async clear_baseline() { return this.open_sample(); },
  async demo(k) { return (await this.open_sample()).demo[k]; },
  async compare() { return this.demo('compare'); }, async compare_dialog() { return this.demo('compare'); },
  async trend() { return this.demo('trend'); }, async fixes() { return this.demo('fixes'); }, async review() { return this.demo('review'); },
  async save_fixes() { return { path: 'riverside-community-center fix lists.xlsx' }; },
  async copy(t) { try { await navigator.clipboard.writeText(t); } catch (e) { /* preview */ } return true; },
};
// Inside the app (WebView2) this waits for Python. The stand-in is only for looking at the page in an ordinary browser.
const inApp = !!(window.chrome && window.chrome.webview);
const bridge = () => !!(window.pywebview && window.pywebview.api && window.pywebview.api.get_state);
const api = () => (inApp || bridge() ? window.pywebview.api : mock);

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
    const rd = new FileReader(); // the page gets the contents, not where the file lives
    rd.onload = () => load(api().open_dropped(f.name, rd.result.slice(rd.result.indexOf(',') + 1)), f.name);
    rd.onerror = () => toast(`Couldn't read ${f.name}.`);
    rd.readAsDataURL(f);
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
  if (d.previous) ans += ` <a class="go" id="go-cmp">See what changed since ${fmtDate(d.previous.data_date)}</a>`;
  $('answer').innerHTML = ans;
  if (d.previous) $('go-cmp').onclick = () => { S.tab = 'cmp'; setTab(); renderList(false); };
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
  if (S.tab === 'path') { renderMore.n++; showPath(); return; }
  if (['cmp', 'trend', 'fix', 'review'].includes(S.tab)) { renderMore(S.tab); return; }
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

// ---------- after the check: compare, trend, fix lists and the written review
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const codes = (xs) => xs.length ? xs.map((x) => `<span class="cd" title="${esc(x.name)}${x.detail ? ': ' + esc(x.detail) : ''}">${esc(x.code)}</span>`).join('') : '<span class="none">None</span>';
async function renderMore(tab) {
  const list = $('list'), mine = ++renderMore.n;
  list.innerHTML = '<p class="empty-acts">Working it out...</p>';
  const r = await (tab === 'cmp' ? api().compare() : tab === 'trend' ? api().trend() : tab === 'fix' ? api().fixes() : api().review());
  if (mine !== renderMore.n || S.tab !== tab) return;
  if (r && r.error) { list.innerHTML = `<p class="empty-acts">${esc(r.error)}</p>`; return; }
  ({ cmp: showCompare, trend: showTrend, fix: showFixes, review: showReview })[tab](r);
}
renderMore.n = 0;
// ---------- baseline: the real one, since an .xer never carries it
function baseBox(d) {
  const b = d.baseline;
  if (!b) return `<div class="basebox"><h3>Measured against planned dates</h3><p>P6 exports don't include baselines. This check uses the planned dates in the update, which can move, so late work can look on time. Add your baseline for the real answer: in P6, restore it as a project and export that to .xer.</p><button class="btn sm" data-b="add">Add the baseline file</button></div>`;
  const bits = [`${b.matched} activities matched`]; if (b.added) bits.push(`${b.added} added since`); if (b.dropped.length) bits.push(`${b.dropped.length} removed since (${b.dropped.slice(0, 4).join(', ')}${b.dropped.length > 4 ? '...' : ''})`);
  return `<div class="basebox on"><h3>Measured against ${esc(b.file)}</h3><p>${esc(bits.join(', '))}.${b.finish ? ` Baseline finish ${fmtDate(b.finish)}.` : ''}</p><button class="btn sm" data-b="add">Change</button> <button class="link" data-b="clear">Use planned dates</button></div>`;
}
function wireBase(root) {
  root.querySelectorAll('[data-b]').forEach((el) => (el.onclick = async () => {
    const n = S.sel, tab = S.tab, r = await (el.dataset.b === 'add' ? api().baseline_dialog() : api().clear_baseline());
    if (!r) return; if (r.error) { toast(r.error); return; }
    show(r); S.tab = tab; setTab(); renderList(false); if (n) select(n);
    toast(r.baseline ? 'Checks 8, 11 and 14 now use your baseline' : 'Back to the planned dates in the file');
  }));
}

// "SS +5 days" in words
function linkText(l) {
  const [type, lag] = [l.slice(0, 2), l.slice(3)], n = lag ? `${lag.replace(/^[+-]/, '')} ${lag.startsWith('-') ? 'before' : 'after'}` : 'when';
  return { FS: `The next one starts ${n} this finishes`, SS: `The next one starts ${n} this starts`, FF: `The next one finishes ${n} this finishes`, SF: `The next one finishes ${n} this starts` }[type] || l;
}

// ---------- the chain of work that sets the finish date
function showPath() {
  const p = S.data.driving || [], list = $('list');
  if (!p.length) { list.innerHTML = '<p class="empty-acts">Everything is finished, so nothing drives the finish date.</p>'; return; }
  const ms = (x) => Date.parse(x), lo = Math.min(...p.map((t) => ms(t.start))), hi = Math.max(...p.map((t) => ms(t.finish))), W = Math.max(1, hi - lo);
  const work = p.filter((t) => !t.milestone), held = p.filter((t) => t.constraint);
  list.innerHTML = `<div class="more-pad"><p class="lead">${work.length} activities in a row set the finish date. A day lost on any of them is a day lost on the project, so chase these first.${held.length ? ` ${held.length === 1 ? `${esc(held[0].code)} also has` : `${held.length} of them also have`} a constraint, which can hide a delay.` : ''}</p>
    <ol class="path">${p.map((t) => `<li class="${t.milestone ? 'ms' : ''}"><span class="cd">${esc(t.code)}</span><div class="nm"><b>${esc(t.name)}</b><span>${esc(t.wbs)}</span></div>
      <div class="tr2"><i style="left:${((ms(t.start) - lo) / W) * 100}%;width:${Math.max(1.5, ((ms(t.finish) - ms(t.start)) / W) * 100)}%"></i></div>
      <span class="dt">${fmtDate(t.start).slice(0, -5)} to ${fmtDate(t.finish).slice(0, -5)}</span><span class="dy">${t.milestone ? 'Milestone' : `${+t.days.toFixed(1)} day${t.days === 1 ? '' : 's'} left`}</span>${t.link && t.link !== 'FS' ? `<span class="lk">${esc(linkText(t.link))}</span>` : ''}</li>`).join('')}</ol>
    <p class="legend">Dates are P6's own. The chain is traced from the logic on a Monday to Friday calendar, so check it against P6's longest path if you use other calendars.</p></div>`;
}

function pickOther() { return `<button class="btn" id="cmp-pick"><svg class="ic" viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg>Compare with another update</button>`; }
function wirePick() { const b = $('cmp-pick'); if (b) b.onclick = async () => { const r = await api().compare_dialog(); if (!r) return; if (r.error) toast(r.error); else showCompare(r); }; }
function showCompare(c) {
  const list = $('list');
  if (!c || c.none) {
    list.innerHTML = `<div class="more-pad"><h2 class="mh">This is the first update of ${esc(S.data.project)} Keystone has seen</h2>
      <p class="lead">Open last month's .xer to see what got fixed, what's new and how far the finish date moved. After that, Keystone remembers each update you open.</p>${pickOther()}</div>`;
    wirePick(); return;
  }
  const mv = c.moved, fin = mv == null ? 'No forecast' : mv === 0 ? 'Not moved' : `${Math.abs(mv)} day${Math.abs(mv) === 1 ? '' : 's'} ${mv > 0 ? 'later' : 'earlier'}`;
  const tile = (v, l, cls = '') => `<div class="tile ${cls}"><b>${v}</b><span>${l}</span></div>`;
  const rows = c.checks.filter((x) => x.fixed.length || x.new.length || x.was !== x.now).map((x) => `<tr><td>${x.n}. ${esc(x.name)}</td><td class="num">${esc(x.was)}</td><td class="num">${esc(x.now)}</td><td>${codes(x.fixed)}</td><td>${codes(x.new)}</td></tr>`).join('');
  list.innerHTML = `<div class="more-pad">
    <p class="lead">Compared with <b>${esc(c.old.file)}</b>, data date ${fmtDate(c.old.data_date)}. ${c.done} activit${c.done === 1 ? 'y' : 'ies'} finished in between.</p>
    <div class="tiles">${tile(fin, `Forecast finish, now ${fmtDate(c.new.finish)}`, mv > 0 ? 'bad' : mv < 0 ? 'good' : '')}${tile(`${c.old.passed} → ${c.new.passed}`, `Checks passing of ${c.scored}`, c.new.passed < c.old.passed ? 'bad' : c.new.passed > c.old.passed ? 'good' : '')}${tile(c.fixed, 'Flagged items fixed', c.fixed ? 'good' : '')}${tile(c.added, 'New flagged items', c.added ? 'bad' : '')}</div>
    <table class="cmp"><colgroup><col style="width:28%"><col style="width:13%"><col style="width:13%"><col style="width:23%"><col style="width:23%"></colgroup>
      <thead><tr><th>Check</th><th>Last update</th><th>This update</th><th>Fixed</th><th>New</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No changes in the checks.</td></tr>'}</tbody></table>
    ${c.path_joined && (c.path_joined.length || c.path_left.length) ? `<h3 class="mh3">The path driving the finish changed</h3><p class="lead tight">${c.path_joined.length ? `Now on it: ${codes(c.path_joined)}` : ''}${c.path_left.length ? `<br>No longer on it: ${codes(c.path_left)}` : ''}</p>` : ''}
    ${c.slips.length ? `<h3 class="mh3">Finish dates that moved most</h3><ul class="slips">${c.slips.map((x) => `<li><span class="cd">${esc(x.code)}</span>${esc(x.name)}<b>${signed(x.days)} days</b><span class="now">now ${fmtDate(x.now)}</span></li>`).join('')}</ul>` : ''}
    ${c.activities_added.length || c.activities_removed.length ? `<p class="lead">${c.activities_added.length} activities added, ${c.activities_removed.length} removed.</p>` : ''}
    <div class="row-end">${pickOther()}</div></div>`;
  wirePick();
}
function showTrend(t) {
  const list = $('list'), u = t.updates;
  if (u.length < 2) { list.innerHTML = `<div class="more-pad"><h2 class="mh">The trend starts with your second update</h2><p class="lead">Keystone remembers each update of ${esc(S.data.project)} you open. Open last month's file too, or next month's when it comes, and each check is tracked across them here.</p></div>`; return; }
  // forecast finish against the deadline, one point per update
  const dates = u.flatMap((x) => [x.finish, x.must]).filter(Boolean).map((x) => Date.parse(x));
  const lo = Math.min(...dates) - 6 * 864e5, hi = Math.max(...dates) + 6 * 864e5, W = 640, H = 150;
  const X = (i) => 40 + i * ((W - 80) / Math.max(1, u.length - 1)), Y = (d) => 16 + (1 - (Date.parse(d) - lo) / (hi - lo)) * (H - 40);
  const pts = u.map((x, i) => x.finish ? [X(i), Y(x.finish)] : null).filter(Boolean);
  const must = u[u.length - 1].must;
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="fin">${must ? `<line x1="30" x2="${W - 20}" y1="${Y(must)}" y2="${Y(must)}" class="dl"/><text x="${W - 20}" y="${Y(must) - 6}" text-anchor="end" class="lbl">Deadline ${fmtDate(must)}</text>` : ''}
    <path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')}" class="ln"/>${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4.5" class="pt"/><text x="${p[0]}" y="${p[1] - 10}" text-anchor="middle" class="val">${fmtDate(u[i].finish).slice(0, -5)}</text>`).join('')}
    ${u.map((x, i) => `<text x="${X(i)}" y="${H - 4}" text-anchor="middle" class="lbl">${fmtDate(x.data_date).slice(3)}</text>`).join('')}</svg>`;
  const word = { better: 'Better', worse: 'Worse', same: 'Same' };
  list.innerHTML = `<div class="more-pad"><p class="lead">${u.length} updates. Checks passing went from ${u[0].passed} to ${u[u.length - 1].passed} of ${u[0].scored}.</p>
    <h3 class="mh3">Forecast finish by update</h3>${svg}
    <table class="trend"><thead><tr><th>Check</th>${u.map((x) => `<th class="num">${fmtDate(x.data_date).slice(3)}</th>`).join('')}<th>Since first</th></tr></thead><tbody>
    ${t.checks.map((c) => `<tr><td>${c.n}. ${esc(c.name)}</td>${c.values.map((v, i) => `<td class="num ${c.status[i] === 'fail' ? 'f' : ''}">${v ?? '–'}</td>`).join('')}<td><span class="dir ${c.direction}">${word[c.direction] || ''}</span></td></tr>`).join('')}
    </tbody></table><p class="legend" style="margin-top:8px">Numbers are activities or relationships flagged. Red ones failed that month.</p></div>`;
}
function showFixes(r) {
  const list = $('list');
  if (!r.areas.length) { list.innerHTML = '<p class="empty-acts">No failing checks, so there\'s nothing to send.</p>'; return; }
  list.innerHTML = `<div class="more-pad"><div class="row-end top"><p class="lead">One list for each part of the project, so each lead gets only their activities. Copy one into an email, or save them all to Excel with a sheet each.</p>
    <button class="btn pri" id="fix-save"><svg class="ic" viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5z"/><path d="M9 11l4 6M13 11l-4 6"/></svg>Save all to Excel</button></div>
    ${r.areas.map((a, i) => `<section class="area"><header><h3>${esc(a.area)}</h3><span>${a.items.length} to fix</span><button class="btn sm" data-i="${i}">Copy list</button></header>
      <ul>${a.items.map((it) => `<li><span class="cd">${esc(it.code)}</span><span class="nm">${esc(it.name)}</span><span class="ck">${esc(it.check)}</span><span class="dt">${esc(it.detail)}</span></li>`).join('')}</ul></section>`).join('')}</div>`;
  list.querySelectorAll('.area .btn').forEach((b) => (b.onclick = async () => { await api().copy(r.areas[+b.dataset.i].text); toast(`Copied the list for ${r.areas[+b.dataset.i].area}`); }));
  $('fix-save').onclick = async () => { const x = await api().save_fixes(); if (x.error) toast(x.error); else toast(`Saved ${x.path.split(/[\\/]/).pop()}`, { label: 'Show in folder', run: () => api().reveal(x.path) }); };
}
function showReview(r) {
  $('list').innerHTML = `<div class="more-pad"><div class="row-end top"><p class="lead">A plain-English summary of this update for the monthly report. Edit it here before you copy it.</p>
    <button class="btn pri" id="rv-copy">Copy review</button></div><textarea class="review" id="rv" spellcheck="true">${esc(r.text)}</textarea></div>`;
  const rv = $('rv'), fit = () => { rv.style.height = 'auto'; rv.style.height = rv.scrollHeight + 4 + 'px'; };
  fit(); rv.addEventListener('input', fit);
  $('rv-copy').onclick = async () => { await api().copy(rv.value); toast('Copied the review'); };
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
    ${(S.data.uses_baseline || []).includes(c.n) ? baseBox(S.data) : ''}
    ${c.status === 'fail' ? `<div><h3>Why it matters</h3><p>${esc(c.why)}</p></div><div><h3>How to fix it</h3><div class="fix">${esc(c.fix)}</div></div>` : ''}
    ${c.gantt ? `<div><h3>Where it is</h3>${gantt(c.gantt)}${c.key ? `<p class="legend" style="margin-top:8px">${esc(c.key)}</p>` : ''}</div>` : ''}
    ${rows ? `<div><h3>${c.status === 'fail' ? 'Activities to look at' : 'Activities'} (${c.rows.length})</h3><ul class="rows">${rows}</ul>${c.rows.length > 8 ? `<p class="more">and ${c.rows.length - 8} more in the Excel report</p>` : ''}</div>` : ''}`;
  wireBase($('rail'));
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
document.querySelectorAll('#tabs a').forEach((a) => { a.onclick = () => { S.tab = a.dataset.t; setTab(); renderList(false); }; a.onkeydown = (e) => { if (e.key === 'Enter') a.click(); }; });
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
  if (st.first) { Intro.play(() => Tour.welcome()); api().toured(); }
  if (st.start) load(Promise.resolve(st.start));
  else if (new URLSearchParams(location.search).has('sample')) load(api().open_sample());
}
// Start once Python's side is really there, however long that takes, and try again if the first call fails
(function boot() {
  if (typeof Tour === 'undefined' || (inApp && !bridge())) { setTimeout(boot, 50); return; }
  start().then(() => { window.appReady = true; window.appReadyAt = Date.now(); }).catch((e) => { console.error(e); start.done = false; setTimeout(boot, 500); });
})();
