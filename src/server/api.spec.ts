import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { randomBytes } from 'node:crypto';

/**
 * Integrationstest der REST-API mit echter (temporärer) SQLite-Datenbank.
 * Deckt die Qualitätsanforderungen ab: Rechte, Beziehungen, Duplikate,
 * fehlerhafte Eingaben, Datenerhalt und Sicherungen.
 */

let ordner: string;
let server: Server;
let basis: string;
let db: typeof import('./datenbank');

/** Kleiner HTTP-Client, der sich das Sitzungs-Cookie merkt. */
class Sitzung {
  cookie = '';
  async anfrage(methode: string, pfad: string, body?: unknown, optionen: { csrf?: boolean; roh?: string } = {}) {
    const headers: Record<string, string> = {};
    if (this.cookie) headers['cookie'] = this.cookie;
    if (optionen.csrf !== false) headers['x-familybaum'] = '1';
    if (body !== undefined || optionen.roh !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(basis + pfad, {
      method: methode, headers,
      body: optionen.roh ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const gesetzt = res.headers.getSetCookie().find(c => c.startsWith('fb_sitzung='));
    if (gesetzt) this.cookie = gesetzt.split(';')[0];
    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, json };
  }
  /** Datei hochladen (roher Body, wie im Browser) */
  async hochladen(pfad: string, daten: Uint8Array<ArrayBuffer>, dateiname = 'bild.png') {
    const res = await fetch(basis + pfad, {
      method: 'POST',
      headers: { cookie: this.cookie, 'x-familybaum': '1', 'content-type': 'application/octet-stream', 'x-dateiname': encodeURIComponent(dateiname) },
      body: daten,
    });
    return { status: res.status, json: await res.json().catch(() => undefined) };
  }
  async roh(pfad: string) {
    const res = await fetch(basis + pfad, { headers: { cookie: this.cookie } });
    return { status: res.status, typ: res.headers.get('content-type'), daten: new Uint8Array(await res.arrayBuffer()) };
  }
  get = (p: string) => this.anfrage('GET', p);
  post = (p: string, b: unknown = {}) => this.anfrage('POST', p, b);
  put = (p: string, b: unknown) => this.anfrage('PUT', p, b);
  delete = (p: string) => this.anfrage('DELETE', p);
}

const admin = new Sitzung();
const editor = new Sitzung();
const leser = new Sitzung();
const anonym = new Sitzung();

/** Testfamilie: Eltern 1+2 mit drei Kindern (die Startdaten enthalten nur eine Beispielperson). */
const TESTFAMILIE = [
  { id: '1', vorname: 'Rustam', nachname: 'Karimov', geschlecht: 'maennlich', geburtsdatum: '1975-03-10', partnerId: '2', elternIds: [] },
  { id: '2', vorname: 'Malika', nachname: 'Karimova', geschlecht: 'weiblich', geburtsdatum: '1977-09-14', partnerId: '1', elternIds: [] },
  { id: '3', vorname: 'Nilufar', nachname: 'Karimova', geschlecht: 'weiblich', geburtsdatum: '2001-06-03', elternIds: ['1', '2'] },
  { id: '4', vorname: 'Farrukh', nachname: 'Karimov', geschlecht: 'maennlich', geburtsdatum: '2004-02-17', elternIds: ['1', '2'] },
  { id: '5', vorname: 'Zarina', nachname: 'Karimova', geschlecht: 'weiblich', geburtsdatum: '2009-10-21', elternIds: ['1', '2'] },
];

/** Testperson; Geburtsdatum ist Pflicht, daher mit Standardwert */
function person(id: string, vorname: string, extra: Record<string, unknown> = {}) {
  return { id, vorname, nachname: 'Test', geschlecht: 'maennlich', geburtsdatum: '1990-01-01', elternIds: [], ...extra };
}

beforeAll(async () => {
  ordner = mkdtempSync(join(tmpdir(), 'familybaum-test-'));
  process.env['FAMILY_DATA_DIR'] = ordner;
  process.env['FAMILY_SCHLUESSEL'] = randomBytes(32).toString('base64'); // Testschlüssel
  db = await import('./datenbank');
  const { apiRouter } = await import('./api');
  const app = express();
  app.use('/api', apiRouter());
  server = await new Promise<Server>(ok => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

afterAll(() => {
  server?.close();
  db?.schliessen();
  rmSync(ordner, { recursive: true, force: true });
});

describe('Ersteinrichtung und Anmeldung', () => {
  it('ohne Benutzer: Einrichtung nötig, Daten gesperrt', async () => {
    const status = await anonym.get('/auth/status');
    expect(status.json).toEqual({ eingerichtet: false, benutzer: null, codeNoetig: false });
    expect((await anonym.get('/personen')).status).toBe(401);
  });

  it('lehnt zu kurze Passwörter ab', async () => {
    const r = await admin.post('/auth/einrichten', { benutzername: 'admin', passwort: 'kurz' });
    expect(r.status).toBe(400);
  });

  it('verlangt den Einrichtungscode, wenn FAMILY_EINRICHTUNGSCODE gesetzt ist', async () => {
    process.env['FAMILY_EINRICHTUNGSCODE'] = 'richtiger-code';
    try {
      expect((await anonym.get('/auth/status')).json.codeNoetig).toBe(true);
      const ohne = await anonym.post('/auth/einrichten', { benutzername: 'fremder', passwort: 'geheim123' });
      expect(ohne.status).toBe(403);
      const falsch = await anonym.post('/auth/einrichten', { benutzername: 'fremder', passwort: 'geheim123', code: 'falsch' });
      expect(falsch.status).toBe(403);
      expect((await anonym.get('/auth/status')).json.eingerichtet).toBe(false);
    } finally {
      delete process.env['FAMILY_EINRICHTUNGSCODE'];
    }
  });

  it('legt den ersten Administrator an und meldet ihn an', async () => {
    const r = await admin.post('/auth/einrichten', { benutzername: 'admin', anzeigename: 'Админ', passwort: 'geheim123' });
    expect(r.status).toBe(201);
    expect(r.json.benutzer.rolle).toBe('admin');
    expect((await admin.get('/personen')).status).toBe(200);
  });

  it('Startdaten: genau eine Beispielperson (tadschikischer Platzhaltername)', async () => {
    const personen = (await admin.get('/personen')).json;
    expect(personen).toHaveLength(1);
    expect(personen[0]).toMatchObject({ vorname: 'Алӣ', nachname: 'Валиев' });
  });

  it('Testfamilie importieren', async () => {
    expect((await admin.post('/import', TESTFAMILIE)).status).toBe(200);
    expect((await admin.get('/personen')).json).toHaveLength(5);
  });

  it('erlaubt keine zweite Einrichtung', async () => {
    const r = await anonym.post('/auth/einrichten', { benutzername: 'hacker', passwort: 'geheim123' });
    expect(r.status).toBe(409);
  });

  it('lehnt ändernde Anfragen ohne Schutz-Header ab (CSRF)', async () => {
    const r = await admin.anfrage('POST', '/personen', person('x1', 'Ohne'), { csrf: false });
    expect(r.status).toBe(403);
  });

  it('falsches Passwort -> 401, nach 5 Fehlversuchen gesperrt (429)', async () => {
    const s = new Sitzung();
    for (let i = 0; i < 5; i++) {
      expect((await s.post('/auth/anmelden', { benutzername: 'admin2', passwort: 'falsch' })).status).toBe(401);
    }
    const r = await s.post('/auth/anmelden', { benutzername: 'admin2', passwort: 'falsch' });
    expect(r.status).toBe(429);
    expect(r.json.fehler).toMatch(/сек/);
  });

  it('Sperre nach 5 Fehlversuchen dauert nur 30 Sekunden', async () => {
    const auth = await import('./benutzer');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const k = 'test|sperre';
      for (let i = 0; i < 4; i++) auth.fehlversuchMerken(k);
      expect(auth.gesperrtFuer(k)).toBe(0);
      auth.fehlversuchMerken(k);
      expect(auth.gesperrtFuer(k)).toBe(30);
      vi.advanceTimersByTime(29_000);
      expect(auth.gesperrtFuer(k)).toBe(1);
      vi.advanceTimersByTime(1_000);
      expect(auth.gesperrtFuer(k)).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Administrator legt Redakteur und Leser an', async () => {
    expect((await admin.post('/benutzer', { benutzername: 'redakteur', anzeigename: 'Редактор', passwort: 'passwort1', rolle: 'bearbeiter' })).status).toBe(201);
    expect((await admin.post('/benutzer', { benutzername: 'leser', passwort: 'passwort2', rolle: 'leser' })).status).toBe(201);
    expect((await admin.post('/benutzer', { benutzername: 'LESER', passwort: 'passwort2', rolle: 'leser' })).status).toBe(409);
    expect((await editor.post('/auth/anmelden', { benutzername: 'redakteur', passwort: 'passwort1' })).status).toBe(200);
    expect((await leser.post('/auth/anmelden', { benutzername: 'leser', passwort: 'passwort2' })).status).toBe(200);
  });

  it('Login-Name: Groß-/Kleinschreibung und Leerzeichen spielen keine Rolle, das Passwort schon', async () => {
    expect((await admin.post('/benutzer', { benutzername: 'Anna', passwort: 'Geheim123' })).status).toBe(201);
    for (const name of ['Anna', 'anna', 'ANNA', '  aNNa ']) {
      expect((await new Sitzung().post('/auth/anmelden', { benutzername: name, passwort: 'Geheim123' })).status).toBe(200);
    }
    expect((await new Sitzung().post('/auth/anmelden', { benutzername: 'anna', passwort: 'geheim123' })).status).toBe(401);
    // Kyrillisch, auch in zerlegter Unicode-Form (manche Handys)
    expect((await admin.post('/benutzer', { benutzername: 'Алӣ', passwort: 'Geheim123' })).status).toBe(201);
    expect((await new Sitzung().post('/auth/anmelden', { benutzername: 'алӣ'.normalize('NFD'), passwort: 'Geheim123' })).status).toBe(200);
  });
});

describe('Rechte: Unberechtigte können nichts ändern', () => {
  it('Leser darf ansehen', async () => {
    expect((await leser.get('/personen')).status).toBe(200);
  });

  it('JSON-Export nur für Administratoren', async () => {
    expect((await leser.get('/export')).status).toBe(403);
    expect((await editor.get('/export')).status).toBe(403);
    const r = await admin.get('/export');
    expect(r.status).toBe(200);
    expect(r.json.format).toBe('familyBaum');
  });

  it('Leser darf nichts ändern', async () => {
    expect((await leser.post('/personen', person('l1', 'Leser'))).status).toBe(403);
    expect((await leser.put('/personen/1', { vorname: 'X', geschlecht: 'maennlich' })).status).toBe(403);
    expect((await leser.delete('/personen/1')).status).toBe(403);
    expect((await leser.post('/personen/3/partner', person('l2', 'P'))).status).toBe(403);
  });

  it('Redakteur darf keine Benutzer, Sicherungen, Importe oder Protokolle verwalten', async () => {
    expect((await editor.get('/benutzer')).status).toBe(403);
    expect((await editor.get('/protokoll')).status).toBe(403);
    expect((await editor.post('/benutzer/1/abmelden')).status).toBe(403);
    expect((await editor.get('/backups')).status).toBe(403);
    expect((await editor.post('/import', [])).status).toBe(403);
    expect((await editor.post('/reset')).status).toBe(403);
  });

  it('niemand kann sich selbst zum Admin machen', async () => {
    const liste = (await admin.get('/benutzer')).json as { id: number; benutzername: string }[];
    const ed = liste.find(b => b.benutzername === 'redakteur')!;
    expect((await editor.put(`/benutzer/${ed.id}`, { rolle: 'admin' })).status).toBe(403);
  });
});

describe('Beziehungen und Duplikate', () => {
  it('Redakteur legt ein Kind für beide Eltern an; Änderung wird protokolliert', async () => {
    const r = await editor.post('/personen', person('k1', 'Kind', { geburtsdatum: '2012-01-01', elternIds: ['1', '2'] }));
    expect(r.status).toBe(201);
    const kind = (await editor.get('/personen')).json.find((p: any) => p.id === 'k1');
    expect(kind.elternIds.sort()).toEqual(['1', '2']);
    expect(kind.geaendertVon).toBe('Редактор');
  });

  it('gleiche ID wird nicht zweimal angelegt (z.B. Doppelklick)', async () => {
    expect((await editor.post('/personen', person('k1', 'Kind', { elternIds: ['1', '2'] }))).status).toBe(409);
  });

  it('gleicher Name + gleiches Geburtsdatum = Duplikat (auch mit ё/е und Großschreibung)', async () => {
    const r = await editor.post('/personen', { ...person('k2', 'КИНД'), vorname: 'kind', geburtsdatum: '2012-01-01' });
    expect(r.status).toBe(409);
    expect(r.json.fehler).toContain('уже есть');
  });

  it('Kind kann nicht vor dem Elternteil geboren sein', async () => {
    const r = await editor.post('/personen', person('k3', 'Frueh', { geburtsdatum: '1970-01-01', elternIds: ['1'] }));
    expect(r.status).toBe(400);
  });

  it('Elternteil kann nicht nach seinem Kind geboren sein (beim Bearbeiten)', async () => {
    const r = await editor.put('/personen/1', { vorname: 'Rustam', nachname: 'Karimov', geschlecht: 'maennlich', geburtsdatum: '2015-01-01' });
    expect(r.status).toBe(400);
  });

  it('unbekannter Elternteil wird abgelehnt', async () => {
    expect((await editor.post('/personen', person('k4', 'Waise', { elternIds: ['gibt-es-nicht'] }))).status).toBe(400);
  });

  it('wer schon verheiratet ist, bekommt keinen zweiten Partner', async () => {
    expect((await editor.post('/personen/1/partner', person('p1', 'Zweite', { geschlecht: 'weiblich' }))).status).toBe(409);
  });

  it('Partner wird beidseitig verknüpft', async () => {
    expect((await editor.post('/personen/3/partner', person('p2', 'Ehemann'))).status).toBe(201);
    const alle = (await editor.get('/personen')).json as any[];
    expect(alle.find(p => p.id === '3').partnerId).toBe('p2');
    expect(alle.find(p => p.id === 'p2').partnerId).toBe('3');
  });

  it('partnerId in einer normalen Neuanlage wird ignoriert (keine einseitige Ehe)', async () => {
    expect((await editor.post('/personen', person('e1', 'Einseitig', { partnerId: '4' }))).status).toBe(201);
    const alle = (await editor.get('/personen')).json as any[];
    expect(alle.find(p => p.id === 'e1').partnerId).toBeUndefined();
    expect(alle.find(p => p.id === '4').partnerId).toBeUndefined();
  });

  it('Löschen entfernt Verweise bei Partner und Kindern', async () => {
    expect((await editor.post('/personen', person('k5', 'Enkel', { geburtsdatum: '2024-01-01', elternIds: ['3', 'p2'] }))).status).toBe(201);
    expect((await editor.delete('/personen/p2')).status).toBe(200);
    const alle = (await editor.get('/personen')).json as any[];
    expect(alle.find(p => p.id === '3').partnerId).toBeUndefined();
    expect(alle.find(p => p.id === 'k5').elternIds).toEqual(['3']);
    expect((await editor.delete('/personen/p2')).status).toBe(404);
  });
});

describe('Fehlerhafte Eingaben werden erkannt', () => {
  const faelle: [string, unknown][] = [
    ['fehlendes Geburtsdatum (Pflichtfeld)', { ...person('f0', 'Ohne'), geburtsdatum: undefined }],
    ['leerer Vorname', person('f1', '   ')],
    ['fehlendes Geschlecht', { id: 'f2', vorname: 'A', elternIds: [] }],
    ['unmögliches Datum', person('f3', 'A', { geburtsdatum: '2020-02-30' })],
    ['falsches Datumsformat', person('f4', 'A', { geburtsdatum: '12.05.1978' })],
    ['Datum in der Zukunft', person('f5', 'A', { geburtsdatum: '2999-01-01' })],
    ['Tod vor Geburt', person('f6', 'A', { geburtsdatum: '2000-01-01', sterbedatum: '1999-01-01' })],
    ['gefährliche Foto-Adresse', person('f7', 'A', { fotoUrl: 'javascript:alert(1)' })],
    ['drei Eltern', person('f8', 'A', { elternIds: ['1', '2', '3'] })],
    ['eigener Elternteil', person('f9', 'A', { elternIds: ['f9'] })],
    ['ungültige ID', person('../x', 'A')],
    ['zu langer Name', person('f10', 'x'.repeat(101))],
  ];
  for (const [name, daten] of faelle) {
    it(name, async () => {
      const r = await editor.post('/personen', daten);
      expect(r.status).toBe(400);
      expect(typeof r.json.fehler).toBe('string');
    });
  }

  it('kaputtes JSON', async () => {
    expect((await editor.anfrage('POST', '/personen', undefined, { roh: '{kaputt' })).status).toBe(400);
  });
});

describe('Sich selbst im Baum finden ("Это я")', () => {
  const status = (s: Sitzung) => s.get('/ich/verknuepfung');

  it('neuer Benutzer ist noch nicht verknüpft und darf nichts an Personen ändern', async () => {
    expect((await status(leser)).json.personId).toBeNull();
    expect((await leser.put('/ich/person', { vorname: 'X' })).status).toBe(403);
  });

  it('Benutzer fragt an: "Das bin ich" – nur eine offene Anfrage gleichzeitig', async () => {
    const r = await leser.post('/ich/verknuepfung', { personId: '4' });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ art: 'verknuepfung', status: 'offen', personName: 'Farrukh Karimov' });
    expect((await leser.post('/ich/verknuepfung', { personId: '5' })).status).toBe(409);
    expect((await leser.post('/ich/verknuepfung', { personId: 'gibt-es-nicht' })).status).toBe(404);
  });

  it('noch nicht bestätigt: eigene Daten weiter gesperrt', async () => {
    expect((await leser.put('/ich/person', { vorname: 'X' })).status).toBe(403);
  });

  it('nur der Admin sieht und bearbeitet Anfragen', async () => {
    expect((await editor.post('/ich/verknuepfung', { personId: '4' })).status).toBe(201); // konkurrierende Anfrage
    expect((await leser.get('/anfragen')).status).toBe(403);
    expect((await editor.get('/anfragen/anzahl')).status).toBe(403);
    expect((await admin.get('/anfragen/anzahl')).json.offen).toBe(2);
    expect((await editor.post('/anfragen/1/bestaetigen')).status).toBe(403);
  });

  it('Admin bestätigt – konkurrierende Anfrage für dieselbe Person wird automatisch abgelehnt', async () => {
    const offen = (await admin.get('/anfragen?status=offen')).json as { id: number; benutzername: string }[];
    const vomLeser = offen.find(a => a.benutzername === 'leser')!;
    const r = await admin.post(`/anfragen/${vomLeser.id}/bestaetigen`);
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('bestaetigt');
    expect((await status(leser)).json.personId).toBe('4');
    const editorAnfrage = (await status(editor)).json.anfragen[0];
    expect(editorAnfrage.status).toBe('abgelehnt');
    expect((await admin.post(`/anfragen/${vomLeser.id}/bestaetigen`)).status).toBe(409); // schon bearbeitet
  });

  it('verknüpfter Benutzer ändert eigene Daten – Geburtsdatum, Geschlecht und Tod bleiben unverändert', async () => {
    const r = await leser.put('/ich/person', {
      vorname: 'Farrukh', nachname: 'Karimov', beruf: 'Инженер', biografie: 'Обо мне',
      geburtsdatum: '1999-01-01', geschlecht: 'weiblich', verstorben: true, sterbedatum: '2020-01-01',
    });
    expect(r.status).toBe(200);
    const ich = ((await leser.get('/personen')).json as any[]).find(p => p.id === '4');
    expect(ich).toMatchObject({ beruf: 'Инженер', biografie: 'Обо мне', geburtsdatum: '2004-02-17', geschlecht: 'maennlich' });
    expect(ich.verstorben).toBeUndefined();
    expect(ich.sterbedatum).toBeUndefined();
    expect(ich.geaendertVon).toBe('leser');
  });

  it('auch bei eigenen Daten werden fehlerhafte Eingaben erkannt', async () => {
    expect((await leser.put('/ich/person', { vorname: '  ' })).status).toBe(400);
    expect((await leser.put('/ich/person', { vorname: 'A', fotoUrl: 'javascript:alert(1)' })).status).toBe(400);
  });

  it('Leser darf trotz Verknüpfung keine anderen Personen ändern oder anlegen', async () => {
    expect((await leser.put('/personen/4', { vorname: 'X', geschlecht: 'maennlich' })).status).toBe(403);
    expect((await leser.post('/personen', person('neu1', 'Neu'))).status).toBe(403);
  });

  it('bereits verknüpft: keine zweite Anfrage', async () => {
    expect((await leser.post('/ich/verknuepfung', { personId: '5' })).status).toBe(409);
  });

  it('vergebene Personen sind für andere sichtbar markiert und nicht wählbar', async () => {
    expect((await editor.get('/ich/verknuepfung')).json.vergeben).toContain('4');
    expect((await editor.post('/ich/verknuepfung', { personId: '4' })).status).toBe(409);
  });

  it('Ablehnen mit Begründung – Benutzer sieht die Antwort', async () => {
    const a = (await editor.post('/ich/verknuepfung', { personId: '5' })).json;
    expect((await admin.post(`/anfragen/${a.id}/ablehnen`, { grund: 'Это не вы' })).status).toBe(200);
    const letzte = (await status(editor)).json.anfragen[0];
    expect(letzte).toMatchObject({ status: 'abgelehnt', antwort: 'Это не вы' });
  });

  it('Benutzer kann eigene offene Anfrage zurückziehen', async () => {
    const a = (await editor.post('/ich/verknuepfung', { personId: '5' })).json;
    expect((await editor.delete(`/ich/anfragen/${a.id}`)).status).toBe(200);
    expect((await editor.delete(`/ich/anfragen/${a.id}`)).status).toBe(404);
  });

  it('"Меня нет в дереве": Nachricht an den Admin, Admin markiert als erledigt', async () => {
    expect((await editor.post('/ich/aufnahme', { nachricht: 'кто' })).status).toBe(400);
    const a = (await editor.post('/ich/aufnahme', { nachricht: 'Я сын Сунатулло, родился в 2030?' })).json;
    expect(a.art).toBe('aufnahme');
    expect((await editor.post('/ich/aufnahme', { nachricht: 'Ещё раз пишу' })).status).toBe(409);
    expect((await admin.post(`/anfragen/${a.id}/bestaetigen`)).status).toBe(400); // Aufnahme wird nicht "bestätigt"
    const r = await admin.post(`/anfragen/${a.id}/erledigt`, { antwort: 'Добавил вас, найдите себя' });
    expect(r.json.status).toBe('erledigt');
  });

  it('Verknüpfung bleibt nach Export/Import erhalten', async () => {
    const exportiert = (await admin.get('/export')).json;
    expect((await admin.post('/import', exportiert)).status).toBe(200);
    expect((await status(leser)).json.personId).toBe('4');
  });

  it('Administrator wird bei eigener Anfrage sofort verknüpft', async () => {
    const r = await admin.post('/ich/verknuepfung', { personId: '1' });
    expect(r.json.status).toBe('bestaetigt');
    const liste = (await admin.get('/benutzer')).json as { benutzername: string; personId?: string; personName?: string }[];
    expect(liste.find(b => b.benutzername === 'admin')).toMatchObject({ personId: '1', personName: 'Rustam Karimov' });
  });

  it('Admin verknüpft einen Benutzer direkt – offene Anfragen werden abgeschlossen', async () => {
    const liste = (await admin.get('/benutzer')).json as { id: number; benutzername: string }[];
    const ed = liste.find(b => b.benutzername === 'redakteur')!;
    const offen = (await editor.post('/ich/verknuepfung', { personId: '5' })).json;
    expect(offen.status).toBe('offen');
    expect((await editor.put(`/benutzer/${ed.id}/person`, { personId: '5' })).status).toBe(403);
    expect((await admin.put(`/benutzer/${ed.id}/person`, { personId: '4' })).status).toBe(409); // gehört schon "leser"
    expect((await admin.put(`/benutzer/${ed.id}/person`, { personId: 'gibt-es-nicht' })).status).toBe(404);
    expect((await admin.put(`/benutzer/${ed.id}/person`, { personId: '5' })).status).toBe(200);
    expect((await editor.get('/ich/verknuepfung')).json.personId).toBe('5');
    const anfrage = (await editor.get('/ich/verknuepfung')).json.anfragen.find((a: { id: number }) => a.id === offen.id);
    expect(anfrage.status).toBe('bestaetigt');
    const eintraege = (await admin.get('/protokoll')).json as { aktion: string }[];
    expect(eintraege.some(e => e.aktion === 'verknuepfung-gesetzt')).toBe(true);
  });

  it('Admin kann die Verknüpfung lösen – danach keine Bearbeitung mehr', async () => {
    const liste = (await admin.get('/benutzer')).json as { id: number; benutzername: string }[];
    const l = liste.find(b => b.benutzername === 'leser')!;
    expect((await admin.delete(`/benutzer/${l.id}/person`)).status).toBe(200);
    expect((await leser.put('/ich/person', { vorname: 'X' })).status).toBe(403);
    const eintraege = (await admin.get('/protokoll')).json as { aktion: string }[];
    expect(eintraege.some(e => e.aktion === 'eigene-daten-geaendert')).toBe(true);
    expect(eintraege.some(e => e.aktion === 'verknuepfung-geloest')).toBe(true);
  });
});

describe('Ausführliches Profil, Verwandtschaft und Archiv', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const PDF = new Uint8Array([...new TextEncoder().encode('%PDF-1.4 test')]);
  const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
  const finde = async (s: Sitzung, id: string) => ((await s.get('/personen')).json as any[]).find(p => p.id === id);
  const basisDaten = { vorname: 'Nilufar', nachname: 'Karimova', geschlecht: 'weiblich', geburtsdatum: '2001-06-03' };
  let mediumId = '';

  it('Profil wird gespeichert und bereinigt (leere/doppelte Einträge, unbekannte Felder)', async () => {
    const r = await editor.put('/personen/3', { ...basisDaten, profil: {
      zweiterVorname: 'Мадина', muttersprache: 'таджикский', weitereSprachen: ['русский', 'русский', '', 'английский'],
      familienstand: 'ledig', hobbys: ['чтение'], laender: ['Германия'], kurzbiografie: 'Коротко о себе',
      bildung: [{ art: 'universitaet', einrichtung: 'ТНУ', fach: 'Право', von: '2019', bis: '2023-06' }, { art: 'schule', einrichtung: '' }],
      taetigkeiten: [{ arbeitgeber: 'Банк', position: 'Юрист', von: '2023-09', aktuell: true, bis: '2024' }],
      unbekannt: 'weg',
    } });
    expect(r.status).toBe(200);
    const p = (await finde(editor, '3')).profil;
    expect(p.weitereSprachen).toEqual(['русский', 'английский']);
    expect(p.bildung).toEqual([{ art: 'universitaet', einrichtung: 'ТНУ', fach: 'Право', von: '2019', bis: '2023-06' }]);
    expect(p.taetigkeiten).toEqual([{ arbeitgeber: 'Банк', position: 'Юрист', von: '2023-09', aktuell: true }]);
    expect(p.unbekannt).toBeUndefined();
  });

  it('fehlerhafte Profilangaben werden erkannt', async () => {
    const falsch = [
      { familienstand: 'unbekannt' },
      { bildung: [{ art: 'zauberschule', einrichtung: 'X' }] },
      { taetigkeiten: [{ arbeitgeber: 'X', von: '20' }] },
      { taetigkeiten: [{ arbeitgeber: 'X', von: '2020', bis: '2019' }] },
      { hobbys: Array.from({ length: 101 }, (_, i) => `h${i}`) },
      { kurzbiografie: 'x'.repeat(1001) },
      { hobbys: 'kein Array' },
    ];
    for (const profil of falsch) expect((await editor.put('/personen/3', { ...basisDaten, profil })).status).toBe(400);
  });

  it('Adresse: ohne Freigabe sehen sie nur Admin; Redakteur überschreibt sie nicht', async () => {
    expect((await admin.put('/personen/3', { ...basisDaten, adresse: 'Душанбе, ул. Рудаки 1' })).status).toBe(200);
    expect((await finde(admin, '3')).adresse).toBe('Душанбе, ул. Рудаки 1');
    expect((await finde(editor, '3')).adresse).toBeUndefined();
    expect((await finde(leser, '3')).adresse).toBeUndefined();
    expect((await editor.put('/personen/3', { ...basisDaten, adresse: 'Попытка', adresseOeffentlich: true })).status).toBe(200);
    expect((await finde(admin, '3'))).toMatchObject({ adresse: 'Душанбе, ул. Рудаки 1' });
    expect((await finde(admin, '3')).adresseOeffentlich).toBeUndefined();
  });

  it('Adresse mit Freigabe sehen alle angemeldeten Benutzer', async () => {
    expect((await admin.put('/personen/3', { ...basisDaten, adresse: 'Душанбе, ул. Рудаки 1', adresseOeffentlich: true })).status).toBe(200);
    expect((await finde(leser, '3'))).toMatchObject({ adresse: 'Душанбе, ул. Рудаки 1', adresseOeffentlich: true });
    expect((await admin.put('/personen/3', { ...basisDaten, adresse: 'Душанбе, ул. Рудаки 1' })).status).toBe(200);
    expect((await finde(leser, '3')).adresse).toBeUndefined();
  });

  it('Eltern mit vorhandenen Profilen verknüpfen – Geschlecht, Kreise und Rechte werden geprüft', async () => {
    expect((await editor.put('/personen/k1/eltern', { vaterId: '4', mutterId: '2' })).status).toBe(200);
    expect((await finde(editor, 'k1')).elternIds.sort()).toEqual(['2', '4']);
    expect((await editor.put('/personen/k1/eltern', { mutterId: '1' })).status).toBe(400); // Mutter männlich
    expect((await editor.put('/personen/1/eltern', { vaterId: 'k1' })).status).toBe(400); // Kreis
    expect((await editor.put('/personen/k1/eltern', { vaterId: 'k1' })).status).toBe(400); // eigener Elternteil
    expect((await leser.put('/personen/k1/eltern', { vaterId: '1' })).status).toBe(403);
    expect((await editor.put('/personen/k1/eltern', { vaterId: '1', mutterId: '2' })).status).toBe(200);
    expect((await finde(editor, 'k1')).elternIds.sort()).toEqual(['1', '2']);
  });

  it('Ehe mit vorhandener Person verknüpfen und lösen', async () => {
    expect((await editor.put('/personen/4/ehe', { partnerId: 'e1' })).status).toBe(200);
    expect((await finde(editor, '4')).partnerId).toBe('e1');
    expect((await finde(editor, 'e1')).partnerId).toBe('4');
    expect((await editor.put('/personen/3/ehe', { partnerId: '4' })).status).toBe(409); // schon verheiratet
    expect((await editor.put('/personen/3/ehe', { partnerId: 'k5' })).status).toBe(400); // eigenes Kind
    expect((await editor.put('/personen/4/ehe', { partnerId: null })).status).toBe(200);
    expect((await finde(editor, '4')).partnerId).toBeUndefined();
    expect((await finde(editor, 'e1')).partnerId).toBeUndefined();
  });

  it('Archiv: Redakteur lädt ein Foto hoch, nur Angemeldete können es abrufen', async () => {
    const r = await editor.hochladen('/personen/3/medien?kategorie=familienfotos&titel=' + encodeURIComponent('Семья 2020'), PNG, 'семья.png');
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ kategorie: 'familienfotos', titel: 'Семья 2020', dateiname: 'семья.png', mime: 'image/png' });
    mediumId = r.json.id;
    const liste = (await leser.get('/personen/3/medien')).json;
    expect(liste.map((m: { id: string }) => m.id)).toEqual([mediumId]);
    const datei = await leser.roh(`/medien/${mediumId}`);
    expect(datei.status).toBe(200);
    expect(datei.typ).toBe('image/png');
    expect([...datei.daten]).toEqual([...PNG]);
    expect((await anonym.roh(`/medien/${mediumId}`)).status).toBe(401);
  });

  it('Archiv: falsche Dateitypen und Kategorien werden abgelehnt', async () => {
    expect((await editor.hochladen('/personen/3/medien?kategorie=familienfotos', EXE, 'virus.exe')).status).toBe(400);
    expect((await editor.hochladen('/personen/3/medien?kategorie=unbekannt', PNG)).status).toBe(400);
    expect((await editor.hochladen('/personen/3/medien?kategorie=abschluesse', PDF, 'диплом.pdf')).status).toBe(201);
  });

  it('Archiv: Leser darf nur bei seiner eigenen Person hochladen und löschen', async () => {
    expect((await leser.hochladen('/personen/3/medien?kategorie=familienfotos', PNG)).status).toBe(403);
    const liste = (await admin.get('/benutzer')).json as { id: number; benutzername: string }[];
    const l = liste.find(b => b.benutzername === 'leser')!;
    expect((await admin.put(`/benutzer/${l.id}/person`, { personId: '4' })).status).toBe(200);
    const eigen = await leser.hochladen('/personen/4/medien?kategorie=kinderfotos', PNG);
    expect(eigen.status).toBe(201);
    expect((await leser.delete(`/medien/${mediumId}`)).status).toBe(403);
    expect((await leser.delete(`/medien/${eigen.json.id}`)).status).toBe(200);
  });

  it('Profilbild hochladen: nur Bilder, Foto-Adresse zeigt auf das Archiv', async () => {
    expect((await leser.hochladen('/personen/4/foto', PDF, 'x.pdf')).status).toBe(400);
    const r = await leser.hochladen('/personen/4/foto', PNG, 'ich.png');
    expect(r.status).toBe(201);
    expect((await finde(leser, '4')).fotoUrl).toBe(`/api/medien/${r.json.id}`);
    expect((await leser.get('/personen/4/medien')).json).toEqual([]); // Profilbild erscheint nicht im Archiv
  });

  it('Навыки werden gespeichert und bereinigt', async () => {
    const { id: _i, elternIds: _e, partnerId: _p, geaendertAm: _a, geaendertVon: _v, ...daten } = await finde(editor, '4');
    const profil = { ...(daten.profil ?? {}), faehigkeiten: ['  Excel ', 'Вождение', ''] };
    expect((await editor.put('/personen/4', { ...daten, beruf: 'Программист', profil })).status).toBe(200);
    const p = await finde(editor, '4');
    expect(p.beruf).toBe('Программист');
    expect(p.profil.faehigkeiten).toEqual(['Excel', 'Вождение']);
  });

  it('"verstorben" lässt sich wieder zurücknehmen (Sterbedatum wird entfernt)', async () => {
    const { id: _i, elternIds: _e, partnerId: _p, geaendertAm: _a, geaendertVon: _v, ...daten } = await finde(editor, '5');
    expect((await editor.put('/personen/5', { ...daten, verstorben: true, sterbedatum: '2020-01-01' })).status).toBe(200);
    expect(await finde(editor, '5')).toMatchObject({ verstorben: true, sterbedatum: '2020-01-01' });
    // wie die Profilseite: leere Felder werden gar nicht mitgeschickt
    const { verstorben: _vs, sterbedatum: _sd, ...lebend } = daten;
    expect((await editor.put('/personen/5', lebend)).status).toBe(200);
    const nachher = await finde(editor, '5');
    expect(nachher.verstorben).toBeUndefined();
    expect(nachher.sterbedatum).toBeUndefined();
  });

  it('Kinder-Reihenfolge: frei wählbar, bleibt beim Bearbeiten erhalten, nur für Redakteure', async () => {
    const kinderIds = ((await editor.get('/personen')).json as any[])
      .filter(p => p.elternIds.includes('1') || p.elternIds.includes('2')).map(p => p.id as string);
    expect(kinderIds.length).toBeGreaterThan(2);
    const neu = [...kinderIds].reverse();
    expect((await leser.put('/personen/1/kinder-reihenfolge', { kinderIds: neu })).status).toBe(403);
    expect((await editor.put('/personen/1/kinder-reihenfolge', { kinderIds: neu.slice(1) })).status).toBe(409);
    expect((await editor.put('/personen/1/kinder-reihenfolge', { kinderIds: [...neu.slice(1), '1'] })).status).toBe(409);
    // über den Partner (2) geht es genauso
    expect((await editor.put('/personen/2/kinder-reihenfolge', { kinderIds: neu })).status).toBe(200);
    const alle = (await editor.get('/personen')).json as any[];
    expect(neu.map(id => alle.find(p => p.id === id).reihenfolge)).toEqual(neu.map((_, i) => i + 1));
    // Normales Bearbeiten ändert die Nummer nicht
    const { id: _i, elternIds: _e, partnerId: _p, geaendertAm: _a, geaendertVon: _v, reihenfolge: _r, ...daten } = await finde(editor, neu[0]);
    expect((await editor.put(`/personen/${neu[0]}`, { ...daten, reihenfolge: 99 })).status).toBe(200);
    expect((await finde(editor, neu[0])).reihenfolge).toBe(1);
  });

  it('Profilbild: veraltete Foto-Adresse aus einem Formular überschreibt das neue Foto nicht', async () => {
    const erstes = (await editor.hochladen('/personen/3/foto', PNG, 'a.png')).json;
    const zweites = (await editor.hochladen('/personen/3/foto', PNG, 'b.png')).json; // ersetzt und löscht das erste
    const p = await finde(editor, '3');
    const { id: _id, elternIds: _e, partnerId: _p, geaendertAm: _a, geaendertVon: _v, ...daten } = p;
    expect((await editor.put('/personen/3', { ...daten, fotoUrl: erstes.url })).status).toBe(200);
    expect((await finde(editor, '3')).fotoUrl).toBe(zweites.url);
  });

  it('eigene Daten: Profil und eigene Adresse änderbar, Sterbeort bleibt gesperrt', async () => {
    expect((await admin.put('/personen/4', { vorname: 'Farrukh', nachname: 'Karimov', geschlecht: 'maennlich',
      geburtsdatum: '2004-02-17', profil: { sterbeort: 'nirgends' } })).status).toBe(200);
    const r = await leser.put('/ich/person', { vorname: 'Farrukh', nachname: 'Karimov', adresse: 'Мой адрес',
      profil: { hobbys: ['Футбол'], sterbeort: 'Попытка' } });
    expect(r.status).toBe(200);
    const ich = await finde(admin, '4');
    expect(ich.profil).toEqual({ hobbys: ['Футбол'], sterbeort: 'nirgends' });
    expect(ich.adresse).toBe('Мой адрес');
    // ohne Freigabe: der Benutzer selbst und der Admin sehen sie, andere nicht
    expect((await finde(leser, '4')).adresse).toBe('Мой адрес');
    expect((await finde(editor, '4')).adresse).toBeUndefined();
    // Freigabe einschalten
    expect((await leser.put('/ich/person', { vorname: 'Farrukh', nachname: 'Karimov', adresse: 'Мой адрес',
      adresseOeffentlich: true, profil: { hobbys: ['Футбол'] } })).status).toBe(200);
    expect((await finde(editor, '4')).adresse).toBe('Мой адрес');
  });

  it('Zertifikat-Foto: nur Archiv-Einträge der eigenen Person, Verweis verschwindet beim Löschen', async () => {
    const bild = (await editor.hochladen('/personen/3/medien?kategorie=zertifikate', PNG, 'cert.png')).json;
    expect(bild.kategorie).toBe('zertifikate');
    const fremd = (await editor.hochladen('/personen/5/medien?kategorie=zertifikate', PNG, 'fremd.png')).json;
    const bildung = [
      { art: 'onlinekurs', einrichtung: 'Coursera', bildId: bild.id },
      { art: 'zertifikat', einrichtung: 'IELTS', bildId: fremd.id },
    ];
    expect((await editor.put('/personen/3', { ...basisDaten, profil: { bildung } })).status).toBe(200);
    expect((await finde(editor, '3')).profil.bildung).toEqual([
      { art: 'onlinekurs', einrichtung: 'Coursera', bildId: bild.id },
      { art: 'zertifikat', einrichtung: 'IELTS' }, // fremdes Bild entfernt
    ]);
    expect((await editor.put('/personen/3', { ...basisDaten, profil: { bildung: [{ art: 'zertifikat', einrichtung: 'X', bildId: '../x' }] } })).status).toBe(400);
    expect((await editor.delete(`/medien/${bild.id}`)).status).toBe(200);
    expect((await finde(editor, '3')).profil.bildung[0]).toEqual({ art: 'onlinekurs', einrichtung: 'Coursera' });
  });

  it('Archiv bleibt nach Export/Import erhalten; beim Löschen der Person verschwinden die Dateien', async () => {
    expect((await admin.post('/import', (await admin.get('/export')).json)).status).toBe(200);
    expect((await leser.roh(`/medien/${mediumId}`)).status).toBe(200);
    expect((await editor.post('/personen', person('t1', 'Временный'))).status).toBe(201);
    const m = (await editor.hochladen('/personen/t1/medien?kategorie=dokumente', PDF, 'a.pdf')).json;
    expect((await editor.delete('/personen/t1')).status).toBe(200);
    expect((await editor.roh(`/medien/${m.id}`)).status).toBe(404);
  });
});

