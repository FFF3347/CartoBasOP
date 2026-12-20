#!/usr/bin/env node
/* Vérification des liens internes du dépôt (CI) :
   - liens Markdown [texte](cible) dans tous les *.md
   - attributs src="..." / href="..." dans tous les *.html sources
   Exclus : http(s)/mailto/data/#, et les fichiers générés (dist/, .build-cache/,
   cartobasop-standalone.html). Les blocs <script> sont retirés avant analyse
   (les chaînes JS peuvent contenir de faux positifs). */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const EXCLUDED_DIRS = new Set([".git", "node_modules", "dist", ".build-cache"]);
const EXCLUDED_FILES = new Set(["cartobasop-standalone.html"]);

function walk(dir, out) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (/\.(md|html)$/i.test(entry.name) && !EXCLUDED_FILES.has(entry.name)) out.push(full);
    }
    return out;
}

function isExternalOrAnchor(p) {
    if (/^(https?:|mailto:|data:|#)/i.test(p) || !p) return true;
    // Domaine sans schéma (ex. « area.fr ») ou chemin absolu = externe / non local.
    if (/^([a-z0-9-]+\.)+[a-z]{2,}([/:?#]|$)/i.test(p)) return true;
    return false;
}

let broken = 0;
const files = walk(ROOT, []);
for (const file of files) {
    let txt = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    // Liens Markdown [..](..)
    for (const m of txt.matchAll(/\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)) {
        let target = m[1];
        if (isExternalOrAnchor(target)) continue;
        target = target.split("#")[0].split("?")[0];
        if (!target) continue;
        if (!fs.existsSync(path.join(path.dirname(file), target))) {
            console.error(`LIEN CASSÉ: ${rel} -> ${m[1]}`);
            broken++;
        }
    }
    // src/href (hors blocs <script>)
    txt = txt.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
    for (const m of txt.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
        const target = m[1];
        if (isExternalOrAnchor(target)) continue;
        const clean = target.split("#")[0].split("?")[0];
        if (!clean) continue;
        if (!fs.existsSync(path.join(path.dirname(file), clean))) {
            console.error(`RESSOURCE CASSÉE: ${rel} -> ${target}`);
            broken++;
        }
    }
}

if (broken > 0) {
    console.error(`${broken} lien(s)/ressource(s) cassé(s) sur ${files.length} fichiers scannés.`);
    process.exit(1);
}
console.log(`OK ${files.length} fichiers scannés, tous les liens internes sont valides.`);
