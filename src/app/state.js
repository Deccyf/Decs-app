/* ===== app: state, views, events =====
   What the app holds and how it is kept: the seed it starts from, the figures
   (S) and what is on screen (ui), saving to the phone, every change going
   through commit() so it is saved, redrawn and can be undone, and the pay
   schedule worked out once per change. The files after this one draw the
   screens (screens/), handle what is typed and pressed (events.js), and start
   it all up (boot.js). */
const SEED = (() => { try { return JSON.parse(document.getElementById('seed').textContent); } catch (e) { return { money: {}, pay: {} }; } })();
const KEY = SEED.storageKey || 'decs-stuff-v1';
const THEME_KEY = KEY + ':theme';
const PAY_ONLY = !!SEED.payOnly;
const SUN = SEED.sundayLabel || 'Sunday premium';
const BACKUP_NAME = SEED.backupName || 'decs-tracker';      // what a downloaded backup file is called
const clone = o => JSON.parse(JSON.stringify(o));
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
// an "Every period" line that is really the London weighting
const isLondonLine = f => /london/i.test(String(f.name || '')) && f.treatment === 'Allowance';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let S, storageOK = true, tab = 'home', theme = 'auto';
const ui = { payday: null, openYears: {}, showAllMonths: false, editBills: false, editDebts: false, editFixed: false,
  editJobs: false, editGoals: false, moneyTab: 'now', moreTab: 'lists', payAll: false, showFlowOpts: false, flowPeriods: 4, set: 'Base Set', search: '', open: {},
  game: { name: '', date: null, notes: '' }, wifi: { room: '', live: null, last: null, err: '' } };

/* ---------- storage ---------- */
function probeStorage() { try { localStorage.setItem('__p', '1'); localStorage.removeItem('__p'); return true; } catch (e) { return false; } }
/* Reading does not depend on writing: a phone out of space still has the
   figures it saved, and showing an empty app over them looked like they had
   gone. Anything stored that cannot be read is kept to one side rather than
   saved over with the defaults on the way in. */
let unreadable = false;
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { }
  if (raw && !encBlob(raw)) {
    try { const o = JSON.parse(raw); if (o && o.pay && o.money) return o; } catch (e) { }
    // if even that cannot be written, nothing is saved at all this session, so it cannot be lost
    try { localStorage.setItem(KEY + ':unreadable', raw); } catch (e) { saveFrozen = true; }
    unreadable = true;
  }
  return clone(SEED);
}
/* Encryption is async, so writes are queued rather than fired off in parallel —
   the snapshot is taken synchronously so they still land in the right order. */
/* localStorage is best-effort: a browser short of space is allowed to throw it
   away, and iOS clears it for sites left unopened for a week. Asking for
   persistent storage takes this app off that list. It can be refused, so it is
   never the only line of defence — that is what the backup nudge is for. */
let storagePersisted = null;
async function askPersist() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return null;
    storagePersisted = await navigator.storage.persisted() || await navigator.storage.persist();
  } catch (e) { storagePersisted = null; }
  return storagePersisted;
}

/* A failed save is said once, and every later save still tries: space freed
   up later means the next change is kept, rather than none for the rest of
   the session. And with no key in hand, nothing is written over data that is
   encrypted — that is another copy of the app having turned the PIN on, and
   saving here would put the figures back on the device in the clear. */
let saveChain = Promise.resolve(), plainOK = false, saveFrozen = false;
const sealed = () => { try { return String(localStorage.getItem(KEY) || '').startsWith('{"decsEnc"'); } catch (e) { return false; } };
function save(json) {
  if (saveFrozen) return saveChain;
  const snapshot = json || JSON.stringify(S);
  saveChain = saveChain.then(async () => {
    try {
      if (!cryptoKey && !plainOK && sealed()) { location.reload(); return; }
      localStorage.setItem(KEY, cryptoKey ? await sealText(snapshot) : snapshot);
      storageOK = true;
    } catch (e) {
      if (storageOK) toast('Could not save on this device — it may be out of space');
      storageOK = false;
    }
  });
  return saveChain;
}
function setPath(o, p, v) {
  const ks = p.split('.'); const last = ks.pop();
  const t = ks.reduce((a, k) => (a && typeof a === 'object' ? (a[k] = a[k] || {}) : null), o);
  if (t) t[last] = v;
}
/* Save at once; redraw a tick later. A change event fires before the browser
   has moved focus on a Tab, so redrawing inside the handler rebuilt the view
   under a focus move that then landed on a detached element. Deferring lets
   the move finish, and the redraw then finds and keeps the new field. */
