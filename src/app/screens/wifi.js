/* ===== Wi-Fi =====
   A speed check for each spot in the house: what the screen draws, the check
   itself, and what each button here does. */
function wifiView() {
  const tests = S.wifi.tests, target = wifiTarget(), rooms = wifiRooms(tests);
  const live = wifiRun.busy ? (ui.wifi.live || { phase: 'ping' }) : null;
  const last = !live && ui.wifi.last ? tests.find(x => x.id === ui.wifi.last) : null;
  let h = '';
  if (navigator.connection && navigator.connection.type === 'cellular')
    h += `<div class="banner"><b>You're on mobile data.</b> Connect to your Wi-Fi first: this checks the Wi-Fi, and a test on a fast line can use a couple of hundred MB.</div>`;
  h += `<div class="card"><h2>Test this spot</h2><p class="meta">Stand where you want to check, say where you are, and tap Test speed. It takes about 20 seconds.</p>
      <div class="field mt10"><label for="w_room">Where are you?</label><input type="text" id="w_room" list="w_rooms" placeholder="e.g. Basement sofa" autocomplete="off" value="${esc(ui.wifi.room)}"${live ? ' disabled' : ''}></div>
      <datalist id="w_rooms">${rooms.map(r => `<option value="${esc(r.room)}"></option>`).join('')}</datalist>
      <div class="btnrow"><button class="btn ${live ? 'ghost' : 'teal'}" data-act="wifiTest">${live ? 'Stop' : 'Test speed'}</button></div>
      <div id="w_live" aria-live="polite">${live ? wifiLiveHtml(live, target) : ''}</div>
      ${ui.wifi.err ? `<div class="banner bad mt10">${esc(ui.wifi.err)}</div>` : ''}${last ? wifiResultHtml(last, target) : ''}</div>`;
  h += `<div class="card"><h2>Around the house<span class="hint">latest, and what it was first</span></h2>${rooms.length ? rooms.map(r => `<div class="row wroom"><div class="l"><b>${esc(r.room)}</b><small>${r.n === 1 ? '1 test' : r.n + ' tests'} · last ${esc(wifiWhen(r.last.at))}${r.before ? ` · was ${mbps(r.before.down)} on ${esc(C.fmtDM(r.before.at.slice(0, 10)))}` : ''}</small>${bar(Math.min(1, (r.last.down || 0) / (target * 1.5)), r.last.down !== null && r.last.down >= target ? 'teal' : 'amber')}</div>
      <div class="wval num"><b>${mbps(r.last.down)}</b><small>Mbps</small>${r.change !== null && Math.abs(r.change) >= 0.05
        ? `<span class="wdelta ${r.change > 0 ? 'pos' : 'neg'}">${r.change > 0 ? '+' : '−'}${mbps(Math.abs(r.change))}</span>` : ''}</div><button class="btn ghost sm" data-act="wifiRoom" data-room="${esc(r.room)}"${live ? ' disabled' : ''} aria-label="Test ${esc(r.room)} again">Retest</button></div>`).join('')
    : '<div class="empty">No spots tested yet. Start where the Wi-Fi feels slowest.</div>'}</div>`;
  if (tests.length) h += `<div class="card"><h2>Every test</h2>${tests.map(t => `<div class="row"><div class="l"><b>${esc(t.room)}</b><small>${esc(wifiWhen(t.at))} · ${mbps(t.down)} down · ${mbps(t.up)} up · ping ${t.ping === null ? '–' : t.ping + ' ms'}</small></div><button class="del" data-act="delWifi" data-id="${esc(t.id)}" aria-label="Remove the ${esc(t.room)} test">×</button></div>`).join('')}</div>`;
  h += `<div class="card"><h2>Target</h2><div class="grid2">${field('Aiming for at least (Mbps)', inp('wifi.target', S.wifi.target))}</div>
      <p class="meta mt10">Tests use Cloudflare's speed test servers, about 8 seconds down and 6 up, so on a fast line each one uses a couple of hundred MB.</p></div>`;
  return { title: 'Wi-Fi', sub: rooms.length ? `${rooms.length} spot${rooms.length === 1 ? '' : 's'} tested` : 'speed around the house', html: h };
}

/* ---------- Wi-Fi speed check ----------
   A tap-to-test check for walking round the house with the phone: ping, then
   download and upload against Cloudflare's speed test servers, which answer a
   page from any address. Each result is saved against the spot it was taken
   in, so the house can be compared room by room — which is what placing mesh
   units comes down to.

   Download is counted as it arrives, over four connections for a fixed time,
   and the first second is left out while the connections get up to speed.
   Upload is counted as each piece finishes, since a page sees no progress on
   what it sends. SPEEDTEST is a plain object so the browser tests can shorten
   the run. */
