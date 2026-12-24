// Stands in for the Windows side of Keystone. Files stay in this tab's memory and are gone when it closes.
import * as E from './engine.js';
import { toXLSX } from '../js/xlsx.js';
import { reword, download, pick as choose, XLSX } from './inside.js';

reword([[/$^/, '']]); // no folder links here: the browser downloads the file

const files = new Map(), bases = new Map(), seen = []; // seen: one analysis per file opened
let current = null, recent = [], theme = 'dark', n = 0;
const strip = ({ codes, tasks, ...d }) => d;
const fail = (e, name) => ({ error: `${name} doesn't look like a P6 .xer export.${/doesn't look like/.test(e.message) ? '' : ` ${e.message}`}` });
const keep = (name, bytes) => { for (const f of files.values()) if (f.name === name && f.bytes.length === bytes.length && f.bytes.every((b, i) => b === bytes[i])) return f; const f = { key: `file${++n}`, name, bytes }; files.set(f.key, f); return f; };
const fetchFile = async (path) => { const r = await fetch(path); if (!r.ok) throw new Error('The sample could not be loaded.'); return keep(path.split('/').pop(), new Uint8Array(await r.arrayBuffer())); };
const history = (a) => seen.filter((x) => E.sameProject(x.codes, a.codes)).sort((x, y) => (x.stats.data_date < y.stats.data_date ? -1 : 1));
const remember = (a) => { const i = seen.findIndex((x) => x.stats.data_date === a.stats.data_date && E.sameProject(x.codes, a.codes)); if (i >= 0) seen.splice(i, 1); seen.push(a); };
const previous = (a) => history(a).filter((x) => x.stats.data_date < a.stats.data_date).pop() || null;
const baseOf = (a) => { for (const [codes, f] of bases) if (E.sameProject(codes, a.codes)) return f; return null; };

function openFile(f, id) {
  let d;
  try { d = E.analyze(f, id); const b = baseOf(d); if (b) d = E.analyze(f, id, b); } catch (e) { return fail(e, f.name); }
  current = d; remember(d);
  recent = [{ path: f.key, name: d.project, activities: d.stats.activities }, ...recent.filter((r) => r.path !== f.key)].slice(0, 6);
  const p = previous(d);
  return { ...strip(d), recent, updates: history(d).length, previous: p ? { file: p.file, data_date: p.stats.data_date } : null };
}
const pick = async () => { const [f] = await choose('.xer'); return f ? keep(f.name, new Uint8Array(await f.arrayBuffer())) : null; };
const save = (name, sheets) => download(name, toXLSX(sheets), XLSX);
const stem = () => current.file.replace(/\.xer$/i, '');
function compareWith(f, given) {
  const d = current; let old;
  try { old = given || E.analyze(f, null, baseOf(d)); } catch (e) { return fail(e, f.name); }
  if (!E.sameProject(old.codes, d.codes)) return { error: `${old.file} looks like a different project (${old.project}): fewer than half the activity IDs match. Pick another update of ${d.project}.` };
  remember(old);
  return old.stats.data_date > d.stats.data_date ? E.compare(old, d) : E.compare(d, old);
}
const noFile = { error: 'Open a schedule first.' };

// on a phone the detail sits under the list, so go to it when a check is tapped
addEventListener('click', (e) => { if (innerWidth <= 1100 && e.target.closest('#list tr[data-n]')) document.getElementById('rail').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); });

window.pywebview = { api: {
  async get_state() { return { theme, system: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark', recent, start: await this.open_sample(), first: false }; },
  async toured() { return true; },
  async open_sample() {
    try { const old = await fetchFile('samples/riverside-community-center-2026-11.xer'); if (!seen.some((x) => x.path === old.key)) remember(E.analyze(old)); return openFile(await fetchFile('samples/riverside-community-center.xer')); } catch (e) { return { error: e.message }; }
  },
  async open_dialog() { const f = await pick(); return f && openFile(f); },
  async open_dropped(name, b64) { return openFile(keep(name, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))); },
  async open_path(key) { return openFile(files.get(key)); },
  async open_project(key, id) { return openFile(files.get(key), id); },
  async baseline_dialog() {
    const f = await pick(); if (!f) return null; if (!current) return noFile;
    let b; try { b = E.analyze(f); } catch (e) { return fail(e, f.name); }
    if (!E.sameProject(b.codes, current.codes)) return { error: `${f.name} doesn't look like a baseline of this project. Fewer than half the activity IDs match.` };
    for (const k of bases.keys()) if (E.sameProject(k, current.codes)) bases.delete(k);
    bases.set(current.codes, f); return openFile(files.get(current.path), current.project_id);
  },
  async clear_baseline() { for (const k of bases.keys()) if (E.sameProject(k, current.codes)) bases.delete(k); return openFile(files.get(current.path), current.project_id); },
  async compare() { if (!current) return noFile; const p = previous(current); return p ? compareWith(null, E.analyze(files.get(p.path), p.project_id, baseOf(current))) : { none: true }; },
  async compare_dialog() { const f = await pick(); return f && compareWith(f); },
  async trend() { return current ? E.trend(history(current), current.checks) : noFile; },
  async fixes() { return { areas: E.fixLists(current).map((a) => ({ ...a, text: E.fixText(current.project, a, current.stats.data_date) })) }; },
  async save_fixes() { return save(`${stem()} fix lists.xlsx`, E.fixSheets(current)); },
  async review() { const p = previous(current); return { text: E.review(current, p ? E.compare(current, E.analyze(files.get(p.path), p.project_id, baseOf(current))) : null) }; },
  async save_excel() { return save(`${stem()} health check.xlsx`, E.reportSheets(current)); },
  async copy(t) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } },
  async set_theme(t) { theme = t; return true; },
  async reveal() { return true; },
} };
