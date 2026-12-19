/* Dec's Tracker — bank relay.

   A Cloudflare Worker that stands between the app and Enable Banking, the
   open banking service the balances come from. It exists for two reasons the
   app cannot get round on its own: Enable Banking's API will not answer a web
   page (it sends no CORS headers), and every request has to be signed with a
   private key that must not sit on the phone.

   So this holds the key, signs each request, and passes on only what the app
   needs: the list of banks, the start of a link, the bank's answer when you
   come back from approving it, an account's balances, and the payments that
   have left it lately (who to and how much, nothing else). It keeps nothing
   about you except, for half an hour after you approve a link, the details of
   that link waiting for the app to collect them.

   Settings, in the Worker's Settings → Variables and Secrets:
     EB_APP_ID       the application ID Enable Banking gave you (a UUID)
     EB_PRIVATE_KEY  the whole .pem file it downloaded, pasted in (a secret)
     APP_URL         optional: the app's address. Set, only that site may use this.
   and one binding, in Settings → Bindings:
     LINKS           a KV namespace, where a link waits to be collected

   Setup is step by step in relay/README.md. Open the Worker's own address in
   a browser and it checks all of the above and says what is missing. */

const EB = 'https://api.enablebanking.com';
const STATE = /^[A-Za-z0-9_-]{16,128}$/;          // made by the app: random, so it is also the claim ticket
const ID = /^[A-Za-z0-9-]{8,64}$/;                 // Enable Banking's session and account ids
const CLAIM_TTL = 1800;                            // half an hour to get back to the app
const LINK_TTL = 3600;
const DEFAULT_DAYS = 90;
// these mean the link itself has gone: the app asks for it to be connected again
const GONE = ['EXPIRED_SESSION', 'REVOKED_SESSION', 'CLOSED_SESSION', 'SESSION_DOES_NOT_EXIST',
  'ACCOUNT_DOES_NOT_EXIST', 'ASPSP_ACCOUNT_NOT_ACCESSIBLE', 'WRONG_SESSION_STATUS'];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const route = ROUTES[`${req.method} ${url.pathname.replace(/\/+$/, '') || '/'}`];
    if (!route) return json({ error: 'NOT_FOUND', message: 'Nothing here.' }, 404, cors);
    try {
      if (route.api && !originAllowed(req, env)) throw fail(403, 'WRONG_SITE', 'This relay only answers the app set in APP_URL.');
      const out = await route.run(req, env, url);
      return out instanceof Response ? out : json(out, 200, cors);
    } catch (e) {
      const status = e.status || 500;
      return json({ error: e.code || 'RELAY_ERROR', message: e.message || String(e) }, status, cors);
    }
  }
};

const ROUTES = {
  'GET /': { run: (req, env, url) => statusPage(env, url) },
  'GET /health': { api: true, run: (req, env, url) => health(env, url) },
  'GET /banks': { api: true, run: banks },
  'POST /link': { api: true, run: link },
  'GET /callback': { run: callback },
  'GET /claim': { api: true, run: claim },
  'GET /balances': { api: true, run: balances },
  'GET /transactions': { api: true, run: transactions },
  'POST /unlink': { api: true, run: unlink },
};

/* ---------- the routes ---------- */

/* The banks a personal account can be read from in one country. */
async function banks(req, env, url) {
  const country = String(url.searchParams.get('country') || 'GB').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw fail(400, 'BAD_REQUEST', 'Country should be two letters, like GB.');
  const list = await aspsps(env, country);
  return { banks: list.map(a => ({ name: a.name, country: a.country, beta: !!a.beta, days: consentDays(a) }))
    .sort((a, b) => a.name.localeCompare(b.name)) };
}

/* Starts a link: Enable Banking gives back the address of its own page, which
   hands over to the bank. When you have approved it there, the bank sends you
   to /callback here. The app's state is the ticket it collects the link with. */
