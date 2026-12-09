
const TABS = [
  { k: 'home', l: 'Home', d: 'M3 10.6 12 3.4l9 7.2M5.6 9.4V20a1 1 0 0 0 1 1h10.8a1 1 0 0 0 1-1V9.4' },
  { k: 'pay', l: 'Pay', d: 'M3 8a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2M3 8v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-1M3 8h14M21 10v6h-3.5a3 3 0 0 1 0-6H21Z' },
  { k: 'money', l: 'Money', d: 'M3 20h18M7 20v-5.5M12 20V8M17 20v-9' },
  { k: 'lists', l: 'Lists', d: 'M10 6.5h10M10 12h10M10 17.5h10M3.5 6.3l1.2 1.2 2.3-2.4M3.5 11.8l1.2 1.2 2.3-2.4M3.5 17.3l1.2 1.2 2.3-2.4' },
  { k: 'wifi', l: 'Wi-Fi', d: 'M2.5 9a14 14 0 0 1 19 0M5.6 12.4a9.6 9.6 0 0 1 12.8 0M8.8 15.8a5 5 0 0 1 6.4 0M12 19.4h.01' },
  { k: 'games', l: 'Games', d: 'M7.5 12h3.2M9.1 10.4v3.2M15.4 11.3h.01M17.9 13.2h.01M8.6 6.2h6.8a5.4 5.4 0 0 1 5.3 6.4l-.8 4.1a2.9 2.9 0 0 1-5 1.5l-.9-1a2 2 0 0 0-1.5-.7h-1a2 2 0 0 0-1.5.7l-.9 1a2.9 2.9 0 0 1-5-1.5l-.8-4.1a5.4 5.4 0 0 1 5.3-6.4Z' }
];
const svg = (d, w) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w || 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
/* ---------- render ----------
   Every change redraws the whole view, which destroys whatever had focus. Tab
   from a bill's name to its amount and the change event fires, the view is
   rebuilt, and the field you were moving into is gone from under you. So the
   focused field is remembered by what it edits and the caret put back. */
function rememberFocus() {
  const el = document.activeElement, view = $('#view');
  if (!el || !view || !view.contains(el)) return null;
  const sel = el.dataset.set ? `[data-set="${CSS.escape(el.dataset.set)}"]`
    : el.dataset.hours ? `[data-hours="${el.dataset.hours}"][data-payday="${el.dataset.payday}"]`
    : el.id ? `#${CSS.escape(el.id)}` : null;
  if (!sel) return null;
  let start = null, end = null;
  try { start = el.selectionStart; end = el.selectionEnd; } catch (e) { }   // number inputs refuse
  return { sel, start, end };
}
function restoreFocus(f) {
  if (!f) return;
  const el = $('#view ' + f.sel); if (!el) return;
  el.focus({ preventScroll: true });
  if (f.start !== null && f.start !== undefined) { try { el.setSelectionRange(f.start, f.end); } catch (e) { } }
}
/* The bottom bar is a tab list, so it behaves like one from a keyboard or a
   screen reader: Tab reaches it once, on the tab in use, and the arrow keys
   (Home and End too) move along it and open the tab they land on. */
function buildTabs() {
  const n = $('#tabs');
  n.innerHTML = TABS.map(t => `<button role="tab" data-act="tab" data-tab="${t.k}" aria-selected="false" aria-controls="view" tabindex="-1">${svg(t.d)}<span>${t.l}</span></button>`).join('');
  n.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: 'first', End: 'last' }[e.key];
    const list = [...n.querySelectorAll('[role="tab"]')], at = list.indexOf(document.activeElement);
    if (step === undefined || at < 0 || !S) return;
    e.preventDefault();
    const to = step === 'first' ? 0 : step === 'last' ? list.length - 1 : (at + step + list.length) % list.length;
    tab = list[to].dataset.tab; render(false); list[to].focus();
  });
}
function render(keepScroll = true) {
  const y = window.scrollY, focus = rememberFocus();
  let v;
  try { v = VIEWS[tab](); } catch (err) {
    console.error(err);
    v = { title: 'Something broke', sub: '', html: `<div class="card"><h2>That view wouldn't draw</h2>
      <div class="muted">Usually a backup with something missing in it. Your data is untouched — download it, then reset and restore.</div>
      <pre class="mono small errpre">${esc(String(err && err.message || err))}</pre>
      <div class="btnrow"><button class="btn" data-act="export">Download backup</button>${PAY_ONLY
        ? (tab === 'pay' ? '' : '<button class="btn ghost" data-act="tab" data-tab="pay">Back to pay</button>')
        : '<button class="btn ghost" data-act="tab" data-tab="home">Back to Home</button>'}
      <button class="btn danger" data-act="reset">Reset everything</button></div></div>` };
  }
  $('#title').textContent = v.title; $('#sub').textContent = v.sub || ''; $('#view').innerHTML = v.html;
  // Settings is not in the bar, so while it is open Home keeps the bar's one tab stop
  const inBar = TABS.some(t => t.k === tab);
  document.querySelectorAll('.tabs button').forEach((b, i) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.tabIndex = on || (!inBar && i === 0) ? 0 : -1;
  });
  $('#settingsBtn').classList.toggle('on', tab === 'settings');
  // with no bar to go back by, the gear is also the way out of Settings
  $('#settingsBtn').setAttribute('aria-label', PAY_ONLY && tab === 'settings' ? 'Back to pay' : 'Settings');
  const u = $('#undoBtn'), last = hist.past[hist.past.length - 1];
  u.hidden = !last;
  u.setAttribute('aria-label', last ? `Undo ${last.label}` : 'Undo');
  u.title = last ? `Undo ${last.label}` : '';
  chartData = v.chart || null;
  drawChart();
  window.scrollTo(0, keepScroll ? y : 0);
  restoreFocus(focus);
}

/* Each tab's screen: a function returning its title, the line under it, and
   its html — and the History chart's figures, where there is a chart. */
const VIEWS = { home: homeView, pay: payView, money: moneyView, lists: listsView, wifi: wifiView, games: gamesView, settings: settingsView };
