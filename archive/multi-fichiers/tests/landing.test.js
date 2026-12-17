/* Landing page racine (index.html) générée par build-standalone.js et servie par
   GitHub Pages à la racine du site : bandeau local + boutons liens, aucune ressource
   externe chargeante, et --check couvre ce fichier. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const build = require("../../../build-standalone.js");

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

testName("buildLanding : bandeau local + CTA (outil en ligne / choisir département / téléchargement / guide / dépôt)", () => {
    const html = build.buildLanding();
    assert.ok(html.includes('src="docs/CartoBasOp_Bandeau_V3.svg"'), "bandeau SVG local");
    assert.ok(html.includes('href="cartobasop-standalone.html?dep=40"'), "CTA ouvrir l'outil directement sur la carte (?dep=40)");
    assert.ok(html.includes('href="cartobasop-standalone.html"'), "lien choisir un autre département");
    assert.ok(html.includes('download="cartobasop-standalone.html"'), "lien téléchargement");
    assert.ok(html.includes('href="docs/guide-express-cartobasop.html"'), "lien guide");
    assert.ok(html.includes("https://github.com/FFF3347/CartoBasOP"), "lien dépôt");
});

testName("buildLanding : aucune ressource externe chargeante (src/href http hors <a>)", () => {
    const html = build.buildLanding();
    const withoutAnchors = html.replace(/<a\b[^>]*\bhref\s*=\s*"https?:\/\/[^"]+"[^>]*>/gi, "");
    const external = [...withoutAnchors.matchAll(/\b(?:src|href)\s*=\s*"https?:\/\/[^"]+"/gi)];
    assert.strictEqual(external.length, 0, "aucun src/href http externe hors liens de navigation");
});

testName("index.html racine existe et correspond au landing généré", () => {
    const root = path.join(__dirname, "..", "..", "..");
    const landing = path.join(root, "index.html");
    assert.ok(fs.existsSync(landing), "index.html présent à la racine du dépôt");
    assert.strictEqual(fs.readFileSync(landing, "utf8"), build.buildLanding(), "contenu = buildLanding()");
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests landing passent.");
