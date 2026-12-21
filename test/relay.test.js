/* The bank relay (relay/worker.js), run in node against a pretend Enable
   Banking and a pretend KV store. Node has the same fetch, Request, Response
   and Web Crypto a Worker has, so the Worker is imported as it is deployed.
   The tokens it signs are checked against a real RSA key. */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'relay', 'worker.js')).href).then(m => m.default);
const APP_ID = '3f8a1c52-9d7e-4b61-a2c4-5e0f7d9b1a26';
const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const pkcs1 = crypto.createPrivateKey(keys.privateKey).export({ type: 'pkcs1', format: 'pem' });
const RELAY = 'https://decs-bank.someone.workers.dev';
const APP = 'https://someone.github.io';

function kv() {
  const m = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k).v : null), put: async (k, v, o) => { m.set(k, { v, ttl: o && o.expirationTtl }); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}
const env = (extra = {}) => Object.assign({ EB_APP_ID: APP_ID, EB_PRIVATE_KEY: keys.privateKey, LINKS: kv() }, extra);

const BANKS = [
  { name: 'Barclays Personal', country: 'GB', maximum_consent_validity: 15552000, beta: false },
  { name: 'American Express', country: 'GB', maximum_consent_validity: 7776000, beta: false },
  { name: 'Monzo', country: 'GB' },
];
/* A pretend Enable Banking: checks every token it is sent, records each call,
   and answers from `answers` by method and path. */
