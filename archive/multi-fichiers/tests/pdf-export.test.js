/* Tests LOT 5 - fiabilisation des exports PDF (js/pdf-export.js) :
   agrégats avant/après, filtres par BO, indicateurs par année, bascules entrantes/sortantes,
   totaux, délais de route (estimation vs OSRM, panne OSRM), données vides. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
// Stub minimal : agences BO -> AI (évite de charger tout import-export.js).
global.getBOAgencies = () => new Map([
    ["BO Tarbes", "AI Tarbes"],
    ["BO Lourdes", "AI Lourdes"],
    ["BO Bagnères", "AI Tarbes"]
]);
eval(fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8"));

const PDFExport = window.PDFExport;

let failures = 0;
async function testName(name, fn) {
    try {
        await fn();
        console.log("PASS " + name);
    } catch (error) {
        failures += 1;
        console.error("FAIL " + name);
        console.error(error);
    }
}

function square(lon, lat, size = 0.02) {
    return {
        type: "Polygon",
        coordinates: [[
            [lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat]
        ]]
    };
}

function resetState(visibleBOs) {
    AppState.deptCode = "65";
    AppState.currentMetric = "2025";
    AppState.visibleBOs = visibleBOs;
    AppState.proposalEnclaves = [];
    AppState.incidentData = [
        { "Date-heure": "2025-03-01", Siege: "Poste A", Cause: "Orage", __matchedPerimeter: true },
        { "Date-heure": "2026-01-15", Siege: "Poste A", Cause: "Orage", __matchedPerimeter: true },
        { "Date-heure": "2026-02-20", Siege: "Poste B", Cause: "", __matchedPerimeter: false }
    ];
    AppState.matchedIncidentsCount = 2;
    AppState.matchedProximityCount = 0;
    if (window.driveTimeCache) window.driveTimeCache.clear();
    AppState.communesData = {
        features: [
            { properties: { insee: "65440", nom: "Tarbes", bo: "BO Tarbes", originalBO: "BO Tarbes", "2025": 700, accidents: { "2025": 1, "2026": 1 } }, geometry: square(0.1, 43.2) },
            { properties: { insee: "65286", nom: "Lourdes", bo: "BO Lourdes", originalBO: "BO Tarbes", "2025": 300, accidents: { "2026": 2 } }, geometry: square(0.0, 43.05) },
            { properties: { insee: "65050", nom: "Bagnères-de-Bigorre", bo: "BO Bagnères", originalBO: "BO Bagnères", "2025": 200 }, geometry: square(-0.05, 43.06) }
        ]
    };
}

async function main() {

await testName("computeDossierData : bascule identifiée, triée par ancienne BO, transferts entrants/sortants", () => {
    resetState(null); // pas de filtre BO
    const data = PDFExport.computeDossierData();
    assert.strictEqual(data.moves.length, 1);
    const m = data.moves[0];
    assert.strictEqual(m.commune, "Lourdes");
    assert.strictEqual(m.boBefore, "BO Tarbes");
    assert.strictEqual(m.boAfter, "BO Lourdes");
    assert.strictEqual(m.aiBefore, "AI Tarbes");
    assert.strictEqual(m.aiAfter, "AI Lourdes");
    assert.strictEqual(data.moveMatrix["BO Tarbes"]["BO Lourdes"], 1);
    // Cohérence avant/après : Tarbes perd Lourdes, Lourdes la gagne.
    assert.strictEqual(data.communesBefore["BO Tarbes"], 2);
    assert.strictEqual(data.communesAfter["BO Tarbes"], 1);
    assert.strictEqual(data.communesBefore["BO Lourdes"] || 0, 0);
    assert.strictEqual(data.communesAfter["BO Lourdes"], 1);
    assert.strictEqual(data.chantiersBefore["BO Tarbes"], 1000);
    assert.strictEqual(data.chantiersAfter["BO Tarbes"], 700);
    assert.strictEqual(data.chantiersAfter["BO Lourdes"], 300);
});

await testName("computeDossierData : filtre par BO cochées (BO masquée exclue des tableaux)", () => {
    resetState(new Set(["BO Tarbes", "BO Bagnères"])); // BO Lourdes masquée
    const data = PDFExport.computeDossierData();
    // La bascule vers une BO masquée n'apparaît pas ; Lourdes (destination masquée) est exclue.
    assert.strictEqual(data.moves.length, 0, "bascule vers BO masquée exclue");
    assert.strictEqual(data.communesAfter["BO Lourdes"], undefined);
    assert.strictEqual(data.communesBefore["BO Lourdes"], undefined);
    assert.strictEqual(data.communesBefore["BO Tarbes"], 2, "avant : Tarbes + Lourdes (Lourdes encore en BO Tarbes)");
    assert.strictEqual(data.communesAfter["BO Tarbes"], 1);
});

await testName("computeDossierData : indicateurs par année cohérents avec les totaux", () => {
    resetState(null);
    const data = PDFExport.computeDossierData();
    assert.deepStrictEqual(data.incidentYears.sort(), ["2025", "2026"]);
    // Tarbes avant : 1 (2025) + 1 (2026) ; après : idem (Lourdes avait 2 en 2026 -> BO Lourdes après).
    assert.strictEqual(data.incidentsBeforeByYear["BO Tarbes"]["2025"], 1);
    assert.strictEqual(data.incidentsBeforeByYear["BO Tarbes"]["2026"], 3, "Tarbes 1 + Lourdes 2 (avant bascule)");
    assert.strictEqual(data.incidentsBefore["BO Tarbes"], 4);
    assert.strictEqual(data.incidentsAfterByYear["BO Lourdes"]["2026"], 2);
    assert.strictEqual(data.incidentsAfter["BO Lourdes"], 2);
    // Somme par année == total par BO.
    Object.keys(data.incidentsBefore).forEach(bo => {
        const byYear = Object.values(data.incidentsBeforeByYear[bo] || {}).reduce((s, v) => s + v, 0);
        assert.strictEqual(byYear, data.incidentsBefore[bo], `cohérence année/total pour ${bo}`);
    });
});

await testName("computeDossierData : incidents hors périmètre exclus des tops", () => {
    resetState(null);
    const data = PDFExport.computeDossierData();
    // Poste B (non rattaché au périmètre) ne doit pas apparaître ; Poste A oui, 2025=1 / 2026=1.
    const posteA = data.siegeTop.find(t => t.label === "Poste A");
    assert.ok(posteA);
    assert.strictEqual(posteA.byYear["2025"], 1);
    assert.strictEqual(posteA.byYear["2026"], 1);
    assert.strictEqual(posteA.total, 2);
    assert.ok(!data.siegeTop.find(t => t.label === "Poste B"));
    assert.strictEqual(data.matchedIncidents, 2);
});

await testName("computeDossierData : tops sièges/causes filtrés sur les BO affichées (cochées)", () => {
    resetState(new Set(["BO Tarbes"])); // BO Bagnères masquée
    // Poste A rattaché à Tarbes (BO affichée) ; Poste B rattaché à Bagnères (BO masquée).
    AppState.incidentData[0].__match = { feature: AppState.communesData.features[0] };
    AppState.incidentData[1].__match = { feature: AppState.communesData.features[0] };
    AppState.incidentData[2].__matchedPerimeter = true;
    AppState.incidentData[2].__match = { feature: AppState.communesData.features[2] };
    const data = PDFExport.computeDossierData();
    const posteA = data.siegeTop.find(t => t.label === "Poste A");
    assert.ok(posteA, "Poste A (BO affichée) conservé");
    assert.strictEqual(posteA.total, 2);
    assert.ok(!data.siegeTop.find(t => t.label === "Poste B"), "Poste B (BO masquée) exclu de l'export");
    assert.strictEqual(data.exportedIncidents, 2, "seuls les 2 incidents sur BO affichée sont comptés pour l'export");
});

await testName("summarizeTotals : totaux = somme des tableaux par BO, avant == après en volume", () => {
    resetState(null);
    const data = PDFExport.computeDossierData();
    const t = PDFExport.summarizeTotals(data);
    assert.strictEqual(t.communesBefore, 3);
    assert.strictEqual(t.communesAfter, 3, "conservation du nombre de communes");
    assert.strictEqual(t.chantiersBefore, 1200);
    assert.strictEqual(t.chantiersAfter, 1200, "conservation du total de chantiers");
    assert.strictEqual(t.incidentsBefore, 4);
    assert.strictEqual(t.incidentsAfter, 4);
    const sum = o => Object.values(o).reduce((s, v) => s + v, 0);
    assert.strictEqual(t.communesBefore, sum(data.communesBefore));
    assert.strictEqual(t.chantiersAfter, sum(data.chantiersAfter));
});

await testName("computeDossierData : données vides -> agrégats à zéro, sans erreur", () => {
    AppState.communesData = { features: [] };
    AppState.incidentData = [];
    AppState.visibleBOs = null;
    const data = PDFExport.computeDossierData();
    assert.strictEqual(data.moves.length, 0);
    const t = PDFExport.summarizeTotals(data);
    assert.strictEqual(t.communesBefore, 0);
    assert.strictEqual(t.chantiersBefore, 0);
    assert.strictEqual(t.incidentsBefore, 0);
});

await testName("enrichDriveTimes : OSRM disponible -> (osrm), estimation sinon", async () => {
    resetState(null);
    const data = PDFExport.computeDossierData();
    assert.strictEqual(data.moves[0].driveSourceAfter, "est");
    const okFetch = async () => ({ ok: true, json: async () => ({ code: "Ok", routes: [{ duration: 900 }] }) });
    await PDFExport.enrichDriveTimes(data, { fetchImpl: okFetch });
    assert.strictEqual(data.moves[0].driveAfter, 15, "900 s -> 15 min");
    assert.strictEqual(data.moves[0].driveSourceAfter, "osrm");
    assert.strictEqual(data.moves[0].driveSourceBefore, "osrm");
});

await testName("enrichDriveTimes : panne OSRM (HTTP + exception) -> estimation conservée, PDF non bloqué", async () => {
    resetState(null);
    const data = PDFExport.computeDossierData();
    const estBefore = data.moves[0].driveAfter;
    const failFetch = async () => ({ ok: false, status: 503 });
    await PDFExport.enrichDriveTimes(data, { fetchImpl: failFetch });
    assert.strictEqual(data.moves[0].driveSourceAfter, "est");
    assert.strictEqual(data.moves[0].driveAfter, estBefore);
    const throwFetch = async () => { throw new Error("network down"); };
    await PDFExport.enrichDriveTimes(data, { fetchImpl: throwFetch });
    assert.strictEqual(data.moves[0].driveSourceAfter, "est", "même après une exception réseau");
    assert.strictEqual(data.moves[0].driveAfter, estBefore);
});

await testName("computeDossierData : siège de BO = commune nommée comme la BO, délais estimés renseignés", () => {
    resetState(null);
    const data = PDFExport.computeDossierData();
    assert.ok(data.seatCoordsByBO["BO Tarbes"], "siège BO Tarbes = commune Tarbes");
    assert.ok(data.seatCoordsByBO["BO Lourdes"], "siège BO Lourdes = commune Lourdes");
    const m = data.moves[0];
    assert.ok(Number.isFinite(m.driveBefore) && m.driveBefore >= 0);
    assert.ok(Number.isFinite(m.driveAfter) && m.driveAfter >= 0);
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests PDF (LOT 5) passent.");
}

main().catch(err => { console.error(err); process.exit(1); });

(async () => {
await testName("enrichDriveTimes : pénalité col +20 min aussi sur le temps OSRM quand inter-vallées", async () => {
    // charger le module vallées avec un col fictif posé sur le trajet du move de test
    eval(fs.readFileSync(path.join(__dirname, "../js/vallees.js"), "utf8"));
    global.EMBEDDED_COLS_FR = { proximite_km: 5, cols: [{ nom: "Col Test", lat: 43.2, lon: 0.1 }] };
    resetState(null);
    const data = PDFExport.computeDossierData();
    data.moves[0].interValleyAfter = true; // simule un franchissement de col
    data.moves[0].colAfter = "Col Test";
    const okFetch = async () => ({ ok: true, json: async () => ({ code: "Ok", routes: [{ duration: 900 }] }) });
    await PDFExport.enrichDriveTimes(data, { fetchImpl: okFetch });
    assert.strictEqual(data.moves[0].driveAfter, 35, "900 s OSRM = 15 min + 20 min pénalité col = 35");
    assert.strictEqual(data.moves[0].driveSourceAfter, "osrm");
    // sans col : pas de pénalité
    resetState(null);
    const data2 = PDFExport.computeDossierData();
    data2.moves[0].interValleyAfter = false;
    await PDFExport.enrichDriveTimes(data2, { fetchImpl: okFetch });
    assert.strictEqual(data2.moves[0].driveAfter, 15, "pas de col -> 15 min sans pénalité");
});
})();

(async () => {
await testName("téléchargement PDF : panneau avec lien cliquable par l'utilisateur, aucun a.click() programmatique (évite l'invite « télécharger plusieurs fichiers » du navigateur)", async () => {
    const src = fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8");
    assert.ok(!/\ba\.click\(\)/.test(src), "aucun a.click() programmatique ne doit rester dans pdf-export.js");
    assert.ok(src.includes("showDownloadPanel"), "le panneau de téléchargement cliquable doit exister");
    assert.ok(/<a id="pdfDownloadLink"[^>]*download=/.test(src.replace(/\s+/g, " ")) || src.includes('download="'), "le lien doit porter l'attribut download");
    assert.strictEqual(typeof PDFExport.showDownloadPanel, "function", "showDownloadPanel doit être exporté sur window.PDFExport");
});
})();

(async () => {
await testName("chantierAgentColor : dégradé vert (min) -> orange (max) pour la colonne Ch./agent", async () => {
    const f = PDFExport.chantierAgentColor;
    assert.strictEqual(typeof f, "function", "chantierAgentColor exporté");
    assert.deepStrictEqual(f(1, 1, 5), [22, 163, 74], "minimum = vert #16a34a");
    assert.deepStrictEqual(f(5, 1, 5), [249, 115, 22], "maximum = orange #f97316");
    assert.deepStrictEqual(f(3, 1, 5), [136, 139, 48], "milieu = interpolation à mi-chemin");
    assert.deepStrictEqual(f(99, 1, 5), [249, 115, 22], "valeur au-dessus du max -> orange (borné)");
    assert.deepStrictEqual(f(-3, 1, 5), [22, 163, 74], "valeur sous le min -> vert (borné)");
    assert.deepStrictEqual(f(2, 2, 2), [22, 163, 74], "plage nulle (min == max) -> vert");
    assert.strictEqual(f(null, 1, 5), null, "valeur nulle -> pas de couleur");
    assert.strictEqual(f("—", 1, 5), null, "valeur non numérique -> pas de couleur");
});
})();

(async () => {
await testName("boEffectifRatios : chantiers/effectif et incidents/effectif, avant ET après (null sans effectif)", async () => {
    AppState.boStaff = { "TARBES": 10, "LOURDES": 5 }; // clés normalisées (normalizeBOName)
    resetState(null);
    const data = PDFExport.computeDossierData();
    const r = PDFExport.boEffectifRatios(data);
    // chantiers : Tarbes 1000 avant / 700 après ; Lourdes 0 avant / 300 après ; Bagnères 200/200 sans effectif
    assert.deepStrictEqual(r.chantiers["BO Tarbes"], { avant: 100, apres: 70 });
    assert.deepStrictEqual(r.chantiers["BO Lourdes"], { avant: 0, apres: 60 });
    assert.deepStrictEqual(r.chantiers["BO Bagnères"], { avant: null, apres: null }, "sans effectif -> null");
    // incidents : Tarbes 4 avant (2+2) / 2 après ; Lourdes 0 avant / 2 après
    assert.deepStrictEqual(r.incidents["BO Tarbes"], { avant: 0.4, apres: 0.2 });
    assert.deepStrictEqual(r.incidents["BO Lourdes"], { avant: 0, apres: 0.4 });
    AppState.boStaff = {};
});
await testName("menu de contenu du PDF : select « exportPdfContent » (défaut « intégral ») présent et transmis à exportDossier", async () => {
    const carte = fs.readFileSync(path.join(__dirname, "../carte.html"), "utf8");
    assert.ok(carte.includes('id="exportPdfContent"'), "select présent dans carte.html");
    assert.ok(/<option value="integral" selected>/.test(carte), "option « intégral » sélectionnée par défaut");
    const main = fs.readFileSync(path.join(__dirname, "../js/main.js"), "utf8");
    assert.ok(main.includes("exportPdfContent") && main.includes('exportDossier({ content:'), "main.js transmet le contenu choisi");
    const src = fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8");
    assert.ok(src.includes('content === "sans-cartes"') && src.includes('content === "cartes-seules"'), "les 3 modes de contenu sont gérés");
    assert.ok(src.includes("Ch./agent avant") && src.includes("Ch./agent après"), "tableau chantiers : ratio avant/après");
    assert.ok(src.includes("Inc./agent avant") && src.includes("Inc./agent après"), "tableau incidents : ratio avant/après");
});
})();
