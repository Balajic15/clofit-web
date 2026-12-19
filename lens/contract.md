# Lens contract

One CloFit Lens holds all four garments (shirt, kurta, dress, trousers) and follows this contract.
Set its id as `SNAP_LENS_ID` (or one id per shape with `SNAP_LENS_SHIRT` and the others, if they are ever split).
The web app side lives in `web/src/app/mirror/` (`mirror.service.ts`, `snap-backend.ts`).

## Launch data

The app passes these `launchParams` with `session.applyLens(lens, { launchParams })`.
All values are short strings or numbers, well under Snap's 3 KB launch data limit.

| Name        | Type   | Values                                   | Notes |
|-------------|--------|------------------------------------------|-------|
| `shape`     | string | `shirt`, `kurta`, `dress`, `trousers`    | Which garment to show; hide the other three |
| `sleeve`    | string | `none`, `short`, `elbow`, `full`         | Only the options the shape supports are ever sent (see below) |
| `length`    | string | `waist`, `hip`, `knee`, `ankle`          | Where the hem falls |
| `leg`       | string | `straight`, `wide`                       | Trousers only; other shapes get `straight` and ignore it |
| `baseColor` | string | `#rrggbb`                                | The garment's main colour. Use it to tint the plain grey garment while the cloth loads, and if `get_cloth` fails |
| `surface`   | string | `plain`, `pattern`, `graphic`            | How to use the fabric picture (below) |
| `tileCm`    | number | `0` or centimetres                       | For `pattern`: how many cm of real cloth one tile covers, so the print shows at its real size. `0` otherwise |

Options per shape (the app moves anything else to the nearest of these):

| Shape    | Sleeves              | Lengths     | Moves like cloth           |
|----------|----------------------|-------------|----------------------------|
| shirt    | short, full          | hip         | Hem                        |
| kurta    | short, elbow, full   | hip, knee   | Everything below the waist |
| dress    | none, short          | knee, ankle | Skirt                      |
| trousers | none                 | ankle       | Lower leg on the wide version |

## Remote API

One Remote API spec, its id set in `web/src/environments/environment.ts` as `snap.remoteApiSpecId`.
Only the Lens can start a request, and the app answers it on the phone. Nothing goes to our server.

### `get_cloth` (endpoint id `get_cloth`)

- Parameters: none.
- Call it once after the Lens starts.
- Success: `status: success`, `body` = the fabric picture (WebP, JPEG or PNG, at most 512 × 512 and 150 KB),
  `metadata.mime` = its type.
- No cloth: `status: notFound`, empty body.
- The answer is always the fabric of the **latest** garment the app put on, never an older one.

How to use the picture:

- `plain`: the main colour. Apply the Lens's own weave and fold detail on top.
- `pattern`: a seamless tile. Repeat it across the garment's UVs so that one tile covers `tileCm` centimetres.
- `graphic`: one picture of the chest print. Place it once on the chest; fill the rest of the garment with `baseColor`.

**If `get_cloth` fails or times out, show a plain grey garment tinted with `baseColor`.** Never show nothing.

### `report_status` (endpoint id `report_status`)

- Parameters: `body` = `none` | `partial` | `full`.
- Send it when body tracking changes: `none` (nobody in view), `partial` (part of the body is out of frame), `full`.
- The app shows "Step back so your whole body shows" until it gets `full`.

## Each Lens must

- Bind the garment to Body Mesh so it changes size with the wearer.
- Run cloth simulation on low-detail meshes (only the parts in the table above).
- Hide garment parts behind the arms with a body-shaped mask.
- Draw detected hair over the collar.
- Match garment light to the camera picture, with soft shadow at the neck and under the arms.
- Stay under 8 MB.
- Pass the five moves (turn, raise both arms, cross arms, walk, sit) with three people of different builds.

## Building each Lens in Lens Studio

The app side, the Remote API spec and the Lens script are ready. The 3D garment is the hand-made part.

**Already set up (2026-12-19)**
- Camera Kit app `clofit` (id `61933f3a-01f9-40b7-93a3-1176db315ca6`), staging token on Render.
- Remote API spec "CloFit Cloth" (id `792d4ccc-26cd-427c-a22d-409c0bb1dcee`, approved; on Render as
  `SNAP_REMOTE_API_SPEC_ID`), Camera Kit, Custom Processor, with `get_cloth` and `report_status`
  (parameter `body`), max response 160,000 bytes, max time 10 s.
- The live site's security policy is tested with Camera Kit: engine, Lens group and a Lens load and render.

**Steps for one garment (repeat for shirt, kurta, dress, trousers)**
1. Plan's Task 0 first: in Lens Studio, try the "Try On Pack - Dress" template on yourself and two other people
   doing the five moves (turn, raise both arms, cross arms, walk, sit). If it doesn't look worn, stop and rethink.
2. New project → start from the Try On / Body Mesh template. Log in with the same Snapchat account as the portal.
3. Model the garment (Blender or the template's mesh), with one mesh per variant:
   sleeves (`none`/`short`/`elbow`/`full`) and lengths (`hip`/`knee`/`ankle`), as allowed for that shape (table above).
   Trousers also get `straight` and `wide` legs.
4. Bind it to Body Mesh; add cloth simulation only to the parts in "Moves like cloth"; add the body-shaped
   occluder for arms and the hair segmentation over the collar.
5. Give all parts one material with: a tint colour (`baseColor`), a cloth texture (`baseTex`), a repeat amount
   (`uv_scale`, vec2), and for shirts a chest print texture (`graphicTex`). Other names work too: set them in the script.
6. Asset Library → APIs → import **CloFit Cloth**. This adds a Remote Service Module. Also add a Remote Media Module.
7. Add `scripts/ClofitGarment.js` to a Scene Object; fill its inputs (modules, material, the variant objects, Body Tracking).
8. Test in Lens Studio: the Logger shows the launch data and "no cloth"; that's expected (no app there).
   For real cloth, use Push to Device into the app, or publish and test on the live site.
9. Keep the Lens under 8 MB, then Publish to your organisation (Camera Kit, not Snapchat).
10. In my-lenses.snapchat.com → Lens Scheduler: create a "CloFit garments" group and add the four Lenses.
11. In Render → clofit-web → Environment: set `SNAP_LENS_GROUP_ID` to the new group, `SNAP_LENS_SHIRT` /
    `_KURTA` / `_DRESS` / `_TROUSERS` to the four Lens ids;
    then change the build command to `npm ci && npm run build:prod` and deploy.
