/* ===== Money =====
   Four sections: Now (the cash flow to pay day), Bills, Saving (the pot, what
   it is for, and the debts), and History (month by month). The sums are in
   calc/money.js; this draws them, keeps the bank balance's readings, and says
   what each button here does. */

/* Money had grown to seven cards and nearly eight screens on a phone — every
   feature landed there and each was right to, but together it was a wall.
   Four sections, each a screen or two: what is happening now, the bills, what
   is put away against what is owed, and the history you look at monthly. */
const MONEY_SECTIONS = [{ v: 'now', l: 'Now' }, { v: 'bills', l: 'Bills' }, { v: 'saving', l: 'Saving' }, { v: 'history', l: 'History' }];
const moneySwitcher = sec => `<div class="subnav">${segment('moneyTab', sec, MONEY_SECTIONS)}</div>`;
const CATS = ['Housing', 'Utilities', 'Insurance', 'Transport', 'Phone', 'Subscriptions', 'Health & Fitness', 'Debt & Finance', 'Other'];
function moneyView() {
  const opt = flowOpt(), m = moneyCalcNow(opt), p = payCalcNow();
  const fl = C.runway(S.money, p, opt);
  const sec = MONEY_SECTIONS.some(x => x.v === ui.moneyTab) ? ui.moneyTab : 'now';
  const section = { now: moneyNow, bills: moneyBills, saving: moneySaving, history: moneyHistory }[sec];
  const h = moneySwitcher(sec) + section(m, fl, p, opt);
  return { title: 'Money', chart: sec === 'history' ? m.last12 : null, sub: fl.hasBal ? C.gbp(fl.safe, 0) + ' free · ' + (fl.days === 0 ? 'pay day today' : fl.days + ' day' + (fl.days === 1 ? '' : 's') + ' to pay day') : (m.latest ? 'latest: ' + C.fmtM(m.latest.month) : ''), html: h };
}

/* Now: what is free to spend before pay day, what the balance readings say has
   been spent, and what each pay period has left once its bills are out. */
function moneyNow(m, fl, p, opt) {
  return flowCard(m, fl) + stillToLeave(fl) + amexCard(fl) + spendCard(C.spendLog(S.money, p, opt), fl) + feedWentCard(p)
    + `<div class="card">${detailsBlock('periods', 'The next pay periods, after bills', periodsHtml(p, opt))}
      ${detailsBlock('nowset', 'Buffer, overdraft and bill days', nowSettings())}</div>`;
}

/* The answer, and the one figure to type: what is free to spend before pay
   day, the bank balance it is worked from, and what is left once pay lands.
   How it is worked out is a tap away. */
function flowCard(m, fl) {
  let h = `<div class="card"><h2>Free to spend<span class="hint">${fl.days} day${fl.days === 1 ? '' : 's'} to pay day</span></h2>`;
  if (fl.hasBal) {
    h += `<div class="flowhero"><div><div class="amt ${fl.safe < 0 ? 'neg' : ''}">${pence(C.gbp(fl.safe))}</div>
          <div class="muted small">until ${esc(C.fmtDow(fl.to))}${fl.overdraft ? ', using your ' + C.gbp(fl.overdraft, 0) + ' overdraft' : ''}${fl.buffer ? ', with ' + C.gbp(fl.buffer, 0) + ' kept back' : ''}</div></div>
        ${fl.perDay != null && fl.safe > 0 ? `<div class="per"><b>${C.gbp(fl.perDay)}</b>a day</div>` : ''}</div>
        <div class="sparkwrap">${sparkline(fl.series, fl.overdraft)}</div>`;
    if (fl.shortfall) h += `<div class="banner bad"><b>${fl.overdraft ? 'Past your overdraft limit.' : 'Short before pay day.'}</b> The balance dips to ${C.gbp(fl.low.bal)} on ${esc(C.fmtD(fl.low.date))}${fl.overdraft ? ` — ${C.gbp(Math.abs(fl.headroom))} beyond your ${C.gbp(fl.overdraft, 0)} limit` : ''} — move something, or the direct debit bounces.</div>`;
    else if (fl.intoOverdraft) h += `<div class="banner"><b>Into your overdraft.</b> Lowest point is ${C.gbp(fl.low.bal)} on ${esc(C.fmtD(fl.low.date))} — ${C.gbp(fl.headroom)} of your ${C.gbp(fl.overdraft, 0)} limit still spare.</div>`;
    else if (fl.low && fl.buffer && fl.low.bal < fl.buffer) h += `<div class="banner"><b>It gets tight.</b> Lowest point is ${C.gbp(fl.low.bal)} on ${esc(C.fmtD(fl.low.date))}, under your ${C.gbp(fl.buffer, 0)} buffer.</div>`;
  } else h += `<div class="banner info">Type today's bank balance and this works out what is free to spend before ${esc(C.fmtD(fl.to))}, with each bill taken on the day it leaves.</div>`;
  h += feedFigure('bank', fl.typedOn ? `Bank balance on ${C.fmtDM(fl.typedOn)}` : 'Bank balance today', pence(C.gbp(S.money.balance)),
      `<div class="grid2 mt12"><div class="full">${field(fl.typedOn ? `Bank balance on ${C.fmtDM(fl.typedOn)}` : 'Bank balance today', signedInp('money.balance', S.money.balance, 'placeholder="e.g. 1240.50"'))}</div></div>`) + `
      ${feedLine('bank')}
      ${fl.paydayPassed ? `<div class="banner mt12"><b>Pay day has been since you typed this.</b> The figures above are worked forward from ${esc(C.fmtD(fl.typedOn))} — check your bank and retype it.${fl.amex ? ` Paid the card? Press <b>Pay now</b> under American Express.` : ''}</div>`
      : fl.staleDays >= 14 ? `<div class="banner mt12"><b>That balance is ${fl.staleDays} days old.</b> Only bills have come off it since — anything you've actually spent hasn't. Check your bank and retype it.</div>` : ''}
      ${m.undated ? `<div class="banner mt12"><b>${m.undated === 1 ? 'One bill has' : m.undated + ' bills have'} no payment date.</b> ${m.undated === 1 ? "It's" : "They're"} missing from these figures — add the day of the month ${m.undated === 1 ? 'it leaves' : 'each one leaves'} in <b>Bills</b>.</div>` : ''}
    ${fl.hasBal && fl.net != null ? `<div class="results mt12"><div class="r total"><span>After pay lands on ${esc(C.fmtDM(fl.to))}</span><span class="num">${C.gbp(fl.afterPay)}</span></div></div>` : ''}
    ${detailsBlock('flowhow', 'How this is worked out', fl.hasBal ? `<div class="results">
          <div class="r"><span>${fl.wasCarried ? 'Estimated balance today' : 'Balance today'}</span><span class="num">${C.gbp(fl.start)}</span></div>
          <div class="r"><span>${fl.events.length ? `${fl.events.length} bill${fl.events.length === 1 ? '' : 's'} still to leave` : 'No bills left before pay day'}${fl.gone.length ? `<small>${fl.gone.length} ticked as gone already</small>` : ''}</span><span class="num${fl.events.length ? ' neg' : ' muted'}">${fl.events.length ? '-' + C.gbp(fl.outgoings) : '—'}</span></div>
          ${fl.amexNow ? `<div class="r"><span>AMEX balance, taken off now</span><span class="num neg">-${C.gbp(fl.amexNow)}</span></div>` : ''}
          <div class="r"><span>Balance the morning of pay day</span><span class="num">${C.gbp(fl.atPayday)}</span></div>
          ${fl.overdraft && fl.low ? `<div class="r"><span>Overdraft left at the lowest point</span><span class="num${fl.headroom < 0 ? ' neg' : ''}">${C.gbp(fl.headroom)}</span></div>` : ''}
          ${fl.net != null ? `<div class="r"><span>Pay in ${esc(C.fmtDM(fl.to))}</span><span class="num pos">+${C.gbp(fl.net)}</span></div>
          ${fl.onPayOut ? `<div class="r"><span>${fl.onPay.length === 1 ? esc(fl.onPay[0].name) + ' on pay day' : fl.onPay.length + ' bills on pay day'}, out of the pay</span><span class="num neg">-${C.gbp(fl.onPayOut)}</span></div>` : ''}
          ${fl.amexOnPay ? `<div class="r"><span>AMEX cleared on pay day</span><span class="num neg">-${C.gbp(fl.amexOnPay)}</span></div>` : ''}
          <div class="r total"><span>Balance after pay</span><span class="num">${C.gbp(fl.afterPay)}</span></div>` : ''}
        </div>
    ${fl.wasCarried || fl.adj ? `<div class="note mt2">${fl.wasCarried ? 'Carried forward from' : 'Worked from'} the <b>${C.gbp(fl.typed)}</b> you entered on ${esc(C.fmtD(S.money.balanceOn))}${fl.carriedOut ? `, less <b>${C.gbp(fl.carriedOut)}</b> of bills` : ''}${fl.carriedIn ? `, plus <b>${C.gbp(fl.carriedIn)}</b> of pay` : ''}${fl.adj ? `, ${fl.adj < 0 ? 'less' : 'plus'} <b>${C.gbp(Math.abs(fl.adj))}</b> paid off the card with Pay now` : ''}${fl.wasCarried ? ' since' : ''}.</div>` : ''}
      ${fl.wasCarried ? detailsBlock('carried', `What's come off since ${C.fmtDM(fl.typedOn)}`,
      `<div class="ledger">${fl.carried.map(e => ledgerRow(e, null, true)).join('')}${fl.carriedPays.map(r => `<div class="lrow gone"><div class="ld"><span>${esc(C.DOW[C.dow(r.payday)])}</span>${+r.payday.slice(8)}</div>
          <div class="ln"><b>Pay day</b><small>${esc(C.fmtM(C.mkey(r.payday)))}</small></div><div class="lv pos">+${C.gbp(r.net)}</div></div>`).join('')}</div>
         <div class="note">Only bills and pay are counted here. Day-to-day spending isn't — so retype your balance whenever you check the bank, and the running total starts again from that figure.</div>`) : ''}
      <div class="note">${feedLinked('bank') ? `${esc(feedLinked('bank').bank)} is read each time you open the app, and the running total starts again from each reading.` : 'Retype the balance whenever you check your bank: the running total starts again from it, and bills come off again as the days pass.'} Overdrawn? Type the amount, then tap <b>+</b> beside it to make it <b>−</b>.</div>`
      : `<div class="results"><div class="r"><span>${fl.events.length ? `${fl.events.length} bill${fl.events.length === 1 ? '' : 's'} still to leave` : 'No bills left before pay day'}</span><span class="num${fl.events.length ? ' neg' : ' muted'}">${fl.events.length ? '-' + C.gbp(fl.outgoings) : '—'}</span></div>
        ${fl.net != null ? `<div class="r"><span>Pay in ${esc(C.fmtDM(fl.to))}</span><span class="num pos">+${C.gbp(fl.net)}</span></div>` : ''}
        ${fl.onPayOut ? `<div class="r"><span>Bills on pay day, out of the pay</span><span class="num neg">-${C.gbp(fl.onPayOut)}</span></div>` : ''}</div>`)}</div>`;
  return h;
}