function fakeBank(answers = {}) {
  const calls = [];
  const real = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = new URL(url);
    assert.equal(u.origin, 'https://api.enablebanking.com', 'only ever talks to Enable Banking');
    const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const jwt = (h.authorization || '').replace(/^Bearer /, '');
    const [head, claims, sig] = jwt.split('.');
    const hd = JSON.parse(Buffer.from(head, 'base64url')), cl = JSON.parse(Buffer.from(claims, 'base64url'));
    assert.deepEqual(hd, { typ: 'JWT', alg: 'RS256', kid: APP_ID });
    assert.equal(cl.iss, 'enablebanking.com'); assert.equal(cl.aud, 'api.enablebanking.com');
    assert.ok(cl.exp > cl.iat && cl.exp - cl.iat <= 86400, 'no longer than a day');
    assert.ok(crypto.verify('sha256', Buffer.from(head + '.' + claims), keys.publicKey, Buffer.from(sig, 'base64url')), 'signed with the key');
    const key = `${init.method || 'GET'} ${u.pathname}`;
    const call = { key, url: u, headers: h, body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    let a = answers[key];
    if (typeof a === 'function') a = a(call, calls);
    if (!a && key === 'GET /aspsps') a = { aspsps: BANKS };
    if (!a) a = { status: 404, body: { message: 'No such thing', error: 'NOT_FOUND' } };
    const status = a.status || 200, out = a.status ? a.body : a;
    return new Response(JSON.stringify(out), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, restore: () => { global.fetch = real; } };
}
const req = (p, { method = 'GET', body, origin = APP, headers = {} } = {}) => new Request(RELAY + p, { method,
  headers: Object.assign({ Origin: origin, 'Content-Type': 'application/json', 'User-Agent': 'Phone/1.0', 'CF-Connecting-IP': '203.0.113.9',
    Accept: 'application/json', 'Accept-Language': 'en-GB' }, headers), body: body ? JSON.stringify(body) : undefined });
const STATE = 'Zq8x0aB3cD4eF5gH6iJ7kL';

test('the relay signs every request with the application key, PKCS#8 or PKCS#1, however the .pem was pasted', async t => {
  const W = await load();
  const bank = fakeBank(); t.after(bank.restore);
  const pasted = [keys.privateKey, pkcs1, keys.privateKey.replace(/\n/g, ' '), keys.privateKey.replace(/\n/g, '\\n'), pkcs1.replace(/\n/g, '')];
  for (const pem of pasted) {
    const r = await W.fetch(req('/banks?country=GB'), env({ EB_PRIVATE_KEY: pem }));
    assert.equal(r.status, 200, await r.clone().text());
  }
  assert.equal(bank.calls.length, pasted.length, 'every one reached Enable Banking with a token it accepted');
});

test('the banks come back sorted, for personal accounts, with how long each allows a link', async t => {
  const W = await load();
  const bank = fakeBank(); t.after(bank.restore);
  const r = await W.fetch(req('/banks?country=gb'), env());
  const o = await r.json();
  assert.deepEqual(o.banks.map(b => [b.name, b.days]), [['American Express', 90], ['Barclays Personal', 180], ['Monzo', 90]]);
  const q = bank.calls[0].url.searchParams;
  assert.equal(q.get('country'), 'GB'); assert.equal(q.get('psu_type'), 'personal'); assert.equal(q.get('service'), 'AIS');
  assert.equal(r.headers.get('access-control-allow-origin'), APP, 'the app can read it');
});

test('a link starts at the bank, comes back to the relay, and waits for the app to collect it once', async t => {
  const W = await load();
  const e = env();
  const bank = fakeBank({
    'POST /auth': { url: 'https://auth.enablebanking.com/ais/start?sessionid=abc', authorization_id: 'abc' },
    'POST /sessions': { session_id: 'sess-1234-5678', aspsp: { name: 'American Express', country: 'GB' }, access: { valid_until: '2027-03-18T09:00:00Z' },
      accounts: [{ uid: 'acc-1111-2222', name: 'MR D PERSON', details: 'Platinum Cashback', cash_account_type: 'CARD', currency: 'GBP',
        account_id: { other: { identification: '3742XXXXXXX1004', scheme_name: 'MPAN' } }, credit_limit: { amount: '5000.00', currency: 'GBP' }, identification_hash: 'h1' },
        { name: 'no uid: blocked at the bank', cash_account_type: 'CARD' }] },
  });
  t.after(bank.restore);
  const started = await W.fetch(req('/link', { method: 'POST', body: { name: 'American Express', country: 'GB', state: STATE, back: APP + '/Decs-app/index.html?x=1#y' } }), e);
  assert.equal(started.status, 200, await started.clone().text());
  const s = await started.json();
  assert.equal(s.url, 'https://auth.enablebanking.com/ais/start?sessionid=abc');
  const auth = bank.calls.find(c => c.key === 'POST /auth').body;
  assert.equal(auth.redirect_url, RELAY + '/callback', 'the bank sends you back to the relay');
  assert.equal(auth.state, STATE); assert.equal(auth.psu_type, 'personal');
  assert.deepEqual(auth.aspsp, { name: 'American Express', country: 'GB' });
  const days = (Date.parse(auth.access.valid_until) - Date.now()) / 864e5;
  assert.ok(days > 89 && days <= 90, `as long as Amex allows (${days})`);

  // the app asks before you have finished at the bank
  let c = await W.fetch(req('/claim?state=' + STATE), e);
  assert.equal(c.status, 200); assert.deepEqual(await c.json(), { waiting: true }, 'not yet: an answer, not an error');

  const page = await W.fetch(req(`/callback?code=the-code&state=${STATE}`, { origin: null }), e);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /American Express is linked/);
  assert.match(html, /href="https:\/\/someone\.github\.io\/Decs-app\/index\.html"/, 'back to the app, without the query or hash');
  assert.deepEqual(bank.calls.find(c => c.key === 'POST /sessions').body, { code: 'the-code' });
  assert.equal(e.LINKS.m.get('claim:' + STATE).ttl, 1800, 'waits half an hour, no longer');

  c = await W.fetch(req('/claim?state=' + STATE), e);
  assert.equal(c.status, 200);
  const got = await c.json();
  assert.deepEqual(got, { session: 'sess-1234-5678', bank: 'American Express', country: 'GB', until: '2027-03-18T09:00:00Z',
    accounts: [{ uid: 'acc-1111-2222', label: 'Platinum Cashback', type: 'CARD', currency: 'GBP', ends: '1004', limit: 5000, hash: 'h1' }] });
  assert.ok(!JSON.stringify(got).includes('MR D PERSON'), 'the holder\'s name is not passed on');
  // collected once: gone after that, and nothing left behind
  c = await W.fetch(req('/claim?state=' + STATE), e);
  assert.equal(c.status, 410); assert.equal((await c.json()).error, 'EXPIRED_LINK');
  assert.equal(e.LINKS.m.size, 0);
});

