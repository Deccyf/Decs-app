
/* ---------- PIN lock ----------
   The data sits in localStorage, so a screen that merely hides the UI would be
   theatre — anything with devtools reads straight through it. The stored blob
   is encrypted instead: PBKDF2-SHA256 stretches the PIN into an AES-GCM key,
   and without the PIN there is nothing readable on the device.

   What this is for: someone picking up an unlocked phone. It is not proof
   against a determined attacker with the device and time — a short numeric PIN
   is only so many guesses, and PBKDF2 runs far faster on a GPU than a phone.
   Six digits is the floor for that reason. */
const CRYPTO_OK = !!(window.crypto && window.crypto.subtle);
const PBKDF2_ITERS = 310000;
// the iterations the key in hand was derived with, which is what the blob must say it was sealed at
let cryptoKey = null, cryptoSalt = null, cryptoIters = PBKDF2_ITERS;

const b64 = buf => {                       // chunked: spreading a big array blows the stack
  const a = new Uint8Array(buf); let out = '';
  for (let i = 0; i < a.length; i += 0x8000) out += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(out);
};
const unb64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));

async function deriveKey(pin, salt, iters) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iters || PBKDF2_ITERS, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function sealText(text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, new TextEncoder().encode(text));
  return JSON.stringify({ decsEnc: 1, iters: cryptoIters, salt: b64(cryptoSalt), iv: b64(iv), ct: b64(ct) });
}
async function openBlob(blob, pin) {
  const salt = unb64(blob.salt);
  const key = await deriveKey(pin, salt, blob.iters);
  // a wrong PIN fails the GCM tag check and throws, which is the whole point
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, key, unb64(blob.ct));
  return { text: new TextDecoder().decode(pt), key, salt };
}
function encBlob(raw) {
  if (!raw || raw[0] !== '{') return null;
  try { const o = JSON.parse(raw); return o && o.decsEnc && o.ct && o.iv && o.salt ? o : null; } catch (e) { return null; }
}
const pinIsSet = () => !!cryptoKey;

/* Shows the lock screen and resolves once the PIN decrypts the blob. */
function unlockScreen(blob) {
  return new Promise(resolve => {
    const wrap = $('#lock'), form = $('#lockForm'), input = $('#pinIn'), err = $('#lockErr'), go = $('#lockGo');
    document.body.classList.add('locked');
    wrap.hidden = false;
    $('#lockTitle').textContent = document.title;
    let attempts = 0, busy = false;
    // Face ID or the fingerprint, when it has been turned on: one tap, and the PIN goes in by itself
    const bio = $('#bioGo'), useBio = !!bioRec() && bioOK();
    bio.hidden = !useBio;
    // with it on, it is the main button and is asked for straight away, the way a bank's app does;
    // a phone that will only ask after a tap is left with the button
    bio.className = useBio ? 'btn' : 'btn ghost'; go.className = useBio ? 'btn ghost' : 'btn';
    if (useBio) { bio.textContent = `Unlock with ${bioName()}`; bio.onclick = bioUnlock; if (!document.hidden) setTimeout(bioUnlock, 120); }
    else setTimeout(() => input.focus(), 50);
    form.onsubmit = async e => {
      e.preventDefault();
      if (busy) return;
      const pin = input.value;
      if (!pin) { input.focus(); return; }
      busy = true; go.disabled = true; err.textContent = ''; go.textContent = 'Unlocking…';
      try {
        const opened = await openBlob(blob, pin);
        const data = JSON.parse(opened.text);
        if (!data || !data.pay || !data.money) throw new Error('not the app\u2019s data');
        cryptoKey = opened.key; cryptoSalt = opened.salt; cryptoIters = blob.iters || PBKDF2_ITERS;
        /* Sealed at an older strength: the PIN is in hand for this moment only,
           so re-derive at today's and the save on the way in reseals it. */
        if (cryptoIters !== PBKDF2_ITERS) {
          const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey(pin, salt, PBKDF2_ITERS);
          cryptoKey = key; cryptoSalt = salt; cryptoIters = PBKDF2_ITERS;
        }
        S = data;
        wrap.hidden = true; document.body.classList.remove('locked');
        form.onsubmit = null; bio.onclick = null; bioTried = false;
        input.value = '';                    // not left in the page once it has done its job
        resolve();
      } catch (e2) {
        if (bioTried) {                      // the PIN kept for Face ID is an old one: forget it, and ask for the PIN
          bioTried = false; bioDrop(); bio.hidden = true; input.value = '';
          err.textContent = `${bioName()[0].toUpperCase() + bioName().slice(1)} needs turning on again in Settings. Type your PIN.`;
          input.focus(); return;
        }
        attempts++;
        err.textContent = attempts > 2 ? `That PIN didn\u2019t work (${attempts} tries)` : 'That PIN didn\u2019t work';
        input.value = ''; input.focus();
        // slow repeated guesses down a little; PBKDF2 already makes each one cost
        await new Promise(r => setTimeout(r, Math.min(attempts * 400, 3000)));
      } finally { busy = false; go.disabled = false; go.textContent = 'Unlock'; }
    };
  });
}

