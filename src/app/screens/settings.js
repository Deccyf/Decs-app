/* ===== Settings =====
   Behind the gear: appearance, the PIN lock, backups, and what is on this
   device. The PIN's encryption is in pin.js. */
function settingsView() {
  // no bar along the bottom in a pay-only app, so the way back is the first thing on the page
  let h = PAY_ONLY ? `<div class="backrow"><button class="btn ghost sm" data-act="tab" data-tab="pay">‹ Back to pay</button></div>` : '';
  h += `<div class="card"><h2>Appearance</h2>
      ${segment('theme', theme, [{ v: 'auto', l: 'Auto' }, { v: 'light', l: 'Light' }, { v: 'dark', l: 'Dark' }])}
      <div class="note">Auto follows your phone's own light or dark setting.</div></div>`;
  h += feedsCard();
  h += pinCard();
  h += backupCard('Backup', 'A backup is plain JSON: restore it on any phone, or keep it as insurance against the browser clearing its storage.');
  h += aboutCard();
  return { title: 'Settings', sub: storageOK ? 'saving on this device' : 'not saving on this device', html: h };
}
function pinCard() {
  if (!CRYPTO_OK) return '';
  return `<div class="card"><h2>PIN lock<span class="hint">${pinIsSet() ? 'on' : 'off'}</span></h2>
    <div class="row"><div class="l"><b>${pinIsSet() ? 'Encrypted on this device' : 'Not set'}</b><small>${pinIsSet()
      ? 'The PIN is needed to open the app, and again after five minutes in the background.'
      : 'Anyone who can unlock this phone can read your figures.'}</small></div>
      <div class="btnrow end">${pinIsSet()
        ? '<button class="btn ghost sm" data-act="changePin">Change</button><button class="btn danger sm" data-act="clearPin">Turn off</button>'
        : '<button class="btn sm" data-act="setPin">Set a PIN</button>'}</div></div>
    ${pinIsSet() && bioAvail ? `<div class="row"><div class="l"><b>Unlock with ${esc(bioName())}</b><small>${bioRec() ? 'On: one look or touch opens the app. The PIN still works.' : 'Off: the PIN is typed each time.'}</small></div>
      <div class="btnrow end">${bioRec() ? '<button class="btn ghost sm" data-act="bioOff">Turn off</button>' : '<button class="btn sm" data-act="bioSetup">Turn on</button>'}</div></div>` : ''}
    <div class="note">${pinIsSet()
      ? 'A downloaded or copied backup is <b>not</b> encrypted, so it can be restored on a new phone. Keep it somewhere safe. Changing or turning off the PIN asks for the one you use now, and the figures are covered when the app goes to the background.'
      : 'Encrypts everything stored on this device with a PIN only you know. If you forget it the data cannot be recovered, so a backup is downloaded first.'}</div></div>`;
}
function backupCard(heading, note) {
  const age = S.backupOn ? C.daysBetween(S.backupOn, C.today()) : null;
  return `<div class="card"><h2>${esc(heading)}</h2>
    <div class="muted">${storageOK ? 'Changes save automatically on this device.' : 'Not saving on this device.'} A backup is a small file you can restore on any phone or after a reset.</div>
    <div class="row"><div class="l"><b>Last backup</b><small>${age === null ? "You haven't downloaded one yet." :
      esc(C.fmtD(S.backupOn)) + (age === 0 ? ' — today' : age === 1 ? ' — yesterday' : ` — ${age} days ago`)}</small></div></div>
    <div class="btnrow"><button class="btn" data-act="export">Download backup</button>
      <button class="btn ghost" data-act="import">Restore backup</button>
      <button class="btn danger" data-act="reset">${SEED.generic ? 'Clear all data' : 'Reset to spreadsheet data'}</button></div>
    <input type="file" accept=".json,application/json" id="importFile" hidden>
    <div class="note">${note}</div></div>`;
}
function aboutCard() {
  const m = S.money, P = S.pay;
  const counts = (PAY_ONLY
    ? [[Object.keys(P.hours).length, 'pay day', ' with hours'], [P.fixed.length, 'line', ' every period'], [(P.rises || []).length, 'pay rise'], [Object.keys(P.actual || {}).length, 'payslip']]
    : [[m.bills.length, 'bill'], [m.months.length, 'month'], [(m.savings.goals || []).length, 'saving goal'], [m.debts.length, 'debt'],
      [S.house.length, 'house job'], [S.classic.length + S.mega.length, 'card'], [S.psm.length, 'magazine'], [S.games.length, 'game'], [S.wifi.tests.length, 'Wi-Fi test']])
    .filter(([n]) => n).map(([n, w, more]) => `${n} ${w}${n === 1 ? '' : 's'}${more || ''}`).join(' · ');
  return `<div class="card"><h2>About</h2>
    <div class="row"><div class="l"><b>${esc(document.title)}</b><small>${storageOK ? 'Saving on this device.' : 'Not saving on this device.'}${pinIsSet() ? ' Encrypted.' : ''}</small></div></div>
    <div class="row"><div class="l"><b>On this device</b><small>${counts || 'Nothing yet — restore a backup or start typing.'}</small></div></div>
    <div class="row"><div class="l"><b>Storage</b><small>${storagePersisted === true
      ? 'Marked as permanent, so the browser will not clear it to free up space.'
      : storagePersisted === false
        ? 'The browser may clear this if the phone runs short of space. Keep a backup.'
        : 'Saved on this device.'}</small></div></div>
    <div class="row"><div class="l"><b>Undo</b><small>The arrow in the header takes back the last change — ${PAY_ONLY ? 'a removed line' : 'a removed bill'}, a mistyped figure, even a reset — up to ${UNDO_MAX} steps, until the app is closed. Ctrl+Z on a keyboard.</small></div></div>
    <div class="note">${SEED.title ? '' : "Built from Dec's Excel Stuff v2 — same rules, same figures. "}Tax and NI rates are 2026/27 (HMRC, England/Wales/NI); update them ${PAY_ONLY ? 'under' : 'in Pay →'} Payslip settings each April.</div></div>`;
}

