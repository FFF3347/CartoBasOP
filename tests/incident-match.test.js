/* LOT 2 — Source unique de vérité pour le rattachement géographique des incidents.
   Stub proj4 (identité) : les coordonnées X/Y des tests sont directement des lon/lat.
   Stub turf : point / booleanPointInPolygon (lancer de rayon) / centroid (centre bbox). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
global.proj4 = Object.assign(
    (from, to) => ({ forward: ([x, y]) => [x, y] }),
    { defs: () => {} }
);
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
    booleanPointInPolygon: (pt, feature) => pip(pt.geometry.coordinates[0], pt.geometry.coordinates[1], feature),
    centroid: feature => {
        const bb = geometryBBox(feature.geometry);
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
// A [0,2]x[0,2], B [2,4]x[0,2] (frontière x=2), C loin [10,11]x[10,11]
const A = sq("A", 0, 0, 2, 2), B = sq("B", 2, 0, 2, 2), C = sq("C", 10, 10, 1, 1);
AppState.deptCode = "65";
AppState.communesData = { type: "FeatureCollection", features: [A, B, C] };

testName("LOT2: incident dans une commune -> méthode polygon", () => {
    const m = matchIncidentToCommune(1, 1);
    assert.strictEqual(m.method, "polygon");
    assert.strictEqual(m.feature.properties.insee, "A");
});

testName("LOT2: incident sur une frontière -> polygon (A ou B, jamais 'none')", () => {
    const m = matchIncidentToCommune(2, 1);
    assert.strictEqual(m.method, "polygon");
    assert(["A", "B"].includes(m.feature.properties.insee));
});

testName("LOT2: incident proche (< 2 km de la frontière, loin du centroïde) -> proximité", () => {
    // (3, 2.01) : à ~1,1 km du bord haut de B, mais à ~112 km du centroïde de B.
    const m = matchIncidentToCommune(3, 2.01);
    assert.strictEqual(m.method, "proximity");
    assert.strictEqual(m.feature.properties.insee, "B");
    assert(m.distKm > 0.5 && m.distKm < 2, `distKm=${m.distKm}`);
});

testName("LOT2: incident à plus de 2 km de toute frontière -> non rattaché", () => {
    const m = matchIncidentToCommune(3, 2.5);
    assert.strictEqual(m.method, "none");
    assert.strictEqual(m.feature, null);
});

testName("LOT2: incident entre deux communes proches -> ambigu, NON rattaché", () => {
    const A2 = sq("A2", 0, 0, 1, 1);
    const E2 = sq("E2", 1.01, 0, 1, 1); // écart 0,01° ≈ 1,1 km entre A2 et E2
    AppState.communesData = { type: "FeatureCollection", features: [A2, E2] };
    const m = matchIncidentToCommune(1.005, 0.5); // à ~0,55 km des deux frontières
    assert.strictEqual(m.method, "none");
    assert.strictEqual(m.feature, null);
    assert.strictEqual(m.ambiguous, true);
    AppState.communesData = { type: "FeatureCollection", features: [A, B, C] };
});

testName("LOT2: merge complet - statuts, méthodes, compteurs, cohérence stats/marqueurs", () => {
    AppState.communesData = { type: "FeatureCollection", features: [A, B, C] };
    AppState.incidentData = [
        { "Longitude X": 1, "Latitude Y": 1, "Date-heure": "15/03/2025 10:30" },      // dans A
        { "Longitude X": 2, "Latitude Y": 1, "Date-heure": "16/03/2025 11:00" },      // frontière A/B
        { "Longitude X": 3, "Latitude Y": 2.01, "Date-heure": "17/03/2025 12:00" },   // proximité B
        { "Longitude X": 8, "Latitude Y": 8, "Date-heure": "18/03/2025 13:00" }         // non rattaché
    ];
    mergeIncidentsIntoCommunes();
    assert.strictEqual(AppState.matchedIncidentsCount, 3, "3 rattachés sur 4");
    assert.strictEqual(AppState.matchedProximityCount, 1, "1 par proximité");
    const accA = A.properties.accidents, accB = B.properties.accidents, accC = C.properties.accidents;
    assert.strictEqual((accA["2025"] || 0) + (accB["2025"] || 0), 3, "2 polygone + 1 proximité");
    assert.strictEqual(accC["2025"] || 0, 0);
    const rows = AppState.incidentData;
    assert.strictEqual(rows[3].__matchedPerimeter, false, "non rattaché -> false (jamais true silencieusement)");
    assert.strictEqual(rows[2].__match.method, "proximity");
    // Cohérence : le nombre rattaché = somme des accidents = nombre de marqueurs (même fonction).
    const totalAcc = [A, B, C].reduce((n, f) => n + Object.values(f.properties.accidents || {}).reduce((a, b) => a + b, 0), 0);
    assert.strictEqual(totalAcc, AppState.matchedIncidentsCount);
    const markers = rows.filter(r => matchIncidentToCommune(Number(r["Longitude X"]), Number(r["Latitude Y"])).feature).length;
    assert.strictEqual(markers, AppState.matchedIncidentsCount, "marqueurs == stats == exports");
});

testName("LOT2: recalcul après modification des données - aucun statut périmé", () => {
    AppState.communesData = { type: "FeatureCollection", features: [A, B, C] };
    AppState.incidentData = [
        { "Longitude X": 1, "Latitude Y": 1, "Date-heure": "15/03/2025 10:30" }
    ];
    mergeIncidentsIntoCommunes();
    assert.strictEqual(AppState.incidentData[0].__matchedPerimeter, true);
    assert.strictEqual(AppState.matchedIncidentsCount, 1);
    // Nouvelle géométrie : A déplacée loin du point -> l'ancien statut doit disparaître.
    const A2 = sq("A", 50, 50, 2, 2);
    AppState.communesData = { type: "FeatureCollection", features: [A2, B, C] };
    mergeIncidentsIntoCommunes();
    assert.strictEqual(AppState.incidentData[0].__matchedPerimeter, false, "statut périmé réinitialisé");
    assert.strictEqual(AppState.matchedIncidentsCount, 0, "plus de rattachement");
    assert.strictEqual(AppState.matchedProximityCount, 0);
    const totalAcc = [A2, B, C].reduce((n, f) => n + Object.values(f.properties.accidents || {}).reduce((a, b) => a + b, 0), 0);
    assert.strictEqual(totalAcc, 0, "accidents remis à zéro avant recalcul");
});

testName("IncidentYears.countAll : cumul de toutes les années même avec le filtre « Rien »", () => {
    AppState.incidentDisplay = "none";
    const acc = { "2025": 3, "2026": 4 };
    assert.strictEqual(window.IncidentYears.countVisible(acc), 0, "filtre Rien -> 0 affiché");
    assert.strictEqual(window.IncidentYears.countAll(acc), 7, "tableau de résultat -> cumul 7");
    AppState.incidentDisplay = "all";
    assert.strictEqual(window.IncidentYears.countVisible(acc), 7);
});
