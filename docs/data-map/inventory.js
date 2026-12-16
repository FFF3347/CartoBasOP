#!/usr/bin/env node
/* ==========================================================================
   docs/data-map/inventory.js — inventaire automatique (partie détectable)
   Scan du dépôt -> docs/data-map/data-map.auto.json
   - Zéro dépendance, Node >= 18.
   - Ne touche JAMAIS à data-map.json : les annotations métier (niveaux
     d'exploitation, criticité, opportunités) restent manuelles et sont
     préservées quoi qu'il arrive (data-map.json est la source canonique).
   - Usage : node docs/data-map/inventory.js [--check]
     --check : exit 1 si data-map.auto.json serait modifié (utile en CI).
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const OUT = path.join(__dirname, "data-map.auto.json");

function listFiles(dir, exts, acc = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === ".git" || e.name === "node_modules" || e.name === ".build-cache") continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) listFiles(p, exts, acc);
        else if (exts.some(x => e.name.endsWith(x))) acc.push(path.relative(ROOT, p));
    }
    return acc.sort();
}

function countTests() {
    const dir = path.join(ROOT, "archive", "multi-fichiers", "tests");
    if (!fs.existsSync(dir)) return { files: 0, filesList: [] };
    const files = fs.readdirSync(dir).filter(f => f.endsWith(".test.js")).sort();
    return { files: files.length, filesList: files.map(f => "archive/multi-fichiers/tests/" + f) };
}

function scan() {
    const jsModules = listFiles(path.join(ROOT, "archive", "multi-fichiers", "js"), [".js"]);
    const dataFiles = listFiles(path.join(ROOT, "archive", "multi-fichiers", "data"), [".json", ".geojson", ".md"]);
    const tests = countTests();
    const ci = fs.existsSync(path.join(ROOT, ".github", "workflows", "ci.yml"));
    const standalone = path.join(ROOT, "cartobasop-standalone.html");
    const commit = (() => {
        try {
            return require("child_process").execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
        } catch { return null; }
    })();
    return {
        generatedAt: new Date().toISOString(),
        note: "Partie auto-détectable uniquement. Les qualifications métier restent dans data-map.json (préservées à la régénération).",
        commit,
        jsModules,
        dataFiles,
        tests,
        ciWorkflow: ci ? ".github/workflows/ci.yml" : null,
        standalone: {
            present: fs.existsSync(standalone),
            bytes: fs.existsSync(standalone) ? fs.statSync(standalone).size : null
        },
        buildScript: "build-standalone.js"
    };
}

const result = scan();
if (process.argv.includes("--check")) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : null;
    const next = JSON.stringify(result, null, 1) + "\n";
    if (cur !== next) {
        console.error("::error::data-map.auto.json obsolète — régénérer : node docs/data-map/inventory.js");
        process.exit(1);
    }
    console.log("data-map.auto.json à jour.");
} else {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1) + "\n");
    console.log("data-map.auto.json écrit (" + result.jsModules.length + " modules JS, " +
        result.dataFiles.length + " fichiers data, " + result.tests.files + " tests).");
}
