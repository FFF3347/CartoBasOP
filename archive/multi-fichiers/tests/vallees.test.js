/* Tests du module vallées (js/vallees.js) : rattachement vallée, inter-vallées,
   col le plus proche, pénalité +20 min ajustable, comptage des bascules inter-vallées. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/vallees.js"), "utf8"));

// Données cols embarquées (même source que le standalone).
const cols65 = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/cols-65.json"), "utf8"));
global.EMBEDDED_COLS_BY_DEPT = { "65": JSON.stringify(cols65) };
AppState.deptCode = "65";

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

testName("valleyOf : rattachement à la vallée la plus proche", () => {
    assert.strictEqual(window.Vallees.valleyOf(43.233, 0.074, "65"), "Bassin de Tarbes (plaine, Campan, Bagnères)");
    assert.strictEqual(window.Vallees.valleyOf(42.870, -0.010, "65"), "Vallée de Luz (Luz)");
    assert.strictEqual(window.Vallees.valleyOf(42.905, 0.370, "65"), "Vallée d'Aure (Arreau)");
    assert.strictEqual(window.Vallees.valleyOf(43.1, -0.05, "40"), null, "pas de données cols pour le 40 -> null");
});

testName("interValley : vrai seulement si vallées différentes (bassin de Tarbes = 1 vallée)", () => {
    const tarbes = [0.074, 43.233];
    const bagneres = [0.170, 43.065];   // même bassin : pas de col entre plaine et Bagnères
    const campan = [0.190, 43.010];
    const arreau = [0.370, 42.905];
    const luz = [-0.010, 42.870];
    assert.strictEqual(window.Vallees.interValley(tarbes, bagneres, "65"), false, "Tarbes -> Bagnères : même bassin, PAS inter-vallées");
    assert.strictEqual(window.Vallees.interValley(tarbes, campan, "65"), false);
    assert.strictEqual(window.Vallees.interValley(tarbes, arreau, "65"), true, "Tarbes -> Arreau = franchissement (Aspin/Ancizan)");
    assert.strictEqual(window.Vallees.interValley(tarbes, luz, "65"), true);
    assert.strictEqual(window.Vallees.interValley(tarbes, luz, "64"), false, "sans données 64 -> false");
});

testName("colNear : col le plus proche du segment", () => {
    const col = window.Vallees.colNear([0.170, 43.065], [-0.010, 42.870], "65");
    assert.strictEqual(col, "Col du Tourmalet", "Bagnères -> Luz passe par le Tourmalet");
    const col2 = window.Vallees.colNear([0.074, 43.233], [0.370, 42.905], "65");
    assert.ok(col2 === "Col d'Aspin" || col2 === "Hourquette d'Ancizan", "Tarbes -> Arreau via Aspin/Ancizan, pas Tourmalet: " + col2);
});

testName("pénalité : +20 min par défaut, ajustable via AppState.colPenaltyMin", () => {
    assert.strictEqual(window.Vallees.colPenaltyMin(), 20);
    AppState.colPenaltyMin = 35;
    assert.strictEqual(window.Vallees.colPenaltyMin(), 35);
    AppState.colPenaltyMin = -5;
    assert.strictEqual(window.Vallees.colPenaltyMin(), 20, "valeur invalide -> défaut 20");
    AppState.colPenaltyMin = 20;
});

testName("countInterValleyMoves : compte les bascules inter-vallées", () => {
    const mk = (insee, bo, lon, lat) => ({
        properties: { insee, bo },
        geometry: { type: "Point", coordinates: [lon, lat] }
    });
    const communesData = {
        features: [
            mk("65001", "TARBES", 0.074, 43.233),   // siège proxy de TARBES (plaine)
            mk("65002", "LUZ", -0.010, 42.870),      // siège proxy de LUZ
            mk("65100", "TARBES", 0.10, 43.20),      // commune de TARBES (plaine)
            mk("65101", "TARBES", -0.02, 42.88)      // commune excentrée côté Luz
        ]
    };
    // 65100 -> LUZ : plaine -> Luz = inter-vallées ; 65101 -> LUZ : Luz -> Luz = non
    const n = window.Vallees.countInterValleyMoves({ "65100": "LUZ", "65101": "LUZ" }, communesData, []);
    assert.strictEqual(n, 1, "1 seule bascule inter-vallées sur 2");
});

console.log("Tous les tests vallées passent.");
