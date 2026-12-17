/* Valeurs par défaut des réglages « cols » rendues explicites dans l'UI :
   pénalité +20 min, proximité 5 km — cohérence entre carte.html (value/placeholder
   et texte d'aide), les constantes de js/vallees.js et cols-fr.json (proximite_km). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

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

const carteHtml = fs.readFileSync(path.join(__dirname, "../carte.html"), "utf8");
const valleesJs = fs.readFileSync(path.join(__dirname, "../js/vallees.js"), "utf8");
const colsJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/cols-fr.json"), "utf8"));

testName("carte.html : champs vallées avec value + placeholder = défauts (20 min, 5 km)", () => {
    const penalty = carteHtml.match(/<input[^>]*id="colPenaltyInput"[^>]*>/);
    const proximity = carteHtml.match(/<input[^>]*id="colProximityInput"[^>]*>/);
    assert.ok(penalty && penalty[0].includes('value="20"') && penalty[0].includes('placeholder="20"'), "pénalité : value=20 + placeholder=20");
    assert.ok(proximity && proximity[0].includes('value="5"') && proximity[0].includes('placeholder="5"'), "proximité : value=5 + placeholder=5");
});

testName("carte.html : libellés et aide mentionnent les valeurs par défaut", () => {
    assert.ok(/pénalité col \(min\) — défaut 20/.test(carteHtml), "libellé pénalité avec défaut");
    assert.ok(/proximité col \(km\) — défaut 5/.test(carteHtml), "libellé proximité avec défaut");
    assert.ok(/Valeurs par défaut : pénalité \+20 min, proximité 5 km/.test(carteHtml), "texte d'aide avec défauts");
});

testName("cohérence avec les constantes du code et cols-fr.json", () => {
    assert.ok(/DEFAULT_COL_PENALTY_MIN = 20/.test(valleesJs), "DEFAULT_COL_PENALTY_MIN = 20");
    assert.ok(/DEFAULT_PROXIMITY_KM = 5/.test(valleesJs), "DEFAULT_PROXIMITY_KM = 5");
    assert.strictEqual(colsJson.proximite_km, 5, "cols-fr.json proximite_km = 5");
});
