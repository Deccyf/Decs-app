/* Browser tests. Playwright is optional — install it (npm i -D playwright) and
   these run; without it they skip so `npm test` still works on a bare checkout.
   PW_CHROMIUM can point at an already-installed browser. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const http = require('http');
const fs = require('fs');

let chromium;
try { ({ chromium } = require('playwright')); } catch { /* not installed */ }

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

let server, browser, origin;

before(async () => {
  if (!chromium) return;
  server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
});
after(async () => { if (browser) await browser.close(); if (server) server.close(); });

const SAMPLE = {
  version: 2, name: 'Dec', backupOn: '2026-09-08',
  money: { buffer: 300, balance: 1000, balanceOn: '2026-09-09', dueShift: 'next', bankHols: true,
    bills: [ { id: '1', name: 'Rent', category: 'Housing', amount: 780, dueDay: 1, started: '2024-01' },
             { id: '2', name: 'Council Tax', category: 'Housing', amount: 168, dueDay: 13, started: '2024-01' },
             { id: '3', name: 'Energy', category: 'Utilities', amount: 96, dueDay: 20, started: '2024-01' } ],
    months: [{ month: '2026-07', earnings: 3010, saved: 500 }, { month: '2026-08', earnings: 2755, saved: 260 }],
    debts: [{ id: 'd1', name: 'Card', type: 'Short-term', balance: 1850, repayment: 120, apr: 0.219 }] },
  house: [{ id: 'h1', job: 'Paint hallway', status: 'To do', dateDone: null, notes: '' }],
  classic: [{ set: 'Base Set', no: '4/102', card: 'Charizard', have: true, grade: '' }],
  mega: [], psm: [], games: [{ id: 'g1', game: 'DOOM 64', date: '2026-08-14', notes: '' }], goals: '',
  pay: { salary: 41200, hoursWeek: 35, weeksYear: 52.1667, sundayRate: 3.7, nextPayDay: '2026-08-28',
    periodEndDays: 6, personalAllowance: 12570, fixed: [], hours: {}, hpaHistory: {}, rises: [],
    tax: { basicRate: .2, basicBand: 37700, higherRate: .4, higherBand: 125140, addRate: .45,
      niPT: 12570, niUEL: 50270, niMain: .08, niUpper: .02, taxYearStart: '2026-04-06' } }
};

/* Pins "today" so the figures are the same on every run. */
const freeze = iso => `(() => { const R = Date, F = new R('${iso}T09:00:00Z').getTime();
  class D extends R { constructor(...a){ a.length ? super(...a) : super(F); } static now(){ return F; } }
  window.Date = D; })();`;

/* Lists, Games and Wi-Fi are sections of the More tab: going to one is More, then its section. */
const MORE = ['lists', 'games', 'wifi'];
async function goTab(page, tab) {
  if (MORE.includes(tab)) { await page.click('.tabs button[data-tab="more"]'); await page.click(`.subnav [data-act="moreTab"][data-v="${tab}"]`); }
  else await page.click(`.tabs button[data-tab="${tab}"]`);
}
async function open(t, { on = '2026-09-09', data = SAMPLE, tab = null, sec = null, allow = null, setup = null, touch = false, local = false, feeds = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, hasTouch: touch });
  await ctx.addInitScript(freeze(on));
  const page = await ctx.newPage();
  if (setup) await setup(page);                       // anything the page needs before it starts, such as a pretend relay
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // a passkey wants a real host name: 127.0.0.1 will not do, localhost will
  // ?feeds shows the Bank feeds card before a relay is set: it is put away otherwise
  await page.goto((local ? origin.replace('127.0.0.1', 'localhost') : origin) + '/index.html' + (feeds ? '?feeds' : ''));
  if (data) await page.evaluate(d => localStorage.setItem('decs-stuff-v1', JSON.stringify(d)), data);
  await page.reload();
  await page.waitForSelector('#view .card, #view .banner', { timeout: 5000 });
  if (tab) { await goTab(page, tab); await page.waitForTimeout(250); }
  if (sec) { await page.click(`[data-act="moneyTab"][data-v="${sec}"]`); await page.waitForTimeout(250); }
  // `allow` is an error a test causes on purpose; any other one fails it
  t.after(async () => { await ctx.close(); assert.deepEqual(errors.filter(e => !(allow && allow.test(e))), [], 'no console or page errors'); });
  return page;
}
const skip = { skip: chromium ? false : 'playwright not installed' };
/* Money > Now folds away how its figure is worked out, when the card comes
   off, and the settings it is worked from. A test that reads or changes those
   opens them first, the way a person would. */
const WORKING = '#view details[data-key="flowhow"] .results';
async function unfold(page, ...keys) {
  for (const k of keys) {
    const closed = await page.$(`#view details[data-key="${k}"]:not([open]) > summary`);
    if (closed) { await closed.click(); await page.waitForTimeout(80); }
  }
}

test('every tab renders in both themes without errors', skip, async t => {
  const page = await open(t);
  for (const tab of ['home', 'pay', 'money', 'lists', 'wifi', 'games']) {
    await goTab(page, tab);
    await page.waitForTimeout(150);
    assert.ok(await page.$('#view .card'), `${tab} drew a card`);
  }
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="theme"][data-v="dark"]'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
  assert.ok(await page.$('#view .card'), 'still rendering in dark');
});

test('the app is called Dec\'s Tracker and keeps the original storage key', skip, async t => {
  const page = await open(t);
  assert.equal(await page.title(), "Dec's Tracker");
  assert.equal(await page.$eval('#title', e => e.textContent), "Dec's Tracker");
  assert.deepEqual(Object.keys(await page.evaluate(() => ({ ...localStorage }))).filter(k => k.startsWith('decs')),
    ['decs-stuff-v1'], 'renaming must not orphan saved data');
});

test('the weekend shift option moves bill dates', skip, async t => {
  const page = await open(t, { tab: 'money' });
  await unfold(page, 'nowset');
  const dates = () => page.$$eval('.lrow .ld', es => es.map(e => e.textContent.replace(/\s+/g, '')));
  await page.click('.seg button[data-v="exact"]'); await page.waitForTimeout(200);
  assert.deepEqual(await dates(), ['Sun13', 'Sun20', 'Fri25'], 'exact keeps the Sundays');
  await page.click('.seg button[data-v="next"]'); await page.waitForTimeout(200);
  assert.deepEqual(await dates(), ['Mon14', 'Mon21', 'Fri25'], 'next working day');
  await page.click('.seg button[data-v="prev"]'); await page.waitForTimeout(200);
  assert.deepEqual(await dates(), ['Fri11', 'Fri18', 'Fri25'], 'day before');
});

test('the balance carries forward and can be corrected', skip, async t => {
  const first = await open(t, { on: '2026-09-09', tab: 'money' });
  assert.match(await first.$eval(WORKING + ' .r', e => e.textContent), /Balance today.*£1,000/);
  const later = await open(t, { on: '2026-09-22', tab: 'money' });
  assert.match(await later.$eval(WORKING + ' .r', e => e.textContent), /Estimated balance today.*£736/);
  // retyping restarts it from the new figure
  await later.fill('[data-set="money.balance"]', '700');
  await later.dispatchEvent('[data-set="money.balance"]', 'change');
  await later.waitForTimeout(300);
  assert.match(await later.$eval(WORKING + ' .r', e => e.textContent), /Balance today.*£700/);
  assert.equal(await later.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.balanceOn), '2026-09-22');
});

test('a negative balance can be entered without a minus key', skip, async t => {
  const page = await open(t, { tab: 'money' });
  assert.equal(await page.$eval('[data-set="money.balance"]', e => e.getAttribute('inputmode')), null,
    'no inputmode="decimal" — that keypad has no minus');
  await page.click('.signed .sgn'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.balance), -1000);
  assert.ok(await page.$eval('.signed .sgn', e => e.classList.contains('on')), 'button shows the negative state');
});

test('a half-empty backup does not white-screen', skip, async t => {
  const page = await open(t, { data: { pay: {}, money: {} } });
  assert.ok((await page.$$('#view .card')).length > 0, 'home still renders');
  for (const tab of ['pay', 'money', 'lists', 'wifi', 'games']) {
    await goTab(page, tab);
    await page.waitForTimeout(150);
    assert.ok((await page.$$('#view .card, #view .empty')).length > 0, `${tab} survived`);
  }
});

test('the day turning over redraws the figures', skip, async t => {
  const page = await open(t, { on: '2026-09-13', tab: 'money' });   // Council due Sun 13 -> clears Mon 14
  assert.match(await page.$eval(WORKING + ' .r', e => e.textContent), /Balance today.*£1,000/);
  await page.evaluate(() => {
    const F = new Date('2026-09-14T09:00:00Z').getTime(), R = Object.getPrototypeOf(Date);
    class D extends R { constructor(...a) { a.length ? super(...a) : super(F); } static now() { return F; } }
    window.Date = D;
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(400);
  assert.match(await page.$eval(WORKING + ' .r', e => e.textContent), /Estimated balance today.*£832/);
});

test('changing a bill amount offers to keep the old price', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  const page = await open(t, { data, tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]');
  await page.waitForTimeout(250);
  await page.fill('[data-set="money.bills.2.amount"]', '110');            // Energy 96 -> 110
  await page.dispatchEvent('[data-set="money.bills.2.amount"]', 'change');
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.getElementById('dlg').open), 'it asks first');
  assert.match(await page.$eval('#dlgForm p', e => e.textContent), /£96\.00 → £110\.00.*£168 a year/);
  await page.click('#dlgForm button[value="ok"]');                        // keep the old price
  await page.waitForTimeout(350);
  const bills = await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.bills);
  const energy = bills.filter(b => b.name === 'Energy');
  assert.equal(energy.length, 2, 'split into two rows');
  assert.equal(energy[0].amount, 96);
  assert.equal(energy[0].ended, '2026-08', 'old row ends the month before');
  assert.equal(energy[1].amount, 110);
  assert.equal(energy[1].started, '2026-09');
  assert.ok(await page.$eval('#view', e => /Price changes/.test(e.textContent)), 'and the card appears');
});

test('declining the offer just changes the amount', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]');
  await page.waitForTimeout(250);
  await page.fill('[data-set="money.bills.2.amount"]', '99');
  await page.dispatchEvent('[data-set="money.bills.2.amount"]', 'change');
  await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="cancel"]');
  await page.waitForTimeout(300);
  const bills = await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.bills);
  assert.equal(bills.filter(b => b.name === 'Energy').length, 1, 'still one row');
  assert.equal(bills.find(b => b.name === 'Energy').amount, 99);
});

test('a brand new bill does not trigger the history prompt', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills.push({ id: 'n', name: 'New', category: 'Other', amount: 10, dueDay: 5, started: '2026-09' });
  const page = await open(t, { data, tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]');
  await page.waitForTimeout(250);
  await page.fill('[data-set="money.bills.3.amount"]', '12');
  await page.dispatchEvent('[data-set="money.bills.3.amount"]', 'change');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.getElementById('dlg').open), false, 'nothing to keep — started this month');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.bills[3].amount), 12);
});

test('a repeated change event cannot split the same bill twice', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]');
  await page.waitForTimeout(250);
  // fire change twice in a row, as a stray blur or a double-commit would
  await page.evaluate(() => {
    const el = document.querySelector('[data-set="money.bills.2.amount"]');
    el.value = '110';
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(300);
  if (await page.evaluate(() => document.getElementById('dlg').open)) {
    await page.click('#dlgForm button[value="ok"]');   // answer the queued second prompt too
    await page.waitForTimeout(300);
  }
  const energy = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('decs-stuff-v1')).money.bills.filter(b => b.name === 'Energy'));
  assert.equal(energy.length, 2, 'still exactly two rows');
  assert.deepEqual(energy.map(b => [b.amount, b.started, b.ended]),
    [[96, '2024-01', '2026-08'], [110, '2026-09', null]]);
});

/* ---------------------------------------------------------------- PIN lock -- */
async function turnPinOn(page, pin) {
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="setPin"]');
  await page.waitForTimeout(200);
  await page.click('#dlgForm button[value="ok"]');          // "Download a backup"
  await page.waitForTimeout(300);
  await page.fill('#dlgIn', pin); await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(300);
  await page.fill('#dlgIn', pin); await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(900);                            // PBKDF2 takes a moment
}

test('the app is not locked and nothing is encrypted by default', skip, async t => {
  const page = await open(t);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('lock')).display), 'none');
  const raw = await page.evaluate(() => localStorage.getItem('decs-stuff-v1'));
  assert.ok(JSON.parse(raw).money, 'plain JSON on disk');
});

test('setting a PIN encrypts what is stored', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, '482913');
  const raw = await page.evaluate(() => localStorage.getItem('decs-stuff-v1'));
  const blob = JSON.parse(raw);
  assert.equal(blob.decsEnc, 1);
  assert.ok(blob.salt && blob.iv && blob.ct, 'salt, iv and ciphertext are all stored');
  assert.equal(blob.iters, 310000);
  assert.equal(blob.money, undefined, 'no readable data left');
  assert.ok(!/41200|1420|Charizard|DOOM/.test(raw), 'nothing recognisable survives in the blob');
  assert.match(await page.$eval('#view', e => e.textContent), /PIN lock/);
});

test('a PIN-locked app asks before showing anything', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, '482913');
  await page.reload();
  await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
  assert.equal(await page.$$eval('#view .card', e => e.length), 0, 'nothing rendered behind the lock');
  assert.equal(await page.evaluate(() => document.body.classList.contains('locked')), true);

  await page.fill('#pinIn', '999999');
  await page.click('#lockGo');
  await page.waitForTimeout(1200);
  assert.match(await page.$eval('#lockErr', e => e.textContent), /didn.t work/);
  assert.equal(await page.evaluate(() => document.getElementById('lock').hidden), false, 'still locked');

  await page.fill('#pinIn', '482913');
  await page.click('#lockGo');
  await page.waitForSelector('#view .card', { timeout: 8000 });
  assert.equal(await page.evaluate(() => document.getElementById('lock').hidden), true);
  assert.match(await page.$eval('#view', e => e.textContent), /Safe to spend|Next pay day/);
});

test('data still saves, and stays encrypted, after unlocking', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, '482913');
  await page.reload();
  await page.waitForSelector('#lock:not([hidden])');
  await page.fill('#pinIn', '482913'); await page.click('#lockGo');
  await page.waitForSelector('#view .card', { timeout: 8000 });
  await page.click('.tabs button[data-tab="money"]'); await page.waitForTimeout(300);
  await page.fill('[data-set="money.balance"]', '1234');
  await page.dispatchEvent('[data-set="money.balance"]', 'change');
  await page.waitForTimeout(900);
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).decsEnc, 1,
    'the write went back out encrypted');
  await page.reload();
  await page.waitForSelector('#lock:not([hidden])');
  await page.fill('#pinIn', '482913'); await page.click('#lockGo');
  await page.waitForSelector('#view .card', { timeout: 8000 });
  assert.equal(await page.evaluate(() => JSON.parse(JSON.stringify(S.money.balance))), 1234, 'and it survived');
});

test('turning the PIN off puts the data back in the clear', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, '482913');
  await page.click('[data-act="clearPin"]');
  await page.waitForTimeout(250);
  await page.fill('#dlgIn', '482913'); await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(1200);
  assert.ok(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).money, 'plain JSON again');
  await page.reload();
  await page.waitForSelector('#view .card', { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.getElementById('lock').hidden), true, 'no lock screen');
});

/* A pretend Face ID: Chromium's virtual authenticator, with the PRF
   extension, user verification always passing, set up before the app starts. */
const faceId = async page => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1',
    transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true } });
  page.faceId = { cdp, authenticatorId };
};
test('Face ID: turned on with the PIN, one tap opens the app, and changing the PIN turns it off', skip, async t => {
  const PIN = '4829137';
  const page = await open(t, { local: true, setup: faceId });
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, PIN);
  assert.match(await page.$eval('#view', e => e.textContent), /Unlock with this device’s lockOff: the PIN is typed each time/);
  await page.click('[data-act="bioSetup"]'); await page.waitForTimeout(200);
  await page.fill('#dlgIn', PIN); await page.click('#dlgForm button[value="ok"]');
  await page.waitForFunction(() => !!localStorage.getItem('decs-stuff-v1:bio'), null, { timeout: 8000 });
  const rec = await page.evaluate(() => localStorage.getItem('decs-stuff-v1:bio'));
  assert.deepEqual(Object.keys(JSON.parse(rec)).sort(), ['ct', 'id', 'iv', 'salt']);
  assert.ok(!rec.includes(PIN), 'the PIN is kept encrypted, never as it is');
  assert.match(await page.$eval('#view', e => e.textContent), /On: one look or touch opens the app/);

  await page.reload();
  await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
  // it asks straight away, and with the face accepted the app opens without a tap
  await page.waitForSelector('#lock[hidden]', { state: 'attached', timeout: 8000 });
  assert.equal(await page.$eval('#pinIn', e => e.value), '', 'nothing left in the box');
  assert.ok(await page.evaluate(() => !!cryptoKey), 'unlocked with the PIN Face ID gave back');

  // a new PIN: the one kept for Face ID would no longer open anything, so it goes
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="changePin"]'); await page.waitForTimeout(200);
  await page.fill('#dlgIn', PIN); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(900);
  await page.fill('#dlgIn', '5551234'); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(200);
  await page.fill('#dlgIn', '5551234'); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => localStorage.getItem('decs-stuff-v1:bio')), null);
  assert.match(await page.$eval('#toast', e => e.textContent), /Turn this device’s lock back on in Settings/);
  await page.reload();
  await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
  assert.equal(await page.$eval('#bioGo', b => b.hidden), true, 'only the PIN now');
});

test('Face ID: a kept PIN that no longer opens the figures is dropped, and the PIN asked for', skip, async t => {
  const PIN = '4829137';
  const page = await open(t, { local: true, setup: faceId });
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, PIN);
  await page.click('[data-act="bioSetup"]'); await page.waitForTimeout(200);
  await page.fill('#dlgIn', PIN); await page.click('#dlgForm button[value="ok"]');
  await page.waitForFunction(() => !!localStorage.getItem('decs-stuff-v1:bio'), null, { timeout: 8000 });
  // the figures sealed under another PIN, as a second tab changing it would leave them
  await page.evaluate(async () => { await rekey('9998887'); });
  await page.reload();
  await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
  await page.waitForFunction(() => /needs turning on again/.test(document.getElementById('lockErr').textContent), null, { timeout: 8000 });
  assert.equal(await page.$eval('#bioGo', b => b.hidden), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('decs-stuff-v1:bio')), null);
  await page.fill('#pinIn', '9998887'); await page.click('#lockGo');
  await page.waitForSelector('#lock[hidden]', { state: 'attached', timeout: 8000 });
});

test('a short PIN is refused', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="setPin"]');
  await page.waitForTimeout(200);
  await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(300);
  await page.fill('#dlgIn', '1234'); await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(400);
  assert.match(await page.$eval('#toast', e => e.textContent), /at least 6/);
  assert.ok(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).money, 'nothing encrypted');
});

test('mismatched confirmation leaves the PIN off', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="setPin"]');
  await page.waitForTimeout(200);
  await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(300);
  await page.fill('#dlgIn', '482913'); await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(300);
  await page.fill('#dlgIn', '482914'); await page.click('#dlgForm button[value="ok"]');
  await page.waitForTimeout(400);
  assert.match(await page.$eval('#toast', e => e.textContent), /didn't match/);
  assert.ok(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).money, 'nothing encrypted');
});

test('the PIN itself is never written to the device', skip, async t => {
  const PIN = '4829137';
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, PIN);

  // sweep every place a browser can persist something
  const stored = await page.evaluate(async () => {
    const dump = { local: {}, session: {}, cookie: document.cookie, idb: [] };
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); dump.local[k] = localStorage.getItem(k); }
    for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); dump.session[k] = sessionStorage.getItem(k); }
    if (indexedDB.databases) { try { dump.idb = (await indexedDB.databases()).map(d => d.name); } catch (e) { } }
    return dump;
  });
  const haystack = JSON.stringify(stored);
  assert.ok(!haystack.includes(PIN), 'the PIN does not appear in localStorage, sessionStorage or cookies');
  assert.deepEqual(stored.idb, [], 'nothing squirrelled away in IndexedDB');
  // the only keys the app ever writes are the data blob and (once changed) the theme
  assert.deepEqual(Object.keys(stored.local).filter(k => k !== 'decs-stuff-v1:theme'), ['decs-stuff-v1'],
    'nothing is kept beyond the encrypted data and the theme');

  // what IS kept is a random salt and ciphertext — needed to re-derive, useless alone
  const blob = JSON.parse(stored.local['decs-stuff-v1']);
  assert.deepEqual(Object.keys(blob).sort(), ['ct', 'decsEnc', 'iters', 'iv', 'salt']);
  assert.ok(blob.salt.length >= 20 && blob.iv.length >= 12, 'a real salt and iv');

  // and the derived key is non-extractable, so script cannot read it back out either
  assert.equal(await page.evaluate(async () => {
    try { await crypto.subtle.exportKey('raw', cryptoKey); return 'EXPORTED'; } catch (e) { return 'refused'; }
  }), 'refused');

  // a reload wipes the in-memory key: it has to be typed again
  await page.reload();
  await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
  assert.equal(await page.evaluate(() => cryptoKey), null, 'no key survives a reload');
});

test('the PIN is set once, not re-configured each time', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, '482913');
  for (let i = 0; i < 3; i++) {                       // open the app three times over
    await page.reload();
    await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
    await page.fill('#pinIn', '482913');
    await page.click('#lockGo');
    await page.waitForSelector('#view .card', { timeout: 8000 });
    await page.click('#settingsBtn'); await page.waitForTimeout(200);
    assert.match(await page.$eval('#view', e => e.textContent), /PIN lock/);
  }
  // still the same PIN, never re-set
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).decsEnc, 1);
});

test('the home card totals only the payments it is not showing', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.balanceOn = '2026-09-01';
  data.money.bills = [
    { id: 'a', name: 'A', category: 'Other', amount: 10, dueDay: 11, started: '2024-01' },
    { id: 'b', name: 'B', category: 'Other', amount: 20, dueDay: 12, started: '2024-01' },
    { id: 'c', name: 'C', category: 'Other', amount: 30, dueDay: 15, started: '2024-01' },
    { id: 'd', name: 'D', category: 'Other', amount: 40, dueDay: 20, started: '2024-01' },
    { id: 'e', name: 'E', category: 'Other', amount: 50, dueDay: 22, started: '2024-01' }
  ];
  const page = await open(t, { on: '2026-09-10', data });
  const note = await page.$eval('#view .card .note', e => e.textContent.replace(/\s+/g, ' ').trim());
  // three inside the week (10 + 20 + 30), two later (40 + 50 = 90), 150 altogether
  assert.match(note, /2 more before pay day — £90\.00 of them, £150\.00 altogether/);
});

/* ------------------------------------------------------- chart containment -- */
test('the chart never paints outside its box', skip, async t => {
  // an all-negative run: the zero line used to be computed ~113px above the svg
  // and, with overflow:visible, drifted up the page
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.balance = -611.26;
  data.money.balanceOn = '2026-09-16';
  data.money.buffer = 0;
  data.money.bills = [
    { id: '1', name: 'A', category: 'Other', amount: 120.50, dueDay: 20, started: '2024-01' },
    { id: '2', name: 'B', category: 'Other', amount: 100, dueDay: 23, started: '2024-01' }
  ];
  const page = await open(t, { on: '2026-09-16', data, tab: 'money' });

  const geom = await page.evaluate(() => {
    const svg = document.querySelector('.spark');
    const box = svg.viewBox.baseVal;
    const ys = [...svg.querySelectorAll('line')].flatMap(l => [+l.getAttribute('y1'), +l.getAttribute('y2')]);
    return { h: box.height, ys, overflow: getComputedStyle(svg).overflow,
             svgTop: svg.getBoundingClientRect().top, cardTop: svg.closest('.card').getBoundingClientRect().top };
  });
  for (const y of geom.ys) assert.ok(y >= 0 && y <= geom.h, `guide line at y=${y} is inside 0..${geom.h}`);
  assert.equal(geom.overflow, 'hidden', 'and clipped regardless');
  assert.ok(geom.svgTop > geom.cardTop, 'the chart sits inside its card, not above it');
});