/* ---------------- turning the PIN on, changing it, turning it off ---------------- */
async function askPin(title, body, ok, danger) {
  const v = await dialog({ title, body, ok: ok || 'Continue', input: '', inputType: 'password', danger: !!danger });
  return v === null ? null : String(v).trim();
}
/* A phone picked up while it is unlocked should not be able to take the lock
   off, or change it to a PIN its owner does not know — so both ask for the PIN
   in use first. The key is the check: a byte sealed with the key in hand has
   to open with the one the typed PIN makes. Nothing is stored to compare
   against, so there is still nothing on the device to guess from. */
async function pinMatches(pin) {
  if (!pin || !cryptoKey || !cryptoSalt) return false;
  toast('Checking…');
  try {
    const key = await deriveKey(pin, cryptoSalt, cryptoIters), iv = crypto.getRandomValues(new Uint8Array(12));
    const probe = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, new Uint8Array([1]));
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, probe);
    return true;
  } catch (e) { return false; }
}
async function setPin() {
  if (!CRYPTO_OK) { toast('This browser cannot encrypt'); return; }
  const ready = await dialog({
    title: 'Before you set a PIN',
    body: 'The data on this device gets encrypted with it. <b>If you forget the PIN it cannot be recovered</b> — not by us, not by anyone. Download a backup first and keep it somewhere safe.',
    ok: 'Download a backup', cancel: 'Cancel'
  });
  if (!ready) return;
  exportBackup();
  const one = await askPin('Choose a PIN', 'Six digits or more. Longer is harder to guess.', 'Next');
  if (one === null) return;
  if (one.length < 6) { toast('Use at least 6 characters'); return; }
  const two = await askPin('Type it again', 'Just to be sure you have it right.', 'Turn on PIN lock');
  if (two === null) return;
  if (one !== two) { toast("Those didn't match — nothing changed"); return; }
  await rekey(one);
  render();
  toast('PIN lock on');
}
async function changePin() {
  const now = await askPin('Your current PIN', 'Type the PIN you use now before choosing a new one.', 'Next');
  if (now === null) return;
  if (!(await pinMatches(now))) { toast("That isn't your current PIN — nothing changed"); return; }
  const one = await askPin('New PIN', 'Six digits or more.', 'Next');
  if (one === null) return;
  if (one.length < 6) { toast('Use at least 6 characters'); return; }
  const two = await askPin('Type it again', '', 'Change PIN');
  if (two === null) return;
  if (one !== two) { toast("Those didn't match — nothing changed"); return; }
  await rekey(one);
  if (bioRec()) { bioDrop(); render(); toast(`PIN changed. Turn ${bioName()} back on in Settings to use it again.`); return; }
  toast('PIN changed');
}
/* Derived first and swapped in together: a save landing while the key was
   being worked out used to seal with the new salt and the old key, which
   opens with neither PIN. */
async function rekey(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await deriveKey(pin, salt, PBKDF2_ITERS);
  cryptoKey = key; cryptoSalt = salt; cryptoIters = PBKDF2_ITERS;
  await save();
}
async function clearPin() {
  const now = await askPin('Turn off the PIN lock?',
    'Your figures go back to being stored unencrypted on this device, readable by anyone who can unlock the phone. Type your PIN to turn it off.',
    'Turn it off', true);
  if (now === null) return;
  if (!(await pinMatches(now))) { toast("That isn't your PIN — the lock stays on"); return; }
  cryptoKey = null; cryptoSalt = null;
  bioDrop();
  plainOK = true;                                    // this one save is allowed to go back to plain
  await save();
  plainOK = false;
  render();
  toast('PIN lock off');
}

/* ---------------- Face ID and fingerprint ----------------
   The phone's own Face ID or fingerprint, through a passkey the app makes for
   itself (WebAuthn). A passkey with the PRF extension hands back the same
   secret each time the face or finger is accepted, and at no other time. The
   PIN is kept on this phone encrypted with a key made from that secret
   (`decs-stuff-v1:bio`), so the face opens the PIN and the PIN opens the
   figures exactly as before: nothing about the figures' own encryption
   changes, and the PIN still works on its own. A phone that cannot give the
   secret (an iPhone before iOS 18, say) is told so, and nothing is kept. */