async function link(req, env, url) {
  needKV(env);
  const b = await body(req);
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
  const country = String(b.country || 'GB').toUpperCase();
  if (!name || !/^[A-Z]{2}$/.test(country) || !STATE.test(String(b.state || ''))) throw fail(400, 'BAD_REQUEST', 'A bank, a country and a state are needed.');
  const bank = (await aspsps(env, country)).find(a => a.name === name);
  if (!bank) throw fail(404, 'NO_SUCH_BANK', `Enable Banking has no bank called ${name} in ${country}.`);
  // as long as the bank allows: most UK banks allow 180 days, and a link ends on its own then
  const until = new Date(Date.now() + consentDays(bank) * 86400e3 - 3600e3).toISOString();
  const started = await eb(env, 'POST', '/auth', { body: {
    access: { valid_until: until }, aspsp: { name: bank.name, country: bank.country }, state: b.state,
    redirect_url: url.origin + '/callback', psu_type: 'personal', language: 'en' } });
  // where "Open the app" on the page after the bank goes back to: the app's own address, nothing else
  const back = backTo(b.back, req, env);
  await env.LINKS.put('back:' + b.state, JSON.stringify({ back, bank: bank.name }), { expirationTtl: LINK_TTL });
  return { url: started.url, until };
}

/* The bank sends you here. The code it carries is swapped for the link itself,
   which waits under the app's state until the app collects it. Nothing is
   passed back through the address bar: on an iPhone the app on the home
   screen and Safari keep separate storage, so the app fetches it instead. */
async function callback(req, env, url) {
  const q = url.searchParams, state = q.get('state') || '';
  if (!STATE.test(state)) return page('That link didn’t come from the app', 'Go back to the app and start again.', null, 400);
  let back = null, bankName = 'your bank';
  if (env.LINKS) {
    try { const w = JSON.parse(await env.LINKS.get('back:' + state) || 'null'); if (w) { back = w.back; bankName = w.bank || bankName; } } catch (e) { }
  }
  let result;
  if (q.get('error') || !q.get('code')) {
    result = { error: q.get('error') || 'NO_CODE', message: q.get('error_description') || 'The bank did not say why.' };
  } else {
    try {
      const s = await eb(env, 'POST', '/sessions', { body: { code: q.get('code') } });
      result = {
        session: s.session_id,
        bank: s.aspsp ? s.aspsp.name : bankName,
        country: s.aspsp ? s.aspsp.country : null,
        until: s.access ? s.access.valid_until : null,
        accounts: (s.accounts || []).filter(a => a && a.uid).map(account),
      };
      bankName = result.bank;
    } catch (e) {
      result = { error: e.code || 'RELAY_ERROR', message: e.message };
    }
  }
  try {
    needKV(env);
    await env.LINKS.put('claim:' + state, JSON.stringify(result), { expirationTtl: CLAIM_TTL });
  } catch (e) {
    return page('That didn’t link', esc(e.message), null, 500);
  }
  if (result.error) return page('That didn’t link', `${esc(bankName)} said: ${esc(result.message)}. Go back to the app and try again.`, back);
  if (!result.accounts.length) return page('Linked, but no accounts came back',
    'Enable Banking only passes on accounts you have added to your application in its control panel. Add this one there, then connect it again from the app.', back);
  return page(`${esc(bankName)} is linked`, 'Go back to the app: it picks this up by itself.', back);
}

/* The app collecting a link, once. Not approved yet is an answer, not an
   error: the app asks every few seconds while you are at the bank. */
async function claim(req, env, url) {
  needKV(env);
  const state = url.searchParams.get('state') || '';
  if (!STATE.test(state)) throw fail(400, 'BAD_REQUEST', 'No state.');
  const got = await env.LINKS.get('claim:' + state);
  if (!got) {
    const waiting = await env.LINKS.get('back:' + state);
    if (waiting) return { waiting: true };
    throw fail(410, 'EXPIRED_LINK', 'That link was never finished, or it has been collected already.');
  }
  await env.LINKS.delete('claim:' + state);
  await env.LINKS.delete('back:' + state);
  return JSON.parse(got);
}

