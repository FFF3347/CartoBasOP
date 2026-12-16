#!/usr/bin/env node
/* ==========================================================================
   docs/data-map/build.js — régénère index.html (carte interactive) à partir de
   index.template.html + data-map.json (référentiel canonique, non dupliqué).
   Usage : node docs/data-map/build.js [--check]
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");

const DIR = __dirname;
const TEMPLATE = path.join(DIR, "index.template.html");
const DATA = path.join(DIR, "data-map.json");
const OUTPUT = path.join(DIR, "index.html");

function build() {
    const tpl = fs.readFileSync(TEMPLATE, "utf8");
    const json = fs.readFileSync(DATA, "utf8");
    JSON.parse(json); // valide le JSON avant inlining
    if (!tpl.includes("/*__DATA__*/null")) {
        throw new Error("Marqueur /*__DATA__*/ introuvable dans le template.");
    }
    return tpl.replace("/*__DATA__*/null", () => "(" + json + ")");
}

const out = build();
if (process.argv.includes("--check")) {
    const cur = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, "utf8") : null;
    if (cur !== out) {
        console.error("::error::index.html est obsolète — régénérer avec : node docs/data-map/build.js");
        process.exit(1);
    }
    console.log("index.html à jour.");
} else {
    fs.writeFileSync(OUTPUT, out);
    console.log("index.html régénéré (" + out.length + " octets).");
}