test('the overdraft shows as a floor on the chart and changes what is free', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: -611.26, balanceOn: '2026-09-16', buffer: 0, overdraft: 0 });
  data.money.bills = [{ id: '1', name: 'A', category: 'Other', amount: 120.50, dueDay: 20, started: '2024-01' }];
  const page = await open(t, { on: '2026-09-16', data, tab: 'money' });
  await unfold(page, 'nowset');
  assert.match(await page.$eval('.flowhero .amt', e => e.textContent), /-£731\.76/);
  assert.equal(await page.$$eval('.spark line', e => e.length), 0, 'no guide lines when everything is below zero');

  await page.fill('[data-set="money.overdraft"]', '1200');
  await page.dispatchEvent('[data-set="money.overdraft"]', 'change');
  await page.waitForTimeout(400);
  assert.match(await page.$eval('.flowhero .amt', e => e.textContent), /£468\.24/, 'the overdraft is spendable room');
  assert.match(await page.$eval('.flowhero .muted', e => e.textContent), /using your £1,200 overdraft/);
  assert.match(await page.$eval('.banner', e => e.textContent.replace(/\s+/g, ' ')), /Into your overdraft.*of your £1,200 limit still spare/);
  // £1,200 is a long way below a line that only moves £120, so drawing it would
  // flatten the chart to nothing — the headroom field carries that number instead
  assert.equal(await page.$$eval('.spark line', e => e.length), 0, 'a distant limit is not drawn');
  assert.equal(await page.$eval('[data-set="money.overdraft"]', e => e.value), '1200');

  // bring the limit close and it becomes the line worth watching
  await page.fill('[data-set="money.overdraft"]', '800');
  await page.dispatchEvent('[data-set="money.overdraft"]', 'change');
  await page.waitForTimeout(400);
  assert.equal(await page.$$eval('.spark line', e => e.length), 1, 'the limit is drawn once it is in reach');
  const geom = await page.evaluate(() => {
    const svg = document.querySelector('.spark');
    return { h: svg.viewBox.baseVal.height,
      ys: [...svg.querySelectorAll('line')].flatMap(l => [+l.getAttribute('y1'), +l.getAttribute('y2')]) };
  });
  for (const y of geom.ys) assert.ok(y >= 0 && y <= geom.h, `limit line at y=${y} is inside the box`);
});

test('the AMEX tick moves when the card bites, not whether it is paid', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: -611.26, balanceOn: '2026-09-16', buffer: 0, overdraft: 1200,
    amex: null, amexBefore: false });
  data.money.bills = [
    { id: '1', name: 'A', category: 'Other', amount: 120.50, dueDay: 20, started: '2024-01' },
    { id: '2', name: 'B', category: 'Other', amount: 100, dueDay: 23, started: '2024-01' }
  ];
  const page = await open(t, { on: '2026-09-16', data, tab: 'money' });
  const rows = () => page.$$eval(WORKING + ' .r', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim()));
  const free = () => page.$eval('.flowhero .amt', e => e.textContent);
  const afterPay = async () => (await rows()).find(r => r.startsWith('Balance after pay'));

  await page.fill('[data-set="money.amex"]', '900');
  await page.dispatchEvent('[data-set="money.amex"]', 'change');
  await page.waitForTimeout(400);
  assert.match(await free(), /£368\.24/, 'unticked: what is free before pay day is untouched');
  assert.ok((await rows()).some(r => /AMEX cleared on pay day.*-£900/.test(r)), 'it is shown coming off on pay day');
  assert.match(await page.$eval('[data-set="money.amex"]', e => e.value), /900/);
  const afterUnticked = await afterPay();

  await unfold(page, 'amexwhen');
  await page.click('.switch:has(input[data-set="money.amexBefore"])');
  await page.waitForTimeout(400);
  assert.match(await free(), /-£531\.76/, 'ticked: it now eats into what is free');
  assert.equal(await afterPay(), afterUnticked, 'and the card still gets paid — same figure either way');
  assert.ok((await rows()).some(r => /AMEX balance, taken off now.*-£900/.test(r)));
  assert.match(await page.$eval('.banner.bad', e => e.textContent.replace(/\s+/g, ' ')), /Past your overdraft limit/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.amexBefore), true);
});

test('after pay day it prompts, and points at the button rather than guessing', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: -611.26, balanceOn: '2026-09-16', buffer: 0, overdraft: 1200,
    amex: 900, amexBefore: false, amexUndo: null });
  data.money.bills = [{ id: '1', name: 'A', category: 'Other', amount: 120.50, dueDay: 20, started: '2024-01' }];

  const before = await open(t, { on: '2026-09-16', data, tab: 'money' });
  assert.ok((await before.$$eval('.results .r', rs => rs.map(r => r.textContent)))
    .some(r => /AMEX cleared on pay day/.test(r)), 'the projection shows it coming off');

  const after = await open(t, { on: '2026-09-26', data, tab: 'money' });
  assert.match(await after.$$eval('.banner', bs => bs.map(b => b.textContent.replace(/\s+/g, ' ')).join(' | ')),
    /Pay day has been since you typed this.*Paid the card\? Press Pay now under American Express/);
  const m = await after.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money);
  assert.equal(m.amex, 900, 'nothing applied on its own');
  assert.equal(m.balance, -611.26);
  assert.equal(await after.$$eval('[data-act="amexClear"]', e => e.length), 1, 'the button is there to press');
});

test('clearing the card is a button, and it undoes cleanly', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: -611.26, balanceOn: '2026-09-16', buffer: 0, overdraft: 1200,
    amex: 900, amexBefore: false, amexUndo: null });
  data.money.bills = [{ id: '1', name: 'A', category: 'Other', amount: 120.50, dueDay: 20, started: '2024-01' }];
  const page = await open(t, { on: '2026-09-20', data, tab: 'money' });
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money);

  // nothing happens on its own
  let m = await stored();
  assert.equal(m.amex, 900, 'still outstanding');
  assert.equal(m.balance, -611.26, 'balance untouched');
  assert.equal(await page.$$eval('[data-act="amexUndo"]', e => e.length), 0, 'no undo offered yet');

  await page.click('[data-act="amexClear"]');
  await page.waitForTimeout(400);
  m = await stored();
  assert.equal(m.amex, 0, 'card zeroed');
  assert.equal(m.balanceAdj, -900, '£900 off the balance');
  assert.equal(m.balance, -611.26, 'the reading you typed is left as you typed it');
  assert.equal(m.balanceOn, '2026-09-16', 'and keeps its date');
  // Sunday 20th's bill goes on the Monday, so it is still to come: -611.26 - 900 now, -120.50 after
  const res = await page.$eval(WORKING, e => e.textContent.replace(/\s+/g, ' '));
  assert.match(res, /Balance today\s*-£1,511\.26/);
  assert.match(res, /morning of pay day\s*-£1,631\.76/);
  assert.ok(m.amexUndo, 'and the snapshot is kept');
  assert.equal(await page.$$eval('[data-act="amexClear"]', e => e.length), 0, 'nothing left to clear');

  await page.click('[data-act="amexUndo"]');
  await page.waitForTimeout(400);
  m = await stored();
  assert.equal(m.amex, 900, 'card balance back');
  assert.equal(m.balanceAdj, 0, 'balance back');
  assert.equal(m.balance, -611.26);
  assert.equal(m.balanceOn, '2026-09-16', 'and the original anchor date too');
  assert.equal(m.amexUndo, null, 'snapshot spent');
  assert.equal(await page.$$eval('[data-act="amexUndo"]', e => e.length), 0);
});

test('editing a figure by hand retires the undo rather than clobbering it', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: -611.26, balanceOn: '2026-09-16', buffer: 0, overdraft: 0,
    amex: 900, amexBefore: false, amexUndo: null });
  data.money.bills = [{ id: '1', name: 'A', category: 'Other', amount: 120.50, dueDay: 20, started: '2024-01' }];
  const page = await open(t, { on: '2026-09-20', data, tab: 'money' });
  await page.click('[data-act="amexClear"]');
  await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.amexUndo));

  await page.fill('[data-set="money.balance"]', '-1450');
  await page.dispatchEvent('[data-set="money.balance"]', 'change');
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money);
  assert.equal(m.amexUndo, null, 'undo retired once you type a newer balance');
  assert.equal(m.balance, -1450, 'and your figure stands');
  assert.equal(await page.$$eval('[data-act="amexUndo"]', e => e.length), 0, 'button gone');
});

test('the Pay now button says what it is worth and what it does', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: -611.26, balanceOn: '2026-09-16', buffer: 0, overdraft: 1200,
    amex: 900, amexBefore: false, amexUndo: null });
  data.money.bills = [{ id: '1', name: 'A', category: 'Other', amount: 120.50, dueDay: 23, started: '2024-01' }];
  const page = await open(t, { on: '2026-09-20', data, tab: 'money' });

  assert.equal(await page.$eval('[data-act="amexClear"]', e => e.textContent.trim()), 'Pay now');
  assert.match(await page.$$eval('.card .note', ns => ns.map(n => n.textContent.replace(/\s+/g, ' ')).join(' | ')),
    /Pay now records that you have paid it — £900\.00 off your balance.*doesn't make the payment/);
  // the dead "when it bites" box is gone; the toggle already says it
  assert.equal(await page.$$eval('#view input[disabled]', es => es.filter(e => /pay day/.test(e.value)).length), 0);
  assert.equal(await page.$$eval('[data-set="money.amexBefore"]', e => e.length), 1, 'the toggle still carries the timing');
});

test('one pot, a list of what it is for, and picking one off when you get it', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.savings = { balance: 2000, monthly: 150, goals: [
    { id: 'g1', name: 'Omega Seamaster', cost: 5600, got: null, paid: null },
    { id: 'g2', name: 'Holiday', cost: 800, got: null, paid: null } ] };
  const page = await open(t, { on: '2026-09-18', data, tab: 'money', sec: 'saving' });
  const card = async name => (await page.$$eval('#view .card', cs =>
    cs.map(c => c.textContent.replace(/\s+/g, ' ')))).find(c => c.includes(name));
  const sav = () => stored(page).then(s => s.money.savings);

  let pot = await card('Savings pot');
  assert.match(pot, /£2,000\.00/, 'one balance, not several');
  assert.match(pot, /the list comes to £6,400/);
  assert.match(pot, /Savings less short-term debt.*£150\.00/, "£2,000 against the sample's £1,850 card");

  let list = await card('Saving for');
  assert.match(list, /Everything on the list.*£6,400\.00/);
  assert.match(list, /Still to save.*£4,400\.00/);
  assert.match(list, /Holiday.*you have enough for this/, 'the £800 holiday is covered by the one pot');
  assert.match(list, /Omega Seamaster.*£3,600\.00 short/, 'and the watch is not');
  assert.match(list, /1 you can get now/);

  // add something to the list
  await page.click('[data-act="addGoal"]'); await page.waitForTimeout(300);
  await page.fill('[data-set="money.savings.goals.2.name"]', 'New bike');
  await page.dispatchEvent('[data-set="money.savings.goals.2.name"]', 'change'); await page.waitForTimeout(250);
  await page.fill('[data-set="money.savings.goals.2.cost"]', '900');
  await page.dispatchEvent('[data-set="money.savings.goals.2.cost"]', 'change'); await page.waitForTimeout(300);
  let sv = await sav();
  assert.equal(sv.goals.length, 3);
  assert.deepEqual([sv.goals[2].name, sv.goals[2].cost, sv.goals[2].got], ['New bike', 900, null]);
  await page.click('[data-act="toggle"][data-key="editGoals"]'); await page.waitForTimeout(300);
  assert.match(await card('Saving for'), /Everything on the list.*£7,300\.00/);

  // got the holiday: what you paid comes out of the one pot
  await page.click('[data-act="goalGot"][data-id="g2"]'); await page.waitForTimeout(300);
  assert.match(await page.$eval('#dlgForm', e => e.textContent), /Got Holiday\?/);
  assert.equal(await page.$eval('#dlgIn', e => e.value), '800', 'prefilled with the price');
  await page.fill('#dlgIn', '760');                               // it came in cheaper
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(400);
  sv = await sav();
  assert.equal(sv.balance, 1240, '£760 out of the pot, not the listed £800');
  assert.deepEqual([sv.goals[1].got, sv.goals[1].paid], ['2026-09-18', 760]);
  list = await card('Saving for');
  assert.doesNotMatch(list, /Holiday.*short/, 'it is off the list');
  assert.match(list, /Already got \(1\).*£760/);
  assert.match(list, /Everything on the list.*£6,500\.00/, 'and out of the total');

  await page.click('#undoBtn'); await page.waitForTimeout(400);
  sv = await sav();
  assert.equal(sv.balance, 2000, 'undo puts the money back');
  assert.equal(sv.goals[1].got, null, 'and the thing back on the list');
});

test('money moves in and out of the one pot', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.savings = { balance: 800, monthly: null, goals: [] };
  const page = await open(t, { on: '2026-09-18', data, tab: 'money', sec: 'saving' });
  const sav = () => stored(page).then(s => s.money.savings);

  await page.click('[data-act="savMove"][data-d="1"]'); await page.waitForTimeout(300);
  assert.match(await page.$eval('#dlgForm', e => e.textContent), /Add to savings/);
  assert.match(await page.$eval('#dlgForm', e => e.textContent), /£800\.00 in the pot now/);
  await page.fill('#dlgIn', '150');
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);
  assert.equal((await sav()).balance, 950, 'the amount is added, not set');
  assert.match(await page.$eval('#toast', e => e.textContent), /£150\.00 into savings/);

  await page.click('[data-act="savMove"][data-d="-1"]'); await page.waitForTimeout(300);
  await page.fill('#dlgIn', '5000');
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);
  assert.equal((await sav()).balance, 0, 'emptied rather than sent negative');
  assert.match(await page.$eval('#toast', e => e.textContent), /£950\.00 out of savings, now empty/);

  await page.click('#undoBtn'); await page.waitForTimeout(400);
  assert.equal((await sav()).balance, 950);

  await page.click('[data-act="savMove"][data-d="1"]'); await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(300);   // nothing typed
  assert.equal((await sav()).balance, 950, 'a blank amount changes nothing');
  assert.match(await page.$eval('#toast', e => e.textContent), /Type an amount/);
});

test('old separate pots are folded into the one pot and its list', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  delete data.money.savings;
  data.money.pots = [                                             // the shape the app used to store
    { id: '1', name: 'Emergency fund', balance: 1200, target: 3000, monthly: 150 },
    { id: '2', name: 'Holiday', balance: 800, target: 800, monthly: 0 },
    { id: '3', name: 'Rainy day', balance: 430, target: null, monthly: 25 }
  ];
  const page = await open(t, { on: '2026-09-18', data, tab: 'money', sec: 'saving' });
  const s = await stored(page);
  assert.equal(s.money.savings.balance, 2430, 'the balances add up into one pot');
  assert.equal(s.money.savings.monthly, 175, 'and so does what goes in each month');
  assert.deepEqual(s.money.savings.goals.map(g => [g.name, g.cost]),
    [['Emergency fund', 3000], ['Holiday', 800], ['Rainy day', 430]],
    'each old pot becomes a thing being saved for, priced at its target');
  assert.equal(s.money.pots, undefined, 'and the old shape is gone');
  assert.match(await page.$eval('#view', e => e.textContent), /£2,430\.00/);
});

test('savings stay out of the cash flow', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: 1000, balanceOn: '2026-09-18', buffer: 0, overdraft: 0 });
  data.money.bills = [{ id: '1', name: 'A', category: 'Other', amount: 100, dueDay: 22, started: '2024-01' }];
  data.money.savings = { balance: null, monthly: null, goals: [] };
  const bare = await open(t, { on: '2026-09-18', data, tab: 'money' });
  const freeWithout = await bare.$eval('.flowhero .amt', e => e.textContent);

  data.money.savings = { balance: 5000, monthly: 200, goals: [{ id: '1', name: 'Emergency fund', cost: 6000 }] };
  const withPot = await open(t, { on: '2026-09-18', data, tab: 'money' });
  assert.equal(await withPot.$eval('.flowhero .amt', e => e.textContent), freeWithout,
    'money already set aside is not money to spend before pay day');
});

test('the mortgage can be toggled in and out of the net figure', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.savings = { balance: 0, monthly: 100, goals: [{ id: 'g1', name: 'Omega Seamaster Watch', cost: 5600 }] };
  data.money.debts = [
    { id: 'd1', name: 'Lloyds Credit', type: 'Short-term', balance: 1850, repayment: 120, apr: 0.219 },
    { id: 'd2', name: 'Sofa', type: 'Short-term', balance: 640, repayment: 55, apr: null },
    { id: 'd3', name: 'Mortgage', type: 'Long-term', balance: 197572.08, repayment: 958.41, apr: 0.041 }
  ];
  data.money.netLongTerm = false;
  const page = await open(t, { on: '2026-09-18', data, tab: 'money', sec: 'saving' });
  const card = async () => (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Savings pot'));

  let c = await card();
  assert.match(c, /Savings less short-term debt/, 'labelled for what it actually counts');
  assert.match(c, /£197,572 of long-term debt left out of this/, 'and says what it is leaving out');
  assert.match(c, /-£2,490\.00/, 'a figure that means something');
  assert.ok(!/-£200,062/.test(c), 'the mortgage no longer swamps it');

  await page.click('.switch:has(input[data-set="money.netLongTerm"])');
  await page.waitForTimeout(400);
  c = await card();
  assert.match(c, /Savings less all debt/);
  assert.match(c, /-£200,062\.08/, 'and back again when you ask for it');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.netLongTerm), true);
});

test('with no long-term debt the toggle is not offered', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.savings = { balance: 500, monthly: 50, goals: [{ id: 'g1', name: 'Holiday', cost: 1000 }] };
  data.money.debts = [{ id: 'd1', name: 'Card', type: 'Short-term', balance: 300, repayment: 50, apr: null }];
  const page = await open(t, { on: '2026-09-18', data, tab: 'money', sec: 'saving' });
  assert.equal(await page.$$eval('[data-set="money.netLongTerm"]', e => e.length), 0, 'nothing to toggle');
  assert.match((await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Savings pot')), /Savings less short-term debt.*£200\.00/);
});

test('Money is split into sections, each a screen or two', skip, async t => {
  const page = await open(t, { tab: 'money' });
  const heads = () => page.$$eval('#view .card h2', es => es.map(e => e.firstChild.textContent.trim()));
  // the answer first, then what is still to leave and the card; the settings and the pay periods folded at the bottom
  assert.deepEqual(await heads(), ['Free to spend', 'Still to leave', 'American Express'], 'Now is the default');
  assert.deepEqual(await page.$$eval('#view > .card:last-child details > summary', ss => ss.map(x => x.textContent)),
    ['The next pay periods, after bills', 'Buffer, overdraft and bill days']);
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(tall < 874 * 2.5, `Now is ${(tall / 874).toFixed(1)} screens, was 7.7 with everything stacked and 4 before the answer came first`);

  await page.click('[data-act="moneyTab"][data-v="bills"]'); await page.waitForTimeout(250);
  assert.deepEqual(await heads(), ['Bills']);
  await page.click('[data-act="moneyTab"][data-v="saving"]'); await page.waitForTimeout(250);
  assert.deepEqual(await heads(), ['Savings pot', 'Saving for', 'Debt']);
  await page.click('[data-act="moneyTab"][data-v="history"]'); await page.waitForTimeout(250);
  assert.deepEqual(await heads(), ['By year', 'Month by month']);
  assert.ok(await page.$('#chart'), 'the chart lives in History');

  // Home's shortcut lands on Now whatever section was last open
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(250);
  await page.click('[data-act="tab"][data-tab="money"][data-sec="now"]'); await page.waitForTimeout(250);
  assert.equal((await heads())[0], 'Free to spend');
});

test('the gear opens Settings: theme, PIN, backup and what is on the device', skip, async t => {
  const page = await open(t);
  assert.equal(await page.$$eval('#view .card h2', es => es.filter(e => /Settings & backup/.test(e.textContent)).length), 0,
    'Home no longer carries the settings card');
  await page.click('#settingsBtn'); await page.waitForTimeout(250);
  const heads = await page.$$eval('#view .card h2', es => es.map(e => e.firstChild.textContent.trim()));
  assert.deepEqual(heads, ['Appearance', 'PIN lock', 'Backup', 'About'], 'Bank feeds is put away until a relay is set');
  assert.ok(await page.$eval('#settingsBtn', e => e.classList.contains('on')), 'the gear shows it is open');
  assert.equal(await page.$$eval('.tabs button.on', e => e.length), 0, 'no bottom tab is lit');

  await page.click('[data-act="theme"][data-v="light"]'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'light');
  assert.equal(await page.evaluate(() => localStorage.getItem('decs-stuff-v1:theme')), 'light', 'remembered');
  await page.click('[data-act="theme"][data-v="auto"]'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), null, 'auto clears it');

  assert.match(await page.$eval('#view', e => e.textContent), /3 bills · 2 months · 1 debt · 1 house job · 1 card · 1 game/);
  assert.ok(await page.$('[data-act="export"]') && await page.$('[data-act="import"]') && await page.$('[data-act="setPin"]'));
});

test('tabbing between fields survives the redraw', skip, async t => {
  const page = await open(t, { tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  await page.focus('[data-set="money.bills.0.name"]');
  await page.keyboard.press('End');                       // focus() leaves the caret at 0; a tap would not
  await page.keyboard.type(' (flat)');
  await page.keyboard.press('Tab');                       // blur fires change -> full redraw
  await page.waitForTimeout(350);
  const active = await page.evaluate(() => (document.activeElement && document.activeElement.dataset.set) || document.activeElement.tagName);
  assert.equal(active, 'money.bills.0.category', 'focus carried on to the next field, not dropped on the body');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.bills[0].name), 'Rent (flat)', 'and the edit landed');
});

test('the chart still draws after an edit in History', skip, async t => {
  const page = await open(t, { tab: 'money', sec: 'history' });
  const drawn = () => page.evaluate(() => { const c = document.getElementById('chart'); return c && c.width > 0 && c.height > 0; });
  assert.ok(await drawn(), 'drawn on first render');
  await page.fill('[data-set="money.months.1.saved"]', '300');
  await page.dispatchEvent('[data-set="money.months.1.saved"]', 'change');
  await page.waitForTimeout(350);
  assert.ok(await drawn(), 'and again after the redraw, from the rows the view handed over');
});

test('the Pay tab keeps its payslip, board, holiday pay and settings', skip, async t => {
  const page = await open(t, { tab: 'pay' });
  const heads = await page.$$eval('#view .card h2', es => es.map(e => e.firstChild.textContent.trim()));
  assert.deepEqual(heads, ['Pay days', 'EU Holiday Pay', 'Payslip settings']);
  assert.equal(await page.$$eval('.step input', e => e.length), 2, 'overtime and Sunday steppers');
  const rows = await page.$$eval('.results .r', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim()));
  for (const label of ['Basic pay', 'Overtime pay', 'Taxable pay', 'PAYE', 'National Insurance', 'Net pay', 'Extra from overtime'])
    assert.ok(rows.some(r => r.startsWith(label)), label + ' is still shown');
  // the last two pay days and the next two; every one of them a tap away
  assert.deepEqual(await page.$$eval('.brow .d', ds => ds.map(d => d.textContent.replace(/\s/g, ' '))), ['31 Jul 2026', '28 Aug 2026', '25 Sep 2026', '23 Oct 2026']);
  assert.match(await page.$eval('.brow.nextpd', e => e.textContent.replace(/\s/g, ' ')), /25 Sep 2026/);
  await page.click('[data-act="toggle"][data-key="payAll"]'); await page.waitForTimeout(250);
  assert.ok((await page.$$('.brow')).length >= 10, 'the whole year, year by year');
  await page.click('[data-act="toggle"][data-key="payAll"]'); await page.waitForTimeout(250);
  assert.equal((await page.$$('.brow')).length, 4, 'and back to four');
  assert.equal(await page.isVisible('[data-set="pay.salary"]'), false, 'settings are folded away until opened');
  await page.click('details[data-key="yourpay"] summary'); await page.waitForTimeout(150);
  assert.equal(await page.isVisible('[data-set="pay.salary"]'), true, 'and open on a tap');
  await page.click('[data-act="hstep"][data-kind="ot"][data-d="1"]'); await page.waitForTimeout(300);
  assert.equal(await page.$eval('[data-hours="ot"]', e => e.value), '1', 'logging hours still works');
});

