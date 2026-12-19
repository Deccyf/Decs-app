/* ===== events =====
   Everything typed or pressed comes through here: a button names what it does
   in data-act, a box names what it edits in data-set. The actions themselves
   live with the screen they belong to; the few below belong to no one screen. */
/* undefined means "could not read that" — a lone minus sign, 9e999 — which is
   not the same as a box cleared on purpose, and must not wipe the figure. */
function parseInput(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.type === 'number') {
    if (el.validity && el.validity.badInput) return undefined;
    if (el.value === '') return null;
    const v = parseFloat(el.value);
    if (!isFinite(v)) return undefined;
    // 4.1 / 100 is 0.040999999999999995 in binary, which is what would get stored
    return el.dataset.kind === 'pct' ? Math.round(v * 1e4) / 1e6 : v;
  }
  return el.value === '' ? null : el.value;
}

/* Buttons that belong to no one screen. */
const APP_ACTIONS = {
  tab(d) {
    // a pay-only app is one screen and its settings: the gear opens them and, pressed again, goes back
    tab = !PAY_ONLY ? d.tab : d.tab === 'settings' && tab !== 'settings' ? 'settings' : 'pay';
    if (d.sec) ui.moneyTab = d.sec;
    if (d.payday) { ui.payday = d.payday; ui.openYears[d.payday.slice(0, 4)] = true; }   // land on the one being asked about
    render(false);
  },
  undo() { undo(); },
  redo() { redo(); },
  toggle(d) { ui[d.key] = !ui[d.key]; render(); },
  sign(d, t) {
    const wrap = t.closest('.signed'), el = wrap && wrap.querySelector('input');
    if (!el) return;
    const raw = el.value.trim();
    if (raw === '' || !isFinite(parseFloat(raw))) { el.focus(); toast('Type the amount first, then tap ±'); return; }
    setPath(S, el.dataset.set, -parseFloat(raw));
    if (el.dataset.set === 'money.balance') balanceFixed();
    commit('flipping the sign');
  },
};
const ACTIONS = Object.assign(Object.create(null), APP_ACTIONS, PAY_ACTIONS, MONEY_ACTIONS, LISTS_ACTIONS, WIFI_ACTIONS, GAMES_ACTIONS, MORE_ACTIONS, SETTINGS_ACTIONS, FEED_ACTIONS);
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, d = t.dataset;
  if (!S && a !== 'forgotPin') return;                 // still locked; nothing to act on
  // the second click of a double-click lands on whatever slid up under the pointer
  if (e.detail > 1 && a.startsWith('del')) return;
  const run = ACTIONS[a];
  if (run) await run(d, t);
});
/* What a field is called, for "Undo changing Buffer to keep back". */
function fieldLabel(el) {
  const f = el.closest('.field, .switch, label'), l = f && f.querySelector('label, .sl b, b');
  const txt = (l && l.textContent || el.getAttribute('aria-label') || '').trim();
  return txt ? `changing ${txt}` : 'the last edit';
}
/* A date typed on a keyboard fires change at every digit that leaves a whole
   date behind it — 0002, then 0020, then 0202 on the way to 2026 — and each
   one redrew the page, which put the caret back at the start of the box: on a
   computer a date could not be typed past its first part, and the year 0002
   was saved on the way. While keys are going into a date or month box its
   change waits for the box to be left, or for Enter. A date picked from a
   calendar has no keys behind it, so it still lands at once, as on a phone. */
