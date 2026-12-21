
/* ---------- boot ---------- */
(async function boot() {
  try { const t = localStorage.getItem(THEME_KEY); if (t === 'light' || t === 'dark' || t === 'auto') theme = t; } catch (e) { }
  applyTheme();
  buildTabs();
  storageOK = probeStorage();
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { }     // readable even when it is too full to write
  const blob = encBlob(raw);
  if (blob) {
    if (!CRYPTO_OK) {                                  // encrypted, but this browser cannot decrypt
      document.body.classList.add('locked');
      $('#lock').hidden = false;
      $('#lockHint').textContent = 'This browser cannot decrypt the saved data. Open the app over https, or restore a backup.';
      $('#pinIn').hidden = true; $('#lockGo').hidden = true;
      return;
    }
    await unlockScreen(blob);                          // resolves once the PIN opens it
  } else {
    S = load();
  }
  try { normalize(); }
  catch (err) {
    /* What was stored will not take shape. Keep it — aside if it was in the
       clear, untouched if it was sealed — and start from the defaults. */
    console.error(err);
    if (!cryptoKey) { try { localStorage.setItem(KEY + ':unreadable', JSON.stringify(S)); } catch (e) { saveFrozen = true; } }
    else saveFrozen = true;
    unreadable = true; S = clone(SEED); normalize();
  }
  save();
  historyMark();                                       // undo starts from here
  if (PAY_ONLY) { tab = 'pay'; $('#tabs').closest('nav').style.display = 'none'; document.body.classList.add('notabs'); }
  lastDay = C.today();
  render(false);
  feedWake(true);                                      // the bank and the card, if they are linked
  askPersist().then(v => { if (v !== null && tab === 'settings') render(); });
  bioAvailable().then(v => { if (v && tab === 'settings') render(); });   // whether Face ID can be offered
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => { });
})();
