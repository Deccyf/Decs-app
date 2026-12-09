/* ===== More =====
   What is looked at now and then, behind one tab rather than three: the house
   jobs and collections, the games log, and the Wi-Fi check. Each keeps its own
   screen file; this puts a switcher above whichever one is open, the same as
   Money's. */
const MORE_SECTIONS = [{ v: 'lists', l: 'House & cards' }, { v: 'games', l: 'Games' }, { v: 'wifi', l: 'Wi-Fi' }];
function moreView() {
  const sec = MORE_SECTIONS.some(x => x.v === ui.moreTab) ? ui.moreTab : 'lists';
  const v = VIEWS[sec]();
  return Object.assign({}, v, { html: `<div class="subnav">${segment('moreTab', sec, MORE_SECTIONS)}</div>` + v.html });
}

/* What the buttons on the More screen do, by their data-act. */
const MORE_ACTIONS = {
  moreTab(d) { ui.moreTab = d.v; render(false); },
};
