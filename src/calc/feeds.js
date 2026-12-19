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
