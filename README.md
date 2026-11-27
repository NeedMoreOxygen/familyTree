# family-tree

Eine Webanwendung, mit der eine Familie ihren Stammbaum gemeinsam pflegt: Personen anlegen,
Verwandtschaft verknüpfen, Lebensläufe, Fotos und Dokumente sammeln. Jedes Familienmitglied
bekommt ein eigenes Konto, findet sich im Baum wieder und kann sein Profil selbst ergänzen.
Ein Administrator behält die Kontrolle darüber, wer was sehen und ändern darf.

Die Oberfläche ist auf Russisch, der Quellcode ist auf Deutsch kommentiert.

## Funktionen

**Stammbaum**
- Beliebig viele Generationen, automatisch angeordnet
- Ehen als waagerechte Linie, Kinder hängen am Elternpaar
- Zoomen und Verschieben mit Maus, Mausrad oder zwei Fingern
- Sprung zu einer bestimmten Generation
- Suche nach Namen, Filter nach Geburtsjahr, Familienzweig sowie lebend/verstorben
- Eigene Darstellung für verstorbene Angehörige
- Druckansicht des gesamten Baums (A4 quer, auch als PDF)

**Profile**
- Persönliche Angaben, Herkunft und Familienstand
- Bildungsweg (Schule, Studium, Kurse, Zertifikate mit Foto des Zertifikats)
- Beruflicher Werdegang mit Zeiträumen, Erfolgen und Auszeichnungen
- Interessen, Reisen, Kurz- und Langbiografie
- Archiv für Fotos, Videos und Dokumente, nach Kategorien sortiert
- Eltern und Ehepartner werden als echte Verknüpfung zu anderen Profilen gespeichert;
  Geschwister und Kinder ergeben sich daraus
- Eigene Adresse mit Schalter, ob andere Familienmitglieder sie sehen dürfen

**Konten und Rechte**

| Rolle             | Darf                                                                      |
|-------------------|---------------------------------------------------------------------------|
| Только просмотр   | Baum und Profile ansehen, drucken, das eigene Profil bearbeiten           |
| Редактор          | zusätzlich Personen anlegen, ändern und verknüpfen                        |
| Администратор     | zusätzlich Benutzer, Export/Import, Sicherungskopien und Aktionsprotokoll |

- Neue Benutzer suchen sich im Baum („Это я“). Der Administrator bestätigt die Zuordnung,
  danach kann der Benutzer seine eigenen Angaben pflegen. Geburtsdatum, Geschlecht und
  Sterbedaten bleiben dabei für ihn gesperrt.
- Benachrichtigungen für alle: Geburtstage und Gedenktage der nächsten sieben Tage,
  Antworten des Administrators auf eigene Anfragen
- Benutzerverwaltung mit Sperren, Sitzungen beenden und einem Protokoll aller Änderungen

**Datenhaltung**
- SQLite-Datenbank, jede Änderung wird sofort gespeichert
- Automatische tägliche Sicherungskopie sowie vor jedem Import, Zurücksetzen oder Wiederherstellen
- Export und Import des gesamten Baums als JSON

## Datenschutz und Sicherheit

Familiendaten sind privat. Die Anwendung ist so gebaut, dass auch ein Diebstahl des
Datenordners keine Informationen preisgibt.

- **Verschlüsselung gespeicherter Daten:** Alle persönlichen Angaben (Personen, Benutzernamen,
  Anfragen, Protokoll, Archiv-Dateien) werden mit AES-256-GCM verschlüsselt abgelegt. Im
  Klartext stehen nur zufällige IDs, Verknüpfungen und Zeitstempel. Jeder Geheimtext ist an
  seinen Datensatz gebunden, vertauschte Werte werden erkannt.
- **Passwörter** werden mit scrypt gehasht, Sitzungstokens mit SHA-256, Anmeldenamen über
  einen HMAC-Index gesucht.
- **Zugriffsschutz:** Jede Anfrage wird auf dem Server gegen Anmeldung und Rolle geprüft,
  ändernde Anfragen zusätzlich gegen CSRF. Nach fünf Fehlversuchen wird die Anmeldung
  für 15 Minuten gesperrt.
- **Uploads** werden am Dateiinhalt erkannt, nicht an der Dateiendung. Erlaubt sind Bilder,
  Videos (MP4, WebM) und PDF.

