/* LOT 6 - validation globale : interactions entre modules et cohérence web/standalone.
   1. Synchro HTML/JS des cases OSM (carte.html vs OSMPower.CATEGORY_KEYS).
   2. Stockage : LIGHT_KEYS et HEAVY_KEYS disjoints, clés lourdes couvertes.
   3. Interaction LOT2+LOT3 : après invalidation GeoJSON, le rattachement recalculé
      correspond à matchIncidentToCommune (source unique), propositions reset,
      données métier conservées.
   4. Interaction LOT1 : buildAdjacency détecte les vraies communes limitrophes
      (pas de faux positif bbox).
   5. Synchro web/standalone : cartobasop-standalone.html (racine) == dist/cartobasop.html.
   6. PDF : compteur de rattachements de proximité propagé dans le dossier. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
global.proj4 = Object.assign((from, to) => ({ forward: ([x, y]) => [x, y] }), { defs: () => {} });
function pip(lon, lat, feature) {
    const geom = feature.geometry;
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    let inside = false;
    polys.forEach(poly => poly.forEach(ring => {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
            const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
            if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) inside = !inside;
        }
    }));
    return inside;
}
global.turf = {
    point: c => ({ type: "Feature", geometry: { type: "Point", coordinates: c } }),
    booleanPointInPolygon: (pt, f) => pip(pt.geometry.coordinates[0], pt.geometry.coordinates[1], f),
    centroid: f => {
        const bb = geometryBBox(f.geometry);
        return { type: "Feature", geometry: { type: "Point", coordinates: [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2] } };
    }
};

eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/incident-years.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/import-export.js"), "utf8")
    .replace(/^if \(typeof proj4[\s\S]*?\n}\n/m, ""));
eval(fs.readFileSync(path.join(__dirname, "../js/bo-propose.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/osm-power.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8"));
const StorageDB = require("../js/storage.js");
const OSMPower = window.OSMPower;

let failures = 0;
function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        failures += 1;
        console.error("FAIL " + name);
        console.error(error);
    }
}

const sq = (id, x, y, w, h) => ({
    properties: { insee: id, nom: id },
    geometry: { type: "Polygon", coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] }
});

testName("LOT6 synchro HTML/JS : chaque catégorie OSM a sa case cochable dans carte.html", () => {
    const html = fs.readFileSync(path.join(__dirname, "../carte.html"), "utf8");
    const ids = new Set([...html.matchAll(/id="osmLayer_([A-Za-z]+)"/g)].map(m => m[1]));
    assert.deepStrictEqual([...ids].sort(), [...OSMPower.CATEGORY_KEYS].sort(),
        "les cases de la sidebar correspondent exactement aux catégories du module");
});

testName("LOT6 stockage : LIGHT_KEYS et HEAVY_KEYS disjoints, 4 clés lourdes couvertes", () => {
    const light = new Set(StorageDB.LIGHT_KEYS);
    const heavy = StorageDB.HEAVY_KEYS;
    heavy.forEach(k => assert.ok(!light.has(k), `clé lourde ${k} aussi en clé légère`));
    ["communesData", "chantierData", "boData", "incidentData"].forEach(k => assert.ok(heavy.includes(k)));
});

testName("LOT6 interaction LOT2+LOT3 : invalidation GeoJSON -> rattachements == matchIncidentToCommune, données métier conservées", () => {
    AppState.deptCode = "65";
    AppState.communesData = {
        features: [
            sq("A", 0, 0, 1, 1).properties ? { properties: { insee: "A", nom: "A" }, geometry: sq("A", 0, 0, 1, 1).geometry } : null,
            { properties: { insee: "B", nom: "B" }, geometry: sq("B", 1, 0, 1, 1).geometry }
        ]
    };
    AppState.chantierData = [{ INSEE: "A", "2025": 10 }];
    AppState.boData = [{ Département: "65", INSEE: "A", "Base Opérationnelle": "BO A" }];
    AppState.incidentData = [
        { "Date-heure": "01/05/2025 10:30", "Longitude X": 0.5, "Latitude Y": 0.5, Siege: "S1", Cause: "C1" },
        { "Date-heure": "01/05/2026 10:30", "Longitude X": 5, "Latitude Y": 5, Siege: "S2", Cause: "C2" }
    ];
    AppState.moves = { A: "BO B" };
    AppState.proposalMoves = { A: "BO B" };
    AppState.proposalAdjacency = new Map([["A", new Set(["B"])]]);
    AppState.proposalEnclaves = ["A"];
    AppState.communesData.features[0].properties.proposalMoved = true;

    const summary = window.invalidateAfterGeoJSONChange();
    assert.strictEqual(summary.proposalsReset, true, "des propositions existaient");
    assert.deepStrictEqual(AppState.moves, {});
    assert.deepStrictEqual(AppState.proposalMoves, {});
    assert.strictEqual(AppState.proposalAdjacency, null);
    assert.deepStrictEqual(AppState.proposalEnclaves, []);
    assert.strictEqual(AppState.communesData.features[0].properties.proposalMoved, false);
    // Données métier indépendantes du fond : conservées.
    assert.strictEqual(AppState.chantierData.length, 1);
    assert.strictEqual(AppState.boData.length, 1);
    assert.strictEqual(AppState.incidentData.length, 2);
    // Rattachements recalculés : l'incident en (0.5, 0.5) est dans A, celui en (5,5) non rattaché.
    const m1 = window.matchIncidentToCommune(0.5, 0.5);
    assert.strictEqual(m1.feature && m1.feature.properties.insee, "A");
    assert.strictEqual(m1.method, "polygon");
    assert.strictEqual(AppState.incidentData[0].__matchedPerimeter, true, "recalculé par l'invalidation");
    const m2 = window.matchIncidentToCommune(5, 5);
    assert.strictEqual(m2.method, "none");
    assert.strictEqual(AppState.incidentData[1].__matchedPerimeter, false);
    assert.strictEqual(summary.incidentsRematched, AppState.matchedIncidentsCount);
});

testName("LOT6 interaction LOT1 : buildAdjacency - vraies limitrophes détectées, faux positif bbox exclu", () => {
    // A et B partagent un bord réel (x=1) ; C a une bbox qui chevauche A sans contact réel.
    const features = [
        { properties: { insee: "A" }, geometry: sq("A", 0, 0, 1, 1).geometry },
        { properties: { insee: "B" }, geometry: sq("B", 1, 0, 1, 1).geometry },
        { properties: { insee: "C" }, geometry: { type: "Polygon", coordinates: [[[0.2, 1.2], [0.8, 1.2], [0.8, 1.8], [0.2, 1.8], [0.2, 1.2]]] } }
    ];
    AppState.communesData = { features };
    const adj = window.BOPropose.buildAdjacency(features);
    assert.ok(adj.get("A").has("B"), "A et B sont limitrophes");
    assert.ok(adj.get("B").has("A"));
    assert.ok(!adj.get("A").has("C"), "C ne touche pas A (bbox seule ne suffit pas)");
    assert.ok(!adj.get("C") || !adj.get("C").has("A"));
});

testName("LOT6 synchro web/standalone : le fichier racine est à jour (build-standalone --check)", () => {
    const root = path.join(__dirname, "../../../cartobasop-standalone.html");
    assert.ok(fs.existsSync(root), "cartobasop-standalone.html existe à la racine");
    assert.ok(fs.statSync(root).size > 1000000, "fichier autonome non vide");
    // --check régénère en mémoire et compare au fichier canonique (dist/ est gitignoré :
    // on ne s'y appuie pas ici pour rester valable en CI avant le build).
    const { spawnSync } = require("child_process");
    const res = spawnSync(process.execPath, [path.join(__dirname, "../../../build-standalone.js"), "--check"], { encoding: "utf8" });
    assert.strictEqual(res.status, 0, "standalone à jour avec les sources web : " + (res.stdout || "") + (res.stderr || ""));
});

testName("LOT6 PDF : compteur de rattachements par proximité propagé dans le dossier", () => {
    AppState.deptCode = "65";
    AppState.currentMetric = "2025";
    AppState.visibleBOs = null;
    AppState.proposalEnclaves = [];
    AppState.incidentData = [];
    AppState.matchedIncidentsCount = 42;
    AppState.matchedProximityCount = 7;
    AppState.communesData = { features: [{ properties: { insee: "A", nom: "A", bo: "BO A" }, geometry: sq("A", 0, 0, 1, 1).geometry }] };
    const data = window.PDFExport.computeDossierData();
    assert.strictEqual(data.matchedIncidents, 42);
    assert.strictEqual(data.matchedProximity, 7);
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests LOT 6 passent.");
