// Schnelle Tests: Bewertungskern, Eingabeprüfung und RAWG-Helfer – nur erfundene Beispiele.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CRITERIA, KEYS, DEFAULT_WEIGHTS, cleanRating, cleanWeights, score, sortedCheckpoints, currentRatings, computedScore, finalScore,
  history, biggestShift, ranking, placement, neighbours, playedYear, tier, fmtRating, fmtHours, isIsoDate, rawgResize, initials, hue,
} from '../public/js/lvl.js';
import { cleanRatings, cleanHours, cleanScore, cleanYear, cleanGame, cleanRawg, cleanCheckpoint, cleanSettings, cleanImportItem, httpError } from '../server/clean.js';
import { toResult, bestMatch, variants } from '../server/rawg.js';

const game = (id, title, cps, extra = {}) => ({ id, title, status: 'done', checkpoints: cps.map((c, i) => ({ id: id + i, ...c })), ...extra });

test('Sechs Kriterien, Sog/Gameplay/Pacing doppelt', () => {
  assert.deepEqual(KEYS, ['sog', 'gameplay', 'pacing', 'story', 'welt', 'atmo']);
  assert.equal(CRITERIA.length, 6);
  assert.deepEqual(DEFAULT_WEIGHTS, { sog: 2, gameplay: 2, pacing: 2, story: 1, welt: 1, atmo: 1 });
});

test('Bewertung auf 1–10 in halben Schritten', () => {
  assert.equal(cleanRating(7.3), 7.5);
  assert.equal(cleanRating('8,2'), 8);
  assert.equal(cleanRating(0), 1);
  assert.equal(cleanRating(12), 10);
  assert.equal(cleanRating(''), null);
  assert.equal(cleanRating(null), null);
  assert.equal(cleanRating('x'), null);
});

test('Gewichtung säubern', () => {
  assert.deepEqual(cleanWeights({ sog: 3, gameplay: -1, pacing: 9, story: 'x' }), { sog: 3, gameplay: 0, pacing: 5, story: 1, welt: 1, atmo: 1 });
  assert.deepEqual(cleanWeights({ sog: 0, gameplay: 0, pacing: 0, story: 0, welt: 0, atmo: 0 }), DEFAULT_WEIGHTS);
  assert.deepEqual(cleanWeights(), DEFAULT_WEIGHTS);
});

test('Score: gewichteter Durchschnitt × 10 – Beispiel aus dem Gespräch', () => {
  // Kampf genial, viele Laufwege, etwas verloren, trotzdem Sog
  const r = { gameplay: 10, pacing: 5, welt: 6, sog: 8, story: 5, atmo: 9 };
  assert.equal(score(r), 73);
  assert.equal(score(r, { sog: 1, gameplay: 1, pacing: 1, story: 1, welt: 1, atmo: 1 }), 72);
  assert.equal(score({ sog: 9 }), 90);
  assert.equal(score({}), null);
  assert.equal(score({ sog: 9 }, { ...DEFAULT_WEIGHTS, sog: 0 }), null);
});

test('Verlauf, aktueller Stand und grösste Veränderung', () => {
  const g = game('g', 'Testspiel', [
    { date: '2026-03-10', hours: 20, ratings: { pacing: 5 }, note: 'zäh' },
    { date: '2026-03-01', hours: 5, ratings: { sog: 9, gameplay: 9, pacing: 8, story: 7 } },
    { date: '2026-03-10', hours: 12, ratings: { sog: 8 } },
  ]);
  assert.deepEqual(sortedCheckpoints(g).map((c) => c.hours), [5, 12, 20]);
  assert.deepEqual(currentRatings(g), { sog: 8, gameplay: 9, pacing: 5, story: 7 });
  const h = history(g);
  assert.equal(h.length, 3);
  assert.equal(h[0].score, score({ sog: 9, gameplay: 9, pacing: 8, story: 7 }));
  assert.equal(h[2].note, 'zäh');
  assert.deepEqual(biggestShift(g), { key: 'pacing', delta: -3 });
  assert.equal(biggestShift(game('x', 'X', [{ date: '2026-01-01', ratings: { sog: 5 } }])), null);
  assert.equal(biggestShift(game('x', 'X', [{ date: '2026-01-01', ratings: { sog: 5 } }, { date: '2026-01-02', ratings: { sog: 5 } }])), null);
  assert.deepEqual(sortedCheckpoints({}), []);
});

test('Endscore von Hand schlägt den berechneten', () => {
  const g = game('g', 'A', [{ date: '2026-01-01', ratings: { sog: 9 } }]);
  assert.equal(computedScore(g), 90);
  assert.equal(finalScore(g), 90);
  assert.equal(finalScore({ ...g, finalScore: 80 }), 80);
  assert.equal(finalScore(game('h', 'B', [])), null);
});

