/* Couleur des pastilles incidents selon le nombre de clients coupés
   (option « Couleur selon le nb de clients coupés ») : échelle blanc -> jaune -> orange -> rouge -> noir,
   indépendante de l'année, plus getIncidentColor (bascule année/clients). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
global.proj4 = Object.assign(
    (from, to) => ({ forward: ([x, y]) => [x, y] }),
    { defs: () => {} }
);

eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/incident-years.js"), "utf8"));

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        console.error(error);
        throw error;
    }
}

const IY = window.IncidentYears;

testName("parseClientsCount : nombres, espaces, virgule, invalides", () => {
    assert.strictEqual(IY.parseClientsCount(0), 0);
    assert.strictEqual(IY.parseClientsCount(1234), 1234);
    assert.strictEqual(IY.parseClientsCount("1 234"), 1234);
    assert.strictEqual(IY.parseClientsCount("1 234"), 1234);
    assert.strictEqual(IY.parseClientsCount("12,5"), 12.5);
    assert.strictEqual(IY.parseClientsCount("abc"), 0);
    assert.strictEqual(IY.parseClientsCount(null), 0);
    assert.strictEqual(IY.parseClientsCount(undefined), 0);
    assert.strictEqual(IY.parseClientsCount(-5), 0);
});

testName("getClientsColor : paliers blanc/jaune/orange/rouge/noir", () => {
    assert.strictEqual(IY.getClientsColor(0), "#ffffff");
    assert.strictEqual(IY.getClientsColor(99), "#ffffff");
    assert.strictEqual(IY.getClientsColor(100), "#facc15");
    assert.strictEqual(IY.getClientsColor(499), "#facc15");
    assert.strictEqual(IY.getClientsColor(500), "#f97316");
    assert.strictEqual(IY.getClientsColor(999), "#f97316");
    assert.strictEqual(IY.getClientsColor(1000), "#ef4444");
    assert.strictEqual(IY.getClientsColor(4999), "#ef4444");
    assert.strictEqual(IY.getClientsColor(5000), "#000000");
    assert.strictEqual(IY.getClientsColor("12 000"), "#000000");
    assert.strictEqual(IY.getClientsColor(""), "#ffffff");
});

testName("getClientsField : colonne avec ou sans accents", () => {
    assert.strictEqual(IY.getClientsField({ "Nb clients coupés au déclenchement": 42 }), 42);
    assert.strictEqual(IY.getClientsField({ "nb clients coupes au declenchement": "7" }), "7");
    assert.strictEqual(IY.getClientsField({ INSEE: "40001" }), null);
    assert.strictEqual(IY.getClientsField(null), null);
});

testName("getIncidentColor : couleur par année par défaut, échelle clients si l'option est cochée", () => {
    AppState.incidentData = [{ "Date-heure": "2025-03-01", "Nb clients coupés au déclenchement": 6000 }];
    assert.strictEqual(IY.isColorByClients(), false);
    assert.strictEqual(IY.getIncidentColor(AppState.incidentData[0], "2025"), IY.getColor("2025"));

    IY.setColorByClients(true);
    assert.strictEqual(IY.isColorByClients(), true);
    assert.strictEqual(AppState.incidentColorByClients, true);
    assert.strictEqual(IY.getIncidentColor(AppState.incidentData[0], "2025"), "#000000");
    assert.strictEqual(IY.getIncidentColor({ "Nb clients coupés au déclenchement": 120 }, "2024"), "#facc15");
    assert.strictEqual(IY.getIncidentColor({ INSEE: "40001" }, "2024"), "#ffffff"); // colonne absente -> 0 -> blanc

    IY.setColorByClients(false);
    assert.strictEqual(IY.getIncidentColor(AppState.incidentData[0], "2025"), IY.getColor("2025"));
});

testName("CLIENT_IMPACT_STOPS : 5 paliers ordonnés blanc -> noir", () => {
    assert.strictEqual(IY.CLIENT_IMPACT_STOPS.length, 5);
    assert.deepStrictEqual(IY.CLIENT_IMPACT_STOPS.map(s => s.color),
        ["#ffffff", "#facc15", "#f97316", "#ef4444", "#000000"]);
    for (let i = 1; i < IY.CLIENT_IMPACT_STOPS.length; i++) {
        assert.ok(IY.CLIENT_IMPACT_STOPS[i].max > IY.CLIENT_IMPACT_STOPS[i - 1].max, "paliers croissants");
    }
});
