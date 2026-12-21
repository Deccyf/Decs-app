
  /* ---------- pay ---------- */
  const TAXKEYS = ['personalAllowance', 'basicRate', 'basicBand', 'higherRate', 'higherBand', 'addRate', 'niPT', 'niUEL', 'niMain', 'niUpper'];
  /* 313 working days a year in six-day weeks: the 52.1667 that payroll divides
     a salary by. The places 52.1667 leaves off are enough to round a weekly
     rate the wrong way — £52,000 is £996.81 a week, and 52.1667 makes it
     £996.80 — so a figure that close is taken as the fraction itself. */
  const WEEKS_YEAR = 313 / 6;
  const weeksOf = p => { const w = num(p && p.weeksYear); return !w || Math.abs(w - WEEKS_YEAR) < 1e-4 ? WEEKS_YEAR : w; };
  // the hourly rate on the salary as first typed, before any rise: what a flat Sunday premium is measured against
  const baseHourly = p => num(p && p.salary) > 0 ? r2(num(p.salary) / weeksOf(p) / (num(p.hoursWeek) || 35)) : 0;
  // the allowance is the tax code's number × 10 + 9, which is what HMRC's own tables use: 1257L is 12,579
  const TAXDEF = { personalAllowance: 12579, basicRate: 0.2, basicBand: 37700, higherRate: 0.4, higherBand: 125140,
    addRate: 0.45, niPT: 12570, niUEL: 50270, niMain: 0.08, niUpper: 0.02 };
  // the 6 April a day's tax year started on
  const aprilStart = day => { const y = +day.slice(0, 4); return day >= `${y}-04-06` ? `${y}-04-06` : `${y - 1}-04-06`; };
  /* ---------- tax and National Insurance, the way HMRC works them ---------- */
  /* HMRC's free pay is not the year's allowance shared out. It is the tax
     code's weekly figure, rounded up to the penny, times the tax week — and a
     code over 500 is so many 500s at £96.16 a week plus what is left over.
     For 1257L that is £241.92 a week where a straight share is £241.90, and
     8p a period is enough to move the taxable pound and 40p of tax with it,
     on some pay days and not others. The allowance held here is the code
     × 10 + 9, so the code is read back out of it. */
  const freeWeekly = pa => {
    const code = Math.floor(num(pa) / 10);
    if (!(code > 0)) return 0;
    const fives = Math.floor((code - 1) / 500), rest = code - fives * 500;
    return r2(fives * 96.16 + Math.ceil((rest * 10 + 9) / 52 * 100 - 1e-9) / 100);
  };
  // HMRC method: free pay as above, bands proportioned to the tax week, taxable pay floored to whole pounds
  const taxOn = (cum, wk, e) => {
    const free = r2(freeWeekly(e.personalAllowance) * wk);
    const a = Math.floor(cum - free);
    if (a <= 0) return 0;
    const b1 = num(e.basicBand) * wk / 52, b2 = num(e.higherBand) * wk / 52;
    return r2(num(e.basicRate) * Math.min(a, b1) + num(e.higherRate) * Math.min(Math.max(a - b1, 0), b2 - b1) + num(e.addRate) * Math.max(a - b2, 0));
  };
  /* The NI thresholds for four weeks are the year's, times 4/52, rounded up
     to the pound: £967 and £3,867, which is what the payslip prints as the
     NI-able pay up to the upper limit. Rounding the weekly figure up first
     and then taking four of them gives £968 and £3,868, and 2p too little NI
     on every pay day above the upper limit. */
  const niOn = (x, e) => {
    const PT = Math.ceil(num(e.niPT) * 4 / 52 - 1e-9), UEL = Math.ceil(num(e.niUEL) * 4 / 52 - 1e-9);
    return num(e.niMain) * Math.min(Math.max(x - PT, 0), UEL - PT) + num(e.niUpper) * Math.max(x - UEL, 0);
  };
  /* What is actually taken is a whole number of pence. HMRC's rule for NI
     looks only at the third decimal place: 5 or less goes down, 6 or more
     goes up, so £67.5558 is £67.55 and £67.5568 is £67.56 — not quite the
     nearest penny. Left as a fraction, the year's total drifted a penny or
     two from the pay days it was the sum of. */
  const niPence = x => { const t = Math.floor(x * 1e4 + 1e-6); return (Math.floor(t / 100) + (Math.floor(t / 10) % 10 >= 6 ? 1 : 0)) / 100; };

  function payCalc(p, tod) {
    tod = tod || today();
    /* ---- 1. the rules: salary and rises, the lines every period, the tax years ---- */
    const t = p.tax || {};
    const blank = v => v === null || v === undefined || v === '';
    /* A cleared box must not take the whole tab down with it: no hours made the
       hourly rate Infinity and every figure NaN, and no pay day threw. Each falls
       back to what a fresh install starts with. */
    const weeks = weeksOf(p), hoursWk = num(p.hoursWeek) || 35;
    const ped = blank(p.periodEndDays) ? 6 : num(p.periodEndDays);
    /* A pay rise can move the salary, the London weighting, or both — a rise
       that leaves one of them blank leaves it where it was. idx is the rise's
       place in the list as typed, which is what the settings edit. */
    const setSalary = r => num(r.salary) > 0, setLondon = r => !blank(r.london) && num(r.london) >= 0;
    const rises = (p.rises || []).map((x, idx) => x && isDate(x.from) && (setSalary(x) || setLondon(x)) ? Object.assign({}, x, { idx }) : null)
      .filter(Boolean).sort((a, b) => a.from.localeCompare(b.from));
    /* What is in payment across a pay period — the salary, or the London
       weighting. A rise with a backpay date only enters normal pay from that pay
       day — the shortfall before it is paid as backpay — unless it is in
       `forced`, which is how that shortfall is measured. Worked from the dates
       the figure changes on rather than day by day. */
    const avgOf = (key, base, sets) => (start, payday, forced) => {
      const end = addDays(start, 28);
      let s = base, d = start, total = 0;
      rises.forEach(r => {
        if (!sets(r)) return;
        if (r.arrearsOn && payday < r.arrearsOn && !(forced && forced.has(r))) return;
        if (r.from >= end) return;
        if (r.from > d) { total += s * daysBetween(d, r.from); d = r.from; }
        s = num(r[key]);
      });
      return (total + s * daysBetween(d, end)) / 28;
    };
    const avgSalary = avgOf('salary', num(p.salary), setSalary);
    /* London weighting is paid by the period, on top of the salary: taxed and
       NI'd like it, but not part of the hourly rate, so not of overtime or
       holiday pay either. */
    const avgLondon = avgOf('london', num(p.london), setLondon);
    /* Payroll holds a weekly rate, to the penny, and pays four of them. £52,000
       a year is £996.81 a week and so £3,987.24 a period; the year divided
       straight down to four weeks is £3,987.22, which is not what a payslip
       says. */
    const basicOf = sal => r2(r2(sal / weeks) * 4);
    const hourlyOf = sal => r2(sal / weeks / hoursWk);
    /* The Sunday premium can be a share of the hourly rate — 12% on
       Southeastern — and then it moves with a pay rise, to the penny the
       payslip shows (putting the old premium up by the rise's percentage can
       land a penny out), and is back-paid with one. A flat figure an hour
       stays flat. */
    const sunPct = num(p.sundayPct);
    const sunRateOf = hourly => p.sundayAtT ? hourly : sunPct > 0 ? r2(hourly * sunPct / 100) : num(p.sundayRate);
    /* Fixed items can have a start and an end; a period is charged for the days
       the item was in force. Each line is its own penny amount, as it is on a
       payslip: a pension that goes from £100.01 to £110.02 nine days into a
       period is £32.15 and £74.66, so £106.81 — not the £106.80 that adding
       the fractions up first and rounding once comes to. */
    const itemsOn = start => {
      const out = { allow: 0, sacr: 0, after: 0 }, last = addDays(start, 27);
      (p.fixed || []).forEach(it => {
        const amt = it ? num(it.amount) : 0;
        if (!amt) return;                    // named or not, an amount is an amount
        const a = it.from && it.from > start ? it.from : start, b = it.to && it.to < last ? it.to : last;
        const days = a <= b ? daysBetween(a, b) + 1 : 0;
        if (!days) return;
        const v = r2(amt * days / 28);
        if (it.treatment === 'Allowance') out.allow += v;
        else if (it.treatment === 'Sacrifice') out.sacr += v;
        else out.after += v;
      });
      return { allow: r2(out.allow), sacr: r2(out.sacr), after: r2(out.after) };
    };
    // one rate set per tax year; the entry in force on a pay day is the latest one starting on or before it
    /* A blank rate must never read as zero — num() would turn a cleared basic
       rate into 0% tax and overstate net pay by hundreds. Fall back to the last
       year that had a figure, then to HMRC's published defaults. */
    const listed = (p.taxYears || []).filter(y => y && typeof y === 'object');
    const years = (listed.length ? listed : [Object.assign({ from: t.taxYearStart, personalAllowance: p.personalAllowance }, t)])
      .slice().sort((a, b) => String(a.from).localeCompare(String(b.from)))
      .map((y, i, arr) => {
        const out = Object.assign({}, y);
        TAXKEYS.forEach(k => {
          if (!blank(out[k])) return;
          for (let j = i - 1; j >= 0; j--) if (!blank(arr[j][k])) { out[k] = arr[j][k]; return; }
          out[k] = TAXDEF[k];
        });
        return out;
      });
    const ratesOn = day => { let e = years[0]; years.forEach(x => { if (day >= x.from) e = x; }); return e; };
    const nowRates = ratesOn(tod);
    const paye = x => taxOn(x, 4, nowRates);
    const ni = x => niOn(x, nowRates);
    /* ---- 2. the pay days, and what each one pays before tax ---- */
    /* The stored pay day is an anchor — roll it on in 28-day steps so the
       schedule never goes stale. Pay day itself counts as gone: BACS credits
       land in the small hours, so by the time anyone opens this the money is in
       and the pay day worth showing is the one four weeks out. */
    const anchor = isDate(p.nextPayDay) ? p.nextPayDay : tod;
    const next = addDays(anchor, 28 * (Math.floor(daysBetween(anchor, tod) / 28) + 1));
    const onOrAfter = d => addDays(next, 28 * Math.ceil(daysBetween(next, d) / 28));
    /* What is shown: this year plus the next four, and last year only while its
       EU holiday pay is still an estimate — once what was paid is recorded, that
       year drops off. But never less than the whole of the current tax year,
       whose totals are on screen: recording last year's figure in March used to
       cut the year down to its last three pay days. */
    const prevYear = +tod.slice(0, 4) - 1;
    const prevDone = !blank((p.hpaHistory || {})[String(prevYear)]);
    const Y0 = prevDone ? prevYear + 1 : prevYear, YEND = +tod.slice(0, 4) + 4;
    const hpaFrom = onOrAfter(addDays(`${Y0}-01-01`, ped));
    const taxFrom = onOrAfter(aprilStart(tod));
    const shownFrom = hpaFrom < taxFrom ? hpaFrom : taxFrom;
    /* Cumulative tax needs the tax year from its first pay day, so a schedule
       starting in January works out April to December too, then leaves those
       pay days out of what it returns. */
    const calcFrom = onOrAfter(aprilStart(shownFrom));
    const rows = [];
    for (let i = 0; i < 120; i++) {
      const payday = addDays(calcFrom, 28 * i);
      const end = addDays(payday, -ped), start = addDays(end, -27);
      if (+end.slice(0, 4) > YEND) break;
      const h = (p.hours && p.hours[payday]) || {};
      const ot = num(h.ot), sun = num(h.sun);
      const sal = avgSalary(start, payday), rowBasic = basicOf(sal), rowHourly = hourlyOf(sal);
      const fix = itemsOn(start), london = r2(avgLondon(start, payday));
      const sunRate = sunRateOf(rowHourly);
      const otPay = r2(ot * rowHourly), sunPay = r2(sun * sunRate);
      rows.push({ payday, start, end, ot, sun, otPay, sunPay, sunRate, basic: rowBasic, hourly: rowHourly, salary: sal, london,
        allow: fix.allow, sacr: fix.sacr, after: fix.after,
        refYear: end.slice(0, 4), taxYear: aprilStart(payday), rates: ratesOn(payday), hpaPay: 0, backpay: 0, backpayOt: 0,
        past: payday <= tod, next: payday === next, warm: payday < shownFrom });
    }
    /* ---- 3. backpay ---- */
    // backpay: for a rise with a backpay date, the shortfall on every period between the effective date and that pay day
    const riseCalc = rises.map((r, k) => {
      /* What each figure was just before this rise, so the settings can offer
         the London weighting at the same percentage as the salary. */
      const prior = rises.slice(0, k).reverse();
      const prevSalary = num((prior.find(setSalary) || { salary: p.salary }).salary);
      const prevLondon = num((prior.find(setLondon) || { london: p.london }).london);
      const pct = setSalary(r) && prevSalary > 0 ? num(r.salary) / prevSalary - 1 : null;
      const out = { idx: r.idx, from: r.from, salary: setSalary(r) ? num(r.salary) : null, london: setLondon(r) ? num(r.london) : null,
        prevSalary, prevLondon, pct, sameLondon: pct !== null && prevLondon > 0 ? r2(prevLondon * (1 + pct)) : null,
        arrearsOn: r.arrearsOn || null, otBackpay: !!r.otBackpay, basic: 0, ot: 0, sun: 0, londonBack: 0, total: 0, periods: 0,
        // what an hour of Sunday is worth before and after, where the premium follows the hourly rate
        sunWas: sunRateOf(hourlyOf(prevSalary)), sunNow: sunRateOf(hourlyOf(setSalary(r) ? num(r.salary) : prevSalary)) };
      if (!r.arrearsOn) return out;
      /* Each rise is measured against the ones before it rather than against the
         old salary, or two rises backdated over the same months would both be
         paid from the bottom and the overlap counted twice. */
      const before = new Set(rises.slice(0, k)), upTo = new Set(rises.slice(0, k + 1));
      rows.forEach(row => {
        if (row.payday >= r.arrearsOn || row.end < r.from) return;
        const paid = avgSalary(row.start, row.payday, before), due = avgSalary(row.start, row.payday, upTo);
        const lPaid = avgLondon(row.start, row.payday, before), lDue = avgLondon(row.start, row.payday, upTo);
        if (due <= paid && lDue <= lPaid) return;
        out.periods++;
        if (due > paid) {
          out.basic += basicOf(due) - basicOf(paid);
          // the hours logged, at the difference in the rate: overtime, and the Sunday premium where that moved too
          if (r.otBackpay) {
            out.ot += row.ot * (hourlyOf(due) - hourlyOf(paid));
            out.sun += row.sun * (sunRateOf(hourlyOf(due)) - sunRateOf(hourlyOf(paid)));
          }
        }
        if (lDue > lPaid) out.londonBack += lDue - lPaid;
      });
      out.basic = r2(out.basic); out.ot = r2(out.ot); out.sun = r2(out.sun); out.londonBack = r2(out.londonBack);
      out.total = r2(out.basic + out.ot + out.sun + out.londonBack);
      const target = rows.find(x => x.payday === r.arrearsOn) || rows.find(x => x.payday >= r.arrearsOn);
      // overtime and Sunday backpay are both pay for hours worked, so both count towards holiday pay
      if (target && out.total) { target.backpay = r2(target.backpay + out.total); target.backpayOt = r2(target.backpayOt + out.ot + out.sun); }
      return out;
    });

    /* ---- 4. EU holiday pay ---- */
    // EU holiday pay (Southeastern HPA): 4/52 of the calendar year's qualifying pay, paid on the first pay day in March of the next year
    const curRow = rows.find(r => r.payday === next) || rows.find(r => !r.past) || rows[0]
      || { allow: 0, sacr: 0, after: 0, london: num(p.london), basic: basicOf(num(p.salary)), hourly: hourlyOf(num(p.salary)) };
    // the rate being paid now, rises included, rather than the salary first typed
    const basic = curRow.basic, hourly = curRow.hourly, london = curRow.london;
    const allow = curRow.allow, sacr = curRow.sacr, after = curRow.after;
    const basicOnlyTaxable = basic + london + allow - sacr;
    const marginalNet = x => x - (paye(basicOnlyTaxable + x) - paye(basicOnlyTaxable)) - (ni(basicOnlyTaxable + x) - ni(basicOnlyTaxable));
    const hist = p.hpaHistory || {};
    const hpaYears = {};
    rows.forEach(r => { if (r.payday < hpaFrom) return; const y = hpaYears[r.refYear] = hpaYears[r.refYear] || { year: r.refYear, qualifying: 0, periods: 0, logged: 0 }; y.qualifying += r.otPay + r.sunPay + r.backpayOt; y.periods++; if (r.ot || r.sun) y.logged++; });
    const allYears = new Set([...Object.keys(hpaYears), ...Object.keys(hist)]);
    const hpa = [...allYears].sort().map(y => {
      const est = hpaYears[y] ? r2(hpaYears[y].qualifying * 4 / 52) : null;
      const received = hist[y] != null && hist[y] !== '' ? num(hist[y]) : null;
      // March of the year after, and only March: an old year's figure kept for the
      // record must not be paid again on whatever pay day happens to come next
      const payRow = rows.find(r => r.payday.slice(0, 7) === `${+y + 1}-03`);
      const gross = received != null ? received : est;
      if (payRow && gross) payRow.hpaPay = gross;
      return { year: y, qualifying: hpaYears[y] ? hpaYears[y].qualifying : null, periods: hpaYears[y] ? hpaYears[y].periods : 0, logged: hpaYears[y] ? hpaYears[y].logged : 0,
        est, received, gross, net: gross ? marginalNet(gross) : 0, payday: payRow ? payRow.payday : null };
    });
    /* ---- 5. tax and NI on each pay day, and what lands ---- */
    let n = 0, cum = 0, paid = 0, curYear = null, ytdOn = null;
    rows.forEach(r => {
      if (r.taxYear !== curYear) { curYear = r.taxYear; n = 0; cum = 0; paid = 0; ytdOn = null; }   // new tax year, start again
      const e = r.rates;
      const extraGross = r.otPay + r.sunPay;
      const taxable = r2(r.basic + r.london + r.allow + r.otPay + r.sunPay + r.hpaPay + r.backpay - r.sacr);
      let tax, marginal;
      n++;
      /* A week 1 / month 1 code has every period stand alone. So does a 14th pay
         day in one tax year — HMRC's "week 56" — which is taxed on its own four
         weeks and leaves the year's running totals where they were, rather than
         being taxed with no allowance at all. */
      if (p.nonCumulative || n > 13) {
        tax = taxOn(taxable, 4, e);
        marginal = tax - taxOn(taxable - extraGross, 4, e);
      } else {                                          // cumulative: tax due on the year to date, less tax already paid
        r.ytdFrom = ytdOn;                              // the payslip this pay day's tax was carried on from, if any
        cum = r2(cum + taxable);
        const wk = 4 * n, due = taxOn(cum, wk, e);
        tax = r2(due - paid);
        marginal = due - taxOn(r2(cum - extraGross), wk, e);
        paid = due;
        /* The payslip prints the year so far — taxable pay and tax paid. Typed
           in, those are where the next pay day starts from, instead of this
           app's own running total: payroll pays an hour late, or takes one
           back, and the total here is then a few pounds out, which is 40p of
           tax whenever it crosses a whole pound. This pay day's own figures
           stay as worked. */
        const y = (p.ytd || {})[r.payday];
        if (y && !blank(y.taxable) && !blank(y.paye) && num(y.taxable) > 0) { cum = r2(num(y.taxable)); paid = r2(num(y.paye)); ytdOn = r.payday; }
      }
      const niRaw = niOn(taxable, e), nic = niPence(niRaw);
      Object.assign(r, { extraGross, taxable, paye: tax, ni: nic,
        net: r2(taxable - tax - nic - r.after),
        // what the extra hours are worth is a rate, so it is worked from the unrounded figures
        extra: extraGross ? extraGross - marginal - (niRaw - niOn(taxable - extraGross, e)) : 0 });
      r.keep = extraGross ? r.extra / extraGross : null;
      /* A payslip beats a projection. The breakdown above stays exactly as it
         was worked out, because that is what explains the figure, but once the
         real net is typed in it is the one everything downstream spends. The
         payslip lands a few days early, so this works for a pay day that has
         not happened yet as readily as one that has. */
      const typed = (p.actual || {})[r.payday];
      r.projected = r.net;                             // to the penny, like the payslip it is compared with
      r.actual = typed === null || typed === undefined || typed === '' ? null : r2(num(typed));
      if (r.actual !== null) r.net = r.actual;
      r.diff = r.actual === null ? null : r2(r.actual - r.projected);
    });
    /* ---- 6. the payslip prompt, the year's totals, and what the screens need ---- */
    /* The payslip turns up a few days before the money does, so there is a
       window where the real figure is known and the projection is the worse of
       the two. One pay day is asked about at a time: the one coming, once it is
       inside that window, or the one just gone if it went by without a figure. */
    // nought is a setting, not a blank: it means only ask once pay day has been
    const leadSet = p.payslipLead;
    const lead = leadSet === null || leadSet === undefined || leadSet === ''
      ? 4 : Math.max(0, Math.round(num(leadSet)));
    const shown = rows.filter(r => !r.warm);
    // nothing to ask about until there is a salary to have a payslip for
    const wants = num(p.salary) ? shown.filter(r => r.actual === null) : [];
    const needsPayslip = wants.find(r => !r.past && daysBetween(tod, r.payday) <= lead)
      // a few days the other side too, for a pay day that went by without one,
      // then it stops: a reminder that never goes away is just wallpaper
      || wants.slice().reverse().find(r => r.past && daysBetween(r.payday, tod) <= 3)
      || null;
    const thisTaxYear = aprilStart(tod);
    const yr = rows.filter(r => r.taxYear === thisTaxYear);
    const tot = k => yr.reduce((a, r) => a + num(r[k]), 0);
    const totals = { ot: r2(tot('ot')), sun: r2(tot('sun')), otPay: tot('otPay'), sunPay: tot('sunPay'), hpaPay: tot('hpaPay'), backpay: tot('backpay'), taxable: tot('taxable'), paye: tot('paye'), ni: tot('ni'), net: tot('net'), extra: tot('extra'), extraGross: tot('extraGross') };
    totals.keep = totals.extraGross ? totals.extra / totals.extraGross : null;
    // how the projection has been doing against the payslips that replaced it
    totals.projected = tot('projected');
    totals.actuals = yr.filter(r => r.actual !== null).length;
    // taken off the totals rather than summing the rounded per-row differences
    totals.diff = r2(tot('net') - tot('projected'));
    /* Above £100,000 HMRC takes £1 of personal allowance away for every £2
       earned over it, and issues a smaller tax code to collect it. Payroll does
       not work the taper out — it just applies whatever code it is given, and
       neither does this app, because the allowance here IS the code. So all it
       can do is say when the code on file has clearly not been updated. */
    const paNow = num(ratesOn(tod).personalAllowance);
    const paShould = Math.max(0, TAXDEF.personalAllowance - Math.max(0, (totals.taxable - 100000) / 2));
    const paCheck = { taxable: totals.taxable, allowance: paNow, should: r2(paShould),
      stale: totals.taxable > 100000 && paNow > paShould };
    let nextIdx = shown.findIndex(r => r.next); if (nextIdx < 0) nextIdx = Math.max(shown.findIndex(r => !r.past), 0);
    /* allRows keeps the pay days worked out only to get the tax right. They are
       not shown, but they happened: a balance typed before the schedule on show
       begins still has their pay carried into it. */
    return { basic, hourly, london, allow, sacr, after, sunRate: sunRateOf(hourly), sunPct: p.sundayAtT ? 0 : sunPct,
      rows: shown, allRows: rows, totals, nextIdx, hpa, rises: riseCalc, years, paCheck,
      payslipLead: lead, needsPayslip, nextPayDay: next, taxYear: `${thisTaxYear.slice(0, 4)}/${addMonths(thisTaxYear, 12).slice(2, 4)}` };
  }

  /* The salary and London weighting a pay change starts from: the latest
     figures set before its date — or after every change, for one with no date
     yet — leaving the change itself out. A rise typed as a percentage is that
     percentage of these. */
  /* The take-home that landed in each month, off a payCalc result: the
     payslip's figure where one was typed, the projection where not. Only pay
     days already gone, and only months the schedule covers from their start:
     a month with a pay day before the schedule begins would come out short,
     so it is left to what is typed. Nothing at all without a salary. */
  function monthPay(pc, tod) {
    tod = tod || today();
    const rows = (pc && pc.allRows) || [];
    if (!rows.length || !(num(pc.basic) > 0)) return {};
    const m0 = mkey(rows[0].payday);
    const from = mkey(addDays(rows[0].payday, -28)) < m0 ? m0 : mkey(addMonths(m0 + '-01', 1));
    const out = {};
    rows.forEach(r => { const k = mkey(r.payday); if (r.payday <= tod && k >= from) out[k] = r2((out[k] || 0) + num(r.net)); });
    return out;
  }

  /* A payslip that comes in more or less than the projection by about one
     after-tax line usually means that line: a scheme that has finished but is
     still on the list, or one still being taken after the date it was meant
     to stop. After-tax lines come off pound for pound, so the difference is
     the line itself, give or take a last odd few pence. Anything else is more
     likely the hours, and this says nothing. */
  function payslipHint(p, r) {
    if (!r || r.diff === null || r.diff === undefined || Math.abs(r.diff) < 1) return null;
    const last = addDays(r.start, 27);
    let best = null;
    (p.fixed || []).forEach(it => {
      if (!it || it.treatment !== 'After-tax' || !(num(it.amount) > 0)) return;
      const a = it.from && it.from > r.start ? it.from : r.start, b = it.to && it.to < last ? it.to : last;
      const charged = a <= b ? r2(num(it.amount) * (daysBetween(a, b) + 1) / 28) : 0;
      // more on the payslip: a line counted here may not have been taken; less: the part left out may have been
      const amount = r.diff > 0 ? charged : r2(num(it.amount) - charged);
      const off = amount ? Math.abs(Math.abs(r.diff) - amount) : Infinity;
      if (off <= 0.25 && (!best || off < best.off)) best = { name: String(it.name || '').trim() || 'an after-tax item', amount, off };
    });
    return best && { name: best.name, amount: best.amount, stopped: r.diff > 0 };
  }

  function payBefore(p, from, skipIdx) {
    const none = v => v === null || v === undefined || v === '';
    let salary = num(p.salary), london = num(p.london);
    (p.rises || []).map((x, idx) => ({ x, idx }))
      .filter(({ x, idx }) => idx !== skipIdx && x && isDate(x.from) && (!isDate(from) || x.from < from))
      .sort((a, b) => a.x.from.localeCompare(b.x.from))
      .forEach(({ x }) => { if (num(x.salary) > 0) salary = num(x.salary); if (!none(x.london)) london = num(x.london); });
    return { salary, london };
  }
