// Die wichtigsten Wege im Browser (Handy-Grösse): Schlüssel, Spiel suchen, Checkpoints, nachtragen, abschliessen, Rangliste, Import.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer, apiClient, startFakeRawg } from './helpers.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let srv, rawg, browser, page, api;
const errors = [];

before(async () => {
  rawg = await startFakeRawg();
  srv = await startServer();
  api = apiClient(srv.base);
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-CH' });
  page.on('pageerror', (e) => errors.push(String(e)));
});
after(async () => {
  await browser?.close();
  await srv?.stop();
  await rawg?.stop();
});

const data = async () => (await api('GET', '/api/data')).data;
const until = async (fn, what) => {
  for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 50)); }
  assert.fail('Zeitüberschreitung: ' + what);
};

test('Erster Start und RAWG-Schlüssel', { timeout: 60000 }, async () => {
  await page.goto(srv.base + '/');
  await page.waitForSelector('text=Willkommen bei Lvl');
  await page.click('.tab:has-text("Einstellungen")');
  await page.fill('input[name=rawgKey]', 'testkey');
  await page.click('button:has-text("Prüfen und speichern")');
  await page.waitForSelector('text=Schlüssel gespeichert');
  assert.equal((await data()).settings.hasKey, true);
});

test('Spiel suchen und starten', { timeout: 60000 }, async () => {
  await page.click('.add-btn');
  await page.fill('dialog input[type=search]', 'sternenfall');
  await page.click('dialog .result:has-text("Sternenfall II")');
  await page.waitForSelector('dialog .picked');
  await page.fill('dialog input[name=platform]', 'PS5');
  await page.click('dialog button:has-text("Hinzufügen")');
  await page.waitForSelector('.hero h1:has-text("Sternenfall II")');
  const g = (await data()).games[0];
  assert.equal(g.status, 'playing');
  assert.equal(g.platform, 'PS5');
  assert.ok(g.cover);
  assert.ok(await page.locator('.hero img.cover').count());
});

test('Checkpoints erfassen – vorausgefüllt, Verlauf erscheint', { timeout: 60000 }, async () => {
  await page.click('button:has-text("+ Checkpoint")');
  for (const [k, v] of Object.entries({ sog: '9', gameplay: '8.5', pacing: '8', story: '7', welt: '8', atmo: '9' })) await page.locator(`dialog input[name=${k}]`).fill(v);
  await page.fill('dialog input[name=hours]', '6');
  await page.fill('dialog textarea[name=note]', 'Starker Anfang');
  assert.match(await page.textContent('dialog .rating-preview'), /83/);
  await page.click('dialog button:has-text("Speichern")');
  await until(async () => (await data()).games[0].checkpoints.length === 1, 'erster Checkpoint');

  await page.click('button:has-text("+ Checkpoint")');
  assert.equal(await page.locator('dialog input[name=sog]').inputValue(), '9', 'vom letzten Stand vorausgefüllt');
  await page.locator('dialog input[name=pacing]').fill('5');
  await page.fill('dialog input[name=hours]', '24');
  await page.click('dialog button:has-text("Speichern")');
  await until(async () => (await data()).games[0].checkpoints.length === 2, 'zweiter Checkpoint');
  const cp2 = (await data()).games[0].checkpoints[1];
  assert.deepEqual(cp2.ratings, { pacing: 5 }, 'nur die Veränderung');
  await page.waitForSelector('svg.chart');
  await page.waitForSelector('text=Grösste Veränderung');
});

test('Altes Spiel nachtragen – relativ zu den anderen', { timeout: 60000 }, async () => {
  await page.click('.add-btn');
  await page.fill('dialog input[type=search]', 'moor');
  await page.click('dialog .result:has-text("Moorlicht")');
  await page.click('dialog .chip:has-text("Schon gespielt")');
  await page.fill('dialog input[name=year]', '2025');
  // Antippen des anderen Covers übernimmt dessen Wert
  await page.locator('dialog .crit').filter({ hasText: 'Atmosphäre' }).locator('.pin').first().click();
  assert.equal(await page.locator('dialog input[name=atmo]').inputValue(), '9');
  assert.match(await page.locator('dialog .crit').filter({ hasText: 'Atmosphäre' }).locator('.between').textContent(), /Gleich wie Sternenfall II/);
  await page.locator('dialog input[name=sog]').fill('6');
  await page.click('dialog button:has-text("Hinzufügen")');
  await page.waitForSelector('.hero h1:has-text("Moorlicht")');
  const m = (await data()).games.find((g) => g.title === 'Moorlicht');
  assert.equal(m.status, 'done');
  assert.equal(m.playedYear, 2025);
  assert.deepEqual(m.checkpoints[0].ratings, { sog: 6, atmo: 9 });
});

test('Abschliessen mit Endscore von Hand', { timeout: 60000 }, async () => {
  await page.goto(srv.base + '/#spiele');
  await page.click('.now-card a');
  await page.click('button:has-text("Abschliessen")');
  await page.fill('dialog input[name=final]', '80');
  await page.waitForSelector('dialog >> text=Platz 1 von 2');
  await page.click('dialog button:has-text("Abschliessen")');
  await until(async () => (await data()).games[0].status === 'done', 'abgeschlossen');
  assert.equal((await data()).games[0].finalScore, 80);
  await page.waitForSelector('.hero .score:has-text("80")');
});

test('History und Rangliste', { timeout: 60000 }, async () => {
  await page.click('.tab:has-text("Spiele")');
  await page.waitForSelector('.year-title:has-text("2025")');
  assert.equal(await page.locator('.tile').count(), 2);
  await page.click('.tab:has-text("Rangliste")');
  await page.waitForSelector('.rank-row');
  assert.deepEqual(await page.locator('.rank-main strong').allTextContents(), ['Sternenfall II', 'Moorlicht']);
});

test('Import einer Liste', { timeout: 60000 }, async () => {
  await page.click('.tab:has-text("Einstellungen")');
  await page.fill('textarea[name=import]', JSON.stringify({ games: [{ title: 'Sternenfall', status: 'abgebrochen', year: 2026, ratings: { sog: 4 } }] }));
  await page.click('button:has-text("Importieren")');
  await page.click('dialog button:has-text("Importieren")');
  await page.waitForSelector('text=1 Spiel importiert, 1 mit Cover');
  assert.equal((await data()).games.length, 3);
});

test('Keine Fehler im Browser, nirgends «null» oder «undefined»', { timeout: 60000 }, async () => {
  const g = (await data()).games[0];
  for (const hash of ['#spiele', '#rangliste', '#einstellungen', `#spiel/${g.id}`]) {
    await page.goto(srv.base + '/' + hash);
    await page.waitForSelector('main h1, main h2');
    assert.doesNotMatch(await page.textContent('main'), /\bnull\b|\bundefined\b/, hash);
  }
  assert.deepEqual(errors, []);
});
