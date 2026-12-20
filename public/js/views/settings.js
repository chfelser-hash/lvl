// Einstellungen: Spieledatenbank, Gewichtung, Import, Sicherung, Über Lvl.
import { h, toast, confirmDialog } from '../ui.js';
import { CRITERIA, DEFAULT_WEIGHTS } from '../lvl.js';
import { state, api, act, refresh } from '../app.js';
import { field, fmtDate } from './shared.js';

const block = (id, title, ...children) => h('section', { class: 'block setup', id: 's-' + id }, h('h2', null, title), ...children);

export function renderSettings(main) {
  const d = state.data;
  const sections = [['datenbank', 'Spieledatenbank'], ['gewichtung', 'Gewichtung'], ['import', 'Import'], ['sicherung', 'Sicherung'], ['about', 'Über Lvl']];
  main.replaceChildren(
    h('h1', { class: 'page-title' }, 'Einstellungen'),
    h('nav', { class: 'toc' }, sections.map(([id, l]) => h('a', { href: '#einstellungen/' + id, onclick: (e) => { e.preventDefault(); document.getElementById('s-' + id)?.scrollIntoView({ behavior: 'smooth' }); } }, l))),
    dbBlock(d),
    weightBlock(d),
    importBlock(d),
    backupBlock(),
    about(d));
  const target = location.hash.split('/')[1];
  if (target) setTimeout(() => document.getElementById('s-' + target)?.scrollIntoView(), 0);
}

// ---------- Spieledatenbank (RAWG) ----------
function dbBlock(d) {
  const st = d.settings;
  const key = h('input', { name: 'rawgKey', autocomplete: 'off', spellcheck: 'false', placeholder: st.hasKey ? '•••••••• (gespeichert)' : 'API-Key von rawg.io', disabled: st.keyFromEnv });
  const status = h('p', { class: 'small' }, st.keyFromEnv ? 'Schlüssel kommt aus der Umgebungsvariable RAWG_KEY.' : st.hasKey ? h('span', { class: 'pos' }, 'Schlüssel gespeichert – die Suche ist bereit.') : h('span', { class: 'warn' }, 'Noch kein Schlüssel – ohne ihn gibt es keine Suche und keine Cover.'));
  const save = async () => {
    const k = key.value.trim();
    if (!k) return toast('Bitte den Schlüssel einfügen', { error: true });
    try {
      await api('POST', '/api/rawg/test', { key: k });
    } catch (e) { return toast(e.message, { error: true }); }
    await act('PUT', '/api/settings', { rawgKey: k }, { done: 'Schlüssel geprüft und gespeichert' });
  };
  return block('datenbank', 'Spieledatenbank',
    h('p', { class: 'hint' }, 'Lvl holt Titel, Cover, Erscheinungsjahr und Genres aus ', h('a', { href: 'https://rawg.io', target: '_blank', rel: 'noopener' }, 'RAWG'), '. Gratis für private Nutzung:'),
    h('ol', { class: 'steps' },
      h('li', null, 'Auf ', h('a', { href: 'https://rawg.io/signup', target: '_blank', rel: 'noopener' }, 'rawg.io'), ' ein Konto anlegen (E-Mail und Passwort).'),
      h('li', null, 'Auf ', h('a', { href: 'https://rawg.io/apidocs', target: '_blank', rel: 'noopener' }, 'rawg.io/apidocs'), ' «Get API Key» – das Formular kurz ausfüllen.'),
      h('li', null, 'Den Schlüssel hier einfügen und speichern.')),
    st.keyFromEnv ? null : h('div', { class: 'row gap wrap' }, h('div', { class: 'grow key-box' }, key), h('button', { class: 'btn primary', onclick: save }, 'Prüfen und speichern')),
    status,
    st.hasKey && !st.keyFromEnv ? h('button', { class: 'btn small ghost danger', onclick: async () => { if (await confirmDialog('Schlüssel entfernen', 'RAWG-Schlüssel löschen? Bereits geladene Cover bleiben.', 'Entfernen', true)) act('PUT', '/api/settings', { rawgKey: '' }, { done: 'Entfernt' }); } }, 'Schlüssel entfernen') : null,
    d.games.some((g) => g.rawgImage) ? h('button', { class: 'btn small ghost', onclick: async () => { const r = await act('POST', '/api/covers/refresh', {}); if (r) toast(r.loaded ? `${r.loaded} Cover nachgeladen` : 'Alle Cover sind da'); } }, 'Fehlende Cover nachladen') : null);
}

