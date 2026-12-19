
/* Fill in anything a backup is missing. A file from an older version — or a
   half-finished one — must never leave the app with a blank screen. */
function normalize() {
  if (!S || typeof S !== 'object') S = clone(SEED);
  const arr = (o, k) => { if (!Array.isArray(o[k])) o[k] = []; };
  const obj = (o, k) => { if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {}; };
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
  ['house', 'classic', 'mega', 'psm', 'games'].forEach(k => { arr(S, k); S[k] = S[k].filter(isObj); });
  obj(S, 'money'); obj(S, 'pay');
  if (!C.isDate(S.backupOn)) S.backupOn = null;
  fixMoney(S.money);
  fixPay(S.pay);
  fixLists();
  fixWifi();
  fixFeeds();

  /* ---- money: the savings pot, the bank balance, bills, debts, months ---- */
  function fixMoney(m) {
    ['bills', 'months', 'debts'].forEach(k => { arr(m, k); m[k] = m[k].filter(isObj); });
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
    // a card figure typed while the card is linked: what the card showed then, and the day
    if (!isObj(m.amexHold) || !C.isDate(m.amexHold.on) || !(typeof m.amexHold.was === 'number' && isFinite(m.amexHold.was))) m.amexHold = null;
    // Pay now with the bank linked: the amount, the bank's last reading before it, and the day
    if (!isObj(m.payHold) || !C.isDate(m.payHold.on) || !(typeof m.payHold.amt === 'number' && m.payHold.amt > 0)
      || !(m.payHold.was === null || (typeof m.payHold.was === 'number' && isFinite(m.payHold.was)))) m.payHold = null;
    m.balanceAdj = C.r2(C.num(m.balanceAdj));
    if (!Array.isArray(m.balanceLog)) m.balanceLog = [];
    m.balanceLog = m.balanceLog.filter(x => isObj(x) && C.isDate(x.on)).slice(-LOG_MAX);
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
  }

  /* ---- pay ---- */
  function fixPay(P) {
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
  }

  /* ---- the lists and the games log ---- */
  function fixLists() {
    if (Array.isArray(S.goals)) S.goals = S.goals.join('\n');
    if (typeof S.goals !== 'string') S.goals = '';
    ['house', 'games'].forEach(k => S[k].forEach(ident));
    S.games.forEach(g => { if (!C.isDate(g.date)) g.date = null; text(g, 'game', 'notes'); if (blankish(g.game)) g.game = ''; });
    S.house.forEach(j => { if (!['To do', 'In progress', 'Done'].includes(j.status)) j.status = 'To do'; text(j, 'job', 'notes'); day(j, 'dateDone'); });
    S.classic.forEach(c => text(c, 'set', 'no', 'card', 'grade'));
    S.mega.forEach(c => text(c, 'no', 'card', 'grade'));
    S.psm.forEach(p => { text(p, 'titles'); if (!blankish(p.released) && !C.isMonth(p.released)) p.released = null; });
  }

  /* ---- Wi-Fi tests ---- */
  function fixWifi() {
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

  /* ---- bank feeds: the relay's address, each link, and one being made ---- */
  function fixFeeds() {
    obj(S, 'feeds');
    const f = S.feeds, slots = Object.keys(FEED_SLOTS);
    f.relay = typeof f.relay === 'string' && cleanRelay(f.relay) ? cleanRelay(f.relay) : null;
    // a link is a session and at least one account to read; anything less cannot be read, so it is dropped
    slots.forEach(k => {
      const x = f[k];
      if (!isObj(x) || typeof x.session !== 'string' || !x.session || !Array.isArray(x.accounts)) { f[k] = null; return; }
      x.accounts = x.accounts.filter(a => isObj(a) && typeof a.uid === 'string' && a.uid).map(feedAccShape);
      if (!x.accounts.length) { f[k] = null; return; }
      if (typeof x.bank !== 'string' || !x.bank.trim()) x.bank = k === 'amex' ? 'American Express' : 'Your bank';
      if (!x.accounts.some(a => a.uid === x.account)) x.account = C.feedAccount(x.accounts, FEED_SLOTS[k].kind).uid;
      ['until', 'at'].forEach(t => { if (typeof x[t] !== 'string' || isNaN(Date.parse(x[t]))) x[t] = null; });
      x.figure = typeof x.figure === 'number' && isFinite(x.figure) ? x.figure : null;
      if (typeof x.how !== 'string') x.how = null;
      x.gone = x.gone === true;
      // the payments read lately, and what the app made of them
      if (typeof x.txnAt !== 'string' || isNaN(Date.parse(x.txnAt))) x.txnAt = null;
      x.seen = (Array.isArray(x.seen) ? x.seen : []).map(feedSeenShape).filter(Boolean).slice(0, FEED_SEEN_MAX);
      x.ticked = isObj(x.ticked) ? Object.fromEntries(Object.entries(x.ticked).filter(([k, v]) => /^[^|]+\|\d{4}-\d{2}$/.test(k) && typeof v === 'string')) : {};
      x.refused = (Array.isArray(x.refused) ? x.refused : []).filter(v => typeof v === 'string' && /^[^|]+\|\d{4}-\d{2}$/.test(v)).slice(-FEED_REFUSED_MAX);
      x.payees = isObj(x.payees) ? Object.fromEntries(Object.entries(x.payees).filter(([k, v]) => typeof v === 'string' && v).map(([k, v]) => [k, v.slice(0, 24)])) : {};
    });
    // the morning summary: the id the relay knows this phone's subscription by
    f.push = isObj(f.push) && typeof f.push.id === 'string' && /^[A-Za-z0-9_-]{24,64}$/.test(f.push.id)
      ? { id: f.push.id, on: typeof f.push.on === 'string' ? f.push.on : null, lost: f.push.lost === true } : null;
    const p = f.pending;
    if (!isObj(p) || !slots.includes(p.slot) || typeof p.state !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(p.state)
      || typeof p.url !== 'string' || !/^https:\/\//.test(p.url) || typeof p.at !== 'string' || isNaN(Date.parse(p.at))) f.pending = null;
    else if (typeof p.bank !== 'string' || !p.bank) p.bank = FEED_SLOTS[p.slot].fallback;
  }
}