test('Home is a dashboard: attention items, this week, and headline tiles', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: 1000, balanceOn: '2026-09-01', overdraft: 0, amex: 900, amexBefore: false });
  data.money.bills = [
    { id: '1', name: 'Rent', category: 'Housing', amount: 780, dueDay: 1, started: '2024-01' },
    { id: '2', name: 'Council Tax', category: 'Housing', amount: 168, dueDay: 13, started: '2024-01' },
    { id: '3', name: 'Energy', category: 'Utilities', amount: 96, dueDay: 20, started: '2024-01' },
    { id: '4', name: 'Gym', category: 'Health & Fitness', amount: 32, dueDay: null, started: '2024-01' }
  ];
  data.money.savings = { balance: 400, monthly: 100, goals: [{ id: 'p1', name: 'Holiday', cost: 1000 }] };
  const page = await open(t, { on: '2026-09-09', data });   // 16 days to pay day, balance 8 days old
  const heads = await page.$$eval('#view .card h2', es => es.map(e => e.firstChild.textContent.trim()));
  assert.deepEqual(heads, ['Needs a look', 'This week', 'Saving'], 'games, jobs and cards are under More');

  const attn = await page.$$eval('.attnrow', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim()));
  assert.ok(attn.some(x => /Balance is 8 days old/.test(x)), 'stale balance flagged');
  assert.ok(attn.some(x => /One bill has no payment date/.test(x)), 'undated bill flagged');
  assert.ok(!attn.some(x => /on the card/.test(x)), 'the card is not nagged about 16 days out');

  const week = await page.$$eval('.lrow', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(week.length, 1, 'only Council Tax (Mon 14) falls in the next seven days');
  assert.match(week[0], /Council Tax/);
  assert.match(await page.$eval('#view', e => e.textContent), /1 more before pay day/);

  const tiles = await page.$$eval('.tile .cap', es => es.map(e => e.textContent));
  assert.deepEqual(tiles, ['Safe to spend', 'Next pay day', 'Saved this year', 'Savings less short-term debt']);
  assert.match(await page.$eval('.tiles', e => e.textContent), /in 16 days · Fri\s25\sSep/);
  // each figure is one tap from where it comes from
  for (const [cap, title, sec] of [['Next pay day', 'Pay', null], ['Saved this year', 'Money', 'history'], ['Savings less short-term debt', 'Money', 'saving'], ['Safe to spend', 'Money', 'now']]) {
    await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(200);
    await page.click(`.tiles.home button:has(.cap:text-is("${cap}"))`); await page.waitForTimeout(250);
    assert.equal(await page.$eval('#title', e => e.textContent), title, cap);
    if (sec) assert.equal(await page.$eval('.subnav [data-act="moneyTab"][aria-pressed="true"]', e => e.dataset.v), sec, cap);
  }
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(200);

  await page.click('.attnrow'); await page.waitForTimeout(300);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Money', 'an attention row opens the section that deals with it');
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(tall < 874 * 3, `Money/Now is ${(tall / 874).toFixed(1)} screens`);
});

test('Home stays quiet when nothing needs a look', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: 3000, balanceOn: '2026-09-09', overdraft: 0, amex: null });
  data.money.bills = [{ id: '1', name: 'Rent', category: 'Housing', amount: 780, dueDay: 1, started: '2024-01' }];
  const page = await open(t, { on: '2026-09-09', data });
  const heads = await page.$$eval('#view .card h2', es => es.map(e => e.firstChild.textContent.trim()));
  assert.ok(!heads.includes('Needs a look'), 'no attention card when there is nothing to say');
  assert.match(await page.$eval('#view', e => e.textContent), /Nothing leaves in the next seven days/);
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(tall < 874 * 2.2, `Home is ${(tall / 874).toFixed(1)} screens`);
});

/* ---------- general undo ---------- */
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')));

test('removing a bill can be undone from the toast, and redone', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money', sec: 'bills' });
  assert.ok(await page.$eval('#undoBtn', e => e.hidden), 'nothing to undo at the start');

  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  const before = await stored(page).then(x => x.money.bills);      // as the app holds them, defaults filled in
  await page.click('[data-act="delBill"][data-i="1"]'); await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);
  let s = await stored(page);
  assert.deepEqual(s.money.bills.map(b => b.name), ['Rent', 'Energy'], 'Council Tax gone');
  assert.match(await page.$eval('#toast', e => e.textContent), /Removed Council Tax/);
  assert.ok(await page.$eval('#toast', e => e.classList.contains('show') && !!e.querySelector('button[data-act="undo"]')),
    'the toast carries an Undo');
  assert.ok(await page.$eval('#undoBtn', e => !e.hidden), 'and the header shows the arrow');
  assert.equal(await page.$eval('#undoBtn', e => e.getAttribute('aria-label')), 'Undo removing Council Tax');

  await page.click('#toast button[data-act="undo"]'); await page.waitForTimeout(350);
  s = await stored(page);
  assert.deepEqual(s.money.bills, before, 'the bill is back exactly as it was, in its place');
  assert.match(await page.$eval('#toast', e => e.textContent), /Undone: removing Council Tax/);
  assert.ok(await page.$('#toast button[data-act="redo"]'), 'with a Redo');
  assert.ok(await page.$eval('#undoBtn', e => e.hidden), 'nothing left to undo');
  assert.equal(await page.$$eval('#view .erow', e => e.length), 3, 'the edit list shows all three again');

  await page.click('#toast button[data-act="redo"]'); await page.waitForTimeout(350);
  s = await stored(page);
  assert.deepEqual(s.money.bills.map(b => b.name), ['Rent', 'Energy'], 'redo removes it again');
  assert.ok(await page.$eval('#undoBtn', e => !e.hidden));
});

test('the header arrow walks back through edits, and a new change clears redo', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money' });
  await unfold(page, 'nowset');
  await page.fill('[data-set="money.buffer"]', '450');
  await page.dispatchEvent('[data-set="money.buffer"]', 'change'); await page.waitForTimeout(250);
  await page.fill('[data-set="money.overdraft"]', '500');
  await page.dispatchEvent('[data-set="money.overdraft"]', 'change'); await page.waitForTimeout(250);
  let s = await stored(page);
  assert.equal(s.money.buffer, 450); assert.equal(s.money.overdraft, 500);
  assert.equal(await page.$eval('#undoBtn', e => e.title), 'Undo changing Overdraft limit', 'named after the field');

  await page.click('#undoBtn'); await page.waitForTimeout(350);
  s = await stored(page);
  assert.equal(s.money.overdraft, 0, 'the last edit first');
  assert.equal(s.money.buffer, 450, 'the one before it stays');
  assert.equal(await page.$eval('[data-set="money.overdraft"]', e => e.value), '0', 'the field shows it');
  assert.equal(await page.$eval('#undoBtn', e => e.title), 'Undo changing Buffer to keep back');

  await page.click('#undoBtn'); await page.waitForTimeout(350);
  s = await stored(page);
  assert.equal(s.money.buffer, 300, 'back to the start');
  assert.ok(await page.$eval('#undoBtn', e => e.hidden));

  // redo is there, until something new happens
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).money.buffer, 450, 'Ctrl+Shift+Z redoes');
  await page.fill('[data-set="money.buffer"]', '475');
  await page.dispatchEvent('[data-set="money.buffer"]', 'change'); await page.waitForTimeout(250);
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).money.buffer, 475, 'a new edit throws the old redo away');
});

test('Ctrl+Z undoes outside a field and is left to the browser inside one', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money', sec: 'saving' });
  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(250);
  await page.click('[data-act="delDebt"][data-i="0"]'); await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).money.debts.length, 0, 'debt removed');

  await page.click('[data-act="addGoal"]'); await page.waitForTimeout(300);
  await page.focus('[data-set="money.savings.goals.0.name"]');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  let s = await stored(page);
  assert.equal(s.money.savings.goals.length, 1, 'inside a text field Ctrl+Z is not the app\'s');
  assert.equal(s.money.debts.length, 0);

  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+z'); await page.waitForTimeout(350);
  s = await stored(page);
  assert.equal(s.money.savings.goals.length, 0, 'the added thing goes first');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(350);
  s = await stored(page);
  assert.equal(s.money.debts.length, 1, 'then the removed debt comes back');
  assert.equal(s.money.debts[0].name, 'Card');
});

test('a reset and a restored backup can both be undone', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)) });
  await page.click('#settingsBtn'); await page.waitForTimeout(250);
  await page.click('[data-act="reset"]'); await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(400);
  let s = await stored(page);
  assert.equal(s.money.bills.length, 0, 'cleared');
  assert.ok(await page.$('#toast button[data-act="undo"]'), 'the reset toast offers Undo');
  await page.click('#toast button[data-act="undo"]'); await page.waitForTimeout(400);
  s = await stored(page);
  assert.equal(s.money.bills.length, 3, 'everything back');
  assert.equal(s.games[0].game, 'DOOM 64');

  const other = JSON.parse(JSON.stringify(SAMPLE));
  other.money.bills = [{ id: '9', name: 'Gym', category: 'Other', amount: 30, dueDay: 5, started: '2024-01' }];
  await page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(other)) });
  await page.waitForTimeout(500);
  s = await stored(page);
  assert.deepEqual(s.money.bills.map(b => b.name), ['Gym'], 'restored over the top');
  assert.match(await page.$eval('#toast', e => e.textContent), /Backup restored/);
  await page.click('#toast button[data-act="undo"]'); await page.waitForTimeout(400);
  s = await stored(page);
  assert.deepEqual(s.money.bills.map(b => b.name), ['Rent', 'Council Tax', 'Energy'], 'and the wrong file is undone');
});

test('undo goes back to where the change was made', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'games' });
  await page.click('[data-act="delGame"][data-id="g1"]'); await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).games.length, 0);
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(250);
  assert.equal(await page.$eval('#title', e => e.textContent), "Dec's Tracker", 'on Home');
  await page.click('#undoBtn'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).games.length, 1, 'game back');
  assert.equal(await page.$eval('#title', e => e.textContent), 'Games', 'shown where it came back');
  assert.match(await page.$eval('#view', e => e.textContent), /DOOM 64/);
});

test('the history lives in memory only', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'lists' });
  await page.click('[data-act="tick"]'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).classic[0].have, false, 'unticked');
  assert.ok(await page.$eval('#undoBtn', e => !e.hidden));
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).sort()), ['decs-stuff-v1'], 'nothing else is written');
  await page.reload(); await page.waitForSelector('#view .card', { timeout: 5000 });
  assert.ok(await page.$eval('#undoBtn', e => e.hidden), 'a fresh load starts with nothing to undo');
  assert.equal((await stored(page)).classic[0].have, false, 'the change itself was saved');
});

test('a no-op change leaves nothing to undo', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money' });
  await unfold(page, 'nowset');
  await page.fill('[data-set="money.buffer"]', '300');                 // same as before
  await page.dispatchEvent('[data-set="money.buffer"]', 'change'); await page.waitForTimeout(250);
  assert.ok(await page.$eval('#undoBtn', e => e.hidden));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(250);
  assert.equal((await stored(page)).money.buffer, 300);
});

test('the AMEX undo and the general undo agree', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.money, { balance: 1000, balanceOn: '2026-09-09', amex: 250, amexBefore: false, amexUndo: null });
  const page = await open(t, { data, tab: 'money' });
  await page.click('[data-act="amexClear"]'); await page.waitForTimeout(400);
  let m = (await stored(page)).money;
  assert.equal(m.balanceAdj, -250); assert.equal(m.amex, 0); assert.ok(m.amexUndo);
  await page.click('#undoBtn'); await page.waitForTimeout(400);
  m = (await stored(page)).money;
  assert.equal(m.balanceAdj, 0, 'general undo reverses Pay now');
  assert.equal(m.balance, 1000);
  assert.equal(m.amex, 250);
  assert.equal(m.amexUndo, null, 'and the card\'s own undo is not left dangling');
  assert.equal(await page.$$eval('[data-act="amexUndo"]', e => e.length), 0);
});

test('the highlighted pay day lines up with every other row', skip, async t => {
  const page = await open(t, { tab: 'pay' });
  const rows = await page.$$eval('.board .brow', rs => rs.map(r => ({
    next: r.classList.contains('nextpd'),
    left: Math.round(r.getBoundingClientRect().left), right: Math.round(r.getBoundingClientRect().right),
    date: Math.round(r.querySelector('.bl').getBoundingClientRect().left),
    hours: Math.round(r.querySelector('.h').getBoundingClientRect().left),
    amount: Math.round(r.querySelector('.n').getBoundingClientRect().right)
  })));
  assert.ok(rows.length > 3, 'the board has rows');
  const hot = rows.filter(r => r.next);
  assert.equal(hot.length, 1, 'exactly one next pay day');
  const plain = rows.find(r => !r.next);

  // the three columns must start and end in the same place on every row
  rows.forEach(r => {
    assert.equal(r.date, plain.date, 'date column');
    assert.equal(r.hours, plain.hours, 'hours column');
    assert.equal(r.amount, plain.amount, 'amount column');
  });
  // and the highlight bleeds the same distance either side rather than sliding across
  const bleedL = plain.left - hot[0].left, bleedR = hot[0].right - plain.right;
  assert.ok(bleedL > 0, 'the highlight reaches past the row on the left');
  assert.equal(bleedL, bleedR, 'by the same amount on the right');
});

/* ---------- spending, backups, durable storage ---------- */
test('retyping the balance works out what was actually spent', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [];                                   // keep the arithmetic plain
  Object.assign(data.money, { balance: 1200, balanceOn: '2026-09-02', buffer: 0,
    balanceLog: [{ on: '2026-09-02', balance: 1200, adj: 0 }] });
  const page = await open(t, { on: '2026-09-09', data, tab: 'money' });
  const card = async () => (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Day-to-day spending'));
  assert.match(await card(), /retype the balance/i, 'one reading is not enough to compare');

  await page.fill('[data-set="money.balance"]', '850');
  await page.dispatchEvent('[data-set="money.balance"]', 'change');
  await page.waitForTimeout(350);
  let log = await stored(page).then(s => s.money.balanceLog);
  assert.equal(log.length, 2, 'the reading is logged');
  assert.deepEqual(log[1], { on: '2026-09-09', balance: 850, adj: 0 });
  let c = await card();
  assert.match(c, /£350\.00/, '£1,200 down to £850 with no bills in between');
  assert.match(c, /£50\.00 a day/, 'over the seven days');

  // correcting it an hour later replaces the reading rather than inventing a window
  await page.fill('[data-set="money.balance"]', '900');
  await page.dispatchEvent('[data-set="money.balance"]', 'change');
  await page.waitForTimeout(350);
  log = await stored(page).then(s => s.money.balanceLog);
  assert.equal(log.length, 2, 'still two readings');
  assert.equal(log[1].balance, 900);
  assert.match(await card(), /£300\.00/, 'and the figure follows the correction');
});

test('clearing the card is not counted as a day of spending', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [];
  Object.assign(data.money, { balance: 1200, balanceOn: '2026-09-02', buffer: 0, amex: 300, amexBefore: false,
    balanceLog: [{ on: '2026-09-02', balance: 1200, adj: 0 }] });
  const page = await open(t, { on: '2026-09-09', data, tab: 'money' });
  await page.click('[data-act="amexClear"]');
  await page.waitForTimeout(400);
  let m = await stored(page).then(s => s.money);
  assert.equal(m.balanceAdj, -300, 'the card came off the balance');
  assert.equal(m.balanceLog.length, 1, 'but that is not a reading off the bank, so nothing is logged');

  // the undo leaves the log exactly as it was
  await page.click('[data-act="amexUndo"]'); await page.waitForTimeout(400);
  m = await stored(page).then(s => s.money);
  assert.equal(m.balanceAdj, 0);
  assert.deepEqual(m.balanceLog, [{ on: '2026-09-02', balance: 1200, adj: 0 }]);

  // pay it again, then check the bank: the reading takes the £300 with it
  await page.click('[data-act="amexClear"]'); await page.waitForTimeout(400);
  await page.fill('[data-set="money.balance"]', '900');
  await page.dispatchEvent('[data-set="money.balance"]', 'change'); await page.waitForTimeout(400);
  m = await stored(page).then(s => s.money);
  assert.deepEqual(m.balanceLog[1], { on: '2026-09-09', balance: 900, adj: -300 }, 'logged with what the app took off');
  assert.equal(m.balanceAdj, 0, 'handed over to the reading');
  const card = (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Day-to-day spending'));
  assert.match(card, /£0\.00 spent/, 'the £300 is explained, so nothing reads as spending');
});

test('Pay now takes the card off the balance as it stands today', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: 'r', name: 'Rent', category: 'Housing', amount: 780, dueDay: 21, started: '2024-01' }];
  Object.assign(data.money, { balance: 1000, balanceOn: '2026-09-20', buffer: 0, amex: 100, amexBefore: false,
    balanceLog: [{ on: '2026-09-20', balance: 1000, adj: 0 }] });
  const page = await open(t, { on: '2026-09-24', data, tab: 'money' });
  await page.click('[data-act="amexClear"]'); await page.waitForTimeout(400);
  const res = await page.$eval(WORKING, e => e.textContent.replace(/\s+/g, ' '));
  assert.match(res, /Estimated balance today\s*£120\.00/, '£1,000, less the £780 rent since, less the £100 card');
  assert.match(await page.$eval('#view', e => e.textContent.replace(/\s+/g, ' ')),
    /Carried forward from the £1,000\.00 you entered on 20 Sep 2026, less £780\.00 of bills, less £100\.00 paid off the card with Pay now since/);
  const m = (await stored(page)).money;
  assert.equal(m.balanceOn, '2026-09-20', 'the bank has not been checked, so the balance is still that old');
});

test('flipping an old balance negative corrects that reading, not today\'s', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: 'e', name: 'Energy', category: 'Utilities', amount: 120.5, dueDay: 20, started: '2024-01' }];
  Object.assign(data.money, { balance: 611.26, balanceOn: '2026-09-16', buffer: 0, overdraft: 2000,
    balanceLog: [{ on: '2026-09-16', balance: 611.26, adj: 0 }] });
  const page = await open(t, { on: '2026-09-24', data, tab: 'money' });
  await page.click('.signed .sgn'); await page.waitForTimeout(400);
  const m = (await stored(page)).money;
  assert.equal(m.balance, -611.26);
  assert.equal(m.balanceOn, '2026-09-16', 'still the day it was read');
  assert.deepEqual(m.balanceLog, [{ on: '2026-09-16', balance: -611.26, adj: 0 }], 'and that day\'s reading follows');
  assert.match(await page.$eval(WORKING, e => e.textContent.replace(/\s+/g, ' ')),
    /Estimated balance today\s*-£731\.76/, 'the bill since still comes off');
});

test('Home asks for a backup, and downloading one dates it', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.backupOn = null;
  const page = await open(t, { on: '2026-09-09', data });
  page.on('download', d => d.delete().catch(() => { }));
  assert.match(await page.$eval('#view', e => e.textContent), /No backup yet/);

  await page.click('.attnrow:has-text("No backup yet")');
  await page.waitForTimeout(300);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Settings', 'the row opens the place that deals with it');
  assert.match(await page.$eval('#view', e => e.textContent), /You haven't downloaded one yet/);

  await page.click('[data-act="export"]');
  await page.waitForTimeout(500);
  assert.equal(await stored(page).then(s => s.backupOn), '2026-09-09', 'dated');
  assert.match(await page.$eval('#view', e => e.textContent), /Last backup.*today/);
  assert.ok(await page.$eval('#undoBtn', e => e.hidden), 'downloading a backup is not an edit to undo');

  await page.click('.tabs button[data-tab="home"]');
  await page.waitForTimeout(250);
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /No backup yet/, 'and the nudge goes');
});

test('a stale backup is nudged, a recent one is not', skip, async t => {
  const old = JSON.parse(JSON.stringify(SAMPLE));
  old.backupOn = '2026-07-01';
  let page = await open(t, { on: '2026-09-09', data: old });
  assert.match(await page.$eval('#view', e => e.textContent), /Last backup was 70 days ago/);

  const fresh = JSON.parse(JSON.stringify(SAMPLE));
  fresh.backupOn = '2026-08-25';
  page = await open(t, { on: '2026-09-09', data: fresh });
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /Last backup was/, '15 days is not worth a nag');
});

test('the app asks the browser to keep the data', skip, async t => {
  const page = await open(t, { tab: null });
  const asked = await page.evaluate(() => typeof navigator.storage?.persist === 'function');
  await page.click('#settingsBtn');
  await page.waitForTimeout(400);
  const about = (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('About'));
  assert.match(about, /Storage/, 'Settings says where the data stands');
  if (asked) assert.match(about, /permanent|may clear this/, 'and what the browser said');
});




test('Home shows the next thing you are saving for, and no buttons', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.savings = { balance: 2000, monthly: 150, goals: [
    { id: 'g1', name: 'Omega Seamaster', cost: 5600, got: null, paid: null },
    { id: 'g2', name: 'Holiday', cost: 800, got: null, paid: null } ] };
  const page = await open(t, { on: '2026-09-18', data });
  const card = (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Saving'));
  assert.match(card, /£2,000 in the pot/);
  assert.match(card, /Omega Seamaster/, 'the next one out of reach, not one already covered');
  assert.doesNotMatch(card, /Holiday/);
  assert.equal(await page.$$eval('[data-act="goalGot"], [data-act="savMove"]', e => e.length), 0,
    'the dashboard is for reading');
  await page.click('[data-act="tab"][data-tab="money"][data-sec="saving"]');
  await page.waitForTimeout(300);
  assert.ok(await page.$('[data-act="goalGot"]'), 'the buttons live where the savings do');
});

test('a bill can be paused for the months it is not paid', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: '1', name: 'Council Tax', category: 'Housing', amount: 168, dueDay: 13, started: '2024-01' }];
  const page = await open(t, { on: '2026-09-09', data, tab: 'money', sec: 'bills' });
  const bill = () => stored(page).then(s => s.money.bills[0]);
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  assert.equal(await page.$$eval('.months button', bs => bs.length), 12, 'all twelve months are offered');
  assert.equal(await page.$$eval('.months button.off', bs => bs.length), 0, 'none off to start with');

  await page.click('[data-act="billSkip"][data-i="0"][data-m="2"]'); await page.waitForTimeout(300);
  await page.click('[data-act="billSkip"][data-i="0"][data-m="3"]'); await page.waitForTimeout(300);
  assert.deepEqual((await bill()).skip, [2, 3]);
  assert.deepEqual(await page.$$eval('.months button.off', bs => bs.map(b => b.textContent)), ['Feb', 'Mar']);
  assert.equal(await page.$eval('.months button[data-m="2"]', b => b.getAttribute('aria-pressed')), 'false');

  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(300);
  const card = (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Council Tax'));
  assert.match(card, /10 months a year/);
  assert.match(card, /£1,680 a year/, 'ten payments, not twelve');

  // and it is genuinely out of the cash flow in the months it is not paid
  const year = await page.evaluate(() => {
    const b = S.money.bills[0], opt = { shift: S.money.dueShift, bankHols: !!S.money.bankHols };
    return C.MON.map((n, k) => C.billDates(b, `2027-${String(k + 1).padStart(2, '0')}-01`,
      `2027-${String(k + 1).padStart(2, '0')}-28`, opt).length);
  });
  assert.deepEqual(year, [1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1], 'no payment falls in February or March');

  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  await page.click('[data-act="billSkip"][data-i="0"][data-m="2"]'); await page.waitForTimeout(300);
  assert.deepEqual((await bill()).skip, [3], 'tapping it again turns it back on');
  await page.click('#undoBtn'); await page.waitForTimeout(350);
  assert.deepEqual((await bill()).skip, [2, 3], 'and undo covers it');
});