test('Rangliste, Platzierung und Nachbarn', () => {
  const a = game('a', 'Alpha', [{ date: '2026-01-01', ratings: { sog: 9, gameplay: 9 } }], { playedYear: 2025 });
  const b = game('b', 'Beta', [{ date: '2026-01-01', ratings: { sog: 7, gameplay: 6 } }], { playedYear: 2026 });
  const c = game('c', 'Gamma', [{ date: '2026-01-01', ratings: { sog: 7, gameplay: 6 } }], { playedYear: 2025 });
  const d = game('d', 'Delta', []);
  const r = ranking([b, a, c, d]);
  assert.deepEqual(r.map((x) => x.game.id), ['a', 'b', 'c']);
  const p = placement([a, b, c], DEFAULT_WEIGHTS, 80);
  assert.equal(p.place, 2);
  assert.equal(p.total, 4);
  assert.equal(p.above.game.id, 'a');
  assert.equal(p.below.game.id, 'b');
  assert.equal(placement([a], DEFAULT_WEIGHTS, 95, 'a').total, 1);
  assert.deepEqual(neighbours([a, b, c, d], 'gameplay', 'c').map((x) => [x.game.id, x.value]), [['b', 6], ['a', 9]]);
});

test('Jahr, Stufen und Formate', () => {
  assert.equal(playedYear({ playedYear: 2024 }), 2024);
  assert.equal(playedYear({ finishedAt: '2026-05-01' }), 2026);
  assert.equal(playedYear(game('x', 'X', [{ date: '2025-02-02', ratings: {} }])), 2025);
  assert.equal(playedYear({ startedAt: '2023-01-01' }), 2023);
  assert.equal(playedYear({}), null);
  assert.deepEqual([95, 85, 75, 65, 40, null].map(tier), ['s', 'a', 'b', 'c', 'd', 'none']);
  assert.equal(fmtRating(7.5), '7.5');
  assert.equal(fmtRating(8), '8');
  assert.equal(fmtRating(undefined), '–');
  assert.equal(fmtHours(12), '12 h');
  assert.equal(fmtHours(12.5), '12.5 h');
  assert.equal(fmtHours(null), '');
  assert.ok(isIsoDate('2026-02-28'));
  assert.ok(!isIsoDate('2026-13-01'));
  assert.ok(!isIsoDate(5));
});

test('Cover-Helfer', () => {
  assert.equal(rawgResize('https://media.rawg.io/media/games/abc/x.jpg'), 'https://media.rawg.io/media/resize/640/-/games/abc/x.jpg');
  assert.equal(rawgResize('https://media.rawg.io/media/resize/420/-/games/x.jpg'), 'https://media.rawg.io/media/resize/420/-/games/x.jpg');
  assert.equal(rawgResize('https://example.org/x.jpg'), null);
  assert.equal(rawgResize(null), null);
  assert.equal(initials('The Last of Us'), 'TL');
  assert.equal(initials('Elden Ring'), 'ER');
  assert.equal(initials(''), '?');
  assert.equal(hue('Abc'), hue('Abc'));
  assert.ok(hue('Abc') >= 0 && hue('Abc') < 360);
});

test('Eingaben prüfen', () => {
  assert.deepEqual(cleanRatings({ sog: 7.3, foo: 3, atmo: '' }), { sog: 7.5 });
  assert.deepEqual(cleanRatings(null), {});
  assert.equal(cleanHours('12,5 h'), 12.5);
  assert.equal(cleanHours(''), null);
  assert.throws(() => cleanHours('viel'), /Spielzeit/);
  assert.equal(cleanScore('84.4'), 84);
  assert.equal(cleanScore(null), null);
  assert.throws(() => cleanScore(101), /Score/);
  assert.equal(cleanYear('2026'), 2026);
  assert.equal(cleanYear(''), null);
  assert.throws(() => cleanYear(1800), /Jahr/);
  assert.equal(httpError(418, 'x').status, 418);
});

test('Spiel und Checkpoint säubern', () => {
  const g = cleanGame({ title: '  Testspiel  ', status: 'playing', startedAt: '2026-01-02' });
  assert.equal(g.title, 'Testspiel');
  assert.equal(g.finalScore, null);
  assert.throws(() => cleanGame({ title: ' ' }), /Titel/);
  assert.throws(() => cleanGame({ title: 'X', status: 'irgendwas' }), /Status/);
  assert.throws(() => cleanGame({ title: 'X', finishedAt: '2026-99-01' }), /Datum/);
  // Änderung: nur übergebene Felder ändern
  const next = cleanGame({ finalScore: 80 }, { ...g, note: 'alt' });
  assert.equal(next.title, 'Testspiel');
  assert.equal(next.note, 'alt');
  assert.equal(next.finalScore, 80);

  const cp = cleanCheckpoint({ date: '2026-02-01', hours: '4', ratings: { sog: 8 }, note: ' gut ' });
  assert.deepEqual(cp, { date: '2026-02-01', hours: 4, ratings: { sog: 8 }, note: 'gut' });
  assert.throws(() => cleanCheckpoint({ ratings: { sog: 8 } }), /Datum/);
  assert.throws(() => cleanCheckpoint({ date: '2026-02-01' }), /mindestens/);
  assert.deepEqual(cleanCheckpoint({ note: 'neu' }, cp).ratings, { sog: 8 });
});

