import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { MIRROR_BACKEND } from './mirror/mirror-backend';
import { createMirrorBackend } from './mirror/engine';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    { provide: MIRROR_BACKEND, useFactory: createMirrorBackend },
  ],
};
