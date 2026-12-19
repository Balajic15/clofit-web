# CloFit web app

Frontend of CloFit, the live try-on app: Angular 22 and MediaPipe (the live mirror and cut-outs, both on the phone).
Snap Camera Kit can take over the mirror once its four 3D garment Lenses exist.
The API is in the separate `clofit-api` repository.

- **At home:** add a clothing photo. The phone cuts out the clothing and removes faces, skin and hair; only that cut-out goes to the server. Then see it on yourself, live or on a photo, and save looks.
- **In a shop:** open the rack from its QR code, ask the helper, try items on, and send an order request. No account needed.
- **Shop owners:** answer order requests, add items, print and replace the QR code, and run a tablet mirror (raise a hand for the next item; resets after 60 s idle).
- Snapshots save only to the phone, and there are no sharing buttons. Adults only. `/privacy` has the privacy policy; fill in its bracketed parts before launch.

## Run it on your computer

```
npm install
npm start           # http://localhost:4200, using the API at http://localhost:3000 (run `npm run demo` in clofit-api)
```

Local settings are in `src/environments/environment.ts`.

## The mirror

Two engines draw the garment over the shopper (`src/app/mirror/`):

- **MediaPipe body tracking** (`body-backend.ts`, `garment-shape.ts`), used now. Google's pose model finds the body on the phone
  and the garment is painted over it in the shop's cloth: patterns at real size, chest prints once, and the real picture's
  folds and lighting blended in. Flat compared with a 3D Lens (no cloth swing, flat when turned sideways). Nothing leaves the phone.
- **Snap Camera Kit** (`snap-backend.ts`) with 3D Lenses built to `lens/contract.md`. Used only when the token, the Lens group
  and all four Lens ids are set (`engine.ts`). The consent screen, privacy page and Snap credit line follow the engine in use.

## Settings for a production build

`npm run build` writes `src/environments/environment.prod.ts` from these environment variables (Render's settings):

| Name | What to put |
|---|---|
| `API_BASE` | Main API: `https://clofit.duckdns.org` (AWS) |
| `API_BACKUP` | Backup API: `https://clofit-api.onrender.com` (Render), used when the main one can't be reached |
| `CONSENT_VERSION` | Same as the API's, e.g. `2026-12-19` |
| `SNAP_API_TOKEN` (optional, with the rest below) | https://camera-kit.snapchat.com → your app → API token (staging while testing, production after Snap approves) |
| `SNAP_LENS_GROUP_ID` | https://my-lenses.snapchat.com → your Lens group's id |
| `SNAP_LENS_SHIRT`, `SNAP_LENS_KURTA`, `SNAP_LENS_DRESS`, `SNAP_LENS_TROUSERS` | Each Lens's id, after publishing it from Lens Studio |
| `SNAP_REMOTE_API_SPEC_ID` | The Remote API spec with `get_cloth` and `report_status` (see `lens/contract.md`) |

The Snap values are optional: without all of them the mirror uses MediaPipe. The build log says which engine it picked.
`npm run build:prod` only refuses to build when the API addresses are missing or not https.

## Deploy on Render

Render → New → Blueprint → this repository. `render.yaml` sets up the static site, the page routing and the security headers
(Content-Security-Policy, camera-only Permissions-Policy, HSTS).

If something on a phone doesn't load, open the browser console: each "Refused to" line names a host to add to the policy.

## How the two API servers work

`src/app/core/api-hosts.ts`: the app uses AWS while it answers. When AWS can't be reached, takes more than 10 s to start answering,
or its proxy answers 502, 503 or 504, the app uses Render for one minute, then tries AWS again.
Reads, logging in, reading a clothing photo and order requests (which carry a requestId) move over by themselves.
Other changes are never sent twice: the user sees "Could not reach the server. Try again." and the next tap goes to Render.

## Checks

```
npm test            # 43 tests: mirror, garment shapes, engine choice, cut-out, cloth maker, raised hand, API server failover
npm run build
```

GitHub Actions runs both plus `npm audit` on every push.

## The Lenses

Optional. The four garment Lenses (shirt, kurta, dress, trousers) are built in Lens Studio to `lens/contract.md`;
`lens/LENS-STUDIO-GUIDE.md` is a beginner's walkthrough. The Lenses themselves are not in this repository.