test('RAWG-Daten säubern', () => {
  const r = cleanRawg({ rawgId: 5, slug: 'test-game', title: 'Test Game', released: '2020-01-01', image: 'https://media.rawg.io/x.jpg', platforms: ['PC', '', 'PS5'], genres: ['Action'] });
  assert.equal(r.rawgId, 5);
  assert.deepEqual(r.platforms, ['PC', 'PS5']);
  assert.equal(r.rawgImage, 'https://media.rawg.io/x.jpg');
  assert.equal(cleanRawg({ id: 7, name: 'N', rawgImage: 'javascript:alert(1)' }).rawgImage, null);
  assert.equal(cleanRawg({ id: 7, name: 'N', released: 'bald' }).released, null);
  assert.equal(cleanRawg({ rawgId: 'x' }), null);
  assert.equal(cleanRawg(null), null);
});

test('Einstellungen säubern', () => {
  const prev = { weights: DEFAULT_WEIGHTS, rawgKey: '' };
  assert.equal(cleanSettings({ rawgKey: ' abc123 ' }, prev).rawgKey, 'abc123');
  assert.throws(() => cleanSettings({ rawgKey: 'a b' }, prev), /Schlüssel/);
  assert.equal(cleanSettings({ weights: { sog: 3 } }, prev).weights.sog, 3);
  assert.deepEqual(cleanSettings({}, prev), prev);
});

test('Import-Eintrag', () => {
  const t = '2026-12-20';
  const a = cleanImportItem({ title: 'Altes Spiel', status: 'Durchgespielt', year: 2025, hours: '30', ratings: { sog: 7 }, score: 75, rawgId: 12 }, t);
  assert.equal(a.game.status, 'done');
  assert.equal(a.game.playedYear, 2025);
  assert.equal(a.game.finalScore, 75);
  assert.equal(a.date, '2025-12-31');
  assert.equal(a.hours, 30);
  assert.equal(a.rawgId, 12);
  const b = cleanImportItem({ title: 'Läuft', status: 'am spielen' }, t);
  assert.equal(b.game.status, 'playing');
  assert.equal(b.date, t);
  const c = cleanImportItem({ title: 'Fertig', finished: '2026-03-04' }, t);
  assert.equal(c.game.playedYear, 2026);
  assert.equal(c.date, '2026-03-04');
  assert.equal(c.rawgId, null);
  assert.equal(cleanImportItem({ title: 'Dieses Jahr', year: 2026 }, t).date, t);
  assert.equal(cleanImportItem({ title: 'Ohne Jahr' }, t).date, t);
  assert.throws(() => cleanImportItem({ title: 'X', status: 'vielleicht' }, t), /Status/);
  assert.throws(() => cleanImportItem(null, t), /Objekt/);
});

test('RAWG-Antwort umwandeln und besten Treffer wählen', () => {
  const r = toResult({ id: 3, slug: 's', name: 'Some Game', released: '2019-01-01', background_image: 'https://media.rawg.io/media/games/a/b.jpg', platforms: [{ platform: { name: 'PC' } }, {}], genres: [{ name: 'RPG' }] });
  assert.equal(r.image, 'https://media.rawg.io/media/resize/640/-/games/a/b.jpg');
  assert.deepEqual(r.platforms, ['PC']);
  assert.equal(toResult({ id: 4, background_image: 'https://example.org/x.jpg' }).image, null);
  const list = [{ title: 'Some Game: Deluxe' }, { title: 'Some Game' }, { title: 'Other' }];
  assert.equal(bestMatch(list, 'some game').title, 'Some Game');
  assert.equal(bestMatch([{ title: 'Some Game: Deluxe' }, { title: 'Other' }], 'Some Game').title, 'Some Game: Deluxe');
  assert.equal(bestMatch([{ title: 'A' }, { title: 'B' }], 'Zzz').title, 'A');
  assert.equal(bestMatch([], 'x'), null);
});

test('Suche: Abkürzungen und Zahlen', () => {
  assert.deepEqual(variants('GTA 6'), ['Grand Theft Auto 6', 'Grand Theft Auto VI']);
  assert.deepEqual(variants('gta v'), ['Grand Theft Auto v', 'Grand Theft Auto 5']);
  assert.deepEqual(variants('Resident Evil 2'), ['Resident Evil II']);
  assert.deepEqual(variants('Final Fantasy VII'), ['Final Fantasy 7']);
  assert.deepEqual(variants('V Rising'), []);
  assert.deepEqual(variants('Elden Ring'), []);
});
