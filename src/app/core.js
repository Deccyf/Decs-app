/* ===== app: state, views, events ===== */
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
  editJobs: false, editGoals: false, moneyTab: 'now', showFlowOpts: false, flowPeriods: 4, set: 'Base Set', search: '', open: {},
  game: { name: '', date: null, notes: '' }, wifi: { room: '', live: null, last: null, err: '' } };

const TABS = [
  { k: 'home', l: 'Home', d: 'M3 10.6 12 3.4l9 7.2M5.6 9.4V20a1 1 0 0 0 1 1h10.8a1 1 0 0 0 1-1V9.4' },
  { k: 'pay', l: 'Pay', d: 'M3 8a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2M3 8v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-1M3 8h14M21 10v6h-3.5a3 3 0 0 1 0-6H21Z' },
  { k: 'money', l: 'Money', d: 'M3 20h18M7 20v-5.5M12 20V8M17 20v-9' },
  { k: 'lists', l: 'Lists', d: 'M10 6.5h10M10 12h10M10 17.5h10M3.5 6.3l1.2 1.2 2.3-2.4M3.5 11.8l1.2 1.2 2.3-2.4M3.5 17.3l1.2 1.2 2.3-2.4' },
  { k: 'wifi', l: 'Wi-Fi', d: 'M2.5 9a14 14 0 0 1 19 0M5.6 12.4a9.6 9.6 0 0 1 12.8 0M8.8 15.8a5 5 0 0 1 6.4 0M12 19.4h.01' },
  { k: 'games', l: 'Games', d: 'M7.5 12h3.2M9.1 10.4v3.2M15.4 11.3h.01M17.9 13.2h.01M8.6 6.2h6.8a5.4 5.4 0 0 1 5.3 6.4l-.8 4.1a2.9 2.9 0 0 1-5 1.5l-.9-1a2 2 0 0 0-1.5-.7h-1a2 2 0 0 0-1.5.7l-.9 1a2.9 2.9 0 0 1-5-1.5l-.8-4.1a5.4 5.4 0 0 1 5.3-6.4Z' }
];
const svg = (d, w) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w || 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

/* ---------- PIN lock ----------
   The data sits in localStorage, so a screen that merely hides the UI would be
   theatre — anything with devtools reads straight through it. The stored blob
   is encrypted instead: PBKDF2-SHA256 stretches the PIN into an AES-GCM key,
   and without the PIN there is nothing readable on the device.

   What this is for: someone picking up an unlocked phone. It is not proof
   against a determined attacker with the device and time — a short numeric PIN
   is only so many guesses, and PBKDF2 runs far faster on a GPU than a phone.
   Six digits is the floor for that reason. */
const CRYPTO_OK = !!(window.crypto && window.crypto.subtle);
const PBKDF2_ITERS = 310000;
// the iterations the key in hand was derived with, which is what the blob must say it was sealed at
let cryptoKey = null, cryptoSalt = null, cryptoIters = PBKDF2_ITERS;

const b64 = buf => {                       // chunked: spreading a big array blows the stack
  const a = new Uint8Array(buf); let out = '';
  for (let i = 0; i < a.length; i += 0x8000) out += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(out);
};
const unb64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));

async function deriveKey(pin, salt, iters) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iters || PBKDF2_ITERS, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function sealText(text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, new TextEncoder().encode(text));
  return JSON.stringify({ decsEnc: 1, iters: cryptoIters, salt: b64(cryptoSalt), iv: b64(iv), ct: b64(ct) });
}
async function openBlob(blob, pin) {
  const salt = unb64(blob.salt);
  const key = await deriveKey(pin, salt, blob.iters);
  // a wrong PIN fails the GCM tag check and throws, which is the whole point
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, key, unb64(blob.ct));
  return { text: new TextDecoder().decode(pt), key, salt };
}
function encBlob(raw) {
  if (!raw || raw[0] !== '{') return null;
  try { const o = JSON.parse(raw); return o && o.decsEnc && o.ct && o.iv && o.salt ? o : null; } catch (e) { return null; }
}
const pinIsSet = () => !!cryptoKey;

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

/* One reading a day. Correcting a typo an hour later replaces the reading
   rather than inventing a window of nothing, but any adjustment the app made
   that day is kept, or clearing the card would read as a day of spending. */
