# Building the CloFit Lenses in Lens Studio: a beginner's guide

This takes you from "never opened Lens Studio" to four published garment Lenses.
Button names can differ slightly between Lens Studio versions. If something doesn't match, take a screenshot and ask.

---

## Part A: What you're making, in plain words

- A **Lens** is a small AR effect, like a Snapchat filter. CloFit puts a Lens over the shopper's camera so they see themselves wearing a garment.
- **Lens Studio** is Snap's free desktop app (Windows or Mac) for making Lenses.
- You'll make **four Lenses**, one per garment shape: **shirt, kurta, dress, trousers**.
- Each Lens is a 3D garment that follows the body. The **cloth and colour are not baked in.** When CloFit opens the Lens, it sends:
  - the garment's details (sleeve, length, legs, base colour), and
  - the cloth picture the shopkeeper photographed.

  So four Lenses cover every garment in every shop.
- That link between Lens and website is already built:
  - `scripts/ClofitGarment.js` is the Lens side.
  - **CloFit Cloth** is the connection, approved by Snap. Its id is `792d4ccc-26cd-427c-a22d-409c0bb1dcee`.

  You only attach the script and fill in its boxes.

### Words you'll see

| Word | Meaning |
|---|---|
| **Scene Hierarchy** | Panel listing everything in your Lens (camera, garment parts, trackers). Like layers. |
| **Asset Browser** | Panel listing the files your Lens uses (3D models, pictures, materials, scripts). |
| **Inspector** | Panel showing the settings of whatever you've selected. |
| **Preview** | Panel showing the Lens running on a sample video of a person. |
| **Logger** | Panel at the bottom where scripts print messages. Your main way to see if things work. |
| **Mesh** | A 3D shape, such as the garment. |
| **Material** | How a mesh looks: colour, picture, shine. |
| **Texture** | A picture used by a material (for us, the cloth photo). |
| **Script** | Code attached to an object. Ours is `ClofitGarment.js`. |
| **Asset Library** | Snap's built-in shop of free add-ons. Our API "CloFit Cloth" is in there. |
| **Publish** | Uploading the Lens to Snap so CloFit can load it. |

---

## Part B: Install and sign in (about 15 minutes)

1. **Check the version first.** The website runs a particular version of Snap's Camera Kit. A Lens made in a *newer* Lens Studio than it supports is simply not shown, with no error.
   - Go to **ar.snap.com** → Download Lens Studio. Note the version number offered (for example "5.15").
   - Tell Claude that number before installing. Claude will check it against Snap's compatibility table and update the website if needed.
2. Download and install, like any Windows program.
3. Open Lens Studio. Click **Log In** at the top right.
   - Use the **same Snapchat account** you use on my-lenses.snapchat.com.
   - That account belongs to the organisation "Balaji", which owns the CloFit app.
4. **Learn the screen** (5 minutes): click around and find the Scene Hierarchy, Asset Browser, Inspector, Preview and Logger from the table above.
   - If a panel is missing: top menu **Window** → tick it.

---

## Part C: The test Lens (about 30 minutes). Do this before any 3D work

**Why:** this checks that the cloth photo travels from the website into a Lens on the web. If it doesn't, you'd find out *after* days of modelling. The test Lens is just a flat picture on screen.

### C1. New project
1. **File → New Project** (or **Blank Project** on the home screen).
2. **File → Save As** → name it `clofit-test`. Save it somewhere you'll find, such as `Documents\Lens Studio\`.

### C2. Something to show the cloth on
1. In **Scene Hierarchy**, click **+** → search **Screen Image** → add it. A white rectangle appears in the Preview.
2. Select it. In the **Inspector**, find **Image** → **Material**. Note its material name, or make your own:
   - In **Asset Browser**: **+** → **Material** → choose **Unlit** (simplest). Name it `ClothMaterial`.
   - Drag `ClothMaterial` from the Asset Browser onto the Screen Image's Material box in the Inspector.

