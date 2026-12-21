
/* ---------- small html helpers ---------- */
/* A figure in a box. Given go (the data- attributes of where it leads), it is
   one tap from the screen it comes from: the whole box, or, where the box
   holds buttons of its own, the figure at the top of it. */
const tile = (cls, cap, val, sub, icon = '', extra = '', go = '') => {
  const body = `<div class="cap">${esc(cap)}</div><div><div class="val">${val}</div><div class="tsub">${sub || ''}</div></div>`;
  const chev = '<i class="chev" aria-hidden="true">›</i>';
  if (go && !extra) return `<button type="button" class="tile ${cls} tap" ${go}>${icon ? `<i class="ico">${icon}</i>` : ''}${body}${chev}</button>`;
  return `<div class="tile ${cls}">${icon ? `<i class="ico">${icon}</i>` : ''}${go ? `<button type="button" class="tiletap" ${go}>${body}${chev}</button>` : body}${extra}</div>`;
};
/* £1,342.18 with the pence a size down, the way a bank shows a balance: the
   pounds are what is read at a glance. The words are unchanged. */
const pence = s => String(s).replace(/(\.\d\d)$/, '<small class="p">$1</small>');
/* Line icons, drawn on the same 24-unit grid as the tab bar's. */
const ICONS = {
  bank: 'M3 9.2 12 4l9 5.2M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7M3.5 20h17',
  card: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h13A2.5 2.5 0 0 1 21 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5zM3 10h18M7 15h3.5',
  payday: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8.5 3v4M15.5 3v4M9 14.5l2 2 4-4',
  saved: 'M4 16.5 9.5 11l3.5 3.5L20 7.5M15 7.5h5v5',
  pots: 'M12 3.5 3.5 8l8.5 4.5L20.5 8zM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2H4.4zM10 20.5a2.1 2.1 0 0 0 4 0'
};
/* The label is tied to the first control in the field — its own id if it has
   one, a fresh one if not — so tapping the words focuses the box, and a screen
   reader names the box by them rather than by its placeholder. */
let fieldSeq = 0;
const field = (label, inner) => {
  let id = null;
  const tied = inner.replace(/<(input|select|textarea)\b[^>]*>/, tag => {
    const own = tag.match(/\bid="([^"]+)"/);
    if (own) { id = own[1]; return tag; }
    id = 'f' + (++fieldSeq);
    return tag.replace(/^<(\w+)/, `<$1 id="${id}"`);
  });
  return `<div class="field"><label${id ? ` for="${id}"` : ''}>${esc(label)}</label>${tied}</div>`;
};
const inp = (path, val, type = 'number', extra = '') => {
  const v = val === null || val === undefined || typeof val === 'object' ? '' : val;      // nothing readable is an empty box
  const attrs = type === 'number' ? 'type="number" inputmode="decimal" step="any"' : `type="${type}"`;
  return `<input ${attrs} data-set="${esc(path)}" value="${esc(v)}" ${extra}>`;
};
/* A figure that can legitimately be negative — an overdraft, a month you dipped
   into savings. inputmode="decimal" is deliberately left off: it means "fractional
   numeric", and phone keypads for it carry no minus key. The ± button covers any
   keyboard that still doesn't offer one. */
const signedInp = (path, val, extra = '') => {
  const neg = C.num(val) < 0, v = val === null || val === undefined ? '' : val;
  return `<div class="signed"><input type="number" step="any" data-set="${esc(path)}" value="${esc(v)}" ${extra}>
    <button type="button" class="sgn${neg ? ' on' : ''}" data-act="sign" aria-label="Make this ${neg ? 'positive' : 'negative'}">${neg ? '−' : '+'}</button></div>`;
};
const pctInp = (path, val) => `<input type="number" inputmode="decimal" step="any" data-set="${esc(path)}" data-kind="pct" value="${val == null ? '' : +(val * 100).toFixed(4)}">`;
/* A stored value that is not one of the choices — a category from an older
   list, say — is added as a choice of its own. Left out, the box showed the
   first option instead, which is not what was stored. */
const sel = (path, val, opts) => {
  const all = val !== null && val !== undefined && val !== '' && !opts.includes(val) ? [val, ...opts] : opts;
  return `<select data-set="${esc(path)}">${all.map(o => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
};
const bar = (p, cls = '') => `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, Math.round((p || 0) * 100)))}%"></i></div>`;
/* A long explanation, folded: the screen says what something does in a line,
   and the why is a tap away. Open or shut, it stays as left while the app is open. */