test('a debt balance is typed once and carries itself forward', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: 'b1', name: 'Credit cards', category: 'Debt', amount: null, dueDay: 5, started: '2024-01', link: 'Short-term' }];
  data.money.debts = [{ id: 'd1', name: 'Lloyds', type: 'Short-term', balance: 1850, repayment: 200, apr: 0.219, balanceOn: null }];
  const page = await open(t, { on: '2026-06-05', data, tab: 'money', sec: 'saving' });
  const card = async () => (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Total owed'));
  assert.match(await card(), /Lloyds.*£1,850\.00/, 'no date yet, so it is taken as read');

  // retyping the balance stamps the day it was true
  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(250);
  await page.fill('[data-set="money.debts.0.balance"]', '1850');
  await page.dispatchEvent('[data-set="money.debts.0.balance"]', 'change'); await page.waitForTimeout(350);
  assert.equal(await stored(page).then(s => s.money.debts[0].balanceOn), '2026-06-05');

  // three months on, three £200 payments have gone and interest has been added
  const later = await open(t, { on: '2026-09-19', data: await stored(page), tab: 'money', sec: 'saving' });
  const c = (await later.$$eval('#view .card', cs => cs.map(x => x.textContent.replace(/\s+/g, ' '))))
    .find(x => x.includes('Total owed'));
  assert.match(c, /£1,342\.13/, '£600 paid, £92.13 of interest');
  assert.match(c, /From £1,850 on 05 Jun/, 'with the figure you typed kept underneath');
  assert.match(c, /Total owed.*£1,342\.13/, 'and the total follows it');
  assert.equal(await later.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.debts[0].balance), 1850,
    'the typed figure itself is never quietly rewritten');
});

test('a bill that changes price once a year asks to be checked', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: '1', name: 'Council Tax', category: 'Housing', amount: 168, dueDay: 13,
    started: '2024-01', skip: [2, 3], review: 4, reviewedOn: null }];
  const page = await open(t, { on: '2027-04-02', data });
  const bill = () => stored(page).then(s => s.money.bills[0]);
  assert.match(await page.$eval('#view', e => e.textContent), /Council Tax changes in Apr/);
  assert.match(await page.$eval('#view', e => e.textContent), /still down as £168\.00/);

  await page.click('.attnrow:has-text("Council Tax changes in Apr")'); await page.waitForTimeout(300);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Money');
  assert.match(await page.$eval('#view', e => e.textContent), /Check what it has gone to/);

  // saying it has not moved settles it for the year
  await page.click('[data-act="billChecked"][data-id="1"]'); await page.waitForTimeout(350);
  assert.equal((await bill()).reviewedOn, '2027-04');
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /Check what it has gone to/, 'and the nudge goes');
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(250);
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /changes in Apr/);

  await page.click('#undoBtn'); await page.waitForTimeout(350);
  assert.equal((await bill()).reviewedOn, null, 'undo puts the question back');
});

test('typing the new price answers the yearly check on its own', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: '1', name: 'Council Tax', category: 'Housing', amount: 168, dueDay: 13,
    started: '2024-01', review: 4, reviewedOn: null }];
  const page = await open(t, { on: '2027-04-02', data, tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  assert.equal(await page.$eval('[data-set="money.bills.0.review"]', e => e.value), '4', 'the month is on the bill');

  await page.fill('[data-set="money.bills.0.amount"]', '176');
  await page.dispatchEvent('[data-set="money.bills.0.amount"]', 'change'); await page.waitForTimeout(350);
  await page.click('#dlgForm button[value="ok"]');                  // keep the old price in the history
  await page.waitForTimeout(400);
  // fill() fires change and so does the dispatch, so a second prompt can queue up
  while (await page.$eval('#dlg', e => e.open)) {
    await page.click('#dlgForm button[value="cancel"]'); await page.waitForTimeout(300);
  }
  const bills = await stored(page).then(s => s.money.bills);
  assert.equal(bills[0].reviewedOn, '2027-04', 'a new price is an answer');
  assert.equal(bills[1].amount, 176, 'and the history still splits the old price off');
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(300);
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /Check what it has gone to/);
});

test('the mortgage shows what interest did to it, not just the repayment', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.debts = [{ id: 'd3', name: 'Mortgage', type: 'Long-term', balance: 197572.08,
    repayment: 958.41, apr: 0.041, balanceOn: '2027-01-10', rateEnds: '2029-01' }];
  const page = await open(t, { on: '2027-04-10', data, tab: 'money', sec: 'saving' });
  const card = async () => (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Total owed'));
  const c = await card();
  assert.match(c, /£196,719\.06/, 'three payments and three months of interest');
  assert.match(c, /From £197,572 on 10 Jan/, 'where it was carried from');
  assert.match(c, /£2,022 interest/, 'and what interest did, on the row');
  assert.match(c, /Expected clear/, 'with the date it should be gone by');
  assert.ok(!/£194,696/.test(c), 'never the full repayment coming off');
  assert.doesNotMatch(c, /no APR/, 'the rate is set, so nothing to warn about');
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /fixed rate ended/, 'the fix still has years to run');
});

test('a debt carried with no APR says so loudly', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.debts = [{ id: 'd3', name: 'Mortgage', type: 'Long-term', balance: 197572.08,
    repayment: 958.41, apr: null, balanceOn: '2027-01-10' }];
  const page = await open(t, { on: '2027-04-10', data });
  assert.match(await page.$eval('#view', e => e.textContent), /Mortgage has no APR/, 'flagged on Home');

  await page.click('.attnrow:has-text("has no APR")'); await page.waitForTimeout(300);
  assert.match(await page.$eval('#view', e => e.textContent), /type 0 for a genuine 0% deal/);
  assert.match(await page.$eval('#view', e => e.textContent), /no APR set/, 'and on the row itself');

  // putting the rate in settles it and changes the figure
  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(250);
  await page.fill('[data-set="money.debts.0.apr"]', '4.1');
  await page.dispatchEvent('[data-set="money.debts.0.apr"]', 'change'); await page.waitForTimeout(350);
  assert.equal(await stored(page).then(s => s.money.debts[0].apr), 0.041);
  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(300);
  const c = (await page.$$eval('#view .card', cs => cs.map(x => x.textContent.replace(/\s+/g, ' '))))
    .find(x => x.includes('Total owed'));
  assert.doesNotMatch(c, /no APR/);
  assert.match(c, /£196,719\.06/, 'and the balance is the honest one');
});

test('a fixed rate running out asks for the new one', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.debts = [{ id: 'd3', name: 'Mortgage', type: 'Long-term', balance: 197572.08,
    repayment: 958.41, apr: 0.041, balanceOn: '2027-09-01', rateEnds: '2027-09' }];
  const page = await open(t, { on: '2027-09-20', data });
  assert.match(await page.$eval('#view', e => e.textContent), /fixed rate ended Sep\s2027/);
  assert.match(await page.$eval('#view', e => e.textContent), /still assume 4\.1%/, 'the real rate, not 4% rounded');

  await page.click('.attnrow:has-text("fixed rate ended")'); await page.waitForTimeout(300);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Money');
  assert.match(await page.$eval('#view', e => e.textContent), /Put the new rate and the balance off your statement in/);

  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(250);
  assert.equal(await page.$eval('[data-set="money.debts.0.rateEnds"]', e => e.value), '2027-09', 'the end month is editable');
  await page.fill('[data-set="money.debts.0.apr"]', '5.3');
  await page.dispatchEvent('[data-set="money.debts.0.apr"]', 'change'); await page.waitForTimeout(350);
  const d = await stored(page).then(s => s.money.debts[0]);
  assert.equal(d.apr, 0.053, 'the new rate is in');
  assert.equal(d.rateEnds, null, 'and the old reminder is cleared, ready for the next end date');

  await page.fill('[data-set="money.debts.0.rateEnds"]', '2029-09');
  await page.dispatchEvent('[data-set="money.debts.0.rateEnds"]', 'change'); await page.waitForTimeout(350);
  assert.equal(await stored(page).then(s => s.money.debts[0].rateEnds), '2029-09', 'the next fix is recorded');
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(250);
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /fixed rate ended/);
});

test('on pay day the money is there from midnight, not the next morning', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [];
  Object.assign(data.money, { balance: 400, balanceOn: '2026-09-20', buffer: 0, overdraft: 0, amex: null });
  const free = p => p.$eval('.flowhero .amt', e => e.textContent);

  const eve = await open(t, { on: '2026-09-24', data, tab: 'money' });
  assert.equal(await free(eve), '£400.00', 'the night before, the pay is still to come');
  assert.match(await eve.$eval('#sub', e => e.textContent), /1 day to pay day/);

  const day = await open(t, { on: '2026-09-25', data, tab: 'money' });
  assert.equal(await free(day), '£2,945.35', 'pay day itself, and it has landed');
  assert.match(await day.$eval('#sub', e => e.textContent), /28 days to pay day/, 'counting to the next one');
  assert.match(await day.$eval('#view', e => e.textContent), /Pay day has been since you typed this/,
    'with the nudge to check the bank and retype it');

  const after = await open(t, { on: '2026-09-26', data, tab: 'money' });
  assert.equal(await free(after), '£2,945.35', 'the day after adds nothing new');
});

test('on pay day the board marks it paid and moves NEXT on', skip, async t => {
  const page = await open(t, { on: '2026-09-25', data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'pay' });
  const rows = await page.$$eval('.board .brow', rs => rs.map(r => ({
    date: r.querySelector('.d').textContent.replace(/\s/g, ' ').trim(), past: r.classList.contains('past'),
    next: r.classList.contains('nextpd'), chip: !!r.querySelector('.tag') })));
  const today = rows.find(r => /25 Sep 2026/.test(r.date));
  assert.equal(today.past, true, 'today reads as paid');
  assert.equal(today.next, false);
  assert.equal(today.chip, false, 'and carries no NEXT chip');
  const upcoming = rows.find(r => r.next);
  assert.equal(upcoming.date, '23 Oct 2026', 'NEXT is the one four weeks out');
  assert.equal(upcoming.chip, true);
  assert.match(await page.$eval('#view .eyebrow', e => e.textContent), /Next pay day/);
  assert.equal(await page.$eval('#view .payhead .big', e => e.textContent.replace(/\s/g, ' ')), '23 Oct 2026',
    'and the payslip card is already showing the next one');
});

test('typing the net off your payslip takes over from the projection', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [];
  Object.assign(data.money, { balance: 400, balanceOn: '2026-09-20', buffer: 0, overdraft: 0, amex: null });
  const page = await open(t, { on: '2026-09-22', data, tab: 'pay' });   // payslip in hand, three days early
  const card = async () => (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' '))))
    .find(c => c.includes('Net pay'));

  assert.match(await card(), /Net pay \(projected\).*£2,545\.35/);
  assert.equal(await page.$eval('[data-set="pay.actual.2026-09-25"]', e => e.placeholder), '2545.35',
    'the projection is the placeholder, so you can see what it reckoned');

  await page.fill('[data-set="pay.actual.2026-09-25"]', '2563.09');
  await page.dispatchEvent('[data-set="pay.actual.2026-09-25"]', 'change');
  await page.waitForTimeout(350);
  assert.equal(await stored(page).then(s => s.pay.actual['2026-09-25']), 2563.09);
  let c = await card();
  assert.match(c, /Net pay \(your payslip\).*£2,563\.09/);
  assert.match(c, /Projected was.*£2,545\.35.*£17\.74 under the payslip/);
  assert.match(c, /Basic pay£3,159\.12/, 'the breakdown is left as it was worked out');
  assert.match(c, /PAYE-£438\.40/, 'tax and NI still explain the projection');
  assert.match(await page.$eval('#view', e => e.textContent), /1 pay day came off a payslip/);

  // it is what the cash flow spends, before the money has even landed
  await page.click('.tabs button[data-tab="money"]'); await page.waitForTimeout(300);
  assert.match(await page.$eval('#view', e => e.textContent), /£2,563\.09/, 'shown as the pay still to come');
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(300);
  assert.match(await page.$eval('.tiles', e => e.textContent), /£2,563/, 'and on the Next pay day tile');

  // clearing it hands the pay day back to the projection
  await page.click('.tabs button[data-tab="pay"]'); await page.waitForTimeout(300);
  await page.fill('[data-set="pay.actual.2026-09-25"]', '');
  await page.dispatchEvent('[data-set="pay.actual.2026-09-25"]', 'change');
  await page.waitForTimeout(350);
  assert.equal(await stored(page).then(s => s.pay.actual['2026-09-25']), null);
  assert.match(await card(), /Net pay \(projected\).*£2,545\.35/);
});

test('a pay day off a payslip is marked as such on the board', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.actual = { '2026-09-25': 2563.09 };
  const page = await open(t, { on: '2026-09-22', data, tab: 'pay' });
  const row = (await page.$$eval('.board .brow', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim())))
    .find(x => /25 Sep 2026/.test(x));
  assert.match(row, /off your payslip/, 'so a real figure is never mistaken for a guess');
  assert.match(row, /£2,563/);
  const other = (await page.$$eval('.board .brow', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim())))
    .find(x => /23 Oct 2026/.test(x));
  assert.doesNotMatch(other, /off your payslip/, 'the ones still projected are not');
});

test('Home reminds you to put the payslip figure in, and lands you on it', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  const page = await open(t, { on: '2026-09-22', data });                // three days before pay day
  assert.match(await page.$eval('#view', e => e.textContent), /Payslip for 25\sSep should be out/);
  assert.match(await page.$eval('#view', e => e.textContent), /Pay day is in 3 days/);

  await page.click('.attnrow:has-text("Payslip for")'); await page.waitForTimeout(350);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Pay', 'straight to the Pay tab');
  assert.equal(await page.$eval('#view .payhead .big', e => e.textContent.replace(/\s/g, ' ')), '25 Sep 2026',
    'with that pay day already picked, so the box is right there');

  await page.fill('[data-set="pay.actual.2026-09-25"]', '2563.09');
  await page.dispatchEvent('[data-set="pay.actual.2026-09-25"]', 'change');
  await page.waitForTimeout(350);
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(300);
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /Payslip for/, 'and the reminder goes');
});

test('the reminder covers a pay day that went by without one', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  const page = await open(t, { on: '2026-09-27', data });                // two days after pay day
  assert.match(await page.$eval('#view', e => e.textContent), /Payslip for 25\sSep\./);
  assert.match(await page.$eval('#view', e => e.textContent), /Paid 2 days ago and still on the projection/);

  const gone = await open(t, { on: '2026-10-05', data });                // well past it
  assert.doesNotMatch(await gone.$eval('#view', e => e.textContent), /Payslip for/, 'it does not nag forever');
});

test('how early the payslip lands is a setting', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.payslipLead = 7;
  const page = await open(t, { on: '2026-09-19', data });                // six days out
  assert.match(await page.$eval('#view', e => e.textContent), /Payslip for 25\sSep should be out/);
  await page.click('.tabs button[data-tab="pay"]'); await page.waitForTimeout(300);
  assert.equal(await page.$eval('[data-set="pay.payslipLead"]', e => e.value), '7', 'and it is editable');
});

test('the payslip card sits together properly', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.actual = { '2026-09-25': 2563.09 };
  const page = await open(t, { on: '2026-09-22', data, tab: 'pay' });
  const geo = await page.evaluate(() => {
    const card = document.querySelector('#view .card'), cb = card.getBoundingClientRect();
    const row = [...card.querySelectorAll('.results .r')].find(r => /Projected was/.test(r.textContent));
    const note = row.querySelector('small').getBoundingClientRect();
    const num = row.querySelector('.num').getBoundingClientRect();
    const extra = card.querySelector('.r.extra').getBoundingClientRect();
    const label = [...card.querySelectorAll('.field label')].find(l => /Payslip net pay/.test(l.textContent));
    return {
      noteTop: Math.round(note.top), numTop: Math.round(num.top),
      noteRight: Math.round(note.right), numRight: Math.round(num.right),
      cardBottom: Math.round(cb.bottom), cardLeft: Math.round(cb.left), cardRight: Math.round(cb.right),
      extraBottom: Math.round(extra.bottom), extraLeft: Math.round(extra.left), extraRight: Math.round(extra.right),
      labelHeight: Math.round(label.getBoundingClientRect().height),
      lastChild: card.lastElementChild.contains(card.querySelector('.r.extra'))
    };
  });
  // the difference belongs under the figure, not run on the end of it
  assert.ok(geo.noteTop > geo.numTop, 'the note is on its own line');
  assert.equal(geo.noteRight, geo.numRight, 'and lines up with the figure above it');
  // the green block rounds off the card, so it has to stay the last thing in it
  assert.equal(geo.lastChild, true);
  assert.equal(geo.cardBottom - geo.extraBottom, 1, 'flush to the bottom, inside the card border');
  assert.equal(geo.extraLeft - geo.cardLeft, 1, 'and bleeding to both edges');
  assert.equal(geo.cardRight - geo.extraRight, 1);
  assert.ok(geo.labelHeight < 24, `the field label fits one line (${geo.labelHeight}px)`);
});

test('bills line their amounts up, and say the extra on a line of its own', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [
    { id: 'c', name: 'Council Tax', category: 'Housing', amount: 180, dueDay: 15, started: '2024-01', skip: [2, 3] },
    { id: 'w', name: 'Water', category: 'Utilities', amount: 61.8, dueDay: 15, started: '2024-01' },
    { id: 'e', name: 'EE Device', category: 'Phone', amount: 34.5, dueDay: 21, started: '2025-04', ended: '2027-03' }];
  const page = await open(t, { on: '2026-09-26', data, tab: 'money', sec: 'bills' });
  const rows = await page.$$eval('#view .card .row', rs => rs.filter(r => r.querySelector('.num') && r.querySelector('b'))
    .map(r => ({ name: r.querySelector('b').textContent.trim(), right: Math.round(r.querySelector('.num').getBoundingClientRect().right),
      amountLines: r.querySelector('.num').children.length, text: r.textContent.replace(/\s+/g, ' ') })));
  const billRows = rows.filter(r => ['Council Tax', 'Water', 'EE Device'].includes(r.name));
  assert.equal(new Set(billRows.map(r => r.right)).size, 1, 'every amount ends in the same place');
  assert.ok(billRows.every(r => r.amountLines === 0), 'one figure per row, nothing stacked under it');
  assert.match(billRows[0].text, /paid 10 months a year, £1,800 a year/);
  assert.match(billRows[2].text, /6 payments left, last in Mar 2027/);

  // and the category bars run the full width whatever the figure beside them
  const widths = await page.$$eval('#view .card .prow > .bar', bs => bs.map(b => Math.round(b.getBoundingClientRect().width)));
  assert.ok(widths.length > 1);
  assert.equal(new Set(widths).size, 1, `bars all one width, got ${[...new Set(widths)].join(', ')}`);
});

test('a debt says when it is expected to clear, and every line fits', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: 'cc', name: 'Credit cards', category: 'Debt', amount: null, dueDay: 5, started: '2024-01', link: 'Short-term' }];
  data.money.debts = [
    { id: 'd1', name: 'Barclaycard', type: 'Short-term', balance: 1000, repayment: 200, apr: 0.219 },
    { id: 'd3', name: 'Mortgage', type: 'Long-term', balance: 197572.08, repayment: 958.41, apr: 0.041 }];
  const page = await open(t, { on: '2026-09-26', data, tab: 'money', sec: 'saving' });
  assert.deepEqual(await stored(page).then(s => s.money.debts.map(d => d.balanceOn)), ['2026-09-26', '2026-09-26'],
    'debts entered before dates were kept start carrying from today');
  const card = (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' ')))).find(c => c.includes('Total owed'));
  assert.match(card, /Barclaycard.*Expected clear Mar\s2027/);
  assert.match(card, /6 payments left/);
  const wraps = await page.$$eval('#view .card:has(h2:text-is("Debt")) .row small, #view .card:has(h2:text-is("Debt")) .row .num .small', ss => ss
    .map(s => ({ t: s.textContent.trim(), n: Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)) }))
    .filter(x => x.n > 1));
  assert.deepEqual(wraps, [], 'no debt line wraps');

  // the linked bill follows it, and knows when it stops
  await page.click('[data-act="moneyTab"][data-v="bills"]'); await page.waitForTimeout(300);
  assert.match(await page.$eval('#view', e => e.textContent), /follows your short-term debt repayments, last one clears Mar\s2027/);
});

test('changing the price of a bill with a known end keeps the end', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: 'e', name: 'EE Device', category: 'Phone', amount: 34.5, dueDay: 21, started: '2025-04', ended: '2027-03' }];
  const page = await open(t, { on: '2026-09-26', data, tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  assert.match(await page.$eval('#view', e => e.textContent), /Last payment \(blank = ongoing\)/);
  await page.fill('[data-set="money.bills.0.amount"]', '36');
  await page.dispatchEvent('[data-set="money.bills.0.amount"]', 'change'); await page.waitForTimeout(350);
  assert.match(await page.$eval('#dlgForm', e => e.textContent), /EE Device has gone up/, 'a live bill with an end still offers the history');
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(400);
  while (await page.$eval('#dlg', e => e.open)) { await page.click('#dlgForm button[value="cancel"]'); await page.waitForTimeout(300); }
  const b = await stored(page).then(s => s.money.bills);
  assert.equal(b.length, 2);
  assert.deepEqual([b[0].amount, b[0].ended], [34.5, '2026-08'], 'the old price ends last month');
  assert.deepEqual([b[1].amount, b[1].started, b[1].ended], [36, '2026-09', '2027-03'], 'the new one keeps the real last month');
});

/* ---------- review fixes ---------- */
test('adding a bill leaves the editor working, months picker and all', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  await page.click('[data-act="addBill"]'); await page.waitForTimeout(350);
  assert.doesNotMatch(await page.$eval('#title', e => e.textContent), /Something broke/);
  assert.equal(await page.$$eval('[data-act="billSkip"][data-i="3"]', e => e.length), 12, 'the new bill has its twelve months');
  await page.click('[data-act="billSkip"][data-i="3"][data-m="2"]'); await page.waitForTimeout(300);
  assert.deepEqual((await stored(page)).money.bills[3].skip, [2]);
});

test('Enter in a dialog means OK, not Cancel', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money', sec: 'saving' });
  const before = (await stored(page)).money.savings.balance || 0;
  await page.click('[data-act="savMove"][data-d="1"]'); await page.waitForTimeout(250);
  await page.fill('#dlgIn', '150'); await page.press('#dlgIn', 'Enter'); await page.waitForTimeout(400);
  assert.equal((await stored(page)).money.savings.balance, before + 150);
  assert.equal(await page.$eval('#dlgForm', f => f.hasAttribute('data-val')), false, 'and what was typed is not left on the form');
});

test('a backup with rubbish in its lists restores what it can, and a bad file changes nothing', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)) });
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  const bad = JSON.parse(JSON.stringify(SAMPLE));
  bad.money.bills = [null, { id: '9', name: 'Gym', amount: 30, dueDay: 5, started: '2024-01', ended: '2027-03-31' }, 7];
  bad.pay.rises = [null]; bad.games = [{ id: 'x', game: 'Tetris', date: 20260101 }];
  await page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await page.waitForTimeout(500);
  let s = await stored(page);
  assert.deepEqual(s.money.bills.map(b => [b.name, b.ended]), [['Gym', '2027-03']], 'the one real bill, its end cut to a month');
  assert.equal(s.games[0].date, null, 'a date that is not a date is dropped');
  for (const tabName of ['home', 'pay', 'money', 'games']) {
    await goTab(page, tabName); await page.waitForTimeout(200);
    assert.doesNotMatch(await page.$eval('#title', e => e.textContent), /Something broke/, tabName);
  }
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.setInputFiles('#importFile', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await page.waitForTimeout(400);
  assert.match(await page.$eval('#toast', e => e.textContent), /isn't a backup/);
  assert.deepEqual((await stored(page)).money.bills.map(b => b.name), ['Gym'], 'and the bad file left things as they were');
});

