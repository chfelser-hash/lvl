// Alle API-Aufrufe mit Erfolgs- und Fehlerfällen – gegen einen Test-«RAWG», nur erfundene Spiele.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, apiClient, startFakeRawg } from './helpers.js';

let srv, api, rawg;

before(async () => {
  rawg = await startFakeRawg();
  srv = await startServer();
  api = apiClient(srv.base);
});
after(async () => {
  await srv?.stop();
  await rawg?.stop();
});

const data = async () => (await api('GET', '/api/data')).data;
const coverExists = (name) => fs.existsSync(path.join(srv.dataDir, 'covers', name));

test('Status, Daten, Oberfläche und Schutz-Header', async () => {
  const st = await api('GET', '/api/status');
  assert.equal(st.status, 200);
  assert.equal(st.data.games, 0);
  const d = await data();
  assert.deepEqual(d.games, []);
  assert.equal(d.settings.hasKey, false);
  assert.equal(d.settings.weights.sog, 2);
  assert.equal('rawgKey' in d.settings, false);
  assert.equal((await api('GET', `/api/data?rev=${d.rev}`)).data.same, true);
  const page = await fetch(srv.base + '/');
  assert.match(await page.text(), /<title>Lvl<\/title>/);
  assert.match(page.headers.get('content-security-policy'), /media\.rawg\.io/);
  assert.match(await (await fetch(srv.base + '/sw.js')).text(), /lvl-shell-\d+\.\d+\.\d+/);
  assert.equal((await fetch(srv.base + '/gibts-nicht.js')).status, 404);
  assert.equal((await fetch(srv.base + '/%E0%A4%A')).status, 400);
  assert.equal((await fetch(srv.base + '/covers/fehlt.jpg')).status, 404);
  assert.equal((await api('POST', '/api/games', { title: 'X' }, { 'X-Lvl': '0' })).status, 403);
  assert.equal((await api('GET', '/api/unbekannt')).status, 404);
  assert.equal((await api('POST', '/api/games', '{kaputt')).status, 400);
});

test('Ohne Schlüssel: Suche erklärt, was fehlt; Spiel ohne Datenbank geht', async () => {
  const s = await api('GET', '/api/rawg/search?q=stern');
  assert.equal(s.status, 400);
  assert.match(s.data.error, /RAWG-Schlüssel/);
  const r = await api('POST', '/api/games', { title: 'Handarbeit', status: 'playing', platform: 'PC' });
  assert.equal(r.status, 200);
  assert.equal(r.data.item.cover, null);
  assert.ok(r.data.item.startedAt);
  assert.equal((await api('POST', '/api/games', { title: '' })).status, 400);
});

test('Schlüssel prüfen und speichern', async () => {
  assert.equal((await api('POST', '/api/rawg/test', { key: 'falsch' })).status, 400);
  assert.equal((await api('PUT', '/api/settings', { rawgKey: 'mit leerzeichen' })).status, 400);
  const ok = await api('POST', '/api/rawg/test', { key: 'testkey' });
  assert.equal(ok.status, 200);
  assert.equal((await api('PUT', '/api/settings', { rawgKey: 'testkey' })).status, 200);
  assert.equal((await data()).settings.hasKey, true);
  assert.equal(srv.readData().settings.rawgKey, 'testkey');
});

test('Suche in der Datenbank', async () => {
  const r = await api('GET', '/api/rawg/search?q=stern');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.results.map((x) => x.title), ['Sternenfall', 'Sternenfall II']);
  assert.deepEqual(r.data.results[0].platforms, ['PC', 'PlayStation 5']);
  assert.ok(r.data.results[0].image.endsWith('/media/games/sternenfall.png'));
  assert.deepEqual((await api('GET', '/api/rawg/search?q=s')).data.results, []);
  // Abkürzung und Zahl: «GTA 6» findet «Grand Theft Auto VI»
  assert.equal((await api('GET', '/api/rawg/search?q=GTA 6')).data.results[0]?.title, 'Grand Theft Auto VI');
  assert.equal((await api('GET', '/api/rawg/search?q=fehler')).status, 502);
});

let gameId, cpId;