// ---------- Gewichtung ----------
function weightBlock(d) {
  const w = d.settings.weights;
  const rows = CRITERIA.map((c) => {
    const inp = h('select', { name: 'w-' + c.key, onchange: () => act('PUT', '/api/settings', { weights: { ...w, [c.key]: Number(inp.value) } }, { done: 'Gewichtung gespeichert' }) },
      [0, 0.5, 1, 1.5, 2, 3].map((v) => h('option', { value: v, selected: w[c.key] === v }, v === 0 ? 'zählt nicht' : `×${String(v).replace('.', ',')}`)));
    return h('div', { class: 'weight' }, h('div', { class: 'grow' }, h('strong', null, c.label), h('br'), h('span', { class: 'muted small' }, c.hint)), inp);
  });
  const isDefault = CRITERIA.every((c) => w[c.key] === DEFAULT_WEIGHTS[c.key]);
  return block('gewichtung', 'Gewichtung',
    h('p', { class: 'hint' }, 'Wie stark jedes Kriterium in den Score zählt. Score = gewichteter Durchschnitt × 10. Gilt sofort für alle Spiele (ausser bei einem von Hand gesetzten Endscore).'),
    rows,
    isDefault ? null : h('button', { class: 'btn small ghost', onclick: () => act('PUT', '/api/settings', { weights: DEFAULT_WEIGHTS }, { done: 'Zurückgesetzt' }) }, 'Zurück auf Standard (Sog, Gameplay, Pacing doppelt)'));
}

// ---------- Import ----------
const EXAMPLE = {
  games: [
    { title: 'Beispiel-Spiel', status: 'durchgespielt', year: 2026, platform: 'PS5', hours: 40, ratings: { sog: 8, gameplay: 9, pacing: 6, story: 7, welt: 8, atmo: 9 }, note: 'Kampf genial, zu viele Laufwege' },
    { title: 'Noch ein Spiel', status: 'abgebrochen', year: 2026, ratings: { sog: 4, gameplay: 6 }, score: 55 },
  ],
};

let lastImport = null; // Ergebnis bleibt nach dem Neuzeichnen stehen

