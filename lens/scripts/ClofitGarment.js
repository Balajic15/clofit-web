// ClofitGarment.js: the CloFit side of every garment Lens (shirt, kurta, dress, trousers).
// Attach it to one Scene Object in each Lens. See ../contract.md for what the app sends.
//
// What it does:
//   1. Reads the launch data the app sends: sleeve, length, leg, baseColor, surface, tileCm.
//   2. Shows only the garment parts that match (sleeve and length variants).
//   3. Tints the garment with baseColor at once, so something shows while the cloth loads.
//   4. Asks the app for the cloth picture (Remote API endpoint get_cloth) and puts it on the garment:
//        plain   -> picture as the colour, Lens adds its own weave and folds
//        pattern -> picture repeated so one tile covers tileCm centimetres
//        graphic -> picture once on the chest, rest of the garment in baseColor
//      If get_cloth fails or times out, the garment stays plain, tinted with baseColor.
//   5. Tells the app how much of the body is in view (report_status: none | partial | full).
//
// Written to the Lens Studio scripting API (RemoteServiceModule, RemoteMediaModule, launch params),
// but not yet run inside Lens Studio: check each step in the Logger the first time.

// @input Asset.RemoteServiceModule remoteServiceModule {"hint":"Import the CloFit Cloth API spec from the Asset Library"}
// @input Asset.RemoteMediaModule remoteMediaModule
// @input Asset.Material garmentMaterial {"hint":"The garment's main material (shared by all its parts)"}
// @input string colorParam = "baseColor" {"hint":"Material parameter for the tint (vec4)"}
// @input string textureParam = "baseTex" {"hint":"Material parameter for the cloth picture"}
// @input string tileParam = "uv_scale" {"hint":"Material parameter (vec2) for how often the picture repeats"}
// @input string graphicParam = "graphicTex" {"hint":"Material parameter for a chest print; leave blank if the Lens has none"}
// @input float garmentWidthCm = 50 {"hint":"Roughly how wide the garment's UV space is on a person, in cm"}
// @ui {"widget":"separator"}
// @input SceneObject[] sleeveNone
// @input SceneObject[] sleeveShort
// @input SceneObject[] sleeveElbow
// @input SceneObject[] sleeveFull
// @input SceneObject[] lengthWaist
// @input SceneObject[] lengthHip
// @input SceneObject[] lengthKnee
// @input SceneObject[] lengthAnkle
// @input SceneObject[] legStraight
// @input SceneObject[] legWide
// @ui {"widget":"separator"}
// @input Component.ObjectTracking3D bodyTracking {"hint":"The Body Tracking (3D) component the garment follows"}

var SUCCESS = 1; // RemoteApiResponse.statusCode for a successful reply

function param(name, fallback) {
    var p = global.launchParams;
    if (p && p.has && p.has(name)) {
        return p.getString(name);
    }
    return fallback;
}

var spec = {
    sleeve: param("sleeve", "full"),
    length: param("length", "hip"),
    leg: param("leg", "straight"),
    baseColor: param("baseColor", "#808080"),
    surface: param("surface", "plain"),
    tileCm: parseFloat(param("tileCm", "0")) || 0
};
print("CloFit launch data: " + JSON.stringify(spec));

// ---- 2. Garment variants ----
function showOnly(groups, chosen) {
    for (var key in groups) {
        var list = groups[key] || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i]) {
                list[i].enabled = key === chosen;
            }
        }
    }
}
showOnly({ none: script.sleeveNone, short: script.sleeveShort, elbow: script.sleeveElbow, full: script.sleeveFull }, spec.sleeve);
showOnly({ waist: script.lengthWaist, hip: script.lengthHip, knee: script.lengthKnee, ankle: script.lengthAnkle }, spec.length);
showOnly({ straight: script.legStraight, wide: script.legWide }, spec.leg);

// ---- 3. Tint at once ----
function hexToVec4(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
    if (!m) {
        return new vec4(0.5, 0.5, 0.5, 1);
    }
    return new vec4(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255, 1);
}
var pass = script.garmentMaterial ? script.garmentMaterial.mainPass : null;
function setParam(name, value) {
    if (pass && name) {
        try {
            pass[name] = value;
        } catch (e) {
            print("CloFit: material has no parameter '" + name + "'");
        }
    }
}
setParam(script.colorParam, hexToVec4(spec.baseColor));

// ---- 4. Cloth picture from the app ----
function applyCloth(texture) {
    if (spec.surface === "graphic" && script.graphicParam) {
        setParam(script.graphicParam, texture); // once on the chest; the rest stays baseColor
    } else {
        setParam(script.textureParam, texture);
        if (spec.surface === "pattern" && spec.tileCm > 0) {
            var repeats = script.garmentWidthCm / spec.tileCm; // real-size print
            setParam(script.tileParam, new vec2(repeats, repeats));
        } else {
            setParam(script.tileParam, new vec2(1, 1));
        }
    }
    print("CloFit: cloth applied (" + spec.surface + ")");
}

function requestCloth() {
    if (!script.remoteServiceModule || !script.remoteMediaModule) {
        print("CloFit: Remote Service Module or Remote Media Module not set; keeping the plain garment");
        return;
    }
    var request = global.RemoteApiRequest.create();
    request.endpoint = "get_cloth";
    script.remoteServiceModule.performApiRequest(request, function (response) {
        if (response.statusCode !== SUCCESS) {
            print("CloFit: no cloth (status " + response.statusCode + "); keeping the plain garment");
            return;
        }
        script.remoteMediaModule.loadResourceAsImageTexture(
            response.asResource(),
            applyCloth,
            function (error) {
                print("CloFit: cloth picture could not be read: " + error);
            }
        );
    });
}
requestCloth();

// ---- 5. Body in view ----
var lastStatus = "";
function reportStatus(status) {
    if (status === lastStatus || !script.remoteServiceModule) {
        return;
    }
    lastStatus = status;
    var request = global.RemoteApiRequest.create();
    request.endpoint = "report_status";
    request.parameters = { body: status };
    script.remoteServiceModule.performApiRequest(request, function () {});
}

// "full" when tracking and both the head and the ankles are found; "partial" when tracking only part.
// Adjust the joint names to the ones your Body Tracking setup exposes.
function bodyStatus() {
    var t = script.bodyTracking;
    if (!t || !t.isTracking()) {
        return "none";
    }
    var needed = ["Head", "LeftFoot", "RightFoot"];
    for (var i = 0; i < needed.length; i++) {
        if (t.isAttachmentPointTracking && !t.isAttachmentPointTracking(needed[i])) {
            return "partial";
        }
    }
    return "full";
}

var elapsed = 0;
script.createEvent("UpdateEvent").bind(function (e) {
    elapsed += e.getDeltaTime();
    if (elapsed >= 0.5) {
        elapsed = 0;
        reportStatus(bodyStatus());
    }
});
