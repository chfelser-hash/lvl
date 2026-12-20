// Rangliste: alle bewerteten Spiele nach Score, wahlweise pro Jahr, mit den sechs Kriterien.
import { h, chips } from '../ui.js';
import { CRITERIA, ranking, playedYear, currentRatings, fmtRating, tier } from '../lvl.js';
import { games, weights, store, render } from '../app.js';
import { cover, scoreBadge, empty } from './shared.js';

export function renderRanking(main) {
  const all = games();
  const w = weights();
  const years = [...new Set(all.map(playedYear).filter(Boolean))].sort((a, b) => b - a);
  let filter = store('lvl-rank-year') || 'alle';
  if (filter !== 'alle' && !years.includes(Number(filter))) filter = 'alle';
  const list = ranking(filter === 'alle' ? all : all.filter((g) => playedYear(g) === Number(filter)), w);

  const head = h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, 'Rangliste'),
    years.length > 1 ? chips([{ value: 'alle', label: 'Alle' }, ...years.map((y) => ({ value: String(y), label: String(y) }))], filter, (v) => { store('lvl-rank-year', v); render(); }, 'small') : null);

  if (!list.length) { main.replaceChildren(head, empty('Noch keine bewerteten Spiele.')); return; }

  const rows = list.map((x, i) => {
    const r = currentRatings(x.game);
    return h('li', null, h('a', { class: 'rank-row', href: `#spiel/${x.game.id}` },
      h('span', { class: 'rank-no' }, String(i + 1)),
      cover(x.game, 'thumb'),
      h('span', { class: 'rank-main' },
        h('strong', null, x.game.title),
        h('span', { class: 'muted small' }, [playedYear(x.game), x.game.platform, x.game.status === 'playing' ? 'läuft noch' : null].filter(Boolean).join(' · '))),
      h('span', { class: 'rank-crit', 'aria-hidden': 'true' }, CRITERIA.map((c) => h('span', { class: `rc t-${typeof r[c.key] === 'number' ? tier(r[c.key] * 10) : 'none'}`, title: `${c.label}: ${fmtRating(r[c.key])}` }, h('small', null, c.short), fmtRating(r[c.key])))),
      scoreBadge(x.score)));
  });
  main.replaceChildren(head,
    h('p', { class: 'muted small' }, `Gewichtung: ${CRITERIA.map((c) => `${c.short} ×${w[c.key]}`).join(' · ')} – änderbar unter Einstellungen.`),
    h('ol', { class: 'ranking' }, rows));
}
