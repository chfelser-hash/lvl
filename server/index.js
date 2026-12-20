// Lvl – Games bewerten. Server ohne externe Abhängigkeiten (nur Node.js >= 20), Aufbau wie Kässeli, Reisli, Bracket und Flux.
// Bewusst ohne Login: läuft im Heimnetz.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, newId, migrate } from './store.js';
import { httpError, cleanGame, cleanRawg, cleanCheckpoint, cleanSettings, cleanRatings, cleanHours, cleanImportItem } from './clean.js';
import { createUpdater, parseChangelog } from './update.js';
import * as rawg from './rawg.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const COVERS = path.join(DATA_DIR, 'covers');
const PORT = Number(process.env.PORT || 8087);
const HOST = process.env.HOST || '0.0.0.0';
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
let CHANGELOG = [];
try { CHANGELOG = parseChangelog(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')); } catch { /* ohne */ }
const VERSION_DATE = CHANGELOG.find((x) => x.version === VERSION)?.date || '';
const updater = createUpdater({ root: process.env.UPDATE_ROOT || ROOT, version: VERSION, enabled: process.env.UPDATE_ENABLED !== 'false' });
const RESTART_ON_UPDATE = process.env.RESTART_ON_UPDATE === 'true';

const store = new Store(DATA_DIR);
fs.mkdirSync(COVERS, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

// ---------- Hilfsfunktionen ----------
function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size <= limit) chunks.push(c);
    });
    req.on('end', () => {
      if (size > limit) return reject(httpError(413, 'Zu gross'));
      const buf = Buffer.concat(chunks);
      if (!buf.length) return resolve({});
      try {
        const v = JSON.parse(buf.toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch { reject(httpError(400, 'Ungültiges JSON')); }
    });
    req.on('error', reject);
  });
}

const attachment = (name) => `attachment; filename="${name.replace(/[^\w.\- ]/g, '_')}"`;
const rawgKey = () => process.env.RAWG_KEY || store.data.settings.rawgKey || '';
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function publicData() {
  const { rev, updatedAt, settings, games } = store.data;
  return {
    rev, updatedAt, games,
    settings: { weights: settings.weights, hasKey: !!rawgKey(), keyFromEnv: !!process.env.RAWG_KEY },
    version: VERSION, versionDate: VERSION_DATE, serverTime: Date.now(),
  };
}

const find = (arr, id, what) => arr.find((x) => x.id === id) || (() => { throw httpError(404, `${what} nicht gefunden`); })();
const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function removeCover(name) {
  if (!name || !/^[\w.-]+$/.test(name)) return;
  try { fs.unlinkSync(path.join(COVERS, name)); } catch { /* schon weg */ }
}

/** RAWG-Daten aufs Spiel übernehmen und das Cover holen (alte Datei wird ersetzt) */
async function attachRawg(id, info) {
  const cover = info.rawgImage ? await rawg.downloadCover(info.rawgImage, COVERS, id) : null;
  const old = store.data.games.find((g) => g.id === id)?.cover;
  store.mutate((d) => {
    const g = d.games.find((x) => x.id === id);
    if (!g) return;
    const { title, ...meta } = info;
    Object.assign(g, meta, { cover });
  });
  if (old && old !== cover) removeCover(old);
  return cover;
}

/** Fehlende Cover nachladen (z.B. nach dem Einspielen einer Sicherung) */
async function refreshCovers() {
  let n = 0;
  for (const g of [...store.data.games]) {
    if (!g.rawgImage) continue;
    if (g.cover && fs.existsSync(path.join(COVERS, g.cover))) continue;
    const cover = await rawg.downloadCover(g.rawgImage, COVERS, g.id);
    if (cover) {
      store.mutate((d) => { const x = d.games.find((y) => y.id === g.id); if (x) x.cover = cover; });
      n++;
    }
  }
  return n;
}

function newCheckpoint(b) {
  return { id: newId(), ...cleanCheckpoint(b), createdAt: new Date().toISOString() };
}

