// ClofitGarment.js: the CloFit side of the CloFit Lens. One Lens holds all four garments
// (shirt, kurta, dress, trousers). Attach it to one Scene Object. See ../contract.md for what the app sends.
//
// What it does:
//   1. Reads the launch data the app sends: shape, sleeve, length, leg, baseColor, surface, tileCm.
//   2. Shows only the garment for that shape, and only its matching sleeve and length pieces.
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
// @input SceneObject shirtGarment {"hint":"The object holding every shirt piece"}
// @input SceneObject kurtaGarment {"hint":"The object holding every kurta piece"}
// @input SceneObject dressGarment {"hint":"The object holding every dress piece"}
// @input SceneObject trousersGarment {"hint":"The object holding every trousers piece"}
// @ui {"widget":"separator"}
// @input Asset.Material garmentMaterial {"hint":"The garments' material"}
// @input Asset.Material[] moreMaterials {"hint":"Any other garment materials; they get the same cloth and colour"}
// @input string colorParam = "baseColor" {"hint":"Material parameter for the tint (vec4)"}
// @input string textureParam = "baseTex" {"hint":"Material parameter for the cloth picture"}
// @input string tileParam = "uv_scale" {"hint":"Material parameter (vec2) for how often the picture repeats"}
// @input string graphicParam = "graphicTex" {"hint":"Material parameter for a chest print; leave blank if the Lens has none"}
// @input float garmentWidthCm = 0 {"hint":"How wide the garment's texture space is on a person, in cm. 0 = automatic by shape"}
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
    shape: param("shape", "shirt"),
    sleeve: param("sleeve", "full"),
    length: param("length", "hip"),
    leg: param("leg", "straight"),
    baseColor: param("baseColor", "#808080"),
    surface: param("surface", "plain"),
    tileCm: parseFloat(param("tileCm", "0")) || 0
};
print("CloFit launch data: " + JSON.stringify(spec));

// ---- 2. Garment and its variants ----
// Hide every garment except the one asked for. Pieces inside a hidden garment stay hidden
// even when the sleeve and length lists below turn them on.
var garments = { shirt: script.shirtGarment, kurta: script.kurtaGarment, dress: script.dressGarment, trousers: script.trousersGarment };
for (var g in garments) {
    if (garments[g]) {
        garments[g].enabled = g === spec.shape;
    }
}
var WIDTH_CM = { shirt: 50, kurta: 50, dress: 46, trousers: 40 };
var widthCm = script.garmentWidthCm > 0 ? script.garmentWidthCm : WIDTH_CM[spec.shape] || 50;

// Shows the chosen piece. If this Lens has no piece for that choice yet (say, no elbow sleeve),
// shows the nearest one that exists instead of nothing.
function showOnly(groups, order, chosen) {
    function has(key) {
        var list = groups[key] || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i]) {
                return true;
            }
        }
        return false;
    }
    var pick = chosen;
    if (!has(pick)) {
        var at = order.indexOf(chosen);
        for (var d = 1; d < order.length; d++) {
            if (at + d < order.length && has(order[at + d])) {
                pick = order[at + d];
                break;
            }
            if (at - d >= 0 && has(order[at - d])) {
                pick = order[at - d];
                break;
            }
        }
    }
    for (var key in groups) {
        var list = groups[key] || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i]) {
                list[i].enabled = key === pick;
            }
        }
    }
}
showOnly({ none: script.sleeveNone, short: script.sleeveShort, elbow: script.sleeveElbow, full: script.sleeveFull }, ["none", "short", "elbow", "full"], spec.sleeve);
showOnly({ waist: script.lengthWaist, hip: script.lengthHip, knee: script.lengthKnee, ankle: script.lengthAnkle }, ["waist", "hip", "knee", "ankle"], spec.length);
showOnly({ straight: script.legStraight, wide: script.legWide }, ["straight", "wide"], spec.leg);

// ---- 3. Tint at once ----
function hexToVec4(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
    if (!m) {
        return new vec4(0.5, 0.5, 0.5, 1);
    }
    return new vec4(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255, 1);
}
var passes = [];
if (script.garmentMaterial) {
    passes.push(script.garmentMaterial.mainPass);
}
for (var m = 0; m < (script.moreMaterials || []).length; m++) {
    if (script.moreMaterials[m]) {
        passes.push(script.moreMaterials[m].mainPass);
    }
}
function setParam(name, value) {
    if (!name) {
        return;
    }
    for (var i = 0; i < passes.length; i++) {
        try {
            passes[i][name] = value;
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
            var repeats = widthCm / spec.tileCm; // real-size print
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
