import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { FamilyService } from './family.service';
import { Person } from './person.model';

export interface BackupInfo {
  name: string;
  art: 'manuell' | 'auto' | 'vor-import' | 'vor-reset' | 'vor-wiederherstellung';
  erstelltAm: string;
  groesse: number;
  anzahlPersonen: number;
}

/** Export, Import und Sicherungskopien über die Server-API. */
@Injectable({ providedIn: 'root' })
export class DatenService {
  private readonly http = inject(HttpClient);
  private readonly family = inject(FamilyService);

  /** Vollständige Kopie als JSON (nur Administratoren). */
  exportUrl(): string {
    return '/api/export';
  }

  backupDownloadUrl(name: string): string {
    return `/api/backups/${encodeURIComponent(name)}`;
  }

  /** Datei (eigener JSON-Export) einlesen und den gesamten Bestand ersetzen. */
  async importieren(datei: File): Promise<number> {
    let inhalt: unknown;
    try {
      inhalt = JSON.parse(await datei.text());
    } catch {
      throw new Error('Файл не является корректным JSON');
    }
    return this.personenImportieren(inhalt);
  }

  async personenImportieren(inhalt: unknown | Person[]): Promise<number> {
    const r = await firstValueFrom(this.http.post<{ anzahl: number }>('/api/import', inhalt));
    await this.family.neuLaden();
    return r.anzahl;
  }

  async aufStartdatenZuruecksetzen(): Promise<void> {
    await firstValueFrom(this.http.post('/api/reset', {}));
    await this.family.neuLaden();
  }

  backups(): Promise<BackupInfo[]> {
    return firstValueFrom(this.http.get<BackupInfo[]>('/api/backups'));
  }

  backupErstellen(): Promise<BackupInfo> {
    return firstValueFrom(this.http.post<BackupInfo>('/api/backups', {}));
  }

  async backupWiederherstellen(name: string): Promise<void> {
    await firstValueFrom(this.http.post(`/api/backups/${encodeURIComponent(name)}/wiederherstellen`, {}));
    await this.family.neuLaden();
  }

  async backupLoeschen(name: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/backups/${encodeURIComponent(name)}`));
  }
}
