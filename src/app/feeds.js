/* ===== Bank feeds =====
   The bank balance and the American Express card, read from the banks
   through open banking rather than typed in. The app cannot talk to the
   banks itself: Enable Banking, the open banking service, answers no web
   page and wants every request signed with a key that must not live on a
   phone. So a small relay of your own does that (relay/ in this repository,
   a Cloudflare Worker), and this file talks to the relay.

   Linking: the relay hands back the address of the bank's approval page, you
   approve there, and the bank sends you to the relay, which holds the link
   for half an hour. The app collects it with the random state it started
   with. It is collected rather than passed back in the address bar because
   on an iPhone the app on the home screen and Safari keep separate storage,
   and the bank always comes back in Safari.

   Reading: on opening the app, on coming back to it, and once a minute while
   it is open, a link not read for FEED_EVERY_MS is read again. A new bank
   figure goes in exactly as if it had been typed — dated today, logged for
   the spending sums — and the card's figure goes in as the card typed.

   The links are kept with the figures (so the PIN encrypts them and a
   backup carries them to a new phone) but they are settings, not figures:
   undo never unlinks or relinks, and a restore keeps this phone's own. */
const FEED_SLOTS = {
  bank: { kind: 'bank', name: 'Current account', fallback: 'your bank', figure: 'Your balance' },
  amex: { kind: 'card', name: 'American Express', fallback: 'American Express', figure: 'The card' },
};
const FEED_EVERY_MS = 15 * 60 * 1000;     // on its own no more often than this; Refresh any time
const FEED_BUSY_MS = 60 * 60 * 1000;      // a bank that says "too many": left an hour
const FEED_TIMEOUT_MS = 25000;            // a bank can take a while to answer, but not for ever
const FEED_CLAIM_MS = 60 * 60 * 1000;     // a link started this long ago and never finished is let go
const FEED_POLL_MS = 4000;
const FEED_TXN_MS = 60 * 60 * 1000;       // payments: read with the balance, but no more often than this
const FEED_TXN_DAYS = 35;                 // and this far back: enough for the month's places and the bills either side of today
const FEED_SEEN_MAX = 300;
const FEED_REFUSED_MAX = 40;
const FEED_GONE = ['EXPIRED_SESSION', 'REVOKED_SESSION', 'CLOSED_SESSION', 'SESSION_DOES_NOT_EXIST',
  'ACCOUNT_DOES_NOT_EXIST', 'ASPSP_ACCOUNT_NOT_ACCESSIBLE', 'WRONG_SESSION_STATUS'];
// what is going on now: in memory only, like the Wi-Fi check's run
const feedRun = { busy: {}, tried: {}, wait: {}, err: {}, note: {}, claiming: false, claimT: null, claimUntil: 0,
  health: null, checking: false, banks: null, loadingBanks: false, picking: null, choice: '', starting: null, editRelay: false, edit: {}, pulling: false, planSent: null, pushBusy: false };

const feedsOn = () => !PAY_ONLY && !!S && !!S.feeds && !!S.feeds.relay;
/* Put away for now: Enable Banking, which the relay is written for, reaches no
   UK banks. Settings shows the card only once a relay is set, or with ?feeds
   on the app's address to set one up. */
const feedsShown = () => feedsOn() || /[?&]feeds(?:[=&]|$)/.test(location.search);
function feedLinked(slot) { return feedsOn() && isObj(S.feeds[slot]) ? S.feeds[slot] : null; }
const feedBank = slot => (feedLinked(slot) || {}).bank || FEED_SLOTS[slot].fallback;
const feedAcc = x => x.accounts.find(a => a.uid === x.account) || x.accounts[0];
const feedGone = e => !!e && (e.status === 410 || FEED_GONE.includes(e.code));
const feedBusyErr = e => !!e && (e.status === 429 || e.code === 'ASPSP_RATE_LIMIT_EXCEEDED');

/* ---------- saving without an undo step ----------
   Links, and when each was last read, are settings: they are saved, but
   kept out of undo, the same way a downloaded backup is. */
function quietSave() { save(); historyMark(); }
/* A figure the bank moved is an edit like any other, and can be undone. */
function feedCommit(label) {
  const json = historyPush(label);
  save(json);
  const t = $('#toast'); if (t && t.querySelector('button')) t.classList.remove('show');
  softRender();
}
/* Something the app did on its own redraws the screen, and a redraw while a
   box is being typed in would throw the typing away, or shut a choice list
   that is open. So it waits until the box is left. */
let feedRedrawLater = false;
const midEdit = () => { const el = document.activeElement, v = $('#view');
  return !!el && !!v && v.contains(el) && (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable
    || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(el.type))); };
function softRender() { if (midEdit()) { feedRedrawLater = true; return; } feedRedrawLater = false; render(); }
document.addEventListener('focusout', () => {
  if (feedRedrawLater) setTimeout(() => { if (feedRedrawLater && !midEdit()) { feedRedrawLater = false; render(); } }, 0);
}, true);