const SPEEDTEST = { host: 'https://speed.cloudflare.com', streams: 4, downMs: 8000, upMs: 6000, rampMs: 1000 };
/* An upload is only counted once a piece has gone, so each stream's piece is
   sized to take about a second. Not under 64 KB: pieces a quarter of a megabyte
   took longer than the whole upload on a line under about 1.4 Mbps, so none
   finished and a slow spot read as 0. */
const uploadPiece = bps => Math.round(Math.min(8e6, Math.max(65536, bps / SPEEDTEST.streams)));
const wifiRun = { busy: false, stop: false, ctl: null };

function timedRun(ms, ramp, worker, onLive) {
  const ctl = new AbortController(); wifiRun.ctl = ctl;
  const t0 = performance.now();
  let bytes = 0, base = 0, baseT = ramp > 0 ? 0 : 1e-9, over = false;
  const count = n => { bytes += n; };
  const tick = setInterval(() => {
    const el = performance.now() - t0;
    if (!baseT && el >= ramp) { base = bytes; baseT = el; }
    if (baseT && el > baseT + 100) onLive((bytes - base) * 8 / ((el - baseT) / 1000) / 1e6);
    if (el >= ms) { over = true; ctl.abort(); }
  }, 150);
  const one = () => worker(count, () => over, ctl.signal).catch(e => { if (!over) throw e; });
  return Promise.all(Array.from({ length: SPEEDTEST.streams }, one)).then(() => {
    const el = Math.min(performance.now() - t0, ms);
    if (!baseT || el - baseT < 50) { base = 0; baseT = 1e-9; }
    return Math.max(0, (bytes - base) * 8 / ((el - baseT) / 1000) / 1e6);
  }).finally(() => {
    /* One stream failing ends the run, and the others must end with it:
       left alone they went on fetching 25 MB at a time, out of sight, until
       the app was closed. */
    clearInterval(tick); over = true; ctl.abort();
  });
}

async function measureSpeed(onStep) {
  const H = SPEEDTEST.host;
  const check = r => { if (!r.ok) throw new Error(`The speed test server answered ${r.status}`); return r; };
  // ping: small requests over one warm connection; the first one sets it up and is left out
  onStep({ phase: 'ping' });
  const pings = [];
  for (let i = 0; i < 6; i++) {
    if (wifiRun.stop) throw new Error('stopped');
    const t = performance.now();
    const r = check(await fetch(`${H}/__down?bytes=0`, { cache: 'no-store' }));
    await r.arrayBuffer();
    if (i) pings.push(performance.now() - t);
  }
  pings.sort((a, b) => a - b);
  const ping = pings[pings.length >> 1];
  if (wifiRun.stop) throw new Error('stopped');

  const down = await timedRun(SPEEDTEST.downMs, SPEEDTEST.rampMs, async (count, over, signal) => {
    while (!over()) {
      const r = check(await fetch(`${H}/__down?bytes=25000000`, { cache: 'no-store', signal }));
      const rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; count(value.length); }
    }
  }, mbps => onStep({ phase: 'download', mbps, ping }));
  if (wifiRun.stop) throw new Error('stopped');

  // size the upload pieces from one small one, so each takes a second or so
  const fill = n => { const b = new Uint8Array(n); for (let o = 0; o < n; o += 65536) crypto.getRandomValues(b.subarray(o, Math.min(n, o + 65536))); return b; };
  const probe = fill(262144), tp = performance.now();
  await check(await fetch(`${H}/__up`, { method: 'POST', body: probe, headers: { 'Content-Type': 'text/plain' }, cache: 'no-store' })).arrayBuffer();
  const bps = probe.length / Math.max(0.01, (performance.now() - tp) / 1000);
  const piece = fill(uploadPiece(bps));
  const up = await timedRun(SPEEDTEST.upMs, 0, async (count, over, signal) => {
    while (!over()) {
      await check(await fetch(`${H}/__up`, { method: 'POST', body: piece, headers: { 'Content-Type': 'text/plain' }, cache: 'no-store', signal })).arrayBuffer();
      count(piece.length);
    }
  }, mbps => onStep({ phase: 'upload', mbps, down, ping }));
  const r1 = v => Math.round(v * 10) / 10;
  return { down: r1(down), up: r1(up), ping: Math.round(ping) };
}

