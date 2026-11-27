import { ApplicationConfig } from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { apiInterceptor } from './auth/api.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    // Routen-Parameter (z.B. /person/:id) direkt als Komponenten-Inputs
    // Beim Seitenwechsel oben beginnen (sonst bleibt die Scroll-Position der langen Profilseite stehen)
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    provideHttpClient(withFetch(), withInterceptors([apiInterceptor])),
  ],
};