test('Spiel aus der Datenbank: Cover wird lokal gespeichert', async () => {
  const res = (await api('GET', '/api/rawg/search?q=sternenfall ii')).data.results[0];
  const r = await api('POST', '/api/games', { rawg: res, status: 'playing', platform: 'PS5' });
  assert.equal(r.status, 200);
  const g = r.data.item;
  gameId = g.id;
  assert.equal(g.title, 'Sternenfall II');
  assert.equal(g.rawgId, 102);
  assert.deepEqual(g.genres, ['Action', 'RPG']);
  assert.match(g.cover, /\.png$/);
  assert.ok(coverExists(g.cover));
  const img = await fetch(`${srv.base}/covers/${g.cover}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.match(img.headers.get('cache-control'), /immutable/);
});

test('Checkpoints: erfassen, ändern, löschen', async () => {
  const a = await api('POST', `/api/games/${gameId}/checkpoints`, { date: '2026-12-01', hours: '5', ratings: { sog: 9, gameplay: 8.5, pacing: 8, story: 7, welt: 8, atmo: 9 }, note: 'Starker Anfang' });
  assert.equal(a.status, 200);
  cpId = a.data.item.id;
  const b = await api('POST', `/api/games/${gameId}/checkpoints`, { date: '2026-12-10', hours: 25, ratings: { pacing: 5 }, note: 'Viele Laufwege' });
  assert.equal(b.status, 200);
  assert.equal((await api('POST', `/api/games/${gameId}/checkpoints`, { date: '2026-12-11' })).status, 400);
  assert.equal((await api('POST', `/api/games/${gameId}/checkpoints`, { ratings: { sog: 5 } })).status, 400);
  assert.equal((await api('POST', '/api/games/nichtda/checkpoints', { date: '2026-12-11', note: 'x' })).status, 404);
  assert.equal((await api('PUT', `/api/games/${gameId}/checkpoints/${cpId}`, { note: 'Sehr starker Anfang' })).status, 200);
  assert.equal((await api('PUT', `/api/games/${gameId}/checkpoints/nichtda`, { note: 'x' })).status, 404);
  const g = (await data()).games.find((x) => x.id === gameId);
  assert.equal(g.checkpoints.length, 2);
  assert.equal(g.checkpoints[0].note, 'Sehr starker Anfang');
  assert.equal(g.checkpoints[0].ratings.gameplay, 8.5);
  const c = await api('POST', `/api/games/${gameId}/checkpoints`, { date: '2026-12-12', note: 'nur Notiz' });
  assert.equal((await api('DELETE', `/api/games/${gameId}/checkpoints/${c.data.item.id}`)).status, 200);
  assert.equal((await api('DELETE', `/api/games/${gameId}/checkpoints/${c.data.item.id}`)).status, 404);
});

test('Spiel ändern und abschliessen', async () => {
  assert.equal((await api('PUT', `/api/games/${gameId}`, { status: 'done' })).status, 200);
  let g = (await data()).games.find((x) => x.id === gameId);
  assert.equal(g.status, 'done');
  assert.ok(g.finishedAt, 'Fertig-Datum wird gesetzt');
  assert.equal(g.playedYear, Number(g.finishedAt.slice(0, 4)));
  assert.equal((await api('PUT', `/api/games/${gameId}`, { finalScore: 82, playedYear: 2026, note: 'Kampf genial' })).status, 200);
  g = (await data()).games.find((x) => x.id === gameId);
  assert.equal(g.finalScore, 82);
  assert.equal(g.title, 'Sternenfall II');
  assert.equal((await api('PUT', `/api/games/${gameId}`, { finalScore: 120 })).status, 400);
  assert.equal((await api('PUT', `/api/games/${gameId}`, { status: 'nix' })).status, 400);
  assert.equal((await api('PUT', '/api/games/nichtda', { title: 'x' })).status, 404);
});

test('Anderes Spiel zuordnen: altes Cover wird ersetzt, Zuordnung entfernen', async () => {
  const old = (await data()).games.find((x) => x.id === gameId).cover;
  const r = await api('PUT', `/api/games/${gameId}/rawg`, { rawgId: 101, takeTitle: true });
  assert.equal(r.status, 200);
  const g = (await data()).games.find((x) => x.id === gameId);
  assert.equal(g.rawgId, 101);
  assert.equal(g.title, 'Sternenfall');
  assert.ok(coverExists(g.cover));
  assert.ok(!coverExists(old), 'altes Cover gelöscht');
  assert.equal((await api('PUT', `/api/games/${gameId}/rawg`, {})).status, 400);
  assert.equal((await api('PUT', `/api/games/${gameId}/rawg`, { rawgId: 999 })).status, 404);
  // Spiel ohne Bild: kein Cover, aber Daten
  const h = (await data()).games.find((x) => x.title === 'Handarbeit');
  assert.equal((await api('PUT', `/api/games/${h.id}/rawg`, { rawgId: 104 })).status, 200);
  assert.equal((await data()).games.find((x) => x.id === h.id).cover, null);
  const del = await api('DELETE', `/api/games/${h.id}/rawg`);
  assert.equal(del.status, 200);
  assert.equal((await data()).games.find((x) => x.id === h.id).rawgId, null);
});

test('Import: prüft alles vorher, holt Cover, überspringt Doppelte', async () => {
  assert.equal((await api('POST', '/api/import', { games: [] })).status, 400);
  const bad = await api('POST', '/api/import', { games: [{ title: 'Gut' }, { title: 'Schlecht', status: 'vielleicht' }] });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /Eintrag 2/);
  assert.ok(!(await data()).games.some((g) => g.title === 'Gut'), 'nichts importiert');
  const r = await api('POST', '/api/import', [
    { title: 'Moorlicht', status: 'durchgespielt', year: 2025, hours: 30, ratings: { sog: 7, gameplay: 6, atmo: 9 } },
    { title: 'Unbekanntes Spiel', status: 'abgebrochen', year: 2026, ratings: { sog: 3 }, score: 40 },
    { title: 'Sternenfall', status: 'durchgespielt' },
    { title: 'Per Nummer', rawgId: 103, ratings: { sog: 5 } },
    { title: 'Moorlicht' },
  ]);
  assert.equal(r.status, 200);
  assert.equal(r.data.added, 3);
  assert.equal(r.data.matched, 2);
  assert.deepEqual(r.data.unmatched, ['Unbekanntes Spiel']);
  assert.deepEqual(r.data.skipped, ['Sternenfall', 'Moorlicht']);
  const games = (await data()).games;
  const m = games.find((g) => g.title === 'Moorlicht');
  assert.equal(m.rawgId, 103);
  assert.ok(m.cover);
  assert.equal(m.imported, true);
  assert.equal(m.checkpoints[0].date, '2025-12-31');
  assert.equal(m.checkpoints[0].hours, 30);
  assert.equal(games.find((g) => g.title === 'Unbekanntes Spiel').finalScore, 40);
  assert.equal((await api('POST', '/api/import', { games: Array.from({ length: 501 }, (_, i) => ({ title: 'S' + i })) })).status, 400);
});

test('Gewichtung ändern', async () => {
  assert.equal((await api('PUT', '/api/settings', { weights: { sog: 3, gameplay: 2, pacing: 2, story: 0, welt: 1, atmo: 1 } })).status, 200);
  assert.equal((await data()).settings.weights.story, 0);
});

test('Sicherung: herunterladen ohne Schlüssel, einspielen lädt Cover nach', async () => {
  const dl = await fetch(srv.base + '/api/backup');
  assert.match(dl.headers.get('content-disposition'), /lvl-sicherung-/);
  const backup = await dl.json();
  assert.equal(backup.app, 'lvl');
  assert.equal(JSON.stringify(backup).includes('testkey'), false);
  // Cover löschen, dann Sicherung einspielen → Cover kommen wieder
  const m = backup.games.find((g) => g.title === 'Moorlicht');
  fs.rmSync(path.join(srv.dataDir, 'covers', m.cover));
  assert.equal((await api('POST', '/api/restore', { app: 'x' })).status, 400);
  assert.equal((await api('POST', '/api/restore', backup)).status, 200);
  assert.equal(srv.readData().settings.rawgKey, 'testkey', 'Schlüssel bleibt');
  for (let i = 0; i < 50 && !(await data()).games.find((g) => g.title === 'Moorlicht' && g.cover && coverExists(g.cover)); i++) await new Promise((r) => setTimeout(r, 50));
  const back = (await data()).games.find((g) => g.title === 'Moorlicht');
  assert.ok(coverExists(back.cover));
  // Fehlende Cover von Hand nachladen
  fs.rmSync(path.join(srv.dataDir, 'covers', back.cover));
  const ref = await api('POST', '/api/covers/refresh', {});
  assert.equal(ref.data.loaded, 1);
  assert.equal((await api('POST', '/api/covers/refresh', {})).data.loaded, 0);
});

test('Sicherungen auf dem Server', async () => {
  const made = await api('POST', '/api/backups');
  assert.equal(made.status, 200);
  assert.ok(made.data.backups.length >= 1);
  const list = (await api('GET', '/api/backups')).data.backups;
  const name = list.find((b) => b.name.startsWith('manuell-')).name;
  const one = await api('GET', `/api/backups/${name}`);
  assert.equal(one.status, 200);
  assert.equal((await api('GET', '/api/backups/fehlt.json')).status, 404);
  assert.equal((await api('POST', `/api/backups/${name}/restore`)).status, 200);
  assert.equal((await api('POST', '/api/backups/fehlt.json/restore')).status, 404);
});

test('Spiel löschen entfernt auch das Cover', async () => {
  const g = (await data()).games.find((x) => x.title === 'Moorlicht');
  assert.equal((await api('DELETE', `/api/games/${g.id}`)).status, 200);
  assert.ok(!coverExists(g.cover));
  assert.equal((await api('DELETE', `/api/games/${g.id}`)).status, 404);
});

test('Ohne Git-Klon: Aktualisieren erklärt warum nicht', async () => {
  const r = await api('GET', '/api/update');
  assert.equal(r.status, 200);
  assert.equal(typeof r.data.enabled, 'boolean');
});

test('Falscher Schlüssel beim Suchen und RAWG nicht erreichbar', async () => {
  await api('PUT', '/api/settings', { rawgKey: 'abgelaufen' });
  assert.match((await api('GET', '/api/rawg/search?q=stern')).data.error, /lehnt den Schlüssel ab/);
  await rawg.stop();
  await api('PUT', '/api/settings', { rawgKey: 'testkey' });
  assert.equal((await api('GET', '/api/rawg/search?q=stern')).status, 502);
});
