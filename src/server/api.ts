import express, { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import * as db from './datenbank';
import * as auth from './benutzer';
import { Benutzer, Rolle } from './benutzer';
import { alsJson } from './export';
import { protokollieren, protokollLesen } from './protokoll';
import { KeineBerechtigung, Konflikt, NichtGefunden, UngueltigeDaten } from './fehler';
import * as anfragen from './anfragen';
import * as medien from './medien';
import { Person } from '../app/features/family-tree/person.model';
import { pruefeDaten, pruefeImport, pruefePerson } from './validierung';

const COOKIE = 'fb_sitzung';
/** Muss bei allen ändernden Anfragen mitgeschickt werden (Schutz vor CSRF). */
export const CSRF_HEADER = 'x-familybaum';

/** Angemeldeter Benutzer der aktuellen Anfrage */
const benutzerVon = (res: Response): Benutzer => res.locals['benutzer'];

/**
 * REST-API unter /api.
 * Rechte: leser = nur ansehen · bearbeiter = Personen ändern · admin = alles inkl. Export, Benutzer & Sicherungen
 * Alle wichtigen Aktionen werden im Protokoll festgehalten.
 */
export function apiRouter(): Router {
  const api = Router();
  api.use(express.json({ limit: '20mb' }));
  // Familiendaten nie im Browser-Cache ablegen (sonst nach dem Abmelden noch sichtbar)
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // CSRF-Schutz: Fremde Webseiten können diesen Header nicht setzen.
  api.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.get(CSRF_HEADER) === '1') return next();
    res.status(403).json({ fehler: 'Запрос отклонён (нет защитного заголовка)' });
  });

  // ----- Anmeldung (ohne Login erreichbar) -----
  api.get('/auth/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); // Anmeldestatus nie aus dem Browser-Cache
    const eingerichtet = auth.anzahlBenutzer() > 0;
    res.json({
      eingerichtet,
      benutzer: auth.sitzungPruefen(cookieLesen(req)) ?? null,
      // nur vor der Ersteinrichtung interessant: muss ein Einrichtungscode eingegeben werden?
      ...(eingerichtet ? {} : { codeNoetig: auth.einrichtungscodeNoetig() }),
    });
  });

  api.post('/auth/einrichten', (req, res) => {
    const benutzer = auth.ersteinrichtung(req.body ?? {});
    protokollieren(benutzer, 'benutzer-angelegt', `${benutzer.benutzername} (первый администратор)`);
    sitzungsCookieSetzen(req, res, auth.sitzungStarten(benutzer.id));
    res.status(201).json({ benutzer });
  });

  api.post('/auth/anmelden', (req, res) => {
    const name = String(req.body?.benutzername ?? '').normalize('NFC').trim().toLowerCase();
    const schluessel = `${req.ip}|${name}`;
    const gesperrt = auth.gesperrtFuer(schluessel);
    if (gesperrt) {
      res.setHeader('Retry-After', String(gesperrt));
      return res.status(429).json({ fehler: `Слишком много попыток. Подождите ${gesperrt} сек. и попробуйте снова.` });
    }
    const ergebnis = auth.anmelden(req.body?.benutzername, req.body?.passwort);
    if (!ergebnis) {
      auth.fehlversuchMerken(schluessel);
      protokollieren(null, 'anmeldung-fehlgeschlagen', `логин «${name.slice(0, 40)}», IP ${req.ip}`);
      return res.status(401).json({ fehler: 'Неверный логин или пароль' });
    }
    auth.fehlversucheLoeschen(schluessel);
    protokollieren(ergebnis.benutzer, 'anmeldung', `IP ${req.ip}`);
    sitzungsCookieSetzen(req, res, ergebnis.token);
    return res.json({ benutzer: ergebnis.benutzer });
  });

  api.post('/auth/abmelden', (req, res) => {
    const benutzer = auth.sitzungPruefen(cookieLesen(req));
    if (benutzer) protokollieren(benutzer, 'abmeldung');
    auth.abmelden(cookieLesen(req));
    // Cookie mit denselben Einstellungen löschen, mit denen es gesetzt wurde
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  // ----- Ab hier nur mit gültiger Anmeldung -----
  api.use((req, res, next) => {
    const benutzer = auth.sitzungPruefen(cookieLesen(req));
    if (!benutzer) return res.status(401).json({ fehler: 'Требуется вход в систему' });
    res.locals['benutzer'] = benutzer;
    return next();
  });

  api.post('/auth/passwort', (req, res) => {
    auth.eigenesPasswortAendern(benutzerVon(res), req.body?.alt, req.body?.neu, cookieLesen(req)!);
    protokollieren(benutzerVon(res), 'passwort-geaendert', 'собственный пароль');
    res.json({ ok: true });
  });

  // ----- Eigene Person im Baum ("Это я") – für alle angemeldeten Benutzer -----
  api.get('/ich/verknuepfung', (_req, res) => {
    res.json(anfragen.eigenerStatus(benutzerVon(res)));
  });

  api.post('/ich/verknuepfung', (req, res) => {
    const a = anfragen.verknuepfungAnfragen(benutzerVon(res), req.body?.personId);
    protokollieren(benutzerVon(res), a.status === 'bestaetigt' ? 'verknuepfung-bestaetigt' : 'verknuepfung-angefragt', a.personName);
    res.status(201).json(a);
  });

  api.post('/ich/aufnahme', (req, res) => {
    const a = anfragen.aufnahmeAnfragen(benutzerVon(res), req.body?.nachricht);
    protokollieren(benutzerVon(res), 'aufnahme-angefragt', a.nachricht?.slice(0, 120));
    res.status(201).json(a);
  });

  api.delete('/ich/anfragen/:id', (req, res) => {
    anfragen.anfrageZurueckziehen(benutzerVon(res), Number(req.params['id']));
    res.json({ ok: true });
  });

  api.put('/ich/person', (req, res) => {
    const name = anfragen.eigeneDatenAendern(benutzerVon(res), req.body);
    protokollieren(benutzerVon(res), 'eigene-daten-geaendert', name);
    res.json({ ok: true });
  });

  // ----- Anfragen / Benachrichtigungen (nur Admin) -----
  api.get('/anfragen', nur('admin'), (req, res) => {
    res.json(anfragen.anfragenListe(req.query['status'] === 'offen'));
  });

  api.get('/anfragen/anzahl', nur('admin'), (_req, res) => {
    res.json({ offen: anfragen.anzahlOffen() });
  });

  api.post('/anfragen/:id/bestaetigen', nur('admin'), (req, res) => {
    const a = anfragen.bestaetigen(Number(req.params['id']), benutzerVon(res));
    protokollieren(benutzerVon(res), 'verknuepfung-bestaetigt', `${a.benutzername} = ${a.personName}`);
    res.json(a);
  });

  api.post('/anfragen/:id/ablehnen', nur('admin'), (req, res) => {
    const a = anfragen.ablehnen(Number(req.params['id']), benutzerVon(res), req.body?.grund);
    protokollieren(benutzerVon(res), a.art === 'aufnahme' ? 'aufnahme-abgelehnt' : 'verknuepfung-abgelehnt',
      `${a.benutzername}${a.personName ? ' = ' + a.personName : ''}${a.antwort ? ': ' + a.antwort : ''}`);
    res.json(a);
  });

  api.post('/anfragen/:id/erledigt', nur('admin'), (req, res) => {
    const a = anfragen.erledigt(Number(req.params['id']), benutzerVon(res), req.body?.antwort);
    protokollieren(benutzerVon(res), 'aufnahme-erledigt', a.benutzername);
    res.json(a);
  });

  api.put('/benutzer/:id/person', nur('admin'), (req, res) => {
    const r = anfragen.verknuepfungSetzen(Number(req.params['id']), req.body?.personId, benutzerVon(res));
    protokollieren(benutzerVon(res), 'verknuepfung-gesetzt', `${r.benutzername} = ${r.personName}`);
    res.json({ ok: true });
  });

  api.delete('/benutzer/:id/person', nur('admin'), (req, res) => {
    const id = Number(req.params['id']);
    const name = anfragen.verknuepfungLoesen(id);
    protokollieren(benutzerVon(res), 'verknuepfung-geloest', `${auth.benutzerNachId(id)?.benutzername} ≠ ${name}`);
    res.json({ ok: true });
  });

  // ----- Personen -----
  api.get('/personen', (_req, res) => {
    // Adresse sehen: Admin immer, die Person selbst, alle anderen nur bei Freigabe
    const ich = benutzerVon(res);
    res.json(db.allePersonen().map(p =>
      ich.rolle === 'admin' || p.adresseOeffentlich || p.id === ich.personId ? p : ohneAdresse(p)));
  });

  api.post('/personen', nur('bearbeiter'), (req, res) => {
    const p = pruefePerson(req.body);
    if (benutzerVon(res).rolle !== 'admin') { p.adresse = undefined; p.adresseOeffentlich = undefined; }
    db.personAnlegen(p, benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'person-angelegt', `${p.vorname} ${p.nachname}`.trim());
    res.status(201).json({ ok: true });
  });

  api.put('/personen/:id', nur('bearbeiter'), (req, res) => {
    const daten = pruefeDaten(req.body);
    const id = String(req.params['id']);
    // Adresse ändern dürfen nur der Admin und die Person selbst
    const darfAdresse = benutzerVon(res).rolle === 'admin' || benutzerVon(res).personId === id;
    db.personAktualisieren(id, daten, benutzerVon(res).anzeigename, { adresseBehalten: !darfAdresse });
    protokollieren(benutzerVon(res), 'person-geaendert', `${daten.vorname} ${daten.nachname}`.trim());
    res.json({ ok: true });
  });

  api.post('/personen/:id/partner', nur('bearbeiter'), (req, res) => {
    const p = pruefePerson(req.body);
    if (benutzerVon(res).rolle !== 'admin') { p.adresse = undefined; p.adresseOeffentlich = undefined; }
    db.partnerAnlegen(String(req.params['id']), p, benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'partner-angelegt', `${p.vorname} ${p.nachname}`.trim());
    res.status(201).json({ ok: true });
  });

  /** Vater/Mutter mit vorhandenen Profilen verknüpfen (null = keine Verknüpfung) */
  api.put('/personen/:id/eltern', nur('bearbeiter'), (req, res) => {
    const id = String(req.params['id']);
    const idOderNull = (w: unknown) => (typeof w === 'string' && w ? w : null);
    db.elternSetzen(id, idOderNull(req.body?.vaterId), idOderNull(req.body?.mutterId), benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'eltern-geaendert', personName(id));
    res.json({ ok: true });
  });

  /** Reihenfolge der Kinder festlegen (von links nach rechts): { kinderIds: [...] } */
  api.put('/personen/:id/kinder-reihenfolge', nur('bearbeiter'), (req, res) => {
    const id = String(req.params['id']);
    const kinderIds = req.body?.kinderIds;
    if (!Array.isArray(kinderIds) || kinderIds.length > 200 || !kinderIds.every(k => typeof k === 'string')) {
      throw new UngueltigeDaten('Неверный список детей');
    }
    db.kinderReihenfolgeSetzen(id, kinderIds, benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'kinder-reihenfolge', `${personName(id)}: ${kinderIds.map(k => personName(k)).join(', ')}`);
    res.json({ ok: true });
  });

  /** Ehe mit einer vorhandenen Person verknüpfen (partnerId) oder lösen (null) */
  api.put('/personen/:id/ehe', nur('bearbeiter'), (req, res) => {
    const id = String(req.params['id']);
    const partnerId = typeof req.body?.partnerId === 'string' && req.body.partnerId ? req.body.partnerId : null;
    db.partnerVerknuepfen(id, partnerId, benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'ehe-geaendert', `${personName(id)}${partnerId ? ' + ' + personName(partnerId) : ': брак снят'}`);
    res.json({ ok: true });
  });

  // ----- Archiv: Fotos, Videos, Dokumente -----
  const roheDatei = express.raw({ type: () => true, limit: medien.MAX_BYTES });

  api.get('/personen/:id/medien', (req, res) => {
    res.json(medien.medienListe(String(req.params['id'])));
  });

  api.post('/personen/:id/medien', roheDatei, (req, res) => {
    const id = String(req.params['id']);
    const m = medien.hochladen(benutzerVon(res), id, req.body as Buffer, {
      kategorie: req.query['kategorie'], titel: req.query['titel'], dateiname: dateinameAusHeader(req),
    });
    protokollieren(benutzerVon(res), 'medium-hochgeladen', `${personName(id)}: ${m.dateiname}`);
    res.status(201).json(m);
  });

  api.post('/personen/:id/foto', roheDatei, (req, res) => {
    const id = String(req.params['id']);
    const m = medien.profilbildSetzen(benutzerVon(res), id, req.body as Buffer, dateinameAusHeader(req));
    protokollieren(benutzerVon(res), 'profilbild-geaendert', personName(id));
    res.status(201).json(m);
  });

  api.get('/medien/:id', (req, res) => {
    const m = medien.mediumNachId(String(req.params['id']));
    let inhalt: Buffer;
    try {
      inhalt = medien.inhaltLesen(m); // auf der Festplatte nur verschlüsselt
    } catch {
      return res.status(404).json({ fehler: 'Файл не найден' });
    }
    res.setHeader('Content-Type', m.mime);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(m.dateiname)}`);
    // Teilbereiche (z.B. beim Spulen in Videos)
    const bereich = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') ?? '');
    if (bereich && (bereich[1] || bereich[2])) {
      const start = bereich[1] ? Number(bereich[1]) : Math.max(0, inhalt.length - Number(bereich[2]));
      const ende = bereich[1] && bereich[2] ? Math.min(Number(bereich[2]), inhalt.length - 1) : inhalt.length - 1;
      if (start > ende || start >= inhalt.length) {
        res.setHeader('Content-Range', `bytes */${inhalt.length}`);
        return res.status(416).end();
      }
      res.setHeader('Content-Range', `bytes ${start}-${ende}/${inhalt.length}`);
      return res.status(206).send(inhalt.subarray(start, ende + 1));
    }
    return res.send(inhalt);
  });

  api.delete('/medien/:id', (req, res) => {
    const m = medien.loeschen(benutzerVon(res), String(req.params['id']));
    protokollieren(benutzerVon(res), 'medium-geloescht', `${personName(m.personId)}: ${m.dateiname}`);
    res.json({ ok: true });
  });

  api.delete('/personen/:id', nur('bearbeiter'), (req, res) => {
    const name = db.personLoeschen(String(req.params['id']));
    protokollieren(benutzerVon(res), 'person-geloescht', name);
    res.json({ ok: true });
  });

  // ----- Export / Import (nur Admin) -----
  api.get('/export', nur('admin'), (_req, res) => {
    const personen = db.allePersonen();
    protokollieren(benutzerVon(res), 'export', `JSON, ${personen.length} чел.`);
    const datum = new Date().toISOString().slice(0, 10);
    datei(res, alsJson(personen), `stammbaum-${datum}.json`, 'application/json; charset=utf-8');
  });

  api.post('/import', nur('admin'), (req, res) => {
    const personen = pruefeImport(req.body);
    const backup = db.allesErsetzen(personen, 'vor-import', benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'import', `${personen.length} чел.`);
    res.json({ ok: true, anzahl: personen.length, backup });
  });

  api.post('/reset', nur('admin'), (_req, res) => {
    const backup = db.aufStartdatenZuruecksetzen(benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'reset');
    res.json({ ok: true, backup });
  });

  // ----- Sicherungskopien (nur Admin) -----
  api.get('/backups', nur('admin'), (_req, res) => {
    res.json(db.backupsAuflisten());
  });

  api.post('/backups', nur('admin'), (_req, res) => {
    const backup = db.backupErstellen('manuell');
    protokollieren(benutzerVon(res), 'backup-erstellt', backup.name);
    res.status(201).json(backup);
  });

  api.get('/backups/:name', nur('admin'), (req, res) => {
    const pfad = db.backupPfad(String(req.params['name']));
    pfad ? res.download(pfad) : res.status(404).json({ fehler: 'Резервная копия не найдена' });
  });

  api.post('/backups/:name/wiederherstellen', nur('admin'), (req, res) => {
    const name = String(req.params['name']);
    const backup = db.backupWiederherstellen(name, benutzerVon(res).anzeigename);
    protokollieren(benutzerVon(res), 'backup-wiederhergestellt', name);
    res.json({ ok: true, backup });
  });

  api.delete('/backups/:name', nur('admin'), (req, res) => {
    const name = String(req.params['name']);
    db.backupLoeschen(name);
    protokollieren(benutzerVon(res), 'backup-geloescht', name);
    res.json({ ok: true });
  });

  // ----- Benutzerverwaltung (nur Admin) -----
  api.get('/benutzer', nur('admin'), (_req, res) => {
    res.json(auth.benutzerListe());
  });

  api.post('/benutzer', nur('admin'), (req, res) => {
    const neu = auth.benutzerAnlegen(req.body ?? {});
    protokollieren(benutzerVon(res), 'benutzer-angelegt', `${neu.benutzername} (${neu.rolle})`);
    res.status(201).json(neu);
  });

  api.put('/benutzer/:id', nur('admin'), (req, res) => {
    const b = auth.benutzerAendern(Number(req.params['id']), req.body ?? {}, benutzerVon(res));
    const was = [
      req.body?.rolle !== undefined ? `роль: ${b.rolle}` : '',
      req.body?.gesperrt === true ? 'заблокирован' : req.body?.gesperrt === false ? 'разблокирован' : '',
      req.body?.passwort !== undefined ? 'новый пароль' : '',
      req.body?.anzeigename !== undefined ? `имя: ${b.anzeigename}` : '',
    ].filter(Boolean).join(', ');
    protokollieren(benutzerVon(res), 'benutzer-geaendert', `${b.benutzername}: ${was}`);
    res.json(b);
  });

  api.post('/benutzer/:id/abmelden', nur('admin'), (req, res) => {
    const id = Number(req.params['id']);
    const anzahl = auth.sitzungenBeenden(id);
    protokollieren(benutzerVon(res), 'sitzungen-beendet', `${auth.benutzerNachId(id)?.benutzername}: ${anzahl}`);
    res.json({ ok: true, anzahl });
  });

  api.delete('/benutzer/:id', nur('admin'), (req, res) => {
    const id = Number(req.params['id']);
    const name = auth.benutzerNachId(id)?.benutzername;
    auth.benutzerLoeschen(id, benutzerVon(res));
    protokollieren(benutzerVon(res), 'benutzer-geloescht', name);
    res.json({ ok: true });
  });

  // ----- Aktionsprotokoll (nur Admin) -----
  api.get('/protokoll', nur('admin'), (req, res) => {
    const benutzerId = req.query['benutzer'] ? Number(req.query['benutzer']) : undefined;
    res.json(protokollLesen({ benutzerId, limit: Number(req.query['limit'] ?? 300) }));
  });

  api.use((_req, res) => {
    res.status(404).json({ fehler: 'Неизвестный адрес API' });
  });

  // Fehler in passende HTTP-Antworten übersetzen
  api.use((err: Error & { type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof UngueltigeDaten) return res.status(400).json({ fehler: err.message });
    if (err instanceof Konflikt) return res.status(409).json({ fehler: err.message });
    if (err instanceof NichtGefunden) return res.status(404).json({ fehler: err.message });
    if (err instanceof KeineBerechtigung) return res.status(403).json({ fehler: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ fehler: 'Неверный формат данных (JSON)' });
    if (err.type === 'entity.too.large') return res.status(413).json({ fehler: 'Файл слишком большой (макс. 50 МБ)' });
    if (err.message?.includes('constraint')) return res.status(409).json({ fehler: 'Данные не согласуются: ' + err.message });
    console.error(err);
    return res.status(500).json({ fehler: 'Внутренняя ошибка сервера' });
  });

  return api;
}

/** Mindest-Rolle: admin > bearbeiter > leser */
function nur(mindestens: Exclude<Rolle, 'leser'>): RequestHandler {
  const erlaubt: Rolle[] = mindestens === 'admin' ? ['admin'] : ['admin', 'bearbeiter'];
  return (_req, res, next) => {
    if (erlaubt.includes(benutzerVon(res).rolle)) return next();
    res.status(403).json({ fehler: 'Недостаточно прав для этого действия' });
  };
}

function ohneAdresse({ adresse: _adresse, ...p }: Person): Person {
  return p;
}

function personName(id: string): string {
  return db.personName(id) ?? id;
}

/** Originaler Dateiname (vom Browser URL-kodiert im Header X-Dateiname) */
function dateinameAusHeader(req: Request): string {
  try {
    return decodeURIComponent(req.get('x-dateiname') ?? 'datei');
  } catch {
    return 'datei';
  }
}

function cookieLesen(req: Request): string | undefined {
  for (const teil of (req.headers.cookie ?? '').split(';')) {
    const [name, ...wert] = teil.trim().split('=');
    if (name === COOKIE) return decodeURIComponent(wert.join('='));
  }
  return undefined;
}

function sitzungsCookieSetzen(req: Request, res: Response, token: string): void {
  res.cookie(COOKIE, token, {
    httpOnly: true,          // für JavaScript unsichtbar
    sameSite: 'strict',      // wird nicht von fremden Seiten mitgeschickt
    secure: req.secure,      // bei HTTPS nur verschlüsselt
    path: '/',
    maxAge: auth.SITZUNG_TAGE * 24 * 3600 * 1000,
  });
}

function datei(res: Response, inhalt: string, name: string, typ: string): void {
  res.setHeader('Content-Type', typ);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(inhalt);
}
