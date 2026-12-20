// Ein Spiel: Score, aktueller Stand, Verlaufskurve, Checkpoints. Dazu die Dialoge Checkpoint, Abschliessen, Bearbeiten, Zuordnen.
import { h, modal, chips, toast, fill } from '../ui.js';
import { CRITERIA, STATUS, currentRatings, computedScore, finalScore, history, biggestShift, placement, fmtRating, fmtHours, isIsoDate } from '../lvl.js';
import { act, remove, games, weights, gameById, today, go } from '../app.js';
import { cover, scoreBadge, field, fmtDate, ratingEditor, criteriaBars, empty } from './shared.js';
import { lineChart } from '../chart.js';
import { searchBox } from './add.js';

let chartKey = 'score';

export function renderGame(main) {
  const id = location.hash.split('/')[1];
  const g = gameById(id);
  if (!g) { main.replaceChildren(empty('Dieses Spiel gibt es nicht (mehr).', h('a', { class: 'btn', href: '#spiele' }, 'Zu den Spielen'))); return; }
  const w = weights();
  const s = finalScore(g, w);
  const calc = computedScore(g, w);
  const hist = history(g, w);
  const cur = currentRatings(g);
  const pl = s !== null ? placement(games(), w, s, g.id) : null;

  const meta = [g.platform, STATUS[g.status], g.playedYear && g.status !== 'playing' ? `gespielt ${g.playedYear}` : null, g.released ? `erschienen ${g.released.slice(0, 4)}` : null].filter(Boolean).join(' · ');
  const hero = h('section', { class: 'hero' },
    h('div', { class: 'hero-bg' }, cover(g, 'wide')),
    h('div', { class: 'hero-content' },
      h('div', { class: 'grow' },
        h('h1', null, g.title),
        h('p', { class: 'hero-meta' }, meta),
        g.genres?.length ? h('p', { class: 'hero-genres' }, g.genres.slice(0, 4).map((x) => h('span', { class: 'tag' }, x))) : null),
      h('div', { class: 'hero-score' }, scoreBadge(s, 'huge'),
        typeof g.finalScore === 'number' && calc !== null && calc !== g.finalScore ? h('span', { class: 'small' }, `berechnet ${calc}`) : null,
        pl && pl.total > 1 ? h('span', { class: 'small' }, `Platz ${pl.place} von ${pl.total}`) : null)));

  const actions = h('div', { class: 'actions' },
    h('button', { class: 'btn primary', onclick: () => checkpointDialog(g) }, '+ Checkpoint'),
    g.status === 'playing' ? h('button', { class: 'btn', onclick: () => finishDialog(g) }, 'Abschliessen') : null,
    h('button', { class: 'btn ghost', onclick: () => editDialog(g) }, 'Bearbeiten'));

  // ----- Stand -----
  const shift = biggestShift(g);
  const standing = h('section', { class: 'block card' },
    h('h2', null, g.status === 'playing' ? 'Aktueller Stand' : 'Bewertung'),
    Object.keys(cur).length ? criteriaBars(cur) : h('p', { class: 'muted' }, 'Noch nicht bewertet – mach den ersten Checkpoint.'),
    shift ? h('p', { class: 'note' }, `Grösste Veränderung seit dem ersten Checkpoint: ${CRITERIA.find((c) => c.key === shift.key).label} ${shift.delta > 0 ? '+' : '−'}${fmtRating(Math.abs(shift.delta))}`) : null);

  // ----- Verlauf -----
  let flow = null;
  if (hist.length >= 2) {
    const useHours = hist.every((p) => typeof p.hours === 'number');
    const pickInfo = h('div', { class: 'pick' });
    const box = h('div', { class: 'chart-box' });
    const draw = () => {
      const isScore = chartKey === 'score';
      const pts = hist.map((p) => ({ y: isScore ? p.score : p.ratings[chartKey], label: useHours ? fmtHours(p.hours) : fmtDate(p.date, { year: false }) }));
      const svg = lineChart(pts, {
        min: isScore ? 10 : 1, max: isScore ? 100 : 10, fmt: (v) => (isScore ? String(Math.round(v)) : fmtRating(v)),
        onPick: (i) => {
          const p = hist[i];
          const prev = hist[i - 1];
          const val = isScore ? p.score : p.ratings[chartKey];
          const pv = prev ? (isScore ? prev.score : prev.ratings[chartKey]) : null;
          const delta = typeof val === 'number' && typeof pv === 'number' ? val - pv : 0;
          fill(pickInfo, 
            h('strong', null, fmtDate(p.date)), p.hours != null ? h('span', { class: 'tag' }, fmtHours(p.hours)) : null,
            h('span', null, isScore ? `Score ${val ?? '–'}` : `${CRITERIA.find((c) => c.key === chartKey).short} ${fmtRating(val)}`),
            delta ? h('span', { class: delta > 0 ? 'pos' : 'neg' }, `${delta > 0 ? '+' : '−'}${isScore ? Math.abs(delta) : fmtRating(Math.abs(delta))}`) : null,
            p.note ? h('span', { class: 'muted pick-note' }, `«${p.note}»`) : null);
        },
      });
      box.replaceChildren(svg);
      svg.pick(hist.length - 1);
    };
    flow = h('section', { class: 'block' },
      h('h2', null, 'Verlauf'),
      h('div', { class: 'flow' },
        chips([{ value: 'score', label: 'Score' }, ...CRITERIA.map((c) => ({ value: c.key, label: c.short }))], chartKey, (v) => { chartKey = v; draw(); }, 'small scroll'),
        pickInfo, box));
    draw();
  }

  // ----- Checkpoints -----
  const cps = [...hist].reverse();
  const list = h('section', { class: 'block' },
    h('h2', null, 'Checkpoints'),
    cps.length ? h('ol', { class: 'cps' }, cps.map((p, k) => {
      const prev = cps[k + 1];
      const delta = prev && p.score !== null && prev.score !== null ? p.score - prev.score : 0;
      const cp = g.checkpoints.find((x) => x.id === p.id);
      const changed = CRITERIA.filter((c) => typeof cp.ratings?.[c.key] === 'number' && (!prev || prev.ratings[c.key] !== cp.ratings[c.key]));
      return h('li', { class: 'cp' },
        h('button', { class: 'cp-main', onclick: () => checkpointDialog(g, cp) },
          h('span', { class: 'cp-head' }, h('strong', null, fmtDate(p.date)), p.hours != null ? h('span', { class: 'tag' }, fmtHours(p.hours)) : null, cp.imported ? h('span', { class: 'tag' }, 'nachgetragen') : null,
            h('span', { class: 'spacer' }), delta ? h('span', { class: 'small ' + (delta > 0 ? 'pos' : 'neg') }, `${delta > 0 ? '+' : '−'}${Math.abs(delta)}`) : null, scoreBadge(p.score, 'small')),
          changed.length ? h('span', { class: 'cp-changes' }, changed.map((c) => h('span', { class: 'chg' }, `${c.short} ${fmtRating(cp.ratings[c.key])}`))) : null,
          p.note ? h('span', { class: 'cp-note' }, p.note) : null));
    })) : h('p', { class: 'muted' }, 'Noch keine Checkpoints. Mach nach jeder Session einen – dauert zwanzig Sekunden.'));

  const notes = g.note ? h('section', { class: 'block card' }, h('h2', null, 'Notiz'), h('p', { class: 'pre' }, g.note)) : null;
  const source = g.rawgId ? h('p', { class: 'source muted small' }, 'Spieldaten und Bild: ', h('a', { href: `https://rawg.io/games/${g.rawgSlug || g.rawgId}`, target: '_blank', rel: 'noopener' }, 'RAWG')) : null;

  main.replaceChildren(...[h('a', { class: 'back', href: '#spiele' }, '‹ Spiele'), hero, actions, standing, flow, list, notes, source].filter(Boolean));
}

