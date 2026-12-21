/* ===== calc: pure functions, no DOM =====
   Everything here takes figures and gives figures back — no page, no storage —
   so it can be tested on its own: test/calc.test.js reads this module straight
   out of the built page. The parts share this one scope and call each other by
   name; build.js puts each one where its //@include line is. */
const C = (() => {
  //@include basics.js
  //@include pay.js
  //@include money.js
  //@include lists.js
  //@include feeds.js

  return { r2, num, isDate, isMonth, addDays, addMonths, daysBetween, today, mkey, dow, fmtD, fmtDM, fmtDow, fmtM, fmtMs, ord, gbp, pct, rate,
    easter, bankHolidays, isBankHol, isWorkingDay, shiftDue, billDates, billEvents, runway, periodFlows,
    payCalc, payBefore, monthPay, payslipHint, moneyCalc, WEEKS_YEAR, weeksOf, baseHourly, debtPayoff, debtNow, priceHistory, savingsCalc, spendLog, collections, gamesStats, MON, DOW,
    feedBalance, feedOwed, feedAccount, feedHeld, feedPaying, feedEnds, FEED_HOLD_DAYS, feedMatchBills, feedPlaces, txnKey, txnName };
})();