describe('Daten gehen nicht verloren', () => {
  it('nach einem Neustart (Datenbank neu geöffnet) sind alle Änderungen da', async () => {
    const vorher = (await admin.get('/personen')).json;
    db.schliessen();
    const nachher = (await admin.get('/personen')).json;
    expect(nachher).toEqual(vorher);
    expect(nachher.some((p: any) => p.id === 'k1')).toBe(true);
  });

  it('Anmeldung überlebt den Neustart', async () => {
    db.schliessen();
    expect((await editor.get('/personen')).status).toBe(200);
  });
});

describe('Import, Export und Sicherungen', () => {
  it('Import mit Kreis (eigener Vorfahre) wird abgelehnt', async () => {
    const r = await admin.post('/import', [person('a', 'A', { elternIds: ['b'] }), person('b', 'B', { elternIds: ['a'] })]);
    expect(r.status).toBe(400);
  });

  it('Export -> Import ergibt denselben Stammbaum', async () => {
    const vorher = (await admin.get('/personen')).json as any[];
    const exportiert = (await admin.get('/export?format=json')).json;
    expect(exportiert.anzahl).toBe(vorher.length);
    expect((await admin.post('/import', exportiert)).status).toBe(200);
    const nachher = (await admin.get('/personen')).json as any[];
    const kern = (l: any[]) => l.map(({ geaendertAm, geaendertVon, ...rest }) => rest);
    expect(kern(nachher)).toEqual(kern(vorher));
  });

  it('Wiederherstellen ändert keine Benutzerkonten', async () => {
    const backup = (await admin.post('/backups')).json;
    expect((await admin.post(`/backups/${backup.name}/wiederherstellen`)).status).toBe(200);
    expect((await leser.get('/personen')).status).toBe(200);
  });

  it('Pfad-Tricks bei Sicherungen werden abgewehrt', async () => {
    expect((await admin.get('/backups/..%2F..%2Fetc%2Fpasswd')).status).toBe(404);
    expect((await admin.delete('/backups/..%2Ffamilie.db')).status).toBe(404);
  });
});