Der Schlüssel liegt nicht im Datenordner (siehe [Konfiguration](#konfiguration)).
**Wer den Schlüssel verliert, verliert die Daten.** Er gehört getrennt gesichert,
zum Beispiel in einem Passwort-Manager.

## Technik

- **Frontend:** Angular 21 (Standalone Components, Signals, zoneless)
- **Backend:** Express 5 im selben Projekt (`src/server.ts`), REST-API unter `/api`
- **Datenbank:** das in Node.js eingebaute SQLite (`node:sqlite`), keine externe Datenbank nötig
- **Kryptografie:** `node:crypto`, keine zusätzlichen Abhängigkeiten
- **Tests:** Vitest für Frontend und API

## Voraussetzungen

- Node.js **24** oder neuer (wegen `node:sqlite`)
- npm

## Installation

```bash
git clone https://github.com/NeedMoreOxygen/family-tree.git
cd family-tree
npm install
```

## Starten

**Entwicklung**

```bash
npm start
```

Die Anwendung läuft dann unter <http://localhost:4200>. Beim ersten Aufruf wird das
Administratorkonto angelegt.

**Produktion**

```bash
npm run build
npm run serve:ssr:familyBaum
```

Der Server lauscht auf Port 4000 (änderbar über `PORT`). Im Internet sollte er nur hinter
HTTPS betrieben werden, etwa mit einem Reverse Proxy wie nginx oder Caddy. Der eigene
Domainname wird über die Umgebungsvariable `NG_ALLOWED_HOSTS` angegeben (nicht im Code).

## Konfiguration

| Variable                  | Bedeutung                                         | Standard                                |
|---------------------------|---------------------------------------------------|-----------------------------------------|
| `PORT`                    | Port des Produktionsservers                       | `4000`                                  |
| `FAMILY_DATA_DIR`         | Ordner für Datenbank, Sicherungen und Archiv      | `./data`                                |
| `FAMILY_SCHLUESSEL`       | Hauptschlüssel, 32 Byte als Base64                | –                                       |
| `FAMILY_SCHLUESSEL_DATEI` | Datei mit dem Hauptschlüssel                      | `~/.config/familybaum/schluessel.key`   |
| `FAMILY_EINRICHTUNGSCODE` | Code, der für die Ersteinrichtung nötig ist       | – (keiner)                              |
| `NG_ALLOWED_HOSTS`        | Eigene Domain(s), kommagetrennt (z. B. `example.org`) | nur `localhost`                     |

Ist weder `FAMILY_SCHLUESSEL` gesetzt noch die Schlüsseldatei vorhanden, erzeugt der Server
beim ersten Start eine neue Schlüsseldatei (nur für den Besitzer lesbar). Einen eigenen
Schlüssel erzeugt man zum Beispiel so:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

**Ersteinrichtung absichern:** Solange noch kein Benutzer existiert, wird der erste, der die
Seite aufruft, Administrator. Auf einem öffentlich erreichbaren Server deshalb vor dem ersten
Start `FAMILY_EINRICHTUNGSCODE` setzen – dann muss bei der Einrichtung dieser Code eingegeben
werden. Nach der Einrichtung wird er nicht mehr gebraucht.

Eine Vorlage für alle Variablen steht in [`.env.example`](.env.example). Die echte `.env`
ist in `.gitignore` eingetragen und darf nie ins Repository.

Passt der Schlüssel nicht zur vorhandenen Datenbank, startet der Server nicht und meldet
das, statt mit unlesbaren Daten weiterzuarbeiten.

## Was nicht ins Repository gehört

Folgendes ist in `.gitignore` eingetragen und bleibt nur auf dem Server:

- `data/` – Datenbank, Sicherungskopien, Archiv-Dateien
- der Hauptschlüssel (`*.key`, `.env`)
- `public/images/family-bilder/` – Fotos, die direkt als Bild-URL eingetragen sind

## Datensicherung

Die eingebauten Sicherungskopien (`data/backups`) enthalten die Datenbank, aber nicht die
Archiv-Dateien. Für eine vollständige Sicherung gehören dazu:

1. der gesamte Ordner `data/` (Datenbank, `backups/`, `medien/`)
2. der Schlüssel, getrennt davon aufbewahrt

## Tests

```bash
npm test             # Frontend
npm run test:server  # API, Datenbank, Verschlüsselung
npm run test:alle    # beides
```

Die Servertests starten die echte API mit einer temporären Datenbank und prüfen unter
anderem Rollen und Rechte, Beziehungsregeln, Duplikaterkennung, fehlerhafte Eingaben und
Uploads. Ein Teil der Tests durchsucht die rohen Datenbank- und Archivdateien nach Klartext.

## Projektstruktur

```
src/
├── server.ts                  Express-Server, Sicherheits-Header
├── server/
│   ├── api.ts                 REST-Endpunkte und Rechteprüfung
│   ├── datenbank.ts           SQLite, Migrationen, Sicherungskopien
│   ├── krypto.ts              Verschlüsselung und Schlüsselverwaltung
│   ├── benutzer.ts            Konten, Passwörter, Sitzungen
│   ├── anfragen.ts            „Это я“-Anfragen und Nachrichten an den Admin
│   ├── medien.ts              Archiv: Upload, Typprüfung, Auslieferung
│   ├── validierung.ts         Prüfung aller Eingaben
│   └── protokoll.ts           Aktionsprotokoll
└── app/
    ├── auth/                  Anmeldung, Benutzermenü, Benutzerverwaltung
    ├── anfragen/              Benachrichtigungen, „Найти себя“
    └── features/
        ├── family-tree/       Baumansicht, Panel, Filter, Linien, Zoom
        └── profil/            Profilseite, Archiv, Eingabekomponenten
```

Gemeinsame Regeln wie die Duplikaterkennung oder die Prüfung der Geburtsreihenfolge stehen in
`src/app/features/family-tree/regeln.ts` und werden von Frontend und Server gleichermaßen
verwendet.