// ---------- API ----------
async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  // Schutz gegen Cross-Site-Requests: alle schreibenden Aufrufe brauchen diesen Header
  if (method !== 'GET' && req.headers['x-lvl'] !== '1') throw httpError(403, 'Fehlender Header');

  if (p === '/api/status' && method === 'GET') return send(res, 200, { version: VERSION, games: store.data.games.length });
  if (p === '/api/data' && method === 'GET') {
    const since = Number(url.searchParams.get('rev'));
    if (since && since === store.rev) return send(res, 200, { rev: store.rev, same: true, serverTime: Date.now() });
    return send(res, 200, publicData());
  }

  // ----- Einstellungen -----
  if (p === '/api/settings' && method === 'PUT') {
    const b = await readBody(req);
    store.mutate((d) => { d.settings = cleanSettings(b, d.settings); });
    return send(res, 200, { rev: store.rev });
  }

  // ----- Spieledatenbank -----
  if (p === '/api/rawg/search' && method === 'GET') {
    return send(res, 200, { results: await rawg.search(rawgKey(), url.searchParams.get('q')) });
  }
  if (p === '/api/rawg/test' && method === 'POST') {
    const b = await readBody(req);
    const results = await rawg.search(String(b.key || '').trim() || rawgKey(), 'zelda');
    return send(res, 200, { ok: true, count: results.length });
  }

  // ----- Spiele -----
  if (p === '/api/games' && method === 'POST') {
    const b = await readBody(req);
    const info = cleanRawg(b.rawg);
    const game = cleanGame({ ...b, title: b.title || info?.title });
    const ratings = cleanRatings(b.ratings);
    const hours = cleanHours(b.hours);
    const date = b.date || (game.status === 'playing' ? today() : game.finishedAt || today());
    const item = store.mutate((d) => {
      const g = { id: newId(), ...game, rawgId: null, cover: null, checkpoints: [], createdAt: new Date().toISOString() };
      if (game.status === 'playing' && !g.startedAt) g.startedAt = today();
      if (game.status !== 'playing' && !g.playedYear) g.playedYear = Number((game.finishedAt || today()).slice(0, 4));
      if (Object.keys(ratings).length || b.checkpointNote) g.checkpoints.push(newCheckpoint({ date, hours, ratings, note: b.checkpointNote || '' }));
      d.games.push(g);
      return g;
    });
    if (info) await attachRawg(item.id, info);
    return send(res, 200, { rev: store.rev, item: store.data.games.find((g) => g.id === item.id) });
  }
  let m = p.match(/^\/api\/games\/(\w+)$/);
  if (m && method === 'PUT') {
    const b = await readBody(req);
    store.mutate((d) => {
      const g = find(d.games, m[1], 'Spiel');
      const next = cleanGame(b, g);
      if (next.status !== 'playing' && g.status === 'playing' && !next.finishedAt && !('finishedAt' in b)) next.finishedAt = today();
      if (next.status !== 'playing' && !next.playedYear) next.playedYear = Number((next.finishedAt || today()).slice(0, 4));
      Object.assign(g, next);
    });
    return send(res, 200, { rev: store.rev });
  }
  if (m && method === 'DELETE') {
    const g = find(store.data.games, m[1], 'Spiel');
    store.mutate((d) => { d.games = d.games.filter((x) => x.id !== m[1]); });
    removeCover(g.cover);
    return send(res, 200, { rev: store.rev });
  }
  m = p.match(/^\/api\/games\/(\w+)\/rawg$/);
  if (m && method === 'PUT') {
    const b = await readBody(req);
    find(store.data.games, m[1], 'Spiel');
    // Vollständiger Suchtreffer aus dem Browser – oder nur die Nummer, dann bei RAWG nachschlagen
    let info = b.title || b.name ? cleanRawg(b) : null;
    if (!info && Number(b.rawgId) > 0) info = cleanRawg(await rawg.details(rawgKey(), b.rawgId));
    if (!info) throw httpError(400, 'Kein Spiel aus der Datenbank gewählt');
    const cover = await attachRawg(m[1], info);
    if (b.takeTitle && info.title) store.mutate((d) => { find(d.games, m[1], 'Spiel').title = info.title; });
    return send(res, 200, { rev: store.rev, cover });
  }
  if (m && method === 'DELETE') {
    const g = find(store.data.games, m[1], 'Spiel');
    store.mutate((d) => {
      const x = find(d.games, m[1], 'Spiel');
      Object.assign(x, { rawgId: null, rawgSlug: '', rawgImage: null, released: null, platforms: [], genres: [], cover: null });
    });
    removeCover(g.cover);
    return send(res, 200, { rev: store.rev });
  }

  // ----- Checkpoints -----
  m = p.match(/^\/api\/games\/(\w+)\/checkpoints$/);
  if (m && method === 'POST') {
    const b = await readBody(req);
    const item = store.mutate((d) => {
      const g = find(d.games, m[1], 'Spiel');
      const cp = newCheckpoint(b);
      g.checkpoints.push(cp);
      return cp;
    });
    return send(res, 200, { rev: store.rev, item });
  }
  m = p.match(/^\/api\/games\/(\w+)\/checkpoints\/(\w+)$/);
  if (m && method === 'PUT') {
    const b = await readBody(req);
    store.mutate((d) => {
      const cp = find(find(d.games, m[1], 'Spiel').checkpoints, m[2], 'Checkpoint');
      Object.assign(cp, cleanCheckpoint(b, cp));
    });
    return send(res, 200, { rev: store.rev });
  }
  if (m && method === 'DELETE') {
    store.mutate((d) => {
      const g = find(d.games, m[1], 'Spiel');
      find(g.checkpoints, m[2], 'Checkpoint');
      g.checkpoints = g.checkpoints.filter((x) => x.id !== m[2]);
    });
    return send(res, 200, { rev: store.rev });
  }

  // ----- Import (alte Spiele nachtragen) -----
  if (p === '/api/import' && method === 'POST') {
    const b = await readBody(req);
    const list = Array.isArray(b) ? b : Array.isArray(b.games) ? b.games : null;
    if (!list || !list.length) throw httpError(400, 'Keine Spiele in der Import-Datei gefunden (erwartet: { "games": [ … ] })');
    if (list.length > 500) throw httpError(400, 'Höchstens 500 Spiele auf einmal');
    const t = today();
    // Zuerst alles prüfen – ist ein Eintrag fehlerhaft, wird nichts importiert
    const items = list.map((x, i) => {
      try { return cleanImportItem(x, t); } catch (e) { throw httpError(400, `Eintrag ${i + 1}${x?.title ? ` («${String(x.title).slice(0, 40)}»)` : ''}: ${e.message}`); }
    });
    const existing = new Set(store.data.games.map((g) => norm(g.title)));
    const skipped = [];
    const added = store.mutate((d) => {
      const out = [];
      for (const it of items) {
        if (existing.has(norm(it.game.title))) { skipped.push(it.game.title); continue; }
        existing.add(norm(it.game.title));
        const g = { id: newId(), ...it.game, rawgId: null, cover: null, checkpoints: [], imported: true, createdAt: new Date().toISOString() };
        if (Object.keys(it.ratings).length) g.checkpoints.push({ ...newCheckpoint({ date: it.date, hours: it.hours, ratings: it.ratings, note: '' }), imported: true });
        d.games.push(g);
        out.push({ id: g.id, title: g.title, rawgId: it.rawgId });
      }
      return out;
    });
    // Danach Cover und Daten aus RAWG – Fehler hier brechen den Import nicht ab
    const unmatched = [];
    let matched = 0;
    const key = rawgKey();
    for (const a of added) {
      if (!key) { unmatched.push(a.title); continue; }
      try {
        const info = a.rawgId ? await rawg.details(key, a.rawgId) : rawg.bestMatch(await rawg.search(key, a.title), a.title);
        if (info) { await attachRawg(a.id, cleanRawg(info)); matched++; } else unmatched.push(a.title);
      } catch { unmatched.push(a.title); }
    }
    return send(res, 200, { rev: store.rev, added: added.length, matched, unmatched, skipped, noKey: !key });
  }
  if (p === '/api/covers/refresh' && method === 'POST') return send(res, 200, { rev: store.rev, loaded: await refreshCovers() });

  // ----- Sicherung -----
  if (p === '/api/backup' && method === 'GET') {
    const { settings, games } = store.data;
    const body = { app: 'lvl', schema: 1, exportedAt: new Date().toISOString(), settings: { weights: settings.weights }, games };
    return send(res, 200, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': attachment(`lvl-sicherung-${new Date().toISOString().slice(0, 10)}.json`) });
  }
  if (p === '/api/restore' && method === 'POST') {
    const b = await readBody(req);
    if (b.app !== 'lvl' || !Array.isArray(b.games)) throw httpError(400, 'Keine gültige Lvl-Sicherung');
    store.replaceAll(migrate({ settings: { ...b.settings, rawgKey: store.data.settings.rawgKey }, games: b.games }));
    refreshCovers().catch(() => {});
    return send(res, 200, { rev: store.rev });
  }
  if (p === '/api/backups' && method === 'GET') return send(res, 200, { backups: store.listBackups() });
  if (p === '/api/backups' && method === 'POST') return send(res, 200, { name: store.snapshot('manuell'), backups: store.listBackups() });
  m = p.match(/^\/api\/backups\/([\w.-]+\.json)$/);
  if (m && method === 'GET') {
    const data = store.readBackup(m[1]);
    if (!data) throw httpError(404, 'Sicherung nicht gefunden');
    return send(res, 200, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': attachment(m[1]) });
  }
  m = p.match(/^\/api\/backups\/([\w.-]+\.json)\/restore$/);
  if (m && method === 'POST') {
    const data = store.readBackup(m[1]);
    if (!data) throw httpError(404, 'Sicherung nicht gefunden');
    store.replaceAll(data);
    refreshCovers().catch(() => {});
    return send(res, 200, { rev: store.rev });
  }

  // ----- Aktualisieren -----
  if (p === '/api/update' && method === 'GET') return send(res, 200, await updater.check());
  if (p === '/api/update' && method === 'POST') {
    const b = await readBody(req);
    const backup = store.snapshot('vor-update-' + String(b.version || '').replace(/[^\d.]/g, ''));
    const r = await updater.apply(b.version);
    send(res, 200, { ...r, backup, restart: RESTART_ON_UPDATE });
    // Docker startet den Container neu (restart: unless-stopped) – mit dem neuen Programmcode
    if (RESTART_ON_UPDATE) setTimeout(() => process.exit(0), 500);
    return;
  }

  throw httpError(404, 'Unbekannter API-Aufruf');
}

// ---------- Statische Dateien und Cover ----------
function serveFile(res, file, ext, cache) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Nicht gefunden');
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(buf);
  });
}

function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Ungültige Adresse'); }
  // Cover: Dateiname ändert sich bei jedem neuen Cover → lange zwischenspeichern
  const cm = rel.match(/^\/covers\/([\w-]+\.(jpg|png|webp))$/);
  if (cm) return serveFile(res, path.join(COVERS, cm[1]), '.' + cm[2], 'public, max-age=31536000, immutable');
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Verboten');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Nicht gefunden');
    const ext = path.extname(file);
    // Service Worker: Cache-Name an die Version koppeln → jede neue Version lädt die Oberfläche frisch
    if (rel === '/sw.js') buf = Buffer.from(buf.toString('utf8').replaceAll('__VERSION__', VERSION));
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  // Bilder der Suchtreffer kommen direkt von RAWG; gespeicherte Cover liegen lokal
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://media.rawg.io; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'");
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Interner Fehler' : e.message, ...(e.extra || {}) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Lvl läuft auf http://localhost:${PORT}  (Daten: ${DATA_DIR})`);
});

// Sauber beenden (Docker stop, Ctrl+C): laufende Anfragen fertig, dann aus
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

export { server };
