import { HttpErrorResponse } from '@angular/common/http';

/** Verständliche Fehlermeldung aus einer Server-Antwort (der Server liefert { fehler: "…" }). */
export function fehlerText(e: unknown, standard: string): string {
  if (e instanceof HttpErrorResponse) {
    const serverText = (e.error as { fehler?: string } | null)?.fehler;
    if (e.status === 0) return `${standard}: сервер недоступен. Проверьте подключение.`;
    return serverText ? `${standard}: ${serverText}` : `${standard} (код ${e.status})`;
  }
  if (e instanceof Error) return `${standard}: ${e.message}`;
  return standard;
}