/* ---------- the relay ---------- */
function feedErr(code, message, status) { const e = new Error(message); e.code = code; e.status = status || 0; return e; }
async function relay(path, { method = 'GET', body } = {}) {
  const base = S && S.feeds && S.feeds.relay;
  if (!base) throw feedErr('NO_RELAY', 'There is no relay address yet.');
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), FEED_TIMEOUT_MS);
  let r, data = null;
  try {
    r = await fetch(base + path, { method, cache: 'no-store', signal: ctl.signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    try { data = await r.json(); } catch (e) { }
  } catch (e) {
    throw feedErr('OFFLINE', navigator.onLine === false ? 'There is no signal.' : 'The relay could not be reached.');
  } finally { clearTimeout(t); }
  if (!r.ok) throw feedErr(data && typeof data.error === 'string' ? data.error : 'HTTP_' + r.status,
    data && typeof data.message === 'string' ? data.message : `The relay answered ${r.status}.`, r.status);
  return data || {};
}
/* An address pasted in however it comes: with or without https://, with a
   path or a slash on the end. The relay answers at the root of its address. */
function cleanRelay(v) {
  let s = String(v || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return undefined;
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return undefined;
    return u.origin;
  } catch (e) { return undefined; }
}
function feedErrText(slot, e) {
  const bank = feedBank(slot);
  if (!e) return '';
  if (e.code === 'OFFLINE') return `${e.message} Showing the last figure.`;
  if (feedGone(e)) return `The ${bank} link has ended. Connect it again.`;
  if (feedBusyErr(e)) return `${bank} is limiting how often it can be read. Trying again in an hour.`;
  if (e.code === 'RELAY_NOT_SET_UP') return `The relay is not set up yet: ${e.message}`;
  if (e.code === 'WRONG_SITE') return 'The relay only answers another address: check APP_URL on it.';
  return `${bank} didn't answer: ${e.message}`;
}
/* "09:14" today, "yesterday 18:02", "16 Dec 18:02" further back. */
function feedWhen(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hm = `${p(d.getHours())}:${p(d.getMinutes())}`, tod = C.today();
  return day === tod ? hm : day === C.addDays(tod, -1) ? `yesterday ${hm}` : `${C.fmtDM(day)} ${hm}`;
}

/* ---------- reading ---------- */
function feedWake(fromUser) {
  if (!feedsOn() || document.hidden) return;
  feedPlanSoon();
  if (S.feeds.pending) { if (fromUser) feedRun.claimUntil = Date.now() + 3 * 60 * 1000; feedClaim(); }
  Object.keys(FEED_SLOTS).forEach(k => {
    const x = feedLinked(k);
    if (!x || x.gone || feedRun.busy[k]) return;
    const last = Math.max(feedRun.tried[k] || 0, x.at ? Date.parse(x.at) || 0 : 0);
    if (Date.now() - last >= (feedRun.wait[k] || FEED_EVERY_MS)) feedRefresh(k);
  });
}
async function feedRefresh(slot, byHand) {
  const x = feedLinked(slot);
  if (!x || feedRun.busy[slot]) return;
  const acc = feedAcc(x);
  feedRun.busy[slot] = true; feedRun.tried[slot] = Date.now(); feedRun.err[slot] = null; feedRun.wait[slot] = 0;
  if (byHand) render();
  try {
    const r = await relay('/balances?account=' + encodeURIComponent(acc.uid));
    const now = feedLinked(slot);
    if (!now || now.session !== x.session || now.account !== acc.uid) return;      // changed while it was out
    // a bank that does not say its overdraft limit: the one set here, which is the one the app adds back
    const lim = acc.limit || C.num(S.money.overdraft);
    const pick = FEED_SLOTS[slot].kind === 'card' ? C.feedOwed(r.balances, acc.limit) : C.feedBalance(r.balances, lim);
    if (!pick) throw feedErr('NO_BALANCE', 'it sent no balance this app can use.');
    pick.off = pick.how === 'less overdraft' ? Math.abs(lim) : 0;     // so the relay can read it the same way in the morning
    /* The payments out, read along with it now and then. A bank that will not
       give them still gives the balance, and they are tried again next time. */
    let txns = null;
    if (byHand || !now.txnAt || Date.now() - Date.parse(now.txnAt) >= FEED_TXN_MS) {
      try {
        const t = await relay(`/transactions?account=${encodeURIComponent(acc.uid)}&from=${C.addDays(C.today(), -FEED_TXN_DAYS)}`);
        txns = (Array.isArray(t.transactions) ? t.transactions : []).map(feedSeenIn).filter(Boolean);
      } catch (e) { if (feedGone(e)) throw e; }
      if (feedLinked(slot) !== now) return;
    }
    feedApply(slot, now, pick, byHand, txns);
    return true;
  } catch (e) {
    feedRun.err[slot] = e;
    const now = feedLinked(slot);
    if (now && now.session === x.session && feedGone(e) && !now.gone) { now.gone = true; quietSave(); }
    if (feedBusyErr(e)) feedRun.wait[slot] = FEED_BUSY_MS;
    if (byHand) toast(feedErrText(slot, e));
  } finally {
    feedRun.busy[slot] = false;
    softRender();
  }
}
/* The figure goes in the way a typed one does. The bank's balance is today's
   reading, so it is stamped and logged even when it has not moved: that is
   what tells the spending sums nothing has been spent. The card's goes in
   unless a figure typed since is waiting for a payment to land. */
function feedApply(slot, x, pick, byHand, txns) {
  const m = S.money, tod = C.today();
  if (!midEdit()) feedRun.edit[slot] = false;
  x.figure = pick.amount; x.how = pick.how; x.type = pick.type || null; x.off = pick.off || 0; x.at = new Date().toISOString(); x.gone = false;
  let label = null, ticked = [];
  if (txns) { x.seen = txns.slice(0, FEED_SEEN_MAX); x.txnAt = x.at; }
  if (slot === 'bank') {
    const has = m.balance !== null && m.balance !== undefined && m.balance !== '';
    /* The card paid with Pay now and the money not yet out of the bank: the
       reading goes in, and the payment stays off on top of it. The card showing
       the payment means it has left the bank too. */
    const paying = m.payHold && C.feedPaying(m.payHold, pick.amount, tod) && !(feedLinked('amex') && !m.amexHold);
    if (paying) {
      if (!has || C.r2(C.num(m.balance)) !== pick.amount || m.balanceOn !== tod) {
        m.balance = pick.amount; m.balanceOn = tod; logBalance(0);
        label = `the balance from ${x.bank}`;
      }
    } else if (!has || C.r2(C.num(m.balance)) !== pick.amount || m.balanceOn !== tod || C.num(m.balanceAdj) || m.payHold) {
      m.balance = pick.amount; balanceTyped();
      label = `the balance from ${x.bank}`;
    }
    if (txns) ticked = feedTickBills(x, pick);
    if (ticked.length) label = `ticking off ${ticked.map(t => t.name).join(', ')}`;
  } else {
    if (m.amexHold && !C.feedHeld(m.amexHold, pick.amount, tod)) { m.amexHold = null; label = `the card from ${x.bank}`; }
    if (!m.amexHold && C.r2(C.num(m.amex)) !== pick.amount) { m.amex = pick.amount; m.amexUndo = null; label = `the card from ${x.bank}`; }
  }
  if (label) feedCommit(label); else { quietSave(); softRender(); }
  if (ticked.length) toast(`${feedList(ticked.map(t => t.name))} ${ticked.length === 1 ? 'has' : 'have'} left ${x.bank}: ticked off`, UNDO);
  else if (byHand === true) toast(label ? `Updated from ${x.bank}` : `Up to date with ${x.bank}`);
}
const feedList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
/* Bills still to come whose payment the bank shows has left: ticked off, the
   same as ticking them by hand, on the day the payment went (see
   C.feedMatchBills). Which payment was which bill is kept, so a bill can say
   where it was seen, its payee is known next month, and the payment is not
   counted as day-to-day spending. Pending payments count only when the
   balance has them in it. */
function feedTickBills(x, pick) {
  const m = S.money, tod = C.today(), opt = flowOpt();
  x.ticked = x.ticked || {}; x.refused = x.refused || [];
  // one ticked off here and since taken back, by its tick or by Undo, is left alone from then on
  Object.keys(x.ticked).forEach(k => { const [id, mk] = k.split('|'), b = m.bills.find(y => y.id === id);
    if (b && b.gone && b.gone[mk]) return;
    delete x.ticked[k];
    if (b && !x.refused.includes(k)) x.refused.push(k);
  });
  x.refused = x.refused.slice(-FEED_REFUSED_MAX);
  const events = C.billEvents(m, C.addDays(tod, -21), C.addDays(tod, 10), opt);
  const prior = Object.values(x.ticked);
  const r = C.feedMatchBills(events, x.seen, tod, { refused: x.refused, payees: x.payees, used: prior, pendingOK: pick.how !== 'booked' });
  x.payees = r.payees;
  x.seen.forEach(t => { t.b = r.bills[C.txnKey(t)] || (prior.includes(C.txnKey(t)) ? true : undefined); if (!t.b) delete t.b; });
  // only the last three months of ticks are worth keeping
  const keep = C.mkey(C.addMonths(tod, -3));
  x.ticked = Object.fromEntries(Object.entries(x.ticked).filter(([k]) => k.split('|')[1] >= keep));
  x.refused = x.refused.filter(k => k.split('|')[1] >= keep);
  const done = [];
  r.ticks.forEach(t => {
    const b = m.bills.find(y => y.id === t.id);
    if (!b) return;
    if (!isObj(b.gone)) b.gone = {};
    if (b.gone[t.mk]) return;
    b.gone[t.mk] = t.on < C.addDays(tod, -14) ? C.addDays(tod, -14) : t.on;
    x.ticked[t.id + '|' + t.mk] = t.key;
    done.push(t);
  });
  return done;
}
/* A payment as the relay sends it, and as it is kept: short names, since a
   few hundred of them go into every save. */
function feedSeenIn(t) {
  if (!isObj(t) || !C.isDate(t.date) || !(typeof t.amount === 'number' && t.amount > 0 && isFinite(t.amount))) return null;
  if (t.currency && t.currency !== 'GBP') return null;
  return { id: typeof t.id === 'string' ? t.id.slice(0, 80) : null, date: t.date, amount: C.r2(t.amount),
    name: typeof t.name === 'string' ? t.name.slice(0, 120) : null, pending: !!t.pending };
}
const feedSeenShape = t => { const x = feedSeenIn(t); if (x && t.b) x.b = typeof t.b === 'string' ? t.b.slice(0, 60) : true; return x; };
/* A card figure typed, or cleared with Pay now, while the card is linked:
   it stands until the card shows the payment (see C.feedHeld). */
function feedHoldCard() {
  const x = feedLinked('amex');
  S.money.amexHold = x && x.figure !== null && x.figure !== undefined ? { was: x.figure, on: C.today() } : null;
}

/* ---------- the morning summary ----------
   A notification at 8am from the relay: what is safe to spend, and the bills
   leaving that day and the next. The phone works the figures out, so it
   hands the relay a short plan of them (C.runway's figure, the balance it
   came from, pay day and the bills to come) whenever they change; in the
   morning the relay moves the figure on by what the bank says has gone since
   (relay/worker.js, morning()). It needs Web Push: on an iPhone, the app
   added to the Home Screen and opened from there. */
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushIphoneTab = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
function feedPlan() {
  const m = S.money, tod = C.today(), opt = flowOpt(), fl = C.runway(m, payCalcNow(), opt), x = feedLinked('bank');
  // the relay may only read the bank for it if the balance here is the bank's own, as read today
  const fromBank = !!x && !x.gone && !!x.type && x.figure !== null && C.r2(C.num(m.balance)) === x.figure && m.balanceOn === tod;
  return { on: tod, payday: fl.to, pay: fl.net !== null && fl.net !== undefined ? C.r2(fl.net) : null,
    safe: fl.hasBal ? C.r2(fl.safe) : null, bank: fl.hasBal ? C.r2(fl.start) : null,
    account: fromBank ? feedAcc(x).uid : null, type: fromBank ? x.type : null, off: fromBank ? C.r2(x.off || 0) : 0,
    hold: !!m.payHold || !!C.num(m.balanceAdj),
    bills: C.billEvents(m, tod, C.addDays(fl.to, 1), opt).filter(e => !e.early).slice(0, 60).map(e => ({ d: e.date, n: e.name.slice(0, 40), a: C.r2(e.amount) })) };
}
let pushT = null;
/* After any change, a moment later: the plan, if it has changed since it was last sent. */
function feedPlanSoon() {
  if (!feedsOn() || !S.feeds.push) return;
  clearTimeout(pushT);
  pushT = setTimeout(feedPlanSync, 2500);
}
async function feedPlanSync() {
  const p = feedsOn() && S.feeds.push;
  if (!p || p.lost) return;
  const plan = feedPlan(), json = JSON.stringify(plan);
  if (json === feedRun.planSent) return;
  try {
    await relay('/push/plan', { method: 'POST', body: { id: p.id, plan } });
    feedRun.planSent = json;
  } catch (e) {
    if (e.code === 'PUSH_UNKNOWN' && S.feeds.push === p) { p.lost = true; quietSave(); softRender(); }
  }
}
async function pushOn() {
  if (!pushOK()) { toast(pushIphoneTab() ? 'Add the app to your Home Screen first, then turn this on from there' : 'This browser cannot show notifications'); return; }
  feedRun.pushBusy = true; render();
  try {
    if ((await Notification.requestPermission()) !== 'granted') throw feedErr('DENIED', 'Notifications are turned off for this app in the phone’s settings.');
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r, no) => setTimeout(() => no(feedErr('NO_SW', 'The app is not installed properly: open it from its own address and try again.')), 8000))]);
    const { key } = await relay('/push/key');
    const old = await reg.pushManager.getSubscription();
    if (old) await old.unsubscribe().catch(() => { });
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) });
    const plan = feedPlan();
    const r = await relay('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), app: location.origin + location.pathname, plan } });
    S.feeds.push = { id: r.id, on: C.today() };
    feedRun.planSent = JSON.stringify(plan);
    quietSave();
    toast(r.sent ? 'Morning summary on: one is on its way now' : 'Morning summary on');
  } catch (e) {
    toast(e.code === 'DENIED' || e.code === 'NO_SW' ? e.message : e.name === 'NotAllowedError' ? 'Notifications are turned off for this app in the phone’s settings.' : `That didn’t work: ${e.message}`);
  } finally { feedRun.pushBusy = false; render(); }
}
async function pushOffNow() {
  const p = S.feeds.push;
  S.feeds.push = null; feedRun.planSent = null; quietSave(); render();
  toast('Morning summary off');
  if (p && !p.lost) relay('/push/unsubscribe', { method: 'POST', body: { id: p.id } }).catch(() => { });
  try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) { }
}
function pushRow() {
  const p = S.feeds.push, busy = feedRun.pushBusy;
  const sub = p ? (p.lost ? '<span class="neg">The relay has lost it (a new relay?): turn it on again.</span>' : 'On: at 8am each day, what is safe to spend and the bills due.')
    : pushOK() ? 'A notification at 8am: what is safe to spend, and the bills leaving today and tomorrow.'
    : pushIphoneTab() ? 'On an iPhone, add the app to your Home Screen (Share, then Add to Home Screen) and open it from there to turn this on.'
    : 'This browser cannot show notifications.';
  const btn = p && !p.lost ? `<button class="btn ghost sm" data-act="pushOff">Turn off</button>`
    : pushOK() ? `<button class="btn sm" data-act="pushOn"${busy ? ' disabled' : ''}>${busy ? 'Turning on…' : p ? 'Turn on again' : 'Turn on'}</button>` : '';
  return `<div class="row feedrow" id="pushrow"><i class="ico">${svg(ICONS.bell)}</i><div class="l"><b>Morning summary</b><small>${sub}</small></div>${btn ? `<div class="btnrow end">${btn}</div>` : ''}</div>`;
}

