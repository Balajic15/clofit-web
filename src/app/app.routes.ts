import { inject } from '@angular/core';
import { Router, type CanActivateFn, type Routes } from '@angular/router';
import { ApiService } from './core/api.service';
import { AppState } from './core/state';

/** The camera opens only after the consent screen (Snap's terms) is accepted. */
const consentGuard: CanActivateFn = (_r, s) =>
  inject(AppState).consented() || inject(Router).createUrlTree(['/consent'], { queryParams: { next: s.url } });

const authGuard: CanActivateFn = (_r, s) =>
  inject(ApiService).loggedIn() || inject(Router).createUrlTree(['/login'], { queryParams: { next: s.url } });

const shopGuard: CanActivateFn = (_r, s) =>
  inject(ApiService).user()?.role === 'shop' || inject(Router).createUrlTree(['/login'], { queryParams: { role: 'shop', next: s.url } });

export const routes: Routes = [
  { path: '', title: 'Try clothes on, live', loadComponent: () => import('./home/start.page').then((m) => m.StartPage) },
  { path: 'scan', title: 'Scan a shop’s code', loadComponent: () => import('./home/scan.page').then((m) => m.ScanPage) },
  { path: 'consent', title: 'Before the camera', loadComponent: () => import('./home/consent.page').then((m) => m.ConsentPage) },
  { path: 'privacy', title: 'Privacy policy', loadComponent: () => import('./home/privacy.page').then((m) => m.PrivacyPage) },
  { path: 'login', title: 'Log in', loadComponent: () => import('./home/login.page').then((m) => m.LoginPage) },

  // At home
  { path: 'own', title: 'Your own cloth', canActivate: [authGuard], loadComponent: () => import('./home/own.page').then((m) => m.OwnPage) },
  { path: 'own/try', title: 'Your cloth on you', canActivate: [authGuard, consentGuard], loadComponent: () => import('./home/own-try.page').then((m) => m.OwnTryPage) },
  { path: 'looks', title: 'Saved looks', canActivate: [authGuard], loadComponent: () => import('./looks/looks.page').then((m) => m.LooksPage) },

  // In a shop, from its QR code
  { path: 'r/:token', title: 'Clothes list', loadComponent: () => import('./shop/rack.page').then((m) => m.RackPage) },
  { path: 'r/:token/try/:garmentId', title: 'Try on', canActivate: [consentGuard], loadComponent: () => import('./shop/try-on.page').then((m) => m.TryOnPage) },
  { path: 'r/:token/spin/:garmentId', title: '360° view', loadComponent: () => import('./spin/spin.page').then((m) => m.SpinPage) },
  { path: 'requests', title: 'My requests', loadComponent: () => import('./shop/requests.page').then((m) => m.RequestsPage) },

  // The shop's own tablet: hands-free, keeps nothing about customers
  { path: 'tablet/:token', title: 'Shop mirror', data: { tablet: true }, loadComponent: () => import('./shop/rack.page').then((m) => m.RackPage) },
  { path: 'tablet/:token/try/:garmentId', title: 'Shop mirror', data: { tablet: true }, canActivate: [consentGuard], loadComponent: () => import('./shop/try-on.page').then((m) => m.TryOnPage) },

  // For the shop owner
  { path: 'shop', title: 'Order requests', canActivate: [shopGuard], loadComponent: () => import('./shop/orders.page').then((m) => m.OrdersPage) },
  { path: 'shop/add', title: 'Add an item', canActivate: [shopGuard], loadComponent: () => import('./shop/add-item.page').then((m) => m.AddItemPage) },
  { path: 'shop/qr', title: 'Your shop’s code', canActivate: [shopGuard], loadComponent: () => import('./shop/qr.page').then((m) => m.QrPage) },

  { path: '**', redirectTo: '' },
];
