/* LOT 3 — Invalidation après import d'un nouveau GeoJSON :
   caches géo réinitialisés, propositions obsolètes remises à zéro, rattachements recalculés,
   données métier indépendantes conservées, résumé pour message utilisateur. */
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
eval(fs.readFileSync(path.join(__dirname, "../js/import-export.js"), "utf8"));

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

const sq = (id, x, y, w, h) => ({
    properties: { insee: id, nom: id },
    geometry: { type: "Polygon", coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] }
});

testName("LOT3: import initial - état sain, incident rattaché", () => {
    AppState.deptCode = "65";
    AppState.communesData = { type: "FeatureCollection", features: [sq("A", 0, 0, 2, 2), sq("B", 2, 0, 2, 2)] };
    AppState.incidentData = [{ "Longitude X": 1, "Latitude Y": 1, "Date-heure": "15/03/2025 10:30" }];
    AppState.chantierData = [{ INSEE: "A", "2024": 10 }];
    AppState.boData = [{ INSEE: "A", "Base Opérationnelle": "BO X" }];
    mergeIncidentsIntoCommunes();
    assert.strictEqual(AppState.matchedIncidentsCount, 1);
    // propositions existantes (simulées)
    AppState.moves = { A: "BO Y" };
    AppState.proposalMoves = { A: "BO Y" };
    AppState.proposalAdjacency = new Map([["A", new Set(["B"])]]);
    AppState.proposalEnclaves = ["A"];
    AppState.communesData.features[0].properties.proposalMoved = true;
});

testName("LOT3: second GeoJSON (géométrie différente) - invalidation complète", () => {
    const oldData = AppState.communesData;
    const chantierRef = AppState.chantierData;
    const boRef = AppState.boData;
    const incidentRef = AppState.incidentData;

    // Nouveau fond : A déplacée loin du point incident (50,50)
    AppState.communesData = { type: "FeatureCollection", features: [sq("A", 50, 50, 2, 2), sq("B", 2, 0, 2, 2)] };

    const summary = invalidateAfterGeoJSONChange();

    // 1. caches géo invalidés et reconstruits sur le nouvel objet
    assert.strictEqual(getCommunesGeoIndex().data, AppState.communesData, "index reconstruit sur le nouveau fond");
    assert.notStrictEqual(getCommunesGeoIndex().data, oldData);
    // 2. propositions obsolètes réinitialisées
    assert.deepStrictEqual(AppState.moves, {});
    assert.deepStrictEqual(AppState.proposalMoves, {});
    assert.strictEqual(AppState.proposalAdjacency, null);
    assert.deepStrictEqual(AppState.proposalEnclaves, []);
    assert.strictEqual(AppState.communesData.features[0].properties.proposalMoved, false);
    // 3. rattachements recalculés sur la nouvelle géométrie : l'incident (1,1) n'est plus rattaché
    assert.strictEqual(summary.incidentsRematched, 0);
    assert.strictEqual(AppState.matchedIncidentsCount, 0);
    assert.strictEqual(AppState.incidentData[0].__matchedPerimeter, false, "statut périmé effacé");
    // 4. données métier indépendantes conservées (mêmes références)
    assert.strictEqual(AppState.chantierData, chantierRef, "chantiers conservés");
    assert.strictEqual(AppState.boData, boRef, "BO conservées");
    assert.strictEqual(AppState.incidentData, incidentRef, "incidents bruts conservés");
    // 5. le résumé signale que des propositions existaient (pour le message utilisateur)
    assert.strictEqual(summary.proposalsReset, true);
});

testName("LOT3: invalidation sans proposition existante -> proposalsReset=false (pas de message)", () => {
    AppState.moves = {};
    AppState.proposalMoves = {};
    AppState.proposalAdjacency = null;
    const summary = invalidateAfterGeoJSONChange();
    assert.strictEqual(summary.proposalsReset, false);
});
