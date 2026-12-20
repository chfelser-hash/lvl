// Startseite: was du gerade spielst, darunter die History nach Jahren.
import { h, chips } from '../ui.js';
import { STATUS, finalScore, playedYear, sortedCheckpoints, fmtHours } from '../lvl.js';
import { games, weights, store, render } from '../app.js';
import { cover, scoreBadge, empty, fmtDate } from './shared.js';
import { addGameDialog } from './add.js';
import { checkpointDialog } from './game.js';

const ago = (iso) => {
  if (!iso) return '';
  const days = Math.round((Date.now() - Date.parse(iso + 'T12:00:00')) / 864e5);
  return days <= 0 ? 'heute' : days === 1 ? 'gestern' : days < 30 ? `vor ${days} Tagen` : fmtDate(iso);
};

export function renderGames(main) {
  const all = games();
  const w = weights();
  if (!all.length) {
    main.replaceChildren(h('div', { class: 'first-run' },
      h('img', { src: '/icons/icon.svg', alt: '', class: 'first-logo' }),
      h('h1', null, 'Willkommen bei Lvl'),
      h('p', null, 'Füg das Spiel hinzu, das du gerade spielst, und halte unterwegs fest, wie es sich anfühlt. Ältere Spiele trägst du einzeln nach oder importierst sie als Liste.'),
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn primary', onclick: () => addGameDialog() }, '+ Spiel hinzufügen'),
        h('a', { class: 'btn', href: '#einstellungen/import' }, 'Liste importieren'))));
    return;
  }

  const playing = all.filter((g) => g.status === 'playing').sort((a, b) => (sortedCheckpoints(b).at(-1)?.date || b.startedAt || '').localeCompare(sortedCheckpoints(a).at(-1)?.date || a.startedAt || ''));
  const rest = all.filter((g) => g.status !== 'playing');

  // ----- Am Spielen -----
  const now = playing.length ? h('section', { class: 'block' },
    h('h2', null, 'Am Spielen'),
    h('div', { class: 'now-list' }, playing.map((g) => {
      const cps = sortedCheckpoints(g);
      const last = cps.at(-1);
      const s = finalScore(g, w);
      return h('article', { class: 'now-card' },
        h('a', { class: 'now-link', href: `#spiel/${g.id}` },
          h('div', { class: 'now-cover' }, cover(g, 'wide'), scoreBadge(s, 'on-cover')),
          h('div', { class: 'now-body' },
            h('h3', null, g.title),
            h('p', { class: 'muted small' }, [g.platform, last ? `Letzter Checkpoint ${ago(last.date)}` : 'Noch kein Checkpoint', last?.hours != null ? fmtHours(last.hours) : null].filter(Boolean).join(' · ')),
            last?.note ? h('p', { class: 'now-note' }, `«${last.note}»`) : null)),
        h('button', { class: 'btn primary small now-cp', onclick: () => checkpointDialog(g) }, '+ Checkpoint'));
    }))) : h('section', { class: 'block' }, empty('Gerade kein Spiel am Laufen.', h('button', { class: 'btn', onclick: () => addGameDialog() }, '+ Spiel starten')));

  // ----- History -----
  const sort = store('lvl-sort') || 'score';
  const years = [...new Set(rest.map(playedYear))].sort((a, b) => (b ?? 0) - (a ?? 0));
  const byScore = (a, b) => (finalScore(b, w) ?? -1) - (finalScore(a, w) ?? -1) || a.title.localeCompare(b.title, 'de');
  const byDate = (a, b) => (b.finishedAt || '').localeCompare(a.finishedAt || '') || a.title.localeCompare(b.title, 'de');
  const history = rest.length ? h('section', { class: 'block' },
    h('div', { class: 'page-head' },
      h('h2', null, 'History'),
      chips([{ value: 'score', label: 'Nach Score' }, { value: 'date', label: 'Nach Datum' }], sort, (v) => { store('lvl-sort', v); render(); }, 'small')),
    years.map((y) => {
      const list = rest.filter((g) => playedYear(g) === y).sort(sort === 'score' ? byScore : byDate);
      return h('div', { class: 'year-group' },
        h('h3', { class: 'year-title' }, y ? String(y) : 'Ohne Jahr', h('span', { class: 'muted small' }, ` · ${list.length} ${list.length === 1 ? 'Spiel' : 'Spiele'}`)),
        h('div', { class: 'tiles' }, list.map((g) => h('a', { class: 'tile', href: `#spiel/${g.id}` },
          h('div', { class: 'tile-cover' }, cover(g, 'wide'), scoreBadge(finalScore(g, w), 'on-cover')),
          h('div', { class: 'tile-body' },
            h('strong', { class: 'tile-title' }, g.title),
            h('span', { class: 'muted small' }, g.status === 'done' ? (g.platform || STATUS.done) : STATUS[g.status]))))));
    })) : null;

  main.replaceChildren(...[now, history].filter(Boolean));
}