test('a date that has to be there cannot be cleared, and a garbled number is not stored', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'pay' });
  await page.click('details[data-key="yourpay"] summary'); await page.waitForTimeout(200);
  assert.equal(await page.$eval('[data-set="pay.nextPayDay"]', e => e.value), '2026-09-25', 'the pay day coming, not the old anchor');
  await page.fill('[data-set="pay.nextPayDay"]', ''); await page.waitForTimeout(350);
  assert.match(await page.$eval('#toast', e => e.textContent), /needs a date/);
  assert.equal(await page.$eval('[data-set="pay.nextPayDay"]', e => e.value), '2026-09-25', 'put back as it was');
  assert.ok(['2026-08-28', '2026-09-25'].includes((await stored(page)).pay.nextPayDay), 'the same four-weekly cycle either way');
  assert.doesNotMatch(await page.$eval('#title', e => e.textContent), /Something broke/);

  await page.click('.tabs button[data-tab="money"]'); await page.waitForTimeout(250);
  await unfold(page, 'nowset');
  await page.$eval('[data-set="money.buffer"]', el => { el.value = ''; });
  await page.focus('[data-set="money.buffer"]'); await page.keyboard.type('-');
  await page.dispatchEvent('[data-set="money.buffer"]', 'change'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).money.buffer, 300, 'a lone minus sign does not wipe the buffer');
});

test('undoing an edit does not un-date the backup downloaded after it', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money' });
  await unfold(page, 'nowset');
  page.on('download', d => d.cancel().catch(() => {}));
  await page.fill('[data-set="money.buffer"]', '450');
  await page.dispatchEvent('[data-set="money.buffer"]', 'change'); await page.waitForTimeout(300);
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="export"]'); await page.waitForTimeout(400);
  await page.click('#undoBtn'); await page.waitForTimeout(400);
  const s = await stored(page);
  assert.equal(s.money.buffer, 300, 'the edit is undone');
  assert.equal(s.backupOn, '2026-09-09', 'the download still happened');
});

test('an Undo left in an old toast is withdrawn once something newer changes', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  await page.click('[data-act="delBill"][data-i="1"]'); await page.waitForTimeout(250);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);
  assert.ok(await page.$eval('#toast', e => e.classList.contains('show')), 'Removed Council Tax · Undo');
  await page.fill('[data-set="money.bills.0.name"]', 'Rent (flat)');
  await page.dispatchEvent('[data-set="money.bills.0.name"]', 'change'); await page.waitForTimeout(350);
  assert.equal(await page.$eval('#toast', e => e.classList.contains('show')), false, 'its Undo would now take back the rename');
});

test('a bill on pay day comes out of the pay, and this week runs past pay day', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [{ id: 'r', name: 'Rent', category: 'Housing', amount: 780, dueDay: 25, started: '2024-01' },
    { id: 'g', name: 'Gym', category: 'Health & Fitness', amount: 30, dueDay: 28, started: '2024-01' }];
  Object.assign(data.money, { balance: 100, balanceOn: '2026-09-23', buffer: 0, overdraft: 0, amex: null });
  const page = await open(t, { on: '2026-09-23', data });
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /Short before pay day/, 'pay lands with the rent');
  const week = await page.$$eval('.ledger .lrow', rs => rs.map(r => r.querySelector('.ln b').textContent));
  assert.deepEqual(week, ['Pay day', 'Rent', 'Gym'], 'pay first on the day, and Monday\'s gym is still this week');

  await page.click('.tabs button[data-tab="money"]'); await page.waitForTimeout(250);
  const res = await page.$eval(WORKING, e => e.textContent.replace(/\s+/g, ' '));
  assert.match(res, /Rent on pay day, out of the pay\s*-£780\.00/);
  assert.match(res, /Balance after pay\s*£1,865\.35/, '100 + 2,545.35 - 780');
});

test('a new rate applies from today, not back to the statement', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.debts = [{ id: 'm', name: 'Mortgage', type: 'Long-term', balance: 197572.08, repayment: 958.41, apr: 0.041, balanceOn: '2025-11-10' }];
  const page = await open(t, { on: '2026-09-26', data, tab: 'money', sec: 'saving' });
  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(250);
  await page.fill('[data-set="money.debts.0.apr"]', '5.5');
  await page.dispatchEvent('[data-set="money.debts.0.apr"]', 'change'); await page.waitForTimeout(350);
  const d = (await stored(page)).money.debts[0];
  assert.deepEqual([d.balance, d.balanceOn, d.apr], [194694.39, '2026-09-26', 0.055], 'carried to today on the old rate first');
});

test('Home shows the three most pressing things first', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.backupOn = null;
  Object.assign(data.money, { balance: 50, balanceOn: '2026-08-29', buffer: 0, overdraft: 0 });
  data.money.bills.push({ id: 'u', name: 'Gym', category: 'Other', amount: 30, dueDay: null, started: '2024-01' });
  data.money.debts = [{ id: 'd', name: 'Loan', type: 'Short-term', balance: 900, repayment: 90, apr: null, balanceOn: '2026-06-01' }];
  const page = await open(t, { on: '2026-09-09', data });
  const rows = () => page.$$eval('.attnrow', rs => rs.map(r => r.className.includes('bad')));
  const first = await rows();
  assert.equal(first.length, 3, 'three at a time');
  assert.deepEqual(first.slice(0, 2), [true, true], 'the red ones at the top');
  await page.click('[data-act="toggle"][data-key="attnAll"]'); await page.waitForTimeout(250);
  assert.ok((await rows()).length > 3, 'and the rest a tap away');
});

test('undated games sit at the bottom of the log, and a game dated ahead is not the last one finished', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.games = [{ id: 'a', game: 'Halo', date: null, notes: '' }, { id: 'b', game: 'DOOM 64', date: '2026-08-14', notes: '' },
    { id: 'c', game: 'Zelda', date: '2026-09-15', notes: '' }];
  const page = await open(t, { on: '2026-09-09', data });
  await goTab(page, 'games'); await page.waitForTimeout(250);
  assert.match(await page.$eval('.glance', e => e.textContent.replace(/\s+/g, ' ')), /Last completed: DOOM 64, 26 days ago/);
  assert.deepEqual(await page.$$eval('.yearhead', hs => hs.map(h => h.textContent.split(' ·')[0])), ['2026', 'undated']);
});

test('a half-typed game survives an edit elsewhere on the page', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'games' });
  await page.fill('#g_name', 'Metroid Prime');
  await page.fill('#g_notes', '100%');
  await page.fill('textarea[data-set="goals"]', 'Finish the backlog');
  await page.dispatchEvent('textarea[data-set="goals"]', 'change'); await page.waitForTimeout(350);
  assert.equal(await page.$eval('#g_name', e => e.value), 'Metroid Prime');
  assert.equal(await page.$eval('#g_notes', e => e.value), '100%');
});

test('tapping a field\'s label focuses the field', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money' });
  await unfold(page, 'nowset');
  await page.click('label:text-is("Buffer to keep back")');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.set), 'money.buffer');
  assert.equal(await page.$eval('[data-set="money.balance"]', e => e.labels.length), 1, 'the balance is named by its label');
});

test('a theme picked in Settings reaches dialogs and the browser\'s own controls', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)) });
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="theme"][data-v="dark"]'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'dark');
  await page.click('.tabs button[data-tab="money"]'); await page.click('[data-act="moneyTab"][data-v="saving"]'); await page.waitForTimeout(250);
  await page.click('[data-act="savMove"][data-d="1"]'); await page.waitForTimeout(250);
  const ink = await page.$eval('#dlgForm h3', e => getComputedStyle(e).color);
  assert.notEqual(ink, 'rgb(0, 0, 0)', 'the title is not left black on the dark card');
  await page.click('#dlgForm button[value="cancel"]');
});

test('a second click of a double-click does not remove the next pay change too', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.rises = [{ from: '2026-04-01', salary: 42000, arrearsOn: '', otBackpay: true }, { from: '2027-04-01', salary: 43000, arrearsOn: '', otBackpay: true }];
  const page = await open(t, { data, tab: 'pay' });
  await page.click('details[data-key="rises"] summary'); await page.waitForTimeout(200);
  await page.dblclick('[data-act="delRise"][data-i="0"]'); await page.waitForTimeout(400);
  assert.equal((await stored(page)).pay.rises.length, 1);
});

test('with no key in hand, nothing is written over data another copy has encrypted', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money' });
  await unfold(page, 'nowset');
  // what the other tab would have left behind after turning its PIN on
  await page.evaluate(() => localStorage.setItem('decs-stuff-v1', JSON.stringify({ decsEnc: 1, iters: 310000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAA' })));
  await page.fill('[data-set="money.buffer"]', '450');
  await page.dispatchEvent('[data-set="money.buffer"]', 'change');
  await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).decsEnc, 1, 'still sealed');
});

test('a PIN sealed at an older strength still opens, and is resealed at today\'s', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)) });
  await page.evaluate(async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('482913'), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(localStorage.getItem('decs-stuff-v1')));
    const b = a => btoa(String.fromCharCode(...new Uint8Array(a)));
    localStorage.setItem('decs-stuff-v1', JSON.stringify({ decsEnc: 1, iters: 100000, salt: b(salt), iv: b(iv), ct: b(ct) }));
  });
  for (let round = 0; round < 2; round++) {
    await page.reload();
    await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
    await page.fill('#pinIn', '482913'); await page.click('#lockGo');
    await page.waitForSelector('#view .card', { timeout: 10000 });
    await page.waitForTimeout(600);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).iters, 310000, `round ${round}`);
  }
});

test('a failed save is said once, and saving picks up again when it can', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'money' });
  await unfold(page, 'nowset');
  await page.evaluate(() => { window.__set = Storage.prototype.setItem;
    Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.fill('[data-set="money.buffer"]', '450');
  await page.dispatchEvent('[data-set="money.buffer"]', 'change'); await page.waitForTimeout(400);
  assert.match(await page.$eval('#toast', e => e.textContent), /Could not save/);
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(250);
  assert.match(await page.$eval('#view', e => e.textContent), /isn't saving changes/);
  await page.evaluate(() => { Storage.prototype.setItem = window.__set; });
  await page.click('.tabs button[data-tab="money"]'); await page.waitForTimeout(250);
  await page.fill('[data-set="money.buffer"]', '500');
  await page.dispatchEvent('[data-set="money.buffer"]', 'change'); await page.waitForTimeout(400);
  assert.equal((await stored(page)).money.buffer, 500, 'the next change is kept');
});

/* ---------- PIN, app switcher, keyboard ---------- */
test('changing the PIN asks for the one in use first', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, '482913');
  const salt = () => page.evaluate(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).salt);
  const before = await salt();
  // someone who picked the phone up does not know it
  await page.click('[data-act="changePin"]'); await page.waitForTimeout(250);
  await page.fill('#dlgIn', '000000'); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(1500);
  assert.match(await page.$eval('#toast', e => e.textContent), /isn't your current PIN/);
  assert.equal(await page.evaluate(() => document.getElementById('dlg').open), false, 'and is not asked for a new one');
  assert.equal(await salt(), before, 'nothing changed');
  // the owner does
  await page.click('[data-act="changePin"]'); await page.waitForTimeout(250);
  await page.fill('#dlgIn', '482913'); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(1500);
  await page.fill('#dlgIn', '771122'); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(300);
  await page.fill('#dlgIn', '771122'); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(1500);
  assert.notEqual(await salt(), before, 'resealed');
  await page.reload();
  await page.waitForSelector('#lock:not([hidden])', { timeout: 5000 });
  await page.fill('#pinIn', '771122'); await page.click('#lockGo');
  await page.waitForSelector('#view .card', { timeout: 10000 });
});

test('turning the PIN off needs the PIN', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  await turnPinOn(page, '482913');
  await page.click('[data-act="clearPin"]'); await page.waitForTimeout(250);
  await page.fill('#dlgIn', '123456'); await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(1500);
  assert.match(await page.$eval('#toast', e => e.textContent), /lock stays on/);
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('decs-stuff-v1'))).decsEnc, 1, 'still encrypted');
});

test('with a PIN set the figures are covered while the app is in the background', skip, async t => {
  const page = await open(t);
  page.on('download', d => d.cancel().catch(() => {}));
  const away = hidden => page.evaluate(h => { Object.defineProperty(document, 'hidden', { value: h, configurable: true });
    document.dispatchEvent(new Event('visibilitychange')); }, hidden);
  const shown = () => page.$eval('#view', e => getComputedStyle(e).visibility);
  await away(true);
  assert.equal(await shown(), 'visible', 'no PIN, nothing to hide');
  await away(false);
  await turnPinOn(page, '482913');
  await away(true);
  assert.equal(await shown(), 'hidden', 'covered in the app switcher');
  assert.equal(await page.$eval('.tabs', e => getComputedStyle(e).visibility), 'hidden');
  await away(false);
  assert.equal(await shown(), 'visible', 'and back as soon as the app is');
});

test('there is no copying a backup to the clipboard, where the PIN cannot cover it', skip, async t => {
  const page = await open(t);
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.equal(await page.$('[data-act="copy"]'), null);
  assert.ok(await page.$('[data-act="export"]'), 'downloading one is still there');
});

test('the tab bar is one tab stop, and the arrow keys move along it', skip, async t => {
  const page = await open(t);
  const state = () => page.$$eval('.tabs [role="tab"]', bs => bs.map(b => [b.dataset.tab, b.tabIndex, b.getAttribute('aria-selected'), b === document.activeElement]));
  let s = await state();
  assert.deepEqual(s.filter(x => x[1] === 0).map(x => x[0]), ['home'], 'only the tab in use is a tab stop');
  await page.focus('.tabs [data-tab="home"]');
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200);
  s = await state();
  assert.deepEqual(s.find(x => x[3]), ['pay', 0, 'true', true], 'right arrow opens Pay and keeps the focus on it');
  assert.equal(await page.$eval('#title', e => e.textContent), 'Pay');
  await page.keyboard.press('End'); await page.waitForTimeout(200);
  assert.equal((await state()).find(x => x[3])[0], 'more', 'four tabs: Home, Pay, Money, More');
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200);
  assert.equal((await state()).find(x => x[3])[0], 'home', 'round from the end to the start');
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(200);
  assert.equal((await state()).find(x => x[3])[0], 'more');
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.deepEqual((await state()).filter(x => x[1] === 0).map(x => x[0]), ['home'], 'Settings open: the bar can still be reached');
});

test('the collection chips say which one is showing', skip, async t => {
  const page = await open(t, { tab: 'lists' });
  assert.deepEqual(await page.$$eval('.chips .chip[aria-pressed="true"]', cs => cs.map(c => c.textContent)), ['Base Set']);
});

/* ---------- London weighting ---------- */
test('a plain London line under Every period moves beside the salary, once', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.fixed = [{ name: 'London Allowance', amount: 178.8, treatment: 'Allowance', from: '', to: '' },
    { name: 'Pension', amount: 120, treatment: 'Sacrifice', from: '', to: '' }];
  const page = await open(t, { data, tab: 'pay' });
  const s = await stored(page);
  assert.equal(s.pay.london, 178.8);
  assert.deepEqual(s.pay.fixed.map(f => f.name), ['Pension'], 'and is not counted twice');
  assert.match(await page.$eval('#view .results', e => e.textContent.replace(/\s+/g, ' ')), /London weighting\s*£178\.80/);
});

test('a London line with dates on it is left where it is', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.fixed = [{ name: 'London Allowance', amount: 178.8, treatment: 'Allowance', from: '2025-06-01', to: '' }];
  data.pay.rises = [{ from: '2026-04-01', salary: 42682, london: null, arrearsOn: '2026-10-23', otBackpay: true }];
  const page = await open(t, { data, tab: 'pay' });
  const s = await stored(page);
  assert.equal(s.pay.london, null);
  assert.equal(s.pay.fixed.length, 1);
  await page.click('details[data-key="rises"] summary'); await page.waitForTimeout(200);
  assert.match(await page.$eval('details[data-key="rises"]', e => e.textContent), /London weighting is a line under Every period/);
});

test('a pay rise offers the London weighting at the same percentage, and back-pays it', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.pay, { salary: 56351, london: 178.8, rises: [{ from: '2026-04-01', salary: 58379.64, london: null, arrearsOn: '2026-10-23', otBackpay: true }] });
  const page = await open(t, { on: '2026-10-03', data, tab: 'pay' });
  await page.click('details[data-key="rises"] summary'); await page.waitForTimeout(200);
  const box = () => page.$eval('details[data-key="rises"]', e => e.textContent.replace(/\s+/g, ' '));
  assert.match(await box(), /Blank leaves the London weighting at £178\.80 a period\. The same 3\.6% as the salary makes it £185\.24\./);
  await page.click('[data-act="riseLondon"][data-i="0"]'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).pay.rises[0].london, 185.24);
  assert.match(await box(), /London weighting £178\.80 → £185\.24 a period \(\+3\.6%\)/);
  assert.match(await box(), /basic £955\.60 \+ London weighting £39\.56 across 7 pay days/);
});

test('London weighting in Your pay and under Every period is flagged as counted twice', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.pay, { london: 178.8, fixed: [{ name: 'London weighting', amount: 178.8, treatment: 'Allowance', from: '', to: '' }] });
  const page = await open(t, { data, tab: 'pay' });
  assert.match(await page.$eval('#view', e => e.textContent), /London weighting is counted twice/);
});

test('a pay rise can be typed as a percentage, or as the salary, and each shows the other', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data.pay, { salary: 56351, london: 178.8, rises: [{ from: '2026-04-01', salary: null, london: null, arrearsOn: '2026-10-23', otBackpay: true }] });
  const page = await open(t, { on: '2026-10-03', data, tab: 'pay' });
  await page.click('details[data-key="rises"] summary'); await page.waitForTimeout(200);
  await page.fill('[data-rise-pct="0"]', '3.6');
  await page.dispatchEvent('[data-rise-pct="0"]', 'change'); await page.waitForTimeout(350);
  let r = (await stored(page)).pay.rises[0];
  assert.deepEqual([r.salary, r.london], [58380, 185.24], 'both worked out from the figures before it, the salary to the whole pound a scale is in');
  assert.equal(await page.$eval('[data-rise-pct="0"]', e => e.value), '3.6', 'and the box keeps saying 3.6');
  assert.match(await page.$eval('details[data-key="rises"]', e => e.textContent.replace(/\s+/g, ' ')), /basic £955\.84 \+ London weighting £39\.56/);

  // the salary typed straight in: the percentage follows it
  await page.fill('[data-set="pay.rises.0.salary"]', '58605.04');
  await page.dispatchEvent('[data-set="pay.rises.0.salary"]', 'change'); await page.waitForTimeout(350);
  assert.equal(await page.$eval('[data-rise-pct="0"]', e => e.value), '4');
  r = (await stored(page)).pay.rises[0];
  assert.equal(r.london, 185.24, 'typing the salary leaves the London weighting as it was');
});

/* ----------------------------------------------- found in the second review -- */
test('a slip of the keyboard in an hours box does not wipe the hours', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.hours = { '2026-09-25': { ot: 12, sun: 8 } };
  const page = await open(t, { data, tab: 'pay' });
  const box = 'input[data-hours="ot"][data-payday="2026-09-25"]';
  for (const slip of ['-', '1e', '.']) {
    await page.click(box); await page.keyboard.press('Control+a'); await page.keyboard.type(slip);
    await page.keyboard.press('Tab'); await page.waitForTimeout(350);
    assert.deepEqual((await stored(page)).pay.hours['2026-09-25'], { ot: 12, sun: 8 }, JSON.stringify(slip));
    assert.match(await page.$eval('#toast', e => e.textContent), /isn't a number/);
    assert.equal(await page.$eval(box, e => e.value), '12', 'and the box goes back to what it was');
  }
  // emptying the box on purpose is still how hours are taken off
  await page.click(box); await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace');
  await page.keyboard.press('Tab'); await page.waitForTimeout(350);
  assert.deepEqual((await stored(page)).pay.hours['2026-09-25'], { ot: 0, sun: 8 });
});

test('a new repayment starts from today, with or without a rate on the debt', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.debts = [{ id: 'd1', name: 'Sofa', type: 'Short-term', balance: 1500, repayment: 100, apr: null, balanceOn: '2026-03-09' }];
  const page = await open(t, { data, tab: 'money', sec: 'saving' });
  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(250);
  // six payments of £100 have gone since March: £900 owed today
  await page.fill('[data-set="money.debts.0.repayment"]', '200');
  await page.dispatchEvent('[data-set="money.debts.0.repayment"]', 'change'); await page.waitForTimeout(350);
  let d = (await stored(page)).money.debts[0];
  assert.deepEqual([d.balance, d.balanceOn, d.repayment], [900, '2026-09-09', 200], 'not £1,500 less six payments of the new £200');
  // filling in a rate that was never there still reworks the months since the statement
  const again = JSON.parse(JSON.stringify(data));
  const page2 = await open(t, { data: again, tab: 'money', sec: 'saving' });
  await page2.click('[data-act="toggle"][data-key="editDebts"]'); await page2.waitForTimeout(250);
  // typed and tabbed out of, the way it is by hand: one change, where fill-and-dispatch makes two
  await page2.click('[data-set="money.debts.0.apr"]'); await page2.keyboard.type('10');
  await page2.keyboard.press('Tab'); await page2.waitForTimeout(350);
  d = (await stored(page2)).money.debts[0];
  assert.deepEqual([d.balance, d.balanceOn, d.apr], [1500, '2026-03-09', 0.1]);
});

test('what was got shows the figure the total counts, and a thing with no price shows none', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.savings = { balance: 2000, monthly: 100, goals: [
    { id: 'a', name: 'Bike', cost: 500, got: '2026-09-01', paid: null },
    { id: 'b', name: 'Gift', cost: 80, got: '2026-08-01', paid: 0 },
    { id: 'c', name: 'Someday', cost: null, got: null, paid: null }] };
  const page = await open(t, { data, tab: 'money', sec: 'saving' });
  await page.click('details[data-key="gotlist"] summary'); await page.waitForTimeout(200);
  const rows = await page.$$eval('details[data-key="gotlist"] .row', es => es.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
  assert.match(await page.$eval('details[data-key="gotlist"] summary', e => e.textContent), /Already got \(2\) · £500/);
  assert.match(rows[0], /Bike got 1.Sep.2026 £500\.00/, 'no figure typed for what was paid: the listed price, as the total has it');
  assert.match(rows[1], /Gift got 1.Aug.2026 · listed at £80 £0\.00/, 'nought is a figure: it cost nothing');
  const someday = await page.$$eval('#view .prow', es => es.map(e => e.textContent.replace(/\s+/g, ' ').trim()).find(x => x.startsWith('Someday')));
  assert.match(someday, /no price on it yet —/);
  assert.doesNotMatch(someday, /£0\.00/);
});

test('an old year of holiday pay says when it came', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.hpaHistory = { 2024: 480, 2025: 529 };
  const page = await open(t, { data, tab: 'pay' });
  const card = await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' ')).find(x => x.includes('EU Holiday Pay') && x.includes('4/52')));
  assert.match(card, /2024received March 2025/, 'its pay day is before the schedule, but the month is known');
  assert.match(card, /2025received 13.Mar.2026/);
});

test('a category that is not on the list is shown as itself, not as the first one', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills[2].category = 'Entertainment';
  const page = await open(t, { data, tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  const box = '[data-set="money.bills.2.category"]';
  assert.equal(await page.$eval(box, e => e.value), 'Entertainment');
  assert.equal(await page.$eval('[data-set="money.bills.0.category"]', e => e.options.length), 9, 'a category on the list gets no extra choice');
  await page.selectOption(box, 'Other'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).money.bills[2].category, 'Other');
  assert.equal(await page.$eval(box, e => e.options.length), 9, 'and the old one is gone once it is changed');
});

