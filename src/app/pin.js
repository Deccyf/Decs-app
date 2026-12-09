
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
    setTimeout(() => input.focus(), 50);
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
        form.onsubmit = null;
        resolve();
      } catch (e2) {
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
  plainOK = true;                                    // this one save is allowed to go back to plain
  await save();
  plainOK = false;
  render();
  toast('PIN lock off');
}