### C3. Import the CloFit Cloth connection
1. Open the **Asset Library**: a button in the top toolbar, or **Window → Asset Library**.
2. Find the **APIs** section (left side of the library) → find **CloFit Cloth** → click **Import**.
   - You only see it because you're signed in with the right account. If it's missing, check the account at the top right.
3. In the Asset Browser you'll now see a **Remote Service Module** (maybe named "CloFit Cloth…"), and possibly an example script you can ignore.
4. Add the module that loads pictures from replies: **Asset Browser → + → Remote Media Module**.

### C4. Add the CloFit script
1. **Asset Browser → + → Scripting → JavaScript Component**. Name it `ClofitGarment`.
   - Not **JavaScript Module**: that is helper code for other scripts and can't be attached to an object.
   - Not **Custom Asset**: that stores data, not code.
2. Double-click it to open the code editor. Lens Studio puts starter code inside: **delete all of it**.
3. Open `ClofitGarment.js` in Notepad (a copy is in your Downloads folder, next to this guide). Copy all of it and paste it into the editor. Save (Ctrl+S).
4. In **Scene Hierarchy**: **+** → **Empty Object** (or **Scene Object**). Name it `CloFit`.
5. Drag the `ClofitGarment` script from the Asset Browser onto the `CloFit` object.
   - The Inspector now shows the script with empty boxes ("inputs"). If you see red errors in the Logger, copy them to Claude.
6. Fill the boxes by dragging from the Asset Browser:

   | Box | What to put |
   |---|---|
   | Remote Service Module | the CloFit Cloth module from step C3 |
   | Remote Media Module | the one you added in C3 |
   | Garment Material | `ClothMaterial` |
   | Color Param | `baseColor` (already filled) |
   | Texture Param | `baseTex` (already filled) |
   | everything else | leave empty |

### C5. Check it in Lens Studio
1. Look at the **Logger**. You should see:
   - `CloFit launch data: {"sleeve":"full",...}`: the script runs. Inside Lens Studio these are the default values, because no website is sending real ones.
   - `CloFit: no cloth (status …)`: **this is expected.** Lens Studio isn't the website, so nobody answers the cloth request. The picture stays grey.
2. If you see `material has no parameter 'baseTex'`, your material uses another name. Select the material and look in the Inspector for its texture box name, then type that name into **Texture Param**.

### C6. Turn on web support
1. **Project Settings** (menu **Project** → **Project Settings**, or the gear icon) → find **Platforms** or **Lens Targets**.
2. Tick **Web** (Camera Kit Web). Without this the website can't load the Lens.

### C7. Publish as a draft
1. Click **Publish Lens** (top right). A browser tab opens Snap's publishing page.
2. **Organisation:** choose **Balaji**.
3. **Lens Folder:** choose **+ Create New Lens Folder** → name it `CloFit`.
4. Name the Lens `CloFit Test`. Fill in the required details. For an icon, any square picture works.
5. **Visibility:** choose **Save As Draft**. Drafts only need Snap's automatic check, not human review.
6. Click **Submit**.

### C8. Hand over to Claude
Tell Claude: **"test Lens published"**. Claude will:
- add the CloFit folder to the Lens Scheduler,
- make a test Lens group,
- point the website at it,
- open the live site to check that the cloth photo reaches the Lens.

**Wait for the answer.**
- **If it works:** go on to Part D.
- **If not:** you and Claude change plans before any modelling.

---

## Part D: The "does it look worn?" test (about 30 minutes)

This is the plan's Task 0. It decides whether Snap's cloth looks good enough to sell clothes.

1. **File → New Project** → in the templates list, search **Cloth Simulation Try-On** (on some versions **Try On** or **Clothing Try-On**). Open it.
2. It comes with a sample garment. The **Preview** shows it on a sample person.
3. Change the Preview person: the dropdown above the Preview → pick different sample videos, including full-body ones.
4. Try it on real people. Use **Preview on device** (pairing with Snapchat on your phone), or your webcam if your version offers it.
   - Test yourself and **two other people**.
   - Each does five moves: **turn around, raise both arms, cross arms, walk, sit down.**