async function runWifiTest(room) {
  if (wifiRun.busy) { wifiRun.stop = true; if (wifiRun.ctl) wifiRun.ctl.abort(); return; }   // the button reads Stop while it runs
  const box = $('#w_room');
  room = String(room || (box && box.value) || ui.wifi.room || '').trim();
  if (!room) { toast('Say where you are first, such as Basement sofa'); if (box) box.focus(); return; }
  ui.wifi.room = room; ui.wifi.err = ''; ui.wifi.last = null; ui.wifi.live = { phase: 'ping' };
  wifiRun.busy = true; wifiRun.stop = false;
  render();
  try {
    const r = await measureSpeed(step => { ui.wifi.live = step; paintWifiLive(); });
    const d = new Date(), z = n => String(n).padStart(2, '0');
    const t = { id: uid(), room, at: `${C.today()} ${z(d.getHours())}:${z(d.getMinutes())}`, down: r.down, up: r.up, ping: r.ping };
    S.wifi.tests.unshift(t);
    ui.wifi.last = t.id; ui.wifi.live = null; wifiRun.busy = false;
    commit(`a speed test in ${room}`);
  } catch (e) {
    const stopped = wifiRun.stop;
    wifiRun.busy = false; wifiRun.stop = false; ui.wifi.live = null;
    ui.wifi.err = stopped ? '' : navigator.onLine === false
      ? "This phone is offline. Connect to the Wi-Fi and try again."
      : "Couldn't finish the test. Check the phone is connected, then try again.";
    render();
    if (stopped) toast('Test stopped');
  }
}

/* ---- what the Wi-Fi screen draws ---- */
const mbps = v => v === null || v === undefined || !isFinite(v) ? '–' : v >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(1);
const wifiTarget = () => C.num(S.wifi.target) > 0 ? C.num(S.wifi.target) : 200;
function wifiWhen(at) {
  const day = at.slice(0, 10), time = at.slice(11, 16), tod = C.today();
  if (day === tod) return `today ${time}`;
  if (day === C.addDays(tod, -1)) return `yesterday ${time}`;
  return `${C.fmtDM(day)} ${time}`;
}
/* Each spot's latest test, and its first: before and after, which is what
   moving the units around comes down to. */
function wifiRooms(tests) {
  const m = new Map();
  for (const t of tests) {                                    // newest first, so the first seen is the latest
    const k = t.room.trim().toLowerCase();
    let r = m.get(k);
    if (!r) m.set(k, r = { room: t.room, last: t, n: 0, best: null, first: null });
    r.n++;
    if (t.down !== null && (r.best === null || t.down > r.best)) r.best = t.down;
    if (t.down !== null) r.first = t;                         // and the last seen with a figure is the earliest
  }
  return [...m.values()].map(r => Object.assign(r, {
    before: r.first && r.first !== r.last && r.last.down !== null ? r.first : null,
    change: r.first && r.first !== r.last && r.last.down !== null ? r.last.down - r.first.down : null }))
    .sort((a, b) => (b.last.down || 0) - (a.last.down || 0));
}
function wifiLiveHtml(s, target) {
  const label = { ping: 'Checking the connection…', download: 'Download', upload: 'Upload' }[s.phase] || '';
  const v = s.mbps;
  const sofar = s.phase === 'upload' && s.down != null ? `<span class="meta">Download ${mbps(s.down)} Mbps</span>` : '';
  return `<div class="wlive"><div class="wphase">${label}</div><div class="wbig num">${v == null ? '…' : mbps(v)}<small> Mbps</small></div>
    ${bar(v == null ? 0 : Math.min(1, v / (target * 1.5)), s.phase === 'upload' ? 'amber' : 'teal')}${sofar}</div>`;
}
function paintWifiLive() {
  const el = document.getElementById('w_live');
  if (el && ui.wifi.live) el.innerHTML = wifiLiveHtml(ui.wifi.live, wifiTarget());
}
function wifiResultHtml(t, target) {
  const ok = t.down !== null && t.down >= target;
  return `<div class="tiles">${tile(ok ? 'teal' : 'amber', 'Download', `${mbps(t.down)}<small> Mbps</small>`, ok ? `at or above ${target}` : `under the ${target} target`)}${tile('navy', 'Upload', `${mbps(t.up)}<small> Mbps</small>`, `ping ${t.ping === null ? '–' : t.ping + ' ms'}`)}</div>
    <p class="meta mt8">Saved for <b>${esc(t.room)}</b>. Move somewhere else and test again to compare.</p>`;
}

/* What the buttons on the Wi-Fi screen do, by their data-act. */
const WIFI_ACTIONS = {
  wifiTest() { runWifiTest(); },
  wifiRoom(d) { if (!wifiRun.busy) runWifiTest(d.room); },
  async delWifi(d) { const x = S.wifi.tests.find(w => w.id === d.id); if (x && await confirmDlg('Remove this test?', `${esc(x.room)}, ${esc(wifiWhen(x.at))}`)) { drop(S.wifi.tests, x); if (ui.wifi.last === x.id) ui.wifi.last = null; removed('a speed test'); } },
};
