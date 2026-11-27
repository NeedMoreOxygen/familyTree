import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Benutzer, Rolle } from './auth.service';

export type Aktion =
  | 'anmeldung' | 'anmeldung-fehlgeschlagen' | 'abmeldung' | 'passwort-geaendert'
  | 'person-angelegt' | 'person-geaendert' | 'person-geloescht' | 'partner-angelegt'
  | 'export' | 'import' | 'reset'
  | 'backup-erstellt' | 'backup-wiederhergestellt' | 'backup-geloescht'
  | 'benutzer-angelegt' | 'benutzer-geaendert' | 'benutzer-geloescht' | 'sitzungen-beendet'
  | 'verknuepfung-angefragt' | 'verknuepfung-bestaetigt' | 'verknuepfung-abgelehnt' | 'verknuepfung-geloest'
  | 'verknuepfung-gesetzt'
  | 'eltern-geaendert' | 'ehe-geaendert' | 'kinder-reihenfolge' | 'medium-hochgeladen' | 'medium-geloescht' | 'profilbild-geaendert'
  | 'aufnahme-angefragt' | 'aufnahme-erledigt' | 'aufnahme-abgelehnt' | 'eigene-daten-geaendert';

export interface ProtokollEintrag {
  id: number;
  zeit: string;
  benutzerId?: number;
  benutzername?: string;
  aktion: Aktion;
  details?: string;
}

export const AKTION_TEXT: Record<Aktion, string> = {
  'anmeldung': 'Вход в систему',
  'anmeldung-fehlgeschlagen': 'Неудачная попытка входа',
  'abmeldung': 'Выход из системы',
  'passwort-geaendert': 'Смена пароля',
  'person-angelegt': 'Добавлен человек',
  'person-geaendert': 'Изменены данные человека',
  'person-geloescht': 'Удалён человек',
  'partner-angelegt': 'Добавлен супруг(а)',
  'export': 'Экспорт данных',
  'import': 'Импорт данных',
  'reset': 'Сброс к начальным данным',
  'backup-erstellt': 'Создана резервная копия',
  'backup-wiederhergestellt': 'Восстановлена резервная копия',
  'backup-geloescht': 'Удалена резервная копия',
  'benutzer-angelegt': 'Создан пользователь',
  'benutzer-geaendert': 'Изменён пользователь',
  'benutzer-geloescht': 'Удалён пользователь',
  'sitzungen-beendet': 'Завершены сеансы',
  'verknuepfung-angefragt': 'Запрос «это я»',
  'verknuepfung-bestaetigt': 'Подтверждено «это я»',
  'verknuepfung-abgelehnt': 'Отклонён запрос «это я»',
  'verknuepfung-geloest': 'Связь с человеком снята',
  'verknuepfung-gesetzt': 'Администратор связал с человеком',
  'eltern-geaendert': 'Изменены родители',
  'ehe-geaendert': 'Изменён брак',
  'kinder-reihenfolge': 'Изменён порядок детей',
  'medium-hochgeladen': 'Загружен файл в архив',
  'medium-geloescht': 'Удалён файл из архива',
  'profilbild-geaendert': 'Изменено фото профиля',
  'aufnahme-angefragt': 'Сообщение «меня нет в дереве»',
  'aufnahme-erledigt': 'Сообщение обработано',
  'aufnahme-abgelehnt': 'Сообщение отклонено',
  'eigene-daten-geaendert': 'Изменены собственные данные',
};

/** Benutzerverwaltung (nur für Administratoren – der Server prüft das). */
@Injectable({ providedIn: 'root' })
export class BenutzerService {
  private readonly http = inject(HttpClient);

  liste(): Promise<Benutzer[]> {
    return firstValueFrom(this.http.get<Benutzer[]>('/api/benutzer'));
  }

  anlegen(daten: { benutzername: string; anzeigename: string; passwort: string; rolle: Rolle }): Promise<Benutzer> {
    return firstValueFrom(this.http.post<Benutzer>('/api/benutzer', daten));
  }

  aendern(id: number, daten: { rolle?: Rolle; passwort?: string; anzeigename?: string; gesperrt?: boolean }): Promise<Benutzer> {
    return firstValueFrom(this.http.put<Benutzer>(`/api/benutzer/${id}`, daten));
  }

  sitzungenBeenden(id: number): Promise<{ anzahl: number }> {
    return firstValueFrom(this.http.post<{ anzahl: number }>(`/api/benutzer/${id}/abmelden`, {}));
  }

  loeschen(id: number): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/benutzer/${id}`));
  }

  protokoll(benutzerId?: number): Promise<ProtokollEintrag[]> {
    const params: Record<string, string> = { limit: '500' };
    if (benutzerId) params['benutzer'] = String(benutzerId);
    return firstValueFrom(this.http.get<ProtokollEintrag[]>('/api/protokoll', { params }));
  }
}
