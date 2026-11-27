import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { tap } from 'rxjs';

/**
 * Für alle Anfragen an /api:
 *  - Schutz-Header mitsenden (der Server lehnt ändernde Anfragen ohne ihn ab – CSRF-Schutz)
 *  - Bei abgelaufener Anmeldung (401) zur Anmeldeseite wechseln
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);
  return next(req.clone({ setHeaders: { 'X-FamilyBaum': '1' } })).pipe(
    tap({
      error: (e: unknown) => {
        const istAnmeldung = req.url.startsWith('/api/auth/');
        if (e instanceof HttpErrorResponse && e.status === 401 && !istAnmeldung && location.pathname !== '/login') {
          location.assign('/login');
        }
      },
    }),
  );
};