// ---------- Checkpoint ----------
export async function checkpointDialog(g, cp = null) {
  const w = weights();
  const hist = history(g, w);
  // Neuer Checkpoint: Werte vom letzten Stand. Bearbeiten: Stand bis zu diesem Checkpoint.
  const start = cp ? (hist.find((p) => p.id === cp.id)?.ratings || {}) : currentRatings(g);
  const lastHours = hist.at(-1)?.hours;
  const date = h('input', { type: 'date', name: 'date', value: cp?.date || today(), required: true });
  const hours = h('input', { name: 'hours', inputmode: 'decimal', value: cp?.hours ?? '', placeholder: lastHours != null ? `zuletzt ${fmtHours(lastHours)}` : 'z.B. 12.5' });
  const note = h('textarea', { name: 'note', rows: 2, maxlength: 2000, placeholder: 'Was ist passiert? z.B. «Cartel Heist zu geführt»' }, cp?.note || '');
  const editor = ratingEditor(start, { excludeId: g.id, title: 'Score nach diesem Checkpoint' });
  const err = h('p', { class: 'form-error', hidden: true });
  const buttons = [{ label: 'Abbrechen', value: null }];
  if (cp) buttons.unshift({ label: 'Löschen', danger: true, onClick: async () => { const r = await remove(`/api/games/${g.id}/checkpoints/${cp.id}`, 'Diesen Checkpoint'); return r ? true : false; } });
  buttons.push({
    label: 'Speichern', primary: true, onClick: async () => {
      if (!isIsoDate(date.value)) { err.textContent = 'Bitte ein Datum wählen'; err.hidden = false; return false; }
      const all = editor.getValues();
      // Nur speichern, was sich gegenüber dem Stand davor geändert hat – so zeigt der Checkpoint die Veränderung
      const before = cp ? (hist[hist.findIndex((p) => p.id === cp.id) - 1]?.ratings || {}) : currentRatings(g);
      const ratings = {};
      for (const [k, v] of Object.entries(all)) if (before[k] !== v || (cp && typeof cp.ratings?.[k] === 'number')) ratings[k] = v;
      if (!Object.keys(ratings).length && !Object.keys(all).length && !note.value.trim()) { err.textContent = 'Bitte mindestens ein Kriterium bewerten oder eine Notiz schreiben'; err.hidden = false; return false; }
      // Unverändert, aber bestätigt: den Stand trotzdem festhalten (sonst wäre der Checkpoint leer)
      const body = { date: date.value, hours: hours.value, note: note.value, ratings: Object.keys(ratings).length ? ratings : all };
      const r = await act(cp ? 'PUT' : 'POST', cp ? `/api/games/${g.id}/checkpoints/${cp.id}` : `/api/games/${g.id}/checkpoints`, body, { done: 'Checkpoint gespeichert' });
      return r ? true : false;
    },
  });
  await modal(cp ? 'Checkpoint bearbeiten' : `Checkpoint · ${g.title}`, h('div', null,
    h('div', { class: 'form-grid two' }, field('Datum', date), field('Gesamtspielzeit (h)', hours, 'wie die Konsole sie anzeigt – optional')),
    h('p', { class: 'muted small' }, cp ? 'Stand bis zu diesem Checkpoint.' : 'Vorausgefüllt mit dem letzten Stand – schieb nur, was sich verändert hat.'),
    editor,
    field('Notiz', note),
    err), buttons);
}