test('a link turned down at the bank says so, and the app collects the refusal', async t => {
  const W = await load();
  const e = env(); await e.LINKS.put('back:' + STATE, JSON.stringify({ back: APP + '/', bank: 'Monzo' }));
  const bank = fakeBank(); t.after(bank.restore);
  const page = await W.fetch(req(`/callback?error=access_denied&error_description=Cancelled+by+user&state=${STATE}`), e);
  assert.match(await page.text(), /Monzo said: Cancelled by user/);
  const c = await (await W.fetch(req('/claim?state=' + STATE), e)).json();
  assert.deepEqual(c, { error: 'access_denied', message: 'Cancelled by user' });
  assert.equal(bank.calls.length, 0, 'no code, nothing to swap');
});

test('balances are read with the phone\'s details, so the bank counts you as there', async t => {
  const W = await load();
  let tries = 0;
  const bank = fakeBank({ 'GET /accounts/acc-1111-2222/balances': () => (++tries, {
    balances: [{ name: 'Booked', balance_amount: { amount: '-912.40', currency: 'GBP' }, balance_type: 'ITBD', reference_date: '2026-12-18' }] }) });
  t.after(bank.restore);
  const r = await W.fetch(req('/balances?account=acc-1111-2222'), env());
  assert.equal(r.status, 200);
  const o = await r.json();
  assert.deepEqual(o.balances, [{ type: 'ITBD', amount: '-912.40', currency: 'GBP', at: '2026-12-18' }]);
  const h = bank.calls[0].headers;
  assert.equal(h['psu-ip-address'], '203.0.113.9');
  assert.equal(h['psu-user-agent'], 'Phone/1.0');
  assert.equal(h['psu-accept-language'], 'en-GB');
});

test('a bank wanting a detail a page cannot give is asked again as a background read', async t => {
  const W = await load();
  const bank = fakeBank({ 'GET /accounts/acc-1111/balances': call => call.headers['psu-ip-address']
    ? { status: 422, body: { message: 'Required PSU header is not provided', error: 'PSU_HEADER_NOT_PROVIDED', detail: 'psuGeoLocation' } }
    : { balances: [] } });
  t.after(bank.restore);
  const r = await W.fetch(req('/balances?account=acc-1111'), env());
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(bank.calls.length, 2);
  assert.equal(bank.calls[1].headers['psu-ip-address'], undefined, 'the second time without');
});

test('payments out are read page by page, with only the date, amount and who they went to', async t => {
  const W = await load();
  const pages = {
    '': { transactions: [
      { entry_reference: 'E1', transaction_amount: { amount: '650.00', currency: 'GBP' }, credit_debit_indicator: 'DBIT', status: 'BOOK',
        booking_date: '2026-12-01', creditor: { name: 'HOMES LETTINGS', postal_address: { street_name: 'Secret St' } }, remittance_information: ['RENT DEC'],
        debtor_account: { iban: 'GB00SECRET1234' }, debtor: { name: 'Someone' } },
      { entry_reference: 'E2', transaction_amount: { amount: '2400.00', currency: 'GBP' }, credit_debit_indicator: 'CRDT', status: 'BOOK', booking_date: '2026-11-28', debtor: { name: 'EMPLOYER' } },
      { transaction_id: 'T3', transaction_amount: { amount: '-12.99', currency: 'GBP' }, status: 'PDNG', transaction_date: '2026-12-17', remittance_information: ['NETFLIX.COM'], merchant_category_code: '4899' },
      { entry_reference: 'E4', transaction_amount: { amount: '30.00', currency: 'GBP' }, credit_debit_indicator: 'DBIT', status: 'CNCL', booking_date: '2026-12-02' },
    ], continuation_key: 'page2' },
    page2: { transactions: [
      { entry_reference: 'E5', transaction_amount: { amount: '4.20', currency: 'GBP' }, credit_debit_indicator: 'DBIT', status: 'BOOK', value_date: '2026-12-10', creditor: { name: 'Corner Cafe' } },
    ] },
  };
  const bank = fakeBank({ 'GET /accounts/acc-1111-2222/transactions': call => pages[call.url.searchParams.get('continuation_key') || ''] });
  t.after(bank.restore);
  const from = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
  const r = await W.fetch(req('/transactions?account=acc-1111-2222&from=' + from), env());
  assert.equal(r.status, 200);
  const o = await r.json();
  assert.deepEqual(o.transactions, [
    { id: 'T3', date: '2026-12-17', amount: 12.99, currency: 'GBP', name: 'NETFLIX.COM', pending: true, mcc: '4899' },
    { id: 'E5', date: '2026-12-10', amount: 4.2, currency: 'GBP', name: 'Corner Cafe', pending: false, mcc: null },
    { id: 'E1', date: '2026-12-01', amount: 650, currency: 'GBP', name: 'HOMES LETTINGS · RENT DEC', pending: false, mcc: null },
  ], 'payments out only, newest first, nothing about the account or the address');
  assert.equal(o.from, from);
  assert.equal(bank.calls.length, 2, 'followed the second page');
  assert.equal(bank.calls[0].url.searchParams.get('date_from'), from);
  assert.equal(bank.calls[1].url.searchParams.get('continuation_key'), 'page2');
  assert.equal(bank.calls[0].headers['psu-ip-address'], '203.0.113.9', 'read with you there');
  assert.ok(!JSON.stringify(o).includes('SECRET'), 'no account numbers or addresses passed on');
});

