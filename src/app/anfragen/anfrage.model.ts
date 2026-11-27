export type AnfrageArt = 'verknuepfung' | 'aufnahme';
export type AnfrageStatus = 'offen' | 'bestaetigt' | 'abgelehnt' | 'erledigt';

/** Anfrage eines Benutzers an den Administrator ("Это я" oder "Меня нет в дереве"). */
export interface Anfrage {
  id: number;
  art: AnfrageArt;
  status: AnfrageStatus;
  benutzerId: number;
  benutzername: string;
  anzeigename: string;
  personId?: string;
  personName?: string;
  personJahre?: string;
  nachricht?: string;
  antwort?: string;
  erstelltAm: string;
  bearbeitetAm?: string;
  bearbeitetVon?: string;
}

export const STATUS_TEXT: Record<AnfrageStatus, string> = {
  offen: 'Ожидает',
  bestaetigt: 'Подтверждено',
  abgelehnt: 'Отклонено',
  erledigt: 'Выполнено',
};
