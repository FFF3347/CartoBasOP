/* Visibilité du bouton « Proposer » : classe CTA (pleine largeur, dégradé, pulsation)
   + pastille 🚀 sur l'onglet, et bascule is-pulsing selon l'état des propositions. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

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

testName("bouton Proposer en CTA visible : classe btn-cta, pastille d'onglet, CSS pulsation, bascule is-pulsing dans main.js", () => {
    const carte = fs.readFileSync(path.join(__dirname, "../carte.html"), "utf8");
    assert.ok(/class="btn-primary btn-cta" id="proposeStudyBtn"/.test(carte), "btn-cta sur le bouton Proposer");
    assert.ok(carte.includes('id="proposeTabDot"'), "pastille 🚀 sur l'onglet Proposer");
    const css = fs.readFileSync(path.join(__dirname, "../css/carte.css"), "utf8");
    assert.ok(css.includes(".analysis-actions .btn-cta"), "style CTA pleine largeur");
    assert.ok(css.includes("@keyframes ctaPulse") && css.includes(".btn-cta.is-pulsing"), "pulsation tant qu'aucune proposition");
    const main = fs.readFileSync(path.join(__dirname, "../js/main.js"), "utf8");
    assert.ok(main.includes("function updateProposeCta()"), "updateProposeCta défini");
    assert.ok(main.includes('classList.toggle("is-pulsing"'), "pulsation arrêtée dès qu'il y a des propositions");
    assert.ok((main.match(/updateProposeCta\(\);/g) || []).length >= 4, "updateProposeCta appelé à l'init, après calcul, annulation et reset");
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests UI CTA passent.");
