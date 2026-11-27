import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Nur angemeldete Benutzer sehen den Stammbaum. */
export const angemeldetGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    return (await auth.pruefen()) ? true : router.parseUrl('/login');
  } catch {
    return router.parseUrl('/login');
  }
};

/** Wer schon angemeldet ist, braucht die Anmeldeseite nicht. */
export const abgemeldetGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    return (await auth.pruefen()) ? router.parseUrl('/') : true;
  } catch {
    return true; // Server nicht erreichbar -> Anmeldeseite zeigt den Fehler
  }
};

/** Nur Administratoren (z.B. Benutzerverwaltung). Der Server prüft zusätzlich jede Anfrage. */
export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    const benutzer = await auth.pruefen();
    if (!benutzer) return router.parseUrl('/login');
    return benutzer.rolle === 'admin' ? true : router.parseUrl('/');
  } catch {
    return router.parseUrl('/login');
  }
};