/* Every payment between now and pay day, with a tick for one that has left
   the bank already. */
function stillToLeave(fl) {
  if (!fl.events.length && !fl.onPay.length && !fl.gone.length) return '';
  return `<div class="card"><h2>Still to leave<span class="hint">${fl.events.length ? fl.events.length + ' before pay day' : 'nothing before pay day'}</span></h2>
    <div class="ledger ticks">${
      (() => { let bal = fl.hasBal ? C.r2(fl.start - fl.amexNow) : null;      // the card is already out if it goes before pay day
        const run = amt => bal === null ? null : (bal = C.r2(bal + amt));
        const day = `<div class="ld"><span>${esc(C.DOW[C.dow(fl.to)])}</span>${+fl.to.slice(8)}</div>`;
        const small = v => v === null ? '' : `<small class="${v < 0 ? 'neg' : ''}">${C.gbp(v)}</small>`;
        // the ones ticked as gone first, out of the running balance: the balance typed already has them
        return fl.gone.map(e => ledgerRow(e, null, true, true)).join('')
          + fl.events.map(e => ledgerRow(e, run(-e.amount), false, false)).join('')
          + (fl.net != null ? `<div class="lrow pay">${day}<div class="ln"><b>Pay day</b><small>${esc(C.fmtM(C.mkey(fl.to)))}</small></div>
              <div class="lv pos">+${C.gbp(fl.net)}${small(run(fl.net))}</div></div>
              ${fl.onPay.map(e => ledgerRow(e, run(-e.amount), false, false)).join('')}
              ${fl.amexOnPay ? `<div class="lrow">${day}<div class="ln"><b>AMEX cleared</b><small>card balance</small></div>
                <div class="lv">-${C.gbp(fl.amexOnPay)}${small(run(-fl.amexOnPay))}</div></div>` : ''}` : ''); })()
    }</div>
    <div class="note">${feedLinked('bank') ? `Each one ticks itself off when ${esc(feedBank('bank'))} shows it has gone. Tick one yourself if it left another way, or untick one the app got wrong.` : 'Tick any that have already left your bank.'}</div></div>`;
}

/* The credit card: what is owed on it, and Pay now for when it has been paid. */
function amexCard(fl) {
  return `<div class="card"><h2>American Express${fl.amex ? `<span class="hint">${C.gbp(fl.amex)} owed</span>` : ''}</h2>
    ${feedFigure('amex', 'Card balance owed', pence(C.gbp(C.num(S.money.amex))), `<div class="grid2">${field('Card balance owed', inp('money.amex', S.money.amex, 'number', 'min="0" placeholder="0.00"'))}</div>`)}
    ${feedLine('amex')}
    ${fl.amex || S.money.amexUndo ? `<div class="btnrow">
        ${fl.amex ? `<button class="btn teal" data-act="amexClear">Pay now</button>` : ''}
        ${S.money.amexUndo ? `<button class="btn ghost" data-act="amexUndo">Undo, put ${C.gbp(Math.abs(C.num(S.money.amexUndo.amex)))} back</button>` : ''}
      </div>` : ''}
    ${detailsBlock('amexwhen', 'When it comes off', `${toggle('money.amexBefore', S.money.amexBefore, 'Take it off before pay day',
      "Leave this off if you clear the card on pay day — it still comes off the balance after pay, just not out of what's free before it.")}
      ${S.money.amexUndo ? `<div class="note">Paid ${esc(C.fmtD(S.money.amexUndo.at))}. The undo stays until you change the balance or the card yourself.</div>`
      : `<div class="note"><b>Pay now</b> records that you have paid it — ${fl.amex ? C.gbp(fl.amex) + ' off' : 'it comes off'} your balance and the card goes to zero. It doesn't make the payment, and nothing happens on its own: the figures above stay a projection until you press it.</div>`}
      ${fl.amex ? `<div class="note">${fl.amexBefore
      ? `The <b>${C.gbp(fl.amex)}</b> is counted against you now, so it is already out of the figure at the top.`
      : `The <b>${C.gbp(fl.amex)}</b> is left alone until ${esc(C.fmtDM(fl.to))}, then taken off what lands. It is not in the figure at the top.`}</div>` : ''}`)}</div>`;
}

