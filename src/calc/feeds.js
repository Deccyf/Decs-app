  /* ---------- bank feeds ----------
     A bank answers "what is the balance" with several figures, each a type
     from the ISO 20022 list: booked (what has cleared), available (what can be
     spent, which some banks work out with the overdraft in it), expected
     (booked plus what is still pending). These pick the one this app means.
     The relay hands them over as { type, amount, currency }, with the amount
     as text, the way Enable Banking gives it. */
  // spendable now, best first: expected has the pending card payments in it and never an overdraft
  const FEED_AVAIL = ['XPCD', 'ITAV', 'CLAV', 'OPAV', 'FWAV'];
  const FEED_BOOKED = ['ITBD', 'CLBD', 'OPBD', 'PRCD', 'VALU'];
  // a card's balance is what is owed on it; "available" on a card is the credit left, which is not
  const FEED_OWED = ['XPCD', 'ITBD', 'CLBD', 'OPBD', 'PRCD', 'VALU', 'OTHR', 'INFO'];
  function feedFigures(balances) {
    const rows = (Array.isArray(balances) ? balances : []).filter(b => b && typeof b === 'object')
      .map(b => ({ type: String(b.type || 'OTHR').toUpperCase(), amount: parseFloat(b.amount), currency: b.currency || null }))
      .filter(b => isFinite(b.amount));
    // an account that reports in two currencies: the pounds are the ones that pay the bills
    const gbp = rows.filter(b => b.currency === 'GBP');
    return gbp.length ? gbp : rows;
  }
  const firstOf = (rows, order) => { for (const t of order) { const b = rows.find(x => x.type === t); if (b) return b; } return null; };
  /* The current account. The overdraft is a setting of its own here and is
     added as room to spend, so a bank's available figure with the overdraft
     already in it would count it twice. That figure gives itself away by being
     more than the booked one — pending items only ever take an available
     balance down. Then the limit comes off it, which keeps the pending
     payments counted: the account's own limit, or else the overdraft set in
     the app, which the caller passes in its place. If neither fits, the
     booked figure is used. */
  function feedBalance(balances, limit) {
    const rows = feedFigures(balances);
    if (!rows.length) return null;
    const avail = firstOf(rows, FEED_AVAIL), booked = firstOf(rows, FEED_BOOKED);
    if (avail && booked && avail.amount > booked.amount + 1) {
      const lim = Math.abs(num(limit));
      if (lim && avail.amount - lim <= booked.amount + 1) return { amount: r2(avail.amount - lim), type: avail.type, how: 'less overdraft' };
      return { amount: r2(booked.amount), type: booked.type, how: 'booked' };
    }
    const b = avail || booked || rows[0];
    return { amount: r2(b.amount), type: b.type, how: avail ? 'available' : booked ? 'booked' : 'other' };
  }
  /* A credit card: what is owed. Banks write a card's balance with either
     sign, so it is taken as a size. A card that shows only the credit left is
     worked out from its limit. */
  function feedOwed(balances, limit) {
    const rows = feedFigures(balances);
    const b = firstOf(rows, FEED_OWED);
    if (b) return { amount: r2(Math.abs(b.amount)), type: b.type, how: 'balance' };
    const av = firstOf(rows, FEED_AVAIL), lim = Math.abs(num(limit));
    if (av && lim) return { amount: r2(Math.max(0, lim - av.amount)), type: av.type, how: 'limit less available' };
    return null;
  }
  /* Which of a link's accounts to read when nothing has been chosen: the
     current account for the bank, the card for a card. */
  function feedAccount(accounts, kind) {
    const list = (Array.isArray(accounts) ? accounts : []).filter(a => a && a.uid);
    const want = kind === 'card' ? 'CARD' : 'CACC';
    return list.find(a => a.type === want) || list.find(a => a.type !== 'SVGS' && a.type !== 'LOAN') || list[0] || null;
  }
  /* A card figure typed by hand, or cleared with Pay now, while the card is
     linked: the card company takes a day or two to show a payment, and until
     then its figure would put back what has just been paid. So the typed one
     stands until the card's own figure comes down below what it showed at the
     time — the payment has landed — or for FEED_HOLD_DAYS. */
  const FEED_HOLD_DAYS = 5;
  function feedHeld(hold, figure, tod) {
    if (!hold || !isDate(hold.on) || hold.was === null || hold.was === undefined || !isFinite(+hold.was)) return false;
    if (daysBetween(hold.on, tod || today()) >= FEED_HOLD_DAYS) return false;
    return !(r2(num(figure)) < r2(+hold.was));
  }
  /* The bank's side of Pay now. Until the payment leaves the account, each
     reading from the bank still has the money in it, so the card's amount stays
     off on top of the reading. It has gone once a reading is that much below
     the last one before Pay now (to within £1); and after FEED_HOLD_DAYS it is
     let go either way, the same as the card's side. True while still waiting. */
  function feedPaying(hold, figure, tod) {
    if (!hold || !isDate(hold.on) || !(num(hold.amt) > 0)) return false;
    if (daysBetween(hold.on, tod || today()) >= FEED_HOLD_DAYS) return false;
    if (hold.was === null || hold.was === undefined || !isFinite(+hold.was)) return true;
    return r2(num(figure)) > r2(+hold.was - num(hold.amt)) + 1;
  }
  /* Days until a link ends: negative once it has. Null when the bank did not say. */
  function feedEnds(until, tod) {
    if (typeof until !== 'string' || !isDate(until.slice(0, 10))) return null;
    return daysBetween(tod || today(), until.slice(0, 10));
  }
  /* ---------- payments read from the bank ----------
     The relay hands each payment out over as { id, date, amount, name,
     pending }: amount is what left, as a size. These tie them to the bills,
     so a bill that has gone ticks itself off, and add up the rest by where
     the money went. */
  // words that say nothing about who was paid
  const TXN_STOP = ['ltd', 'limited', 'plc', 'the', 'and', 'for', 'from', 'payment', 'payments', 'direct', 'debit', 'card', 'bill', 'bills',
    'ref', 'com', 'www', 'online', 'purchase', 'transfer', 'monthly', 'month', 'account', 'standing', 'order', 'visa', 'contactless', 'pos'];
  const txnWords = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !/^\d+$/.test(w) && !TXN_STOP.includes(w));
  /* Who a payment went to, as a few letters that stay the same from month to
     month: the payee's part of the description, without its reference numbers. */
  const txnPayee = s => String(s || '').split(' · ')[0].toLowerCase().replace(/[^a-z]+/g, ' ').trim().slice(0, 24);
  const txnKey = t => t.id ? 'i:' + t.id : `${t.date}|${r2(num(t.amount))}|${String(t.name || '').slice(0, 40)}`;
  const FEED_EARLY_DAYS = 7;          // how long before the day it is expected a payment can be taken to be that bill
  const FEED_LATE_DAYS = 4;           // and after it, for one that has been and gone
  /* Which bills the payments read from the bank are. events are the bill
     payments around today (C.billEvents from a fortnight back to a week on);
     txns the payments out. A payment counts as a bill when it went to the name
     on the bill (or the payee it went to last time) for about the amount, or
     for exactly the amount: to the penny, or £100 or more, since a whole few
     pounds spent somewhere else on the same week is too easily the same.
     Payments for bills that have been already claim theirs first, so last
     month's never ticks off this month's. Only a bill still to come is ticked
     — one dated today or before is counted as gone already — and not one
     ticked off before and taken back (refused, as "id|month"). Pending
     payments count only if pendingOK: a booked balance has not got them in it.
     Back come the ticks, the payees learnt, and the keys of every payment that
     was a bill, which are not day-to-day spending. */
  function feedMatchBills(events, txns, tod, opt) {
    opt = opt || {};
    tod = tod || today();
    const refused = opt.refused || [], payees = Object.assign({}, opt.payees || {});
    const list = (Array.isArray(txns) ? txns : []).filter(t => t && isDate(t.date) && num(t.amount) > 0 && (opt.pendingOK || !t.pending))
      .map(t => ({ t, key: txnKey(t), payee: txnPayee(t.name) }));
    const used = new Set(opt.used || []), bills = {}, ticks = [];
    const evs = (Array.isArray(events) ? events : []).filter(e => e && e.id && isDate(e.date) && num(e.amount) > 0);
    const past = evs.filter(e => e.early || e.date <= tod).sort((a, b) => a.date.localeCompare(b.date));
    const coming = evs.filter(e => !e.early && e.date > tod && !refused.includes(e.id + '|' + e.mk)).sort((a, b) => a.date.localeCompare(b.date));
    const pick = (e, from, to) => {
      const words = txnWords(e.name), amt = r2(num(e.amount)), learnt = payees[e.id];
      let best = null;
      list.forEach(c => {
        if (used.has(c.key) || c.t.date < from || c.t.date > to) return;
        const diff = Math.abs(r2(num(c.t.amount)) - amt);
        const named = (!!learnt && c.payee === learnt) || txnWords(c.t.name).some(x => words.some(w => x === w || (w.length >= 4 && x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))));
        const exact = diff < 0.005;
        if (!(named && diff <= Math.max(1, amt * 0.1)) && !(exact && (Math.round(amt * 100) % 100 !== 0 || amt >= 100))) return;
        const score = (named ? 2 : 0) + (exact ? 1 : 0), gap = Math.abs(daysBetween(e.due || e.date, c.t.date));
        if (!best || score > best.score || (score === best.score && gap < best.gap)) best = { c, score, gap };
      });
      if (!best) return null;
      used.add(best.c.key); bills[best.c.key] = e.name;
      if (best.c.payee) payees[e.id] = best.c.payee;
      return best.c;
    };
    past.forEach(e => { const d = e.due || e.date; pick(e, addDays(d, -FEED_EARLY_DAYS), addDays(d, FEED_LATE_DAYS)); });
    coming.forEach(e => {
      const c = pick(e, addDays(e.date, -FEED_EARLY_DAYS), tod);
      if (c) ticks.push({ id: e.id, mk: e.mk, name: e.name, amount: e.amount, on: c.t.date > tod ? tod : c.t.date, key: c.key, pending: !!c.t.pending });
    });
    return { ticks, payees, bills };
  }
  /* Where the money went between two days: payments out added up by who they
     went to, biggest first. Bills (by key) and paying off a card are left out:
     neither is day-to-day spending, and the card's own spending is added in
     from the card when it is linked. */
  function feedPlaces(txns, from, to, skip) {
    skip = skip || {};
    const by = new Map();
    let total = 0, count = 0;
    (Array.isArray(txns) ? txns : []).forEach(t => {
      if (!t || !isDate(t.date) || t.date < from || t.date > to || !(num(t.amount) > 0)) return;
      if (skip[txnKey(t)] || /american express|\bamex\b/i.test(t.name || '')) return;
      const k = txnPayee(t.name) || 'unknown';
      const g = by.get(k) || { name: txnName(t.name), total: 0, count: 0, last: t.date };
      g.total = r2(g.total + num(t.amount)); g.count++;
      if (t.date >= g.last) { g.last = t.date; g.name = txnName(t.name); }
      by.set(k, g); total = r2(total + num(t.amount)); count++;
    });
    return { places: [...by.values()].sort((a, b) => b.total - a.total || b.last.localeCompare(a.last)), total, count };
  }
  /* A bank's description made readable: the payee's part, without the card
     numbers and references, and not in capitals. */
  function txnName(s) {
    let n = String(s || '').split(' · ')[0].replace(/\s+/g, ' ').trim();
    n = n.replace(/\*[\w-]*$/, '').replace(/(\s+(\*|#)?[A-Z]*\d[\w*#/-]*)+$/i, '').replace(/[*#]+$/, '').trim() || n;
    if (n === n.toUpperCase()) n = n.toLowerCase().replace(/(^|[\s&'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    return n.slice(0, 40) || 'Unknown';
  }