const LOG_MAX = 120;
function logBalance(adj) {
  const m = S.money, on = C.today();
  if (m.balance === null || m.balance === undefined || m.balance === '') return;
  const last = m.balanceLog[m.balanceLog.length - 1];
  const e = { on, balance: C.r2(C.num(m.balance)), adj: C.r2(C.num(adj) + (last && last.on === on ? C.num(last.adj) : 0)) };
  if (last && last.on === on) m.balanceLog[m.balanceLog.length - 1] = e;
  else m.balanceLog.push(e);
  if (m.balanceLog.length > LOG_MAX) m.balanceLog = m.balanceLog.slice(-LOG_MAX);
}

/* A figure read off the bank: dated today and logged, taking with it whatever
   the app moved since the last one (a card cleared with Pay now), so the
   spending worked out between the two readings is not thrown by it. */
function balanceTyped() {
  const m = S.money;
  m.balanceOn = C.today();
  logBalance(C.num(m.balanceAdj));
  m.balanceAdj = 0;
  m.amexUndo = null;
}
/* A typed figure corrected rather than replaced — the sign flipped on an
   overdrawn balance. It is still that day's reading, so the date stays and
   that day's entry in the log follows it. */
function balanceFixed() {
  const m = S.money;
  if (!m.balanceOn) { balanceTyped(); return; }
  const e = m.balanceLog.find(x => x.on === m.balanceOn);
  if (e) e.balance = C.r2(C.num(m.balance));
  m.amexUndo = null;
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

/* Fill in anything a backup is missing. A file from an older version — or a
   half-finished one — must never leave the app with a blank screen. */
function normalize() {
  if (!S || typeof S !== 'object') S = clone(SEED);
  const arr = (o, k) => { if (!Array.isArray(o[k])) o[k] = []; };
  const obj = (o, k) => { if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {}; };
  ['house', 'classic', 'mega', 'psm', 'games'].forEach(k => { arr(S, k); S[k] = S[k].filter(isObj); });
  obj(S, 'money'); obj(S, 'pay');
  const m = S.money;
  ['bills', 'months', 'debts'].forEach(k => { arr(m, k); m[k] = m[k].filter(isObj); });
  // a month is YYYY-MM; a whole date is cut to its month, and anything else is dropped rather than left to throw
  const monthOf = v => C.isMonth(v) ? v : C.isDate(v) ? v.slice(0, 7) : null;
  /* A restored file is somebody else's typing. Words that are not words and
     days that are not days are put right here, once, rather than left for a
     screen to trip over: one bad value should not stop the app drawing. A
     blank stays blank; only something that cannot be read is dropped. */
  const blankish = v => v === null || v === undefined || v === '';
  const text = (o, ...ks) => ks.forEach(k => { const v = o[k];
    if (!blankish(v) && typeof v !== 'string') o[k] = typeof v === 'number' && isFinite(v) ? String(v) : ''; });
  const day = (o, ...ks) => ks.forEach(k => { if (!blankish(o[k]) && !C.isDate(o[k])) o[k] = null; });
  // the buttons find a row by its id as text, so an id is text: a number is written out, anything else is made afresh
  const ident = x => { if (typeof x.id === 'number' && isFinite(x.id)) x.id = String(x.id); else if (typeof x.id !== 'string' || !x.id) x.id = uid(); };
  /* Savings used to be several pots, each holding its own money. It is really
     one balance with a shopping list against it, so the old pots are added up
     into that balance and each becomes a thing being saved for. Runs once: an
     older backup restored later is folded in the same way. */
  if (!m.savings || typeof m.savings !== 'object' || Array.isArray(m.savings)) {
    const old = Array.isArray(m.pots) ? m.pots : [];
    const sum = k => old.reduce((a, p) => a + C.num(p[k]), 0);
    m.savings = {
      balance: old.length ? C.r2(sum('balance')) : null,
      monthly: sum('monthly') ? C.r2(sum('monthly')) : null,
      goals: old.map(p => ({ id: p.id || uid(), name: p.name || '',
        cost: C.num(p.target) || C.num(p.balance) || null, got: null, paid: null }))
        .filter(g => g.name || g.cost)
    };
  }
  delete m.pots;
  const sv = m.savings;
  if (sv.balance === undefined) sv.balance = null;
  if (sv.monthly === undefined) sv.monthly = null;
  if (!Array.isArray(sv.goals)) sv.goals = [];
  sv.goals = sv.goals.filter(g => g && typeof g === 'object');
  sv.goals.forEach(g => {
    ident(g);
    if (g.cost === undefined) g.cost = null;
    if (g.got === undefined) g.got = null;
    if (g.paid === undefined) g.paid = null;
    text(g, 'name'); day(g, 'got');
  });
  if (m.buffer === undefined) m.buffer = 0;
  if (m.overdraft === undefined) m.overdraft = 0;
  if (m.amex === undefined) m.amex = null;
  if (typeof m.amexBefore !== 'boolean') m.amexBefore = false;
  if (typeof m.netLongTerm !== 'boolean') m.netLongTerm = false;
  // an undo for Pay now is the card figure, the adjustment and the day; anything else is not one
  if (!isObj(m.amexUndo) || !C.isDate(m.amexUndo.at)) m.amexUndo = null;
  m.balanceAdj = C.r2(C.num(m.balanceAdj));
  if (!Array.isArray(m.balanceLog)) m.balanceLog = [];
  m.balanceLog = m.balanceLog.filter(x => isObj(x) && C.isDate(x.on)).slice(-LOG_MAX);
  if (!C.isDate(S.backupOn)) S.backupOn = null;
  if (m.balance === undefined) m.balance = null;
  if (!C.isDate(m.balanceOn)) m.balanceOn = null;
  // a balance carried over from before this feature has no date — treat it as true today
  if (m.balance !== null && m.balance !== undefined && m.balance !== '' && !m.balanceOn) m.balanceOn = C.today();
  if (m.dueShift !== 'exact' && m.dueShift !== 'prev' && m.dueShift !== 'next') m.dueShift = 'next';
  if (typeof m.bankHols !== 'boolean') m.bankHols = true;
  m.bills.forEach(b => {
    ident(b);
    text(b, 'name', 'category');
    if (!b.category) b.category = 'Other';             // what every total already counted it as
    // a whole day from 1 to 31, which is how the sums have always read it (45 was the last day of the month)
    const dd = Math.round(C.num(b.dueDay));
    b.dueDay = dd >= 1 ? Math.min(dd, 31) : null;
    b.started = monthOf(b.started); b.ended = monthOf(b.ended);
    // payments ticked as gone already: the month one was due in, against the day it had left by; old ones are let go
    if (b.gone !== undefined) {
      if (!isObj(b.gone)) delete b.gone;
      else {
        const keep = C.mkey(C.addMonths(C.today(), -13));
        Object.keys(b.gone).forEach(k => { if (!C.isMonth(k) || !C.isDate(b.gone[k]) || k < keep) delete b.gone[k]; });
        if (!Object.keys(b.gone).length) delete b.gone;
      }
    }
    if (b.link !== 'Short-term' && b.link !== 'Long-term') b.link = null;
    const rv = Math.round(C.num(b.review));
    b.review = rv >= 1 && rv <= 12 ? rv : null;
    if (!/^\d{4}-\d{2}$/.test(b.reviewedOn || '')) b.reviewedOn = null;
    if (!Array.isArray(b.skip)) b.skip = [];
    b.skip = [...new Set(b.skip.map(x => Math.round(C.num(x))).filter(x => x >= 1 && x <= 12))].sort((x, y) => x - y);
  });
  m.debts.forEach(d => {
    ident(d);
    if (d.type !== 'Long-term') d.type = 'Short-term';
    /* The same rule as the bank balance: a figure from before dates were kept is
       taken as true today, so the repayments start coming off it from now
       rather than never. Without this, a debt entered earlier would sit still. */
    if (!C.isDate(d.balanceOn)) d.balanceOn = null;      // not a day at all: the same as never having had one
    if (!d.balanceOn && d.balance !== null && d.balance !== undefined && d.balance !== '') d.balanceOn = C.today();
    if (!C.isMonth(d.rateEnds)) d.rateEnds = null;
    text(d, 'name', 'notes');
  });
  m.months = m.months.filter(x => C.isMonth(x.month));
  /* A restored backup can carry months out of order, or the same month twice.
     Unsorted rows make "latest month" and the chart wrong; duplicates double
     count in the yearly totals. Merge and sort so neither can happen. */
  const blank = v => v === null || v === undefined || v === '';
  const byMonth = new Map();
  m.months.forEach(x => {
    const prev = byMonth.get(x.month);
    if (!prev) { byMonth.set(x.month, x); return; }
    if (blank(prev.earnings) && !blank(x.earnings)) prev.earnings = x.earnings;
    if (blank(prev.saved) && !blank(x.saved)) prev.saved = x.saved;
  });
  m.months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  const P = S.pay;
  ['fixed', 'rises', 'taxYears'].forEach(k => { arr(P, k); P[k] = P[k].filter(isObj); });
  /* London weighting used to be one of the "Every period" lines. It is part of
     pay — it goes up with a pay rise and is back-paid with one — so a single
     plain London line is moved beside the salary, once. A London line with
     dates on it, or more than one, is left where it is: moving those would
     change pay days they never applied to. */
  if (P.london === undefined) {
    const lines = P.fixed.filter(isLondonLine);
    const one = lines.length === 1 && !lines[0].from && !lines[0].to && C.num(lines[0].amount) > 0 ? lines[0] : null;
    P.london = one ? C.r2(C.num(one.amount)) : null;
    if (one) P.fixed = P.fixed.filter(f => f !== one);
  }
  // a tax year with no real start date is never in force, and "Add next tax year" would build NaN-04-06 from it
  P.taxYears = P.taxYears.filter(y => C.isDate(y.from));
  ['hours', 'hpaHistory', 'tax', 'actual'].forEach(k => obj(P, k));
  P.fixed.forEach(f => { text(f, 'name'); day(f, 'from', 'to');
    if (!['Allowance', 'Sacrifice', 'After-tax'].includes(f.treatment)) f.treatment = 'After-tax'; });   // how the sums already took it
  P.rises.forEach(r => day(r, 'from', 'arrearsOn'));
  // a pay day's hours are a pair of figures; anything else there cannot be added to
  Object.keys(P.hours).forEach(k => { if (!isObj(P.hours[k])) delete P.hours[k]; });
  // holiday pay is kept by the calendar year it was earned in
  Object.keys(P.hpaHistory).forEach(k => { if (!/^\d{4}$/.test(k)) delete P.hpaHistory[k]; });
  if (!C.isDate(P.nextPayDay)) P.nextPayDay = (SEED.pay && SEED.pay.nextPayDay) || C.today();
  if (!C.num(P.weeksYear)) P.weeksYear = 52.1667;
  /* The Sunday premium used to be a flat figure an hour. Where that figure is
     exactly a whole percentage of the hourly rate, to the penny, it is kept as
     the percentage, so a pay rise moves it and back-pays it the way the
     payslip does. Anything else stays the flat figure it was. Once. */
  if (P.sundayPct === undefined) {
    const hr = C.baseHourly(P), flat = C.r2(C.num(P.sundayRate));
    const pct = hr > 0 && flat > 0 ? Math.round(flat / hr * 100) : 0;
    P.sundayPct = pct > 0 && C.r2(hr * pct / 100) === flat ? pct
      : !(C.num(P.salary) > 0) && SEED.pay && C.num(SEED.pay.sundayPct) > 0 && flat === C.r2(C.num(SEED.pay.sundayRate)) ? C.num(SEED.pay.sundayPct)   // nothing typed yet: the seed's own
      : null;
  }
  // the year so far, off a payslip, is a pair of figures against a pay day
  obj(P, 'ytd');
  Object.keys(P.ytd).forEach(k => { if (!C.isDate(k) || !isObj(P.ytd[k])) delete P.ytd[k]; });
  if (P.payslipLead === undefined || P.payslipLead === null || P.payslipLead === '') P.payslipLead = 4;
  if (!C.num(P.hoursWeek)) P.hoursWeek = 35;
  if (P.periodEndDays === undefined || P.periodEndDays === null) P.periodEndDays = 6;
  if (!P.taxYears.length) {
    const t = P.tax || {}, seedTax = (SEED.pay && SEED.pay.tax) || {};
    P.taxYears = [{ from: t.taxYearStart || seedTax.taxYearStart || '2026-04-06',
      personalAllowance: P.personalAllowance ?? 12579,
      basicRate: t.basicRate ?? seedTax.basicRate, basicBand: t.basicBand ?? seedTax.basicBand,
      higherRate: t.higherRate ?? seedTax.higherRate, higherBand: t.higherBand ?? seedTax.higherBand,
      addRate: t.addRate ?? seedTax.addRate, niPT: t.niPT ?? seedTax.niPT, niUEL: t.niUEL ?? seedTax.niUEL,
      niMain: t.niMain ?? seedTax.niMain, niUpper: t.niUpper ?? seedTax.niUpper }];
  }
  P.taxYears.sort((a, b) => String(a.from).localeCompare(String(b.from)));
  if (Array.isArray(S.goals)) S.goals = S.goals.join('\n');
  if (typeof S.goals !== 'string') S.goals = '';
  ['house', 'games'].forEach(k => S[k].forEach(ident));
  S.games.forEach(g => { if (!C.isDate(g.date)) g.date = null; text(g, 'game', 'notes'); if (blankish(g.game)) g.game = ''; });
  S.house.forEach(j => { if (!['To do', 'In progress', 'Done'].includes(j.status)) j.status = 'To do'; text(j, 'job', 'notes'); day(j, 'dateDone'); });
  S.classic.forEach(c => text(c, 'set', 'no', 'card', 'grade'));
  S.mega.forEach(c => text(c, 'no', 'card', 'grade'));
  S.psm.forEach(p => { text(p, 'titles'); if (!blankish(p.released) && !C.isMonth(p.released)) p.released = null; });
  /* Wi-Fi checks: each a spot and a time, with the speeds measured there. One
     whose time cannot be read is dropped, since the list is ordered by it. */
  obj(S, 'wifi'); arr(S.wifi, 'tests');
  S.wifi.tests = S.wifi.tests.filter(x => isObj(x) && typeof x.at === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(x.at) && C.isDate(x.at.slice(0, 10)));
  S.wifi.tests.forEach(x => {
    ident(x); text(x, 'room'); if (blankish(x.room) || !String(x.room).trim()) x.room = 'Somewhere';
    ['down', 'up', 'ping'].forEach(k => { const v = x[k]; x[k] = typeof v === 'number' && isFinite(v) && v >= 0 ? v : null; });
  });
  S.wifi.tests.sort((a, b) => b.at.localeCompare(a.at));
  if (!(typeof S.wifi.target === 'number' && isFinite(S.wifi.target) && S.wifi.target > 0)) S.wifi.target = 200;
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
/* A toast can carry one action — "Removed Rent · Undo" — which stays up long
   enough to reach for. */
let toastT;
function toast(m, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(m)}</span>${action ? `<button type="button" data-act="${esc(action.act)}">${esc(action.label)}</button>` : ''}`;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2000);
}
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
    hist.past.push({ json: hist.mark, label: label || 'the last change', tab, sec: ui.moneyTab });
    if (hist.past.length > UNDO_MAX) hist.past.shift();
    hist.future = [];
  }
  hist.mark = now;
  return now;
}
function historyStep(from, to) {
  const e = from.pop();
  if (!e) return null;
  to.push({ json: JSON.stringify(S), label: e.label, tab: e.tab, sec: e.sec });
  const backupOn = S.backupOn;                       // downloading a backup happened, whatever is undone
  S = JSON.parse(e.json); S.backupOn = backupOn; normalize();
  historyMark();
  save(hist.mark);
  tab = e.tab; if (e.sec) ui.moneyTab = e.sec;      // show the thing that just came back
  render();
  return e;
}
function undo() { const e = historyStep(hist.past, hist.future); if (e) toast(`Undone: ${e.label}`, { label: 'Redo', act: 'redo' }); }
function redo() { const e = historyStep(hist.future, hist.past); if (e) toast(`Redone: ${e.label}`, UNDO); }

/* ---------- theme ---------- */
function applyTheme() {
  const root = document.documentElement;
  if (theme === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
  requestAnimationFrame(() => {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const mt = $('#themeColor'); if (mt && bg) mt.setAttribute('content', bg);
  });
}
function setTheme(v) {
  if (!['auto', 'light', 'dark'].includes(v)) return;
  theme = v;
  try { localStorage.setItem(THEME_KEY, theme); } catch (e) { }
  applyTheme(); render();
}

/* ---------- dialogs (replaces prompt/confirm, which mobile browsers can block) ---------- */
let dlgQueue = Promise.resolve();
function dialog(opts) { return (dlgQueue = dlgQueue.then(() => showDialog(opts), () => showDialog(opts))); }
function showDialog({ title, body = '', ok = 'OK', cancel = 'Cancel', danger = false, input = null, inputType = 'text' }) {
  return new Promise(resolve => {
    const d = $('#dlg'), f = $('#dlgForm');
    /* Cancel is a plain button, so Enter on the keypad submits with OK — as
       the first submit button in the form it used to be the default, and Enter
       quietly threw the figure away. */
    f.innerHTML = `<h3 id="dlgTitle">${esc(title)}</h3>${body ? `<p>${body}</p>` : ''}
      ${input !== null ? `<div class="field"><input type="${esc(inputType)}" id="dlgIn" value="${esc(input)}" autocomplete="off" enterkeyhint="done" aria-labelledby="dlgTitle"${
        inputType === 'password' ? ' inputmode="numeric" class="pinin"'
        : inputType === 'number' ? ' inputmode="decimal" step="any" class="amtin"' : ''}></div>` : ''}
      <div class="btnrow"><button class="btn ghost" value="cancel" type="button">${esc(cancel)}</button>
      <button class="btn${danger ? ' danger' : ''}" value="ok" type="submit">${esc(ok)}</button></div>`;
    f.querySelector('button[value="cancel"]').onclick = () => d.close('cancel');
    // held here rather than on the form, so a PIN never sits in the page as an attribute
    let val = '';
    const done = () => {
      d.removeEventListener('close', done);
      const v = d.returnValue === 'ok';
      const el = $('#dlgIn'); if (el) el.value = '';
      resolve(input !== null ? (v ? val : null) : v);
    };
    f.onsubmit = () => { const el = $('#dlgIn'); if (el) val = el.value.trim(); };
    d.addEventListener('close', done);
    d.returnValue = 'cancel';
    d.showModal();
    const el = $('#dlgIn'); if (el) { el.focus(); el.select(); }
  });
}
const confirmDlg = (title, body, ok = 'Remove') => dialog({ title, body, ok, danger: true });

/* Shows the lock screen and resolves once the PIN decrypts the blob. */
function unlockScreen(blob) {
  return new Promise(resolve => {
    const wrap = $('#lock'), form = $('#lockForm'), input = $('#pinIn'), err = $('#lockErr'), go = $('#lockGo');
    document.body.classList.add('locked');
    wrap.hidden = false;
    $('#lockTitle').textContent = document.title;
    let attempts = 0, busy = false;
    setTimeout(() => input.focus(), 50);
    form.onsubmit = async e => {
      e.preventDefault();
      if (busy) return;
      const pin = input.value;
      if (!pin) { input.focus(); return; }
      busy = true; go.disabled = true; err.textContent = ''; go.textContent = 'Unlocking…';
      try {
        const opened = await openBlob(blob, pin);
        const data = JSON.parse(opened.text);
        if (!data || !data.pay || !data.money) throw new Error('not the app\u2019s data');
        cryptoKey = opened.key; cryptoSalt = opened.salt; cryptoIters = blob.iters || PBKDF2_ITERS;
        /* Sealed at an older strength: the PIN is in hand for this moment only,
           so re-derive at today's and the save on the way in reseals it. */
        if (cryptoIters !== PBKDF2_ITERS) {
          const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey(pin, salt, PBKDF2_ITERS);
          cryptoKey = key; cryptoSalt = salt; cryptoIters = PBKDF2_ITERS;
        }
        S = data;
        wrap.hidden = true; document.body.classList.remove('locked');
        form.onsubmit = null;
        resolve();
      } catch (e2) {
        attempts++;
        err.textContent = attempts > 2 ? `That PIN didn\u2019t work (${attempts} tries)` : 'That PIN didn\u2019t work';
        input.value = ''; input.focus();
        // slow repeated guesses down a little; PBKDF2 already makes each one cost
        await new Promise(r => setTimeout(r, Math.min(attempts * 400, 3000)));
      } finally { busy = false; go.disabled = false; go.textContent = 'Unlock'; }
    };
  });
}

/* ---------------- turning the PIN on, changing it, turning it off ---------------- */
async function askPin(title, body, ok, danger) {
  const v = await dialog({ title, body, ok: ok || 'Continue', input: '', inputType: 'password', danger: !!danger });
  return v === null ? null : String(v).trim();
}
/* A phone picked up while it is unlocked should not be able to take the lock
   off, or change it to a PIN its owner does not know — so both ask for the PIN
   in use first. The key is the check: a byte sealed with the key in hand has
   to open with the one the typed PIN makes. Nothing is stored to compare
   against, so there is still nothing on the device to guess from. */
async function pinMatches(pin) {
  if (!pin || !cryptoKey || !cryptoSalt) return false;
  toast('Checking…');
  try {
    const key = await deriveKey(pin, cryptoSalt, cryptoIters), iv = crypto.getRandomValues(new Uint8Array(12));
    const probe = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, new Uint8Array([1]));
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, probe);
    return true;
  } catch (e) { return false; }
}
async function setPin() {
  if (!CRYPTO_OK) { toast('This browser cannot encrypt'); return; }
  const ready = await dialog({
    title: 'Before you set a PIN',
    body: 'The data on this device gets encrypted with it. <b>If you forget the PIN it cannot be recovered</b> — not by us, not by anyone. Download a backup first and keep it somewhere safe.',
    ok: 'Download a backup', cancel: 'Cancel'
  });
  if (!ready) return;
  exportBackup();
  const one = await askPin('Choose a PIN', 'Six digits or more. Longer is harder to guess.', 'Next');
  if (one === null) return;
  if (one.length < 6) { toast('Use at least 6 characters'); return; }
  const two = await askPin('Type it again', 'Just to be sure you have it right.', 'Turn on PIN lock');
  if (two === null) return;
  if (one !== two) { toast("Those didn't match — nothing changed"); return; }
  await rekey(one);
  render();
  toast('PIN lock on');
}
async function changePin() {
  const now = await askPin('Your current PIN', 'Type the PIN you use now before choosing a new one.', 'Next');
  if (now === null) return;
  if (!(await pinMatches(now))) { toast("That isn't your current PIN — nothing changed"); return; }
  const one = await askPin('New PIN', 'Six digits or more.', 'Next');
  if (one === null) return;
  if (one.length < 6) { toast('Use at least 6 characters'); return; }
  const two = await askPin('Type it again', '', 'Change PIN');
  if (two === null) return;
  if (one !== two) { toast("Those didn't match — nothing changed"); return; }
  await rekey(one);
  toast('PIN changed');
}
/* Derived first and swapped in together: a save landing while the key was
   being worked out used to seal with the new salt and the old key, which
   opens with neither PIN. */
async function rekey(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey(pin, salt, PBKDF2_ITERS);
  cryptoKey = key; cryptoSalt = salt; cryptoIters = PBKDF2_ITERS;
  await save();
}
async function clearPin() {
  const now = await askPin('Turn off the PIN lock?',
    'Your figures go back to being stored unencrypted on this device, readable by anyone who can unlock the phone. Type your PIN to turn it off.',
    'Turn it off', true);
  if (now === null) return;
  if (!(await pinMatches(now))) { toast("That isn't your PIN — the lock stays on"); return; }
  cryptoKey = null; cryptoSalt = null;
  plainOK = true;                                    // this one save is allowed to go back to plain
  await save();
  plainOK = false;
  render();
  toast('PIN lock off');
}

/* ---------- small html helpers ---------- */
const tile = (cls, cap, val, sub) => `<div class="tile ${cls}"><div class="cap">${esc(cap)}</div><div><div class="val">${val}</div><div class="tsub">${sub || ''}</div></div></div>`;
/* The label is tied to the first control in the field — its own id if it has
   one, a fresh one if not — so tapping the words focuses the box, and a screen
   reader names the box by them rather than by its placeholder. */
let fieldSeq = 0;
const field = (label, inner) => {
  let id = null;
  const tied = inner.replace(/<(input|select|textarea)\b[^>]*>/, tag => {
    const own = tag.match(/\bid="([^"]+)"/);
    if (own) { id = own[1]; return tag; }
    id = 'f' + (++fieldSeq);
    return tag.replace(/^<(\w+)/, `<$1 id="${id}"`);
  });
  return `<div class="field"><label${id ? ` for="${id}"` : ''}>${esc(label)}</label>${tied}</div>`;
};
const inp = (path, val, type = 'number', extra = '') => {
  const v = val === null || val === undefined || typeof val === 'object' ? '' : val;      // nothing readable is an empty box
  const attrs = type === 'number' ? 'type="number" inputmode="decimal" step="any"' : `type="${type}"`;
  return `<input ${attrs} data-set="${esc(path)}" value="${esc(v)}" ${extra}>`;
};
/* A figure that can legitimately be negative — an overdraft, a month you dipped
   into savings. inputmode="decimal" is deliberately left off: it means "fractional
   numeric", and phone keypads for it carry no minus key. The ± button covers any
   keyboard that still doesn't offer one. */
const signedInp = (path, val, extra = '') => {
  const neg = C.num(val) < 0, v = val === null || val === undefined ? '' : val;
  return `<div class="signed"><input type="number" step="any" data-set="${esc(path)}" value="${esc(v)}" ${extra}>
    <button type="button" class="sgn${neg ? ' on' : ''}" data-act="sign" aria-label="Make this ${neg ? 'positive' : 'negative'}">${neg ? '−' : '+'}</button></div>`;
};
const pctInp = (path, val) => `<input type="number" inputmode="decimal" step="any" data-set="${esc(path)}" data-kind="pct" value="${val == null ? '' : +(val * 100).toFixed(4)}">`;
/* A stored value that is not one of the choices — a category from an older
   list, say — is added as a choice of its own. Left out, the box showed the
   first option instead, which is not what was stored. */
const sel = (path, val, opts) => {
  const all = val !== null && val !== undefined && val !== '' && !opts.includes(val) ? [val, ...opts] : opts;
  return `<select data-set="${esc(path)}">${all.map(o => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
};
const bar = (p, cls = '') => `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, Math.round((p || 0) * 100)))}%"></i></div>`;
const detailsBlock = (key, title, inner) => `<details data-key="${key}"${ui.open[key] ? ' open' : ''}><summary>${esc(title)}</summary>${inner}</details>`;
const segment = (act, val, opts) => `<div class="seg" role="group">${opts.map(o =>
  `<button data-act="${act}" data-v="${esc(o.v)}" aria-pressed="${o.v === val}">${esc(o.l)}</button>`).join('')}</div>`;
const toggle = (path, on, label, note) => `<label class="switch"><span class="sl"><b>${esc(label)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>
  <input type="checkbox" data-set="${esc(path)}"${on ? ' checked' : ''}><span class="track"></span></label>`;
const flowOpt = () => ({ shift: S.money.dueShift, bankHols: !!S.money.bankHols });
/* The pay schedule is the heaviest sum in the app, and Home, Pay and Money all
   want it on every redraw — ticking a card, opening a year — though it can only
   change when the pay settings or the date do. */
let payMemo = { key: '', val: null };
function payCalcNow() {
  const key = C.today() + JSON.stringify(S.pay);
  if (key !== payMemo.key) payMemo = { key, val: C.payCalc(S.pay) };
  return payMemo.val;
}
/* Twelve taps for the months a bill is not paid. Council tax over ten
   instalments, a gym frozen for the winter — the pattern varies, so all twelve
   are offered rather than a "number of instalments" box. */
const selPairs = (path, val, opts) => `<select data-set="${esc(path)}">${opts.map(o =>
  `<option value="${esc(o.v)}"${String(o.v) === String(val ?? '') ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
const monthPicker = (i, skip) => `<div class="months" role="group" aria-label="Months this bill is paid">${
  C.MON.map((name, k) => { const mo = k + 1, off = (skip || []).includes(mo);
    return `<button type="button" data-act="billSkip" data-i="${i}" data-m="${mo}" class="${off ? 'off' : ''}" aria-pressed="${off ? 'false' : 'true'}">${name}</button>`;
  }).join('')}</div>`;

