// Spieldatenbank RAWG (https://rawg.io/apidocs): Suche, Details und Cover herunterladen.
// Cover werden lokal im Datenordner abgelegt – die Oberfläche lädt nie etwas von aussen nach.
import fs from 'node:fs';
import path from 'node:path';
import { rawgResize } from '../public/js/lvl.js';

const API = (process.env.RAWG_BASE || 'https://api.rawg.io/api').replace(/\/$/, '');
// Cover nur von hier (in den Tests: der Test-Server)
const MEDIA = (process.env.RAWG_MEDIA || 'https://media.rawg.io').replace(/\/$/, '');
const TIMEOUT = 12000;

const fail = (status, message) => Object.assign(new Error(message), { status });

/** RAWG-Antwort → schlanker Eintrag */
export function toResult(g) {
  return {
    rawgId: g.id,
    slug: g.slug || '',
    title: g.name || '',
    released: g.released || null,
    image: rawgResize(g.background_image) || (typeof g.background_image === 'string' && g.background_image.startsWith(MEDIA + '/') ? g.background_image : null),
    platforms: (g.platforms || []).map((p) => p?.platform?.name).filter(Boolean),
    genres: (g.genres || []).map((x) => x?.name).filter(Boolean),
  };
}

async function get(key, url) {
  if (!key) throw fail(400, 'Für die Spielesuche fehlt der RAWG-Schlüssel (Einstellungen → Spieledatenbank).');
  let res;
  try {
    res = await fetch(`${API}${url}${url.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(TIMEOUT), headers: { 'User-Agent': 'Lvl (private Spiele-Bewertung)' } });
  } catch {
    throw fail(502, 'RAWG ist gerade nicht erreichbar.');
  }
  if (res.status === 401 || res.status === 403) throw fail(400, 'RAWG lehnt den Schlüssel ab – bitte unter Einstellungen prüfen.');
  if (res.status === 404) throw fail(404, 'Spiel bei RAWG nicht gefunden.');
  if (!res.ok) throw fail(502, `RAWG antwortet mit Fehler ${res.status}.`);
  return res.json();
}

export async function search(key, q) {
  const query = String(q || '').trim().slice(0, 100);
  if (query.length < 2) return [];
  const r = await get(key, `/games?search=${encodeURIComponent(query)}&page_size=8&search_precise=true`);
  return (r.results || []).map(toResult);
}

export async function details(key, id) {
  return toResult(await get(key, `/games/${Number(id)}`));
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Bester Treffer für einen Titel (für den Import): exakter Titel vor erstem Treffer */
export function bestMatch(results, title) {
  if (!results.length) return null;
  const t = norm(title);
  return results.find((r) => norm(r.title) === t) || results.find((r) => norm(r.title).startsWith(t) || t.startsWith(norm(r.title))) || results[0];
}

/** Cover herunterladen → Dateiname im Ordner covers (oder null) */
export async function downloadCover(url, dir, id) {
  if (typeof url !== 'string' || !url.startsWith(MEDIA + '/')) return null;
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  } catch {
    return null;
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !/^image\/(jpeg|png|webp)/.test(type)) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
  const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
  fs.mkdirSync(dir, { recursive: true });
  const name = `${id}-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf);
  return name;
}
