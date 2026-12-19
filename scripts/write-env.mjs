// Writes the app's settings from environment variables, so no tokens or ids live in Git.
//   node scripts/write-env.mjs            -> src/environments/environment.prod.ts (production build; Render's settings)
//   node scripts/write-env.mjs --strict   -> the same, but stops if the API address is missing or not https
//   node scripts/write-env.mjs --dev      -> src/environments/environment.local.ts (npm start, npm test),
//                                            reading web/.env if it exists. API defaults to http://localhost:3000.
//
//   API_BASE                  the main API server, e.g. https://clofit.duckdns.org (AWS)
//   API_BACKUP                optional backup used when the main one is unreachable, e.g. https://clofit-api.onrender.com
//   CONSENT_VERSION           must match the API's CONSENT_VERSION
//   Optional, for Snap's 3D Lenses. With all of them set the mirror uses Camera Kit; otherwise MediaPipe:
//   SNAP_API_TOKEN            Camera Kit production API token (public; limited to your domains by Snap)
//   SNAP_LENS_GROUP_ID
//   SNAP_REMOTE_API_SPEC_ID
//   SNAP_LENS_ID              one Lens with all four garments, or one Lens per shape:
//   SNAP_LENS_SHIRT, SNAP_LENS_KURTA, SNAP_LENS_DRESS, SNAP_LENS_TROUSERS
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const strict = process.argv.includes('--strict');
const dev = process.argv.includes('--dev');
const dotenv = fileURLToPath(new URL('../.env', import.meta.url));
if (dev && existsSync(dotenv)) process.loadEnvFile(dotenv);
const env = process.env;
if (dev && !env.API_BASE) env.API_BASE = 'http://localhost:3000';

const config = {
  apiBases: [env.API_BASE, env.API_BACKUP].filter(Boolean).map((u) => u.replace(/\/+$/, '')),
  consentVersion: env.CONSENT_VERSION ?? '2026-12-19',
  snap: {
    apiToken: env.SNAP_API_TOKEN ?? '',
    lensGroupId: env.SNAP_LENS_GROUP_ID ?? '',
    remoteApiSpecId: env.SNAP_REMOTE_API_SPEC_ID ?? '',
    lensIds: {
      // SNAP_LENS_ID: one Lens holding all four garments. A shape's own id, if set, wins.
      shirt: env.SNAP_LENS_SHIRT || env.SNAP_LENS_ID || '',
      kurta: env.SNAP_LENS_KURTA || env.SNAP_LENS_ID || '',
      dress: env.SNAP_LENS_DRESS || env.SNAP_LENS_ID || '',
      trousers: env.SNAP_LENS_TROUSERS || env.SNAP_LENS_ID || '',
    },
  },
  mediapipe: {
    wasmPath: '/mediapipe/wasm',
    segmenterModel:
      'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
    poseModel:
      'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
  },
};

const missing = [];
if (!dev && (!config.apiBases.length || !config.apiBases.every((u) => /^https:\/\//.test(u)))) missing.push('API_BASE (and API_BACKUP if set) as https:// addresses');
if (!config.apiBases.length) config.apiBases.push('');
// Snap is optional: without all of these the mirror uses MediaPipe body tracking instead.
const snapMissing = Object.entries({
  SNAP_API_TOKEN: config.snap.apiToken,
  SNAP_LENS_GROUP_ID: config.snap.lensGroupId,
  SNAP_REMOTE_API_SPEC_ID: config.snap.remoteApiSpecId,
  SNAP_LENS_SHIRT: config.snap.lensIds.shirt,
  SNAP_LENS_KURTA: config.snap.lensIds.kurta,
  SNAP_LENS_DRESS: config.snap.lensIds.dress,
  SNAP_LENS_TROUSERS: config.snap.lensIds.trousers,
})
  .filter(([, v]) => !v)
  .map(([k]) => k);
if (snapMissing.length && !dev) console.log(`Mirror engine: MediaPipe body tracking (Snap not used; missing ${snapMissing.join(', ')}).`);
else if (!dev) console.log('Mirror engine: Snap Camera Kit.');

if (missing.length && !dev) {
  const msg = `Production settings missing: ${missing.join(', ')}`;
  if (strict) {
    console.error(msg);
    process.exit(1);
  }
  console.warn(`${msg}\nBuilding anyway.`);
}

const out = fileURLToPath(new URL(`../src/environments/environment.${dev ? 'local' : 'prod'}.ts`, import.meta.url));
writeFileSync(out, `// Written by scripts/write-env.mjs. Do not edit or commit.\nexport const environment = ${JSON.stringify(config, null, 2)};\n`);
console.log(`Wrote ${out}${dev ? ` (Snap token ${config.snap.apiToken ? 'set' : 'not set'}, Lens group ${config.snap.lensGroupId ? 'set' : 'not set'})` : ''}`);
