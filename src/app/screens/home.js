/* ===== Home =====
   The dashboard: anything that needs a look, the week's payments, the next
   pay day, the saving goal nearest to done, and the rest at a glance. Every
   figure is worked out by the other screens' sums; this only picks from them. */
function homeView() {
  const m = C.moneyCalc(S.money, null, flowOpt()), p = payCalcNow(), g = C.gamesStats(S.games), cols = C.collections(S);
  const nx = p.rows[p.nextIdx] || null, tod = C.today();
  const fl = C.runway(S.money, p, flowOpt());
  const per = C.periodFlows(S.money, p, flowOpt(), 1)[0] || null;
  const pots = C.savingsCalc(S.money.savings, m.debts, null, S.money.netLongTerm);
  const yr = m.yearRow;
  let h = '';
  if (SEED.generic && !S.money.months.length && !S.money.bills.length && !S.games.length && !S.classic.length)
    h += `<div class="banner"><b>No data loaded yet.</b> Tap the gear at the top, then <b>Restore backup</b> and pick your backup file. Everything appears straight away.</div>`;
  if (unreadable)
    h += `<div class="banner bad"><b>Some saved data couldn't be read.</b> It has been kept to one side rather than saved over${saveFrozen ? ', and nothing is being saved until it is sorted' : ''} — restore your latest backup to get the figures back.</div>`;
  if (!storageOK)
    h += `<div class="banner bad"><b>This device isn't saving changes.</b> The browser refused — it may be out of space, or in a private window. Download a backup before you close the app; saving picks up again on its own once it can.</div>`;
  h += homeTiles(fl, per, nx, yr, pots, tod);
  h += homeAttention(m, p, fl, pots, tod);
  h += homeWeek(fl, nx, tod);
  h += homePay(nx);
  h += homeSaving(pots);
  h += homeElse(g, cols);
  return { title: `${S.name || 'Dec'}'s Tracker`, sub: C.fmtD(tod), html: h };
}

/* Things that want a decision today, each with the one tap that deals with
   it. The card only exists when there is something in it. */
