/* ==========================================================================
   CartoBasOp - Build mono-fichier (build-standalone.js)
   Génère dist/cartobasop.html : une seule page autonome contenant l'accueil,
   la carte et le guide express, avec CSS/JS locaux inlinés, les librairies CDN
   téléchargées et inlinées (si le réseau le permet), et le fond GeoJSON de
   secours embarqué.
   Usage : node build-standalone.js
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, "dist");
const OUTPUT = path.join(DIST_DIR, "cartobasop.html");
const CDN_CACHE_DIR = path.join(ROOT, ".build-cache");
const DEPARTMENTS = ["40", "64", "65"];

const JS_ORDER = [
    "js/state.js",
    "js/storage.js",
    "js/incident-years.js",
    "js/bo-propose.js",
    "js/map.js",
    "js/bo-spread.js",
    "js/import-export.js",
    "js/sidebar.js",
    "js/analysis-panel.js",
    "js/import-dialog.js",
    "js/pdf-export.js",
    "js/main.js",
    "js/home.js"
];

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
    return fs.readFileSync(path.join(ROOT, rel), "utf8");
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

// Cache disque des téléchargements CDN : les rebuilds suivants sont instantanés hors réseau.
async function fetchText(url) {
    const cacheFile = path.join(CDN_CACHE_DIR, crypto.createHash("sha1").update(url).digest("hex") + ".txt");
    if (fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile, "utf8");
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    try {
        fs.mkdirSync(CDN_CACHE_DIR, { recursive: true });
        fs.writeFileSync(cacheFile, text);
    } catch (err) {
        console.warn("WARN cache CDN non écrite :", err.message);
    }
    return text;
}

// Extrait les balises CDN du <head> ORIGINAL de carte.html (avant tout inlining),
// puis tente de les télécharger et de les inliner (échappé). En cas d'échec,
// la balise CDN d'origine est conservée telle quelle.
async function buildCdnBlocks(carteHead) {
    const blocks = [];
    const warnings = [];

    const links = [...carteHead.matchAll(/<link\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>/gi)]
        .map(m => ({ tag: m[0], url: m[1] }));
    for (const link of links) {
        try {
            const css = await fetchText(link.url);
            blocks.push(`<style>\n${escapeForInlineCss(css)}\n</style>`);
        } catch (err) {
            warnings.push(`CDN conservé tel quel (téléchargement impossible) : ${link.url} (${err.message})`);
            blocks.push(link.tag);
        }
    }

    const scripts = [...carteHead.matchAll(/<script\b[^>]*src="(https?:\/\/[^"]+)"[^>]*>\s*<\/script>/gi)]
        .map(m => ({ tag: m[0], url: m[1] }));
    for (const script of scripts) {
        try {
            const js = await fetchText(script.url);
            blocks.push(`<script>\n${escapeForInlineJs(js)}\n</script>`);
        } catch (err) {
            warnings.push(`CDN conservé tel quel (téléchargement impossible) : ${script.url} (${err.message})`);
            blocks.push(script.tag);
        }
    }

    return { blocks, warnings };
}

async function build() {
    const indexHtml = readFile("index.html");
    const carteHtml = readFile("carte.html");
    const guideHtml = readFile("docs/guide-express-cartobasop.html");
    const embeddedByDept = DEPARTMENTS.map(dep => {
        const raw = readFile(`data/communes-${dep}.geojson`).trim();
        return `"${dep}": ${JSON.stringify(raw).replace(/</g, "\\u003c")}`;
    }).join(",\n");

    const carteHead = extractHead(carteHtml);
    const cdn = await buildCdnBlocks(carteHead);

    const indexBody = extractBody(indexHtml).replace(/<script\b[^>]*src="js\/[^"]+"[^>]*>\s*<\/script>/gi, "");
    const carteBody = extractBody(carteHtml).replace(/<script\b[^>]*src="[^"]+"[^>]*>\s*<\/script>/gi, "");
    const guideBody = extractBody(guideHtml);

    const indexStyles = extractInlineStyles(indexHtml).join("\n");
    const carteStyles = extractInlineStyles(carteHtml).join("\n");
    const guideStyles = extractInlineStyles(guideHtml).join("\n");
    const themeCss = readFile("css/theme.css");
    const carteCss = readFile("css/carte.css");

    const embeddedGeo = `window.EMBEDDED_COMMUNES_BY_DEPT = {\n${embeddedByDept}\n};`;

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
</script>
<script>
${SPA_GLUE}
</script>
${localScripts}
</body>
</html>
`;

    fs.mkdirSync(DIST_DIR, { recursive: true });
    fs.writeFileSync(OUTPUT, html);

    const sizeMb = (Buffer.byteLength(html) / 1048576).toFixed(1);
    console.log(`OK ${path.relative(ROOT, OUTPUT)} généré (${sizeMb} Mo)`);
    for (const w of cdn.warnings) console.log("WARN " + w);
    if (!cdn.warnings.length) console.log("Toutes les librairies CDN ont été inlinées.");
}

build().catch(err => {
    console.error("Échec du build :", err);
    process.exit(1);
});
