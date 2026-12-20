# CloFit web app

Frontend of CloFit, the try-on app: one full-body photo, dressed by AI in the chosen garment and shown in 360°. Angular 22,
MediaPipe (photo checks and cut-outs, on the phone), three.js (the 3D preview). All AI runs on the API server; the app never calls an AI service. No live camera.
The API is in the separate `clofit-api` repository.

- **At home:** add a clothing photo. The phone cuts out the clothing and removes faces, skin and hair; only that cut-out goes to the server. Then see it on a photo of yourself, dressed by AI and shown in 360°, and save looks.
- **In a shop:** open the rack from its QR code, ask the helper, try items on, and send an order request. No account needed.
- **Shop owners:** answer order requests, add items, print and replace the QR code, and run a shop tablet (forgets the shopper after 90 s idle).
- Snapshots save only to the phone, and there are no sharing buttons. Adults only. `/privacy` has the privacy policy; fill in its bracketed parts before launch.

## Run it on your computer

```
npm install
npm start           # http://localhost:4200, using the API at http://localhost:3000 (run `npm run demo` in clofit-api)
```

Local settings are in `src/environments/environment.ts`.

## Trying clothes on

There is no live camera anywhere in the app (the page's Permissions-Policy is `camera=()`). The shopper takes one full-body
photo with the phone's camera app, or picks one (`src/app/spin/look-maker.ts`):

1. MediaPipe checks on the phone that a whole person is in it (`spin/pose.ts`).
2. The photo goes to the API as a try-on job (`POST /v1/tryon/jobs`); the app follows the job and shows its place in the
   queue. The server's AI provider dresses the photo. That realistic front picture is the result.
3. MediaPipe lifts the dressed person off the background on the phone, and a second job makes a rough 3D preview,
   turned with a finger (`spin/model-viewer.ts`) and labelled "Approximate 3D": the sides and back are estimates.
4. Once both are on the phone, the app deletes them from the server; leaving the page deletes any job still running.

The photo is kept in memory for the visit, so other garments need no new photo. Items need a garment photo (`hasPhoto`),
which the shop's "Add an item" sends. `core/no-direct-ai.spec.ts` fails the tests if code ever calls an AI service or a
live camera directly.

## Settings for a production build

`npm run build` writes `src/environments/environment.prod.ts` from these environment variables (Render's settings):

| Name | What to put |
|---|---|
| `API_BASE` | Main API: `https://clofit.duckdns.org` (AWS) |
| `API_BACKUP` | Backup API: `https://clofit-api.onrender.com` (Render), used when the main one can't be reached |
| `CONSENT_VERSION` | Same as the API's, e.g. `2026-12-19` |

`npm run build:prod` only refuses to build when the API addresses are missing or not https.

## Deploy on Render

Render → New → Blueprint → this repository. `render.yaml` sets up the static site, the page routing and the security headers
(Content-Security-Policy, a Permissions-Policy with the camera off, HSTS). The live site was made by hand, so its headers are set in Render's dashboard: keep them in step with `render.yaml`.

If something on a phone doesn't load, open the browser console: each "Refused to" line names a host to add to the policy.

## How the two API servers work

`src/app/core/api-hosts.ts`: the app uses AWS while it answers. When AWS can't be reached, takes more than 10 s to start answering,
or its proxy answers 502, 503 or 504, the app uses Render for one minute, then tries AWS again.
Reads, logging in, reading a clothing photo and order requests (which carry a requestId) move over by themselves.
Other changes are never sent twice: the user sees "Could not reach the server. Try again." and the next tap goes to Render.

## Checks

```
npm test            # 25 tests: 3D view, cut-out, cloth maker, API server failover, privacy guard
npm run build
```

GitHub Actions runs both plus `npm audit` on every push.