function homeAttention(m, p, fl, pots, tod) {
  let h = '';
  const attn = [];
  if (fl.hasBal && fl.shortfall) attn.push(['bad', `<b>${fl.overdraft ? 'Past your overdraft.' : 'Short before pay day.'}</b> Down to ${C.gbp(fl.low.bal)} on ${esc(C.fmtDow(fl.low.date))}.`, 'now']);
  else if (fl.hasBal && fl.intoOverdraft) attn.push(['', `<b>Into your overdraft.</b> Down to ${C.gbp(fl.low.bal)} on ${esc(C.fmtDow(fl.low.date))}, ${C.gbp(fl.headroom)} of the limit spare.`, 'now']);
  if (fl.paydayPassed) attn.push(['', `<b>Pay day has been</b> since you typed your balance on ${esc(C.fmtDM(fl.typedOn))} — check the bank and retype it.`, 'now']);
  else if (fl.hasBal && fl.staleDays >= 7) attn.push(['', `<b>Balance is ${fl.staleDays} days old.</b> Only bills have come off it since — worth a check.`, 'now']);
  if (fl.amex && !fl.amexBefore && fl.days <= 3) attn.push(['', `<b>${C.gbp(fl.amex, 0)} on the card</b> to clear ${fl.days === 0 ? 'today' : 'on ' + esc(C.fmtDow(fl.to))}.`, 'now']);
  if (m.undated) attn.push(['', `<b>${m.undated === 1 ? 'One bill has' : m.undated + ' bills have'} no payment date</b>, so ${m.undated === 1 ? "it's" : "they're"} missing from the cash flow.`, 'bills']);
  C.priceHistory(S.money.bills).filter(x => x.last.month >= C.mkey(C.addMonths(tod, -1)))
    .forEach(x => attn.push(['', `<b>${esc(x.name)}</b> ${x.last.diff > 0 ? 'went up' : 'came down'} ${C.gbp(Math.abs(x.last.diff))} a month in ${esc(C.fmtMs(x.last.month))}.`, 'bills']));
  /* The figures live on this phone and nowhere else. Say so before it matters,
     not after — and only once there is something worth losing. */
  const anyData = S.money.bills.length || S.money.months.length || pots.goals.length || pots.balance || S.games.length || S.classic.length;
  const backupAge = S.backupOn ? C.daysBetween(S.backupOn, tod) : null;
  if (anyData && backupAge === null) attn.push(['', `<b>No backup yet.</b> Lose this phone and these figures go with it.`, 'settings']);
  else if (backupAge !== null && backupAge >= 30) attn.push(['', `<b>Last backup was ${backupAge} days ago.</b> Worth downloading a fresh one.`, 'settings']);
  feedNudges(tod).forEach(x => attn.push(x));
  m.reviews.forEach(b => attn.push(['', `<b>${esc(b.name || 'A bill')} changes in ${esc(C.MON[b.review - 1])}.</b> Check the new amount — it is still down as ${C.gbp(b.amt)}.`, 'bills']));
  m.rateReviews.forEach(d => attn.push(['', `<b>${esc(d.name || 'A debt')}: fixed rate ended ${esc(C.fmtM(d.rateEnds))}.</b> The figures still assume ${C.rate(d.apr)}.`, 'saving']));
  m.noRateDebts.forEach(d => attn.push(['bad', `<b>${esc(d.name || 'A debt')} has no APR.</b> It is dropping by the full repayment with no interest — add the rate.`, 'saving']));
  if (p.needsPayslip) {
    const n = p.needsPayslip, gone = n.past, away = gone ? C.daysBetween(n.payday, tod) : C.daysBetween(tod, n.payday);
    attn.push(['', `<b>Payslip for ${esc(C.fmtDM(n.payday))}${gone ? '' : ' should be out'}.</b> ${
      gone ? (away === 0 ? 'Paid today' : away === 1 ? 'Paid yesterday' : `Paid ${away} days ago`) + ' and still on the projection'
        : `Pay day is in ${away} day${away === 1 ? '' : 's'}`} — type the net in and the figures use it.`, 'pay', n.payday]);
  }
  // a destination is either a tab of its own or a section of Money
  const OWNTAB = { settings: 1, pay: 1 };
  /* The red ones first, then the rest in the order they were raised; and
     three at a time, or a long list pushes the figures off the screen. */
  attn.sort((a, b) => (b[0] === 'bad') - (a[0] === 'bad'));
  const attnShown = ui.attnAll ? attn : attn.slice(0, 3);
  if (attn.length) h += `<div class="card"><h2>Needs a look<span class="hint">${attn.length}</span></h2>${attnShown.map(([lvl, text, dest, payday]) => {
    const t = OWNTAB[dest] ? dest : 'money';
    return `<button class="attnrow ${lvl}" data-act="tab" data-tab="${t}"${t === 'money' ? ` data-sec="${esc(dest)}"` : ''}${
      payday ? ` data-payday="${esc(payday)}"` : ''}><span>${text}</span><i aria-hidden="true">›</i></button>`;
  }).join('')}${attn.length > 3 ? `<button class="attnmore" data-act="toggle" data-key="attnAll">${ui.attnAll ? 'Show fewer' : `Show all ${attn.length}`}</button>` : ''}</div>`;
  return h;
}

/* The four figures at the top, laid out the way a bank's app opens: the one
   looked at every day in colour, with the accounts it is worked from under
   it, and the other three as a list. Only the first is in colour: four bright
   boxes all shouted at once. */