const BIO_KEY = KEY + ':bio';
const BIO_INFO = new TextEncoder().encode('decs-tracker unlock v1');
const bioName = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'Face ID'
  : /Android/.test(navigator.userAgent) ? 'your fingerprint' : 'this device\u2019s lock';
const bioRec = () => {
  try { const o = JSON.parse(localStorage.getItem(BIO_KEY) || 'null'); return o && o.id && o.salt && o.iv && o.ct ? o : null; } catch (e) { return null; }
};
const bioDrop = () => { try { localStorage.removeItem(BIO_KEY); } catch (e) { } };
const bioOK = () => CRYPTO_OK && !!window.PublicKeyCredential && !!navigator.credentials && window.isSecureContext;
/* Whether to offer it at all: a phone with Face ID or a fingerprint reader,
   and, where the browser says, one that can do PRF. Worked out once. */
let bioAvail = null;
async function bioAvailable() {
  if (bioAvail !== null) return bioAvail;
  bioAvail = false;
  if (!bioOK()) return false;
  try {
    if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return false;
    if (PublicKeyCredential.getClientCapabilities) {
      const caps = await PublicKeyCredential.getClientCapabilities();
      if (caps && caps['extension:prf'] === false) return false;
    }
    bioAvail = true;
  } catch (e) { }
  return bioAvail;
}
function bioErr(msg) { const e = new Error(msg); e.name = 'BioError'; return e; }
async function bioKey(secret) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: BIO_INFO },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/* One look or touch: the passkey's secret for this salt. */
async function bioSecret(id, salt) {
  const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)),
    allowCredentials: [{ type: 'public-key', id }], userVerification: 'required', timeout: 60000,
    extensions: { prf: { eval: { first: salt } } } } });
  const ext = a && a.getClientExtensionResults ? a.getClientExtensionResults() : {};
  const first = ext.prf && ext.prf.results && ext.prf.results.first;
  if (!first) throw bioErr('This phone did not give the app what it needs to unlock this way.');
  return first;
}
async function bioSetup() {
  if (!pinIsSet() || !bioOK()) return;
  const pin = await askPin('Your PIN', `Type your PIN once more. From then on ${bioName()} opens the app instead.`, 'Next');
  if (pin === null) return;
  if (!(await pinMatches(pin))) { toast("That isn't your PIN — nothing changed"); return; }
  try {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const cred = await navigator.credentials.create({ publicKey: {
      rp: { name: document.title }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'decs-tracker', displayName: document.title },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000, extensions: { prf: { eval: { first: salt } } } } });
    const ext = cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
    if (!ext.prf || ext.prf.enabled === false) throw bioErr('This phone cannot unlock the app this way yet. The PIN still works.');
    // some phones give the secret as the passkey is made; the rest need one look more
    const secret = (ext.prf.results && ext.prf.results.first) || await bioSecret(cred.rawId, salt);
    const key = await bioKey(secret), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(pin));
    localStorage.setItem(BIO_KEY, JSON.stringify({ id: b64(cred.rawId), salt: b64(salt), iv: b64(iv), ct: b64(ct) }));
    render();
    toast(`${bioName()[0].toUpperCase() + bioName().slice(1)} unlocks the app now`);
  } catch (e) {
    toast(e.name === 'NotAllowedError' || e.name === 'AbortError' ? 'Cancelled — nothing changed' : e.name === 'BioError' ? e.message : 'That did not work — nothing changed');
  }
}
async function bioOff() {
  bioDrop(); render();
  toast(`${bioName()[0].toUpperCase() + bioName().slice(1)} is off. The PIN opens the app.`);
}
/* The lock screen's button: the face or finger gives the PIN back, and it
   goes in as if typed. A PIN that no longer opens the figures means the
   record is out of date, so it is dropped and the PIN is asked for. */
let bioBusy = false;
async function bioUnlock() {
  const rec = bioRec(), input = $('#pinIn'), err = $('#lockErr'), btn = $('#bioGo');
  if (!rec || !bioOK() || bioBusy || $('#lock').hidden) return;
  bioBusy = true; btn.disabled = true; err.textContent = '';
  try {
    const secret = await bioSecret(unb64(rec.id), unb64(rec.salt));
    const key = await bioKey(secret);
    const pin = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, key, unb64(rec.ct)));
    input.value = pin;
    bioTried = true;
    $('#lockForm').requestSubmit();
  } catch (e) {
    err.textContent = e.name === 'NotAllowedError' || e.name === 'AbortError' ? '' : `${bioName()[0].toUpperCase() + bioName().slice(1)} didn\u2019t work. Type your PIN.`;
    input.focus();
  } finally { btn.disabled = false; bioBusy = false; }
}
let bioTried = false;