const howTo = (key, inner, label = 'How this works') => `<details class="how" data-key="how-${key}"${ui.open['how-' + key] ? ' open' : ''}><summary>${esc(label)}</summary><div class="note">${inner}</div></details>`;
const detailsBlock = (key, title, inner) => `<details data-key="${key}"${ui.open[key] ? ' open' : ''}><summary>${esc(title)}</summary>${inner}</details>`;
const segment = (act, val, opts) => `<div class="seg" role="group">${opts.map(o =>
  `<button data-act="${act}" data-v="${esc(o.v)}" aria-pressed="${o.v === val}">${esc(o.l)}</button>`).join('')}</div>`;
const toggle = (path, on, label, note) => `<label class="switch"><span class="sl"><b>${esc(label)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>
  <input type="checkbox" data-set="${esc(path)}"${on ? ' checked' : ''}><span class="track"></span></label>`;
/* Twelve taps for the months a bill is not paid. Council tax over ten
   instalments, a gym frozen for the winter — the pattern varies, so all twelve
   are offered rather than a "number of instalments" box. */
const selPairs = (path, val, opts) => `<select data-set="${esc(path)}">${opts.map(o =>
  `<option value="${esc(o.v)}"${String(o.v) === String(val ?? '') ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
/* A toast can carry one action — "Removed Rent · Undo" — which stays up long
   enough to reach for. */
let toastT;
function toast(m, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(m)}</span>${action ? `<button type="button" data-act="${esc(action.act)}">${esc(action.label)}</button>` : ''}`;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2000);
}

/* ---------- dialogs (replaces prompt/confirm, which mobile browsers can block) ---------- */
let dlgQueue = Promise.resolve();
function dialog(opts) { return (dlgQueue = dlgQueue.then(() => showDialog(opts), () => showDialog(opts))); }
function showDialog({ title, body = '', ok = 'OK', cancel = 'Cancel', danger = false, input = null, inputType = 'text' }) {
  return new Promise(resolve => {
    const d = $('#dlg'), f = $('#dlgForm');
    /* Cancel is a plain button, so Enter on the keypad submits with OK — as
       the first submit button in the form it used to be the default, and Enter
       quietly threw the figure away. */
    f.innerHTML = `<h3 id="dlgTitle">${esc(title)}</h3>${body ? `<p>${body}</p>` : ''}
      ${input !== null ? `<div class="field"><input type="${esc(inputType)}" id="dlgIn" value="${esc(input)}" autocomplete="off" enterkeyhint="done" aria-labelledby="dlgTitle"${
        inputType === 'password' ? ' inputmode="numeric" class="pinin"'
        : inputType === 'number' ? ' inputmode="decimal" step="any" class="amtin"' : ''}></div>` : ''}
      <div class="btnrow"><button class="btn ghost" value="cancel" type="button">${esc(cancel)}</button>
      <button class="btn${danger ? ' danger' : ''}" value="ok" type="submit">${esc(ok)}</button></div>`;
    f.querySelector('button[value="cancel"]').onclick = () => d.close('cancel');
    // held here rather than on the form, so a PIN never sits in the page as an attribute
    let val = '';
    const done = () => {
      d.removeEventListener('close', done);
      const v = d.returnValue === 'ok';
      const el = $('#dlgIn'); if (el) el.value = '';
      resolve(input !== null ? (v ? val : null) : v);
    };
    f.onsubmit = () => { const el = $('#dlgIn'); if (el) val = el.value.trim(); };
    d.addEventListener('close', done);
    d.returnValue = 'cancel';
    f.classList.toggle('sheet', input === null);     // a plain question comes up from the bottom on a phone
    d.showModal();
    const el = $('#dlgIn'); if (el) { el.focus(); el.select(); }
  });
}
const confirmDlg = (title, body, ok = 'Remove') => dialog({ title, body, ok, danger: true });

/* ---------- theme ---------- */
function applyTheme() {
  const root = document.documentElement;
  if (theme === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
  requestAnimationFrame(() => {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const mt = $('#themeColor'); if (mt && bg) mt.setAttribute('content', bg);
  });
}
function setTheme(v) {
  if (!['auto', 'light', 'dark'].includes(v)) return;
  theme = v;
  try { localStorage.setItem(THEME_KEY, theme); } catch (e) { }
  applyTheme(); render();
}