test('a read of payments goes back no further than 90 days, and needs an account and a date', async t => {
  const W = await load();
  const bank = fakeBank({ 'GET /accounts/acc-1111/transactions': { transactions: [] } });
  t.after(bank.restore);
  const r = await W.fetch(req('/transactions?account=acc-1111&from=2020-01-01'), env());
  const o = await r.json();
  const floor = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  assert.equal(o.from, floor);
  assert.equal(bank.calls[0].url.searchParams.get('date_from'), floor);
  assert.equal((await W.fetch(req('/transactions?account=acc-1111'), env())).status, 400);
  assert.equal((await W.fetch(req('/transactions?account=../x&from=2026-12-01'), env())).status, 400);
});

test('a link that has ended at the bank comes back as gone, with the reason', async t => {
  const W = await load();
  const bank = fakeBank({ 'GET /accounts/acc-9999/balances': { status: 401, body: { message: 'Session is expired', error: 'EXPIRED_SESSION' } } });
  t.after(bank.restore);
  const r = await W.fetch(req('/balances?account=acc-9999'), env());
  assert.equal(r.status, 410);
  assert.deepEqual(await r.json(), { error: 'EXPIRED_SESSION', message: 'Session is expired' });
  const busy = fakeBank({ 'GET /accounts/acc-9999/balances': { status: 429, body: { message: 'ASPSP Rate limit exceeded', error: 'ASPSP_RATE_LIMIT_EXCEEDED' } } });
  t.after(busy.restore);
  assert.equal((await W.fetch(req('/balances?account=acc-9999'), env())).status, 429);
});

test('disconnecting ends the session at Enable Banking, and one already gone is fine', async t => {
  const W = await load();
  const bank = fakeBank({ 'DELETE /sessions/sess-1234': { message: 'OK' }, 'DELETE /sessions/sess-gone': { status: 404, body: { message: 'No session', error: 'SESSION_DOES_NOT_EXIST' } } });
  t.after(bank.restore);
  assert.equal((await W.fetch(req('/unlink', { method: 'POST', body: { session: 'sess-1234' } }), env())).status, 200);
  assert.equal((await W.fetch(req('/unlink', { method: 'POST', body: { session: 'sess-gone' } }), env())).status, 200);
  assert.deepEqual(bank.calls.map(c => c.key), ['DELETE /sessions/sess-1234', 'DELETE /sessions/sess-gone']);
});

test('with APP_URL set, only the app may use it, and the way back never leads elsewhere', async t => {
  const W = await load();
  const bank = fakeBank({ 'POST /auth': { url: 'https://auth.enablebanking.com/x' } }); t.after(bank.restore);
  const e = env({ APP_URL: APP + '/Decs-app/' });
  const other = await W.fetch(req('/banks', { origin: 'https://elsewhere.example' }), e);
  assert.equal(other.status, 403);
  assert.equal(other.headers.get('access-control-allow-origin'), APP, 'and a browser will not read it either');
  assert.equal((await W.fetch(req('/banks'), e)).status, 200);
  await W.fetch(req('/link', { method: 'POST', body: { name: 'Monzo', state: STATE, back: 'https://elsewhere.example/phish' } }), e);
  assert.equal(JSON.parse(e.LINKS.m.get('back:' + STATE).v).back, APP + '/Decs-app/', 'the app\'s own address instead');
  // the preflight a browser sends first is answered without a token or a key
  const pre = await W.fetch(new Request(RELAY + '/link', { method: 'OPTIONS', headers: { Origin: APP } }), {});
  assert.equal(pre.status, 204);
});