function importBlock(d) {
  const result = h('div', { class: 'import-result' }, lastImport || null);
  const text = h('textarea', { name: 'import', rows: 6, spellcheck: 'false', placeholder: '{ "games": [ … ] }' });
  const run = async (json) => {
    let data;
    try { data = JSON.parse(json); } catch { return toast('Das ist kein gültiges JSON', { error: true }); }
    const n = Array.isArray(data) ? data.length : data?.games?.length || 0;
    if (!(await confirmDialog('Importieren', `${n} ${n === 1 ? 'Spiel' : 'Spiele'} importieren? ${d.settings.hasKey ? 'Lvl sucht für jedes Spiel das Cover – das dauert einen Moment.' : 'Ohne RAWG-Schlüssel gibt es keine Cover (später nachholbar).'}`, 'Importieren'))) return;
    result.replaceChildren(h('p', { class: 'muted' }, 'Importiere und lade Cover …'));
    let r;
    try { r = await api('POST', '/api/import', data); } catch (e) { return result.replaceChildren(h('p', { class: 'form-error' }, e.message)); }
    text.value = '';
    lastImport = h('div', null,
      h('p', { class: 'pos' }, `${r.added} ${r.added === 1 ? 'Spiel' : 'Spiele'} importiert${r.matched ? `, ${r.matched} mit Cover` : ''}.`),
      r.skipped.length ? h('p', { class: 'small' }, `Schon vorhanden, übersprungen: ${r.skipped.join(', ')}`) : null,
      r.unmatched.length ? h('p', { class: 'small warn' }, `${r.noKey ? 'Ohne Cover (kein RAWG-Schlüssel)' : 'Nicht in der Datenbank gefunden'}: ${r.unmatched.join(', ')} – im Spiel unter «Bearbeiten → Zuordnen» nachholen.`) : null);
    result.replaceChildren(lastImport);
    await refresh(true);
  };
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) run(await f.text());
  } });
  const example = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(EXAMPLE, null, 2));
  return block('import', 'Spiele importieren',
    h('p', { class: 'hint' }, 'Für ältere Spiele: eine Liste als JSON hochladen oder hier einfügen. Jedes Spiel bekommt einen nachgetragenen Checkpoint; Cover holt Lvl automatisch. Gleichnamige Spiele werden übersprungen.'),
    h('details', { class: 'help' }, h('summary', null, 'Format'),
      h('ul', { class: 'small format' },
        h('li', null, h('code', null, 'title'), ' – Titel (Pflicht)'),
        h('li', null, h('code', null, 'status'), ' – durchgespielt, abgebrochen, pausiert oder am spielen'),
        h('li', null, h('code', null, 'year'), ' – gespielt im Jahr; ', h('code', null, 'finished'), ' – fertig am (JJJJ-MM-TT), beides optional'),
        h('li', null, h('code', null, 'ratings'), ' – 1 bis 10 (halbe erlaubt) für ', CRITERIA.map((c) => c.key).join(', ')),
        h('li', null, h('code', null, 'score'), ' – Endscore von Hand (optional), ', h('code', null, 'platform'), ', ', h('code', null, 'hours'), ', ', h('code', null, 'note'), ', ', h('code', null, 'rawgId'), ' (optional)')),
      h('pre', { class: 'code' }, JSON.stringify(EXAMPLE.games[0], null, 2))),
    field('Liste einfügen', text),
    h('div', { class: 'row gap wrap' },
      h('button', { class: 'btn primary', onclick: () => (text.value.trim() ? run(text.value) : toast('Zuerst die Liste einfügen', { error: true })) }, 'Importieren'),
      h('button', { class: 'btn', onclick: () => file.click() }, 'Datei wählen'), file,
      h('a', { class: 'btn ghost', href: example, download: 'lvl-import-beispiel.json' }, 'Beispiel herunterladen')),
    result);
}

// ---------- Sicherung ----------
function backupBlock() {
  const list = h('ul', { class: 'backups' });
  const loadList = async () => {
    try {
      const { backups } = await api('GET', '/api/backups');
      list.replaceChildren(...backups.slice(0, 15).map((b) => h('li', null,
        h('span', { class: 'grow' }, b.name),
        h('a', { class: 'btn small ghost', href: `/api/backups/${b.name}`, download: b.name }, 'Laden'),
        h('button', { class: 'btn small ghost', onclick: async () => { if (await confirmDialog('Wiederherstellen', `Stand «${b.name}» wiederherstellen? Der aktuelle Stand wird vorher gesichert.`, 'Wiederherstellen', true)) act('POST', `/api/backups/${b.name}/restore`, {}, { done: 'Wiederhergestellt' }); } }, 'Wiederherstellen'))));
      if (!backups.length) list.replaceChildren(h('li', { class: 'muted' }, 'Noch keine Sicherungen.'));
    } catch (e) { list.replaceChildren(h('li', { class: 'form-error' }, e.message)); }
  };
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const json = JSON.parse(await f.text());
      if (await confirmDialog('Sicherung einspielen', 'Alles durch diese Sicherung ersetzen? Der aktuelle Stand wird vorher auf dem Server gesichert.', 'Einspielen', true)) await act('POST', '/api/restore', json, { done: 'Sicherung eingespielt' });
    } catch { toast('Das ist keine Lvl-Sicherung', { error: true }); }
  } });
  return block('sicherung', 'Sicherung',
    h('p', { class: 'hint' }, 'Lvl sichert jeden Tag automatisch (30 Tage) und vor jedem Update. Die Cover sind nicht in der Sicherung – Lvl lädt sie nach dem Einspielen von selbst neu.'),
    h('div', { class: 'row gap wrap' },
      h('a', { class: 'btn', href: '/api/backup', download: '' }, 'Sicherung herunterladen'),
      h('button', { class: 'btn', onclick: () => file.click() }, 'Sicherung einspielen'), file,
      h('button', { class: 'btn ghost', onclick: async () => { await api('POST', '/api/backups'); loadList(); toast('Gesichert'); } }, 'Jetzt sichern')),
    h('details', { class: 'help', ontoggle: (e) => { if (e.target.open) loadList(); } }, h('summary', null, 'Sicherungen auf dem Server'), list));
}

