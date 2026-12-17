/* Filtre par type de chantier : colonne « Type » facultative du fichier chantiers,
   agrégation des métriques par INSEE selon les types visibles, registre des types. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/import-export.js"), "utf8")
    .replace(/^if \(typeof proj4[\s\S]*?\n}\n/m, ""));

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

function resetState() {
    AppState.deptCode = "65";
    AppState.communesData = {
        features: [
            { properties: { insee: "65440", nom: "Tarbes" } },
            { properties: { insee: "65286", nom: "Lourdes" } }
        ]
    };
    AppState.chantierData = null;
    AppState.chantierTypes = [];
    AppState.visibleChantierTypes = new Set();
    AppState.currentMetric = null;
    AppState.driftColumns = { historical: null, projected: null };
}

testName("getChantierTypeColumn : variantes d'en-tête acceptées, null sinon", () => {
    assert.strictEqual(getChantierTypeColumn([{ "Type": "Client", INSEE: "65440" }]), "Type");
    assert.strictEqual(getChantierTypeColumn([{ "Type de chantier": "Ingénierie", INSEE: "65440" }]), "Type de chantier");
    assert.strictEqual(getChantierTypeColumn([{ "type chantier": "Client", INSEE: "65440" }]), "type chantier");
    assert.strictEqual(getChantierTypeColumn([{ "Types": "Client", INSEE: "65440" }]), "Types");
    assert.strictEqual(getChantierTypeColumn([{ INSEE: "65440", "2024": 5 }]), null);
    assert.strictEqual(getChantierTypeColumn([]), null);
    assert.strictEqual(getChantierTypeColumn(null), null);
});

testName("getChantierMetricColumns exclut la colonne Type", () => {
    resetState();
    AppState.chantierData = [{ INSEE: "65440", Type: "Client", "2024": 5, "2026 projeté": 7 }];
    assert.deepStrictEqual(getChantierMetricColumns(), ["2024", "2026 projeté"]);
});

testName("merge avec colonne Type : somme des lignes par INSEE, filtre par type visible", () => {
    resetState();
    AppState.chantierData = [
        { INSEE: "65440", Type: "Ingénierie", "2024": 5, "2026 projeté": 8 },
        { INSEE: "65440", Type: "Client", "2024": 3, "2026 projeté": 2 },
        { INSEE: "65286", Type: "Client", "2024": 10, "2026 projeté": 4 }
    ];
    mergeChantiersIntoCommunes();

    const tarbes = AppState.communesData.features[0].properties;
    const lourdes = AppState.communesData.features[1].properties;
    // Tous les types visibles par défaut : agrégation des 2 lignes de Tarbes.
    assert.strictEqual(tarbes["2024"], 8);
    assert.strictEqual(tarbes["2026 projeté"], 10);
    assert.deepStrictEqual(tarbes.typesChantier.sort(), ["Client", "Ingénierie"]);
    assert.strictEqual(tarbes.typeChantier === "Ingénierie" || tarbes.typeChantier === "Client", true);
    assert.strictEqual(lourdes["2024"], 10);
    assert.deepStrictEqual(AppState.chantierTypes, ["Client", "Ingénierie"]); // tri fréquence puis alpha
    assert.deepStrictEqual(Array.from(AppState.visibleChantierTypes).sort(), ["Client", "Ingénierie"]);
    // Colonnes de dérive agrégées aussi.
    assert.strictEqual(tarbes.travaux2024, 8);
    assert.strictEqual(tarbes.travaux2026Projete, 10);

    // Filtre : seul « Client » visible -> Tarbes ne compte plus que la ligne Client.
    AppState.visibleChantierTypes = new Set(["Client"]);
    mergeChantiersIntoCommunes();
    assert.strictEqual(tarbes["2024"], 3);
    assert.strictEqual(tarbes.travaux2024, 3);
    assert.strictEqual(lourdes["2024"], 10);

    // Liste vide = tous visibles (défaut).
    AppState.visibleChantierTypes = new Set();
    assert.strictEqual(isChantierTypeVisible("Ingénierie"), true);
    mergeChantiersIntoCommunes();
    assert.strictEqual(tarbes["2024"], 8);
});

testName("merge sans colonne Type : comportement historique inchangé (valeur telle quelle, null si absent)", () => {
    resetState();
    AppState.chantierData = [{ INSEE: "65440", "2024": 12, "2026 projeté": null }];
    mergeChantiersIntoCommunes();
    const tarbes = AppState.communesData.features[0].properties;
    const lourdes = AppState.communesData.features[1].properties;
    assert.strictEqual(tarbes["2024"], 12);
    assert.strictEqual(tarbes["2026 projeté"], null);
    assert.strictEqual(lourdes["2024"], null);
    assert.deepStrictEqual(tarbes.typesChantier, []);
    assert.deepStrictEqual(AppState.chantierTypes, []);
});

testName("getChantierTypes : distincts, triés par fréquence décroissante", () => {
    resetState();
    AppState.chantierData = [
        { INSEE: "65440", Type: "Client", "2024": 1 },
        { INSEE: "65286", Type: "Client", "2024": 2 },
        { INSEE: "65440", Type: "Ingénierie", "2024": 3 }
    ];
    assert.deepStrictEqual(getChantierTypes(), ["Client", "Ingénierie"]);
});