5. Ask honestly: *does it look like they're wearing it, or like a sticker?*
   - **Looks worn:** continue to Part E.
   - **Looks fake:** stop and tell Claude. Don't spend days modelling.

---

## Part E: Building one garment (repeat four times)

This is the hard, hands-on part. Expect **one to several days per garment** while you learn. Start with the **shirt**: it's the most common.

### E1. Get a 3D garment model
You need a 3D model of the garment. Three ways, from easiest to hardest:
1. **Adapt the template's own sample garment.** Best for learning: it's already set up correctly.
2. **Buy or download a ready model** of a shirt, kurta, dress or trousers. Look for "low poly", FBX format, with a commercial-use licence. Marketplaces: Sketchfab, CGTrader, TurboSquid.
3. **Make it yourself** in **Blender** (free) or **Marvelous Designer** (paid, made for clothing). Search YouTube for "Blender low poly shirt" or "Marvelous Designer to Lens Studio".

Whichever you use, the model must follow these rules:
- **Light:** at most about **3,000 triangles** per cloth part. Blender shows the count at the bottom.
- **Single-sided** surface. You'll give it a two-sided material in Lens Studio.
- **Standing in a T-pose**, the same pose as the template's reference body.
  - The template includes reference bodies: in the Asset Browser, look under **Resources → 3D Body Tracking References** and **Body_Mesh_T_Pose**.
  - In Blender, import that reference body and fit the garment over it.

### E2. Split it into variants
CloFit sends the sleeve and length, and the script shows only the matching parts. So the model needs **separate pieces**:

| Shape | Sleeve pieces | Length pieces | Leg pieces | Parts that swing like cloth |
|---|---|---|---|---|
| Shirt | short, full | hip | none | hem |
| Kurta | short, elbow, full | hip, knee | none | everything below the waist |
| Dress | none (sleeveless), short | knee, ankle | none | skirt |
| Trousers | none | ankle | straight, wide | lower leg on the wide version |

