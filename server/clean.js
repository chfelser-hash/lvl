// Eingaben prüfen und säubern – alles, was über die API kommt, läuft hier durch.
import { KEYS, STATUS, cleanRating, cleanWeights, isIsoDate } from '../public/js/lvl.js';

export function httpError(status, message, extra) {
  return Object.assign(new Error(message), { status, extra });
}

const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const has = (b, k) => b && Object.prototype.hasOwnProperty.call(b, k);
const dateOrNull = (v, what) => {
  if (v === null || v === undefined || v === '') return null;
  if (!isIsoDate(v)) throw httpError(400, `${what}: ungültiges Datum`);
  return v;
};
const strList = (v, maxItems, maxLen) => (Array.isArray(v) ? v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems) : []);

/** Bewertungen säubern: nur bekannte Kriterien, 1–10 in halben Schritten */
export function cleanRatings(r) {
  const out = {};
  if (!r || typeof r !== 'object') return out;
  for (const k of KEYS) {
    const v = cleanRating(r[k]);
    if (v !== null) out[k] = v;
  }
  return out;
}

export function cleanHours(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.').replace(/\s*h$/i, ''));
  if (!Number.isFinite(n) || n < 0 || n > 10000) throw httpError(400, 'Spielzeit: bitte Stunden als Zahl, z.B. 24.5');
  return Math.round(n * 10) / 10;
}

export function cleanScore(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw httpError(400, 'Score: bitte 0 bis 100');
  return Math.round(n);
}

export function cleanYear(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1970 || n > 2100) throw httpError(400, 'Jahr ungültig');
  return n;
}

/** Spiel (ohne Checkpoints, ohne Cover) – prev = bisheriger Stand bei Änderungen */
export function cleanGame(b, prev = {}) {
  const pick = (k, fn) => (has(b, k) ? fn(b[k]) : prev[k]);
  const g = {
    title: pick('title', (v) => str(v, 120)),
    status: pick('status', (v) => { if (!STATUS[v]) throw httpError(400, 'Status ungültig'); return v; }) ?? 'playing',
    platform: pick('platform', (v) => str(v, 40)) ?? '',
    playedYear: pick('playedYear', cleanYear) ?? null,
    startedAt: pick('startedAt', (v) => dateOrNull(v, 'Start')) ?? null,
    finishedAt: pick('finishedAt', (v) => dateOrNull(v, 'Ende')) ?? null,
    finalScore: pick('finalScore', cleanScore) ?? null,
    note: pick('note', (v) => text(v, 4000)) ?? '',
  };
  if (!g.title) throw httpError(400, 'Bitte einen Titel angeben');
  return g;
}

/** Spieldaten aus RAWG (vom Browser durchgereicht oder vom Server geholt) */
export function cleanRawg(r) {
  if (!r || typeof r !== 'object') return null;
  const id = Number(r.rawgId ?? r.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    rawgId: id,
    rawgSlug: str(r.slug ?? r.rawgSlug, 120),
    released: isIsoDate(r.released) ? r.released : null,
    platforms: strList(r.platforms, 12, 40),
    genres: strList(r.genres, 8, 40),
    rawgImage: [r.image, r.rawgImage].find((u) => typeof u === 'string' && /^https?:\/\//.test(u))?.slice(0, 500) || null,
    title: str(r.title ?? r.name, 120),
  };
}

export function cleanCheckpoint(b, prev = {}) {
  const pick = (k, fn) => (has(b, k) ? fn(b[k]) : prev[k]);
  const cp = {
    date: pick('date', (v) => dateOrNull(v, 'Datum')),
    hours: pick('hours', cleanHours) ?? null,
    ratings: pick('ratings', cleanRatings) ?? {},
    note: pick('note', (v) => text(v, 2000)) ?? '',
  };
  if (!cp.date) throw httpError(400, 'Bitte ein Datum angeben');
  if (!Object.keys(cp.ratings).length && !cp.note) throw httpError(400, 'Bitte mindestens ein Kriterium bewerten oder eine Notiz schreiben');
  return cp;
}

export function cleanSettings(b, prev) {
  const out = { ...prev };
  if (has(b, 'weights')) out.weights = cleanWeights(b.weights);
  if (has(b, 'rawgKey')) {
    const k = str(b.rawgKey, 100);
    if (k && !/^[A-Za-z0-9]+$/.test(k)) throw httpError(400, 'Der RAWG-Schlüssel besteht nur aus Buchstaben und Ziffern');
    out.rawgKey = k;
  }
  return out;
}

const STATUS_WORDS = {
  playing: 'playing', 'am spielen': 'playing', spiele: 'playing', aktuell: 'playing',
  done: 'done', durchgespielt: 'done', fertig: 'done', beendet: 'done',
  dropped: 'dropped', abgebrochen: 'dropped',
  paused: 'paused', pausiert: 'paused', pause: 'paused',
};

/** Ein Eintrag der Import-Liste → { game, ratings, hours, date } */
export function cleanImportItem(x, today) {
  if (!x || typeof x !== 'object') throw httpError(400, 'Eintrag ist kein Objekt');
  const status = STATUS_WORDS[String(x.status || 'done').toLowerCase().trim()];
  if (!status) throw httpError(400, `Status «${x.status}» unbekannt (durchgespielt, am spielen, abgebrochen, pausiert)`);
  const finishedAt = dateOrNull(x.finished ?? x.finishedAt ?? null, 'Ende');
  const year = cleanYear(x.year ?? x.playedYear ?? (finishedAt ? finishedAt.slice(0, 4) : null));
  const game = cleanGame({
    title: x.title,
    status,
    platform: x.platform ?? '',
    playedYear: year,
    finishedAt,
    startedAt: x.started ?? x.startedAt ?? null,
    finalScore: x.score ?? x.finalScore ?? null,
    note: x.note ?? '',
  });
  const ratings = cleanRatings(x.ratings);
  const date = finishedAt || (status === 'playing' ? today : year ? (`${year}-12-31` <= today ? `${year}-12-31` : today) : today);
  const rawgId = Number.isInteger(Number(x.rawgId)) && Number(x.rawgId) > 0 ? Number(x.rawgId) : null;
  return { game, ratings, hours: cleanHours(x.hours ?? null), date, rawgId };
}
