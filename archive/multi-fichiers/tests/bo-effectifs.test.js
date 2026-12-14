/* Tests import multi-onglets « AI BO » (APOR + EFFECTIFS) et effectif par BO. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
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

testName("normalizeBOName : jointure insensible casse/accents/espaces", () => {
    assert.strictEqual(normalizeBOName("Mont de Marsan"), "MONT DE MARSAN");
    assert.strictEqual(normalizeBOName("  oloron-sainte  Marie "), "OLORON SAINTE MARIE");
    assert.strictEqual(normalizeBOName("BO Pau"), "PAU");
});

testName("extractBoSheets : sépare APOR (frontières) et EFFECTIFS (effectifs)", () => {
    const sheets = {
        APOR: [
            ["Département", "INSEE", "Libellé Commune", "Agence Intervention", "Base Opérationnelle"],
            ["65", "65440", "Tarbes", "INTERVENTIONS BIGORRE", "TARBES"],
            ["65", "65047", "Aureilhan", "INTERVENTIONS BIGORRE", "TARBES"]
        ],
        EFFECTIFS: [
            ["Agence Intervention", "Base Opérationnelle", "Nb de techniciens"],
            ["INTERVENTIONS BIGORRE", "TARBES", 12],
            ["INTERVENTIONS BIGORRE", "arras-en-lavedan", "4,5"]
        ]
    };
    const { boRows, staff } = window.extractBoSheets(sheets);
    assert.strictEqual(boRows.length, 2, "onglet APOR -> 2 lignes BO");
    assert.strictEqual(boRows[0]["Base Opérationnelle"], "TARBES");
    assert.strictEqual(staff["TARBES"], 12, "effectif TARBES = 12");
    assert.strictEqual(staff["ARRAS EN LAVEDAN"], 4.5, "décimale à virgule acceptée + normalisation nom");
});

testName("extractBoSheets : fichier mono-onglet APOR seul -> staff vide, pas d'erreur", () => {
    const sheets = {
        APOR: [
            ["Département", "INSEE", "Base Opérationnelle"],
            ["65", "65440", "TARBES"]
        ]
    };
    const { boRows, staff } = window.extractBoSheets(sheets);
    assert.strictEqual(boRows.length, 1);
    assert.deepStrictEqual(staff, {});
});

testName("extractBoSheets : lignes effectif invalides ignorées (pas de valeur inventée)", () => {
    const sheets = {
        EFFECTIFS: [
            ["Agence Intervention", "Base Opérationnelle", "Nb de techniciens"],
            ["X", "PAU", ""],
            ["X", "NAY", "abc"],
            ["X", "LESCAR", 0],
            ["X", "ORTHEZ", -3],
            ["X", "MAULEON", 7]
        ]
    };
    const { staff } = window.extractBoSheets(sheets);
    assert.deepStrictEqual(staff, { "MAULEON": 7 }, "seul l'effectif valide positif est retenu");
});

testName("getBOEffectif : lecture via AppState.boStaff normalisé", () => {
    AppState.boStaff = { "TARBES": 12 };
    assert.strictEqual(getBOEffectif("Tarbes"), 12);
    assert.strictEqual(getBOEffectif("BO tarbes"), 12);
    assert.strictEqual(getBOEffectif("INCONNUE"), null);
    AppState.boStaff = {};
});

console.log("Tous les tests effectifs BO passent.");
