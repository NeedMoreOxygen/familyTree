import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export type MedienKategorie = 'kinderfotos' | 'jugendfotos' | 'familienfotos' | 'hochzeitsfotos' | 'abschluesse' | 'zertifikate' | 'videos' | 'dokumente';

export const KATEGORIE_TEXT: Record<MedienKategorie, string> = {
  kinderfotos: 'Детские фото',
  jugendfotos: 'Юность',
  familienfotos: 'Семейные фото',
  hochzeitsfotos: 'Свадьба',
  abschluesse: 'Дипломы и аттестаты',
  zertifikate: 'Сертификаты',
  videos: 'Видео',
  dokumente: 'Документы',
};

export interface Medium {
  id: string;
  personId: string;
  kategorie: MedienKategorie;
  titel?: string;
  dateiname: string;
  mime: string;
  groesse: number;
  erstelltAm: string;
  hochgeladenVon?: string;
  url: string;
}

export const MAX_DATEI_BYTES = 50 * 1024 * 1024;

/** Archiv (Fotos, Videos, Dokumente) einer Person. */
@Injectable({ providedIn: 'root' })
export class MedienService {
  private readonly http = inject(HttpClient);

  liste(personId: string): Promise<Medium[]> {
    return firstValueFrom(this.http.get<Medium[]>(`/api/personen/${personId}/medien`));
  }

  hochladen(personId: string, datei: File, kategorie: MedienKategorie, titel: string): Promise<Medium> {
    return firstValueFrom(this.http.post<Medium>(`/api/personen/${personId}/medien`, datei, {
      params: { kategorie, titel },
      headers: { 'X-Dateiname': encodeURIComponent(datei.name), 'Content-Type': datei.type || 'application/octet-stream' },
    }));
  }

  loeschen(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/medien/${id}`));
  }
}