/* ---------- backup ---------- */
function exportBackup() {
  S.backupOn = C.today();                              // stamped before it is written, so the file records its own date
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }); const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${BACKUP_NAME}-${C.today()}.json`; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  save(); historyMark(); render();                     // downloading is not an edit, so keep it out of undo
  toast('Backup downloaded');
}
function importBackup(file) {
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const o = JSON.parse(rd.result);
      if (!o || typeof o !== 'object' || !o.pay || !o.money) throw new Error('not a backup');
      // shaped on its way in, and only then put in place: a file that will not take shape changes nothing
      const was = S;
      // this phone's bank links and relay stay: a backup only fills in what it has not got
      try { S = o; S.feeds = feedsKeep(o.feeds, was.feeds); normalize(); } catch (err) { S = was; throw err; }
      commit('restoring the backup'); toast('Backup restored', UNDO);
    } catch (e) { toast("That file isn't a backup from this app"); }
  };
  rd.onerror = () => toast("Couldn't read that file");
  rd.readAsText(file);
}

/* What the buttons in Settings do, by their data-act. */
const SETTINGS_ACTIONS = {
  theme(d) { setTheme(d.v); },
  setPin() { setPin(); },
  changePin() { changePin(); },
  clearPin() { clearPin(); },
  bioSetup() { bioSetup(); },
  bioOff() { bioOff(); },
  async forgotPin() {
    const yes = await dialog({ title: 'There is no way back in',
      body: 'The figures on this device are encrypted with your PIN and cannot be recovered without it. You can clear this device and restore a backup instead — everything in the backup comes back.',
      ok: 'Clear and start again', danger: true });
    if (!yes) return;
    try { localStorage.removeItem(KEY); } catch (e) { }
    bioDrop();
    location.reload();
  },
  import() { $('#importFile').click(); },
  export() { exportBackup(); },
  async reset() {
    const linked = !PAY_ONLY && S.feeds && (S.feeds.bank || S.feeds.amex);
    if (await confirmDlg(SEED.generic ? 'Clear everything on this device?' : 'Reset to the spreadsheet data?',
      (SEED.generic ? 'Restore a backup to get it back.' : 'Your changes on this device will be lost.') + (linked ? ' Your bank feeds stay linked: disconnect them under Bank feeds.' : ''), 'Yes, clear it')) {
      // like the theme and the PIN, the bank links belong to the phone rather than the figures
      const feeds = S.feeds;
      S = clone(SEED); S.feeds = feeds; normalize(); commit('the reset'); toast(SEED.generic ? 'Cleared' : 'Reset to spreadsheet data', UNDO); }
  },
};