/* An account's balances, read with you there: the details of the phone asking
   go along, which is what tells the bank this is not a background job, and
   background jobs are held to four a day. */
async function balances(req, env, url) {
  const id = url.searchParams.get('account') || '';
  if (!ID.test(id)) throw fail(400, 'BAD_REQUEST', 'No account.');
  const path = `/accounts/${encodeURIComponent(id)}/balances`;
  let r;
  try { r = await eb(env, 'GET', path, { headers: psuHeaders(req) }); }
  catch (e) {
    // a bank wanting a detail a web page cannot give: ask again as a background read instead
    if (e.code !== 'PSU_HEADER_NOT_PROVIDED' && e.code !== 'PSU_HEADER_INVALID') throw e;
    r = await eb(env, 'GET', path);
  }
  return { balances: (r && r.balances || []).map(x => ({
    type: x.balance_type || null,
    amount: x.balance_amount ? x.balance_amount.amount : null,
    currency: x.balance_amount ? x.balance_amount.currency : null,
    at: x.last_change_date_time || x.reference_date || null,
  })), at: new Date().toISOString() };
}

/* What has left an account since a date: the payments out, newest first, for
   the app to tick bills off and to show where the money went. Money coming in
   is left behind, and so is everything about a payment but its date, amount
   and who it went to. A bank pages a long list: up to TXN_PAGES pages are
   followed. */
const TXN_PAGES = 8;
const TXN_MAX_DAYS = 90;
const TXN_SKIP = ['CNCL', 'RJCT', 'SCHD'];          // cancelled, bounced, or not yet gone
async function transactions(req, env, url) {
  const id = url.searchParams.get('account') || '';
  if (!ID.test(id)) throw fail(400, 'BAD_REQUEST', 'No account.');
  const today = new Date().toISOString().slice(0, 10);
  let from = url.searchParams.get('from') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || isNaN(Date.parse(from))) throw fail(400, 'BAD_REQUEST', 'No date to read from.');
  const floor = new Date(Date.now() - TXN_MAX_DAYS * 86400000).toISOString().slice(0, 10);
  if (from < floor) from = floor;
  if (from > today) from = today;
  let psu = psuHeaders(req), key = null, out = [], pages = 0;
  do {
    const path = `/accounts/${encodeURIComponent(id)}/transactions?date_from=${from}` + (key ? `&continuation_key=${encodeURIComponent(key)}` : '');
    let r;
    try { r = await eb(env, 'GET', path, { headers: psu }); }
    catch (e) {
      if (e.code !== 'PSU_HEADER_NOT_PROVIDED' && e.code !== 'PSU_HEADER_INVALID') throw e;
      psu = {}; r = await eb(env, 'GET', path);
    }
    (r && Array.isArray(r.transactions) ? r.transactions : []).forEach(t => { const x = payment(t); if (x) out.push(x); });
    key = r && typeof r.continuation_key === 'string' && r.continuation_key ? r.continuation_key : null;
  } while (key && ++pages < TXN_PAGES);
  out.sort((a, b) => b.date.localeCompare(a.date));
  return { transactions: out, from, more: !!key, at: new Date().toISOString() };
}
/* One payment out, or null for money in and anything not to count. A bank
   that leaves out the credit or debit marker writes money out as a minus. */
function payment(t) {
  if (!t || typeof t !== 'object' || TXN_SKIP.includes(t.status)) return null;
  const amt = t.transaction_amount ? parseFloat(t.transaction_amount.amount) : NaN;
  if (!isFinite(amt) || !amt) return null;
  const ind = t.credit_debit_indicator;
  if (ind === 'CRDT' || (!ind && amt > 0)) return null;
  const date = [t.booking_date, t.value_date, t.transaction_date].find(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d));
  if (!date) return null;
  const words = [t.creditor && t.creditor.name, ...(Array.isArray(t.remittance_information) ? t.remittance_information : []),
    t.bank_transaction_code && t.bank_transaction_code.description].filter(x => typeof x === 'string' && x.trim());
  const name = words.length ? words.join(' · ').replace(/\s+/g, ' ').trim().slice(0, 120) : null;
  const ref = [t.entry_reference, t.transaction_id].find(x => typeof x === 'string' && x);
  return { id: ref ? ref.slice(0, 80) : null, date: date.slice(0, 10), amount: Math.round(Math.abs(amt) * 100) / 100,
    currency: t.transaction_amount.currency || null, name, pending: t.status !== 'BOOK',
    mcc: typeof t.merchant_category_code === 'string' ? t.merchant_category_code.slice(0, 4) : null };
}