test('the day a bill leaves is kept as a day of the month', skip, async t => {
  const page = await open(t, { tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  const box = '[data-set="money.bills.0.dueDay"]';
  for (const [typed, kept] of [['45', 31], ['14.6', 15], ['0', null]]) {
    await page.fill(box, typed); await page.dispatchEvent(box, 'change'); await page.waitForTimeout(350);
    assert.equal((await stored(page)).money.bills[0].dueDay, kept, typed);
  }
});

test('a damaged backup is put right on the way in, and every screen still draws', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(data, { backupOn: { a: 1 } });
  Object.assign(data.money, { balanceOn: '2026-13-45', amexUndo: { amex: 5, at: 'last week' },
    balanceLog: [{ on: '2026-09-01', balance: 900, adj: 0 }, { on: '2026-02-31', balance: 1, adj: 0 }, 'x', { on: 20260901, balance: 2 }],
    savings: { balance: 100, monthly: 'Infinity', goals: [{ id: 7, name: { a: 1 }, cost: 50, got: 12345, paid: null }] } });
  data.money.bills[0].name = { a: 1 };
  Object.assign(data.money.bills[1], { category: 12, dueDay: '45', id: { a: 1 } });
  data.money.bills[2].category = '';
  data.money.months[1].saved = 'Infinity';
  Object.assign(data.money.debts[0], { name: ['x'], rateEnds: '2026-1-1' });
  Object.assign(data.pay, { periodEndDays: '1e999', hours: { '2026-09-25': 'lots', '2026-08-28': { ot: 'Infinity', sun: 4 } },
    hpaHistory: { soon: 100, 2025: 529 },
    fixed: [{ name: 5, amount: 20, treatment: {}, from: 'abc', to: '' }],
    rises: [{ from: {}, salary: 50000, london: null, arrearsOn: '2026-99-99' }] });
  data.house = [{ id: 3, job: { a: 1 }, status: 'Done', dateDone: 'yesterday', notes: 7 }];
  data.classic = [{ set: true, no: 4, card: { a: 1 }, have: true, grade: [] }];
  data.psm = [{ issue: 1, titles: 9, released: 12345, mag: true, demo: false, demoNo: 1 }];
  data.games = [{ id: 7, game: 64, date: '2026-08-14', notes: {} }];
  const page = await open(t, { data });
  const bad = /NaN|undefined|\[object|Infinity|∞|Something broke/;
  for (const tab of ['home', 'pay', 'money', 'lists', 'wifi', 'games']) {
    await goTab(page, tab); await page.waitForTimeout(150);
    for (const sec of tab === 'money' ? ['now', 'bills', 'saving', 'history'] : [null]) {
      if (sec) { await page.click(`[data-act="moneyTab"][data-v="${sec}"]`); await page.waitForTimeout(150); }
      const text = await page.$eval('#hdr', e => e.textContent) + await page.$eval('#view', e => e.textContent);
      assert.doesNotMatch(text, bad, `${tab}${sec ? '/' + sec : ''}`);
    }
  }
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), bad, 'settings');
  // one edit, so what was put right is written back and can be looked at
  await goTab(page, 'games'); await page.waitForTimeout(150);
  await page.click('[data-act="delGame"]'); await page.waitForTimeout(200);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);
  const s = await stored(page);
  assert.equal(s.games.length, 0, 'a row whose id was a number can be removed');
  assert.equal(s.backupOn, null);
  assert.deepEqual([s.money.balanceOn, s.money.amexUndo], ['2026-09-09', null], 'a balance with no real date is taken as true today');
  assert.deepEqual(s.money.balanceLog.map(x => x.on), ['2026-09-01']);
  assert.deepEqual(s.money.bills.map(b => [b.name, b.category, b.dueDay]), [['', 'Housing', 1], ['Council Tax', '12', 31], ['Energy', 'Other', 20]]);
  assert.ok(s.money.bills.every(b => typeof b.id === 'string' && b.id));
  assert.deepEqual([s.money.debts[0].name, s.money.debts[0].rateEnds], ['', null]);
  assert.deepEqual(s.money.savings.goals.map(g => [g.id, g.name, g.got]), [['7', '', null]]);
  assert.deepEqual(Object.keys(s.pay.hours), ['2026-08-28']);
  assert.deepEqual(Object.keys(s.pay.hpaHistory), ['2025']);
  assert.deepEqual(s.pay.fixed.map(f => [f.name, f.treatment, f.from]), [['5', 'After-tax', null]]);
  assert.deepEqual([s.pay.rises[0].from, s.pay.rises[0].arrearsOn], [null, null]);
  assert.deepEqual(s.house.map(j => [j.id, j.job, j.dateDone, j.notes]), [['3', '', null, '7']]);
  assert.deepEqual(s.classic.map(c => [c.set, c.no, c.card, c.grade]), [['', '4', '', '']]);
  assert.deepEqual(s.psm.map(p => [p.titles, p.released]), [['9', null]]);
});

test('a bill called after a word JavaScript keeps for itself works like any other', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills = [
    { id: '1', name: 'constructor', category: 'Other', amount: 30, dueDay: 10, started: '2024-01', ended: '2026-08' },
    { id: '2', name: 'constructor', category: 'Other', amount: 45, dueDay: 12, started: '2026-09' },
    { id: '3', name: '__proto__', category: 'Other', amount: 5, dueDay: 12, started: '2024-01' },
    { id: '4', name: '__proto__', category: 'Other', amount: 6, dueDay: 14, started: '2024-01' }];
  const page = await open(t, { data, tab: 'money' });
  const periods = await page.$$eval('#view .perrow', es => es.map(e => e.textContent.replace(/\s+/g, ' ')));
  assert.ok(periods.some(x => /twice: __proto__/.test(x)), 'two payments under one name in a period are still pointed out');
  await page.click('[data-act="moneyTab"][data-v="bills"]'); await page.waitForTimeout(250);
  assert.match(await page.$eval('#view', e => e.textContent.replace(/\s+/g, ' ')), /constructor.*£30.*£45|£30\.00 → £45\.00/);
});

test('a date typed on a keyboard is taken once the box is left, not at every digit', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.debts[0].balanceOn = '2026-09-01';
  data.money.savings = { balance: 100, monthly: null, goals: [{ id: 'a', name: 'Bike', cost: 500, got: null, paid: null }] };
  const page = await open(t, { data, tab: 'money', sec: 'saving' });
  await page.click('[data-act="toggle"][data-key="editDebts"]'); await page.waitForTimeout(250);
  const box = '[data-set="money.debts.0.balanceOn"]', on = async () => (await stored(page)).money.debts[0].balanceOn;
  // 8 August reads the same day-first or month-first, so this does not care how the browser lays a date out
  const type = async digits => { await page.focus(box); for (const k of digits) { await page.keyboard.type(k); await page.waitForTimeout(60); } };
  await type('08082026');
  assert.equal(await page.$eval(box, e => e.value), '2026-08-08', 'every digit went where it was typed');
  assert.equal(await on(), '2026-09-01', 'and nothing was saved on the way: not the year 0002, then 0020, then 0202');
  await page.click('[data-set="money.debts.0.name"]'); await page.waitForTimeout(350);
  assert.equal(await on(), '2026-08-08', 'leaving the box takes it');
  // Enter takes it without leaving
  await type('07072026'); await page.keyboard.press('Enter'); await page.waitForTimeout(350);
  assert.equal(await on(), '2026-07-07');
  // a year nothing here can be worked from is refused, and the box goes back
  for (const year of ['0002', '9999', '20266']) {
    await type('0606' + year);
    await page.click('[data-set="money.debts.0.name"]'); await page.waitForTimeout(350);
    assert.equal(await on(), '2026-07-07', year);
    assert.match(await page.$eval('#toast', e => e.textContent), /out of range/);
    assert.equal(await page.$eval(box, e => e.value), '2026-07-07');
  }
  // a date picked rather than typed has no keys behind it, and still lands at once
  await page.$eval(box, e => { e.value = '2026-05-05'; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(350);
  assert.equal(await on(), '2026-05-05');
  // an empty box: nothing until it is whole and left
  await page.click('[data-act="toggle"][data-key="editGoals"]'); await page.waitForTimeout(250);
  const got = '[data-set="money.savings.goals.0.got"]';
  await page.focus(got); for (const k of '04042026') { await page.keyboard.type(k); await page.waitForTimeout(60); }
  assert.equal((await stored(page)).money.savings.goals[0].got, null);
  await page.click('[data-set="money.savings.goals.0.name"]'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).money.savings.goals[0].got, '2026-04-04');
});

/* ------------------------------------- what six real payslips showed up -- */
test('a flat Sunday premium that is a whole share of the hourly rate is kept as that share', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  // £50,000 is £27.38 an hour, and £2.74 is 10% of that to the penny
  Object.assign(data.pay, { salary: 50000, sundayRate: 2.74, hours: { '2026-09-25': { ot: 0, sun: 10 } },     // the one pay day at the old rate after the rise's date
    rises: [{ from: '2026-08-23', salary: 55000, london: null, arrearsOn: '2026-10-23', otBackpay: true }] });
  const page = await open(t, { on: '2026-10-03', data, tab: 'pay' });
  assert.equal((await stored(page)).pay.sundayPct, 10);
  await page.click('details[data-key="yourpay"] summary'); await page.waitForTimeout(200);
  assert.equal(await page.$eval('[data-set="pay.sundayPct"]', e => e.value), '10');
  assert.equal(await page.$('[data-set="pay.sundayRate"]'), null, 'the flat box gives way to what the share comes to');
  assert.match(await page.$eval('details[data-key="yourpay"]', e => [...e.querySelectorAll('input[disabled]')].map(i => i.value).join('|')), /£3\.01 an hour/, '10% of the £30.12 the rise makes it');
  await page.click('details[data-key="rises"] summary'); await page.waitForTimeout(200);
  const rises = await page.$eval('details[data-key="rises"]', e => e.textContent.replace(/\s+/g, ' '));
  assert.match(rises, /Sunday premium £2\.74 → £3\.01 an hour, as 10% of the new hourly rate/);
  assert.match(rises, /Sunday premium £2\.70/, 'ten Sunday hours at the 27p difference, in the backpay');
  // clearing the share goes back to a flat figure an hour
  await page.fill('[data-set="pay.sundayPct"]', ''); await page.dispatchEvent('[data-set="pay.sundayPct"]', 'change'); await page.waitForTimeout(350);
  assert.equal((await stored(page)).pay.sundayPct, null);
  assert.equal(await page.$eval('[data-set="pay.sundayRate"]', e => e.value), '2.74');
  assert.doesNotMatch(await page.$eval('details[data-key="rises"]', e => e.textContent), /Sunday premium £/);
});

test('a flat Sunday premium that is not a whole share stays the flat figure it was', skip, async t => {
  const page = await open(t, { tab: 'pay' });                  // £3.70 on £22.57 an hour is 16.4%
  await page.click('details[data-key="yourpay"] summary'); await page.waitForTimeout(200);
  assert.equal(await page.$eval('[data-set="pay.sundayPct"]', e => e.value), '');
  assert.equal(await page.$eval('[data-set="pay.sundayRate"]', e => e.value), '3.7');
});

test('the payslip\'s year to date carries the tax on from the real figures', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.ytd = { '2026-08-28': 'rubbish', 'not a day': { taxable: 1, paye: 1 } };
  const page = await open(t, { on: '2026-09-22', data, tab: 'pay' });
  const card = async () => (await page.$$eval('#view .card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' ')))).find(c => c.includes('Net pay'));
  assert.match(await card(), /PAYE-£438\.40 National|PAYE-£438\.40National/, 'this app\'s own running total, to begin with');
  // the payslip for 25 Sep is in hand: its year to date goes in on that pay day
  await page.click('details[data-key="ytd"] summary'); await page.waitForTimeout(200);
  for (const [k, v] of [['taxable', '23000'], ['paye', '3300']]) {
    await page.fill(`[data-set="pay.ytd.2026-09-25.${k}"]`, v); await page.dispatchEvent(`[data-set="pay.ytd.2026-09-25.${k}"]`, 'change'); await page.waitForTimeout(350);
  }
  assert.deepEqual((await stored(page)).pay.ytd, { '2026-09-25': { taxable: 23000, paye: 3300 } }, 'and what was not a year to date is gone');
  assert.match(await card(), /PAYE-£438\.40/, 'the pay day it was typed against is left as worked');
  // the one after starts from it: £26,159.12 by week 32, less £7,741.44 free, is £18,417 at 20%, less the £3,300 paid
  await page.click('[data-act="pick"][data-payday="2026-10-23"]'); await page.waitForTimeout(300);
  assert.match(await card(), /PAYE-£383\.40from the payslip's year to 25.Sep/);
  // take one of the pair away and it is this app's own total again
  await page.click('[data-act="pick"][data-payday="2026-09-25"]'); await page.waitForTimeout(300);
  await page.fill('[data-set="pay.ytd.2026-09-25.paye"]', ''); await page.dispatchEvent('[data-set="pay.ytd.2026-09-25.paye"]', 'change'); await page.waitForTimeout(350);
  await page.click('[data-act="pick"][data-payday="2026-10-23"]'); await page.waitForTimeout(300);
  assert.match(await card(), /PAYE-£438\.20National/, 'week 32 on the running total: £25,272.96 less the free pay is £17,531, less the £3,068 paid');
  assert.doesNotMatch(await card(), /PAYE-£[\d,.]+from the payslip's year/);
});

/* ----------------------------------------- a payment that left early -- */
test('a bill that has already left can be ticked, and is not taken off the balance again', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills[0].gone = 'x';
  data.money.bills[2].gone = { nope: '2026-09-01', '2026-09': 'soon', '2020-01': '2020-01-03' };
  const page = await open(t, { data, tab: 'money' });              // balance read today, 9 Sep; pay day 25 Sep
  const free = () => page.$eval('.flowhero .amt', e => e.textContent);
  const rows = () => page.$$eval('.ledger.ticks .lrow', rs => rs.map(r => r.querySelector('.ln b').textContent
    + (r.querySelector('.paid') ? (r.querySelector('.paid').getAttribute('aria-pressed') === 'true' ? ' [gone]' : ' [ ]') : '')));
  assert.equal(await free(), '£436.00', '£1,000 less council tax, energy and the £300 buffer');
  assert.deepEqual(await rows(), ['Council Tax [ ]', 'Energy [ ]', 'Pay day']);

  await page.click('.paid[data-id="2"]'); await page.waitForTimeout(400);
  assert.equal(await free(), '£604.00', 'the council tax is inside the balance already');
  assert.deepEqual(await rows(), ['Council Tax [gone]', 'Energy [ ]', 'Pay day']);
  assert.match(await page.$eval(WORKING, e => e.textContent.replace(/\s+/g, ' ')), /1 bill still to leave\s*1 ticked as gone already\s*-£96\.00/);
  assert.match(await page.$eval('.ledger.ticks .lrow', e => e.textContent.replace(/\s+/g, ' ')), /Mon\s*14\s*Council Tax\s*Housing\s*gone already/, 'on the day it was expected, and said to be gone');
  assert.match(await page.$eval('#toast', e => e.textContent), /Council Tax ticked as gone, so it will not come off again/);
  let s = await stored(page);
  assert.deepEqual(s.money.bills.map(b => b.gone), [undefined, { '2026-09': '2026-09-09' }, undefined], 'kept against the month it was due, and the rubbish that was there is gone');
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(250);
  const week = (await page.$$eval('#view .card', cs => cs.map(c => c.textContent))).find(c => c.includes('This week'));
  assert.match(week, /Nothing leaves in the next seven days/, 'and it is off This week, where it was the only thing');

  // ticking it again puts it back
  await page.click('.tabs button[data-tab="money"]'); await page.waitForTimeout(250);
  await page.click('.paid[data-id="2"]'); await page.waitForTimeout(400);
  assert.equal(await free(), '£436.00');
  assert.deepEqual(await rows(), ['Council Tax [ ]', 'Energy [ ]', 'Pay day']);
  assert.equal((await stored(page)).money.bills[1].gone, undefined);
});

test('ticking a bill as gone against an older balance hangs it on that reading', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.balanceOn = '2026-09-07';                                 // read two days ago
  const page = await open(t, { data, tab: 'money' });
  const start = () => page.$eval(WORKING, e => e.textContent.replace(/\s+/g, ' ').match(/balance today\s*(£[\d,.]+)/i)[1]);
  assert.equal(await start(), '£1,000.00');
  await page.click('.paid[data-id="3"]'); await page.waitForTimeout(400);
  assert.deepEqual((await stored(page)).money.bills[2].gone, { '2026-09': '2026-09-07' });
  assert.equal(await start(), '£1,000.00', 'counted as inside the balance that was read, not taken off it now');
  assert.equal(await page.$eval('.flowhero .amt', e => e.textContent), '£532.00', '£1,000 less the council tax and the buffer');
  assert.match(await page.$eval('#toast', e => e.textContent), /Energy ticked as gone\. Your balance is from 07.Sep: if it left after that, type today's balance\./);
  // the toast's Undo takes the tick back off
  await page.click('#toast button[data-act="undo"]'); await page.waitForTimeout(400);
  assert.equal((await stored(page)).money.bills[2].gone, undefined);
  assert.equal(await page.$eval('.flowhero .amt', e => e.textContent), '£436.00');
});

test('a tick stays with the month it was for when the price is split', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.bills[2].gone = { '2026-08': '2026-08-19', '2026-09': '2026-09-09' };     // last month's and this month's
  const page = await open(t, { data, tab: 'money', sec: 'bills' });
  await page.click('[data-act="toggle"][data-key="editBills"]'); await page.waitForTimeout(250);
  // set and dispatched once in the page, the way a single change arrives, so one prompt and no more
  await page.$eval('[data-set="money.bills.2.amount"]', e => { e.value = '110'; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(300);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(350);     // keep the old price
  assert.equal(await page.evaluate(() => document.getElementById('dlg').open), false);
  const energy = (await stored(page)).money.bills.filter(b => b.name === 'Energy');
  assert.deepEqual(energy.map(b => [b.amount, b.ended || null, b.started]), [[96, '2026-08', '2024-01'], [110, null, '2026-09']]);
  assert.deepEqual(energy[1].gone, { '2026-09': '2026-09-09' }, 'this month\'s tick goes with the new price');
  await page.click('[data-act="moneyTab"][data-v="now"]'); await page.waitForTimeout(300);
  assert.match(await page.$eval('.ledger.ticks .lrow', e => e.textContent.replace(/\s+/g, ' ')), /Energy\s*Utilities\s*gone already\s*-£110\.00/);
});


/* ---------- the Wi-Fi check ----------
   Cloudflare's speed test is answered from here: a download of any size comes
   back as up to 1 MB of zeros, and an upload is simply taken. The run is
   shortened to about two seconds. */
async function fakeSpeedServer(page) {
  await page.route('https://speed.cloudflare.com/**', route => {
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const u = new URL(route.request().url());
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    if (u.pathname === '/__down') return route.fulfill({ status: 200, headers: h, body: Buffer.alloc(Math.min(+u.searchParams.get('bytes') || 0, 1e6)) });
    return route.fulfill({ status: 200, headers: h, body: 'ok' });
  });
  await page.evaluate(() => { SPEEDTEST.downMs = 900; SPEEDTEST.upMs = 600; SPEEDTEST.rampMs = 200; });
}
const wifiIdle = (page, n) => page.waitForFunction(n => S.wifi.tests.length === n && !wifiRun.busy, n, { timeout: 15000 });

test('the Wi-Fi check tests a spot, saves it and compares the spots', skip, async t => {
  const page = await open(t, { tab: 'wifi' });
  await fakeSpeedServer(page);
  assert.match(await page.$eval('#view', e => e.textContent), /No spots tested yet/);
  await page.click('[data-act="wifiTest"]'); await page.waitForTimeout(200);
  assert.match(await page.$eval('#toast', e => e.textContent), /Say where you are first/, 'a test needs a spot');
  assert.equal((await stored(page)).wifi.tests.length, 0);
  await page.fill('#w_room', 'Basement sofa');
  await page.click('[data-act="wifiTest"]'); await page.waitForTimeout(150);
  assert.equal(await page.$eval('[data-act="wifiTest"]', e => e.textContent), 'Stop', 'the button stops a test while it runs');
  await wifiIdle(page, 1); await page.waitForTimeout(250);
  const first = (await stored(page)).wifi.tests[0];
  assert.equal(first.room, 'Basement sofa');
  assert.match(first.at, /^2026-09-09 \d\d:\d\d$/);
  assert.ok(first.down > 0 && first.up > 0 && first.ping >= 0, 'all three measured');
  assert.match(await page.$eval('#view .tiles', e => e.textContent), /Download[\s\S]*Mbps[\s\S]*Upload/);
  // a second spot by Enter, then the first again from its row
  await page.fill('#w_room', 'Kitchen'); await page.press('#w_room', 'Enter');
  await wifiIdle(page, 2);
  await page.click('.wroom [data-act="wifiRoom"][data-room="Basement sofa"]');
  await wifiIdle(page, 3); await page.waitForTimeout(250);
  assert.deepEqual((await page.$$eval('.wroom .l b', bs => bs.map(b => b.textContent))).sort(), ['Basement sofa', 'Kitchen']);
  // dates are written with non-breaking spaces, so "09 Sep" never splits over two lines
  const smalls = await page.$$eval('.wroom .l small', s => s.map(x => x.textContent));
  assert.ok(smalls.some(x => /^2 tests · last today \d\d:\d\d · was [\d.]+ on \d\d\s\w{3}$/.test(x)), 'the spot tested twice says what it was at first: ' + JSON.stringify(smalls));
  assert.equal(await page.$eval('#w_room', e => e.value), 'Basement sofa', 'the box keeps the spot just tested');
  assert.match(await page.$eval('#sub', e => e.textContent), /2 spots tested/);
  // removing one, and undoing that
  await page.click('[data-act="delWifi"] >> nth=0'); await page.waitForTimeout(150);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).wifi.tests.length, 2);
  await page.click('#toast button[data-act="undo"]'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).wifi.tests.length, 3);
});

test('a Wi-Fi test can be stopped, and saves nothing', skip, async t => {
  const page = await open(t, { tab: 'wifi' });
  await fakeSpeedServer(page);
  await page.evaluate(() => { SPEEDTEST.downMs = 4000; });
  await page.fill('#w_room', 'Loft');
  await page.click('[data-act="wifiTest"]'); await page.waitForTimeout(700);
  await page.click('[data-act="wifiTest"]');
  await page.waitForFunction(() => !wifiRun.busy, null, { timeout: 8000 }); await page.waitForTimeout(200);
  assert.match(await page.$eval('#toast', e => e.textContent), /Test stopped/);
  assert.equal((await stored(page)).wifi.tests.length, 0);
  assert.equal(await page.$('#view .banner.bad'), null, 'stopping is not an error');
});

