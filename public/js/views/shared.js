// Gemeinsame Bausteine: Cover, Score-Abzeichen, Datum, Felder und der Bewertungs-Editor mit Vergleichsleiste.
import { h } from '../ui.js';
import { CRITERIA, MIN, MAX, STEP, score, placement, neighbours, tier, fmtRating, initials, hue } from '../lvl.js';
import { games, weights } from '../app.js';

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** «2. Dez. 2026» bzw. kurz «2. Dez» */
export function fmtDate(s, { year = true } = {}) {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  return `${d}. ${MONTHS_SHORT[m - 1]}${year ? ' ' + y : ''}`;
}

export const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);

export const empty = (text, ...actions) => h('div', { class: 'empty-state' }, h('p', null, text), ...actions);

/** Cover-Bild oder farbiger Platzhalter mit Initialen */
export function cover(game, cls = '') {
  if (game.cover) return h('img', { class: 'cover ' + cls, src: `/covers/${game.cover}`, alt: '', loading: 'lazy', decoding: 'async' });
  return h('div', { class: 'cover ph ' + cls, style: { '--h': hue(game.title) }, 'aria-hidden': 'true' }, h('span', null, initials(game.title)));
}

/** Score-Abzeichen in der Farbe seiner Stufe */
export const scoreBadge = (s, cls = '') => h('span', { class: `score t-${tier(s)} ${cls}`, title: s === null ? 'Noch nicht bewertet' : `Score ${s}` }, s === null ? '–' : String(s));

/**
 * Bewertungs-Editor: ein Regler pro Kriterium, darunter die Cover der anderen Spiele an ihrem Wert.
 * values: Startwerte; excludeId: das Spiel selbst nicht als Vergleich zeigen.
 * Liefert ein Element mit .getValues() → { sog: 8, … } (nur bewertete Kriterien).
 */
export function ratingEditor(values = {}, { excludeId = null, title = '' } = {}) {
  const vals = { ...values };
  const all = games();
  const w = weights();
  const preview = h('div', { class: 'rating-preview' });
  const updatePreview = () => {
    const s = score(vals, w);
    if (s === null) { preview.replaceChildren(h('span', { class: 'muted' }, 'Noch kein Kriterium bewertet')); return; }
    const pl = placement(all, w, s, excludeId);
    const where = pl.total > 1
      ? h('span', { class: 'muted small' }, `Platz ${pl.place} von ${pl.total}`, pl.above ? ` · hinter ${pl.above.game.title} (${pl.above.score})` : '', pl.below ? ` · vor ${pl.below.game.title} (${pl.below.score})` : '')
      : null;
    preview.replaceChildren(scoreBadge(s, 'big'), h('div', { class: 'grow' }, h('strong', null, title || 'Score'), h('br'), where));
  };

  const rows = CRITERIA.map((c) => {
    const others = neighbours(all, c.key, excludeId);
    const out = h('output', { class: 'r-out' });
    const input = h('input', { type: 'range', min: MIN, max: MAX, step: STEP, value: vals[c.key] ?? 5.5, 'aria-label': c.label, name: c.key });
    const strip = h('div', { class: 'strip' });
    const between = h('p', { class: 'between' });
    const clear = h('button', { type: 'button', class: 'icon-btn tiny', 'aria-label': `${c.label} leeren`, title: 'Nicht bewerten', onclick: () => set(null) }, '✕');
    const row = h('div', { class: 'crit' },
      h('div', { class: 'crit-head' }, h('span', { class: 'crit-label' }, c.label), out, clear),
      h('p', { class: 'crit-hint' }, c.hint),
      h('div', { class: 'slider' }, input, strip),
      between);

    // Cover der anderen Spiele auf der Skala – nahe beieinander → in die nächste Zeile
    const lanes = [];
    for (const o of others) {
      const x = ((o.value - MIN) / (MAX - MIN)) * 100;
      let lane = lanes.findIndex((last) => x - last >= 9);
      if (lane === -1) { if (lanes.length >= 3) continue; lane = lanes.length; lanes.push(x); } else lanes[lane] = x;
      strip.append(h('button', {
        type: 'button', class: 'pin', style: { left: `${x}%`, top: `${lane * 30}px` }, title: `${o.game.title}: ${fmtRating(o.value)}`,
        'aria-label': `Gleich wie ${o.game.title} (${fmtRating(o.value)})`, onclick: () => set(o.value),
      }, cover(o.game, 'pin-img')));
    }
    strip.style.height = `${Math.max(1, lanes.length) * 30}px`;
    if (!others.length) strip.hidden = true;

    function set(v) {
      if (v === null) delete vals[c.key]; else vals[c.key] = v;
      if (v !== null) input.value = v;
      row.classList.toggle('unset', v === null);
      out.textContent = v === null ? 'nicht bewertet' : fmtRating(v);
      clear.hidden = v === null;
      // Zwischen welchen Spielen?
      if (v === null || !others.length) between.textContent = '';
      else {
        const lo = others.filter((o) => o.value < v).at(-1);
        const same = others.filter((o) => o.value === v);
        const hi = others.find((o) => o.value > v);
        between.textContent = same.length ? `Gleich wie ${same.slice(0, 2).map((o) => o.game.title).join(', ')}${same.length > 2 ? ' …' : ''}`
          : lo && hi ? `Zwischen ${lo.game.title} (${fmtRating(lo.value)}) und ${hi.game.title} (${fmtRating(hi.value)})`
            : lo ? `Besser als alle – zuoberst vor ${lo.game.title} (${fmtRating(lo.value)})`
              : `Tiefer als alle – unter ${hi.game.title} (${fmtRating(hi.value)})`;
      }
      updatePreview();
    }
    input.addEventListener('input', () => set(Number(input.value)));
    set(typeof vals[c.key] === 'number' ? vals[c.key] : null);
    return row;
  });
  updatePreview();
  const el = h('div', { class: 'rating-editor' }, preview, ...rows);
  el.getValues = () => ({ ...vals });
  return el;
}

/** Kleine Balken der sechs Kriterien */
export function criteriaBars(ratings) {
  return h('ul', { class: 'bars' }, CRITERIA.map((c) => {
    const v = ratings[c.key];
    return h('li', { class: typeof v === 'number' ? '' : 'unset' },
      h('span', { class: 'bar-label' }, c.short),
      h('span', { class: 'bar' }, h('span', { class: 'bar-fill', style: { width: typeof v === 'number' ? `${v * 10}%` : '0' } })),
      h('span', { class: 'bar-val' }, fmtRating(v)));
  }));
}