/* Disconnecting in the app ends the link at Enable Banking too. */
async function unlink(req, env) {
  const b = await body(req);
  if (!ID.test(String(b.session || ''))) throw fail(400, 'BAD_REQUEST', 'No session.');
  try { await eb(env, 'DELETE', `/sessions/${encodeURIComponent(b.session)}`); }
  catch (e) { if (!GONE.includes(e.code)) throw e; }      // already gone is what was wanted
  return { ok: true };
}

/* Each setting checked in turn, so a setup that does not work says why. */
async function health(env, url) {
  const checks = [];
  const add = (ok, text) => { checks.push({ ok, text }); return ok; };
  if (add(!!env.EB_APP_ID && ID.test(String(env.EB_APP_ID).trim()), env.EB_APP_ID ? 'Application ID is set' : 'EB_APP_ID is not set: add your Enable Banking application ID')
    && add(!!readKey(env.EB_PRIVATE_KEY), env.EB_PRIVATE_KEY ? 'Private key reads as a key' : 'EB_PRIVATE_KEY is not set: paste in the .pem file')) {
    try {
      const a = await eb(env, 'GET', '/application');
      add(true, `Enable Banking knows this app: ${a.name || 'unnamed'} (${String(a.environment || '').toLowerCase() || 'unknown'})`);
      add(a.active !== false, a.active === false ? 'The application is not active yet: link your own accounts to it in the Enable Banking control panel' : 'The application is active');
      const cb = url.origin + '/callback';
      add((a.redirect_urls || []).includes(cb), (a.redirect_urls || []).includes(cb) ? `${cb} is on its list of redirect addresses`
        : `Add ${cb} to the application's redirect addresses in the Enable Banking control panel`);
    } catch (e) {
      add(false, `Enable Banking would not accept the key: ${e.message}`);
    }
  }
  add(!!env.LINKS, env.LINKS ? 'Storage (LINKS) is bound' : 'Bind a KV namespace called LINKS under Settings → Bindings');
  return { ok: checks.every(c => c.ok), relay: url.origin, checks };
}

/* ---------- talking to Enable Banking ---------- */

async function eb(env, method, path, { body, headers } = {}) {
  const auth = await token(env);
  let r;
  try {
    r = await fetch(EB + path, { method, body: body ? JSON.stringify(body) : undefined,
      headers: Object.assign({ Authorization: 'Bearer ' + auth, Accept: 'application/json' }, body ? { 'Content-Type': 'application/json' } : {}, headers || {}) });
  } catch (e) { throw fail(502, 'BANK_API_UNREACHABLE', 'Could not reach Enable Banking.'); }
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { }
  if (!r.ok) {
    const code = data && typeof data.error === 'string' ? data.error : 'BANK_API_ERROR';
    const detail = data && data.detail ? (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)) : '';
    const msg = (data && data.message ? data.message : `Enable Banking answered ${r.status}`) + (detail ? ` (${detail})` : '');
    // the link has gone, or the bank is busy: said plainly, with the code the app acts on
    throw fail(GONE.includes(code) ? 410 : r.status === 429 ? 429 : 502, code, msg);
  }
  return data;
}

async function aspsps(env, country) {
  const r = await eb(env, 'GET', `/aspsps?country=${country}&psu_type=personal&service=AIS`);
  return (r && r.aspsps || []).filter(a => a && a.name);
}
const consentDays = a => {
  const s = Number(a && a.maximum_consent_validity);
  return s > 86400 ? Math.floor(s / 86400) : DEFAULT_DAYS;
};