test('a Wi-Fi test that fails part-way stops every stream, not only the one that failed', skip, async t => {
  const page = await open(t, { tab: 'wifi', allow: /status of 503/ });
  let downs = 0, failed = false;
  await page.route('https://speed.cloudflare.com/**', route => {
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const u = new URL(route.request().url());
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    if (u.pathname === '/__down' && +u.searchParams.get('bytes') > 0) {
      downs++;
      // one stream hits a hiccup early on; the server is fine for the rest
      if (downs === 6 && !failed) { failed = true; return route.fulfill({ status: 503, headers: h, body: 'busy' }); }
      return route.fulfill({ status: 200, headers: h, body: Buffer.alloc(100000) });
    }
    return route.fulfill({ status: 200, headers: h, body: 'ok' });
  });
  await page.evaluate(() => { SPEEDTEST.downMs = 3000; SPEEDTEST.upMs = 600; SPEEDTEST.rampMs = 200; });
  await page.fill('#w_room', 'Hall');
  await page.click('[data-act="wifiTest"]');
  await page.waitForFunction(() => !wifiRun.busy, null, { timeout: 10000 });
  assert.match(await page.$eval('#view', e => e.textContent), /Couldn't finish the test/);
  const atEnd = downs;
  await page.waitForTimeout(800);
  // the other three were left fetching 25 MB at a time until the app was closed: over a thousand here
  assert.ok(downs - atEnd <= 3, `${downs - atEnd} more downloads after the test had given up`);
  assert.equal((await stored(page)).wifi.tests.length, 0, 'nothing saved');
});

test('a slow line still gets an upload figure: each piece can finish inside the upload window', skip, async t => {
  const page = await open(t, { tab: 'wifi' });
  // how long one stream takes to send its piece when the streams share a 1 Mbps and a 0.5 Mbps line
  const { secs, window } = await page.evaluate(() => ({
    secs: [1e6 / 8, 0.5e6 / 8].map(Bps => uploadPiece(Bps) * SPEEDTEST.streams / Bps), window: SPEEDTEST.upMs / 1000 }));
  // a quarter-megabyte piece took 8 and 17 seconds, so none finished and both lines read 0 Mbps up
  for (const s of secs) assert.ok(s < window, `a piece takes ${s.toFixed(1)}s, longer than the ${window}s upload`);
});

test('About counts the Wi-Fi tests with everything else on the phone', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.wifi = { target: 200, tests: [{ id: 'w1', room: 'Hall', at: '2026-09-08 20:00', down: 210.5, up: 35, ping: 18 },
    { id: 'w2', room: 'Loft', at: '2026-09-08 20:05', down: 40, up: 9, ping: 30 }] };
  const page = await open(t, { data });
  await page.click('#settingsBtn');
  assert.match(await page.$eval('#view', e => e.textContent.replace(/\s+/g, ' ')), /On this device\s*\d[^.]*· 2 Wi-Fi tests/);
});

test('Wi-Fi tests from a damaged file are put right or dropped', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.wifi = { target: 'fast', tests: [null, 'x', { at: 'last week', room: 'Hall', down: 50 },
    { id: 7, at: '2026-09-01 18:30', room: 12, down: 'lots', up: 40, ping: -3 },
    { at: '2026-09-08 20:00', room: '  ', down: 210.5, up: 35, ping: 18 }] };
  const page = await open(t, { data, tab: 'wifi' });
  const w = await page.evaluate(() => S.wifi);
  assert.equal(w.target, 200);
  assert.deepEqual(w.tests.map(x => [x.at, x.room, x.down, x.up, x.ping, typeof x.id]),
    [['2026-09-08 20:00', 'Somewhere', 210.5, 35, 18, 'string'], ['2026-09-01 18:30', '12', null, 40, null, 'string']]);
  assert.doesNotMatch(await page.$eval('#view', e => e.textContent), /NaN|undefined|null/);
});

/* ---------- the layout: four tabs, the answer first, fewer words ---------- */

test('four tabs: Lists, Games and Wi-Fi live under More, each a tap away', skip, async t => {
  const page = await open(t);
  assert.deepEqual(await page.$$eval('.tabs [role="tab"]', bs => bs.map(b => b.textContent.trim())), ['Home', 'Pay', 'Money', 'More']);
  await page.click('.tabs button[data-tab="more"]'); await page.waitForTimeout(200);
  assert.deepEqual(await page.$$eval('.subnav [data-act="moreTab"]', bs => bs.map(b => b.textContent)), ['House & cards', 'Games', 'Wi-Fi']);
  assert.deepEqual(await page.$$eval('.glance .stat', bs => bs.map(b => b.textContent)), ['1games this year', '0/1house jobs', '100%collections'],
    'the rest at a glance, moved here from Home');
  assert.equal(await page.$eval('#title', e => e.textContent), 'House & cards', 'More opens on the house jobs and cards');
  await page.click('.subnav [data-act="moreTab"][data-v="wifi"]'); await page.waitForTimeout(200);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Wi-Fi');
  // More comes back to the section it was left on
  await page.click('.tabs button[data-tab="home"]'); await page.click('.tabs button[data-tab="more"]'); await page.waitForTimeout(200);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Wi-Fi');
  // each figure at the top is the way into its section
  await page.click('.glance .stat[data-v="games"]'); await page.waitForTimeout(200);
  assert.equal(await page.$eval('#title', e => e.textContent), 'Games');
  assert.equal(await page.$eval('.tabs button.on', e => e.dataset.tab), 'more');
  assert.equal(await page.$eval('.subnav [data-act="moreTab"][aria-pressed="true"]', e => e.dataset.v), 'games');
  // and a link elsewhere that names a section still lands on More, on that section
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(200);
  await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'tab'; b.dataset.tab = 'lists'; b.id = 'x'; document.getElementById('view').append(b); });
  await page.click('#x'); await page.waitForTimeout(200);
  assert.equal(await page.$eval('#title', e => e.textContent), 'House & cards');
  assert.equal(await page.$eval('.tabs button.on', e => e.dataset.tab), 'more');
});

test('undo brings back the More section the change was made on', skip, async t => {
  const page = await open(t, { data: JSON.parse(JSON.stringify(SAMPLE)), tab: 'games' });
  await page.click('[data-act="delGame"]'); await page.waitForTimeout(200);
  await page.click('#dlgForm button[value="ok"]'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).games.length, 0);
  await page.click('[data-act="moreTab"][data-v="wifi"]'); await page.waitForTimeout(200);
  await page.click('#undoBtn'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).games.length, 1, 'the game is back');
  assert.equal(await page.$eval('#title', e => e.textContent), 'Games', 'and so is the screen it went from');
});

test('Money > Now: the answer and the balance box first, how it is worked out a tap away', skip, async t => {
  const page = await open(t, { tab: 'money' });
  const first = await page.$eval('#view .card', c => ({ head: c.querySelector('h2').firstChild.textContent.trim(),
    amt: c.querySelector('.flowhero .amt').textContent, box: !!c.querySelector('[data-set="money.balance"]'), after: c.querySelector('.results .total').textContent.replace(/\s+/g, ' ') }));
  assert.equal(first.head, 'Free to spend');
  assert.ok(first.box, 'the balance box is in the first card');
  assert.match(first.after, /After pay lands on 25\sSep/);
  assert.equal(await page.isVisible(WORKING), false, 'the working is folded');
  await unfold(page, 'flowhow');
  assert.equal(await page.isVisible(WORKING), true);
  assert.match(await page.$eval(WORKING, e => e.textContent.replace(/\s+/g, ' ')), /Balance today[\s\S]*Balance the morning of pay day[\s\S]*Balance after pay/);
  // the settings are folded at the bottom, and a fold opened stays open through a change
  assert.equal(await page.isVisible('[data-set="money.buffer"]'), false);
  await unfold(page, 'nowset');
  await page.fill('[data-set="money.buffer"]', '450'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).money.buffer, 450);
  assert.equal(await page.isVisible('[data-set="money.buffer"]'), true, 'still open after the redraw');
});

test('Home has one figure in colour, and the rest are plain', skip, async t => {
  const page = await open(t);
  const tiles = await page.$$eval('.tile', ts => ts.map(x => [x.querySelector('.cap').textContent, x.classList.contains('plain')]));
  assert.equal(tiles.length, 4);
  assert.deepEqual(tiles.filter(([, plain]) => !plain).map(([cap]) => cap), ['Safe to spend']);
});

test('long explanations fold under How this works, shut until asked for', skip, async t => {
  const page = await open(t, { tab: 'money' });
  await page.click('[data-act="moneyTab"][data-v="saving"]'); await page.waitForTimeout(200);
  const hows = await page.$$eval('#view details.how', ds => ds.map(d => [d.dataset.key, d.open, d.querySelector('summary').textContent]));
  assert.deepEqual(hows.map(h => h[0]), ['how-pot', 'how-goals', 'how-debts']);
  assert.ok(hows.every(h => !h[1] && h[2] === 'How this works'), 'all shut, all saying the same');
  assert.equal(await page.isVisible('details[data-key="how-debts"] .note'), false);
  await page.click('details[data-key="how-debts"] summary'); await page.waitForTimeout(150);
  assert.match(await page.$eval('details[data-key="how-debts"] .note', e => e.textContent), /Balances look after themselves/);
  await goTab(page, 'pay'); await page.waitForTimeout(200);
  assert.deepEqual(await page.$$eval('#view details.how', ds => ds.map(d => d.dataset.key)), ['how-hours', 'how-payslip', 'how-hpa', 'how-payset']);
});

test('the Pay card says which payslip hours go in which box, and why a payslip is out', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.pay.fixed = [{ name: 'Tech scheme', amount: 48.2, treatment: 'After-tax', from: '', to: '' }];
  const page = await open(t, { on: '2026-09-22', data, tab: 'pay' });
  const labels = await page.$$eval('#view .hours label', ls => ls.map(l => l.textContent));
  assert.deepEqual(labels, ['Overtime hours', 'Sunday premium hours'], 'the Sunday box says it is the premium hours');
  const fold = 'details[data-key="how-hours"]';
  assert.equal(await page.$eval(`${fold} summary`, e => e.textContent), 'Which hours go where');
  assert.equal(await page.isVisible(`${fold} .note`), false, 'shut until asked for');
  await page.click(`${fold} summary`); await page.waitForTimeout(150);
  assert.match(await page.$eval(`${fold} .note`, e => e.textContent), /ending “@ T”.*RDW, RDW Sunday, Overtime and Overtime Sun/s);

  const box = '[data-set="pay.actual.2026-09-25"]';
  const projected = +(await page.$eval(box, e => e.placeholder));
  const type = async v => { await page.fill(box, v.toFixed(2)); await page.dispatchEvent(box, 'change'); await page.waitForTimeout(350); };
  const hint = () => page.$eval('#view', e => (e.querySelector('.payhint') || { textContent: '' }).textContent.replace(/\s+/g, ' '));
  assert.equal(await hint(), '', 'nothing to explain before a payslip is typed');
  // the scheme has finished bar its last 6p: the payslip is £48.14 more, and the card names the line
  await type(projected + 48.14);
  assert.match(await hint(), /about the £48\.20 for Tech scheme\. If it has stopped, give it an end date under Every period/);
  // out by something that is no line: look at the hours
  await type(projected + 17.74);
  assert.match(await hint(), /Check the hours match the payslip\. Which hours go where above/);
  // spot on: nothing to say
  await type(projected);
  assert.equal(await hint(), '');
});

test('Wi-Fi shows each spot against its first test: what it was, and the change', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.wifi = { target: 200, tests: [
    { id: 'w4', room: 'Hall', at: '2026-09-08 20:00', down: 120.5, up: 30, ping: 12 },
    { id: 'w3', room: 'Loft', at: '2026-09-08 19:55', down: 22.4, up: 6, ping: 31 },
    { id: 'w2', room: 'Hall', at: '2026-09-05 18:00', down: 64, up: 20, ping: 15 },
    { id: 'w1', room: 'Hall', at: '2026-09-01 18:00', down: 40, up: 10, ping: 25 },
    { id: 'w0', room: 'Loft', at: '2026-09-01 18:05', down: 30, up: 8, ping: 28 }] };
  const page = await open(t, { data, tab: 'wifi' });
  const rooms = await page.$$eval('.wroom', rs => rs.map(r => [r.querySelector('.l b').textContent, r.querySelector('.l small').textContent.replace(/\s/g, ' '),
    (r.querySelector('.wdelta') || {}).textContent || '', (r.querySelector('.wdelta') || { className: '' }).className]));
  assert.deepEqual(rooms, [
    ['Hall', '3 tests · last yesterday 20:00 · was 40.0 on 01 Sep', '+80.5', 'wdelta pos'],
    ['Loft', '2 tests · last yesterday 19:55 · was 30.0 on 01 Sep', '−7.6', 'wdelta neg']]);
});

/* ---------- bank feeds ----------
   The relay is pretended here, at its own address, the way the Wi-Fi tests
   pretend Cloudflare: every call is recorded, and each path answers from the
   test's own table (an { status, body } for an error, 'abort' for no answer). */
const RELAY = 'https://decs-bank.test.workers.dev';
const REL_H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Content-Type': 'application/json' };
const BANK_LIST = { banks: [{ name: 'American Express', country: 'GB', days: 90 }, { name: 'Barclays Personal', country: 'GB', days: 180 }, { name: 'Monzo', country: 'GB', days: 180 }] };
function fakeRelay(answers = {}) {
  const calls = [];
  const setup = page => page.route(RELAY + '/**', async route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: REL_H });
    const u = new URL(r.url());
    const call = { path: u.pathname, q: Object.fromEntries(u.searchParams), body: r.postData() ? JSON.parse(r.postData()) : null };
    calls.push(call);
    let a = answers[u.pathname];
    if (typeof a === 'function') a = await a(call, calls);
    if (a === undefined) a = { '/banks': BANK_LIST, '/health': { ok: true, checks: [] }, '/unlink': { ok: true } }[u.pathname] || {};
    if (a === 'abort') return route.abort();
    return route.fulfill({ status: a.status || 200, headers: REL_H, body: JSON.stringify(a.status ? a.body : a) });
  });
  return { calls, setup, reads: () => calls.filter(c => c.path === '/balances').map(c => c.q.account) };
}
const BANK_LINK = (extra = {}) => Object.assign({ bank: 'Barclays Personal', session: 'sess-bank-0001', until: '2027-03-08T09:00:00Z',
  accounts: [{ uid: 'acc-cur-0001', label: 'Bank Account', type: 'CACC', currency: 'GBP', ends: '5678', limit: 500 }],
  account: 'acc-cur-0001', at: null, figure: null, how: null, gone: false }, extra);
const AMEX_LINK = (extra = {}) => Object.assign({ bank: 'American Express', session: 'sess-amex-0001', until: '2026-12-08T09:00:00Z',
  accounts: [{ uid: 'acc-amex-0001', label: 'Platinum Cashback', type: 'CARD', currency: 'GBP', ends: '1004', limit: 5000 }],
  account: 'acc-amex-0001', at: null, figure: null, how: null, gone: false }, extra);
const withFeeds = (feeds, money = {}) => { const d = JSON.parse(JSON.stringify(SAMPLE));
  d.feeds = Object.assign({ relay: RELAY, bank: null, amex: null, pending: null }, feeds); Object.assign(d.money, money); return d; };
const bals = (...rows) => ({ balances: rows.map(([type, amount]) => ({ type, amount, currency: 'GBP', at: null })) });
const settle = page => page.waitForTimeout(400);

test('bank feeds: the relay address is tidied up, checked, and a wrong one refused', skip, async t => {
  const relay = fakeRelay({ '/health': { ok: true, checks: [{ ok: true, text: 'Application ID is set' }] } });
  const page = await open(t, { setup: relay.setup, feeds: true });
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.match(await page.$eval('#feeds', e => e.textContent), /Bank feedsoff/);
  assert.ok(await page.$('#feeds details[data-key="feedsetup"]'), 'how to set it up is there, folded');
  // pasted however it comes: no https, a path and a slash on the end
  await page.fill('#fb_relay', 'decs-bank.test.workers.dev/some/path/');
  await page.press('#fb_relay', 'Tab'); await settle(page);
  assert.equal((await stored(page)).feeds.relay, RELAY);
  assert.match(await page.$eval('#feeds .row', e => e.textContent), /decs-bank\.test\.workers\.dev · Ready/);
  assert.deepEqual(relay.calls.map(c => c.path), ['/health'], 'checked as soon as it is saved');
  assert.equal(await page.$eval('#undoBtn', b => b.hidden), true, 'a setting, not a figure: nothing to undo');
  // a plain http address is not one the relay can be at
  await page.click('[data-act="feedRelayEdit"]'); await page.waitForTimeout(150);
  await page.fill('#fb_relay', 'http://example.com'); await page.press('#fb_relay', 'Tab'); await settle(page);
  assert.match(await page.$eval('#toast', e => e.textContent), /isn't a web address/);
  assert.equal((await stored(page)).feeds.relay, RELAY, 'left as it was');
});

test('bank feeds: choose the bank, approve it there, come back, and the balance fills itself in', skip, async t => {
  let claims = 0;
  const relay = fakeRelay({
    '/link': { url: 'https://auth.enablebanking.test/ais/start?sessionid=abc', until: '2027-03-08T08:00:00.000Z' },
    '/claim': () => ++claims < 2 ? { waiting: true } : { session: 'sess-new-0001', bank: 'Barclays Personal', country: 'GB', until: '2027-03-08T09:00:00Z',
      accounts: [{ uid: 'acc-sav-0001', label: 'Rainy Day Saver', type: 'SVGS', currency: 'GBP', ends: '9911', limit: null, hash: 'x' },
        { uid: 'acc-cur-0001', label: 'Bank Account', type: 'CACC', currency: 'GBP', ends: '5678', limit: 500, hash: 'y' }] },
    // £500 overdraft inside the available figure, and £60 still pending
    '/balances': call => call.q.account === 'acc-cur-0001' ? bals(['ITBD', '300.00'], ['ITAV', '740.00']) : bals(['ITBD', '2500.00']),
  });
  const page = await open(t, { data: withFeeds({}), setup: async p => {
    await relay.setup(p);
    await p.context().route('https://auth.enablebanking.test/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Your bank</p>' }));
  } });
  assert.deepEqual(relay.reads(), [], 'nothing linked, nothing read');
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="feedPick"][data-slot="bank"]'); await page.waitForSelector('#fb_pick');
  assert.deepEqual(await page.$$eval('#fb_pick option', o => o.map(x => x.textContent)), ['Choose…', 'American Express', 'Barclays Personal', 'Monzo']);
  await page.selectOption('#fb_pick', 'Barclays Personal');
  await page.click('[data-act="feedConnect"][data-slot="bank"]');
  await page.waitForSelector('a[data-act="feedGo"]');
  const go = await page.$eval('a[data-act="feedGo"]', a => ({ href: a.href, text: a.textContent, target: a.target }));
  assert.deepEqual(go, { href: 'https://auth.enablebanking.test/ais/start?sessionid=abc', text: 'Go to Barclays Personal', target: '_blank' });
  const started = relay.calls.find(c => c.path === '/link').body;
  assert.equal(started.name, 'Barclays Personal'); assert.equal(started.country, 'GB');
  assert.match(started.state, /^[A-Za-z0-9_-]{24}$/, 'a random ticket to collect the link with');
  assert.equal(started.back, origin + '/index.html');
  assert.equal((await stored(page)).feeds.pending.state, started.state, 'kept, in case the phone closes the app meanwhile');

  // off to the bank, and back
  const [bankPage] = await Promise.all([page.waitForEvent('popup'), page.click('a[data-act="feedGo"]')]);
  await bankPage.close();
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).money.balance === 240, null, { timeout: 15000 });
  assert.ok(claims >= 2, 'asked again until the bank had answered');
  assert.ok(relay.calls.filter(c => c.path === '/claim').every(c => c.q.state === started.state));
  const s = await stored(page);
  assert.equal(s.feeds.pending, null);
  assert.equal(s.feeds.bank.session, 'sess-new-0001');
  assert.equal(s.feeds.bank.account, 'acc-cur-0001', 'the current account, not the savings');
  assert.deepEqual(relay.reads(), ['acc-cur-0001']);
  assert.equal(s.money.balance, 240, 'the available figure, less the overdraft it had in it');
  assert.equal(s.money.balanceOn, '2026-09-09', 'dated today, as if typed');
  assert.deepEqual(s.money.balanceLog.slice(-1)[0], { on: '2026-09-09', balance: 240, adj: 0 }, 'and logged for the spending sums');
  assert.match(await page.$eval('.feedrow[data-slot="bank"]', e => e.textContent), /Barclays Personal.*Bank Account ••5678 · £240\.00 at \d\d:\d\d · until 8\sMar\s2027/);

  await goTab(page, 'money'); await page.waitForTimeout(200);
  assert.equal(await page.$('[data-set="money.balance"]'), null, 'kept up to date, so no box to type in');
  assert.match(await page.$eval('.readrow[data-slot="bank"]', e => e.textContent), /Bank balance today\s*£240\.00\s*Edit/);
  assert.match(await page.$eval('.feedline[data-slot="bank"]', e => e.textContent), /From Barclays Personal at \d\d:\d\d\.Refresh/);
  assert.equal(await page.$eval('#undoBtn', b => b.getAttribute('aria-label')), 'Undo the balance from Barclays Personal');
  // undo takes the figure back, never the link
  await page.click('#undoBtn'); await page.waitForTimeout(300);
  const u = await stored(page);
  assert.equal(u.money.balance, 1000);
  assert.equal(u.feeds.bank.session, 'sess-new-0001');
  // another account on the same link, chosen in Settings, is read at once
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await unfold(page, 'feedmanage');
  await page.selectOption('#feeds select[data-feed-account="bank"]', 'acc-sav-0001'); await settle(page);
  assert.deepEqual(relay.reads(), ['acc-cur-0001', 'acc-sav-0001']);
  assert.equal((await stored(page)).money.balance, 2500);
});

test('bank feeds: a bank that turns the link down, or passes on no accounts, says so and links nothing', skip, async t => {
  let answer = { error: 'access_denied', message: 'Cancelled by user' };
  const relay = fakeRelay({ '/link': { url: 'https://auth.enablebanking.test/x' }, '/claim': () => answer });
  const page = await open(t, { data: withFeeds({}), setup: relay.setup });
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await page.click('[data-act="feedConnect"][data-slot="amex"]'); await page.waitForSelector('a[data-act="feedGo"]');
  assert.equal(relay.calls.find(c => c.path === '/link').body.name, 'American Express', 'the card needs no choosing');
  await page.evaluate(() => dispatchEvent(new Event('focus'))); await settle(page);
  assert.match(await page.$eval('#feeds', e => e.textContent), /American Express didn't link: Cancelled by user\./);
  assert.equal((await stored(page)).feeds.amex, null);
  answer = { session: 'sess-x-0001', bank: 'American Express', until: null, accounts: [] };
  await page.click('[data-act="feedConnect"][data-slot="amex"]'); await page.waitForSelector('a[data-act="feedGo"]');
  await page.evaluate(() => dispatchEvent(new Event('focus'))); await settle(page);
  assert.match(await page.$eval('#feeds', e => e.textContent), /no accounts came back/);
  assert.equal((await stored(page)).feeds.amex, null);
  // and one started but given up on goes back to the button
  await page.click('[data-act="feedConnect"][data-slot="amex"]'); await page.waitForSelector('[data-act="feedCancel"]');
  answer = { waiting: true };
  await page.click('[data-act="feedCancel"]'); await page.waitForTimeout(200);
  assert.equal((await stored(page)).feeds.pending, null);
  assert.ok(await page.$('[data-act="feedConnect"][data-slot="amex"]'));
});

test('bank feeds: the card fills in from American Express, and Pay now holds until the payment lands', skip, async t => {
  let owed = '-912.40';
  const relay = fakeRelay({ '/balances': () => bals(['ITBD', owed], ['ITAV', '4087.60']) });
  const page = await open(t, { data: withFeeds({ amex: AMEX_LINK({ until: '2026-12-08T09:00:00Z' }) }), tab: 'money', setup: relay.setup });
  await settle(page);
  assert.equal((await stored(page)).money.amex, 912.4, 'what is owed, not the credit left');
  assert.match(await page.$eval('.readrow[data-slot="amex"]', e => e.textContent), /Card balance owed\s*£912\.40/);
  assert.match(await page.$eval('.feedline[data-slot="amex"]', e => e.textContent), /From American Express at \d\d:\d\d/);
  await page.click('[data-act="amexClear"]'); await settle(page);
  let s = await stored(page);
  assert.equal(s.money.amex, 0);
  assert.deepEqual(s.money.amexHold, { was: 912.4, on: '2026-09-09' });
  // American Express has not shown the payment yet: the figure it gives would put the card back
  await page.click('[data-act="feedRefresh"][data-slot="amex"]'); await settle(page);
  assert.equal((await stored(page)).money.amex, 0, 'still paid');
  assert.match(await page.$eval('.feedline[data-slot="amex"]', e => e.textContent), /kept until American Express shows the payment, at most until 14\sSep/);
  // and now it has, with a little spent on the card since
  owed = '-12.40';
  await page.click('[data-act="feedRefresh"][data-slot="amex"]'); await settle(page);
  s = await stored(page);
  assert.equal(s.money.amex, 12.4); assert.equal(s.money.amexHold, null);
  // a figure typed by hand holds the same way
  await page.click('[data-act="feedEdit"][data-slot="amex"]'); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.set), 'money.amex', 'Edit opens the box, ready to type');
  await page.fill('[data-set="money.amex"]', '0'); await page.press('[data-set="money.amex"]', 'Tab'); await settle(page);
  assert.deepEqual((await stored(page)).money.amexHold, { was: 12.4, on: '2026-09-09' });
  assert.deepEqual(relay.reads(), ['acc-amex-0001', 'acc-amex-0001', 'acc-amex-0001']);
});