/* ---------- pull to refresh ----------
   On Home and Money, pulling down from the top reads every link again, the
   way a bank's app does. A finger that starts anywhere but the very top of
   the page, or while a box is being typed in, scrolls as normal. */
const FEED_PULL_PX = 70;
function feedPullable() {
  return feedsOn() && (tab === 'home' || tab === 'money') && !midEdit() && !$('#dlg[open]') && !$('#lock:not([hidden])')
    && Object.keys(FEED_SLOTS).some(k => feedLinked(k) && !feedLinked(k).gone);
}
async function feedPull() {
  if (feedRun.pulling) return;
  const slots = Object.keys(FEED_SLOTS).filter(k => feedLinked(k) && !feedLinked(k).gone);
  if (!slots.length) return;
  feedRun.pulling = true; feedPtr(1, true);
  try {
    const ok = await Promise.all(slots.map(k => feedRefresh(k, 'pull')));
    // a toast with something to do in it (a bill ticked off, with Undo) is left showing
    const t = $('#toast');
    if (ok.every(Boolean) && !(t.classList.contains('show') && t.querySelector('button')))
      toast(`Updated from ${feedList(slots.map(k => feedLinked(k) ? feedLinked(k).bank : FEED_SLOTS[k].fallback))}`);
  } finally { feedRun.pulling = false; feedPtr(0); }
}
/* The round arrow that comes down with the finger, and spins while reading. */
function feedPtr(f, spin) {
  const el = $('#ptr');
  if (!el) return;
  el.classList.toggle('spin', !!spin);
  el.classList.toggle('ready', f >= 1);
  el.style.setProperty('--pull', Math.max(0, Math.min(f, 1.4)).toFixed(3));
  el.hidden = !(f > 0 || spin);
}
(() => {
  let y0 = null, dy = 0;
  document.addEventListener('touchstart', e => {
    y0 = null;
    if (e.touches.length !== 1 || window.scrollY > 0 || feedRun.pulling || !feedPullable()) return;
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (window.scrollY > 0 || dy <= 0) { feedPtr(0); return; }
    feedPtr(dy / FEED_PULL_PX);
  }, { passive: true });
  const end = () => {
    if (y0 === null) return;
    const go = dy >= FEED_PULL_PX && window.scrollY <= 0;
    y0 = null; dy = 0;
    if (go) feedPull(); else feedPtr(0);
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => { y0 = null; dy = 0; if (!feedRun.pulling) feedPtr(0); }, { passive: true });
})();

