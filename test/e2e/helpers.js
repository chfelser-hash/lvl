// Hilfsfunktionen für die End-to-End-Tests: Server mit leerem Datenordner starten, API-Zugriff, Testdaten.
// Es werden ausschliesslich erfundene Beispieldaten verwendet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Startet Lvl auf einem freien Port mit leerem Datenordner – im selben Prozess, damit die
 * Testabdeckung auch den Server-Code erfasst. Pro Testdatei genau einmal aufrufen.
 */
export async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvl-e2e-'));
  const port = 18000 + Math.floor(Math.random() * 20000);
  Object.assign(process.env, { PORT: String(port), DATA_DIR: dataDir, HOST: '127.0.0.1' });
  const log = [];
  const orig = console.log;
  console.log = (...a) => log.push(a.join(' '));
  const mod = await import(path.join(ROOT, 'server/index.js'));
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + '/api/status')).ok) break;
    } catch { /* noch nicht bereit */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  return {
    base,
    dataDir,
    log: () => log.join('\n'),
    readData: () => JSON.parse(fs.readFileSync(path.join(dataDir, 'lvl.json'), 'utf8')),
    async stop() {
      mod.server.closeAllConnections?.();
      await new Promise((r) => mod.server.close(() => r()));
      console.log = orig;
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** Kleiner API-Client */
export function apiClient(base) {
  return async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'X-Lvl': '1', 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}

// Kleines PNG (1×1) als Cover-Bild
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Erfundene Spiele für den Test-«RAWG» */
export const FAKE_GAMES = [
  { id: 101, slug: 'sternenfall', name: 'Sternenfall', released: '2024-05-01', platforms: [{ platform: { name: 'PC' } }, { platform: { name: 'PlayStation 5' } }], genres: [{ name: 'Action' }] },
  { id: 102, slug: 'sternenfall-ii', name: 'Sternenfall II', released: '2026-02-01', platforms: [{ platform: { name: 'PlayStation 5' } }], genres: [{ name: 'Action' }, { name: 'RPG' }] },
  { id: 103, slug: 'moorlicht', name: 'Moorlicht', released: '2021-10-10', platforms: [{ platform: { name: 'Nintendo Switch' } }], genres: [{ name: 'Adventure' }] },
  { id: 105, slug: 'grand-theft-auto-vi', name: 'Grand Theft Auto VI', released: '2026-11-19', platforms: [{ platform: { name: 'PlayStation 5' } }], genres: [{ name: 'Action' }] },
  { id: 104, slug: 'ohne-bild', name: 'Ohne Bild', released: null, platforms: [], genres: [] },
];

/**
 * Startet einen Test-Server, der sich wie RAWG verhält (Suche, Details, Bilder).
 * Gültiger Schlüssel: «testkey». Setzt RAWG_BASE und RAWG_MEDIA – vor startServer() aufrufen.
 */
export async function startFakeRawg() {
  const http = await import('node:http');
  const calls = [];
  const port = 38000 + Math.floor(Math.random() * 20000);
  const base = `http://127.0.0.1:${port}`;
  const withImage = (g) => ({ ...g, background_image: g.id === 104 ? null : `${base}/media/games/${g.slug}.png` });
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, base);
    calls.push(url.pathname + url.search);
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname.startsWith('/media/')) {
      if (url.pathname.includes('kaputt')) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }
    if (url.searchParams.get('key') !== 'testkey') return json(401, { error: 'invalid key' });
    if (url.pathname === '/api/games') {
      const q = (url.searchParams.get('search') || '').toLowerCase();
      if (q.includes('fehler')) return json(500, {});
      return json(200, { results: FAKE_GAMES.filter((g) => g.name.toLowerCase().includes(q)).map(withImage) });
    }
    const m = url.pathname.match(/^\/api\/games\/(\d+)$/);
    if (m) {
      const g = FAKE_GAMES.find((x) => x.id === Number(m[1]));
      return g ? json(200, withImage(g)) : json(404, {});
    }
    json(404, {});
  });
  await new Promise((r) => srv.listen(port, '127.0.0.1', r));
  process.env.RAWG_BASE = `${base}/api`;
  process.env.RAWG_MEDIA = base;
  return { base, calls, stop: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); }) };
}
