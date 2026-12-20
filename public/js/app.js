// Lvl – Oberfläche: Zustand, Server-Abgleich, Navigation.
import { h, toast, confirmDialog } from './ui.js';
import { renderGames } from './views/games.js';
import { renderGame } from './views/game.js';
import { renderRanking } from './views/ranking.js';
import { renderSettings } from './views/settings.js';
import { addGameDialog } from './views/add.js';

const ROUTES = {
  spiele: { label: 'Spiele', icon: '▦', render: renderGames },
  rangliste: { label: 'Rangliste', icon: '≡', render: renderRanking },
  einstellungen: { label: 'Einstellungen', icon: '⚙', render: renderSettings },
  spiel: { render: renderGame, hidden: true, parent: 'spiele' },
};

export const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ohne Speicher */ } return null; };

/** Heutiges Datum auf diesem Gerät */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const state = {
  data: null,
  online: true,
  dirty: false,
};

export const route = () => (location.hash.slice(1).split('/')[0] || 'spiele');
export const routeArg = () => decodeURIComponent(location.hash.slice(1).split('/')[1] || '');
export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

// ---------- Server ----------
async function rawFetch(method, url, body) {
  return fetch(url, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Lvl': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
}

export async function api(method, url, body) {
  let res;
  try {
    res = await rawFetch(method, url, body);
  } catch {
    setOnline(false);
    throw new Error('Keine Verbindung zum Lvl-Server');
  }
  setOnline(true);
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || 'Fehler ' + res.status);
  return data;
}

/** API-Aufruf mit Fehlermeldung als Toast; lädt danach die Daten neu */
export async function act(method, url, body, opts = {}) {
  try {
    const r = await api(method, url, body);
    await refresh(true);
    if (opts.done) toast(opts.done);
    return r;
  } catch (e) {
    toast(e.message, { error: true });
    return null;
  }
}

/** Löschen mit Rückfrage */
export async function remove(url, what, after) {
  if (!(await confirmDialog('Löschen', `${what} löschen?`, 'Löschen', true))) return null;
  const r = await act('DELETE', url, undefined, { done: 'Gelöscht' });
  if (r && after) after();
  return r;
}

function setOnline(v) {
  if (state.online === v) return;
  state.online = v;
  document.body.classList.toggle('offline', !v);
}

export async function refresh(force = false) {
  const d = state.data;
  let r;
  try {
    r = await (await rawFetch('GET', !force && d ? `/api/data?rev=${d.rev}` : '/api/data')).json();
    setOnline(true);
  } catch {
    setOnline(false);
    return;
  }
  if (r.same) return;
  state.data = r;
  render();
}

setInterval(() => { if (!document.hidden) refresh(); }, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

export const games = () => state.data.games;
export const weights = () => state.data.settings.weights;
export const gameById = (id) => state.data.games.find((g) => g.id === id);

// ---------- Darstellung ----------
const main = () => document.getElementById('main');

export function render() {
  if (!state.data) return;
  // Läuft gerade ein Dialog, nicht dazwischenfunken
  if (document.querySelector('dialog[open]')) { state.dirty = true; return; }
  state.dirty = false;
  const r = ROUTES[route()] ? route() : 'spiele';
  document.body.dataset.route = r;
  renderTopbar(r);
  const view = r + '/' + routeArg();
  const scroll = window.scrollY;
  const keep = main().dataset.view === view;
  main().dataset.view = view;
  ROUTES[r].render(main());
  if (keep) window.scrollTo(0, scroll);
}

// Nach dem Schliessen eines Dialogs aufgeschobene Aktualisierung nachholen
new MutationObserver(() => { if (state.dirty && !document.querySelector('dialog[open]')) render(); }).observe(document.body, { childList: true });

const brand = () => h('a', { class: 'brand', href: '#spiele' }, h('img', { class: 'logo', src: '/icons/icon.svg', alt: '' }), h('span', null, 'Lvl'));

function renderTopbar(r) {
  const tab = ROUTES[r].parent || r;
  document.getElementById('topbar').replaceChildren(
    brand(),
    h('span', { class: 'spacer' }),
    h('span', { class: 'conn', title: 'Keine Verbindung zum Server' }, 'offline'),
    h('button', { class: 'btn primary small add-btn', onclick: () => addGameDialog() }, '+ Spiel'));
  document.getElementById('tabbar').replaceChildren(...Object.entries(ROUTES).filter(([, v]) => !v.hidden).map(([k, v]) =>
    h('a', { href: '#' + k, class: 'tab' + (k === tab ? ' on' : ''), 'aria-current': k === tab ? 'page' : null }, h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, v.icon), h('span', null, v.label))));
}

// ---------- Start ----------
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (route() === 'spiel') render(); }, 200); });

(async function start() {
  await refresh(true);
  if (!state.data) {
    main().replaceChildren(h('p', { class: 'loading' }, 'Der Lvl-Server ist nicht erreichbar. Ich versuche es weiter …'));
    const retry = setInterval(async () => { await refresh(true); if (state.data) clearInterval(retry); }, 3000);
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