test('bad requests are refused before anything reaches the bank', async t => {
  const W = await load();
  const bank = fakeBank(); t.after(bank.restore);
  const e = env();
  for (const [p, o] of [['/link', { method: 'POST', body: { name: 'Monzo', state: 'short' } }], ['/link', { method: 'POST', body: { state: STATE } }],
    ['/claim?state=../x', {}], ['/balances?account=../../application', {}], ['/unlink', { method: 'POST', body: {} }], ['/banks?country=GBR', {}]]) {
    const r = await W.fetch(req(p, o), e);
    assert.equal(r.status, 400, p);
  }
  assert.equal((await W.fetch(req('/link', { method: 'POST', body: { name: 'Nobank', state: STATE } }), e)).status, 404);
  assert.deepEqual(bank.calls.map(c => c.key), ['GET /aspsps'], 'only the lookup that found no such bank');
  assert.equal((await W.fetch(req('/nothing'), e)).status, 404);
});

test('opened in a browser, it checks its own setup and says what is missing', async t => {
  const W = await load();
  const bank = fakeBank({ 'GET /application': { name: 'Dec\'s Tracker', environment: 'PRODUCTION', active: true, redirect_urls: [RELAY + '/callback'], kid: APP_ID } });
  t.after(bank.restore);
  let h = await (await W.fetch(req('/health'), env())).json();
  assert.equal(h.ok, true, JSON.stringify(h.checks));
  assert.equal(h.relay, RELAY);
  const html = await (await W.fetch(req('/'), env())).text();
  assert.match(html, /The bank relay is ready/); assert.match(html, /decs-bank\.someone\.workers\.dev/);

  h = await (await W.fetch(req('/health'), { EB_APP_ID: APP_ID })).json();
  assert.equal(h.ok, false);
  assert.ok(h.checks.some(c => !c.ok && /EB_PRIVATE_KEY/.test(c.text)));
  assert.ok(h.checks.some(c => !c.ok && /LINKS/.test(c.text)));
  const noRedirect = fakeBank({ 'GET /application': { name: 'x', environment: 'PRODUCTION', active: false, redirect_urls: [] } });
  t.after(noRedirect.restore);
  h = await (await W.fetch(req('/health'), env())).json();
  assert.ok(h.checks.some(c => !c.ok && /not active/.test(c.text)));
  assert.ok(h.checks.some(c => !c.ok && c.text.includes(RELAY + '/callback')), 'names the address to add');
  // a link cannot be started without somewhere to keep it
  const r = await W.fetch(req('/link', { method: 'POST', body: { name: 'Monzo', state: STATE } }), { EB_APP_ID: APP_ID, EB_PRIVATE_KEY: keys.privateKey });
  assert.equal((await r.json()).error, 'RELAY_NOT_SET_UP');
});

/* ------------------------------------------------- the morning summary -- */
/* A phone's push subscription, with the keys a browser would make, and a
   pretend push service that keeps what it is sent. */
