/* Tests du build autonome (build-standalone.js) :
   - cohérence sources web/autonome (JS_ORDER vs pages HTML) ;
   - échec dur si une ressource CDN est irrécupérable (aucun fichier pseudo-autonome) ;
   - auto-vérification de l'HTML généré (aucune référence externe, scripts/fonds présents) ;
   - comparaison à jour/obsolète du fichier canonique. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const build = require("../../../build-standalone.js");

function testName(name, fn) {
    return Promise.resolve()
        .then(fn)
        .then(() => console.log("PASS " + name))
        .catch(error => {
            console.error("FAIL " + name);
            throw error;
        });
}

(async () => {
    await testName("cohérence sources : JS_ORDER/CSS == scripts et styles chargés par les pages", () => {
        const errors = build.verifySourceConsistency();
        assert.deepStrictEqual(errors, [], errors.join("\n"));
    });

    await testName("build : HTML autonome complet avec fetch simulé (toutes les CDN répondent)", async () => {
        const fakeFetch = async url => ({ ok: true, status: 200, text: async () => `/* lib ${url} */` });
        const { html, cdnCount } = await build.buildHtml({ write: false, fetchImpl: fakeFetch, noCache: true });
        assert(cdnCount >= 8, `au moins 8 ressources CDN attendues, reçu ${cdnCount}`);
        assert.strictEqual(build.selfVerify(html).length, 0, "auto-vérification : aucune référence externe restante");
        for (const rel of build.JS_ORDER) assert(html.includes(`/* ${rel} */`), `script ${rel} inliné`);
        for (const dep of ["40", "64", "65"]) assert(html.includes(`"${dep}": "`), `fond ${dep} embarqué`);
        assert(html.includes("guideView"), "guide embarqué");
        assert(html.includes("EMBEDDED_COMMUNES_BY_DEPT"), "fonds embarqués présents");
        assert.strictEqual(build.selfVerify(html).length, 0);
    });

    await testName("build : un CDN en échec fait échouer le build (pas de fichier pseudo-autonome)", async () => {
        const fakeFetch = async url => {
            if (url.includes("chart.js")) throw new Error("HTTP 403");
            return { ok: true, status: 200, text: async () => "/* lib */" };
        };
        let threw = null;
        try {
            await build.buildHtml({ write: false, fetchImpl: fakeFetch, noCache: true });
        } catch (err) {
            threw = err;
        }
        assert(threw, "le build doit échouer");
        assert(/chart\.js/.test(threw.message), "l'URL en échec doit être nommée");
        assert(/PAS autonome|pas autonome|autonome/i.test(threw.message), "le message doit expliquer le risque");
    });

    await testName("auto-vérification : détecte une référence externe et un script manquant", () => {
        const errors = build.selfVerify('<img src="https://evil.example/x.png"><link rel="stylesheet" href="https://evil.example/x.css"><div></div>');
        assert(errors.some(e => e.includes("externe")), "référence externe détectée");
        const errors2 = build.selfVerify("<!DOCTYPE html><html></html>");
        assert(errors2.some(e => e.includes("non inliné")), "script manquant détecté");
        assert(errors2.some(e => e.includes("fonds")), "fonds manquants détectés");
    });

    await testName("checkUpToDate : le canonique existe et la comparaison fonctionne", async () => {
        assert(fs.existsSync(build.CANONICAL_OUTPUT), "cartobasop-standalone.html doit exister à la racine");
        // Avec le vrai cache CDN, un rebuild doit produire le même contenu que le canonique
        // (tant que les sources n'ont pas changé depuis le dernier build).
        const upToDate = await build.checkUpToDate();
        assert.strictEqual(upToDate, true, "après build, le fichier canonique doit être à jour");
    });
})();
