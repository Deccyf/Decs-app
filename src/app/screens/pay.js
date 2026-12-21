/* ===== Pay =====
   The next payslip worked out line by line, every pay day in the schedule,
   EU holiday pay, and the settings it is all worked from. The sums are in
   calc/pay.js; this draws them, and says what each button here does. */
function payView() {
  const p = payCalcNow();
  let idx = ui.payday ? p.rows.findIndex(x => x.payday === ui.payday) : -1;
  if (idx < 0) idx = p.nextIdx;
  const r = p.rows[idx];
  if (!r) return { title: 'Pay', sub: '', html: `<div class="card"><h2>No pay schedule</h2><div class="muted">Add your salary and next pay day under Payslip settings below.</div></div>` + paySettings(p) };
  let h = '';
  if (PAY_ONLY && SEED.generic && !S.pay.salary) h += `<div class="banner"><b>No data loaded yet.</b> Tap the gear at the top, then <b>Restore backup</b> and pick your data file. Your pay settings and hours appear straight away.</div>`;
  if (PAY_ONLY && !storageOK) h += `<div class="banner bad"><b>This device isn't keeping changes.</b> Open this file in Chrome rather than a file viewer, or host it, so it can save.</div>`;
  h += payslipCard(r);
  h += payBoard(p, idx, r);
  h += hpaCard(p);
  h += paySettings(p);
  return { title: PAY_ONLY ? (SEED.title || 'Pay') : 'Pay', sub: `${C.gbp(p.hourly)}/hr · 4-weekly`, html: h };
}
const resRow = (l, v, cls = '') => `<div class="r ${cls}"><span>${esc(l)}</span><span class="num">${v}</span></div>`;
function payslipCard(r) {
  return `<div class="card"><div class="eyebrow">${r.next ? 'Next pay day' : r.past ? 'Paid' : 'Pay day'}${r.next ? '<span class="tag">NEXT</span>' : ''}</div>
      <div class="payhead"><div class="big">${esc(C.fmtD(r.payday))}</div><div class="muted mono">${esc(C.fmtDM(r.start))} – ${esc(C.fmtDM(r.end))}</div></div>
      <div class="hours">${stepper('Overtime hours', r.payday, 'ot', r.ot)}${stepper(S.pay.sundayAtT ? 'Sunday hours' : SUN + ' hours', r.payday, 'sun', r.sun)}</div>
      ${S.pay.sundayAtT ? '' : howTo('hours', `<b>Overtime hours:</b> add up every line on the payslip paid at time, the ones ending “@ T”. That is RDW, RDW Sunday, Overtime and Overtime Sun, and any of them with an A after it, minus any taken back.<br>
        <b>${esc(SUN)} hours:</b> only the hours on the ${esc(SUN)} line. Sunday hours paid at time go in Overtime as well.`, 'Which hours go where')}
      <div class="results">
        ${resRow('Basic pay', C.gbp(r.basic))}${r.london ? resRow('London weighting', C.gbp(r.london)) : ''}${r.allow ? resRow('Allowances', C.gbp(r.allow)) : ''}
        ${resRow('Overtime pay', C.gbp(r.otPay))}${resRow(SUN, C.gbp(r.sunPay))}${r.backpay ? resRow('Backpay (estimate)', C.gbp(r.backpay)) : ''}${r.hpaPay ? resRow('EU Holiday Pay' + (S.pay.hpaHistory[String(+r.refYear - 1)] != null && S.pay.hpaHistory[String(+r.refYear - 1)] !== '' ? '' : ' (estimate)'), C.gbp(r.hpaPay)) : ''}${r.sacr ? resRow('Salary sacrifice', '-' + C.gbp(r.sacr)) : ''}
        ${resRow('Taxable pay', C.gbp(r.taxable))}${resRow('PAYE', (r.paye < 0 ? '+' + C.gbp(-r.paye) + '<small>tax back</small>' : r.paye ? '-' + C.gbp(r.paye) : C.gbp(0))
          + (r.ytdFrom ? `<small>from the payslip's year to ${esc(C.fmtDM(r.ytdFrom))}</small>` : ''))}${resRow('National Insurance', '-' + C.gbp(r.ni))}${r.after ? resRow('After-tax deductions', '-' + C.gbp(r.after)) : ''}
        ${resRow(r.actual !== null ? 'Net pay (your payslip)' : 'Net pay (projected)', C.gbp(r.net), 'total')}
        ${r.actual !== null ? resRow('Projected was', C.gbp(r.projected) + '<small>' + (
          !r.diff ? 'spot on' : C.gbp(Math.abs(r.diff)) + (r.diff > 0 ? ' under the payslip' : ' over the payslip')) + '</small>') : ''}
      </div>
      ${(() => { const hint = r.actual !== null ? C.payslipHint(S.pay, r) : null;
        // the likeliest reason for a payslip that is out, said where the difference is
        return hint ? `<div class="note payhint">That is about the ${C.gbp(hint.amount)} for <b>${esc(hint.name)}</b>. ${hint.stopped
          ? 'If it has stopped, give it an end date under <b>Every period</b> in the settings below.'
          : 'If it is still being taken, change its dates under <b>Every period</b> in the settings below.'}</div>`
          : r.diff !== null && Math.abs(r.diff) >= 1 ? `<div class="note payhint">Check the hours match the payslip.${S.pay.sundayAtT ? '' : ' <b>Which hours go where</b> above says which lines count.'}</div>` : ''; })()}
      <div class="grid2 mt12">${field('Payslip net pay', inp(`pay.actual.${r.payday}`, r.actual, 'number',
        `placeholder="${r.projected.toFixed(2)}"`))}</div>
      ${howTo('payslip', `Your payslip usually turns up a few days before the money does. ${PAY_ONLY
        ? "Type the net off it and the year's total uses that instead of the projection."
        : "Type the net off it and everything — the cash flow, what is free before the next pay day, the year's total — uses that instead of the projection."}
        The breakdown above stays as it was worked out, because that is what explains the figure. Clear the box to go back to the projection.`)}
      ${(() => { const y = (S.pay.ytd || {})[r.payday] || {};
        // a week 1 / month 1 code taxes each pay day on its own, so the year so far changes nothing
        return S.pay.nonCumulative ? '' : detailsBlock('ytd', 'Year to date, off the payslip', `<div class="grid2">
          ${field('Taxable YTD', inp(`pay.ytd.${r.payday}.taxable`, y.taxable, 'number', 'min="0"'))}${field('PAYE YTD', inp(`pay.ytd.${r.payday}.paye`, y.paye, 'number', 'min="0"'))}</div>
          <div class="note">Optional. Tax is worked on the year so far, and payroll sometimes pays an hour a period late or takes one back, so the year here can drift a few pounds from the payslip's
            — which is 40p of tax whenever it crosses a whole pound. With both figures in, the pay days after this one are worked from the payslip's year instead of this app's own running total.</div>`); })()}
      ${/* last in the card on purpose: it bleeds to the edges and rounds off the bottom */ ''}
      <div class="results">${resRow('Extra from overtime', r.extraGross ? C.gbp(r.extra) + '<small>you keep ' + C.pct(r.keep) + '</small>' : '–', 'extra')}</div></div>`;
}
/* The pay days either side of the next one: the last two and the next two,
   which is what anyone opens this for. Every pay day, year by year, is a tap
   away. */
function payBoard(p, idx, r) {
  const row = (x, i) => `<button class="brow ${x.past ? 'past' : ''} ${x.next ? 'nextpd' : ''} ${i === idx ? 'sel' : ''}" data-act="pick" data-payday="${x.payday}"${i === idx ? ' aria-current="true"' : ''}>
      <span class="bl"><span class="d">${esc(C.fmtD(x.payday))}</span><span class="pr">${esc(C.fmtDM(x.start))} – ${esc(C.fmtDM(x.end))}</span>${x.next ? '<span class="tag">NEXT</span>' : ''}</span>
      <span class="h">${x.ot || x.sun ? `${x.ot ? x.ot + 'h\u00a0overtime' : ''}${x.ot && x.sun ? '\u00a0· ' : ''}${x.sun ? x.sun + 'h\u00a0Sunday' : ''}` : '<span class="muted">—</span>'}${x.actual !== null ? '<span class="muted small">off your payslip</span>' : ''}${x.hpaPay ? '<span class="muted small">+ EU Holiday Pay ' + C.gbp(x.hpaPay, 0) + '</span>' : ''}${x.backpay ? '<span class="muted small">+ backpay ' + C.gbp(x.backpay, 0) + '</span>' : ''}</span>
      <span class="n">${C.gbp(x.net, 0)}${x.extraGross ? `<span class="muted small">+${C.gbp(x.extra, 0)}</span>` : ''}</span></button>`;
  let list;
  if (ui.payAll) {
    const groups = [];
    p.rows.forEach((x, i) => { const y = x.payday.slice(0, 4); let g = groups[groups.length - 1];
      if (!g || g.y !== y) groups.push(g = { y, rows: [] }); g.rows.push({ x, i }); });
    const thisYear = C.today().slice(0, 4), selYear = r.payday.slice(0, 4);
    groups.forEach(g => { if (ui.openYears[g.y] === undefined) ui.openYears[g.y] = (g.y === thisYear || g.y === selYear); });
    const years = groups.map(g => {
      const open = !!ui.openYears[g.y], logged = g.rows.filter(({ x }) => x.ot || x.sun).length;
      const head = `<button class="yearhdr" data-act="yeartoggle" data-y="${g.y}" aria-expanded="${open}"><span>${g.y}</span><span class="ym">${logged ? logged + ' with hours · ' : ''}${g.rows.length} pay days<i aria-hidden="true">${open ? '−' : '+'}</i></span></button>`;
      if (!open) return head;
      return head + g.rows.map(({ x, i }) => row(x, i)).join('');
    }).join('');
    list = years;
  } else {
    const from = Math.max(0, p.nextIdx - 2), to = Math.min(p.rows.length, p.nextIdx + 2);
    list = p.rows.slice(from, to).map((x, k) => row(x, from + k)).join('');
  }
  return `<div class="card board"><h2>Pay days<span class="hint">${ui.payAll ? 'every one' : 'the last two and the next two'}</span></h2><div class="muted small mb4">${ui.payAll ? 'Tap a year to open or close it, then tap a pay day to log hours for it.' : 'Tap a pay day to log hours for it.'}</div>
    ${list}
    <div class="btnrow"><button class="btn ghost sm" data-act="toggle" data-key="payAll">${ui.payAll ? 'Fewer pay days' : 'Every pay day'}</button></div>
    <div class="row mt8"><div class="l"><b>Tax year ${esc(p.taxYear)}</b><small>${p.totals.ot}h\u00a0overtime\u00a0· ${p.totals.sun}h\u00a0Sunday\u00a0· ${C.gbp(p.totals.extraGross, 0)}\u00a0gross\u00a0extra</small></div><div class="num tr"><b>${C.gbp(p.totals.net, 0)}</b><div class="muted small">+${C.gbp(p.totals.extra, 0)} overtime</div></div></div>
    ${p.totals.actuals ? `<div class="note">${p.totals.actuals} pay day${p.totals.actuals === 1 ? '' : 's'} came off a payslip rather than the projection${
      p.totals.diff ? `, and ${C.gbp(Math.abs(p.totals.diff))} ${p.totals.diff > 0 ? 'more' : 'less'} than projected across the year so far` : ', matching it exactly'}.</div>` : ''}
  </div>`;
}
function hpaCard(p) {
  return `<div class="card"><h2>EU Holiday Pay</h2><div class="muted small mb4">Paid on the first pay day in March, on the year before's overtime and Sunday pay.</div>
    ${p.hpa.filter(y => y.received != null || y.qualifying > 0 || y.year === C.today().slice(0, 4)).map(y => `<div class="row"><div class="l"><b>${esc(y.year)}</b><small>${y.received != null ? 'received ' + (y.payday ? esc(C.fmtD(y.payday)) : 'March ' + (+y.year + 1)) : (y.qualifying != null ? C.gbp(y.qualifying) + ' qualifying · ' + y.logged + ' of ' + y.periods + ' periods with hours · due ' + (y.payday ? esc(C.fmtD(y.payday)) : 'March ' + (+y.year + 1)) : '')}</small></div>
      <div class="num tr"><b>${C.gbp(y.gross)}</b>${y.gross ? `<div class="muted small">≈ ${C.gbp(y.net, 0)} after tax</div>` : ''}</div></div>`).join('') || '<div class="empty">Log some hours and the estimate appears here.</div>'}
    ${howTo('hpa', `Southeastern's Holiday Pay Adjustment: 4/52 of a calendar year's overtime and Sunday pay, paid on the first pay day in March of the next year, and taxed and NI'd like normal pay.
      What counts: overtime, rest day working, Sunday working/premiums, night and higher-grade payments. Basic pay and London Allowance don't. The estimate only covers periods with hours logged here.`)}</div>`;
}
function stepper(label, payday, kind, val) {
  return `<div class="field"><label>${esc(label)}</label><div class="step">
    <button data-act="hstep" data-payday="${payday}" data-kind="${kind}" data-d="-1" aria-label="One fewer ${esc(label)}">−</button>
    <input type="number" inputmode="decimal" step="0.5" min="0" value="${val || ''}" placeholder="0" data-hours="${kind}" data-payday="${payday}" aria-label="${esc(label)}">
    <button data-act="hstep" data-payday="${payday}" data-kind="${kind}" data-d="1" aria-label="One more ${esc(label)}">+</button></div></div>`;
}
function paySettings(p) {
  const P = S.pay, pa = p.paCheck;
  // the London weighting in Your pay and a London line still running under Every period would count it twice
  const twice = C.num(P.london) > 0 && P.fixed.filter(f => isLondonLine(f) && (!f.to || f.to >= C.today()));
  return `<div class="card"><h2>Payslip settings</h2>
    ${pa && pa.stale ? `<div class="banner bad mb4"><b>Your personal allowance is too high for this year's pay.</b>
      Over ${C.gbp(100000, 0)} HMRC takes away £1 of allowance for every £2 above it and sends a smaller tax code.
      On ${C.gbp(pa.taxable, 0)} taxable it should be about ${C.gbp(pa.should, 0)}, not ${C.gbp(pa.allowance, 0)} —
      change it under <b>Tax years</b> to match your code, or the tax here comes out too low.</div>` : ''}${twice && twice.length ? `<div class="banner bad mb4"><b>London weighting is counted twice.</b>
      It is under Your pay and still has a line under Every period (${esc(twice.map(f => f.name).join(', '))}) — take that line out.</div>` : ''}<div class="muted small">${C.gbp(p.hourly)} an hour · basic ${C.gbp(p.basic)} a period${p.london ? ' · London weighting ' + C.gbp(p.london) : ''}</div>
    ${howTo('payset', `From your payslip. The hourly rate is the salary ÷ weeks ÷ hours. When your pay changes, add a line under Pay rises rather than editing the salary — that keeps past pay days as they were.`)}
    ${detailsBlock('yourpay', 'Your pay', `<div class="grid2">
      ${field('Annual basic salary', inp('pay.salary', P.salary))}${field('London weighting (£ a period)', inp('pay.london', P.london, 'number', 'min="0" placeholder="0"'))}
      ${field('Contracted hours / week', inp('pay.hoursWeek', P.hoursWeek))}${field('Weeks per year (payroll)', inp('pay.weeksYear', P.weeksYear))}
      ${P.sundayAtT ? field('Sunday hours', '<input type="text" value="paid at plain time" disabled>')
        : field('Sunday premium, % of hourly rate', inp('pay.sundayPct', P.sundayPct, 'number', 'min="0" placeholder="blank = a flat £/hr"'))
          + (C.num(P.sundayPct) > 0 ? field('Sunday premium now', `<input type="text" value="${C.gbp(p.sunRate)} an hour" disabled>`)
            : field('Sunday premium £/hr', inp('pay.sundayRate', P.sundayRate)))}${field('Next pay day', inp('pay.nextPayDay', p.nextPayDay, 'date', 'required'))}
      ${field('Period ends (days before pay)', inp('pay.periodEndDays', P.periodEndDays))}${field('Payslip lands (days early)', inp('pay.payslipLead', P.payslipLead, 'number', 'min="0" max="28" step="1"'))}
      ${field('Tax code (note only)', inp('pay.taxCode', P.taxCode, 'text'))}
      ${(() => { const y = String(+C.today().slice(0, 4) - 1); return field('EU Holiday Pay received for ' + y + ' (£)', inp('pay.hpaHistory.' + y, P.hpaHistory[y])); })()}
    </div>
    <div class="note">London weighting is paid by the period on top of the salary. It is taxed like pay, but it is not part of the hourly rate, so overtime and EU Holiday Pay leave it out.
      ${P.sundayAtT ? 'Sunday hours are paid at the hourly rate, so a pay rise moves them too and back-pays them.'
        : 'The Sunday premium is a share of the hourly rate, so a pay rise moves it too and back-pays it; clear the % to use a flat figure an hour instead.'}</div>`)}
    ${detailsBlock('rises', 'Pay rises & backpay', risesList(p))}
    ${detailsBlock('fixed', 'Every period (allowances, sacrifice, deductions)', fixedList(p))}
    ${detailsBlock('tax', 'Tax years (HMRC rates)', taxYearList(p))}
  </div>`;
}
function taxYearList(p) {
  const Y = S.pay.taxYears;
  const rows = Y.map((x, i) => {
    const y = +String(x.from).slice(0, 4);
    const live = p.rows.some(r => r.taxYear === x.from);
    return `<div class="erow"><div class="full"><b>${y}/${String(y + 1).slice(2)}</b> ${live ? '<span class="muted small">— in use</span>' : ''}</div>
      ${field('Starts', inp(`pay.taxYears.${i}.from`, x.from, 'date', 'required'))}${field('Personal allowance (code ×10+9)', inp(`pay.taxYears.${i}.personalAllowance`, x.personalAllowance))}
      ${field('Basic rate', pctInp(`pay.taxYears.${i}.basicRate`, x.basicRate))}${field('Basic band up to', inp(`pay.taxYears.${i}.basicBand`, x.basicBand))}
      ${field('Higher rate', pctInp(`pay.taxYears.${i}.higherRate`, x.higherRate))}${field('Higher band up to', inp(`pay.taxYears.${i}.higherBand`, x.higherBand))}
      ${field('Additional rate', pctInp(`pay.taxYears.${i}.addRate`, x.addRate))}${field('NI threshold (year)', inp(`pay.taxYears.${i}.niPT`, x.niPT))}
      ${field('NI upper limit (year)', inp(`pay.taxYears.${i}.niUEL`, x.niUEL))}${field('NI main rate', pctInp(`pay.taxYears.${i}.niMain`, x.niMain))}
      ${field('NI rate above limit', pctInp(`pay.taxYears.${i}.niUpper`, x.niUpper))}
      ${Y.length > 1 ? `<div class="full"><button class="btn danger sm" data-act="delYear" data-i="${i}">Remove ${y}/${String(y + 1).slice(2)}</button></div>` : ''}</div>`;
  }).join('');
  return `${rows}<div class="btnrow"><button class="btn sm" data-act="addYear">Add next tax year</button></div>
    <div class="note">Each pay day uses the year in force on it, and the tax count starts again every 6 April — so old pay days keep their old rates. Adding a year copies the last one; change the personal allowance to your new tax code (its number × 10 + 9) and any rates the Budget moves. Annual figures are divided by 13 for each period, with NI thresholds rounded as HMRC does.</div>`;
}
function risesList(p) {
  const R = S.pay.rises || [];
  const blank = v => v === null || v === undefined || v === '';
  const londonLines = S.pay.fixed.filter(isLondonLine);
  const rows = R.map((x, i) => {
    const c = p.rises.find(q => q.idx === i) || {};
    const note = !x.from || (!(C.num(x.salary) > 0) && blank(x.london)) ? 'Fill in the date and the new salary, the new London weighting, or both.'
      : !x.arrearsOn ? 'Applies from ' + esc(C.fmtD(x.from)) + ' — no backpay. A period spanning that date is split by day.'
      : c.total ? 'Estimated backpay ' + C.gbp(c.total) + ' on ' + esc(C.fmtD(x.arrearsOn)) + ' — '
        + [c.basic ? 'basic ' + C.gbp(c.basic) : '', c.ot ? 'overtime ' + C.gbp(c.ot) : '', c.sun ? esc(SUN) + ' ' + C.gbp(c.sun) : '', c.londonBack ? 'London weighting ' + C.gbp(c.londonBack) : ''].filter(Boolean).join(' + ')
        + ' across ' + c.periods + ' pay ' + (c.periods === 1 ? 'day' : 'days') + '.'
      : 'No pay days to back-pay yet.';
    /* The London weighting usually goes up by the same percentage as the
       salary, so that figure is offered as one tap; a deal that treats it
       differently is just typed in. */
    const london = !C.num(S.pay.london) && blank(x.london)
      ? (londonLines.length ? 'Your London weighting is a line under Every period. Put it in Your pay above, and take that line out, and it rises and is back-paid with this.'
        : 'Blank leaves the London weighting as it is. Add it under Your pay above if you are paid one.')
      : blank(x.london)
        ? `Blank leaves the London weighting at ${C.gbp(c.prevLondon || C.num(S.pay.london))} a period.${c.sameLondon ? ` The same ${C.rate(c.pct)} as the salary makes it ${C.gbp(c.sameLondon)}.` : ''}`
        : (() => { const was = c.prevLondon ?? C.num(S.pay.london);       // a rise still half filled in is not worked out yet
          return `London weighting ${C.gbp(was)} → ${C.gbp(C.num(x.london))} a period${was ? ' (' + (C.num(x.london) >= was ? '+' : '') + C.rate(C.num(x.london) / was - 1) + ')' : ''}.`; })();
    /* Either box will do: a percentage works out the new salary and London
       weighting from the figures before this change, and a salary typed
       straight in shows the percentage it comes to. */
    const before = C.payBefore(S.pay, x.from, i);
    const pct = C.num(x.salary) > 0 && before.salary > 0 ? C.num(x.salary) / before.salary - 1 : null;
    return `<div class="erow">${field('Effective from', inp(`pay.rises.${i}.from`, x.from, 'date'))}
      ${field('Pay rise %', `<input type="number" inputmode="decimal" step="any" id="risepct-${i}" data-rise-pct="${i}" value="${pct === null ? '' : +(pct * 100).toFixed(2)}" placeholder="e.g. 3.6">`)}
      ${field('New annual salary', inp(`pay.rises.${i}.salary`, x.salary))}${field('New London weighting (£ a period)', inp(`pay.rises.${i}.london`, x.london, 'number', 'min="0"'))}
      <div class="full muted small">${london}${blank(x.london) && c.sameLondon ? `<div class="btnrow"><button class="btn ghost sm" data-act="riseLondon" data-i="${i}" data-v="${c.sameLondon}">Use ${C.gbp(c.sameLondon)}</button></div>` : ''}</div>
      ${field('Backpay paid on (blank = no backpay)', inp(`pay.rises.${i}.arrearsOn`, x.arrearsOn, 'date'))}<div></div>
      ${c.sunNow && c.sunWas && c.sunNow !== c.sunWas ? `<div class="full muted small">${esc(SUN)} ${C.gbp(c.sunWas)} → ${C.gbp(c.sunNow)} an hour${p.sunPct ? ', as ' + p.sunPct + '% of the new hourly rate' : ''}.</div>` : ''}
      <div class="field full"><label>Backpay on overtime and Sundays too</label><label class="check"><input type="checkbox" data-set="pay.rises.${i}.otBackpay" ${x.otBackpay ? 'checked' : ''}><span>Include the hours I logged</span></label></div>
      <div class="full muted small">${note}</div><div class="full"><button class="btn danger sm" data-act="delRise" data-i="${i}" aria-label="Remove this pay change">Remove this pay change</button></div></div>`;
  }).join('') || '<div class="muted small">No pay changes recorded. Your salary has been the same throughout.</div>';
  return `${rows}<div class="btnrow"><button class="btn sm" data-act="addRise">Add a pay change</button></div>
    <div class="note">Type the rise as a percentage or as the new salary — either fills in the other. A percentage takes the London weighting up by the same amount too; change that box afterwards if your deal treats it differently.</div>
    <div class="note">Pay days before the change keep the old figures. If the rise was agreed late, put the date it was backdated to in the first box (the first day of the new rate, not a pay day) and the pay day the arrears land under Backpay paid on — the shortfall on every period in between, London weighting included, is worked out for you and added to that pay day. Tick the box to include the overtime and Sunday hours you logged, each at the difference in its rate, which is how the arrears lines on a payslip are made up.
      Payroll pays arrears by whole pay periods: if a rise dated the 1st is back-paid from the period that starts on the 5th, put the 5th. A pension set once a year does not take a share of backpay, and none is taken here.</div>`;
}
function fixedList(p) {
  const F = S.pay.fixed;
  const span = f => (f.from ? 'from ' + esc(C.fmtD(f.from)) : '') + (f.to ? (f.from ? ' ' : '') + 'until ' + esc(C.fmtD(f.to)) : '');
  const rows = ui.editFixed ? F.map((f, i) => `<div class="erow"><div class="full">${field('Item', inp(`pay.fixed.${i}.name`, f.name, 'text'))}</div>
      ${field('£ per period', inp(`pay.fixed.${i}.amount`, f.amount))}${field('Treatment', sel(`pay.fixed.${i}.treatment`, f.treatment, ['Allowance', 'Sacrifice', 'After-tax']))}
      ${field('Started (blank = always)', inp(`pay.fixed.${i}.from`, f.from, 'date'))}${field('Ended (blank = ongoing)', inp(`pay.fixed.${i}.to`, f.to, 'date'))}
      <div class="full"><button class="btn danger sm" data-act="delFixed" data-i="${i}" aria-label="Remove ${esc(f.name || 'this item')}">Remove this item</button></div></div>`).join('') || '<div class="empty">Nothing here yet.</div>'
    : F.map(f => `<div class="row"><div class="l"><b>${esc(f.name)}</b><small>${esc(f.treatment)}${span(f) ? ' · ' + span(f) : ''}</small></div><div class="num">${C.gbp(f.amount)}</div></div>`).join('') || '<div class="empty">Nothing here yet.</div>';
  return `${rows}<div class="btnrow"><button class="btn ghost sm" data-act="toggle" data-key="editFixed">${ui.editFixed ? 'Done' : 'Edit items'}</button>${ui.editFixed ? '<button class="btn sm" data-act="addFixed">Add item</button>' : ''}</div>
    <div class="note">Allowance = taxed with pay · Sacrifice = off before tax and NI · After-tax = off net pay. On the next pay day: allowances ${C.gbp(p.allow)}, sacrifice ${C.gbp(p.sacr)}, after-tax ${C.gbp(p.after)}.</div>
    <div class="note">Leave both dates blank for something that has always been there. Add dates for anything that starts or stops — a tech scheme, a holiday purchase — and only the pay days it covers change. A date falling mid-period is split by day, ${SEED.title ? 'the way payroll does it' : 'which is exactly what payroll did to the pension in May'}, so to change an amount, end the old line the day before and start a new one.</div>`;
}

/* What the buttons on the Pay screen do, by their data-act. */
const PAY_ACTIONS = {
  pick(d) { ui.payday = d.payday; ui.openYears[d.payday.slice(0, 4)] = true; render(false); },
  yeartoggle(d) { ui.openYears[d.y] = !ui.openYears[d.y]; render(); },
  hstep(d) { const h = S.pay.hours[d.payday] = S.pay.hours[d.payday] || {}; h[d.kind] = Math.max(0, C.r2(C.num(h[d.kind]) + (+d.d))); if (!h.ot && !h.sun) delete S.pay.hours[d.payday]; commit('the hours'); },
  addYear() { const Y = S.pay.taxYears, last = Y[Y.length - 1];
    Y.push(Object.assign({}, last, { from: (+String(last.from).slice(0, 4) + 1) + '-04-06' })); commit('adding a tax year');
  },
  delYear(d) { if (S.pay.taxYears.length > 1) { S.pay.taxYears.splice(+d.i, 1); removed('a tax year'); } },
  addRise() { S.pay.rises.push({ from: '', salary: null, london: null, arrearsOn: '', otBackpay: true }); commit('adding a pay change'); },
  riseLondon(d) { const r = S.pay.rises[+d.i]; if (!r || !isFinite(+d.v)) return; r.london = +d.v; commit('the London weighting rise'); },
  delRise(d) { S.pay.rises.splice(+d.i, 1); removed('a pay change'); },
  addFixed() { S.pay.fixed.push({ name: '', amount: null, treatment: 'After-tax', from: '', to: '' }); ui.editFixed = true; commit('adding an item'); },
  delFixed(d) { const f = S.pay.fixed[+d.i]; S.pay.fixed.splice(+d.i, 1); removed(f && f.name || 'an item'); },
};
