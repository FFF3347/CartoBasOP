/* ==========================================================================
   CartoBasOp - Build mono-fichier (build-standalone.js)
   Génère dist/cartobasop.html : une seule page autonome contenant l'accueil
   et la carte, avec CSS/JS locaux inlinés, les librairies CDN téléchargées
   et inlinées (si le réseau le permet), et le fond GeoJSON de secours embarqué.
   Usage : node build-standalone.js
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, "dist");
const OUTPUT = path.join(DIST_DIR, "cartobasop.html");

const JS_ORDER = [
    "js/state.js",
    "js/incident-years.js",
    "js/bo-propose.js",
    "js/map.js",
    "js/bo-spread.js",
    "js/import-export.js",
    "js/sidebar.js",
    "js/analysis-panel.js",
    "js/import-dialog.js",
    "js/main.js",
    "js/home.js"
];

const SPA_GLUE = `
(function () {
    window.__cartoSPA = true;
    let carteStarted = false;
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
        if (!carteStarted) {
            carteStarted = true;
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

function extractInlineStyles(html) {
    const styles = [];
    const re = /<style[^>]*>([\s\S]*?)<\/style>/gi;
    let m;
    while ((m = re.exec(html)) !== null) styles.push(m[1]);
    return styles;
}

function stripTag(html, re) {
    return html.replace(re, "");
}

const cdnCache = new Map();

async function fetchText(url) {
    if (cdnCache.has(url)) return cdnCache.get(url);
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    cdnCache.set(url, text);
    return text;
}

async function inlineExternalTags(html) {
    let out = html;
    const warnings = [];

    const linkRe = /<link\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>/gi;
    let m;
    const links = [];
    while ((m = linkRe.exec(html)) !== null) links.push({ tag: m[0], url: m[1] });
    for (const link of links) {
        try {
            const css = await fetchText(link.url);
            // fonction de remplacement : neutralise les motifs $&/$' présents dans le CSS minifié
            out = out.replace(link.tag, () => `<style>\n${css}\n</style>`);
        } catch (err) {
            warnings.push(`CDN conservé tel quel (téléchargement impossible) : ${link.url} (${err.message})`);
        }
    }

    const scriptRe = /<script\b[^>]*src="(https?:\/\/[^"]+)"[^>]*>\s*<\/script>/gi;
    const scripts = [];
    while ((m = scriptRe.exec(html)) !== null) scripts.push({ tag: m[0], url: m[1] });
    for (const script of scripts) {
        try {
            const js = await fetchText(script.url);
            // fonction de remplacement : neutralise les motifs $&/$' présents dans le JS minifié
            const inlined = `<script>\n${js.replace(/<\/script/gi, "<\\/script")}\n</script>`;
            out = out.replace(script.tag, () => inlined);
        } catch (err) {
            warnings.push(`CDN conservé tel quel (téléchargement impossible) : ${script.url} (${err.message})`);
        }
    }

    return { html: out, warnings };
}

function inlineLocalCss(html) {
    return html.replace(/<link\b[^>]*href="(css\/[^"]+)"[^>]*>/gi, (tag, href) => {
        const css = readFile(href);
        return `<style>\n/* ${href} */\n${css}\n</style>`;
    });
}

// (remplacement par fonction déjà utilisé : les CSS peuvent contenir des $&/$')

function inlineLocalJsBody(html) {
    return html.replace(/<script\b[^>]*src="(js\/[^"]+)"[^>]*>\s*<\/script>/gi, "");
}

async function build() {
    const indexHtml = readFile("index.html");
    const carteHtml = readFile("carte.html");
    const guideHtml = readFile("docs/guide-express-cartobasop.html");
    const geojsonRaw = readFile("data/communes-paca.geojson").trim();

    const carteCdn = await inlineExternalTags(
        stripTag(carteHtml, /<link\b[^>]*href="css\/[^"]+"[^>]*>/gi)
    );

    const indexBody = stripTag(extractBody(indexHtml), /<script\b[^>]*src="js\/[^"]+"[^>]*>\s*<\/script>/gi);
    let carteBody = extractBody(carteHtml);
    carteBody = inlineLocalJsBody(carteBody);

    const indexStyles = extractInlineStyles(indexHtml).join("\n");
    const carteStyles = extractInlineStyles(carteCdn.html).join("\n");
    const guideStyles = extractInlineStyles(guideHtml).join("\n");
    const guideBody = extractBody(guideHtml);
    const themeCss = readFile("css/theme.css");
    const carteCss = readFile("css/carte.css");

    const embeddedGeo = `window.EMBEDDED_COMMUNES_GEOJSON = ${geojsonRaw.replace(/</g, "\\u003c")};`;

    const localScripts = JS_ORDER.map(rel => `<script>\n/* ${rel} */\n${readFile(rel).replace(/<\/script/gi, "<\\/script")}\n</script>`).join("\n");

    const cdnHead = carteCdn.html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)[1]
        .replace(/<meta[^>]*>/gi, "")
        .replace(/<title>[\s\S]*?<\/title>/i, "")
        .replace(/<link\b[^>]*href="css\/[^"]+"[^>]*>/gi, "")
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<script\b[^>]*src="js\/[^"]+"[^>]*>\s*<\/script>/gi, "")
        .trim();

    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>CartoBasOp — version autonome</title>
${cdnHead}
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
    cdnCache.clear();
    for (const w of carteCdn.warnings) console.log("WARN " + w);
    if (!carteCdn.warnings.length) console.log("Toutes les librairies CDN ont été inlinées.");
}

build().catch(err => {
    console.error("Échec du build :", err);
    process.exit(1);
});