/* What the app needs to know about an account, and no more: not the holder's
   name, not the whole account number. */
function account(a) {
  const ids = [a.account_id && a.account_id.iban, a.account_id && a.account_id.other && a.account_id.other.identification,
    ...(a.all_account_ids || []).map(x => x && x.identification)].filter(x => typeof x === 'string' && x);
  const digits = ids.length ? ids[0].replace(/[^A-Za-z0-9]/g, '') : '';
  const limit = a.credit_limit && a.credit_limit.amount !== undefined ? Number(a.credit_limit.amount) : null;
  return {
    uid: a.uid,
    label: String(a.details || a.product || '').trim().slice(0, 60) || null,
    type: a.cash_account_type || null,
    currency: a.currency || null,
    ends: digits ? digits.slice(-4) : null,
    limit: isFinite(limit) ? limit : null,
    hash: a.identification_hash || null,
  };
}

/* The details of the person asking, passed on so the bank knows they are there. */
function psuHeaders(req) {
  const h = req.headers, out = {};
  const put = (k, v) => { if (v) out[k] = v; };
  put('Psu-Ip-Address', h.get('CF-Connecting-IP') || h.get('X-Real-IP'));
  put('Psu-User-Agent', h.get('User-Agent'));
  put('Psu-Referer', h.get('Referer') || h.get('Origin'));
  put('Psu-Accept', h.get('Accept'));
  put('Psu-Accept-Charset', 'utf-8');
  put('Psu-Accept-Encoding', h.get('Accept-Encoding'));
  put('Psu-Accept-language', h.get('Accept-Language'));
  return out;
}

/* ---------- signing ----------
   Each request carries a JWT signed with the application's private key
   (RS256), as Enable Banking asks. The key is read once per Worker instance
   and each token is used for up to an hour. */
let keyMemo = { pem: null, key: null }, tokenMemo = { token: null, exp: 0, kid: null };