// ---------- Abschliessen ----------
async function finishDialog(g) {
  const w = weights();
  let status = 'done';
  const date = h('input', { type: 'date', name: 'finished', value: today() });
  const hours = h('input', { name: 'hours', inputmode: 'decimal', placeholder: 'optional' });
  const editor = ratingEditor(currentRatings(g), { excludeId: g.id, title: 'Endstand' });
  const own = h('input', { name: 'final', inputmode: 'numeric', placeholder: 'leer = berechnet' });
  const ownInfo = h('p', { class: 'hint' });
  const showOwn = () => {
    const v = Number(own.value);
    if (own.value.trim() === '' || !Number.isFinite(v)) { ownInfo.textContent = 'Leer lassen, dann gilt der berechnete Score. Dein Bauchgefühl schlägt die Rechnung, wenn du hier etwas einträgst.'; return; }
    const pl = placement(games(), w, v, g.id);
    ownInfo.textContent = `Platz ${pl.place} von ${pl.total}` + (pl.above ? ` · hinter ${pl.above.game.title} (${pl.above.score})` : '') + (pl.below ? ` · vor ${pl.below.game.title} (${pl.below.score})` : '');
  };
  own.addEventListener('input', showOwn);
  showOwn();
  const err = h('p', { class: 'form-error', hidden: true });
  await modal(`${g.title} abschliessen`, h('div', null,
    chips([{ value: 'done', label: 'Durchgespielt' }, { value: 'dropped', label: 'Abgebrochen' }, { value: 'paused', label: 'Pausiert' }], status, (v) => { status = v; }),
    h('div', { class: 'form-grid two' }, field('Am', date), field('Gesamtspielzeit (h)', hours)),
    h('h3', { class: 'sub-title' }, 'Letzter Stand'),
    editor,
    field('Endscore von Hand (optional)', own), ownInfo, err), [
    { label: 'Abbrechen', value: null },
    {
      label: 'Abschliessen', primary: true, onClick: async () => {
        if (!isIsoDate(date.value)) { err.textContent = 'Bitte ein Datum wählen'; err.hidden = false; return false; }
        const fs = own.value.trim() === '' ? null : Number(own.value);
        if (fs !== null && (!Number.isFinite(fs) || fs < 0 || fs > 100)) { err.textContent = 'Endscore bitte 0 bis 100'; err.hidden = false; return false; }
        const vals = editor.getValues();
        const cur = currentRatings(g);
        const changed = Object.keys(vals).some((k) => vals[k] !== cur[k]) || hours.value.trim() !== '';
        if (changed && Object.keys(vals).length) {
          const r1 = await act('POST', `/api/games/${g.id}/checkpoints`, { date: date.value, hours: hours.value, ratings: vals, note: status === 'done' ? 'Durchgespielt' : STATUS[status] });
          if (!r1) return false;
        }
        const r = await act('PUT', `/api/games/${g.id}`, { status, finishedAt: date.value, playedYear: Number(date.value.slice(0, 4)), finalScore: fs }, { done: 'Abgeschlossen' });
        return r ? true : false;
      },
    },
  ]);
}