/* What each of the next few pay periods has left once its bills are out. */
function periodsHtml(p, opt) {
  const flows = C.periodFlows(S.money, p, opt, ui.flowPeriods);
  return `<div class="muted small">You're paid every 28 days but bills come out monthly, so some periods carry two of the same bill and some carry none. This counts what actually leaves inside each period.</div>
      <div class="mt10">${flows.map(f => {
      const dupes = new Map(); f.events.forEach(e => dupes.set(e.name, (dupes.get(e.name) || 0) + 1));
      const twice = [...dupes.keys()].filter(k => dupes.get(k) > 1);
      const share = f.net > 0 ? Math.min(f.outgoings / f.net, 1) : 0;
      return `<div class="perrow"><div><b>${esc(C.fmtDM(f.from))} – ${esc(C.fmtDM(f.to))}</b>
            <small class="meta">${C.gbp(f.net, 0)} in · ${C.gbp(f.outgoings, 0)} out · ${f.events.length} bills${twice.length ? ' · twice: ' + esc(twice.join(', ')) : ''}</small></div>
          <div class="num tr"><b class="strong ${f.disposable < 0 ? 'neg' : ''}">${C.gbp(f.disposable, 0)}</b>
            <div class="muted small">${C.pct(share)} on bills</div></div>
          <div class="pb">${bar(share, share > 0.85 ? 'coral' : share > 0.7 ? 'amber' : 'teal')}</div></div>`;
    }).join('') || '<div class="empty">Add bill payment dates and your pay details to see this.</div>'}</div>
      ${flows.length ? `<div class="btnrow"><button class="btn ghost sm" data-act="morePeriods">${ui.flowPeriods >= 12 ? 'Show fewer' : 'Show more periods'}</button></div>` : ''}
      ${flows.length ? `<div class="note">Average disposable across these ${flows.length} periods: <b>${C.gbp(C.r2(flows.reduce((a, f) => a + f.disposable, 0) / flows.length))}</b>. Bills that stop or start are honoured, and linked debt repayments follow the debt list.</div>` : ''}`;
}

/* The figures the cash flow is worked from, set once and left. */
function nowSettings() {
  return `<div class="grid2">${field('Buffer to keep back', inp('money.buffer', S.money.buffer))}${field('Overdraft limit', inp('money.overdraft', S.money.overdraft, 'number', 'min="0" placeholder="0"'))}</div>
    <div class="note">The buffer is what you keep back and never count as free. The overdraft is the most you can go into minus before a payment bounces, and it counts as room to spend, so the figure at the top includes it; leave it at 0 if you haven't got one.</div>
    <div class="sep"></div>${flowOptions()}`;
}

/* Bills: the list, where the money goes, and what prices have done. */
function moneyBills(m) {
  let h = '';
  /* --- 4. bills --- */
  h += `<div class="card"><h2>Bills</h2><div class="row"><div class="l"><b>Active bills total</b><small>${m.active.length} bills · ${m.dated.length} with a payment date</small>${
      m.anySkips ? `<small>${C.gbp(m.yearTotal, 0)} a year, allowing for months off</small>` : ''}</div><div class="strong num">${C.gbp(m.activeTotal)}</div></div>
      ${m.reviews.map(b => `<div class="banner mt12"><b>${esc(b.name || 'A bill')} changes in ${esc(C.MON[b.review - 1])}.</b>
        Check what it has gone to and type the new amount — the old price is kept, so the history still adds up.
        <div class="btnrow"><button class="btn ghost sm" data-act="billChecked" data-id="${esc(b.id)}">Still ${C.gbp(b.amt)}</button></div></div>`).join('')}
      ${ui.editBills ? m.bills.map((b, i) => `<div class="erow">${field('Bill', inp(`money.bills.${i}.name`, b.name, 'text'))}${field('Category', sel(`money.bills.${i}.category`, b.category, CATS))}
          ${field(b.link ? 'Amount (linked to ' + b.link.toLowerCase() + ' debt repayments)' : 'Amount', b.link ? `<input type="text" value="${C.gbp(b.amt)}" disabled>` : inp(`money.bills.${i}.amount`, b.amount))}
          ${field('Day of month it leaves', inp(`money.bills.${i}.dueDay`, b.dueDay, 'number', 'min="1" max="31" step="1" placeholder="1–31"'))}
          ${field('Started', inp(`money.bills.${i}.started`, b.started, 'month'))}${field('Last payment (blank = ongoing)', inp(`money.bills.${i}.ended`, b.ended, 'month'))}
          ${field('Price changes in', selPairs(`money.bills.${i}.review`, b.review,
          [{ v: '', l: "Doesn't change" }].concat(C.MON.map((n, k) => ({ v: k + 1, l: n })))))}
          ${b.reviewedOn ? field('Last checked', `<input type="text" value="${esc(C.fmtM(b.reviewedOn))}" disabled>`) : ''}
          <div class="full field"><label>Months it is paid${b.paidMonths < 12 ? ` · ${b.paidMonths} of 12` : ''}</label>${monthPicker(i, b.skip)}</div>
          <div class="full"><button class="btn danger sm" data-act="delBill" data-i="${i}" aria-label="Remove ${esc(b.name || 'this bill')}">Remove this bill</button></div></div>`).join('') || '<div class="empty">No bills yet.</div>'
      : m.bills.map(billRow).join('') || '<div class="empty">No bills yet.</div>'}
      <div class="btnrow"><button class="btn ghost sm" data-act="toggle" data-key="editBills">${ui.editBills ? 'Done' : 'Edit bills'}</button>${ui.editBills ? '<button class="btn sm" data-act="addBill">Add bill</button>' : ''}</div>
      ${(() => { const cats = Object.entries(m.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
      return cats.length > 1 ? `<div class="sep"></div><div class="eyebrow">Where it goes each month</div>
          ${cats.map(([k, v]) => `<div class="prow"><span><b>${esc(k)}</b></span><span class="num muted small">${C.gbp(v, 0)} · ${C.pct(v / m.activeTotal)}</span>${bar(v / m.activeTotal, 'teal')}</div>`).join('')}` : ''; })()}
      ${howTo('bills', `The day of the month is what makes the cash flow in <b>Now</b> work. Use 31 for "last day" — short months fall back to the 28th, 29th or 30th automatically. Change an amount and the app offers to keep the old price, which is what builds the Price changes card underneath.`)}</div>`;

  /* --- 4b. what bills have done over time --- */
  const hist = C.priceHistory(S.money.bills);
  if (hist.length) {
    const monthly = C.r2(hist.reduce((a, x) => a + x.total, 0));
    const recent = hist.filter(x => x.last.month >= C.mkey(C.addMonths(C.today(), -12)));
    h += `<div class="card"><h2>Price changes<span class="hint">${hist.length} bill${hist.length === 1 ? '' : 's'}</span></h2>
        <div class="row"><div class="l"><b>${monthly >= 0 ? 'More' : 'Less'} than when you started tracking</b><small>across ${hist.length} bill${hist.length === 1 ? '' : 's'} that have changed price</small></div>
          <div class="num tr"><b class="strong ${monthly > 0 ? 'neg' : 'pos'}">${monthly > 0 ? '+' : ''}${C.gbp(monthly)}</b><div class="muted small">${monthly > 0 ? '+' : ''}${C.gbp(monthly * 12, 0)} a year</div></div></div>
        ${hist.map(x => `<div class="prow"><div><b>${esc(x.name)}</b>
            <small class="meta">${C.gbp(x.first)} ${esc(C.fmtMs(x.since))} → ${C.gbp(x.current)} now${x.changes.length > 1 ? ` · ${x.changes.length} changes` : ''}</small></div>
          <div class="num tr"><b class="${x.total > 0 ? 'neg' : 'pos'}">${x.total > 0 ? '+' : ''}${C.gbp(x.total)}</b>
            <div class="muted small">${esc(C.fmtMs(x.last.month))} ${x.last.diff > 0 ? '+' : ''}${C.gbp(x.last.diff)}</div></div>
          <div class="pb">${(() => { const w = hist.reduce((m, y) => Math.max(m, Math.abs(y.total)), 0) || 1;
          return bar(Math.abs(x.total) / w, x.total > 0 ? 'coral' : 'teal'); })()}</div></div>`).join('')}
        ${recent.length ? `<div class="note">${recent.length === 1 ? 'One bill has' : recent.length + ' bills have'} changed in the last year: ${esc(recent.map(x => x.name).join(', '))}.</div>` : ''}
        <div class="note">Built from the history you keep when a price changes. Edit a bill's amount and the app offers to keep the old one — that is what fills this in.</div></div>`;
  }
  return h;
}