let renderQueued = false;
/* A mouse press on a button straight after typing blurs the field, the change
   commits, and a redraw between the press and the release replaced the button
   under the pointer, so the click never happened. The redraw waits for the
   release instead (touch never gets here: its blur comes after the tap). */
let pointerHeld = false, renderWaiting = false;
document.addEventListener('pointerdown', () => { pointerHeld = true; }, true);
const letGo = () => { pointerHeld = false; if (renderWaiting) { renderWaiting = false; setTimeout(render, 0); } };
document.addEventListener('pointerup', letGo, true);
document.addEventListener('pointercancel', letGo, true);
function commit(label) {
  const json = historyPush(label);
  save(json);
  // an Undo still showing from an earlier toast would now undo this instead
  const t = $('#toast'); if (t && t.querySelector('button')) t.classList.remove('show');
  if (renderQueued) return;
  renderQueued = true;
  setTimeout(() => {
    renderQueued = false;
    if (!pointerHeld) { render(); return; }
    renderWaiting = true;
    setTimeout(() => { if (renderWaiting) { renderWaiting = false; pointerHeld = false; render(); } }, 1500);
  }, 0);
}
/* Something has just gone: say so, with the way back right there. */
function removed(what) { commit(`removing ${what}`); toast(`Removed ${what}`, UNDO); }
/* By identity, not index: a confirm dialog can sit open while the list changes under it. */
function drop(list, item) { const i = list.indexOf(item); if (i >= 0) list.splice(i, 1); }
const UNDO = { label: 'Undo', act: 'undo' };

/* ---------- undo ----------
   Every change goes through commit(), so that is the one place to remember what
   the data looked like a moment before. Undo puts that whole picture back — a
   removed bill, a mistyped balance, a reset, a backup restored over the top —
   and redo takes it forward again. The history is a short list of snapshots
   kept in memory: it is gone when the app is closed, and none of it is ever
   written to the device, so a PIN-locked app leaves no unencrypted trail. */
const UNDO_MAX = 40;
const hist = { past: [], future: [], mark: null };
function historyMark() { hist.mark = JSON.stringify(S); }
function historyPush(label) {
  const now = JSON.stringify(S);
  if (hist.mark !== null && now !== hist.mark) {
    hist.past.push({ json: hist.mark, label: label || 'the last change', tab, sec: ui.moneyTab, more: ui.moreTab });
    if (hist.past.length > UNDO_MAX) hist.past.shift();
    hist.future = [];
  }
  hist.mark = now;
  return now;
}
function historyStep(from, to) {
  const e = from.pop();
  if (!e) return null;
  to.push({ json: JSON.stringify(S), label: e.label, tab: e.tab, sec: e.sec, more: e.more });
  // downloading a backup happened, whatever is undone; and the bank links are settings, which undo never unlinks or relinks
  const backupOn = S.backupOn, feeds = S.feeds;
  S = JSON.parse(e.json); S.backupOn = backupOn; S.feeds = feeds; normalize();
  historyMark();
  save(hist.mark);
  tab = e.tab; if (e.sec) ui.moneyTab = e.sec; if (e.more) ui.moreTab = e.more;   // show the thing that just came back
  render();
  return e;
}
function undo() { const e = historyStep(hist.past, hist.future); if (e) toast(`Undone: ${e.label}`, { label: 'Redo', act: 'redo' }); }
function redo() { const e = historyStep(hist.future, hist.past); if (e) toast(`Redone: ${e.label}`, UNDO); }
const flowOpt = () => ({ shift: S.money.dueShift, bankHols: !!S.money.bankHols });
/* The pay schedule is the heaviest sum in the app, and Home, Pay and Money all
   want it on every redraw — ticking a card, opening a year — though it can only
   change when the pay settings or the date do. */
let payMemo = { key: '', val: null };
/* The money figures, with each month's take-home off the pay schedule for any
   month whose earnings were not typed. */
const moneyCalcNow = opt => C.moneyCalc(S.money, null, opt, C.monthPay(payCalcNow()));
function payCalcNow() {
  const key = C.today() + JSON.stringify(S.pay);
  if (key !== payMemo.key) payMemo = { key, val: C.payCalc(S.pay) };
  return payMemo.val;
}