let dateKeys = null, dateWaiting = null;
const isDateBox = el => !!el && el.tagName === 'INPUT' && (el.type === 'date' || el.type === 'month');
const dateSettle = el => { dateKeys = dateWaiting = null; el.dispatchEvent(new Event('change', { bubbles: true })); };
document.addEventListener('keydown', e => {
  const el = e.target;
  if (!isDateBox(el) || e.key === 'Tab') return;
  if (e.key === 'Enter') { if (dateWaiting === el) dateSettle(el); return; }
  dateKeys = el;
}, true);
document.addEventListener('pointerdown', e => { if (dateKeys === e.target && dateWaiting !== e.target) dateKeys = null; }, true);
document.addEventListener('focusout', e => {
  const el = e.target;
  if (dateKeys !== el && dateWaiting !== el) return;
  // the caret stepping from the day to the month is a blur and a focus as well, so look once it has settled
  setTimeout(() => {
    if (document.activeElement === el) return;
    if (dateWaiting === el) dateSettle(el); else if (dateKeys === el) dateKeys = null;
  }, 0);
}, true);
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'importFile') { if (el.files[0]) importBackup(el.files[0]); el.value = ''; return; }
  if (feedChanged(el)) return;                         // the Bank feeds card: settings, not figures
  if (isDateBox(el) && dateKeys === el) { dateWaiting = el; return; }      // still being typed: see above
  if (el.dataset.hours) {
    // a lone "-" or "1e" reads as an empty box: that is not the same as clearing it, and must not wipe the hours
    const hv = parseInput(el);
    if (hv === undefined) { toast("That isn't a number — left as it was"); render(); return; }
    const h = S.pay.hours[el.dataset.payday] = S.pay.hours[el.dataset.payday] || {};
    h[el.dataset.hours] = Math.max(0, C.r2(hv || 0));
    if (!h.ot && !h.sun) delete S.pay.hours[el.dataset.payday];
    commit('the hours'); return;
  }
  /* A pay rise typed as a percentage: worked into the new salary and London
     weighting from the figures in force before it, which is what is stored. */
  if (el.dataset.risePct !== undefined) {
    const i = +el.dataset.risePct, r = S.pay.rises[i], v = parseInput(el);
    if (!r) return;
    if (v === undefined) { toast("That isn't a number — left as it was"); render(); return; }
    if (v === null) { render(); return; }                // clearing it leaves the figures it made
    const before = C.payBefore(S.pay, r.from, i);
    if (!(before.salary > 0)) { toast('Put your salary in under Your pay first'); render(); return; }
    r.salary = Math.round(before.salary * (1 + v / 100));     // a pay scale is whole pounds: 3.6% on £41,200 is paid as £42,683, not £42,683.20
    if (before.london > 0) r.london = C.r2(before.london * (1 + v / 100));
    commit('the pay rise');
    return;
  }
  let val = el.dataset.set ? parseInput(el) : null;
  // a figure the keyboard could not make sense of, or a date that must be there, is refused rather than wiped
  if (el.dataset.set && (val === undefined || (val === null && el.required))) {
    toast(val === undefined ? "That isn't a number — left as it was" : 'That needs a date — left as it was'); render(); return;
  }
  // a date box will take the year 0002, or 20266: whole dates, but not ones any sum here can be worked from
  if (val !== null && el.dataset.set && ((el.type === 'date' && !C.isDate(val)) || (el.type === 'month' && !C.isMonth(val)))) {
    toast("That date is out of range — left as it was"); render(); return;
  }
  // the day a bill leaves is a whole day of the month: 45 is kept as the 31st, which is how the dates treat it anyway
  if (val !== null && /^money\.bills\.\d+\.dueDay$/.test(el.dataset.set || '')) val = Math.round(val) >= 1 ? Math.min(Math.round(val), 31) : null;
  const amt = el.dataset.set && el.dataset.set.match(/^money\.bills\.(\d+)\.amount$/);
  if (amt) { billAmountChanged(+amt[1], val); return; }
  if (el.dataset.set) {
    /* New terms apply from today. Without this, typing the new rate when a fix
       ends re-ran the whole carry since the statement at that rate, and moved
       a mortgage by thousands for months already paid at the old one. A blank
       APR being filled in is different: that was never a rate, just a missing
       one, so it reworks the carry from the statement, which is the honest
       figure. A new repayment is new terms either way: the months already
       paid went out at the old amount, rate or no rate. */
    const dt = el.dataset.set.match(/^money\.debts\.(\d+)\.(apr|repayment)$/);
    const dtd = dt && S.money.debts[+dt[1]];
    if (dtd) { const now = C.debtNow(dtd, S.money, C.today(), flowOpt());
      if (now.carried && !(dt[2] === 'apr' && now.noRate)) { dtd.balance = now.balance; dtd.balanceOn = C.today(); } }
    setPath(S, el.dataset.set, val);
    if (el.dataset.set === 'money.balance') balanceTyped();        // stamped, so a stale figure is obvious
    // a card figure typed while the card is linked stands until the card shows the payment
    if (el.dataset.set === 'money.amex') { S.money.amexUndo = null; feedHoldCard(); }
    // saying when a bill changes price is knowing its price now: the first check is next time round
    const rv = el.dataset.set.match(/^money\.bills\.(\d+)\.review$/);
    if (rv && S.money.bills[+rv[1]]) S.money.bills[+rv[1]].reviewedOn = C.mkey(C.today());
    // a debt balance is read off a statement, so stamp the day it was true
    const db = el.dataset.set.match(/^money\.debts\.(\d+)\.balance$/);
    if (db && S.money.debts[+db[1]]) S.money.debts[+db[1]].balanceOn = C.today();
    // a new rate answers a fixed term that has run out; the end date is then typed afresh
    const dr = el.dataset.set.match(/^money\.debts\.(\d+)\.apr$/);
    const dd = dr && S.money.debts[+dr[1]];
    if (dd && dd.rateEnds && dd.rateEnds <= C.mkey(C.today())) dd.rateEnds = null;
    commit(fieldLabel(el));
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'search') { ui.search = e.target.value; const l = $('#ticklist'); if (l) l.innerHTML = tickList(); return; }
  // a half-typed game survives the page being redrawn by an edit somewhere else on it
  const gk = { g_name: 'name', g_date: 'date', g_notes: 'notes' }[e.target.id];
  if (gk) ui.game[gk] = e.target.value;
  if (e.target.id === 'w_room') ui.wifi.room = e.target.value;
});
/* Another copy of the app, in another tab, has saved. This one is out of date
   now: its next save would undo that change, or — if the other copy has just
   turned the PIN on — put the figures back on the device in the clear. */
