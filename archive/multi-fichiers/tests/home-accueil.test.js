/* Page d'accueil de l'outil (standalone) : le haut (topbar/hero/« À quoi ça sert ») est
   supprimé, la page commence à la section « ✨ Fonctionnalités » ; les liens utilitaires
   (guide/missions/nouveautés/app en ligne/dépôt) sont dans le pied de page ; le choix des
   départements 40/64/65 et « autres départements » restent dans « Utilisation en 3 étapes ». */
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

testName("le haut est supprimé : pas de hero/topbar, la page commence à « ✨ Fonctionnalités »", () => {
    assert.ok(!index.includes('<header class="hero"'), "pas de header hero");
    assert.ok(!index.includes("hero-topbar"), "pas de topbar");
    assert.ok(!index.includes('aria-labelledby="utilite"'), "pas de section « À quoi ça sert »");
    const bodyStart = index.indexOf("<body>");
    const firstSection = index.indexOf('aria-labelledby="fonctions"');
    assert.ok(bodyStart !== -1 && firstSection !== -1 && firstSection > bodyStart, "première section après <body> = fonctions");
    assert.ok(index.indexOf('aria-labelledby="utilite"') === -1, "utilite absent");
});

testName("contenu conservé : Fonctionnalités, Utilisation (cartes 40/64/65 + autres départements), FAQ", () => {
    assert.ok(index.includes("Fonctionnalités"), "section fonctions");
    assert.ok(index.includes('id="departmentGrid"'), "grille départements");
    assert.ok(index.includes("Autres départements"), "choix manuel multi-départements");
    assert.ok(index.includes('aria-labelledby="faq"'), "FAQ conservée");
});

testName("liens utilitaires déplacés dans le pied de page (modales toujours accessibles)", () => {
    const footer = index.slice(index.indexOf("<footer>"));
    for (const id of ["openMissionsBtn", "openChangelogBtn"]) {
        assert.ok(footer.includes(`id="${id}"`), `bouton ${id} dans le footer`);
    }
    assert.ok(footer.includes('class="js-open-guide"'), "lien guide dans le footer");
    assert.ok(footer.includes("App en ligne") && footer.includes("Code source"), "liens app/dépôt dans le footer");
    // IDs requis par home.js / tests changelog toujours présents dans la page.
    for (const id of ["departmentGrid", "otherDeptsDetails", "otherDeptsInput", "loadOtherDeptsBtn", "otherDeptsError",
        "missionsModal", "closeMissionsBtn", "missionsModalTitle", "changelogModal", "changelogModalTitle", "changelogContent", "closeChangelogBtn"]) {
        assert.ok(index.includes(`id="${id}"`), `id ${id}`);
    }
    assert.ok(index.includes('src="js/home.js"'), "script home.js");
    assert.ok(!index.includes("cartobasop-standalone.html?dep="), "pas de ?dep= forcé");
});

testName("aucune ressource externe chargeante — compatible build autonome", () => {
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
