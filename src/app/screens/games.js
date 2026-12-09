/* ===== Games =====
   The games completed, year by year, and the goals for them. */
function gamesView() {
  const g = C.gamesStats(S.games);
  // newest year first, and anything without a date at the bottom rather than above them all
  const years = [...new Set(S.games.map(x => (x.date || '').slice(0, 4) || 'undated'))]
    .sort((a, b) => (a === 'undated') - (b === 'undated') || b.localeCompare(a));
  let h = `<div class="card"><div class="stats"><div class="stat"><b>${g.thisYear}</b><span>this year</span></div><div class="stat"><b>${g.lastYear}</b><span>last year</span></div><div class="stat"><b>${g.total}</b><span>all time</span></div></div></div>`;
  h += `<div class="card"><h2>Completed a game?</h2><div class="grid2"><div class="field full"><label for="g_name">Game</label><input type="text" id="g_name" placeholder="e.g. DOOM 64" value="${esc(ui.game.name)}"></div>
      ${field('Date', `<input type="date" id="g_date" value="${esc(ui.game.date || C.today())}">`)}${field('Notes (optional)', `<input type="text" id="g_notes" placeholder="Easy · bad ending · again…" value="${esc(ui.game.notes)}">`)}</div>
      <div class="btnrow"><button class="btn teal" data-act="addGame">Add to log</button></div></div>`;
  h += `<div class="card"><h2>Goals</h2><div class="field"><textarea data-set="goals" rows="3" aria-label="Goals">${esc(S.goals || '')}</textarea></div></div>`;
  h += `<div class="card"><h2>Log</h2>${years.map(y => { const list = S.games.filter(x => ((x.date || '').slice(0, 4) || 'undated') === y).sort((a, b) => (b.date || '').localeCompare(a.date || '')); return `<div class="yearhead">${esc(y)} · ${list.length}</div>${list.map(x => `<div class="row"><div class="l"><b>${esc(x.game)}</b><small>${x.date ? esc(C.fmtD(x.date)) : 'no date'}${x.notes ? ' · ' + esc(x.notes) : ''}</small></div><button class="del" data-act="delGame" data-id="${esc(x.id)}" aria-label="Remove ${esc(x.game)}">×</button></div>`).join('')}`; }).join('') || '<div class="empty">Nothing logged yet.</div>'}</div>`;
  return { title: 'Games', sub: g.last ? 'last: ' + g.last.game : '', html: h };
}

/* What the buttons on the Games screen do, by their data-act. */
const GAMES_ACTIONS = {
  addGame() { const n = $('#g_name').value.trim(); if (!n) { toast('Type the game first'); $('#g_name').focus(); return; }
    S.games.push({ id: uid(), game: n, date: $('#g_date').value || null, notes: $('#g_notes').value.trim() });
    ui.game = { name: '', date: null, notes: '' }; commit(`adding ${n}`); toast('Added to log');
  },
  async delGame(d) { const g = S.games.find(x => x.id === d.id);
    if (await confirmDlg('Remove from the log?', esc(g ? g.game : ''))) { S.games = S.games.filter(x => x.id !== d.id); removed(g ? g.game : 'a game'); }
  },
};