describe('Benutzerverwaltung', () => {
  const idVon = async (name: string) =>
    ((await admin.get('/benutzer')).json as { id: number; benutzername: string }[]).find(b => b.benutzername === name)!.id;

  it('neue Benutzer ohne Rollenangabe bekommen "Только просмотр"', async () => {
    const r = await admin.post('/benutzer', { benutzername: 'neuling', passwort: 'passwort9' });
    expect(r.status).toBe(201);
    expect(r.json.rolle).toBe('leser');
  });

  it('Liste zeigt aktive Sitzungen', async () => {
    const liste = (await admin.get('/benutzer')).json as { benutzername: string; sitzungen: number }[];
    expect(liste.find(b => b.benutzername === 'admin')!.sitzungen).toBeGreaterThan(0);
  });

  it('gesperrter Benutzer wird sofort abgemeldet und kann sich nicht anmelden', async () => {
    const id = await idVon('redakteur');
    expect((await admin.put(`/benutzer/${id}`, { gesperrt: true })).status).toBe(200);
    expect((await editor.get('/personen')).status).toBe(401);
    const s = new Sitzung();
    const r = await s.post('/auth/anmelden', { benutzername: 'redakteur', passwort: 'passwort1' });
    expect(r.status).toBe(409);
    expect(r.json.fehler).toContain('заблокирована');
  });

  it('entsperrter Benutzer kann sich wieder anmelden', async () => {
    const id = await idVon('redakteur');
    expect((await admin.put(`/benutzer/${id}`, { gesperrt: false })).status).toBe(200);
    expect((await editor.post('/auth/anmelden', { benutzername: 'redakteur', passwort: 'passwort1' })).status).toBe(200);
  });

  it('Admin kann alle Sitzungen eines Benutzers beenden', async () => {
    const id = await idVon('redakteur');
    const r = await admin.post(`/benutzer/${id}/abmelden`);
    expect(r.status).toBe(200);
    expect(r.json.anzahl).toBeGreaterThan(0);
    expect((await editor.get('/personen')).status).toBe(401);
    expect((await editor.post('/auth/anmelden', { benutzername: 'redakteur', passwort: 'passwort1' })).status).toBe(200);
  });

  it('Admin kann sich nicht selbst sperren', async () => {
    const ich = (await admin.get('/auth/status')).json.benutzer;
    expect((await admin.put(`/benutzer/${ich.id}`, { gesperrt: true })).status).toBe(409);
  });

  it('Protokoll hält fest, wer was getan hat', async () => {
    const eintraege = (await admin.get('/protokoll')).json as { aktion: string; benutzername?: string; details?: string }[];
    expect(eintraege.some(e => e.aktion === 'person-angelegt' && e.benutzername === 'redakteur' && e.details === 'Kind Test')).toBe(true);
    expect(eintraege.some(e => e.aktion === 'person-geloescht' && e.details === 'Ehemann Test')).toBe(true);
    expect(eintraege.some(e => e.aktion === 'anmeldung-fehlgeschlagen')).toBe(true);
    expect(eintraege.some(e => e.aktion === 'benutzer-geaendert' && e.details?.includes('заблокирован'))).toBe(true);
    const id = await idVon('redakteur');
    const nurRedakteur = (await admin.get(`/protokoll?benutzer=${id}`)).json as { benutzername: string }[];
    expect(nurRedakteur.length).toBeGreaterThan(0);
    expect(nurRedakteur.every(e => e.benutzername === 'redakteur')).toBe(true);
  });

  it('letzter Administrator kann sich nicht selbst löschen oder herabstufen', async () => {
    const ich = (await admin.get('/auth/status')).json.benutzer;
    expect((await admin.delete(`/benutzer/${ich.id}`)).status).toBe(409);
    expect((await admin.put(`/benutzer/${ich.id}`, { rolle: 'leser' })).status).toBe(409);
  });

  it('Passwort-Reset beendet die Sitzungen des Benutzers', async () => {
    const liste = (await admin.get('/benutzer')).json as { id: number; benutzername: string }[];
    const l = liste.find(b => b.benutzername === 'leser')!;
    expect((await admin.put(`/benutzer/${l.id}`, { passwort: 'neuesPasswort' })).status).toBe(200);
    expect((await leser.get('/personen')).status).toBe(401);
  });

  it('Zurücksetzen lädt wieder die eine Beispielperson', async () => {
    expect((await admin.post('/reset')).status).toBe(200);
    const personen = (await admin.get('/personen')).json;
    expect(personen.map((p: { vorname: string }) => p.vorname)).toEqual(['Алӣ']);
  });

  it('Abmelden macht die Sitzung ungültig', async () => {
    const alt = editor.cookie;
    expect((await editor.post('/auth/abmelden')).status).toBe(200);
    const s = new Sitzung();
    s.cookie = alt;
    expect((await s.get('/personen')).status).toBe(401);
    expect((await s.get('/auth/status')).json.benutzer).toBeNull();
  });

  it('Familiendaten werden nicht im Browser-Cache gespeichert', async () => {
    const r = await fetch(basis + '/auth/status');
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});