// ---------- Über Lvl / Aktualisieren ----------
function about(d) {
  const box = h('div', { class: 'update-box' });
  const btn = h('button', { class: 'btn small', onclick: () => checkUpdates(box, btn) }, 'Nach Updates suchen');
  return block('about', 'Über Lvl',
    h('p', null, h('strong', null, `Version ${d.version}`), d.versionDate ? h('span', { class: 'muted' }, ` vom ${fmtDate(d.versionDate, { year: true })}`) : null),
    h('div', { class: 'row gap wrap' }, btn),
    box);
}

async function checkUpdates(box, btn) {
  btn.disabled = true;
  box.replaceChildren(h('p', { class: 'muted small' }, 'Frage GitHub nach neuen Versionen …'));
  let r;
  try { r = await api('GET', '/api/update'); } catch (ex) { btn.disabled = false; return box.replaceChildren(h('p', { class: 'form-error' }, ex.message)); }
  btn.disabled = false;
  if (!r.enabled) return box.replaceChildren(h('p', { class: 'muted small' }, r.reason));
  const parts = [];
  if (r.dirty?.length) parts.push(h('p', { class: 'warn small' }, `Achtung: ${r.dirty.length} Programmdatei(en) wurden auf der NAS von Hand geändert – eine Aktualisierung überschreibt sie.`));
  if (r.newer.length) {
    const target = r.newer[0];
    parts.push(
      h('p', null, h('strong', null, `Version ${target} verfügbar`)),
      r.changelog.length ? h('div', { class: 'changelog' }, r.changelog.map((x) => h('div', null, h('strong', null, x.version), h('span', { class: 'muted small' }, ' vom ' + fmtDate(x.date, { year: true })), h('ul', null, x.changes.map((y) => h('li', null, y)))))) : null,
      h('button', { class: 'btn primary', onclick: () => applyUpdate(box, target, false) }, `Jetzt auf ${target} aktualisieren`));
  } else parts.push(h('p', { class: 'pos small' }, `Lvl ist aktuell (${r.current}).`));
  const others = r.versions.filter((x) => x !== r.current && !r.newer.includes(x));
  if (others.length) {
    const sel = h('select', null, others.map((x) => h('option', { value: x }, x)));
    parts.push(h('details', { class: 'help' }, h('summary', null, 'Zu einer früheren Version zurück'),
      h('div', { class: 'row gap' }, sel, h('button', { class: 'btn small', onclick: () => applyUpdate(box, sel.value, true) }, 'Wechseln'))));
  }
  box.replaceChildren(...parts.filter(Boolean));
}

async function applyUpdate(box, target, back) {
  if (!(await confirmDialog(back ? 'Frühere Version' : 'Aktualisieren', `Lvl auf Version ${target} umstellen? Vorher wird gesichert. Lvl startet danach neu (ein paar Sekunden).`, back ? 'Wechseln' : 'Aktualisieren', back))) return;
  box.replaceChildren(h('p', null, `Stelle auf ${target} um …`));
  let r;
  try { r = await api('POST', '/api/update', { version: target }); } catch (ex) { return box.replaceChildren(h('p', { class: 'form-error' }, ex.message)); }
  if (!r?.restart) return box.replaceChildren(h('p', { class: 'warn' }, `Version ${target} ist eingespielt. Bitte Lvl jetzt neu starten.`));
  box.replaceChildren(h('p', null, 'Lvl startet neu …'));
  for (let i = 0; i < 60; i++) {
    await new Promise((res) => setTimeout(res, 2000));
    try {
      const st = await (await fetch('/api/status', { cache: 'no-store' })).json();
      if (st.version === target) { location.reload(); return; }
    } catch { /* startet noch */ }
  }
  box.replaceChildren(h('p', { class: 'warn' }, 'Lvl antwortet noch nicht mit der neuen Version. Seite in einer Minute neu laden.'));
}

