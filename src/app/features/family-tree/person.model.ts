export type Geschlecht = 'maennlich' | 'weiblich';

/** Eine Person im Stammbaum. Beziehungen werden direkt an der Person gespeichert. */
export interface Person {
  id: string;
  vorname: string;
  nachname: string;
  geschlecht: Geschlecht;
  geburtsdatum?: string; // ISO: 'YYYY-MM-DD'
  verstorben?: boolean; // auch ohne bekanntes Sterbedatum
  sterbedatum?: string;
  geburtsort?: string;
  beruf?: string;
  biografie?: string;
  fotoUrl?: string;
  partnerId?: string;
  elternIds: string[];
  /**
   * Selbst gewählte Position unter den Geschwistern: 1 = ganz links, 2 = rechts daneben …
   * Ohne Angabe: nach den nummerierten Kindern, sortiert nach Geburtsdatum.
   */
  reihenfolge?: number;
  /** Ausführliches Profil (alles optional) */
  profil?: Profil;
  /** Aktuelle Adresse – sehen nur Admins, die Person selbst und (falls freigegeben) alle anderen */
  adresse?: string;
  /** Adresse für alle angemeldeten Benutzer sichtbar */
  adresseOeffentlich?: boolean;
  /** Nur lesend, vom Server gesetzt: letzte Änderung */
  geaendertAm?: string;
  geaendertVon?: string;
}

export type Familienstand = 'ledig' | 'verheiratet' | 'geschieden' | 'verwitwet' | 'partnerschaft';
export type BildungsArt = 'kindergarten' | 'schule' | 'universitaet' | 'master' | 'sprachkurs' | 'onlinekurs' | 'zertifikat';

/** Kindergarten, Schule, Universität, Kurs oder Zertifikat */
export interface BildungsEintrag {
  art: BildungsArt;
  /** Name der Einrichtung bzw. des Kurses/Zertifikats */
  einrichtung: string;
  fach?: string;
  ort?: string;
  /** Zeitpunkt 'JJJJ' oder 'JJJJ-MM' */
  von?: string;
  bis?: string;
  abschluss?: string;
  /** Foto/Scan des Zertifikats (Archiv-Eintrag dieser Person) */
  bildId?: string;
}

/** Berufliche Tätigkeit bei einem Arbeitgeber */
export interface Taetigkeit {
  arbeitgeber: string;
  position?: string;
  ort?: string;
  /** Zeitpunkt 'JJJJ' oder 'JJJJ-MM' */
  von?: string;
  bis?: string;
  /** Tätigkeit dauert noch an ("по настоящее время") */
  aktuell?: boolean;
  beschreibung?: string;
}

/** Listenfelder des Profils (jeweils mehrere kurze Einträge) */
export const PROFIL_LISTEN = [
  'faehigkeiten', 'weitereSprachen', 'erfolge', 'projekte', 'auszeichnungen',
  'lieblingsbeschaeftigungen', 'hobbys', 'lieblingsfarben', 'lieblingsgetraenke', 'lieblingsbuecher',
  'lieblingsfilme', 'lieblingssportarten', 'lieblingsessen', 'talente', 'traeume',
  'laender', 'staedte',
] as const;
export type ProfilListe = typeof PROFIL_LISTEN[number];

/** Einzelne Textfelder des Profils */
export const PROFIL_TEXTE = [
  'zweiterVorname', 'geburtsland', 'nationalitaet', 'staatsangehoerigkeit', 'muttersprache',
  'wohnort', 'sterbeort', 'vaterName', 'mutterName',
] as const;
export type ProfilText = typeof PROFIL_TEXTE[number];

export type Profil = Partial<Record<ProfilText, string>> & Partial<Record<ProfilListe, string[]>> & {
  familienstand?: Familienstand;
  bildung?: BildungsEintrag[];
  taetigkeiten?: Taetigkeit[];
  kurzbiografie?: string;
};

/** Felder, die im Formular bearbeitet werden können. */
export type PersonDaten = Omit<Person, 'id' | 'partnerId' | 'elternIds' | 'geaendertAm' | 'geaendertVon'>;