function homeTiles(fl, per, nx, yr, pots, tod) {
  const hero = fl.hasBal
    ? tile((fl.safe < 0 ? 'coral' : 'teal') + ' hero', 'Safe to spend', C.gbp(fl.safe, 0),
        fl.safe > 0 && fl.perDay != null && fl.days > 0 ? C.gbp(fl.perDay, 0) + ' a day for ' + fl.days + ' day' + (fl.days === 1 ? '' : 's')
          : (fl.safe < 0 ? 'short before ' : 'nothing spare before ') + esc(C.fmtDM(fl.to)), '', homeAccounts(tod))
    : tile('teal hero', 'Disposable next period', per ? C.gbp(per.disposable, 0) : '–',
        per ? C.gbp(per.net, 0) + ' pay less ' + C.gbp(per.outgoings, 0) + ' bills' : 'add your pay details');
  return `<div class="tiles home">${hero}
      ${tile('plain', 'Next pay day', nx && S.pay.salary ? C.gbp(nx.net, 0) : '–', !S.pay.salary ? 'add your salary under Pay'
      : nx ? 'in ' + fl.days + ' day' + (fl.days === 1 ? '' : 's') + ' · ' + esc(C.fmtDow(nx.payday)) : '', svg(ICONS.payday))}
      ${tile('plain', yr && yr.year !== tod.slice(0, 4) ? 'Saved in ' + yr.year : 'Saved this year', C.gbp(yr && yr.saved, 0),
        yr && yr.rate != null ? C.pct(yr.rate) + ' of ' + yr.year + ' earnings' : '', svg(ICONS.saved))}
      ${tile('plain', 'Savings less ' + (pots.withLong ? 'debt' : 'short-term debt'), C.gbp(pots.net, 0),
      pots.balance || pots.allTotal ? C.gbp(pots.balance, 0) + ' saved · ' + C.gbp(pots.debtTotal, 0) + ' owed' : 'nothing put away yet', svg(ICONS.pots))}
    </div>`;
}

/* The balance and the card the figure above is worked from, each one tap
   from the screen where it is typed or read: where a bank's app lists its
   accounts. Read from the bank, it says when; typed, it says so. */
function homeAccounts(tod) {
  const row = (icon, name, sub, val, sec) => `<button class="hacc" data-act="tab" data-tab="money" data-sec="${sec}">
      <i class="ico">${svg(icon)}</i><span class="hl"><b>${esc(name)}</b><small>${sub}</small></span><span class="hv">${val}</span></button>`;
  const said = (slot, typedOn) => {
    const x = feedLinked(slot), acc = x && feedAcc(x);
    if (!x) return typedOn ? (typedOn === tod ? 'typed today' : 'typed ' + esc(C.fmtDM(typedOn))) : 'typed by you';
    const ends = acc && acc.ends ? `••${esc(acc.ends)} · ` : '';
    return ends + (x.gone ? 'link ended' : x.at ? 'updated ' + esc(feedWhen(x.at)) : 'linked');
  };
  let h = row(ICONS.bank, (feedLinked('bank') || {}).bank || 'Current account', said('bank', S.money.balanceOn),
    pence(C.gbp(S.money.balance)), 'now');
  if (feedLinked('amex') || C.num(S.money.amex) > 0)
    h += row(ICONS.card, 'American Express', said('amex', null) + (C.num(S.money.amex) > 0 ? ' · to pay' : ''), pence(C.gbp(C.num(S.money.amex))), 'now');
  return `<div class="haccs">${h}</div>`;
}

/* The next seven days, with pay day in its place if it falls inside them.
   The week does not stop at pay day: rent three days after it is still
   this week. Pay lands first thing, so on pay day it goes above that day's bills. */
