
  function progress(items, pred) { const t = items.length, h = items.filter(pred).length; return { have: h, total: t, pct: t ? h / t : 0 }; }
  function collections(s) {
    const known = ['Base Set', 'Jungle', 'Fossil', 'Base Set 2', 'Movie Promo'];
    const seen = [...new Set((s.classic || []).map(c => c.set).filter(Boolean))];
    const sets = [...known, ...seen.filter(x => !known.includes(x))];
    const out = sets.map(n => ({ key: n, label: n, ...progress((s.classic || []).filter(c => c.set === n), c => c.have) }));
    out.push({ key: 'Mega Evolution', label: 'Mega Evolution', ...progress(s.mega || [], c => c.have) });
    out.push({ key: 'PSM', label: 'PSM mags', ...progress(s.psm || [], p => p.mag) });
    out.push({ key: 'PSM demos', label: 'PSM demos', ...progress(s.psm || [], p => p.demo) });
    return out;
  }
  function gamesStats(games, tod) {
    tod = tod || today();
    const y = +tod.slice(0, 4);
    const byYear = {}; (games || []).forEach(g => { if (g.date) byYear[g.date.slice(0, 4)] = (byYear[g.date.slice(0, 4)] || 0) + 1; });
    const dated = (games || []).filter(g => g.date && g.date <= tod).sort((a, b) => a.date.localeCompare(b.date));
    const last = dated.length ? dated[dated.length - 1] : null;
    return { thisYear: byYear[y] || 0, lastYear: byYear[y - 1] || 0, byYear, last, daysSince: last ? daysBetween(last.date, tod) : null, total: (games || []).length };
  }
