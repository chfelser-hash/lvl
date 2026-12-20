// Spiel hinzufügen: in der Datenbank (RAWG) suchen, dann «spiele ich gerade» oder «schon gespielt» mit Bewertung.
import { h, modal, chips, debounce, toast, fill } from '../ui.js';
import { api, act, state, go, today } from '../app.js';
import { field, ratingEditor } from './shared.js';

const year = (r) => (r.released ? r.released.slice(0, 4) : '');

/**
 * Suchfeld mit Trefferliste. onPick(result | { title, manual: true }).
 * allowManual: Eintrag «ohne Datenbank» anbieten.
 */
export function searchBox(onPick, { initial = '', allowManual = true } = {}) {
  const input = h('input', { type: 'search', name: 'q', placeholder: 'Titel, z.B. Elden Ring', autocomplete: 'off', value: initial, enterkeyhint: 'search' });
  const list = h('ul', { class: 'results', 'aria-live': 'polite' });
  const hasKey = state.data.settings.hasKey;
  let seq = 0;
  const manual = (q) => (allowManual && q.trim().length >= 1 ? h('li', null, h('button', { type: 'button', class: 'result manual', onclick: () => onPick({ title: q.trim(), manual: true }) },
    h('span', { class: 'res-thumb ph' }, '+'), h('span', { class: 'res-text' }, h('strong', null, `«${q.trim()}» ohne Datenbank`), h('span', { class: 'muted small' }, 'nur Titel, ohne Cover – später zuordenbar')))) : null);
  const run = debounce(async () => {
    const q = input.value.trim();
    const my = ++seq;
    if (!hasKey) { fill(list, h('li', { class: 'muted small pad' }, 'Ohne RAWG-Schlüssel gibt es keine Suche mit Covern (Einstellungen → Spieledatenbank).'), manual(q)); return; }
    if (q.length < 2) { list.replaceChildren(); return; }
    list.replaceChildren(h('li', { class: 'muted small pad' }, 'Suche …'));
    try {
      const { results } = await api('GET', `/api/rawg/search?q=${encodeURIComponent(q)}`);
      if (my !== seq) return;
      fill(list, ...results.map((r) => h('li', null, h('button', { type: 'button', class: 'result', onclick: () => onPick(r) },
        r.image ? h('img', { class: 'res-thumb', src: r.image, alt: '', loading: 'lazy' }) : h('span', { class: 'res-thumb ph' }, '?'),
        h('span', { class: 'res-text' }, h('strong', null, r.title), h('span', { class: 'muted small' }, [year(r), r.platforms.slice(0, 4).join(', ')].filter(Boolean).join(' · ')))))),
      results.length ? null : h('li', { class: 'muted small pad' }, 'Nichts gefunden.'), manual(q));
    } catch (e) {
      if (my === seq) fill(list, h('li', { class: 'form-error pad' }, e.message), manual(q));
    }
  }, 350);
  input.addEventListener('input', run);
  if (initial || !hasKey) run();
  return h('div', { class: 'search' }, input, list);
}

export async function addGameDialog() {
  let picked = null;
  let mode = 'playing';
  let doneStatus = 'done';
  let editor = null;
  const body = h('div');
  const err = h('p', { class: 'form-error', hidden: true });
  const platform = h('input', { name: 'platform', list: 'lvl-platforms', maxlength: 40, placeholder: 'z.B. PS5, Switch 2' });
  const playedYear = h('input', { name: 'year', inputmode: 'numeric', value: new Date().getFullYear() });
  const hours = h('input', { name: 'hours', inputmode: 'decimal', placeholder: 'optional' });
  const finished = h('input', { type: 'date', name: 'finished' });

  const step1 = () => body.replaceChildren(h('p', { class: 'muted small' }, 'Such das Spiel in der Datenbank – mit Cover sieht die History viel schöner aus.'), searchBox((r) => { picked = r; step2(); }));

  function step2() {
    const platforms = h('datalist', { id: 'lvl-platforms' }, [...new Set([...(picked.platforms || []), 'PS5', 'Switch 2', 'PC', 'Xbox Series X'])].map((p) => h('option', { value: p })));
    const sub = h('div');
    const renderSub = () => {
      if (mode === 'playing') {
        editor = null;
        sub.replaceChildren(h('p', { class: 'muted small' }, 'Die erste Bewertung machst du beim ersten Checkpoint – nach ein paar Stunden.'), field('Plattform', platform));
        return;
      }
      editor = editor || ratingEditor({}, { title: picked.title });
      sub.replaceChildren(
        chips([{ value: 'done', label: 'Durchgespielt' }, { value: 'dropped', label: 'Abgebrochen' }], doneStatus, (v) => { doneStatus = v; }, 'small'),
        h('div', { class: 'form-grid three' }, field('Gespielt im Jahr', playedYear), field('Plattform', platform), field('Spielzeit (h)', hours)),
        field('Fertig am (optional)', finished),
        h('h3', { class: 'sub-title' }, 'Bewertung aus der Erinnerung'),
        h('p', { class: 'muted small' }, 'Unter jedem Regler siehst du deine anderen Spiele. Antippen = gleicher Wert. Lass offen, woran du dich nicht erinnerst.'),
        editor);
    };
    body.replaceChildren(
      h('div', { class: 'picked' },
        picked.image ? h('img', { class: 'res-thumb big', src: picked.image, alt: '' }) : h('span', { class: 'res-thumb big ph' }, '?'),
        h('div', { class: 'grow' }, h('strong', null, picked.title), h('br'), h('span', { class: 'muted small' }, picked.manual ? 'ohne Datenbank' : [year(picked), (picked.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' · '))),
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { picked = null; editor = null; step1(); } }, 'Ändern')),
      chips([{ value: 'playing', label: 'Spiele ich gerade' }, { value: 'played', label: 'Schon gespielt' }], mode, (v) => { mode = v; renderSub(); }),
      platforms, sub, err);
    renderSub();
  }

  step1();
  const fail = (t) => { err.textContent = t; err.hidden = false; return false; };
  await modal('Spiel hinzufügen', body, [
    { label: 'Abbrechen', value: null },
    {
      label: 'Hinzufügen', primary: true, onClick: async () => {
        if (!picked) { toast('Zuerst ein Spiel suchen und antippen', { error: true }); return false; }
        const payload = { title: picked.title, rawg: picked.manual ? null : picked, platform: platform.value };
        if (mode === 'playing') payload.status = 'playing';
        else {
          const y = Number(playedYear.value);
          if (!Number.isInteger(y) || y < 1970 || y > 2100) return fail('Jahr bitte als Zahl, z.B. 2026');
          Object.assign(payload, { status: doneStatus, playedYear: y, hours: hours.value, finishedAt: finished.value || null, ratings: editor.getValues(), date: finished.value || (`${y}-12-31` <= today() ? `${y}-12-31` : today()) });
        }
        const r = await act('POST', '/api/games', payload, { done: picked.manual ? 'Hinzugefügt' : 'Hinzugefügt – mit Cover' });
        if (!r) return false;
        setTimeout(() => go(`#spiel/${r.item.id}`), 0);
        return true;
      },
    },
  ]);
}
