/* Tests des helpers partagés centralisés dans js/state.js. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

testName("stripAccents removes diacritics", () => {
    assert.strictEqual(stripAccents("Éàüç"), "Eauc");
    assert.strictEqual(stripAccents(""), "");
    assert.strictEqual(stripAccents(null), "");
});

testName("normalizeHeaderKey canonicalizes headers (accents, apostrophes, espaces/underscores)", () => {
    assert.strictEqual(normalizeHeaderKey("Code INSEE"), "code insee");
    assert.strictEqual(normalizeHeaderKey("code_insee"), "code insee");
    assert.strictEqual(normalizeHeaderKey("  Libellé   Commune "), "libelle commune");
    assert.strictEqual(normalizeHeaderKey("Régime d’incident"), "regime dincident");
});

testName("normalizeHeaderLoose keeps underscores, collapses spaces only", () => {
    assert.strictEqual(normalizeHeaderLoose("code_insee"), "code_insee");
    assert.strictEqual(normalizeHeaderLoose("Agence  Intervention"), "agence intervention");
});

testName("normalizeCompactKey removes all whitespace", () => {
    assert.strictEqual(normalizeCompactKey("Code INSEE"), "codeinsee");
    assert.strictEqual(normalizeCompactKey("Année 2024"), "annee2024");
});

testName("getCommuneInsee reads insee/code/CODE_INSEE", () => {
    assert.strictEqual(getCommuneInsee({ insee: "65440" }), "65440");
    assert.strictEqual(getCommuneInsee({ code: " 65286 " }), "65286");
    assert.strictEqual(getCommuneInsee({ CODE_INSEE: "40001" }), "40001");
    assert.strictEqual(getCommuneInsee({}), "");
});

testName("escapeHtml escapes HTML special chars", () => {
    assert.strictEqual(escapeHtml(`<b>"&"'</b>`), "&lt;b&gt;&quot;&amp;&quot;&#39;&lt;/b&gt;");
    assert.strictEqual(escapeHtml(null), "");
});

testName("haversineKm / estimateDriveMinutes : cohérence et bornes", () => {
    const tarbes = [0.0668, 43.2335];
    const lourdes = [-0.0793, 43.5899];
    const km = haversineKm(tarbes, lourdes);
    assert(km > 35 && km < 48, `Tarbes-Lourdes ~41 km à vol d'oiseau, reçu ${km.toFixed(1)}`);
    assert.strictEqual(haversineKm(tarbes, tarbes), 0);
    assert.strictEqual(estimateDriveMinutes(tarbes, tarbes), 0, "même point -> 0 min");
    const min = estimateDriveMinutes(tarbes, lourdes);
    assert(min > 45 && min < 75, `~41 km x1,35 / 55 km/h -> ~60 min, reçu ${min}`);
    assert.strictEqual(min, estimateDriveMinutes(lourdes, tarbes), "symétrique");
    // 1 km -> au moins 1 min
    assert.strictEqual(estimateDriveMinutes([0, 43], [0.01, 43]), 1);
    assert(Number.isNaN(haversineKm(null, tarbes)));
});

testName("geometryBBox : polygone, multipolygone, géométrie invalide", () => {
    assert.deepStrictEqual(geometryBBox({ type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 3], [0, 0]]] }), [0, 0, 2, 3]);
    assert.deepStrictEqual(geometryBBox({ type: "MultiPolygon", coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [7, 6], [5, 5]]]] }), [0, 0, 7, 6]);
    assert.deepStrictEqual(geometryBBox(null), [Infinity, Infinity, -Infinity, -Infinity]);
    assert.deepStrictEqual(geometryBBox({ type: "Polygon", coordinates: "invalide" }), [Infinity, Infinity, -Infinity, -Infinity]);
});