/* ---------- linking ---------- */
function feedState() {
  const a = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function feedLoadBanks() {
  if (feedRun.banks || feedRun.loadingBanks) return feedRun.banks;
  feedRun.loadingBanks = true;
  try { feedRun.banks = (await relay('/banks?country=GB')).banks || []; }
  finally { feedRun.loadingBanks = false; }
  return feedRun.banks;
}
async function feedStart(slot, name) {
  if (feedRun.starting || !feedsOn()) return;
  feedRun.starting = slot; feedRun.note[slot] = null; render();
  try {
    if (!name) {                                       // the card: whatever Enable Banking calls American Express here
      const list = await feedLoadBanks();
      const amex = list.find(b => /american express/i.test(b.name));
      if (!amex) throw feedErr('NO_SUCH_BANK', 'Enable Banking does not list American Express for the UK right now.');
      name = amex.name;
    }
    const state = feedState();
    const r = await relay('/link', { method: 'POST', body: { name, country: 'GB', state, back: location.origin + location.pathname } });
    if (!r.url) throw feedErr('NO_URL', 'The relay sent no address for the bank.');
    S.feeds.pending = { slot, bank: name, state, url: r.url, at: new Date().toISOString() };
    feedRun.picking = null;
    quietSave();
  } catch (e) {
    feedRun.note[slot] = e.code === 'NO_SUCH_BANK' || e.code === 'NO_URL' ? e.message : feedErrText(slot, e);
  } finally { feedRun.starting = null; render(); }
}
/* One try at collecting the link; while the app is in front, it keeps trying
   for a few minutes after you come back to it. */
async function feedClaim() {
  const p = feedsOn() && S.feeds.pending;
  clearTimeout(feedRun.claimT);
  if (!p || feedRun.claiming || document.hidden) return;
  if (!(Date.now() - Date.parse(p.at) < FEED_CLAIM_MS)) { S.feeds.pending = null; quietSave(); softRender(); return; }
  feedRun.claiming = true;
  let again = true;
  try {
    const r = await relay('/claim?state=' + encodeURIComponent(p.state));
    if (!r.waiting) { feedTake(p, r); again = false; }
  } catch (e) {
    if (e.code === 'EXPIRED_LINK' && S.feeds.pending && S.feeds.pending.state === p.state) {
      again = false; S.feeds.pending = null; feedRun.note[p.slot] = 'That link was not finished in time. Connect it again.';
      quietSave(); softRender();
    }
  } finally {
    feedRun.claiming = false;
    if (again && Date.now() < feedRun.claimUntil) feedRun.claimT = setTimeout(feedClaim, FEED_POLL_MS);
  }
}
function feedTake(p, r) {
  if (!S.feeds.pending || S.feeds.pending.state !== p.state) return;       // cancelled while it was out
  const slot = p.slot;
  S.feeds.pending = null;
  const accounts = (Array.isArray(r.accounts) ? r.accounts : []).filter(a => isObj(a) && typeof a.uid === 'string' && a.uid).map(feedAccShape);
  if (r.error || !r.session || !accounts.length) {
    feedRun.note[slot] = r.error ? `${p.bank} didn't link: ${r.message || r.error}.`
      : 'Linked, but no accounts came back. Enable Banking only passes on accounts added to your application in its control panel: add this one there, then connect again.';
    quietSave(); softRender(); return;
  }
  const old = S.feeds[slot], bank = typeof r.bank === 'string' && r.bank ? r.bank : p.bank;
  S.feeds[slot] = { bank, session: String(r.session), until: typeof r.until === 'string' ? r.until : null, accounts,
    account: C.feedAccount(accounts, FEED_SLOTS[slot].kind).uid, at: null, figure: null, how: null, gone: false };
  feedRun.err[slot] = null; feedRun.tried[slot] = 0; feedRun.wait[slot] = 0; feedRun.note[slot] = null;
  // the link this replaces is ended at the bank too, rather than left to run out
  if (old && old.session && old.session !== r.session) relay('/unlink', { method: 'POST', body: { session: old.session } }).catch(() => { });
  quietSave();
  toast(`${bank} linked`);
  feedRefresh(slot);
}
const feedAccShape = a => ({ uid: a.uid, label: typeof a.label === 'string' ? a.label.slice(0, 60) : null, type: typeof a.type === 'string' ? a.type : null,
  currency: typeof a.currency === 'string' ? a.currency : null, ends: typeof a.ends === 'string' ? a.ends.slice(-4) : null,
  limit: typeof a.limit === 'number' && isFinite(a.limit) ? a.limit : null });
async function feedCheck() {
  if (!feedsOn() || feedRun.checking) return;
  feedRun.checking = true; feedRun.health = null; softRender();
  try {
    const h = await relay('/health');
    const bad = (h.checks || []).find(c => !c.ok);
    feedRun.health = { ok: !!h.ok, text: h.ok ? 'Ready' : bad ? bad.text : 'Not set up yet' };
  } catch (e) {
    feedRun.health = { ok: false, text: e.code === 'OFFLINE' ? 'Could not reach it: check the address' : e.message };
  } finally { feedRun.checking = false; softRender(); }
}
/* A backup restored keeps this phone's own links and relay, and only fills
   in what this phone has not got. */
function feedsKeep(incoming, mine) {
  if (!isObj(mine)) return incoming;
  const out = isObj(incoming) ? incoming : {};
  if (mine.relay) out.relay = mine.relay;
  Object.keys(FEED_SLOTS).forEach(k => { if (isObj(mine[k])) out[k] = mine[k]; });
  if (mine.pending) out.pending = mine.pending;
  out.push = mine.push || null;                       // a phone's notifications are its own
  return out;
}

/* ---------- what the screens show ---------- */
/* Settings: the relay, and a row for each link. */
function feedsCard() {
  if (PAY_ONLY || !feedsShown()) return '';
  const f = S.feeds;
  let h = `<div class="card" id="feeds"><h2>Bank feeds<span class="hint">${feedsOn() && (f.bank || f.amex) ? 'on' : 'off'}</span></h2>
    <div class="muted">Your bank balance and your American Express card, read from the banks through open banking, so they keep themselves up to date.</div>`;
  if (!f.relay || feedRun.editRelay) {
    h += `<div class="grid2 mt12"><div class="full">${field('Relay address', `<input type="url" id="fb_relay" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://decs-bank.you.workers.dev" value="${esc(f.relay || '')}">`)}</div></div>
      ${f.relay ? `<div class="btnrow"><button class="btn ghost sm" data-act="feedRelayDone">Keep ${esc(f.relay.replace(/^https?:\/\//, ''))}</button></div>` : ''}
      ${detailsBlock('feedsetup', 'Setting it up, once', `<div class="note">The app can't reach the banks on its own, so it goes through a small relay of your own: free, and set up once, on a computer, in about twenty minutes.
        <ol class="steps"><li>At <b>enablebanking.com</b>, sign in and register a <b>Production</b> application. It downloads a <b>.pem</b> key file named after its ID.</li>
        <li>In Enable Banking's control panel, link your own current account and American Express card to it. That turns it on for your accounts only, free.</li>
        <li>At <b>cloudflare.com</b>, make a Worker, paste in <b>relay/worker.js</b> from this app's code, and give it the ID, the key, and a KV store called <b>LINKS</b>.</li>
        <li>Add the Worker's address with <b>/callback</b> on the end to the application's redirect addresses, then paste the Worker's address here.</li></ol>
        Every click is in <a href="https://github.com/Deccyf/Decs-app/blob/main/relay/README.md" target="_blank" rel="noopener">the setup guide</a>. Open the Worker's address in a browser at any point and it says what is still missing.</div>`)}`;
    return h + '</div>';
  }
  const hl = feedRun.checking ? 'Checking…' : feedRun.health ? feedRun.health.text : '';
  h += `<div class="row"><div class="l"><b>Relay</b><small>${esc(f.relay.replace(/^https?:\/\//, ''))}${hl ? ` · <span class="${feedRun.health && !feedRun.health.ok ? 'neg' : ''}">${esc(hl)}</span>` : ''}</small></div>
      <div class="btnrow end"><button class="btn ghost sm" data-act="feedCheck">Check</button><button class="btn ghost sm" data-act="feedRelayEdit">Change</button></div></div>`;
  h += Object.keys(FEED_SLOTS).map(feedRow).join('') + pushRow() + feedManage();
  h += howTo('feeds', `Each is read when you open the app or come back to it, and at most every 15 minutes while it is open, or whenever you tap Refresh. The bank's figure goes in as if you had typed it: dated today and logged, so the spending sums work from it too. Where the bank's available balance has your overdraft in it, the overdraft is taken off, since the app adds that itself.
    The card's figure goes in the same way. Type a card figure, or tap Pay now, and yours stands until American Express shows the payment (it usually takes a day or two), for up to ${C.FEED_HOLD_DAYS} days. After Pay now the payment also stays off your bank balance until the bank shows it leaving, for up to the same ${C.FEED_HOLD_DAYS} days.
    The morning summary comes from your relay: each time the figures change, the app hands it what is safe to spend, the balance it came from, pay day and the bills to come (names, dates and amounts), and at 8am it reads the bank once and sends the notification. That plan is kept in your relay's storage, in your own Cloudflare account.
    A link lasts as long as the bank allows, usually 90 or 180 days, and Home says when one is about to end. The links go into backups along with everything else, so keep a backup file as safe as the figures in it, and disconnect here if one goes astray.`);
  return h + '</div>';
}
/* One block for each link: what it is, how it stands, and the one thing to
   do about it. Choosing another account and disconnecting are folded below. */
function feedRow(slot) {
  const f = S.feeds, def = FEED_SLOTS[slot], x = feedLinked(slot), p = f.pending && f.pending.slot === slot ? f.pending : null;
  const note = feedRun.note[slot] ? `<div class="banner mt8">${esc(feedRun.note[slot])}</div>` : '';
  const block = inner => `<div class="feedslot" data-slot="${slot}">${inner}${note}</div>`;
  const head = (name, sub, btn) => `<div class="row feedrow" data-slot="${slot}"><i class="ico">${svg(slot === 'amex' ? ICONS.card : ICONS.bank)}</i><div class="l"><b>${esc(name)}</b><small>${sub}</small></div>${btn ? `<div class="btnrow end">${btn}</div>` : ''}</div>`;
  const starting = feedRun.starting === slot;
  if (p) return block(head(def.name, `Waiting for ${esc(p.bank)}: approve it there, then come back here.`)
    + `<div class="btnrow"><a class="btn teal" href="${esc(p.url)}" target="_blank" rel="noopener" data-act="feedGo">Go to ${esc(p.bank)}</a>
      <button class="btn ghost" data-act="feedCancel">Cancel</button></div>`);
  if (!x && feedRun.picking === slot) {
    const list = feedRun.banks || [];
    return block(head(def.name, 'Choose your bank, then approve it there.')
      + (!feedRun.banks ? '<div class="muted">Getting the list of banks…</div>' : `<div class="field"><label for="fb_pick">Your bank</label><select id="fb_pick">
        <option value="">Choose…</option>${list.map(b => `<option${b.name === feedRun.choice ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>`)
      + `<div class="btnrow"><button class="btn" data-act="feedConnect" data-slot="${slot}"${starting || !feedRun.banks ? ' disabled' : ''}>${starting ? 'Starting…' : 'Connect'}</button>
        <button class="btn ghost" data-act="feedPickOff">Cancel</button></div>`);
  }
  if (!x) return block(head(def.name, `Not linked: ${slot === 'bank' ? 'the balance is typed' : 'the card is typed'}`,
    `<button class="btn sm" data-act="${slot === 'bank' ? 'feedPick' : 'feedConnect'}" data-slot="${slot}"${starting ? ' disabled' : ''}>${starting ? 'Starting…' : slot === 'bank' ? 'Connect your bank' : 'Connect'}</button>`));
  const acc = feedAcc(x), left = C.feedEnds(x.until, C.today()), busy = !!feedRun.busy[slot], err = feedRun.err[slot];
  const status = busy ? 'Updating…' : x.gone ? 'The link has ended' : err ? feedErrText(slot, err)
    : x.at ? `${C.gbp(x.figure)} at ${feedWhen(x.at)}` : 'Not read yet';
  return block(head(x.bank, `${esc(feedAccName(acc))} · <span class="${x.gone || (err && !busy) ? 'neg' : ''}">${esc(status)}</span>${
      left !== null && !x.gone ? ` · ${left < 0 ? 'ended' : 'until'} ${esc(C.fmtD(x.until.slice(0, 10)))}` : ''}`,
    x.gone || (left !== null && left <= 7)
      ? `<button class="btn sm" data-act="feedConnect" data-slot="${slot}" data-bank="${esc(x.bank)}"${starting ? ' disabled' : ''}>${starting ? 'Starting…' : 'Connect again'}</button>`
      : `<button class="btn ghost sm" data-act="feedRefresh" data-slot="${slot}"${busy ? ' disabled' : ''}>Refresh</button>`));
}
const feedAccName = a => `${a.label || (a.type === 'CARD' ? 'Card' : a.type === 'SVGS' ? 'Savings' : 'Account')}${a.ends ? ' ••' + a.ends : ''}`;
/* Set once and left: another account on the same link, or the link taken off. */
function feedManage() {
  const linked = Object.keys(FEED_SLOTS).filter(k => isObj(S.feeds[k]));
  if (!linked.length) return '';
  return detailsBlock('feedmanage', 'Change account or disconnect', linked.map(k => { const x = S.feeds[k];
    return `<div class="feedslot">${x.accounts.length > 1 ? `<div class="field mt8"><label for="fb_acc_${k}">${esc(x.bank)}: account to read</label><select id="fb_acc_${k}" data-feed-account="${k}">${x.accounts.map(a =>
      `<option value="${esc(a.uid)}"${a.uid === x.account ? ' selected' : ''}>${esc(feedAccName(a))}</option>`).join('')}</select></div>` : ''}
      <div class="btnrow"><button class="btn danger sm" data-act="feedDrop" data-slot="${k}">Disconnect ${esc(x.bank)}</button></div></div>`; }).join('')
    + '<div class="note">Disconnecting ends the link at the bank too. The figures stay as they are, and go back to being typed.</div>');
}
/* Money: a figure the bank fills in is shown, not offered as a box to type
   in, since it keeps itself up to date. Edit opens the box for the times it
   is wrong; Done folds it away again. */
function feedFigure(slot, label, shown, box) {
  if (PAY_ONLY || !feedLinked(slot)) return box;
  if (feedRun.edit[slot]) return box + `<div class="btnrow end"><button class="linkbtn" data-act="feedEditDone" data-slot="${slot}">Done</button></div>`;
  return `<div class="readrow${slot === 'bank' ? ' mt12' : ''}" data-slot="${slot}"><div class="l"><small>${esc(label)}</small><b>${shown}</b></div>
    <button class="linkbtn" data-act="feedEdit" data-slot="${slot}" aria-label="Edit ${esc(label.toLowerCase())}">Edit</button></div>`;
}
/* Money: under the figure the link fills in, where it came from and when. */
function feedLine(slot) {
  if (PAY_ONLY) return '';
  const x = feedLinked(slot);
  if (!x) return slot === 'bank' ? `<div class="feedline"><span>Typed by you.</span><button class="linkbtn" data-act="tab" data-tab="settings">Read it from your bank</button></div>` : '';
  const busy = !!feedRun.busy[slot], err = feedRun.err[slot];
  const text = busy ? `Updating from ${x.bank}…` : x.gone ? `The ${x.bank} link has ended.` : err ? feedErrText(slot, err)
    : x.at ? `From ${x.bank} at ${feedWhen(x.at)}.` : `Linked to ${x.bank}.`;
  const held = slot === 'amex' ? S.money.amexHold : S.money.payHold;
  return `<div class="feedline${x.gone || (err && !busy) ? ' bad' : ''}" data-slot="${slot}"><span>${esc(text)}${!held ? ''
    : slot === 'amex' ? ` Yours is kept until ${esc(x.bank)} shows the payment, at most until ${esc(C.fmtDM(C.addDays(held.on, C.FEED_HOLD_DAYS)))}.`
    : ` The ${C.gbp(held.amt)} paid to the card stays off until ${esc(x.bank)} shows it, at most until ${esc(C.fmtDM(C.addDays(held.on, C.FEED_HOLD_DAYS)))}.`}</span>${x.gone
    ? '<button class="linkbtn" data-act="tab" data-tab="settings">Connect again</button>'
    : `<button class="linkbtn" data-act="feedRefresh" data-slot="${slot}"${busy ? ' disabled' : ''}>Refresh</button>`}</div>`;
}
/* Money: where the money went since pay day, from the payments the bank and
   the card have shown, bills and paying off the card left out. */
function feedWentCard(p) {
  if (PAY_ONLY) return '';
  const links = ['bank', 'amex'].map(feedLinked).filter(x => x && x.seen && x.seen.length);
  if (!links.length) return '';
  const tod = C.today();
  const paid = ((p && (p.allRows || p.rows)) || []).map(r => r.payday).filter(d => C.isDate(d) && d <= tod).sort().pop();
  const from = paid && paid >= C.addDays(tod, -(FEED_TXN_DAYS - 1)) ? paid : C.addDays(tod, -30);
  const all = [].concat(...links.map(x => x.seen)), skip = {};
  all.forEach(t => { if (t.b) skip[C.txnKey(t)] = 1; });
  const r = C.feedPlaces(all, from, tod, skip);
  const recent = all.filter(t => t.date >= from).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25);
  const row = g => `<div class="row"><div class="l"><b>${esc(g.name)}</b><small>${g.count} payment${g.count === 1 ? '' : 's'} · last ${esc(C.fmtDM(g.last))}</small></div><div class="num">${C.gbp(g.total)}</div></div>`;
  return `<div class="card" id="went"><h2>Where it went<span class="hint">since ${esc(paid === from ? 'pay day' : C.fmtDM(from))}</span></h2>
    ${r.count ? `<div class="flowhero"><div><div class="amt">${pence(C.gbp(r.total))}</div><div class="muted small">on ${r.count} payment${r.count === 1 ? '' : 's'} besides your bills, since ${esc(C.fmtDM(from))}</div></div></div>
    <div class="places">${r.places.slice(0, 6).map(row).join('')}</div>
    ${r.places.length > 6 ? detailsBlock('places', `${r.places.length - 6} more place${r.places.length - 6 === 1 ? '' : 's'}`, r.places.slice(6).map(row).join('')) : ''}`
    : `<div class="muted">Nothing has left besides your bills since ${esc(C.fmtDM(from))}.</div>`}
    ${detailsBlock('recent', 'Latest payments', `<div class="ledger">${recent.map(t => `<div class="lrow${t.b ? ' gone' : ''}"><div class="ld"><span>${esc(C.DOW[C.dow(t.date)])}</span>${+t.date.slice(8)}</div>
      <div class="ln"><b>${esc(C.txnName(t.name))}</b><small>${t.b ? `bill${typeof t.b === 'string' ? ': ' + esc(t.b) : ''}` : ''}${t.pending ? `<span class="moved">pending</span>` : ''}</small></div><div class="lv">-${C.gbp(t.amount)}</div></div>`).join('')}</div>`)}
    <div class="note">From the payments ${esc(links.map(x => x.bank).join(' and '))} ${links.length > 1 ? 'show' : 'shows'}, read at most once an hour. Bills and paying off the card are left out.</div></div>`;
}
/* Home: a link that has ended, or is about to. */
function feedNudges(tod) {
  const out = [];
  if (!feedsOn()) return out;
  Object.keys(FEED_SLOTS).forEach(k => {
    const x = feedLinked(k); if (!x) return;
    const left = C.feedEnds(x.until, tod), what = FEED_SLOTS[k].figure;
    if (x.gone || (left !== null && left < 0)) out.push(['bad', `<b>The ${esc(x.bank)} link has ended.</b> ${what} has stopped updating — connect it again.`, 'settings']);
    else if (left !== null && left <= 7) out.push(['', `<b>The ${esc(x.bank)} link ends ${left === 0 ? 'today' : left === 1 ? 'tomorrow' : 'in ' + left + ' days'}.</b> Connect it again to keep ${what.toLowerCase()} updating.`, 'settings']);
  });
  return out;
}

/* ---------- what the buttons do ---------- */
const FEED_ACTIONS = {
  feedRefresh(d) { feedRefresh(d.slot, true); },
  feedEdit(d) {
    feedRun.edit[d.slot] = true; render();
    const el = $(`[data-set="money.${d.slot === 'bank' ? 'balance' : 'amex'}"]`);
    if (el) { el.focus(); if (el.select) el.select(); }
  },
  feedEditDone(d) { feedRun.edit[d.slot] = false; render(); },
  pushOn() { pushOn(); },
  pushOff() { pushOffNow(); },
  feedCheck() { feedCheck(); },
  feedRelayEdit() { feedRun.editRelay = true; render(); const el = $('#fb_relay'); if (el) el.focus(); },
  feedRelayDone() { feedRun.editRelay = false; render(); },
  async feedPick(d) {
    feedRun.picking = d.slot; feedRun.note[d.slot] = null; render();
    try { await feedLoadBanks(); } catch (e) { feedRun.picking = null; feedRun.note[d.slot] = feedErrText(d.slot, e); }
    render();
  },
  feedPickOff() { feedRun.picking = null; render(); },
  feedConnect(d) {
    if (d.bank) { feedStart(d.slot, d.bank); return; }            // connecting again: the same bank
    if (d.slot === 'amex') { feedStart('amex', null); return; }
    const name = feedRun.choice || ($('#fb_pick') && $('#fb_pick').value);
    if (!name) { toast('Choose your bank first'); return; }
    feedStart(d.slot, name);
  },
  feedGo() { feedRun.claimUntil = Date.now() + 10 * 60 * 1000; setTimeout(feedClaim, FEED_POLL_MS); },   // the link opens on its own
  feedCancel() { S.feeds.pending = null; quietSave(); render(); },
  async feedDrop(d) {
    const x = S.feeds[d.slot];
    if (!x) return;
    if (!await confirmDlg(`Disconnect ${x.bank}?`, `${esc(FEED_SLOTS[d.slot].figure)} stops updating on its own and goes back to being typed. The figures stay as they are.`, 'Disconnect')) return;
    if (S.feeds[d.slot] !== x) return;
    S.feeds[d.slot] = null; feedRun.err[d.slot] = null;
    if (d.slot === 'amex') S.money.amexHold = null;
    if (d.slot === 'bank') S.money.payHold = null;     // typed from here on: the payment stays off until the next balance typed
    quietSave(); render();
    toast(`${x.bank} disconnected`);
    relay('/unlink', { method: 'POST', body: { session: x.session } }).catch(() => { });
  },
};
/* The boxes in the Bank feeds card, which are settings rather than figures. */
function feedChanged(el) {
  if (el.id === 'fb_pick') { feedRun.choice = el.value; return true; }
  if (el.id === 'fb_relay') {
    const v = cleanRelay(el.value);
    if (v === undefined) { toast("That isn't a web address starting https://"); render(); return true; }
    S.feeds.relay = v; feedRun.editRelay = false; feedRun.health = null; feedRun.banks = null;
    quietSave(); render();
    if (v) feedCheck();
    return true;
  }
  if (el.dataset.feedAccount) {
    const x = S.feeds[el.dataset.feedAccount];
    if (!x || !x.accounts.some(a => a.uid === el.value)) return true;
    x.account = el.value; x.at = null; x.figure = null;
    quietSave(); feedRefresh(el.dataset.feedAccount, true);
    return true;
  }
  return false;
}
