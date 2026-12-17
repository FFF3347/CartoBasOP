/* Page d'accueil de l'outil (version légère) : topbar (guide/missions/app en ligne/dépôt),
   titre + description courte, « Choisissez un département » avec les 3 grosses cartes
   40/64/65, « autres départements », modales missions/changelog — et RIEN de plus
   (pas de sections lourdes type FAQ/fonctionnalités : la page générale du projet
   est le landing racine index.html généré par build-standalone.js). */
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

testName("version légère : titre, description courte, choix des 3 départements", () => {
    assert.ok(index.includes("CartoBasOp France"), "titre");
    assert.ok(index.includes("Choisissez un département pour commencer"), "invite de choix");
    assert.ok(index.includes('id="departmentGrid"'), "grille des départements");
    assert.ok(index.includes("Autres départements"), "choix manuel / multi-départements");
    // Pas de sections marketing lourdes dans la home de l'outil.
    assert.ok(!index.includes('aria-labelledby="faq"'), "pas de FAQ dans la home");
    assert.ok(!index.includes('aria-labelledby="fonctions"'), "pas de section fonctionnalités dans la home");
});

testName("éléments fonctionnels préservés (home.js, modales, liens)", () => {
    for (const id of ["departmentGrid", "otherDeptsDetails", "otherDeptsInput", "loadOtherDeptsBtn", "otherDeptsError",
        "openMissionsBtn", "missionsModal", "closeMissionsBtn", "missionsModalTitle",
        "openChangelogBtn", "changelogModal", "changelogModalTitle", "changelogContent", "closeChangelogBtn"]) {
        assert.ok(index.includes(`id="${id}"`), `id ${id}`);
    }
    assert.ok(index.includes('class="js-open-guide"'), "lien guide express");
    assert.ok(index.includes("App en ligne"), "lien app en ligne");
    assert.ok(index.includes("https://github.com/FFF3347/CartoBasOP"), "lien dépôt");
    assert.ok(!index.includes("cartobasop-standalone.html?dep="), "pas de ?dep= forcé (pas de boucle accueil)");
    assert.ok(index.includes('src="js/home.js"'), "script home.js");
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
console.log("Tous les tests accueil (version légère) passent.");