function homeWeek(fl, nx, tod) {
  let h = '';
  const week = C.addDays(tod, 7);
  const soon = C.billEvents(S.money, C.addDays(tod, 1), week, flowOpt());
  const payInWeek = !!nx && fl.to <= week;
  const payRow = `<div class="lrow pay"><div class="ld"><span>${esc(C.DOW[C.dow(fl.to)])}</span>${+fl.to.slice(8)}</div>
        <div class="ln"><b>Pay day</b><small>${esc(C.fmtM(C.mkey(fl.to)))}</small></div><div class="lv pos">+${C.gbp(fl.net)}</div></div>`;
  const weekRows = [];
  let payPlaced = !payInWeek;
  soon.forEach(e => { if (!payPlaced && e.date >= fl.to) { weekRows.push(payRow); payPlaced = true; } weekRows.push(ledgerRow(e)); });
  if (!payPlaced) weekRows.push(payRow);
  const later = fl.events.filter(e => e.date > week);
  h += `<div class="card"><h2>This week<span class="hint">${soon.length ? soon.length + ' leaving' : 'nothing leaving'}${payInWeek ? ' · pay lands' : ''}</span></h2>
      ${weekRows.length ? `<div class="ledger">${weekRows.join('')}</div>`
      : '<div class="empty">Nothing leaves in the next seven days.</div>'}
      ${later.length ? `<div class="note">${later.length} more before pay day — ${C.gbp(later.reduce((a, e) => a + e.amount, 0))} of them, ${C.gbp(fl.outgoings)} altogether.</div>` : ''}
      <div class="btnrow"><button class="btn ghost sm" data-act="tab" data-tab="money" data-sec="now">Open cash flow</button></div></div>`;
  return h;
}

function homePay(nx) {
  let h = '';
  if (nx) h += `<div class="card"><div class="eyebrow">Next pay day · ${esc(C.fmtD(nx.payday))}</div>
      <div class="payhead"><div class="big">${C.gbp(nx.net)}</div><div class="muted">${nx.extraGross ? 'incl. ' + C.gbp(nx.extra) + ' from overtime' : 'no overtime logged yet'}</div></div>
      <div class="muted small lead">${nx.ot || 0}\u00a0overtime\u00a0hrs\u00a0· ${nx.sun || 0}\u00a0Sunday\u00a0hrs\u00a0· period ${esc(C.fmtDM(nx.start))}\u00a0– ${esc(C.fmtDM(nx.end))}</div>
      <button class="btn teal" data-act="tab" data-tab="pay">Log hours</button></div>`;
  return h;
}

function homeSaving(pots) {
  let h = '';
  if (pots.balance || pots.goals.length || pots.got.length) {
    const focus = pots.next || pots.goals[0] || null;    // the next thing you cannot afford yet; priced ones sort first
    h += `<div class="card"><h2>Saving<span class="hint">${C.gbp(pots.balance, 0)} in the pot</span></h2>
        ${focus ? goalRow(focus) : '<div class="muted">Nothing on the list yet.</div>'}
        <div class="btnrow"><button class="btn ghost sm" data-act="tab" data-tab="money" data-sec="saving">Open savings</button></div></div>`;
  }
  return h;
}

function homeElse(g, cols) {
  let h = '';
  const done = S.house.filter(j => j.status === 'Done').length, tot = S.house.length;
  const tracked = cols.filter(c => c.total), have = tracked.reduce((a, c) => a + c.have, 0), all = tracked.reduce((a, c) => a + c.total, 0);
  h += `<div class="card"><h2>Everything else</h2>
      <div class="stats"><div class="stat"><b>${g.thisYear}</b><span>games this year</span></div><div class="stat"><b>${tot ? done + '/' + tot : '–'}</b><span>house jobs</span></div><div class="stat"><b>${all ? C.pct(have / all) : '–'}</b><span>collections</span></div></div>
      ${g.last ? `<div class="row mt4"><div class="l"><b>${esc(g.last.game)}</b><small>last completed · ${
      g.daysSince === 0 ? 'today' : g.daysSince === 1 ? 'yesterday' : g.daysSince + ' days ago'}</small></div></div>` : ''}
      <div class="btnrow"><button class="btn ghost sm" data-act="tab" data-tab="lists">House &amp; cards</button><button class="btn ghost sm" data-act="tab" data-tab="games">Games</button></div></div>`;
  return h;
}
