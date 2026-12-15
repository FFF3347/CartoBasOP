/* Changelog embarqué : docs/CHANGELOG.md existe, mdToHtml convertir correctement,
   le standalone embarque window.__CHANGELOG_HTML__, et l'accueil a le bouton + la modale. */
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

testName("mdToHtml : titres, liste à puces, **gras**, `code`, échappement HTML", () => {
    const html = build.mdToHtml("# Titre\n\n## Sous-titre\n\n- item **gras**\n- item `code`\n\nParagraphe <script> x</script>\n");
    assert.ok(html.includes("<h1>Titre</h1>"), "h1");
    assert.ok(html.includes("<h2>Sous-titre</h2>"), "h2");
    assert.ok(html.includes("<ul>") && html.includes("<li>item <b>gras</b></li>") && html.includes("<li>item <code>code</code></li>"), "liste + inline");
    assert.ok(html.includes("&lt;script&gt;"), "échappement HTML");
    assert.ok(html.includes("</ul>"), "liste fermée");
});

testName("docs/CHANGELOG.md existe avec au moins une entrée datée", () => {
    const md = fs.readFileSync(path.join(__dirname, "../../../docs/CHANGELOG.md"), "utf8");
    assert.ok(/^# Changelog/m.test(md), "titre Changelog");
    assert.ok(/^## \d{4}-\d{2}/m.test(md), "au moins une version datée");
});

testName("le standalone embarque le changelog (window.__CHANGELOG_HTML__) et l'accueil a bouton + modale", () => {
    const standalone = fs.readFileSync(path.join(__dirname, "../../../cartobasop-standalone.html"), "utf8");
    assert.ok(standalone.includes("window.__CHANGELOG_HTML__"), "constante embarquée dans le standalone");
    assert.ok(standalone.includes("Nouveautés") || standalone.includes("Nouveaut"), "contenu du changelog présent");
    const index = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
    assert.ok(index.includes('id="openChangelogBtn"'), "bouton Nouveautés sur l'accueil");
    assert.ok(index.includes('id="changelogModal"') && index.includes('id="changelogContent"'), "modale + conteneur");
    const home = fs.readFileSync(path.join(__dirname, "../js/home.js"), "utf8");
    assert.ok(home.includes("__CHANGELOG_HTML__"), "home.js remplit la modale depuis la constante embarquée");
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests changelog passent.");
