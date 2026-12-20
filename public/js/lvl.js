// Lvl – Bewertungskern: Kriterien, Gewichtung, Score, Verlauf, Rangliste.
// Wird vom Browser, vom Server und von den Tests gemeinsam genutzt (keine Abhängigkeiten).

/** Die sechs Kriterien – Reihenfolge = Anzeige-Reihenfolge */
export const CRITERIA = [
  { key: 'sog', label: 'Sog', short: 'Sog', hint: 'Wie stark willst du gerade weiterspielen? Die ehrliche Bilanz von allem.' },
  { key: 'gameplay', label: 'Gameplay', short: 'Gameplay', hint: 'Kampf, Steuerung, Fahren, Schleichen – wie gut fühlt es sich an, wie viel Tiefe haben die Mechaniken?' },
  { key: 'pacing', label: 'Pacing', short: 'Pacing', hint: 'Tempo: Laufwege, Leerlauf, Fetch-Quests, zähe oder unfaire Stellen ziehen runter.' },
  { key: 'story', label: 'Story und Figuren', short: 'Story', hint: 'Packt die Geschichte? Haben die Figuren Tiefe oder sind sie flach?' },
  { key: 'welt', label: 'Level- und Weltdesign', short: 'Welt', hint: 'Abwechslung, Rätsel, Dungeons, Orientierung – führt dich die Welt gut, gibt es immer etwas zu tun?' },
  { key: 'atmo', label: 'Atmosphäre', short: 'Atmo', hint: 'Grafik, Sound, Musik und Stimmung.' },
];
export const KEYS = CRITERIA.map((c) => c.key);

/** Standard-Gewichtung: Sog, Gameplay und Pacing zählen doppelt */
export const DEFAULT_WEIGHTS = { sog: 2, gameplay: 2, pacing: 2, story: 1, welt: 1, atmo: 1 };

export const STATUS = {
  playing: 'Am Spielen',
  done: 'Durchgespielt',
  dropped: 'Abgebrochen',
  paused: 'Pausiert',
};

export const MIN = 1;
export const MAX = 10;
export const STEP = 0.5;

/** Wert auf 1–10 in halben Schritten bringen, sonst null */
export function cleanRating(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return Math.min(MAX, Math.max(MIN, Math.round(n / STEP) * STEP));
}

/** Gewichtung säubern: 0–5 pro Kriterium, fehlende → Standard */
export function cleanWeights(w = {}) {
  const out = {};
  for (const k of KEYS) {
    const n = Number(w?.[k]);
    out[k] = Number.isFinite(n) ? Math.min(5, Math.max(0, Math.round(n * 2) / 2)) : DEFAULT_WEIGHTS[k];
  }
  if (!KEYS.some((k) => out[k] > 0)) return { ...DEFAULT_WEIGHTS };
  return out;
}

/**
 * Score auf 100 aus den Kriterien (gewichteter Durchschnitt × 10, ganzzahlig).
 * Fehlende Kriterien zählen nicht mit. Ohne ein einziges Kriterium: null.
 */
export function score(ratings, weights = DEFAULT_WEIGHTS) {
  let sum = 0, wsum = 0;
  for (const k of KEYS) {
    const r = ratings?.[k];
    const w = weights?.[k] ?? DEFAULT_WEIGHTS[k];
    if (typeof r !== 'number' || !w) continue;
    sum += r * w;
    wsum += w;
  }
  return wsum ? Math.round((sum / wsum) * 10) : null;
}

/** Checkpoints chronologisch (Datum, dann Spielzeit, dann Reihenfolge der Erfassung) */
export function sortedCheckpoints(game) {
  return (game.checkpoints || []).map((c, i) => ({ c, i })).sort((a, b) =>
    (a.c.date || '').localeCompare(b.c.date || '') || (a.c.hours ?? -1) - (b.c.hours ?? -1) || a.i - b.i).map((x) => x.c);
}

/** Letzter Stand der Kriterien (jedes Kriterium vom letzten Checkpoint, der es hat) */
export function currentRatings(game) {
  const out = {};
  for (const cp of sortedCheckpoints(game)) for (const k of KEYS) if (typeof cp.ratings?.[k] === 'number') out[k] = cp.ratings[k];
  return out;
}

/** Berechneter Score (letzter Stand) */
export const computedScore = (game, weights) => score(currentRatings(game), weights);

