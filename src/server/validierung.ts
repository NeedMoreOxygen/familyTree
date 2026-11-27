import {
  BildungsArt, BildungsEintrag, Familienstand, Person, PersonDaten, Profil, PROFIL_LISTEN, PROFIL_TEXTE, Taetigkeit,
} from '../app/features/family-tree/person.model';
import { findeZyklus, istErlaubteFotoUrl } from '../app/features/family-tree/regeln';
import { UngueltigeDaten } from './fehler';

export { UngueltigeDaten };

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXT = 100;
const MAX_BIOGRAFIE = 20_000;
const MAX_KURZBIO = 1_000;
const MAX_LISTE = 100;
const MAX_EINTRAEGE = 50;
const ZEITPUNKT = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
const FAMILIENSTAENDE: Familienstand[] = ['ledig', 'verheiratet', 'geschieden', 'verwitwet', 'partnerschaft'];
const BILDUNGSARTEN: BildungsArt[] = ['kindergarten', 'schule', 'universitaet', 'master', 'sprachkurs', 'onlinekurs', 'zertifikat'];

const FELDNAMEN: Record<string, string> = {
  vorname: 'Имя', nachname: 'Фамилия', geburtsdatum: 'Дата рождения', sterbedatum: 'Дата смерти',
  geburtsort: 'Место рождения', beruf: 'Профессия', biografie: 'Биография', fotoUrl: 'Фото',
  id: 'ID', partnerId: 'Супруг(а)', elternIds: 'Родители', adresse: 'Адрес',
  zweiterVorname: 'Второе имя', geburtsland: 'Страна рождения', nationalitaet: 'Национальность',
  staatsangehoerigkeit: 'Гражданство', muttersprache: 'Родной язык', wohnort: 'Место жительства',
  sterbeort: 'Место смерти', vaterName: 'Отец', mutterName: 'Мать', kurzbiografie: 'Краткая биография',
  einrichtung: 'Название', arbeitgeber: 'Работодатель', von: 'С', bis: 'По',
};
const name = (feld: string) => FELDNAMEN[feld] ?? feld;

function text(wert: unknown, feld: string, max = MAX_TEXT, pflicht = false): string | undefined {
  if (wert === undefined || wert === null || wert === '') {
    if (pflicht) throw new UngueltigeDaten(`Поле «${name(feld)}» обязательно`);
    return undefined;
  }
  if (typeof wert !== 'string') throw new UngueltigeDaten(`Поле «${name(feld)}» должно быть текстом`);
  const t = wert.trim();
  if (pflicht && !t) throw new UngueltigeDaten(`Поле «${name(feld)}» обязательно`);
  if (t.length > max) throw new UngueltigeDaten(`Поле «${name(feld)}» слишком длинное (макс. ${max} символов)`);
  return t || undefined;
}

function datum(wert: unknown, feld: string): string | undefined {
  const t = text(wert, feld);
  if (t === undefined) return undefined;
  const [j, m, d] = t.split('-').map(Number);
  const echt = new Date(Date.UTC(j, m - 1, d));
  if (!DATUM.test(t) || echt.getUTCMonth() !== m - 1 || echt.getUTCDate() !== d || j < 1000) {
    throw new UngueltigeDaten(`Поле «${name(feld)}»: неверная дата`);
  }
  if (t > new Date().toISOString().slice(0, 10)) throw new UngueltigeDaten(`Поле «${name(feld)}»: дата в будущем`);
  return t;
}

function id(wert: unknown, feld: string): string {
  const t = text(wert, feld, 100, true)!;
  if (!/^[\w-]+$/.test(t)) throw new UngueltigeDaten(`Поле «${name(feld)}»: неверный идентификатор`);
  return t;
}

function liste(wert: unknown, feld: string): string[] | undefined {
  if (wert === undefined || wert === null) return undefined;
  if (!Array.isArray(wert)) throw new UngueltigeDaten(`Поле «${name(feld)}» должно быть списком`);
  if (wert.length > MAX_LISTE) throw new UngueltigeDaten(`Поле «${name(feld)}»: слишком много записей`);
  const werte = [...new Set(wert.map(w => text(w, feld)).filter((w): w is string => !!w))];
  return werte.length ? werte : undefined;
}

function zeitpunkt(wert: unknown, feld: string): string | undefined {
  const t = text(wert, feld, 7);
  if (t !== undefined && !ZEITPUNKT.test(t)) throw new UngueltigeDaten(`Поле «${name(feld)}»: укажите год (ГГГГ) или месяц и год`);
  return t;
}

function objekt(wert: unknown, was: string): Record<string, unknown> {
  if (!wert || typeof wert !== 'object' || Array.isArray(wert)) throw new UngueltigeDaten(`Неверные данные: ${was}`);
  return wert as Record<string, unknown>;
}

function ohneLeere<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== false)) as T;
}

