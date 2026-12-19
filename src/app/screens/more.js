/* ===== More =====
   What is looked at now and then, behind one tab rather than three: the house
   jobs and collections, the games log, and the Wi-Fi check. Each keeps its own
   screen file; this puts a switcher above whichever one is open, the same as
   Money's. */
const MORE_SECTIONS = [{ v: 'lists', l: 'House & cards' }, { v: 'games', l: 'Games' }, { v: 'wifi', l: 'Wi-Fi' }];
function moreView() {
  const sec = MORE_SECTIONS.some(x => x.v === ui.moreTab) ? ui.moreTab : 'lists';
  const v = VIEWS[sec]();
  return Object.assign({}, v, { html: moreGlance() + `<div class="subnav">${segment('moreTab', sec, MORE_SECTIONS)}</div>` + v.html });
}
/* The rest at a glance, which used to sit at the bottom of Home: games this
   year, house jobs done, how far the collections have got. Each is the way
   into its own section. */
function moreGlance() {
  const g = C.gamesStats(S.games), cols = C.collections(S);
  const done = S.house.filter(j => j.status === 'Done').length, tot = S.house.length;
  const tracked = cols.filter(c => c.total), have = tracked.reduce((a, c) => a + c.have, 0), all = tracked.reduce((a, c) => a + c.total, 0);
  const stat = (v, big, what) => `<button type="button" class="stat" data-act="moreTab" data-v="${v}"><b>${big}</b><span>${what}</span></button>`;
  return `<div class="card glance"><div class="stats">${stat('games', g.thisYear, 'games this year')}${stat('lists', tot ? done + '/' + tot : '–', 'house jobs')}${stat('lists', all ? C.pct(have / all) : '–', 'collections')}</div>
    ${g.last ? `<div class="muted small mt4">Last completed: <b>${esc(g.last.game)}</b>, ${g.daysSince === 0 ? 'today' : g.daysSince === 1 ? 'yesterday' : g.daysSince + ' days ago'}</div>` : ''}</div>`;
}

/* What the buttons on the More screen do, by their data-act. */
const MORE_ACTIONS = {
  moreTab(d) { ui.moreTab = d.v; render(false); },
};
