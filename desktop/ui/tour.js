// The first-run walkthrough. It runs on the sample schedule and points at the real screen, so people learn by doing.
// Shown once, the first time Keystone opens. "Take the tour" in the sidebar brings it back.
'use strict';
const Tour = (() => {
  const row = (n) => document.querySelector(`#list tbody tr[data-n="${n}"]`);
  const tab = (t) => document.querySelector(`#tabs a[data-t="${t}"]`);
  // at: what to light up. click: the person clicks it to go on (Next does it for them).
  const STEPS = [
    { at: () => document.querySelector('.head'), h: 'Start with the score', p: 'This is a sample building project. Each block in the strip is one check: green passed, red needs work.' },
    { at: () => row(5), click: true, h: 'Click a red one', p: 'Failing checks sit at the top of the list. Try Hard constraints.', before: () => { S.filter = 'all'; S.tab = 'checks'; setTab(); if (!row(5)) renderList(false); } },
    { at: () => $('rail'), h: 'See exactly what to fix', p: 'Why it matters, how to fix it, and the activities causing it. No hunting through P6.' },
    { at: () => tab('cmp'), click: true, h: 'Now see what moved', p: 'Open next month\'s file and Keystone compares the two. Click Since last update.' },
    { at: () => $('list'), h: 'Good news and bad news', p: 'How far the finish date moved, what got fixed and what\'s new since last time.' },
    { at: () => tab('fix'), click: true, h: 'Hand out the work', p: 'Nobody reads the whole list. Click Fix lists to split it up.' },
    { at: () => $('list'), h: 'A list for each lead', p: 'Everyone gets only their own activities. Copy one into an email, or save them all to Excel.' },
    { at: () => $('open2'), last: true, h: 'Your turn', p: 'In Primavera P6, choose File, then Export, and pick XER. Open that file here, or drop it anywhere on this window.' },
  ];
  let i = -1, box = null, spot = null, timer = 0;

  function build() {
    if (box) return;
    spot = document.createElement('div'); spot.className = 'spot'; spot.hidden = true;
    box = document.createElement('div'); box.className = 'glass coach'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'coach-h');
    document.body.append(spot, box);
    document.addEventListener('click', guard, true);
    document.addEventListener('keydown', keys, true);
    addEventListener('resize', place);
    timer = setInterval(place, 250); // the screen fills in as the checks run, so keep the light on its target
  }
  function end() {
    clearInterval(timer);
    document.removeEventListener('click', guard, true); document.removeEventListener('keydown', keys, true); removeEventListener('resize', place);
    spot?.remove(); box?.remove(); spot = box = null; i = -1;
  }

  function welcome() {
    build(); i = -1; box.classList.add('mid'); spot.hidden = false; spot.classList.add('all');
    box.innerHTML = `<h2 id="coach-h">Your first schedule check takes a minute</h2>
      <p>We'll open a sample project together. You'll find what's wrong with it, see how to fix it, and split the work between your team.</p>
      <div class="coach-row"><button class="btn pri" data-go="start">Show me</button><button class="link" data-go="skip">Skip, I know my way around</button></div>`;
    box.querySelector('.pri').focus();
  }
  async function start() {
    build(); S.filter = 'all'; S.tab = 'checks';
    document.querySelectorAll('#filters li').forEach((x) => x.classList.toggle('on', x.dataset.f === 'all'));
    setTab();
    await load(api().open_sample(), 'the sample');
    if (!S.data) { end(); return; }
    go(0);
  }
  function go(n) {
    if (!box) return;
    if (n >= STEPS.length) { end(); return; }
    i = Math.max(0, n);
    const s = STEPS[i]; s.before?.();
    box.classList.remove('mid'); spot.classList.remove('all'); spot.hidden = false;
    s.at()?.scrollIntoView({ block: 'nearest' });
    box.innerHTML = `<div class="strip" aria-hidden="true">${STEPS.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
      <h2 id="coach-h">${esc(s.h)}</h2><p>${esc(s.p)}</p>
      <div class="coach-row">${s.last ? '<button class="btn pri" data-go="open">Open my schedule</button><button class="link" data-go="skip">Look around the sample</button>'
        : `<button class="btn pri" data-go="next">${s.click ? 'Do it for me' : 'Next'}</button>${i ? '<button class="link" data-go="back">Back</button>' : ''}<button class="link end" data-go="skip">Skip the tour</button>`}</div>
      <span class="coach-n">Step ${i + 1} of ${STEPS.length}</span>`;
    place(); box.querySelector('.pri').focus({ preventScroll: true });
  }
  function next() {
    const s = STEPS[i];
    if (s.click) s.at()?.click(); // the click itself moves on, below
    else go(i + 1);
  }

  // While the tour is on, only its card and the lit-up part answer clicks.
  function guard(e) {
    const b = e.target.closest('[data-go]');
    if (b && box.contains(b)) {
      e.preventDefault(); e.stopPropagation();
      const g = b.dataset.go;
      if (g === 'start') start(); else if (g === 'next') next(); else if (g === 'back') go(back()); else { end(); if (g === 'open') $('open2').click(); }
      return;
    }
    const s = STEPS[i], at = s && s.at();
    if (s && s.click && at && at.contains(e.target)) { setTimeout(() => go(i + 1), 60); return; }
    e.preventDefault(); e.stopPropagation();
  }
  function back() {
    if (i === 4 || i === 6) { S.tab = i === 4 ? 'checks' : 'cmp'; setTab(); renderList(false); }
    return i - 1;
  }
  function keys(e) {
    if (e.key === 'Escape') { e.preventDefault(); end(); return; }
    if (e.key === 'Tab') { // keep the keyboard inside the card
      const f = [...box.querySelectorAll('button')], k = f.indexOf(document.activeElement);
      e.preventDefault(); f[(k + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    }
  }

  function place() {
    if (!box || i < 0) return;
    const at = STEPS[i].at(); if (!at) return;
    const r = at.getBoundingClientRect(), pad = 6, W = innerWidth, H = innerHeight;
    const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad), w = Math.min(W - 4, r.right + pad) - x, h = Math.min(H - 4, r.bottom + pad) - y;
    Object.assign(spot.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    const cw = box.offsetWidth, ch = box.offsetHeight, gap = 14, clampX = (v) => Math.max(14, Math.min(W - cw - 14, v)), clampY = (v) => Math.max(14, Math.min(H - ch - 14, v));
    let left, top;
    if (y + h + gap + ch < H) { left = clampX(x + Math.min(40, w / 2)); top = y + h + gap; }        // below
    else if (x - gap - cw > 0) { left = x - gap - cw; top = clampY(y + 40); }                        // left of it
    else if (y - gap - ch > 0) { left = clampX(x + 40); top = y - gap - ch; }                        // above
    else { left = clampX(x + w - cw - 24); top = clampY(y + h - ch - 24); }                          // inside its corner
    box.style.left = left + 'px'; box.style.top = top + 'px';
  }
  return { welcome, start, next, end, get step() { return i; }, get steps() { return STEPS.length; }, get open() { return !!box; } };
})();
$('tour').onclick = () => Tour.start();