test('bank feeds: after Pay now the bank balance keeps the payment off until it leaves the account', skip, async t => {
  let bank = '1000.00';
  const relay = fakeRelay({ '/balances': c => c.q.account === 'acc-amex-0001' ? bals(['ITBD', '-900.00']) : bals(['XPCD', bank]) });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK(), amex: AMEX_LINK({ until: '2027-03-08T09:00:00Z' }) }, { overdraft: 0 }),
    tab: 'money', setup: relay.setup });
  await settle(page);
  let m = (await stored(page)).money;
  assert.equal(m.balance, 1000); assert.equal(m.amex, 900);
  await page.click('[data-act="amexClear"]'); await settle(page);
  m = (await stored(page)).money;
  assert.equal(m.balanceAdj, -900);
  assert.deepEqual(m.payHold, { amt: 900, was: 1000, on: '2026-09-09' });
  // the bank is read again before the payment has gone: it must not put the £900 back
  await page.click('[data-act="feedRefresh"][data-slot="bank"]'); await settle(page);
  m = (await stored(page)).money;
  assert.equal(m.balance, 1000); assert.equal(m.balanceAdj, -900, 'still off');
  assert.ok(m.payHold && m.amexUndo, 'still waiting, and Pay now can still be undone');
  assert.match(await page.$eval('.feedline[data-slot="bank"]', e => e.textContent),
    /£900\.00 paid to the card stays off until Barclays Personal shows it, at most until 14\sSep/);
  // and now it has gone, with £20 spent besides
  bank = '80.00';
  await page.click('[data-act="feedRefresh"][data-slot="bank"]'); await settle(page);
  m = (await stored(page)).money;
  assert.equal(m.balance, 80); assert.equal(m.balanceAdj, 0); assert.equal(m.payHold, null);
  assert.equal(m.balanceLog[m.balanceLog.length - 1].adj, -900, 'logged with the reading it left in, so it is not counted as spent');
});

test('bank feeds: a bill that has left the bank ticks itself off, and the rest shows where the money went', skip, async t => {
  const txns = { transactions: [
    { id: 'E1', date: '2026-09-08', amount: 168, currency: 'GBP', name: 'LEEDS CITY COUNCIL · CTAX 4471', pending: false },
    { id: 'E2', date: '2026-09-07', amount: 42.1, currency: 'GBP', name: 'TESCO STORES 2231', pending: false },
    { id: 'E3', date: '2026-09-08', amount: 3.8, currency: 'GBP', name: 'PRET A MANGER 0042', pending: false },
    { id: 'E4', date: '2026-09-09', amount: 4.2, currency: 'GBP', name: 'PRET A MANGER 0042', pending: true },
    { id: 'E5', date: '2026-09-02', amount: 780, currency: 'GBP', name: 'HOMES LETTINGS', pending: false },
  ] };
  const relay = fakeRelay({ '/balances': bals(['XPCD', '1000.00']), '/transactions': txns });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), tab: 'money', setup: relay.setup });
  await settle(page);
  const tx = relay.calls.find(c => c.path === '/transactions');
  assert.deepEqual(tx.q, { account: 'acc-cur-0001', from: '2026-08-05' }, 'five weeks back, for the account being read');
  let d = await stored(page);
  const ct = d.money.bills.find(b => b.name === 'Council Tax');
  assert.deepEqual(ct.gone, { '2026-09': '2026-09-08' }, 'due on the 14th, gone on the 8th');
  assert.equal(d.feeds.bank.ticked['2|2026-09'], 'i:E1');
  assert.ok(!d.money.bills.find(b => b.name === 'Rent').gone, 'rent was due on the 1st: claimed, not ticked');
  assert.match(await page.$eval('#toast', e => e.textContent), /Council Tax has left Barclays Personal: ticked off/);
  assert.match(await page.$eval('.ledger.ticks', e => e.textContent), /Council Tax.*left Barclays Personal 0?8\sSep/);
  // where the rest went: bills left out
  const went = await page.$eval('#went', e => e.textContent);
  assert.match(went, /Tesco Stores.*£42\.10/); assert.match(went, /Pret A Manger2 payments.*£8\.00/);
  assert.doesNotMatch(went.split('Latest payments')[0], /Council|Homes/);
  assert.match(went, /£50\.10/);
  // not this one after all: unticked, and it stays unticked when the bank is read again
  await page.click('.ledger.ticks button.paid.on'); await settle(page);
  await page.click('[data-act="feedRefresh"][data-slot="bank"]'); await settle(page);
  d = await stored(page);
  assert.ok(!d.money.bills.find(b => b.name === 'Council Tax').gone, 'left unticked');
  assert.deepEqual(d.feeds.bank.refused, ['2|2026-09']);
  assert.deepEqual(d.feeds.bank.ticked, {});
  assert.equal(relay.calls.filter(c => c.path === '/transactions').length, 2, 'read again when refreshed by hand');
});

test('bank feeds: payments are read at most once an hour, and a bank that will not give them still gives the balance', skip, async t => {
  let n = 0;
  const relay = fakeRelay({ '/balances': () => bals(['XPCD', String(1000 - 10 * n++)]), '/transactions': { status: 502, body: { error: 'BANK_API_ERROR', message: 'Not supported' } } });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), tab: 'money', setup: relay.setup, allow: /status of 502/ });
  await settle(page);
  assert.equal((await stored(page)).money.balance, 1000);
  assert.equal((await stored(page)).feeds.bank.txnAt, null, 'not read, so tried again next time');
  assert.equal(await page.$('#went'), null);
});

test('bank feeds: a linked balance is shown rather than typed, with Edit for when it is wrong', skip, async t => {
  const relay = fakeRelay({ '/balances': bals(['XPCD', '1000.00']) });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), tab: 'money', setup: relay.setup });
  await settle(page);
  assert.equal(await page.$('[data-set="money.balance"]'), null);
  await page.click('[data-act="feedEdit"][data-slot="bank"]'); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.set), 'money.balance');
  await page.fill('[data-set="money.balance"]', '950'); await page.press('[data-set="money.balance"]', 'Tab'); await settle(page);
  assert.equal((await stored(page)).money.balance, 950, 'typed, and used until the next reading');
  assert.ok(await page.$('[data-set="money.balance"]'), 'the box stays open until Done');
  await page.click('[data-act="feedEditDone"][data-slot="bank"]'); await page.waitForTimeout(150);
  assert.match(await page.$eval('.readrow[data-slot="bank"]', e => e.textContent), /£950\.00/);
});

test('bank feeds: pulling down from the top of Home reads every link again', skip, async t => {
  let n = 0;
  const relay = fakeRelay({ '/balances': c => c.q.account === 'acc-amex-0001' ? bals(['ITBD', '-100.00']) : bals(['XPCD', String(1000 + 10 * n++)]) });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK(), amex: AMEX_LINK({ until: '2027-03-08T09:00:00Z' }) }), setup: relay.setup, touch: true });
  await settle(page);
  assert.equal(relay.reads().length, 2, 'both read on opening');
  const pull = (dy) => page.evaluate(dy => {
    const at = y => [new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: y })];
    const fire = (type, y) => document.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : at(y), changedTouches: at(y), bubbles: true }));
    fire('touchstart', 150); fire('touchmove', 150 + dy / 2);
    const mid = { shown: !document.getElementById('ptr').hidden };
    fire('touchmove', 150 + dy); fire('touchend', 150 + dy);
    return mid;
  }, dy);
  assert.deepEqual(await pull(40), { shown: true }, 'the arrow comes down with the finger');
  await settle(page);
  assert.equal(relay.reads().length, 2, 'not far enough: nothing read');
  await pull(120); await settle(page);
  assert.deepEqual(relay.reads().slice(2).sort(), ['acc-amex-0001', 'acc-cur-0001'], 'far enough: both read again, inside 15 minutes');
  assert.equal((await stored(page)).money.balance, 1010);
  assert.match(await page.$eval('#toast', e => e.textContent), /Updated from Barclays Personal and American Express/);
  assert.equal(await page.$eval('#ptr', e => e.hidden), true, 'and the arrow goes once it is done');
});

/* The phone's side of Web Push, which headless Chromium has no push service
   for: permission granted, and a subscription handed back. */
const pushPhone = relay => async page => {
  await relay.setup(page);
  await page.addInitScript(() => {
    window.__subs = 0;
    Notification.requestPermission = async () => 'granted';
    const sub = { toJSON: () => ({ endpoint: 'https://push.example.net/send/abc', keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } }), unsubscribe: async () => true };
    const reg = { pushManager: { getSubscription: async () => (window.__subs ? sub : null), subscribe: async o => { window.__subs++; window.__key = o.applicationServerKey.length; return sub; } } };
    Object.defineProperty(ServiceWorkerContainer.prototype, 'ready', { get: () => Promise.resolve(reg) });
    ServiceWorkerContainer.prototype.getRegistration = async () => reg;
  });
};
test('bank feeds: the morning summary is turned on in Settings, and kept up to date with the figures', skip, async t => {
  let planStatus = 200;
  const relay = fakeRelay({ '/balances': bals(['XPCD', '1000.00']), '/push/key': { key: 'B' + 'A'.repeat(86) },
    '/push/subscribe': { id: 'p'.repeat(32), sent: true }, '/push/plan': () => planStatus === 200 ? { ok: true } : { status: 404, body: { error: 'PUSH_UNKNOWN', message: 'No such subscription' } },
    '/push/unsubscribe': { ok: true } });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), setup: pushPhone(relay), allow: /status of 404/ });
  await settle(page);
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.match(await page.$eval('#pushrow', e => e.textContent), /Morning summaryA notification at 8am/);
  await page.click('[data-act="pushOn"]');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('decs-stuff-v1')).feeds.push, null, { timeout: 5000 });
  assert.deepEqual((await stored(page)).feeds.push, { id: 'p'.repeat(32), on: '2026-09-09' });
  assert.equal(await page.evaluate(() => window.__key), 65, 'subscribed with the relay\'s key');
  const sub = relay.calls.find(c => c.path === '/push/subscribe').body;
  assert.equal(sub.subscription.endpoint, 'https://push.example.net/send/abc');
  assert.equal(sub.plan.on, '2026-09-09'); assert.equal(sub.plan.payday, '2026-09-25');
  assert.equal(sub.plan.account, 'acc-cur-0001', 'the balance is the bank\'s own, read today: the relay may read it again');
  assert.equal(sub.plan.type, 'XPCD'); assert.equal(sub.plan.bank, 1000);
  assert.ok(sub.plan.bills.some(b => b.n === 'Council Tax' && b.d === '2026-09-14' && b.a === 168));
  assert.match(await page.$eval('#toast', e => e.textContent), /one is on its way now/);
  assert.match(await page.$eval('#pushrow', e => e.textContent), /On: at 8am each day/);
  // a change to the figures goes to the relay a moment later, once
  await goTab(page, 'money'); await unfold(page, 'nowset');
  await page.fill('[data-set="money.buffer"]', '500'); await page.press('[data-set="money.buffer"]', 'Tab');
  await page.waitForTimeout(3200);
  const plans = relay.calls.filter(c => c.path === '/push/plan');
  assert.equal(plans.length, 1);
  assert.equal(plans[0].body.id, 'p'.repeat(32));
  assert.equal(plans[0].body.plan.safe, sub.plan.safe - 200, 'the bigger buffer is in it');
  // a relay that has lost it says so
  planStatus = 404;
  await page.fill('[data-set="money.buffer"]', '400'); await page.press('[data-set="money.buffer"]', 'Tab');
  await page.waitForTimeout(3200);
  assert.equal((await stored(page)).feeds.push.lost, true);
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.match(await page.$eval('#pushrow', e => e.textContent), /lost it.*Turn on again/);
  // and off
  planStatus = 200;
  await page.click('[data-act="pushOn"]');
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('decs-stuff-v1')).feeds.push.lost, null, { timeout: 5000 });
  await page.click('[data-act="pushOff"]'); await settle(page);
  assert.equal((await stored(page)).feeds.push, null);
  assert.deepEqual(relay.calls.filter(c => c.path === '/push/unsubscribe').map(c => c.body), [{ id: 'p'.repeat(32) }]);
});

test('bank feeds: a bank that does not say its overdraft limit has the one set here taken off', skip, async t => {
  const relay = fakeRelay({ '/balances': bals(['ITBD', '300.00'], ['ITAV', '740.00']) });   // £500 overdraft in it, £60 pending
  const link = BANK_LINK(); link.accounts[0].limit = null;
  const page = await open(t, { data: withFeeds({ bank: link }, { overdraft: 500 }), setup: relay.setup });
  await settle(page);
  assert.equal((await stored(page)).money.balance, 240, 'not 300, which leaves out the £60 still pending');
});

test('bank feeds: read on opening and on coming back, but not more than every 15 minutes', skip, async t => {
  const relay = fakeRelay({ '/balances': bals(['XPCD', '1180.00']) });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), setup: relay.setup });
  await settle(page);
  assert.deepEqual(relay.reads(), ['acc-cur-0001'], 'read as the app opens');
  await page.evaluate(() => { dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  await settle(page);
  assert.equal(relay.reads().length, 1, 'not again a moment later');
  for (const [at, reads] of [['2026-09-09T08:50:00Z', 0], ['2026-09-09T08:40:00Z', 1]]) {
    const r = fakeRelay({ '/balances': bals(['XPCD', '1180.00']) });
    const p = await open(t, { data: withFeeds({ bank: BANK_LINK({ at, figure: 1180 }) }), setup: r.setup });
    await settle(p);
    assert.equal(r.reads().length, reads, `last read at ${at}`);
  }
});

test('bank feeds: a link that has ended says so on Home and stops asking; one ending soon gives notice', skip, async t => {
  const relay = fakeRelay({ '/balances': call => call.q.account === 'acc-cur-0001'
    ? { status: 410, body: { error: 'EXPIRED_SESSION', message: 'Session is expired' } } : bals(['ITBD', '-50.00']) });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK(), amex: AMEX_LINK({ until: '2026-09-14T09:00:00Z' }) }), setup: relay.setup,
    allow: /Failed to load resource/ });
  await settle(page);
  assert.equal((await stored(page)).feeds.bank.gone, true);
  await page.click('.tabs button[data-tab="home"]'); await page.waitForTimeout(200);
  const attn = await page.$$eval('.attnrow', r => r.map(x => x.textContent.replace(/\s+/g, ' ')));
  assert.ok(attn.some(x => /The Barclays Personal link has ended\. Your balance has stopped updating/.test(x)), attn.join(' | '));
  assert.ok(attn.some(x => /The American Express link ends in 5 days\./.test(x)), attn.join(' | '));
  assert.equal(await page.$eval('.attnrow.bad', e => e.dataset.tab), 'settings', 'one tap to where it is fixed');
  await page.evaluate(() => dispatchEvent(new Event('focus'))); await settle(page);
  assert.equal(relay.reads().filter(a => a === 'acc-cur-0001').length, 1, 'an ended link is not asked again');
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.ok(await page.$('.feedrow[data-slot="bank"] [data-act="feedConnect"][data-bank="Barclays Personal"]'), 'connect again, to the same bank');
  assert.ok(await page.$('.feedrow[data-slot="amex"] [data-act="feedConnect"]'), 'and the card, before it runs out');
});

test('bank feeds: no signal leaves the last figure alone and says so', skip, async t => {
  const relay = fakeRelay({ '/balances': 'abort' });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK({ at: '2026-09-08T18:02:00Z', figure: 1000 }) }), tab: 'money', setup: relay.setup,
    allow: /Failed to load resource/ });
  await settle(page);
  assert.equal((await stored(page)).money.balance, 1000);
  assert.match(await page.$eval('.feedline[data-slot="bank"]', e => e.textContent), /The relay could not be reached\. Showing the last figure\./);
  assert.equal(await page.$eval('.feedline[data-slot="bank"]', e => e.className), 'feedline bad');
});

test('bank feeds: a figure arriving while a box is being typed in waits, and the typing is kept', skip, async t => {
  let answer;
  const held = new Promise(r => { answer = r; });
  const relay = fakeRelay({ '/balances': () => held });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), tab: 'money', setup: relay.setup });
  await unfold(page, 'nowset');
  await page.click('[data-set="money.buffer"]');
  await page.fill('[data-set="money.buffer"]', '45');
  answer(bals(['XPCD', '880.00'])); await settle(page);
  assert.equal((await stored(page)).money.balance, 880, 'the figure is in');
  assert.equal(await page.$eval('[data-set="money.buffer"]', e => e.value), '45', 'and the box still has what was typed');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.set), 'money.buffer');
  await page.press('[data-set="money.buffer"]', 'Tab'); await settle(page);
  assert.equal((await stored(page)).money.buffer, 45);
  assert.match(await page.$eval('.readrow[data-slot="bank"]', e => e.textContent), /£880\.00/, 'drawn once the box was left');
});

test('bank feeds: undo, a restored backup and clearing the data all keep this phone\'s links', skip, async t => {
  const relay = fakeRelay({ '/balances': bals(['XPCD', '1000.00']) });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), tab: 'money', setup: relay.setup });
  await settle(page);
  await unfold(page, 'nowset');
  await page.fill('[data-set="money.buffer"]', '50'); await page.press('[data-set="money.buffer"]', 'Tab'); await settle(page);
  await page.click('#undoBtn'); await settle(page);
  assert.equal((await stored(page)).feeds.bank.session, 'sess-bank-0001', 'undo');
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  const old = JSON.parse(JSON.stringify(SAMPLE)); old.feeds = { relay: 'https://someone-else.workers.dev', bank: null, amex: AMEX_LINK(), pending: null };
  await page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await settle(page);
  let f = (await stored(page)).feeds;
  assert.equal(f.relay, RELAY, 'this phone\'s relay'); assert.equal(f.bank.session, 'sess-bank-0001', 'and its own link');
  assert.equal(f.amex.session, 'sess-amex-0001', 'what the backup had and this phone had not');
  await page.click('[data-act="reset"]'); await page.waitForTimeout(150);
  assert.match(await page.$eval('#dlgForm p', e => e.textContent), /Your bank feeds stay linked/);
  await page.click('#dlgForm button[value="ok"]'); await settle(page);
  f = (await stored(page)).feeds;
  assert.equal(f.bank.session, 'sess-bank-0001', 'clearing the figures');
});

test('bank feeds: disconnecting ends the link at the bank and leaves the figures as they are', skip, async t => {
  const relay = fakeRelay({ '/balances': bals(['XPCD', '640.00']) });
  const page = await open(t, { data: withFeeds({ bank: BANK_LINK() }), setup: relay.setup });
  await settle(page);
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  await unfold(page, 'feedmanage');
  await page.click('[data-act="feedDrop"][data-slot="bank"]'); await page.waitForTimeout(150);
  assert.match(await page.$eval('#dlgTitle', e => e.textContent), /Disconnect Barclays Personal\?/);
  await page.click('#dlgForm button[value="ok"]'); await settle(page);
  const s = await stored(page);
  assert.equal(s.feeds.bank, null);
  assert.equal(s.money.balance, 640, 'the last figure stays');
  assert.deepEqual(relay.calls.filter(c => c.path === '/unlink').map(c => c.body), [{ session: 'sess-bank-0001' }]);
  await goTab(page, 'money'); await page.waitForTimeout(200);
  assert.match(await page.$eval('.feedline', e => e.textContent), /Typed by you\.Read it from your bank/);
});

test('bank feeds are put away: no card in Settings until ?feeds or a relay already set', skip, async t => {
  const relay = fakeRelay();
  const page = await open(t, { setup: relay.setup });
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.equal(await page.$('#feeds'), null, 'nothing to set up: no card');
  await page.goto(origin + '/index.html?feeds'); await page.waitForSelector('#view .card');
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.ok(await page.$('#fb_relay'), '?feeds: asks for a relay');
  await page.fill('#fb_relay', 'decs-bank.test.workers.dev'); await page.press('#fb_relay', 'Tab'); await settle(page);
  await page.goto(origin + '/index.html'); await page.waitForSelector('#view .card');
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.ok(await page.$('#feeds'), 'once a relay is set, the card stays');
});

test('bank feeds: a backup with links in it that do not hang together is tidied, not trusted', skip, async t => {
  const bad = withFeeds({ relay: 'javascript:alert(1)', bank: { session: 'x', accounts: [{ uid: 7 }] },
    amex: AMEX_LINK({ account: 'not-one-of-its-own', figure: 'lots', at: 'whenever' }),
    pending: { slot: '__proto__', state: 'Zq8x0aB3cD4eF5gH6iJ7kL', url: 'https://x', at: '2026-09-09T08:00:00Z' } },
    { amexHold: { was: 'some', on: '2026-09-09' } });
  const page = await open(t, { data: bad, feeds: true });
  const s = await stored(page);
  assert.equal(s.feeds.relay, null);
  assert.equal(s.feeds.bank, null, 'no account it can read');
  assert.equal(s.feeds.amex.account, 'acc-amex-0001');
  assert.equal(s.feeds.amex.figure, null); assert.equal(s.feeds.amex.at, null);
  assert.equal(s.feeds.pending, null);
  assert.equal(s.money.amexHold, null);
  await page.click('#settingsBtn'); await page.waitForTimeout(200);
  assert.ok(await page.$('#fb_relay'), 'no relay: asks for one');
});

test('History fills an empty month\'s earnings from Pay, and a typed figure takes over until it is cleared', skip, async t => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.money.months = [{ month: '2026-07', earnings: null, saved: 100 }, { month: '2026-08', earnings: null, saved: 200 }];
  const page = await open(t, { data, tab: 'money' });
  await page.click('[data-act="moneyTab"][data-v="history"]'); await page.waitForTimeout(250);
  const aug = () => page.$eval('[data-set="money.months.1.earnings"]', e => [e.value, e.placeholder]);
  const [val, ph] = await aug();
  assert.equal(val, '', 'nothing is written into the box');
  const fromPay = await page.evaluate(() => C.monthPay(payCalcNow())['2026-08']);
  assert.equal(+ph, fromPay, 'it shows what Pay says landed in August');
  assert.match(await page.$eval('#view', e => e.textContent.replace(/\s+/g, ' ')), new RegExp(`Earnings £${fromPay.toLocaleString('en-GB', { minimumFractionDigits: 2 })} from Pay`));
  await page.fill('[data-set="money.months.1.earnings"]', '3100'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).money.months[1].earnings, 3100);
  // newest first: August is the top row
  assert.doesNotMatch((await page.$$eval('.mrow', rs => rs.map(r => r.textContent)))[0], /from Pay/, 'typed: the pay figure stands aside');
  await page.fill('[data-set="money.months.1.earnings"]', ''); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  assert.equal((await stored(page)).money.months[1].earnings, null);
  assert.equal(+(await aug())[1], fromPay, 'cleared: back to the pay figure');
  // the year's earnings in the table count both months off Pay
  const both = await page.evaluate(() => { const p = C.monthPay(payCalcNow()); return p['2026-07'] + p['2026-08']; });
  assert.match(await page.$eval('.table', e => e.textContent.replace(/\s+/g, ' ')), new RegExp(`2026\\s*£${Math.round(both).toLocaleString('en-GB')}`));
});