function medienId(wert: unknown): string | undefined {
  const t = text(wert, 'bildId', 100);
  if (t !== undefined && !/^[\w-]+$/.test(t)) throw new UngueltigeDaten('Неверная ссылка на фото сертификата');
  return t;
}

function pruefeBildung(wert: unknown): BildungsEintrag[] | undefined {
  if (wert === undefined || wert === null) return undefined;
  if (!Array.isArray(wert) || wert.length > MAX_EINTRAEGE) throw new UngueltigeDaten('Образование: неверный список');
  const liste = wert.map((w, i) => {
    const b = objekt(w, `образование №${i + 1}`);
    if (!BILDUNGSARTEN.includes(b['art'] as BildungsArt)) throw new UngueltigeDaten(`Образование №${i + 1}: неизвестный вид`);
    const eintrag: BildungsEintrag = ohneLeere({
      art: b['art'] as BildungsArt,
      einrichtung: text(b['einrichtung'], 'einrichtung', MAX_TEXT * 2)!,
      fach: text(b['fach'], 'fach'),
      ort: text(b['ort'], 'ort'),
      von: zeitpunkt(b['von'], 'von'),
      bis: zeitpunkt(b['bis'], 'bis'),
      abschluss: text(b['abschluss'], 'abschluss'),
      bildId: medienId(b['bildId']),
    });
    if (eintrag.von && eintrag.bis && eintrag.bis < eintrag.von) throw new UngueltigeDaten(`Образование «${eintrag.einrichtung ?? ''}»: «по» раньше, чем «с»`);
    return eintrag;
  }).filter(e => e.einrichtung);
  return liste.length ? liste : undefined;
}

function pruefeTaetigkeiten(wert: unknown): Taetigkeit[] | undefined {
  if (wert === undefined || wert === null) return undefined;
  if (!Array.isArray(wert) || wert.length > MAX_EINTRAEGE) throw new UngueltigeDaten('Карьера: неверный список');
  const liste = wert.map((w, i) => {
    const t = objekt(w, `место работы №${i + 1}`);
    const aktuell = t['aktuell'] === true;
    const eintrag: Taetigkeit = ohneLeere({
      arbeitgeber: text(t['arbeitgeber'], 'arbeitgeber', MAX_TEXT * 2)!,
      position: text(t['position'], 'position'),
      ort: text(t['ort'], 'ort'),
      von: zeitpunkt(t['von'], 'von'),
      bis: aktuell ? undefined : zeitpunkt(t['bis'], 'bis'),
      aktuell: aktuell || undefined,
      beschreibung: text(t['beschreibung'], 'beschreibung', 2000),
    });
    if (eintrag.von && eintrag.bis && eintrag.bis < eintrag.von) throw new UngueltigeDaten(`Работа «${eintrag.arbeitgeber ?? ''}»: «по» раньше, чем «с»`);
    return eintrag;
  }).filter(e => e.arbeitgeber);
  return liste.length ? liste : undefined;
}

/** Prüft das ausführliche Profil; unbekannte Felder werden verworfen, leere entfernt. */
export function pruefeProfil(wert: unknown): Profil | undefined {
  if (wert === undefined || wert === null) return undefined;
  const p = objekt(wert, 'профиль');
  const profil: Profil = {};
  for (const feld of PROFIL_TEXTE) profil[feld] = text(p[feld], feld);
  for (const feld of PROFIL_LISTEN) profil[feld] = liste(p[feld], feld);
  if (p['familienstand'] !== undefined && p['familienstand'] !== null && p['familienstand'] !== '') {
    if (!FAMILIENSTAENDE.includes(p['familienstand'] as Familienstand)) throw new UngueltigeDaten('Неизвестное семейное положение');
    profil.familienstand = p['familienstand'] as Familienstand;
  }
  profil.bildung = pruefeBildung(p['bildung']);
  profil.taetigkeiten = pruefeTaetigkeiten(p['taetigkeiten']);
  profil.kurzbiografie = text(p['kurzbiografie'], 'kurzbiografie', MAX_KURZBIO);
  const sauber = ohneLeere(profil);
  return Object.keys(sauber).length ? sauber : undefined;
}

export interface PruefOptionen {
  /** Geburtsdatum verpflichtend (Standard). Nicht beim Import alter Daten und bei eigenen Daten (dort gesperrt). */
  geburtsdatumPflicht?: boolean;
}

