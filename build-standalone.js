/* ==========================================================================
   CartoBasOp - Build mono-fichier (build-standalone.js)
   Génère la version autonome CANONIQUE : cartobasop-standalone.html (racine),
   produite à partir de dist/cartobasop.html (copie intermédiaire).
   La page autonome embarque : accueil + carte + guide express, CSS/JS locaux
   inlinés, librairies CDN téléchargées puis inlinées (cache disque .build-cache),
   et les fonds GeoJSON de secours 40/64/65 (parsés à la demande).

   Garanties :
   - un téléchargement CDN qui échoue (et absent du cache) FAIT ÉCHOUER le build :
     aucun fichier « pseudo-autonome » n'est produit (sauf --allow-external) ;
   - les sources locales (JS/CSS) sont vérifiées cohérentes avec carte.html/index.html ;
   - l'HTML généré est auto-vérifié (aucune référence externe restante, tous les
     scripts/fonds présents) avant écriture.

   Usage :
     node build-standalone.js              -> régénère dist/ + cartobasop-standalone.html
     node build-standalone.js --check      -> vérifie que le fichier canonique est à jour (exit 1 si obsolète)
     node build-standalone.js --no-cache   -> force le re-téléchargement des CDN
     node build-standalone.js --allow-external -> autorise les balises CDN externes en repli (déconseillé)
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
// Sources multi-fichiers ARCHIVÉES : la distribution officielle est le standalone à la racine.
// Le build lit les sources dans archive/multi-fichiers et écrit le standalone à la racine.
const SRC = path.join(ROOT, "archive", "multi-fichiers");
const DIST_DIR = path.join(ROOT, "dist");
const OUTPUT = path.join(DIST_DIR, "cartobasop.html");
const CANONICAL_OUTPUT = path.join(ROOT, "cartobasop-standalone.html");
const CDN_CACHE_DIR = path.join(ROOT, ".build-cache");
const DEPARTMENTS = ["40", "64", "65"];

const JS_ORDER = [
    "js/state.js",
    "js/vallees.js",
    "js/storage.js",
    "js/incident-years.js",
    "js/bo-propose.js",
    "js/map.js",
    "js/osm-power.js",
    "js/bo-spread.js",
    "js/import-export.js",
    "js/sidebar.js",
    "js/analysis-panel.js",
    "js/import-dialog.js",
    "js/pdf-export.js",
    "js/main.js",
    "js/home.js"
];

const CSS_FILES = ["css/theme.css", "css/carte.css"];

const SPA_GLUE = `
(function () {
    window.__cartoSPA = true;
    let carteStartedFor = null;
    const view = id => document.getElementById(id);
    function showOnly(id) {
        ["homeView", "carteView", "guideView"].forEach(v => {
            const el = view(v);
            if (el) el.hidden = (v !== id);
        });
    }
    window.showCarteView = function () {
        if (!view("carteView")) return;
        showOnly("carteView");
        // Reset implicite : chaque nouvelle zone (?dep=...) recharge proprement l'état.
        const dep = typeof resolveDepartmentCode === "function" ? resolveDepartmentCode() : null;
        if (carteStartedFor !== dep) {
            carteStartedFor = dep;
            if (typeof bootstrapCartePage === "function") bootstrapCartePage();
        }
        setTimeout(() => {
            try { if (typeof initMap === "function") initMap().invalidateSize(); } catch (err) { /* carte pas prete */ }
        }, 300);
    };
    window.showHomeView = function () { showOnly("homeView"); };
    window.showGuideView = function () { showOnly("guideView"); };
    document.addEventListener("DOMContentLoaded", () => {
        const guide = view("guideView");
        if (guide) guide.hidden = true;
        document.querySelectorAll(".js-open-guide").forEach(a => {
            a.addEventListener("click", event => {
                event.preventDefault();
                window.showGuideView();
            });
        });
        document.querySelectorAll(".js-guide-back").forEach(a => {
            a.addEventListener("click", event => {
                event.preventDefault();
                window.showHomeView();
            });
        });
        const params = new URLSearchParams(window.location.search);
        if (params.get("dep")) window.showCarteView();
    });
})();
`;

function readFile(rel) {
    return fs.readFileSync(path.join(SRC, rel), "utf8");
}

function extractBody(html) {
    const match = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    return match ? match[1] : "";
}

function extractHead(html) {
    const match = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
    return match ? match[1] : "";
}

function extractInlineStyles(html) {
    const styles = [];
    const re = /<style[^>]*>([\s\S]*?)<\/style>/gi;
    let m;
    while ((m = re.exec(html)) !== null) styles.push(m[1]);
    return styles;
}

// Échappement ciblé : dans un bloc <script>, seul "</script" ferme le bloc (spec HTML) ;
// dans un bloc <style>, seul "</style". Échapper tout "</" casserait les regex du type /<\//.
function escapeForInlineJs(js) {
    return js.replace(/<\/script/gi, "<\\/script");
}

function escapeForInlineCss(css) {
    return css.replace(/<\/style/gi, "<\\/style");
}

// Neutralise les url(...) relatives d'un CSS inliné (ex. images Leaflet) :
// hors connexion, elles pointeraient vers un chemin inexistant -> pixel transparent.
const TRANSPARENT_PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";
function neutralizeRelativeCssUrls(css) {
    return css.replace(/url\(\s*(['"]?)(?!data:|https?:|#|\/)([^)]*)\)/gi, (whole, quote, rel) => {
        if (/^(images?|fonts?|\.\.)\//i.test(rel) || rel.indexOf("/") !== -1) {
            return `url(${TRANSPARENT_PIXEL})`;
        }
        return whole;
    });
}

// Cache disque des téléchargements CDN : les rebuilds suivants sont instantanés hors réseau.
async function fetchText(url, options = {}) {
    const cacheFile = path.join(CDN_CACHE_DIR, crypto.createHash("sha1").update(url).digest("hex") + ".txt");
    if (!options.noCache && fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile, "utf8");
    const fetchImpl = options.fetchImpl || globalThis.fetch;
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    // Le cache disque n'est alimenté que par de vrais téléchargements réseau (pas les fetch simulés des tests).
    if (!options.fetchImpl) {
        try {
            fs.mkdirSync(CDN_CACHE_DIR, { recursive: true });
            fs.writeFileSync(cacheFile, text);
        } catch (err) {
            console.warn("WARN cache CDN non écrite :", err.message);
        }
    }
    return text;
}

// Télécharge et inline les balises CDN du <head> de carte.html.
// allowExternal=false (défaut) : tout échec de téléchargement fait échouer le build.
async function buildCdnBlocks(carteHead, options = {}) {
    const allowExternal = options.allowExternal === true;
    const blocks = [];
    const failures = [];

    const links = [...carteHead.matchAll(/<link\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>/gi)]
        .map(m => ({ tag: m[0], url: m[1] }));
    for (const link of links) {
        try {
            const css = await fetchText(link.url, options);
            blocks.push(`<style>\n${escapeForInlineCss(neutralizeRelativeCssUrls(css))}\n</style>`);
        } catch (err) {
            if (!allowExternal) {
                failures.push(`${link.url} (${err.message})`);
            } else {
                console.warn(`WARN CDN conservé tel quel : ${link.url} (${err.message})`);
                blocks.push(link.tag);
            }
        }
    }

    const scripts = [...carteHead.matchAll(/<script\b[^>]*src="(https?:\/\/[^"]+)"[^>]*>\s*<\/script>/gi)]
        .map(m => ({ tag: m[0], url: m[1] }));
    for (const script of scripts) {
        try {
            const js = await fetchText(script.url, options);
            blocks.push(`<script>\n${escapeForInlineJs(js)}\n</script>`);
        } catch (err) {
            if (!allowExternal) {
                failures.push(`${script.url} (${err.message})`);
            } else {
                console.warn(`WARN CDN conservé tel quel : ${script.url} (${err.message})`);
                blocks.push(script.tag);
            }
        }
    }

    if (failures.length) {
        throw new Error(
            "Build autonome impossible : " + failures.length + " ressource(s) CDN non récupérable(s) " +
            "(hors connexion ou CDN indisponible) :\n  - " + failures.join("\n  - ") +
            "\nLe fichier généré ne serait PAS autonome. Relancez avec un réseau actif " +
            "(le cache .build-cache suffit), ou --allow-external pour un build de test."
        );
    }

    return { blocks, count: links.length + scripts.length };
}

// Vérifie que JS_ORDER/CSS_FILES correspondent exactement aux fichiers locaux
// référencés par carte.html + index.html (évite toute divergence web/autonome).
function verifySourceConsistency() {
    const errors = [];
    const carteHtml = readFile("carte.html");
    const indexHtml = readFile("index.html");
    const localScripts = new Set();
    for (const html of [carteHtml, indexHtml]) {
        for (const m of html.matchAll(/<script\b[^>]*src="(js\/[^"]+)"[^>]*>/gi)) localScripts.add(m[1]);
    }
    for (const rel of JS_ORDER) {
        if (!localScripts.has(rel)) errors.push(`JS_ORDER contient ${rel} mais aucune page ne le charge`);
        if (!fs.existsSync(path.join(SRC, rel))) errors.push(`${rel} listé dans JS_ORDER mais absent du disque`);
    }
    for (const rel of localScripts) {
        if (!JS_ORDER.includes(rel)) errors.push(`${rel} chargé par une page HTML mais absent de JS_ORDER (non inliné !)`);
    }
    const localCss = new Set();
    for (const html of [carteHtml, indexHtml]) {
        for (const m of html.matchAll(/<link\b[^>]*href="(css\/[^"]+)"[^>]*>/gi)) localCss.add(m[1]);
    }
    for (const rel of CSS_FILES) {
        if (!localCss.has(rel)) errors.push(`CSS_FILES contient ${rel} mais aucune page ne le charge`);
    }
    for (const rel of localCss) {
        if (!CSS_FILES.includes(rel)) errors.push(`${rel} chargé par une page HTML mais non inliné`);
    }
    return errors;
}

// Auto-vérification de l'HTML généré avant écriture.
function selfVerify(html, options = {}) {
    const errors = [];
    if (!options.allowExternal) {
        // Ne scanner que le HTML hors blocs <script>/<style> (les libs inlinées contiennent
        // des URL dans leurs commentaires/chaînes, ce ne sont pas des requêtes réseau).
        const markupOnly = html
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
        // Liens externes de NAVIGATION autorisés (<a href="https://...">) : la page ne charge rien.
        // Toute autre référence externe (src=..., href sur <link>/<img>/...) reste interdite.
        const withoutAnchors = markupOnly.replace(/<a\b[^>]*\bhref\s*=\s*"https?:\/\/[^"]+"[^>]*>/gi, "");
        const external = [...withoutAnchors.matchAll(/\b(?:src|href)\s*=\s*"https?:\/\/[^"]+"/gi)];
        if (external.length) errors.push(`${external.length} référence(s) externe(s) restante(s) : ${external.slice(0, 3).map(m => m[0]).join(", ")}...`);
    }
    for (const rel of JS_ORDER) {
        if (!html.includes(`/* ${rel} */`)) errors.push(`script ${rel} non inliné`);
    }
    if (!html.includes("EMBEDDED_COMMUNES_BY_DEPT")) errors.push("fonds GeoJSON embarqués absents");
    for (const dep of DEPARTMENTS) {
        if (!html.includes(`"${dep}": "`)) errors.push(`fond embarqué du département ${dep} absent`);
    }
    if (!html.includes("guideView")) errors.push("guide express absent");
    return errors;
}

