import { Routes } from '@angular/router';

import { authGuard, guestGuard } from './core/auth/auth.guard';
import { dashboardViewMatcher } from './features/dashboard/dashboard-view';

export const routes: Routes = [
  {
    path: 'about',
    loadComponent: () =>
      import('./features/about/about.component').then((module) => module.AboutComponent),
  },
  {
    path: 'auth',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/auth.component').then((module) => module.AuthComponent),
  },
  {
    // One route for `/`, `/transactions`, `/analytics` and `/settings`, so switching views
    // keeps the dashboard component and its live Firestore streams alive.
    matcher: dashboardViewMatcher,
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/dashboard/dashboard.component').then(
        (module) => module.DashboardComponent,
      ),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