async function token(env) {
  const kid = String(env.EB_APP_ID || '').trim();
  if (!kid) throw fail(500, 'RELAY_NOT_SET_UP', 'EB_APP_ID is not set on the relay.');
  const now = Math.floor(Date.now() / 1000);
  if (tokenMemo.token && tokenMemo.kid === kid && tokenMemo.pem === env.EB_PRIVATE_KEY && tokenMemo.exp - 300 > now) return tokenMemo.token;
  const key = await signingKey(env);
  const head = b64urlText(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid }));
  const claims = b64urlText(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claims));
  tokenMemo = { token: `${head}.${claims}.${b64url(sig)}`, exp: now + 3600, kid, pem: env.EB_PRIVATE_KEY };
  return tokenMemo.token;
}
async function signingKey(env) {
  if (keyMemo.key && keyMemo.pem === env.EB_PRIVATE_KEY) return keyMemo.key;
  const der = readKey(env.EB_PRIVATE_KEY);
  if (!der) throw fail(500, 'RELAY_NOT_SET_UP', 'EB_PRIVATE_KEY is not set, or is not a private key.');
  let key;
  try { key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']); }
  catch (e) { throw fail(500, 'RELAY_NOT_SET_UP', 'EB_PRIVATE_KEY is not an RSA private key the relay can use.'); }
  keyMemo = { pem: env.EB_PRIVATE_KEY, key };
  return key;
}
/* The .pem as pasted: newlines kept, lost, or written as \n. An older
   "RSA PRIVATE KEY" (PKCS#1) is wrapped as PKCS#8, which is what Web Crypto reads. */
function readKey(pem) {
  if (!pem || typeof pem !== 'string' || !/PRIVATE KEY/.test(pem)) return null;
  const pkcs1 = /BEGIN RSA PRIVATE KEY/.test(pem);
  const b64 = pem.replace(/\\n/g, '\n').replace(/-----(BEGIN|END)[^-]*-----/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
  let der;
  try { der = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); } catch (e) { return null; }
  if (der.length < 100 || der[0] !== 0x30) return null;
  return pkcs1 ? wrapPkcs1(der) : der;
}
const derLen = n => n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255];
function wrapPkcs1(k) {
  // version 0, rsaEncryption with NULL parameters, then the PKCS#1 key as an octet string
  const alg = [0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const oct = [0x04, ...derLen(k.length)];
  const out = new Uint8Array(1 + derLen(alg.length + oct.length + k.length).length + alg.length + oct.length + k.length);
  out.set([0x30, ...derLen(alg.length + oct.length + k.length), ...alg, ...oct]);
  out.set(k, out.length - k.length);
  return out;
}
const b64url = buf => {
  const a = new Uint8Array(buf); let s = '';
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64urlText = s => b64url(new TextEncoder().encode(s));

/* ---------- small things ---------- */

function fail(status, code, message) { const e = new Error(message); e.status = status; e.code = code; return e; }
function needKV(env) { if (!env.LINKS) throw fail(500, 'RELAY_NOT_SET_UP', 'The relay has no LINKS storage: bind a KV namespace called LINKS.'); }
async function body(req) {
  try { const b = await req.json(); if (b && typeof b === 'object') return b; } catch (e) { }
  throw fail(400, 'BAD_REQUEST', 'Expected JSON.');
}
const appOrigin = env => { try { return env.APP_URL ? new URL(env.APP_URL).origin : null; } catch (e) { return null; } };
function originAllowed(req, env) {
  const only = appOrigin(env);
  return !only || req.headers.get('Origin') === only;
}
function corsHeaders(req, env) {
  const only = appOrigin(env), origin = req.headers.get('Origin');
  return { 'Access-Control-Allow-Origin': only || origin || '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
/* Where the page after the bank sends you back to: the address the app gave,
   only if it is the app's own site — never somewhere else. */
function backTo(back, req, env) {
  try {
    const u = new URL(String(back || ''));
    const site = appOrigin(env) || req.headers.get('Origin');
    if (!/^https?:$/.test(u.protocol) || !site || u.origin !== site) return appOrigin(env) ? env.APP_URL : null;
    return u.origin + u.pathname;
  } catch (e) { return appOrigin(env) ? env.APP_URL : null; }
}
function json(o, status, headers) {
  return new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, headers) });
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(title, text, back, status = 200) {
  return new Response(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title><style>
body{font:17px/1.5 system-ui,-apple-system,sans-serif;margin:0;padding:40px 22px;background:#F4F6F8;color:#16202B}
main{max-width:30em;margin:0 auto;background:#fff;border-radius:16px;padding:26px 22px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{font-size:22px;margin:0 0 10px}p{margin:0 0 14px}a.btn{display:inline-block;background:#1F3A5F;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600}
small{display:block;color:#5B6875;margin-top:14px}ul{padding-left:1.2em}li{margin:6px 0}.no{color:#B3261E}
@media (prefers-color-scheme:dark){body{background:#0E141B;color:#E6EBF0}main{background:#17202A}small{color:#A3B0BD}.no{color:#FF8A80}}
</style></head><body><main><h1>${title}</h1><p>${text}</p>${back ? `<a class="btn" href="${esc(back)}">Open the app</a>
<small>On an iPhone, switch back to the app from the home screen rather than with this button.</small>` : ''}</main></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
/* The Worker's own address, opened in a browser: is it set up, and if not, what is missing. */
async function statusPage(env, url) {
  const h = await health(env, url);
  const list = `<ul>${h.checks.map(c => `<li${c.ok ? '' : ' class="no"'}>${c.ok ? '✓' : '✗'} ${esc(c.text)}</li>`).join('')}</ul>`;
  return page(h.ok ? 'The bank relay is ready' : 'The bank relay is not set up yet',
    `${list}${h.ok ? `Paste this address into the app, under Settings → Bank feeds:<br><b>${esc(url.origin)}</b>` : 'Fix the ones marked ✗, then reload this page.'}`, null);
}