async function buildHtml(options = {}) {
    const consistencyErrors = verifySourceConsistency();
    if (consistencyErrors.length) {
        throw new Error("Divergence sources web/autonome détectée :\n  - " + consistencyErrors.join("\n  - "));
    }

    const indexHtml = readFile("index.html");
    const carteHtml = readFile("carte.html");
    const guideHtml = fs.readFileSync(path.join(ROOT, "docs/guide-express-cartobasop.html"), "utf8");
    const embeddedByDept = DEPARTMENTS.map(dep => {
        const raw = readFile(`data/communes-${dep}.geojson`).trim();
        return `"${dep}": ${JSON.stringify(raw).replace(/</g, "\\\\u003c")}`;
    }).join(",\n");

    const carteHead = extractHead(carteHtml);
    const cdn = await buildCdnBlocks(carteHead, options);

    const indexBody = extractBody(indexHtml).replace(/<script\b[^>]*src="js\/[^"]+"[^>]*>\s*<\/script>/gi, "");
    const carteBody = extractBody(carteHtml).replace(/<script\b[^>]*src="[^"]+"[^>]*>\s*<\/script>/gi, "");
    const guideBody = extractBody(guideHtml);

    const indexStyles = extractInlineStyles(indexHtml).join("\n");
    const carteStyles = extractInlineStyles(carteHtml).join("\n");
    const guideStyles = extractInlineStyles(guideHtml).join("\n");
    const themeCss = readFile("css/theme.css");
    const carteCss = readFile("css/carte.css");

    const embeddedGeo = `window.EMBEDDED_COMMUNES_BY_DEPT = {\n${embeddedByDept}\n};`;
    const colsFrFile = path.join(SRC, "data", "cols-fr.json");
    const embeddedColsBlock = fs.existsSync(colsFrFile)
        ? `window.EMBEDDED_COLS_FR = ${JSON.stringify(fs.readFileSync(colsFrFile, "utf8").trim()).replace(/</g, "\\u003c")};`
        : "";
    const changelogFile = path.join(ROOT, "docs", "CHANGELOG.md");
    const embeddedChangelogBlock = fs.existsSync(changelogFile)
        ? `window.__CHANGELOG_HTML__ = ${JSON.stringify(mdToHtml(fs.readFileSync(changelogFile, "utf8"))).replace(/</g, "\\u003c")};`
        : "";

    const localScripts = JS_ORDER.map(rel => `<script>\n/* ${rel} */\n${escapeForInlineJs(readFile(rel))}\n</script>`).join("\n");

    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>CartoBasOp — version autonome</title>
${cdn.blocks.join("\n")}
<style>
/* css/theme.css */
${themeCss}
</style>
<style>
/* css/carte.css */
${carteCss}
</style>
<style>
${indexStyles}
</style>
<style>
${carteStyles}
</style>
<style>
/* guide express (docs/guide-express-cartobasop.html), scopé dans #guideView */
${guideStyles}
</style>
<style>
#carteView[hidden], #homeView[hidden], #guideView[hidden] { display: none !important; }
</style>
</head>
<body>
<div id="homeView">
${indexBody}
</div>
<div id="carteView" hidden>
${carteBody}
</div>
${guideBody}
<script>
${embeddedGeo}
${embeddedColsBlock}
${embeddedChangelogBlock}
</script>
<script>
${SPA_GLUE}
</script>
${localScripts}
</body>
</html>
`;

    const verifyErrors = selfVerify(html, options);
    if (verifyErrors.length) {
        throw new Error("Auto-vérification du HTML généré échouée :\n  - " + verifyErrors.join("\n  - "));
    }
    return { html, cdnCount: cdn.count };
}

async function build(options = {}) {
    const { html, cdnCount } = await buildHtml(options);
    if (options.write === false) return html;

    fs.mkdirSync(DIST_DIR, { recursive: true });
    fs.writeFileSync(OUTPUT, html);
    // Fichier canonique livré à la racine (copie exacte de dist/).
    fs.writeFileSync(CANONICAL_OUTPUT, html);

    const sizeMb = (Buffer.byteLength(html) / 1048576).toFixed(1);
    console.log(`OK ${path.relative(ROOT, OUTPUT)} généré (${sizeMb} Mo)`);
    console.log(`OK ${path.relative(ROOT, CANONICAL_OUTPUT)} synchronisé (${sizeMb} Mo)`);
    console.log(`${cdnCount} librairies CDN inlinées, ${JS_ORDER.length} scripts locaux inlinés, fonds ${DEPARTMENTS.join("/")} embarqués.`);
    return html;
}

// --check : régénère en mémoire et compare au fichier canonique (exit 1 si obsolète).
async function checkUpToDate(options = {}) {
    const html = await build({ ...options, write: false });
    if (!fs.existsSync(CANONICAL_OUTPUT)) {
        console.error("FICHIER CANONIQUE ABSENT : cartobasop-standalone.html — exécutez `node build-standalone.js`");
        return false;
    }
    const current = fs.readFileSync(CANONICAL_OUTPUT, "utf8");
    if (current === html) {
        console.log("OK cartobasop-standalone.html est à jour.");
        return true;
    }
    console.error("OBSOLÈTE : cartobasop-standalone.html diffère des sources — exécutez `node build-standalone.js`");
    return false;
}

// Markdown très léger -> HTML (changelog) : titres #..####, listes à puces, **gras**, `code`, paragraphes.
function mdToHtml(md) {
    const esc = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const inline = t => esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
    const out = [];
    let inList = false;
    const closeList = () => { if (inList) { out.push("</ul>"); inList = false; } };
    for (const raw of String(md).split(/\r?\n/)) {
        const line = raw.trimEnd();
        const h = line.match(/^(#{1,4})\s+(.*)$/);
        if (h) { closeList(); out.push("<h" + h[1].length + ">" + inline(h[2].trim()) + "</h" + h[1].length + ">"); continue; }
        const li = line.match(/^[-*]\s+(.*)$/);
        if (li) { if (!inList) { out.push("<ul>"); inList = true; } out.push("<li>" + inline(li[1].trim()) + "</li>"); continue; }
        if (!line.trim()) { closeList(); continue; }
        closeList();
        out.push("<p>" + inline(line.trim()) + "</p>");
    }
    closeList();
    return out.join("\n");
}

module.exports = { build, buildHtml, checkUpToDate, verifySourceConsistency, selfVerify, fetchText, mdToHtml, JS_ORDER, CANONICAL_OUTPUT, OUTPUT };

if (require.main === module) {
    const args = process.argv.slice(2);
    const options = {
        noCache: args.includes("--no-cache"),
        allowExternal: args.includes("--allow-external")
    };
    const run = args.includes("--check") ? () => checkUpToDate(options) : () => build(options);
    run()
        .then(ok => {
            if (ok === false) process.exit(1);
        })
        .catch(err => {
            console.error("Échec du build :", err.message || err);
            process.exit(1);
        });
}