function phone() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, sub: { endpoint: 'https://push.example.net/send/abc123', keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } };
}
/* RFC 8291 the other way round, as the phone does it: the message back out. */
function openPush(ph, body) {
  const b = Buffer.from(body);
  const salt = b.subarray(0, 16), rs = b.readUInt32BE(16), idlen = b[20], asPub = b.subarray(21, 21 + idlen), ct = b.subarray(21 + idlen);
  assert.equal(rs, 4096); assert.equal(idlen, 65);
  const shared = ph.ecdh.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, ph.auth, Buffer.concat([Buffer.from('WebPush: info\0'), ph.ecdh.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(pt[pt.length - 1], 2, 'the last record');
  return JSON.parse(pt.subarray(0, pt.length - 1).toString());
}
/* Checks the VAPID signature on a push, against the key the relay hands out. */
function vapidOK(auth, key) {
  const m = /^vapid t=([^,]+), k=(\S+)$/.exec(auth);
  assert.ok(m, 'vapid header');
  assert.equal(m[2], key);
  const [h, c, sig] = m[1].split('.');
  const raw = Buffer.from(key, 'base64url');
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + c), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), 'signed with the relay\'s key');
  return JSON.parse(Buffer.from(c, 'base64url'));
}
/* The push service and Enable Banking both, by address. */
function fakeNet({ balances, push = () => ({ status: 201 }) } = {}) {
  const pushes = [], bank = [];
  const real = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.origin === 'https://push.example.net') {
      const a = push(); pushes.push({ headers: init.headers, body: init.body });
      return new Response('', { status: a.status });
    }
    assert.equal(u.origin, 'https://api.enablebanking.com');
    bank.push({ path: u.pathname, headers: init.headers });
    return new Response(JSON.stringify(balances ? balances() : { balances: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { pushes, bank, restore: () => { global.fetch = real; } };
}
const PLAN = {
  on: '2026-12-17', payday: '2026-12-24', pay: 2545.35, safe: 1200, bank: 1500, account: 'acc-cur-0001', type: 'XPCD', off: 0, hold: false,
  bills: [{ d: '2026-12-18', n: 'Council Tax', a: 168 }, { d: '2026-12-19', n: 'Rent', a: 780 }, { d: '2026-12-22', n: 'Netflix', a: 12.99 }],
};
const ctxRun = () => { const w = []; return { ctx: { waitUntil: p => w.push(p) }, done: () => Promise.all(w) }; };

test('turning the summary on sends one straight away, encrypted to the phone and signed by the relay', async t => {
  const W = await load(), e = env(), ph = phone();
  const net = fakeNet(); t.after(net.restore);
  const key = (await (await W.fetch(req('/push/key'), e)).json()).key;
  assert.equal(Buffer.from(key, 'base64url').length, 65, 'a P-256 public key');
  assert.equal((await (await W.fetch(req('/push/key'), e)).json()).key, key, 'made once and kept');
  const r = await W.fetch(req('/push/subscribe', { method: 'POST', body: { subscription: ph.sub, app: APP + '/Decs-app/index.html', plan: PLAN } }), e);
  assert.equal(r.status, 200);
  const o = await r.json();
  assert.match(o.id, /^[A-Za-z0-9_-]{32}$/); assert.equal(o.sent, true);
  assert.equal(net.pushes.length, 1);
  const p = net.pushes[0];
  assert.equal(p.headers['Content-Encoding'], 'aes128gcm');
  const claims = vapidOK(p.headers.Authorization, key);
  assert.equal(claims.aud, 'https://push.example.net'); assert.equal(claims.sub, RELAY);
  assert.deepEqual(openPush(ph, p.body), { title: 'Morning summary is on', body: 'Each day at 8am: what is safe to spend, and the bills leaving that day and the next.', tag: 'morning', url: APP + '/Decs-app/index.html' });
  const stored = JSON.parse(e.LINKS.m.get('push:' + o.id).v);
  assert.deepEqual(stored.plan, PLAN);
  // a new plan replaces the old; an unknown id is told to start again
  assert.equal((await W.fetch(req('/push/plan', { method: 'POST', body: { id: o.id, plan: Object.assign({}, PLAN, { safe: 999 }) } }), e)).status, 200);
  assert.equal(JSON.parse(e.LINKS.m.get('push:' + o.id).v).plan.safe, 999);
  assert.equal((await W.fetch(req('/push/plan', { method: 'POST', body: { id: 'x'.repeat(32), plan: PLAN } }), e)).status, 404);
  assert.equal((await W.fetch(req('/push/subscribe', { method: 'POST', body: { subscription: { endpoint: 'http://evil/', keys: {} } } }), e)).status, 400);
  await W.fetch(req('/push/unsubscribe', { method: 'POST', body: { id: o.id } }), e);
  assert.equal(e.LINKS.m.has('push:' + o.id), false);
});

test('at 8am in London: the figure moved on by the bank this morning, and the bills today and tomorrow', async t => {
  const W = await load(), e = env(), ph = phone();
  const net = fakeNet({ balances: () => ({ balances: [{ balance_type: 'CLBD', balance_amount: { amount: '1400.00', currency: 'GBP' } }, { balance_type: 'XPCD', balance_amount: { amount: '1290.00', currency: 'GBP' } }] }) });
  t.after(net.restore);
  const id = (await (await W.fetch(req('/push/subscribe', { method: 'POST', body: { subscription: ph.sub, app: APP + '/', plan: PLAN } }), e)).json()).id;
  net.pushes.length = 0;
  // 7am UTC in December is 7am in London: not yet
  let run = ctxRun(); await W.scheduled({ scheduledTime: Date.parse('2026-12-18T07:00:00Z') }, e, run.ctx); await run.done();
  assert.equal(net.pushes.length, 0);
  run = ctxRun(); await W.scheduled({ scheduledTime: Date.parse('2026-12-18T08:00:00Z') }, e, run.ctx); await run.done();
  assert.equal(net.pushes.length, 1);
  // £1,200 yesterday; the bank is £210 down, of which £168 was Council Tax, already off: £42 spent
  assert.deepEqual(openPush(ph, net.pushes[0].body), { tag: 'morning', url: APP + '/', title: '£1,158 safe to spend',
    body: 'Council Tax £168 today · Rent £780 tomorrow · 6 days to pay day' });
  assert.deepEqual(net.bank.map(b => b.path), ['/accounts/acc-cur-0001/balances']);
  assert.ok(!('Psu-Ip-Address' in net.bank[0].headers), 'a background read: nobody is there');
  // once a day, however often the cron runs
  run = ctxRun(); await W.scheduled({ scheduledTime: Date.parse('2026-12-18T08:00:30Z') }, e, run.ctx); await run.done();
  assert.equal(net.pushes.length, 1);
  assert.equal(JSON.parse(e.LINKS.m.get('push:' + id).v).last, '2026-12-18');
  // in summer it is 7am UTC that is 8am in London
  const summer = Object.assign({}, PLAN, { on: '2027-06-14', payday: '2027-06-25', bills: [], account: null });
  await W.fetch(req('/push/plan', { method: 'POST', body: { id, plan: summer } }), e);
  run = ctxRun(); await W.scheduled({ scheduledTime: Date.parse('2027-06-15T07:00:00Z') }, e, run.ctx); await run.done();
  assert.deepEqual(openPush(ph, net.pushes[1].body), { tag: 'morning', url: APP + '/', title: '£1,200 safe to spend',
    body: '10 days to pay day. From your balance on 14 Jun.' });
});

test('the summary on pay day, when short, with nothing to say, and to a phone that has gone', async t => {
  const W = await load(), e = env(), ph = phone();
  let status = 201;
  const net = fakeNet({ push: () => ({ status }) });
  t.after(net.restore);
  const id = (await (await W.fetch(req('/push/subscribe', { method: 'POST', body: { subscription: ph.sub, app: APP + '/', plan: null } }), e)).json()).id;
  const morningOn = async (when, plan) => {
    net.pushes.length = 0;
    const rec = JSON.parse(e.LINKS.m.get('push:' + id).v); rec.plan = plan; delete rec.last; e.LINKS.m.set('push:' + id, { v: JSON.stringify(rec) });
    const run = ctxRun(); await W.scheduled({ scheduledTime: Date.parse(when) }, e, run.ctx); await run.done();
    return net.pushes.length ? openPush(ph, net.pushes[0].body) : null;
  };
  const plain = Object.assign({}, PLAN, { account: null });
  assert.deepEqual(await morningOn('2026-12-24T08:00:00Z', plain), { tag: 'morning', url: APP + '/', title: 'Pay day', body: '£2,545.35 pay lands today' });
  assert.equal((await morningOn('2026-12-17T08:00:00Z', Object.assign({}, plain, { safe: -310.5 }))).title, '£311 short before pay day');
  assert.equal(await morningOn('2026-12-30T08:00:00Z', plain), null, 'a plan from before pay day, and no bills: nothing');
  assert.equal(await morningOn('2026-12-18T08:00:00Z', null), null, 'no plan yet: nothing');
  status = 410;
  await morningOn('2026-12-18T08:00:00Z', plain);
  assert.equal(e.LINKS.m.has('push:' + id), false, 'a subscription the push service has dropped is dropped here too');
});
