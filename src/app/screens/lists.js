/* ===== Lists =====
   House jobs and the collections: cards by set, and the magazines with their
   demo discs. */
function listsView() {
  const done = S.house.filter(j => j.status === 'Done').length, tot = S.house.length;
  let h = `<div class="card"><h2>House jobs</h2><div class="row"><div class="l"><b>${done} of ${tot} done</b></div><div class="num">${C.pct(tot ? done / tot : 0)}</div></div>${bar(tot ? done / tot : 0, 'amber')}
      <div class="mt4">${ui.editJobs ? S.house.map((j, i) => `<div class="erow"><div class="full">${field('Job', inp(`house.${i}.job`, j.job, 'text'))}</div>${field('Date done', inp(`house.${i}.dateDone`, j.dateDone, 'date'))}${field('Notes', inp(`house.${i}.notes`, j.notes, 'text'))}<div class="full"><button class="btn danger sm" data-act="delJob" data-i="${i}" aria-label="Remove ${esc(j.job || 'this job')}">Remove this job</button></div></div>`).join('') || '<div class="empty">No jobs yet.</div>'
      : S.house.map((j, i) => `<div class="row"><div class="l"><b class="${j.status === 'Done' ? 'done' : ''}">${esc(j.job)}</b><small>${j.dateDone ? esc(C.fmtD(j.dateDone)) : ''}${j.notes ? (j.dateDone ? ' · ' : '') + esc(j.notes) : ''}</small></div><button class="status ${j.status.replace(' ', '')}" data-act="cycle" data-i="${i}">${esc(j.status)}</button></div>`).join('') || '<div class="empty">No jobs yet.</div>'}</div>
      <div class="btnrow"><button class="btn ghost sm" data-act="toggle" data-key="editJobs">${ui.editJobs ? 'Done' : 'Edit jobs'}</button>${ui.editJobs ? '<button class="btn sm" data-act="addJob">Add job</button>' : ''}</div>
      <div class="note">Tap a status to move it on: To do → In progress → Done (sets today's date).</div></div>`;
  const cols = C.collections(S); const c = cols.find(x => x.key === ui.set) || cols[0];
  h += `<div class="card"><h2>Collections</h2><div class="chips">${cols.filter(x => x.key !== 'PSM demos').map(x => `<button class="chip ${x.key === c.key || (c.key === 'PSM demos' && x.key === 'PSM') ? 'on' : ''}" aria-pressed="${x.key === c.key || (c.key === 'PSM demos' && x.key === 'PSM')}" data-act="set" data-set="${esc(x.key)}">${esc(x.label)}</button>`).join('')}</div>
      ${c.key.startsWith('PSM') ? cols.filter(x => x.key.startsWith('PSM')).map(x => `<div class="prow"><span><b>${esc(x.label)}</b></span><span class="num muted small">${x.have} / ${x.total} · ${C.pct(x.pct)}</span>${bar(x.pct)}</div>`).join('') : `<div class="prow"><span><b>${esc(c.label)}</b></span><span class="num muted small">${c.have} / ${c.total} · ${C.pct(c.pct)}</span>${bar(c.pct)}</div>`}
      <div class="field searchbox"><input type="search" id="search" placeholder="Search…" aria-label="Search this collection" value="${esc(ui.search)}"></div>
      <div id="ticklist">${tickList()}</div></div>`;
  return { title: 'House & cards', sub: 'house jobs · collections', html: h };
}
function tickList() {
  const q = ui.search.trim().toLowerCase();
  const match = s => !q || String(s).toLowerCase().includes(q);
  if (ui.set === 'PSM' || ui.set === 'PSM demos') {
    const rows = S.psm.map((p, i) => ({ p, i })).filter(({ p }) => match(`${p.issue} ${p.titles} ${p.released || ''}`));
    return rows.map(({ p, i }) => `<div class="psm"><div><b>Issue ${esc(p.issue)}</b> <span class="muted small">${p.released ? esc(C.fmtM(p.released)) : ''}${p.demoNo != null && p.demoNo !== '' ? ' · demo ' + esc(p.demoNo) : ''}</span><div class="t">${esc(p.titles)}</div></div>
      <button class="box ${p.mag ? 'on' : ''}" data-act="psm" data-i="${i}" data-k="mag" aria-pressed="${!!p.mag}" aria-label="Magazine ${esc(p.issue)}">MAG</button>
      <button class="box ${p.demo ? 'on' : ''}" data-act="psm" data-i="${i}" data-k="demo" aria-pressed="${!!p.demo}" aria-label="Demo disc ${esc(p.issue)}">DISC</button></div>`).join('') || '<div class="empty">No matches.</div>';
  }
  const col = ui.set === 'Mega Evolution' ? 'mega' : 'classic';
  const items = S[col].map((c, i) => ({ c, i })).filter(({ c }) => (col === 'mega' || c.set === ui.set) && match(`${c.no || ''} ${c.card}`));
  return items.map(({ c, i }) => `<div class="tick ${c.have ? 'on' : ''}"><button class="box" data-act="tick" data-col="${col}" data-i="${i}" aria-pressed="${!!c.have}" aria-label="${esc(c.card)}">${c.have ? '✓' : ''}</button>
    <div class="name" data-act="tick" data-col="${col}" data-i="${i}">${c.no ? `<span class="mono muted">${esc(c.no)}</span> ` : ''}${esc(c.card)}</div>
    <button class="g ${c.grade ? 'has' : ''}" data-act="grade" data-col="${col}" data-i="${i}" aria-label="Grade for ${esc(c.card)}">${c.grade ? esc(c.grade) : 'grade'}</button></div>`).join('') || '<div class="empty">No matches.</div>';
}

/* What the buttons on the Lists screen do, by their data-act. */
const LISTS_ACTIONS = {
  set(d) { ui.set = d.set; ui.search = ''; render(); },
  tick(d) { const it = S[d.col][+d.i]; it.have = !it.have; commit(`${it.have ? 'ticking' : 'unticking'} ${it.card}`); },
  psm(d) { const it = S.psm[+d.i]; it[d.k] = !it[d.k]; commit('the magazine tick'); },
  async grade(d) { const it = S[d.col][+d.i];
    const g = await dialog({ title: 'Grade', body: esc(it.card), ok: 'Save', input: it.grade || '' });
    if (g === null) return; it.grade = g; commit(`grading ${it.card}`);
  },
  cycle(d) { const j = S.house[+d.i]; const order = ['To do', 'In progress', 'Done']; j.status = order[(order.indexOf(j.status) + 1) % 3]; if (j.status === 'Done' && !j.dateDone) j.dateDone = C.today(); if (j.status === 'To do') j.dateDone = null; commit(`moving ${j.job || 'a job'} to ${j.status}`); },
  addJob() { S.house.push({ id: uid(), job: '', status: 'To do', dateDone: null, notes: '' }); ui.editJobs = true; commit('adding a job'); },
  async delJob(d) { const j = S.house[+d.i]; if (await confirmDlg('Remove this job?', esc(j.job || ''))) { drop(S.house, j); removed(j.job || 'a job'); } },
};