addEventListener('storage', e => { if (e.key === KEY) location.reload(); });
document.addEventListener('toggle', e => { if (e.target.dataset && e.target.dataset.key) ui.open[e.target.dataset.key] = e.target.open; }, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'g_name') { e.preventDefault(); $('#g_notes').focus(); return; }
  if (e.key === 'Enter' && e.target.id === 'w_room') { e.preventDefault(); runWifiTest(); return; }
  // Ctrl/Cmd+Z undoes, with Shift (or Ctrl+Y) redoes — but inside a field that is the browser's to handle
  if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zyZY]$/.test(e.key)) {
    if (!S || $('#dlg').open || typing(e.target)) return;
    e.preventDefault();
    if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo();
  }
});
const typing = el => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA'
  || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(el.type)));
addEventListener('scroll', () => { $('#hdr').classList.toggle('stuck', window.scrollY > 4); }, { passive: true });
let rt;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(drawChart, 150); });
/* Left open overnight, or resumed from the background, the figures would still
   be yesterday's. Redraw whenever the day actually turns over. */
let lastDay = null;
function dayWatch() { if (!S) return; const d = C.today(); if (d !== lastDay) { lastDay = d; render(); } }
const AUTOLOCK_MS = 5 * 60 * 1000;
let hiddenAt = 0;
/* With a PIN set, the figures are covered the moment the app goes to the
   background, so the picture the phone keeps for its app switcher shows
   nothing — as far as the phone gives the page time to do it — and nor does
   the moment before the lock screen comes back. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (dateWaiting) dateSettle(dateWaiting);            // a date typed but not yet left: take it before the app goes away
    hiddenAt = Date.now(); if (pinIsSet()) document.body.classList.add('veiled'); return;
  }
  // away long enough with a PIN set: reload so the lock screen comes back
  if (pinIsSet() && hiddenAt && Date.now() - hiddenAt > AUTOLOCK_MS) { location.reload(); return; }
  document.body.classList.remove('veiled');
  dayWatch();
  feedWake(true);                                      // back from the bank's page, or just back: read what is due
});
addEventListener('focus', dayWatch);
addEventListener('focus', () => feedWake(true));
setInterval(dayWatch, 60000);
setInterval(() => feedWake(false), 60000);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (theme === 'auto') { applyTheme(); drawChart(); } });
