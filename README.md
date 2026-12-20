# Lvl

Games bewerten – während dem Spielen und danach. Geschwister von [Kässeli](https://github.com/chfelser-hash/kaesseli), [Reisli](https://github.com/chfelser-hash/reisli), [Bracket](https://github.com/chfelser-hash/bracket), [Flux](https://github.com/chfelser-hash/flux) und [Reel](https://github.com/chfelser-hash/reel).
Läuft im Browser auf Handy und PC, die Daten liegen auf der eigenen Synology NAS.

- **Spiele** – oben, was du gerade spielst (mit «+ Checkpoint»), darunter die History nach Jahren als Cover-Kacheln mit Score, sortiert nach Score oder Datum.
- **Spiel** – Score, aktueller Stand der sechs Kriterien, Verlaufskurve über alle Checkpoints (Score oder ein einzelnes Kriterium, nach Spielzeit oder Datum), die grösste Veränderung seit dem Start, alle Checkpoints mit Notizen. Abschliessen als durchgespielt, abgebrochen oder pausiert – mit Endscore von Hand, wenn das Bauchgefühl anders ist als die Rechnung.
- **Rangliste** – alle bewerteten Spiele nach Score, pro Jahr filterbar, mit den Kriterien nebeneinander.
- **Einstellungen** – Spieledatenbank (RAWG), Gewichtung, Import, Sicherung, Update.

## So wird bewertet

Sechs Kriterien, je 1 bis 10 (halbe Punkte erlaubt):

| Kriterium | Worum es geht | Gewicht |
|---|---|---|
| **Sog** | Wie stark willst du gerade weiterspielen? Die ehrliche Bilanz. | ×2 |
| **Gameplay** | Kampf, Steuerung, Fahren, Schleichen – Gefühl und Tiefe der Mechaniken | ×2 |
| **Pacing** | Tempo: Laufwege, Leerlauf, Fetch-Quests, zähe oder unfaire Stellen | ×2 |
| **Story und Figuren** | Packt die Geschichte, haben die Figuren Tiefe? | ×1 |
| **Level- und Weltdesign** | Abwechslung, Rätsel, Dungeons, Orientierung | ×1 |
| **Atmosphäre** | Grafik, Sound, Musik, Stimmung | ×1 |

**Score** = gewichteter Durchschnitt × 10, also 0–100. Die Gewichtung ist unter «Einstellungen» änderbar und gilt sofort für alle Spiele.

**Checkpoint** – nach einer Session: Datum, Gesamtspielzeit (wie die Konsole sie anzeigt, optional), die Kriterien und eine Notiz. Die Regler sind mit dem letzten Stand vorausgefüllt; gespeichert wird nur, was sich verändert hat. So entsteht pro Spiel eine Kurve, auf der man sieht, wo es abgesackt ist – und welches Kriterium es war.

**Relativ statt absolut** – unter jedem Regler stehen die Cover deiner anderen Spiele an ihrem Wert. Darunter «zwischen X und Y» oder «gleich wie X»; ein Cover antippen übernimmt dessen Wert. Oben im Dialog: Score und Platz in der Rangliste.

## Spieledatenbank

Titel, Cover, Erscheinungsjahr und Genres kommen von [RAWG](https://rawg.io). Gratis für private Nutzung, mit Quellenangabe (steht in jedem Spiel):

1. Auf [rawg.io](https://rawg.io/signup) ein Konto anlegen.
2. Auf [rawg.io/apidocs](https://rawg.io/apidocs) «Get API Key».
3. In Lvl unter «Einstellungen → Spieledatenbank» einfügen – oder als `RAWG_KEY` in der `docker-compose.yml`.

Cover werden beim Hinzufügen einmal heruntergeladen und liegen danach in `data/covers` – die App lädt nichts von aussen nach. Ohne Schlüssel geht alles auch, nur ohne Suche und Cover (farbige Platzhalter); zuordnen lässt sich später unter «Bearbeiten».

## Ältere Spiele nachtragen

- **Einzeln:** «+ Spiel» → suchen → «Schon gespielt» → Jahr und Bewertung aus der Erinnerung, relativ zu den anderen.
- **Als Liste:** «Einstellungen → Import» – JSON einfügen oder hochladen. Lvl prüft zuerst alles (ein Fehler → nichts importiert), legt pro Spiel einen nachgetragenen Checkpoint an und sucht die Cover. Gleichnamige Spiele werden übersprungen. Nicht gefundene Spiele später unter «Bearbeiten → Zuordnen».

```json
{
  "games": [
    { "title": "Beispiel-Spiel", "status": "durchgespielt", "year": 2026, "platform": "PS5", "hours": 40,
      "ratings": { "sog": 8, "gameplay": 9, "pacing": 6, "story": 7, "welt": 8, "atmo": 9 },
      "score": 80, "note": "Kampf genial, zu viele Laufwege" }
  ]
}
```

`status`: durchgespielt, abgebrochen, pausiert, am spielen. Optional: `finished` (JJJJ-MM-TT), `score` (Endscore von Hand), `rawgId` (wenn der Titel nicht eindeutig ist). Import-Listen nicht ins Repo einchecken (`lvl-import*.json` ist ausgeschlossen).

## 1. Lokal starten (Windows)

1. [Node.js](https://nodejs.org) (LTS, ab Version 20) installieren.
2. Repo klonen.
3. `start.bat` doppelklicken – der Browser öffnet <http://localhost:8087>.

## 2. Betrieb auf der Synology DS218+

Gleich wie die anderen – **Container Manager** (DSM 7.2), Port **8087** (Kässeli 8080, Reisli 8081, Bracket 8082, Flux 8084, Reel 8086).

1. Per SSH auf die NAS und das Repo klonen:
   ```sh
   sudo git clone https://github.com/chfelser-hash/lvl.git /volume1/docker/lvl
   ```
   Solange das Repo **privat** ist, fragt Git nach Benutzername und einem GitHub-Token (Personal Access Token mit Lesezugriff auf dieses Repo). Ist es öffentlich, geht es ohne.
2. Bauen und starten:
   ```sh
   cd /volume1/docker/lvl && sudo docker compose up -d --build
   ```
3. Im Heimnetz `http://<IP-der-NAS>:8087` öffnen, RAWG-Schlüssel eintragen, erstes Spiel hinzufügen.

Die Daten (inklusive Cover) liegen in `/docker/lvl/data` und werden von Hyper Backup mitgesichert, wenn der Ordner `docker` im Backup-Job ist.

Bewusst **ohne Login** – Lvl gehört ins Heimnetz. Von unterwegs über Tailscale; für Cloudflare später unbedingt eine Access-Regel davor.

### Update

**Über die App:** «Einstellungen → Über Lvl → Nach Updates suchen». Angeboten werden nur Versionen, die auf GitHub alle Tests bestanden haben. Lvl sichert vorher und startet von selbst neu. Bei einem privaten Repo braucht der Git-Klon auf der NAS gespeicherte Zugangsdaten (oder das Repo öffentlich machen).

**Von Hand:** `cd /volume1/docker/lvl && sudo git pull && sudo docker compose up -d --build`.

## 3. Sicherung

- **Automatisch:** täglich `data/backups/lvl-JJJJ-MM-TT.json` (30 Tage), zusätzlich vor jeder Wiederherstellung und jedem Update.
- **Einstellungen → Sicherung:** herunterladen, einspielen, frühere Stände wiederherstellen. Cover und RAWG-Schlüssel sind nicht in der Sicherung; Lvl lädt die Cover nach dem Einspielen selbst neu.

## Qualität und Versionen

- **Version** in `package.json`, Änderungen in `CHANGELOG.md`. Fehlerkorrekturen → 1.0.**x**, neue Funktionen → 1.**x**.0.
- **Tests:** Bewertungskern und Eingabeprüfung, jeder API-Aufruf mit einem Test-«RAWG» (erfundene Spiele), Update mit lokalem Git-Repo, Browser-Abläufe in Handy-Grösse. Mindest-Testabdeckung auf GitHub (Zeilen 85 %, Zweige 70 %, Funktionen 80 %).
- **Datenschutz-Check** bei jedem Push (`npm run privacy`): keine Daten-, Sicherungs- oder Import-Dateien, keine echten E-Mail-Adressen. Eigene Begriffe als GitHub-Secret `PRIVATE_PATTERNS`.
- **Freigabe:** Ist alles grün, markiert GitHub die Version als `vX.Y.Z`.

## Technisches

| | |
|---|---|
| Server | `server/` – Node.js ohne Abhängigkeiten, REST-API unter `/api`, RAWG-Anbindung in `server/rawg.js` |
| Oberfläche | `public/` – HTML/CSS/JavaScript-Module, PWA |
| Bewertungskern | `public/js/lvl.js` – Kriterien, Gewichtung, Score, Verlauf, Rangliste; von Browser, Server und Tests gemeinsam genutzt |
| Daten | `data/lvl.json`, `data/covers/`, `data/backups/` |
| Konfiguration | `PORT` (8087), `DATA_DIR` (./data), `RAWG_KEY`, `RESTART_ON_UPDATE`, `UPDATE_ENABLED` |
| Tests | `npm test` (schnell), `npm run test:e2e` (API, Update, Browser – braucht Playwright), `npm run test:coverage` |