/** Angezeigter Score: von Hand gesetzter Endscore schlägt den berechneten */
export function finalScore(game, weights) {
  return typeof game.finalScore === 'number' ? game.finalScore : computedScore(game, weights);
}

/** Verlauf für die Kurve: pro Checkpoint der Score und die Kriterien bis dahin */
export function history(game, weights) {
  const acc = {};
  return sortedCheckpoints(game).map((cp) => {
    for (const k of KEYS) if (typeof cp.ratings?.[k] === 'number') acc[k] = cp.ratings[k];
    return { id: cp.id, date: cp.date, hours: cp.hours ?? null, note: cp.note || '', ratings: { ...acc }, score: score(acc, weights) };
  });
}

/** Grösste Veränderung im Verlauf: welches Kriterium hat am meisten zu- oder abgenommen? */
export function biggestShift(game) {
  const h = history(game);
  if (h.length < 2) return null;
  const first = h[0].ratings, last = h[h.length - 1].ratings;
  let best = null;
  for (const k of KEYS) {
    if (typeof first[k] !== 'number' || typeof last[k] !== 'number') continue;
    const d = last[k] - first[k];
    if (d && (!best || Math.abs(d) > Math.abs(best.delta))) best = { key: k, delta: d };
  }
  return best;
}

/** Rangliste: Spiele mit Score, absteigend; bei Gleichstand das neuere zuerst */
export function ranking(games, weights) {
  return games.map((g) => ({ game: g, score: finalScore(g, weights) }))
    .filter((x) => x.score !== null)
    .sort((a, b) => b.score - a.score || (b.game.playedYear || 0) - (a.game.playedYear || 0) || a.game.title.localeCompare(b.game.title, 'de'));
}

/** Wo landet ein Score zwischen den anderen? → { place, total, above, below } */
export function placement(games, weights, value, excludeId) {
  const list = ranking(games.filter((g) => g.id !== excludeId), weights);
  const above = list.filter((x) => x.score > value);
  const below = list.filter((x) => x.score <= value);
  return { place: above.length + 1, total: list.length + 1, above: above[above.length - 1] || null, below: below[0] || null };
}

/** Andere Spiele mit ihrem aktuellen Wert für ein Kriterium – für die Vergleichsleiste am Regler */
export function neighbours(games, key, excludeId) {
  return games.filter((g) => g.id !== excludeId)
    .map((g) => ({ game: g, value: currentRatings(g)[key] }))
    .filter((x) => typeof x.value === 'number')
    .sort((a, b) => a.value - b.value);
}

/** Jahr, in dem gespielt wurde (für die History) */
export function playedYear(game) {
  if (game.playedYear) return game.playedYear;
  const d = game.finishedAt || sortedCheckpoints(game).at(-1)?.date || game.startedAt;
  return d ? Number(d.slice(0, 4)) : null;
}

/** Farbstufe für einen Score (für Badges) */
export function tier(s) {
  if (s === null || s === undefined) return 'none';
  if (s >= 90) return 's';
  if (s >= 80) return 'a';
  if (s >= 70) return 'b';
  if (s >= 60) return 'c';
  return 'd';
}

/** «7.5» / «8» */
export const fmtRating = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : '–');

/** «12 h» / «12.5 h» */
export const fmtHours = (h) => (typeof h === 'number' ? `${Number.isInteger(h) ? h : h.toFixed(1)} h` : '');

export const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

/** RAWG-Bild verkleinern (spart Platz und Ladezeit): …/media/games/… → …/media/resize/640/-/games/… */
export function rawgResize(url, width = 640) {
  if (typeof url !== 'string' || !/^https:\/\/media\.rawg\.io\/media\//.test(url)) return null;
  if (/\/media\/(resize|crop)\//.test(url)) return url;
  return url.replace('/media/', `/media/resize/${width}/-/`);
}

/** Initialen für Spiele ohne Cover: «The Last of Us» → «TL» */
export function initials(title) {
  const words = String(title || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const skip = new Set(['the', 'of', 'a', 'der', 'die', 'das', 'and']);
  const main = words.filter((w, i) => i === 0 || !skip.has(w.toLowerCase()));
  return (main.slice(0, 2).map((w) => w[0]).join('') || '?').toUpperCase();
}

/** Stabile Farbe (Farbton 0–359) aus einem Text – für Platzhalter-Cover */
export function hue(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}
