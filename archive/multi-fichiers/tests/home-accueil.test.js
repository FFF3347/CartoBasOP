/* Nouvelle page d'accueil (structure type accueil.html de MoulinetteRetraiteIEG) :
   hero + CTA + sections (utilité, fonctionnalités, étapes, confidentialité, sources, FAQ),
   tout en préservant les éléments fonctionnels (grille départements, modales, boutons). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const index = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");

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

testName("structure hero : bandeau, titre, baseline, CTA (app en ligne / téléchargement / dépôt)", () => {
    assert.ok(index.includes('class="hero"'), "header.hero");
    assert.ok(index.includes('src="docs/CartoBasOp_Bandeau_V3.svg"'), "bandeau SVG local");
    assert.ok(index.includes("Ouvrir l'outil en ligne"), "CTA app en ligne");
    assert.ok(index.includes('download="cartobasop-standalone.html"'), "CTA téléchargement autonome");
    assert.ok(index.includes("https://github.com/FFF3347/CartoBasOP"), "CTA dépôt");
});

testName("sections de contenu : utilité, fonctionnalités, étapes, confidentialité, sources, FAQ", () => {
    for (const id of ["utilite", "fonctions", "utilisation", "confidentialite", "sources", "faq"]) {
        assert.ok(index.includes(`aria-labelledby="${id}"`), `section ${id}`);
    }
    assert.ok((index.match(/class="card"/g) || []).length >= 6, "au moins 6 cartes fonctionnalités");
    assert.ok((index.match(/class="step"/g) || []).length === 3, "3 étapes");
    assert.ok((index.match(/details class="faq"/g) || []).length >= 4, "FAQ en details");
});

testName("éléments fonctionnels préservés (home.js, modales, sélection département)", () => {
    for (const id of ["departmentGrid", "otherDeptsDetails", "otherDeptsInput", "loadOtherDeptsBtn", "otherDeptsError",
        "openMissionsBtn", "missionsModal", "closeMissionsBtn", "missionsModalTitle",
        "openChangelogBtn", "changelogModal", "changelogModalTitle", "changelogContent", "closeChangelogBtn"]) {
        assert.ok(index.includes(`id="${id}"`), `id ${id}`);
    }
    assert.ok(index.includes('class="js-open-guide"'), "lien guide express");
    assert.ok(index.includes('src="js/home.js"'), "script home.js");
});

testName("aucune ressource externe chargeante (img src=http...) — compatible build autonome", () => {
    const markupOnly = index.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
    const withoutAnchors = markupOnly.replace(/<a\b[^>]*\bhref\s*=\s*"https?:\/\/[^"]+"[^>]*>/gi, "");
    const external = [...withoutAnchors.matchAll(/\b(?:src|href)\s*=\s*"https?:\/\/[^"]+"/gi)];
    assert.strictEqual(external.length, 0, "aucun src/href http externe hors liens de navigation");
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests accueil passent.");
