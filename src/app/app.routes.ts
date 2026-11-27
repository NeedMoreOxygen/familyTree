import { Routes } from '@angular/router';
import { TreePage } from './features/family-tree/tree-page/tree-page';
import { LoginPage } from './auth/login-page/login-page';
import { abgemeldetGuard, adminGuard, angemeldetGuard } from './auth/guards';

export const routes: Routes = [
  { path: '', component: TreePage, canActivate: [angemeldetGuard], title: 'Родовое дерево' },
  {
    path: 'verwaltung',
    // erst laden, wenn ein Admin die Seite öffnet
    loadComponent: () => import('./auth/verwaltung-page/verwaltung-page').then(m => m.VerwaltungPage),
    canActivate: [adminGuard],
    title: 'Пользователи – Родовое дерево',
  },
  {
    path: 'person/:id',
    // Vollständiges Profil einer Person (erst bei Bedarf geladen)
    loadComponent: () => import('./features/profil/profil-page/profil-page').then(m => m.ProfilPage),
    canActivate: [angemeldetGuard],
    canDeactivate: [(seite: { darfVerlassen(): boolean }) => seite.darfVerlassen()],
    title: 'Профиль – Родовое дерево',
  },
  { path: 'login', component: LoginPage, canActivate: [abgemeldetGuard], title: 'Вход – Родовое дерево' },
  { path: '**', redirectTo: '' },
];
