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

// Gängige Abkürzungen → so heissen die Spiele in RAWG
const ABBR = {
  gta: 'Grand Theft Auto', rdr: 'Red Dead Redemption', tlou: 'The Last of Us', mgs: 'Metal Gear Solid',
  botw: 'Breath of the Wild', totk: 'Tears of the Kingdom', oot: 'Ocarina of Time', ff: 'Final Fantasy',
  cod: 'Call of Duty', re: 'Resident Evil', ac: "Assassin's Creed", tr: 'Tomb Raider', kh: 'Kingdom Hearts',
  dmc: 'Devil May Cry', gow: 'God of War', hzd: 'Horizon Zero Dawn', mk: 'Mortal Kombat', sf: 'Street Fighter',
};
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI'];
const ARABIC = Object.fromEntries(ROMAN.map((r, i) => [r.toLowerCase(), i]).filter(([r]) => r));

/** Weitere Schreibweisen für die Suche: «GTA 6» → «Grand Theft Auto VI», «Resident Evil 2» ↔ «Resident Evil II» */
export function variants(query) {
  const words = query.split(/\s+/);
  const expanded = words.map((w) => ABBR[w.toLowerCase()] || w);
  const toRoman = expanded.map((w) => (/^\d{1,2}$/.test(w) && ROMAN[Number(w)] ? ROMAN[Number(w)] : w));
  // Einzelne Buchstaben (V, X, I) nur als letztes Wort umwandeln – «GTA V», aber nicht «V Rising»
  const toArabic = expanded.map((w, i) => (ARABIC[w.toLowerCase()] && (w.length > 1 || (i === expanded.length - 1 && i > 0)) ? String(ARABIC[w.toLowerCase()]) : w));
  const out = [expanded, toRoman, toArabic].map((x) => x.join(' ')).filter((v) => v.toLowerCase() !== query.toLowerCase());
  return [...new Set(out)];
}

export async function search(key, q) {
  const query = String(q || '').trim().slice(0, 100);
  if (query.length < 2) return [];
  const run = async (text, precise = true) => ((await get(key, `/games?search=${encodeURIComponent(text)}&page_size=8${precise ? '&search_precise=true' : ''}`)).results || []).map(toResult);
  const seen = new Set();
  const add = (list, into) => { for (const r of list) if (!seen.has(r.rawgId)) { seen.add(r.rawgId); into.push(r); } };
  // Treffer für Abkürzungen/Zahlen zuerst – «GTA 6» soll GTA VI liefern, nicht irgendein Spiel mit «6»
  const out = [];
  for (const v of variants(query)) add(await run(v), out);
  add(await run(query), out);
  if (out.length < 3) add(await run(query, false), out);
  return out.slice(0, 10);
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
