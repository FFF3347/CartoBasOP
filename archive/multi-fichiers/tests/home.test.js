/* Cohérence page d'accueil : les compteurs de communes affichés sur les cartes
   département (40/64/65) doivent correspondre aux fonds GeoJSON embarqués. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
global.document = { addEventListener: () => {} }; // home.js branche un listener DOMContentLoaded

eval(fs.readFileSync(path.join(__dirname, "../js/home.js"), "utf8"));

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

testName("page d'accueil : compteurs de communes des cartes 40/64/65 = nb de features des fonds embarqués", () => {
    assert.ok(Array.isArray(window.DEPARTMENTS_CONFIG) && window.DEPARTMENTS_CONFIG.length === 3);
    for (const dep of window.DEPARTMENTS_CONFIG) {
        const g = JSON.parse(fs.readFileSync(path.join(__dirname, `../data/communes-${dep.code}.geojson`), "utf8"));
        assert.strictEqual(dep.communes, g.features.length, `dept ${dep.code} : ${dep.communes} affiché vs ${g.features.length} dans le fond`);
    }
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests home passent.");