/* Saving: the pot, what it is for, and the debts it is set against. */
function moneySaving(m) {
  let h = '';
  /* --- 4c. the savings pot, and the list it has to stretch across --- */
  const sv = C.savingsCalc(S.money.savings, m.debts, null, S.money.netLongTerm);
  h += `<div class="card"><h2>Savings pot${sv.monthly ? `<span class="hint">${C.gbp(sv.monthly)} a month going in</span>` : ''}</h2>
      <div class="flowhero"><div><div class="amt">${pence(C.gbp(sv.balance))}</div>
        <div class="muted small">put away${sv.goals.length ? ` · the list comes to ${C.gbp(sv.wanted, 0)}` : ''}</div></div></div>
      <div class="btnrow"><button class="btn teal" data-act="savMove" data-d="1">Add</button><button class="btn ghost" data-act="savMove" data-d="-1">Take out</button></div>
      <div class="grid2 mt10">${field('Going in each month', inp('money.savings.monthly', S.money.savings.monthly, 'number', 'placeholder="0"'))}</div>
      ${sv.allTotal ? `<div class="sep"></div><div class="row"><div class="l"><b>Savings less ${sv.withLong ? 'all' : 'short-term'} debt</b>
          <small>${sv.withLong ? 'what you would have if you cleared everything today'
          : sv.longTotal ? C.gbp(sv.longTotal, 0) + ' of long-term debt left out of this' : 'what you would have if you cleared everything today'}</small></div>
        <div class="strong num ${sv.net < 0 ? 'neg' : 'pos'}">${C.gbp(sv.net)}</div></div>
      ${sv.longTotal ? toggle('money.netLongTerm', S.money.netLongTerm, 'Count long-term debt too',
      'A mortgage is not getting cleared this year, so leaving it out keeps this figure about the debt you are actually chipping away at.') : ''}` : ''}
      ${howTo('pot', `<b>Add</b> and <b>Take out</b> move money as you go — type the amount that moved, not the new total.
      The pot sits outside the cash flow in <b>Now</b>: money already set aside, not money to spend before pay day. Use the buffer for what you keep in the current account.`)}</div>`;

  /* --- 4d. what the pot is for --- */
  h += `<div class="card"><h2>Saving for${sv.goals.length ? `<span class="hint">${sv.affordable ? sv.affordable + ' you can get now' : sv.goals.length + ' thing' + (sv.goals.length === 1 ? '' : 's')}</span>` : ''}</h2>
      ${sv.goals.length ? `<div class="results">
        <div class="r"><span>Everything on the list</span><span class="num">${C.gbp(sv.wanted)}</span></div>
        <div class="r"><span>In the pot</span><span class="num">${C.gbp(sv.balance)}</span></div>
        <div class="r total"><span>${sv.toGo ? 'Still to save' : 'Spare after the lot'}</span>
          <span class="num ${sv.toGo ? 'neg' : 'pos'}">${C.gbp(sv.toGo || sv.spare)}</span></div></div>
        ${sv.months ? `<div class="note">At ${C.gbp(sv.monthly)} a month you would have the lot by ${esc(C.fmtM(C.mkey(sv.by)))}.</div>` : ''}
        <div class="sep"></div>` : ''}
      ${ui.editGoals ? S.money.savings.goals.map((g, i) => `<div class="erow"><div class="full">${field('Saving for', inp(`money.savings.goals.${i}.name`, g.name, 'text'))}</div>
          ${field('What it costs', inp(`money.savings.goals.${i}.cost`, g.cost))}${field('Got it on', inp(`money.savings.goals.${i}.got`, g.got, 'date'))}
          <div class="full"><button class="btn danger sm" data-act="delGoal" data-id="${esc(g.id)}" aria-label="Remove ${esc(g.name || 'this')}">Take it off the list</button></div></div>`).join('') || '<div class="empty">Nothing on the list yet.</div>'
      : sv.goals.map(g => goalRow(g, true)).join('') || '<div class="empty">Nothing on the list yet. Add what you are saving up for and the pot gets measured against it.</div>'}
      <div class="btnrow"><button class="btn ghost sm" data-act="toggle" data-key="editGoals">${ui.editGoals ? 'Done' : 'Edit list'}</button><button class="btn sm" data-act="addGoal">Add something</button></div>
      ${sv.got.length ? detailsBlock('gotlist', `Already got (${sv.got.length}) · ${C.gbp(sv.spent, 0)}`, sv.got.map(gotRow).join('')) : ''}
      ${howTo('goals', `Every price here is measured against the whole pot, because it is one pile of money. <b>Got it</b> takes what you paid out of the pot and moves the thing down to <b>Already got</b>.`)}</div>`;

  /* --- 5. debt --- */
  h += `<div class="card"><h2>Debt</h2><div class="row"><div class="l"><b>Total owed</b><small>${C.gbp(m.repayTotal)} a month in repayments</small></div><div class="strong num">${C.gbp(m.debtTotal)}</div></div>
      ${m.rateReviews.map(d => `<div class="banner mt12"><b>${esc(d.name || 'A debt')}: the fixed rate ended ${esc(C.fmtM(d.rateEnds))}.</b>
        Everything below still assumes ${C.rate(d.apr)}. Put the new rate and the balance off your statement in, and set the next end date.
        <div class="btnrow"><button class="btn ghost sm" data-act="toggle" data-key="editDebts">Update it</button></div></div>`).join('')}
      ${m.noRateDebts.map(d => `<div class="banner bad mt12"><b>${esc(d.name || 'A debt')} has no APR.</b>
        It is being carried forward with the whole ${C.gbp(d.repayment)} coming off the balance and no interest going back on,
        which flatters it badly on anything that charges interest. Put the rate in, or type 0 for a genuine 0% deal.</div>`).join('')}
      ${ui.editDebts ? m.debts.map((d, i) => `<div class="erow">${field('Debt', inp(`money.debts.${i}.name`, d.name, 'text'))}${field('Type', sel(`money.debts.${i}.type`, d.type, ['Short-term', 'Long-term']))}
          ${field(d.now.on ? `Balance (${C.fmtDM(d.now.on)})` : 'Balance', inp(`money.debts.${i}.balance`, d.now.typed || null))}${field('Monthly repayment', inp(`money.debts.${i}.repayment`, d.repayment, 'number', 'min="0"'))}
          ${field('APR %', pctInp(`money.debts.${i}.apr`, d.apr))}${field('Balance true on', inp(`money.debts.${i}.balanceOn`, d.now.on, 'date'))}
          ${field('Fixed rate ends', inp(`money.debts.${i}.rateEnds`, d.rateEnds, 'month'))}<div class="full"><button class="btn danger sm" data-act="delDebt" data-i="${i}" aria-label="Remove ${esc(d.name || 'this debt')}">Remove this debt</button></div></div>`).join('') || '<div class="empty">No debts. Nice.</div>'
      : m.debts.map(debtRow).join('') || '<div class="empty">No debts. Nice.</div>'}
      <div class="btnrow"><button class="btn ghost sm" data-act="toggle" data-key="editDebts">${ui.editDebts ? 'Done' : 'Edit debts'}</button>${ui.editDebts ? '<button class="btn sm" data-act="addDebt">Add debt</button>' : ''}</div>
      ${howTo('debts', `Balances look after themselves: each repayment comes off on the day it leaves, with interest put back on at a twelfth of the APR, so a mortgage drops by far less than its repayment. When a debt clears, its repayment stops leaving too. Retype a balance off a statement to start it again from that day. Change the rate and any fixed-term reminder is cleared, ready for the new end date. 
      Without an APR there is no interest — right for a 0% deal, badly optimistic for anything else.`)}</div>`;
  return h;
}

