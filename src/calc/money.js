
  /* ---------- money ---------- */
  /* What a bill takes on a given day. A plain bill is its price. A bill linked
     to a type of debt is the repayments on that debt — but only on debts that
     still owe something by then, so a card that clears stops being paid for
     instead of going on costing its repayment every month for ever. Without a
     day, or a debt with no date to carry from, it is the full repayment, as it
     always was. */
  // anything not marked Long-term is short-term, everywhere: the list, the bill that pays it, the totals
  const debtType = d => d.type === 'Long-term' ? 'Long-term' : 'Short-term';
  function billAmount(b, debts, on, m, opt) {
    if (b.link) return r2(debts.filter(d => debtType(d) === b.link).reduce((a, d) => a + debtDue(d, m, on, opt), 0));
    return num(b.amount);
  }
  function debtDue(d, m, on, opt) {
    const pay = num(d.repayment);
    if (!pay || !on || !m || !d.balanceOn || on <= d.balanceOn) return pay;
    const before = debtNow(d, m, addDays(on, -1), opt);
    if (before.balance <= 0) return 0;
    // the last payment is only what is left, interest included — worked the same way debtNow works it
    return Math.min(pay, r2(before.balance + r2(before.balance * (num(d.apr) / 12))));
  }
  // the bill that pays a debt, where there is one, says which day the money leaves
  function fundingBill(d, m, tod) {
    return (m.bills || []).find(b => b.link && b.link === debtType(d)
      && (!isMonth(b.ended) || b.ended >= mkey(tod)) && num(b.dueDay) >= 1) || null;
  }
  /* The days a debt's repayments really leave from here on: the funding bill's
     dates where there is one — moved off weekends, missing its months off — and
     monthly from the day the balance was true where there is not, which is how
     debtNow carries it. The clear date is the last of these, not a count of
     months added to the first. */
  function payDates(d, m, n, tod, opt) {
    const from = isDate(d.balanceOn) && d.balanceOn > tod ? d.balanceOn : tod;
    const bill = fundingBill(d, m, tod);
    if (bill) {
      const perYear = 12 - (bill.skip || []).length;
      return perYear > 0 ? billDates(bill, addDays(from, 1), addMonths(from, Math.ceil(n * 12 / perYear) + 2), opt).slice(0, n).map(s => s.date) : [];
    }
    const anchor = isDate(d.balanceOn) ? d.balanceOn : from, out = [];
    let k = Math.max(1, (+from.slice(0, 4) - +anchor.slice(0, 4)) * 12 + (+from.slice(5, 7) - +anchor.slice(5, 7)) - 1);
    for (; out.length < n; k++) { const x = addMonths(anchor, k); if (x > from) out.push(x); }
    return out;
  }
  function moneyCalc(m, tod, opt, paid) {
    tod = tod || today();
    opt = opt || { shift: 'exact', bankHols: false };
    const debts = m.debts || [];
    /* Some bills change price on a date you already know — council tax every
       April, insurance on its renewal month. Nothing can look the new figure up,
       but the app can stop it going stale quietly by asking once a year. */
    const thisKey = mkey(tod);
    const debtCalc = debts.map(d => {
      const now = debtNow(d, m, tod, opt);
      // a fixed rate runs out on a month you already know; after that the figures here are guesswork
      const rateDue = /^\d{4}-\d{2}$/.test(d.rateEnds || '') && d.rateEnds <= thisKey ? d.rateEnds : null;
      const payoff = debtPayoff({ ...d, balance: now.balance }, tod);
      /* The formula counts the payments; the real schedule says which day the
         last of them leaves, so the clear date lands in the right month — not a
         month late when the payment day is later in the month than today, nor
         when the last one is moved off a weekend or skips a month. */
      if (payoff && payoff.months) {
        const dates = payDates(d, m, payoff.months, tod, opt);
        if (dates.length === payoff.months) payoff.date = dates[dates.length - 1];
      }
      return { ...d, balance: now.balance, now, rateDue, payoff };
    });
    const bills = (m.bills || []).map(b => {
      const amt = billAmount(b, debts, tod, m, opt), months = 12 - (b.skip || []).length;
      /* A last-payment month can be behind you (a bill that has finished, or the
         old price in a history split) or ahead (a phone contract with its final
         month known). Until it comes the bill is live and counts; after it, the
         bill drops out on its own. The count is of real payment dates, and runs
         a week past the month, since a last payment dated the 31st can be moved
         off a weekend into the month after. */
      const ended = isMonth(b.ended) ? b.ended : null, dated = num(b.dueDay) >= 1;
      const left = ended && dated ? billDates(b, addDays(tod, 1), addDays(addMonths(ended + '-01', 1), 6), opt).length : null;
      const finished = !!ended && ended < thisKey && !left;
      // one that has not started yet is not costing anything yet
      const notYet = isMonth(b.started) && b.started > thisKey;
      // a linked bill ends when the last of its debts clears; one already cleared has no say
      const linked = b.link ? debtCalc.filter(d => debtType(d) === b.link && num(d.repayment) && !(d.now.on && d.balance <= 0)) : null;
      const clears = linked && linked.length && linked.every(d => d.payoff && d.payoff.date)
        ? linked.map(d => d.payoff.date).sort().pop() : null;
      /* The price check runs from the month the price changes, for six months —
         across a year end too, so a December change is not forgotten on New
         Year's Day — and then lets go, as every nudge here does. */
      const mo = Math.round(num(b.review));
      let due = null;
      if (mo >= 1 && mo <= 12) {
        const y = +tod.slice(0, 4), pad = String(mo).padStart(2, '0');
        const last = `${y}-${pad}` <= thisKey ? `${y}-${pad}` : `${y - 1}-${pad}`;
        if (mkey(addMonths(last + '-01', 6)) > thisKey && !(isMonth(b.started) && b.started > last)) due = last;
      }
      // a bill paid ten months of the year costs less over a year than twelve times its price
      return { ...b, amt, paidMonths: months, yearly: r2(amt * months), finished, notYet, left, clears,
        dueReview: due && (!b.reviewedOn || b.reviewedOn < due) ? due : null };
    });
    const active = bills.filter(b => !b.finished && !b.notYet);
    const activeTotal = active.reduce((a, b) => a + b.amt, 0);
    const yearTotal = r2(active.reduce((a, b) => a + b.yearly, 0));
    const anySkips = active.some(b => b.paidMonths < 12);
    const dated = active.filter(b => num(b.dueDay) >= 1);
    const byCat = Object.create(null); active.forEach(b => { byCat[b.category || 'Other'] = (byCat[b.category || 'Other'] || 0) + b.amt; });
    /* A month's earnings are what was typed, or failing that what landed in it
       by the pay schedule (monthPay), so a month need not be typed twice. */
    const months = (m.months || []).map(x => {
      const typed = x.earnings !== null && x.earnings !== undefined && x.earnings !== '';
      const auto = !typed && paid && paid[x.month] != null ? r2(num(paid[x.month])) : null;
      const earn = typed ? num(x.earnings) : auto, has = earn !== null;
      const out = has ? bills.filter(b => (b.started || '0000-00') <= x.month && (!b.ended || b.ended >= x.month)
        && !(b.skip || []).includes(+x.month.slice(5, 7)))
        .reduce((a, b) => a + (b.link ? billAmount(b, debts, x.month + '-01', m, opt) : b.amt), 0) : null;
      const disp = has ? earn - out : null;
      const pot = has ? Math.max(disp - num(m.buffer), 0) : null;
      return { ...x, earn, auto, has, outgoings: out, disposable: disp, potential: pot, savedN: num(x.saved) };
    });
    const byYear = {};
    months.forEach(x => { const y = x.month.slice(0, 4); const o = byYear[y] = byYear[y] || { year: y, earnings: 0, outgoings: 0, disposable: 0, potential: 0, saved: 0, savedE: 0, n: 0 };
      if (x.has) { o.earnings += x.earn; o.outgoings += x.outgoings; o.disposable += x.disposable; o.potential += x.potential; o.n++; o.savedE += x.savedN; }
      o.saved += x.savedN; });
    // a rate compares like with like: savings from the months whose earnings are in
    Object.values(byYear).forEach(o => o.rate = o.earnings ? o.savedE / o.earnings : null);
    const withData = months.filter(x => x.has);
    const latest = withData.length ? withData[withData.length - 1] : null;
    const ly = latest ? latest.month.slice(0, 4) : tod.slice(0, 4);
    const yearRow = byYear[tod.slice(0, 4)] || byYear[ly] || null;
    const thisMonthKey = mkey(tod);
    const debtTotal = debtCalc.reduce((a, d) => a + num(d.balance), 0);
    // a cleared debt is not costing anything any more
    const repayTotal = debtCalc.reduce((a, d) => a + (d.now.on && d.balance <= 0 ? 0 : num(d.repayment)), 0);
    const st = debtCalc.filter(d => debtType(d) === 'Short-term');
    const stClear = st.map(d => d.payoff).filter(x => x && x.date).map(x => x.date).sort().pop() || null;
    return { bills, active, activeTotal, yearTotal, anySkips, reviews: active.filter(b => b.dueReview),
      rateReviews: debtCalc.filter(d => d.rateDue), noRateDebts: debtCalc.filter(d => d.now.noRate),
      dated, undated: active.length - dated.length, byCat, months,
      byYear: Object.values(byYear).sort((a, b) => a.year.localeCompare(b.year)), latest, yearRow, thisMonthKey,
      debts: debtCalc, debtTotal, repayTotal, stClear, last12: last12(months, latest) };
  }
  function last12(months, latest) {
    if (!latest) return [];
    const idx = months.findIndex(x => x.month === latest.month);
    const out = [];
    for (let i = Math.max(0, idx - 11); i <= idx; i++) out.push(months[i]);
    return out;
  }
  /* A debt balance typed off a statement, brought up to date.
     The repayment leaves every month whether or not the app is opened, so a
     balance typed weeks ago is already wrong. This works it forward the way the
     bank balance is worked forward: the typed figure stands, every payment due
     since comes off it, and interest goes on at a twelfth of the APR. Retype it
     when the next statement lands and the projection starts again from there. */
  function debtNow(d, m, tod, opt) {
    tod = tod || today();
    const typed = r2(num(d.balance)), on = d.balanceOn || null, pay = num(d.repayment);
    /* A blank APR is not the same as nought per cent. Left blank, the whole
       repayment would come off the balance and a mortgage would look like it
       was clearing twice as fast as it is, so it is flagged rather than
       guessed at. Type 0 for a genuine 0% deal and the flag goes. */
    const noRate = d.apr === null || d.apr === undefined || d.apr === '';
    const out = { typed, on, balance: typed, paid: 0, interest: 0, payments: 0,
      carried: false, cleared: false, noRate: false };
    if (!typed || !on || on >= tod || !pay) return out;
    const bill = fundingBill(d, m, tod);
    const dates = bill
      ? billDates(bill, addDays(on, 1), tod, opt || { shift: 'exact', bankHols: false })
      : (() => { const a = []; for (let i = 1; i <= SPAN_MAX; i++) { const x = addMonths(on, i); if (x > tod) break; a.push({ date: x }); } return a; })();
    const r = num(d.apr) / 12;
    let bal = typed;
    dates.forEach(() => {
      if (bal <= 0) return;
      const int = r2(bal * r);
      const took = Math.min(pay, r2(bal + int));
      bal = r2(bal + int - took);
      out.interest = r2(out.interest + int);
      out.paid = r2(out.paid + took);
      out.payments++;
    });
    out.balance = Math.max(0, bal);
    out.carried = out.payments > 0;
    out.noRate = out.carried && noRate;
    out.cleared = out.balance === 0 && out.carried;
    return out;
  }
  /* How many payments clear it, counted the way debtNow carries it — a month's
     interest to the penny, then the payment — so the count and the carry cannot
     disagree. Dividing one figure by the other said 13 for £1,199.88 at £99.99
     a month, which is 12 to the penny, and the closed formula drifted a payment
     out on long, small repayments. Past a hundred years it is not clearing. */
  const PAYOFF_MAX = 1200;
  function debtPayoff(d, tod) {
    const B = r2(num(d.balance)), P = num(d.repayment);
    if (!(B > 0) || !(P > 0)) return null;
    const r = num(d.apr) / 12;
    let bal = B, n = 0;
    while (bal > 0) {
      const int = r2(bal * r);
      if (int >= P || n >= PAYOFF_MAX) return { never: true };
      bal = r2(bal + int - Math.min(P, r2(bal + int)));
      n++;
    }
    return { months: n, date: addMonths(tod, n), naive: !d.apr };
  }

  /* ---------- bill dates & cash flow ----------
     A monthly bill leaves on the same day every month. Day 29–31 falls back to the
     last day of a short month, which is what banks do. The shift option then moves
     anything landing on a weekend or bank holiday. */
  /* The longest stretch of months anything here is worked over. A mortgage is
     a few hundred; this is past any real schedule. It is not there to trim one
     — it is so a date that is nonsense (a reading dated the year 9999, from a
     damaged backup or a phone clock gone wrong) costs a moment instead of
     walking eight thousand years of months and freezing the screen. */
  const SPAN_MAX = 1500;
  function billDates(b, from, to, opt) {
    const day = Math.round(num(b.dueDay));
    if (!(day >= 1) || from > to) return [];
    opt = opt || { shift: 'exact', bankHols: false };
    // a month either side of the window, since a moved date can cross into it; walked as numbers
    const started = isMonth(b.started) ? b.started : '0000-00', ended = isMonth(b.ended) ? b.ended : null;
    const skip = b.skip || [], out = [];
    let y = +from.slice(0, 4), mo = +from.slice(5, 7) - 2;
    if (mo < 0) { mo += 12; y--; }
    const endY = +to.slice(0, 4) + (to.slice(5, 7) === '12' ? 1 : 0), endMo = +to.slice(5, 7) % 12;
    for (let walked = 0; (y < endY || (y === endY && mo <= endMo)) && walked < SPAN_MAX; walked++, mo === 11 ? (mo = 0, y++) : mo++) {
      const mk = `${y}-${String(mo + 1).padStart(2, '0')}`;
      // council tax over ten instalments, a gym frozen for the winter: months off
      if (started > mk || (ended && ended < mk) || skip.includes(mo + 1)) continue;
      const s = shiftDue(`${mk}-${String(Math.min(day, dim(y, mo))).padStart(2, '0')}`, opt.shift, opt.bankHols);
      /* A payment ticked as gone already left before the day it was expected:
         it sits on the day it had gone by instead, so it is still counted once
         — in the pay period and the stretch between balances it really left in
         — and is not taken off a balance that already has it. */
      const went = b.gone && isDate(b.gone[mk]) ? b.gone[mk] : null;
      const hit = went ? { date: went, nominal: s.nominal, moved: false, why: '', early: true, due: s.date } : s;
      if (hit.date >= from && hit.date <= to) out.push(hit);
    }
    // an early one can land ahead of the month before it, and the stepping below wants them in order
    return out.some(x => x.early) ? out.sort((a, b) => a.date.localeCompare(b.date)) : out;
  }
  /* What a linked bill takes on each of its dates. A debt is carried once, to
     the day before the first of them, and then stepped from payment to payment
     — the same sum billAmount does for a single day, done once rather than
     afresh from the statement for every date. Only when this bill is the one
     the debt is carried on from the first date to the last; otherwise each
     date is worked on its own, as it always was. */
  function linkedAmounts(b, dates, debts, m, opt) {
    const sums = dates.map(() => 0);
    if (!dates.length) return sums;
    const first = addDays(dates[0].date, -1), last = addDays(dates[dates.length - 1].date, -1);
    debts.forEach(d => {
      if (debtType(d) !== b.link) return;
      const pay = num(d.repayment);
      const stepped = pay && d.balanceOn && fundingBill(d, m, first) === b && fundingBill(d, m, last) === b;
      if (!stepped) { dates.forEach((x, i) => { sums[i] += debtDue(d, m, x.date, opt); }); return; }
      const r = num(d.apr) / 12;
      let bal = null;
      dates.forEach((x, i) => {
        if (x.date <= d.balanceOn) { sums[i] += pay; return; }      // before the statement: the full repayment, as debtDue has it
        if (bal === null) bal = debtNow(d, m, addDays(x.date, -1), opt).balance;
        if (bal <= 0) return;
        const int = r2(bal * r), took = Math.min(pay, r2(bal + int));
        sums[i] += took;
        bal = Math.max(0, r2(bal + int - took));
      });
    });
    return sums.map(r2);
  }
  /* Every bill payment falling in a window, oldest first. */
  function billEvents(m, from, to, opt) {
    const debts = m.debts || [];
    const out = [];
    (m.bills || []).forEach(b => {
      const fixed = b.link ? null : num(b.amount);        // a linked bill is worked out per payment
      if (fixed === 0) return;
      const dates = billDates(b, from, to, opt);
      const amounts = fixed === null ? linkedAmounts(b, dates, debts, m, opt) : null;
      dates.forEach((d, i) => {
        const amount = amounts ? amounts[i] : fixed;
        // id and mk say which payment of which bill this is, which is what ticking one as gone needs
        if (amount) out.push({ date: d.date, nominal: d.nominal, moved: d.moved, why: d.why,
          name: String(b.name || 'Bill'), category: b.category || 'Other', amount,
          id: b.id, mk: d.nominal.slice(0, 7), early: !!d.early, due: d.due || d.date });
      });
    });
    return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount || a.name.localeCompare(b.name));
  }
  /* Runway from today to the next pay day: what still has to leave, where the
     balance dips lowest, and what is genuinely free to spend. */
  function runway(m, p, opt, tod) {
    tod = tod || today();
    const to = p.nextPayDay;
    const payRow = p.rows[p.nextIdx] || null;
    /* Up to the day before pay day. A bill dated pay day itself leaves in the
       same early-morning batch the pay lands in, so it comes out of the pay:
       counting it before made a month's rent on pay day read as a shortfall,
       and the period that starts that day counted it a second time. */
    const events = billEvents(m, addDays(tod, 1), addDays(to, -1), opt);
    const onPay = billEvents(m, to, to, opt);
    /* The ones ticked as gone already that would otherwise be in the list: not
       counted again, but shown, so the tick can be taken back off. */
    const gone = billEvents(m, addDays(tod, -45), tod, opt).filter(e => e.early && e.due > tod && e.due <= to);
    const onPayOut = r2(onPay.reduce((a, e) => a + e.amount, 0));
    const out = events.reduce((a, e) => a + e.amount, 0);
    const hasBal = m.balance !== null && m.balance !== undefined && m.balance !== '';
    const typed = hasBal ? num(m.balance) : null;
    /* Carry the typed figure forward over everything that has left, or landed,
       since the day it was true — today included. Direct debits clear in the
       early-morning batch, so by the time anyone looks, a payment dated today
       has almost always gone; counting it as still to come would overstate the
       balance, and overstating is the dangerous direction for a figure whose
       job is warning you that you are short.

       When the balance was typed today the window is empty by construction:
       what you just read off your bank supersedes everything up to now. */
    const typedOn = hasBal && m.balanceOn && m.balanceOn < tod ? m.balanceOn : null;
    const carried = typedOn ? billEvents(m, addDays(typedOn, 1), tod, opt) : [];
    const carriedOut = r2(carried.reduce((a, e) => a + e.amount, 0));
    /* Pay dated today has landed, the same way a direct debit dated today has
       gone. Counting it as still to come left pay day reading like the day
       before it, with the money only turning up once the date rolled again.
       The one pay day never carried is the one still being shown as coming:
       payCalc rolls past today, so the two can only meet if a caller hands in a
       schedule of its own, and then the pay row wins. */
    const carriedPays = typedOn ? (p.allRows || p.rows).filter(r => r.payday > typedOn && r.payday <= tod && r.payday < to) : [];
    const carriedIn = r2(carriedPays.reduce((a, r) => a + num(r.net), 0));
    /* Money the app itself has moved since the balance was typed — the card
       cleared with Pay now. It rides on top of the typed figure rather than
       replacing it, so the reading keeps its date and the bills carried since
       still come off; the next reading typed takes it along with it. */
    const adj = hasBal ? r2(num(m.balanceAdj)) : 0;
    const start = hasBal ? r2(typed - carriedOut + carriedIn + adj) : null;
    const days = Math.max(daysBetween(tod, to), 0);
    /* A credit card balance gets paid whichever way the tick is set — it only
       decides whether it eats into the money before pay day or comes off when
       pay lands. Either way the balance after pay works out the same. */
    const amex = Math.abs(num(m.amex));
    const amexBefore = !!m.amexBefore;
    const amexNow = amexBefore ? amex : 0, amexOnPay = amexBefore ? 0 : amex;
    // running balance, one point per day, so the dip between bills is visible
    const series = [];
    if (hasBal) {
      let bal = r2(start - amexNow), ei = 0;
      for (let i = 0; i <= days; i++) {
        const d = addDays(tod, i);
        while (ei < events.length && events[ei].date <= d) bal = r2(bal - events[ei++].amount);
        series.push({ date: d, bal });
      }
    }
    const atPayday = hasBal ? r2(start - out - amexNow) : null;
    const buffer = num(m.buffer);
    // an arranged overdraft is real spending room, so the floor is -limit rather
    // than zero; going under zero is worth flagging, going under the limit is the
    // one that actually bounces a direct debit
    const overdraft = Math.abs(num(m.overdraft));
    const low = series.length ? series.reduce((a, x) => x.bal < a.bal ? x : a, series[0]) : null;
    return {
      from: tod, to, days, events, gone, outgoings: r2(out), start, hasBal, atPayday, buffer, series, low,
      typed, typedOn, carried, carriedOut, carriedIn, carriedPays, adj, onPay, onPayOut,
      staleDays: typedOn ? daysBetween(typedOn, tod) : 0,
      wasCarried: !!typedOn && (carried.length > 0 || carriedPays.length > 0),
      overdraft, headroom: hasBal && low ? r2(low.bal + overdraft) : null,
      intoOverdraft: hasBal && low ? low.bal < 0 && low.bal >= -overdraft : false,
      safe: hasBal ? r2(atPayday + overdraft - buffer) : null,
      perDay: hasBal && days > 0 ? r2((atPayday + overdraft - buffer) / days) : null,
      net: payRow ? payRow.net : null,
      amex, amexBefore, amexNow, amexOnPay, paydayPassed: carriedPays.length > 0,
      afterPay: hasBal && payRow ? r2(atPayday + payRow.net - amexOnPay - onPayOut) : null,
      shortfall: hasBal && low ? low.bal < -overdraft : false
    };
  }
  /* Disposable income per 28-day pay period: pay in, every bill actually due in
     that window out. With 4-weekly pay and monthly bills the count varies — some
     periods carry two of a bill, some none — which is the whole point. */
  function periodFlows(m, p, opt, n) {
    const rows = p.rows, out = [];
    const start = Math.max(0, p.nextIdx);
    for (let i = start; i < Math.min(rows.length - 1, start + (n || 6)); i++) {
      const r = rows[i], from = r.payday, to = addDays(rows[i + 1].payday, -1);
      const events = billEvents(m, from, to, opt);
      const outg = r2(events.reduce((a, e) => a + e.amount, 0));
      out.push({ payday: r.payday, from, to, net: r.net, events, outgoings: outg,
        disposable: r2(r.net - outg), days: daysBetween(from, to) + 1,
        potential: r2(Math.max(r.net - outg - num(m.buffer), 0)) });
    }
    return out;
  }

  /* ---------- savings pots ----------
     A pot is a balance you have put aside, optionally with something you are
     saving towards and what you put in each month. Everything else follows from
     those three numbers, so nothing needs keeping in step by hand. */
  /* One pot of money, and a list of what it is for.
     Savings are not really separate piles — it is one balance, and the things
     being saved for are a shopping list it has to stretch across. So every goal
     is measured against the whole balance: what it costs, whether there is
     enough for it yet, and how long until there is. Buying one takes its price
     out of the pot and moves it to the got list. */
  function savingsCalc(sav, debts, tod, withLong) {
    sav = sav || {};
    tod = tod || today();
    const balance = r2(num(sav.balance)), monthly = num(sav.monthly);
    const all = (sav.goals || []).map(g => ({ ...g, cost: num(g.cost), paid: num(g.paid),
      paidSet: g.paid !== null && g.paid !== undefined && g.paid !== '' }));
    const got = all.filter(g => g.got).sort((a, b) => String(b.got).localeCompare(String(a.got)));
    const goals = all.filter(g => !g.got).map(g => {
      const short = r2(Math.max(g.cost - balance, 0));
      const months = (short > 0 && monthly > 0) ? Math.ceil(short / monthly) : null;
      return { ...g, short, covered: g.cost > 0 && balance >= g.cost,
        pct: g.cost > 0 ? Math.min(balance / g.cost, 1) : null,
        months, by: months ? addMonths(tod, months) : null,
        // nothing going in and not there yet: it is not arriving on its own
        stalled: short > 0 && !monthly };
    // what you could have next first, then whatever is closest to affordable; no price yet goes last
    }).sort((a, b) => (b.cost > 0) - (a.cost > 0) || a.short - b.short || a.cost - b.cost);
    const wanted = r2(goals.reduce((a, g) => a + g.cost, 0));
    const toGo = r2(Math.max(wanted - balance, 0));
    const allMonths = (toGo > 0 && monthly > 0) ? Math.ceil(toGo / monthly) : null;
    /* A mortgage dwarfs everything else and is not getting cleared this decade,
       so counting it turns the net figure into one big number that never moves.
       Long-term debt is opt-in; anything without a type counts, since only an
       explicit "Long-term" is being set aside. */
    const list = debts || [];
    const longTotal = r2(list.filter(d => d.type === 'Long-term').reduce((a, d) => a + num(d.balance), 0));
    const allTotal = r2(list.reduce((a, d) => a + num(d.balance), 0));
    const debtTotal = withLong ? allTotal : r2(allTotal - longTotal);
    return { balance, monthly, goals, got, wanted, toGo,
      spare: r2(balance - wanted),
      months: allMonths, by: allMonths ? addMonths(tod, allMonths) : null,
      next: goals.find(g => g.cost > 0 && !g.covered) || null,
      affordable: goals.filter(g => g.covered).length,
      spent: r2(got.reduce((a, g) => a + (g.paidSet ? g.paid : g.cost), 0)),
      debtTotal, longTotal, allTotal, withLong: !!withLong, net: r2(balance - debtTotal) };
  }

  /* ---------- bill price history ----------
     Keeping history means one bill is several rows: the old amount with an
     "ended" month, then a new row starting the month after. Chain those rows
     back together by name to see what a bill has actually done over time. */
  function priceHistory(bills, tod) {
    const thisKey = mkey(tod || today());
    const byName = new Map();                      // a Map, so a bill called "constructor" is just a name
    (bills || []).forEach(b => {
      if (b.link) return;                          // linked bills track the debts, not a price
      const k = String(b.name || '').trim().toLowerCase();
      if (!k || !b.started) return;
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(b);
    });
    const out = [];
    byName.forEach(list => {
      if (list.length < 2) return;
      const rows = list.slice().sort((a, b) => String(a.started).localeCompare(String(b.started)));
      const changes = [];
      for (let i = 1; i < rows.length; i++) {
        const from = num(rows[i - 1].amount), to = num(rows[i].amount);
        if (!from || !to || r2(from) === r2(to)) continue;
        changes.push({ month: rows[i].started, from, to, diff: r2(to - from), pct: (to - from) / from });
      }
      if (!changes.length) return;
      const first = num(rows[0].amount), latest = rows[rows.length - 1];
      if (isMonth(latest.ended) && latest.ended < thisKey) return;      // finished altogether
      out.push({ name: latest.name, category: latest.category, current: num(latest.amount),
        first, since: rows[0].started, changes, last: changes[changes.length - 1],
        total: r2(num(latest.amount) - first), rows: rows.length });
    });
    return out.sort((a, b) => b.last.month.localeCompare(a.last.month));
  }

  /* ---------- collections & games ---------- */
  /* Day-to-day spending, read off the balance readings rather than typed.
     Every balance read off the bank is logged with its date. Between one
     reading and the next the app already knows what the bills should have
     taken and what pay should have landed, so whatever the two cannot explain
     is what was actually spent — shopping, fuel, the pub. `adj` carries any
     amount the app itself took off at that point (clearing the card), so a
     modelled payment is not mistaken for spending. */
  function spendLog(m, p, opt, tod) {
    tod = tod || today();
    const has = v => v !== null && v !== undefined && v !== '';
    // a reading is a real day, and not one that has yet to come (a phone clock set wrong when it was typed)
    const log = (m.balanceLog || [])
      .filter(x => x && isDate(x.on) && x.on <= tod && has(x.balance))
      .slice().sort((a, b) => a.on.localeCompare(b.on));
    const windows = [], pays = (p && (p.allRows || p.rows)) || [];
    // every bill across the whole log at once, then dealt into the windows in order:
    // a full log used to work the bill dates out afresh for each of 119 windows
    const span = log.length > 1 ? billEvents(m, addDays(log[0].on, 1), log[log.length - 1].on, opt) : [];
    let ei = 0;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1], b = log[i], days = daysBetween(a.on, b.on);
      if (days <= 0) continue;
      while (ei < span.length && span[ei].date <= a.on) ei++;
      let sum = 0;
      for (let j = ei; j < span.length && span[j].date <= b.on; j++) sum += span[j].amount;
      const bills = r2(sum);
      const pay = r2(pays.filter(r => r.payday > a.on && r.payday <= b.on)
        .reduce((s, r) => s + num(r.net), 0));
      const adj = num(b.adj);
      const expected = r2(num(a.balance) - bills + pay + adj);
      const spent = r2(expected - num(b.balance));
      windows.push({ from: a.on, to: b.on, days, bills, pay, adj, expected,
      /* Flagged if a pay day touches either end, not just the middle. A balance
         read on pay day morning, before the money lands, throws the whole lot
         into the window after it — one stretch then looks like a spree and the
         next like a windfall. Neither is worth averaging. */
        balance: r2(num(b.balance)), spent, perDay: r2(spent / days),
        hasPay: pays.some(r => r.payday >= a.on && r.payday <= b.on) });
    }
    /* A window with a pay day in it is not evidence of anything: the pay used
       here is this app's estimate, so any few pounds it has the payslip wrong
       by land in the same figure as the shopping. Those windows are still shown
       — they are real money — but they are kept out of the average, and an
       average over several windows beats the latest one anyway, since one week
       with a car service in it is not what a normal week costs. */
    const clean = windows.filter(w => !w.hasPay);
    const recent = clean.slice(-8);
    const days = recent.reduce((s, w) => s + w.days, 0);
    const spent = r2(recent.reduce((s, w) => s + w.spent, 0));
    const lastOn = log.length ? log[log.length - 1].on : null;
    return { windows, list: windows.slice(-8), recent, clean,
      last: clean[clean.length - 1] || null, readings: log.length,
      days, spent, perDay: days > 0 ? r2(spent / days) : null,
      lastOn, since: lastOn ? daysBetween(lastOn, tod) : null };
  }