// ---------- Bearbeiten ----------
async function editDialog(g) {
  const title = h('input', { name: 'title', maxlength: 120, value: g.title });
  const status = h('select', { name: 'status' }, Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: g.status === k }, v)));
  const platform = h('input', { name: 'platform', maxlength: 40, value: g.platform || '' });
  const year = h('input', { name: 'year', inputmode: 'numeric', value: g.playedYear ?? '' });
  const started = h('input', { type: 'date', name: 'started', value: g.startedAt || '' });
  const finished = h('input', { type: 'date', name: 'finished', value: g.finishedAt || '' });
  const fs = h('input', { name: 'final', inputmode: 'numeric', value: g.finalScore ?? '', placeholder: `leer = berechnet (${computedScore(g, weights()) ?? '–'})` });
  const note = h('textarea', { name: 'note', rows: 4, maxlength: 4000 }, g.note || '');
  await modal('Spiel bearbeiten', h('div', null,
    field('Titel', title),
    h('div', { class: 'form-grid two' }, field('Status', status), field('Plattform', platform)),
    h('div', { class: 'form-grid three' }, field('Gespielt im Jahr', year), field('Begonnen', started), field('Fertig', finished)),
    field('Endscore von Hand', fs, 'Leer = aus den Kriterien berechnet'),
    field('Notiz zum Spiel', note),
    h('div', { class: 'row gap wrap' },
      h('button', { type: 'button', class: 'btn small', onclick: () => rematchDialog(g) }, g.rawgId ? 'Anderes Spiel / Cover zuordnen' : 'In der Datenbank zuordnen'),
      g.rawgId ? h('button', { type: 'button', class: 'btn small ghost', onclick: async () => { await act('DELETE', `/api/games/${g.id}/rawg`, undefined, { done: 'Zuordnung entfernt' }); } }, 'Zuordnung entfernen') : null)), [
    { label: 'Löschen', danger: true, onClick: async () => { const r = await remove(`/api/games/${g.id}`, `«${g.title}» mit allen Checkpoints`, () => go('#spiele')); return r ? true : false; } },
    { label: 'Abbrechen', value: null },
    {
      label: 'Speichern', primary: true, onClick: async () => {
        const r = await act('PUT', `/api/games/${g.id}`, {
          title: title.value, status: status.value, platform: platform.value, playedYear: year.value.trim() || null,
          startedAt: started.value || null, finishedAt: finished.value || null, finalScore: fs.value.trim() === '' ? null : fs.value, note: note.value,
        }, { done: 'Gespeichert' });
        return r ? true : false;
      },
    },
  ]);
}

// ---------- In der Datenbank zuordnen ----------
export async function rematchDialog(g) {
  const takeTitle = h('input', { type: 'checkbox', name: 'takeTitle' });
  let done = false;
  const box = searchBox(async (r) => {
    if (done) return;
    done = true;
    toast('Lade Cover …');
    const res = await act('PUT', `/api/games/${g.id}/rawg`, { ...r, takeTitle: takeTitle.checked }, { done: 'Zugeordnet' });
    if (res) document.querySelector('dialog.rematch')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    else done = false;
  }, { initial: g.title, allowManual: false });
  const p = modal('Zuordnen', h('div', null,
    h('p', { class: 'muted small' }, `Welches Spiel aus der Datenbank ist «${g.title}»? Antippen übernimmt Cover, Erscheinungsjahr und Genres.`),
    h('label', { class: 'check' }, takeTitle, h('span', null, 'Titel aus der Datenbank übernehmen')),
    box), [{ label: 'Abbrechen', value: null }]);
  document.querySelectorAll('dialog.modal').forEach((d, i, all) => { if (i === all.length - 1) d.classList.add('rematch'); });
  await p;
}