/* History: the years at a glance, and month by month. */
function moneyHistory(m) {
  const cur = m.thisMonthKey;
  // the last twelve months and next month; the rest are one tap away
  const nextKey = C.addMonths(cur + '-01', 1).slice(0, 7), yearAgo = C.addMonths(cur + '-01', -11).slice(0, 7);
  const months = m.months.filter(x => ui.showAllMonths || (x.month <= nextKey && x.month >= yearAgo)).slice().reverse();
  const hiddenMonths = m.months.length - months.length;
  let h = '';
  /* --- 3. history --- */
  h += `<div class="card"><h2>By year</h2><div class="tscroll"><table class="table"><tr><th>Year</th><th>Earnings</th><th>Bills</th><th>Disposable</th><th>Saved</th><th>Rate</th></tr>
      ${m.byYear.filter(y => y.n || y.saved).map(y => `<tr><td>${y.year}</td><td>${C.gbp(y.earnings, 0)}</td><td>${C.gbp(y.outgoings, 0)}</td><td>${C.gbp(y.disposable, 0)}</td><td>${C.gbp(y.saved, 0)}</td><td>${C.pct(y.rate)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No months filled in yet.</td></tr>'}</table></div>
      ${m.last12.length ? `<div class="chartwrap"><canvas id="chart" role="img" aria-label="Earnings and disposable income, month by month, for the last ${m.last12.length} months"></canvas></div><div class="chartkey"><span><i class="k-brand"></i>Earnings</span><span><i class="k-teal"></i>Disposable</span><span class="muted">last 12 months — swipe to see them all</span></div>` : ''}</div>`;
  h += `<div class="card"><h2>Month by month</h2><div class="muted small">Type what you actually saved. Earnings come from Pay unless you type them, and bills and disposable work themselves out.</div>
      ${months.map(x => { const i = S.money.months.findIndex(q => q.month === x.month); return `<div class="mrow"><div class="mhead"><b>${esc(C.fmtM(x.month))}</b><span class="disp ${x.disposable < 0 ? 'neg' : ''}">${x.has ? C.gbp(x.disposable) : '<span class="muted semi">no earnings yet</span>'}</span></div>
        <div class="mgrid">${field('Earnings', inp(`money.months.${i}.earnings`, x.earnings, 'number', x.auto !== null ? `placeholder="${x.auto.toFixed(2)}"` : ''))}${field('Actually saved', signedInp(`money.months.${i}.saved`, x.saved))}</div>
        ${x.has ? `<div class="note">${x.auto !== null ? `Earnings ${C.gbp(x.auto)} from Pay, type over it if that's wrong · ` : ''}Bills ${C.gbp(x.outgoings)} · potential savings ${C.gbp(x.potential)} (disposable minus the ${C.gbp(S.money.buffer, 0)} buffer)</div>` : ''}</div>`; }).join('') || '<div class="empty">No months yet.</div>'}
      <div class="btnrow">${ui.showAllMonths || hiddenMonths ? `<button class="btn ghost sm" data-act="toggle" data-key="showAllMonths">${ui.showAllMonths ? 'Show the last year' : `Show all months (${hiddenMonths} more)`}</button>` : ''}<button class="btn sm" data-act="addMonth">Add ${esc(C.fmtM(nextMonthKey()))}</button></div></div>`;
  return h;
}
/* ---------- sparkline: projected balance between now and pay day ---------- */
function sparkline(series, overdraft) {
  if (!series || series.length < 2) return '';
  const w = 600, h = 66, pad = 5;
  const vals = series.map(s => s.bal);
  const lo0 = Math.min(...vals), hi0 = Math.max(...vals), neg = lo0 < 0;
  const floor = overdraft > 0 ? -overdraft : null;
  // scale to the data with a little headroom, and pull the overdraft limit into
  // view when the line gets near it — that is the number worth watching
  const room = (hi0 - lo0) * 0.18 || Math.max(Math.abs(hi0) * 0.08, 1);
  let min = lo0 - room, max = hi0 + room * 0.5;
  if (!neg) min = Math.max(0, min);
  if (floor !== null && floor < min && lo0 - floor < (hi0 - lo0) + room * 3) min = floor - room * 0.5;
  const span = (max - min) || 1;
  const X = i => pad + (w - pad * 2) * i / (series.length - 1);
  const Y = v => pad + (h - pad * 2) * (1 - (v - min) / span);
  // a reference line is only drawn if it falls inside the box; otherwise it used
  // to be painted far outside the svg and drift up the page
  const inBox = v => v > min && v < max;
  const guide = (v, colour, dash) => inBox(v)
    ? `<line x1="${pad}" y1="${Y(v).toFixed(1)}" x2="${w - pad}" y2="${Y(v).toFixed(1)}"
        stroke="${colour}" stroke-width="1" stroke-dasharray="${dash}" vector-effect="non-scaling-stroke" opacity=".75"/>`
    : '';
  const line = series.map((s, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(s.bal).toFixed(1)}`).join(' ');
  const area = `${line} L${X(series.length - 1).toFixed(1)} ${h - pad} L${pad} ${h - pad} Z`;
  const last = series[series.length - 1];
  const hue = floor !== null && lo0 < floor ? 'var(--bad)' : neg ? 'var(--coral)' : 'var(--teal)';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img"
      aria-label="Projected balance from ${esc(C.fmtD(series[0].date))} to ${esc(C.fmtD(last.date))}">
    <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${hue}" stop-opacity=".28"/>
      <stop offset="100%" stop-color="${hue}" stop-opacity="0"/></linearGradient></defs>
    ${guide(0, 'var(--muted)', '3 3')}
    ${floor !== null ? guide(floor, 'var(--bad)', '4 4') : ''}
    <path d="${area}" fill="url(#sg)"/>
    <path d="${line}" fill="none" stroke="${hue}" stroke-width="2"
      stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${X(series.length - 1).toFixed(1)}" cy="${Y(last.bal).toFixed(1)}" r="3.2"
      fill="var(--card)" stroke="${hue}" stroke-width="2" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

/* ---------- the optional weekend / bank-holiday shift ---------- */
function flowOptions() {
  const m = S.money, opt = flowOpt();
  const sample = (() => {                       // show the rule working on the next Sunday
    let d = C.today(); for (let i = 0; i < 8 && C.dow(d) !== 0; i++) d = C.addDays(d, 1);
    const s = C.shiftDue(d, opt.shift, opt.bankHols);
    return s.moved ? `A bill dated ${C.fmtDow(d)} would be taken ${C.fmtDow(s.date)}.`
      : `A bill dated ${C.fmtDow(d)} would be taken that same day.`;
  })();
  return `<div class="eyebrow mt4">When a bill lands on a non-working day</div>
    ${segment('shift', m.dueShift, [{ v: 'exact', l: 'Take the date' }, { v: 'next', l: 'Next working day' }, { v: 'prev', l: 'Day before' }])}
    <div class="note">${esc(sample)}</div>
    ${toggle('money.bankHols', m.bankHols, 'Count bank holidays too', 'England & Wales dates, worked out in the app — Easter included.')}`;
}
/* tick is for the list of payments still to come: false draws an empty tick
   to press when one has already left the bank, true draws it pressed, on the
   day the payment was expected, so it can be taken back off. Left out, the row
   has no tick at all. */
function ledgerRow(e, runningBal, gone, tick) {
  const on = tick === true ? e.due : e.date;
  const seen = tick === true && feedLinked('bank') && (feedLinked('bank').ticked || {})[e.id + '|' + e.mk];
  const tags = tick === true ? `<span class="moved today">${seen ? `left ${esc(feedBank('bank'))} ${esc(C.fmtDM(e.date))}` : 'gone already'}</span>`
    : (e.date === C.today() ? '<span class="moved today">today</span>' : '') + (e.moved ? `<span class="moved">${esc(e.why)} → moved</span>` : '')
      + (e.early ? '<span class="moved">left early</span>' : '');
  return `<div class="lrow${gone ? ' gone' : ''}"><div class="ld"><span>${esc(C.DOW[C.dow(on)])}</span>${+on.slice(8)}</div>
    <div class="ln"><b>${esc(e.name)}</b><small>${esc(e.category)}${tags}</small></div>
    <div class="lv">-${C.gbp(e.amount)}${runningBal !== null && runningBal !== undefined ? `<small class="${runningBal < 0 ? 'neg' : ''}">${C.gbp(runningBal)}</small>` : ''}</div>
    ${tick === undefined || !e.id ? '' : `<button class="paid${tick ? ' on' : ''}" data-act="billGone" data-id="${esc(e.id)}" data-mk="${esc(e.mk)}" aria-pressed="${tick ? 'true' : 'false'}"
      aria-label="${esc(e.name)} ${tick ? 'has not gone yet' : 'has gone already'}">✓</button>`}</div>`;
}
/* A bill in the list. The amount column holds one figure on every row, so the
   column lines up down the card; anything worth saying beyond the day it leaves
   — months off, a final payment coming, a debt it pays — gets a line of its
   own underneath rather than being run on until it wraps. */
function billRow(b) {
  const extra = [];
  if (b.link) extra.push(`follows your ${esc(b.link.toLowerCase())} debt repayments${b.clears ? ', last one clears ' + esc(C.fmtM(b.clears)) : ''}`);
  if (b.paidMonths < 12) extra.push(`paid ${b.paidMonths} months a year, ${C.gbp(b.yearly, 0)} a year`);
  if (b.notYet) extra.push(`starts ${esc(C.fmtM(b.started))}`);
  if (b.finished) extra.push(`finished ${esc(C.fmtM(b.ended))}`);
  // with no payment date there is nothing to count, so it just says when it ends
  else if (b.ended) extra.push(b.left === null ? `ends ${esc(C.fmtM(b.ended))}`
    : b.left ? `${b.left} payment${b.left === 1 ? '' : 's'} left, last in ${esc(C.fmtM(b.ended))}` : `last payment made, ends ${esc(C.fmtM(b.ended))}`);
  return `<div class="row"><div class="l"><b>${esc(b.name)}</b>
    <small>${esc(b.category || '')}${C.num(b.dueDay) ? ' · ' + esc(C.ord(Math.round(C.num(b.dueDay)))) + ' of the month' : ' · <span class="warn">no date set</span>'}</small>
    ${extra.length ? `<small>${extra.join(' · ')}</small>` : ''}</div>
    <div class="num tr${b.finished || b.notYet ? ' dim' : ''}">${C.gbp(b.amt)}</div></div>`;
}
/* A debt. Words on the left, figures on the right, and every line short
   enough to stay one line on a narrow phone: measured, not guessed, because a
   mortgage balance makes the figures column wide. */
function debtRow(d) {
  const cleared = d.now.cleared || (d.now.on && d.balance <= 0);
  const status = cleared ? '<b class="pos">Cleared</b>'
    : !d.payoff ? ''
    : d.payoff.never ? '<span class="warn">Won\'t clear at this rate</span>'
    : `Expected clear ${esc(C.fmtM(d.payoff.date))}`;
  const figures = [];
  if (!cleared && d.payoff && !d.payoff.never) figures.push(`${d.payoff.months} payment${d.payoff.months === 1 ? '' : 's'} left`);
  if (d.now.noRate) figures.push('<span class="warn">no APR set</span>');
  else if (d.now.interest) figures.push(`${C.gbp(d.now.interest, 0)} interest`);
  return `<div class="row"><div class="l"><b>${esc(d.name)}</b>
    <small>${esc(d.type)} · ${C.gbp(d.repayment)} a month</small>
    ${status ? `<small>${status}</small>` : ''}
    ${d.now.carried ? `<small>From ${C.gbp(d.now.typed, 0)} on ${esc(C.fmtDM(d.now.on))}</small>` : ''}</div>
    <div class="num tr"><b>${C.gbp(d.balance)}</b>${figures.map(f => `<div class="muted small">${f}</div>`).join('')}</div></div>`;
}
/* One thing being saved for, measured against the whole pot. `actions` adds the
   Got it button: Money gets it, Home does not, since the dashboard is for
   reading and money is moved where the savings live. */
function goalRow(g, actions) {
  return `<div class="prow"><div><b>${esc(g.name || 'Something')}</b>
      <small class="meta">${g.cost
        ? (g.covered ? 'you have enough for this'
          : C.gbp(g.short) + ' short'
            + (g.by ? ' · there by ' + esc(C.fmtM(C.mkey(g.by))) : g.stalled ? ' · nothing going in' : ''))
        : 'no price on it yet'}</small></div>
    <div class="num tr"><b>${g.cost ? C.gbp(g.cost) : '—'}</b>${g.pct !== null ? `<div class="muted small">${C.pct(g.pct)}</div>` : ''}</div>
    ${g.pct !== null ? `<div class="pb">${bar(g.pct, g.covered ? '' : 'teal')}</div>` : ''}
    ${actions === true ? `<div class="potact">
      <button class="btn ${g.covered ? 'teal' : 'ghost'} sm" data-act="goalGot" data-id="${esc(g.id)}">Got it</button></div>` : ''}</div>`;
}
/* Something already bought, and what actually came out of the pot for it.
   With nothing typed for what was paid, that is its listed price — the figure
   the total above the list counts, so the row and the total agree. */
function gotRow(g) {
  const paid = g.paidSet ? g.paid : g.cost;
  return `<div class="row"><div class="l"><b>${esc(g.name || 'Something')}</b>
      <small>got ${esc(C.fmtD(g.got))}${g.paidSet && g.cost && C.r2(g.paid) !== C.r2(g.cost) ? ' · listed at ' + C.gbp(g.cost, 0) : ''}</small></div>
    <div class="num tr">${C.gbp(paid)}</div><button class="del" data-act="delGoal" data-id="${esc(g.id)}" aria-label="Remove ${esc(g.name || 'this')}">×</button></div>`;
}
function nextMonthKey() {
  const ms = S.money.months;
  const last = ms.length ? ms.map(x => x.month).sort().pop() : null;
  return last ? C.mkey(C.addMonths(last + '-01', 1)) : C.mkey(C.today());
}
/* Spending the app worked out for itself. Two balance readings and the bills
   between them are enough — nothing extra is typed for this. */
function spendCard(sp, fl) {
  if (!sp.readings) return '';
  if (!sp.last) return `<div class="card"><h2>Day-to-day spending</h2>
    <div class="muted">${feedLinked('bank') ? 'Your bank is read each day you open the app.' : 'Next time you check your bank, retype the balance.'} Whatever the bills and pay can't account for is what you actually spent, and it turns up here.</div></div>`;
  const w = sp.last, avg = sp.perDay;
  const likely = avg != null && avg > 0 && fl.hasBal && fl.days > 0 ? C.r2(avg * fl.days) : null;
  const gap = likely === null ? null : C.r2(fl.safe - likely);
  return `<div class="card"><h2>Day-to-day spending${avg != null && avg > 0 ? `<span class="hint">${C.gbp(avg)} a day</span>` : ''}</h2>
    <div class="muted small mb4">Worked out from your balance readings — what the bills and pay can't account for is what you spent.</div>
    <div class="flowhero"><div><div class="amt${w.spent < 0 ? ' pos' : ''}">${pence(C.gbp(Math.abs(w.spent)))}</div>
      <div class="muted small">${w.spent < 0 ? 'more came in than expected' : 'spent'} between ${esc(C.fmtDM(w.from))} and ${esc(C.fmtDM(w.to))}</div></div>
      <div class="per"><b>${C.gbp(Math.abs(w.perDay))}</b>a day</div></div>
    ${likely !== null ? `<div class="results">
      <div class="r"><span>Free to spend now</span><span class="num">${C.gbp(fl.safe)}</span></div>
      <div class="r"><span>${fl.days} more day${fl.days === 1 ? '' : 's'} at ${C.gbp(avg)} a day</span><span class="num neg">-${C.gbp(likely)}</span></div>
      <div class="r total"><span>${gap < 0 ? 'Short before pay day' : 'Spare at that rate'}</span><span class="num ${gap < 0 ? 'neg' : 'pos'}">${C.gbp(Math.abs(gap))}</span></div></div>` : ''}
    ${sp.list.length > 1 ? detailsBlock('spendlist', 'Between your last checks', `<div>${sp.list.slice().reverse().map(x => `<div class="row${x.hasPay ? ' aside' : ''}"><div class="l"><b>${C.gbp(x.spent)}</b><small>${esc(C.fmtDM(x.from))} – ${esc(C.fmtDM(x.to))} · ${x.days} day${x.days === 1 ? '' : 's'}${x.hasPay ? ' · pay day' : ''}</small></div><div class="num tr">${C.gbp(x.perDay)}<div class="muted small">a day</div></div></div>`).join('')}</div>`) : ''}
    ${howTo('spend', `Only money leaving your current account counts here.${sp.list.some(x => x.hasPay) ? ' A stretch with pay day in it is left out of the average, because the pay in it is this app\'s estimate rather than your payslip.' : ''} ${sp.since ? `Your last reading was ${sp.since} day${sp.since === 1 ? '' : 's'} ago — ${feedLinked('bank') ? 'open the app on signal to read it again' : 'retype the balance to bring it up to date'}.` : 'Read today.'}`)}</div>`;
}
const monthPicker = (i, skip) => `<div class="months" role="group" aria-label="Months this bill is paid">${
  C.MON.map((name, k) => { const mo = k + 1, off = (skip || []).includes(mo);
    return `<button type="button" data-act="billSkip" data-i="${i}" data-m="${mo}" class="${off ? 'off' : ''}" aria-pressed="${off ? 'false' : 'true'}">${name}</button>`;
  }).join('')}</div>`;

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
  m.payHold = null;                                    // a reading taken along with what the app moved, payment and all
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

/* A bill's price changing is worth recording, not overwriting — that is the
   only way the app can ever tell you what a bill has done over time. Offer the
   split rather than doing it silently, since sometimes you are just fixing a typo. */
async function billAmountChanged(i, next) {
  const b = S.money.bills[i];
  if (!b) return;
  const prev = C.num(b.amount), thisMonth = C.mkey(C.today());
  const worthKeeping = prev && next !== null && C.r2(next) !== C.r2(prev)
    && b.started && b.started < thisMonth && (!b.ended || b.ended >= thisMonth) && !b.link;
  if (b.review) b.reviewedOn = thisMonth;                  // a new price answers this year's check
  if (!worthKeeping) { b.amount = next; commit(`changing ${b.name || 'a bill'}`); return; }
  const up = next > prev, diff = Math.abs(C.r2(next - prev));
  const keep = await dialog({
    title: `${b.name || 'That bill'} ${up ? 'has gone up' : 'has come down'}`,
    body: `${C.gbp(prev)} → ${C.gbp(next)} a month — ${up ? 'up' : 'down'} ${C.gbp(diff)}, or ${C.gbp(diff * 12, 0)} a year.`,
    ok: 'Keep the old price', cancel: 'Just change it'
  });
  // another change event may have handled this bill while the prompt was open
  if (S.money.bills[i] !== b || C.r2(C.num(b.amount)) !== C.r2(prev) || (b.ended && b.ended < thisMonth)) return;
  if (keep) {
    const lastMonth = b.ended || null;                 // a known final month carries over to the new price
    b.ended = C.mkey(C.addMonths(thisMonth + '-01', -1));
    const row = { ...b, id: uid(), amount: next, started: thisMonth, ended: lastMonth, skip: [...(b.skip || [])] };
    // a payment ticked as gone belongs to the row its month is in: this month's goes with the new price, not shared between the two
    const went = Object.entries(b.gone || {}).filter(([k]) => k >= thisMonth);
    if (went.length) row.gone = Object.fromEntries(went); else delete row.gone;
    S.money.bills.splice(i + 1, 0, row);
    toast(`Old price kept until ${C.fmtM(b.ended)}`);
  } else {
    b.amount = next;
  }
  commit(`the ${b.name || 'bill'} price change`);
}

/* What the buttons on the Money screen do, by their data-act. */
const MONEY_ACTIONS = {
  moneyTab(d) { ui.moneyTab = d.v; render(false); },
  shift(d) { S.money.dueShift = d.v; commit('the due-date setting'); },
  morePeriods() { ui.flowPeriods = ui.flowPeriods >= 12 ? 4 : ui.flowPeriods + 4; render(); },
  billChecked(d) {
    const b = S.money.bills.find(x => x.id === d.id); if (!b) return;
    b.reviewedOn = C.mkey(C.today());
    commit(`checking ${b.name || 'that bill'}`);
    toast(`${b.name || 'That bill'} left as it is`, UNDO);
  },
  billSkip(d) {
    const b = S.money.bills[+d.i]; if (!b) return;
    if (!Array.isArray(b.skip)) b.skip = [];
    const mo = +d.m, at = b.skip.indexOf(mo);
    if (at >= 0) b.skip.splice(at, 1); else { b.skip.push(mo); b.skip.sort((x, y) => x - y); }
    commit(`the months for ${b.name || 'that bill'}`);
  },
  addBill() { S.money.bills.push({ id: uid(), name: '', category: 'Other', amount: null, dueDay: null, started: C.mkey(C.today()), ended: null, link: null,
    skip: [], review: null, reviewedOn: null }); commit('adding a bill');
  },
  async delBill(d) { const b = S.money.bills[+d.i]; if (await confirmDlg('Remove this bill?', esc(b.name || ''))) { drop(S.money.bills, b); removed(b.name || 'a bill'); } },
  /* A payment that left the bank before the day it was expected. Ticking it
     says the balance typed already has it, so it is dated the day that balance
     was read (today, if there is none): on or before the reading, it is not
     carried off again, and it is out of what is still to leave. Kept by the
     month the payment was due in, so next month's is untouched. */
  billGone(d) {
    const b = S.money.bills.find(x => x.id === d.id);
    if (!b || !C.isMonth(d.mk)) return;
    const name = b.name || 'That bill';
    if (!isObj(b.gone)) b.gone = {};
    if (b.gone[d.mk]) {
      delete b.gone[d.mk]; if (!Object.keys(b.gone).length) delete b.gone;
      commit(`putting ${name} back`); toast(`${name} is back in the list`); return;
    }
    const m = S.money, tod = C.today(), has = m.balance !== null && m.balance !== undefined && m.balance !== '';
    const read = has && C.isDate(m.balanceOn) && m.balanceOn <= tod ? m.balanceOn : tod, floor = C.addDays(tod, -14);
    b.gone[d.mk] = read < floor ? floor : read;        // a balance weeks old is no reading to hang it on
    commit(`ticking ${name} as gone`);
    toast(read < tod ? `${name} ticked as gone. Your balance is from ${C.fmtDM(read)}: if it left after that, type today's balance.` : `${name} ticked as gone, so it will not come off again`, UNDO);
  },
  /* The card comes off the balance as it stands today — bills and pay carried
     since it was typed included — rather than off the old typed figure, and
     the reading keeps its date: the app moved this money, the bank did not
     say so. The next balance typed takes the adjustment with it. */
  amexClear() {
    const m = S.money, amt = Math.abs(C.num(m.amex));
    if (!amt) { toast('No card balance to clear'); return; }
    const hasBal = m.balance !== null && m.balance !== undefined && m.balance !== '';
    m.amexUndo = { amex: m.amex, adj: C.num(m.balanceAdj), at: C.today() };     // exactly what it takes to put back
    m.amex = 0;
    feedHoldCard();                                    // linked: the card's own figure waits for the payment to land
    if (hasBal) m.balanceAdj = C.r2(C.num(m.balanceAdj) - amt);
    // and the bank's waits for it to leave: until then each reading still has it in
    const bank = feedLinked('bank');
    m.payHold = hasBal && bank ? { amt, was: typeof bank.figure === 'number' ? bank.figure : null, on: C.today() } : null;
    commit('paying the card');
    toast(hasBal ? `${C.gbp(amt)} off your balance — undo is right there` : 'Card cleared — there is no bank balance to take it off');
  },
  amexUndo() {
    const m = S.money, u = m.amexUndo;
    if (!u) return;
    m.amex = u.amex;
    if (u.adj !== undefined) m.balanceAdj = u.adj;
    else {                                             // saved by the version that rewrote the balance
      m.balance = u.balance; m.balanceOn = u.balanceOn;
      if (u.logLen != null) m.balanceLog.length = Math.min(u.logLen, m.balanceLog.length);
    }
    m.amexUndo = null; m.amexHold = null; m.payHold = null;
    commit('putting the card back');
    toast('Put back');
  },
  addMonth() { const k = nextMonthKey(); if (!S.money.months.some(x => x.month === k)) { S.money.months.push({ month: k, earnings: null, saved: null }); S.money.months.sort((a, b) => a.month.localeCompare(b.month)); commit(`adding ${C.fmtM(k)}`); toast('Added ' + C.fmtM(k)); } },
  /* Money in and out of the pot as it happens: the amount moved, not a new
     total. Typing the total again is how you lose track of what went in. */
  async savMove(d) {
    const sv = S.money.savings, up = +d.d > 0;
    const v = await dialog({ title: up ? 'Add to savings' : 'Take out of savings',
      body: `${C.gbp(C.num(sv.balance))} in the pot now. Type what you are moving.`,
      ok: up ? 'Add' : 'Take out', input: '', inputType: 'number' });
    if (v === null) return;
    const amt = Math.abs(parseFloat(v));
    if (!amt || isNaN(amt)) { toast('Type an amount first'); return; }
    const was = C.num(sv.balance);
    sv.balance = C.r2(up ? was + amt : Math.max(0, was - amt));   // the pot cannot hold less than nothing
    const moved = C.r2(Math.abs(sv.balance - was));
    commit(up ? 'adding to savings' : 'taking from savings');
    toast(`${C.gbp(moved)} ${up ? 'into' : 'out of'} savings${!up && !sv.balance ? ', now empty' : ''}`, UNDO);
  },
  /* Bought one of the things on the list: its price comes out of the pot and it
     moves down to Already got. The figure is only a suggestion — what you
     actually paid is what leaves. */
  async goalGot(d) {
    const sv = S.money.savings, g = sv.goals.find(x => x.id === d.id);
    if (!g) return;
    const name = g.name || 'it';
    const v = await dialog({ title: `Got ${name}?`,
      body: `${C.gbp(C.num(sv.balance))} in the pot. Change the figure if you paid something else.`,
      ok: 'Take it out', cancel: 'Not yet', input: C.num(g.cost) || '', inputType: 'number' });
    if (v === null) return;
    const amt = Math.abs(parseFloat(v));
    if (isNaN(amt)) { toast('Type what you paid'); return; }
    const was = C.num(sv.balance);
    sv.balance = C.r2(Math.max(0, was - amt));
    g.paid = C.r2(Math.min(amt, was));                   // what genuinely left the pot
    g.got = C.today();
    commit(`getting ${name}`);
    toast(`${C.gbp(g.paid)} out for ${name}`, UNDO);
  },
  addGoal() { S.money.savings.goals.push({ id: uid(), name: '', cost: null, got: null, paid: null }); ui.editGoals = true; commit('adding to the list'); },
  async delGoal(d) { const sv = S.money.savings, g = sv.goals.find(x => x.id === d.id);
    if (g && await confirmDlg('Take this off the list?', esc(g.name || ''))) { drop(sv.goals, g); removed(g.name || 'it'); }
  },
  addDebt() { S.money.debts.push({ id: uid(), name: '', type: 'Short-term', balance: null, repayment: null, apr: null, notes: '' }); commit('adding a debt'); },
  async delDebt(d) { const x = S.money.debts[+d.i]; if (await confirmDlg('Remove this debt?', esc(x.name || ''))) { drop(S.money.debts, x); removed(x.name || 'a debt'); } },
};