(This is the same list as in `contract.md`. CloFit never sends an option a shape doesn't have.)

In Blender:
1. Cut the garment into a **body** piece, each **sleeve variant** and each **length variant**.
2. Name each one clearly, for example `Sleeve_Short`, `Sleeve_Full`, `Length_Hip`, `Length_Knee`.
3. Export as **FBX**.

### E3. Bring it into the template
1. Open a fresh **Cloth Simulation Try-On** project. Save As `clofit-shirt`.
2. Drag your FBX file into the **Asset Browser**, then from there into the **Scene Hierarchy**.
3. Study how the template's sample garment is set up (click its parts and read the Inspector), then **copy that setup onto your garment**:
   - **Stiff parts** (shoulders, collar, waistband) follow the body using **Body Mesh**.
   - **Loose parts** (sleeve ends, shirt hem, dress skirt, kurta bottom) get the **Cloth Simulation** component.
   - On loose parts, **paint vertex colour** on the points that must stick to the body (for example along the shoulder seam). Cloth Simulation pins painted points and lets the rest swing. At most **12** attachment points per cloth piece.
   - Keep the template's **body occluder**, so arms can pass in front of the garment.
4. Delete the template's sample garment once yours works.

### E4. One material for all parts
1. **Asset Browser → + → Material → PBR** (looks more realistic than Unlit). Name it `GarmentMaterial`.
2. Select it. In the Inspector, set **Two Sided** on.
3. Drag `GarmentMaterial` onto **every** garment piece (each piece's Render Mesh Visual → Material).
4. The script needs to know the names of these material settings:
   - colour: usually `baseColor`
   - cloth picture: usually `baseTex`
   - repeat amount (how many times the pattern tiles): name it `uv_scale`. If the material has no such setting, leave the box as is. Plain colours still work; only real-size pattern repeat is skipped.
   - shirt only, chest print picture: `graphicTex`. This needs a custom material (Material Editor). Leave the box **empty** for now.

### E5. Attach the CloFit script
Same as the test Lens, step C3 and C4:
1. Import **CloFit Cloth** from the Asset Library. Add a **Remote Media Module**.
2. Add `ClofitGarment.js` (paste the code as before). Put it on an empty `CloFit` object.
3. Fill the boxes:

   | Box | What to put |
   |---|---|
   | Remote Service Module / Remote Media Module | as in the test Lens |
   | Garment Material | `GarmentMaterial` |
   | Garment Width Cm | about **50** for tops, **40** for trousers |
   | Sleeve None / Short / Elbow / Full | drag each sleeve piece into its list (+ to add a slot) |
   | Length Waist / Hip / Knee / Ankle | drag each length piece into its list |
   | Leg Straight / Wide | trousers only |
   | Body Tracking | drag the template's object that has the **Object Tracking 3D** (body tracking) component |

   Pieces for options a shape doesn't have stay empty.

### E6. Check it
1. **Logger:** shows `CloFit launch data`, then `no cloth`. That's expected, as before.
2. **Test the variants:**
   - Open the script. Near the top, temporarily change the defaults, for example `param("sleeve", "full")` → `"short"`, or `param("baseColor", "#808080")` → `"#c0392b"`. Save.
   - The Preview should show short sleeves and a red garment.
   - **Put the defaults back** afterwards.
3. Change the Preview person and repeat the five moves from Part D.
4. **Size:** the Lens must stay under **8 MB**. The size shows when you publish; reduce textures if it's too big.
5. **Project Settings → tick Web**, as in C6.

### E7. Publish
1. **Publish Lens** → organisation **Balaji** → folder **CloFit** → name `CloFit Shirt` (then Kurta, Dress, Trousers).
2. Visibility **Save As Draft** → **Submit**.
3. Later updates: Publish again → choose **Update Existing Lens**, so the Lens id stays the same.

---

## Part F: Hand over to Claude

When all four are published, tell Claude their names. Claude will:
1. make a **"CloFit garments"** Lens group in Lens Scheduler with the four Lenses,
2. put the group id and the four Lens ids into Render (`SNAP_LENS_GROUP_ID`, `SNAP_LENS_SHIRT`, `SNAP_LENS_KURTA`, `SNAP_LENS_DRESS`, `SNAP_LENS_TROUSERS`),
3. switch the website build to strict mode, deploy, and test each garment on the live site.

You can also hand over **one Lens at a time** (for example the shirt first) to see it live sooner.

---

## When something goes wrong

| What you see | What it means / what to do |
|---|---|
| CloFit Cloth not in the Asset Library | Signed in with the wrong account, or not signed in. Check the top right. |
| Red error in the Logger mentioning `ClofitGarment` | Copy the whole line to Claude. |
| `material has no parameter '…'` | The material uses a different name. Read the names in the Inspector and type them into the script's boxes. |
| Garment doesn't move with the body | The pieces aren't set up like the template's sample garment. Compare them in the Inspector. |
| Cloth flies away or shakes | Too few painted (pinned) points, or the mesh is too heavy. Paint more points near seams, or reduce triangles. |
| Lens published but the website doesn't show it | Usually "Web" not ticked, or a too-new Lens Studio version. Tell Claude. |
| No Organisation dropdown when publishing | The account isn't in the Balaji organisation. Check my-lenses.snapchat.com. |

## Snap's own help pages
- Upload Lenses: https://developers.snap.com/camera-kit/ar-content/upload-lenses
- Version compatibility: https://developers.snap.com/camera-kit/ar-content/lens-studio-compatibility
- Cloth Simulation Try-On: https://developers.snap.com/lens-studio/features/try-on/cloth-simulation-try-on
- Clothing Try-On: https://developers.snap.com/lens-studio/features/try-on/clothing-try-on
- Remote Service Module: https://developers.snap.com/lens-studio/features/remote-apis/remote-service-module