export function pruefeDaten(body: unknown, optionen: PruefOptionen = {}): PersonDaten {
  if (!body || typeof body !== 'object') throw new UngueltigeDaten('Нет данных');
  const b = body as Record<string, unknown>;
  if (b['geschlecht'] !== 'maennlich' && b['geschlecht'] !== 'weiblich') {
    throw new UngueltigeDaten('Укажите пол');
  }
  const fotoUrl = text(b['fotoUrl'], 'fotoUrl', 2000);
  if (fotoUrl && !istErlaubteFotoUrl(fotoUrl)) {
    throw new UngueltigeDaten('Фото: допускается путь «/images/...» или адрес http(s)://');
  }
  const daten: PersonDaten = {
    vorname: text(b['vorname'], 'vorname', MAX_TEXT, true)!,
    nachname: text(b['nachname'], 'nachname') ?? '',
    geschlecht: b['geschlecht'],
    geburtsdatum: datum(b['geburtsdatum'], 'geburtsdatum'),
    verstorben: b['verstorben'] === true || undefined,
    sterbedatum: datum(b['sterbedatum'], 'sterbedatum'),
    geburtsort: text(b['geburtsort'], 'geburtsort'),
    beruf: text(b['beruf'], 'beruf'),
    biografie: text(b['biografie'], 'biografie', MAX_BIOGRAFIE),
    fotoUrl,
    profil: pruefeProfil(b['profil']),
    adresse: text(b['adresse'], 'adresse', 300),
    adresseOeffentlich: b['adresseOeffentlich'] === true || undefined,
  };
  if ((optionen.geburtsdatumPflicht ?? true) && !daten.geburtsdatum) {
    throw new UngueltigeDaten('Поле «Дата рождения» обязательно');
  }
  if (daten.sterbedatum) daten.verstorben = true;
  if (daten.geburtsdatum && daten.sterbedatum && daten.sterbedatum < daten.geburtsdatum) {
    throw new UngueltigeDaten('Дата смерти не может быть раньше даты рождения');
  }
  return daten;
}

export function pruefePerson(body: unknown, optionen: PruefOptionen = {}): Person {
  const daten = pruefeDaten(body, optionen);
  const b = body as Record<string, unknown>;
  const elternIds = b['elternIds'] ?? [];
  if (!Array.isArray(elternIds) || elternIds.length > 2) throw new UngueltigeDaten('Не более двух родителей');
  const person: Person = {
    ...daten,
    id: id(b['id'], 'id'),
    partnerId: b['partnerId'] ? id(b['partnerId'], 'partnerId') : undefined,
    elternIds: [...new Set(elternIds.map(e => id(e, 'elternIds')))],
  };
  if (b['reihenfolge'] !== undefined && b['reihenfolge'] !== null) {
    const r = b['reihenfolge'];
    if (typeof r !== 'number' || !Number.isInteger(r) || r < 1 || r > 999) throw new UngueltigeDaten('Неверный номер ребёнка');
    person.reihenfolge = r;
  }
  if (person.elternIds.includes(person.id) || person.partnerId === person.id) {
    throw new UngueltigeDaten('Человек не может быть своим родителем или супругом');
  }
  return person;
}

/**
 * Prüft eine Import-Datei (eigener JSON-Export oder einfache Personen-Liste).
 * Verweise auf nicht vorhandene Personen werden entfernt, Partner werden beidseitig verknüpft,
 * Kreise in den Eltern-Beziehungen werden abgelehnt.
 */
export function pruefeImport(body: unknown): Person[] {
  const liste = Array.isArray(body) ? body : (body as { personen?: unknown })?.personen;
  if (!Array.isArray(liste)) throw new UngueltigeDaten('Файл не содержит списка людей');
  if (liste.length > 50_000) throw new UngueltigeDaten('Слишком много людей в файле');

  const personen = liste.map((p, i) => {
    try {
      return pruefePerson(p, { geburtsdatumPflicht: false }); // alte Daten ohne Geburtsdatum zulassen
    } catch (e) {
      throw new UngueltigeDaten(`Человек №${i + 1}: ${(e as Error).message}`);
    }
  });
  const ids = new Set<string>();
  for (const p of personen) {
    if (ids.has(p.id)) throw new UngueltigeDaten(`Повторяющийся ID: ${p.id}`);
    ids.add(p.id);
  }
  const nachId = new Map(personen.map(p => [p.id, p]));
  for (const p of personen) {
    p.elternIds = p.elternIds.filter(e => ids.has(e));
    if (p.partnerId && !ids.has(p.partnerId)) p.partnerId = undefined;
  }
  // Partner gegenseitig eintragen; widersprüchliche Angaben ablehnen
  for (const p of personen) {
    const partner = p.partnerId ? nachId.get(p.partnerId) : undefined;
    if (!partner) continue;
    if (!partner.partnerId) partner.partnerId = p.id;
    else if (partner.partnerId !== p.id) {
      throw new UngueltigeDaten(`Противоречивые данные о супругах: ${p.vorname}, ${partner.vorname}`);
    }
  }
  const kreis = findeZyklus(personen);
  if (kreis) {
    throw new UngueltigeDaten(`Ошибка в связях: ${nachId.get(kreis)?.vorname ?? kreis} оказывается своим собственным предком`);
  }
  return personen;
}
