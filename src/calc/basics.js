  /* ---------- numbers, dates and money, written the way the app shows them ---------- */
  const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
  // a figure, or nought for anything that is not one — "Infinity" in a restored file included
  const num = v => (v === null || v === undefined || v === '' || !isFinite(+v)) ? 0 : +v;
  const i2d = s => new Date(s + 'T00:00:00Z');
  const d2i = d => d.toISOString().slice(0, 10);
  const dim = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const addDays = (s, n) => d2i(new Date(i2d(s).getTime() + n * 86400000));
  const addMonths = (s, n) => {
    const d = i2d(s); const m = d.getUTCMonth() + n;
    const y = d.getUTCFullYear() + Math.floor(m / 12); const mm = ((m % 12) + 12) % 12;
    return d2i(new Date(Date.UTC(y, mm, Math.min(d.getUTCDate(), dim(y, mm)))));
  };
  const daysBetween = (a, b) => Math.round((i2d(b) - i2d(a)) / 86400000);
  const today = () => { const d = new Date(); return d2i(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))); };
  const mkey = s => s.slice(0, 7);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dow = s => i2d(s).getUTCDay();
  /* The spaces inside a date are non-breaking, so "12 Mar 2027" wraps as a
     whole rather than leaving "12" at the end of one line and "Mar 2027" on the
     next. A regex \s still matches them. */
  const NB = '\u00a0';
  const fmtD = s => { if (!s) return ''; const d = i2d(s); return `${d.getUTCDate()}${NB}${MON[d.getUTCMonth()]}${NB}${d.getUTCFullYear()}`; };
  const fmtDM = s => { const d = i2d(s); return `${String(d.getUTCDate()).padStart(2, '0')}${NB}${MON[d.getUTCMonth()]}`; };
  const fmtDow = s => `${DOW[dow(s)]}${NB}${fmtDM(s)}`;
  const fmtM = k => `${MON[+k.slice(5, 7) - 1]}${NB}${k.slice(0, 4)}`;
  const fmtMs = k => `${MON[+k.slice(5, 7) - 1]}${NB}${k.slice(2, 4)}`;
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  // made once and kept: toLocaleString with options builds a new formatter for every figure on the page
  const nfs = {};
  const nf = dp => nfs[dp] || (nfs[dp] = new Intl.NumberFormat('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
  const gbp = (v, dp = 2) => {
    if (v === null || v === undefined || v === '' || isNaN(v)) return '–';
    return (v < 0 ? '-£' : '£') + nf(dp).format(Math.abs(v));
  };
  const pct = v => (v === null || v === undefined || isNaN(v)) ? '–' : Math.round(v * 100) + '%';
  /* An interest rate is not a savings percentage: 4.1% rounded to 4% is a
     different mortgage. Trailing zeros still go, so 5% stays 5%. */
  const rate = v => (v === null || v === undefined || isNaN(v)) ? '–' : +(v * 100).toFixed(2) + '%';
  /* A real day: 2026-02-31 would otherwise quietly become 3 March, and
     2026-13-01 throws. And one in a year somebody could mean — a date box will
     hand over the year 0002 or 9999, and the date sums are not sound out
     there: a day after the end of 9999 cannot be written, and years before
     100 come back as nineteen-something. */
  const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= '1900-01-01' && s <= '2199-12-31'
    && !isNaN(i2d(s)) && d2i(i2d(s)) === s;
  const isMonth = s => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s) && s >= '1900-01' && s <= '2199-12';

  /* ---------- working days & UK bank holidays ----------
     Direct debits and standing orders only move on working days. A bill dated a
     Sunday is normally taken the next working day, so the calendar date on the
     bank statement drifts. All of this is computed offline: no network, no list
     to keep up to date. England & Wales dates. */
  const easter = y => {                                   // Meeus/Jones/Butcher
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return d2i(new Date(Date.UTC(y, mo - 1, day)));
  };
  const bhCache = {};
  function bankHolidays(y) {
    if (bhCache[y]) return bhCache[y];
    const out = new Set();
    const nextFree = s => { while (dow(s) === 0 || dow(s) === 6 || out.has(s)) s = addDays(s, 1); return s; };
    const onOrAfter = (s, w) => { while (dow(s) !== w) s = addDays(s, 1); return s; };
    const onOrBefore = (s, w) => { while (dow(s) !== w) s = addDays(s, -1); return s; };
    const es = easter(y);
    out.add(nextFree(`${y}-01-01`));                      // New Year's Day (+ substitute)
    out.add(addDays(es, -2));                             // Good Friday
    out.add(addDays(es, 1));                              // Easter Monday
    out.add(onOrAfter(`${y}-05-01`, 1));                  // Early May
    out.add(onOrBefore(`${y}-05-31`, 1));                 // Spring
    out.add(onOrBefore(`${y}-08-31`, 1));                 // Summer
    out.add(nextFree(`${y}-12-25`));                      // Christmas (+ substitute)
    out.add(nextFree(`${y}-12-26`));                      // Boxing Day (+ substitute)
    bhCache[y] = out;
    return out;
  }
  const isBankHol = s => bankHolidays(+s.slice(0, 4)).has(s);
  const isWorkingDay = (s, bh) => { const w = dow(s); return w !== 0 && w !== 6 && !(bh && isBankHol(s)); };
  const whyNot = (s, bh) => (bh && isBankHol(s)) ? 'bank holiday' : dow(s) === 0 ? 'Sunday' : dow(s) === 6 ? 'Saturday' : '';
  /* shift: 'exact' leaves the date alone, 'next' pushes a weekend/bank-holiday
     date forward to the next working day, 'prev' pulls it back. */
  function shiftDue(s, shift, bh) {
    if (shift !== 'next' && shift !== 'prev') return { date: s, nominal: s, moved: false, why: '' };
    const why = whyNot(s, bh);
    if (!why) return { date: s, nominal: s, moved: false, why: '' };
    const step = shift === 'prev' ? -1 : 1;
    let d = s;
    for (let i = 0; i < 12 && !isWorkingDay(d, bh); i++) d = addDays(d, step);
    return { date: d, nominal: s, moved: d !== s, why };
  }
